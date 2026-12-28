import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createLogger } from './shared/logging/logger.js';
import { createDatabase } from './shared/db/prisma.js';

export function composeApp() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const db = createDatabase(config.DATABASE_URL);
  const state = { ready: false };
  const app = createApp({ logger, origin: config.APP_ORIGIN, ready: () => state.ready });
  return { app, config, logger, db, state };
}
