import { jest } from '@jest/globals';
import { Types } from 'mongoose';

const ORG_ID = 'a'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);

const serviceSaveMock = jest.fn();
const serviceFindOneMock = jest.fn();
const serviceFindMock = jest.fn();
const serviceFindOneAndUpdateMock = jest.fn();

const serviceConstructorMock = jest.fn((doc: Record<string, unknown>) => ({
  _id: new Types.ObjectId(SERVICE_ID),
  description: null,
  environment: 'production',
  isActive: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...doc,
  save: serviceSaveMock,
}));

const ServiceMock = Object.assign(serviceConstructorMock, {
  findOne: serviceFindOneMock,
  find: serviceFindMock,
  findOneAndUpdate: serviceFindOneAndUpdateMock,
});

jest.unstable_mockModule('../src/models/service.model.js', () => ({
  Service: ServiceMock,
}));

const { createService, deactivateService, getService, listServices, updateService } =
  await import('../src/services/service.service.js');

const lean = <T>(value: T) => ({ lean: jest.fn().mockResolvedValue(value) });

const findChain = <T>(value: T) => {
  const chain = {
    sort: jest.fn(),
    skip: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn().mockResolvedValue(value),
  };

  chain.sort.mockReturnValue(chain);
  chain.skip.mockReturnValue(chain);
  chain.limit.mockReturnValue(chain);

  return chain;
};

const serviceRecord = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(SERVICE_ID),
  organizationId: new Types.ObjectId(ORG_ID),
  name: 'Checkout API',
  slug: 'checkout-api',
  description: null,
  environment: 'production',
  isActive: true,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('service lookups are scoped to the organization', () => {
  it('queries by both service ID and organization ID', async () => {
    serviceFindOneMock.mockReturnValue(lean(serviceRecord()));

    const result = await getService(ORG_ID, SERVICE_ID);

    expect(result?.id).toBe(SERVICE_ID);
    expect(serviceFindOneMock).toHaveBeenCalledWith({
      _id: SERVICE_ID,
      organizationId: ORG_ID,
    });
  });

  it('returns null without querying for a malformed service ID', async () => {
    const result = await getService(ORG_ID, 'not-an-id');

    expect(result).toBeNull();
    expect(serviceFindOneMock).not.toHaveBeenCalled();
  });

  it('lists only services in the authorized organization', async () => {
    const chain = findChain([serviceRecord()]);
    serviceFindMock.mockReturnValue(chain);

    const result = await listServices(ORG_ID, { limit: 10, offset: 0 });

    expect(serviceFindMock).toHaveBeenCalledWith({ organizationId: ORG_ID });
    expect(chain.limit).toHaveBeenCalledWith(10);
    expect(result).toHaveLength(1);
  });
});

describe('service mutations', () => {
  it('creates a service with a server-derived slug', async () => {
    serviceSaveMock.mockResolvedValue(undefined);

    const result = await createService(ORG_ID, { name: 'Billing API', environment: 'staging' });

    expect(serviceConstructorMock).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: ORG_ID,
        name: 'Billing API',
        slug: 'billing-api',
        environment: 'staging',
      }),
    );
    expect(result).toMatchObject({ organizationId: ORG_ID, slug: 'billing-api' });
  });

  it('maps duplicate service slugs to a safe 409 on create', async () => {
    serviceSaveMock.mockRejectedValue({ code: 11000 });

    await expect(createService(ORG_ID, { name: 'Checkout API' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('updates by both identifiers and never accepts organizationId or slug directly', async () => {
    serviceFindOneAndUpdateMock.mockReturnValue(
      lean(serviceRecord({ name: 'Billing API', slug: 'billing-api' })),
    );

    await updateService(ORG_ID, SERVICE_ID, { name: 'Billing API', isActive: false });

    expect(serviceFindOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: SERVICE_ID, organizationId: ORG_ID },
      { $set: { name: 'Billing API', slug: 'billing-api', isActive: false } },
      { new: true, runValidators: true },
    );
  });

  it('maps duplicate service slugs to a safe 409 on update', async () => {
    serviceFindOneAndUpdateMock.mockReturnValue({
      lean: jest.fn().mockRejectedValue({ code: 11000 }),
    });

    await expect(updateService(ORG_ID, SERVICE_ID, { name: 'Taken' })).rejects.toMatchObject({
      statusCode: 409,
      code: 'CONFLICT',
    });
  });

  it('deactivates rather than hard-deletes, scoped by both identifiers', async () => {
    serviceFindOneAndUpdateMock.mockReturnValue(lean(serviceRecord({ isActive: false })));

    const result = await deactivateService(ORG_ID, SERVICE_ID);

    expect(result?.isActive).toBe(false);
    expect(serviceFindOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: SERVICE_ID, organizationId: ORG_ID },
      { $set: { isActive: false } },
      { new: true, runValidators: true },
    );
  });

  it('returns null for a service that belongs to another organization', async () => {
    serviceFindOneAndUpdateMock.mockReturnValue(lean(null));

    await expect(deactivateService(ORG_ID, SERVICE_ID)).resolves.toBeNull();
  });
});
