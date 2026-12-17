import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  getOrganizationContext,
  requireOrganizationMembership,
} from '../middleware/organization.middleware.js';
import {
  getIngestionContext,
  requireIngestionCredential,
} from '../middleware/ingestion-auth.middleware.js';
import { enqueueTelemetryBatch } from '../services/telemetry-ingestion-queue.service.js';
import { listTelemetryEvents } from '../services/telemetry-ingestion.service.js';
import { HttpError } from '../utils/http-error.js';
import { parseRequest } from '../utils/validation.js';
import { listQuerySchema } from '../validation/organization.validation.js';
import {
  ingestTelemetrySchema,
  telemetryServiceParamSchema,
} from '../validation/telemetry.validation.js';
import { serviceParamSchema } from '../validation/service.validation.js';

export const ingestionRouter = Router();

/**
 * Credential-authenticated ingestion endpoint. The credential (not the route
 * alone) determines the owning organization/service; the :serviceId in the path
 * must match the credential to prevent cross-service misuse.
 *
 * Structure 05: the batch is validated and enqueued for asynchronous persistence.
 * HTTP 202 means accepted into the queue, not that MongoDB persistence finished.
 */
ingestionRouter.post(
  '/v1/services/:serviceId/events',
  requireIngestionCredential,
  async (req, res, next) => {
    try {
      const { serviceId } = parseRequest(
        telemetryServiceParamSchema.pick({ serviceId: true }),
        req.params,
        'params',
      );
      const context = getIngestionContext(req);

      if (serviceId.toLowerCase() !== context.serviceId) {
        // Do not reveal which service the credential belongs to.
        throw new HttpError(403, 'FORBIDDEN', 'Ingestion credential is not valid for this service');
      }

      const body = parseRequest(ingestTelemetrySchema, req.body, 'body');
      const result = await enqueueTelemetryBatch(
        context.organizationId,
        context.serviceId,
        body.events,
      );

      res.status(202).json({
        status: 'accepted',
        ...result,
      });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Authenticated member read endpoint (nested under organizations in app wiring).
 */
export const telemetryReadRouter = Router({ mergeParams: true });

telemetryReadRouter.get('/', requireAuth, requireOrganizationMembership, async (req, res, next) => {
  try {
    const { organization } = getOrganizationContext(req);
    const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
    const { limit, offset } = parseRequest(listQuerySchema, req.query, 'query');

    const events = await listTelemetryEvents(organization.id, serviceId, { limit, offset });

    res.status(200).json({ events });
  } catch (error) {
    next(error);
  }
});
