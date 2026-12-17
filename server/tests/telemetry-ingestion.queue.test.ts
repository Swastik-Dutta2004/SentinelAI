import { jest } from '@jest/globals';

const queueAddMock = jest.fn();
const queueGetJobMock = jest.fn();
const queueCloseMock = jest.fn();
const queueOnMock = jest.fn();
const queueConstructorOptions: unknown[] = [];

const workerOnMock = jest.fn();
const workerCloseMock = jest.fn();

const loggerInfoMock = jest.fn();
const loggerWarnMock = jest.fn();
const loggerErrorMock = jest.fn();
const loggerDebugMock = jest.fn();

class QueueMock {
  add = queueAddMock;
  getJob = queueGetJobMock;
  close = queueCloseMock;
  on = queueOnMock;
  constructor(
    public name: string,
    public opts: unknown,
  ) {
    queueConstructorOptions.push(opts);
  }
}

class WorkerMock {
  on = workerOnMock;
  close = workerCloseMock;
  constructor(
    public name: string,
    public processor: unknown,
    public opts: unknown,
  ) {}
}

class UnrecoverableError extends Error {
  constructor(message?: string) {
    super(message);
    this.name = 'UnrecoverableError';
  }
}

const getRedisClientMock = jest.fn(() => ({ status: 'ready' }));

jest.unstable_mockModule('bullmq', () => ({
  Queue: QueueMock,
  Worker: WorkerMock,
  UnrecoverableError,
}));

jest.unstable_mockModule('../src/config/redis.js', () => ({
  getRedisClient: getRedisClientMock,
}));

jest.unstable_mockModule('../src/utils/logger.js', () => ({
  logger: {
    debug: loggerDebugMock,
    info: loggerInfoMock,
    warn: loggerWarnMock,
    error: loggerErrorMock,
  },
}));

const ingestTelemetryEventsMock = jest.fn();

jest.unstable_mockModule('../src/services/telemetry-ingestion.service.js', () => ({
  ingestTelemetryEvents: ingestTelemetryEventsMock,
  assertServiceAcceptsIngestion: jest.fn(),
}));

const {
  buildTelemetryIngestionJobId,
  TELEMETRY_INGESTION_ATTEMPTS,
  TELEMETRY_INGESTION_BACKOFF_DELAY_MS,
  TELEMETRY_INGESTION_BACKOFF_TYPE,
  TELEMETRY_INGESTION_COMPLETED_RETENTION_AGE_SECONDS,
  TELEMETRY_INGESTION_COMPLETED_RETENTION_COUNT,
  TELEMETRY_INGESTION_FAILED_RETENTION_AGE_SECONDS,
  TELEMETRY_INGESTION_FAILED_RETENTION_COUNT,
} = await import('../src/queues/telemetry-ingestion.queue.js');
const { enqueueTelemetryIngestionBatch, closeTelemetryIngestionQueue } =
  await import('../src/queues/telemetry-ingestion.producer.js');
const { createTelemetryIngestionProcessor, createTelemetryIngestionWorker } =
  await import('../src/workers/telemetry-ingestion.worker.js');
const { toTelemetryWorkerError } = await import('../src/queues/telemetry-ingestion.types.js');

const ORG = 'a'.repeat(24);
const SVC = 'c'.repeat(24);

const payload = {
  organizationId: ORG,
  serviceId: SVC,
  events: [
    { eventId: 'e1', type: 'log' as const, timestamp: new Date().toISOString(), message: 'hi' },
  ],
};

