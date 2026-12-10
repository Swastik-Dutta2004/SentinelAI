import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import type { MembershipView, OrganizationView, ServiceView } from '../src/types/organization.js';
import type { MembershipRole } from '../src/models/organization-membership.model.js';

const ORG_ID = 'a'.repeat(24);
const MEMBERSHIP_ID = 'b'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);

const getSessionMock = jest.fn<(input: { headers: Headers }) => Promise<unknown>>();
const getOrganizationByIdMock = jest.fn();
const getMembershipForUserMock = jest.fn();

const createServiceMock = jest.fn();
const listServicesMock = jest.fn();
const getServiceMock = jest.fn();
const updateServiceMock = jest.fn();
const deactivateServiceMock = jest.fn();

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
  createService: createServiceMock,
  listServices: listServicesMock,
  getService: getServiceMock,
  updateService: updateServiceMock,
  deactivateService: deactivateServiceMock,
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

const service = (overrides: Partial<ServiceView> = {}): ServiceView => ({
  id: SERVICE_ID,
  organizationId: ORG_ID,
  name: 'Checkout API',
  slug: 'checkout-api',
  description: 'Handles checkout',
  environment: 'production',
  isActive: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

const servicesPath = `/api/v1/organizations/${ORG_ID}/services`;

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

describe('service authentication and authorization', () => {
  it('rejects unauthenticated access with 401', async () => {
    const response = await request(app).get(servicesPath);

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects non-members with 403', async () => {
    getMembershipForUserMock.mockResolvedValue(null);

    const response = await asUser(request(app).get(servicesPath), 'outsider');

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(listServicesMock).not.toHaveBeenCalled();
  });

  it('rejects malformed service IDs with 400 before querying', async () => {
    const response = await asUser(request(app).get(`${servicesPath}/not-an-object-id`));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(getServiceMock).not.toHaveBeenCalled();
  });

  it('forbids members from creating services', async () => {
    const response = await asUser(request(app).post(servicesPath).send({ name: 'Checkout API' }));

    expect(response.status).toBe(403);
    expect(createServiceMock).not.toHaveBeenCalled();
  });

  it('forbids members from updating services', async () => {
    const response = await asUser(
      request(app).patch(`${servicesPath}/${SERVICE_ID}`).send({ name: 'Renamed' }),
    );

    expect(response.status).toBe(403);
    expect(updateServiceMock).not.toHaveBeenCalled();
  });
});

describe('service management', () => {
  it('allows members to list services in their organization', async () => {
    listServicesMock.mockResolvedValue([service()]);

    const response = await asUser(request(app).get(`${servicesPath}?limit=20&offset=0`));

    expect(response.status).toBe(200);
    expect(response.body.services).toHaveLength(1);
    expect(listServicesMock).toHaveBeenCalledWith(ORG_ID, { limit: 20, offset: 0 });
  });

  it('allows members to read a single service', async () => {
    getServiceMock.mockResolvedValue(service());

    const response = await asUser(request(app).get(`${servicesPath}/${SERVICE_ID}`));

    expect(response.status).toBe(200);
    expect(response.body.service.id).toBe(SERVICE_ID);
    expect(getServiceMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID);
  });

  it('returns 404 when the service is not in the authorized organization', async () => {
    getServiceMock.mockResolvedValue(null);

    const response = await asUser(request(app).get(`${servicesPath}/${SERVICE_ID}`));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
    expect(getServiceMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID);
  });

  it('allows admins to create a service scoped to the authorized organization', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    createServiceMock.mockResolvedValue(service());

    const response = await asUser(
      request(app).post(servicesPath).send({ name: 'Checkout API', environment: 'staging' }),
    );

    expect(response.status).toBe(201);
    expect(response.body.service.organizationId).toBe(ORG_ID);
    expect(createServiceMock).toHaveBeenCalledWith(ORG_ID, {
      name: 'Checkout API',
      environment: 'staging',
    });
  });

  it('cannot mass-assign organization ID, slug, or timestamps on create', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));

    const response = await asUser(
      request(app)
        .post(servicesPath)
        .send({
          name: 'Checkout API',
          organizationId: 'd'.repeat(24),
          slug: 'evil',
          createdAt: '2020-01-01T00:00:00.000Z',
        }),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(createServiceMock).not.toHaveBeenCalled();
  });

  it('propagates duplicate service slug conflicts', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    createServiceMock.mockRejectedValue(
      new HttpError(
        409,
        'CONFLICT',
        'A service with this name already exists in this organization',
      ),
    );

    const response = await asUser(request(app).post(servicesPath).send({ name: 'Checkout API' }));

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
  });

  it('allows admins to update service metadata without accepting protected fields', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    updateServiceMock.mockResolvedValue(service({ name: 'Billing API', slug: 'billing-api' }));

    const response = await asUser(
      request(app).patch(`${servicesPath}/${SERVICE_ID}`).send({ name: 'Billing API' }),
    );

    expect(response.status).toBe(200);
    expect(updateServiceMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID, {
      name: 'Billing API',
    });
  });

  it('rejects protected fields on service update', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));

    const response = await asUser(
      request(app).patch(`${servicesPath}/${SERVICE_ID}`).send({ slug: 'evil' }),
    );

    expect(response.status).toBe(400);
    expect(updateServiceMock).not.toHaveBeenCalled();
  });

  it('deactivates a service on delete for owner/admin', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));
    deactivateServiceMock.mockResolvedValue(service({ isActive: false }));

    const response = await asUser(request(app).delete(`${servicesPath}/${SERVICE_ID}`));

    expect(response.status).toBe(200);
    expect(response.body.service.isActive).toBe(false);
    expect(deactivateServiceMock).toHaveBeenCalledWith(ORG_ID, SERVICE_ID);
  });

  it('returns 404 when deleting a service from another organization', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    deactivateServiceMock.mockResolvedValue(null);

    const response = await asUser(request(app).delete(`${servicesPath}/${SERVICE_ID}`));

    expect(response.status).toBe(404);
  });

  it('does not leak unexpected database errors', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    createServiceMock.mockRejectedValue(new Error('database unavailable'));

    const response = await asUser(request(app).post(servicesPath).send({ name: 'Checkout API' }));

    expect(response.status).toBe(500);
    expect(response.body.error.message).toBe('Internal server error');
    expect(JSON.stringify(response.body)).not.toContain('database unavailable');
  });
});
