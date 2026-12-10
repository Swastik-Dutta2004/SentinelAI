import type { MembershipRole } from '../models/organization-membership.model.js';

/**
 * Public organization fields. Internal Mongoose documents are never returned
 * directly, so server-controlled fields that are not listed here cannot leak.
 */
export interface OrganizationView {
  id: string;
  name: string;
  slug: string;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Public membership fields. Only the Better Auth user ID is exposed; profile
 * data stays in Better Auth's own user collection and is not duplicated here.
 */
export interface MembershipView {
  id: string;
  organizationId: string;
  userId: string;
  role: MembershipRole;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Public service fields. Internal Mongoose documents are never returned.
 */
export interface ServiceView {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  description: string | null;
  environment: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Verified organization context attached by `requireOrganizationMembership`.
 * Both values come from database reads scoped to the authenticated user.
 */
export interface OrganizationContext {
  organization: OrganizationView;
  membership: MembershipView;
}
