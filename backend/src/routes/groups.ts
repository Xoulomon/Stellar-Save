import { Router } from 'express';

import { InMemoryGroupsRepository } from '../modules/groups/groups.repository';
import { GroupsService } from '../modules/groups/groups.service';
import { parseOffsetParams, paginateArray } from '../lib/pagination';
import { runInTransaction } from '../lib/transaction';
import { config } from '../config';
import { rateLimiter } from '../rate_limiter';
import { cacheService } from '../cacheMiddleware';
import { createEnvelope } from '../lib/response-envelope';

/**
 * Groups controller: request/response mapping only. No business rules and no
 * data access here, so the same behaviour is testable through GroupsService
 * without spinning up HTTP.
 *
 * Member lookups are batched inside GroupsService (single query per request),
 * so the router contract stays unchanged while avoiding N+1 queries.
 *
 * Multi-step writes are wrapped in `runInTransaction` so a failure part-way
 * through rolls back every write in the flow. Configuration is read from the
 * validated `config` module (no direct `process.env` access), and requests are
 * guarded by the unified rate limiter and served through the shared cache
 * abstraction.
 */
export function createGroupsRouter(
  service: GroupsService = new GroupsService(new InMemoryGroupsRepository())
): Router {
  const router = Router();

  router.get('/groups', async (req, res, next) => {
    try {
      const limitResult = await rateLimiter.consume(req, 'groups:list');
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
        res.status(429).json({ error: 'Too many requests' });
        return;
      }

      const cacheKey = `groups:list:${req.originalUrl}`;
      const cached = await cacheService.get(cacheKey);
      if (cached !== undefined) {
        res.json(cached);
        return;
      }

      const groups = await service.listGroupsWithMembers();
      const envelope = createEnvelope(groups);
      await cacheService.set(cacheKey, envelope, config.cacheTtlSeconds);
      res.json(envelope);
    } catch (error) {
      next(error);
    }
  });

  router.get('/groups/:id', async (req, res, next) => {
    try {
      const limitResult = await rateLimiter.consume(req, 'groups:get');
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
        res.status(429).json({ error: 'Too many requests' });
        return;
      }

      const cacheKey = `groups:get:${req.params.id}`;
      const cached = await cacheService.get(cacheKey);
      if (cached !== undefined) {
        res.json(cached);
        return;
      }

      const group = await service.getGroupByIdWithMembers(req.params.id);
      const envelope = createEnvelope(group);
      if (group !== undefined && group !== null) {
        await cacheService.set(cacheKey, envelope, config.cacheTtlSeconds);
      }
      res.json(envelope);
    } catch (error) {
      next(error);
    }
  });

  router.post('/groups', async (req, res, next) => {
    try {
      const limitResult = await rateLimiter.consume(req, 'groups:create');
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
        res.status(429).json({ error: 'Too many requests' });
        return;
      }

      const created = await runInTransaction(async (tx) => {
        const group = await service.createGroup(req.body, tx);
        await cacheService.invalidate('groups:list');
        return group;
      });

      res.status(201).json(created);
    } catch (error) {
      next(error);
    }
  });

  router.patch('/groups/:id', async (req, res, next) => {
    try {
      const limitResult = await rateLimiter.consume(req, 'groups:update');
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
        res.status(429).json({ error: 'Too many requests' });
        return;
      }

      const updated = await runInTransaction(async (tx) => {
        const group = await service.updateGroup(req.params.id, req.body, tx);
        await cacheService.invalidate(`groups:get:${req.params.id}`);
        await cacheService.invalidate('groups:list');
        return group;
      });

      res.json(updated);
    } catch (error) {
      next(error);
    }
  });

  router.delete('/groups/:id', async (req, res, next) => {
    try {
      const limitResult = await rateLimiter.consume(req, 'groups:delete');
      if (!limitResult.allowed) {
        res.setHeader('Retry-After', String(limitResult.retryAfterSeconds));
        res.status(429).json({ error: 'Too many requests' });
        return;
      }

      await runInTransaction(async (tx) => {
        await service.deleteGroup(req.params.id, tx);
        await cacheService.invalidate(`groups:get:${req.params.id}`);
        await cacheService.invalidate('groups:list');
      });

      res.status(204).send();
    } catch (error) {
      next(error);
    }
  });

  return router;
}