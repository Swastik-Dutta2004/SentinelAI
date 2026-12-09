import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';

const getSessionMock = jest.fn<() => Promise<unknown>>();

jest.unstable_mockModule('../src/config/auth.js', () => ({
  auth: {
    api: {
      getSession: getSessionMock,
    },
  },
  closeAuthDatabase: jest.fn(),
}));

const { getAuthContext, requireAuth } = await import('../src/middleware/auth.middleware.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');

const sessionResult = {
  user: {
    id: 'user-1',
    name: 'Ada Lovelace',
    email: 'ada@example.com',
    emailVerified: true,
    image: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-02T00:00:00.000Z'),
  },
  session: {
    id: 'session-1',
    token: 'super-secret-session-token',
    userId: 'user-1',
    expiresAt: new Date('2026-01-08T00:00:00.000Z'),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ipAddress: '127.0.0.1',
    userAgent: 'jest',
  },
};

const app = express();
app.use(express.json());
app.get('/public', (_req, res) => {
  res.status(200).json({ ok: true });
});
app.get('/protected', requireAuth, (req, res) => {
  const { user, session } = getAuthContext(req);
  res.status(200).json({ user, session });
});
app.use(errorHandler);

beforeEach(() => {
  getSessionMock.mockReset();
});

describe('requireAuth middleware', () => {
  it('rejects a request with no session', async () => {
    getSessionMock.mockResolvedValue(null);

    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required',
        statusCode: 401,
      },
    });
  });

  it('rejects an invalid or expired session the same way as a missing one', async () => {
    getSessionMock.mockResolvedValue(null);

    const response = await request(app).get('/protected').set('Cookie', 'expired-session=1');

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('attaches a minimal typed context without the session token', async () => {
    getSessionMock.mockResolvedValue(sessionResult);

    const response = await request(app).get('/protected');

    expect(response.status).toBe(200);
    expect(response.body.user).toEqual({
      id: 'user-1',
      name: 'Ada Lovelace',
      email: 'ada@example.com',
      emailVerified: true,
      image: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-02T00:00:00.000Z',
    });
    expect(response.body.session).toEqual({
      id: 'session-1',
      expiresAt: '2026-01-08T00:00:00.000Z',
    });
    expect(JSON.stringify(response.body)).not.toContain('super-secret-session-token');
  });

  it('treats a session lookup failure as a safe server error, not a success', async () => {
    getSessionMock.mockRejectedValue(new Error('database unavailable'));

    const response = await request(app).get('/protected');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error',
        statusCode: 500,
      },
    });
    expect(JSON.stringify(response.body)).not.toContain('database unavailable');
  });

  it('ignores client-supplied identity values and uses the verified session', async () => {
    getSessionMock.mockResolvedValue(sessionResult);

    const response = await request(app)
      .get('/protected?userId=attacker')
      .set('x-user-id', 'attacker')
      .send({ userId: 'attacker' });

    expect(response.status).toBe(200);
    expect(response.body.user.id).toBe('user-1');
  });

  it('leaves public routes public', async () => {
    const response = await request(app).get('/public');

    expect(response.status).toBe(200);
    expect(getSessionMock).not.toHaveBeenCalled();
  });
});
