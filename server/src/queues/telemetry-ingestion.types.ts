import type { Job } from 'bullmq';
import { UnrecoverableError } from 'bullmq';
import { z } from 'zod';
import { HttpError } from '../utils/http-error.js';
import { isDuplicateKeyError } from '../utils/mongo-error.js';
import { objectIdSchema } from '../validation/organization.validation.js';
import { ingestTelemetrySchema } from '../validation/telemetry.validation.js';
import {
  buildTelemetryIngestionJobId,
  TELEMETRY_INGESTION_QUEUE_NAME,
} from './telemetry-ingestion.queue.js';

export const telemetryIngestionJobSchema = z
  .object({
    organizationId: objectIdSchema,
    serviceId: objectIdSchema,
    events: ingestTelemetrySchema.shape.events,
  })
  .strict();

export type TelemetryIngestionJobData = z.infer<typeof telemetryIngestionJobSchema>;

export const parseTelemetryIngestionJobData = (value: unknown): TelemetryIngestionJobData =>
  telemetryIngestionJobSchema.parse(value);

export class TelemetryQueueUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Telemetry queue is unavailable');
    this.name = 'TelemetryQueueUnavailableError';
    this.cause = cause;
  }
}

export const toTelemetryQueueHttpError = (error: unknown): HttpError => {
  if (error instanceof HttpError) {
    return error;
  }

  return new HttpError(
    503,
    'SERVICE_UNAVAILABLE',
    'Telemetry ingestion is temporarily unavailable',
  );
};

export const isNonRetryableTelemetryJobError = (error: unknown): boolean => {
  if (error instanceof z.ZodError) {
    return true;
  }

  if (error instanceof HttpError) {
    // 4xx business/validation conflicts are not transient queue-retry problems.
    // This includes scoped duplicate conflicts detected by the persistence layer.
    return error.statusCode >= 400 && error.statusCode < 500;
  }

  if (typeof error === 'object' && error !== null && 'statusCode' in error) {
    const status = (error as { statusCode?: unknown }).statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return true;
    }
  }

  // Defensive fallback for unexpected raw duplicate errors.
  if (isDuplicateKeyError(error)) {
    return true;
  }

  return false;
};

export const toTelemetryWorkerError = (error: unknown): Error => {
  if (isNonRetryableTelemetryJobError(error)) {
    const message =
      error instanceof Error && error.message.length > 0
        ? error.message
        : 'Telemetry ingestion job is not retryable';
    return new UnrecoverableError(message);
  }

  if (error instanceof Error) {
    return error;
  }

  return new Error('Telemetry ingestion job failed');
};

export const getTelemetryIngestionJobId = (data: TelemetryIngestionJobData): string =>
  buildTelemetryIngestionJobId(
    data.serviceId,
    data.events.map((event) => event.eventId),
  );

export const describeTelemetryJob = (
  job: Pick<Job, 'id' | 'name' | 'data'>,
): {
  jobId: string | undefined;
  name: string;
  queue: string;
  organizationId?: string;
  serviceId?: string;
  eventCount?: number;
} => {
  const data = job.data as Partial<TelemetryIngestionJobData> | null | undefined;
  const events = Array.isArray(data?.events) ? data.events : undefined;

  return {
    jobId: job.id?.toString(),
    name: job.name,
    queue: TELEMETRY_INGESTION_QUEUE_NAME,
    ...(typeof data?.organizationId === 'string' ? { organizationId: data.organizationId } : {}),
    ...(typeof data?.serviceId === 'string' ? { serviceId: data.serviceId } : {}),
    ...(events ? { eventCount: events.length } : {}),
  };
};
