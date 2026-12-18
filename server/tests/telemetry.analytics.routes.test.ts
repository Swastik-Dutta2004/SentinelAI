import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import type { MembershipView, OrganizationView } from '../src/types/organization.js';
import type { MembershipRole } from '../src/models/organization-membership.model.js';

const ORG_ID = 'a'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);
const MEMBERSHIP_ID = 'e'.repeat(24);

const getSessionMock = jest.fn<(input: { headers: Headers }) => Promise<unknown>>();
const getOrganizationByIdMock = jest.fn();
const getMembershipForUserMock = jest.fn();

const getTelemetryAnalyticsOverviewMock = jest.fn();
const getTelemetryAnalyticsTimeseriesMock = jest.fn();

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
  listMemberships: jest.fn(),
  updateMembershipRole: jest.fn(),
  deleteMembership: jest.fn(),
}));

jest.unstable_mockModule('../src/services/service.service.js', () => ({
  createService: jest.fn(),
  listServices: jest.fn(),
  getService: jest.fn(),
  updateService: jest.fn(),
  deactivateService: jest.fn(),
}));

jest.unstable_mockModule('../src/services/ingestion-credential.service.js', () => ({
  createIngestionCredential: jest.fn(),
  listIngestionCredentials: jest.fn(),
  revokeIngestionCredential: jest.fn(),
  authenticateIngestionCredential: jest.fn(),
}));

jest.unstable_mockModule('../src/services/telemetry-ingestion-queue.service.js', () => ({
  enqueueTelemetryBatch: jest.fn(),
}));

jest.unstable_mockModule('../src/services/telemetry-ingestion.service.js', () => ({
  listTelemetryEvents: jest.fn(),
  ingestTelemetryEvents: jest.fn(),
  assertServiceAcceptsIngestion: jest.fn(),
}));

jest.unstable_mockModule('../src/services/telemetry-analytics.service.js', () => ({
  getTelemetryAnalyticsOverview: getTelemetryAnalyticsOverviewMock,
  getTelemetryAnalyticsTimeseries: getTelemetryAnalyticsTimeseriesMock,
}));

const { organizationRouter } = await import('../src/routes/organization.routes.js');
const { notFoundHandler } = await import('../src/middleware/not-found.middleware.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');
const { HttpError } = await import('../src/utils/http-error.js');

const app = express();
app.use(express.json());
app.use('/api/v1/organizations', organizationRouter);
app.use(notFoundHandler);
app.use(errorHandler);

const makeSession = (userId: string) => ({
  user: {
    id: userId,
    name: `User ${userId}`,
    email: `${userId}@example.com`,
    emailVerified: true,
    image: null,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  },
  session: {
    id: `session-${userId}`,
    token: 'never-exposed-session-token',
    userId,
    expiresAt: new Date('2026-01-08T00:00:00.000Z'),
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ipAddress: '127.0.0.1',
    userAgent: 'jest',
  },
});

const organization = (): OrganizationView => ({
  id: ORG_ID,
  name: 'Acme',
  slug: 'acme',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
});

const membership = (role: MembershipRole = 'member'): MembershipView => ({
  id: MEMBERSHIP_ID,
  organizationId: ORG_ID,
  userId: 'user-1',
  role,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
});

const overviewPath = `/api/v1/organizations/${ORG_ID}/services/${SERVICE_ID}/analytics/overview`;
const timeseriesPath = `/api/v1/organizations/${ORG_ID}/services/${SERVICE_ID}/analytics/timeseries`;
const validRange = 'from=2026-01-01T00:00:00Z&to=2026-01-02T00:00:00Z';

const asUser = (test: request.Test, userId = 'user-1'): request.Test =>
  test.set('x-test-user-id', userId);

beforeEach(() => {
  jest.clearAllMocks();

  getSessionMock.mockImplementation(async ({ headers }) => {
    const userId = headers.get('x-test-user-id');
    return userId ? makeSession(userId) : null;
  });

  getOrganizationByIdMock.mockResolvedValue(organization());
  getMembershipForUserMock.mockResolvedValue(membership('member'));
});

