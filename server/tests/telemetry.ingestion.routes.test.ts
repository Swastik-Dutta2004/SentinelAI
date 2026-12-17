import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import type { MembershipView, OrganizationView } from '../src/types/organization.js';
import type { MembershipRole } from '../src/models/organization-membership.model.js';

const ORG_ID = 'a'.repeat(24);
const ORG_ID_2 = 'b'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);
const SERVICE_ID_2 = 'd'.repeat(24);
const MEMBERSHIP_ID = 'e'.repeat(24);
const CRED_ID = 'f'.repeat(24);

const getSessionMock = jest.fn<(input: { headers: Headers }) => Promise<unknown>>();
const getOrganizationByIdMock = jest.fn();
const getMembershipForUserMock = jest.fn();

const authenticateIngestionCredentialMock = jest.fn();
const enqueueTelemetryBatchMock = jest.fn();
const listTelemetryEventsMock = jest.fn();

jest.unstable_mockModule('../src/config/auth.js', () => ({
  auth: { api: { getSession: getSessionMock } },
  closeAuthDatabase: jest.fn(),
}));

jest.unstable_mockModule('../src/services/organization.service.js', () => ({
  createOrganizationWithOwner: jest.fn(),
  listOrganizationsForUser: jest.fn(),
  getOrganizationById: getOrganizationByIdMock,
  getMembershipForUser: getMembershipForUserMock,
  updateOrganization: jest.fn(),
  deleteOrganization: jest.fn(),
}));

jest.unstable_mockModule('../src/services/ingestion-credential.service.js', () => ({
  authenticateIngestionCredential: authenticateIngestionCredentialMock,
  createIngestionCredential: jest.fn(),
  listIngestionCredentials: jest.fn(),
  revokeIngestionCredential: jest.fn(),
}));

jest.unstable_mockModule('../src/services/telemetry-ingestion-queue.service.js', () => ({
  enqueueTelemetryBatch: enqueueTelemetryBatchMock,
}));

jest.unstable_mockModule('../src/services/telemetry-ingestion.service.js', () => ({
  ingestTelemetryEvents: jest.fn(),
  assertServiceAcceptsIngestion: jest.fn(),
  listTelemetryEvents: listTelemetryEventsMock,
}));

const { errorHandler } = await import('../src/middleware/error.middleware.js');
const { notFoundHandler } = await import('../src/middleware/not-found.middleware.js');
const { ingestionRouter, telemetryReadRouter } = await import('../src/routes/telemetry.routes.js');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api/ingest', ingestionRouter);
app.use('/api/v1/organizations/:organizationId/services/:serviceId/telemetry', telemetryReadRouter);
app.use(notFoundHandler);
app.use(errorHandler);

const limitedBodyApp = express();
limitedBodyApp.use(express.json({ limit: '1kb' }));
limitedBodyApp.use('/api/ingest', ingestionRouter);
limitedBodyApp.use(notFoundHandler);
limitedBodyApp.use(errorHandler);

