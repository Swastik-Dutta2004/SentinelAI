import type { Session, User } from 'better-auth';
import { Router } from 'express';
import { requireAuth } from '../middleware/auth.middleware.js';

export const authRouter = Router();

/**
 * Returns the authenticated user and a safe subset of the session. Session
 * tokens are deliberately never returned by this endpoint.
 */
authRouter.get('/me', requireAuth, (_req, res) => {
  const user = res.locals.user as User;
  const session = res.locals.session as Session;

  res.status(200).json({
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      image: user.image ?? null,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    },
    session: {
      id: session.id,
      expiresAt: session.expiresAt,
    },
  });
});
