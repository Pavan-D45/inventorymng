/**
 * Entry point: starts the HTTP server and shuts it down cleanly.
 *
 * On Ctrl+C (SIGINT) or a stop signal (SIGTERM) it stops accepting new
 * requests, lets the current ones finish, then closes the database pool.
 */
import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { prisma } from './config/prisma.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}/api (${env.NODE_ENV})`);
});

server.on('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    logger.fatal(
      `Port ${env.PORT} is already in use. Stop the other process or change PORT in .env.`,
    );
  } else {
    logger.fatal({ err }, 'Server failed to start');
  }
  process.exit(1);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down`);

  // If something hangs, exit anyway after 10 seconds.
  const timer = setTimeout(() => {
    logger.error('Shutdown timed out, forcing exit');
    process.exit(1);
  }, 10_000);
  timer.unref();

  server.close(async () => {
    await prisma.$disconnect();
    logger.info('Shutdown complete');
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

// A promise rejected with no handler is a bug: log it loudly and exit, so a
// process manager can restart the server in a clean state.
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  process.exit(1);
});
