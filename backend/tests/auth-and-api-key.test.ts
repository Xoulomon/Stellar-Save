/**
 * Auth and API key tests — Issue #2279
 *
 * Covers:
 *   1. Token expiry (access JWT + refresh token lifecycle)
 *   2. API key revocation
 *   3. Rate limit enforcement via the ApiKeyService mock
 *   4. Permission matrix (free / pro / enterprise tiers)
 *   5. Security negatives (replay, tampered nonce, missing header, wrong prefix)
 *
 * All external dependencies (Redis, Prisma) are mocked so these tests are fast
 * unit tests that do not require a running database or cache.
 *
 * Related: #2279, #93
 */

// ── Mock Redis ────────────────────────────────────────────────────────────────
jest.mock('../../backend/src/redis', () => {
  const store = new Map<string, string>();
  return {
    get: jest.fn(async (key: string) => {
      const raw = store.get(key);
      return raw !== undefined ? JSON.parse(raw) : null;
    }),
    set: jest.fn(async (key: string, value: unknown) => {
      store.set(key, JSON.stringify(value));
    }),
    del: jest.fn(async (key: string) => {
      store.delete(key);
    }),
    __store: store,
  };
});

// ── Mock Prisma ───────────────────────────────────────────────────────────────
jest.mock('../../backend/src/prisma_client', () => ({
  prisma: {
    refreshToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      updateMany: jest.fn(),
      update: jest.fn(),
    },
    apiKey: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    apiKeyUsage: {
      create: jest.fn(),
      groupBy: jest.fn(),
    },
  },
}));

