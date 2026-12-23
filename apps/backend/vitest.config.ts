/**
 * Test configuration.
 *
 * Tests never touch your development data: they run against a separate
 * database (TEST_DATABASE_URL, or DATABASE_URL with "_test" added to its
 * name), which tests/global-setup.ts creates and migrates automatically.
 */
import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { defineConfig } from 'vitest/config';

if (existsSync('.env')) loadEnvFile('.env');

function testDatabaseUrl(): string {
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL is not set. Copy .env.example to .env first.');
  }
  const url = new URL(process.env.DATABASE_URL);
  // Test files share a database, so they cannot run side by side in one. To run
  // parts of the suite in parallel, give each part its own: TEST_DB_PART=1, 2...
  const part = process.env.TEST_DB_PART;
  url.pathname = `${url.pathname}${part ? `_p${part}` : ''}_test`;
  return url.toString();
}

// Set in this process (for global-setup) and passed on to test workers.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.NODE_ENV = 'test';
// Tests sign and verify their own tokens; this value never leaves the test run.
process.env.JWT_SECRET = 'test-only-secret-test-only-secret-test-only';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    globalSetup: ['tests/global-setup.ts'],
    setupFiles: ['tests/setup.ts'],
    // Test files share one database, so run them one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
    hookTimeout: 60_000,
  },
});
