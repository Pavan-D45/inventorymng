/**
 * Health check logic. Kept in a service (not in the route) so that the route
 * stays free of database code, as the layering rules require.
 */
import type { HealthResponse } from '@em/shared';
import { prisma } from '../../config/prisma.js';

export interface HealthResult {
  healthy: boolean;
  body: HealthResponse;
  /** Set when the database could not be reached, for the caller to log. */
  error?: unknown;
}

export async function checkHealth(): Promise<HealthResult> {
  let database: HealthResponse['database'] = 'up';
  let error: unknown;
  try {
    // The cheapest possible query: proves a connection can be made and used.
    await prisma.$queryRaw`SELECT 1`;
  } catch (err) {
    database = 'down';
    error = err;
  }

  return {
    healthy: database === 'up',
    body: {
      status: database === 'up' ? 'ok' : 'degraded',
      database,
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
    },
    error,
  };
}
