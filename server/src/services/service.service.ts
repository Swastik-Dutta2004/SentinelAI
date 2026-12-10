import mongoose from 'mongoose';
import { Service, type ServiceRecord } from '../models/service.model.js';
import type { ServiceView } from '../types/organization.js';
import { HttpError } from '../utils/http-error.js';
import { isDuplicateKeyError } from '../utils/mongo-error.js';
import { slugify } from '../utils/slug.js';
import type { ListOptions } from './organization.service.js';

export interface CreateServiceInput {
  name: string;
  description?: string;
  environment?: string;
  isActive?: boolean;
}

export interface UpdateServiceInput {
  name?: string;
  description?: string | null;
  environment?: string;
  isActive?: boolean;
}

const toServiceView = (record: ServiceRecord): ServiceView => ({
  id: record._id.toString(),
  organizationId: record.organizationId.toString(),
  name: record.name,
  slug: record.slug,
  description: record.description,
  environment: record.environment,
  isActive: record.isActive,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
});

const duplicateServiceSlugError = (): HttpError =>
  new HttpError(409, 'CONFLICT', 'A service with this name already exists in this organization');

export const createService = async (
  organizationId: string,
  input: CreateServiceInput,
): Promise<ServiceView> => {
  const slug = slugify(input.name);

  try {
    const service = new Service({
      organizationId,
      name: input.name,
      slug,
      description: input.description ?? null,
      ...(input.environment !== undefined ? { environment: input.environment } : {}),
      ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
    });

    await service.save();

    return toServiceView(service);
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateServiceSlugError();
    }

    throw error;
  }
};

export const listServices = async (
  organizationId: string,
  options: ListOptions,
): Promise<ServiceView[]> => {
  const services = await Service.find({ organizationId })
    .sort({ createdAt: -1, _id: -1 })
    .skip(options.offset)
    .limit(options.limit)
    .lean<ServiceRecord[]>();

  return services.map(toServiceView);
};

export const getService = async (
  organizationId: string,
  serviceId: string,
): Promise<ServiceView | null> => {
  if (!mongoose.isValidObjectId(serviceId)) {
    return null;
  }

  // Every lookup is scoped by both identifiers, so a service ID from another
  // organization can never grant access.
  const service = await Service.findOne({
    _id: serviceId,
    organizationId,
  }).lean<ServiceRecord | null>();

  return service ? toServiceView(service) : null;
};

export const updateService = async (
  organizationId: string,
  serviceId: string,
  input: UpdateServiceInput,
): Promise<ServiceView | null> => {
  if (!mongoose.isValidObjectId(serviceId)) {
    return null;
  }

  const updates: Record<string, unknown> = {};

  if (input.name !== undefined) {
    updates.name = input.name;
    updates.slug = slugify(input.name);
  }

  if (input.description !== undefined) {
    updates.description = input.description;
  }

  if (input.environment !== undefined) {
    updates.environment = input.environment;
  }

  if (input.isActive !== undefined) {
    updates.isActive = input.isActive;
  }

  try {
    const service = await Service.findOneAndUpdate(
      { _id: serviceId, organizationId },
      { $set: updates },
      { new: true, runValidators: true },
    ).lean<ServiceRecord | null>();

    return service ? toServiceView(service) : null;
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      throw duplicateServiceSlugError();
    }

    throw error;
  }
};

/**
 * Safest minimal delete convention: deactivate instead of hard-deleting so that
 * future telemetry or incident records can still reference the service.
 */
export const deactivateService = async (
  organizationId: string,
  serviceId: string,
): Promise<ServiceView | null> => {
  if (!mongoose.isValidObjectId(serviceId)) {
    return null;
  }

  const service = await Service.findOneAndUpdate(
    { _id: serviceId, organizationId },
    { $set: { isActive: false } },
    { new: true, runValidators: true },
  ).lean<ServiceRecord | null>();

  return service ? toServiceView(service) : null;
};
