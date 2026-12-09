import { env } from '../config/env.js';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

type LogMeta = Record<string, unknown>;

const LEVEL_PRIORITY: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
};

const MINIMUM_LEVEL: LogLevel =
  env.NODE_ENV === 'production' ? 'info' : env.NODE_ENV === 'test' ? 'error' : 'debug';

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|secret|token|api[_-]?key|authorization|cookie|credential/i;
const CONNECTION_URL_PATTERN = /\b(?:mongodb(?:\+srv)?|rediss?):\/\/\S+/gi;

const sanitizeString = (value: string): string =>
  value.replace(CONNECTION_URL_PATTERN, '[REDACTED_URL]');

const sanitize = (value: unknown, depth = 0): unknown => {
  if (depth > 5) {
    return '[TRUNCATED]';
  }

  if (typeof value === 'string') {
    return sanitizeString(value);
  }

  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeString(value.message),
      ...(value.stack ? { stack: sanitizeString(value.stack) } : {}),
    };
  }

  if (Array.isArray(value)) {
    return value.map((item) => sanitize(item, depth + 1));
  }

  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as LogMeta).map(([key, entryValue]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key) ? '[REDACTED]' : sanitize(entryValue, depth + 1),
      ]),
    );
  }

  return value;
};

const write = (level: LogLevel, message: string, meta?: LogMeta): void => {
  if (LEVEL_PRIORITY[level] < LEVEL_PRIORITY[MINIMUM_LEVEL]) {
    return;
  }

  const timestamp = new Date().toISOString();
  const safeMessage = sanitizeString(message);
  const safeMeta = meta ? sanitize(meta) : undefined;

  const line =
    env.NODE_ENV === 'production'
      ? JSON.stringify({
          timestamp,
          level,
          message: safeMessage,
          ...(safeMeta ? { meta: safeMeta } : {}),
        })
      : `[${timestamp}] ${level.toUpperCase().padEnd(5)} ${safeMessage}${
          safeMeta ? ` ${JSON.stringify(safeMeta)}` : ''
        }`;

  const stream = level === 'error' ? process.stderr : process.stdout;
  stream.write(`${line}\n`);
};

/**
 * Minimal centralized logger.
 *
 * - Human-readable output in development, single-line JSON in production.
 * - Suppresses informational output during tests.
 * - Redacts connection URLs and sensitive object keys defensively.
 */
export const logger = {
  debug: (message: string, meta?: LogMeta): void => write('debug', message, meta),
  info: (message: string, meta?: LogMeta): void => write('info', message, meta),
  warn: (message: string, meta?: LogMeta): void => write('warn', message, meta),
  error: (message: string, meta?: LogMeta): void => write('error', message, meta),
};
