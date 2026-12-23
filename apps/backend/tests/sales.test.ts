/**
 * Acceptance tests for sales and payments (US-26 to US-28, BR-17 to BR-20),
 * written BEFORE the code.
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { todayInIndia } from '../src/lib/time.js';
import { adminToken, employeeToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';

const app = createApp();
type Emp = Awaited<ReturnType<typeof employeeToken>>;
type Headers = Record<string, string>;
let admin: Awaited<ReturnType<typeof adminToken>>;
let ravi: Emp;
let sita: Emp;
let phoneId: string;
let cableId: string;

const get = (path: string, h: Headers = admin.header) => request(app).get(`/api/v1${path}`).set(h);
const post = (path: string, body: object, h: Headers = admin.header, key: string = randomUUID()) =>
  request(app).post(`/api/v1${path}`).set(h).set('Idempotency-Key', key).send(body);
const ok = async (req: ReturnType<typeof post>) => {
  const res = await req;
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  return res.body;
};

const phones = (quantity: number, paymentMethod = 'CASH') => ({
  productId: phoneId,
  quantity,
  paymentMethod,
  priceSeen: '1000.00',
});
const cables = (quantity: number, paymentMethod = 'CASH') => ({
  productId: cableId,
  quantity,
  paymentMethod,
  priceSeen: '250.50',
});
const sell = (e: Emp, body: object, key?: string) => post('/me/sales', body, e.header, key);
const cancel = (e: Emp, id: string, reason = 'Typed the wrong number') =>
  request(app).post(`/api/v1/me/sales/${id}/cancel`).set(e.header).send({ reason });
const give = (e: Emp, productId: string, quantity: number) =>
  ok(post('/allocations', { employeeId: e.employee.id, items: [{ productId, quantity }] }));
const comeBack = (e: Emp, items: [string, number, number][]) =>
  post('/returns', {
    employeeId: e.employee.id,
    items: items.map(([productId, heldSeen, unsold]) => ({ productId, heldSeen, unsold })),
  });
/** Makes everything recorded so far look as if it happened some days ago. */
const daysAgo = async (days: number) => {
  await prisma.$executeRaw`UPDATE sales SET sale_date = sale_date - ${days}::int`;
  await prisma.$executeRaw`UPDATE stock_returns SET return_date = return_date - ${days}::int`;
  const d = new Date(`${todayInIndia()}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
};

beforeEach(async () => {
  await resetDatabase();
  admin = await adminToken();
  ravi = await employeeToken('ravi', 'EMP-0001', '9000000001');
  sita = await employeeToken('sita', 'EMP-0002', '9000000002');
  const categoryId = (await prisma.category.create({ data: { name: 'Phones' } })).id;
  const product = async (name: string, price: string) =>
    (await prisma.product.create({ data: { name, categoryId, price } })).id;
  phoneId = await product('Phone X', '1000');
  cableId = await product('Cable', '250.50');
  await ok(
    post('/inventory/receipts', {
      lines: [
        { productId: phoneId, quantity: 100 },
        { productId: cableId, quantity: 100 },
      ],
    }),
  );
  await give(ravi, phoneId, 5);
});
afterAll(() => prisma.$disconnect());

describe('US-26 record a sale', () => {
  it('saves product, quantity, method and the amount at list price', async () => {
    const res = await sell(ravi, phones(2, 'UPI'));

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      saleDate: todayInIndia(),
      employee: { id: ravi.employee.id, code: 'EMP-0001' },
      product: { id: phoneId, name: 'Phone X' },
      quantity: 2,
      unitPrice: '1000.00',
      amount: '2000.00',
      paymentMethod: 'UPI',
      cancelledAt: null,
      return: null,
    });
  });

  it('does not move stock: the evening count does (BR-20)', async () => {
    const before = await prisma.stockMovement.count();
    await ok(sell(ravi, phones(2)));

    expect(await prisma.stockMovement.count()).toBe(before);
    const { items } = (await get('/me/stock', ravi.header)).body;
    expect(items).toEqual([
      {
        productId: phoneId,
        name: 'Phone X',
        price: '1000.00',
        quantity: 5,
        value: '5000.00',
        enteredSold: 2,
      },
    ]);
    // The admin sees the same number on the return screen.
    const held = await get(`/employees/${ravi.employee.id}/stock`);
    expect(held.body.items[0].enteredSold).toBe(2);
  });

  it('never more than I hold, counting what I already entered (BR-17)', async () => {
    await ok(sell(ravi, phones(4)));
    const res = await sell(ravi, phones(2));

    expect(res.status).toBe(422);
    expect(res.body.error).toMatchObject({
      code: 'NOT_ENOUGH_HELD',
      message: 'You have only 1 Phone X left to sell',
      details: { productId: phoneId, left: 1 },
    });
    expect((await sell(ravi, phones(1))).status).toBe(201);
    expect((await sell(ravi, cables(1))).body.error).toMatchObject({
      code: 'NOT_ENOUGH_HELD',
      message: 'You hold no Cable to sell',
    });
  });

  it('counts right when many sales arrive at once', async () => {
    const all = await Promise.all(Array.from({ length: 12 }, () => sell(ravi, phones(1))));

    expect(all.filter((r) => r.status === 201)).toHaveLength(5);
    expect(await prisma.sale.count()).toBe(5);
  });

  it('refuses when the price is not the one I saw, and tells the new one', async () => {
    await prisma.product.update({ where: { id: phoneId }, data: { price: '1100' } });
    const res = await sell(ravi, phones(1));

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'PRICE_CHANGED',
      details: { productId: phoneId, price: '1100.00' },
    });
    expect(await prisma.sale.count()).toBe(0);
  });

  it('keeps the price of that moment (BR-18)', async () => {
    await ok(sell(ravi, phones(1)));
    await prisma.product.update({ where: { id: phoneId }, data: { price: '1' } });

    expect((await get('/me/sales', ravi.header)).body.items[0].amount).toBe('1000.00');
  });

  it.each([
    ['zero', { quantity: 0 }],
    ['a fraction', { quantity: 1.5 }],
    ['an unknown method', { paymentMethod: 'CREDIT' }],
    ['no method', { paymentMethod: undefined }],
    ['a price that is not money', { priceSeen: 'cheap' }],
  ])('refuses %s', async (_name, change) => {
    const res = await sell(ravi, { ...phones(1), ...change });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses a product that does not exist', async () => {
    const res = await sell(ravi, { ...phones(1), productId: randomUUID() });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('NOT_ENOUGH_HELD');
  });
});

describe('BR-14 a sale is saved once', () => {
  it('needs a key', async () => {
    const res = await request(app).post('/api/v1/me/sales').set(ravi.header).send(phones(1));
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });

  it('the same key gives the first sale back, also after a price change', async () => {
    const key = randomUUID();
    const first = await sell(ravi, phones(5), key);
    await prisma.product.update({ where: { id: phoneId }, data: { price: '2' } });
    const again = await sell(ravi, phones(5), key);

    expect(again.status).toBe(200);
    expect(again.headers['idempotent-replayed']).toBe('true');
    expect(again.body).toEqual(first.body);
    expect(await prisma.sale.count()).toBe(1);
  });

  it('ten times at the same moment is one sale', async () => {
    const key = randomUUID();
    const all = await Promise.all(Array.from({ length: 10 }, () => sell(ravi, phones(1), key)));

    expect(all.filter((r) => r.status === 201)).toHaveLength(1);
    expect(all.filter((r) => r.status === 200)).toHaveLength(9);
    expect(await prisma.sale.count()).toBe(1);
  });

  it('the same key for something else, or by someone else, is refused and shows nothing', async () => {
    await give(sita, phoneId, 5);
    const key = randomUUID();
    await ok(sell(ravi, phones(1), key));

    for (const res of [
      await sell(ravi, phones(2), key),
      await sell(ravi, phones(1, 'CARD'), key),
      await sell(sita, phones(1), key),
    ]) {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
      expect(res.body.error.details).toBeUndefined();
    }
  });
});

describe('US-27 cancel a wrong sale', () => {
  it('keeps it visible with the reason, counts it no more, and frees the units', async () => {
    const sale = await ok(sell(ravi, phones(5)));
    const res = await cancel(ravi, sale.id);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ id: sale.id, cancelReason: 'Typed the wrong number' });
    expect(res.body.cancelledAt).not.toBeNull();
    expect((await get('/me/sales', ravi.header)).body.total).toBe(1);
    expect((await get('/me/sales/summary', ravi.header)).body.total).toBe('0.00');
    expect((await sell(ravi, phones(5))).status).toBe(201);
  });

  it('needs a reason, and works once', async () => {
    const sale = await ok(sell(ravi, phones(1)));
    expect((await cancel(ravi, sale.id, '  ')).status).toBe(400);
    expect((await cancel(ravi, sale.id)).status).toBe(200);
    const again = await cancel(ravi, sale.id);
    expect(again.status).toBe(422);
    expect(again.body.error.code).toBe('SALE_NOT_CANCELLABLE');
  });

  it("answers 404 for another employee's sale", async () => {
    const sale = await ok(sell(ravi, phones(1)));
    expect((await cancel(sita, sale.id)).status).toBe(404);
    expect(
      (await prisma.sale.findUniqueOrThrow({ where: { id: sale.id } })).cancelledAt,
    ).toBeNull();
  });

  it('is refused once the return is recorded (BR-19)', async () => {
    const sale = await ok(sell(ravi, phones(2)));
    await ok(comeBack(ravi, [[phoneId, 5, 3]]));

    const res = await cancel(ravi, sale.id);
    expect(res.status).toBe(422);
    expect(res.body.error.message).toContain('RET-000001');
  });
});

describe('BR-20 the evening return against the sales entered', () => {
  it('claims the open sales and shows units and money per product', async () => {
    await give(ravi, cableId, 10);
    await ok(sell(ravi, phones(2, 'UPI')));
    await ok(sell(ravi, phones(1, 'CASH')));
    await ok(sell(ravi, cables(4, 'CARD')));
    const wrong = await ok(sell(ravi, cables(1)));
    await cancel(ravi, wrong.id);

    const res = await comeBack(ravi, [
      [phoneId, 5, 2],
      [cableId, 10, 5],
    ]);

    // Saved although one cable is missing: a difference warns, it does not block.
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      totalSoldUnits: 8,
      totalSoldValue: '4252.50',
      totalEnteredSold: 7,
      totalReceived: '4002.00',
    });
    expect(res.body.items).toMatchObject([
      { name: 'Cable', sold: 5, enteredSold: 4, received: '1002.00' },
      { name: 'Phone X', sold: 3, enteredSold: 3, received: '3000.00' },
    ]);
    const mine = (await get('/me/sales', ravi.header)).body.items;
    expect(mine.map((s: { return: { number: string } | null }) => s.return?.number)).toEqual([
      undefined, // the cancelled one
      'RET-000001',
      'RET-000001',
      'RET-000001',
    ]);
  });

  it('starts fresh afterwards: old sales do not count against new stock', async () => {
    await ok(sell(ravi, phones(5)));
    await ok(comeBack(ravi, [[phoneId, 5, 0]]));
    await give(ravi, phoneId, 2);

    expect((await get('/me/stock', ravi.header)).body.items[0].enteredSold).toBe(0);
    expect((await sell(ravi, phones(2))).status).toBe(201);
    const second = await ok(comeBack(ravi, [[phoneId, 2, 0]]));
    expect(second.totalEnteredSold).toBe(2);
  });

  it('a sale at the same moment is either in the return or refused, never lost', async () => {
    const [returned, ...sales] = await Promise.all([
      comeBack(ravi, [[phoneId, 5, 0]]),
      ...Array.from({ length: 5 }, () => sell(ravi, phones(1))),
    ]);
    const accepted = sales.filter((s) => s.status === 201).length;

    expect(returned!.status).toBe(201);
    expect(returned!.body.totalEnteredSold).toBe(accepted);
    expect(await prisma.sale.count({ where: { returnId: null } })).toBe(0);
  });

  it('an allocation cannot be cancelled when its stock is already entered as sold', async () => {
    const extra = await give(ravi, phoneId, 3);
    await ok(sell(ravi, phones(6)));
    const undo = () => post(`/allocations/${extra.id}/cancel`, { reason: 'Mistake' });

    const res = await undo();
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('ALLOCATION_NOT_CANCELLABLE');
    const { items } = (await get('/me/sales', ravi.header)).body;
    await cancel(ravi, items[0].id);
    expect((await undo()).status).toBe(200);
  });
});

describe('US-28 amount received', () => {
  beforeEach(async () => {
    await give(sita, cableId, 10);
    await ok(sell(ravi, phones(2, 'UPI')));
    await ok(sell(ravi, phones(1, 'CASH')));
    await ok(sell(sita, cables(3, 'CASH')));
    await ok(sell(sita, cables(1, 'BANK_TRANSFER')));
    const wrong = await ok(sell(sita, cables(5, 'CARD')));
    await cancel(sita, wrong.id);
  });
  const all = {
    total: '4002.00',
    units: 7,
    byMethod: { CASH: '1751.50', UPI: '2000.00', CARD: '0.00', BANK_TRANSFER: '250.50' },
  };

  it('adds up exactly per method and per employee', async () => {
    const res = await get('/sales/summary');

    expect(res.body).toMatchObject(all);
    expect(res.body.byEmployee).toMatchObject([
      { employee: { code: 'EMP-0001' }, total: '3000.00', units: 3, byMethod: { UPI: '2000.00' } },
      { employee: { code: 'EMP-0002' }, total: '1002.00', units: 4, byMethod: { CASH: '751.50' } },
    ]);
  });

  it('counts a day by the Indian date', async () => {
    const yesterday = await daysAgo(1);
    const { sale } = { sale: await ok(sell(ravi, phones(1, 'CARD'))) };
    expect(sale.saleDate).toBe(todayInIndia());
    const on = async (day: string) =>
      (await get(`/sales/summary?from=${day}&to=${day}`)).body.total;

    expect(await on(yesterday)).toBe('4002.00');
    expect(await on(todayInIndia())).toBe('1000.00');
    expect((await get('/dashboard')).body.received).toMatchObject({
      total: '1000.00',
      units: 1,
      byMethod: { CARD: '1000.00', CASH: '0.00' },
    });
  });

  it('lists every sale, newest first, filtered', async () => {
    const list = async (query = '') => (await get(`/sales${query}`)).body;

    expect((await list()).items.map((s: { quantity: number }) => s.quantity)).toEqual([
      5, 1, 3, 1, 2,
    ]);
    expect((await list(`?employeeId=${ravi.employee.id}`)).total).toBe(2);
    expect((await list('?paymentMethod=CASH')).total).toBe(2);
    expect((await list(`?to=2020-01-01`)).total).toBe(0);
    expect(await list('?page=2&pageSize=2')).toMatchObject({ page: 2, total: 5 });
    expect((await get('/sales?from=2026-02-02&to=2026-02-01')).status).toBe(400);
  });

  it('the dashboard lists returns whose sales do not match, for 7 days', async () => {
    await ok(comeBack(ravi, [[phoneId, 5, 1]])); // 4 gone, 3 entered
    await ok(comeBack(sita, [[cableId, 10, 8]])); // 2 gone, 4 entered
    const gaps = async () => (await get('/dashboard')).body.salesGaps;

    expect(await gaps()).toMatchObject([
      { number: 'RET-000002', missingUnits: 0, missingValue: '0.00', extraUnits: 2 },
      {
        number: 'RET-000001',
        employee: { code: 'EMP-0001' },
        missingUnits: 1,
        missingValue: '1000.00',
        extraUnits: 0,
      },
    ]);
    await daysAgo(6);
    expect(await gaps()).toHaveLength(2);
    await daysAgo(1);
    expect(await gaps()).toEqual([]);
  });

  it('does not list a return that matches', async () => {
    await ok(comeBack(ravi, [[phoneId, 5, 2]]));
    expect((await get('/dashboard')).body.salesGaps).toEqual([]);
  });
});

describe('BR-15 who may see and do what', () => {
  it('admin pages are closed to employees, and employees enter only their own', async () => {
    for (const path of ['/sales', '/sales/summary']) {
      expect((await request(app).get(`/api/v1${path}`)).status).toBe(401);
      expect((await get(path, ravi.header)).status).toBe(403);
    }
    expect((await post('/me/sales', phones(1))).status).toBe(403);
  });

  it('I see only my sales and totals, whatever I send', async () => {
    await give(sita, phoneId, 5);
    await ok(sell(sita, phones(3)));
    await ok(sell(ravi, phones(1)));

    const list = await get(`/me/sales?employeeId=${sita.employee.id}`, ravi.header);
    expect(list.body.items.map((s: { quantity: number }) => s.quantity)).toEqual([1]);
    const sum = await get(`/me/sales/summary?employeeId=${sita.employee.id}`, ravi.header);
    expect(sum.body.total).toBe('1000.00');
    expect(sum.body.byEmployee).toHaveLength(1);
    // Sending an employeeId does not sell from someone else's stock either.
    const sale = await ok(sell(ravi, { ...phones(1), employeeId: sita.employee.id }));
    expect(sale.employee.id).toBe(ravi.employee.id);
  });
});

describe('the database refuses wrong sales itself', () => {
  const row = () => ({
    employeeId: ravi.employee.id,
    productId: phoneId,
    saleDate: new Date('2026-12-01'),
    quantity: 1,
    unitPrice: '10',
    paymentMethod: 'CASH' as const,
    idempotencyKey: randomUUID(),
  });
  it.each([
    ['quantity 0', { quantity: 0 }],
    ['a negative price', { unitPrice: '-1' }],
    ['cancelled without a reason', { cancelledAt: new Date() }],
    ['a reason without cancelling', { cancelReason: 'x' }],
  ])('%s', async (_name, change) => {
    await expect(prisma.sale.create({ data: { ...row(), ...change } })).rejects.toThrow();
    await expect(prisma.sale.create({ data: row() })).resolves.toBeTruthy();
  });

  it('cancelled AND covered by a return', async () => {
    const sale = await ok(sell(ravi, phones(2)));
    await ok(comeBack(ravi, [[phoneId, 5, 3]]));
    await expect(
      prisma.sale.update({
        where: { id: sale.id },
        data: { cancelledAt: new Date(), cancelReason: 'x' },
      }),
    ).rejects.toThrow();
  });
});
