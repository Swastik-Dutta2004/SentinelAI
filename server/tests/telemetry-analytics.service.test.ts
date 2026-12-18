import { jest } from '@jest/globals';
import { Types } from 'mongoose';

const ORG_ID = 'a'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);

const telemetryAggregateMock = jest.fn();
const serviceFindOneMock = jest.fn();

jest.unstable_mockModule('mongoose', () => ({
  default: {
    isValidObjectId: (value: string) => /^[a-f0-9]{24}$/i.test(value),
    Types,
  },
}));

jest.unstable_mockModule('../src/models/telemetry-event.model.js', () => ({
  TelemetryEvent: {
    aggregate: telemetryAggregateMock,
  },
  TELEMETRY_EVENT_TYPES: ['log', 'metric'],
}));

jest.unstable_mockModule('../src/models/service.model.js', () => ({
  Service: {
    findOne: serviceFindOneMock,
  },
}));

const { getTelemetryAnalyticsOverview, getTelemetryAnalyticsTimeseries } =
  await import('../src/services/telemetry-analytics.service.js');

const selectLean = <T>(value: T) => ({
  select: jest.fn().mockReturnValue({
    lean: jest.fn().mockResolvedValue(value),
  }),
});

beforeEach(() => {
  jest.clearAllMocks();
  serviceFindOneMock.mockReturnValue(selectLean({ _id: new Types.ObjectId(SERVICE_ID) }));
});

