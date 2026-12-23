/**
 * Allocation (US-19 to US-21): the admin gives stock to an employee.
 *
 * Order of work inside ONE transaction (design 5.2). The order matters, because
 * locks are always taken in the same sequence so operations never deadlock:
 *
 *   1. lock the EMPLOYEE row          (serialises everything about this person)
 *   2. same Idempotency-Key already used?  -> return the first result
 *   3. employee active?
 *   4. lock and check the PRODUCT rows, in product-id order
 *   5. does the employee hold stock from an earlier day? (BR-09)
 *   6. lock the shop balances, check EVERY line has enough (BR-08)
 *   7. take the number, write the allocation and its lines
 *   8. moveStock(shop -> employee) for each line
 * Any failure rolls everything back: nothing is saved.
 */
import type { AllocationDto, AllocationSummaryDto, NotReturnedDto, Paginated } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { formatCode, nextNumber } from '../../lib/counters.js';
import { isUniqueViolation } from '../../lib/db-errors.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { todayInIndia } from '../../lib/time.js';
import { lockBalances, moveStock } from '../inventory/inventory.service.js';
import { lockProducts } from '../inventory/product-locks.js';
import { openSoldUnits } from '../sales/sale.service.js';
import type {
  CancelAllocationBody,
  CreateAllocationBody,
  ListAllocationsQuery,
} from './allocation.schema.js';

type Tx = Prisma.TransactionClient;

const include = {
  employee: { select: { id: true, code: true, fullName: true } },
  items: { include: { product: { select: { name: true } } } },
  createdBy: { select: { id: true, login: true } },
  cancelledBy: { select: { id: true, login: true } },
} satisfies Prisma.StockAllocationInclude;

type Row = Prisma.StockAllocationGetPayload<{ include: typeof include }>;

const iso = (d: Date) => d.toISOString().slice(0, 10);

function toSummary(a: Row): AllocationSummaryDto {
  return {
    id: a.id,
    number: a.number,
    allocationDate: iso(a.allocationDate),
    status: a.status,
    employee: a.employee,
    productCount: a.items.length,
    totalUnits: a.items.reduce((sum, i) => sum + i.quantity, 0),
    notes: a.notes,
    createdAt: a.createdAt.toISOString(),
  };
}

function toDto(a: Row): AllocationDto {
  return {
    ...toSummary(a),
    items: a.items
      .map((i) => ({ productId: i.productId, name: i.product.name, quantity: i.quantity }))
      .sort((x, y) => x.name.localeCompare(y.name)),
    createdBy: a.createdBy,
    cancelledBy: a.cancelledBy,
    cancelledAt: a.cancelledAt?.toISOString() ?? null,
    cancelReason: a.cancelReason,
  };
}

const byProductId = <T extends { productId: string }>(a: T, b: T) =>
  a.productId < b.productId ? -1 : 1;

// ================================================================ create

export interface CreateResult {
  allocation: AllocationDto;
  /** True when this was a repeat of an earlier request (same Idempotency-Key). */
  replayed: boolean;
}

type Existing = {
  id: string;
  employeeId: string;
  items: { productId: string; quantity: number }[];
};

/** Same key, same request: hand back the first result. Same key, different request: refuse. */
function assertSameRequest(existing: Existing, body: CreateAllocationBody): void {
  const same =
    existing.employeeId === body.employeeId &&
    existing.items.length === body.items.length &&
    body.items.every((b) =>
      existing.items.some((e) => e.productId === b.productId && e.quantity === b.quantity),
    );
  if (!same) {
    throw conflict(
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different request',
    );
  }
}

const existingByKey = (db: Tx | typeof prisma, key: string) =>
  db.stockAllocation.findUnique({
    where: { idempotencyKey: key },
    select: { id: true, employeeId: true, items: { select: { productId: true, quantity: true } } },
  });

