import mongoose from 'mongoose';
import { env } from './env.js';
import { logger } from '../utils/logger.js';

let connectionListenersRegistered = false;
let hasBeenConnected = false;

const registerConnectionListeners = (): void => {
  if (connectionListenersRegistered) {
    return;
  }

  connectionListenersRegistered = true;

  mongoose.connection.on('disconnected', () => {
    if (hasBeenConnected) {
      logger.warn('MongoDB connection lost');
    }
  });

  mongoose.connection.on('reconnected', () => {
    logger.info('MongoDB connection re-established');
  });

  mongoose.connection.on('error', (error: Error) => {
    logger.error('MongoDB connection error', { error });
  });
};

/**
 * Opens the initial Mongoose connection. Safe to call only once during startup;
 * repeated or concurrent calls are ignored while a connection already exists
 * or is being established.
 */
export const connectDatabase = async (): Promise<void> => {
  registerConnectionListeners();

  const { readyState } = mongoose.connection;

  if (readyState === 1) {
    logger.debug('MongoDB is already connected');
    return;
  }

  if (readyState === 2) {
    logger.debug('MongoDB connection is already in progress');
    return;
  }

  await mongoose.connect(env.MONGODB_URI, {
    dbName: env.MONGODB_DB_NAME,
    serverSelectionTimeoutMS: 10_000,
    socketTimeoutMS: 45_000,
    maxPoolSize: 10,
    minPoolSize: 0,
  });

  hasBeenConnected = true;

  // Only non-sensitive connection metadata is logged; the URI is never printed.
  logger.info('MongoDB connected', {
    database: mongoose.connection.name,
  });
};

/**
 * Reports the current MongoDB connection state without exposing connection details.
 */
export const getMongoStatus = (): 'up' | 'down' =>
  mongoose.connection.readyState === 1 ? 'up' : 'down';

/**
 * Closes the Mongoose connection during graceful shutdown.
 */
export const disconnectDatabase = async (): Promise<void> => {
  if (mongoose.connection.readyState === 0) {
    return;
  }

  await mongoose.disconnect();
  logger.info('MongoDB connection closed');
};
