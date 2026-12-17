import { jest } from '@jest/globals';
import { Types } from 'mongoose';

const ORG_ID = 'a'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);
const SERVICE_ID_2 = 'd'.repeat(24);

const telemetryInsertManyMock = jest.fn();
const telemetryFindMock = jest.fn();
const telemetryDeleteManyMock = jest.fn();
const telemetrySaveMock = jest.fn();
const serviceFindOneMock = jest.fn();
const startSessionMock = jest.fn();
const loggerErrorMock = jest.fn();

const session = {
  withTransaction: jest.fn(async (callback: () => Promise<unknown>) => callback()),
  endSession: jest.fn().mockResolvedValue(undefined),
};

jest.unstable_mockModule('mongoose', () => ({
  default: {
    startSession: startSessionMock,
    isValidObjectId: (value: string) => /^[a-f0-9]{24}$/i.test(value),
    Types,
  },
}));

jest.unstable_mockModule('../src/utils/logger.js', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: loggerErrorMock,
  },
}));

// Mirrors the model surface used by the ingestion service: static helpers for
// the transactional path and a constructible document with `save()` for the
// real standalone fallback path.
class TelemetryEventMock {
  static insertMany = telemetryInsertManyMock;
  static find = telemetryFindMock;
  static deleteMany = telemetryDeleteManyMock;

  readonly _id: Types.ObjectId;
  readonly doc: Record<string, unknown>;

  constructor(doc: Record<string, unknown>) {
    this.doc = doc;
    this._id = new Types.ObjectId();
  }

  save = (): Promise<unknown> => telemetrySaveMock(this);
}

jest.unstable_mockModule('../src/models/telemetry-event.model.js', () => ({
  TelemetryEvent: TelemetryEventMock,
}));

jest.unstable_mockModule('../src/models/service.model.js', () => ({
  Service: { findOne: serviceFindOneMock },
}));

const { ingestTelemetryEvents, listTelemetryEvents } =
  await import('../src/services/telemetry-ingestion.service.js');

const selectLean = <T>(value: T) => ({
  select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(value) }),
});
const selectLimitLean = <T>(value: T) => ({
  select: jest.fn().mockReturnValue({
    limit: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(value) }),
  }),
});

const findChain = <T>(value: T) => {
  const chain = {
    sort: jest.fn(),
    skip: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn().mockResolvedValue(value),
  };
  chain.sort.mockReturnValue(chain);
  chain.skip.mockReturnValue(chain);
  chain.limit.mockReturnValue(chain);
  return chain;
};

const metricEvent = (eventId: string) => ({
  eventId,
  type: 'metric' as const,
  timestamp: new Date().toISOString(),
  name: 'latency_ms',
  value: 12,
});

// Shape produced by the MongoDB driver when a transaction is attempted on a
// deployment that does not support them (standalone server).
const transactionUnsupportedError = () => ({
  code: 20,
  message: 'Transaction numbers are only allowed on a replica set member or mongos',
});

beforeEach(() => {
  jest.resetAllMocks();
  startSessionMock.mockResolvedValue(session);
  session.withTransaction.mockImplementation(async (callback: () => Promise<unknown>) =>
    callback(),
  );
  session.endSession.mockResolvedValue(undefined);
  serviceFindOneMock.mockReturnValue(
    selectLean({ _id: new Types.ObjectId(SERVICE_ID), isActive: true }),
  );
  telemetryFindMock.mockReturnValue(selectLimitLean([]));
  telemetryInsertManyMock.mockResolvedValue([]);
  telemetrySaveMock.mockImplementation(async (instance: TelemetryEventMock) => instance);
  telemetryDeleteManyMock.mockResolvedValue({ deletedCount: 0 });
});

