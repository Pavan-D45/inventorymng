/**
 * A minimal Express app with ONE admin-only route, used to test the
 * authenticate and requireRole middleware without adding a fake route to the
 * real API. Later stages test the real admin routes the same way.
 */
import express from 'express';
import { pinoHttp } from 'pino-http';
import { logger } from '../../src/config/logger.js';
import { errorHandler } from '../../src/middleware/error-handler.js';
import { authenticate, requireRole } from '../../src/modules/auth/auth.middleware.js';

export function createGuardedApp() {
  const app = express();
  app.use(pinoHttp({ logger }));
  app.post('/admin-check', authenticate(), requireRole('ADMIN'), (_req, res) => {
    res.status(204).end();
  });
  app.use(errorHandler);
  return app;
}
