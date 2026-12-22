/**
 * Locks and validates the products of a stock operation. Shared by shop stock
 * entries (Stage 9) and allocations (Stage 10); returns and cancellations
 * reuse it too.
 *
 * Locks are always taken in product-id order (callers pass ids sorted), so two
 * operations touching the same products cannot deadlock.
 */
import { Prisma } from '../../generated/prisma/client.js';
import { unprocessable } from '../../lib/errors.js';

type Tx = Prisma.TransactionClient;

type LockMode = 'FOR SHARE' | 'FOR UPDATE';

export interface ProductRow {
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
export async function lockProducts(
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
