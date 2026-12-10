import type { ZodType } from 'zod';
import { HttpError } from './http-error.js';

/**
 * Parses untrusted request input with a Zod schema. On failure it throws a safe
 * 400 error that names the offending field, without echoing raw input values.
 */
export const parseRequest = <T>(schema: ZodType<T>, value: unknown, label: string): T => {
  const result = schema.safeParse(value);

  if (result.success) {
    return result.data;
  }

  const issue = result.error.issues[0];
  const path =
    issue && issue.path.length > 0
      ? `${label}.${issue.path.map((segment) => String(segment)).join('.')}`
      : label;
  const message = issue?.message ?? 'Invalid value';

  throw new HttpError(400, 'VALIDATION_ERROR', `Invalid ${path}: ${message}`);
};
