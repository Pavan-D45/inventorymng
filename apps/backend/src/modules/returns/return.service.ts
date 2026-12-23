/**
 * Daily return (US-22, US-23): the admin records what an employee brought back.
 *
 * The employee entered "unsold" per product; "sold" is worked out here
 * (sold = held - unsold, BR-10) and the employee ends up holding nothing
 * (BR-11). Same lock order as allocation, so the two cannot deadlock:
 *
 *   1. lock the EMPLOYEE row
 *   2. same Idempotency-Key already used?  -> return the first result
 *   3. what does the employee hold right now?  nothing -> NOTHING_TO_RETURN
 *   4. lock the products (prices must not change under us)
 *   5. does it match what the screen showed (heldSeen), for EVERY product?
 *      otherwise HELD_STOCK_CHANGED (optimistic concurrency, design 5.3)
 *   6. take the number, write the return and its lines (price NOW, BR-12)
 *   7. claim the sales the employee entered; a difference does not block (BR-20)
 *   8. move the stock: unsold back to the shop, sold out of the system
 */
import type { Paginated, ReturnDto, ReturnSummaryDto, SalesGapDto } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { formatCode, nextNumber } from '../../lib/counters.js';
import { isUniqueViolation } from '../../lib/db-errors.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { todayInIndia } from '../../lib/time.js';
import { moveStock } from '../inventory/inventory.service.js';
import { claimOpenSales } from '../sales/sale.service.js';
import type { CreateReturnBody, ListReturnsQuery } from './return.schema.js';

type Money = Prisma.Decimal;

const include = {
  employee: { select: { id: true, code: true, fullName: true } },
  items: { include: { product: { select: { name: true } } } },
  createdBy: { select: { id: true, login: true } },
  sales: { select: { productId: true, quantity: true, unitPrice: true } },
} satisfies Prisma.StockReturnInclude;

type Row = Prisma.StockReturnGetPayload<{ include: typeof include }>;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const money = (m: Money) => m.toFixed(2);
const sum = (rows: Row['items'], pick: (i: Row['items'][number]) => number) =>
  rows.reduce((total, i) => total + pick(i), 0);
const soldValueOf = (i: Row['items'][number]): Money => i.unitPrice.mul(i.soldQuantity);

const receivedFor = (sales: Row['sales']): Money =>
  sales.reduce<Money>((t, s) => t.add(s.unitPrice.mul(s.quantity)), new Prisma.Decimal(0));
const unitsIn = (sales: Row['sales']) => sales.reduce((n, s) => n + s.quantity, 0);

function toSummary(r: Row): ReturnSummaryDto {
  const value = r.items.reduce<Money>((t, i) => t.add(soldValueOf(i)), new Prisma.Decimal(0));
  return {
    id: r.id,
    number: r.number,
    returnDate: iso(r.returnDate),
    employee: r.employee,
    productCount: r.items.length,
    totalHeldUnits: sum(r.items, (i) => i.heldQuantity),
    totalUnsoldUnits: sum(r.items, (i) => i.unsoldQuantity),
    totalSoldUnits: sum(r.items, (i) => i.soldQuantity),
    totalSoldValue: money(value),
    totalEnteredSold: unitsIn(r.sales),
    totalReceived: money(receivedFor(r.sales)),
    notes: r.notes,
    createdAt: r.createdAt.toISOString(),
  };
}

