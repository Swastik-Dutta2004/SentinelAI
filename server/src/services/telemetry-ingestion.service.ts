import mongoose from 'mongoose';
import { TelemetryEvent, type TelemetryEventRecord } from '../models/telemetry-event.model.js';
import { Service } from '../models/service.model.js';
import type { TelemetryEventView } from '../types/telemetry.js';
import { HttpError } from '../utils/http-error.js';
import { logger } from '../utils/logger.js';
import { isDuplicateKeyError, isTransactionUnsupportedError } from '../utils/mongo-error.js';
import type { TelemetryEventInput } from '../validation/telemetry.validation.js';

export interface TelemetryListOptions {
  limit: number;
  offset: number;
}

const TELEMETRY_SCHEMA_VERSION = 1;

const toTelemetryEventView = (record: TelemetryEventRecord): TelemetryEventView => ({
  id: record._id.toString(),
  organizationId: record.organizationId.toString(),
  serviceId: record.serviceId.toString(),
  eventId: record.eventId,
  type: record.type,
  timestamp: record.timestamp,
  name: record.name ?? null,
  message: record.message ?? null,
  level: record.level ?? null,
  value: record.value ?? null,
  unit: record.unit ?? null,
  attributes: record.attributes ?? {},
  receivedAt: record.receivedAt,
  schemaVersion: record.schemaVersion,
});

const isScopedEventIdDuplicateKey = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const keyPattern = (error as { keyPattern?: unknown }).keyPattern;
  if (
    typeof keyPattern === 'object' &&
    keyPattern !== null &&
    'serviceId' in keyPattern &&
    'eventId' in keyPattern
  ) {
    return true;
  }

  // Bulk insert errors (MongoBulkWriteError / Mongoose insertMany) may carry
  // per-write errors. The MongoDB driver omits keyPattern from bulk WriteError
  // objects, so also match the index name in errmsg/message before falling back
  // to the top-level message.
  const writeErrors = (error as { writeErrors?: unknown }).writeErrors;
  if (Array.isArray(writeErrors)) {
    const matched = writeErrors.some((writeError) => {
      if (typeof writeError !== 'object' || writeError === null) {
        return false;
      }

      const kp = (writeError as { keyPattern?: unknown }).keyPattern;
      if (typeof kp === 'object' && kp !== null && 'serviceId' in kp && 'eventId' in kp) {
        return true;
      }

      const message =
        (writeError as { errmsg?: unknown; message?: unknown }).errmsg ??
        (writeError as { message?: unknown }).message;
      return typeof message === 'string' && message.includes('serviceId_1_eventId_1');
    });

    if (matched) {
      return true;
    }
  }

  const message = (error as { message?: unknown }).message;
  return typeof message === 'string' && message.includes('serviceId_1_eventId_1');
};

const isDuplicateOnEventIdIndex = (error: unknown): boolean =>
  isDuplicateKeyError(error) && isScopedEventIdDuplicateKey(error);

type Doc = {
  organizationId: string;
  serviceId: string;
  eventId: string;
  type: TelemetryEventInput['type'];
  timestamp: Date;
  name: string | null;
  message: string | null;
  level: 'debug' | 'info' | 'warn' | 'error' | null;
  value: number | null;
  unit: string | null;
  attributes: Record<string, string | number | boolean>;
  receivedAt: Date;
  schemaVersion: number;
};

const logErrorSafely = (message: string, meta: Record<string, unknown>): void => {
  try {
    logger.error(message, meta);
  } catch {
    // Logging must never change the persistence outcome.
  }
};

const endSessionSafely = async (
  session: Awaited<ReturnType<typeof mongoose.startSession>>,
): Promise<void> => {
  try {
    await session.endSession();
  } catch (error) {
    logErrorSafely('Failed to end telemetry ingestion session', { error });
  }
};

const insertDocsAtomically = async (docs: Doc[]): Promise<void> => {
  const session = await mongoose.startSession();

  try {
    try {
      await session.withTransaction(async () => {
        await TelemetryEvent.insertMany(docs, { ordered: true, session });
      });
      return;
    } catch (error) {
      if (!isTransactionUnsupportedError(error)) {
        throw error;
      }
    }

    // Standalone fallback: insert sequentially so we can compensate precisely on a
    // race. This is best-effort, not transaction-level atomicity: the pre-check
    // makes races rare and the batch is bounded (100), but a failed compensation
    // or process crash can leave partial records behind.
    const insertedIds: mongoose.Types.ObjectId[] = [];
    try {
      for (const doc of docs) {
        const created = await new TelemetryEvent(doc).save();
        insertedIds.push(created._id);
      }
    } catch (error) {
      if (insertedIds.length > 0) {
        try {
          await TelemetryEvent.deleteMany({ _id: { $in: insertedIds } });
        } catch (cleanupError) {
          // Cleanup failed, so partial records may remain. Do not map the original
          // write error to a duplicate conflict; return a generic server error and
          // keep both errors server-side for diagnosis.
          logErrorSafely('Telemetry batch compensation failed; partial records may remain', {
            error: cleanupError,
            originalError: error,
            insertedCount: insertedIds.length,
          });

          throw new HttpError(500, 'INTERNAL_SERVER_ERROR', 'Telemetry ingestion failed');
        }
      }

      if (isDuplicateOnEventIdIndex(error)) {
        throw Object.assign(new Error('DUPLICATE_EVENT_ID_RACE'), { cause: error });
      }
      throw error;
    }
  } finally {
    await endSessionSafely(session);
  }
};

export interface IngestEventsResult {
  accepted: number;
  rejected: number;
}

