import { jest } from '@jest/globals';
import { Types } from 'mongoose';

const ORG_ID = 'a'.repeat(24);
const MEMBERSHIP_ID = 'b'.repeat(24);

const organizationSaveMock = jest.fn();
const membershipSaveMock = jest.fn();
const organizationDeleteOneMock = jest.fn();
const startSessionMock = jest.fn();

/**
 * Minimal stand-in for a Mongoose document. `createOrganizationWithOwner` reads
 * `_id`, `createdAt`, and `updatedAt` from the saved document plus its own fields.
 */
const buildDocument = (id: string, doc: Record<string, unknown>) => ({
  _id: new Types.ObjectId(id),
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...doc,
});

const OrganizationMock = jest.fn().mockImplementation(function (
  this: Record<string, unknown>,
  doc: Record<string, unknown>,
) {
  Object.assign(this, buildDocument(ORG_ID, { name: doc.name, slug: doc.slug }));
  this.save = organizationSaveMock;
});

Object.assign(OrganizationMock, {
  deleteOne: organizationDeleteOneMock,
});

const OrganizationMembershipMock = jest.fn().mockImplementation(function (
  this: Record<string, unknown>,
  doc: Record<string, unknown>,
) {
  Object.assign(this, buildDocument(MEMBERSHIP_ID, doc));
  this.save = membershipSaveMock;
});

jest.unstable_mockModule('mongoose', () => ({
  default: {
    startSession: startSessionMock,
    isValidObjectId: (value: string) => /^[a-f0-9]{24}$/i.test(value),
  },
}));

jest.unstable_mockModule('../src/models/organization.model.js', () => ({
  Organization: OrganizationMock,
}));

jest.unstable_mockModule('../src/models/organization-membership.model.js', () => ({
  OrganizationMembership: OrganizationMembershipMock,
}));

jest.unstable_mockModule('../src/models/service.model.js', () => ({
  Service: {},
}));

const { createOrganizationWithOwner } = await import('../src/services/organization.service.js');

const createSession = (withTransaction: (callback: () => Promise<void>) => Promise<void>) => ({
  withTransaction: jest.fn(withTransaction),
  endSession: jest.fn().mockResolvedValue(undefined),
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('atomic organization creation with owner membership', () => {
  it('creates the organization and an owner membership in one transaction', async () => {
    const session = createSession(async (callback) => {
      await callback();
    });
    startSessionMock.mockResolvedValue(session);
    organizationSaveMock.mockResolvedValue(undefined);
    membershipSaveMock.mockResolvedValue(undefined);

    const result = await createOrganizationWithOwner('user-1', 'Acme Observability');

    expect(result.organization).toMatchObject({
      id: ORG_ID,
      name: 'Acme Observability',
      slug: 'acme-observability',
    });
    expect(result.membership).toMatchObject({
      organizationId: ORG_ID,
      userId: 'user-1',
      role: 'owner',
    });
    expect(organizationSaveMock).toHaveBeenCalledWith({ session });
    expect(membershipSaveMock).toHaveBeenCalledWith({ session });
    expect(session.endSession).toHaveBeenCalled();
  });

  it('maps a duplicate organization slug to a safe 409 and does not add a membership', async () => {
    const session = createSession(async (callback) => {
      await callback();
    });
    startSessionMock.mockResolvedValue(session);
    organizationSaveMock.mockRejectedValue({ code: 11000 });

    await expect(createOrganizationWithOwner('user-1', 'Acme')).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
    expect(membershipSaveMock).not.toHaveBeenCalled();
    expect(organizationDeleteOneMock).not.toHaveBeenCalled();
  });

  it('rolls back without compensating deletes when the transaction fails', async () => {
    const session = createSession(async (callback) => {
      await callback();
    });
    startSessionMock.mockResolvedValue(session);
    organizationSaveMock.mockResolvedValue(undefined);
    membershipSaveMock.mockRejectedValue(new Error('membership write failed'));

    await expect(createOrganizationWithOwner('user-1', 'Acme')).rejects.toThrow(
      'membership write failed',
    );
    // The transaction handles rollback; deleting the organization again would be
    // wrong because MongoDB has already undone the insert.
    expect(organizationDeleteOneMock).not.toHaveBeenCalled();
    expect(session.endSession).toHaveBeenCalled();
  });

  it('uses a compensating delete when transactions are unsupported', async () => {
    const unsupported = {
      code: 20,
      message: 'Transaction numbers are only allowed on a replica set member or mongos',
    };
    const session = createSession(() => Promise.reject(unsupported));
    startSessionMock.mockResolvedValue(session);
    organizationSaveMock.mockResolvedValue(undefined);
    membershipSaveMock.mockRejectedValue(new Error('membership write failed'));
    organizationDeleteOneMock.mockResolvedValue({ deletedCount: 1 });

    await expect(createOrganizationWithOwner('user-1', 'Acme')).rejects.toThrow(
      'membership write failed',
    );
    expect(organizationSaveMock).toHaveBeenCalledWith();
    expect(membershipSaveMock).toHaveBeenCalledWith();
    expect(organizationDeleteOneMock).toHaveBeenCalledWith({ _id: new Types.ObjectId(ORG_ID) });
    expect(session.endSession).toHaveBeenCalled();
  });

  it('preserves the original error and reports cleanup failure when compensation fails', async () => {
    const unsupported = {
      code: 20,
      message: 'Transaction numbers are only allowed on a replica set member or mongos',
    };
    const session = createSession(() => Promise.reject(unsupported));
    startSessionMock.mockResolvedValue(session);
    organizationSaveMock.mockResolvedValue(undefined);

    const originalError = new Error('membership write failed');
    const cleanupError = new Error('cleanup delete failed');
    membershipSaveMock.mockRejectedValue(originalError);
    organizationDeleteOneMock.mockRejectedValue(cleanupError);

    let thrown: unknown;
    try {
      await createOrganizationWithOwner('user-1', 'Acme');
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(Error);
    expect((thrown as Error).message).toContain('Organization creation failed');
    expect((thrown as Error).message).toContain('membership write failed');
    expect((thrown as Error).message).toContain('cleanup delete failed');
    expect((thrown as Error).cause).toBe(originalError);
    expect((thrown as Error).message).not.toBe(cleanupError.message);
  });

  it('succeeds on the standalone fallback path when both writes succeed', async () => {
    const unsupported = {
      code: 20,
      message: 'Transaction numbers are only allowed on a replica set member or mongos',
    };
    const session = createSession(() => Promise.reject(unsupported));
    startSessionMock.mockResolvedValue(session);
    organizationSaveMock.mockResolvedValue(undefined);
    membershipSaveMock.mockResolvedValue(undefined);

    const result = await createOrganizationWithOwner('user-1', 'Acme');

    expect(result.membership.role).toBe('owner');
    expect(organizationDeleteOneMock).not.toHaveBeenCalled();
  });
});
