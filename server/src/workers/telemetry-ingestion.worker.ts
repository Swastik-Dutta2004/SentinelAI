import type { Job, WorkerOptions } from 'bullmq';
import { Worker } from 'bullmq';
import { getRedisClient } from '../config/redis.js';
import { logger } from '../utils/logger.js';
import { ingestTelemetryEvents } from '../services/telemetry-ingestion.service.js';
import { TELEMETRY_INGESTION_QUEUE_NAME } from '../queues/telemetry-ingestion.queue.js';
import {
  describeTelemetryJob,
  parseTelemetryIngestionJobData,
  toTelemetryWorkerError,
  type TelemetryIngestionJobData,
} from '../queues/telemetry-ingestion.types.js';

export type TelemetryIngestionProcessor = (job: Job<TelemetryIngestionJobData>) => Promise<void>;

export const createTelemetryIngestionProcessor = (
  ingest: typeof ingestTelemetryEvents = ingestTelemetryEvents,
): TelemetryIngestionProcessor => {
  return async (job) => {
    // Validate job payload before processing; malformed payloads become non-retryable.
    const data = parseTelemetryIngestionJobData(job.data);

    logger.info('Telemetry ingestion job started', describeTelemetryJob(job));

    // MongoDB persistence service remains authoritative for scoping, idempotency,
    // duplicate handling, and standalone compensation behavior.
    await ingest(data.organizationId, data.serviceId, data.events);
  };
};

export const createTelemetryIngestionWorker = (
  options: {
    processor?: TelemetryIngestionProcessor;
    workerOptions?: Partial<WorkerOptions>;
  } = {},
): Worker<TelemetryIngestionJobData> => {
  const processor = options.processor ?? createTelemetryIngestionProcessor();
  const worker = new Worker<TelemetryIngestionJobData>(
    TELEMETRY_INGESTION_QUEUE_NAME,
    async (job) => {
      try {
        await processor(job);
      } catch (error) {
        throw toTelemetryWorkerError(error);
      }
    },
    {
      connection: getRedisClient(),
      // Keep concurrency conservative; persistence is DB-bound and batch is already bounded.
      concurrency: 5,
      ...options.workerOptions,
    },
  );

  worker.on('completed', (job) => {
    logger.info('Telemetry ingestion job completed', describeTelemetryJob(job));
  });

  worker.on('failed', (job, error) => {
    logger.error('Telemetry ingestion job failed', {
      ...(job ? describeTelemetryJob(job) : { queue: TELEMETRY_INGESTION_QUEUE_NAME }),
      attemptsMade: job?.attemptsMade,
      attempts: job?.opts.attempts,
      error,
    });
  });

  worker.on('error', (error) => {
    logger.error('Telemetry ingestion worker error', { error });
  });

  return worker;
};
