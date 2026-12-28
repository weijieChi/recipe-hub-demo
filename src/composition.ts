import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createLogger } from './shared/logging/logger.js';
import { createDatabase } from './shared/db/prisma.js';
import { authRoutes } from './modules/auth/auth.api.routes.js';
import { authService } from './modules/auth/auth.service.js';
import { refreshRepository } from './modules/auth/refresh-token.repository.js';
import { usersRepository } from './modules/users/users.repository.js';

export function createAuth(db: ReturnType<typeof createDatabase>, config: ReturnType<typeof loadConfig>,
  logger: Parameters<typeof authRoutes>[1]) {
  const service = authService(usersRepository(db), refreshRepository(db), config.JWT_SECRET, config.BCRYPT_ROUNDS);
  return authRoutes(service, logger, config.APP_ORIGIN.startsWith('https://'));
}

export function composeApp() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const db = createDatabase(config.DATABASE_URL);
  const state = { ready: false };
  const app = createApp({ logger, origin: config.APP_ORIGIN, ready: () => state.ready,
    ...createAuth(db, config, logger) });
  return { app, config, logger, db, state };
}