export async function createAllocation(
  body: CreateAllocationBody,
  idempotencyKey: string,
  userId: string,
): Promise<CreateResult> {
  try {
    // Reads of the finished document happen AFTER the transaction, on the
    // connection pool: Prisma loads several relations with parallel queries,
    // which must not share a transaction's single connection.
    const outcome = await prisma.$transaction(async (tx) => {
      // 1. Lock the employee. Two simultaneous requests for the same person
      //    (including a double-click) now take turns.
      const locked = await tx.$queryRaw<{ status: string; full_name: string }[]>`
        SELECT status::text AS status, full_name FROM employees
         WHERE id = ${body.employeeId}::uuid FOR UPDATE`;
      const employee = locked[0];
      if (!employee)
        throw unprocessable('EMPLOYEE_NOT_FOUND', 'The chosen employee does not exist');

      // 2. A repeat of an earlier request? (We hold the lock, so a concurrent
      //    twin has either finished, and we see it, or has not started.)
      const existing = await existingByKey(tx, idempotencyKey);
      if (existing) {
        assertSameRequest(existing, body);
        return { id: existing.id, replayed: true };
      }

      // 3. Employee active (BR-07).
      if (employee.status !== 'ACTIVE') {
        throw unprocessable('EMPLOYEE_INACTIVE', `${employee.full_name} is inactive`);
      }

      // 4. Products exist and are active (BR-06), locked in id order.
      const sortedItems = [...body.items].sort(byProductId);
      const products = await lockProducts(
        tx,
        sortedItems.map((i) => i.productId),
        'FOR SHARE',
      );

      // 5. Stock left over from an earlier day must be returned first (BR-09).
      await assertNoPreviousDayStock(tx, body.employeeId, employee.full_name);

      // 6. Enough in the shop for EVERY line? Report all short products at once.
      const available = await lockBalances(
        tx,
        { location: 'SHOP' },
        sortedItems.map((i) => i.productId),
      );
      const short = sortedItems
        .filter((i) => (available.get(i.productId) ?? 0) < i.quantity)
        .map((i) => ({
          productId: i.productId,
          name: products.get(i.productId)?.name ?? '',
          requested: i.quantity,
          available: available.get(i.productId) ?? 0,
        }));
      if (short.length > 0) {
        throw unprocessable(
          'INSUFFICIENT_STOCK',
          `Not enough stock in the shop for ${short.length} product${short.length === 1 ? '' : 's'}`,
          short,
        );
      }

      // 7. The document. The number is taken last so a refusal never uses one up.
      const number = formatCode('ALC', await nextNumber(tx, 'ALC'), 6);
      const created = await tx.stockAllocation.create({
        data: {
          number,
          employeeId: body.employeeId,
          allocationDate: new Date(`${todayInIndia()}T00:00:00.000Z`),
          notes: body.notes,
          idempotencyKey,
          createdById: userId,
          // Stamped now, after the locks, so "made after this return" is exact (BR-09).
          createdAt: new Date(),
          items: {
            create: sortedItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          },
        },
        select: { id: true },
      });

      // 8. Move the stock, one movement per line.
      for (const item of sortedItems) {
        await moveStock(tx, {
          productId: item.productId,
          quantity: item.quantity,
          type: 'EMPLOYEE_ALLOCATION',
          from: { location: 'SHOP' },
          to: { location: 'EMPLOYEE', employeeId: body.employeeId },
          createdById: userId,
          reference: { allocationId: created.id },
        });
      }

      return { id: created.id, replayed: false };
    });
    return { allocation: await getAllocation(outcome.id), replayed: outcome.replayed };
  } catch (err) {
    // The database's unique key is the final guarantee. If two identical
    // requests somehow both got this far, the loser lands here and gets the
    // winner's result.
    if (isUniqueViolation(err)) {
      const existing = await existingByKey(prisma, idempotencyKey);
      if (existing) {
        assertSameRequest(existing, body);
        return { allocation: await getAllocation(existing.id), replayed: true };
      }
    }
    throw err;
  }
}

/**
 * Who still holds stock from an earlier day (BR-09): they hold something AND
 * some un-returned allocation (made after their last return, not cancelled) is
 * dated before today. Oldest first. With `employeeId`, only that person.
 *
 * The one place where this rule is written: allocating refuses with it, and
 * the dashboard lists with it.
 */
export async function findNotReturned(
  db: Tx | typeof prisma,
  employeeId?: string,
): Promise<NotReturnedDto[]> {
  const rows = await db.$queryRaw<
    { id: string; code: string; full_name: string; units: number; since: string }[]
  >`
    SELECT e.id, e.code, e.full_name, held.units, first.since::text AS since
      FROM employees e
      JOIN (SELECT employee_id, SUM(quantity)::int AS units FROM inventory_balances
             WHERE location = 'EMPLOYEE' GROUP BY employee_id) held ON held.employee_id = e.id
      JOIN LATERAL (
        SELECT MIN(a.allocation_date) AS since FROM stock_allocations a
         WHERE a.employee_id = e.id
           AND a.status = 'COMPLETED'
           AND a.created_at > COALESCE(
                 (SELECT MAX(r.created_at) FROM stock_returns r WHERE r.employee_id = e.id),
                 '-infinity'::timestamptz)) first ON TRUE
     WHERE held.units > 0
       AND first.since < ${todayInIndia()}::date
       AND (${employeeId ?? null}::uuid IS NULL OR e.id = ${employeeId ?? null}::uuid)
     ORDER BY first.since, e.full_name`;
  return rows.map((r) => ({
    employee: { id: r.id, code: r.code, fullName: r.full_name },
    unitsHeld: r.units,
    since: r.since,
  }));
}