describe('ingestTelemetryEvents', () => {
  it('rejects when service is missing', async () => {
    serviceFindOneMock.mockReturnValue(selectLean(null));

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')]),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(telemetryInsertManyMock).not.toHaveBeenCalled();
  });

  it('rejects when service is inactive', async () => {
    serviceFindOneMock.mockReturnValue(
      selectLean({ _id: new Types.ObjectId(SERVICE_ID), isActive: false }),
    );

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')]),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('rejects in-batch duplicate eventIds before writing', async () => {
    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('dup'), metricEvent('dup')]),
    ).rejects.toMatchObject({ statusCode: 409 });

    expect(telemetryInsertManyMock).not.toHaveBeenCalled();
  });

  it('rejects when an eventId already exists for the service (mixed/overlapping batch)', async () => {
    telemetryFindMock.mockReturnValue(selectLimitLean([{ eventId: 'e1' }]));

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1'), metricEvent('e2')]),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
      message: 'One or more eventId values already exist for this service',
    });
    expect(telemetryInsertManyMock).not.toHaveBeenCalled();
  });

  it('treats a fully already-persisted batch as an idempotent no-op (worker retry after ack loss)', async () => {
    // Both events already exist; this represents a retry after persistence succeeded
    // but BullMQ did not acknowledge completion.
    telemetryFindMock.mockReturnValue(selectLimitLean([{ eventId: 'e1' }, { eventId: 'e2' }]));

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1'), metricEvent('e2')]),
    ).resolves.toEqual({ accepted: 0, rejected: 0 });

    expect(telemetryInsertManyMock).not.toHaveBeenCalled();
  });

  it('persists events with server-controlled scope and fields', async () => {
    const result = await ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')]);

    expect(result).toEqual({ accepted: 1, rejected: 0 });
    expect(telemetryInsertManyMock).toHaveBeenCalledTimes(1);
    const [docs, options] = telemetryInsertManyMock.mock.calls[0] as [
      Array<Record<string, unknown>>,
      Record<string, unknown>,
    ];
    expect(docs[0]).toMatchObject({
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
      eventId: 'e1',
      type: 'metric',
      name: 'latency_ms',
      value: 12,
      schemaVersion: 1,
    });
    expect(docs[0].receivedAt).toBeInstanceOf(Date);
    expect(options).toMatchObject({ ordered: true, session });
  });

  it('maps duplicate-key race on the event id index to 409', async () => {
    // Real insertMany/bulkWrite duplicate shape (MongoBulkWriteError): no top-level
    // keyPattern; per-write errors expose errmsg but not keyPattern.
    telemetryInsertManyMock.mockRejectedValue({
      code: 11000,
      message:
        'E11000 duplicate key error collection: sentinelai.telemetry_events index: serviceId_1_eventId_1',
      writeErrors: [
        {
          code: 11000,
          index: 0,
          errmsg:
            'E11000 duplicate key error collection: sentinelai.telemetry_events index: serviceId_1_eventId_1 dup key: { serviceId: ObjectId("cccccccccccccccccccccccc"), eventId: "e1" }',
        },
      ],
    });

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')]),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('does not convert unrelated duplicate-key errors into success', async () => {
    telemetryInsertManyMock.mockRejectedValue({
      code: 11000,
      message: 'E11000 duplicate key error index: other_1',
      writeErrors: [{ code: 11000, index: 0, errmsg: 'E11000 duplicate key error index: other_1' }],
    });

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')]),
    ).rejects.toMatchObject({
      code: 11000,
    });
  });

  it('scopes the duplicate pre-check to the target service only', async () => {
    await ingestTelemetryEvents(ORG_ID, SERVICE_ID_2, [metricEvent('e1')]);

    expect(telemetryFindMock).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      serviceId: SERVICE_ID_2,
      eventId: { $in: ['e1'] },
    });
    expect(telemetryInsertManyMock).toHaveBeenCalledWith(
      [expect.objectContaining({ serviceId: SERVICE_ID_2, eventId: 'e1' })],
      expect.anything(),
    );
  });

  it('propagates a database failure instead of reporting success', async () => {
    telemetryInsertManyMock.mockRejectedValue(new Error('database unavailable'));

    await expect(ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')])).rejects.toThrow(
      'database unavailable',
    );
  });
});

describe('ingestTelemetryEvents standalone fallback', () => {
  it('inserts sequentially when transactions are unsupported', async () => {
    session.withTransaction.mockRejectedValueOnce(transactionUnsupportedError());

    const result = await ingestTelemetryEvents(ORG_ID, SERVICE_ID, [
      metricEvent('e1'),
      metricEvent('e2'),
    ]);

    expect(result).toEqual({ accepted: 2, rejected: 0 });
    expect(telemetryInsertManyMock).not.toHaveBeenCalled();
    expect(telemetrySaveMock).toHaveBeenCalledTimes(2);
    expect(telemetryDeleteManyMock).not.toHaveBeenCalled();
  });

  it('compensates only the ids inserted by this attempt when a later insert fails', async () => {
    const insertError = new Error('standalone insert failed');
    session.withTransaction.mockRejectedValueOnce(transactionUnsupportedError());

    const savedIds: Types.ObjectId[] = [];
    telemetrySaveMock
      .mockImplementationOnce(async (instance: TelemetryEventMock) => {
        savedIds.push(instance._id);
        return instance;
      })
      .mockRejectedValueOnce(insertError);

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1'), metricEvent('e2')]),
    ).rejects.toBe(insertError);

    expect(telemetryInsertManyMock).not.toHaveBeenCalled();
    expect(telemetrySaveMock).toHaveBeenCalledTimes(2);
    expect(telemetryDeleteManyMock).toHaveBeenCalledTimes(1);

    const cleanupQuery = telemetryDeleteManyMock.mock.calls[0][0] as Record<string, unknown>;
    expect(cleanupQuery).toEqual({ _id: { $in: [savedIds[0]] } });
    expect(Object.keys(cleanupQuery)).toEqual(['_id']);
  });

  it('maps a standalone duplicate-key race to 409 after compensating', async () => {
    session.withTransaction.mockRejectedValueOnce(transactionUnsupportedError());
    telemetrySaveMock
      .mockImplementationOnce(async (instance: TelemetryEventMock) => instance)
      .mockRejectedValueOnce({
        code: 11000,
        keyPattern: { serviceId: 1, eventId: 1 },
        keyValue: { serviceId: SERVICE_ID, eventId: 'e2' },
      });

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1'), metricEvent('e2')]),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });

    expect(telemetryDeleteManyMock).toHaveBeenCalledTimes(1);
  });

  it('returns a generic server error when compensation itself fails', async () => {
    const insertError = new Error('standalone insert failed');
    const cleanupError = new Error('cleanup failed');
    session.withTransaction.mockRejectedValueOnce(transactionUnsupportedError());
    telemetrySaveMock
      .mockImplementationOnce(async (instance: TelemetryEventMock) => instance)
      .mockRejectedValueOnce(insertError);
    telemetryDeleteManyMock.mockRejectedValueOnce(cleanupError);

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1'), metricEvent('e2')]),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
    });

    expect(loggerErrorMock).toHaveBeenCalledWith(
      expect.stringContaining('compensation failed'),
      expect.objectContaining({
        error: cleanupError,
        originalError: insertError,
        insertedCount: 1,
      }),
    );
  });

  it('does not map a duplicate-key race to 409 when compensation fails', async () => {
    session.withTransaction.mockRejectedValueOnce(transactionUnsupportedError());
    telemetrySaveMock
      .mockImplementationOnce(async (instance: TelemetryEventMock) => instance)
      .mockRejectedValueOnce({
        code: 11000,
        keyPattern: { serviceId: 1, eventId: 1 },
      });
    telemetryDeleteManyMock.mockRejectedValueOnce(new Error('cleanup failed'));

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1'), metricEvent('e2')]),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
    });
  });
});

