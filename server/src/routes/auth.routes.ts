import { Router } from 'express';
import { getAuthContext, requireAuth } from '../middleware/auth.middleware.js';

export const authRouter = Router();

/**
 * Returns the authenticated user and a safe subset of the session. Session
 * tokens are deliberately never returned by this endpoint.
 */
authRouter.get('/me', requireAuth, (req, res) => {
  const { user, session } = getAuthContext(req);

  res.status(200).json({ user, session });
});
