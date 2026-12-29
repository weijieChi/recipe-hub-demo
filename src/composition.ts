import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createLogger } from './shared/logging/logger.js';
import { createDatabase } from './shared/db/prisma.js';
import { authRoutes } from './modules/auth/auth.api.routes.js';
import { authService } from './modules/auth/auth.service.js';
import { refreshRepository } from './modules/auth/refresh-token.repository.js';
import { usersRepository } from './modules/users/users.repository.js';
import { usersService } from './modules/users/users.service.js';
import { registerUsers } from './modules/users/users.api.routes.js';
import type { Api } from './shared/api/register-api-route.js';
import { recipesRepository } from './modules/recipes/recipes.repository.js';
import { recipesService } from './modules/recipes/recipes.service.js';
import { registerRecipes } from './modules/recipes/recipes.api.routes.js';

export function createApiModules(db: ReturnType<typeof createDatabase>, config: ReturnType<typeof loadConfig>,
  logger: Parameters<typeof authRoutes>[1]) {
  const users = usersRepository(db);
  const service = authService(users, refreshRepository(db), config.JWT_SECRET, config.BCRYPT_ROUNDS);
  const routes = authRoutes(service, logger, config.APP_ORIGIN.startsWith('https://'));
  const members = usersService(users, config.BCRYPT_ROUNDS);
  return { auth: routes.auth, register(api: Api) {
    routes.register(api);
    registerUsers(api, members, routes.clear, logger);
    registerRecipes(api, recipesService(recipesRepository(db)));
  } };
}

export function composeApp() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const db = createDatabase(config.DATABASE_URL);
  const state = { ready: false };
  const app = createApp({ logger, origin: config.APP_ORIGIN, ready: () => state.ready,
    ...createApiModules(db, config, logger) });
  return { app, config, logger, db, state };
}
