import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';

import type { Request, Response } from 'express';

import { config } from '../config';

export interface RequestContext {
  correlationId?: string;
  requestId?: string;
  traceId?: string;
  spanId?: string;
  method?: string;
  path?: string;
}

const requestContext = new AsyncLocalStorage<RequestContext>();

export function createCorrelationId(): string {
  return randomUUID();
}

export function runWithRequestContext<T>(context: RequestContext, callback: () => T): T {
  const correlationId = context.correlationId ?? context.requestId ?? createCorrelationId();
  return requestContext.run(
    {
      ...context,
      correlationId,
      requestId: context.requestId ?? correlationId,
    },
    callback
  );
}

export function getRequestContext(): RequestContext | undefined {
  return requestContext.getStore();
}

export function getCorrelationId(): string | undefined {
  const context = getRequestContext();
  return context?.correlationId ?? context?.requestId;
}

function firstHeaderValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value)) return value[0]?.trim() || undefined;
  return value?.trim() || undefined;
}

export function getRequestCorrelationId(req?: Request): string | undefined {
  const headerCorrelationId = firstHeaderValue(
    req?.headers?.[config.correlationIdHeader] as string | string[] | undefined
  );
  const headerRequestId = firstHeaderValue(
    req?.headers?.[config.requestIdHeader] as string | string[] | undefined
  );
  const responseHeader = req?.res?.getHeader?.(config.correlationIdHeader);
  const responseCorrelationId = firstHeaderValue(
    typeof responseHeader === 'string' || Array.isArray(responseHeader)
      ? responseHeader
      : undefined
  );

  return headerCorrelationId || headerRequestId || responseCorrelationId || getCorrelationId();
}

export function attachCorrelationId(req: Request, res: Response): string {
  const correlationId = getRequestCorrelationId(req) || createCorrelationId();
  res.setHeader(config.correlationIdHeader, correlationId);
  if (!res.getHeader(config.requestIdHeader)) {
    res.setHeader(config.requestIdHeader, correlationId);
  }
  return correlationId;
}

export function getPropagationHeaders(
  context: RequestContext | undefined = getRequestContext()
): Record<string, string> {
  if (!context) return {};
  const headers: Record<string, string> = {};
  const correlationId = context.correlationId ?? context.requestId;
  const requestId = context.requestId ?? correlationId;
  const traceId = context.traceId ?? correlationId;

  if (correlationId) headers[config.correlationIdHeader] = correlationId;
  if (requestId) headers[config.requestIdHeader] = requestId;
  if (traceId) headers[config.traceIdHeader] = traceId;
  if (context.spanId) headers[config.spanIdHeader] = context.spanId;
  return headers;
}
