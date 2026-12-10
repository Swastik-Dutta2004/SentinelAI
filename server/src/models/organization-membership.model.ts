import { Schema, model, type Types } from 'mongoose';

/**
 * Explicit, closed role set for organization authorization. No other values are
 * accepted by the schema.
 */
export const MEMBERSHIP_ROLES = ['owner', 'admin', 'member'] as const;
export type MembershipRole = (typeof MEMBERSHIP_ROLES)[number];

/**
 * Links an existing Better Auth user (identified by its string user ID) to an
 * organization. Better Auth user records are never duplicated or modified here.
 *
 * A compound unique index enforces exactly one membership per user per
 * organization. The user ID is not a foreign key to a Mongoose model because
 * Better Auth owns the `user` collection.
 */
export interface OrganizationMembershipRecord {
  _id: Types.ObjectId;
  organizationId: Types.ObjectId;
  userId: string;
  role: MembershipRole;
  createdAt: Date;
  updatedAt: Date;
}

const organizationMembershipSchema = new Schema<OrganizationMembershipRecord>(
  {
    organizationId: {
      type: Schema.Types.ObjectId,
      ref: 'Organization',
      required: true,
    },
    userId: {
      type: String,
      required: true,
      trim: true,
      maxlength: 128,
    },
    role: {
      type: String,
      enum: MEMBERSHIP_ROLES,
      required: true,
      default: 'member',
    },
  },
  {
    timestamps: true,
    versionKey: false,
    collection: 'organization_memberships',
  },
);

organizationMembershipSchema.index({ organizationId: 1, userId: 1 }, { unique: true });
organizationMembershipSchema.index({ userId: 1, createdAt: -1 });
organizationMembershipSchema.index({ organizationId: 1, role: 1 });
organizationMembershipSchema.index({ organizationId: 1, createdAt: 1 });

export const OrganizationMembership = model<OrganizationMembershipRecord>(
  'OrganizationMembership',
  organizationMembershipSchema,
);
