import type {
  LogLevel,
  TelemetryAttributeValue,
  TelemetryEventType,
} from '../models/telemetry-event.model.js';

export interface TelemetryEventView {
  id: string;
  organizationId: string;
  serviceId: string;
  eventId: string;
  type: TelemetryEventType;
  timestamp: Date;
  name: string | null;
  message: string | null;
  level: LogLevel | null;
  value: number | null;
  unit: string | null;
  attributes: Record<string, TelemetryAttributeValue>;
  receivedAt: Date;
  schemaVersion: number;
}

export interface IngestionCredentialView {
  id: string;
  organizationId: string;
  serviceId: string;
  keyPrefix: string;
  createdByUserId: string;
  createdAt: Date;
  revokedAt: Date | null;
}

/** Returned only at creation time. Includes the raw secret once. */
export interface CreatedIngestionCredentialView extends IngestionCredentialView {
  secret: string;
}
