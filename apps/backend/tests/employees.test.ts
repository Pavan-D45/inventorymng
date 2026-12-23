/**
 * Acceptance tests for employees, written BEFORE the code.
 *   US-10 add and edit   US-11 deactivate   US-12 create a login
 *   US-13 reset password US-14 profile and stock held
 */
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { adminToken, employeeToken } from './helpers/auth.js';
import { prisma, resetDatabase } from './helpers/db.js';

const app = createApp();
let admin: Awaited<ReturnType<typeof adminToken>>;

beforeEach(async () => {
  await resetDatabase();
  admin = await adminToken();
});
afterAll(() => prisma.$disconnect());

const api = {
  get: (path: string, h: Record<string, string> = admin.header) =>
    request(app).get(`/api/v1${path}`).set(h),
  post: (path: string, body: object, h: Record<string, string> = admin.header) =>
    request(app).post(`/api/v1${path}`).set(h).send(body),
  patch: (path: string, body: object, h: Record<string, string> = admin.header) =>
    request(app).patch(`/api/v1${path}`).set(h).send(body),
};

const valid = (over: Record<string, unknown> = {}) => ({
  fullName: 'Ravi Kumar',
  phone: '9000000001',
  joinedOn: '2026-03-01',
  ...over,
});

const create = (over: Record<string, unknown> = {}) => api.post('/employees', valid(over));

/** Gives an employee some stock to hold, directly in the database. */
async function giveStock(employeeId: string, quantity: number, price = '1000.00') {
  const category = await prisma.category.create({ data: { name: `C${Math.random()}` } });
  const product = await prisma.product.create({
    data: { name: `P${Math.random()}`, categoryId: category.id, price },
  });
  await prisma.inventoryBalance.create({
    data: { productId: product.id, location: 'EMPLOYEE', employeeId, quantity },
  });
  return product;
}

describe('access rules', () => {
  it('refuses everything without a token', async () => {
    expect((await request(app).get('/api/v1/employees')).status).toBe(401);
    expect((await request(app).post('/api/v1/employees').send(valid())).status).toBe(401);
  });

  it('refuses an employee on every employee-management route', async () => {
    const emp = await employeeToken();
    const id = emp.employee.id;

    const results = await Promise.all([
      api.get('/employees', emp.header),
      api.post('/employees', valid({ phone: '9111111111' }), emp.header),
      api.get(`/employees/${id}`, emp.header),
      api.patch(`/employees/${id}`, { fullName: 'X' }, emp.header),
      api.post(
        `/employees/${id}/login`,
        { login: 'abc', temporaryPassword: 'password1' },
        emp.header,
      ),
      api.post(`/employees/${id}/reset-password`, { temporaryPassword: 'password1' }, emp.header),
      api.get(`/employees/${id}/stock`, emp.header),
    ]);

    for (const r of results) expect(r.status).toBe(403);
  });
});

