import type { Request, RequestHandler } from 'express';
import type { MembershipRole } from '../models/organization-membership.model.js';
import { getMembershipForUser, getOrganizationById } from '../services/organization.service.js';
import type { OrganizationContext } from '../types/organization.js';
import { HttpError } from '../utils/http-error.js';
import { parseRequest } from '../utils/validation.js';
import { organizationIdParamSchema } from '../validation/organization.validation.js';
import { getAuthContext } from './auth.middleware.js';

/**
 * Resolves the organization from the validated `:organizationId` route param and
 * verifies membership for the authenticated user against the database. The
 * client never supplies a user ID for this check.
 *
 * Must run after `requireAuth`.
 */
export const requireOrganizationMembership: RequestHandler = async (req, _res, next) => {
  try {
    const { organizationId } = parseRequest(organizationIdParamSchema, req.params, 'params');
    const { user } = getAuthContext(req);

    const organization = await getOrganizationById(organizationId);

    if (!organization) {
      throw new HttpError(404, 'NOT_FOUND', 'Organization not found');
    }

    const membership = await getMembershipForUser(organizationId, user.id);

    if (!membership) {
      throw new HttpError(403, 'FORBIDDEN', 'You do not have access to this organization');
    }

    req.organization = { organization, membership };
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Enforces a server-side role check against the membership loaded by
 * `requireOrganizationMembership`. Roles are never accepted from the client.
 */
export const requireOrganizationRole = (...allowedRoles: MembershipRole[]): RequestHandler => {
  return (req, _res, next) => {
    const { membership } = getOrganizationContext(req);

    if (!allowedRoles.includes(membership.role)) {
      next(new HttpError(403, 'FORBIDDEN', 'Insufficient permissions for this organization'));
      return;
    }

    next();
  };
};

/**
 * Returns the verified organization context. Call this only from handlers after
 * `requireOrganizationMembership`; throwing here indicates a wiring mistake.
 */
export const getOrganizationContext = (req: Request): OrganizationContext => {
  if (!req.organization) {
    throw new Error(
      'Organization context is missing; requireOrganizationMembership must run first',
    );
  }

  return req.organization;
};
