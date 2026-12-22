/**
 * Test helper: a user plus a valid token, without the slow password hashing.
 * (The real login flow is covered by auth.test.ts.)
 */
import { signToken } from '../../src/modules/auth/token.js';
import { prisma } from './db.js';

export async function adminToken(login = 'test-admin') {
  const user = await prisma.user.create({
    data: { login, passwordHash: 'not-a-real-hash', role: 'ADMIN' },
  });
  const { token } = await signToken(user.id, 'ADMIN', user.tokenVersion);
  return { user, token, header: { Authorization: `Bearer ${token}` } };
}

export async function employeeToken(
  login = 'test-employee',
  code = 'EMP-0001',
  phone = '9000000001',
) {
  const user = await prisma.user.create({
    data: { login, passwordHash: 'not-a-real-hash', role: 'EMPLOYEE' },
  });
  const employee = await prisma.employee.create({
    data: {
      code,
      fullName: 'Ravi Kumar',
      phone,
      joinedOn: new Date('2026-01-01'),
      userId: user.id,
    },
  });
  const { token } = await signToken(user.id, 'EMPLOYEE', user.tokenVersion);
  return { user, employee, token, header: { Authorization: `Bearer ${token}` } };
}
