import { closeAuthDatabase } from '../config/auth.js';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { connectRedis, disconnectRedis, getRedisClient } from '../config/redis.js';
import { closeTelemetryIngestionQueue } from '../queues/telemetry-ingestion.producer.js';
import { logger } from '../utils/logger.js';
import { createTelemetryIngestionWorker } from './telemetry-ingestion.worker.js';

const SHUTDOWN_TIMEOUT_MS = 10_000;

let shuttingDown = false;
let worker: ReturnType<typeof createTelemetryIngestionWorker> | null = null;

const runShutdown = async (signal: string, exitCode: number): Promise<void> => {
  if (shuttingDown) {
    return;
  }

  shuttingDown = true;
  logger.warn(`Telemetry worker shutdown started (${signal})`);

  const forceExitTimer = setTimeout(() => {
    logger.error('Telemetry worker graceful shutdown timed out; forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS);
  forceExitTimer.unref();

  try {
    if (worker) {
      // Stop accepting new jobs, wait for the active job handler to settle.
      await worker.close();
      worker = null;
    }

    await closeTelemetryIngestionQueue().catch((error) => {
      logger.error('Error while closing telemetry ingestion queue', { error });
    });

    await closeAuthDatabase().catch((error) => {
      logger.error('Error while closing auth database during worker shutdown', { error });
    });

    await disconnectDatabase().catch((error) => {
      logger.error('Error while disconnecting database during worker shutdown', { error });
    });

    await disconnectRedis().catch((error) => {
      logger.error('Error while disconnecting Redis during worker shutdown', { error });
    });

    clearTimeout(forceExitTimer);
    logger.info('Telemetry worker shutdown complete');
    process.exit(exitCode);
  } catch (error) {
    clearTimeout(forceExitTimer);
    logger.error('Telemetry worker shutdown failed', { error });
    process.exit(1);
  }
};

const registerProcessHandlers = (): void => {
  process.once('SIGINT', () => {
    void runShutdown('SIGINT', 0);
  });
  process.once('SIGTERM', () => {
    void runShutdown('SIGTERM', 0);
  });
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection in telemetry worker process', { error: reason });
    void runShutdown('unhandledRejection', 1);
  });
  process.on('uncaughtException', (error) => {
    logger.error('Uncaught exception in telemetry worker process', { error });
    void runShutdown('uncaughtException', 1);
  });
};

const startTelemetryWorker = async (): Promise<void> => {
  registerProcessHandlers();

  await connectDatabase();
  await connectRedis();

  // Ensure the shared client is in a ready state for BullMQ worker usage.
  const redis = getRedisClient();
  if (redis.status !== 'ready') {
    await redis.ping();
  }

  worker = createTelemetryIngestionWorker();

  logger.info('Telemetry ingestion worker started', {
    queue: 'telemetry-ingestion',
  });
};

void startTelemetryWorker().catch((error) => {
  logger.error('Telemetry worker failed to start', { error });
  void runShutdown('startupFailure', 1);
});
