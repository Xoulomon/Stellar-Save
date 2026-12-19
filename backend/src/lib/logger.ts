import winston from 'winston';

import 'winston-daily-rotate-file';
import { config } from '../config';
import { attachCorrelationId, getCorrelationId } from './requestContext';

import type { Request, Response, NextFunction } from 'express';

// ── Winston logger with JSON formatter and daily log rotation ─────────────────

const SENSITIVE_KEY_REGEX =
  /(secret|authorization|password|passwd|token|api_?key|private_?key|seed|credential|mnemonic|session|cookie|signature|email|e_?mail|phone|mobile|wallet|address|ssn|credit_?card|card_?number)/i;

/** Keys whose values are PII and should be redacted even when nested in arrays. */
const PII_KEY_REGEX = /(email|e_?mail|phone|mobile|wallet|address|ssn|credit_?card|card_?number)/i;

const EMAIL_VALUE_REGEX = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const PHONE_VALUE_REGEX = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const WALLET_VALUE_REGEX = /\bG[A-Z2-7]{55}\b/g;

/**
 * Redact PII patterns embedded in free-form string values (emails, phone
 * numbers, Stellar wallet addresses) so they never leak into log lines.
 */
export function redactPiiString(value: string): string {
  return value
    .replace(EMAIL_VALUE_REGEX, '[REDACTED_EMAIL]')
    .replace(WALLET_VALUE_REGEX, '[REDACTED_WALLET]')
    .replace(PHONE_VALUE_REGEX, (match) => (match.replace(/\D/g, '').length >= 8 ? '[REDACTED_PHONE]' : match));
}

/**
 * Deeply redact sensitive keys (such as `secret`, `authorization`, private keys, etc.)
 * and PII (email, phone, wallet address) in metadata objects and wallet payloads
 * before logging. Recurses through nested objects and arrays.
 */
export function redactSensitive<T>(value: T, depth = 0): T {
  if (depth > 10 || value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return redactPiiString(value) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1)) as unknown as T;
  }
  if (
    typeof value === 'object' &&
    !(value instanceof Error) &&
    !(value instanceof Date) &&
    !(value instanceof RegExp)
  ) {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) {
      if (SENSITIVE_KEY_REGEX.test(k)) {
        result[k] = PII_KEY_REGEX.test(k) ? '[REDACTED_PII]' : '[REDACTED]';
      } else if (typeof v === 'object' && v !== null) {
        result[k] = redactSensitive(v, depth + 1);
      } else if (typeof v === 'string') {
        result[k] = redactPiiString(v);
      } else {
        result[k] = v;
      }
    }
    return result as unknown as T;
  }
  return value;
}

const redactFormat = winston.format((info) => redactSensitive(info))();

const jsonFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DDTHH:mm:ss.SSSZ' }),
  winston.format.errors({ stack: true }),
  winston.format((info) => {
    info['@timestamp'] = info.timestamp;
    const correlationId = getCorrelationId();
    if (correlationId) {
      // Always prefer the active request context id so every log line emitted
      // during a request is correlated, even if a caller passed a stale one.
      info.correlation_id = correlationId;
    } else if (info.correlation_id === undefined) {
      info.correlation_id = null;
    }
    return info;
  })(),
  redactFormat,
  winston.format.json()
);

const transports: winston.transport[] = [
  // Console transport (stdout/stderr)
  new winston.transports.Console({
    format: jsonFormat,
    stderrLevels: ['error'],
  }),
  // Rotating file transport — one file per day, keep 14 days
  new (
    winston.transports as unknown as { DailyRotateFile: new (opts: unknown) => winston.transport }
  ).DailyRotateFile({
    filename: 'logs/app-%DATE%.log',
    datePattern: 'YYYY-MM-DD',
    maxFiles: '14d',
    maxSize: '20m',
    format: jsonFormat,
    zippedArchive: true,
  }),
];

export const winstonLogger = winston.createLogger({
  level: config.logging.level,
  defaultMeta: { service: 'stellar-save-backend' },
  format: redactFormat,
  transports,
});

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LoggerLike {
  debug: (msg: unknown, ...rest: unknown[]) => void;
  info: (msg: unknown, ...rest: unknown[]) => void;
  warn: (msg: unknown, ...rest: unknown[]) => void;
  error: (msg: unknown, ...rest: unknown[]) => void;
}

export interface LoggerServiceOptions {
  level?: string;
  defaultMeta?: Record<string, unknown>;
  transports?: winston.transport[];
  winstonInstance?: winston.Logger;
}

