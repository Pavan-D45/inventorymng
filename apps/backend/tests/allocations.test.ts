/**
 * Acceptance tests for allocation, written BEFORE the code.
 *   US-19 allocate   US-20 cancel   US-21 list and open
 * plus BR-08 (all or nothing), BR-09 (previous-day stock), BR-14 (save once).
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
const product = (name: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE', price = '1000.00') =>
  prisma.product.create({ data: { name, categoryId, price, status } });

const employee = (name = 'Ravi Kumar', status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') => {
  empSeq += 1;
  return prisma.employee.create({
    data: {
      code: `EMP-000${empSeq}`,
      fullName: name,
      phone: `900000000${empSeq}`,
      joinedOn: new Date('2026-01-01'),
      status,
    },
  });
};

/** Puts stock in the shop through the real inventory service. */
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

const items = (...e: [string, number][]) =>
  e.map(([productId, quantity]) => ({ productId, quantity }));

const allocate = (
  employeeId: string,
  list: object[],
  opts: { key?: string | null; notes?: string; headers?: Record<string, string> } = {},
) => {
  const req = request(app)
    .post('/api/v1/allocations')
    .set(opts.headers ?? admin.header);
  const key = opts.key === undefined ? randomUUID() : opts.key;
  if (key !== null) req.set('Idempotency-Key', key);
  return req.send({
    employeeId,
    items: list,
    ...(opts.notes !== undefined && { notes: opts.notes }),
  });
};

const cancel = (id: string, reason?: string, h: Record<string, string> = admin.header) =>
  request(app)
    .post(`/api/v1/allocations/${id}/cancel`)
    .set(h)
    .send(reason === undefined ? {} : { reason });

const get = (path: string, h: Record<string, string> = admin.header) =>
  request(app).get(`/api/v1${path}`).set(h);

