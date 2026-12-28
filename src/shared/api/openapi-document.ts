import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { errorResponse } from './error.dto.js';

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

export function generateDocument(registry: OpenAPIRegistry) {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: { title: 'RecipeHub API', version: '1.0.0' },
    servers: [{ url: '/' }],
  });
}
