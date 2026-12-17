import { jest } from '@jest/globals';

const connectDatabaseMock = jest.fn().mockResolvedValue(undefined);
const disconnectDatabaseMock = jest.fn().mockResolvedValue(undefined);
const connectRedisMock = jest.fn().mockResolvedValue(undefined);
const disconnectRedisMock = jest.fn().mockResolvedValue(undefined);
const closeAuthDatabaseMock = jest.fn().mockResolvedValue(undefined);
const closeTelemetryIngestionQueueMock = jest.fn().mockResolvedValue(undefined);
const workerCloseMock = jest.fn().mockResolvedValue(undefined);
const createTelemetryIngestionWorkerMock = jest.fn(() => ({
  close: workerCloseMock,
  on: jest.fn(),
}));

jest.unstable_mockModule('../src/config/database.js', () => ({
  connectDatabase: connectDatabaseMock,
  disconnectDatabase: disconnectDatabaseMock,
}));

jest.unstable_mockModule('../src/config/redis.js', () => ({
  connectRedis: connectRedisMock,
  disconnectRedis: disconnectRedisMock,
  getRedisClient: jest.fn(() => ({ status: 'ready', ping: jest.fn().mockResolvedValue('PONG') })),
}));

jest.unstable_mockModule('../src/config/auth.js', () => ({
  auth: { api: { getSession: jest.fn() } },
  closeAuthDatabase: closeAuthDatabaseMock,
}));

jest.unstable_mockModule('../src/queues/telemetry-ingestion.producer.js', () => ({
  closeTelemetryIngestionQueue: closeTelemetryIngestionQueueMock,
}));

jest.unstable_mockModule('../src/workers/telemetry-ingestion.worker.js', () => ({
  createTelemetryIngestionWorker: createTelemetryIngestionWorkerMock,
}));

jest.unstable_mockModule('../src/utils/logger.js', () => ({
  logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
}));

type RuntimeMock = ReturnType<typeof jest.fn>;
type ProcessHandler = (...args: unknown[]) => void;
type CapturedHandler = 'SIGINT' | 'SIGTERM' | 'unhandledRejection' | 'uncaughtException';

const flushRuntime = async (): Promise<void> => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const setupRuntime = async (
  overrides: {
    connectDatabase?: RuntimeMock;
    workerClose?: RuntimeMock;
  } = {},
) => {
  jest.resetModules();

  const connectDatabase = overrides.connectDatabase ?? jest.fn().mockResolvedValue(undefined);
  const connectRedis = jest.fn().mockResolvedValue(undefined);
  const disconnectDatabase = jest.fn().mockResolvedValue(undefined);
  const disconnectRedis = jest.fn().mockResolvedValue(undefined);
  const closeAuthDatabase = jest.fn().mockResolvedValue(undefined);
  const closeQueue = jest.fn().mockResolvedValue(undefined);
  const workerClose = overrides.workerClose ?? jest.fn().mockResolvedValue(undefined);
  const createWorker = jest.fn(() => ({ close: workerClose, on: jest.fn() }));
  const loggerInfo = jest.fn();
  const loggerWarn = jest.fn();
  const loggerError = jest.fn();

  jest.unstable_mockModule('../src/config/database.js', () => ({
    connectDatabase,
    disconnectDatabase,
  }));
  jest.unstable_mockModule('../src/config/redis.js', () => ({
    connectRedis,
    disconnectRedis,
    getRedisClient: jest.fn(() => ({
      status: 'ready',
      ping: jest.fn().mockResolvedValue('PONG'),
    })),
  }));
  jest.unstable_mockModule('../src/config/auth.js', () => ({
    auth: { api: { getSession: jest.fn() } },
    closeAuthDatabase,
  }));
  jest.unstable_mockModule('../src/queues/telemetry-ingestion.producer.js', () => ({
    closeTelemetryIngestionQueue: closeQueue,
  }));
  jest.unstable_mockModule('../src/workers/telemetry-ingestion.worker.js', () => ({
    createTelemetryIngestionWorker: createWorker,
  }));
  jest.unstable_mockModule('../src/utils/logger.js', () => ({
    logger: { info: loggerInfo, warn: loggerWarn, error: loggerError, debug: jest.fn() },
  }));

  const handlers: Partial<Record<CapturedHandler, ProcessHandler>> = {};
  const onceSpy = jest.spyOn(process, 'once').mockImplementation(((event, listener) => {
    if (event === 'SIGINT' || event === 'SIGTERM') {
      handlers[event] = listener as ProcessHandler;
    }
    return process;
  }) as never);
  const onSpy = jest.spyOn(process, 'on').mockImplementation(((event, listener) => {
    if (event === 'unhandledRejection' || event === 'uncaughtException') {
      handlers[event] = listener as ProcessHandler;
    }
    return process;
  }) as never);
  const exitSpy = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

  try {
    await import('../src/workers/telemetry-ingestion.worker.runtime.js');
    await flushRuntime();
  } finally {
    onceSpy.mockRestore();
    onSpy.mockRestore();
  }

  return {
    handlers,
    connectDatabase,
    connectRedis,
    disconnectDatabase,
    disconnectRedis,
    closeAuthDatabase,
    closeQueue,
    createWorker,
    workerClose,
    loggerInfo,
    loggerWarn,
    loggerError,
    exitSpy,
  };
};

