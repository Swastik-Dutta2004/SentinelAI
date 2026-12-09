import type { Session, User } from 'better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import type { RequestHandler } from 'express';
import { auth } from '../config/auth.js';

/**
 * Rejects the request with the application's standard error shape unless a
 * valid Better Auth session accompanies it. On success the session and user are
 * exposed through `res.locals` for downstream handlers.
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

    res.locals.session = result.session satisfies Session;
    res.locals.user = result.user satisfies User;
    next();
  } catch (error) {
    next(error);
  }
};
