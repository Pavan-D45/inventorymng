/**
 * Authentication business logic: login, who-am-I, change password, logout.
 * No Express here (the service layer never sees requests), so every rule can
 * be tested and reused without HTTP.
 */
import type { AuthUser, ChangePasswordResponse, LoginResponse } from '@em/shared';
import { prisma } from '../../config/prisma.js';
import { accountLocked, invalidCredentials, unauthorized } from '../../lib/errors.js';
import type { ChangePasswordBody, LoginBody } from './auth.schema.js';
import type { AuthContext } from './auth.types.js';
import { hashPassword, verifyAgainstDecoy, verifyPassword } from './password.js';
import { signToken, verifyToken } from './token.js';

/** NFR-03: 5 wrong passwords in a row lock the login for 15 minutes. */
export const MAX_FAILED_ATTEMPTS = 5;
export const LOCK_MINUTES = 15;

const userWithEmployee = {
  employee: { select: { id: true, code: true, fullName: true, status: true } },
};

type UserRow = NonNullable<Awaited<ReturnType<typeof findUserByLogin>>>;

function findUserByLogin(login: string) {
  // The login column is case-insensitive (citext), so "Owner" finds "owner".
  return prisma.user.findUnique({ where: { login }, include: userWithEmployee });
}

/** An account may sign in only if it is active and, for an employee, so is the employee. */
function canSignIn(user: UserRow): boolean {
  if (!user.isActive) return false;
  if (user.role === 'EMPLOYEE') return user.employee?.status === 'ACTIVE';
  return true;
}

function toAuthUser(user: UserRow): AuthUser {
  return {
    id: user.id,
    login: user.login,
    role: user.role,
    mustChangePassword: user.mustChangePassword,
    employee: user.employee
      ? { id: user.employee.id, code: user.employee.code, fullName: user.employee.fullName }
      : null,
  };
}

export async function login(input: LoginBody): Promise<LoginResponse> {
  const user = await findUserByLogin(input.login);

  if (!user) {
    // Spend the same time as a real check so timing does not reveal that
    // the login does not exist.
    await verifyAgainstDecoy(input.password);
    throw invalidCredentials();
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const retryAfterSeconds = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 1000);
    throw accountLocked(retryAfterSeconds);
  }

  const passwordOk = await verifyPassword(user.passwordHash, input.password);
  if (!passwordOk) {
    await recordFailure(user.id);
    throw invalidCredentials();
  }

  // Correct password but not allowed in: same answer as a wrong password.
  if (!canSignIn(user)) throw invalidCredentials();

  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: now },
  });

  const { token, expiresAt } = await signToken(user.id, user.role, user.tokenVersion);
  return { token, expiresAt: expiresAt.toISOString(), user: toAuthUser(user) };
}

/**
 * Counts a wrong password. The increment is done by the database in one step,
 * so two simultaneous wrong attempts cannot both read "4" and both write "5".
 * The 5th failure locks the login and restarts the count.
 */
async function recordFailure(userId: string): Promise<void> {
  const { failedLoginCount } = await prisma.user.update({
    where: { id: userId },
    data: { failedLoginCount: { increment: 1 } },
    select: { failedLoginCount: true },
  });
  if (failedLoginCount >= MAX_FAILED_ATTEMPTS) {
    await prisma.user.update({
      where: { id: userId },
      data: {
        failedLoginCount: 0,
        lockedUntil: new Date(Date.now() + LOCK_MINUTES * 60_000),
      },
    });
  }
}

/**
 * Turns a bearer token into the current user, or null if it is not valid.
 * Reads the database on EVERY request (ADR-07) so that deactivating an
 * account, changing a role or "log out everywhere" works immediately.
 */
export async function resolveToken(token: string): Promise<AuthContext | null> {
  const claims = await verifyToken(token);
  if (!claims) return null;

  const user = await prisma.user.findUnique({
    where: { id: claims.userId },
    include: userWithEmployee,
  });
  if (!user || user.tokenVersion !== claims.tokenVersion || !canSignIn(user)) return null;

  return {
    userId: user.id,
    role: user.role,
    employeeId: user.employee?.id ?? null,
    mustChangePassword: user.mustChangePassword,
  };
}

export async function getMe(userId: string): Promise<AuthUser> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: userWithEmployee });
  if (!user) throw unauthorized();
  return toAuthUser(user);
}

export async function changePassword(
  userId: string,
  input: ChangePasswordBody,
): Promise<ChangePasswordResponse> {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw unauthorized();

  if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
    throw invalidCredentials();
  }

  // Bumping tokenVersion ends every other session of this user (NFR-04);
  // the new token we return keeps this device signed in.
  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      passwordHash: await hashPassword(input.newPassword),
      mustChangePassword: false,
      tokenVersion: { increment: 1 },
    },
  });
  const { token, expiresAt } = await signToken(updated.id, updated.role, updated.tokenVersion);
  return { token, expiresAt: expiresAt.toISOString() };
}

/** "Log out everywhere": every token issued so far stops working. */
export async function logoutEverywhere(userId: string): Promise<void> {
  await prisma.user.update({ where: { id: userId }, data: { tokenVersion: { increment: 1 } } });
}
