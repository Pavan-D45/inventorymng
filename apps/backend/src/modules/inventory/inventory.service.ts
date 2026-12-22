/**
 * THE INVENTORY SERVICE (ADR-05).
 *
 * The only code in the whole system allowed to change stock balances or write
 * stock movements. Allocation, returns, receiving, adjustments, and later
 * sales all call moveStock(); none reinvents it. A test scans the source and
 * fails if any other file writes these tables.
 *
 * Every call does three things together, inside the caller's transaction:
 *   1. take the units out of the source place (refusing if there are too few)
 *   2. put them into the destination place
 *   3. write the permanent movement record
 * If anything fails, the caller's transaction rolls back and NONE of it
 * happened. That is how BR-02 ("no stock change without its movement") holds.
 *
 * Places: SHOP, an EMPLOYEE (one per person), or EXTERNAL ("outside": where
 * new stock comes from and sold or lost stock goes to). EXTERNAL has no
 * balance.
 */
import type { StockMovement } from '../../generated/prisma/client.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { MovementType } from '../../generated/prisma/enums.js';
import { uuidv7 } from '../../lib/ids.js';
import { AppError } from '../../lib/errors.js';

type Tx = Prisma.TransactionClient;

export type Place =
  { location: 'SHOP' } | { location: 'EMPLOYEE'; employeeId: string } | { location: 'EXTERNAL' };

/** At most one: which document this movement belongs to. */
export type Reference = { allocationId: string } | { returnId: string } | { batchId: string };

export interface MoveStockInput {
  productId: string;
  quantity: number;
  type: MovementType;
  from: Place;
  to: Place;
  createdById: string;
  reference?: Reference;
  notes?: string | null;
}

export interface MoveStockResult {
  movement: StockMovement;
  /** Balance of the source place afterwards (null when the source is "outside"). */
  fromBalanceAfter: number | null;
  /** Balance of the destination place afterwards (null when it is "outside"). */
  toBalanceAfter: number | null;
}

export class InsufficientStockError extends AppError {
  constructor(productId: string, available: number, requested: number) {
    super(
      422,
      'INSUFFICIENT_STOCK',
      `Not enough stock: ${available} available, ${requested} requested`,
      { productId, available, requested },
    );
    this.name = 'InsufficientStockError';
  }
}

/** Which (from, to) pairs each movement type may use. From the design, section 5.5 and 5.4. */
const ALLOWED: Record<
  MovementType,
  ReadonlyArray<readonly [Place['location'], Place['location']]>
> = {
  OPENING_STOCK: [['EXTERNAL', 'SHOP']],
  STOCK_RECEIVED: [['EXTERNAL', 'SHOP']],
  // Adjusting up/down; and cancelling an allocation moves stock employee -> shop.
  STOCK_ADJUSTMENT: [
    ['EXTERNAL', 'SHOP'],
    ['SHOP', 'EXTERNAL'],
    ['EMPLOYEE', 'SHOP'],
  ],
  EMPLOYEE_ALLOCATION: [['SHOP', 'EMPLOYEE']],
  EMPLOYEE_RETURN: [['EMPLOYEE', 'SHOP']],
  EMPLOYEE_SALE: [['EMPLOYEE', 'EXTERNAL']],
};

const employeeIdOf = (p: Place) => (p.location === 'EMPLOYEE' ? p.employeeId : null);

/** Rows are always locked SHOP first, then EMPLOYEE, whatever the direction of
 *  the move. An allocation (shop -> employee) and a return (employee -> shop)
 *  for the same product therefore queue up instead of each holding the lock the
 *  other needs (a deadlock). */
const LOCK_RANK = { SHOP: 0, EMPLOYEE: 1, EXTERNAL: 2 } as const;

