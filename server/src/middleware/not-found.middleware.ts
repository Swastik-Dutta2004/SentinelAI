import type { RequestHandler } from 'express';

/**
 * Not-found handler. Registered after all routes so every unknown path returns
 * the same JSON error shape as the centralized error handler.
 */
export const notFoundHandler: RequestHandler = (req, res) => {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.path} not found`,
      statusCode: 404,
    },
  });
};
