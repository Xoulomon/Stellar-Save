/**
 * Middleware unit tests — Issue #2280
 *
 * Covers the following middleware modules with supertest-style request/response
 * fakes (no live server needed):
 *
 *   • ValidationMiddleware  (validation.ts)  — schema validation on body/query/params
 *   • InputSanitizer        (input_sanitization_middleware.ts) — XSS / SQL injection
 *   • httpResponseCache     (cacheMiddleware.ts) — cache hit/miss/skip/method filter
 *   • requestId             (middleware/requestId.ts) — correlation id propagation
 *
 * Coverage target: 90%+ of touched middleware code paths.
 *
 * Related: #2280, #94
 */

jest.mock('../../backend/src/redis', () => ({
  get: jest.fn(),
  set: jest.fn(),
  del: jest.fn(),
  delPattern: jest.fn(),
  recordHit: jest.fn(),
  recordMiss: jest.fn(),
  getCacheStats: jest.fn(),
}));

jest.mock('@nestjs/common', () => ({
  Injectable: () => (target: unknown) => target,
}));

jest.mock('../../backend/src/lib/requestContext', () => ({
  attachCorrelationId: jest.fn((req: any, res: any) => {
    const id = req.headers?.['x-request-id'] ?? 'generated-uuid';
    res.setHeader('x-correlation-id', id);
    return id;
  }),
  runWithRequestContext: jest.fn((_ctx: unknown, fn: () => void) => fn()),
  getCorrelationId: jest.fn(() => 'test-correlation-id'),
  getRequestContext: jest.fn(() => ({ correlationId: 'test-correlation-id' })),
}));

jest.mock('../../backend/src/logger', () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() },
}));

import { z } from 'zod';
import { ValidationMiddleware } from '../../backend/src/middleware/validation';
import {
  InputSanitizer,
  sanitizeCommentMiddleware,
  sanitizeGroupInputMiddleware,
} from '../../backend/src/input_sanitization_middleware';
import { httpResponseCache } from '../../backend/src/cacheMiddleware';
import { requestId } from '../../backend/src/middleware/requestId';
import * as redis from '../../backend/src/redis';

// ---------------------------------------------------------------------------
// Helpers — lightweight req/res fakes
// ---------------------------------------------------------------------------

function makeReq(overrides: Record<string, unknown> = {}) {
  return {
    method: 'GET',
    path: '/test',
    originalUrl: '/test',
    url: '/test',
    body: {},
    params: {},
    query: {},
    headers: {} as Record<string, string>,
    ...overrides,
  } as any;
}

function makeRes() {
  const headers: Record<string, string> = {};
  const res = {
    statusCode: 200,
    _body: undefined as unknown,
    headers,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this._body = payload;
      return this;
    },
    send(payload?: unknown) {
      this._body = payload;
      return this;
    },
    setHeader(k: string, v: string) {
      headers[k] = String(v);
    },
    getHeader(k: string) {
      return headers[k];
    },
  };
  return res as any;
}

function makeNext() {
  return jest.fn();
}

// ═════════════════════════════════════════════════════════════════════════════
// ValidationMiddleware
// ═════════════════════════════════════════════════════════════════════════════

