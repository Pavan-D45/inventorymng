/**
 * The single Prisma client used by the whole API.
 *
 * Prisma 7 talks to PostgreSQL through a "driver adapter": here, the standard
 * `pg` driver with a connection pool. Creating one client and sharing it means
 * one pool; creating a client per request would exhaust database connections.
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';
import { env } from './env.js';

const adapter = new PrismaPg({
  connectionString: env.DATABASE_URL,
  // A small shop needs few connections. Raise if many people use it at once.
  max: 10,
  // Give up quickly if the database cannot be reached, instead of hanging.
  connectionTimeoutMillis: 5_000,
});

export const prisma = new PrismaClient({
  adapter,
  log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
});

export type DbClient = typeof prisma;