describe('telemetry analytics routes', () => {
  it('rejects unauthenticated requests', async () => {
    const response = await request(app).get(`${overviewPath}?${validRange}`);
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a user without organization membership', async () => {
    getMembershipForUserMock.mockResolvedValue(null);

    const response = await asUser(request(app).get(`${overviewPath}?${validRange}`), 'outsider');

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(getTelemetryAnalyticsOverviewMock).not.toHaveBeenCalled();
  });

  it('rejects invalid service IDs with 400 before querying', async () => {
    const response = await asUser(
      request(app).get(
        `/api/v1/organizations/${ORG_ID}/services/not-an-id/analytics/overview?${validRange}`,
      ),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(getTelemetryAnalyticsOverviewMock).not.toHaveBeenCalled();
  });

  it('returns 404 when service is not in the authorized organization (no leak)', async () => {
    getTelemetryAnalyticsOverviewMock.mockRejectedValue(
      new HttpError(404, 'NOT_FOUND', 'Service not found'),
    );

    const response = await asUser(request(app).get(`${overviewPath}?${validRange}`));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(response.body.error.message).toBe('Service not found');
  });

  it('allows an authorized member to read overview analytics', async () => {
    getTelemetryAnalyticsOverviewMock.mockResolvedValue({
      serviceId: SERVICE_ID,
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
      totalEvents: 2,
      countsByType: { log: 1, metric: 1 },
      error: {
        supported: true,
        errorLogCount: 1,
        logEventCount: 2,
        errorLogRate: 0.5,
        definition:
          'Error-log rate over persisted log events only: errorLogCount/logEventCount, where errorLogCount counts type="log" and level="error".',
      },
      requestCount: { supported: false, reason: 'not supported' },
      averageResponseTime: { supported: false, reason: 'not supported' },
      limitations: [],
    });

    const response = await asUser(request(app).get(`${overviewPath}?${validRange}`));

    expect(response.status).toBe(200);
    expect(response.body.analytics.totalEvents).toBe(2);
    expect(response.body.analytics.countsByType).toEqual({ log: 1, metric: 1 });
    expect(getTelemetryAnalyticsOverviewMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-02T00:00:00Z'),
    });
  });

  it('rejects missing required from/to parameters', async () => {
    const response = await asUser(request(app).get(`${overviewPath}?from=2026-01-01T00:00:00Z`));
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('rejects invalid date strings', async () => {
    const response = await asUser(
      request(app).get(`${overviewPath}?from=nope&to=2026-01-02T00:00:00Z`),
    );
    expect(response.status).toBe(400);
  });

  it('rejects date-time strings without timezone information', async () => {
    const response = await asUser(
      request(app).get(`${overviewPath}?from=2026-01-01T00:00:00&to=2026-01-02T00:00:00Z`),
    );
    expect(response.status).toBe(400);
  });

  it('rejects from >= to', async () => {
    const response = await asUser(
      request(app).get(`${overviewPath}?from=2026-01-02T00:00:00Z&to=2026-01-01T00:00:00Z`),
    );
    expect(response.status).toBe(400);
  });

  it('rejects ranges exceeding the maximum', async () => {
    const response = await asUser(
      request(app).get(`${overviewPath}?from=2026-01-01T00:00:00Z&to=2026-03-01T00:00:00Z`),
    );
    expect(response.status).toBe(400);
  });

  it('rejects unsupported interval values on timeseries', async () => {
    const response = await asUser(request(app).get(`${timeseriesPath}?${validRange}&interval=10m`));
    expect(response.status).toBe(400);
  });

  it('selects a deterministic default interval when interval is omitted', async () => {
    getTelemetryAnalyticsTimeseriesMock.mockResolvedValue({
      serviceId: SERVICE_ID,
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
      interval: '1h',
      buckets: [],
      limitations: [],
    });

    const response = await asUser(request(app).get(`${timeseriesPath}?${validRange}`));

    expect(response.status).toBe(200);
    expect(getTelemetryAnalyticsTimeseriesMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-02T00:00:00Z'),
      interval: '1h',
    });
  });

  it('allows valid timeseries range and interval', async () => {
    getTelemetryAnalyticsTimeseriesMock.mockResolvedValue({
      serviceId: SERVICE_ID,
      from: '2026-01-01T00:00:00.000Z',
      to: '2026-01-02T00:00:00.000Z',
      interval: '1h',
      buckets: [],
      limitations: [],
    });

    const response = await asUser(request(app).get(`${timeseriesPath}?${validRange}&interval=1h`));

    expect(response.status).toBe(200);
    expect(response.body.analytics.interval).toBe('1h');
    expect(getTelemetryAnalyticsTimeseriesMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, {
      from: new Date('2026-01-01T00:00:00Z'),
      to: new Date('2026-01-02T00:00:00Z'),
      interval: '1h',
    });
  });

  it('rejects intervals that would create too many buckets', async () => {
    const response = await asUser(
      request(app).get(
        `${timeseriesPath}?from=2026-01-01T00:00:00Z&to=2026-01-31T00:00:00Z&interval=5m`,
      ),
    );
    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('returns safe generic error when analytics service fails', async () => {
    getTelemetryAnalyticsOverviewMock.mockRejectedValue(new Error('mongo exploded'));

    const response = await asUser(request(app).get(`${overviewPath}?${validRange}`));

    expect(response.status).toBe(500);
    expect(response.body.error.code).toBe('INTERNAL_SERVER_ERROR');
    expect(response.body.error.message).toBe('Internal server error');
    expect(JSON.stringify(response.body)).not.toContain('mongo exploded');
  });
});
