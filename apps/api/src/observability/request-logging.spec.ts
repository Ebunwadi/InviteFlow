import { EventEmitter } from 'node:events';
import { requestLogging } from './request-logging';
import type { Request, Response } from 'express';

describe('redacted request logging', () => {
  it('writes a correlation ID but never the private token or query string', () => {
    const emitter = new EventEmitter();
    const headers: Record<string, string> = {};
    const req = {
      method: 'GET',
      path: '/api/v1/invite/a-secret-token',
      originalUrl: '/api/v1/invite/a-secret-token?code=VERY-PRIVATE',
      header: () => undefined,
    } as unknown as Request;
    const res = Object.assign(emitter, {
      statusCode: 200,
      setHeader(name: string, value: string) { headers[name] = value; },
    }) as unknown as Response;
    const log = jest.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const next = jest.fn();
    try {
      requestLogging(req, res, next);
      emitter.emit('finish');
      expect(next).toHaveBeenCalledTimes(1);
      expect(headers['X-Request-Id']).toMatch(/^[0-9a-f-]{36}$/);
      const body = String(log.mock.calls[0][0]);
      expect(JSON.parse(body)).toMatchObject({ event: 'http_request', method: 'GET', status: 200 });
      expect(body).not.toContain('a-secret-token');
      expect(body).not.toContain('VERY-PRIVATE');
    } finally { log.mockRestore(); }
  });
});
