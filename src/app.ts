import { randomUUID } from 'node:crypto';
import cookieParser from 'cookie-parser';
import { engine } from 'express-handlebars';
import express, { type Request, type Response, type NextFunction } from 'express';
import swagger from 'swagger-ui-express';
import { createApi, type Api, type AuthHandlers } from './shared/api/register-api-route.js';
import { generateDocument } from './shared/api/openapi-document.js';
import { ApiError, errorResponse } from './shared/api/error.dto.js';
import morgan from 'morgan';
import type { AppLogger } from './shared/logging/logger.js';

interface Dependencies {
  pages?: express.Router;
  logger: AppLogger;
  register?: (api: Api) => void;
  origin: string;
  auth?: AuthHandlers;
  ready?: () => boolean;
}

/** 組裝 Express 中介層與路由，讓測試可以直接傳入應用程式而不必啟動固定連接埠。 */
export function createApp({ logger, register, origin, auth, ready, pages }: Dependencies) {
  const app = express();
  const render = engine();
  app.engine('handlebars', (file, options, callback) => {
    void render(file, options, callback).catch(callback);
  });
  app.set('view engine', 'handlebars');
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('X-Request-Id', randomUUID());
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    next();
  });
  // 只記錄路徑與請求識別碼，避免將查詢參數中的敏感資料寫入日誌。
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
  const api = createApi(origin, auth);
  register?.(api);
  const document = generateDocument(api.registry);
  app.get('/openapi.json', (_req, res) => { res.json(document); });
  app.use('/docs', swagger.serveFiles(document), swagger.setup(document));
  app.use('/api', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  // 先比對固定路徑，避免將 unfavorited 等保留字當成食譜 UUID。
  app.use(api.fixed, api.dynamic);
  app.use('/assets', express.static('public'));
  if (pages) app.use(pages);

  // 依路徑選擇 JSON 錯誤或 HTML 錯誤頁，兩者皆提供可對照日誌的請求編號。
  function respond(req: Request, res: Response, error: ApiError) {
    const requestId = res.getHeader('X-Request-Id');
    const { code, message, status } = error;
    res.status(status).set('Cache-Control', 'no-store');
    if (/^\/api(?:\/|$)/i.test(req.path)) {
      res.json(errorResponse.parse({ code, message, requestId }));
    } else {
      res.render('error', { title: message, status, requestId, recover: false });
    }
  }

  app.use((req, res) => { respond(req, res, new ApiError('ROUTE_NOT_FOUND')); });
  app.use((error: unknown, req: Request, res: Response, next: NextFunction) => {
    const failure = error instanceof ApiError ? error : new ApiError(
      error instanceof URIError && 'status' in error && error.status === 400
        ? 'VALIDATION_ERROR' : 'INTERNAL_SERVER_ERROR');
    if (failure.status === 500) logger.error('http.error', { requestId: res.getHeader('X-Request-Id') });
    if (res.headersSent) {
      next(new Error('Response already started'));
      return;
    }
    respond(req, res, failure);
  });
  return app;
}
