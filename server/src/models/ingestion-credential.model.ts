import { Schema, model, type Types } from 'mongoose';

/**
 * Service-scoped ingestion credential. The raw secret is shown to the caller
 * exactly once at creation time; only a SHA-256 hash is persisted.
 */
export interface IngestionCredentialRecord {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  serviceId: Types.ObjectId;
  /** Non-secret display prefix (e.g. "sk_sai_ab12cd34") for operator identification. */
  keyPrefix: string;
  /** SHA-256 hex digest of the full raw credential. Never exposed by the API. */
  keyHash: string;
  createdByUserId: string;
  createdAt: Date;
  updatedAt: Date;
  revokedAt: Date | null;
}

const ingestionCredentialSchema = new Schema<IngestionCredentialRecord>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    serviceId: {
      type: Schema.Types.ObjectId,
      ref: 'Service',
      required: true,
    },
    keyPrefix: {
      type: String,
      required: true,
      trim: true,
      maxlength: 32,
    },
    keyHash: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    createdByUserId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'ingestion_credentials',
  },
);

// Deterministic lookup by hash. The hash is unique across all credentials.
ingestionCredentialSchema.index({ keyHash: 1 }, { unique: true });
// Supports listing safe metadata per service (most-recent first).
ingestionCredentialSchema.index({ organizationId: 1, serviceId: 1, createdAt: -1 });

export const IngestionCredential = model<IngestionCredentialRecord>(
  'IngestionCredential',
  ingestionCredentialSchema,
);
