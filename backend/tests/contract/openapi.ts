/**
 * OpenAPI contract validation helpers (Issue #2271).
 *
 * Loads `backend/openapi.yaml`, resolves the documented response schema for
 * an operation, and validates an actual response body with Ajv. A test that
 * asserts `valid === true` therefore fails on any drift between the running
 * code and the published spec: renamed/removed fields, wrong types, broken
 * enums, or a status code the spec does not document.
 *
 * Responses wrapped in the shared envelope (`{ data, meta?, errors? }`, see
 * src/lib/response-envelope.ts) are unwrapped before validation via
 * `unwrapEnvelope`; the flat operational probes (/healthz, /readyz) are
 * validated as-is, matching the documented envelope exception.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

import Ajv, { type ErrorObject, type ValidateFunction } from 'ajv';
import addFormats from 'ajv-formats';
import { load } from 'js-yaml';

export type OpenApiDocument = {
  openapi?: string;
  paths?: Record<string, Record<string, unknown>>;
  components?: { schemas?: Record<string, unknown> };
  [key: string]: unknown;
};

export interface OperationRef {
  /** Path template exactly as written in the spec, e.g. `/api/v1/health`. */
  path: string;
  /** Lowercase HTTP method, e.g. `get`. */
  method: string;
}

export interface ValidationOutcome {
  valid: boolean;
  errors: string[];
  /** Human-readable pointer to the schema that was applied. */
  schemaRef: string;
}

const BACKEND_ROOT = path.resolve(__dirname, '../..');
export const OPENAPI_PATH = path.join(BACKEND_ROOT, 'openapi.yaml');

export function loadOpenApiSpec(filePath: string = OPENAPI_PATH): OpenApiDocument {
  const raw = readFileSync(filePath, 'utf8');
  const parsed = load(raw) as OpenApiDocument | null;
  if (!parsed || typeof parsed !== 'object' || !parsed.paths) {
    throw new Error(`OpenAPI document at ${filePath} did not parse into an object with paths`);
  }
  return parsed;
}

/**
 * Returns the response schema object documented for `status` on an
 * operation, or undefined when the spec does not document that status
 * (which the contract tests treat as drift).
 */
export function getResponseSchema(
  spec: OpenApiDocument,
  operation: OperationRef,
  status: number,
): Record<string, unknown> | undefined {
  const pathItem = spec.paths?.[operation.path];
  const operationObject = pathItem?.[operation.method.toLowerCase()] as
    | { responses?: Record<string, { content?: Record<string, { schema?: unknown }> }> }
    | undefined;
  const response = operationObject?.responses?.[String(status)];
  const schema = response?.content?.['application/json']?.schema;
  return schema && typeof schema === 'object' ? (schema as Record<string, unknown>) : undefined;
}

/** Formats Ajv errors into compact, greppable strings. */
export function formatErrors(errors: ErrorObject[] | null | undefined): string[] {
  if (!errors) return [];
  return errors.map((error) => {
    const where = error.instancePath ? `${error.instancePath} ` : '';
    const params =
      error.keyword === 'required'
        ? `missing property '${(error.params as { missingProperty?: string }).missingProperty}'`
        : error.keyword === 'enum'
          ? `allowed: ${JSON.stringify((error.params as { allowedValues?: unknown[] }).allowedValues)}`
          : error.keyword === 'additionalProperties'
            ? `unexpected property '${(error.params as { additionalProperty?: string }).additionalProperty}'`
            : error.message ?? error.keyword;
    return `${where}${params}`;
  });
}

/**
 * Validates a response body against the schema documented for an operation.
 * Compiled validators are cached per (path, method, status).
 */
export class OpenApiValidator {
  private readonly ajv: Ajv;
  private readonly cache = new Map<string, ValidateFunction>();

  constructor(spec: OpenApiDocument) {
    this.spec = spec;
    this.ajv = new Ajv({ allErrors: true, strict: false });
    addFormats(this.ajv);
    // Register a clone of the whole document so internal
    // `$ref: '#/components/...'` pointers resolve during compilation, and
    // response-schema fragments can be compiled inside that document
    // (see validate()).
    const doc = structuredClone(spec) as Record<string, unknown>;
    doc.__contractFragment = {};
    this.ajv.addSchema(doc as never, 'openapi-doc');
    this.fragmentHost = doc;
  }

  private readonly spec: OpenApiDocument;
  private readonly fragmentHost: Record<string, unknown>;

  validate(operation: OperationRef, status: number, body: unknown): ValidationOutcome {
    const schemaRef = `${operation.method.toUpperCase()} ${operation.path} -> ${status}`;
    const schema = getResponseSchema(this.spec, operation, status);
    if (!schema) {
      return {
        valid: false,
        errors: [`no application/json response schema documented for ${schemaRef}`],
        schemaRef,
      };
    }

    const cacheKey = `${operation.path} ${operation.method.toLowerCase()} ${status}`;
    let validate = this.cache.get(cacheKey);
    if (!validate) {
      // Compile the fragment from inside the registered document so any
      // `$ref: '#/components/...'` inside it (directly, or nested under
      // allOf/properties) resolves against the document root.
      this.fragmentHost.__contractFragment = schema;
      validate = this.ajv.compile({ $ref: 'openapi-doc#/__contractFragment' } as never);
      this.cache.set(cacheKey, validate);
    }

    const valid = validate(body) as boolean;
    return {
      valid,
      errors: valid ? [] : formatErrors(validate.errors),
      schemaRef: typeof schema.$ref === 'string' ? schema.$ref : schemaRef,
    };
  }

  /** Throws (test-friendly) when the body drifts from the documented schema. */
  assertValid(operation: OperationRef, status: number, body: unknown): void {
    const outcome = this.validate(operation, status, body);
    if (!outcome.valid) {
      throw new Error(
        `OpenAPI contract drift for ${outcome.schemaRef}:\n` +
          outcome.errors.map((error) => `  - ${error}`).join('\n'),
      );
    }
  }
}

/**
 * Unwraps the standard envelope ({ data, ... }) when present; returns the
 * body unchanged for flat responses (health probes, error envelopes are
 * left alone because `data` is null there).
 */
export function unwrapEnvelope<T>(body: unknown): T | unknown {
  if (body !== null && typeof body === 'object' && !Array.isArray(body)) {
    const record = body as Record<string, unknown>;
    if ('data' in record && record.data !== null && record.data !== undefined) {
      return record.data as T;
    }
  }
  return body;
}

/** Convenience: load the repo spec and build a validator in one call. */
export function loadValidator(filePath?: string): OpenApiValidator {
  return new OpenApiValidator(loadOpenApiSpec(filePath));
}
