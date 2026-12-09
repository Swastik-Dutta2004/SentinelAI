import { Redis } from 'ioredis';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

const MAX_RECONNECT_ATTEMPTS = 5;
const BASE_RECONNECT_DELAY_MS = 500;
const MAX_RECONNECT_DELAY_MS = 5_000;

let client: Redis | null = null;
let listenersRegistered = false;

/**
 * Lazily creates the shared Redis client. Creating the client does not open a
 * connection because `lazyConnect` is enabled; `connectRedis` does that.
 *
 * `maxRetriesPerRequest: null` is required for BullMQ compatibility. No queues
 * or workers are created in this structure.
 */
export const getRedisClient = (): Redis => {
  if (client) {
    return client;
  }

  client = new Redis(env.REDIS_URL, {
    lazyConnect: true,
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    connectTimeout: 10_000,
    retryStrategy: (attempt) => {
      if (attempt > MAX_RECONNECT_ATTEMPTS) {
        logger.error('Redis reconnection attempts exhausted', { attempts: MAX_RECONNECT_ATTEMPTS });
        return null;
      }

      return Math.min(attempt * BASE_RECONNECT_DELAY_MS, MAX_RECONNECT_DELAY_MS);
    },
  });

  if (!listenersRegistered) {
    listenersRegistered = true;

    client.on('error', (error: Error) => {
      logger.warn('Redis connection error', { error });
    });

    client.on('ready', () => {
      logger.info('Redis connection ready');
    });

    client.on('end', () => {
      logger.warn('Redis connection closed');
    });
  }

  return client;
};

/**
 * Establishes the initial Redis connection. Throws if the server cannot be
 * reached, allowing startup to fail fast instead of retrying endlessly.
 */
export const connectRedis = async (): Promise<void> => {
  const redis = getRedisClient();

  if (redis.status === 'ready') {
    logger.debug('Redis is already connected');
    return;
  }

  await redis.connect();
  logger.info('Redis connected');
};

/**
 * Reports Redis readiness without exposing the connection URL.
 */
export const getRedisStatus = (): 'up' | 'down' => (client?.status === 'ready' ? 'up' : 'down');

/**
 * Closes the Redis connection during graceful shutdown.
 */
export const disconnectRedis = async (): Promise<void> => {
  if (!client) {
    return;
  }

  const redis = client;
  client = null;

  if (redis.status === 'end') {
    return;
  }

  if (redis.status === 'ready' || redis.status === 'connect') {
    try {
      await redis.quit();
      logger.info('Redis connection closed');
      return;
    } catch (error) {
      logger.warn('Redis quit failed; forcing disconnect', { error });
    }
  }

  redis.disconnect();
};
