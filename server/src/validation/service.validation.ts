import { z } from 'zod';
import { objectIdSchema } from './organization.validation.js';

export const serviceParamSchema = z.object({
  organizationId: objectIdSchema,
  serviceId: objectIdSchema,
});

const serviceNameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(100, 'Name must be at most 100 characters');

const serviceDescriptionSchema = z
  .string()
  .trim()
  .max(1000, 'Description must be at most 1000 characters');

const serviceEnvironmentSchema = z
  .string()
  .trim()
  .min(1, 'Environment must not be empty')
  .max(50, 'Environment must be at most 50 characters');

/**
 * Strict schemas reject server-controlled fields such as `organizationId`,
 * `slug`, timestamps, and IDs supplied in the request body.
 */
export const createServiceSchema = z
  .object({
    name: serviceNameSchema,
    description: serviceDescriptionSchema.optional(),
    environment: serviceEnvironmentSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export const updateServiceSchema = z
  .object({
    name: serviceNameSchema.optional(),
    description: serviceDescriptionSchema.nullable().optional(),
    environment: serviceEnvironmentSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one field must be provided',
  });
