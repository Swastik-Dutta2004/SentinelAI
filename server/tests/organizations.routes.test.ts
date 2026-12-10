import { jest } from '@jest/globals';
import express from 'express';
import request from 'supertest';
import type { MembershipView, OrganizationView } from '../src/types/organization.js';
import type { MembershipRole } from '../src/models/organization-membership.model.js';

const ORG_ID = 'a'.repeat(24);
const MEMBERSHIP_ID = 'b'.repeat(24);

const getSessionMock = jest.fn<(input: { headers: Headers }) => Promise<unknown>>();
const createOrganizationWithOwnerMock = jest.fn();
const listOrganizationsForUserMock = jest.fn();
const getOrganizationByIdMock = jest.fn();
const getMembershipForUserMock = jest.fn();
const updateOrganizationMock = jest.fn();
const deleteOrganizationMock = jest.fn();
const listMembershipsMock = jest.fn();
const updateMembershipRoleMock = jest.fn();
const deleteMembershipMock = jest.fn();

jest.unstable_mockModule('../src/config/auth.js', () => ({
  auth: { api: { getSession: getSessionMock } },
  closeAuthDatabase: jest.fn(),
}));

jest.unstable_mockModule('../src/services/organization.service.js', () => ({
  createOrganizationWithOwner: createOrganizationWithOwnerMock,
  listOrganizationsForUser: listOrganizationsForUserMock,
  getOrganizationById: getOrganizationByIdMock,
  getMembershipForUser: getMembershipForUserMock,
  updateOrganization: updateOrganizationMock,
  deleteOrganization: deleteOrganizationMock,
  listMemberships: listMembershipsMock,
  updateMembershipRole: updateMembershipRoleMock,
  deleteMembership: deleteMembershipMock,
}));