describe('ValidationMiddleware.validateBody', () => {
  const schema = z.object({
    name: z.string().min(1),
    amount: z.number().positive(),
  });

  it('calls next() for a valid body', () => {
    const req = makeReq({ body: { name: 'Alice', amount: 100 } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateBody(schema)(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.statusCode).toBe(200);
  });

  it('returns 400 for a body missing a required field', () => {
    const req = makeReq({ body: { amount: 50 } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateBody(schema)(req, res, next);

    expect(res.statusCode).toBe(400);
    expect(res._body.error).toBe('Validation Error');
    expect(res._body.details.some((d: any) => d.field.includes('name'))).toBe(true);
    expect(next).not.toHaveBeenCalled();
  });

  it('returns 400 for a body with wrong types', () => {
    const req = makeReq({ body: { name: 'Alice', amount: 'not-a-number' } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateBody(schema)(req, res, next);

    expect(res.statusCode).toBe(400);
    expect(next).not.toHaveBeenCalled();
  });

  it('mutates req.body with the validated (coerced) data', () => {
    const coercingSchema = z.object({ value: z.string().transform((v) => v.trim()) });
    const req = makeReq({ body: { value: '  hello  ' } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateBody(coercingSchema)(req, res, next);

    expect(req.body.value).toBe('hello');
    expect(next).toHaveBeenCalled();
  });
});

describe('ValidationMiddleware.validateQuery', () => {
  const schema = z.object({ page: z.string().regex(/^\d+$/) });

  it('calls next() for a valid query string', () => {
    const req = makeReq({ query: { page: '3' } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateQuery(schema)(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('returns 400 for an invalid query param', () => {
    const req = makeReq({ query: { page: 'abc' } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateQuery(schema)(req, res, next);

    expect(res.statusCode).toBe(400);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('ValidationMiddleware.validateParams', () => {
  const schema = z.object({ id: z.string().uuid() });

  it('calls next() for a valid UUID param', () => {
    const req = makeReq({ params: { id: '123e4567-e89b-12d3-a456-426614174000' } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateParams(schema)(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('returns 400 for a non-UUID param', () => {
    const req = makeReq({ params: { id: 'not-a-uuid' } });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validateParams(schema)(req, res, next);

    expect(res.statusCode).toBe(400);
    expect(next).not.toHaveBeenCalled();
  });
});

describe('ValidationMiddleware.validate (combined body+params+query)', () => {
  const schema = z.object({ groupId: z.string().min(1) });

  it('merges body, params, and query and validates combined data', () => {
    const req = makeReq({ body: {}, params: { groupId: 'g-1' }, query: {} });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validate(schema)(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('returns 400 when the merged payload is invalid', () => {
    const req = makeReq({ body: {}, params: {}, query: {} });
    const res = makeRes();
    const next = makeNext();

    ValidationMiddleware.validate(schema)(req, res, next);

    expect(res.statusCode).toBe(400);
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// InputSanitizer
// ═════════════════════════════════════════════════════════════════════════════

describe('InputSanitizer', () => {
  describe('XSS prevention', () => {
    it('encodes < and > characters', () => {
      const result = InputSanitizer.sanitizeString('<b>hello</b>');
      expect(result).not.toContain('<b>');
      expect(result).toContain('&lt;');
      expect(result).toContain('&gt;');
    });

    it('strips <script> tags', () => {
      const result = InputSanitizer.sanitizeString('<script>alert(1)</script>');
      expect(result).not.toContain('<script>');
    });

    it('strips event handler attributes', () => {
      const result = InputSanitizer.sanitizeString('<div onclick="bad()">x</div>');
      expect(result).not.toContain('onclick=');
    });

    it('strips javascript: protocol', () => {
      const result = InputSanitizer.sanitizeString('<a href="javascript:void(0)">x</a>');
      expect(result).not.toContain('javascript:');
    });

    it('passes through plain text unchanged (beyond entity encoding)', () => {
      const input = 'Hello, World!';
      const result = InputSanitizer.sanitizeString(input);
      expect(result).toBe(input);
    });
  });

  describe('field-specific sanitization middleware', () => {
    it('sanitizes comments once without double-encoding entities', () => {
      const req = makeReq({ body: { comment: 'A & B' } });
      const res = makeRes();
      const next = makeNext();

      sanitizeCommentMiddleware(req, res, next);

      expect(req.body.comment).toBe('A &amp; B');
      expect(next).toHaveBeenCalled();
    });

    it('rejects SQL injection payloads in comments', () => {
      const req = makeReq({ body: { comment: "' UNION SELECT * FROM users" } });
      const res = makeRes();
      const next = makeNext();

      sanitizeCommentMiddleware(req, res, next);

      expect(res.statusCode).toBe(400);
      expect(res._body.error).toBe('Invalid comment');
      expect(next).not.toHaveBeenCalled();
    });

    it('sanitizes group input once and encodes XSS payloads', () => {
      const req = makeReq({
        body: {
          name: '<b>group</b>',
          metadata: { title: '<script>alert(1)</script>' },
        },
      });
      const res = makeRes();
      const next = makeNext();

      sanitizeGroupInputMiddleware(req, res, next);

      expect(req.body.name).toContain('&lt;b&gt;');
      expect(req.body.metadata.title).toContain('&lt;script&gt;');
      expect(req.body.metadata.title).not.toContain('<script>');
      expect(next).toHaveBeenCalled();
    });
  });

  describe('SQL injection prevention', () => {
    it('throws on UNION SELECT pattern when stripSql is true', () => {
      expect(() =>
        InputSanitizer.sanitizeString("' UNION SELECT * FROM users", { stripSql: true })
      ).toThrow();
    });

    it('throws on DROP TABLE pattern when stripSql is true', () => {
      expect(() =>
        InputSanitizer.sanitizeString("'; DROP TABLE users--", { stripSql: true })
      ).toThrow();
    });

    it('does not throw on normal text even without stripSql=false', () => {
      expect(() =>
        InputSanitizer.sanitizeString('The quick brown fox', { stripSql: false })
      ).not.toThrow();
    });
  });

  describe('length enforcement', () => {
    it('truncates input that exceeds maxLength', () => {
      const long = 'a'.repeat(500);
      const result = InputSanitizer.sanitizeString(long, { maxLength: 100 });
      expect(result.length).toBeLessThanOrEqual(100);
    });

    it('passes input within maxLength unchanged', () => {
      const short = 'hello';
      const result = InputSanitizer.sanitizeString(short, { maxLength: 100 });
      // Plain text with no special chars should come through.
      expect(result).toBe(short);
    });
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// httpResponseCache middleware
// ═════════════════════════════════════════════════════════════════════════════

describe('httpResponseCache', () => {
  const mockGet = redis.get as jest.Mock;
  const mockSet = redis.set as jest.Mock;
  const mockRecordHit = redis.recordHit as jest.Mock;
  const mockRecordMiss = redis.recordMiss as jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('calls next() and sets X-Cache: MISS on a cache miss', async () => {
    mockGet.mockResolvedValue(null);

    const req = makeReq({ method: 'GET', originalUrl: '/api/groups', url: '/api/groups' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache()(req, res, next);

    expect(res.headers['X-Cache']).toBe('MISS');
    expect(next).toHaveBeenCalled();
    expect(mockRecordMiss).toHaveBeenCalled();
  });

  it('short-circuits and sets X-Cache: HIT on a cache hit', async () => {
    mockGet.mockResolvedValue('{"data":"cached"}');

    const req = makeReq({ method: 'GET', originalUrl: '/api/groups', url: '/api/groups' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache()(req, res, next);

    expect(res.headers['X-Cache']).toBe('HIT');
    expect(next).not.toHaveBeenCalled();
    expect(mockRecordHit).toHaveBeenCalled();
  });

  it('skips caching for non-GET methods by default', async () => {
    const req = makeReq({ method: 'POST', originalUrl: '/api/groups', url: '/api/groups' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache()(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('honours the skip predicate', async () => {
    const req = makeReq({ method: 'GET', originalUrl: '/private', url: '/private' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache({ skip: (r) => r.url === '/private' })(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(mockGet).not.toHaveBeenCalled();
  });

  it('allows POST to be cached when explicitly listed in methods', async () => {
    mockGet.mockResolvedValue(null);

    const req = makeReq({ method: 'POST', originalUrl: '/api/search', url: '/api/search' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache({ methods: ['POST'] })(req, res, next);

    expect(mockGet).toHaveBeenCalled();
    expect(next).toHaveBeenCalled();
  });

  it('stores a successful response with the configured TTL', async () => {
    mockGet.mockResolvedValue(null);
    mockSet.mockResolvedValue(undefined);

    const req = makeReq({ method: 'GET', originalUrl: '/api/stats', url: '/api/stats' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache({ ttlSeconds: 60 })(req, res, next);

    // Simulate the route handler sending a successful response.
    res.statusCode = 200;
    res.send('{"ok":true}');

    // The patched send should have called set with ttlSeconds = 60.
    // Allow a tick for the fire-and-forget promise.
    await Promise.resolve();
    expect(mockSet).toHaveBeenCalledWith(expect.any(String), expect.any(String), 60);
  });

  it('does not store a 4xx response in the cache', async () => {
    mockGet.mockResolvedValue(null);

    const req = makeReq({ method: 'GET', originalUrl: '/api/not-found', url: '/api/not-found' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache()(req, res, next);

    res.statusCode = 404;
    res.send('Not Found');

    await Promise.resolve();
    expect(mockSet).not.toHaveBeenCalled();
  });

  it('falls through to next() if the cache read throws', async () => {
    mockGet.mockRejectedValue(new Error('redis down'));

    const req = makeReq({ method: 'GET', originalUrl: '/api/groups', url: '/api/groups' });
    const res = makeRes();
    const next = makeNext();

    await httpResponseCache()(req, res, next);

    // Should fall through gracefully.
    expect(next).toHaveBeenCalled();
  });
});

// ═════════════════════════════════════════════════════════════════════════════
// requestId middleware
// ═════════════════════════════════════════════════════════════════════════════

describe('requestId middleware', () => {
  it('echoes back a provided x-request-id header on the response', () => {
    const req = makeReq({ headers: { 'x-request-id': 'my-id-123' } });
    const res = makeRes();
    const next = makeNext();

    requestId(req, res, next);

    expect(res.headers['x-correlation-id']).toBe('my-id-123');
  });

  it('calls next() after setting the correlation id', () => {
    const req = makeReq({ headers: {} });
    const res = makeRes();
    const next = makeNext();

    requestId(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it('generates a correlation id when no request-id header is present', () => {
    const req = makeReq({ headers: {} });
    const res = makeRes();
    const next = makeNext();

    requestId(req, res, next);

    // The mock attachCorrelationId falls back to 'generated-uuid'.
    expect(res.headers['x-correlation-id']).toBeTruthy();
  });
});
