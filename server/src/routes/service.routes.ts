import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  getOrganizationContext,
  requireOrganizationMembership,
  requireOrganizationRole,
} from '../middleware/organization.middleware.js';
import {
  createService,
  deactivateService,
  getService,
  listServices,
  updateService,
} from '../services/service.service.js';
import { HttpError } from '../utils/http-error.js';
import { parseRequest } from '../utils/validation.js';
import { listQuerySchema } from '../validation/organization.validation.js';
import {
  createServiceSchema,
  serviceParamSchema,
  updateServiceSchema,
} from '../validation/service.validation.js';
import { ingestionCredentialRouter } from './ingestion-credential.routes.js';
import { telemetryAnalyticsRouter } from './telemetry-analytics.routes.js';
import { telemetryReadRouter } from './telemetry.routes.js';

/**
 * Nested under `/api/v1/organizations/:organizationId/services`. `mergeParams`
 * exposes the parent `:organizationId`, which is verified by the membership
 * middleware before any handler runs.
 */
export const serviceRouter = Router({ mergeParams: true });

serviceRouter.use('/:serviceId/credentials', ingestionCredentialRouter);
serviceRouter.use('/:serviceId/telemetry', telemetryReadRouter);
serviceRouter.use('/:serviceId/analytics', telemetryAnalyticsRouter);

serviceRouter.post(
  '/',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const input = parseRequest(createServiceSchema, req.body, 'body');
      const service = await createService(organization.id, input);

      res.status(201).json({ service });
    } catch (error) {
      next(error);
    }
  },
);

serviceRouter.get('/', requireAuth, requireOrganizationMembership, async (req, res, next) => {
  try {
    const { organization } = getOrganizationContext(req);
    const { limit, offset } = parseRequest(listQuerySchema, req.query, 'query');
    const services = await listServices(organization.id, { limit, offset });

    res.status(200).json({ services });
  } catch (error) {
    next(error);
  }
});

serviceRouter.get(
  '/:serviceId',
  requireAuth,
  requireOrganizationMembership,
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
      const service = await getService(organization.id, serviceId);

      if (!service) {
        throw new HttpError(404, 'NOT_FOUND', 'Service not found');
      }

      res.status(200).json({ service });
    } catch (error) {
      next(error);
    }
  },
);

serviceRouter.patch(
  '/:serviceId',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
      const input = parseRequest(updateServiceSchema, req.body, 'body');
      const service = await updateService(organization.id, serviceId, input);

      if (!service) {
        throw new HttpError(404, 'NOT_FOUND', 'Service not found');
      }

      res.status(200).json({ service });
    } catch (error) {
      next(error);
    }
  },
);

serviceRouter.delete(
  '/:serviceId',
  requireAuth,
  requireOrganizationMembership,
  requireOrganizationRole('owner', 'admin'),
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
      const service = await deactivateService(organization.id, serviceId);

      if (!service) {
        throw new HttpError(404, 'NOT_FOUND', 'Service not found');
      }

      res.status(200).json({ service });
    } catch (error) {
      next(error);
    }
  },
);
