/**
 * HTTP-level integration tests against the Testcontainers PostgreSQL
 * (Issue #2270): the main operational endpoints are exercised through
 * supertest with the REAL database probe, and the seeded fixtures are
 * asserted through the same repositories the routes use — so a green run
 * proves container, migrations, seed and endpoint wiring all agree.
 *
 * Skipped automatically when Docker / TEST_DATABASE_URL is unavailable
 * (see tests/helpers/describeDb.ts).
 */
import express from 'express';
import request from 'supertest';

import { prisma } from '../../src/prisma_client';
import { createDatabaseCheck, createHealthRouter } from '../../src/routes/health';
import { NotificationPreferenceRepository } from '../../src/modules/notifications/notification-preference.repository';
import { SEED_GROUP_ID, SEED_NOTIFICATION_PREFERENCES, SEED_USERS } from '../fixtures/seed';
import { describeDb } from '../helpers/describeDb';

const rpcUp = async () => ({ up: true, latencyMs: 1 });
const rpcDown = async () => ({ up: false, latencyMs: 1, error: 'RPC unavailable (test)' });

function buildApp(checkRpc: typeof rpcUp) {
  const app = express();
  app.use(express.json());
  app.use(
    createHealthRouter({
      checkDatabase: createDatabaseCheck(prisma),
      checkRpc,
    }),
  );
  return app;
}

describeDb('main endpoints against the test database', () => {
  it('GET /healthz returns the documented liveness shape', async () => {
    const res = await request(buildApp(rpcUp)).get('/healthz');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok' });
    expect(typeof res.body.uptimeSeconds).toBe('number');
    expect(typeof res.body.timestamp).toBe('string');
  });

  it('GET /readyz is ready when the seeded container database answers', async () => {
    const res = await request(buildApp(rpcUp)).get('/readyz');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ready');
    expect(res.body.checks.database.up).toBe(true);
    expect(res.body.checks.rpc.up).toBe(true);
  });

  it('GET /readyz returns 503 (same shape) when a dependency is down', async () => {
    const res = await request(buildApp(rpcDown)).get('/readyz');

    expect(res.status).toBe(503);
    expect(res.body.status).toBe('not_ready');
    expect(res.body.checks.database.up).toBe(true);
    expect(res.body.checks.rpc).toMatchObject({ up: false, error: expect.stringContaining('RPC unavailable') });
  });

  it('seed fixtures are visible through Prisma', async () => {
    await expect(prisma.user.count()).resolves.toBeGreaterThanOrEqual(SEED_USERS.length);
    await expect(
      prisma.user.findUnique({ where: { email: SEED_USERS[0].email } }),
    ).resolves.toMatchObject({ id: SEED_USERS[0].id, name: SEED_USERS[0].name });

    await expect(
      prisma.contractEvent.findFirst({ where: { eventType: 'group_created' } }),
    ).resolves.toMatchObject({
      contractId: expect.stringContaining('seed'),
      data: expect.objectContaining({ group_id: SEED_GROUP_ID }),
    });
  });

  it('seeded notification preferences round-trip through the repository', async () => {
    const repository = new NotificationPreferenceRepository(prisma);
    const seeded = SEED_NOTIFICATION_PREFERENCES[0];

    await expect(repository.findByUserId(seeded.userId)).resolves.toMatchObject({
      userId: seeded.userId,
      emailNotifications: seeded.emailNotifications,
      pushNotifications: seeded.pushNotifications,
      unsubscribeToken: seeded.unsubscribeToken,
    });
  });
});
