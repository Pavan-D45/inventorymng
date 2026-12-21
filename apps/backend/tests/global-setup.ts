/**
 * Runs once before all tests:
 *  1. Refuses to continue unless the database name ends in "_test", so a
 *     mistake in .env can never wipe development data.
 *  2. Creates the test database if it does not exist.
 *  3. Applies all migrations to it.
 */
import { execSync } from 'node:child_process';
import pg from 'pg';

export default async function setup() {
  const url = new URL(process.env.DATABASE_URL!);
  const dbName = decodeURIComponent(url.pathname.slice(1));

  if (!dbName.endsWith('_test')) {
    throw new Error(`Refusing to run tests against "${dbName}": the name must end in _test.`);
  }
  if (!/^[a-z0-9_]+$/.test(dbName)) {
    throw new Error(`Test database name "${dbName}" may only use a-z, 0-9 and _.`);
  }

  // Connect to the built-in "postgres" database to create the test database.
  const adminUrl = new URL(url);
  adminUrl.pathname = '/postgres';
  const client = new pg.Client({ connectionString: adminUrl.toString() });
  try {
    await client.connect();
  } catch (err) {
    throw new Error(
      `Cannot connect to PostgreSQL at ${url.host}. Is it running, and is .env correct?\n${String(err)}`,
      { cause: err },
    );
  }
  try {
    const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [
      dbName,
    ]);
    if (rowCount === 0) {
      await client.query(`CREATE DATABASE "${dbName}"`);
      console.log(`Created test database ${dbName}`);
    }
  } finally {
    await client.end();
  }

  execSync('npx prisma migrate deploy', { stdio: 'inherit', env: process.env });
}
