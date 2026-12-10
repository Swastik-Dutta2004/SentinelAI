import { jest } from '@jest/globals';
import { Types } from 'mongoose';

const ORG_ID = 'a'.repeat(24);
const MEMBERSHIP_ID = 'b'.repeat(24);
const OTHER_OWNER_ID = 'c'.repeat(24);

const organizationFindOneAndUpdateMock = jest.fn();
const organizationDeleteOneMock = jest.fn();
const organizationDeleteManyMock = jest.fn();
const organizationUpdateOneMock = jest.fn();
const membershipFindOneMock = jest.fn();
const membershipFindMock = jest.fn();
const membershipFindOneAndUpdateMock = jest.fn();
const membershipCountDocumentsMock = jest.fn();
const membershipDeleteOneMock = jest.fn();
const membershipDeleteManyMock = jest.fn();
const serviceDeleteManyMock = jest.fn();
const startSessionMock = jest.fn();

const session = {
  withTransaction: jest.fn(async (callback: () => Promise<unknown>) => callback()),
  endSession: jest.fn().mockResolvedValue(undefined),
};

jest.unstable_mockModule('mongoose', () => ({
  default: {
    startSession: startSessionMock,
    isValidObjectId: (value: string) => /^[a-f0-9]{24}$/i.test(value),
    Types,
  },
}));

jest.unstable_mockModule('../src/models/organization.model.js', () => ({
  Organization: {
    findOneAndUpdate: organizationFindOneAndUpdateMock,
    deleteOne: organizationDeleteOneMock,
    deleteMany: organizationDeleteManyMock,
    updateOne: organizationUpdateOneMock,
    findById: jest.fn(),
    find: jest.fn(),
  },
}));

jest.unstable_mockModule('../src/models/organization-membership.model.js', () => ({
  OrganizationMembership: {
    findOne: membershipFindOneMock,
    find: membershipFindMock,
    findOneAndUpdate: membershipFindOneAndUpdateMock,
    countDocuments: membershipCountDocumentsMock,
    deleteOne: membershipDeleteOneMock,
    deleteMany: membershipDeleteManyMock,
  },
  MEMBERSHIP_ROLES: ['owner', 'admin', 'member'],
}));

jest.unstable_mockModule('../src/models/service.model.js', () => ({
  Service: {
    deleteMany: serviceDeleteManyMock,
  },
}));

const {
  deleteMembership,
  getMembershipForUser,
  listMemberships,
  updateMembershipRole,
  updateOrganization,
} = await import('../src/services/organization.service.js');

const lean = <T>(value: T) => ({ lean: jest.fn().mockResolvedValue(value) });

const findChain = <T>(value: T) => {
  const chain = {
    sort: jest.fn(),
    skip: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn().mockResolvedValue(value),
  };

  chain.sort.mockReturnValue(chain);
  chain.skip.mockReturnValue(chain);
  chain.limit.mockReturnValue(chain);

  return chain;
};

const isTransientTransactionError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  typeof (error as { hasErrorLabel?: unknown }).hasErrorLabel === 'function' &&
  (error as { hasErrorLabel: (label: string) => boolean }).hasErrorLabel(
    'TransientTransactionError',
  );

type Role = 'owner' | 'admin' | 'member';

const membershipRecord = (role: Role, overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(MEMBERSHIP_ID),
  organizationId: new Types.ObjectId(ORG_ID),
  userId: 'user-1',
  role,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  startSessionMock.mockResolvedValue(session);
  session.withTransaction.mockImplementation(async (callback: () => Promise<unknown>) =>
    callback(),
  );
  session.endSession.mockResolvedValue(undefined);
  organizationUpdateOneMock.mockResolvedValue({ acknowledged: true, modifiedCount: 1 });
  membershipCountDocumentsMock.mockResolvedValue(0);
});

describe('membership lookups', () => {
  it('scopes the membership lookup to both organization and authenticated user', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('member')));

    const result = await getMembershipForUser(ORG_ID, 'user-1');

    expect(membershipFindOneMock).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      userId: 'user-1',
    });
    expect(result).toMatchObject({ organizationId: ORG_ID, userId: 'user-1', role: 'member' });
  });

  it('lists memberships only for the authorized organization', async () => {
    const chain = findChain([membershipRecord('owner'), membershipRecord('member')]);
    membershipFindMock.mockReturnValue(chain);

    const result = await listMemberships(ORG_ID, { limit: 25, offset: 5 });

    expect(membershipFindMock).toHaveBeenCalledWith({ organizationId: ORG_ID });
    expect(chain.skip).toHaveBeenCalledWith(5);
    expect(chain.limit).toHaveBeenCalledWith(25);
    expect(result).toHaveLength(2);
  });
});

