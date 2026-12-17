import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import type { MembershipView, OrganizationView } from '../src/types/organization.js';
import type { MembershipRole } from '../src/models/organization-membership.model.js';

const ORG_ID = 'a'.repeat(24);
const MEMBERSHIP_ID = 'b'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);
const CRED_ID = 'd'.repeat(24);

const getSessionMock = jest.fn<(input: { headers: Headers }) => Promise<unknown>>();
const getOrganizationByIdMock = jest.fn();
const getMembershipForUserMock = jest.fn();

const createIngestionCredentialMock = jest.fn();
const listIngestionCredentialsMock = jest.fn();
const revokeIngestionCredentialMock = jest.fn();
const authenticateIngestionCredentialMock = jest.fn();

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
  createIngestionCredential: createIngestionCredentialMock,
  listIngestionCredentials: listIngestionCredentialsMock,
  revokeIngestionCredential: revokeIngestionCredentialMock,
  authenticateIngestionCredential: authenticateIngestionCredentialMock,
}));

jest.unstable_mockModule('../src/services/telemetry-ingestion.service.js', () => ({
  ingestTelemetryEvents: jest.fn(),
  assertServiceAcceptsIngestion: jest.fn(),
  listTelemetryEvents: jest.fn(),
}));

const { organizationRouter } = await import('../src/routes/organization.routes.js');
const { ingestionRouter } = await import('../src/routes/telemetry.routes.js');
const { notFoundHandler } = await import('../src/middleware/not-found.middleware.js');
const { errorHandler } = await import('../src/middleware/error.middleware.js');

const app = express();
app.use(express.json({ limit: '1mb' }));
app.use('/api/v1/organizations', organizationRouter);
app.use('/api/ingest', ingestionRouter);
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

describe('credential management routes', () => {
  const base = `/api/v1/organizations/${ORG_ID}/services/${SERVICE_ID}/credentials`;

  it('rejects unauthenticated credential creation', async () => {
    const response = await request(app).post(base).send({});
    expect(response.status).toBe(401);
  });

  it('rejects non-member credential creation', async () => {
    getMembershipForUserMock.mockResolvedValue(null);

    const response = await asUser(request(app).post(base).send({}), 'outsider');
    expect(response.status).toBe(403);
    expect(createIngestionCredentialMock).not.toHaveBeenCalled();
  });

  it('rejects member (non-admin) credential creation', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('member'));

    const response = await asUser(request(app).post(base).send({}));
    expect(response.status).toBe(403);
    expect(createIngestionCredentialMock).not.toHaveBeenCalled();
  });

  it('allows owner to create credential and returns secret once', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));
    createIngestionCredentialMock.mockResolvedValue({
      id: CRED_ID,
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
      keyPrefix: 'sk_sai_deadbeefdeadbeef',
      secret: 'sk_sai_deadbeefdeadbeef_' + 'a'.repeat(48),
      createdByUserId: 'user-1',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      revokedAt: null,
    });

    const response = await asUser(request(app).post(base).send({}));

    expect(response.status).toBe(201);
    expect(response.body.credential.secret).toContain('sk_sai_');
    expect(response.body.credential).not.toHaveProperty('keyHash');
    expect(createIngestionCredentialMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, 'user-1');
  });

  it('allows admin to create credential', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    createIngestionCredentialMock.mockResolvedValue({
      id: CRED_ID,
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
      keyPrefix: 'sk_sai_deadbeefdeadbeef',
      secret: 'sk_sai_deadbeefdeadbeef_' + 'a'.repeat(48),
      createdByUserId: 'user-1',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      revokedAt: null,
    });

    const response = await asUser(request(app).post(base).send({}));

    expect(response.status).toBe(201);
  });

  it('lists safe credential metadata for owner/admin', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    listIngestionCredentialsMock.mockResolvedValue([
      {
        id: CRED_ID,
        organizationId: ORG_ID,
        serviceId: SERVICE_ID,
        keyPrefix: 'sk_sai_deadbeefdeadbeef',
        createdByUserId: 'user-1',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        revokedAt: null,
      },
    ]);

    const response = await asUser(request(app).get(base));

    expect(response.status).toBe(200);
    expect(response.body.credentials).toHaveLength(1);
    expect(response.body.credentials[0]).not.toHaveProperty('keyHash');
    expect(response.body.credentials[0]).not.toHaveProperty('secret');
  });

  it('rejects member listing credentials', async () => {
    const response = await asUser(request(app).get(base));
    expect(response.status).toBe(403);
    expect(listIngestionCredentialsMock).not.toHaveBeenCalled();
  });

  it('revokes credential (owner) and does not expose hash', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));
    revokeIngestionCredentialMock.mockResolvedValue({
      id: CRED_ID,
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
      keyPrefix: 'sk_sai_deadbeefdeadbeef',
      createdByUserId: 'user-1',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      revokedAt: new Date('2026-01-02T00:00:00.000Z'),
    });

    const response = await asUser(request(app).delete(`${base}/${CRED_ID}`));

    expect(response.status).toBe(200);
    expect(response.body.credential.revokedAt).toBeTruthy();
    expect(response.body.credential).not.toHaveProperty('keyHash');
  });

  it('rejects member revocation', async () => {
    const response = await asUser(request(app).delete(`${base}/${CRED_ID}`));
    expect(response.status).toBe(403);
    expect(revokeIngestionCredentialMock).not.toHaveBeenCalled();
  });

  it('returns 404 for unknown credential', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    revokeIngestionCredentialMock.mockResolvedValue(null);

    const response = await asUser(request(app).delete(`${base}/${CRED_ID}`));
    expect(response.status).toBe(404);
  });

  it('rejects malformed credential id', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    const response = await asUser(request(app).delete(`${base}/not-an-id`));
    expect(response.status).toBe(400);
  });

  it('rejects credential creation for malformed service id', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    const response = await asUser(
      request(app).post(`/api/v1/organizations/${ORG_ID}/services/not-an-id/credentials`).send({}),
    );
    expect(response.status).toBe(400);
    expect(createIngestionCredentialMock).not.toHaveBeenCalled();
  });
});
