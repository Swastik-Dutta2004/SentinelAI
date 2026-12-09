import { fromNodeHeaders } from 'better-auth/node';
import type { Request, RequestHandler } from 'express';
import { auth } from '../config/auth.js';
import { toAuthContext, type AuthContext } from '../types/auth.js';

/**
 * Rejects the request with the application's standard error shape unless a
 * valid Better Auth session accompanies it. On success a minimal, typed
 * context is attached to `req.auth` for downstream handlers.
 *
 * Session lookup failures are forwarded to the centralized error handler so
 * they surface as a safe 500 instead of being mistaken for authentication.
 */
export const requireAuth: RequestHandler = async (req, res, next) => {
  try {
    const result = await auth.api.getSession({
      headers: fromNodeHeaders(req.headers),
    });

    if (!result) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required',
          statusCode: 401,
        },
      });
      return;
    }

    req.auth = toAuthContext(result);
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Returns the authenticated context. Call this only from handlers protected by
 * `requireAuth`; throwing here indicates a wiring mistake, not a client error.
 */
export const getAuthContext = (req: Request): AuthContext => {
  if (!req.auth) {
    throw new Error('Authenticated context is missing; requireAuth must run first');
  }

  return req.auth;
};