describe('US-10 add an employee', () => {
  it('creates an employee with a readable ID', async () => {
    const res = await create({ email: 'ravi@example.com', address: '12 Market Road' });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      code: 'EMP-0001',
      fullName: 'Ravi Kumar',
      phone: '9000000001',
      email: 'ravi@example.com',
      address: '12 Market Road',
      joinedOn: '2026-03-01',
      status: 'ACTIVE',
      hasLogin: false,
      login: null,
      unitsHeld: 0,
    });
  });

  it('numbers employees in order', async () => {
    await create();
    const second = await create({ phone: '9000000002' });

    expect(second.body.code).toBe('EMP-0002');
  });

  it('tidies the phone number: spaces and dashes are removed', async () => {
    const res = await create({ phone: ' 90000-00001 ' });

    expect(res.body.phone).toBe('9000000001');
  });

  it.each([['fullName'], ['phone'], ['joinedOn']])('requires %s', async (field) => {
    const body = valid();
    delete (body as Record<string, unknown>)[field];

    const res = await api.post('/employees', body);

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it.each([['abc'], ['123'], ['90000000001234567']])('refuses the phone %j', async (phone) => {
    expect((await create({ phone })).status).toBe(400);
  });

  it('refuses a bad email and an impossible or oddly formatted date', async () => {
    expect((await create({ email: 'not-an-email' })).status).toBe(400);
    expect((await create({ joinedOn: '2026-02-30' })).status).toBe(400);
    expect((await create({ joinedOn: '01-03-2026' })).status).toBe(400);
  });

  it('refuses a phone number already used, even written differently', async () => {
    await create();

    const res = await create({ phone: '90000 00001' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
  });

  it('refuses an email already used, ignoring capital letters (BR-16)', async () => {
    await create({ email: 'ravi@example.com' });

    const res = await create({ phone: '9000000002', email: 'RAVI@Example.com' });

    expect(res.status).toBe(409);
  });

  it('allows many employees without an email', async () => {
    expect((await create({ phone: '9000000001' })).status).toBe(201);
    expect((await create({ phone: '9000000002', email: '' })).status).toBe(201);
    expect((await create({ phone: '9000000003' })).status).toBe(201);
  });

  it('does not use up an ID number when creation fails', async () => {
    await create();
    await create(); // duplicate phone: refused

    const next = await create({ phone: '9000000002' });

    expect(next.body.code).toBe('EMP-0002');
  });

  it('gives every employee a different ID even when created at the same moment', async () => {
    const results = await Promise.all(
      Array.from({ length: 8 }, (_, i) => create({ phone: `900000010${i}` })),
    );

    expect(results.every((r) => r.status === 201)).toBe(true);
    const codes = results.map((r) => r.body.code as string).sort();
    expect(codes).toEqual(Array.from({ length: 8 }, (_, i) => `EMP-000${i + 1}`));
  });
});

describe('US-10 edit an employee', () => {
  it('changes details, and clears optional fields with null', async () => {
    const e = (await create({ email: 'ravi@example.com', address: 'Old address' })).body;

    const res = await api.patch(`/employees/${e.id}`, {
      fullName: 'Ravi K.',
      phone: '9111111111',
      email: null,
      address: null,
      joinedOn: '2026-04-01',
    });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      fullName: 'Ravi K.',
      phone: '9111111111',
      email: null,
      address: null,
      joinedOn: '2026-04-01',
      code: 'EMP-0001',
    });
  });

  it('changes only what is sent', async () => {
    const e = (await create({ address: 'Keep me' })).body;

    const res = await api.patch(`/employees/${e.id}`, { fullName: 'New Name' });

    expect(res.body).toMatchObject({
      fullName: 'New Name',
      address: 'Keep me',
      phone: '9000000001',
    });
  });

  it('may keep its own phone number', async () => {
    const e = (await create()).body;

    expect((await api.patch(`/employees/${e.id}`, { phone: '9000000001' })).status).toBe(200);
  });

  it("refuses taking another employee's phone or email", async () => {
    await create({ email: 'a@example.com' });
    const b = (await create({ phone: '9000000002' })).body;

    expect((await api.patch(`/employees/${b.id}`, { phone: '9000000001' })).status).toBe(409);
    expect((await api.patch(`/employees/${b.id}`, { email: 'A@example.com' })).status).toBe(409);
  });

  it('refuses an empty change, and answers 404 / 400 for bad ids', async () => {
    const e = (await create()).body;

    expect((await api.patch(`/employees/${e.id}`, {})).status).toBe(400);
    expect(
      (await api.patch('/employees/019b0000-0000-7000-8000-000000000000', { fullName: 'X' }))
        .status,
    ).toBe(404);
    expect((await api.patch('/employees/not-a-uuid', { fullName: 'X' })).status).toBe(400);
  });
});

