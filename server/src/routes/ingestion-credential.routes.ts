import { Router } from 'express';
import { getAuthContext, requireAuth } from '../middleware/auth.middleware.js';
import {
  getOrganizationContext,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/organization.middleware.js';
import {
  createIngestionCredential,
  listIngestionCredentials,
  revokeIngestionCredential,
} from '../services/ingestion-credential.service.js';
import { HttpError } from '../utils/http-error.js';
import { parseRequest } from '../utils/validation.js';
import { serviceParamSchema } from '../validation/service.validation.js';
import { credentialParamSchema } from '../validation/telemetry.validation.js';

/**
 * Nested under /api/v1/organizations/:organizationId/services/:serviceId/credentials
 * (mergeParams required so parent ids are visible).
 */
export const ingestionCredentialRouter = Router({ mergeParams: true });

ingestionCredentialRouter.post(
  '/',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { user } = getAuthContext(req);
      const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
      const credential = await createIngestionCredential(organization.id, serviceId, user.id);

      // Raw secret is returned only here.
      res.status(201).json({ credential });
    } catch (error) {
      next(error);
    }
  },
);

ingestionCredentialRouter.get(
  '/',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
      const credentials = await listIngestionCredentials(organization.id, serviceId);

      res.status(200).json({ credentials });
    } catch (error) {
      next(error);
    }
  },
);

ingestionCredentialRouter.delete(
  '/:credentialId',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { serviceId, credentialId } = parseRequest(credentialParamSchema, req.params, 'params');
      const credential = await revokeIngestionCredential(organization.id, serviceId, credentialId);

      if (!credential) {
        throw new HttpError(404, 'NOT_FOUND', 'Ingestion credential not found');
      }

      res.status(200).json({ credential });
    } catch (error) {
      next(error);
    }
  },
);