const dayOffset = (days: number) => {
  const d = new Date(`${todayInIndia()}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d;
};

/** Makes it look like the employee was given stock `daysAgo` days ago and still holds it. */
async function seedOldAllocation(
  employeeId: string,
  productId: string,
  quantity: number,
  daysAgo: number,
  status: 'COMPLETED' | 'CANCELLED' = 'COMPLETED',
) {
  const a = await prisma.stockAllocation.create({
    data: {
      number: `ALC-9${Math.floor(Math.random() * 100000)}`,
      employeeId,
      allocationDate: dayOffset(-daysAgo),
      idempotencyKey: randomUUID(),
      createdById: admin.user.id,
      status,
      createdAt: new Date(Date.now() - daysAgo * 86_400_000),
      items: { create: { productId, quantity } },
    },
  });
  if (status === 'COMPLETED') {
    await prisma.inventoryBalance.create({
      data: { productId, location: 'EMPLOYEE', employeeId, quantity },
    });
  }
  return a;
}

// ---------- tests ----------
describe('access rules', () => {
  it('refuses no token (401) and an employee token (403) on every route', async () => {
    const emp = await employeeToken();
    const id = '019b0000-0000-7000-8000-000000000000';
    const calls: [string, string][] = [
      ['post', '/allocations'],
      ['get', '/allocations'],
      ['get', `/allocations/${id}`],
      ['post', `/allocations/${id}/cancel`],
    ];
    for (const [method, path] of calls) {
      const r = request(app) as unknown as Record<string, (p: string) => request.Test>;
      expect((await r[method]!(`/api/v1${path}`)).status).toBe(401);
      expect((await r[method]!(`/api/v1${path}`).set(emp.header)).status).toBe(403);
    }
  });
});

describe('US-19 allocate stock', () => {
  it('gives stock to an employee: the worked example from the requirements', async () => {
    const phone = await product('Phone X');
    const ravi = await employee();
    await stockShop(phone.id, 100);

    const res = await allocate(ravi.id, items([phone.id, 30]), {
      notes: 'Morning run, north area',
    });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      number: 'ALC-000001',
      employee: { id: ravi.id, code: 'EMP-0001', fullName: 'Ravi Kumar' },
      allocationDate: todayInIndia(),
      status: 'COMPLETED',
      notes: 'Morning run, north area',
      items: [{ productId: phone.id, name: 'Phone X', quantity: 30 }],
      productCount: 1,
      totalUnits: 30,
    });
    expect([await shopOf(phone.id), await heldBy(ravi.id, phone.id)]).toEqual([70, 30]);
    expect(await auditLedger()).toEqual([]);
  });

  it('records a movement per line that points at the allocation', async () => {
    const a = await product('Phone A');
    const b = await product('Phone B');
    const ravi = await employee();
    await stockShop(a.id, 10);
    await stockShop(b.id, 10);

    const res = await allocate(ravi.id, items([a.id, 3], [b.id, 4]));

    const moves = await prisma.stockMovement.findMany({
      where: { allocationId: res.body.id },
      orderBy: { quantity: 'asc' },
    });
    expect(
      moves.map((m) => [
        m.quantity,
        m.movementType,
        m.sourceLocation,
        m.destinationLocation,
        m.employeeId,
      ]),
    ).toEqual([
      [3, 'EMPLOYEE_ALLOCATION', 'SHOP', 'EMPLOYEE', ravi.id],
      [4, 'EMPLOYEE_ALLOCATION', 'SHOP', 'EMPLOYEE', ravi.id],
    ]);
  });

  it('numbers allocations in order', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 10);

    const first = await allocate(ravi.id, items([p.id, 1]));
    const second = await allocate(ravi.id, items([p.id, 1]));

    expect([first.body.number, second.body.number]).toEqual(['ALC-000001', 'ALC-000002']);
  });

  it('allows taking exactly everything the shop has', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 5);

    expect((await allocate(ravi.id, items([p.id, 5]))).status).toBe(201);
    expect(await shopOf(p.id)).toBe(0);
  });

  it('a second allocation on the same day adds to what the employee holds', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 100);

    await allocate(ravi.id, items([p.id, 30]));
    const second = await allocate(ravi.id, items([p.id, 10]));

    expect(second.status).toBe(201);
    expect(await heldBy(ravi.id, p.id)).toBe(40);
  });

  it('needs an Idempotency-Key', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 10);

    const none = await allocate(ravi.id, items([p.id, 1]), { key: null });
    const bad = await allocate(ravi.id, items([p.id, 1]), { key: 'short' });

    expect(none.status).toBe(400);
    expect(none.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(bad.status).toBe(400);
    expect(await prisma.stockAllocation.count()).toBe(0);
  });

  it('validates the body', async () => {
    const p = await product('Phone');
    const ravi = await employee();

    const bodies: object[] = [
      { employeeId: ravi.id, items: [] },
      { employeeId: ravi.id, items: items([p.id, 1], [p.id, 2]) },
      { employeeId: ravi.id, items: items([p.id, 0]) },
      { employeeId: ravi.id, items: items([p.id, -1]) },
      { employeeId: ravi.id, items: [{ productId: p.id, quantity: 1.5 }] },
      { employeeId: ravi.id, items: [{ quantity: 1 }] },
      { items: items([p.id, 1]) },
      { employeeId: 'nope', items: items([p.id, 1]) },
      { employeeId: ravi.id, items: items([p.id, 1]), notes: 'x'.repeat(301) },
    ];
    for (const body of bodies) {
      const res = await request(app)
        .post('/api/v1/allocations')
        .set(admin.header)
        .set('Idempotency-Key', randomUUID())
        .send(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(await prisma.stockAllocation.count()).toBe(0);
  });

  it('refuses unknown and inactive employees and products', async () => {
    const p = await product('Phone');
    const off = await product('Retired', 'INACTIVE');
    const ravi = await employee();
    const gone = await employee('Gone', 'INACTIVE');
    await stockShop(p.id, 10);
    const missing = '019b0000-0000-7000-8000-000000000000';

    const results = await Promise.all([
      allocate(missing, items([p.id, 1])),
      allocate(gone.id, items([p.id, 1])),
      allocate(ravi.id, items([missing, 1])),
      allocate(ravi.id, items([off.id, 1])),
    ]);

    expect(results.map((r) => r.status)).toEqual([422, 422, 422, 422]);
    expect(results.map((r) => r.body.error.code)).toEqual([
      'EMPLOYEE_NOT_FOUND',
      'EMPLOYEE_INACTIVE',
      'PRODUCT_NOT_FOUND',
      'PRODUCT_INACTIVE',
    ]);
    expect(await shopOf(p.id)).toBe(10);
  });

  describe('not enough stock (BR-08)', () => {
    it('lists EVERY short product and saves nothing', async () => {
      const ok = await product('Plenty');
      const ac = await product('Samsung AC');
      const tv = await product('LG TV');
      const ravi = await employee();
      await stockShop(ok.id, 100);
      await stockShop(ac.id, 25);
      await stockShop(tv.id, 2);

      const res = await allocate(ravi.id, items([ok.id, 10], [ac.id, 30], [tv.id, 3]));

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('INSUFFICIENT_STOCK');
      expect(res.body.error.message).toBe('Not enough stock in the shop for 2 products');
      expect(res.body.error.details).toEqual(
        [
          { productId: ac.id, name: 'Samsung AC', requested: 30, available: 25 },
          { productId: tv.id, name: 'LG TV', requested: 3, available: 2 },
        ].sort((x, y) => (x.productId < y.productId ? -1 : 1)),
      );
      expect(await shopOf(ok.id)).toBe(100);
      expect(await prisma.stockAllocation.count()).toBe(0);
      expect(await heldBy(ravi.id, ok.id)).toBe(0);
    });

    it('does not use up an allocation number', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 5);
      await allocate(ravi.id, items([p.id, 50]));

      const ok = await allocate(ravi.id, items([p.id, 1]));

      expect(ok.body.number).toBe('ALC-000001');
    });

    it('treats a product the shop never held as zero', async () => {
      const p = await product('Never stocked');
      const ravi = await employee();

      const res = await allocate(ravi.id, items([p.id, 1]));

      expect(res.status).toBe(422);
      expect(res.body.error.details[0]).toMatchObject({ requested: 1, available: 0 });
    });
  });

  describe('previous-day stock (BR-09)', () => {
    it('refuses while the employee still holds stock from an earlier day', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 50);
      await seedOldAllocation(ravi.id, p.id, 5, 1);

      const res = await allocate(ravi.id, items([p.id, 10]));

      expect(res.status).toBe(422);
      expect(res.body.error.code).toBe('PREVIOUS_DAY_STOCK_UNRETURNED');
      expect(res.body.error.message).toBe("Record Ravi Kumar's return first");
      expect(res.body.error.details).toMatchObject({ employeeId: ravi.id, unitsHeld: 5 });
      expect(await shopOf(p.id)).toBe(50);
    });

    it('allows it once a return has been recorded after that allocation', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 50);
      await seedOldAllocation(ravi.id, p.id, 5, 1);
      await prisma.inventoryBalance.updateMany({
        where: { employeeId: ravi.id },
        data: { quantity: 0 },
      });
      await prisma.stockReturn.create({
        data: {
          number: 'RET-000001',
          employeeId: ravi.id,
          returnDate: dayOffset(0),
          idempotencyKey: randomUUID(),
          createdById: admin.user.id,
        },
      });

      expect((await allocate(ravi.id, items([p.id, 10]))).status).toBe(201);
    });

    it('ignores an old allocation that was cancelled', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 50);
      await seedOldAllocation(ravi.id, p.id, 5, 1, 'CANCELLED');

      expect((await allocate(ravi.id, items([p.id, 10]))).status).toBe(201);
    });

    it('does not block an employee who holds nothing', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 50);
      await seedOldAllocation(ravi.id, p.id, 5, 2);
      await prisma.inventoryBalance.updateMany({
        where: { employeeId: ravi.id },
        data: { quantity: 0 },
      });

      expect((await allocate(ravi.id, items([p.id, 10]))).status).toBe(201);
    });
  });

  describe('save once (BR-14)', () => {
    it('the same key twice returns the original allocation and moves stock once', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 100);
      const key = randomUUID();

      const first = await allocate(ravi.id, items([p.id, 30]), { key });
      const again = await allocate(ravi.id, items([p.id, 30]), { key });

      expect(first.status).toBe(201);
      expect(again.status).toBe(200);
      expect(again.headers['idempotent-replayed']).toBe('true');
      expect(again.body.id).toBe(first.body.id);
      expect(again.body.number).toBe('ALC-000001');
      expect(await prisma.stockAllocation.count()).toBe(1);
      expect([await shopOf(p.id), await heldBy(ravi.id, p.id)]).toEqual([70, 30]);

      const next = await allocate(ravi.id, items([p.id, 1]));
      expect(next.body.number).toBe('ALC-000002');
    });

    it('a replay still works after the shop no longer has the stock', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 10);
      const key = randomUUID();
      await allocate(ravi.id, items([p.id, 10]), { key });

      const again = await allocate(ravi.id, items([p.id, 10]), { key });

      expect(again.status).toBe(200);
    });

    it('refuses the same key used for a different request', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      const asha = await employee('Asha Rao');
      await stockShop(p.id, 100);
      const key = randomUUID();
      await allocate(ravi.id, items([p.id, 30]), { key });

      const otherQty = await allocate(ravi.id, items([p.id, 31]), { key });
      const otherPerson = await allocate(asha.id, items([p.id, 30]), { key });

      expect(otherQty.status).toBe(409);
      expect(otherQty.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(otherPerson.status).toBe(409);
      expect(await prisma.stockAllocation.count()).toBe(1);
    });

    it('six identical requests at the same moment create exactly one allocation', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      await stockShop(p.id, 100);
      const key = randomUUID();

      const results = await Promise.all(
        Array.from({ length: 6 }, () => allocate(ravi.id, items([p.id, 30]), { key })),
      );

      expect(results.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 200, 201]);
      expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
      expect(await prisma.stockAllocation.count()).toBe(1);
      expect([await shopOf(p.id), await heldBy(ravi.id, p.id)]).toEqual([70, 30]);
      expect(await auditLedger()).toEqual([]);
    });
  });

  describe('concurrency', () => {
    it('two admins taking the last units together: exactly one succeeds', async () => {
      const p = await product('Phone');
      const ravi = await employee();
      const asha = await employee('Asha Rao');
      await stockShop(p.id, 100);

      const [x, y] = await Promise.all([
        allocate(ravi.id, items([p.id, 60])),
        allocate(asha.id, items([p.id, 60])),
      ]);

      expect([x.status, y.status].sort()).toEqual([201, 422]);
      expect(await shopOf(p.id)).toBe(40);
      expect(await auditLedger()).toEqual([]);
    });

    it('many allocations at once never hand out more than the shop has', async () => {
      const a = await product('Phone A');
      const b = await product('Phone B');
      await stockShop(a.id, 50);
      await stockShop(b.id, 50);
      const people = await Promise.all(
        Array.from({ length: 8 }, (_, i) => employee(`Person ${i}`)),
      );

      const results = await Promise.all(
        people.map((e, i) =>
          allocate(e.id, i % 2 ? items([a.id, 10], [b.id, 10]) : items([b.id, 10], [a.id, 10])),
        ),
      );

      expect(results.filter((r) => r.status === 201)).toHaveLength(5);
      expect(results.filter((r) => r.status === 422)).toHaveLength(3);
      expect([await shopOf(a.id), await shopOf(b.id)]).toEqual([0, 0]);
      expect(await auditLedger()).toEqual([]);
    });

    it('allocating while deactivating the employee never leaves an inactive employee holding stock', async () => {
      for (let round = 0; round < 8; round++) {
        const p = await product(`Race phone ${round}`);
        const e = await employee(`Racer ${round}`);
        await stockShop(p.id, 10);

        await Promise.all([
          allocate(e.id, items([p.id, 5])),
          request(app)
            .patch(`/api/v1/employees/${e.id}`)
            .set(admin.header)
            .send({ status: 'INACTIVE' }),
        ]);

        const after = await prisma.employee.findUniqueOrThrow({ where: { id: e.id } });
        const holds = await heldBy(e.id, p.id);
        expect(after.status === 'INACTIVE' && holds > 0, `round ${round}`).toBe(false);
      }
    });

    it('allocating while deactivating the product never leaves an inactive product holding stock', async () => {
      for (let round = 0; round < 8; round++) {
        const p = await product(`Race product ${round}`);
        const e = await employee(`Racer ${round}`);
        await stockShop(p.id, 10);

        await Promise.all([
          allocate(e.id, items([p.id, 5])),
          request(app)
            .patch(`/api/v1/products/${p.id}`)
            .set(admin.header)
            .send({ status: 'INACTIVE' }),
        ]);

        const after = await prisma.product.findUniqueOrThrow({ where: { id: p.id } });
        const total = await prisma.inventoryBalance.aggregate({
          where: { productId: p.id },
          _sum: { quantity: true },
        });
        expect(
          after.status === 'INACTIVE' && (total._sum.quantity ?? 0) > 0,
          `round ${round}`,
        ).toBe(false);
      }
    });
  });
});

describe('US-20 cancel an allocation', () => {
  const setup = async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 100);
    const a = (await allocate(ravi.id, items([p.id, 30]))).body;
    return { p, ravi, a };
  };

  it('returns the stock to the shop and keeps the allocation visible as cancelled', async () => {
    const { p, ravi, a } = await setup();

    const res = await cancel(a.id, 'Wrong employee');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: a.id,
      number: a.number,
      status: 'CANCELLED',
      cancelReason: 'Wrong employee',
      cancelledBy: { id: admin.user.id },
    });
    expect(res.body.cancelledAt).toEqual(expect.any(String));
    expect([await shopOf(p.id), await heldBy(ravi.id, p.id)]).toEqual([100, 0]);
    expect(await auditLedger()).toEqual([]);
  });

  it('records a movement back to the shop and keeps the original ones', async () => {
    const { ravi, a } = await setup();

    await cancel(a.id, 'Wrong employee');

    const moves = await prisma.stockMovement.findMany({
      where: { allocationId: a.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(
      moves.map((m) => [
        m.movementType,
        m.sourceLocation,
        m.destinationLocation,
        m.quantity,
        m.employeeId,
        m.notes,
      ]),
    ).toEqual([
      ['EMPLOYEE_ALLOCATION', 'SHOP', 'EMPLOYEE', 30, ravi.id, null],
      ['STOCK_ADJUSTMENT', 'EMPLOYEE', 'SHOP', 30, ravi.id, 'Wrong employee'],
    ]);
  });

  it('requires a reason', async () => {
    const { a } = await setup();

    expect((await cancel(a.id)).status).toBe(400);
    expect((await cancel(a.id, '   ')).status).toBe(400);
  });

  it('cannot be done twice', async () => {
    const { p, a } = await setup();
    await cancel(a.id, 'First');

    const again = await cancel(a.id, 'Second');

    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('ALLOCATION_NOT_CANCELLABLE');
    expect(await shopOf(p.id)).toBe(100);
  });

  it('is refused when the employee no longer holds all of it', async () => {
    const { p, ravi, a } = await setup();
    await prisma.$transaction((tx) =>
      moveStock(tx, {
        productId: p.id,
        quantity: 5,
        type: 'EMPLOYEE_SALE',
        from: { location: 'EMPLOYEE', employeeId: ravi.id },
        to: { location: 'EXTERNAL' },
        createdById: admin.user.id,
      }),
    );

    const res = await cancel(a.id, 'Mistake');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ALLOCATION_NOT_CANCELLABLE');
    expect(res.body.error.details.short[0]).toMatchObject({
      productId: p.id,
      held: 25,
      allocated: 30,
    });
    expect((await prisma.stockAllocation.findUniqueOrThrow({ where: { id: a.id } })).status).toBe(
      'COMPLETED',
    );
  });

  it("is refused once the employee's return has been recorded", async () => {
    const { ravi, a } = await setup();
    await new Promise((r) => setTimeout(r, 20));
    await prisma.stockReturn.create({
      data: {
        number: 'RET-000001',
        employeeId: ravi.id,
        returnDate: dayOffset(0),
        idempotencyKey: randomUUID(),
        createdById: admin.user.id,
      },
    });

    const res = await cancel(a.id, 'Too late');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ALLOCATION_NOT_CANCELLABLE');
  });

  it('frees the employee to be allocated again, and cancelled stock no longer blocks BR-09', async () => {
    const { p, ravi, a } = await setup();
    await cancel(a.id, 'Wrong employee');

    expect((await allocate(ravi.id, items([p.id, 10]))).status).toBe(201);
  });

  it('answers 404 for an unknown allocation', async () => {
    expect((await cancel('019b0000-0000-7000-8000-000000000000', 'x')).status).toBe(404);
  });

  it('two cancellations at the same moment: stock returns only once', async () => {
    const { p, ravi, a } = await setup();

    const results = await Promise.all([cancel(a.id, 'A'), cancel(a.id, 'B')]);

    expect(results.map((r) => r.status).sort()).toEqual([200, 422]);
    expect([await shopOf(p.id), await heldBy(ravi.id, p.id)]).toEqual([100, 0]);
    expect(await auditLedger()).toEqual([]);
  });
});

describe('US-21 list and open allocations', () => {
  it('lists newest first with product count and total units', async () => {
    const a = await product('Phone A');
    const b = await product('Phone B');
    const ravi = await employee();
    await stockShop(a.id, 100);
    await stockShop(b.id, 100);
    await allocate(ravi.id, items([a.id, 5]));
    await allocate(ravi.id, items([a.id, 3], [b.id, 4]));

    const res = await get('/allocations');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 25, total: 2 });
    expect(res.body.items.map((i: { number: string }) => i.number)).toEqual([
      'ALC-000002',
      'ALC-000001',
    ]);
    expect(res.body.items[0]).toMatchObject({
      employee: { code: 'EMP-0001', fullName: 'Ravi Kumar' },
      productCount: 2,
      totalUnits: 7,
      status: 'COMPLETED',
    });
    expect(res.body.items[0].items).toBeUndefined();
  });

  it('filters by employee, status and date range', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    const asha = await employee('Asha Rao');
    await stockShop(p.id, 100);
    const old = await seedOldAllocation(asha.id, p.id, 1, 10);
    await prisma.inventoryBalance.deleteMany({ where: { employeeId: asha.id } });
    const mine = (await allocate(ravi.id, items([p.id, 5]))).body;
    const cancelled = (await allocate(ravi.id, items([p.id, 2]))).body;
    await cancel(cancelled.id, 'Oops');

    const byEmployee = await get(`/allocations?employeeId=${asha.id}`);
    const byStatus = await get('/allocations?status=CANCELLED');
    const lastWeek = await get(`/allocations?from=${dayOffset(-3).toISOString().slice(0, 10)}`);
    const onlyOld = await get(`/allocations?to=${dayOffset(-5).toISOString().slice(0, 10)}`);

    expect(byEmployee.body.items.map((i: { id: string }) => i.id)).toEqual([old.id]);
    expect(byStatus.body.items.map((i: { id: string }) => i.id)).toEqual([cancelled.id]);
    expect(lastWeek.body.items.map((i: { id: string }) => i.id).sort()).toEqual(
      [mine.id, cancelled.id].sort(),
    );
    expect(onlyOld.body.total).toBe(1);
  });

  it('pages the list and refuses bad filters', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 100);
    for (let i = 0; i < 5; i++) await allocate(ravi.id, items([p.id, 1]));

    const page = await get('/allocations?page=3&pageSize=2');

    expect(page.body.items).toHaveLength(1);
    expect(page.body.total).toBe(5);
    expect((await get('/allocations?from=2026-13-40')).status).toBe(400);
    expect((await get('/allocations?status=MAYBE')).status).toBe(400);
    expect((await get('/allocations?pageSize=101')).status).toBe(400);
  });

  it('opens one allocation with its lines and who made it', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 100);
    const a = (await allocate(ravi.id, items([p.id, 5]), { notes: 'North' })).body;

    const res = await get(`/allocations/${a.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: a.id,
      number: 'ALC-000001',
      notes: 'North',
      status: 'COMPLETED',
      items: [{ productId: p.id, name: 'Phone', quantity: 5 }],
      createdBy: { id: admin.user.id, login: 'test-admin' },
      cancelledBy: null,
      cancelledAt: null,
      cancelReason: null,
    });
  });

  it('has no way to edit or delete a saved allocation (BR-13)', async () => {
    const p = await product('Phone');
    const ravi = await employee();
    await stockShop(p.id, 100);
    const a = (await allocate(ravi.id, items([p.id, 5]))).body;

    for (const method of ['patch', 'put', 'delete'] as const) {
      const res = await request(app)
        [method](`/api/v1/allocations/${a.id}`)
        .set(admin.header)
        .send({ items: items([p.id, 50]) });
      expect(res.status).toBe(404);
    }
    expect((await get(`/allocations/${a.id}`)).body).toEqual(a);
    expect(await heldBy(ravi.id, p.id)).toBe(5);
  });

  it('answers 404 for an unknown allocation and 400 for a malformed id', async () => {
    expect((await get('/allocations/019b0000-0000-7000-8000-000000000000')).status).toBe(404);
    expect((await get('/allocations/not-a-uuid')).status).toBe(400);
  });
});
