import type { Request, RequestHandler } from 'express';
import { INGESTION_CREDENTIAL_HEADER } from '../utils/ingestion-credential.js';
import { authenticateIngestionCredential } from '../services/ingestion-credential.service.js';

export interface IngestionAuthContext {
  credentialId: string;
  organizationId: string;
  serviceId: string;
}

/**
 * Authenticates a service ingestion request using a dedicated credential header.
 * Never reads credentials from query params or the URL.
 */
export const requireIngestionCredential: RequestHandler = async (req, _res, next) => {
  try {
    const headerValue = req.headers[INGESTION_CREDENTIAL_HEADER];
    const rawKey = Array.isArray(headerValue) ? headerValue[0] : headerValue;

    const context = await authenticateIngestionCredential(rawKey);
    (req as Request & { ingestion?: IngestionAuthContext }).ingestion = context;
    next();
  } catch (error) {
    next(error);
  }
};

export const getIngestionContext = (req: Request): IngestionAuthContext => {
  const context = (req as Request & { ingestion?: IngestionAuthContext }).ingestion;
  if (!context) {
    throw new Error('Ingestion context is missing; requireIngestionCredential must run first');
  }

  return context;
};