/**
 * Injectable logger service wrapping Winston. Allows constructor injection of
 * a logger (or a custom Winston instance / transports) so services can be
 * mocked in tests without touching module-level singletons.
 */
export class LoggerService implements LoggerLike {
  private readonly instance: winston.Logger;

  constructor(options: LoggerServiceOptions = {}) {
    if (options.winstonInstance) {
      this.instance = options.winstonInstance;
    } else {
      this.instance = winston.createLogger({
        level: options.level ?? config.logging.level,
        defaultMeta: options.defaultMeta ?? { service: 'stellar-save-backend' },
        format: redactFormat,
        transports: options.transports ?? transports,
      });
    }
  }

  get winston(): winston.Logger {
    return this.instance;
  }

  private emit(level: LogLevel, msg: unknown, rest: unknown[]): void {
    const message =
      typeof msg === 'string'
        ? msg
        : msg instanceof Error
          ? (msg.stack ?? msg.message)
          : safeStringify(msg);
    this.instance.log(level, message, toMeta(rest));
  }

  debug(msg: unknown, ...rest: unknown[]): void {
    this.emit('debug', msg, rest);
  }

  info(msg: unknown, ...rest: unknown[]): void {
    this.emit('info', msg, rest);
  }

  warn(msg: unknown, ...rest: unknown[]): void {
    this.emit('warn', msg, rest);
  }

  error(msg: unknown, ...rest: unknown[]): void {
    this.emit('error', msg, rest);
  }
}

/** Factory for creating an injectable LoggerService. */
export function createLogger(options: LoggerServiceOptions = {}): LoggerService {
  return new LoggerService(options);
}

/**
 * Normalise an unknown thrown value into structured log fields.
 * Keeps `logger.error('...', errFields(err))` call sites terse.
 */
