/**
 * Starting data. Run with `npm run db:seed` (also runs after `db:reset`).
 *
 * Safe to run many times: each row is created only if it does not exist yet
 * (upsert), so running it twice never creates duplicates.
 *
 * Phase 4 will add the first admin account here.
 */
import { prisma } from '../src/config/prisma.js';

const categories = [
  'Smartphones',
  'Air Conditioners',
  'Televisions',
  'Refrigerators',
  'Washing Machines',
  'Accessories',
  'Other Electronics',
];

async function main() {
  for (const name of categories) {
    await prisma.category.upsert({ where: { name }, update: {}, create: { name } });
  }
  const count = await prisma.category.count();
  console.log(`Seed complete: ${count} categories in the database.`);
}

main()
  .catch((err: unknown) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
