import { Schema, model, type Types } from 'mongoose';

/** Supported telemetry event types for Structure 04. */
export const TELEMETRY_EVENT_TYPES = ['log', 'metric'] as const;
export type TelemetryEventType = (typeof TELEMETRY_EVENT_TYPES)[number];

/** Supported log severity levels. */
export const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

/** Public attribute value types. */
export type TelemetryAttributeValue = string | number | boolean;

/**
 * Persisted telemetry event. Every record is scoped to a service and its
 * owning organization. `receivedAt` is server-assigned.
 */
export interface TelemetryEventRecord {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  serviceId: Types.ObjectId;
  /** Client-supplied idempotency key, unique within a service. */
  eventId: string;
  type: TelemetryEventType;
  /** Event occurrence time as reported by the client (validated). */
  timestamp: Date;
  /** Event name. Required for metrics; optional for logs. */
  name: string | null;
  /** Log message. */
  message: string | null;
  /** Log severity. */
  level: LogLevel | null;
  /** Metric numeric value. */
  value: number | null;
  /** Metric unit. */
  unit: string | null;
  /** Bounded flat key/value attributes. */
  attributes: Record<string, TelemetryAttributeValue>;
  /** Server-controlled ingestion time. */
  receivedAt: Date;
  /** Schema version for forward-compatible processing. */
  schemaVersion: number;
}

const telemetryEventSchema = new Schema<TelemetryEventRecord>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    eventId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    type: {
      type: String,
      enum: TELEMETRY_EVENT_TYPES,
      required: true,
    },
    timestamp: {
      type: Date,
      required: true,
    },
    name: {
      type: String,
      trim: true,
      maxlength: 128,
      default: null,
    },
    message: {
      type: String,
      trim: true,
      maxlength: 4000,
      default: null,
    },
    level: {
      type: String,
      enum: LOG_LEVELS,
      default: null,
    },
    value: {
      type: Number,
      default: null,
    },
    unit: {
      type: String,
      trim: true,
      maxlength: 32,
      default: null,
    },
    attributes: {
      type: Schema.Types.Mixed,
      default: () => ({}),
    },
    receivedAt: {
      type: Date,
      required: true,
    },
    schemaVersion: {
      type: Number,
      required: true,
      default: 1,
    },
  },
  {
    timestamps: false,
    versionKey: false,
    collection: 'telemetry_events',
  },
);

// Idempotency: the same eventId may not be stored twice for the same service.
// Scoped by serviceId (which implies organization) to prevent cross-tenant collisions.
telemetryEventSchema.index({ serviceId: 1, eventId: 1 }, { unique: true });
// Supports recent-events listing scoped by org+service, newest first, stable tie-break.
telemetryEventSchema.index({ organizationId: 1, serviceId: 1, receivedAt: -1, _id: -1 });
// Supports Structure 06 analytics: match by authorized org+service and bounded event timestamp range.
telemetryEventSchema.index({ organizationId: 1, serviceId: 1, timestamp: -1 });

export const TelemetryEvent = model<TelemetryEventRecord>('TelemetryEvent', telemetryEventSchema);
