import type { Session, User } from 'better-auth';

/**
 * Safe, public user fields that application handlers may rely on. The Better
 * Auth user record contains no password material, and this type deliberately
 * excludes any future sensitive fields.
 */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
  emailVerified: boolean;
  image: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Minimal session identity. The raw session token is intentionally excluded so
 * it can never be attached to a request context or serialized to a client.
 */
export interface AuthSession {
  id: string;
  expiresAt: Date;
}

export interface AuthContext {
  user: AuthUser;
  session: AuthSession;
}

/**
 * Maps a Better Auth session result to the application's minimal context.
 */
export const toAuthContext = (result: { user: User; session: Session }): AuthContext => ({
  user: {
    id: result.user.id,
    name: result.user.name,
    email: result.user.email,
    emailVerified: result.user.emailVerified,
    image: result.user.image ?? null,
    createdAt: result.user.createdAt,
    updatedAt: result.user.updatedAt,
  },
  session: {
    id: result.session.id,
    expiresAt: result.session.expiresAt,
  },
});
