import { getTelemetryIngestionQueue } from '../queues/telemetry-ingestion.producer.js';
import { toTelemetryQueueHttpError } from '../queues/telemetry-ingestion.types.js';
import type { TelemetryEventInput } from '../validation/telemetry.validation.js';
import { assertServiceAcceptsIngestion } from './telemetry-ingestion.service.js';

export interface EnqueueTelemetryBatchResult {
  accepted: number;
  rejected: number;
}

/**
 * Structure 05 API entry point. The HTTP route validates/authenticates the
 * request, then this function enqueues the already-validated batch. MongoDB
 * persistence happens asynchronously in the worker.
 */
export const enqueueTelemetryBatch = async (
  organizationId: string,
  serviceId: string,
  events: TelemetryEventInput[],
): Promise<EnqueueTelemetryBatchResult> => {
  // Defensive check: never enqueue work for an unknown/inactive service.
  await assertServiceAcceptsIngestion(organizationId, serviceId);

  try {
    // Ensure queue client is initialized before attempting enqueue.
    getTelemetryIngestionQueue();
    const { enqueueTelemetryIngestionBatch } =
      await import('../queues/telemetry-ingestion.producer.js');
    await enqueueTelemetryIngestionBatch({
      organizationId,
      serviceId,
      events,
    });
    // The producer's enqueued/duplicate metadata is intentionally internal. The
    // established 202 body reports the submitted event count; duplicate/no-op
    // submissions keep that contract because they are already satisfied.
  } catch (error) {
    throw toTelemetryQueueHttpError(error);
  }

  return { accepted: events.length, rejected: 0 };
};