jest.unstable_mockModule('../src/services/service.service.js', () => ({
  createService: jest.fn(),
  listServices: jest.fn(),
  getService: jest.fn(),
  updateService: jest.fn(),
  deactivateService: jest.fn(),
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

const organization = (overrides: Partial<OrganizationView> = {}): OrganizationView => ({
  id: ORG_ID,
  name: 'Acme',
  slug: 'acme',
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

const membership = (
  role: MembershipRole = 'member',
  overrides: Partial<MembershipView> = {},
): MembershipView => ({
  id: MEMBERSHIP_ID,
  organizationId: ORG_ID,
  userId: 'user-1',
  role,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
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

describe('authentication and validation', () => {
  it('rejects unauthenticated organization access with 401', async () => {
    const response = await request(app).post('/api/v1/organizations').send({ name: 'Acme' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
  });

  it('rejects a malformed organization ID with 400 before querying', async () => {
    const response = await asUser(request(app).get('/api/v1/organizations/not-an-object-id'));

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(getOrganizationByIdMock).not.toHaveBeenCalled();
  });

  it('rejects invalid list query parameters with 400', async () => {
    const response = await asUser(request(app).get('/api/v1/organizations?limit=1000'));

    expect(response.status).toBe(400);
    expect(listOrganizationsForUserMock).not.toHaveBeenCalled();
  });
});

describe('organization creation and listing', () => {
  it('creates an organization and assigns the authenticated user as owner', async () => {
    createOrganizationWithOwnerMock.mockResolvedValue({
      organization: organization(),
      membership: membership('owner'),
    });

    const response = await asUser(
      request(app).post('/api/v1/organizations').send({ name: 'Acme' }),
    );

    expect(response.status).toBe(201);
    expect(response.body.organization).toMatchObject({ id: ORG_ID, name: 'Acme', slug: 'acme' });
    expect(response.body.membership.role).toBe('owner');
    expect(createOrganizationWithOwnerMock).toHaveBeenCalledWith('user-1', 'Acme');
  });

  it('cannot mass-assign owner IDs, roles, slugs, or timestamps on create', async () => {
    const response = await asUser(
      request(app).post('/api/v1/organizations').send({
        name: 'Acme',
        ownerId: 'attacker',
        role: 'owner',
        slug: 'evil-slug',
        createdAt: '2020-01-01T00:00:00.000Z',
      }),
    );

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(createOrganizationWithOwnerMock).not.toHaveBeenCalled();
  });

  it('lists only the authenticated user organizations', async () => {
    listOrganizationsForUserMock.mockResolvedValue([
      { organization: organization(), membership: membership('member') },
    ]);

    const response = await asUser(
      request(app).get('/api/v1/organizations?limit=10&offset=0'),
      'user-1',
    );

    expect(response.status).toBe(200);
    expect(response.body.organizations).toHaveLength(1);
    expect(response.body.organizations[0]).toMatchObject({ id: ORG_ID, role: 'member' });
    expect(listOrganizationsForUserMock).toHaveBeenCalledWith('user-1', {
      limit: 10,
      offset: 0,
    });
  });

  it('does not leak database errors from list failures', async () => {
    listOrganizationsForUserMock.mockRejectedValue(new Error('database unavailable'));

    const response = await asUser(request(app).get('/api/v1/organizations'));

    expect(response.status).toBe(500);
    expect(response.body.error).toEqual({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error',
      statusCode: 500,
    });
    expect(JSON.stringify(response.body)).not.toContain('database unavailable');
  });
});

describe('organization detail and non-member access', () => {
  it('returns organization details to a member', async () => {
    const response = await asUser(request(app).get(`/api/v1/organizations/${ORG_ID}`));

    expect(response.status).toBe(200);
    expect(response.body.organization.id).toBe(ORG_ID);
    expect(response.body.membership.role).toBe('member');
  });

  it('returns 404 for a missing organization', async () => {
    getOrganizationByIdMock.mockResolvedValue(null);

    const response = await asUser(request(app).get(`/api/v1/organizations/${ORG_ID}`));

    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe('NOT_FOUND');
  });

  it('returns 403 for a non-member without leaking organization data', async () => {
    getMembershipForUserMock.mockResolvedValue(null);

    const response = await asUser(request(app).get(`/api/v1/organizations/${ORG_ID}`), 'outsider');

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe('FORBIDDEN');
    expect(response.body.organization).toBeUndefined();
  });
});

describe('organization update and deletion permissions', () => {
  it('forbids members from updating the organization', async () => {
    const response = await asUser(
      request(app).patch(`/api/v1/organizations/${ORG_ID}`).send({ name: 'Renamed' }),
    );

    expect(response.status).toBe(403);
    expect(updateOrganizationMock).not.toHaveBeenCalled();
  });

  it('allows admins to update the organization', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    updateOrganizationMock.mockResolvedValue(organization({ name: 'Renamed', slug: 'renamed' }));

    const response = await asUser(
      request(app).patch(`/api/v1/organizations/${ORG_ID}`).send({ name: 'Renamed' }),
    );

    expect(response.status).toBe(200);
    expect(response.body.organization.name).toBe('Renamed');
    expect(updateOrganizationMock).toHaveBeenCalledWith(ORG_ID, { name: 'Renamed' });
  });

  it('cannot mass-assign protected fields on update', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));

    const response = await asUser(
      request(app)
        .patch(`/api/v1/organizations/${ORG_ID}`)
        .send({ name: 'Renamed', slug: 'evil', ownerId: 'attacker' }),
    );

    expect(response.status).toBe(400);
    expect(updateOrganizationMock).not.toHaveBeenCalled();
  });

  it('forbids admins from deleting the organization but allows the owner', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));

    const adminResponse = await asUser(request(app).delete(`/api/v1/organizations/${ORG_ID}`));

    expect(adminResponse.status).toBe(403);
    expect(deleteOrganizationMock).not.toHaveBeenCalled();

    getMembershipForUserMock.mockResolvedValue(membership('owner'));

    const ownerResponse = await asUser(request(app).delete(`/api/v1/organizations/${ORG_ID}`));

    expect(ownerResponse.status).toBe(204);
    expect(deleteOrganizationMock).toHaveBeenCalledWith(ORG_ID);
  });
});

describe('membership endpoints', () => {
  it('lists members for any organization member', async () => {
    listMembershipsMock.mockResolvedValue([
      membership('owner'),
      membership('member', { id: 'c'.repeat(24), userId: 'user-2' }),
    ]);

    const response = await asUser(request(app).get(`/api/v1/organizations/${ORG_ID}/members`));

    expect(response.status).toBe(200);
    expect(response.body.members).toHaveLength(2);
    expect(listMembershipsMock).toHaveBeenCalledWith(ORG_ID, { limit: 50, offset: 0 });
  });

  it('forbids admins from changing roles', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));

    const response = await asUser(
      request(app)
        .patch(`/api/v1/organizations/${ORG_ID}/members/${MEMBERSHIP_ID}`)
        .send({ role: 'admin' }),
    );

    expect(response.status).toBe(403);
    expect(updateMembershipRoleMock).not.toHaveBeenCalled();
  });

  it('allows an owner to change a non-owner role', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));
    updateMembershipRoleMock.mockResolvedValue(membership('admin'));

    const response = await asUser(
      request(app)
        .patch(`/api/v1/organizations/${ORG_ID}/members/${MEMBERSHIP_ID}`)
        .send({ role: 'admin' }),
    );

    expect(response.status).toBe(200);
    expect(response.body.member.role).toBe('admin');
    expect(updateMembershipRoleMock).toHaveBeenCalledWith(ORG_ID, MEMBERSHIP_ID, 'admin');
  });

  it('does not allow ownership to be granted through the role endpoint', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));

    const response = await asUser(
      request(app)
        .patch(`/api/v1/organizations/${ORG_ID}/members/${MEMBERSHIP_ID}`)
        .send({ role: 'owner' }),
    );

    expect(response.status).toBe(400);
    expect(updateMembershipRoleMock).not.toHaveBeenCalled();
  });

  it('propagates last-owner protection', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));
    updateMembershipRoleMock.mockRejectedValue(
      new HttpError(409, 'CONFLICT', 'Cannot remove or demote the last organization owner'),
    );

    const response = await asUser(
      request(app)
        .patch(`/api/v1/organizations/${ORG_ID}/members/${MEMBERSHIP_ID}`)
        .send({ role: 'member' }),
    );

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
  });

  it('rejects a malformed membership ID', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));

    const response = await asUser(
      request(app)
        .patch(`/api/v1/organizations/${ORG_ID}/members/not-an-object-id`)
        .send({ role: 'admin' }),
    );

    expect(response.status).toBe(400);
    expect(updateMembershipRoleMock).not.toHaveBeenCalled();
  });

  it('allows admins to remove plain members and passes the requester role', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('admin'));
    deleteMembershipMock.mockResolvedValue(true);

    const response = await asUser(
      request(app).delete(`/api/v1/organizations/${ORG_ID}/members/${MEMBERSHIP_ID}`),
    );

    expect(response.status).toBe(204);
    expect(deleteMembershipMock).toHaveBeenCalledWith(ORG_ID, MEMBERSHIP_ID, 'admin');
  });

  it('propagates owner-removal protection', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));
    deleteMembershipMock.mockRejectedValue(
      new HttpError(409, 'CONFLICT', 'The organization owner cannot be removed'),
    );

    const response = await asUser(
      request(app).delete(`/api/v1/organizations/${ORG_ID}/members/${MEMBERSHIP_ID}`),
    );

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe('CONFLICT');
  });

  it('returns 404 when the membership does not belong to the organization', async () => {
    getMembershipForUserMock.mockResolvedValue(membership('owner'));
    deleteMembershipMock.mockResolvedValue(false);

    const response = await asUser(
      request(app).delete(`/api/v1/organizations/${ORG_ID}/members/${MEMBERSHIP_ID}`),
    );

    expect(response.status).toBe(404);
  });
});
