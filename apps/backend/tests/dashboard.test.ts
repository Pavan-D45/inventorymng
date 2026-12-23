/** Acceptance tests for the admin dashboard (US-24), written BEFORE the code. */
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { todayInIndia } from '../src/lib/time.js';
import { adminToken, employeeToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof adminToken>>;
let categoryId: string;

beforeEach(async () => {
  await resetDatabase();
  admin = await adminToken();
  categoryId = (await prisma.category.create({ data: { name: 'Phones' } })).id;
});
afterAll(() => prisma.$disconnect());

const get = (h: Record<string, string> = admin.header) =>
  request(app).get('/api/v1/dashboard').set(h);
const post = async (path: string, body: object) => {
  const res = await request(app)
    .post(`/api/v1${path}`)
    .set(admin.header)
    .set('Idempotency-Key', randomUUID())
    .send(body);
  expect(res.status).toBeLessThan(300);
  return res.body;
};

const product = async (name: string, stock: number, lowStockLevel = 0) => {
  const p = await prisma.product.create({
    data: { name, categoryId, price: '100', lowStockLevel },
  });
  if (stock > 0) {
    await post('/inventory/receipts', { lines: [{ productId: p.id, quantity: stock }] });
  }
  return p;
};
let phones = 0;
const employee = (fullName: string, status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') => {
  const n = String(++phones).padStart(4, '0');
  return prisma.employee.create({
    data: {
      code: `EMP-${n}`,
      fullName,
      phone: `900000${n}`,
      joinedOn: new Date('2026-01-01'),
      status,
    },
  });
};
const give = (employeeId: string, productId: string, quantity: number) =>
  post('/allocations', { employeeId, items: [{ productId, quantity }] });
/** Makes an allocation look as if it was made some days ago. */
const daysAgo = async (allocationId: string, days: number) => {
  const date = new Date(`${todayInIndia()}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - days);
  await prisma.stockAllocation.update({
    where: { id: allocationId },
    data: { allocationDate: date, createdAt: new Date(Date.now() - days * 86_400_000) },
  });
  return date.toISOString().slice(0, 10);
};

describe('US-24 dashboard', () => {
  it('is for admins only', async () => {
    expect((await request(app).get('/api/v1/dashboard')).status).toBe(401);
    expect((await get((await employeeToken()).header)).status).toBe(403);
  });

  it('works on an empty system', async () => {
    const res = await get();

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      date: todayInIndia(),
      activeProducts: 0,
      shopUnits: 0,
      activeEmployees: 0,
      employeeUnits: 0,
      received: {
        total: '0.00',
        units: 0,
        byMethod: { CASH: '0.00', UPI: '0.00', CARD: '0.00', BANK_TRANSFER: '0.00' },
      },
      salesGaps: [],
      notReturned: [],
      lowStock: { total: 0, items: [] },
      recentMovements: [],
    });
  });

  it('counts active products and employees, and units in the shop and with staff', async () => {
    const a = await product('Phone A', 50);
    await product('Phone B', 7);
    await prisma.product.create({
      data: { name: 'Retired', categoryId, price: '1', status: 'INACTIVE' },
    });
    const ravi = await employee('Ravi');
    const anil = await employee('Anil');
    await employee('Left', 'INACTIVE');
    await give(ravi.id, a.id, 12);
    await give(anil.id, a.id, 3);

    expect((await get()).body).toMatchObject({
      activeProducts: 2,
      shopUnits: 42,
      activeEmployees: 2,
      employeeUnits: 15,
    });
  });

  it('lists who still holds stock from an earlier day, oldest first', async () => {
    const a = await product('Phone A', 100);
    const [today, yesterday, older, returned, cancelled] = await Promise.all(
      ['Today', 'Yesterday', 'Older', 'Returned', 'Cancelled'].map((n) => employee(n)),
    );
    await give(today!.id, a.id, 1);
    const y = await daysAgo((await give(yesterday!.id, a.id, 2)).id, 1);
    // Two allocations: the date shown is the first one that was not returned.
    const o1 = await give(older!.id, a.id, 3);
    await give(older!.id, a.id, 4);
    const o = await daysAgo(o1.id, 3);
    await daysAgo((await give(returned!.id, a.id, 5)).id, 2);
    await post('/returns', {
      employeeId: returned!.id,
      items: [{ productId: a.id, heldSeen: 5, unsold: 5 }],
    });
    await give(returned!.id, a.id, 6); // fresh stock after the return
    const c = await give(cancelled!.id, a.id, 7);
    await post(`/allocations/${c.id}/cancel`, { reason: 'Mistake' });
    await daysAgo(c.id, 1);
    await give(cancelled!.id, a.id, 8);

    const { notReturned } = (await get()).body;

    expect(notReturned).toEqual([
      {
        employee: { id: older!.id, code: older!.code, fullName: 'Older' },
        unitsHeld: 7,
        since: o,
      },
      {
        employee: { id: yesterday!.id, code: yesterday!.code, fullName: 'Yesterday' },
        unitsHeld: 2,
        since: y,
      },
    ]);
  });

  it('shows at most 10 low-stock products, and how many there are', async () => {
    await product('Plenty', 50, 5);
    for (let i = 1; i <= 12; i++) await product(`Low ${String(i).padStart(2, '0')}`, 0, 5);

    const { lowStock } = (await get()).body;

    expect(lowStock.total).toBe(12);
    expect(lowStock.items).toHaveLength(10);
    expect(lowStock.items[0]).toMatchObject({ name: 'Low 01', shopStock: 0, lowStockLevel: 5 });
  });

  it('shows the last 10 movements, newest first', async () => {
    for (let i = 1; i <= 12; i++) await product(`Phone ${i}`, i);

    const { recentMovements } = (await get()).body;

    expect(recentMovements.map((m: { quantity: number }) => m.quantity)).toEqual([
      12, 11, 10, 9, 8, 7, 6, 5, 4, 3,
    ]);
  });
});
