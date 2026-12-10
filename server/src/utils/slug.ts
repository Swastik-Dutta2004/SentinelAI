import { HttpError } from './http-error.js';

const MAX_SLUG_LENGTH = 80;

/**
 * Produces a normalized, URL-safe slug from a display name. Slugs are always
 * derived on the server; clients cannot submit them directly.
 */
export const slugify = (value: string): string => {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '');

  if (slug.length === 0) {
    throw new HttpError(400, 'VALIDATION_ERROR', 'Name must contain at least one letter or number');
  }

  return slug;
};
