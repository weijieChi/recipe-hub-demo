import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import express, { type RequestHandler, type Request, type Response, type NextFunction } from 'express';
import morgan from 'morgan';
import type { AppLogger } from './shared/logging/logger.js';

interface Dependencies {
  logger: AppLogger;
  routes?: RequestHandler;
  ready?: () => boolean;
}

export function createApp({ logger, routes, ready }: Dependencies) {
  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('X-Request-Id', randomUUID());
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    next();
  });
  app.use(morgan<Request, Response>((tokens, req, res) => {
    logger.info('http.request', {
      requestId: res.getHeader('X-Request-Id'),
      method: req.method,
      path: req.originalUrl.split('?')[0],
      status: res.statusCode,
      durationMs: Number(tokens['total-time']?.(req, res) ?? 0),
    });
    return null;
  }));
  app.use(cookieParser());
  app.get('/healthz', (_req, res) => {
    res.set('Cache-Control', 'no-store').sendStatus(ready?.() ? 200 : 503);
  });
  if (routes) app.use(routes);

  function respond(req: Request, res: Response, status: 404 | 500) {
    const requestId = res.getHeader('X-Request-Id');
    const code = status === 404 ? 'ROUTE_NOT_FOUND' : 'INTERNAL_SERVER_ERROR';
    const message = status === 404 ? '找不到頁面或資源' : '伺服器內部錯誤';
    res.status(status).set('Cache-Control', 'no-store');
    if (/^\/api(?:\/|$)/i.test(req.path)) {
      res.json({ code, message, requestId });
    } else {
      res.type('text').send(message);
    }
  }

  app.use((req, res) => { respond(req, res, 404); });
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    logger.error('http.error', { requestId: res.getHeader('X-Request-Id') });
    if (res.headersSent) {
      next(new Error('Response already started'));
      return;
    }
    respond(req, res, 500);
  });
  return app;
}