describe('role changes and last-owner protection', () => {
  it('rejects malformed membership IDs without querying', async () => {
    const result = await updateMembershipRole(ORG_ID, 'not-an-id', 'admin');

    expect(result).toBeNull();
    expect(membershipFindOneMock).not.toHaveBeenCalled();
    expect(startSessionMock).not.toHaveBeenCalled();
  });

  it('returns null when the membership is not in the organization', async () => {
    membershipFindOneMock.mockReturnValue(lean(null));

    const result = await updateMembershipRole(ORG_ID, MEMBERSHIP_ID, 'admin');

    expect(result).toBeNull();
    expect(membershipFindOneAndUpdateMock).not.toHaveBeenCalled();
  });

  it('prevents demoting the last owner', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('owner')));
    membershipCountDocumentsMock.mockResolvedValue(0);

    await expect(updateMembershipRole(ORG_ID, MEMBERSHIP_ID, 'admin')).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });

    expect(organizationUpdateOneMock).toHaveBeenCalledWith(
      { _id: ORG_ID },
      { $inc: { revision: 1 } },
      { session },
    );
    expect(membershipCountDocumentsMock).toHaveBeenCalledWith(
      {
        organizationId: ORG_ID,
        role: 'owner',
        _id: { $ne: new Types.ObjectId(MEMBERSHIP_ID) },
      },
      { session },
    );
    expect(membershipFindOneAndUpdateMock).not.toHaveBeenCalled();
  });

  it('allows demoting an owner while another owner remains', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('owner')));
    membershipCountDocumentsMock.mockResolvedValue(1);
    membershipFindOneAndUpdateMock.mockReturnValue(
      lean(membershipRecord('admin', { _id: new Types.ObjectId(MEMBERSHIP_ID) })),
    );

    const result = await updateMembershipRole(ORG_ID, MEMBERSHIP_ID, 'admin');

    expect(result?.role).toBe('admin');
    expect(membershipFindOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: MEMBERSHIP_ID, organizationId: ORG_ID, role: 'owner' },
      { $set: { role: 'admin' } },
      { new: true, runValidators: true, session },
    );
  });

  it('changes a non-owner role without checking for another owner', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('member')));
    membershipFindOneAndUpdateMock.mockReturnValue(lean(membershipRecord('admin')));

    const result = await updateMembershipRole(ORG_ID, MEMBERSHIP_ID, 'admin');

    expect(result?.role).toBe('admin');
    expect(membershipCountDocumentsMock).not.toHaveBeenCalled();
    expect(organizationUpdateOneMock).not.toHaveBeenCalled();
  });

  it('retries a competing owner demotion after a transaction write conflict and rejects it', async () => {
    const ownerA = MEMBERSHIP_ID;
    const ownerB = OTHER_OWNER_ID;
    const owners = new Set<string>([ownerA, ownerB]);

    let signalBConflict: (() => void) | undefined;
    const bConflictSeen = new Promise<void>((resolve) => {
      signalBConflict = resolve;
    });

    let resolveACommitted: (() => void) | undefined;
    const aCommitted = new Promise<void>((resolve) => {
      resolveACommitted = resolve;
    });

    const sessionA = {
      withTransaction: jest.fn(async (callback: () => Promise<unknown>) => {
        const result = await callback();
        resolveACommitted?.();
        return result;
      }),
      endSession: jest.fn().mockResolvedValue(undefined),
    };

    let bCallbackAttempts = 0;
    const sessionB = {
      withTransaction: jest.fn(async (callback: () => Promise<unknown>) => {
        const run = async () => {
          bCallbackAttempts += 1;
          return callback();
        };

        try {
          return await run();
        } catch (error) {
          // The MongoDB driver retries the callback when a write conflict is
          // surfaced with the TransientTransactionError label.
          if (isTransientTransactionError(error)) {
            await aCommitted;
            return run();
          }

          throw error;
        }
      }),
      endSession: jest.fn().mockResolvedValue(undefined),
    };

    startSessionMock.mockResolvedValueOnce(sessionA).mockResolvedValueOnce(sessionB);

    membershipFindOneMock.mockImplementation((filter: { _id: string }) =>
      lean(
        membershipRecord('owner', {
          _id: new Types.ObjectId(filter._id),
          role: owners.has(filter._id) ? 'owner' : 'admin',
        }),
      ),
    );

    let sessionBWriteAttempts = 0;
    organizationUpdateOneMock.mockImplementation(
      (
        _filter: unknown,
        _update: unknown,
        options: { session?: typeof sessionA | typeof sessionB } | undefined,
      ) => {
        if (options?.session === sessionA) {
          // Hold the first transaction's parent-document write until the
          // competing transaction has observed the conflict.
          return bConflictSeen.then(() => ({ acknowledged: true, modifiedCount: 1 }));
        }

        if (options?.session === sessionB && sessionBWriteAttempts === 0) {
          sessionBWriteAttempts += 1;
          signalBConflict?.();

          const conflict = new Error('WriteConflict') as Error & {
            code: number;
            hasErrorLabel: (label: string) => boolean;
          };
          conflict.code = 112;
          conflict.hasErrorLabel = (label) => label === 'TransientTransactionError';

          return Promise.reject(conflict);
        }

        return Promise.resolve({ acknowledged: true, modifiedCount: 1 });
      },
    );

    membershipCountDocumentsMock.mockImplementation((filter: { _id: { $ne: Types.ObjectId } }) => {
      const excluded = filter._id.$ne.toString();
      return Promise.resolve([...owners].filter((id) => id !== excluded).length);
    });
    membershipFindOneAndUpdateMock.mockImplementation((filter: { _id: string }) => {
      if (!owners.has(filter._id)) {
        return lean(null);
      }

      owners.delete(filter._id);
      return lean(membershipRecord('admin', { _id: new Types.ObjectId(filter._id) }));
    });

    const [first, second] = await Promise.allSettled([
      updateMembershipRole(ORG_ID, ownerA, 'admin'),
      updateMembershipRole(ORG_ID, ownerB, 'admin'),
    ]);

    expect(first).toMatchObject({
      status: 'fulfilled',
      value: { role: 'admin' },
    });
    expect(second).toMatchObject({
      status: 'rejected',
      reason: expect.objectContaining({ statusCode: 409, code: 'CONFLICT' }),
    });

    // Only the first demotion committed. The retried transaction observed that
    // committed state on a fresh callback and refused to demote the last owner.
    expect([...owners]).toEqual([ownerB]);
    expect(sessionA.withTransaction).toHaveBeenCalledTimes(1);
    // `withTransaction` is entered once; the callback is retried internally,
    // matching the driver's retry contract.
    expect(sessionB.withTransaction).toHaveBeenCalledTimes(1);
    expect(bCallbackAttempts).toBe(2);
    expect(sessionBWriteAttempts).toBe(1);
    expect(membershipFindOneMock).toHaveBeenCalledTimes(3);

    // This models MongoDB's documented write-conflict/retry contract. It does
    // not run against a real replica set and therefore does not prove actual
    // server-side concurrency safety; see the README limitations.
  });
});

