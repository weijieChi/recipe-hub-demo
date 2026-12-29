import { once, type EventEmitter } from 'node:events';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { composeApp } from './composition.js';
import { checkSchema } from './shared/db/prisma.js';
import type { AppLogger } from './shared/logging/logger.js';

/** 以隨機退避間隔重試資料庫檢查，同時限制嘗試次數與總等待時間，並接受中止訊號。 */
export async function waitForDatabase(check: () => Promise<void>, logger: AppLogger, signal: AbortSignal) {
  const deadline = Date.now() + 45_000;
  for (let attempt = 1; attempt <= 10; attempt++) {
    signal.throwIfAborted();
    try {
      await check();
      signal.throwIfAborted();
      if (Date.now() <= deadline) return;
    } catch {
      signal.throwIfAborted();
    }
    const remaining = deadline - Date.now();
    if (attempt === 10 || remaining <= 0) break;
    const delay = Math.floor(Math.random() * Math.min(250 * 2 ** (attempt - 1), 4000, remaining));
    logger.info('db.connect.retry', { attempt, delay });
    await sleep(delay, undefined, { signal });
  }
  throw new Error('Database not ready');
}

/** 資料庫結構確認完成才開始監聽，避免尚未就緒的服務收到業務請求。 */
export async function startServer(
  { app, logger, config, db, state }: ReturnType<typeof composeApp>,
  signals: Pick<EventEmitter, 'on' | 'off'> = process,
) {
  const server = createServer(app);
  const controller = new AbortController();
  // 先停止接受新連線，等現有請求結束，再斷開資料庫並等待日誌寫完。
  async function shutdown() {
    if (controller.signal.aborted) return;
    controller.abort();
    state.ready = false;
    logger.info('server.shutdown.started');
    const timer = setTimeout(() => {
      logger.error('server.shutdown.timeout');
      server.closeAllConnections();
      process.exitCode = 1;
      setTimeout(() => process.exit(1), 250).unref();
    }, 8000);
    try {
      if (server.listening) {
        const closed = once(server, 'close');
        server.close();
        await closed;
      }
      await db.$disconnect();
      logger.info('db.disconnect.completed');
      logger.info('server.shutdown.completed');
    } catch {
      process.exitCode = 1;
      logger.error('server.shutdown.failed');
    } finally {
      signals.off('SIGTERM', onSignal);
      signals.off('SIGINT', onSignal);
      const finished = once(logger, 'finish');
      logger.end();
      await finished;
      logger.close();
      clearTimeout(timer);
    }
  }
  function onSignal() {
    void shutdown();
  }
  signals.on('SIGTERM', onSignal);
  signals.on('SIGINT', onSignal);
  logger.info('server.starting');
  try {
    await waitForDatabase(() => checkSchema(db), logger, controller.signal);
    logger.info('db.ready');
    server.listen(config.PORT, '0.0.0.0');
    await once(server, 'listening');
    state.ready = true;
    const address = server.address();
    const port = address && typeof address !== 'string' ? address.port : config.PORT;
    const origin = new URL(config.APP_ORIGIN);
    if (config.NODE_ENV !== 'production' && origin.protocol === 'http:') origin.port = String(port);
    logger.info('server.listening', {
      port,
      homeUrl: new URL('/', origin).href,
      swaggerUrl: new URL('/docs/', origin).href,
      openApiUrl: new URL('/openapi.json', origin).href,
      healthUrl: new URL('/healthz', origin).href,
    });
    return { server, shutdown };
  } catch {
    if (controller.signal.aborted) return;
    logger.error('server.startup.failed');
    process.exitCode = 1;
    await shutdown();
  }
}

if (import.meta.main) {
  try {
    await startServer(composeApp());
  } catch (error) {
    const message = error instanceof Error && /^Invalid (configuration: |\.env format at line )/.test(error.message)
      ? error.message : 'server.startup.failed';
    console.error(JSON.stringify({ level: 'error', message, timestamp: new Date().toISOString() }));
    process.exitCode = 1;
  }
}
