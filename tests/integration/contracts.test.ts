import request from 'supertest';
import { expect, it } from 'vitest';
import { z } from 'zod';
import { app } from './auth.fixture.js';

const schema = z.object({ $ref: z.string().optional(), properties: z.record(z.string(), z.unknown()).optional() });
const json = z.object({ content: z.object({ 'application/json': z.object({ schema }) }).optional() });
const operation = z.object({
  operationId: z.string(), security: z.array(z.record(z.string(), z.array(z.string()))),
  parameters: z.array(z.object({ name: z.string(), in: z.string(), required: z.boolean() })).default([]),
  requestBody: json.optional(), responses: z.record(z.string(), json),
});
const document = z.object({ openapi: z.literal('3.1.0'),
  paths: z.record(z.string(), z.record(z.string(), operation)),
  components: z.object({ schemas: z.record(z.string(), schema) }),
});

it('matches the 18 API contracts including security, parameters, payloads and response codes', async () => {
  const result = await request(app()).get('/openapi.json').expect(200);
  const { paths, components } = document.parse(result.body);
  function fields(payload?: z.output<typeof json>) {
    const value = payload?.content?.['application/json'].schema;
    if (!value) return '-';
    return value.$ref?.split('/').at(-1) ?? Object.keys(value.properties ?? {}).sort().join(',');
  }
  const actual = Object.entries(paths).flatMap(([path, methods]) => Object.entries(methods).map(([method, op]) => {
    const codes = Object.keys(op.responses);
    const success = codes.filter(code => code.startsWith('2'));
    expect(success).toHaveLength(1);
    for (const code of codes.slice(1)) expect(fields(op.responses[code])).toBe('ErrorResponse');
    const auth = JSON.stringify(op.security);
    const security = auth === '[]' ? 'none' : auth === '[{"Access":[]}]' ? 'access'
      : auth === '[{},{"Access":[]}]' ? 'optional' : auth === '[{"Refresh":[]}]' ? 'refresh' : auth;
    const params = op.parameters.map(p => {
      expect(p.in).toBe(p.name === 'recipeId' ? 'path' : 'query');
      expect(p.required).toBe(p.in === 'path');
      return p.name;
    }).sort().join(',') || '-';
    return [method, path, op.operationId, security, params, fields(op.requestBody),
      fields(op.responses[Number(success[0])]), codes.join(',')].join(' ');
  }));
  expect(actual.sort()).toEqual([
    'post /api/auth/register register none - email,name,password CurrentUserResponse 201,400,403,409,413,415,429,500',
    'post /api/auth/login login none - email,password CurrentUserResponse 200,400,401,403,409,413,415,429,500',
    'post /api/auth/refresh refresh refresh - - accessTokenExpiresAt 200,401,403,429,500',
    'post /api/auth/logout logout refresh - - - 204,401,403,500',
    'post /api/auth/logout-all logoutAll access - - - 204,401,403,500',
    'get /api/auth/status getTokenStatus access - - expiresAt,issuedAt,jti,securityStampVerified,type,upstreamRefreshTokenValid,valid 200,401,500',
    'get /api/users/me getCurrentUser access - - CurrentUserResponse 200,401,500',
    'patch /api/users/me/password changePassword access - currentPassword,newPassword - 204,400,401,403,413,415,429,500',
    'delete /api/users/me deleteCurrentUser access - - - 204,401,403,500',
    'get /api/recipes listRecipes optional page,pageSize,q,sort - RecipePageResponse 200,400,500',
    'get /api/recipes/unfavorited listUnfavoritedRecipes access page,pageSize,q - RecipePageResponse 200,400,401,500',
    'get /api/recipes/{recipeId} getRecipe optional recipeId - RecipeDetailResponse 200,400,404,500',
    'post /api/recipes createRecipe access - imageUrl,ingredients,instructions,name id,name 201,400,401,403,413,415,500',
    'put /api/recipes/{recipeId} updateRecipe access recipeId imageUrl,ingredients,instructions,name id,name 200,400,401,403,404,413,415,500',
    'delete /api/recipes/{recipeId} deleteRecipe access recipeId - - 204,400,401,403,404,500',
    'get /api/favorites listFavorites access page,pageSize,q - RecipePageResponse 200,400,401,500',
    'put /api/favorites/{recipeId} addFavorite access recipeId - FavoriteStateResponse 200,400,401,403,404,500',
    'delete /api/favorites/{recipeId} removeFavorite access recipeId - FavoriteStateResponse 200,400,401,403,404,500',
  ].sort());
  const expected = {
    ErrorResponse: 'code,message,requestId', CurrentUserResponse: 'createdAt,email,id,name,role',
    FavoriteStateResponse: 'isFavorited,recipeId', RecipePageResponse: 'items,page,pageSize,total,totalPages',
    RecipeDetailResponse: 'canDelete,canEdit,createdAt,creatorName,id,imageUrl,ingredients,instructions,isFavorited,name,updatedAt',
  };
  for (const [name, keys] of Object.entries(expected)) {
    expect(Object.keys(components.schemas[name]?.properties ?? {}).sort().join(',')).toBe(keys);
  }
});
