import { betterAuth } from 'better-auth';
import type { BetterAuthOptions } from 'better-auth';
import { memoryAdapter } from 'better-auth/adapters/memory';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { MongoClient } from 'mongodb';
import { env } from './env.js';

// Creating a MongoClient does not open a connection. The adapter connects
// lazily on the first authentication database operation. Tests use the
// in-memory adapter so the suite never depends on a running MongoDB instance.
const mongoClient =
  env.NODE_ENV === 'test'
    ? null
    : new MongoClient(env.MONGODB_URI, { appName: 'sentinelai-backend' });

const database: BetterAuthOptions['database'] =
  mongoClient === null
    ? memoryAdapter({ user: [], session: [], account: [], verification: [] })
    : mongodbAdapter(mongoClient.db(env.MONGODB_DB_NAME), { client: mongoClient });

/**
 * Core Better Auth configuration.
 *
 * Email + password authentication is enabled and sessions are persisted in
 * MongoDB using Better Auth's official MongoDB adapter. No hosted Better Auth
 * Infrastructure plugins (dash/sentinel) are used.
 */
export const auth = betterAuth({
  baseURL: env.BETTER_AUTH_URL,
  secret: env.BETTER_AUTH_SECRET,
  database,
  emailAndPassword: {
    enabled: true,
  },
  trustedOrigins: [env.FRONTEND_URL],
});

/**
 * Closes the dedicated Better Auth MongoDB client during graceful shutdown.
 */
export const closeAuthDatabase = async (): Promise<void> => {
  await mongoClient?.close();
};