describe('getTelemetryAnalyticsOverview', () => {
  it('rejects malformed service id', async () => {
    await expect(
      getTelemetryAnalyticsOverview(ORG_ID, 'bad', {
        from: new Date('2026-01-01T00:00:00Z'),
        to: new Date('2026-01-02T00:00:00Z'),
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('returns 404 when service is outside organization', async () => {
    serviceFindOneMock.mockReturnValue(selectLean(null));

    await expect(
      getTelemetryAnalyticsOverview(ORG_ID, SERVICE_ID, {
        from: new Date('2026-01-01T00:00:00Z'),
        to: new Date('2026-01-02T00:00:00Z'),
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('returns zero/empty overview for empty aggregation (division-by-zero safe)', async () => {
    telemetryAggregateMock.mockResolvedValue([{ totals: [], byType: [] }]);

    const result = await getTelemetryAnalyticsOverview(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-02T00:00:00Z'),
    });

    expect(result.totalEvents).toBe(0);
    expect(result.countsByType).toEqual({ log: 0, metric: 0 });
    expect(result.error).toMatchObject({
      supported: true,
      errorLogCount: 0,
      logEventCount: 0,
      errorLogRate: 0,
    });
    expect(result.requestCount.supported).toBe(false);
    expect(result.averageResponseTime.supported).toBe(false);
  });

  it('computes totals, type counts, and error-log rate from log denominator', async () => {
    telemetryAggregateMock.mockResolvedValue([
      {
        totals: [{ totalEvents: 4, logEventCount: 3, errorLogCount: 1 }],
        byType: [
          { _id: 'log', count: 3 },
          { _id: 'metric', count: 1 },
        ],
      },
    ]);

    const result = await getTelemetryAnalyticsOverview(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-02T00:00:00Z'),
    });

    expect(result.totalEvents).toBe(4);
    expect(result.countsByType).toEqual({ log: 3, metric: 1 });
    expect(result.error.errorLogCount).toBe(1);
    expect(result.error.logEventCount).toBe(3);
    expect(result.error.errorLogRate).toBe(0.333333);
  });

  it('uses authorized org/service and timestamp range in the $match stage', async () => {
    telemetryAggregateMock.mockResolvedValue([{ totals: [], byType: [] }]);

    await getTelemetryAnalyticsOverview(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-02T00:00:00Z'),
    });

    const pipeline = telemetryAggregateMock.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(pipeline[0]).toMatchObject({
      $match: {
        organizationId: new Types.ObjectId(ORG_ID),
        serviceId: new Types.ObjectId(SERVICE_ID),
        timestamp: {
          $gte: new Date('2026-01-01T00:00:00Z'),
          $lt: new Date('2026-01-02T00:00:00Z'),
        },
      },
    });
  });

  it('does not fabricate unsupported metrics and keeps error-log rate log-based', async () => {
    telemetryAggregateMock.mockResolvedValue([
      {
        totals: [{ totalEvents: 2, logEventCount: 0, errorLogCount: 0 }],
        byType: [{ _id: 'metric', count: 2 }],
      },
    ]);

    const result = await getTelemetryAnalyticsOverview(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-02T00:00:00Z'),
    });

    expect(result.requestCount).toEqual({
      supported: false,
      reason: expect.stringContaining('not supported'),
    });
    expect(result.averageResponseTime).toEqual({
      supported: false,
      reason: expect.stringContaining('not supported'),
    });
    // No request/latency fabrication and no misleading request-error-rate field.
    expect(result).not.toHaveProperty('averageResponseTimeMs');
    expect(result).not.toHaveProperty('requestCountValue');
    expect(result.error).toMatchObject({ errorLogCount: 0, logEventCount: 0, errorLogRate: 0 });
  });
});

describe('getTelemetryAnalyticsTimeseries', () => {
  it('returns 404 when service is outside organization', async () => {
    serviceFindOneMock.mockReturnValue(selectLean(null));

    await expect(
      getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
        from: new Date('2026-01-01T00:00:00Z'),
        to: new Date('2026-01-01T01:00:00Z'),
        interval: '1h',
      }),
    ).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('returns deterministic zero-filled UTC buckets when no events exist', async () => {
    telemetryAggregateMock.mockResolvedValue([]);

    const result = await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-01T03:00:00Z'),
      interval: '1h',
    });

    expect(result.interval).toBe('1h');
    expect(result.buckets).toHaveLength(3);
    expect(result.buckets[0]).toMatchObject({
      bucketStart: '2026-01-01T00:00:00.000Z',
      bucketEnd: '2026-01-01T01:00:00.000Z',
      totalEvents: 0,
      countsByType: { log: 0, metric: 0 },
      errorLogCount: 0,
      logEventCount: 0,
      errorLogRate: 0,
    });
    expect(result.buckets[2].bucketStart).toBe('2026-01-01T02:00:00.000Z');
  });

  it('maps aggregation rows into buckets and keeps empty buckets as zeros', async () => {
    telemetryAggregateMock.mockResolvedValue([
      {
        _id: new Date('2026-01-01T01:00:00Z'),
        totalEvents: 2,
        logCount: 1,
        metricCount: 1,
        errorLogCount: 1,
      },
    ]);

    const result = await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-01T03:00:00Z'),
      interval: '1h',
    });

    expect(result.buckets).toHaveLength(3);
    expect(result.buckets[0].totalEvents).toBe(0);
    expect(result.buckets[1]).toMatchObject({
      bucketStart: '2026-01-01T01:00:00.000Z',
      totalEvents: 2,
      countsByType: { log: 1, metric: 1 },
      errorLogCount: 1,
      logEventCount: 1,
      errorLogRate: 1,
    });
    expect(result.buckets[2].totalEvents).toBe(0);
  });

  it('places boundary events in the bucket whose start equals the timestamp (UTC)', async () => {
    telemetryAggregateMock.mockResolvedValue([
      {
        _id: new Date('2026-01-01T01:00:00Z'),
        totalEvents: 1,
        logCount: 1,
        metricCount: 0,
        errorLogCount: 0,
      },
    ]);

    const result = await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-01T02:00:00Z'),
      interval: '1h',
    });

    expect(result.buckets.map((b) => b.bucketStart)).toEqual([
      '2026-01-01T00:00:00.000Z',
      '2026-01-01T01:00:00.000Z',
    ]);
    expect(result.buckets[1].totalEvents).toBe(1);
  });

  it('uses from-anchored UTC buckets for non-aligned starts (10:07Z, 5m interval)', async () => {
    telemetryAggregateMock.mockResolvedValue([
      {
        _id: new Date('2026-01-01T10:12:00Z'),
        totalEvents: 2,
        logCount: 2,
        metricCount: 0,
        errorLogCount: 1,
      },
    ]);

    const result = await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T10:07:00Z'),
      to: new Date('2026-01-01T10:22:00Z'),
      interval: '5m',
    });

    expect(result.buckets.map((b) => b.bucketStart)).toEqual([
      '2026-01-01T10:07:00.000Z',
      '2026-01-01T10:12:00.000Z',
      '2026-01-01T10:17:00.000Z',
    ]);
    expect(result.buckets.map((b) => b.bucketEnd)).toEqual([
      '2026-01-01T10:12:00.000Z',
      '2026-01-01T10:17:00.000Z',
      '2026-01-01T10:22:00.000Z',
    ]);
    // Boundary: 10:12:00Z belongs to bucket starting 10:12:00Z (not 10:07:00Z).
    expect(result.buckets[0].totalEvents).toBe(0);
    expect(result.buckets[1]).toMatchObject({
      totalEvents: 2,
      countsByType: { log: 2, metric: 0 },
      errorLogCount: 1,
      logEventCount: 2,
      errorLogRate: 0.5,
    });
    expect(result.buckets[2].totalEvents).toBe(0);
  });

  it('uses from-anchored UTC buckets for non-aligned starts (10:07Z, 1h interval)', async () => {
    telemetryAggregateMock.mockResolvedValue([]);

    const result = await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T10:07:00Z'),
      to: new Date('2026-01-01T12:07:00Z'),
      interval: '1h',
    });

    expect(result.buckets.map((b) => b.bucketStart)).toEqual([
      '2026-01-01T10:07:00.000Z',
      '2026-01-01T11:07:00.000Z',
    ]);
    expect(result.buckets.map((b) => b.bucketEnd)).toEqual([
      '2026-01-01T11:07:00.000Z',
      '2026-01-01T12:07:00.000Z',
    ]);
  });

  it('uses from-anchored UTC buckets for non-aligned starts (10:07Z, 1d interval)', async () => {
    telemetryAggregateMock.mockResolvedValue([]);

    const result = await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T10:07:00Z'),
      to: new Date('2026-01-03T10:07:00Z'),
      interval: '1d',
    });

    expect(result.buckets.map((b) => b.bucketStart)).toEqual([
      '2026-01-01T10:07:00.000Z',
      '2026-01-02T10:07:00.000Z',
    ]);
    expect(result.buckets.map((b) => b.bucketEnd)).toEqual([
      '2026-01-02T10:07:00.000Z',
      '2026-01-03T10:07:00.000Z',
    ]);
  });

  it('uses $match on authorized scope and timestamp range before grouping', async () => {
    telemetryAggregateMock.mockResolvedValue([]);

    await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-01T01:00:00Z'),
      interval: '5m',
    });

    const pipeline = telemetryAggregateMock.mock.calls[0]?.[0] as Array<Record<string, unknown>>;
    expect(pipeline[0]).toMatchObject({
      $match: {
        organizationId: new Types.ObjectId(ORG_ID),
        serviceId: new Types.ObjectId(SERVICE_ID),
        timestamp: {
          $gte: new Date('2026-01-01T00:00:00Z'),
          $lt: new Date('2026-01-01T01:00:00Z'),
        },
      },
    });
    expect(pipeline.some((stage) => '$group' in stage)).toBe(true);
    expect(pipeline.some((stage) => '$sort' in stage)).toBe(true);
  });

  it('does not return raw telemetry payload fields', async () => {
    telemetryAggregateMock.mockResolvedValue([]);

    const result = await getTelemetryAnalyticsTimeseries(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-01T01:00:00Z'),
      interval: '1h',
    });

    expect(result.buckets[0]).not.toHaveProperty('events');
    expect(result.buckets[0]).not.toHaveProperty('payload');
    expect(result.buckets[0]).not.toHaveProperty('message');
    expect(result.buckets[0]).not.toHaveProperty('attributes');
  });
});
