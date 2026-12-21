/**
 * Acceptance tests for authentication, written BEFORE the code.
 * Each describe block maps to a user story in docs/stage-01-requirements.md.
 *
 *   US-01 admin login (+ lockout, NFR-03)
 *   US-02 employee login, view-only, sees only own data
 *   US-03 change own password (+ forced change after a reset)
 *   US-04 log out; sessions end after 12 hours (NFR-04)
 */
import { SignJWT } from 'jose';
import request from 'supertest';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/modules/auth/password.js';
import { prisma, resetDatabase } from './helpers/db.js';
import { createGuardedApp } from './helpers/guarded-app.js';

const app = createApp();
/** A tiny app with one admin-only route, to prove the role guard (see helpers/guarded-app.ts). */
const guarded = createGuardedApp();
const PASSWORD = 'correct-horse-battery';

beforeEach(() => resetDatabase());
afterAll(() => prisma.$disconnect());

async function makeUser(
  over: Partial<{
    login: string;
    role: 'ADMIN' | 'EMPLOYEE';
    isActive: boolean;
    mustChangePassword: boolean;
    password: string;
  }> = {},
) {
  return prisma.user.create({
    data: {
      login: over.login ?? 'owner',
      passwordHash: await hashPassword(over.password ?? PASSWORD),
      role: over.role ?? 'ADMIN',
      isActive: over.isActive ?? true,
      mustChangePassword: over.mustChangePassword ?? false,
    },
  });
}

async function makeEmployeeUser(login = 'ravi', status: 'ACTIVE' | 'INACTIVE' = 'ACTIVE') {
  const user = await makeUser({ login, role: 'EMPLOYEE' });
  const employee = await prisma.employee.create({
    data: {
      code: 'EMP-0001',
      fullName: 'Ravi Kumar',
      phone: '9000000001',
      joinedOn: new Date('2026-01-01'),
      status,
      userId: user.id,
    },
  });
  return { user, employee };
}

const login = (l: string, password: string) =>
  request(app).post('/api/v1/auth/login').send({ login: l, password });

async function tokenFor(l = 'owner', password = PASSWORD) {
  const res = await login(l, password);
  return res.body.token as string;
}

const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