export async function moveStock(tx: Tx, input: MoveStockInput): Promise<MoveStockResult> {
  const { productId, quantity, type, from, to } = input;

  if (!Number.isSafeInteger(quantity) || quantity < 1) {
    throw new Error(`moveStock: quantity must be a positive whole number, got ${quantity}`);
  }
  if (!ALLOWED[type].some(([f, t]) => f === from.location && t === to.location)) {
    throw new Error(`moveStock: ${type} from ${from.location} to ${to.location} is not allowed`);
  }

  const steps = (
    [
      { place: from, direction: 'out' },
      { place: to, direction: 'in' },
    ] as const
  )
    .filter((s) => s.place.location !== 'EXTERNAL')
    .sort((a, b) => LOCK_RANK[a.place.location] - LOCK_RANK[b.place.location]);

  const after: { out: number | null; in: number | null } = { out: null, in: null };
  for (const step of steps) {
    after[step.direction] =
      step.direction === 'out'
        ? await takeOut(tx, productId, step.place, quantity)
        : await putIn(tx, productId, step.place, quantity);
  }

  const movement = await tx.stockMovement.create({
    data: {
      productId,
      quantity,
      movementType: type,
      sourceLocation: from.location,
      destinationLocation: to.location,
      employeeId: employeeIdOf(from) ?? employeeIdOf(to),
      createdById: input.createdById,
      notes: input.notes ?? null,
      allocationId:
        input.reference && 'allocationId' in input.reference ? input.reference.allocationId : null,
      returnId: input.reference && 'returnId' in input.reference ? input.reference.returnId : null,
      batchId: input.reference && 'batchId' in input.reference ? input.reference.batchId : null,
    },
  });

  return { movement, fromBalanceAfter: after.out, toBalanceAfter: after.in };
}

/**
 * Takes units out with ONE statement: "subtract n, but only if at least n are
 * there". PostgreSQL locks the row while it runs, so two requests cannot both
 * pass a "do we have enough?" check (the classic race). Zero rows changed
 * means not enough.
 */
async function takeOut(tx: Tx, productId: string, place: Place, quantity: number): Promise<number> {
  const rows = await tx.$queryRaw<{ quantity: number }[]>`
    UPDATE inventory_balances
       SET quantity = quantity - ${quantity}, updated_at = now()
     WHERE product_id = ${productId}::uuid
       AND location = ${place.location}::"LocationType"
       AND employee_id IS NOT DISTINCT FROM ${employeeIdOf(place)}::uuid
       AND quantity >= ${quantity}
    RETURNING quantity`;
  const row = rows[0];
  if (row) return row.quantity;

  const current = await tx.inventoryBalance.findFirst({
    where: { productId, location: place.location, employeeId: employeeIdOf(place) },
    select: { quantity: true },
  });
  throw new InsufficientStockError(productId, current?.quantity ?? 0, quantity);
}

/**
 * Adds units, creating the balance row the first time. "Insert, or add to the
 * existing row" is a single statement, so two first-ever receipts at the same
 * moment cannot both try to create the row. The two ON CONFLICT forms match the
 * two partial unique indexes (shop rows have no employee; employee rows do).
 */
async function putIn(tx: Tx, productId: string, place: Place, quantity: number): Promise<number> {
  const id = uuidv7();
  const rows =
    place.location === 'EMPLOYEE'
      ? await tx.$queryRaw<{ quantity: number }[]>`
          INSERT INTO inventory_balances (id, product_id, location, employee_id, quantity, updated_at)
          VALUES (${id}::uuid, ${productId}::uuid, 'EMPLOYEE', ${place.employeeId}::uuid, ${quantity}, now())
          ON CONFLICT (product_id, employee_id) WHERE employee_id IS NOT NULL
          DO UPDATE SET quantity = inventory_balances.quantity + EXCLUDED.quantity, updated_at = now()
          RETURNING quantity`
      : await tx.$queryRaw<{ quantity: number }[]>`
          INSERT INTO inventory_balances (id, product_id, location, employee_id, quantity, updated_at)
          VALUES (${id}::uuid, ${productId}::uuid, 'SHOP', NULL, ${quantity}, now())
          ON CONFLICT (product_id, location) WHERE employee_id IS NULL
          DO UPDATE SET quantity = inventory_balances.quantity + EXCLUDED.quantity, updated_at = now()
          RETURNING quantity`;
  const row = rows[0];
  if (!row) throw new Error('moveStock: balance update returned no row');
  return row.quantity;
}

/**
 * Locks the balance rows of several products at once, in product-id order,
 * and returns what each holds (missing row = 0). Callers use it to check
 * EVERY line before moving anything, so they can report all short products
 * together instead of only the first.
 */
export async function lockBalances(
  tx: Tx,
  place: Exclude<Place, { location: 'EXTERNAL' }>,
  productIds: string[],
): Promise<Map<string, number>> {
  const available = new Map<string, number>(productIds.map((id) => [id, 0]));
  if (productIds.length === 0) return available;

  const ids = Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`));
  const rows = await tx.$queryRaw<{ product_id: string; quantity: number }[]>`
    SELECT product_id, quantity FROM inventory_balances
     WHERE product_id IN (${ids})
       AND location = ${place.location}::"LocationType"
       AND employee_id IS NOT DISTINCT FROM ${employeeIdOf(place)}::uuid
     ORDER BY product_id
       FOR UPDATE`;
  for (const r of rows) available.set(r.product_id, r.quantity);
  return available;
}
