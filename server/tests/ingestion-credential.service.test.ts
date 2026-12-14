import { jest } from '@jest/globals';
import { Types } from 'mongoose';

const ORG_ID = 'a'.repeat(24);
const SERVICE_ID = 'c'.repeat(24);
const CRED_ID = 'd'.repeat(24);
const USER_ID = 'user-1';

const credentialSaveMock = jest.fn();
const credentialFindMock = jest.fn();
const credentialFindOneMock = jest.fn();
const credentialFindOneAndUpdateMock = jest.fn();
const serviceFindOneMock = jest.fn();

const credentialConstructorMock = jest.fn((doc: Record<string, unknown>) => ({
  _id: new Types.ObjectId(CRED_ID),
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  revokedAt: null,
  ...doc,
  save: credentialSaveMock,
}));

const IngestionCredentialMock = Object.assign(credentialConstructorMock, {
  find: credentialFindMock,
  findOne: credentialFindOneMock,
  findOneAndUpdate: credentialFindOneAndUpdateMock,
});

const ServiceMock = {
  findOne: serviceFindOneMock,
};

jest.unstable_mockModule('../src/models/ingestion-credential.model.js', () => ({
  IngestionCredential: IngestionCredentialMock,
}));

jest.unstable_mockModule('../src/models/service.model.js', () => ({
  Service: ServiceMock,
}));

const {
  createIngestionCredential,
  listIngestionCredentials,
  revokeIngestionCredential,
  authenticateIngestionCredential,
} = await import('../src/services/ingestion-credential.service.js');
const { hashIngestionCredential } = await import('../src/utils/ingestion-credential.js');

const lean = <T>(value: T) => ({ lean: jest.fn().mockResolvedValue(value) });
const selectLean = <T>(value: T) => ({
  select: jest.fn().mockReturnValue({ lean: jest.fn().mockResolvedValue(value) }),
});

const findChain = <T>(value: T) => {
  const chain = {
    sort: jest.fn(),
    limit: jest.fn(),
    lean: jest.fn().mockResolvedValue(value),
  };
  chain.sort.mockReturnValue(chain);
  chain.limit.mockReturnValue(chain);
  return chain;
};

const credentialRecord = (overrides: Record<string, unknown> = {}) => ({
  _id: new Types.ObjectId(CRED_ID),
  organizationId: new Types.ObjectId(ORG_ID),
  serviceId: new Types.ObjectId(SERVICE_ID),
  keyPrefix: 'sk_sai_deadbeefdeadbeef',
  keyHash: 'hash',
  createdByUserId: USER_ID,
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  revokedAt: null,
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  serviceFindOneMock.mockReturnValue(selectLean({ _id: new Types.ObjectId(SERVICE_ID) }));
});

