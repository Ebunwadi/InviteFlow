import { randomUUID } from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';

/**
 * Minimal structured operational logging. Never log URLs: /invite/:token and
 * query strings can contain private credentials. Avoid headers, bodies, IPs,
 * emails and full exception objects for the same reason.
 */
export function requestLogging(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header('x-request-id');
  const requestId = incoming && /^[a-f0-9-]{36}$/i.test(incoming)
    ? incoming : randomUUID();
  const start = performance.now();
  res.setHeader('X-Request-Id', requestId);
  // API responses may include guest names, private RSVP data and sessions.
  // Never allow shared caches to store these responses.
  res.setHeader('Cache-Control', 'private, no-store');
  res.once('finish', () => {
    const elapsedMs = Math.round(performance.now() - start);
    // Health probes are frequent, so only log them on errors.
    if (req.path.startsWith('/api/v1/health/') && res.statusCode < 500) return;
    process.stdout.write(JSON.stringify({
      event: 'http_request', requestId,
      method: req.method, status: res.statusCode, elapsedMs,
    }) + '\n');
  });
  next();
}
