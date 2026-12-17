import { Queue } from 'bullmq';
import { getRedisClient } from '../config/redis.js';
import { logger } from '../utils/logger.js';
import {
  TELEMETRY_INGESTION_ATTEMPTS,
  TELEMETRY_INGESTION_BACKOFF_DELAY_MS,
  TELEMETRY_INGESTION_BACKOFF_TYPE,
  TELEMETRY_INGESTION_COMPLETED_RETENTION_AGE_SECONDS,
  TELEMETRY_INGESTION_COMPLETED_RETENTION_COUNT,
  TELEMETRY_INGESTION_FAILED_RETENTION_AGE_SECONDS,
  TELEMETRY_INGESTION_FAILED_RETENTION_COUNT,
  TELEMETRY_INGESTION_JOB_NAME,
  TELEMETRY_INGESTION_QUEUE_NAME,
} from './telemetry-ingestion.queue.js';
import {
  describeTelemetryJob,
  getTelemetryIngestionJobId,
  TelemetryQueueUnavailableError,
  telemetryIngestionJobSchema,
  type TelemetryIngestionJobData,
} from './telemetry-ingestion.types.js';

let telemetryIngestionQueue: Queue<TelemetryIngestionJobData> | null = null;

export const getTelemetryIngestionQueue = (): Queue<TelemetryIngestionJobData> => {
  if (telemetryIngestionQueue) {
    return telemetryIngestionQueue;
  }

  telemetryIngestionQueue = new Queue<TelemetryIngestionJobData>(TELEMETRY_INGESTION_QUEUE_NAME, {
    connection: getRedisClient(),
    defaultJobOptions: {
      attempts: TELEMETRY_INGESTION_ATTEMPTS,
      backoff: {
        type: TELEMETRY_INGESTION_BACKOFF_TYPE,
        delay: TELEMETRY_INGESTION_BACKOFF_DELAY_MS,
      },
      removeOnComplete: {
        count: TELEMETRY_INGESTION_COMPLETED_RETENTION_COUNT,
        age: TELEMETRY_INGESTION_COMPLETED_RETENTION_AGE_SECONDS,
      },
      removeOnFail: {
        count: TELEMETRY_INGESTION_FAILED_RETENTION_COUNT,
        age: TELEMETRY_INGESTION_FAILED_RETENTION_AGE_SECONDS,
      },
    },
  });

  telemetryIngestionQueue.on('error', (error) => {
    logger.error('Telemetry ingestion queue error', { error });
  });

  return telemetryIngestionQueue;
};

export interface EnqueueTelemetryIngestionResult {
  jobId: string;
  queue: string;
  enqueued: boolean;
  duplicate: boolean;
}

export const enqueueTelemetryIngestionBatch = async (
  input: unknown,
): Promise<EnqueueTelemetryIngestionResult> => {
  const data = telemetryIngestionJobSchema.parse(input);
  const jobId = getTelemetryIngestionJobId(data);
  const queue = getTelemetryIngestionQueue();

  try {
    const existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === 'completed') {
        // The same batch was already processed. MongoDB remains the final
        // duplicate guard if a retained-job window or manual cleanup makes the
        // queue state unavailable for this later submission.
        logger.info('Telemetry ingestion batch already completed; skipping duplicate enqueue', {
          queue: TELEMETRY_INGESTION_QUEUE_NAME,
          jobId,
          organizationId: data.organizationId,
          serviceId: data.serviceId,
          eventCount: data.events.length,
        });

        return {
          jobId,
          queue: TELEMETRY_INGESTION_QUEUE_NAME,
          enqueued: false,
          duplicate: true,
        };
      }

      if (state === 'failed') {
        // An exhausted/failed job is kept for inspection. Do not silently replace it.
        throw new TelemetryQueueUnavailableError(
          new Error(`Telemetry ingestion job is in failed state (${jobId})`),
        );
      }

      logger.info('Telemetry ingestion batch already queued; skipping duplicate enqueue', {
        queue: TELEMETRY_INGESTION_QUEUE_NAME,
        jobId,
        organizationId: data.organizationId,
        serviceId: data.serviceId,
        eventCount: data.events.length,
        state,
      });

      return {
        jobId,
        queue: TELEMETRY_INGESTION_QUEUE_NAME,
        enqueued: false,
        duplicate: true,
      };
    }

    const job = await queue.add(TELEMETRY_INGESTION_JOB_NAME, data, { jobId });
    logger.info('Telemetry ingestion batch enqueued', describeTelemetryJob(job));

    return {
      jobId,
      queue: TELEMETRY_INGESTION_QUEUE_NAME,
      enqueued: true,
      duplicate: false,
    };
  } catch (error) {
    if (error instanceof TelemetryQueueUnavailableError) {
      logger.error('Telemetry ingestion enqueue failed', {
        queue: TELEMETRY_INGESTION_QUEUE_NAME,
        jobId,
        organizationId: data.organizationId,
        serviceId: data.serviceId,
        eventCount: data.events.length,
        error,
      });
      throw error;
    }

    logger.error('Telemetry ingestion enqueue failed', {
      queue: TELEMETRY_INGESTION_QUEUE_NAME,
      jobId,
      organizationId: data.organizationId,
      serviceId: data.serviceId,
      eventCount: data.events.length,
      error,
    });
    throw new TelemetryQueueUnavailableError(error);
  }
};

export const closeTelemetryIngestionQueue = async (): Promise<void> => {
  if (!telemetryIngestionQueue) {
    return;
  }

  const queue = telemetryIngestionQueue;
  telemetryIngestionQueue = null;
  await queue.close();
};