describe('ingestion credential management', () => {
  it('creates a credential, returns raw secret once, and stores only hash', async () => {
    credentialSaveMock.mockResolvedValue(undefined);

    const result = await createIngestionCredential(ORG_ID, SERVICE_ID, USER_ID);

    expect(result.secret).toMatch(/^sk_sai_[a-f0-9]+_[a-f0-9]+$/);
    expect(result.keyPrefix).toMatch(/^sk_sai_[a-f0-9]+$/);
    expect(result.organizationId).toBe(ORG_ID);
    expect(result.serviceId).toBe(SERVICE_ID);
    expect(result).not.toHaveProperty('keyHash');

    const ctorArg = credentialConstructorMock.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(ctorArg.keyHash).toBe(hashIngestionCredential(result.secret));
    expect(ctorArg.keyHash).not.toBe(result.secret);
    expect(ctorArg.keyPrefix).toBe(result.keyPrefix);
    // The full raw secret must never be persisted in any field.
    expect(JSON.stringify(ctorArg)).not.toContain(result.secret);
  });

  it('generates different credentials', async () => {
    credentialSaveMock.mockResolvedValue(undefined);
    const a = await createIngestionCredential(ORG_ID, SERVICE_ID, USER_ID);
    const b = await createIngestionCredential(ORG_ID, SERVICE_ID, USER_ID);

    expect(a.secret).not.toBe(b.secret);
    expect(a.keyPrefix).not.toBe(b.keyPrefix);
  });

  it('rejects credential creation for an unknown service', async () => {
    serviceFindOneMock.mockReturnValue(selectLean(null));

    await expect(createIngestionCredential(ORG_ID, SERVICE_ID, USER_ID)).rejects.toMatchObject({
      statusCode: 404,
      code: 'NOT_FOUND',
    });
    expect(credentialSaveMock).not.toHaveBeenCalled();
  });

  it('rejects credential creation when the service is outside the caller organization', async () => {
    serviceFindOneMock.mockReturnValue(selectLean(null));

    await expect(createIngestionCredential(ORG_ID, SERVICE_ID, USER_ID)).rejects.toBeTruthy();

    expect(serviceFindOneMock).toHaveBeenCalledWith({ _id: SERVICE_ID, organizationId: ORG_ID });
  });

  it('lists only safe credential metadata', async () => {
    const chain = findChain([credentialRecord()]);
    credentialFindMock.mockReturnValue(chain);

    const result = await listIngestionCredentials(ORG_ID, SERVICE_ID);

    expect(credentialFindMock).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
    });
    expect(result[0]).toMatchObject({
      id: CRED_ID,
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
      keyPrefix: 'sk_sai_deadbeefdeadbeef',
      createdByUserId: USER_ID,
    });
    expect(result[0]).not.toHaveProperty('keyHash');
    expect(result[0]).not.toHaveProperty('secret');
  });

  it('revokes a credential scoped to organization and service', async () => {
    credentialFindOneAndUpdateMock.mockReturnValue(
      lean(credentialRecord({ revokedAt: new Date('2026-01-02T00:00:00.000Z') })),
    );

    const result = await revokeIngestionCredential(ORG_ID, SERVICE_ID, CRED_ID);

    expect(credentialFindOneAndUpdateMock).toHaveBeenCalledWith(
      { _id: CRED_ID, organizationId: ORG_ID, serviceId: SERVICE_ID, revokedAt: null },
      { $set: { revokedAt: expect.any(Date) } },
      { new: true },
    );
    expect(result?.revokedAt).toBeInstanceOf(Date);
  });

  it('returns null when revoking an unknown credential', async () => {
    credentialFindOneAndUpdateMock.mockReturnValue(lean(null));
    credentialFindOneMock.mockReturnValue(lean(null));

    await expect(revokeIngestionCredential(ORG_ID, SERVICE_ID, CRED_ID)).resolves.toBeNull();
  });
});

describe('ingestion credential authentication', () => {
  it('rejects missing credential', async () => {
    await expect(authenticateIngestionCredential(undefined)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
  });

  it('rejects empty or whitespace-only credential', async () => {
    await expect(authenticateIngestionCredential('   ')).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
    expect(credentialFindOneMock).not.toHaveBeenCalled();
  });

  it('rejects malformed credential', async () => {
    await expect(authenticateIngestionCredential('nope')).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
    });
    expect(credentialFindOneMock).not.toHaveBeenCalled();
  });

  it('rejects unknown credential', async () => {
    credentialFindOneMock.mockReturnValue(selectLean(null));

    await expect(
      authenticateIngestionCredential('sk_sai_' + 'a'.repeat(16) + '_' + 'b'.repeat(48)),
    ).rejects.toMatchObject({ statusCode: 401, code: 'UNAUTHORIZED' });
  });

  it('rejects revoked credential', async () => {
    const raw = 'sk_sai_' + 'a'.repeat(16) + '_' + 'b'.repeat(48);
    credentialFindOneMock.mockReturnValue(
      selectLean({
        _id: new Types.ObjectId(CRED_ID),
        organizationId: new Types.ObjectId(ORG_ID),
        serviceId: new Types.ObjectId(SERVICE_ID),
        keyHash: hashIngestionCredential(raw),
        revokedAt: new Date('2026-01-02T00:00:00.000Z'),
      }),
    );

    await expect(authenticateIngestionCredential(raw)).rejects.toMatchObject({
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Ingestion credential has been revoked',
    });
  });

  it('accepts a valid active credential and returns scope', async () => {
    const raw = 'sk_sai_' + 'a'.repeat(16) + '_' + 'b'.repeat(48);
    credentialFindOneMock.mockReturnValue(
      selectLean({
        _id: new Types.ObjectId(CRED_ID),
        organizationId: new Types.ObjectId(ORG_ID),
        serviceId: new Types.ObjectId(SERVICE_ID),
        keyHash: hashIngestionCredential(raw),
        revokedAt: null,
      }),
    );

    const result = await authenticateIngestionCredential(raw);

    expect(result).toEqual({
      credentialId: CRED_ID,
      organizationId: ORG_ID,
      serviceId: SERVICE_ID,
    });
  });
});
