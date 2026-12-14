import cors, { type CorsOptions } from 'cors';
import express, { type Express, type RequestHandler } from 'express';
import { toNodeHandler } from 'better-auth/node';
import { auth } from './config/auth.js';
import { env } from './config/env.js';
import { errorHandler } from './middleware/error.middleware.js';
import { notFoundHandler } from './middleware/not-found.middleware.js';
import { authRouter } from './routes/auth.routes.js';
import { healthRouter } from './routes/health.routes.js';
import { organizationRouter } from './routes/organization.routes.js';
import { ingestionRouter } from './routes/telemetry.routes.js';
import { logger } from './utils/logger.js';

const requestLogger: RequestHandler = (req, res, next) => {
  const startedAt = process.hrtime.bigint();
  // Captured before routing because routers temporarily rewrite `req.url`.
  const path = req.originalUrl.split('?')[0] ?? req.path;

  res.on('finish', () => {
    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;

    // Only method, path (without query string), status, and duration are logged.
    logger.info(`${req.method} ${path} ${res.statusCode} ${durationMs.toFixed(1)}ms`);
  });

  next();
};

/**
 * Builds the Express application. This module never starts the HTTP server and
 * never opens MongoDB or Redis connections, which keeps it importable by tests.
 */
export const app: Express = express();

app.disable('x-powered-by');

// Only the configured frontend origin may read credentialed responses.
// Requests without an Origin header (curl, server-to-server) are allowed;
// browsers always send Origin for cross-origin requests.
const corsOptions: CorsOptions = {
  origin: (origin, callback) => {
    if (!origin || origin === env.FRONTEND_URL) {
      callback(null, true);
      return;
    }

    callback(null, false);
  },
  credentials: true,
};

app.use(cors(corsOptions));
app.use(requestLogger);

/**
 * Proxies (for example a tunnel in front of ngrok) can append to
 * `X-Forwarded-Proto`, producing values like `https, https`. Better Auth's Node
 * adapter uses that header verbatim to build the request URL, so an unnormalized
 * value yields `https, https://...` and crashes URL parsing. Keep only the first
 * scheme, or drop the header when it is not a valid scheme.
 */
const normalizeForwardedProto: RequestHandler = (req, _res, next) => {
  const raw = req.headers['x-forwarded-proto'];
  const value = Array.isArray(raw) ? raw[0] : raw;

  if (value) {
    const first = value.split(',')[0]?.trim().toLowerCase();

    if (first === 'http' || first === 'https') {
      req.headers['x-forwarded-proto'] = first;
    } else {
      delete req.headers['x-forwarded-proto'];
    }
  }

  next();
};

// Better Auth must be mounted before JSON body parsing; its handler reads the
// raw request stream. Express 5 uses named wildcard syntax.
app.use(normalizeForwardedProto);
app.all('/api/auth/*splat', toNodeHandler(auth));

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

app.use('/api/v1/health', healthRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/organizations', organizationRouter);
app.use('/api/ingest', ingestionRouter);

app.use(notFoundHandler);
app.use(errorHandler);
