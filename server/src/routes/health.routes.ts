import { Router } from 'express';
import { env } from '../config/env.js';
import { getMongoStatus } from '../config/database.js';
import { getRedisStatus } from '../config/redis.js';

export const healthRouter = Router();

/**
 * GET /api/v1/health
 *
 * Returns 200 only when MongoDB and Redis are both reachable. No connection
 * strings, credentials, or internal error details are included in the response.
 */
healthRouter.get('/', (_req, res) => {
  const dependencies = {
    mongodb: getMongoStatus(),
    redis: getRedisStatus(),
  };

  const healthy = dependencies.mongodb === 'up' && dependencies.redis === 'up';

  res.status(healthy ? 200 : 503).json({
    status: healthy ? 'ok' : 'unhealthy',
    timestamp: new Date().toISOString(),
    environment: env.NODE_ENV,
    uptime: Number(process.uptime().toFixed(3)),
    dependencies,
  });
});
