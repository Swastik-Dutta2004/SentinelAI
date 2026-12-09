import http from 'node:http';
import { app } from './app.js';
import { closeAuthDatabase } from './config/auth.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { logger } from './utils/logger.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

const closeHttpServer = (server: http.Server): Promise<void> =>
  new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

const startServer = async (): Promise<void> => {
  // Required dependencies are connected before the HTTP server accepts traffic.
  await connectDatabase();
  await connectRedis();

  const server = http.createServer(app);

  await new Promise<void>((resolve, reject) => {
    const onError = (error: Error): void => {
      reject(error);
    };

    server.once('error', onError);
    server.listen(env.PORT, () => {
      server.off('error', onError);
      resolve();
    });
  });

  logger.info(`HTTP server listening on port ${env.PORT} (${env.NODE_ENV})`);

  let shuttingDown = false;

  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      logger.debug(`Ignoring ${signal}; shutdown is already in progress`);
      return;
    }

    shuttingDown = true;
    logger.info(`Received ${signal}; starting graceful shutdown`);

    const forceExitTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out; forcing exit');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExitTimer.unref();

    try {
      await closeHttpServer(server);
      logger.info('HTTP server closed');
      await disconnectRedis();
      await closeAuthDatabase();
      await disconnectDatabase();
      clearTimeout(forceExitTimer);
      logger.info('Graceful shutdown complete');
      process.exit(0);
    } catch (error) {
      clearTimeout(forceExitTimer);
      logger.error('Error during graceful shutdown', { error });
      process.exit(1);
    }
  };

  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
};

startServer().catch(async (error) => {
  logger.error('Failed to start server', { error });

  // Best-effort cleanup of any connection that was opened before the failure.
  try {
    await disconnectRedis();
    await closeAuthDatabase();
    await disconnectDatabase();
  } catch (cleanupError) {
    logger.error('Failed to clean up connections after startup failure', {
      error: cleanupError,
    });
  }

  process.exit(1);
});
