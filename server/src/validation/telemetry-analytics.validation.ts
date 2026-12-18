import { z } from 'zod';

export const TELEMETRY_ANALYTICS_MAX_RANGE_MS = 30 * 24 * 60 * 60 * 1000;
export const TELEMETRY_ANALYTICS_MAX_RANGE_DAYS = 30;

export const TELEMETRY_ANALYTICS_INTERVALS = ['5m', '1h', '1d'] as const;
export type TelemetryAnalyticsInterval = (typeof TELEMETRY_ANALYTICS_INTERVALS)[number];

const ISO_TZ_OFFSET_RE = /(?:Z|[+-](?:0\d|1\d|2[0-3]):[0-5]\d)$/i;

const isoDateTimeWithTimezoneSchema = z
  .string()
  .trim()
  .min(1, 'Timestamp is required')
  .refine((value) => ISO_TZ_OFFSET_RE.test(value), {
    message: 'Must be an ISO-8601 date-time with timezone (Z or ±HH:MM)',
  })
  .refine((value) => !Number.isNaN(Date.parse(value)), {
    message: 'Must be a valid ISO-8601 date-time',
  })
  .transform((value) => new Date(value));

const rangeFieldsSchema = z
  .object({
    from: isoDateTimeWithTimezoneSchema,
    to: isoDateTimeWithTimezoneSchema,
  })
  .strict();

const validateRange = (value: { from: unknown; to: unknown }, ctx: z.RefinementCtx): void => {
  if (!(value.from instanceof Date) || !(value.to instanceof Date)) {
    return;
  }
  if (Number.isNaN(value.from.getTime()) || Number.isNaN(value.to.getTime())) {
    return;
  }

  if (value.from.getTime() >= value.to.getTime()) {
    ctx.addIssue({
      code: 'custom',
      path: ['from'],
      message: '`from` must be earlier than `to`',
    });
  }

  const rangeMs = value.to.getTime() - value.from.getTime();
  if (rangeMs > TELEMETRY_ANALYTICS_MAX_RANGE_MS) {
    ctx.addIssue({
      code: 'custom',
      path: ['to'],
      message: `Time range must not exceed ${TELEMETRY_ANALYTICS_MAX_RANGE_DAYS} days`,
    });
  }
};

export const telemetryAnalyticsOverviewQuerySchema = rangeFieldsSchema.superRefine(validateRange);

export const telemetryAnalyticsTimeseriesQuerySchema = z
  .object({
    from: isoDateTimeWithTimezoneSchema,
    to: isoDateTimeWithTimezoneSchema,
    interval: z.enum(TELEMETRY_ANALYTICS_INTERVALS).optional(),
  })
  .strict()
  .superRefine(validateRange);

export type TelemetryAnalyticsOverviewQuery = z.infer<typeof telemetryAnalyticsOverviewQuerySchema>;
export type TelemetryAnalyticsTimeseriesQuery = z.infer<
  typeof telemetryAnalyticsTimeseriesQuerySchema
>;

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

export const getIntervalDurationMs = (interval: TelemetryAnalyticsInterval): number => {
  switch (interval) {
    case '5m':
      return 5 * MINUTE_MS;
    case '1h':
      return HOUR_MS;
    case '1d':
      return DAY_MS;
  }
};

export const getDefaultAnalyticsInterval = (rangeMs: number): TelemetryAnalyticsInterval => {
  if (rangeMs <= 6 * HOUR_MS) {
    return '5m';
  }
  if (rangeMs <= 7 * DAY_MS) {
    return '1h';
  }
  return '1d';
};
