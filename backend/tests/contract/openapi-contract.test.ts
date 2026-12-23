/**
 * API contract tests against `backend/openapi.yaml` (Issue #2271).
 *
 * Each covered operation is exercised through supertest against the real
 * route handlers, and the response body is validated against the schema
 * the spec documents for that status code. Any drift — a renamed or
 * dropped field, a wrong type, a value outside a documented enum, or an
 * undocumented status code — fails the suite with the offending schema
 * reference and Ajv errors.
 *
 * Covered operations (extend COVERED_OPERATIONS when adding endpoints —
 * the unit suite in openapi.test.ts asserts every entry exists in the
 * spec, so the list cannot silently rot):
 *   GET /healthz   (flat probe body, documented envelope exception)
 *   GET /readyz    (200 ready + 503 not_ready, same schema)
 *   GET /health/live + /health/ready aliases (same handlers/schemas)
 *
 * NOTE: the versioned routers (/api/v1/*) are intentionally not mounted
 * here yet — on main they fail to load (`src/routes/v1.ts` imports
 * non-existent modules such as `../modules/users/admin_service`, and the
 * matching legacy suite src/tests/health.test.ts cannot run either).
 * Mount them here once that pre-existing breakage is fixed.
 *
 * Run locally: `npm run test:contract` (no database or Docker required).
 */
import express from 'express';
import request from 'supertest';

import { createHealthRouter } from '../../src/routes/health';
import { loadValidator } from './openapi';

import type { OpenApiValidator, OperationRef } from './openapi';

const HEALTHZ: OperationRef = { path: '/healthz', method: 'get' };
const READYZ: OperationRef = { path: '/readyz', method: 'get' };

const COVERED_OPERATIONS: OperationRef[] = [HEALTHZ, READYZ];

const up = (latencyMs = 1) => ({ up: true, latencyMs });
const down = (error: string) => ({ up: false, latencyMs: 1, error });

function buildApp(checkDatabase: () => Promise<ReturnType<typeof up>>) {
  const app = express();
  app.use(express.json());
  app.use(
    createHealthRouter({
      checkDatabase,
      checkRpc: async () => up(),
    }),
  );
  return app;
}

describe('OpenAPI contract: covered operations exist in the spec', () => {
  const validator: OpenApiValidator = loadValidator();

  it.each(COVERED_OPERATIONS.map((op) => [`${op.method.toUpperCase()} ${op.path}`, op] as const))(
    'documents a JSON response schema for %s',
    (_label, operation) => {
      const outcome = validator.validate(operation, 200, {});
      // {} fails schemas with required fields, but must NOT fail with
      // "no application/json response schema documented".
      expect(outcome.errors.join('\n')).not.toMatch(/no application\/json response schema documented/);
    },
  );
});

describe('OpenAPI contract: live responses match the documented schema', () => {
  let validator: OpenApiValidator;

  beforeAll(() => {
    validator = loadValidator();
  });

  it('GET /healthz (200) matches LivenessResponse', async () => {
    const res = await request(buildApp(async () => up())).get('/healthz');
    expect(res.status).toBe(200);
    validator.assertValid(HEALTHZ, res.status, res.body);
  });

  it('GET /readyz (200) matches ReadinessResponse when dependencies are up', async () => {
    const res = await request(buildApp(async () => up())).get('/readyz');
    expect(res.status).toBe(200);
    validator.assertValid(READYZ, res.status, res.body);
  });

  it('GET /readyz (503) matches ReadinessResponse when a dependency is down', async () => {
    const res = await request(buildApp(async () => down('db down (contract test)'))).get('/readyz');
    expect(res.status).toBe(503);
    validator.assertValid(READYZ, res.status, res.body);
  });

  it('GET /health/live alias returns the LivenessResponse shape', async () => {
    const res = await request(buildApp(async () => up())).get('/health/live');
    expect(res.status).toBe(200);
    validator.assertValid(HEALTHZ, res.status, res.body);
  });

  it('GET /health/ready alias returns the ReadinessResponse shape', async () => {
    const res = await request(buildApp(async () => up())).get('/health/ready');
    expect(res.status).toBe(200);
    validator.assertValid(READYZ, res.status, res.body);
  });
});
