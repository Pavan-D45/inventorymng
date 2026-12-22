/**
 * Acceptance tests for shop stock, written BEFORE the code.
 *   US-15 opening stock   US-16 receive stock
 *   US-17 adjust stock    US-18 stock history
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { moveStock } from '../src/modules/inventory/inventory.service.js';
import { adminToken, employeeToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';
import { auditLedger } from './helpers/ledger-audit.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof adminToken>>;

beforeEach(async () => {
  await resetDatabase();
  admin = await adminToken();
});
afterAll(() => prisma.$disconnect());

const post = (path: string, body: object, h: Record<string, string> = admin.header) =>
  request(app).post(`/api/v1${path}`).set(h).send(body);
const get = (path: string, h: Record<string, string> = admin.header) =>
  request(app).get(`/api/v1${path}`).set(h);

let categoryId: string;
const product = async (name: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') => {
  categoryId ??= (
    await prisma.category.upsert({
      where: { name: 'Phones' },
      update: {},
      create: { name: 'Phones' },
    })
  ).id;
  return prisma.product.create({ data: { name, categoryId, price: '100', status } });
};

const lines = (...entries: [string, number][]) =>
  entries.map(([productId, quantity]) => ({ productId, quantity }));
const opening = (l: object[]) => post('/inventory/opening-stock', { lines: l });
const receive = (l: object[], note?: string) => post('/inventory/receipts', { lines: l, note });
const adjust = (l: object[], reason?: string) =>
  post('/inventory/adjustments', { lines: l, reason });

const shopOf = async (productId: string) =>
  (await prisma.inventoryBalance.findFirst({ where: { productId, location: 'SHOP' } }))?.quantity ??
  0;

beforeEach(() => {
  categoryId = undefined as unknown as string;
});

describe('access rules', () => {
  it('refuses no token (401) and employees (403) everywhere', async () => {
    const emp = await employeeToken();
    const calls = [
      (h?: Record<string, string>) =>
        h
          ? post('/inventory/opening-stock', { lines: [] }, h)
          : request(app).post('/api/v1/inventory/opening-stock'),
      (h?: Record<string, string>) =>
        h
          ? post('/inventory/receipts', { lines: [] }, h)
          : request(app).post('/api/v1/inventory/receipts'),
      (h?: Record<string, string>) =>
        h
          ? post('/inventory/adjustments', { lines: [] }, h)
          : request(app).post('/api/v1/inventory/adjustments'),
      (h?: Record<string, string>) =>
        h ? get('/inventory/movements', h) : request(app).get('/api/v1/inventory/movements'),
    ];

    for (const call of calls) {
      expect((await call()).status).toBe(401);
      expect((await call(emp.header)).status).toBe(403);
    }
  });
});

describe('US-15 opening stock', () => {
  it('sets the starting stock of several products in one entry', async () => {
    const a = await product('Phone A');
    const b = await product('Phone B');

    const res = await opening(lines([a.id, 40], [b.id, 15]));

    expect(res.status).toBe(201);
    expect(res.body.batchId).toEqual(expect.any(String));
    expect(res.body.lines).toEqual([
      { productId: a.id, name: 'Phone A', quantity: 40, shopStockAfter: 40 },
      { productId: b.id, name: 'Phone B', quantity: 15, shopStockAfter: 15 },
    ]);
    expect([await shopOf(a.id), await shopOf(b.id)]).toEqual([40, 15]);
    expect(await auditLedger()).toEqual([]);
  });

  it('records one OPENING_STOCK movement (outside to shop) per line, sharing a batch', async () => {
    const a = await product('Phone A');
    const b = await product('Phone B');

    const res = await opening(lines([a.id, 1], [b.id, 2]));

    const moves = await prisma.stockMovement.findMany({ orderBy: { quantity: 'asc' } });
    expect(moves).toHaveLength(2);
    for (const m of moves) {
      expect(m).toMatchObject({
        movementType: 'OPENING_STOCK',
        sourceLocation: 'EXTERNAL',
        destinationLocation: 'SHOP',
        batchId: res.body.batchId,
        createdById: admin.user.id,
      });
    }
  });

  it('refuses a product that already has history, and saves nothing (all or nothing)', async () => {
    const fresh = await product('Fresh');
    const used = await product('Used');
    await receive(lines([used.id, 5]));

    const res = await opening(lines([fresh.id, 10], [used.id, 10]));

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OPENING_STOCK_NOT_ALLOWED');
    expect(res.body.error.details.productIds).toEqual([used.id]);
    expect(await shopOf(fresh.id)).toBe(0);
    expect(await shopOf(used.id)).toBe(5);
  });

  it('cannot be entered twice for the same product', async () => {
    const a = await product('Phone A');
    await opening(lines([a.id, 10]));

    const again = await opening(lines([a.id, 10]));

    expect(again.status).toBe(422);
    expect(await shopOf(a.id)).toBe(10);
  });

  it('several entries for the same products at the same moment: exactly one is accepted per product', async () => {
    // Many products x many simultaneous attempts, so the requests really overlap.
    const products = await Promise.all(['A', 'B', 'C', 'D', 'E'].map((n) => product(`Phone ${n}`)));
    const attempts = products.flatMap((p) =>
      [10, 20, 30, 40].map((qty) =>
        opening(lines([p.id, qty])).then((res) => ({ id: p.id, qty, status: res.status })),
      ),
    );

    const results = await Promise.all(attempts);

    for (const p of products) {
      const mine = results.filter((r) => r.id === p.id);
      expect(mine.filter((r) => r.status === 201)).toHaveLength(1);
      expect(mine.filter((r) => r.status === 422)).toHaveLength(3);
      expect(await shopOf(p.id)).toBe(mine.find((r) => r.status === 201)?.qty);
    }
    expect(await auditLedger()).toEqual([]);
  });
});

describe('line validation (all three entry types)', () => {
  const entries = [
    ['opening stock', opening],
    ['receipts', (l: object[]) => receive(l)],
  ] as const;

  it.each(entries)(
    '%s: refuses no lines, bad quantities, repeated products, missing ids',
    async (_n, send) => {
      const a = await product('Phone A');

      expect((await send([])).status).toBe(400);
      expect((await send([{ productId: a.id, quantity: 0 }])).status).toBe(400);
      expect((await send([{ productId: a.id, quantity: -2 }])).status).toBe(400);
      expect((await send([{ productId: a.id, quantity: 1.5 }])).status).toBe(400);
      expect((await send([{ productId: a.id, quantity: '5' }])).status).toBe(400);
      expect((await send(lines([a.id, 1], [a.id, 2]))).status).toBe(400);
      expect((await send([{ quantity: 1 }])).status).toBe(400);
      expect((await send([{ productId: 'nope', quantity: 1 }])).status).toBe(400);
      expect(await prisma.stockMovement.count()).toBe(0);
    },
  );

  it.each(entries)('%s: refuses unknown and inactive products', async (_n, send) => {
    const off = await product('Retired', 'INACTIVE');

    const unknown = await send(lines(['019b0000-0000-7000-8000-000000000000', 1]));
    const inactive = await send(lines([off.id, 1]));

    expect(unknown.status).toBe(422);
    expect(unknown.body.error.code).toBe('PRODUCT_NOT_FOUND');
    expect(inactive.status).toBe(422);
    expect(inactive.body.error.code).toBe('PRODUCT_INACTIVE');
    expect(inactive.body.error.details.productIds).toEqual([off.id]);
  });
});

describe('US-16 receive stock', () => {
  it('increases shop stock at once and remembers the note', async () => {
    const a = await product('Phone A');
    await receive(lines([a.id, 10]));

    const res = await receive(lines([a.id, 5]), 'Supplier bill 4711');

    expect(res.status).toBe(201);
    expect(res.body.lines[0]).toMatchObject({ quantity: 5, shopStockAfter: 15 });
    expect(res.body.note).toBe('Supplier bill 4711');
    const m = await prisma.stockMovement.findFirstOrThrow({
      where: { notes: 'Supplier bill 4711' },
    });
    expect(m).toMatchObject({
      movementType: 'STOCK_RECEIVED',
      sourceLocation: 'EXTERNAL',
      destinationLocation: 'SHOP',
    });
  });

  it('works without a note, and blank notes count as none', async () => {
    const a = await product('Phone A');

    expect((await receive(lines([a.id, 1]))).status).toBe(201);
    expect((await receive(lines([a.id, 1]), '   ')).body.note).toBeNull();
  });

  it('is all or nothing across lines', async () => {
    const a = await product('Phone A');
    const off = await product('Retired', 'INACTIVE');

    const res = await receive(lines([a.id, 5], [off.id, 5]));

    expect(res.status).toBe(422);
    expect(await shopOf(a.id)).toBe(0);
  });

  it('counts every receipt when many arrive at once', async () => {
    const a = await product('Phone A');

    const results = await Promise.all(Array.from({ length: 15 }, () => receive(lines([a.id, 2]))));

    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(await shopOf(a.id)).toBe(30);
    expect(await auditLedger()).toEqual([]);
  });

  it('keeps products in a multi-product entry that touch in opposite order from deadlocking', async () => {
    const a = await product('Phone A');
    const b = await product('Phone B');

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) =>
        receive(i % 2 ? lines([a.id, 1], [b.id, 1]) : lines([b.id, 1], [a.id, 1])),
      ),
    );

    expect(results.every((r) => r.status === 201)).toBe(true);
    expect([await shopOf(a.id), await shopOf(b.id)]).toEqual([10, 10]);
  });
});

describe('US-17 adjust stock', () => {
  const up = (productId: string, quantity: number) => ({
    productId,
    direction: 'INCREASE',
    quantity,
  });
  const down = (productId: string, quantity: number) => ({
    productId,
    direction: 'DECREASE',
    quantity,
  });

  it('increases and decreases, recording the reason', async () => {
    const a = await product('Phone A');
    await receive(lines([a.id, 10]));

    const more = await adjust([up(a.id, 3)], 'Found in the back room');
    const less = await adjust([down(a.id, 5)], 'Counted 8, system said 13');

    expect(more.status).toBe(201);
    expect(more.body.lines[0].shopStockAfter).toBe(13);
    expect(less.body.lines[0].shopStockAfter).toBe(8);
    expect(await shopOf(a.id)).toBe(8);
    const moves = await prisma.stockMovement.findMany({
      where: { movementType: 'STOCK_ADJUSTMENT' },
      orderBy: { createdAt: 'asc' },
    });
    expect(moves.map((m) => [m.sourceLocation, m.destinationLocation, m.notes])).toEqual([
      ['EXTERNAL', 'SHOP', 'Found in the back room'],
      ['SHOP', 'EXTERNAL', 'Counted 8, system said 13'],
    ]);
    expect(await auditLedger()).toEqual([]);
  });

  it('requires a reason', async () => {
    const a = await product('Phone A');

    expect((await adjust([up(a.id, 1)])).status).toBe(400);
    expect((await adjust([up(a.id, 1)], '   ')).status).toBe(400);
  });

  it('refuses a bad direction or quantity', async () => {
    const a = await product('Phone A');

    expect(
      (await adjust([{ productId: a.id, direction: 'SIDEWAYS', quantity: 1 }], 'x')).status,
    ).toBe(400);
    expect((await adjust([up(a.id, 0)], 'x')).status).toBe(400);
    expect((await adjust([up(a.id, 1), down(a.id, 1)], 'x')).status).toBe(400);
  });

  it('cannot make shop stock negative, and names every product that is short', async () => {
    const a = await product('Phone A');
    const b = await product('Phone B');
    const c = await product('Phone C');
    await receive(lines([a.id, 5], [b.id, 2], [c.id, 100]));

    const res = await adjust([down(a.id, 6), down(b.id, 3), down(c.id, 10)], 'Recount');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NEGATIVE_STOCK');
    expect(res.body.error.details.short).toEqual([
      { productId: a.id, name: 'Phone A', available: 5, requested: 6 },
      { productId: b.id, name: 'Phone B', available: 2, requested: 3 },
    ]);
    expect([await shopOf(a.id), await shopOf(b.id), await shopOf(c.id)]).toEqual([5, 2, 100]);
  });

  it('may take stock down to exactly zero', async () => {
    const a = await product('Phone A');
    await receive(lines([a.id, 4]));

    expect((await adjust([down(a.id, 4)], 'Written off')).status).toBe(201);
    expect(await shopOf(a.id)).toBe(0);
  });

  it('refuses to decrease a product the shop never held', async () => {
    const a = await product('Phone A');

    const res = await adjust([down(a.id, 1)], 'Oops');

    expect(res.status).toBe(422);
    expect(res.body.error.details.short[0]).toMatchObject({ available: 0, requested: 1 });
  });

  it('two decreases at the same moment cannot both succeed', async () => {
    const a = await product('Phone A');
    await receive(lines([a.id, 100]));

    const results = await Promise.all([
      adjust([down(a.id, 60)], 'Count A'),
      adjust([down(a.id, 60)], 'Count B'),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 422]);
    expect(await shopOf(a.id)).toBe(40);
    expect(await auditLedger()).toEqual([]);
  });
});

describe('US-18 stock history', () => {
  it('lists newest first with everything needed to explain a number', async () => {
    const a = await product('Phone A');
    const first = await receive(lines([a.id, 10]), 'Bill 1');
    await new Promise((r) => setTimeout(r, 15));
    await adjust([{ productId: a.id, direction: 'DECREASE', quantity: 2 }], 'Broken in transit');

    const res = await get('/inventory/movements');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ page: 1, pageSize: 25, total: 2 });
    expect(res.body.items[0]).toMatchObject({
      type: 'STOCK_ADJUSTMENT',
      quantity: 2,
      from: 'SHOP',
      to: 'EXTERNAL',
      product: { id: a.id, name: 'Phone A' },
      employee: null,
      notes: 'Broken in transit',
      createdBy: { id: admin.user.id, login: 'test-admin' },
      createdAt: expect.any(String),
    });
    expect(res.body.items[1]).toMatchObject({
      type: 'STOCK_RECEIVED',
      notes: 'Bill 1',
      reference: { type: 'BATCH', id: first.body.batchId, number: null },
    });
  });

  it('filters by product, type and employee', async () => {
    const a = await product('Phone A');
    const b = await product('Phone B');
    await receive(lines([a.id, 10], [b.id, 10]));
    const emp = await prisma.employee.create({
      data: {
        code: 'EMP-0001',
        fullName: 'Ravi',
        phone: '9000000001',
        joinedOn: new Date('2026-01-01'),
      },
    });
    await prisma.$transaction((tx) =>
      moveStock(tx, {
        productId: a.id,
        quantity: 4,
        type: 'EMPLOYEE_ALLOCATION',
        from: { location: 'SHOP' },
        to: { location: 'EMPLOYEE', employeeId: emp.id },
        createdById: admin.user.id,
      }),
    );

    const byProduct = await get(`/inventory/movements?productId=${b.id}`);
    const byType = await get('/inventory/movements?type=EMPLOYEE_ALLOCATION');
    const byEmployee = await get(`/inventory/movements?employeeId=${emp.id}`);

    expect(byProduct.body.total).toBe(1);
    expect(byType.body.items).toHaveLength(1);
    expect(byEmployee.body.items[0]).toMatchObject({
      employee: { id: emp.id, code: 'EMP-0001', fullName: 'Ravi' },
      from: 'SHOP',
      to: 'EMPLOYEE',
    });
  });

  it('filters by date range using Indian dates (IST)', async () => {
    const a = await product('Phone A');
    // 20:00 UTC on 1 Dec is 01:30 on 2 Dec in India.
    await prisma.stockMovement.create({
      data: {
        productId: a.id,
        quantity: 1,
        movementType: 'STOCK_RECEIVED',
        sourceLocation: 'EXTERNAL',
        destinationLocation: 'SHOP',
        createdById: admin.user.id,
        createdAt: new Date('2026-12-01T20:00:00Z'),
      },
    });

    const second = await get('/inventory/movements?from=2026-12-02&to=2026-12-02');
    const first = await get('/inventory/movements?from=2026-12-01&to=2026-12-01');
    const open = await get('/inventory/movements?from=2026-12-02');

    expect(second.body.total).toBe(1);
    expect(first.body.total).toBe(0);
    expect(open.body.total).toBe(1);
  });

  it('pages the history', async () => {
    const a = await product('Phone A');
    for (let i = 0; i < 5; i++) await receive(lines([a.id, 1]));

    const res = await get('/inventory/movements?pageSize=2&page=3');

    expect(res.body.items).toHaveLength(1);
    expect(res.body).toMatchObject({ page: 3, pageSize: 2, total: 5 });
  });

  it('refuses bad filters', async () => {
    expect((await get('/inventory/movements?type=MAGIC')).status).toBe(400);
    expect((await get('/inventory/movements?from=yesterday')).status).toBe(400);
    expect((await get('/inventory/movements?from=2026-12-05&to=2026-12-01')).status).toBe(400);
    expect((await get('/inventory/movements?pageSize=500')).status).toBe(400);
    expect((await get('/inventory/movements?productId=abc')).status).toBe(400);
  });

  it('has no way to edit or delete history through the API (BR-03)', async () => {
    const a = await product('Phone A');
    await receive(lines([a.id, 1]));
    const m = await prisma.stockMovement.findFirstOrThrow();

    for (const method of ['patch', 'put', 'delete'] as const) {
      const res = await request(app)
        [method](`/api/v1/inventory/movements/${m.id}`)
        .set(admin.header);
      expect(res.status).toBe(404);
    }
    expect(await prisma.stockMovement.count()).toBe(1);
  });
});
