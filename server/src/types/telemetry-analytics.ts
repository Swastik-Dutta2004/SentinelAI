import type { TelemetryEventType } from '../models/telemetry-event.model.js';

export const TELEMETRY_ANALYTICS_INTERVALS = ['5m', '1h', '1d'] as const;
export type TelemetryAnalyticsInterval = (typeof TELEMETRY_ANALYTICS_INTERVALS)[number];

export interface TelemetryAnalyticsRange {
  from: string;
  to: string;
}

export interface TelemetryAnalyticsOverview {
  serviceId: string;
  from: string;
  to: string;
  totalEvents: number;
  countsByType: Record<TelemetryEventType, number>;
  error: {
    supported: true;
    /** Persisted log events with level === "error" in range. */
    errorLogCount: number;
    /** Persisted events with type === "log" in range (denominator). */
    logEventCount: number;
    /** errorLogCount / logEventCount; 0 when logEventCount is 0. */
    errorLogRate: number;
    /** Schema-backed definition. */
    definition: string;
  };
  requestCount: {
    supported: false;
    reason: string;
  };
  averageResponseTime: {
    supported: false;
    reason: string;
  };
  limitations: string[];
}

export interface TelemetryAnalyticsTimeseriesBucket {
  /** UTC bucket start (inclusive), ISO-8601. */
  bucketStart: string;
  /** UTC bucket end (exclusive), ISO-8601. */
  bucketEnd: string;
  totalEvents: number;
  countsByType: Record<TelemetryEventType, number>;
  /** Persisted log events with level === "error" in this bucket. */
  errorLogCount: number;
  /** Persisted events with type === "log" in this bucket (denominator). */
  logEventCount: number;
  /** errorLogCount / logEventCount; 0 when logEventCount is 0. */
  errorLogRate: number;
}

export interface TelemetryAnalyticsTimeseries {
  serviceId: string;
  from: string;
  to: string;
  interval: TelemetryAnalyticsInterval;
  buckets: TelemetryAnalyticsTimeseriesBucket[];
  limitations: string[];
}
