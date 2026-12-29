import express, { type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import { ApiError } from '../api/error.dto.js';

export function sameOrigin(expected: string): RequestHandler {
  return (req, _res, next) => {
    const origin = req.get('origin') ?? URL.parse(req.get('referer') ?? '')?.origin;
    if (expected === 'request-host') {
      // Direct Docker HTTP only. Never use forwarded headers for this decision.
      const host = req.get('host')?.toLowerCase() ?? '';
      const target = URL.parse(req.protocol + '://' + host);
      const defaultPort = req.secure ? ':443' : ':80';
      if (!target || (host !== target.host && host !== target.host + defaultPort)
        || origin !== target.origin) throw new ApiError('CSRF_FAILED');
    } else if (origin !== expected) throw new ApiError('CSRF_FAILED');
    next();
  };
}

const parser: RequestHandler = express.json({ limit: 256 * 1024 });
export const jsonBody: RequestHandler = (req, res, next) => {
  if (!req.is('application/json')) throw new ApiError('UNSUPPORTED_MEDIA_TYPE');
  parser(req, res, (error: unknown) => {
    if (!error) { next(); return; }
    const type = typeof error === 'object' && 'type' in error ? error.type : undefined;
    if (type === 'entity.too.large') { next(new ApiError('PAYLOAD_TOO_LARGE')); return; }
    if (type === 'charset.unsupported' || type === 'encoding.unsupported') {
      next(new ApiError('UNSUPPORTED_MEDIA_TYPE'));
      return;
    }
    next(new ApiError('VALIDATION_ERROR'));
  });
};

export function requestLimit(operationId: string) {
  const limit = operationId === 'refresh' ? 30 :
    ['login', 'register', 'changePassword'].includes(operationId) ? 10 : undefined;
  if (!limit) return;
  return rateLimit({
    windowMs: 60_000, limit, legacyHeaders: false, standardHeaders: 'draft-7',
    handler: (_req, _res, next) => { next(new ApiError('TOO_MANY_REQUESTS')); },
  });
}
