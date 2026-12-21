import { EventEmitter } from 'events';
import { AddressInfo } from 'net';

import express from 'express';

import {
  requestBodyLimitMiddleware,
  requestLimitErrorMiddleware,
  requestTimeoutMiddleware,
} from '../middleware/request_limits';

describe('request limit middleware', () => {
  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns 504 when a route exceeds its timeout', async () => {
    jest.useFakeTimers();
    const res = new EventEmitter() as any;
    res.headersSent = false;
    res.status = jest.fn(() => res);
    res.json = jest.fn(() => {
      res.headersSent = true;
      return res;
    });
    const next = jest.fn();

    requestTimeoutMiddleware(50)({} as any, res, next);
    await jest.advanceTimersByTimeAsync(50);

    expect(next).toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(504);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'REQUEST_TIMEOUT',
        message: 'Request timed out',
      },
    });
  });

  it('returns 413 for an oversized JSON payload', async () => {
    const app = express();
    app.use(...requestBodyLimitMiddleware('1kb'));
    app.post('/test', (_req, res) => res.json({ ok: true }));
    app.use(requestLimitErrorMiddleware);

    const server = app.listen(0);
    try {
      const address = server.address() as AddressInfo;
      const response = await fetch(`http://127.0.0.1:${address.port}/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ value: 'x'.repeat(2_000) }),
      });

      expect(response.status).toBe(413);
      await expect(response.json()).resolves.toEqual({
        error: {
          code: 'REQUEST_TOO_LARGE',
          message: 'Request body exceeds the maximum allowed size',
        },
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve()))
      );
    }
  });
});