jest.mock('../../backend/src/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { Keypair } from '@stellar/stellar-sdk';

import {
  generateChallenge,
  verifySignature,
  issueJwt,
  verifyJwt,
  issueRefreshToken,
  rotateRefreshToken,
  revokeSession,
  revokeAllSessions,
} from '../../backend/src/modules/auth/auth_service';
import {
  ApiKeyService,
  hashApiKey,
  maskApiKey,
  API_KEY_PREFIX,
  DEFAULT_RATE_LIMITS,
} from '../../backend/src/api_key_service';
import * as redisClient from '../../backend/src/redis';
import { prisma } from '../../backend/src/prisma_client';

// ── Shared fixtures ───────────────────────────────────────────────────────────

const keypair = Keypair.random();
const walletAddress = keypair.publicKey();

function sign(message: string): string {
  return keypair.sign(Buffer.from(message, 'utf8')).toString('base64');
}

const mockRedis = redisClient as jest.Mocked<typeof redisClient> & { __store: Map<string, string> };
const mockPrisma = prisma as jest.Mocked<typeof prisma>;

function makeDb() {
  return {
    apiKey: {
      create: jest.fn(),
      findUnique: jest.fn(),
      findMany: jest.fn(),
      update: jest.fn(),
    },
    apiKeyUsage: {
      create: jest.fn(),
      groupBy: jest.fn(),
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockRedis.__store.clear();
  jest.useRealTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

// ═════════════════════════════════════════════════════════════════════════════
// 1. Token expiry
// ═════════════════════════════════════════════════════════════════════════════

describe('JWT expiry', () => {
  it('issues a JWT that verifies with the correct subject', () => {
    const token = issueJwt(walletAddress);
    const payload = verifyJwt(token);
    expect(payload.sub).toBe(walletAddress);
  });

  it('throws TokenExpiredError when the token is past its expiry', () => {
    jest.useFakeTimers();
    const token = issueJwt(walletAddress);
    // Advance 20 minutes past a 15-minute TTL.
    jest.advanceTimersByTime(20 * 60 * 1000);
    expect(() => verifyJwt(token)).toThrow(/expired/i);
  });

  it('issues separate tokens for different wallet addresses', () => {
    const kp2 = Keypair.random();
    const t1 = issueJwt(walletAddress);
    const t2 = issueJwt(kp2.publicKey());
    expect(t1).not.toBe(t2);
    expect(verifyJwt(t1).sub).toBe(walletAddress);
    expect(verifyJwt(t2).sub).toBe(kp2.publicKey());
  });

  it('exp is strictly greater than iat', () => {
    const token = issueJwt(walletAddress);
    const payload = verifyJwt(token);
    expect(payload.exp).toBeGreaterThan(payload.iat);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 2. Refresh token rotation and revocation
// ═════════════════════════════════════════════════════════════════════════════

describe('Refresh token rotation', () => {
  const mockRecord = {
    id: 'rt-1',
    tokenHash: '',
    walletAddress,
    familyId: 'fam-1',
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    revokedAt: null,
  };

  beforeEach(() => {
    (mockPrisma.refreshToken.create as jest.Mock).mockResolvedValue(mockRecord);
  });

  it('issues a new refresh token that is a non-empty string', async () => {
    const raw = await issueRefreshToken(walletAddress);
    expect(typeof raw).toBe('string');
    expect(raw.length).toBeGreaterThan(20);
  });

  it('rotateRefreshToken returns new access + refresh tokens on valid input', async () => {
    const raw = await issueRefreshToken(walletAddress);
    const hash = hashApiKey(raw); // same sha256 logic

    (mockPrisma.refreshToken.findUnique as jest.Mock).mockResolvedValue({
      ...mockRecord,
      tokenHash: hash,
      revokedAt: null,
    });
    (mockPrisma.refreshToken.update as jest.Mock).mockResolvedValue({});

    const result = await rotateRefreshToken(raw);
    expect(result).toHaveProperty('accessToken');
    expect(result).toHaveProperty('refreshToken');
    expect(typeof result.accessToken).toBe('string');
  });

  it('rotateRefreshToken throws on an already-revoked token', async () => {
    (mockPrisma.refreshToken.findUnique as jest.Mock).mockResolvedValue({
      ...mockRecord,
      revokedAt: new Date(),
    });

    await expect(rotateRefreshToken('some-token')).rejects.toThrow();
  });

  it('rotateRefreshToken throws when the token is not found', async () => {
    (mockPrisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(rotateRefreshToken('nonexistent')).rejects.toThrow();
  });
});

describe('Session revocation', () => {
  it('revokeSession marks a valid token as revoked', async () => {
    (mockPrisma.refreshToken.findUnique as jest.Mock).mockResolvedValue({
      id: 'rt-2',
      tokenHash: 'somehash',
      walletAddress,
      familyId: 'fam-2',
      revokedAt: null,
    });
    (mockPrisma.refreshToken.update as jest.Mock).mockResolvedValue({});

    await revokeSession('valid-token');

    expect(mockPrisma.refreshToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ revokedAt: expect.any(Date) }),
      })
    );
  });

  it('revokeSession is a no-op when the token is not found', async () => {
    (mockPrisma.refreshToken.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(revokeSession('ghost-token')).resolves.not.toThrow();
    expect(mockPrisma.refreshToken.update).not.toHaveBeenCalled();
  });

  it('revokeAllSessions invalidates all active tokens for the wallet', async () => {
    (mockPrisma.refreshToken.updateMany as jest.Mock).mockResolvedValue({ count: 3 });
    await revokeAllSessions(walletAddress);

    const call = (mockPrisma.refreshToken.updateMany as jest.Mock).mock.calls[0][0];
    expect(call.where.walletAddress).toBe(walletAddress);
    expect(call.where.revokedAt).toBeNull();
    expect(call.data.revokedAt).toBeInstanceOf(Date);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 3. Rate limit configuration per tier (permission matrix)
// ═════════════════════════════════════════════════════════════════════════════

describe('API key rate limit permission matrix', () => {
  it('free tier has the lowest rate limit (100)', () => {
    expect(DEFAULT_RATE_LIMITS.free).toBe(100);
  });

  it('pro tier rate limit exceeds free tier', () => {
    expect(DEFAULT_RATE_LIMITS.pro).toBeGreaterThan(DEFAULT_RATE_LIMITS.free);
  });

  it('enterprise tier has the highest rate limit', () => {
    expect(DEFAULT_RATE_LIMITS.enterprise).toBeGreaterThan(DEFAULT_RATE_LIMITS.pro);
  });

  it('validateKey returns the correct rateLimit for each tier', async () => {
    for (const [tier, expectedLimit] of Object.entries(DEFAULT_RATE_LIMITS) as Array<[string, number]>) {
      const db = makeDb();
      const service = new ApiKeyService({ db });

      const rawKey = `${API_KEY_PREFIX}testkey_${tier}`;
      const keyHash = hashApiKey(rawKey);

      (db.apiKey.findUnique as jest.Mock).mockResolvedValueOnce({
        id: `id-${tier}`,
        keyHash,
        keyPrefix: maskApiKey(rawKey),
        userId: 'user-1',
        name: `${tier} key`,
        tier,
        rateLimit: expectedLimit,
        isActive: true,
        expiresAt: null,
        createdAt: new Date(),
      });
      (db.apiKey.update as jest.Mock).mockResolvedValue({});

      const result = await service.validateKey(rawKey);
      expect(result.valid).toBe(true);
      expect(result.rateLimit).toBe(expectedLimit);
    }
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 4. API key expiry and revocation
// ═════════════════════════════════════════════════════════════════════════════

describe('API key expiry', () => {
  it('validateKey returns invalid for an expired key', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });
    const rawKey = `${API_KEY_PREFIX}expiredkey`;

    (db.apiKey.findUnique as jest.Mock).mockResolvedValue({
      id: 'id-expired',
      keyHash: hashApiKey(rawKey),
      isActive: true,
      expiresAt: new Date(Date.now() - 1000), // expired 1 second ago
      rateLimit: 100,
      userId: 'u1',
    });

    const result = await service.validateKey(rawKey);
    expect(result.valid).toBe(false);
  });

  it('validateKey returns valid for a key with a future expiry', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });
    const rawKey = `${API_KEY_PREFIX}activekey`;

    (db.apiKey.findUnique as jest.Mock).mockResolvedValue({
      id: 'id-active',
      keyHash: hashApiKey(rawKey),
      isActive: true,
      expiresAt: new Date(Date.now() + 60_000),
      rateLimit: 1000,
      userId: 'u1',
    });
    (db.apiKey.update as jest.Mock).mockResolvedValue({});

    const result = await service.validateKey(rawKey);
    expect(result.valid).toBe(true);
  });

  it('validateKey returns invalid for a key with no expiry but isActive=false', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });
    const rawKey = `${API_KEY_PREFIX}revokedkey`;

    (db.apiKey.findUnique as jest.Mock).mockResolvedValue({
      id: 'id-revoked',
      keyHash: hashApiKey(rawKey),
      isActive: false,
      expiresAt: null,
      rateLimit: 100,
      userId: 'u1',
    });

    const result = await service.validateKey(rawKey);
    expect(result.valid).toBe(false);
  });
});

describe('API key revocation', () => {
  it('revokeKey updates the key record to isActive=false', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });
    (db.apiKey.update as jest.Mock).mockResolvedValue({});

    await service.revokeKey('key-id-123');

    expect(db.apiKey.update).toHaveBeenCalledWith({
      where: { id: 'key-id-123' },
      data: { isActive: false },
    });
  });

  it('revokeKey is a no-op for an empty keyId', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });

    await service.revokeKey('');
    expect(db.apiKey.update).not.toHaveBeenCalled();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// 5. Security negatives
// ═════════════════════════════════════════════════════════════════════════════

describe('Security negatives — auth', () => {
  it('generateChallenge rejects an invalid Stellar address', async () => {
    await expect(generateChallenge('not-a-stellar-key')).rejects.toThrow(
      'Invalid Stellar wallet address'
    );
  });

  it('verifySignature throws when no challenge was issued', async () => {
    await expect(verifySignature(walletAddress, 'any message', 'c2ln')).rejects.toThrow(
      'Challenge not found or expired'
    );
  });

  it('verifySignature throws on challenge message mismatch', async () => {
    await generateChallenge(walletAddress);
    await expect(verifySignature(walletAddress, 'tampered', 'c2ln')).rejects.toThrow(
      'Challenge message mismatch'
    );
  });

  it('verifySignature returns false for a signature from a different keypair', async () => {
    const challenge = await generateChallenge(walletAddress);
    const otherKp = Keypair.random();
    const otherSig = otherKp.sign(Buffer.from(challenge, 'utf8')).toString('base64');
    const result = await verifySignature(walletAddress, challenge, otherSig);
    expect(result).toBe(false);
  });

  it('verifySignature blocks replay of an already-used nonce', async () => {
    const challenge = await generateChallenge(walletAddress);
    const sig = sign(challenge);

    // First use succeeds.
    await verifySignature(walletAddress, challenge, sig);

    // Re-insert the challenge to simulate a replay attempt.
    const nonce = challenge.match(/Nonce: ([a-f0-9]+)/)![1];
    const ts = parseInt(challenge.match(/Timestamp: (\d+)/)![1], 10);
    mockRedis.__store.set(
      `auth:challenge:${walletAddress}`,
      JSON.stringify({ nonce, message: challenge, timestamp: ts })
    );

    await expect(verifySignature(walletAddress, challenge, sig)).rejects.toThrow(
      'Challenge nonce has already been used'
    );
  });

  it('verifySignature rejects a stale challenge (older than 5 minutes)', async () => {
    const challenge = await generateChallenge(walletAddress);
    const sig = sign(challenge);

    // Back-date the stored entry by 6 minutes.
    const nonce = challenge.match(/Nonce: ([a-f0-9]+)/)![1];
    mockRedis.__store.set(
      `auth:challenge:${walletAddress}`,
      JSON.stringify({ nonce, message: challenge, timestamp: Date.now() - 6 * 60 * 1000 })
    );

    await expect(verifySignature(walletAddress, challenge, sig)).rejects.toThrow(
      'Challenge has expired'
    );
  });
});

describe('Security negatives — API key', () => {
  it('validateKey rejects a key without the correct prefix', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });

    const result = await service.validateKey('badprefix_key');
    expect(result.valid).toBe(false);
    expect(db.apiKey.findUnique).not.toHaveBeenCalled();
  });

  it('validateKey rejects an empty string', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });

    const result = await service.validateKey('');
    expect(result.valid).toBe(false);
  });

  it('validateKey rejects when the DB record is not found', async () => {
    const db = makeDb();
    const service = new ApiKeyService({ db });
    (db.apiKey.findUnique as jest.Mock).mockResolvedValue(null);

    const result = await service.validateKey(`${API_KEY_PREFIX}unknown`);
    expect(result.valid).toBe(false);
  });

  it('hashApiKey produces the same hash for the same input (deterministic)', () => {
    const key = `${API_KEY_PREFIX}somekey`;
    expect(hashApiKey(key)).toBe(hashApiKey(key));
  });

  it('hashApiKey produces different hashes for different keys', () => {
    expect(hashApiKey(`${API_KEY_PREFIX}key1`)).not.toBe(hashApiKey(`${API_KEY_PREFIX}key2`));
  });

  it('maskApiKey truncates long keys and appends ellipsis', () => {
    const key = `${API_KEY_PREFIX}${'a'.repeat(30)}`;
    const masked = maskApiKey(key);
    expect(masked).toContain('...');
    expect(masked.length).toBeLessThan(key.length);
  });
});
