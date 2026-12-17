import { createHash } from 'node:crypto';

export const TELEMETRY_INGESTION_QUEUE_NAME = 'telemetry-ingestion';

export const TELEMETRY_INGESTION_JOB_NAME = 'ingest-batch';

export const TELEMETRY_INGESTION_ATTEMPTS = 5;

export const TELEMETRY_INGESTION_BACKOFF_DELAY_MS = 1000;

export const TELEMETRY_INGESTION_BACKOFF_TYPE = 'exponential' as const;

export const TELEMETRY_INGESTION_COMPLETED_RETENTION_COUNT = 1000;

export const TELEMETRY_INGESTION_COMPLETED_RETENTION_AGE_SECONDS = 24 * 60 * 60;

export const TELEMETRY_INGESTION_FAILED_RETENTION_COUNT = 5000;

export const TELEMETRY_INGESTION_FAILED_RETENTION_AGE_SECONDS = 7 * 24 * 60 * 60;

export interface TelemetryIngestionJobData {
  organizationId: string;
  serviceId: string;
  events: Array<Record<string, unknown>>;
}

/**
 * Deterministic BullMQ job id for a service-scoped batch. BullMQ custom ids
 * must not contain ":" so we use an underscore-delimited prefix plus a stable
 * hash of the ordered event ids. No credentials or secrets are included.
 */
export const buildTelemetryIngestionJobId = (serviceId: string, eventIds: string[]): string => {
  const digest = createHash('sha256').update(JSON.stringify(eventIds)).digest('hex').slice(0, 32);

  return `telemetry_${serviceId}_${digest}`;
};
