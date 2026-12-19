import { IpfsClient } from './client';
import { PinningQueue } from './pinning_queue';
import { PinningService } from './pinning_service';
import { logger } from '../logger';
import { config } from '../config';
import { cacheService, CacheNamespace } from '../cacheMiddleware';

const METADATA_CID_PREFIX = 'ipfs:group:cid';
const METADATA_CACHE_PREFIX = 'ipfs:group:cache';
const METADATA_CACHE_TTL = config.cache.groupMetadataTtlSeconds;

export interface GroupMetadata {
  name?: string;
  description?: string;
  image_url?: string;
  updated_at?: number;
  updated_by?: string;
  version?: number;
}

export class GroupMetadataCache {
  private ipfs: IpfsClient;
  private pinning: PinningService;

  constructor(ipfs?: IpfsClient, pinning?: PinningService) {
    this.ipfs = ipfs ?? new IpfsClient();
    this.pinning = pinning ?? new PinningService(this.ipfs);
  }

  async cacheMetadata(
    groupId: string,
    contractId: string,
    metadata: GroupMetadata
  ): Promise<string> {
    const payload = {
      ...metadata,
      updated_at: metadata.updated_at ?? Math.floor(Date.now() / 1000),
      version: metadata.version ?? 1,
    };

    const payloadJson = JSON.stringify(payload);
    const result = await this.ipfs.add(payloadJson, `group-${groupId}-metadata.json`);

    await cacheService.set(
      CacheNamespace.GroupMetadataCid,
      `${contractId}:${groupId}`,
      result.cid
    );
    await cacheService.set(
      CacheNamespace.GroupMetadata,
      `${contractId}:${groupId}`,
      payload,
      METADATA_CACHE_TTL
    );

    await this.pinning.pinContent(result.cid, groupId, contractId, 0);

    logger.info('Group metadata cached to IPFS', {
      groupId,
      contractId,
      cid: result.cid,
      size: result.size,
    });

    return result.cid;
  }

  async getCachedMetadata(
    groupId: string,
    contractId: string
  ): Promise<{ metadata: GroupMetadata | null; cid: string | null }> {
    const cached = await cacheService.get<GroupMetadata>(
      CacheNamespace.GroupMetadata,
      `${contractId}:${groupId}`
    );
    if (cached) {
      const cid = await cacheService.get<string>(
        CacheNamespace.GroupMetadataCid,
        `${contractId}:${groupId}`
      );
      return { metadata: cached, cid };
    }

    const cid = await cacheService.get<string>(
      CacheNamespace.GroupMetadataCid,
      `${contractId}:${groupId}`
    );
    if (!cid) return { metadata: null, cid: null };

    try {
      const raw = await this.ipfs.cat(cid);
      const metadata = JSON.parse(raw) as GroupMetadata;
      await cacheService.set(
        CacheNamespace.GroupMetadata,
        `${contractId}:${groupId}`,
        metadata,
        METADATA_CACHE_TTL
      );
      await this.pinning.recordAccess(cid);
      return { metadata, cid };
    } catch (err) {
      logger.error('Failed to fetch group metadata from IPFS', {
        groupId,
        contractId,
        cid,
        error: String(err),
      });
      return { metadata: null, cid };
    }
  }

  async invalidateMetadata(groupId: string, contractId: string): Promise<void> {
    const cid = await cacheService.get<string>(
      CacheNamespace.GroupMetadataCid,
      `${contractId}:${groupId}`
    );
    await cacheService.delete(CacheNamespace.GroupMetadata, `${contractId}:${groupId}`);

    if (cid) {
      await this.pinning.unpinContent(cid, groupId, contractId);
      await cacheService.delete(CacheNamespace.GroupMetadataCid, `${contractId}:${groupId}`);
    }

    logger.info('Group metadata cache invalidated', { groupId, contractId });
  }

  async getCid(groupId: string, contractId: string): Promise<string | null> {
    return cacheService.get<string>(CacheNamespace.GroupMetadataCid, `${contractId}:${groupId}`);
  }

  async getPinStatus(
    groupId: string,
    contractId: string
  ): Promise<{
    cid: string | null;
    pinned: boolean;
    accessCount: number;
    jobCount: number;
  }> {
    const cid = await this.getCid(groupId, contractId);
    if (!cid) {
      return { cid: null, pinned: false, accessCount: 0, jobCount: 0 };
    }

    const [pinned, accessCount, jobs] = await Promise.all([
      this.pinning.isPinned(cid),
      this.pinning.getAccessCount(cid),
      PinningQueue.getJobsByGroup(groupId),
    ]);

    return { cid, pinned, accessCount, jobCount: jobs.length };
  }

  async refreshAllPins(contractId: string): Promise<{ refreshed: number; failed: number }> {
    const entries = await cacheService.getNamespaceEntries<string>(
      CacheNamespace.GroupMetadataCid,
      `${contractId}:`
    );
    let refreshed = 0;
    let failed = 0;

    for (const { key, value: cid } of entries) {
      const groupId = key.slice(`${contractId}:`.length);
      if (cid) {
        try {
          await this.pinning.refreshPin(cid, groupId, contractId);
          refreshed++;
        } catch {
          failed++;
        }
      }
    }

    return { refreshed, failed };
  }
}
