import { Types, type Schema } from 'mongoose';
import { Organization } from '../src/models/organization.model.js';
import { OrganizationMembership } from '../src/models/organization-membership.model.js';
import { Service } from '../src/models/service.model.js';
import { TelemetryEvent } from '../src/models/telemetry-event.model.js';
import { IngestionCredential } from '../src/models/ingestion-credential.model.js';
import { slugify } from '../src/utils/slug.js';
import { HttpError } from '../src/utils/http-error.js';

const isUniqueIndex = (schema: Schema, fields: Record<string, number>): boolean => {
  const expected = JSON.stringify(fields);

  return schema.indexes().some(([definition, options]) => {
    return JSON.stringify(definition) === expected && options?.unique === true;
  });
};

const hasIndex = (schema: Schema, fields: Record<string, number>): boolean => {
  const expected = JSON.stringify(fields);

  return schema.indexes().some(([definition]) => JSON.stringify(definition) === expected);
};

describe('organization model', () => {
  it('defines a database-level unique index on slug', () => {
    expect(isUniqueIndex(Organization.schema, { slug: 1 })).toBe(true);
  });

  it('requires a name and slug', async () => {
    const organization = new Organization({});

    await expect(organization.validate()).rejects.toMatchObject({
      errors: expect.objectContaining({
        name: expect.anything(),
        slug: expect.anything(),
      }),
    });
  });

  it('defaults the internal serialization revision to zero', () => {
    const organization = new Organization({ name: 'Acme', slug: 'acme' });

    expect(organization.revision).toBe(0);
  });
});

describe('organization membership model', () => {
  it('enforces one membership per user per organization with a compound unique index', () => {
    expect(isUniqueIndex(OrganizationMembership.schema, { organizationId: 1, userId: 1 })).toBe(
      true,
    );
  });

  it('accepts only the explicit role set', async () => {
    const membership = new OrganizationMembership({
      organizationId: new Types.ObjectId(),
      userId: 'user-1',
      role: 'superuser',
    });

    await expect(membership.validate()).rejects.toMatchObject({
      errors: expect.objectContaining({
        role: expect.anything(),
      }),
    });
    expect(['owner', 'admin', 'member']).toContain(
      new OrganizationMembership({
        organizationId: new Types.ObjectId(),
        userId: 'user-1',
        role: 'admin',
      }).role,
    );
  });
});

describe('service model', () => {
  it('enforces a unique service slug within an organization', () => {
    expect(isUniqueIndex(Service.schema, { organizationId: 1, slug: 1 })).toBe(true);
  });

  it('requires an organization and name', async () => {
    const service = new Service({});

    await expect(service.validate()).rejects.toMatchObject({
      errors: expect.objectContaining({
        organizationId: expect.anything(),
        name: expect.anything(),
      }),
    });
  });

  it('defaults environment to production and active status to true', () => {
    const service = new Service({
      organizationId: new Types.ObjectId(),
      name: 'Checkout API',
      slug: 'checkout-api',
    });

    expect(service.environment).toBe('production');
    expect(service.isActive).toBe(true);
  });
});

describe('telemetry event model', () => {
  it('enforces service-scoped eventId uniqueness with a compound unique index', () => {
    expect(isUniqueIndex(TelemetryEvent.schema, { serviceId: 1, eventId: 1 })).toBe(true);
  });

  it('defines the analytics timestamp-range index for authorized service queries', () => {
    expect(
      hasIndex(TelemetryEvent.schema, { organizationId: 1, serviceId: 1, timestamp: -1 }),
    ).toBe(true);
  });

  it('requires server-controlled scope and core event fields', async () => {
    const event = new TelemetryEvent({});

    await expect(event.validate()).rejects.toMatchObject({
      errors: expect.objectContaining({
        organizationId: expect.anything(),
        serviceId: expect.anything(),
        eventId: expect.anything(),
        type: expect.anything(),
        timestamp: expect.anything(),
        receivedAt: expect.anything(),
      }),
    });
  });

  it('accepts only the supported event types', async () => {
    const base = {
      organizationId: new Types.ObjectId(),
      serviceId: new Types.ObjectId(),
      eventId: 'evt-1',
      timestamp: new Date(),
      receivedAt: new Date(),
    };

    const invalid = new TelemetryEvent({ ...base, type: 'trace' });
    await expect(invalid.validate()).rejects.toMatchObject({
      errors: expect.objectContaining({ type: expect.anything() }),
    });

    const valid = new TelemetryEvent({ ...base, type: 'log', message: 'hello' });
    await expect(valid.validate()).resolves.toBeUndefined();
  });
});

describe('ingestion credential model', () => {
  it('stores a unique hash for deterministic lookup', () => {
    expect(isUniqueIndex(IngestionCredential.schema, { keyHash: 1 })).toBe(true);
  });

  it('requires the owning scope and credential metadata', async () => {
    const credential = new IngestionCredential({});

    await expect(credential.validate()).rejects.toMatchObject({
      errors: expect.objectContaining({
        organizationId: expect.anything(),
        serviceId: expect.anything(),
        keyPrefix: expect.anything(),
        keyHash: expect.anything(),
        createdByUserId: expect.anything(),
      }),
    });
  });
});

describe('slug normalization', () => {
  it('produces a normalized slug from a display name', () => {
    expect(slugify('  Payment Gateway (EU)  ')).toBe('payment-gateway-eu');
  });

  it('rejects names that contain no letters or numbers', () => {
    expect(() => slugify('!!!')).toThrow(HttpError);
  });
});