describe('US-10 / US-14 list and profile', () => {
  it('lists employees with paging, sorted by name', async () => {
    await create({ fullName: 'Charan', phone: '9000000003' });
    await create({ fullName: 'Asha', phone: '9000000001' });
    await create({ fullName: 'Bhanu', phone: '9000000002' });

    const res = await api.get('/employees?sort=name&page=1&pageSize=2');

    expect(res.status).toBe(200);
    expect(res.body.items.map((e: { fullName: string }) => e.fullName)).toEqual(['Asha', 'Bhanu']);
    expect(res.body).toMatchObject({ page: 1, pageSize: 2, total: 3 });
  });

  it('searches by name, code or phone', async () => {
    await create({ fullName: 'Ravi Kumar', phone: '9000000001' });
    await create({ fullName: 'Asha Rao', phone: '9888812345' });

    const names = async (q: string) =>
      (await api.get(`/employees?q=${encodeURIComponent(q)}`)).body.items.map(
        (e: { fullName: string }) => e.fullName,
      );

    expect(await names('ravi')).toEqual(['Ravi Kumar']);
    expect(await names('EMP-0002')).toEqual(['Asha Rao']);
    expect(await names('98888')).toEqual(['Asha Rao']);
    expect(await names('%')).toEqual([]);
  });

  it('filters by status', async () => {
    const a = (await create()).body;
    await create({ phone: '9000000002' });
    await api.patch(`/employees/${a.id}`, { status: 'INACTIVE' });

    const inactive = await api.get('/employees?status=INACTIVE');
    const active = await api.get('/employees?status=ACTIVE');

    expect(inactive.body.items.map((e: { id: string }) => e.id)).toEqual([a.id]);
    expect(active.body.total).toBe(1);
  });

  it('shows how many units each employee holds', async () => {
    const e = (await create()).body;
    await giveStock(e.id, 4);
    await giveStock(e.id, 6);

    const res = await api.get('/employees');

    expect(res.body.items[0].unitsHeld).toBe(10);
  });

  it('shows one employee with login details and stock held', async () => {
    const e = (await create()).body;
    await giveStock(e.id, 3, '2500.00');

    const res = await api.get(`/employees/${e.id}`);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ code: 'EMP-0001', unitsHeld: 3, valueHeld: '7500.00' });
  });

  it('lists the products an employee holds now', async () => {
    const e = (await create()).body;
    const p = await giveStock(e.id, 3, '2500.00');
    await giveStock(e.id, 0);

    const res = await api.get(`/employees/${e.id}/stock`);

    expect(res.status).toBe(200);
    expect(res.body.items).toEqual([
      {
        productId: p.id,
        name: p.name,
        price: '2500.00',
        quantity: 3,
        value: '7500.00',
        enteredSold: 0,
      },
    ]);
  });

  it('answers 404 for an unknown employee', async () => {
    expect((await api.get('/employees/019b0000-0000-7000-8000-000000000000')).status).toBe(404);
    expect((await api.get('/employees/019b0000-0000-7000-8000-000000000000/stock')).status).toBe(
      404,
    );
  });
});

describe('US-11 deactivate an employee', () => {
  it('deactivates and reactivates an employee who holds nothing', async () => {
    const e = (await create()).body;

    const off = await api.patch(`/employees/${e.id}`, { status: 'INACTIVE' });
    const on = await api.patch(`/employees/${e.id}`, { status: 'ACTIVE' });

    expect(off.body.status).toBe('INACTIVE');
    expect(on.body.status).toBe('ACTIVE');
  });

  it('refuses while the employee holds stock (BR-07)', async () => {
    const e = (await create()).body;
    await giveStock(e.id, 2);

    const res = await api.patch(`/employees/${e.id}`, { status: 'INACTIVE' });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('EMPLOYEE_HOLDS_STOCK');
    expect(res.body.error.details).toMatchObject({ unitsHeld: 2 });
    expect((await api.get(`/employees/${e.id}`)).body.status).toBe('ACTIVE');
  });

  it('is not blocked by an empty (zero) balance row', async () => {
    const e = (await create()).body;
    await giveStock(e.id, 0);

    expect((await api.patch(`/employees/${e.id}`, { status: 'INACTIVE' })).status).toBe(200);
  });

  it("ends the employee's sessions immediately", async () => {
    const emp = await employeeToken('ravi');
    expect((await api.get('/auth/me', emp.header)).status).toBe(200);

    await api.patch(`/employees/${emp.employee.id}`, { status: 'INACTIVE' });

    expect((await api.get('/auth/me', emp.header)).status).toBe(401);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: emp.user.id } });
    expect(user.tokenVersion).toBe(1);
  });
});

