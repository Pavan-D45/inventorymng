/**
 * Acceptance tests for the daily return, written BEFORE the code.
 *   US-22 record a return   US-23 list and open
 * plus BR-10 (cover everything held), BR-11 (holds nothing afterwards),
 * BR-12 (price at that moment), BR-14 (save once).
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { todayInIndia } from '../src/lib/time.js';
import { moveStock } from '../src/modules/inventory/inventory.service.js';
import { adminToken, employeeToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';
import { auditLedger } from './helpers/ledger-audit.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof adminToken>>;
let categoryId: string;
let empSeq = 0;

beforeEach(async () => {
  await resetDatabase();
  empSeq = 0;
  admin = await adminToken();
  categoryId = (await prisma.category.create({ data: { name: 'Phones' } })).id;
});
afterAll(() => prisma.$disconnect());

// ---------- helpers ----------
const product = (name: string, price = '1000.00') =>
  prisma.product.create({ data: { name, categoryId, price } });

const employee = (name = 'Ravi Kumar') => {
  empSeq += 1;
  return prisma.employee.create({
    data: {
      code: `EMP-000${empSeq}`,
      fullName: name,
      phone: `900000000${empSeq}`,
      joinedOn: new Date('2026-01-01'),
    },
  });
};

const stockShop = (productId: string, quantity: number) =>
  prisma.$transaction((tx) =>
    moveStock(tx, {
      productId,
      quantity,
      type: 'STOCK_RECEIVED',
      from: { location: 'EXTERNAL' },
      to: { location: 'SHOP' },
      createdById: admin.user.id,
    }),
  );

const shopOf = async (productId: string) =>
  (await prisma.inventoryBalance.findFirst({ where: { productId, location: 'SHOP' } }))?.quantity ??
  0;
const heldBy = async (employeeId: string, productId: string) =>
  (await prisma.inventoryBalance.findFirst({ where: { productId, employeeId } }))?.quantity ?? 0;

/** Gives stock to an employee through the real allocation endpoint. */
async function give(employeeId: string, ...lines: [string, number][]) {
  const res = await request(app)
    .post('/api/v1/allocations')
    .set(admin.header)
    .set('Idempotency-Key', randomUUID())
    .send({ employeeId, items: lines.map(([productId, quantity]) => ({ productId, quantity })) });
  expect(res.status).toBe(201);
  return res.body as { id: string };
}

const lines = (...e: [string, number, number][]) =>
  e.map(([productId, heldSeen, unsold]) => ({ productId, heldSeen, unsold }));

const doReturn = (
  employeeId: string,
  list: object[],
  opts: { key?: string | null; notes?: string; headers?: Record<string, string> } = {},
) => {
  const req = request(app)
    .post('/api/v1/returns')
    .set(opts.headers ?? admin.header);
  const key = opts.key === undefined ? randomUUID() : opts.key;
  if (key !== null) req.set('Idempotency-Key', key);
  return req.send({
    employeeId,
    items: list,
    ...(opts.notes !== undefined && { notes: opts.notes }),
  });
};

const get = (path: string, h: Record<string, string> = admin.header) =>
  request(app).get(`/api/v1${path}`).set(h);

