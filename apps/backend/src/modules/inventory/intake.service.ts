/**
 * Shop stock entries (US-15, 16, 17): opening stock, receiving, adjusting.
 * Each is saved once per Idempotency-Key (save-once.ts).
 *
 * Each entry is ONE transaction over all its lines (all or nothing), and
 * every unit goes through moveStock(), never around it. Lines are processed
 * in product-id order so two entries touching the same products in opposite
 * order cannot deadlock (design 5.2).
 */
import type { StockEntryResult } from '@em/shared';
import type { Prisma } from '../../generated/prisma/client.js';
import { conflict, unprocessable } from '../../lib/errors.js';
import type { AdjustmentBody, ReceiptBody, StockEntryBody } from './inventory.schema.js';
import { lockBalances, moveStock } from './inventory.service.js';
import { lockProducts, type ProductRow } from './product-locks.js';
import { saveOnce, type EntryOutcome } from './save-once.js';

type Tx = Prisma.TransactionClient;
const byId = <T extends { productId: string }>(a: T, b: T) => (a.productId < b.productId ? -1 : 1);

export async function openingStock(
  body: StockEntryBody,
  key: string,
  userId: string,
): Promise<EntryOutcome> {
  return saveOnce({ type: 'OPENING_STOCK', body }, key, userId, async (tx, batchId) => {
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
    return enter(tx, batchId, 'OPENING_STOCK', body.lines, products, userId, null);
  });
}

export async function receiveStock(
  body: ReceiptBody,
  key: string,
  userId: string,
): Promise<EntryOutcome> {
  return saveOnce({ type: 'STOCK_RECEIVED', body }, key, userId, async (tx, batchId) => {
    const products = await lockProducts(tx, body.lines.map((l) => l.productId).sort(), 'FOR SHARE');
    return enter(tx, batchId, 'STOCK_RECEIVED', body.lines, products, userId, body.note);
  });
}

async function enter(
  tx: Tx,
  batchId: string,
  type: 'OPENING_STOCK' | 'STOCK_RECEIVED',
  lines: { productId: string; quantity: number }[],
  products: Map<string, ProductRow>,
  userId: string,
  note: string | null,
): Promise<StockEntryResult> {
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

export async function adjustStock(
  body: AdjustmentBody,
  key: string,
  userId: string,
): Promise<EntryOutcome> {
  return saveOnce({ type: 'STOCK_ADJUSTMENT', body }, key, userId, async (tx, batchId) => {
    const ids = body.lines.map((l) => l.productId);
    // FOR UPDATE: nobody else may move these products between the checks and the moves.
    const products = await lockProducts(tx, [...ids].sort(), 'FOR UPDATE');
    const available = await lockBalances(tx, { location: 'SHOP' }, [...ids].sort());

    // Correcting to a count only makes sense against the number the admin saw.
    const changed = body.lines
      .filter(
        (l) =>
          l.shopStockSeen !== undefined && l.shopStockSeen !== (available.get(l.productId) ?? 0),
      )
      .map((l) => ({
        productId: l.productId,
        name: products.get(l.productId)?.name ?? '',
        shopStock: available.get(l.productId) ?? 0,
      }));
    if (changed.length > 0) {
      throw conflict(
        'SHOP_STOCK_CHANGED',
        `The shop stock changed while you were counting: ${changed.map((c) => c.name).join(', ')}. Count again`,
        changed,
      );
    }

    // Check every decrease first, so the admin hears about ALL short products.
    const decreases = body.lines.filter((l) => l.direction === 'DECREASE');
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