describe('US-12 create an employee login', () => {
  const makeLogin = (id: string, over: Record<string, unknown> = {}) =>
    api.post(`/employees/${id}/login`, {
      login: 'ravi',
      temporaryPassword: 'temp-pass-123',
      ...over,
    });

  it('creates a login that must change its password', async () => {
    const e = (await create()).body;

    const res = await makeLogin(e.id);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ login: 'ravi', role: 'EMPLOYEE', mustChangePassword: true });
    expect(JSON.stringify(res.body)).not.toMatch(/temp-pass|hash|argon/i);
    const profile = (await api.get(`/employees/${e.id}`)).body;
    expect(profile).toMatchObject({ hasLogin: true, login: 'ravi' });
  });

  it('lets the employee log in, forces a password change, then works normally', async () => {
    const e = (await create()).body;
    await makeLogin(e.id);

    const login = await request(app)
      .post('/api/v1/auth/login')
      .send({ login: 'RAVI', password: 'temp-pass-123' });
    expect(login.status).toBe(200);
    expect(login.body.user).toMatchObject({ role: 'EMPLOYEE', mustChangePassword: true });
    expect(login.body.user.employee).toMatchObject({ code: 'EMP-0001' });
    const auth = { Authorization: `Bearer ${login.body.token}` };

    const blocked = await api.get('/products', auth);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const changed = await api.post(
      '/auth/change-password',
      { currentPassword: 'temp-pass-123', newPassword: 'my-own-password' },
      auth,
    );
    expect(changed.status).toBe(200);
    const fresh = { Authorization: `Bearer ${changed.body.token}` };
    expect((await api.get('/products', fresh)).status).toBe(200);
  });

  it('refuses a login name already taken, ignoring capital letters', async () => {
    const a = (await create()).body;
    const b = (await create({ phone: '9000000002' })).body;
    await makeLogin(a.id);

    const res = await makeLogin(b.id, { login: 'RAVI' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('DUPLICATE');
  });

  it('refuses a second login for the same employee', async () => {
    const e = (await create()).body;
    await makeLogin(e.id);

    const res = await makeLogin(e.id, { login: 'ravi2' });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('LOGIN_EXISTS');
  });

  it('refuses a login for an inactive employee', async () => {
    const e = (await create()).body;
    await api.patch(`/employees/${e.id}`, { status: 'INACTIVE' });

    const res = await makeLogin(e.id);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('EMPLOYEE_INACTIVE');
  });

  it('refuses a short password, a badly formed login name and an unknown employee', async () => {
    const e = (await create()).body;

    expect((await makeLogin(e.id, { temporaryPassword: 'short' })).status).toBe(400);
    expect((await makeLogin(e.id, { login: 'a b' })).status).toBe(400);
    expect((await makeLogin(e.id, { login: 'ab' })).status).toBe(400);
    expect((await makeLogin('019b0000-0000-7000-8000-000000000000')).status).toBe(404);
  });
});

describe('US-13 reset an employee password', () => {
  const setup = async () => {
    const e = (await create()).body;
    await api.post(`/employees/${e.id}/login`, {
      login: 'ravi',
      temporaryPassword: 'temp-pass-123',
    });
    const first = await request(app)
      .post('/api/v1/auth/login')
      .send({ login: 'ravi', password: 'temp-pass-123' });
    return { e, oldToken: first.body.token as string };
  };

  it('sets a new temporary password, ends all sessions and forces a change', async () => {
    const { e, oldToken } = await setup();

    const res = await api.post(`/employees/${e.id}/reset-password`, {
      temporaryPassword: 'another-temp-456',
    });

    expect(res.status).toBe(204);
    expect((await api.get('/auth/me', { Authorization: `Bearer ${oldToken}` })).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ login: 'ravi', password: 'temp-pass-123' })
      ).status,
    ).toBe(401);
    const again = await request(app)
      .post('/api/v1/auth/login')
      .send({ login: 'ravi', password: 'another-temp-456' });
    expect(again.status).toBe(200);
    expect(again.body.user.mustChangePassword).toBe(true);
  });

  it('also unlocks a locked-out employee', async () => {
    const { e } = await setup();
    for (let i = 0; i < 5; i++) {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ login: 'ravi', password: 'wrong-wrong' });
    }
    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ login: 'ravi', password: 'temp-pass-123' })
      ).status,
    ).toBe(429);

    await api.post(`/employees/${e.id}/reset-password`, { temporaryPassword: 'another-temp-456' });

    expect(
      (
        await request(app)
          .post('/api/v1/auth/login')
          .send({ login: 'ravi', password: 'another-temp-456' })
      ).status,
    ).toBe(200);
  });

  it('refuses when the employee has no login, a short password, or is unknown', async () => {
    const e = (await create()).body;

    const none = await api.post(`/employees/${e.id}/reset-password`, {
      temporaryPassword: 'another-temp-456',
    });
    expect(none.status).toBe(422);
    expect(none.body.error.code).toBe('EMPLOYEE_HAS_NO_LOGIN');
    expect(
      (await api.post(`/employees/${e.id}/reset-password`, { temporaryPassword: 'x' })).status,
    ).toBe(400);
    expect(
      (
        await api.post('/employees/019b0000-0000-7000-8000-000000000000/reset-password', {
          temporaryPassword: 'another-temp-456',
        })
      ).status,
    ).toBe(404);
  });
});
