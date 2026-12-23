/**
 * Sales and payments (US-26 to US-28): what an employee sold and how the
 * customer paid.
 *
 * A sale does NOT move stock (BR-20). The evening return does, and it claims
 * the employee's open sales (sets return_id). So a sale is one of:
 *
 *   open       can still be cancelled, counts against what the employee holds
 *   cancelled  stays visible, counts for nothing
 *   returned   covered by a return, final
 *
 * Everything that reads or changes a person's open sales first locks the
 * EMPLOYEE row, like allocations and returns do. So they take turns, and a sale
 * is either in the return or refused, never lost in between.
 */
import type { AmountByMethod, Paginated, SaleDto, SalesSummaryDto } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { PaymentMethod } from '../../generated/prisma/enums.js';
import { isUniqueViolation } from '../../lib/db-errors.js';
import { conflict, notFound, unprocessable } from '../../lib/errors.js';
import { todayInIndia } from '../../lib/time.js';
import type {
  CancelSaleBody,
  CreateSaleBody,
  ListSalesQuery,
  SalesSummaryQuery,
} from './sale.schema.js';

type Db = Prisma.TransactionClient | typeof prisma;

const include = {
  employee: { select: { id: true, code: true, fullName: true } },
  product: { select: { id: true, name: true } },
  stockReturn: { select: { id: true, number: true } },
} satisfies Prisma.SaleInclude;

type Row = Prisma.SaleGetPayload<{ include: typeof include }>;

const calendarDate = (day: string) => new Date(`${day}T00:00:00.000Z`);

const toDto = (s: Row): SaleDto => ({
  id: s.id,
  saleDate: s.saleDate.toISOString().slice(0, 10),
  createdAt: s.createdAt.toISOString(),
  employee: s.employee,
  product: s.product,
  quantity: s.quantity,
  unitPrice: s.unitPrice.toFixed(2),
  amount: s.unitPrice.mul(s.quantity).toFixed(2),
  paymentMethod: s.paymentMethod,
  cancelledAt: s.cancelledAt?.toISOString() ?? null,
  cancelReason: s.cancelReason,
  return: s.stockReturn,
});

const open = { returnId: null, cancelledAt: null } satisfies Prisma.SaleWhereInput;

/** Units per product that this employee entered as sold and no return covers yet. */
export async function openSoldUnits(db: Db, employeeId: string): Promise<Map<string, number>> {
  const rows = await db.sale.groupBy({
    by: ['productId'],
    where: { employeeId, ...open },
    _sum: { quantity: true },
  });
  return new Map(rows.map((r) => [r.productId, r._sum.quantity ?? 0]));
}

/** The return now covers every open sale of this employee. The caller holds the employee lock. */
export async function claimOpenSales(
  tx: Prisma.TransactionClient,
  employeeId: string,
  returnId: string,
): Promise<void> {
  await tx.sale.updateMany({ where: { employeeId, ...open }, data: { returnId } });
}

const lockEmployee = (tx: Prisma.TransactionClient, id: string) =>
  tx.$queryRaw`SELECT id FROM employees WHERE id = ${id}::uuid FOR UPDATE`;

// ================================================================ create

/** Same key and same sale: its id. Same key, anything else: refuse, and say nothing about it. */
async function findRepeat(
  db: Db,
  key: string,
  employeeId: string,
  body: CreateSaleBody,
): Promise<string | null> {
  const s = await db.sale.findUnique({ where: { idempotencyKey: key } });
  if (!s) return null;
  const same =
    s.employeeId === employeeId &&
    s.productId === body.productId &&
    s.quantity === body.quantity &&
    s.paymentMethod === body.paymentMethod &&
    s.unitPrice.equals(body.priceSeen);
  if (!same) {
    throw conflict(
      'IDEMPOTENCY_KEY_REUSED',
      'This Idempotency-Key was already used for a different request',
    );
  }
  return s.id;
}

export async function createSale(
  employeeId: string,
  body: CreateSaleBody,
  idempotencyKey: string,
): Promise<{ sale: SaleDto; replayed: boolean }> {
  try {
    const outcome = await prisma.$transaction(async (tx) => {
      await lockEmployee(tx, employeeId);

      const repeat = await findRepeat(tx, idempotencyKey, employeeId, body);
      if (repeat) return { id: repeat, replayed: true };

      // The price must not change between this check and the save.
      const [product] = await tx.$queryRaw<{ name: string; price: Prisma.Decimal }[]>`
        SELECT name, price FROM products WHERE id = ${body.productId}::uuid FOR SHARE`;
      const balance = await tx.inventoryBalance.findFirst({
        where: { location: 'EMPLOYEE', employeeId, productId: body.productId },
        select: { quantity: true },
      });
      const held = balance?.quantity ?? 0;
      const left = held - ((await openSoldUnits(tx, employeeId)).get(body.productId) ?? 0);
      if (!product || left < body.quantity) {
        const name = product?.name ?? 'such product';
        throw unprocessable(
          'NOT_ENOUGH_HELD',
          held === 0
            ? `You hold no ${name} to sell`
            : left === 0
              ? `You have already entered every ${name} you hold as sold`
              : `You have only ${left} ${name} left to sell`,
          { productId: body.productId, left },
        );
      }

      const price = new Prisma.Decimal(product.price);
      if (!price.equals(body.priceSeen)) {
        throw conflict(
          'PRICE_CHANGED',
          `The price of ${product.name} is now ₹${price.toFixed(2)}. Check the amount and save again`,
          { productId: body.productId, price: price.toFixed(2) },
        );
      }

      const created = await tx.sale.create({
        data: {
          employeeId,
          productId: body.productId,
          saleDate: calendarDate(todayInIndia()),
          quantity: body.quantity,
          unitPrice: price,
          paymentMethod: body.paymentMethod,
          idempotencyKey,
          createdAt: new Date(),
        },
        select: { id: true },
      });
      return { id: created.id, replayed: false };
    });
    return { sale: await getSale(outcome.id), replayed: outcome.replayed };
  } catch (err) {
    // The unique key is the final guarantee, e.g. for two different employees.
    if (isUniqueViolation(err)) {
      const repeat = await findRepeat(prisma, idempotencyKey, employeeId, body);
      if (repeat) return { sale: await getSale(repeat), replayed: true };
    }
    throw err;
  }
}