/**
 * Ensures the target service exists in the organization and is active for
 * ingestion. Used by the API before enqueue and by the persistence path.
 */
export const assertServiceAcceptsIngestion = async (
  organizationId: string,
  serviceId: string,
): Promise<void> => {
  if (!mongoose.isValidObjectId(serviceId)) {
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }

  const service = await Service.findOne({ _id: serviceId, organizationId })
    .select({ _id: 1, isActive: 1 })
    .lean<{ _id: mongoose.Types.ObjectId; isActive: boolean } | null>();

  if (!service) {
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }

  if (!service.isActive) {
    throw new HttpError(409, 'CONFLICT', 'Service is inactive');
  }
};

/**
 * Validates service ownership/active state, enforces idempotency, and persists
 * events.
 *
 * Contract (deterministic, documented):
 * - On deployments with transaction support the batch is all-or-nothing.
 * - If every eventId in the batch is already persisted for this service (pre-check),
 *   the whole batch is an idempotent no-op returning `{ accepted: 0, rejected: 0 }`.
 * - If only some eventIds already exist for this service (mixed existing/new batch),
 *   the whole batch is rejected with 409 and no writes occur.
 * - If a duplicate-key race is detected on the (serviceId, eventId) index, the
 *   batch is rejected with 409, including the driver's bulk insertMany error
 *   shape used inside a transaction.
 * - On replica sets the transaction makes the batch atomic. On standalone
 *   MongoDB, events are inserted sequentially and partial inserts from this
 *   attempt are compensated by deleting the exact inserted IDs. This fallback is
 *   best-effort, not transaction-level atomicity: if compensation fails (or the
 *   process stops mid-batch), partial records may remain and a generic server
 *   error is returned rather than a duplicate conflict.
 */
export const ingestTelemetryEvents = async (
  organizationId: string,
  serviceId: string,
  events: TelemetryEventInput[],
): Promise<IngestEventsResult> => {
  await assertServiceAcceptsIngestion(organizationId, serviceId);

  // Reject in-batch duplicates deterministically before any DB write.
  const seen = new Set<string>();
  for (const event of events) {
    if (seen.has(event.eventId)) {
      throw new HttpError(409, 'CONFLICT', 'Batch contains duplicate eventId values');
    }
    seen.add(event.eventId);
  }

  // Pre-check for existing ids scoped to this service (never cross-tenant).
  const existing = await TelemetryEvent.find({
    organizationId,
    serviceId,
    eventId: { $in: [...seen] },
  })
    .select({ eventId: 1, _id: 0 })
    .limit(events.length)
    .lean<{ eventId: string }[]>();

  if (existing.length > 0) {
    const existingIds = new Set(existing.map((row) => row.eventId));
    const allAlreadyPersisted = events.every((event) => existingIds.has(event.eventId));

    // Idempotent no-op: the full batch is already persisted (e.g. worker retry
    // after success-before-ack, or a late duplicate submission that bypassed the
    // queue-level duplicate window). Do not duplicate or partially write.
    if (allAlreadyPersisted && existingIds.size === events.length) {
      logger.info('Telemetry batch already persisted; treating as idempotent no-op', {
        organizationId,
        serviceId,
        eventCount: events.length,
      });
      return { accepted: 0, rejected: 0 };
    }

    // Mixed batch (some new, some already persisted): explicit conflict.
    // The all-or-nothing contract means we cannot claim the batch was fully
    // persisted; callers/workers must not silently ignore the new events.
    throw new HttpError(
      409,
      'CONFLICT',
      'One or more eventId values already exist for this service',
    );
  }

  const receivedAt = new Date();
  const docs: Doc[] = events.map((event) => ({
    organizationId,
    serviceId,
    eventId: event.eventId,
    type: event.type,
    timestamp: new Date(event.timestamp),
    name: event.type === 'metric' ? event.name : (event.name ?? null),
    message: event.type === 'log' ? (event.message ?? null) : null,
    level: event.type === 'log' ? (event.level ?? null) : null,
    value: event.type === 'metric' ? event.value : null,
    unit: event.type === 'metric' ? (event.unit ?? null) : null,
    // Explicitly copy only string/number/boolean values (schema already validated).
    attributes: Object.fromEntries(
      Object.entries(event.attributes ?? {}).filter(([, v]) => {
        const t = typeof v;
        return t === 'string' || t === 'number' || t === 'boolean';
      }),
    ) as Record<string, string | number | boolean>,
    receivedAt,
    schemaVersion: TELEMETRY_SCHEMA_VERSION,
  }));

  try {
    await insertDocsAtomically(docs);
  } catch (error) {
    if (
      (error instanceof Error && error.message === 'DUPLICATE_EVENT_ID_RACE') ||
      isDuplicateOnEventIdIndex(error)
    ) {
      throw new HttpError(
        409,
        'CONFLICT',
        'One or more eventId values already exist for this service',
      );
    }

    throw error;
  }

  return { accepted: docs.length, rejected: 0 };
};

export const listTelemetryEvents = async (
  organizationId: string,
  serviceId: string,
  options: TelemetryListOptions,
): Promise<TelemetryEventView[]> => {
  if (!mongoose.isValidObjectId(serviceId)) {
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }

  const service = await Service.findOne({ _id: serviceId, organizationId })
    .select({ _id: 1 })
    .lean();

  if (!service) {
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }

  const records = await TelemetryEvent.find({ organizationId, serviceId })
    .sort({ receivedAt: -1, _id: -1 })
    .skip(options.offset)
    .limit(options.limit)
    .lean<TelemetryEventRecord[]>();

  return records.map(toTelemetryEventView);
};