const buildOrganization = (overrides: Partial<OrganizationView> = {}): OrganizationView => ({
  id: ORG_ID,
  name: 'Acme',
  slug: 'acme',
  createdByUserId: 'user-1',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

const buildMembership = (
  organizationId: string,
  role: MembershipRole,
  overrides: Partial<MembershipView> = {},
): MembershipView => ({
  id: MEMBERSHIP_ID,
  organizationId,
  userId: 'user-1',
  role,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

const asUser = (requestBuilder: request.Test, userId = 'user-1'): request.Test =>
  requestBuilder.set('x-test-user-id', userId);

beforeEach(() => {
  jest.clearAllMocks();

  getSessionMock.mockImplementation(async ({ headers }) => {
    const userId = headers.get('x-test-user-id');
    if (!userId) return null;
    return {
      session: {
        id: `session-${userId}`,
        userId,
        expiresAt: new Date('2030-01-01T00:00:00.000Z'),
      },
      user: {
        id: userId,
        email: `${userId}@example.com`,
        name: 'Test User',
        emailVerified: true,
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-01T00:00:00.000Z'),
      },
    };
  });

  getOrganizationByIdMock.mockResolvedValue(buildOrganization());
  getMembershipForUserMock.mockResolvedValue(buildMembership(ORG_ID, 'OWNER'));

  authenticateIngestionCredentialMock.mockResolvedValue({
    credentialId: CRED_ID,
    organizationId: ORG_ID,
    serviceId: SERVICE_ID,
  });

  enqueueTelemetryBatchMock.mockResolvedValue({ accepted: 1, rejected: 0 });
  listTelemetryEventsMock.mockResolvedValue([]);
});

const ingestPath = (serviceId = SERVICE_ID) => `/api/ingest/v1/services/${serviceId}/events`;
const validKey = `sk_sai_${'a'.repeat(16)}_${'b'.repeat(48)}`;
const nowIso = () => new Date().toISOString();

describe('ingestion auth', () => {
  it('rejects missing credential header', async () => {
    authenticateIngestionCredentialMock.mockRejectedValue(
      Object.assign(new Error('Ingestion credential is required'), {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      }),
    );

    const response = await request(app)
      .post(ingestPath())
      .send({ events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }] });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('rejects malformed credential header', async () => {
    authenticateIngestionCredentialMock.mockRejectedValue(
      Object.assign(new Error('Invalid ingestion credential'), {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      }),
    );

    const response = await request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', 'short')
      .send({ events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }] });

    expect(response.status).toBe(401);
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('rejects unknown credential', async () => {
    authenticateIngestionCredentialMock.mockRejectedValue(
      Object.assign(new Error('Invalid ingestion credential'), {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      }),
    );

    const response = await request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', validKey)
      .send({ events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }] });

    expect(response.status).toBe(401);
    expect(response.body.error.message).toBe('Invalid ingestion credential');
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('rejects revoked credential', async () => {
    authenticateIngestionCredentialMock.mockRejectedValue(
      Object.assign(new Error('Ingestion credential has been revoked'), {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      }),
    );

    const response = await request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', validKey)
      .send({ events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }] });

    expect(response.status).toBe(401);
    expect(response.body.error.message).toBe('Ingestion credential has been revoked');
  });

  it('rejects credential for inactive service', async () => {
    enqueueTelemetryBatchMock.mockRejectedValue(
      Object.assign(new Error('Service is inactive'), { statusCode: 409, code: 'CONFLICT' }),
    );

    const response = await request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', validKey)
      .send({ events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }] });

    expect(response.status).toBe(409);
  });

  it('rejects credential for service A used against service B route', async () => {
    authenticateIngestionCredentialMock.mockResolvedValue({
      credentialId: CRED_ID,
      organizationId: ORG_ID,
      serviceId: SERVICE_ID_2, // credential belongs to different service
    });

    const response = await request(app)
      .post(ingestPath(SERVICE_ID))
      .set('x-sentinel-ingest-key', validKey)
      .send({ events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }] });

    expect(response.status).toBe(403);
    expect(response.body.error.message).toBe('Ingestion credential is not valid for this service');
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('does not leak cross-tenant or secret info in errors', async () => {
    authenticateIngestionCredentialMock.mockRejectedValue(
      Object.assign(new Error('Invalid ingestion credential'), {
        statusCode: 401,
        code: 'UNAUTHORIZED',
      }),
    );

    const response = await request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', validKey)
      .send({ events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }] });

    const body = JSON.stringify(response.body);
    expect(body).not.toContain('keyHash');
    expect(body).not.toContain(validKey);
    expect(body).not.toContain(ORG_ID_2);
  });
});

