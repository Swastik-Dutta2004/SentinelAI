import mongoose from 'mongoose';
import {
  IngestionCredential,
  type IngestionCredentialRecord,
} from '../models/ingestion-credential.model.js';
import { Service } from '../models/service.model.js';
import type {
  CreatedIngestionCredentialView,
  IngestionCredentialView,
} from '../types/telemetry.js';
import { HttpError } from '../utils/http-error.js';
import {
  generateIngestionCredential,
  hashIngestionCredential,
  isPlausibleIngestionCredential,
  MAX_CREDENTIAL_LENGTH,
  verifyIngestionCredentialHash,
} from '../utils/ingestion-credential.js';
import { isDuplicateKeyError } from '../utils/mongo-error.js';

const toCredentialView = (record: IngestionCredentialRecord): IngestionCredentialView => ({
  id: record._id.toString(),
  organizationId: record.organizationId.toString(),
  serviceId: record.serviceId.toString(),
  keyPrefix: record.keyPrefix,
  createdByUserId: record.createdByUserId,
  createdAt: record.createdAt,
  revokedAt: record.revokedAt,
});

const assertServiceBelongsToOrganization = async (
  organizationId: string,
  serviceId: string,
): Promise<void> => {
  if (!mongoose.isValidObjectId(serviceId)) {
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }

  const service = await Service.findOne({ _id: serviceId, organizationId })
    .select({ _id: 1 })
    .lean();

  if (!service) {
    throw new HttpError(404, 'NOT_FOUND', 'Service not found');
  }
};

export const createIngestionCredential = async (
  organizationId: string,
  serviceId: string,
  createdByUserId: string,
): Promise<CreatedIngestionCredentialView> => {
  await assertServiceBelongsToOrganization(organizationId, serviceId);

  // Extremely unlikely collision; retry once on duplicate hash.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const generated = generateIngestionCredential();

    try {
      const credential = new IngestionCredential({
        organizationId,
        serviceId,
        keyPrefix: generated.keyPrefix,
        keyHash: generated.keyHash,
        createdByUserId,
        revokedAt: null,
      });

      await credential.save();

      return {
        ...toCredentialView(credential),
        secret: generated.rawKey,
      };
    } catch (error) {
      if (isDuplicateKeyError(error) && attempt === 0) {
        continue;
      }

      throw error;
    }
  }

  throw new Error('Failed to generate a unique ingestion credential');
};

export const listIngestionCredentials = async (
  organizationId: string,
  serviceId: string,
): Promise<IngestionCredentialView[]> => {
  await assertServiceBelongsToOrganization(organizationId, serviceId);

  const credentials = await IngestionCredential.find({ organizationId, serviceId })
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .lean<IngestionCredentialRecord[]>();

  return credentials.map(toCredentialView);
};

export const revokeIngestionCredential = async (
  organizationId: string,
  serviceId: string,
  credentialId: string,
): Promise<IngestionCredentialView | null> => {
  if (!mongoose.isValidObjectId(credentialId)) {
    return null;
  }

  await assertServiceBelongsToOrganization(organizationId, serviceId);

  const credential = await IngestionCredential.findOneAndUpdate(
    { _id: credentialId, organizationId, serviceId, revokedAt: null },
    { $set: { revokedAt: new Date() } },
    { new: true },
  ).lean<IngestionCredentialRecord | null>();

  if (credential) {
    return toCredentialView(credential);
  }

  // Distinguish "already revoked" (idempotent, return current state) from not found.
  const existing = await IngestionCredential.findOne({
    _id: credentialId,
    organizationId,
    serviceId,
  }).lean<IngestionCredentialRecord | null>();

  return existing ? toCredentialView(existing) : null;
};

export interface VerifiedIngestionCredential {
  credentialId: string;
  organizationId: string;
  serviceId: string;
}

/**
 * Verifies a raw ingestion key. Returns the credential's service/org scope when
 * valid and active. Throws safe HttpErrors for invalid/missing/revoked keys.
 */
export const authenticateIngestionCredential = async (
  rawKey: string | undefined,
): Promise<VerifiedIngestionCredential> => {
  if (!rawKey || rawKey.trim().length === 0) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Ingestion credential is required');
  }

  const normalized = rawKey.trim();

  if (normalized.length > MAX_CREDENTIAL_LENGTH || !isPlausibleIngestionCredential(normalized)) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Invalid ingestion credential');
  }

  const keyHash = hashIngestionCredential(normalized);
  const credential = await IngestionCredential.findOne({ keyHash })
    .select({ _id: 1, organizationId: 1, serviceId: 1, keyHash: 1, revokedAt: 1 })
    .lean<Pick<
      IngestionCredentialRecord,
      '_id' | 'organizationId' | 'serviceId' | 'keyHash' | 'revokedAt'
    > | null>();

  // Constant-time compare even though lookup was by hash, as defense in depth.
  if (!credential || !verifyIngestionCredentialHash(normalized, credential.keyHash)) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Invalid ingestion credential');
  }

  if (credential.revokedAt) {
    throw new HttpError(401, 'UNAUTHORIZED', 'Ingestion credential has been revoked');
  }

  return {
    credentialId: credential._id.toString(),
    organizationId: credential.organizationId.toString(),
    serviceId: credential.serviceId.toString(),
  };
};