describe('telemetry ingestion queue', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    queueConstructorOptions.length = 0;
    queueGetJobMock.mockResolvedValue(null);
    queueAddMock.mockResolvedValue({ id: 'job1', name: 'ingest-batch', data: payload });
    await closeTelemetryIngestionQueue();
  });

  it('builds a deterministic job id from service and ordered event IDs (no colon, no secrets)', () => {
    const id1 = buildTelemetryIngestionJobId(SVC, ['e1', 'e2']);
    const id2 = buildTelemetryIngestionJobId(SVC, ['e1', 'e2']);
    const id3 = buildTelemetryIngestionJobId(SVC, ['e2', 'e1']);
    expect(id1).toBe(id2);
    expect(id1).not.toBe(id3);
    expect(id1).not.toContain(':');
    expect(id1).toContain(SVC);
    expect(id1).not.toContain('secret');
  });

  it('generates different job IDs for different services with the same ordered event IDs', () => {
    const otherServiceId = 'd'.repeat(24);

    expect(buildTelemetryIngestionJobId(SVC, ['e1', 'e2'])).not.toBe(
      buildTelemetryIngestionJobId(otherServiceId, ['e1', 'e2']),
    );
  });

  it('enqueues a validated batch with bounded retry/backoff options', async () => {
    const result = await enqueueTelemetryIngestionBatch(payload);

    expect(result).toMatchObject({
      enqueued: true,
      duplicate: false,
      queue: 'telemetry-ingestion',
    });
    expect(queueAddMock).toHaveBeenCalledTimes(1);
    const [name, data, opts] = queueAddMock.mock.calls[0] as [
      string,
      unknown,
      Record<string, unknown>,
    ];
    expect(name).toBe('ingest-batch');
    expect(data).toMatchObject({ organizationId: ORG, serviceId: SVC });
    expect(opts.jobId).toBe(buildTelemetryIngestionJobId(SVC, ['e1']));
    expect(opts).not.toHaveProperty('removeOnComplete', true);
  });

  it('applies bounded retry, backoff, and retention options to the Queue constructor', async () => {
    await enqueueTelemetryIngestionBatch(payload);

    expect(queueConstructorOptions).toHaveLength(1);
    expect(queueConstructorOptions[0]).toMatchObject({
      defaultJobOptions: {
        attempts: TELEMETRY_INGESTION_ATTEMPTS,
        backoff: {
          type: TELEMETRY_INGESTION_BACKOFF_TYPE,
          delay: TELEMETRY_INGESTION_BACKOFF_DELAY_MS,
        },
        removeOnComplete: {
          count: TELEMETRY_INGESTION_COMPLETED_RETENTION_COUNT,
          age: TELEMETRY_INGESTION_COMPLETED_RETENTION_AGE_SECONDS,
        },
        removeOnFail: {
          count: TELEMETRY_INGESTION_FAILED_RETENTION_COUNT,
          age: TELEMETRY_INGESTION_FAILED_RETENTION_AGE_SECONDS,
        },
      },
    });
    expect(TELEMETRY_INGESTION_ATTEMPTS).toBe(5);
    expect(TELEMETRY_INGESTION_BACKOFF_TYPE).toBe('exponential');
    expect(TELEMETRY_INGESTION_BACKOFF_DELAY_MS).toBe(1000);
    expect(TELEMETRY_INGESTION_COMPLETED_RETENTION_COUNT).toBe(1000);
    expect(TELEMETRY_INGESTION_COMPLETED_RETENTION_AGE_SECONDS).toBe(86400);
    expect(TELEMETRY_INGESTION_FAILED_RETENTION_COUNT).toBe(5000);
    expect(TELEMETRY_INGESTION_FAILED_RETENTION_AGE_SECONDS).toBe(604800);
  });

  it('skips enqueue when same batch job is already waiting/active (duplicate submission)', async () => {
    queueGetJobMock.mockResolvedValue({
      id: 'existing',
      getState: jest.fn().mockResolvedValue('waiting'),
    });

    const result = await enqueueTelemetryIngestionBatch(payload);

    expect(result).toMatchObject({ enqueued: false, duplicate: true });
    expect(queueAddMock).not.toHaveBeenCalled();
  });

  it('skips enqueue when the same batch job is active', async () => {
    const getState = jest.fn().mockResolvedValue('active');
    queueGetJobMock.mockResolvedValue({ id: 'existing', getState });

    const result = await enqueueTelemetryIngestionBatch(payload);

    expect(getState).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({ enqueued: false, duplicate: true });
    expect(queueAddMock).not.toHaveBeenCalled();
  });

  it('skips enqueue when same batch job already completed (post-success duplicate)', async () => {
    queueGetJobMock.mockResolvedValue({
      id: 'existing',
      getState: jest.fn().mockResolvedValue('completed'),
    });

    const result = await enqueueTelemetryIngestionBatch(payload);

    expect(result).toMatchObject({ enqueued: false, duplicate: true });
    expect(queueAddMock).not.toHaveBeenCalled();
  });

  it('does not silently replace a failed retained job', async () => {
    queueGetJobMock.mockResolvedValue({
      id: 'existing',
      getState: jest.fn().mockResolvedValue('failed'),
    });

    await expect(enqueueTelemetryIngestionBatch(payload)).rejects.toMatchObject({
      name: 'TelemetryQueueUnavailableError',
    });
    expect(queueAddMock).not.toHaveBeenCalled();
  });

  it('keeps exhausted failed jobs inspectable in the mocked retention state', async () => {
    const getState = jest.fn().mockResolvedValue('failed');
    const exhaustedJob = {
      id: 'exhausted',
      attemptsMade: TELEMETRY_INGESTION_ATTEMPTS,
      failedReason: 'max attempts reached',
      getState,
    };
    queueGetJobMock.mockResolvedValue(exhaustedJob);

    await expect(enqueueTelemetryIngestionBatch(payload)).rejects.toMatchObject({
      name: 'TelemetryQueueUnavailableError',
      message: 'Telemetry queue is unavailable',
    });
    expect(getState).toHaveBeenCalledTimes(1);
    expect(queueAddMock).not.toHaveBeenCalled();
    expect(queueConstructorOptions[0]).toMatchObject({
      defaultJobOptions: {
        removeOnFail: {
          count: TELEMETRY_INGESTION_FAILED_RETENTION_COUNT,
          age: TELEMETRY_INGESTION_FAILED_RETENTION_AGE_SECONDS,
        },
      },
    });
  });

  it('surfaces queue add failure as unavailable error (no silent fallback)', async () => {
    queueAddMock.mockRejectedValue(new Error('Redis connection is closed'));

    await expect(enqueueTelemetryIngestionBatch(payload)).rejects.toMatchObject({
      name: 'TelemetryQueueUnavailableError',
      message: 'Telemetry queue is unavailable',
    });
  });

  it('rejects invalid job payload before enqueue', async () => {
    await expect(
      enqueueTelemetryIngestionBatch({ organizationId: ORG, serviceId: SVC, events: [] }),
    ).rejects.toThrow();
    expect(queueAddMock).not.toHaveBeenCalled();
  });

  it('serializes no raw credential, credential hash, token, or session cookie into job data', async () => {
    const rawCredential = 'sk_sai_raw_credential_marker';
    const credentialHash = 'credential_hash_marker';
    const sessionToken = 'session_token_marker';
    const sessionCookie = 'session=cookie_marker';

    await expect(
      enqueueTelemetryIngestionBatch({
        ...payload,
        credential: rawCredential,
        credentialHash,
        sessionToken,
        sessionCookie,
      }),
    ).rejects.toThrow();
    expect(queueAddMock).not.toHaveBeenCalled();

    await enqueueTelemetryIngestionBatch(payload);
    const [, data] = queueAddMock.mock.calls[0] as [string, unknown, Record<string, unknown>];
    const serialized = JSON.stringify(data);
    expect(serialized).not.toContain(rawCredential);
    expect(serialized).not.toContain(credentialHash);
    expect(serialized).not.toContain(sessionToken);
    expect(serialized).not.toContain(sessionCookie);
  });

  it('passes only organization ID, service ID, and validated events to the queue', async () => {
    await enqueueTelemetryIngestionBatch(payload);

    const [, data] = queueAddMock.mock.calls[0] as [string, unknown, Record<string, unknown>];
    expect(Object.keys(data as object).sort()).toEqual(['events', 'organizationId', 'serviceId']);
    expect(data).toEqual(payload);
  });
});