describe('ingestion payload validation', () => {
  const post = (body: unknown, key = validKey) =>
    request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', key)
      .send(body as object);

  it('accepts a valid log event (enqueues, does not persist synchronously)', async () => {
    const response = await post({
      events: [
        { eventId: 'log-1', type: 'log', timestamp: nowIso(), message: 'hello', level: 'info' },
      ],
    });

    expect(response.status).toBe(202);
    expect(response.body).toMatchObject({ status: 'accepted', accepted: 1, rejected: 0 });
    expect(enqueueTelemetryBatchMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, [
      expect.objectContaining({ eventId: 'log-1', type: 'log', message: 'hello', level: 'info' }),
    ]);
  });

  it('accepts a valid metric event', async () => {
    const response = await post({
      events: [
        {
          eventId: 'm-1',
          type: 'metric',
          timestamp: nowIso(),
          name: 'latency_ms',
          value: 42.5,
          unit: 'ms',
        },
      ],
    });

    expect(response.status).toBe(202);
    expect(enqueueTelemetryBatchMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, [
      expect.objectContaining({ type: 'metric', name: 'latency_ms', value: 42.5, unit: 'ms' }),
    ]);
  });

  it('accepts a mixed batch', async () => {
    enqueueTelemetryBatchMock.mockResolvedValue({ accepted: 2, rejected: 0 });
    const response = await post({
      events: [
        { eventId: 'l1', type: 'log', timestamp: nowIso(), message: 'a' },
        { eventId: 'm1', type: 'metric', timestamp: nowIso(), name: 'cpu', value: 0.8 },
      ],
    });

    expect(response.status).toBe(202);
    expect(response.body.accepted).toBe(2);
  });

  it('rejects empty batch', async () => {
    const response = await post({ events: [] });
    expect(response.status).toBe(400);
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('rejects batch above max size', async () => {
    const events = Array.from({ length: 101 }, (_, i) => ({
      eventId: `e-${i}`,
      type: 'log',
      timestamp: nowIso(),
      message: 'x',
    }));
    const response = await post({ events });
    expect(response.status).toBe(400);
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('rejects unknown event type', async () => {
    const response = await post({
      events: [{ eventId: 'e1', type: 'trace', timestamp: nowIso() }],
    });
    expect(response.status).toBe(400);
  });

  it('rejects missing required fields', async () => {
    const response = await post({ events: [{ type: 'metric', timestamp: nowIso(), name: 'x' }] });
    expect(response.status).toBe(400);
  });

  it('rejects unknown fields (strict)', async () => {
    const response = await post({
      events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi', hacker: true }],
    });
    expect(response.status).toBe(400);
  });

  it('rejects invalid timestamp', async () => {
    const response = await post({
      events: [{ eventId: 'e1', type: 'log', timestamp: 'not-a-date', message: 'hi' }],
    });
    expect(response.status).toBe(400);
  });

  it('rejects timestamps too far in the future', async () => {
    const response = await post({
      events: [
        {
          eventId: 'e1',
          type: 'log',
          timestamp: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
          message: 'hi',
        },
      ],
    });
    expect(response.status).toBe(400);
  });

  it('rejects timestamps older than the maximum age', async () => {
    const response = await post({
      events: [
        {
          eventId: 'e1',
          type: 'log',
          timestamp: new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString(),
          message: 'hi',
        },
      ],
    });
    expect(response.status).toBe(400);
  });

  it('rejects non-finite metric values', async () => {
    // Send raw JSON: 1e999 parses to Infinity, unlike supertest's JSON
    // serialization which turns Infinity into null.
    const response = await request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', validKey)
      .set('content-type', 'application/json')
      .send(
        '{"events":[{"eventId":"e1","type":"metric","timestamp":"' +
          nowIso() +
          '","name":"x","value":1e999}]}',
      );
    expect(response.status).toBe(400);
  });

  it('rejects null metric value (NaN cannot be represented in JSON)', async () => {
    // JSON.stringify turns NaN into null; null should also be rejected by schema (not a number)
    const response = await request(app)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', validKey)
      .set('content-type', 'application/json')
      .send(
        '{"events":[{"eventId":"e1","type":"metric","timestamp":"' +
          nowIso() +
          '","name":"x","value":null}]}',
      );
    expect(response.status).toBe(400);
  });

  it('rejects invalid log level', async () => {
    const response = await post({
      events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi', level: 'fatal' }],
    });
    expect(response.status).toBe(400);
  });

  it('rejects oversized name', async () => {
    const response = await post({
      events: [
        { eventId: 'e1', type: 'log', timestamp: nowIso(), name: 'n'.repeat(200), message: 'hi' },
      ],
    });
    expect(response.status).toBe(400);
  });

  it('rejects oversized message', async () => {
    const response = await post({
      events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'm'.repeat(5000) }],
    });
    expect(response.status).toBe(400);
  });

  it('rejects oversized unit', async () => {
    const response = await post({
      events: [
        {
          eventId: 'e1',
          type: 'metric',
          timestamp: nowIso(),
          name: 'x',
          value: 1,
          unit: 'u'.repeat(40),
        },
      ],
    });
    expect(response.status).toBe(400);
  });

  it('rejects oversized request bodies below the schema limit', async () => {
    const response = await request(limitedBodyApp)
      .post(ingestPath())
      .set('x-sentinel-ingest-key', validKey)
      .send({
        events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'x'.repeat(2000) }],
      });

    expect(response.status).toBe(413);
    expect(response.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('rejects excessive attributes', async () => {
    const attributes: Record<string, string> = {};
    for (let i = 0; i < 25; i += 1) attributes[`k${i}`] = 'v';
    const response = await post({
      events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi', attributes }],
    });
    expect(response.status).toBe(400);
  });

  it('rejects oversized attribute value', async () => {
    const response = await post({
      events: [
        {
          eventId: 'e1',
          type: 'log',
          timestamp: nowIso(),
          message: 'hi',
          attributes: { k: 'v'.repeat(1000) },
        },
      ],
    });
    expect(response.status).toBe(400);
  });

  it('rejects client-supplied organizationId/serviceId/receivedAt', async () => {
    const response = await post({
      events: [
        {
          eventId: 'e1',
          type: 'log',
          timestamp: nowIso(),
          message: 'hi',
          organizationId: ORG_ID_2,
          serviceId: SERVICE_ID_2,
          receivedAt: nowIso(),
        },
      ],
    });
    expect(response.status).toBe(400);
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('all-or-nothing validation: one invalid event rejects the whole batch (no enqueue)', async () => {
    const response = await post({
      events: [
        { eventId: 'ok-1', type: 'log', timestamp: nowIso(), message: 'ok' },
        { eventId: 'bad-2', type: 'metric', timestamp: nowIso(), name: 'x' }, // missing value
      ],
    });
    expect(response.status).toBe(400);
    expect(enqueueTelemetryBatchMock).not.toHaveBeenCalled();
  });

  it('does not accept organizationId in top-level body', async () => {
    const response = await post({
      organizationId: ORG_ID_2,
      events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }],
    });
    expect(response.status).toBe(400);
  });

  it('returns 503 when queue submission fails and does not claim acceptance', async () => {
    enqueueTelemetryBatchMock.mockRejectedValue(
      Object.assign(new Error('Telemetry ingestion is temporarily unavailable'), {
        statusCode: 503,
        code: 'SERVICE_UNAVAILABLE',
      }),
    );

    const response = await post({
      events: [{ eventId: 'e1', type: 'log', timestamp: nowIso(), message: 'hi' }],
    });

    expect(response.status).toBe(503);
    expect(response.body.error.code).toBe('SERVICE_UNAVAILABLE');
    // 5xx responses use a generic message (no internal/Redis details).
    expect(response.body.error.message).toBe('Internal server error');
    expect(JSON.stringify(response.body)).not.toContain('Redis');
    expect(JSON.stringify(response.body)).not.toContain('connection');
  });
});

describe('telemetry read endpoint', () => {
  const readPath = `/api/v1/organizations/${ORG_ID}/services/${SERVICE_ID}/telemetry`;

  it('rejects unauthenticated requests', async () => {
    const response = await request(app).get(readPath);
    expect(response.status).toBe(401);
  });

  it('rejects non-member', async () => {
    getMembershipForUserMock.mockResolvedValue(null);

    const response = await asUser(request(app).get(readPath), 'outsider');
    expect(response.status).toBe(403);
    expect(listTelemetryEventsMock).not.toHaveBeenCalled();
  });

  it('allows member to read telemetry for own org service', async () => {
    listTelemetryEventsMock.mockResolvedValue([
      {
        id: 'evt1',
        organizationId: ORG_ID,
        serviceId: SERVICE_ID,
        eventId: 'e1',
        type: 'log',
        timestamp: new Date('2026-01-01T00:00:00.000Z'),
        name: null,
        message: 'hello',
        level: 'info',
        value: null,
        unit: null,
        attributes: {},
        receivedAt: new Date('2026-01-01T00:00:01.000Z'),
        schemaVersion: 1,
      },
    ]);

    const response = await asUser(request(app).get(`${readPath}?limit=10&offset=0`));

    expect(response.status).toBe(200);
    expect(response.body.events).toHaveLength(1);
    expect(response.body.events[0].eventId).toBe('e1');
    expect(listTelemetryEventsMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, {
      limit: 10,
      offset: 0,
    });
  });

  it('returns 404 (no leak) when service belongs to another org', async () => {
    listTelemetryEventsMock.mockRejectedValue(
      Object.assign(new Error('Service not found'), { statusCode: 404, code: 'NOT_FOUND' }),
    );

    const response = await asUser(request(app).get(readPath));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).toBe('Service not found');
  });

  it('rejects invalid pagination', async () => {
    const response = await asUser(request(app).get(`${readPath}?limit=999`));
    expect(response.status).toBe(400);
    expect(listTelemetryEventsMock).not.toHaveBeenCalled();
  });

  it('uses default pagination bounds', async () => {
    const response = await asUser(request(app).get(readPath));
    expect(response.status).toBe(200);
    expect(listTelemetryEventsMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, {
      limit: 50,
      offset: 0,
    });
  });

  it('does not expose credential hashes in read response', async () => {
    listTelemetryEventsMock.mockResolvedValue([]);
    const response = await asUser(request(app).get(readPath));
    const body = JSON.stringify(response.body);
    expect(body).not.toContain('keyHash');
    expect(body).not.toContain('secret');
  });
});