describe('telemetry worker runtime wiring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('does not start worker from app import', async () => {
    // app imports routes/middleware only; it must not construct the worker.
    jest.resetModules();
    const createWorker = jest.fn();
    jest.unstable_mockModule('../src/config/auth.js', () => ({
      auth: { handler: jest.fn(), api: { getSession: jest.fn() } },
      closeAuthDatabase: jest.fn(),
    }));
    jest.unstable_mockModule('../src/config/redis.js', () => ({
      connectRedis: jest.fn(),
      disconnectRedis: jest.fn(),
      getRedisStatus: jest.fn(() => 'up'),
      getRedisClient: jest.fn(() => ({ on: jest.fn() })),
    }));
    jest.unstable_mockModule('../src/config/database.js', () => ({
      connectDatabase: jest.fn(),
      disconnectDatabase: jest.fn(),
      getMongoStatus: jest.fn(() => 'up'),
    }));
    jest.unstable_mockModule('../src/workers/telemetry-ingestion.worker.js', () => ({
      createTelemetryIngestionWorker: createWorker,
    }));
    jest.unstable_mockModule('../src/queues/telemetry-ingestion.producer.js', () => ({
      getTelemetryIngestionQueue: jest.fn(),
      enqueueTelemetryIngestionBatch: jest.fn(),
      closeTelemetryIngestionQueue: jest.fn(),
    }));
    jest.unstable_mockModule('../src/utils/logger.js', () => ({
      logger: { info: jest.fn(), error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
    }));

    await import('../src/app.js');
    expect(createWorker).not.toHaveBeenCalled();
  });

  it('starts worker runtime by connecting deps and creating worker', async () => {
    jest.resetModules();

    const connectDatabase = jest.fn().mockResolvedValue(undefined);
    const connectRedis = jest.fn().mockResolvedValue(undefined);
    const disconnectDatabase = jest.fn().mockResolvedValue(undefined);
    const disconnectRedis = jest.fn().mockResolvedValue(undefined);
    const closeAuthDatabase = jest.fn().mockResolvedValue(undefined);
    const closeTelemetryIngestionQueue = jest.fn().mockResolvedValue(undefined);
    const createWorker = jest.fn(() => ({
      close: jest.fn().mockResolvedValue(undefined),
      on: jest.fn(),
    }));
    const loggerInfo = jest.fn();

    jest.unstable_mockModule('../src/config/database.js', () => ({
      connectDatabase,
      disconnectDatabase,
    }));
    jest.unstable_mockModule('../src/config/redis.js', () => ({
      connectRedis,
      disconnectRedis,
      getRedisClient: jest.fn(() => ({
        status: 'ready',
        ping: jest.fn().mockResolvedValue('PONG'),
      })),
    }));
    jest.unstable_mockModule('../src/config/auth.js', () => ({
      auth: { api: { getSession: jest.fn() } },
      closeAuthDatabase,
    }));
    jest.unstable_mockModule('../src/queues/telemetry-ingestion.producer.js', () => ({
      closeTelemetryIngestionQueue,
    }));
    jest.unstable_mockModule('../src/workers/telemetry-ingestion.worker.js', () => ({
      createTelemetryIngestionWorker: createWorker,
    }));
    jest.unstable_mockModule('../src/utils/logger.js', () => ({
      logger: { info: loggerInfo, error: jest.fn(), warn: jest.fn(), debug: jest.fn() },
    }));

    const exitSpy = jest.spyOn(process, 'exit').mockImplementation((() => undefined) as never);

    await import('../src/workers/telemetry-ingestion.worker.runtime.js');
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));

    expect(connectDatabase).toHaveBeenCalled();
    expect(connectRedis).toHaveBeenCalled();
    expect(createWorker).toHaveBeenCalled();
    expect(loggerInfo).toHaveBeenCalled();
    expect(exitSpy).not.toHaveBeenCalled();
    exitSpy.mockRestore();
  });

  it('initiates graceful shutdown on SIGINT', async () => {
    const { handlers, workerClose, exitSpy, loggerWarn } = await setupRuntime();

    expect(handlers.SIGINT).toBeDefined();
    handlers.SIGINT?.();
    await flushRuntime();

    expect(loggerWarn).toHaveBeenCalledWith(expect.stringContaining('SIGINT'));
    expect(workerClose).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it('initiates graceful shutdown on SIGTERM', async () => {
    const { handlers, workerClose, exitSpy, loggerWarn } = await setupRuntime();

    expect(handlers.SIGTERM).toBeDefined();
    handlers.SIGTERM?.();
    await flushRuntime();

    expect(loggerWarn).toHaveBeenCalledWith(expect.stringContaining('SIGTERM'));
    expect(workerClose).toHaveBeenCalledTimes(1);
    expect(exitSpy).toHaveBeenCalledWith(0);
  });

  it('shuts down safely with non-zero exit when startup fails', async () => {
    const connectDatabase = jest.fn().mockRejectedValue(new Error('mongo down'));
    const { exitSpy, loggerError, createWorker } = await setupRuntime({ connectDatabase });

    expect(createWorker).not.toHaveBeenCalled();
    expect(loggerError).toHaveBeenCalledWith(
      'Telemetry worker failed to start',
      expect.objectContaining({ error: expect.any(Error) }),
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });

  it('closes the worker before resource cleanup', async () => {
    const {
      handlers,
      workerClose,
      closeQueue,
      closeAuthDatabase,
      disconnectDatabase,
      disconnectRedis,
    } = await setupRuntime();

    handlers.SIGTERM?.();
    await flushRuntime();

    expect(workerClose).toHaveBeenCalledTimes(1);
    expect(workerClose.mock.invocationCallOrder[0]).toBeLessThan(
      closeQueue.mock.invocationCallOrder[0],
    );
    expect(closeQueue.mock.invocationCallOrder[0]).toBeLessThan(
      closeAuthDatabase.mock.invocationCallOrder[0],
    );
    expect(closeAuthDatabase.mock.invocationCallOrder[0]).toBeLessThan(
      disconnectDatabase.mock.invocationCallOrder[0],
    );
    expect(disconnectDatabase.mock.invocationCallOrder[0]).toBeLessThan(
      disconnectRedis.mock.invocationCallOrder[0],
    );
  });

  it('cleans up queue, MongoDB, auth database, and Redis', async () => {
    const { handlers, closeQueue, closeAuthDatabase, disconnectDatabase, disconnectRedis } =
      await setupRuntime();

    handlers.SIGINT?.();
    await flushRuntime();

    expect(closeQueue).toHaveBeenCalledTimes(1);
    expect(closeAuthDatabase).toHaveBeenCalledTimes(1);
    expect(disconnectDatabase).toHaveBeenCalledTimes(1);
    expect(disconnectRedis).toHaveBeenCalledTimes(1);
  });

  it('handles shutdown failure safely with non-zero exit', async () => {
    const workerClose = jest.fn().mockRejectedValue(new Error('worker close failed'));
    const { handlers, exitSpy, loggerError } = await setupRuntime({ workerClose });

    handlers.SIGTERM?.();
    await flushRuntime();

    expect(loggerError).toHaveBeenCalledWith(
      'Telemetry worker shutdown failed',
      expect.objectContaining({ error: expect.any(Error) }),
    );
    expect(exitSpy).toHaveBeenCalledWith(1);
  });
});