/** Extra allocations on the same day are fine; stock from an earlier day is not. */
async function assertNoPreviousDayStock(tx: Tx, employeeId: string, name: string) {
  const [stale] = await findNotReturned(tx, employeeId);
  if (stale) {
    throw unprocessable('PREVIOUS_DAY_STOCK_UNRETURNED', `Record ${name}'s return first`, {
      employeeId,
      unitsHeld: stale.unitsHeld,
    });
  }
}

// ================================================================ cancel

const notCancellable = (message: string, details?: unknown) =>
  unprocessable('ALLOCATION_NOT_CANCELLABLE', message, details);

export async function cancelAllocation(
  id: string,
  body: CancelAllocationBody,
  userId: string,
): Promise<AllocationDto> {
  await prisma.$transaction(async (tx) => {
    const head = await tx.stockAllocation.findUnique({
      where: { id },
      select: { employeeId: true },
    });
    if (!head) throw notFound('Allocation not found');

    // Same lock order as allocating: the employee first.
    await tx.$queryRaw`SELECT id FROM employees WHERE id = ${head.employeeId}::uuid FOR UPDATE`;
    const current = await tx.$queryRaw<{ status: string; created_at: Date }[]>`
      SELECT status::text AS status, created_at FROM stock_allocations
       WHERE id = ${id}::uuid FOR UPDATE`;
    const alloc = current[0];
    if (!alloc) throw notFound('Allocation not found');

    // 1. Still COMPLETED?
    if (alloc.status !== 'COMPLETED') throw notCancellable('This allocation is already cancelled');

    // 2. No return recorded since (a return means the stock has been accounted for).
    const laterReturn = await tx.stockReturn.findFirst({
      where: { employeeId: head.employeeId, createdAt: { gt: alloc.created_at } },
      select: { number: true },
    });
    if (laterReturn) {
      throw notCancellable(
        `A return (${laterReturn.number}) was recorded after this allocation, so it can no longer be cancelled`,
      );
    }

    // 3. The employee still holds ALL of it, not counting what they entered as sold (BR-17).
    const items = await tx.stockAllocationItem.findMany({
      where: { allocationId: id },
      include: { product: { select: { name: true } } },
      orderBy: { productId: 'asc' },
    });
    const held = await lockBalances(
      tx,
      { location: 'EMPLOYEE', employeeId: head.employeeId },
      items.map((i) => i.productId),
    );
    const sold = await openSoldUnits(tx, head.employeeId);
    const left = (id: string) => (held.get(id) ?? 0) - (sold.get(id) ?? 0);
    const short = items
      .filter((i) => left(i.productId) < i.quantity)
      .map((i) => ({
        productId: i.productId,
        name: i.product.name,
        allocated: i.quantity,
        held: left(i.productId),
      }));
    if (short.length > 0) {
      throw notCancellable('The employee no longer holds all of this stock', { short });
    }

    // 4. Stock goes back to the shop; the original movements stay.
    for (const item of items) {
      await moveStock(tx, {
        productId: item.productId,
        quantity: item.quantity,
        type: 'STOCK_ADJUSTMENT',
        from: { location: 'EMPLOYEE', employeeId: head.employeeId },
        to: { location: 'SHOP' },
        createdById: userId,
        reference: { allocationId: id },
        notes: body.reason,
      });
    }

    await tx.stockAllocation.update({
      where: { id },
      data: {
        status: 'CANCELLED',
        cancelledById: userId,
        cancelledAt: new Date(),
        cancelReason: body.reason,
      },
    });
  });
  return getAllocation(id);
}

// ================================================================ read

export async function listAllocations(
  q: ListAllocationsQuery,
): Promise<Paginated<AllocationSummaryDto>> {
  const where: Prisma.StockAllocationWhereInput = {
    ...(q.employeeId && { employeeId: q.employeeId }),
    ...(q.status && { status: q.status }),
    // allocation_date is a calendar date, so plain date comparison is exact.
    ...((q.from || q.to) && {
      allocationDate: {
        ...(q.from && { gte: new Date(`${q.from}T00:00:00.000Z`) }),
        ...(q.to && { lte: new Date(`${q.to}T00:00:00.000Z`) }),
      },
    }),
  };
  const [rows, total] = await Promise.all([
    prisma.stockAllocation.findMany({
      where,
      include,
      orderBy: [{ allocationDate: q.order }, { number: q.order }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.stockAllocation.count({ where }),
  ]);
  return { items: rows.map(toSummary), page: q.page, pageSize: q.pageSize, total };
}

/** With `employeeId`, someone else's document counts as not found (BR-15). */
export async function getAllocation(id: string, employeeId?: string): Promise<AllocationDto> {
  const a = await prisma.stockAllocation.findFirst({ where: { id, employeeId }, include });
  if (!a) throw notFound('Allocation not found');
  return toDto(a);
}
