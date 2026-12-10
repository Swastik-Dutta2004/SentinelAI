import mongoose, { type ClientSession } from 'mongoose';
import { Organization, type OrganizationRecord } from '../models/organization.model.js';
import {
  OrganizationMembership,
  type MembershipRole,
  type OrganizationMembershipRecord,
} from '../models/organization-membership.model.js';
import { Service } from '../models/service.model.js';
import type { MembershipView, OrganizationView } from '../types/organization.js';
import { HttpError } from '../utils/http-error.js';
import { isDuplicateKeyError, isTransactionUnsupportedError } from '../utils/mongo-error.js';
import { slugify } from '../utils/slug.js';

export interface ListOptions {
  limit: number;
  offset: number;
}

export interface OrganizationWithMembership {
  organization: OrganizationView;
  membership: MembershipView;
}

const toOrganizationView = (record: OrganizationRecord): OrganizationView => ({
  id: record._id.toString(),
  name: record.name,
  slug: record.slug,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const toMembershipView = (record: OrganizationMembershipRecord): MembershipView => ({
  id: record._id.toString(),
  organizationId: record.organizationId.toString(),
  userId: record.userId,
  role: record.role,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const duplicateOrganizationSlugError = (): HttpError =>
  new HttpError(409, 'CONFLICT', 'An organization with this name already exists');

/**
 * Runs an operation inside a MongoDB transaction when the deployment supports
 * one. MongoDB Atlas clusters are replica sets, so transactions are normally
 * available. On a standalone deployment the first command fails with an
 * "IllegalOperation" error; the operation is then retried without a session.
 *
 * Callers that need all-or-nothing behaviour must make the non-transactional
 * branch use a safe compensating cleanup, because atomicity is not guaranteed
 * on standalone deployments.
 */
const runWithOptionalTransaction = async <T>(
  operation: (session: ClientSession | undefined) => Promise<T>,
): Promise<T> => {
  const session = await mongoose.startSession();

  try {
    let result: T | undefined;

    await session.withTransaction(async () => {
      result = await operation(session);
    });

    return result as T;
  } catch (error) {
    if (isTransactionUnsupportedError(error)) {
      return operation(undefined);
    }

    throw error;
  } finally {
    await session.endSession();
  }
};

/**
 * Creates an organization and its owner membership. On a replica set both
 * writes are atomic. On a standalone deployment the service attempts a
 * compensating delete if the membership write fails, but that cleanup is
 * best-effort and not guaranteed.
 */
export const createOrganizationWithOwner = async (
  userId: string,
  name: string,
): Promise<OrganizationWithMembership> => {
  const slug = slugify(name);

  try {
    return await runWithOptionalTransaction(async (session) => {
      const organization = new Organization({ name, slug });
      await (session ? organization.save({ session }) : organization.save());

      const membership = new OrganizationMembership({
        organizationId: organization._id,
        userId,
        role: 'owner',
      });

      try {
        await (session ? membership.save({ session }) : membership.save());
      } catch (error) {
        if (!session) {
          // Compensating cleanup: without a transaction the organization was
          // already persisted, and it must not remain without an owner. The
          // cleanup is best-effort; if it fails the original membership error
          // is preserved as the cause and the cleanup failure is reported.
          let cleanupError: unknown;

          try {
            await Organization.deleteOne({ _id: organization._id });
          } catch (caughtCleanupError) {
            cleanupError = caughtCleanupError;
          }

          if (cleanupError) {
            const originalMessage =
              error instanceof Error ? error.message : 'Membership creation failed';
            const cleanupMessage =
              cleanupError instanceof Error ? cleanupError.message : 'Unknown cleanup error';
            throw new Error(
              `Organization creation failed and compensating cleanup also failed: ${originalMessage}; cleanup: ${cleanupMessage}`,
              { cause: error },
            );
          }
        }

        throw error;
      }

      return {
        organization: toOrganizationView(organization),
        membership: toMembershipView(membership),
      };
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateOrganizationSlugError();
    }

    throw error;
  }
};

/**
 * Returns only organizations where the authenticated user has a membership.
 */
export const listOrganizationsForUser = async (
  userId: string,
  options: ListOptions,
): Promise<OrganizationWithMembership[]> => {
  const memberships = await OrganizationMembership.find({ userId })
    .sort({ createdAt: -1, _id: -1 })
    .skip(options.offset)
    .limit(options.limit)
    .lean<OrganizationMembershipRecord[]>();

  if (memberships.length === 0) {
    return [];
  }

  const organizations = await Organization.find({
    _id: { $in: memberships.map((membership) => membership.organizationId) },
  }).lean<OrganizationRecord[]>();

  const organizationsById = new Map(
    organizations.map((organization) => [organization._id.toString(), organization]),
  );

  const result: OrganizationWithMembership[] = [];

  for (const membership of memberships) {
    const organization = organizationsById.get(membership.organizationId.toString());

    if (organization) {
      result.push({
        organization: toOrganizationView(organization),
        membership: toMembershipView(membership),
      });
    }
  }

  return result;
};

export const getOrganizationById = async (
  organizationId: string,
): Promise<OrganizationView | null> => {
  const organization = await Organization.findById(
    organizationId,
  ).lean<OrganizationRecord | null>();

  return organization ? toOrganizationView(organization) : null;
};

export const getMembershipForUser = async (
  organizationId: string,
  userId: string,
): Promise<MembershipView | null> => {
  const membership = await OrganizationMembership.findOne({
    organizationId,
    userId,
  }).lean<OrganizationMembershipRecord | null>();

  return membership ? toMembershipView(membership) : null;
};

export const updateOrganization = async (
  organizationId: string,
  input: { name?: string },
): Promise<OrganizationView | null> => {
  const updates: Record<string, unknown> = {};

  if (input.name !== undefined) {
    updates.name = input.name;
    updates.slug = slugify(input.name);
  }

  try {
    const organization = await Organization.findOneAndUpdate(
      { _id: organizationId },
      { $set: updates },
      { new: true, runValidators: true },
    ).lean<OrganizationRecord | null>();

    return organization ? toOrganizationView(organization) : null;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateOrganizationSlugError();
    }

    throw error;
  }
};

/**
 * Deletes an organization and its dependent memberships and services.
 *
 * With a transaction the three deletes are atomic. Without one, the organization
 * is deleted first so dependents are never left attached to an organization that
 * is still reachable; any orphaned dependents are inaccessible and can be
 * cleaned up by a later maintenance job.
 */
export const deleteOrganization = async (organizationId: string): Promise<void> => {
  await runWithOptionalTransaction(async (session) => {
    const options = session ? { session } : undefined;

    await Organization.deleteOne({ _id: organizationId }, options);
    await OrganizationMembership.deleteMany({ organizationId }, options);
    await Service.deleteMany({ organizationId }, options);
  });
};

export const listMemberships = async (
  organizationId: string,
  options: ListOptions,
): Promise<MembershipView[]> => {
  const memberships = await OrganizationMembership.find({ organizationId })
    .sort({ createdAt: 1, _id: 1 })
    .skip(options.offset)
    .limit(options.limit)
    .lean<OrganizationMembershipRecord[]>();

  return memberships.map(toMembershipView);
};

/**
 * Changes a membership role. Ownership cannot be granted through this endpoint;
 * ownership transfer is deliberately deferred. Demoting an owner is allowed only
 * while at least one other owner remains.
 *
 * Concurrency: when MongoDB transactions are supported, the owner check and the
 * membership update run in one transaction. Before checking for another owner we
 * atomically increment the organization's `revision` field, which is a write to
 * the parent document. Two concurrent owner-demotion transactions therefore write
 * the same organization document: MongoDB surfaces a write conflict labelled
 * `TransientTransactionError`, and the driver's `withTransaction` retries the
 * callback. The retry reads a fresh snapshot, observes the committed demotion,
 * and rejects the competing demotion instead of committing a second one.
 *
 * On a standalone deployment (no transactions) the increment is still atomic, but
 * the check and membership update are not a single transaction and are not retried
 * against committed state, so the same guarantee is not available there.
 */
export const updateMembershipRole = async (
  organizationId: string,
  membershipId: string,
  role: Exclude<MembershipRole, 'owner'>,
): Promise<MembershipView | null> => {
  if (!mongoose.isValidObjectId(membershipId)) {
    return null;
  }

  return runWithOptionalTransaction(async (session) => {
    const queryOptions = session ? { session } : undefined;

    const membership = await OrganizationMembership.findOne(
      { _id: membershipId, organizationId },
      null,
      queryOptions,
    ).lean<OrganizationMembershipRecord | null>();

    if (!membership) {
      return null;
    }

    if (membership.role !== 'owner') {
      const updated = await OrganizationMembership.findOneAndUpdate(
        { _id: membershipId, organizationId },
        { $set: { role } },
        { new: true, runValidators: true, ...(session ? { session } : {}) },
      ).lean<OrganizationMembershipRecord | null>();

      return updated ? toMembershipView(updated) : null;
    }

    // Explicit serialization write: concurrent owner-demotion transactions
    // contend on this organization document, forcing a write conflict and a
    // callback retry against committed state.
    await Organization.updateOne({ _id: organizationId }, { $inc: { revision: 1 } }, queryOptions);

    const otherOwnerCount = await OrganizationMembership.countDocuments(
      {
        organizationId,
        role: 'owner',
        _id: { $ne: new mongoose.Types.ObjectId(membershipId) },
      },
      queryOptions,
    );

    if (otherOwnerCount === 0) {
      throw new HttpError(409, 'CONFLICT', 'Cannot remove or demote the last organization owner');
    }

    const updated = await OrganizationMembership.findOneAndUpdate(
      { _id: membershipId, organizationId, role: 'owner' },
      { $set: { role } },
      { new: true, runValidators: true, ...(session ? { session } : {}) },
    ).lean<OrganizationMembershipRecord | null>();

    return updated ? toMembershipView(updated) : null;
  });
};

/**
 * Removes a membership. Owners cannot be removed through this endpoint, and an
 * admin may remove only plain members. Because owners are never removable here,
 * the last owner is always preserved.
 */
export const deleteMembership = async (
  organizationId: string,
  membershipId: string,
  requesterRole: MembershipRole,
): Promise<boolean> => {
  if (!mongoose.isValidObjectId(membershipId)) {
    return false;
  }

  const membership = await OrganizationMembership.findOne({
    _id: membershipId,
    organizationId,
  }).lean<OrganizationMembershipRecord | null>();

  if (!membership) {
    return false;
  }

  if (membership.role === 'owner') {
    throw new HttpError(409, 'CONFLICT', 'The organization owner cannot be removed');
  }

  if (requesterRole === 'admin' && membership.role !== 'member') {
    throw new HttpError(403, 'FORBIDDEN', 'Admins can only remove organization members');
  }

  await OrganizationMembership.deleteOne({ _id: membershipId, organizationId });

  return true;
};