describe('telemetry ingestion worker processor', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('validates payload and calls persistence service', async () => {
    ingestTelemetryEventsMock.mockResolvedValue({ accepted: 1, rejected: 0 });
    const processor = createTelemetryIngestionProcessor(ingestTelemetryEventsMock as never);

    await processor({ id: 'job1', name: 'ingest-batch', data: payload } as never);

    expect(ingestTelemetryEventsMock).toHaveBeenCalledWith(ORG, SVC, payload.events);
  });

  it('marks malformed payload as non-retryable (UnrecoverableError)', async () => {
    const processor = createTelemetryIngestionProcessor(ingestTelemetryEventsMock as never);
    const badJob = { id: 'job1', name: 'ingest-batch', data: { nope: true } } as never;

    await expect(processor(badJob)).rejects.toThrow();
    try {
      await processor(badJob);
    } catch (error) {
      const wrapped = toTelemetryWorkerError(error);
      expect(wrapped.name).toBe('UnrecoverableError');
    }
    expect(ingestTelemetryEventsMock).not.toHaveBeenCalled();
  });

  it('treats 4xx persistence conflicts (including duplicates) as non-retryable', () => {
    const err = Object.assign(
      new Error('One or more eventId values already exist for this service'),
      {
        statusCode: 409,
        code: 'CONFLICT',
      },
    );
    const wrapped = toTelemetryWorkerError(err);
    expect(wrapped.name).toBe('UnrecoverableError');
  });

  it('keeps transient errors retryable', () => {
    const wrapped = toTelemetryWorkerError(new Error('Mongo timeout'));
    expect(wrapped.name).not.toBe('UnrecoverableError');
  });

  it('creates worker with queue name and redis connection', () => {
    createTelemetryIngestionWorker({ processor: jest.fn() as never });
    expect(workerOnMock).toHaveBeenCalled();
  });

  it('exports bounded retry config constants', () => {
    expect(TELEMETRY_INGESTION_ATTEMPTS).toBe(5);
    expect(TELEMETRY_INGESTION_BACKOFF_DELAY_MS).toBe(1000);
  });

  it('logs only safe job metadata, never credentials or complete payloads', async () => {
    ingestTelemetryEventsMock.mockResolvedValue({ accepted: 1, rejected: 0 });

    const markers = {
      rawCredential: 'sk_sai_raw_credential_marker',
      credentialHash: 'credential_hash_marker',
      sessionToken: 'session_token_marker',
      sessionCookie: 'session=cookie_marker',
      completePayload: 'sensitive telemetry message body',
    };
    const sensitivePayload = {
      organizationId: ORG,
      serviceId: SVC,
      events: [
        {
          eventId: 'sensitive-e1',
          type: 'log' as const,
          timestamp: new Date().toISOString(),
          message: markers.completePayload,
          attributes: {
            note: `${markers.rawCredential} ${markers.credentialHash} ${markers.sessionToken} ${markers.sessionCookie}`,
          },
        },
      ],
    };
    const sensitiveJob = {
      id: 'job-log',
      name: 'ingest-batch',
      data: sensitivePayload,
      opts: { attempts: TELEMETRY_INGESTION_ATTEMPTS },
    };

    const processor = createTelemetryIngestionProcessor(ingestTelemetryEventsMock as never);
    await processor(sensitiveJob as never);

    createTelemetryIngestionWorker();
    const listenerFor = (event: string): ((...args: unknown[]) => void) | undefined => {
      const call = workerOnMock.mock.calls.find(([name]) => name === event);
      return call?.[1] as ((...args: unknown[]) => void) | undefined;
    };
    listenerFor('completed')?.(sensitiveJob);
    listenerFor('failed')?.(sensitiveJob, new Error('boom'));

    const logs = JSON.stringify({
      info: loggerInfoMock.mock.calls,
      warn: loggerWarnMock.mock.calls,
      error: loggerErrorMock.mock.calls,
      debug: loggerDebugMock.mock.calls,
    });

    for (const marker of Object.values(markers)) {
      expect(logs).not.toContain(marker);
    }
    expect(logs).not.toContain(JSON.stringify(sensitivePayload.events));
    expect(loggerInfoMock).toHaveBeenCalledWith(
      'Telemetry ingestion job started',
      expect.objectContaining({
        jobId: 'job-log',
        name: 'ingest-batch',
        queue: 'telemetry-ingestion',
        organizationId: ORG,
        serviceId: SVC,
        eventCount: 1,
      }),
    );
  });
});
