/**
 * Test helpers for the database.
 */
import { prisma } from '../../src/config/prisma.js';

/**
 * Empties every table (except Prisma's migration history) so each test file
 * starts from a clean database. TRUNCATE is not blocked by the ledger's
 * append-only trigger, which only guards row UPDATE and DELETE.
 */
export async function resetDatabase() {
  const rows = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'`;
  if (rows.length === 0) return;
  const tables = rows.map((r) => `"public"."${r.tablename}"`).join(', ');
  await prisma.$executeRawUnsafe(`TRUNCATE TABLE ${tables} RESTART IDENTITY CASCADE`);
}

/** The smallest set of rows needed to work with stock. */
export async function createBasicFixtures() {
  const user = await prisma.user.create({
    data: { login: 'test-admin', passwordHash: 'not-a-real-hash', role: 'ADMIN' },
  });
  const category = await prisma.category.create({ data: { name: 'Smartphones' } });
  const product = await prisma.product.create({
    data: { name: 'Galaxy A15 128GB', categoryId: category.id, price: '14999.00' },
  });
  const employee = await prisma.employee.create({
    data: {
      code: 'EMP-0001',
      fullName: 'Ravi Kumar',
      phone: '9000000001',
      joinedOn: new Date('2026-01-01'),
    },
  });
  return { user, category, product, employee };
}

export { prisma };
