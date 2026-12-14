import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const INGESTION_CREDENTIAL_HEADER = 'x-sentinel-ingest-key';
export const INGESTION_CREDENTIAL_PREFIX = 'sk_sai_';

/** Total random bytes: 8 bytes for the visible id + 24 bytes for the secret. */
const ID_BYTES = 8;
const SECRET_BYTES = 24;

/** Expected total raw credential length: prefix + hex(id) + '_' + hex(secret). */
const EXPECTED_RAW_LENGTH =
  INGESTION_CREDENTIAL_PREFIX.length + ID_BYTES * 2 + 1 + SECRET_BYTES * 2;

/** Upper bound to avoid hashing attacker-controlled huge inputs. */
export const MAX_CREDENTIAL_LENGTH = 256;

export interface GeneratedIngestionCredential {
  /** The full secret value. Returned once; never stored. */
  rawKey: string;
  /** Non-secret prefix stored for display (includes key prefix + short id). */
  keyPrefix: string;
  /** SHA-256 hex digest stored for lookup/verification. */
  keyHash: string;
}

/**
 * Generates a service-ingestion credential using Node's CSPRNG.
 * Format: sk_sai_<16-hex-id>_<48-hex-secret>
 */
export const generateIngestionCredential = (): GeneratedIngestionCredential => {
  const id = randomBytes(ID_BYTES).toString('hex');
  const secret = randomBytes(SECRET_BYTES).toString('hex');
  const rawKey = `${INGESTION_CREDENTIAL_PREFIX}${id}_${secret}`;

  return {
    rawKey,
    keyPrefix: `${INGESTION_CREDENTIAL_PREFIX}${id}`,
    keyHash: hashIngestionCredential(rawKey),
  };
};

export const hashIngestionCredential = (rawKey: string): string =>
  createHash('sha256').update(rawKey, 'utf8').digest('hex');

/**
 * Constant-time comparison of a presented raw key against a stored hash.
 * Both sides are SHA-256 hex digests (same length), so timingSafeEqual is safe.
 */
export const verifyIngestionCredentialHash = (rawKey: string, storedHash: string): boolean => {
  const presented = Buffer.from(hashIngestionCredential(rawKey), 'hex');
  const stored = Buffer.from(storedHash, 'hex');

  if (presented.length !== stored.length) {
    return false;
  }

  return timingSafeEqual(presented, stored);
};

export const isPlausibleIngestionCredential = (value: string): boolean => {
  if (value.length < EXPECTED_RAW_LENGTH || value.length > MAX_CREDENTIAL_LENGTH) {
    return false;
  }

  if (!value.startsWith(INGESTION_CREDENTIAL_PREFIX)) {
    return false;
  }

  // sk_sai_<hex id>_<hex secret>
  const body = value.slice(INGESTION_CREDENTIAL_PREFIX.length);
  const parts = body.split('_');
  if (parts.length !== 2) {
    return false;
  }

  const [id, secret] = parts;
  return /^[a-f0-9]+$/i.test(id ?? '') && /^[a-f0-9]+$/i.test(secret ?? '');
};
