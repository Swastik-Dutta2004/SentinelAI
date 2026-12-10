/**
 * MongoDB duplicate-key error code. Raised when a unique index rejects a write.
 */
const DUPLICATE_KEY_CODE = 11000;

/**
 * MongoDB "IllegalOperation" code. Raised when a transaction is attempted on a
 * deployment that does not support them (for example a standalone server).
 */
const ILLEGAL_OPERATION_CODE = 20;

export const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === 'object' &&
  error !== null &&
  (error as { code?: unknown }).code === DUPLICATE_KEY_CODE;

export const isTransactionUnsupportedError = (error: unknown): boolean => {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const candidate = error as { code?: unknown; message?: unknown };

  if (candidate.code === ILLEGAL_OPERATION_CODE) {
    return true;
  }

  const message = typeof candidate.message === 'string' ? candidate.message : '';

  return /Transaction numbers are only allowed on a replica set|transactions are not supported/i.test(
    message,
  );
};