function toDto(r: Row): ReturnDto {
  return {
    ...toSummary(r),
    items: r.items
      .map((i) => {
        const entered = r.sales.filter((s) => s.productId === i.productId);
        return {
          productId: i.productId,
          name: i.product.name,
          held: i.heldQuantity,
          unsold: i.unsoldQuantity,
          sold: i.soldQuantity,
          unitPrice: money(i.unitPrice),
          soldValue: money(soldValueOf(i)),
          enteredSold: unitsIn(entered),
          received: money(receivedFor(entered)),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name)),
    createdBy: r.createdBy,
  };
}

// ================================================================ create

export interface CreateResult {
  returned: ReturnDto;
  /** True when this was a repeat of an earlier request (same Idempotency-Key). */
  replayed: boolean;
}

type Existing = {
  id: string;
  employeeId: string;
  items: { productId: string; heldQuantity: number; unsoldQuantity: number }[];
};

const existingByKey = (db: Prisma.TransactionClient | typeof prisma, key: string) =>
  db.stockReturn.findUnique({
    where: { idempotencyKey: key },
    select: {
      id: true,
      employeeId: true,
      items: { select: { productId: true, heldQuantity: true, unsoldQuantity: true } },
    },
  });

/** Same key, same request: fine. Same key, different request: refuse. */
function assertSameRequest(existing: Existing, body: CreateReturnBody): void {
  const same =
    existing.employeeId === body.employeeId &&
    existing.items.length === body.items.length &&
    body.items.every((b) =>
      existing.items.some(
        (e) =>
          e.productId === b.productId &&
          e.heldQuantity === b.heldSeen &&
          e.unsoldQuantity === b.unsold,
      ),
    );
  if (!same) {
    throw conflict(
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different request',
    );
  }
}

interface HeldRow {
  productId: string;
  name: string;
  price: Money;
  held: number;
}

export async function createReturn(
  body: CreateReturnBody,
  idempotencyKey: string,
  userId: string,
): Promise<CreateResult> {
  try {
    // The finished document is read AFTER the transaction (see Stage 10, 3.5).
    const outcome = await prisma.$transaction(async (tx) => {
      // 1. Lock the employee: allocations, cancels and returns for this person take turns.
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM employees WHERE id = ${body.employeeId}::uuid FOR UPDATE`;
      if (locked.length === 0) {
        throw unprocessable('EMPLOYEE_NOT_FOUND', 'The chosen employee does not exist');
      }

      // 2. A repeat of an earlier request?
      const existing = await existingByKey(tx, idempotencyKey);
      if (existing) {
        assertSameRequest(existing, body);
        return { id: existing.id, replayed: true };
      }

      // 3. What does the employee hold right now?
      const balances = await tx.$queryRaw<{ product_id: string; quantity: number }[]>`
        SELECT product_id, quantity FROM inventory_balances
         WHERE location = 'EMPLOYEE' AND employee_id = ${body.employeeId}::uuid AND quantity > 0
         ORDER BY product_id`;
      if (balances.length === 0) {
        throw unprocessable(
          'NOTHING_TO_RETURN',
          'This employee holds no stock, so there is nothing to return',
        );
      }

      // 4. Lock the products (id order) and read names and the price NOW.
      const ids = balances.map((b) => b.product_id);
      const list = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
      const products = await tx.$queryRaw<{ id: string; name: string; price: Money }[]>(
        Prisma.sql`SELECT id, name, price FROM products WHERE id IN (${list}) ORDER BY id FOR SHARE`,
      );
      const byId = new Map(products.map((p) => [p.id, p]));
      const held: HeldRow[] = balances.map((b) => {
        const p = byId.get(b.product_id);
        if (!p) throw new Error(`Product ${b.product_id} vanished while locked`);
        return {
          productId: b.product_id,
          name: p.name,
          price: new Prisma.Decimal(p.price),
          held: b.quantity,
        };
      });

      // 5. The screen must have seen exactly this: every product, same numbers.
      const seen = new Map(body.items.map((i) => [i.productId, i]));
      const matches =
        seen.size === held.length && held.every((h) => seen.get(h.productId)?.heldSeen === h.held);
      if (!matches) {
        throw conflict(
          'HELD_STOCK_CHANGED',
          'The stock this employee holds has changed. Reload and count again',
          held.map((h) => ({ productId: h.productId, name: h.name, held: h.held })),
        );
      }

      // 6. The document. The number is taken last so a refusal never uses one up.
      const unsoldOf = new Map(body.items.map((i) => [i.productId, i.unsold]));
      const number = formatCode('RET', await nextNumber(tx, 'RET'), 6);
      const created = await tx.stockReturn.create({
        data: {
          number,
          employeeId: body.employeeId,
          returnDate: new Date(`${todayInIndia()}T00:00:00.000Z`),
          notes: body.notes,
          idempotencyKey,
          createdById: userId,
          // Stamped now, after the locks, so "made after this return" is exact (BR-09, cancel).
          createdAt: new Date(),
          items: {
            create: held.map((h) => {
              const unsold = unsoldOf.get(h.productId) ?? 0;
              return {
                productId: h.productId,
                heldQuantity: h.held,
                unsoldQuantity: unsold,
                soldQuantity: h.held - unsold,
                unitPrice: h.price,
              };
            }),
          },
        },
        select: { id: true },
      });

      // 7. The sales entered so far belong to this return and are final now (BR-19).
      await claimOpenSales(tx, body.employeeId, created.id);

      // 8. Move the stock, one or two movements per line, in product-id order.
      for (const h of held) {
        const unsold = unsoldOf.get(h.productId) ?? 0;
        const sold = h.held - unsold;
        const from = { location: 'EMPLOYEE', employeeId: body.employeeId } as const;
        const reference = { returnId: created.id };
        if (unsold > 0) {
          await moveStock(tx, {
            productId: h.productId,
            quantity: unsold,
            type: 'EMPLOYEE_RETURN',
            from,
            to: { location: 'SHOP' },
            createdById: userId,
            reference,
          });
        }
        if (sold > 0) {
          await moveStock(tx, {
            productId: h.productId,
            quantity: sold,
            type: 'EMPLOYEE_SALE',
            from,
            to: { location: 'EXTERNAL' },
            createdById: userId,
            reference,
          });
        }
      }
      return { id: created.id, replayed: false };
    });
    return { returned: await getReturn(outcome.id), replayed: outcome.replayed };
  } catch (err) {
    // The unique key is the final guarantee: a twin that slipped past gets the winner's result.
    if (isUniqueViolation(err)) {
      const existing = await existingByKey(prisma, idempotencyKey);
      if (existing) {
        assertSameRequest(existing, body);
        return { returned: await getReturn(existing.id), replayed: true };
      }
    }
    throw err;
  }
}

// ================================================================ read

export async function listReturns(q: ListReturnsQuery): Promise<Paginated<ReturnSummaryDto>> {
  const where: Prisma.StockReturnWhereInput = {
    ...(q.employeeId && { employeeId: q.employeeId }),
    ...((q.from || q.to) && {
      returnDate: {
        ...(q.from && { gte: new Date(`${q.from}T00:00:00.000Z`) }),
        ...(q.to && { lte: new Date(`${q.to}T00:00:00.000Z`) }),
      },
    }),
  };
  const [rows, total] = await Promise.all([
    prisma.stockReturn.findMany({
      where,
      include,
      orderBy: [{ returnDate: q.order }, { number: q.order }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.stockReturn.count({ where }),
  ]);
  return { items: rows.map(toSummary), page: q.page, pageSize: q.pageSize, total };
}

/** With `employeeId`, someone else's document counts as not found (BR-15). */
export async function getReturn(id: string, employeeId?: string): Promise<ReturnDto> {
  const r = await prisma.stockReturn.findFirst({ where: { id, employeeId }, include });
  if (!r) throw notFound('Return not found');
  return toDto(r);
}

/** Returns since that date where the sales entered do not match the count (BR-20), newest first. */
export async function listSalesGaps(from: string): Promise<SalesGapDto[]> {
  const rows = await prisma.stockReturn.findMany({
    where: { returnDate: { gte: new Date(`${from}T00:00:00.000Z`) } },
    include,
    orderBy: { number: 'desc' },
  });
  return rows.flatMap((r) => {
    let missingUnits = 0;
    let extraUnits = 0;
    let missingValue: Money = new Prisma.Decimal(0);
    for (const i of r.items) {
      const entered = unitsIn(r.sales.filter((s) => s.productId === i.productId));
      const missing = i.soldQuantity - entered;
      if (missing > 0) {
        missingUnits += missing;
        missingValue = missingValue.add(i.unitPrice.mul(missing));
      } else {
        extraUnits -= missing;
      }
    }
    if (missingUnits === 0 && extraUnits === 0) return [];
    return {
      returnId: r.id,
      number: r.number,
      returnDate: iso(r.returnDate),
      employee: r.employee,
      missingUnits,
      missingValue: money(missingValue),
      extraUnits,
    };
  });
}
