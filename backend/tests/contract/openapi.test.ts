/**
 * Unit tests for the OpenAPI validator itself (Issue #2271): proves the
 * harness fails on drift (missing required field, wrong enum value,
 * undocumented status) and passes on conforming bodies — i.e. the
 * contract suite cannot silently go green.
 */
import {
  OpenApiValidator,
  formatErrors,
  getResponseSchema,
  loadOpenApiSpec,
  unwrapEnvelope,
} from './openapi';

import type { OpenApiDocument } from './openapi';

const syntheticSpec: OpenApiDocument = {
  openapi: '3.0.3',
  paths: {
    '/things': {
      get: {
        responses: {
          '200': {
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/Thing' },
              },
            },
          },
        },
      },
    },
  },
  components: {
    schemas: {
      Thing: {
        type: 'object',
        required: ['status', 'count'],
        properties: {
          status: { type: 'string', enum: ['ok', 'ready'] },
          count: { type: 'number' },
          at: { type: 'string', format: 'date-time' },
        },
      },
    },
  },
};

describe('OpenApiValidator', () => {
  const validator = new OpenApiValidator(syntheticSpec);
  const op = { path: '/things', method: 'get' };

  it('accepts a conforming body', () => {
    const outcome = validator.validate(op, 200, {
      status: 'ok',
      count: 3,
      at: '2026-01-01T00:00:00.000Z',
    });
    expect(outcome.valid).toBe(true);
    expect(outcome.errors).toEqual([]);
    expect(outcome.schemaRef).toBe('#/components/schemas/Thing');
  });

  it('fails on drift: missing required field', () => {
    const outcome = validator.validate(op, 200, { status: 'ok' });
    expect(outcome.valid).toBe(false);
    expect(outcome.errors.join('\n')).toMatch(/count/);
  });

  it('fails on drift: value outside the documented enum', () => {
    const outcome = validator.validate(op, 200, { status: 'banana', count: 1 });
    expect(outcome.valid).toBe(false);
    expect(outcome.errors.join('\n')).toMatch(/allowed/);
  });

  it('fails on drift: wrong type and bad date-time format', () => {
    expect(validator.validate(op, 200, { status: 'ok', count: 'three' }).valid).toBe(false);
    expect(
      validator.validate(op, 200, { status: 'ok', count: 1, at: 'not-a-date' }).valid,
    ).toBe(false);
  });

  it('fails on drift: status code not documented for the operation', () => {
    const outcome = validator.validate(op, 418, { status: 'ok', count: 1 });
    expect(outcome.valid).toBe(false);
    expect(outcome.errors.join('\n')).toMatch(/no application\/json response schema documented/);
  });

  it('assertValid throws an actionable drift message', () => {
    expect(() => validator.assertValid(op, 200, { count: 1 })).toThrow(
      /OpenAPI contract drift for #\/components\/schemas\/Thing/,
    );
  });
});

describe('getResponseSchema', () => {
  it('returns undefined for unknown paths, methods and statuses', () => {
    expect(getResponseSchema(syntheticSpec, { path: '/nope', method: 'get' }, 200)).toBeUndefined();
    expect(getResponseSchema(syntheticSpec, { path: '/things', method: 'post' }, 200)).toBeUndefined();
    expect(getResponseSchema(syntheticSpec, { path: '/things', method: 'GET' }, 500)).toBeUndefined();
  });

  it('is case-insensitive on the method', () => {
    expect(getResponseSchema(syntheticSpec, { path: '/things', method: 'GET' }, 200)).toBeDefined();
  });
});

describe('unwrapEnvelope', () => {
  it('unwraps { data } envelopes', () => {
    expect(unwrapEnvelope({ data: { status: 'ok' }, meta: {} })).toEqual({ status: 'ok' });
  });

  it('leaves flat bodies and error envelopes untouched', () => {
    expect(unwrapEnvelope({ status: 'ok' })).toEqual({ status: 'ok' });
    expect(unwrapEnvelope({ data: null, errors: [] })).toEqual({ data: null, errors: [] });
    expect(unwrapEnvelope(null)).toBeNull();
    expect(unwrapEnvelope([1, 2])).toEqual([1, 2]);
  });
});

describe('formatErrors', () => {
  it('renders required-property errors readably', () => {
    const errors = formatErrors([
      {
        keyword: 'required',
        instancePath: '',
        schemaPath: '#/required',
        params: { missingProperty: 'status' },
        message: "must have required property 'status'",
      } as never,
    ]);
    expect(errors).toEqual(["missing property 'status'"]);
  });

  it('returns an empty list for null/undefined', () => {
    expect(formatErrors(null)).toEqual([]);
    expect(formatErrors(undefined)).toEqual([]);
  });
});

describe('loadOpenApiSpec (repository spec)', () => {
  const spec = loadOpenApiSpec();

  it('parses backend/openapi.yaml with the covered operations present', () => {
    expect(spec.paths).toBeDefined();
    expect(getResponseSchema(spec, { path: '/healthz', method: 'get' }, 200)).toBeDefined();
    expect(getResponseSchema(spec, { path: '/readyz', method: 'get' }, 503)).toBeDefined();
    expect(getResponseSchema(spec, { path: '/api/v1/health', method: 'get' }, 200)).toBeDefined();
  });

  it('keeps the documented component schemas the contract tests rely on', () => {
    const schemas = spec.components?.schemas ?? {};
    expect(schemas.LivenessResponse).toBeDefined();
    expect(schemas.ReadinessResponse).toBeDefined();
    expect(schemas.HealthResponse).toBeDefined();
    expect(schemas.DependencyStatus).toBeDefined();
  });
});
