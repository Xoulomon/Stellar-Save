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

export function getRequestCorrelationId(req?: Request): string | undefined {
  const headerCorrelationId =
    (req?.headers[config.correlationIdHeader] as string | undefined) ||
    (req?.headers[config.requestIdHeader] as string | undefined) ||
    (req?.res?.getHeader(config.correlationIdHeader) as string | undefined);

  return headerCorrelationId || getCorrelationId();
}

export function attachCorrelationId(req: Request, res: Response): string {
  const correlationId = getRequestCorrelationId(req) || createCorrelationId();
  res.setHeader(config.correlationIdHeader, correlationId);
  return correlationId;
}

export function getPropagationHeaders(
  context: RequestContext | undefined = getRequestContext()
): Record<string, string> {
  if (!context) return {};
  const headers: Record<string, string> = {};
  const requestId = context.requestId ?? context.correlationId;
  const traceId = context.traceId ?? context.correlationId;

  if (requestId) headers[config.requestIdHeader] = requestId;
  if (traceId) headers[config.traceIdHeader] = traceId;
  if (context.spanId) headers[config.spanIdHeader] = context.spanId;
  return headers;
}