// ================================================================ cancel

export async function cancelSale(
  id: string,
  employeeId: string,
  body: CancelSaleBody,
): Promise<SaleDto> {
  await prisma.$transaction(async (tx) => {
    await lockEmployee(tx, employeeId);
    // Someone else's sale counts as not found (BR-15).
    const sale = await tx.sale.findFirst({
      where: { id, employeeId },
      select: { cancelledAt: true, stockReturn: { select: { number: true } } },
    });
    if (!sale) throw notFound('Sale not found');
    if (sale.cancelledAt) {
      throw unprocessable('SALE_NOT_CANCELLABLE', 'This sale is already cancelled');
    }
    if (sale.stockReturn) {
      throw unprocessable(
        'SALE_NOT_CANCELLABLE',
        `The return ${sale.stockReturn.number} already covers this sale, so it can no longer be cancelled`,
      );
    }
    await tx.sale.update({
      where: { id },
      data: { cancelledAt: new Date(), cancelReason: body.reason },
    });
  });
  return getSale(id);
}

// ================================================================ read

async function getSale(id: string): Promise<SaleDto> {
  return toDto(await prisma.sale.findUniqueOrThrow({ where: { id }, include }));
}

export async function listSales(q: ListSalesQuery): Promise<Paginated<SaleDto>> {
  const where: Prisma.SaleWhereInput = {
    ...(q.employeeId && { employeeId: q.employeeId }),
    ...(q.paymentMethod && { paymentMethod: q.paymentMethod }),
    ...((q.from || q.to) && {
      saleDate: {
        ...(q.from && { gte: calendarDate(q.from) }),
        ...(q.to && { lte: calendarDate(q.to) }),
      },
    }),
  };
  const [rows, total] = await Promise.all([
    prisma.sale.findMany({
      where,
      include,
      orderBy: [{ createdAt: q.order }, { id: q.order }],
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
    }),
    prisma.sale.count({ where }),
  ]);
  return { items: rows.map(toDto), page: q.page, pageSize: q.pageSize, total };
}

const noMoney = (): Record<PaymentMethod, Prisma.Decimal> => ({
  CASH: new Prisma.Decimal(0),
  UPI: new Prisma.Decimal(0),
  CARD: new Prisma.Decimal(0),
  BANK_TRANSFER: new Prisma.Decimal(0),
});
const asText = (m: ReturnType<typeof noMoney>): AmountByMethod => ({
  CASH: m.CASH.toFixed(2),
  UPI: m.UPI.toFixed(2),
  CARD: m.CARD.toFixed(2),
  BANK_TRANSFER: m.BANK_TRANSFER.toFixed(2),
});
const sum = (m: ReturnType<typeof noMoney>) =>
  m.CASH.add(m.UPI).add(m.CARD).add(m.BANK_TRANSFER).toFixed(2);

/** Money received in a period. The database adds up; cancelled sales do not count. */
export async function summariseSales(q: SalesSummaryQuery): Promise<SalesSummaryDto> {
  const rows = await prisma.$queryRaw<
    {
      id: string;
      code: string;
      full_name: string;
      method: PaymentMethod;
      units: number;
      amount: Prisma.Decimal;
    }[]
  >`
    SELECT e.id, e.code, e.full_name, s.payment_method::text AS method,
           SUM(s.quantity)::int AS units, SUM(s.quantity * s.unit_price) AS amount
      FROM sales s JOIN employees e ON e.id = s.employee_id
     WHERE s.cancelled_at IS NULL
       AND (${q.employeeId ?? null}::uuid IS NULL OR s.employee_id = ${q.employeeId ?? null}::uuid)
       AND (${q.from ?? null}::date IS NULL OR s.sale_date >= ${q.from ?? null}::date)
       AND (${q.to ?? null}::date IS NULL OR s.sale_date <= ${q.to ?? null}::date)
     GROUP BY e.id, e.code, e.full_name, s.payment_method`;

  const all = noMoney();
  const people = new Map<
    string,
    {
      employee: { id: string; code: string; fullName: string };
      units: number;
      money: ReturnType<typeof noMoney>;
    }
  >();
  for (const r of rows) {
    const person = people.get(r.id) ?? {
      employee: { id: r.id, code: r.code, fullName: r.full_name },
      units: 0,
      money: noMoney(),
    };
    person.units += r.units;
    person.money[r.method] = new Prisma.Decimal(r.amount);
    all[r.method] = all[r.method].add(r.amount);
    people.set(r.id, person);
  }
  return {
    total: sum(all),
    units: rows.reduce((n, r) => n + r.units, 0),
    byMethod: asText(all),
    byEmployee: [...people.values()]
      .map((p) => ({
        employee: p.employee,
        total: sum(p.money),
        units: p.units,
        byMethod: asText(p.money),
      }))
      .sort(
        (a, b) =>
          Number(b.total) - Number(a.total) || a.employee.code.localeCompare(b.employee.code),
      ),
  };
}
