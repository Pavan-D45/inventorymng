/**
 * Databases that may be thrown away: for the demo, the browser tests and the
 * speed check. The real data lives in another database and is never touched.
 */
import { execSync } from 'node:child_process';
import pg from 'pg';

/** Only these can ever be dropped by a script. */
type PracticeDatabase = `electronics_${'demo' | 'speed' | 'e2e' | `e2e_p${number}`}`;

/** From now on this process, and the ones it starts, use the practice database. */
export function usePracticeDatabase(name: PracticeDatabase) {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set (apps/backend/.env).');
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = `/${name}`;
  process.env.DATABASE_URL = url.toString();
}

/** Creates the database and its tables; without `keep` an older one is thrown away first. */
export async function preparePracticeDatabase(
  name: PracticeDatabase,
  keep = false,
): Promise<{ isNew: boolean }> {
  usePracticeDatabase(name);
  const isNew = await onServer(async (client) => {
    if (!keep) await client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    const found = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (found.rowCount === 0) await client.query(`CREATE DATABASE ${name}`);
    return found.rowCount === 0;
  });
  execSync('npx prisma migrate deploy', { stdio: ['ignore', 'ignore', 'inherit'] });
  return { isNew };
}

export const dropPracticeDatabase = (name: PracticeDatabase) =>
  onServer((client) => client.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

async function onServer<T>(work: (client: pg.Client) => Promise<T>): Promise<T> {
  const url = new URL(process.env.DATABASE_URL!);
  url.pathname = '/postgres';
  const client = new pg.Client({ connectionString: url.toString() });
  await client.connect();
  try {
    return await work(client);
  } finally {
    await client.end();
  }
}

/**
 * Lets a night pass: everything recorded so far moves one day back. The stock
 * history is locked against changes by a trigger, which is lifted only here,
 * and only in a practice database.
 */
export async function letOneDayPass() {
  const { prisma } = await import('../../src/config/prisma.js');
  const [db] = await prisma.$queryRaw<{ name: string }[]>`SELECT current_database()::text AS name`;
  if (!/^electronics_(demo|e2e(_p\d+)?)$/.test(db!.name)) {
    throw new Error(`Refusing to change dates in "${db!.name}": it is not a practice database.`);
  }
  await prisma.$transaction([
    prisma.$executeRaw`ALTER TABLE stock_movements DISABLE TRIGGER stock_movements_append_only`,
    prisma.$executeRaw`UPDATE stock_movements SET created_at = created_at - interval '1 day'`,
    prisma.$executeRaw`ALTER TABLE stock_movements ENABLE TRIGGER stock_movements_append_only`,
    prisma.$executeRaw`UPDATE stock_allocations SET created_at = created_at - interval '1 day', allocation_date = allocation_date - 1`,
    prisma.$executeRaw`UPDATE stock_returns SET created_at = created_at - interval '1 day', return_date = return_date - 1`,
    prisma.$executeRaw`UPDATE sales SET created_at = created_at - interval '1 day', sale_date = sale_date - 1`,
  ]);
}
