import { requestId } from './requestId';

import type { NextFunction, Request, Response } from 'express';

export {
  getCorrelationId,
  getRequestContext,
  runWithRequestContext,
  correlationHeaders,
  CORRELATION_HEADERS,
} from '../lib/requestContext';
export type { RequestContext } from '../lib/requestContext';

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  requestId(req, res, next);
}