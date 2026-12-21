/**
 * Builds the Express application: the chain of middleware every request
 * passes through, then the routes, then the error handlers.
 *
 * The app is created by a function and not started here, so tests can create
 * it and send requests without opening a network port (see tests/).
 *
 * Request path:
 *   helmet -> cors -> request log + id -> JSON body parser
 *   -> /api/health  or  /api/v1/... routes
 *   -> 404 handler (no route matched) -> error handler (anything thrown)
 */
import { randomUUID } from 'node:crypto';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { v1Router } from './routes.js';
import { healthRouter } from './modules/health/health.routes.js';
import { errorHandler, notFoundHandler } from './middleware/error-handler.js';

export function createApp() {
  const app = express();

  // Don't advertise "X-Powered-By: Express".
  app.disable('x-powered-by');

  // Security headers (no sniffing, no framing, etc.).
  app.use(helmet());

  // Only the listed web origins may call the API from a browser.
  app.use(
    cors({
      origin: env.CORS_ORIGINS,
      credentials: true,
      exposedHeaders: ['X-Request-Id'],
    }),
  );

  // Give every request an ID, log it, and return it as X-Request-Id so a
  // user's error report can be matched to the server log.
  app.use(
    pinoHttp({
      logger,
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' && /^[\w-]{1,64}$/.test(incoming) ? incoming : randomUUID();
        res.setHeader('X-Request-Id', id);
        return id;
      },
      // Health checks are polled often; don't flood the log with them.
      autoLogging: { ignore: (req) => req.url === '/api/health' },
    }),
  );

  // Parse JSON bodies, refusing anything over 100 KB.
  app.use(express.json({ limit: '100kb' }));

  // Health is unversioned so monitors never break; everything else is v1.
  app.use('/api/health', healthRouter);
  app.use('/api/v1', v1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
