import dotenv from 'dotenv';
import { z } from 'zod';

// Tests provide their own environment variables and must never read a local .env file.
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ quiet: true });
}

const requiredString = (name: string): z.ZodString =>
  z.string({ error: `${name} is required` }).min(1, `${name} is required`);

const mongoUriSchema = requiredString('MONGODB_URI').refine(
  (value) => /^mongodb(\+srv)?:\/\/.+/.test(value),
  'MONGODB_URI must start with mongodb:// or mongodb+srv://',
);

const redisUrlSchema = requiredString('REDIS_URL').refine(
  (value) => /^rediss?:\/\/.+/.test(value),
  'REDIS_URL must start with redis:// or rediss://',
);

const optionalString = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().optional(),
);

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    MONGODB_URI: mongoUriSchema,
    MONGODB_DB_NAME: z
      .string()
      .regex(
        /^[A-Za-z0-9_-]+$/,
        'MONGODB_DB_NAME may only contain letters, numbers, underscores, and hyphens',
      )
      .default('sentinelai'),
    REDIS_URL: redisUrlSchema,
    BETTER_AUTH_URL: z.url('BETTER_AUTH_URL must be a valid URL'),
    BETTER_AUTH_SECRET: requiredString('BETTER_AUTH_SECRET').min(
      32,
      'BETTER_AUTH_SECRET must be at least 32 characters long',
    ),
    // Optional: only used by the Better Auth Infrastructure dashboard plugin.
    BETTER_AUTH_API_KEY: optionalString,
    // Optional: only future AI features need this, so startup must not require a real key.
    OPENAI_API_KEY: optionalString,
    FRONTEND_URL: z.url('FRONTEND_URL must be a valid URL'),
  })
  .superRefine((data, ctx) => {
    if (data.NODE_ENV !== 'production') {
      return;
    }

    const rejectLocalOrInsecureUrl = (key: 'BETTER_AUTH_URL' | 'FRONTEND_URL', value: string) => {
      const url = new URL(value);

      if (url.protocol !== 'https:') {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} must use https in production`,
        });
      }

      if (['localhost', '127.0.0.1', '::1'].includes(url.hostname)) {
        ctx.addIssue({
          code: 'custom',
          path: [key],
          message: `${key} must not point to localhost in production`,
        });
      }
    };

    rejectLocalOrInsecureUrl('BETTER_AUTH_URL', data.BETTER_AUTH_URL);
    rejectLocalOrInsecureUrl('FRONTEND_URL', data.FRONTEND_URL);

    if (/replace|change[-_ ]?me|example|your[-_ ]/i.test(data.BETTER_AUTH_SECRET)) {
      ctx.addIssue({
        code: 'custom',
        path: ['BETTER_AUTH_SECRET'],
        message: 'BETTER_AUTH_SECRET must not use a placeholder value in production',
      });
    }
  });

export type Env = z.infer<typeof envSchema>;

const formatIssues = (error: z.ZodError): string =>
  error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
      return `  - ${path}: ${issue.message}`;
    })
    .join('\n');

const loadEnv = (): Env => {
  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    // Only variable names and reasons are printed; values are never logged.
    throw new Error(
      `Invalid environment configuration. Fix the following values and restart:\n${formatIssues(
        result.error,
      )}`,
    );
  }

  return result.data;
};

/**
 * Validated, typed environment configuration.
 *
 * Validation runs when this module is first imported, so the process fails fast
 * with a readable error before any network connection is attempted.
 */
export const env: Env = loadEnv();
