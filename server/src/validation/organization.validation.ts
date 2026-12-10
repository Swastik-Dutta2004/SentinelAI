import { z } from 'zod';

/**
 * Route identifiers are 24-character hexadecimal MongoDB ObjectIds. Parsing them
 * here keeps malformed IDs from reaching Mongoose as cast errors.
 */
export const objectIdSchema = z.string().regex(/^[a-f0-9]{24}$/i, 'Invalid identifier');

/**
 * Only reads `organizationId` from route params. Unknown params are stripped so
 * the same middleware works for nested service and membership routes.
 */
export const organizationIdParamSchema = z.object({
  organizationId: objectIdSchema,
});

export const membershipParamSchema = z.object({
  organizationId: objectIdSchema,
  membershipId: objectIdSchema,
});

const organizationNameSchema = z
  .string()
  .trim()
  .min(2, 'Name must be at least 2 characters')
  .max(100, 'Name must be at most 100 characters');

/**
 * Strict so that server-controlled fields (`slug`, owner IDs, timestamps, roles)
 * supplied by a client are rejected rather than silently ignored.
 */
export const createOrganizationSchema = z
  .object({
    name: organizationNameSchema,
  })
  .strict();

export const updateOrganizationSchema = z
  .object({
    name: organizationNameSchema.optional(),
  })
  .strict()
  .refine((data) => data.name !== undefined, {
    message: 'At least one field must be provided',
  });

export const listQuerySchema = z
  .object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).max(10000).default(0),
  })
  .strict();

/**
 * Ownership transfer is deliberately not exposed: this endpoint accepts only
 * non-owner roles.
 */
export const updateMembershipRoleSchema = z
  .object({
    role: z.enum(['admin', 'member'], { error: 'role must be admin or member' }),
  })
  .strict();
