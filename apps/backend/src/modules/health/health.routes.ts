/**
 * GET /api/health
 *
 * Tells you whether the API is running and can reach PostgreSQL.
 * 200 when both are fine, 503 when the database is unreachable. Monitoring
 * tools and the web app's "server offline" banner can poll this.
 *
 * Mounted at /api/health (not under /api/v1) so monitors keep working
 * whatever version of the API is current (ADR-06).
 */
import { Router } from 'express';
import { checkHealth } from './health.service.js';

export const healthRouter = Router();

healthRouter.get('/', async (req, res) => {
  const result = await checkHealth();
  if (result.error) req.log.error({ err: result.error }, 'Health check: database unreachable');
  res.status(result.healthy ? 200 : 503).json(result.body);
});
