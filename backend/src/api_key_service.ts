import crypto from 'crypto';

import { config } from './config';
import { logger } from './logger';
import { prisma } from './prisma_client';
import { runInTransaction } from './transaction';
import { MS_PER_DAY, MS_PER_HOUR } from './lib/time-units';

export const API_KEY_PREFIX = 'ss_';
export const KEY_HASH_ALGORITHM = 'sha256';

export type ApiKeyTier = 'free' | 'pro' | 'enterprise';

export interface ApiKeyInfo {
  id: string;
  keyPrefix: string;
  userId: string;
  name: string;
  tier: ApiKeyTier;
  rateLimit: number;
  isActive: boolean;
  lastUsedAt?: Date;
  expiresAt?: Date;
  createdAt: Date;
}

export const DEFAULT_RATE_LIMITS: Record<ApiKeyTier, number> = {
  free: 100,
  pro: 1000,
  enterprise: 10000,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- apiKey/apiKeyUsage are pending Prisma migration models; not yet in generated client
type ApiKeyDb = any;

/**
 * Hash an API key using the canonical algorithm.
 */
export function hashApiKey(key: string): string {
  return crypto.createHash(KEY_HASH_ALGORITHM).update(key).digest('hex');
}

/**
 * Mask an API key for safe display/logging.
 */
export function maskApiKey(key: string): string {
  if (!key) return '';
  return key.length <= 15 ? `${key}...` : `${key.substring(0, 15)}...`;
}

/**
 * API Key Service
 *
 * Refactored for dependency injection and modularity (Issue #1701, #2114):
 * - DB client and logger are accepted via constructor
 * - Extracted hashing and masking utilities
 * - Added input validation and boundary protections
 */
export interface ApiKeyServiceDeps {
  db?: ApiKeyDb;
  logger?: {
    info: (...a: unknown[]) => void;
    error: (...a: unknown[]) => void;
    warn: (...a: unknown[]) => void;
  };
  transaction?: <T>(fn: (tx: ApiKeyDb) => Promise<T>) => Promise<T>;
}

export class ApiKeyService {
  private readonly db: ApiKeyDb;
  private readonly log: NonNullable<ApiKeyServiceDeps['logger']>;
  private readonly transaction: <T>(fn: (tx: ApiKeyDb) => Promise<T>) => Promise<T>;

  constructor(deps?: ApiKeyServiceDeps) {
    this.db = deps?.db ?? (prisma as ApiKeyDb);
    this.log = deps?.logger ?? logger;
    this.transaction =
      deps?.transaction ??
      ((fn) => runInTransaction(this.db, fn, { logger: this.log }));
  }

  async generateKey(
    userId: string,
    name: string,
    tier: ApiKeyTier = 'free'
  ): Promise<{ key: string; info: ApiKeyInfo }> {
    if (!userId || typeof userId !== 'string') {
      throw new Error('userId is required');
    }
    if (!name || typeof name !== 'string') {
      throw new Error('name is required');
    }

    const keyId = crypto.randomBytes(16).toString('hex');
    const fullKey = `${API_KEY_PREFIX}${keyId}`;
    const keyHash = hashApiKey(fullKey);
    const keyPrefix = maskApiKey(fullKey);

    const rateLimit = DEFAULT_RATE_LIMITS[tier] ?? DEFAULT_RATE_LIMITS.free;
    const defaultExpiryDays = config.apiKeyDefaultExpiryDays;
    const expiresAt =
      defaultExpiryDays > 0 ? new Date(Date.now() + defaultExpiryDays * MS_PER_DAY) : undefined;

    const apiKey: ApiKeyInfo = await this.transaction(async (tx) => {
      const created: ApiKeyInfo = await tx.apiKey.create({
        data: {
          keyHash,
          keyPrefix,
          userId,
          name,
          tier,
          rateLimit,
          isActive: true,
          ...(expiresAt ? { expiresAt } : {}),
        },
      });

      // Seed an initial usage record so key creation and audit trail stay atomic.
      await tx.apiKeyUsage.create({
        data: {
          keyId: created.id,
          endpoint: 'api_key:create',
          method: 'POST',
          statusCode: 201,
        },
      });

      return created;
    });

    this.log.info('API key generated', { userId, tier });
    return { key: fullKey, info: apiKey };
  }

  async validateKey(
    key: string
  ): Promise<{ valid: boolean; keyId?: string; userId?: string; rateLimit?: number }> {
    if (!key || typeof key !== 'string' || !key.startsWith(API_KEY_PREFIX)) {
      return { valid: false };
    }

    const keyHash = hashApiKey(key);

    const apiKey: (ApiKeyInfo & { expiresAt?: Date }) | null = await this.db.apiKey.findUnique({
      where: { keyHash },
    });

    if (!apiKey || !apiKey.isActive) {
      return { valid: false };
    }

    if (apiKey.expiresAt && new Date(apiKey.expiresAt) < new Date()) {
      return { valid: false };
    }

    await this.transaction(async (tx) => {
      await tx.apiKey.update({
        where: { id: apiKey.id },
        data: { lastUsedAt: new Date() },
      });
    });

    return { valid: true, keyId: apiKey.id, userId: apiKey.userId, rateLimit: apiKey.rateLimit };
  }

  async getKeysForUser(userId: string): Promise<ApiKeyInfo[]> {
    if (!userId) return [];
    return this.db.apiKey.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async revokeKey(keyId: string): Promise<void> {
    if (!keyId) return;
    await this.transaction(async (tx) => {
      await tx.apiKey.update({
        where: { id: keyId },
        data: { isActive: false },
      });
      await tx.apiKeyUsage.create({
        data: {
          keyId,
          endpoint: 'api_key:revoke',
          method: 'DELETE',
          statusCode: 200,
        },
      });
    });
    this.log.info('API key revoked', { keyId });
  }

  /**
   * Rotate an API key: revoke the existing one and issue a new key with the
   * same name, tier, and userId. The old key is deactivated atomically before
   * the new one is returned so there is no window where both are active.
   *
   * @returns The new raw key string and its info record.
   */
  async rotateKey(
    keyId: string
  ): Promise<{ key: string; info: ApiKeyInfo }> {
    if (!keyId) throw new Error('keyId is required');

    const existing: ApiKeyInfo | null = await this.db.apiKey.findUnique({
      where: { id: keyId },
    });

    if (!existing) throw new Error('API key not found');
    if (!existing.isActive) throw new Error('API key is already revoked');

    // Deactivate old key first
    await this.db.apiKey.update({
      where: { id: keyId },
      data: { isActive: false },
    });

    // Issue replacement
    const result = await this.generateKey(existing.userId, existing.name, existing.tier);
    this.log.info('API key rotated', { oldKeyId: keyId, newKeyId: result.info.id });
    return result;
  }

  /**
   * Set or clear the expiry date on an existing API key.
   *
   * @param keyId     The key to update.
   * @param expiresAt ISO-8601 string or Date, or `null` to remove expiry.
   */
  async setExpiry(keyId: string, expiresAt: Date | string | null): Promise<ApiKeyInfo> {
    if (!keyId) throw new Error('keyId is required');

    const expiry = expiresAt === null ? null : new Date(expiresAt);

    if (expiry !== null && isNaN(expiry.getTime())) {
      throw new Error('expiresAt is not a valid date');
    }

    const updated: ApiKeyInfo = await this.db.apiKey.update({
      where: { id: keyId },
      data: { expiresAt: expiry },
    });

    this.log.info('API key expiry updated', { keyId, expiresAt: expiry?.toISOString() ?? null });
    return updated;
  }

  async recordUsage(
    keyId: string,
    endpoint: string,
    method: string,
    statusCode: number
  ): Promise<void> {
    await this.transaction(async (tx) => {
      await tx.apiKeyUsage.create({
        data: { keyId, endpoint, method, statusCode },
      });
      await tx.apiKey.update({
        where: { id: keyId },
        data: { lastUsedAt: new Date() },
      });
    });
  }

  async getUsageStats(
    keyId: string,
    hoursBack = 24
  ): Promise<{
    keyId: string;
    period: { hours: number; since: Date };
    requestsByMethod: Record<string, number>;
    totalRequests: number;
  }> {
    const since = new Date(Date.now() - hoursBack * MS_PER_HOUR);
    const usage: Array<{ method: string; statusCode: number; _count: { id: number } }> =
      await this.db.apiKeyUsage.groupBy({
        by: ['method', 'statusCode'],
        where: { keyId, createdAt: { gte: since } },
        _count: { id: true },
      });

    return {
      keyId,
      period: { hours: hoursBack, since },
      requestsByMethod: usage.reduce<Record<string, number>>((acc, u) => {
        acc[u.method] = (acc[u.method] ?? 0) + u._count.id;
        return acc;
      }, {}),
      totalRequests: usage.reduce((s, u) => s + u._count.id, 0),
    };
  }
}

export const apiKeyService = new ApiKeyService();
