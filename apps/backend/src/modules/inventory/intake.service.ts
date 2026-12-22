/**
 * Shop stock entries (US-15, 16, 17): opening stock, receiving, adjusting.
 *
 * Each entry is ONE transaction over all its lines (all or nothing), and
 * every unit goes through moveStock(), never around it. Lines are processed
 * in product-id order so two entries touching the same products in opposite
 * order cannot deadlock (design 5.2).
 */
import type { StockEntryResult } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { uuidv7 } from '../../lib/ids.js';
import { unprocessable } from '../../lib/errors.js';
import type { AdjustmentBody, ReceiptBody, StockEntryBody } from './inventory.schema.js';
import { lockBalances, moveStock } from './inventory.service.js';

type Tx = Prisma.TransactionClient;
type LockMode = 'FOR SHARE' | 'FOR UPDATE';

interface ProductRow {
  id: string;
  name: string;
  status: 'ACTIVE' | 'INACTIVE';
}

/**
 * Loads and locks the products of an entry, in id order, then checks they
 * exist and are active (BR-06). FOR SHARE lets entries run side by side while
 * blocking "deactivate this product" until we finish; FOR UPDATE also blocks
 * another entry for the same product (used by opening stock).
 */
async function lockProducts(
  tx: Tx,
  ids: string[],
  mode: LockMode,
): Promise<Map<string, ProductRow>> {
  const list = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
  const rows = await tx.$queryRaw<ProductRow[]>(
    Prisma.sql`SELECT id, name, status::text AS status FROM products
                WHERE id IN (${list}) ORDER BY id ${Prisma.raw(mode)}`,
  );
  const found = new Map(rows.map((r) => [r.id, r]));

  const missing = ids.filter((id) => !found.has(id));
  if (missing.length > 0) {
    throw unprocessable('PRODUCT_NOT_FOUND', 'Some products do not exist', { productIds: missing });
  }
  const inactive = rows.filter((r) => r.status !== 'ACTIVE');
  if (inactive.length > 0) {
    throw unprocessable(
      'PRODUCT_INACTIVE',
      `Inactive products cannot be stocked: ${inactive.map((p) => p.name).join(', ')}`,
      { productIds: inactive.map((p) => p.id) },
    );
  }
  return found;
}

const byId = <T extends { productId: string }>(a: T, b: T) => (a.productId < b.productId ? -1 : 1);

export async function openingStock(
  body: StockEntryBody,
  userId: string,
): Promise<StockEntryResult> {
  return prisma.$transaction(async (tx) => {
    const ids = body.lines.map((l) => l.productId);
    const products = await lockProducts(tx, [...ids].sort(), 'FOR UPDATE');

    // Opening stock only makes sense for a product with no history at all.
    const used = await tx.stockMovement.groupBy({
      by: ['productId'],
      where: { productId: { in: ids } },
    });
    if (used.length > 0) {
      const names = used.map((u) => products.get(u.productId)?.name ?? u.productId);
      throw unprocessable(
        'OPENING_STOCK_NOT_ALLOWED',
        `Opening stock is only for products with no stock history: ${names.join(', ')}. Use "Receive stock" or an adjustment instead.`,
        { productIds: used.map((u) => u.productId) },
      );
    }
    return enter(tx, 'OPENING_STOCK', body.lines, products, userId, null);
  });
}

export async function receiveStock(body: ReceiptBody, userId: string): Promise<StockEntryResult> {
  return prisma.$transaction(async (tx) => {
    const products = await lockProducts(tx, body.lines.map((l) => l.productId).sort(), 'FOR SHARE');
    return enter(tx, 'STOCK_RECEIVED', body.lines, products, userId, body.note);
  });
}

async function enter(
  tx: Tx,
  type: 'OPENING_STOCK' | 'STOCK_RECEIVED',
  lines: { productId: string; quantity: number }[],
  products: Map<string, ProductRow>,
  userId: string,
  note: string | null,
): Promise<StockEntryResult> {
  const batchId = uuidv7();
  const after = new Map<string, number>();
  for (const l of [...lines].sort(byId)) {
    const r = await moveStock(tx, {
      productId: l.productId,
      quantity: l.quantity,
      type,
      from: { location: 'EXTERNAL' },
      to: { location: 'SHOP' },
      createdById: userId,
      reference: { batchId },
      notes: note,
    });
    after.set(l.productId, r.toBalanceAfter ?? 0);
  }
  return {
    batchId,
    type,
    note,
    lines: lines.map((l) => ({
      productId: l.productId,
      name: products.get(l.productId)?.name ?? '',
      quantity: l.quantity,
      shopStockAfter: after.get(l.productId) ?? 0,
    })),
  };
}

export async function adjustStock(body: AdjustmentBody, userId: string): Promise<StockEntryResult> {
  return prisma.$transaction(async (tx) => {
    const ids = body.lines.map((l) => l.productId);
    const products = await lockProducts(tx, [...ids].sort(), 'FOR SHARE');

    // Check every decrease first, so the admin hears about ALL short products.
    const decreases = body.lines.filter((l) => l.direction === 'DECREASE');
    const available = await lockBalances(
      tx,
      { location: 'SHOP' },
      decreases.map((l) => l.productId).sort(),
    );
    const short = decreases
      .filter((l) => (available.get(l.productId) ?? 0) < l.quantity)
      .sort(byId)
      .map((l) => ({
        productId: l.productId,
        name: products.get(l.productId)?.name ?? '',
        available: available.get(l.productId) ?? 0,
        requested: l.quantity,
      }));
    if (short.length > 0) {
      throw unprocessable(
        'NEGATIVE_STOCK',
        `This would make shop stock negative: ${short.map((s) => `${s.name} (only ${s.available})`).join(', ')}`,
        { short },
      );
    }

    const batchId = uuidv7();
    const after = new Map<string, number>();
    for (const l of [...body.lines].sort(byId)) {
      const up = l.direction === 'INCREASE';
      const r = await moveStock(tx, {
        productId: l.productId,
        quantity: l.quantity,
        type: 'STOCK_ADJUSTMENT',
        from: up ? { location: 'EXTERNAL' } : { location: 'SHOP' },
        to: up ? { location: 'SHOP' } : { location: 'EXTERNAL' },
        createdById: userId,
        reference: { batchId },
        notes: body.reason,
      });
      after.set(l.productId, (up ? r.toBalanceAfter : r.fromBalanceAfter) ?? 0);
    }
    return {
      batchId,
      type: 'STOCK_ADJUSTMENT' as const,
      note: body.reason,
      lines: body.lines.map((l) => ({
        productId: l.productId,
        name: products.get(l.productId)?.name ?? '',
        quantity: l.quantity,
        direction: l.direction,
        shopStockAfter: after.get(l.productId) ?? 0,
      })),
    };
  });
}
