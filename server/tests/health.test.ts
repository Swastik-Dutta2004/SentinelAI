import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

type DependencyStatus = 'up' | 'down';

const mongoStatus = jest.fn<() => DependencyStatus>(() => 'up');
const redisStatus = jest.fn<() => DependencyStatus>(() => 'up');
const connectDatabaseMock = jest.fn();
const connectRedisMock = jest.fn();

jest.unstable_mockModule('../src/config/database.js', () => ({
  connectDatabase: connectDatabaseMock,
  disconnectDatabase: jest.fn(),
  getMongoStatus: mongoStatus,
}));

jest.unstable_mockModule('../src/config/redis.js', () => ({
  connectRedis: connectRedisMock,
  disconnectRedis: jest.fn(),
  getRedisStatus: redisStatus,
  getRedisClient: jest.fn(() => ({ on: jest.fn() })),
}));

const { app } = await import('../src/app.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');

beforeEach(() => {
  mongoStatus.mockReturnValue('up');
  redisStatus.mockReturnValue('up');
});

describe('GET /api/v1/health', () => {
  it('returns 200 and the documented response structure when dependencies are up', async () => {
    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      status: 'ok',
      environment: 'test',
      dependencies: {
        mongodb: 'up',
        redis: 'up',
      },
    });
    expect(typeof response.body.timestamp).toBe('string');
    expect(Number.isNaN(Date.parse(response.body.timestamp))).toBe(false);
    expect(typeof response.body.uptime).toBe('number');
  });

  it('returns 503 when a required dependency is down', async () => {
    redisStatus.mockReturnValue('down');

    const response = await request(app).get('/api/v1/health');

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({
      status: 'unhealthy',
      dependencies: {
        mongodb: 'up',
        redis: 'down',
      },
    });
  });

  it('does not open external connections when the app is imported', () => {
    expect(connectDatabaseMock).not.toHaveBeenCalled();
    expect(connectRedisMock).not.toHaveBeenCalled();
  });
});

describe('not-found handling', () => {
  it('returns the consistent 404 error shape for unknown routes', async () => {
    const response = await request(app).get('/api/v1/unknown');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route GET /api/v1/unknown not found',
        statusCode: 404,
      },
    });
  });
});

describe('malformed JSON handling', () => {
  it('returns a 400 client error with the consistent error shape', async () => {
    const response = await request(app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken": ');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      error: {
        code: 'INVALID_JSON',
        message: 'Malformed JSON payload',
        statusCode: 400,
      },
    });
  });
});

describe('centralized error handling', () => {
  it('returns the consistent error shape without leaking internals', async () => {
    const testApp = express();

    testApp.get('/boom', () => {
      throw new Error('sensitive internal detail');
    });
    testApp.use(errorHandler);

    const response = await request(testApp).get('/boom');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
        statusCode: 500,
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('sensitive internal detail');
  });
});
