import mongoose from 'mongoose';
import { TelemetryEvent, type TelemetryEventType } from '../models/telemetry-event.model.js';
import { Service } from '../models/service.model.js';
import { HttpError } from '../utils/http-error.js';
import type {
  TelemetryAnalyticsInterval,
  TelemetryAnalyticsOverview,
  TelemetryAnalyticsTimeseries,
  TelemetryAnalyticsTimeseriesBucket,
} from '../types/telemetry-analytics.js';
import { getIntervalDurationMs } from '../validation/telemetry-analytics.validation.js';

export interface TelemetryAnalyticsQueryInput {
  from: Date;
  to: Date;
  interval: TelemetryAnalyticsInterval;
}

type CountRow = { _id: TelemetryEventType | string | null; count: number };

const REQUEST_COUNT_UNSUPPORTED_REASON =
  'Request count is not supported: telemetry schema has no request identifier/HTTP request event field; logs are not treated as requests.';
const AVG_RESPONSE_TIME_UNSUPPORTED_REASON =
  'Average response time is not supported: telemetry schema has no duration/latency/response-time field or unit.';
const LIMITATIONS = [
  'Error-log rate is derived only from persisted log events: errorLogCount/logEventCount where error log means type="log" and level="error". Message text is not inspected.',
  REQUEST_COUNT_UNSUPPORTED_REASON,
  AVG_RESPONSE_TIME_UNSUPPORTED_REASON,
  'Analytics are eventually consistent: events accepted into the Structure 05 queue appear only after worker persistence.',
];

const assertServiceInOrganization = async (
  organizationId: string,
  serviceId: string,
): Promise<void> => {
  if (!mongoose.isValidObjectId(serviceId)) {
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }

  const service = await Service.findOne({ _id: serviceId, organizationId })
    .select({ _id: 1 })
    .lean();

  if (!service) {
    // Preserve anti-enumeration behavior used by existing telemetry read.
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }
};

const emptyCountsByType = (): Record<TelemetryEventType, number> => ({
  log: 0,
  metric: 0,
});

const toCountsByType = (rows: CountRow[]): Record<TelemetryEventType, number> => {
  const counts = emptyCountsByType();
  for (const row of rows) {
    if (row._id === 'log' || row._id === 'metric') {
      counts[row._id] = row.count;
    }
  }
  return counts;
};

const roundRate = (value: number): number => Math.round(value * 1_000_000) / 1_000_000;

const computeErrorLogRate = (errorLogCount: number, logEventCount: number): number =>
  logEventCount === 0 ? 0 : roundRate(errorLogCount / logEventCount);

export const getTelemetryAnalyticsOverview = async (
  organizationId: string,
  serviceId: string,
  query: Pick<TelemetryAnalyticsQueryInput, 'from' | 'to'>,
): Promise<TelemetryAnalyticsOverview> => {
  await assertServiceInOrganization(organizationId, serviceId);

  const rows = (await TelemetryEvent.aggregate([
    {
      $match: {
        organizationId: new mongoose.Types.ObjectId(organizationId),
        serviceId: new mongoose.Types.ObjectId(serviceId),
        timestamp: { $gte: query.from, $lt: query.to },
      },
    },
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              totalEvents: { $sum: 1 },
              logEventCount: { $sum: { $cond: [{ $eq: ['$type', 'log'] }, 1, 0] } },
              errorLogCount: {
                $sum: {
                  $cond: [
                    { $and: [{ $eq: ['$type', 'log'] }, { $eq: ['$level', 'error'] }] },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ],
        byType: [{ $group: { _id: '$type', count: { $sum: 1 } } }],
      },
    },
  ])) as Array<{
    totals: Array<{ totalEvents: number; logEventCount: number; errorLogCount: number }>;
    byType: CountRow[];
  }>;

  const facet = rows[0];
  const totals = facet?.totals[0] ?? { totalEvents: 0, logEventCount: 0, errorLogCount: 0 };
  const totalEvents = totals.totalEvents;
  const logEventCount = totals.logEventCount;
  const errorLogCount = totals.errorLogCount;
  const countsByType = toCountsByType(facet?.byType ?? []);

  return {
    serviceId,
    from: query.from.toISOString(),
    to: query.to.toISOString(),
    totalEvents,
    countsByType,
    error: {
      supported: true,
      errorLogCount,
      logEventCount,
      errorLogRate: computeErrorLogRate(errorLogCount, logEventCount),
      definition:
        'Error-log rate over persisted log events only: errorLogCount/logEventCount, where errorLogCount counts type="log" and level="error".',
    },
    requestCount: { supported: false, reason: REQUEST_COUNT_UNSUPPORTED_REASON },
    averageResponseTime: { supported: false, reason: AVG_RESPONSE_TIME_UNSUPPORTED_REASON },
    limitations: LIMITATIONS,
  };
};

