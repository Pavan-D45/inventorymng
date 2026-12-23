/**
 * Acceptance tests for the employee's own view (US-25, BR-15), written BEFORE
 * the code. The point of most of them: whatever an employee sends, they only
 * ever see their own data.
 */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { moveStock } from '../src/modules/inventory/inventory.service.js';
import { adminToken, employeeToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';

const app = createApp();
type Emp = Awaited<ReturnType<typeof employeeToken>>;
let admin: Awaited<ReturnType<typeof adminToken>>;
let ravi: Emp;
let sita: Emp;
let phoneId: string;
const ids: Record<string, string> = {};

const get = (path: string, h?: Record<string, string>) => {
  const req = request(app).get(`/api/v1${path}`);
  return h ? req.set(h) : req;
};
const post = async (path: string, body: object) => {
  const res = await request(app)
    .post(`/api/v1${path}`)
    .set(admin.header)
    .set('Idempotency-Key', randomUUID())
    .send(body);
  expect(res.status).toBe(201);
  return res.body.id as string;
};

beforeEach(async () => {
  await resetDatabase();
  admin = await adminToken();
  ravi = await employeeToken('ravi', 'EMP-0001', '9000000001');
  sita = await employeeToken('sita', 'EMP-0002', '9000000002');
  const category = await prisma.category.create({ data: { name: 'Phones' } });
  phoneId = (
    await prisma.product.create({
      data: { name: 'Phone X', categoryId: category.id, price: '1000.00' },
    })
  ).id;
  await prisma.$transaction((tx) =>
    moveStock(tx, {
      productId: phoneId,
      quantity: 100,
      type: 'STOCK_RECEIVED',
      from: { location: 'EXTERNAL' },
      to: { location: 'SHOP' },
      createdById: admin.user.id,
    }),
  );
  const give = (e: Emp, quantity: number) =>
    post('/allocations', {
      employeeId: e.employee.id,
      items: [{ productId: phoneId, quantity }],
    });
  const back = (e: Emp, heldSeen: number, unsold: number) =>
    post('/returns', {
      employeeId: e.employee.id,
      items: [{ productId: phoneId, heldSeen, unsold }],
    });
  ids.raviAlloc = await give(ravi, 10);
  ids.raviReturn = await back(ravi, 10, 4);
  ids.sitaAlloc = await give(sita, 7);
  ids.sitaReturn = await back(sita, 7, 1);
  await give(ravi, 3);
});
afterAll(() => prisma.$disconnect());

describe('US-25 employee home', () => {
  it('needs a token (401) and is for employees only (admin 403)', async () => {
    const paths = [
      '/me/profile',
      '/me/stock',
      '/me/allocations',
      `/me/allocations/${ids.raviAlloc}`,
      '/me/returns',
      '/me/sales',
      '/me/sales/summary',
      `/me/returns/${ids.raviReturn}`,
    ];
    for (const path of paths) {
      expect((await get(path)).status).toBe(401);
      expect((await get(path, admin.header)).status).toBe(403);
    }
  });

  it('shows my profile', async () => {
    const res = await get('/me/profile', ravi.header);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      id: ravi.employee.id,
      code: 'EMP-0001',
      phone: '9000000001',
      login: 'ravi',
    });
  });

  it('shows the stock I hold now, and an empty list when I hold nothing', async () => {
    const mine = await get('/me/stock', ravi.header);
    expect(mine.body.items).toEqual([
      {
        productId: phoneId,
        name: 'Phone X',
        price: '1000.00',
        quantity: 3,
        value: '3000.00',
        enteredSold: 0,
      },
    ]);
    expect((await get('/me/stock', sita.header)).body.items).toEqual([]);
  });

  it('lists only my allocations and returns, newest first', async () => {
    const allocations = await get('/me/allocations', ravi.header);
    expect(allocations.body.total).toBe(2);
    expect(allocations.body.items.map((a: { totalUnits: number }) => a.totalUnits)).toEqual([
      3, 10,
    ]);
    const returns = await get('/me/returns', ravi.header);
    expect(returns.body.items.map((r: { id: string }) => r.id)).toEqual([ids.raviReturn]);
  });

  it("ignores an employeeId in the address: I cannot ask for someone else's", async () => {
    for (const kind of ['allocations', 'returns']) {
      const res = await get(`/me/${kind}?employeeId=${sita.employee.id}`, ravi.header);
      expect(res.status).toBe(200);
      const owners = res.body.items.map((i: { employee: { id: string } }) => i.employee.id);
      expect(new Set(owners)).toEqual(new Set([ravi.employee.id]));
    }
  });

  it('opens my own documents, without naming the admin who recorded them', async () => {
    const a = await get(`/me/allocations/${ids.raviAlloc}`, ravi.header);
    expect(a.status).toBe(200);
    expect(a.body.items).toEqual([{ productId: phoneId, name: 'Phone X', quantity: 10 }]);
    const r = await get(`/me/returns/${ids.raviReturn}`, ravi.header);
    expect(r.status).toBe(200);
    expect(r.body.items[0]).toMatchObject({ held: 10, unsold: 4, sold: 6 });
    for (const body of [a.body, r.body]) {
      expect(body.createdBy).toBeUndefined();
      expect(body.cancelledBy).toBeUndefined();
    }
  });

  it("answers 404, not 403, for another employee's document", async () => {
    expect((await get(`/me/allocations/${ids.sitaAlloc}`, ravi.header)).status).toBe(404);
    expect((await get(`/me/returns/${ids.sitaReturn}`, ravi.header)).status).toBe(404);
  });

  it('is closed while a password change is pending', async () => {
    await prisma.user.update({ where: { id: ravi.user.id }, data: { mustChangePassword: true } });
    const res = await get('/me/stock', ravi.header);
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
  });
});