/** Makes the employee's allocation look like it happened `days` days ago. */
async function backdate(allocationId: string, days: number) {
  const d = new Date(`${todayInIndia()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  await prisma.stockAllocation.update({
    where: { id: allocationId },
    data: { allocationDate: d, createdAt: new Date(Date.now() - days * 86_400_000) },
  });
}

// ---------- tests ----------
describe('access rules', () => {
  it('refuses no token (401) and an employee token (403) on every route', async () => {
    const emp = await employeeToken();
    const id = '019b0000-0000-7000-8000-000000000000';
    const calls: [string, string][] = [
      ['post', '/returns'],
      ['get', '/returns'],
      ['get', `/returns/${id}`],
    ];
    for (const [method, path] of calls) {
      const r = request(app) as unknown as Record<string, (p: string) => request.Test>;
      expect((await r[method]!(`/api/v1${path}`)).status).toBe(401);
      expect((await r[method]!(`/api/v1${path}`).set(emp.header)).status).toBe(403);
    }
  });
});

describe('US-22 record a daily return', () => {
  it('the worked example: holds 30, shop 70, 8 unsold -> shop 78, holds 0 (BR-11), sold 22, RET-000001', async () => {
    const phone = await product('Phone X', '14999.00');
    const ravi = await employee();
    await stockShop(phone.id, 100);
    await give(ravi.id, [phone.id, 30]);
    expect(await shopOf(phone.id)).toBe(70);

    const res = await doReturn(ravi.id, lines([phone.id, 30, 8]), { notes: 'Evening' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      number: 'RET-000001',
      returnDate: todayInIndia(),
      notes: 'Evening',
      employee: { id: ravi.id, code: ravi.code, fullName: 'Ravi Kumar' },
      items: [
        {
          productId: phone.id,
          name: 'Phone X',
          held: 30,
          unsold: 8,
          sold: 22,
          unitPrice: '14999.00',
          soldValue: '329978.00',
        },
      ],
      productCount: 1,
      totalHeldUnits: 30,
      totalUnsoldUnits: 8,
      totalSoldUnits: 22,
      totalSoldValue: '329978.00',
    });
    expect(await shopOf(phone.id)).toBe(78);
    expect(await heldBy(ravi.id, phone.id)).toBe(0);
    expect(await auditLedger()).toEqual([]);
  });

  it('writes a movement per line: unsold goes back to the shop, sold leaves the system', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 30]);

    const res = await doReturn(ravi.id, lines([phone.id, 30, 8]));
    const moves = await prisma.stockMovement.findMany({
      where: { returnId: res.body.id },
      orderBy: { movementType: 'asc' },
    });

    expect(moves.map((m) => [m.movementType, m.quantity])).toEqual([
      ['EMPLOYEE_RETURN', 8],
      ['EMPLOYEE_SALE', 22],
    ]);
    expect(moves.every((m) => m.createdById === admin.user.id)).toBe(true);
    expect(await auditLedger()).toEqual([]);
  });

  it('sold everything: no return movement, the shop is unchanged', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 10]);

    const res = await doReturn(ravi.id, lines([phone.id, 10, 0]));

    expect(res.status).toBe(201);
    expect(res.body.totalSoldUnits).toBe(10);
    expect(await shopOf(phone.id)).toBe(40);
    expect(await prisma.stockMovement.count({ where: { movementType: 'EMPLOYEE_RETURN' } })).toBe(
      0,
    );
    expect(await auditLedger()).toEqual([]);
  });

  it('sold nothing: no sale movement, everything is back in the shop, value 0.00', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 10]);

    const res = await doReturn(ravi.id, lines([phone.id, 10, 10]));

    expect(res.status).toBe(201);
    expect(res.body.totalSoldUnits).toBe(0);
    expect(res.body.totalSoldValue).toBe('0.00');
    expect(await shopOf(phone.id)).toBe(50);
    expect(await prisma.stockMovement.count({ where: { movementType: 'EMPLOYEE_SALE' } })).toBe(0);
    expect(await auditLedger()).toEqual([]);
  });

  it('handles several products and adds up the totals', async () => {
    const phone = await product('Phone X', '10000.00');
    const cable = await product('Cable', '250.50');
    const ravi = await employee();
    await stockShop(phone.id, 20);
    await stockShop(cable.id, 100);
    await give(ravi.id, [phone.id, 5], [cable.id, 40]);

    const res = await doReturn(ravi.id, lines([phone.id, 5, 2], [cable.id, 40, 15]));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      productCount: 2,
      totalHeldUnits: 45,
      totalUnsoldUnits: 17,
      totalSoldUnits: 28,
      // 3 x 10000.00 + 25 x 250.50
      totalSoldValue: '36262.50',
    });
    expect(await shopOf(cable.id)).toBe(75);
    expect(await auditLedger()).toEqual([]);
  });

  it('has no way to edit or delete a saved return (BR-13)', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 100);
    await give(ravi.id, [p.id, 5]);
    const r = (await doReturn(ravi.id, lines([p.id, 5, 2]))).body;

    for (const method of ['patch', 'put', 'delete'] as const) {
      const res = await request(app)
        [method](`/api/v1/returns/${r.id}`)
        .set(admin.header)
        .send({ items: [{ productId: p.id, heldSeen: 5, unsold: 5 }] });
      expect(res.status).toBe(404);
    }
    expect((await get(`/returns/${r.id}`)).body).toEqual(r);
  });

  it('numbers returns in order', async () => {
    const phone = await product('Phone X');
    const a = await employee('Ravi');
    const b = await employee('Sita');
    await stockShop(phone.id, 50);
    await give(a.id, [phone.id, 5]);
    await give(b.id, [phone.id, 5]);

    const first = await doReturn(a.id, lines([phone.id, 5, 1]));
    const second = await doReturn(b.id, lines([phone.id, 5, 1]));

    expect([first.body.number, second.body.number]).toEqual(['RET-000001', 'RET-000002']);
  });

  it('keeps the price at that moment; a later price change does not alter it (BR-12)', async () => {
    const phone = await product('Phone X', '1000.00');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 10]);
    await prisma.product.update({ where: { id: phone.id }, data: { price: '1200.00' } });

    const res = await doReturn(ravi.id, lines([phone.id, 10, 4]));
    expect(res.body.items[0].unitPrice).toBe('1200.00');
    expect(res.body.totalSoldValue).toBe('7200.00');

    await prisma.product.update({ where: { id: phone.id }, data: { price: '9999.00' } });
    const again = await get(`/returns/${res.body.id}`);
    expect(again.body.items[0].unitPrice).toBe('1200.00');
    expect(again.body.totalSoldValue).toBe('7200.00');
  });

  it('refuses when the employee holds nothing, and does not use up a number', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    const sita = await employee('Sita');
    await stockShop(phone.id, 50);

    const empty = await doReturn(ravi.id, lines([phone.id, 1, 0]));
    expect(empty.status).toBe(422);
    expect(empty.body.error.code).toBe('NOTHING_TO_RETURN');

    await give(sita.id, [phone.id, 3]);
    const ok = await doReturn(sita.id, lines([phone.id, 3, 1]));
    expect(ok.body.number).toBe('RET-000001');
  });

  it('refuses an unknown employee with 422 EMPLOYEE_NOT_FOUND', async () => {
    const phone = await product('Phone X');
    const res = await doReturn(randomUUID(), lines([phone.id, 1, 0]));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('EMPLOYEE_NOT_FOUND');
  });

  it('rejects the idempotency key when missing or malformed', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    const missing = await doReturn(ravi.id, lines([phone.id, 1, 0]), { key: null });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const bad = await doReturn(ravi.id, lines([phone.id, 1, 0]), { key: 'short' });
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe('IDEMPOTENCY_KEY_INVALID');
  });

  it.each([
    ['no lines', () => []],
    [
      'the same product twice',
      (p: string) => [
        { productId: p, heldSeen: 5, unsold: 1 },
        { productId: p, heldSeen: 5, unsold: 2 },
      ],
    ],
    ['negative unsold', (p: string) => [{ productId: p, heldSeen: 5, unsold: -1 }]],
    ['fractional unsold', (p: string) => [{ productId: p, heldSeen: 5, unsold: 1.5 }]],
    ['heldSeen of zero', (p: string) => [{ productId: p, heldSeen: 0, unsold: 0 }]],
    ['unsold above heldSeen', (p: string) => [{ productId: p, heldSeen: 5, unsold: 6 }]],
    ['a product id that is not an id', () => [{ productId: 'abc', heldSeen: 5, unsold: 1 }]],
  ])('rejects %s with 400', async (_name, build) => {
    const phone = await product('Phone X');
    const ravi = await employee();
    const res = await doReturn(ravi.id, build(phone.id));
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects notes that are too long and an employee id that is not an id', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    const long = await doReturn(ravi.id, lines([phone.id, 1, 0]), { notes: 'x'.repeat(301) });
    expect(long.status).toBe(400);
    const bad = await doReturn('nope', lines([phone.id, 1, 0]));
    expect(bad.status).toBe(400);
  });
});

describe('holdings changed since the screen loaded (BR-10, optimistic check)', () => {
  it('refuses when heldSeen does not match, and shows the current holdings', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 100);
    await give(ravi.id, [phone.id, 30]);

    const res = await doReturn(ravi.id, lines([phone.id, 20, 5]));

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('HELD_STOCK_CHANGED');
    expect(res.body.error.details).toEqual([{ productId: phone.id, name: 'Phone X', held: 30 }]);
    expect(await heldBy(ravi.id, phone.id)).toBe(30);
    expect(await prisma.stockReturn.count()).toBe(0);
  });

  it('refuses when more stock was allocated after the screen was opened', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 100);
    await give(ravi.id, [phone.id, 30]);
    // the screen showed 30 ... then another admin allocated 10 more
    await give(ravi.id, [phone.id, 10]);

    const res = await doReturn(ravi.id, lines([phone.id, 30, 5]));

    expect(res.status).toBe(409);
    expect(res.body.error.details[0].held).toBe(40);
    expect(await heldBy(ravi.id, phone.id)).toBe(40);
    expect(await auditLedger()).toEqual([]);
  });

  it('refuses when the list leaves out a product the employee holds (return covers everything)', async () => {
    const phone = await product('Phone X');
    const cable = await product('Cable');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await stockShop(cable.id, 50);
    await give(ravi.id, [phone.id, 5], [cable.id, 7]);

    const res = await doReturn(ravi.id, lines([phone.id, 5, 1]));

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('HELD_STOCK_CHANGED');
    expect(res.body.error.details).toHaveLength(2);
    expect(await heldBy(ravi.id, cable.id)).toBe(7);
  });

  it('refuses when the list includes a product the employee does not hold', async () => {
    const phone = await product('Phone X');
    const cable = await product('Cable');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 5]);

    const res = await doReturn(ravi.id, lines([phone.id, 5, 1], [cable.id, 3, 0]));

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('HELD_STOCK_CHANGED');
    expect(await heldBy(ravi.id, phone.id)).toBe(5);
  });
});

describe('save once (BR-14)', () => {
  it('the same key twice returns the original and moves stock once', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 10]);
    const key = randomUUID();

    const first = await doReturn(ravi.id, lines([phone.id, 10, 4]), { key });
    const second = await doReturn(ravi.id, lines([phone.id, 10, 4]), { key });

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.headers['idempotent-replayed']).toBe('true');
    expect(second.body.id).toBe(first.body.id);
    expect(await shopOf(phone.id)).toBe(44);
    expect(await prisma.stockReturn.count()).toBe(1);
    expect(await auditLedger()).toEqual([]);
  });

  it('refuses the same key used for a different request', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 10]);
    const key = randomUUID();

    await doReturn(ravi.id, lines([phone.id, 10, 4]), { key });
    const other = await doReturn(ravi.id, lines([phone.id, 10, 5]), { key });

    expect(other.status).toBe(409);
    expect(other.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('six identical requests at the same moment create exactly one return', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 10]);
    const key = randomUUID();

    const results = await Promise.all(
      Array.from({ length: 6 }, () => doReturn(ravi.id, lines([phone.id, 10, 4]), { key })),
    );

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    expect(results.filter((r) => r.status === 200)).toHaveLength(5);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(await shopOf(phone.id)).toBe(44);
    expect(await prisma.stockReturn.count()).toBe(1);
    expect(await auditLedger()).toEqual([]);
  });

  it('two different requests at the same moment: one saves, the other finds nothing to return', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 50);
    await give(ravi.id, [phone.id, 10]);

    const results = await Promise.all([
      doReturn(ravi.id, lines([phone.id, 10, 4])),
      doReturn(ravi.id, lines([phone.id, 10, 4])),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    // The loser must be told the truth ("nothing left to return"), not a stock error.
    const loser = results.find((r) => r.status === 422);
    expect(loser?.body.error.code).toBe('NOTHING_TO_RETURN');
    expect(await shopOf(phone.id)).toBe(44);
    expect(await auditLedger()).toEqual([]);
  });
});

describe('concurrency', () => {
  it('return racing an extra allocation never loses or invents stock', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 1000);

    for (let round = 0; round < 15; round++) {
      await give(ravi.id, [phone.id, 10]);
      const [ret, alloc] = await Promise.all([
        doReturn(ravi.id, lines([phone.id, 10, 3])),
        request(app)
          .post('/api/v1/allocations')
          .set(admin.header)
          .set('Idempotency-Key', randomUUID())
          .send({ employeeId: ravi.id, items: [{ productId: phone.id, quantity: 5 }] }),
      ]);
      expect(alloc.status).toBe(201);
      const held = await heldBy(ravi.id, phone.id);
      if (ret.status === 201) {
        // the return really happened first: it was stamped before the allocation
        expect(Date.parse(ret.body.createdAt)).toBeLessThanOrEqual(
          Date.parse(alloc.body.createdAt),
        );
        // return first, allocation second: only the 5 new units remain
        expect(held).toBe(5);
      } else {
        // allocation first: the return saw 15, not 10, and was refused
        expect(ret.status).toBe(409);
        expect(held).toBe(15);
      }
      expect(await auditLedger()).toEqual([]);
      // empty the employee for the next round
      await doReturn(ravi.id, lines([phone.id, held, 0]));
    }
  });

  it('many employees returning at once: every return saved, the audit stays clean', async () => {
    const a = await product('A');
    const b = await product('B');
    await stockShop(a.id, 500);
    await stockShop(b.id, 500);
    const people = await Promise.all(Array.from({ length: 8 }, (_, i) => employee(`Emp ${i}`)));
    for (const p of people) await give(p.id, [a.id, 10], [b.id, 6]);

    const results = await Promise.all(
      people.map((p) => doReturn(p.id, lines([a.id, 10, 4], [b.id, 6, 2]))),
    );

    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await shopOf(a.id)).toBe(500 - 80 + 32);
    expect(await shopOf(b.id)).toBe(500 - 48 + 16);
    expect(await auditLedger()).toEqual([]);
  });
});

describe('after a return', () => {
  it("clears BR-09: yesterday's stock returned, so a new allocation is allowed", async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 100);
    const old = await give(ravi.id, [phone.id, 10]);
    await backdate(old.id, 1);

    const blocked = await request(app)
      .post('/api/v1/allocations')
      .set(admin.header)
      .set('Idempotency-Key', randomUUID())
      .send({ employeeId: ravi.id, items: [{ productId: phone.id, quantity: 5 }] });
    expect(blocked.body.error.code).toBe('PREVIOUS_DAY_STOCK_UNRETURNED');

    expect((await doReturn(ravi.id, lines([phone.id, 10, 3]))).status).toBe(201);

    const allowed = await request(app)
      .post('/api/v1/allocations')
      .set(admin.header)
      .set('Idempotency-Key', randomUUID())
      .send({ employeeId: ravi.id, items: [{ productId: phone.id, quantity: 5 }] });
    expect(allowed.status).toBe(201);
    expect(await auditLedger()).toEqual([]);
  });

  it('the allocation can no longer be cancelled', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 100);
    const alloc = await give(ravi.id, [phone.id, 10]);
    await doReturn(ravi.id, lines([phone.id, 10, 3]));

    const res = await request(app)
      .post(`/api/v1/allocations/${alloc.id}/cancel`)
      .set(admin.header)
      .send({ reason: 'oops' });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ALLOCATION_NOT_CANCELLABLE');
  });
});

describe('US-23 list and open returns', () => {
  async function seedTwo() {
    const phone = await product('Phone X', '1000.00');
    const ravi = await employee('Ravi');
    const sita = await employee('Sita');
    await stockShop(phone.id, 100);
    await give(ravi.id, [phone.id, 10]);
    await give(sita.id, [phone.id, 20]);
    const r1 = await doReturn(ravi.id, lines([phone.id, 10, 4]));
    const r2 = await doReturn(sita.id, lines([phone.id, 20, 5]));
    return { phone, ravi, sita, r1: r1.body, r2: r2.body };
  }

  it('lists newest first with totals and no lines', async () => {
    const { ravi, sita } = await seedTwo();
    const res = await get('/returns');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 25, total: 2 });
    expect(res.body.items.map((r: { number: string }) => r.number)).toEqual([
      'RET-000002',
      'RET-000001',
    ]);
    expect(res.body.items[0]).toMatchObject({
      employee: { id: sita.id, fullName: 'Sita' },
      productCount: 1,
      totalHeldUnits: 20,
      totalUnsoldUnits: 5,
      totalSoldUnits: 15,
      totalSoldValue: '15000.00',
    });
    expect(res.body.items[0].items).toBeUndefined();
    expect(res.body.items[1].employee.id).toBe(ravi.id);
  });

  it('filters by employee and by date range', async () => {
    const { ravi, r1 } = await seedTwo();
    const byEmployee = await get(`/returns?employeeId=${ravi.id}`);
    expect(byEmployee.body.items.map((r: { id: string }) => r.id)).toEqual([r1.id]);

    const today = todayInIndia();
    expect((await get(`/returns?from=${today}&to=${today}`)).body.total).toBe(2);
    expect((await get('/returns?from=2999-01-01')).body.total).toBe(0);
    expect((await get('/returns?to=2000-01-01')).body.total).toBe(0);
  });

  it('pages, and rejects bad filters with 400', async () => {
    await seedTwo();
    const page = await get('/returns?page=2&pageSize=1');
    expect(page.body.items).toHaveLength(1);
    expect(page.body.items[0].number).toBe('RET-000001');
    expect((await get('/returns?pageSize=101')).status).toBe(400);
    expect((await get('/returns?from=2026-02-30')).status).toBe(400);
    expect((await get('/returns?from=2026-12-31&to=2026-12-01')).status).toBe(400);
    expect((await get('/returns?employeeId=zzz')).status).toBe(400);
  });

  it('opens one return with its lines, values and who recorded it', async () => {
    const { phone, r1 } = await seedTwo();
    const res = await get(`/returns/${r1.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: r1.id,
      number: 'RET-000001',
      createdBy: { id: admin.user.id },
      items: [
        {
          productId: phone.id,
          name: 'Phone X',
          held: 10,
          unsold: 4,
          sold: 6,
          unitPrice: '1000.00',
          soldValue: '6000.00',
        },
      ],
    });
  });

  it('answers 404 for an unknown id and 400 for a malformed one', async () => {
    expect((await get('/returns/019b0000-0000-7000-8000-000000000000')).status).toBe(404);
    expect((await get('/returns/not-an-id')).status).toBe(400);
  });
});