describe('US-01 admin login', () => {
  it('logs in with the correct login and password', async () => {
    await makeUser();

    const res = await login('owner', PASSWORD);

    expect(res.status).toBe(200);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toMatchObject({
      login: 'owner',
      role: 'ADMIN',
      mustChangePassword: false,
    });
    expect(new Date(res.body.expiresAt).getTime()).toBeGreaterThan(Date.now() + 11.9 * 3600_000);
  });

  it('ignores capital letters in the login name (BR-16)', async () => {
    await makeUser({ login: 'Owner' });

    expect((await login('OWNER', PASSWORD)).status).toBe(200);
  });

  it('never returns the password hash', async () => {
    await makeUser();

    const res = await login('owner', PASSWORD);

    expect(JSON.stringify(res.body)).not.toMatch(/hash|argon2/i);
  });

  it('gives the same answer for a wrong password, an unknown login and an inactive account', async () => {
    await makeUser();
    await makeUser({ login: 'gone', isActive: false });

    const wrongPassword = await login('owner', 'nope-nope-nope');
    const unknownLogin = await login('nobody', PASSWORD);
    const inactive = await login('gone', PASSWORD);

    for (const res of [wrongPassword, unknownLogin, inactive]) {
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
      expect(res.body.error.message).toBe('Login or password is incorrect');
    }
  });

  it('rejects a missing field with a validation error', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({ login: 'owner' });

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('records the time of the last successful login', async () => {
    const u = await makeUser();

    await login('owner', PASSWORD);

    const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(after.lastLoginAt).not.toBeNull();
  });

  describe('lockout (NFR-03)', () => {
    it('locks the login after 5 wrong passwords in a row, even for the right password', async () => {
      await makeUser();

      for (let i = 0; i < 5; i++) {
        expect((await login('owner', 'wrong-password')).status).toBe(401);
      }
      const locked = await login('owner', PASSWORD);

      expect(locked.status).toBe(429);
      expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
    });

    it('does not lock after 4 wrong passwords', async () => {
      await makeUser();

      for (let i = 0; i < 4; i++) await login('owner', 'wrong-password');

      expect((await login('owner', PASSWORD)).status).toBe(200);
    });

    it('a correct login resets the count', async () => {
      const u = await makeUser();
      for (let i = 0; i < 4; i++) await login('owner', 'wrong-password');

      await login('owner', PASSWORD);

      const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      expect(after.failedLoginCount).toBe(0);
    });

    it('lets the user in again once the 15 minutes have passed', async () => {
      const u = await makeUser();
      await prisma.user.update({
        where: { id: u.id },
        data: { failedLoginCount: 0, lockedUntil: new Date(Date.now() - 1000) },
      });

      expect((await login('owner', PASSWORD)).status).toBe(200);
    });

    it('locks for about 15 minutes', async () => {
      const u = await makeUser();
      for (let i = 0; i < 5; i++) await login('owner', 'wrong-password');

      const after = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
      const minutes = (after.lockedUntil!.getTime() - Date.now()) / 60_000;
      expect(minutes).toBeGreaterThan(14);
      expect(minutes).toBeLessThanOrEqual(15);
    });
  });
});

describe('US-02 employee login (view-only)', () => {
  it('logs an employee in and reports their role', async () => {
    await makeEmployeeUser();

    const res = await login('ravi', PASSWORD);

    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('EMPLOYEE');
    expect(res.body.user.employee).toMatchObject({ code: 'EMP-0001', fullName: 'Ravi Kumar' });
  });

  it('refuses login when the employee record is inactive', async () => {
    await makeEmployeeUser('ravi', 'INACTIVE');

    const res = await login('ravi', PASSWORD);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('refuses an employee token on an admin-only route', async () => {
    await makeEmployeeUser();
    const token = await tokenFor('ravi');

    const res = await request(guarded).post('/admin-check').set(bearer(token));

    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('lets an admin token through the same admin-only route', async () => {
    await makeUser();
    const token = await tokenFor();

    const res = await request(guarded).post('/admin-check').set(bearer(token));

    expect(res.status).toBe(204);
  });
});

describe('who am I: GET /auth/me', () => {
  it('returns the current user', async () => {
    await makeUser();
    const token = await tokenFor();

    const res = await request(app).get('/api/v1/auth/me').set(bearer(token));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ login: 'owner', role: 'ADMIN', mustChangePassword: false });
  });

  it('refuses a request with no token', async () => {
    const res = await request(app).get('/api/v1/auth/me');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('refuses a garbage token', async () => {
    const res = await request(app).get('/api/v1/auth/me').set(bearer('not.a.token'));

    expect(res.status).toBe(401);
  });

  it('refuses a token signed with a different secret', async () => {
    const u = await makeUser();
    const forged = await new SignJWT({ role: 'ADMIN', ver: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(u.id)
      .setIssuer('analytix-api')
      .setAudience('analytix-clients')
      .setExpirationTime('12h')
      .sign(new TextEncoder().encode('some-other-secret-some-other-secret-1234'));

    const res = await request(app).get('/api/v1/auth/me').set(bearer(forged));

    expect(res.status).toBe(401);
  });

  it('refuses an expired token (NFR-04)', async () => {
    const u = await makeUser();
    const expired = await new SignJWT({ role: 'ADMIN', ver: 0 })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject(u.id)
      .setIssuer('analytix-api')
      .setAudience('analytix-clients')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 13 * 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 3600)
      .sign(new TextEncoder().encode(process.env.JWT_SECRET!));

    const res = await request(app).get('/api/v1/auth/me').set(bearer(expired));

    expect(res.status).toBe(401);
  });

  it('refuses a token once the account is deactivated', async () => {
    const u = await makeUser();
    const token = await tokenFor();
    await prisma.user.update({ where: { id: u.id }, data: { isActive: false } });

    expect((await request(app).get('/api/v1/auth/me').set(bearer(token))).status).toBe(401);
  });
});

describe('US-03 change own password', () => {
  const change = (token: string, currentPassword: string, newPassword: string) =>
    request(app)
      .post('/api/v1/auth/change-password')
      .set(bearer(token))
      .send({ currentPassword, newPassword });

  it('changes the password; the new one works and the old one does not', async () => {
    await makeUser();
    const token = await tokenFor();

    const res = await change(token, PASSWORD, 'a-brand-new-password');

    expect(res.status).toBe(200);
    expect((await login('owner', 'a-brand-new-password')).status).toBe(200);
    expect((await login('owner', PASSWORD)).status).toBe(401);
  });

  it('needs the correct current password', async () => {
    await makeUser();
    const token = await tokenFor();

    const res = await change(token, 'not-my-password', 'a-brand-new-password');

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('requires at least 8 characters', async () => {
    await makeUser();
    const token = await tokenFor();

    const res = await change(token, PASSWORD, 'short');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('must differ from the current password', async () => {
    await makeUser();
    const token = await tokenFor();

    const res = await change(token, PASSWORD, PASSWORD);

    expect(res.status).toBe(400);
  });

  it('ends every other session but returns a fresh token for this one', async () => {
    await makeUser();
    const oldToken = await tokenFor();

    const res = await change(oldToken, PASSWORD, 'a-brand-new-password');

    expect((await request(app).get('/api/v1/auth/me').set(bearer(oldToken))).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(bearer(res.body.token))).status).toBe(
      200,
    );
  });

  describe('after an admin reset (must change password)', () => {
    it('login works but the token only allows /me and change-password', async () => {
      await makeUser({ mustChangePassword: true });
      const res = await login('owner', PASSWORD);

      expect(res.status).toBe(200);
      expect(res.body.user.mustChangePassword).toBe(true);
      expect((await request(app).get('/api/v1/auth/me').set(bearer(res.body.token))).status).toBe(
        200,
      );

      const blocked = await request(guarded).post('/admin-check').set(bearer(res.body.token));
      expect(blocked.status).toBe(403);
      expect(blocked.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');
    });

    it('is cleared by changing the password', async () => {
      await makeUser({ mustChangePassword: true });
      const token = await tokenFor();

      const res = await change(token, PASSWORD, 'a-brand-new-password');

      expect(res.status).toBe(200);
      expect((await request(guarded).post('/admin-check').set(bearer(res.body.token))).status).toBe(
        204,
      );
    });
  });
});

describe('US-04 log out', () => {
  it('"log out everywhere" invalidates all existing tokens', async () => {
    await makeUser();
    const t1 = await tokenFor();
    const t2 = await tokenFor();

    const res = await request(app).post('/api/v1/auth/logout-all').set(bearer(t1));

    expect(res.status).toBe(204);
    expect((await request(app).get('/api/v1/auth/me').set(bearer(t1))).status).toBe(401);
    expect((await request(app).get('/api/v1/auth/me').set(bearer(t2))).status).toBe(401);
  });

  it('a new login after logging out everywhere works', async () => {
    await makeUser();
    const t1 = await tokenFor();
    await request(app).post('/api/v1/auth/logout-all').set(bearer(t1));

    expect((await login('owner', PASSWORD)).status).toBe(200);
  });

  it('plain logout is acknowledged (the device discards its token)', async () => {
    await makeUser();
    const token = await tokenFor();

    expect((await request(app).post('/api/v1/auth/logout').set(bearer(token))).status).toBe(204);
  });
});
