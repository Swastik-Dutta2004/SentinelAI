import { Router } from 'express';
import { getAuthContext, requireAuth } from '../middleware/auth.middleware.js';
import {
  getOrganizationContext,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/organization.middleware.js';
import {
  createOrganizationWithOwner,
  deleteMembership,
  deleteOrganization,
  listMemberships,
  listOrganizationsForUser,
  updateMembershipRole,
  updateOrganization,
} from '../services/organization.service.js';
import { HttpError } from '../utils/http-error.js';
import { parseRequest } from '../utils/validation.js';
import {
  createOrganizationSchema,
  listQuerySchema,
  membershipParamSchema,
  updateMembershipRoleSchema,
  updateOrganizationSchema,
} from '../validation/organization.validation.js';
import { serviceRouter } from './service.routes.js';

export const organizationRouter = Router();

// Nested service routes. The service router uses `mergeParams` so the verified
// `:organizationId` is available to its authorization middleware.
organizationRouter.use('/:organizationId/services', serviceRouter);

/**
 * Create an organization and make the authenticated user its owner. The owner
 * ID and membership role are assigned by the server, never read from the body.
 */
organizationRouter.post('/', requireAuth, async (req, res, next) => {
  try {
    const { user } = getAuthContext(req);
    const { name } = parseRequest(createOrganizationSchema, req.body, 'body');
    const result = await createOrganizationWithOwner(user.id, name);

    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
});

/**
 * List only organizations where the authenticated user is a member.
 */
organizationRouter.get('/', requireAuth, async (req, res, next) => {
  try {
    const { user } = getAuthContext(req);
    const { limit, offset } = parseRequest(listQuerySchema, req.query, 'query');
    const organizations = await listOrganizationsForUser(user.id, { limit, offset });

    res.status(200).json({
      organizations: organizations.map(({ organization, membership }) => ({
        ...organization,
        role: membership.role,
        membershipId: membership.id,
      })),
    });
  } catch (error) {
    next(error);
  }
});

organizationRouter.get(
  '/:organizationId',
  requireAuth,
  requireOrganizationMembership,
  (req, res) => {
    const { organization, membership } = getOrganizationContext(req);

    res.status(200).json({
      organization,
      membership: { id: membership.id, role: membership.role },
    });
  },
);

organizationRouter.patch(
  '/:organizationId',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const input = parseRequest(updateOrganizationSchema, req.body, 'body');
      const updated = await updateOrganization(organization.id, input);

      if (!updated) {
        throw new HttpError(404, 'NOT_FOUND', 'Organization not found');
      }

      res.status(200).json({ organization: updated });
    } catch (error) {
      next(error);
    }
  },
);

organizationRouter.delete(
  '/:organizationId',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      await deleteOrganization(organization.id);

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },
);

organizationRouter.get(
  '/:organizationId/members',
  requireAuth,
  requireOrganizationMembership,
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { limit, offset } = parseRequest(listQuerySchema, req.query, 'query');
      const members = await listMemberships(organization.id, { limit, offset });

      res.status(200).json({ members });
    } catch (error) {
      next(error);
    }
  },
);

organizationRouter.patch(
  '/:organizationId/members/:membershipId',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { membershipId } = parseRequest(membershipParamSchema, req.params, 'params');
      const { role } = parseRequest(updateMembershipRoleSchema, req.body, 'body');
      const member = await updateMembershipRole(organization.id, membershipId, role);

      if (!member) {
        throw new HttpError(404, 'NOT_FOUND', 'Membership not found');
      }

      res.status(200).json({ member });
    } catch (error) {
      next(error);
    }
  },
);

organizationRouter.delete(
  '/:organizationId/members/:membershipId',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization, membership } = getOrganizationContext(req);
      const { membershipId } = parseRequest(membershipParamSchema, req.params, 'params');
      const removed = await deleteMembership(organization.id, membershipId, membership.role);

      if (!removed) {
        throw new HttpError(404, 'NOT_FOUND', 'Membership not found');
      }

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  },
);