describe('membership removal safeguards', () => {
  it('returns false when the membership is not in the organization', async () => {
    membershipFindOneMock.mockReturnValue(lean(null));

    await expect(deleteMembership(ORG_ID, MEMBERSHIP_ID, 'owner')).resolves.toBe(false);
    expect(membershipDeleteOneMock).not.toHaveBeenCalled();
  });

  it('never removes an owner through this endpoint', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('owner')));

    await expect(deleteMembership(ORG_ID, MEMBERSHIP_ID, 'owner')).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
    expect(membershipDeleteOneMock).not.toHaveBeenCalled();
  });

  it('prevents an admin from removing another admin', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('admin')));

    await expect(deleteMembership(ORG_ID, MEMBERSHIP_ID, 'admin')).rejects.toMatchObject({
      statusCode: 403,
      code: 'FORBIDDEN',
    });
    expect(membershipDeleteOneMock).not.toHaveBeenCalled();
  });

  it('allows an admin to remove a plain member', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('member')));
    membershipDeleteOneMock.mockResolvedValue({ deletedCount: 1 });

    await expect(deleteMembership(ORG_ID, MEMBERSHIP_ID, 'admin')).resolves.toBe(true);
    expect(membershipDeleteOneMock).toHaveBeenCalledWith({
      _id: MEMBERSHIP_ID,
      organizationId: ORG_ID,
    });
  });

  it('allows an owner to remove an admin', async () => {
    membershipFindOneMock.mockReturnValue(lean(membershipRecord('admin')));
    membershipDeleteOneMock.mockResolvedValue({ deletedCount: 1 });

    await expect(deleteMembership(ORG_ID, MEMBERSHIP_ID, 'owner')).resolves.toBe(true);
  });
});

describe('organization updates', () => {
  it('derives the slug on rename and scopes the update by organization ID', async () => {
    organizationFindOneAndUpdateMock.mockReturnValue(
      lean({
        _id: new Types.ObjectId(ORG_ID),
        name: 'Renamed Org',
        slug: 'renamed-org',
        createdAt: new Date('2026-01-01T00:00:00.000Z'),
        updatedAt: new Date('2026-01-02T00:00:00.000Z'),
      }),
    );

    const result = await updateOrganization(ORG_ID, { name: 'Renamed Org' });

    expect(result).toMatchObject({ id: ORG_ID, name: 'Renamed Org', slug: 'renamed-org' });
    expect(organizationFindOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: ORG_ID },
      { $set: { name: 'Renamed Org', slug: 'renamed-org' } },
      { new: true, runValidators: true },
    );
  });

  it('maps duplicate-key errors to a safe 409', async () => {
    organizationFindOneAndUpdateMock.mockReturnValue({
      lean: jest.fn().mockRejectedValue({ code: 11000 }),
    });

    await expect(updateOrganization(ORG_ID, { name: 'Taken' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });
});
