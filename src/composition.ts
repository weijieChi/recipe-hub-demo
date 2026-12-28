import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { createLogger } from './shared/logging/logger.js';

export function composeApp() {
  const config = loadConfig();
  const logger = createLogger(config.LOG_LEVEL);
  return { app: createApp({ logger }), config, logger };
}
