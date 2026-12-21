/**
 * Login-lockout columns (NFR-03): added by migration add_login_lockout.
 * The service logic comes in Stage 6; here we prove the database side.
 */
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma, resetDatabase } from './helpers/db.js';

beforeEach(() => resetDatabase());
afterAll(() => prisma.$disconnect());

const newUser = (login: string) => ({
  login,
  passwordHash: 'not-a-real-hash',
  role: 'ADMIN' as const,
});

describe('users: login lockout columns', () => {
  it('start unlocked with zero failed attempts', async () => {
    const u = await prisma.user.create({ data: newUser('owner') });

    expect(u.failedLoginCount).toBe(0);
    expect(u.lockedUntil).toBeNull();
  });

  it('can record a lock time', async () => {
    const until = new Date('2026-12-22T10:15:00Z');
    const u = await prisma.user.create({
      data: { ...newUser('owner'), failedLoginCount: 5, lockedUntil: until },
    });

    expect(u.lockedUntil?.toISOString()).toBe(until.toISOString());
  });

  it('refuse a negative failed-attempt count', async () => {
    await expect(
      prisma.user.create({ data: { ...newUser('owner'), failedLoginCount: -1 } }),
    ).rejects.toThrow(/users_failed_login_count_check/);
  });

  it('treat logins as case-insensitive (BR-16)', async () => {
    await prisma.user.create({ data: newUser('Owner') });

    await expect(prisma.user.create({ data: newUser('OWNER') })).rejects.toThrow();
  });
});