describe('ingestTelemetryEvents session cleanup failures', () => {
  it('keeps success when only session cleanup fails after a write', async () => {
    session.endSession.mockRejectedValueOnce(new Error('endSession failed'));

    await expect(ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')])).resolves.toEqual({
      accepted: 1,
      rejected: 0,
    });

    expect(telemetryInsertManyMock).toHaveBeenCalledTimes(1);
    expect(loggerErrorMock).toHaveBeenCalledWith(
      'Failed to end telemetry ingestion session',
      expect.objectContaining({ error: expect.any(Error) }),
    );
  });

  it('preserves the original write failure when session cleanup also fails', async () => {
    const insertError = new Error('database unavailable');
    telemetryInsertManyMock.mockRejectedValueOnce(insertError);
    session.endSession.mockRejectedValueOnce(new Error('endSession failed'));

    await expect(ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')])).rejects.toBe(
      insertError,
    );
  });

  it('preserves duplicate conflict mapping when session cleanup fails', async () => {
    telemetryInsertManyMock.mockRejectedValueOnce({
      code: 11000,
      keyPattern: { serviceId: 1, eventId: 1 },
    });
    session.endSession.mockRejectedValueOnce(new Error('endSession failed'));

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1')]),
    ).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('keeps the generic error when compensation and session teardown both fail', async () => {
    session.withTransaction.mockRejectedValueOnce(transactionUnsupportedError());
    telemetrySaveMock
      .mockImplementationOnce(async (instance: TelemetryEventMock) => instance)
      .mockRejectedValueOnce(new Error('insert failed'));
    telemetryDeleteManyMock.mockRejectedValueOnce(new Error('cleanup failed'));
    session.endSession.mockRejectedValueOnce(new Error('endSession failed'));

    await expect(
      ingestTelemetryEvents(ORG_ID, SERVICE_ID, [metricEvent('e1'), metricEvent('e2')]),
    ).rejects.toMatchObject({
      statusCode: 500,
      code: 'INTERNAL_SERVER_ERROR',
    });
  });
});

describe('listTelemetryEvents', () => {
  it('rejects malformed service id', async () => {
    await expect(
      listTelemetryEvents(ORG_ID, 'bad', { limit: 10, offset: 0 }),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('returns 404 when service is outside organization', async () => {
    serviceFindOneMock.mockReturnValue(selectLean(null));

    await expect(
      listTelemetryEvents(ORG_ID, SERVICE_ID, { limit: 10, offset: 0 }),
    ).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('lists events scoped by organization and service', async () => {
    const chain = findChain([
      {
        _id: new Types.ObjectId('e'.repeat(24)),
        organizationId: new Types.ObjectId(ORG_ID),
        serviceId: new Types.ObjectId(SERVICE_ID),
        eventId: 'e1',
        type: 'metric',
        timestamp: new Date('2026-01-01T00:00:00.000Z'),
        name: 'latency_ms',
        message: null,
        level: null,
        value: 1,
        unit: 'ms',
        attributes: {},
        receivedAt: new Date('2026-01-01T00:00:01.000Z'),
        schemaVersion: 1,
      },
    ]);
    telemetryFindMock.mockReturnValue(chain);

    const result = await listTelemetryEvents(ORG_ID, SERVICE_ID, { limit: 10, offset: 5 });

    expect(telemetryFindMock).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
    });
    expect(chain.sort).toHaveBeenCalledWith({ receivedAt: -1, _id: -1 });
    expect(chain.skip).toHaveBeenCalledWith(5);
    expect(chain.limit).toHaveBeenCalledWith(10);
    expect(result[0]).toMatchObject({
      eventId: 'e1',
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
    });
  });
});
