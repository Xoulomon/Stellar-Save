import { Keypair } from '@stellar/stellar-sdk';
import {
  generateChallenge,
  verifySignature,
  issueJwt,
  verifyJwt,
  issueRefreshToken,
  rotateRefreshToken,
  revokeAllSessions,
  revokeSession,
} from '../auth_service';
import * as redisClient from '../redis';
import { prisma } from '../prisma_client';

jest.mock('../prisma_client', () => ({
  prisma: {
    refreshToken: {
      create: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn(),
    },
  },
}));

const mockRefreshToken = (prisma as any).refreshToken;

// Mock Redis so tests don't need a live Redis instance
jest.mock('../redis', () => {
  const store = new Map<string, string>();
  return {
    get: jest.fn(async (key: string) => {
      const raw = store.get(key);
      return raw ? JSON.parse(raw) : null;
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

const mockRedis = redisClient as jest.Mocked<typeof redisClient> & { __store: Map<string, string> };

function clearStore() {
  mockRedis.__store.clear();
}

// Generate a real Stellar keypair for signing
const keypair = Keypair.random();
const walletAddress = keypair.publicKey();

function signMessage(message: string): string {
  return keypair.sign(Buffer.from(message, 'utf8')).toString('base64');
}

beforeEach(() => {
  clearStore();
  jest.clearAllMocks();
});

describe('generateChallenge', () => {
  it('returns a message containing the wallet address and a nonce', async () => {
    const challenge = await generateChallenge(walletAddress);
    expect(challenge).toContain(walletAddress);
    expect(challenge).toContain('Nonce:');
    expect(challenge).toContain('Timestamp:');
  });

  it('rejects an invalid Stellar address', async () => {
    await expect(generateChallenge('not-a-stellar-key')).rejects.toThrow(
      'Invalid Stellar wallet address'
    );
  });
});

describe('verifySignature', () => {
  it('returns true for a valid signature', async () => {
    const challenge = await generateChallenge(walletAddress);
    const signature = signMessage(challenge);
    const result = await verifySignature(walletAddress, challenge, signature);
    expect(result).toBe(true);
  });

  it('throws when no challenge exists (expired or never issued)', async () => {
    await expect(
      verifySignature(walletAddress, 'some message', 'c2lnbg==')
    ).rejects.toThrow('Challenge not found or expired');
  });

  it('throws on challenge message mismatch', async () => {
    await generateChallenge(walletAddress);
    await expect(
      verifySignature(walletAddress, 'tampered message', 'c2lnbg==')
    ).rejects.toThrow('Challenge message mismatch');
  });

  it('returns false for a signature from a different keypair', async () => {
    const challenge = await generateChallenge(walletAddress);
    const otherKeypair = Keypair.random();
    const wrongSignature = otherKeypair.sign(Buffer.from(challenge, 'utf8')).toString('base64');
    const result = await verifySignature(walletAddress, challenge, wrongSignature);
    expect(result).toBe(false);
  });

  it('consumes the challenge on a failed attempt (wrong signature)', async () => {
    const challenge = await generateChallenge(walletAddress);
    const wrongSignature = Keypair.random().sign(Buffer.from(challenge, 'utf8')).toString('base64');

    await verifySignature(walletAddress, challenge, wrongSignature);

    // Second attempt with the correct signature must fail — challenge is gone
    const correctSignature = signMessage(challenge);
    await expect(
      verifySignature(walletAddress, challenge, correctSignature)
    ).rejects.toThrow('Challenge not found or expired');
  });

  it('throws on replay of a used nonce', async () => {
    const challenge = await generateChallenge(walletAddress);
    const signature = signMessage(challenge);

    // First use succeeds
    const first = await verifySignature(walletAddress, challenge, signature);
    expect(first).toBe(true);

    // Manually re-insert the challenge to simulate a replay attempt
    // (in practice the challenge is gone, but we test the nonce guard directly)
    const nonce = challenge.match(/Nonce: ([a-f0-9]+)/)?.[1]!;
    const timestamp = parseInt(challenge.match(/Timestamp: (\d+)/)?.[1]!);
    const challengeKey = `auth:challenge:${walletAddress}`;
    mockRedis.__store.set(
      challengeKey,
      JSON.stringify({ nonce, message: challenge, timestamp })
    );

    await expect(
      verifySignature(walletAddress, challenge, signature)
    ).rejects.toThrow('Challenge nonce has already been used');
  });

  it('throws when the embedded timestamp is too old', async () => {
    const challenge = await generateChallenge(walletAddress);
    const signature = signMessage(challenge);

    // Backdate the stored timestamp by 6 minutes
    const nonce = challenge.match(/Nonce: ([a-f0-9]+)/)?.[1]!;
    const staleTimestamp = Date.now() - 6 * 60 * 1000;
    const challengeKey = `auth:challenge:${walletAddress}`;
    mockRedis.__store.set(
      challengeKey,
      JSON.stringify({ nonce, message: challenge, timestamp: staleTimestamp })
    );

    await expect(
      verifySignature(walletAddress, challenge, signature)
    ).rejects.toThrow('Challenge has expired');
  });
});

describe('issueJwt / verifyJwt', () => {
  it('issues a JWT that decodes to the wallet address', () => {
    const token = issueJwt(walletAddress);
    const payload = verifyJwt(token);
    expect(payload.sub).toBe(walletAddress);
  });
});

describe('refresh tokens', () => {
  it('creates a refresh-token record and returns a raw token', async () => {
    mockRefreshToken.create.mockResolvedValue({});

    const rawToken = await issueRefreshToken(walletAddress);

    expect(rawToken).toMatch(/^[a-f0-9]{80}$/);
    expect(mockRefreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tokenHash: expect.any(String),
        walletAddress,
        familyId: expect.any(String),
        expiresAt: expect.any(Date),
      }),
    });
  });

  it('uses the supplied family id when issuing a token', async () => {
    mockRefreshToken.create.mockResolvedValue({});

    await issueRefreshToken(walletAddress, 'family-123');

    expect(mockRefreshToken.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ familyId: 'family-123' }),
    });
  });

  it('rejects an unknown refresh token', async () => {
    mockRefreshToken.findUnique.mockResolvedValue(null);

    await expect(rotateRefreshToken('unknown-token')).rejects.toThrow(
      'Invalid refresh token.'
    );
  });

  it('rejects a revoked refresh token', async () => {
    mockRefreshToken.findUnique.mockResolvedValue({
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
      used: false,
    });

    await expect(rotateRefreshToken('revoked-token')).rejects.toThrow(
      'Refresh token has been revoked.'
    );
  });

  it('rejects an expired refresh token', async () => {
    mockRefreshToken.findUnique.mockResolvedValue({
      revokedAt: null,
      expiresAt: new Date(Date.now() - 60_000),
      used: false,
    });

    await expect(rotateRefreshToken('expired-token')).rejects.toThrow(
      'Refresh token has expired.'
    );
  });

  it('revokes the family and rejects reused refresh tokens', async () => {
    mockRefreshToken.findUnique.mockResolvedValue({
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      used: true,
      familyId: 'family-reuse',
    });
    mockRefreshToken.updateMany.mockResolvedValue({ count: 2 });

    await expect(rotateRefreshToken('reused-token')).rejects.toThrow(
      'Refresh token reuse detected. All sessions invalidated.'
    );
    expect(mockRefreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'family-reuse', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('rotates a valid token and issues an access token', async () => {
    mockRefreshToken.findUnique.mockResolvedValue({
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
      used: false,
      familyId: 'family-valid',
      walletAddress,
    });
    mockRefreshToken.update.mockResolvedValue({});
    mockRefreshToken.create.mockResolvedValue({});

    const result = await rotateRefreshToken('valid-token');

    expect(result.accessToken).toBeTruthy();
    expect(result.refreshToken).toMatch(/^[a-f0-9]{80}$/);
    expect(mockRefreshToken.update).toHaveBeenCalledWith({
      where: { tokenHash: expect.any(String) },
      data: { used: true },
    });
  });

  it('revokes all sessions for a wallet', async () => {
    mockRefreshToken.updateMany.mockResolvedValue({ count: 3 });

    await revokeAllSessions(walletAddress);

    expect(mockRefreshToken.updateMany).toHaveBeenCalledWith({
      where: { walletAddress, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('revokes a device family only when the token exists', async () => {
    mockRefreshToken.findUnique.mockResolvedValue({
      familyId: 'family-device',
    });
    mockRefreshToken.updateMany.mockResolvedValue({ count: 1 });

    await revokeSession('device-token');

    expect(mockRefreshToken.updateMany).toHaveBeenCalledWith({
      where: { familyId: 'family-device', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('does nothing when a device token does not exist', async () => {
    mockRefreshToken.findUnique.mockResolvedValue(null);

    await expect(revokeSession('missing-token')).resolves.toBeUndefined();
    expect(mockRefreshToken.updateMany).not.toHaveBeenCalled();
  });
});
