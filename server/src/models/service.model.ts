import { Schema, model, type Types } from 'mongoose';

/**
 * A monitored service belonging to exactly one organization. Slugs are derived
 * from the service name on the server and are unique within an organization.
 *
 * Telemetry ingestion, credentials, and health checks are deliberately not
 * implemented in this structure.
 */
export interface ServiceRecord {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  name: string;
  slug: string;
  description: string | null;
  environment: string;
  isActive: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const serviceSchema = new Schema<ServiceRecord>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    name: {
      type: String,
      required: true,
      trim: true,
      maxlength: 100,
    },
    slug: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 80,
    },
    description: {
      type: String,
      trim: true,
      maxlength: 1000,
      default: null,
    },
    environment: {
      type: String,
      trim: true,
      maxlength: 50,
      default: 'production',
    },
    isActive: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'services',
  },
);

serviceSchema.index({ organizationId: 1, slug: 1 }, { unique: true });
serviceSchema.index({ organizationId: 1, createdAt: -1 });

export const Service = model<ServiceRecord>('Service', serviceSchema);
