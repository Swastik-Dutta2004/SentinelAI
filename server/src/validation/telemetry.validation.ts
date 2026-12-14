import { z } from 'zod';
import { objectIdSchema } from './organization.validation.js';
import { LOG_LEVELS, type TelemetryAttributeValue } from '../models/telemetry-event.model.js';

export const TELEMETRY_MAX_BATCH_SIZE = 100;
export const TELEMETRY_MAX_ATTRIBUTES = 20;
export const TELEMETRY_MAX_ATTRIBUTE_KEY_LENGTH = 64;
export const TELEMETRY_MAX_ATTRIBUTE_STRING_LENGTH = 512;
/** Maximum allowed clock skew into the future (5 minutes). */
export const TELEMETRY_MAX_FUTURE_SKEW_MS = 5 * 60 * 1000;
/** Events older than this are rejected (30 days). */
export const TELEMETRY_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const telemetryServiceParamSchema = z.object({
  serviceId: objectIdSchema,
});

export const credentialParamSchema = z.object({
  organizationId: objectIdSchema,
  serviceId: objectIdSchema,
  credentialId: objectIdSchema,
});

const attributeValueSchema = z.union([
  z.string().max(TELEMETRY_MAX_ATTRIBUTE_STRING_LENGTH, 'Attribute string value is too long'),
  z.number().finite('Attribute number must be finite'),
  z.boolean(),
]) satisfies z.ZodType<TelemetryAttributeValue>;

const attributesSchema = z
  .record(z.string().trim().min(1).max(TELEMETRY_MAX_ATTRIBUTE_KEY_LENGTH), attributeValueSchema)
  .refine((value) => Object.keys(value).length <= TELEMETRY_MAX_ATTRIBUTES, {
    message: `At most ${TELEMETRY_MAX_ATTRIBUTES} attributes are allowed`,
  });

const timestampSchema = z
  .string()
  .datetime({ offset: true, message: 'timestamp must be an ISO 8601 date-time with timezone' })
  .superRefine((value, ctx) => {
    const time = Date.parse(value);
    if (Number.isNaN(time)) {
      ctx.addIssue({ code: 'custom', message: 'timestamp must be a valid date-time' });
      return;
    }

    const now = Date.now();
    if (time > now + TELEMETRY_MAX_FUTURE_SKEW_MS) {
      ctx.addIssue({ code: 'custom', message: 'timestamp is too far in the future' });
    }

    if (time < now - TELEMETRY_MAX_AGE_MS) {
      ctx.addIssue({ code: 'custom', message: 'timestamp is too old' });
    }
  });

const eventIdSchema = z
  .string()
  .trim()
  .min(1, 'eventId is required')
  .max(128, 'eventId must be at most 128 characters')
  .regex(/^[A-Za-z0-9._:-]+$/, 'eventId contains unsupported characters');

const baseEventSchema = z.object({
  eventId: eventIdSchema,
  timestamp: timestampSchema,
  attributes: attributesSchema.optional(),
});

const logEventSchema = baseEventSchema
  .extend({
    type: z.literal('log'),
    name: z.string().trim().min(1).max(128).optional(),
    message: z.string().trim().min(1).max(4000).optional(),
    level: z.enum(LOG_LEVELS).optional(),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.message && !value.name) {
      ctx.addIssue({
        code: 'custom',
        message: 'Log events must include a message or a name',
        path: ['message'],
      });
    }
  });

const metricEventSchema = baseEventSchema
  .extend({
    type: z.literal('metric'),
    name: z.string().trim().min(1).max(128),
    value: z.number().finite('Metric value must be a finite number'),
    unit: z.string().trim().min(1).max(32).optional(),
  })
  .strict();

export const telemetryEventSchema = z.discriminatedUnion('type', [
  logEventSchema,
  metricEventSchema,
]);

export const ingestTelemetrySchema = z
  .object({
    events: z
      .array(telemetryEventSchema)
      .min(1, 'At least one event is required')
      .max(TELEMETRY_MAX_BATCH_SIZE, `At most ${TELEMETRY_MAX_BATCH_SIZE} events are allowed`),
  })
  .strict();

export type IngestTelemetryInput = z.infer<typeof ingestTelemetrySchema>;
export type TelemetryEventInput = z.infer<typeof telemetryEventSchema>;
