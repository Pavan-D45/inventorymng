/**
 * The server side of the browser tests (apps/e2e), on its own database.
 *
 *   tsx scripts/e2e.ts serve      empty database, one admin, then the API
 *   tsx scripts/e2e.ts next-day   a night passes
 *   tsx scripts/e2e.ts audit      fails unless every stock number equals its history
 *
 * Playwright runs these; the admin's password is random and new on every run.
 */
import {
  letOneDayPass,
  preparePracticeDatabase,
  usePracticeDatabase,
} from './lib/practice-database.js';

const part = Number(process.env.E2E_PART ?? 0);
const DB = part > 0 ? (`electronics_e2e_p${part}` as const) : 'electronics_e2e';

async function serve() {
  await preparePracticeDatabase(DB);
  const { prisma } = await import('../src/config/prisma.js');
  const { hashPassword } = await import('../src/modules/auth/password.js');
  const passwordHash = await hashPassword(process.env.E2E_ADMIN_PASSWORD!);
  await prisma.user.create({ data: { login: 'owner', passwordHash, role: 'ADMIN' } });
  await import('../src/server.js');
}

async function audit() {
  const { auditLedger } = await import('../tests/helpers/ledger-audit.js');
  const wrong = await auditLedger();
  if (wrong.length > 0) throw new Error(`Stock and history disagree: ${JSON.stringify(wrong)}`);
}

async function main() {
  const command = process.argv[2];
  if (command === 'serve') return serve();

  usePracticeDatabase(DB);
  if (command === 'next-day') await letOneDayPass();
  else if (command === 'audit') await audit();
  else throw new Error('Use: serve, next-day or audit');
  await (await import('../src/config/prisma.js')).prisma.$disconnect();
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
