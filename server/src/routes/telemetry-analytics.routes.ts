import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';
import {
  getOrganizationContext,
  requireOrganizationMembership,
} from '../middleware/organization.middleware.js';
import { HttpError } from '../utils/http-error.js';
import { parseRequest } from '../utils/validation.js';
import { serviceParamSchema } from '../validation/service.validation.js';
import {
  getDefaultAnalyticsInterval,
  getIntervalDurationMs,
  telemetryAnalyticsOverviewQuerySchema,
  telemetryAnalyticsTimeseriesQuerySchema,
} from '../validation/telemetry-analytics.validation.js';
import {
  getTelemetryAnalyticsOverview,
  getTelemetryAnalyticsTimeseries,
} from '../services/telemetry-analytics.service.js';

export const telemetryAnalyticsRouter = Router({ mergeParams: true });

const MAX_BUCKETS = 2000;

telemetryAnalyticsRouter.get(
  '/overview',
  requireAuth,
  requireOrganizationMembership,
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
      const { from, to } = parseRequest(telemetryAnalyticsOverviewQuerySchema, req.query, 'query');

      const overview = await getTelemetryAnalyticsOverview(organization.id, serviceId, {
        from,
        to,
      });
      res.status(200).json({ analytics: overview });
    } catch (error) {
      next(error);
    }
  },
);

telemetryAnalyticsRouter.get(
  '/timeseries',
  requireAuth,
  requireOrganizationMembership,
  async (req, res, next) => {
    try {
      const { organization } = getOrganizationContext(req);
      const { serviceId } = parseRequest(serviceParamSchema, req.params, 'params');
      const parsed = parseRequest(telemetryAnalyticsTimeseriesQuerySchema, req.query, 'query');
      const interval =
        parsed.interval ?? getDefaultAnalyticsInterval(parsed.to.getTime() - parsed.from.getTime());

      const rangeMs = parsed.to.getTime() - parsed.from.getTime();
      const bucketCount = Math.ceil(rangeMs / getIntervalDurationMs(interval));
      if (bucketCount > MAX_BUCKETS) {
        throw new HttpError(
          400,
          'VALIDATION_ERROR',
          'Invalid query.interval: selected interval produces too many buckets for the requested range',
        );
      }

      const timeseries = await getTelemetryAnalyticsTimeseries(organization.id, serviceId, {
        from: parsed.from,
        to: parsed.to,
        interval,
      });

      res.status(200).json({ analytics: timeseries });
    } catch (error) {
      next(error);
    }
  },
);
