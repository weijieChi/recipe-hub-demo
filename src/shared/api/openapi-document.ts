import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { errorResponse } from './error.dto.js';

/** 每個應用程式使用獨立的文件註冊表，避免測試或重複建置時混入其他路由。 */
export function createRegistry() {
  const registry = new OpenAPIRegistry();
  registry.registerComponent('securitySchemes', 'Access', {
    type: 'apiKey', in: 'cookie', name: 'access_token',
  });
  registry.registerComponent('securitySchemes', 'Refresh', {
    type: 'apiKey', in: 'cookie', name: 'refresh_token',
  });
  return { registry, errorSchema: registry.register('ErrorResponse', errorResponse) };
}

/** 依已註冊的 API 產生 OpenAPI 文件，使用相對網址讓 Swagger 沿用目前網站。 */
export function generateDocument(registry: OpenAPIRegistry) {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'RecipeHub API', version: '1.0.0' },
    servers: [{ url: '/' }],
  });
}
