import { Schema, model, type Types } from 'mongoose';

/**
 * Organization owned by one or more members. A normalized slug is derived from
 * the name on the server and must be unique across organizations.
 */
export interface OrganizationRecord {
  _id: Types.ObjectId;
  name: string;
  slug: string;
  /**
   * Internal serialization counter. Bumped atomically inside owner-demotion
   * transactions so concurrent writers contend on the organization document.
   * Not exposed through the public organization view.
   */
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

const organizationSchema = new Schema<OrganizationRecord>(
  {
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
    revision: {
      type: Number,
      required: true,
      default: 0,
      min: 0,
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'organizations',
  },
);

organizationSchema.index({ slug: 1 }, { unique: true });

export const Organization = model<OrganizationRecord>('Organization', organizationSchema);