export function errFields(err: unknown): Record<string, unknown> {
  if (err instanceof Error) {
    return { error: err.message, stack: err.stack };
  }
  return { error: typeof err === 'string' ? err : safeStringify(err) };
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Coerce the trailing arguments of a `logger.*` call into a single structured
 * metadata object. This lets call sites use either the structured form
 * (`logger.info('msg', { a: 1 })`) or a console-style form
 * (`logger.error('msg', err)` / `logger.info('a', 'b')`) without losing JSON
 * structure in the emitted log line.
 */
function toMeta(rest: unknown[]): Record<string, unknown> | undefined {
  if (rest.length === 0) return undefined;
  let meta: Record<string, unknown> | undefined;
  if (rest.length === 1) {
    const [only] = rest;
    if (only === undefined || only === null) return undefined;
    if (only instanceof Error) meta = errFields(only);
    else if (typeof only === 'object') meta = only as Record<string, unknown>;
    else meta = { detail: only };
  } else {
    meta = {
      detail: rest.map((r) => (r instanceof Error ? (r.stack ?? r.message) : r)),
    };
  }
  return meta ? (redactSensitive(meta) as Record<string, unknown>) : undefined;
}

function emit(level: LogLevel, msg: unknown, rest: unknown[]): void {
  const rawMessage =
    typeof msg === 'string'
      ? msg
      : msg instanceof Error
        ? (msg.stack ?? msg.message)
        : safeStringify(msg);
  const message = redactPiiString(rawMessage);
  const meta = toMeta(rest);
  const correlationId = getCorrelationId();
  const enriched: Record<string, unknown> = {
    ...(meta ?? {}),
    ...(correlationId ? { correlation_id: correlationId } : {}),
  };
  winstonLogger.log(level, message, Object.keys(enriched).length > 0 ? enriched : undefined);
}

/**
 * Structured application logger. Prefer the `(message, fields)` form so log
 * aggregation can query on individual fields.
 *
 * Retained as a shim over the module-level Winston instance for backwards
 * compatibility; new code should prefer injecting a `LoggerService`.
 */
export const logger: LoggerLike = {
  debug: (msg: unknown, ...rest: unknown[]) => emit('debug', msg, rest),
  info: (msg: unknown, ...rest: unknown[]) => emit('info', msg, rest),
  warn: (msg: unknown, ...rest: unknown[]) => emit('warn', msg, rest),
  error: (msg: unknown, ...rest: unknown[]) => emit('error', msg, rest),
};

let consoleBridgeInstalled = false;

function formatConsoleArg(value: unknown): string {
  if (value instanceof Error) return value.stack || value.message;
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

/**
 * Safety net for third-party code (and any stragglers) that still call
 * `console.*` — routes them through Winston so nothing bypasses structured
 * logging. First-party code should import `logger` directly.
 */
function installConsoleBridge(): void {
  if (consoleBridgeInstalled) return;
  consoleBridgeInstalled = true;

  const bridge =
    (level: LogLevel) =>
    (...args: unknown[]) => {
      const [first, ...rest] = args;
      const message = [first, ...rest].map(formatConsoleArg).join(' ');
      emit(level, message, []);
    };

  /* eslint-disable no-console -- logger module: intentionally patches console */
  console.log = bridge('info');
  console.info = bridge('info');
  console.warn = bridge('warn');
  console.error = bridge('error');
  console.debug = bridge('debug');
  /* eslint-enable no-console */
}

if (config.nodeEnv !== 'test') {
  installConsoleBridge();
}

// ── Lazy prisma import — avoids circular dep (logger ← prisma_client ← logger) ─
type AuditPrisma = {
  auditLog: {
    create: (args: { data: Record<string, unknown> }) => Promise<unknown>;
  };
};

let _prisma: AuditPrisma | null = null;
let _prismaLoader: (() => Promise<AuditPrisma | null>) | null = null;

async function defaultPrismaLoader(): Promise<AuditPrisma | null> {
  try {
    const { prisma } = await import('../prisma_client');
    return prisma as unknown as AuditPrisma;
  } catch {
    // prisma_client unavailable; audit logging silently skipped
    return null;
  }
}

async function getPrisma(): Promise<AuditPrisma | null> {
  if (_prismaLoader) return _prismaLoader();
  if (!_prisma) {
    _prisma = await defaultPrismaLoader();
  }
  return _prisma;
}

/**
 * Override the Prisma loader used for audit logging (primarily for tests).
 * Pass `null` to restore the default lazy import.
 */
export function setAuditPrismaLoader(
  loader: (() => Promise<AuditPrisma | null>) | null
): void {
  _prismaLoader = loader;
  _prisma = null;
}

/** Extract wallet address from request (Authorization header or query param). */
function extractWallet(req: Request): string | null {
  const auth = req.headers['authorization'];
  if (auth && auth.startsWith('Wallet ')) return auth.slice(7).trim();
  const wallet = req.query['wallet'] || req.body?.wallet;
  return wallet ? String(wallet) : null;
}

/**
 * Express middleware — logs every request/response in JSON via Winston
 * and stores an audit record in the audit_logs table.
 *
 * Correlation-id assignment lives in `middleware/requestId.ts`; this
 * middleware reuses an already-attached id when present and falls back to
 * attaching one so it remains usable standalone. The request context
 * (AsyncLocalStorage) is owned by that middleware — this one only reads the
 * id via `getCorrelationId()` in the JSON formatter, so no second scope is
 * created here.
 */
export function requestLogger(req: Request, res: Response, next: NextFunction): void {
  return createRequestLogger()(req, res, next);
}

/**
 * Factory producing a request-logging middleware bound to an injected logger
 * (and optional Prisma audit client). Enables mocking in tests.
 */
export function createRequestLogger(
  log: LoggerLike = logger,
  prismaProvider?: () => Promise<AuditPrisma | null>
): (req: Request, res: Response, next: NextFunction) => void {
  const resolvePrisma = prismaProvider ?? getPrisma;

  return (req: Request, res: Response, next: NextFunction): void => {
    const start = Date.now();
    const correlationId = attachCorrelationId(req, res);

    res.on('finish', () => {
      const durationMs = Date.now() - start;
      const walletAddress = extractWallet(req);

      log.info('http request', {
      correlation_id: correlationId,
      method: req.method,
      path: req.path,
      status_code: res.statusCode,
      duration_ms: durationMs,
      wallet_address: walletAddress,
      user_agent: req.headers['user-agent'],
      ip: req.ip,
    });

      // Persist to audit_logs table (non-blocking)
      resolvePrisma()
        .then((prisma) => {
          if (prisma) {
            prisma.auditLog
              .create({
                data: {
                  walletAddress,
                  method: req.method,
                  path: req.path,
                  statusCode: res.statusCode,
                  durationMs,
                  ipAddress: req.ip || null,
                  userAgent: req.headers['user-agent'] || null,
                },
              })
              .catch(() => {
                /* non-blocking */
              });
          }
        })
        .catch(() => {
          /* non-blocking */
        });
    });

    next();
  };
}
