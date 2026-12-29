import { createApp } from './app.js';
import { pageRouter } from './pages.js';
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
import { registerFavorites } from './modules/favorites/favorites.api.routes.js';
import { favoritesService } from './modules/favorites/favorites.service.js';
import { favoritesRepository } from './modules/favorites/favorites.repository.js';

/** 將資料存取與業務服務組合起來，讓網頁和 JSON API 使用相同的驗證與授權規則。 */
export function createApiModules(db: ReturnType<typeof createDatabase>, config: ReturnType<typeof loadConfig>,
  logger: Parameters<typeof authRoutes>[1]) {
  const users = usersRepository(db);
  const service = authService(users, refreshRepository(db), config.JWT_SECRET, config.BCRYPT_ROUNDS);
  const routes = authRoutes(service, logger, config.APP_ORIGIN.startsWith('https://'));
  const members = usersService(users, config.BCRYPT_ROUNDS);
  const recipes = recipesRepository(db);
  const catalog = recipesService(recipes);
  const favorites = favoritesService(favoritesRepository(db), recipes);
  const pages = pageRouter(routes.auth['optional-access'], catalog, members, favorites);
  return { auth: routes.auth, pages, register(api: Api) {
    routes.register(api);
    registerUsers(api, members, routes.clear, logger);
    registerFavorites(api, favorites);
    registerRecipes(api, catalog);
  } };
}

/** 在啟動時建立共用的資料庫連線池與日誌器，交由伺服器管理生命週期。 */
export function composeApp() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  const db = createDatabase(config.DATABASE_URL);
  const state = { ready: false };
  const origin = config.ORIGIN_MODE === 'request-host' ? 'request-host' : config.APP_ORIGIN;
  const app = createApp({ logger, origin, ready: () => state.ready,
    ...createApiModules(db, config, logger) });
  return { app, config, logger, db, state };
}
