/**
 * Prisma CLI configuration (Prisma 7+).
 *
 * The CLI reads this file for `prisma migrate`, `prisma generate`,
 * `prisma studio` and `prisma db seed`. The running API does not use it:
 * the API connects through the driver adapter in src/config/prisma.ts.
 */
import { loadEnvFile } from 'node:process';
import { existsSync } from 'node:fs';
import { defineConfig, env } from 'prisma/config';

// Prisma 7 no longer loads .env by itself. Load it if present; in production
// the variables come from the environment instead.
if (existsSync('.env')) loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