type BucketRow = {
  _id: Date;
  totalEvents: number;
  logCount: number;
  metricCount: number;
  errorLogCount: number;
};

export const getTelemetryAnalyticsTimeseries = async (
  organizationId: string,
  serviceId: string,
  query: TelemetryAnalyticsQueryInput,
): Promise<TelemetryAnalyticsTimeseries> => {
  await assertServiceInOrganization(organizationId, serviceId);

  const intervalMs = getIntervalDurationMs(query.interval);
  const fromMs = query.from.getTime();
  const toMs = query.to.getTime();

  // Anchor bucket math to the requested `from` (UTC) so boundaries are deterministic,
  // timezone-independent, and aligned to the requested range. This is intentionally
  // from-anchored (not wall-clock calendar-aligned): a 10:07Z start with 5m interval
  // yields buckets starting at 10:07Z, 10:12Z, etc.
  const bucketStartExpr = {
    $toDate: {
      $subtract: [
        { $toLong: '$timestamp' },
        { $mod: [{ $subtract: [{ $toLong: '$timestamp' }, fromMs] }, intervalMs] },
      ],
    },
  };

  const rows = (await TelemetryEvent.aggregate([
    {
      $match: {
        organizationId: new mongoose.Types.ObjectId(organizationId),
        serviceId: new mongoose.Types.ObjectId(serviceId),
        timestamp: { $gte: query.from, $lt: query.to },
      },
    },
    {
      $addFields: {
        bucketStart: bucketStartExpr,
      },
    },
    {
      $group: {
        _id: '$bucketStart',
        totalEvents: { $sum: 1 },
        logCount: { $sum: { $cond: [{ $eq: ['$type', 'log'] }, 1, 0] } },
        metricCount: { $sum: { $cond: [{ $eq: ['$type', 'metric'] }, 1, 0] } },
        errorLogCount: {
          $sum: {
            $cond: [{ $and: [{ $eq: ['$type', 'log'] }, { $eq: ['$level', 'error'] }] }, 1, 0],
          },
        },
      },
    },
    { $sort: { _id: 1 } },
  ])) as BucketRow[];

  const bucketsByStart = new Map<number, TelemetryAnalyticsTimeseriesBucket>();
  for (const row of rows) {
    const bucketStartMs = row._id.getTime();
    const bucketEndMs = Math.min(bucketStartMs + intervalMs, toMs);
    const logEventCount = row.logCount;
    const errorLogCount = row.errorLogCount;
    bucketsByStart.set(bucketStartMs, {
      bucketStart: row._id.toISOString(),
      bucketEnd: new Date(bucketEndMs).toISOString(),
      totalEvents: row.totalEvents,
      countsByType: { log: logEventCount, metric: row.metricCount },
      errorLogCount,
      logEventCount,
      errorLogRate: computeErrorLogRate(errorLogCount, logEventCount),
    });
  }

  // Emit a bounded, chronologically ordered UTC bucket series covering [from, to).
  // Buckets start at `from` and advance by interval (deterministic, UTC-stable).
  const buckets: TelemetryAnalyticsTimeseriesBucket[] = [];
  for (let bucketStartMs = fromMs; bucketStartMs < toMs; bucketStartMs += intervalMs) {
    const bucketEndMs = Math.min(bucketStartMs + intervalMs, toMs);
    const existing = bucketsByStart.get(bucketStartMs);
    buckets.push(
      existing ?? {
        bucketStart: new Date(bucketStartMs).toISOString(),
        bucketEnd: new Date(bucketEndMs).toISOString(),
        totalEvents: 0,
        countsByType: emptyCountsByType(),
        errorLogCount: 0,
        logEventCount: 0,
        errorLogRate: 0,
      },
    );
  }

  // Safety for pathological cases (should not occur for valid ranges).
  if (buckets.length === 0 && fromMs < toMs) {
    buckets.push({
      bucketStart: query.from.toISOString(),
      bucketEnd: query.to.toISOString(),
      totalEvents: 0,
      countsByType: emptyCountsByType(),
      errorLogCount: 0,
      logEventCount: 0,
      errorLogRate: 0,
    });
  }

  return {
    serviceId,
    from: query.from.toISOString(),
    to: query.to.toISOString(),
    interval: query.interval,
    buckets,
    limitations: LIMITATIONS,
  };
};
