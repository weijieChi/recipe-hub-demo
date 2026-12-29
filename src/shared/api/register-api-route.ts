import { Router, type RequestHandler, type Response } from 'express';
import { STATUS_CODES } from 'node:http';
import type { ResponseConfig } from '@asteasolutions/zod-to-openapi';
import { z } from './zod.js';
import { ApiError } from './error.dto.js';
import { createRegistry } from './openapi-document.js';
import { sameOrigin, jsonBody, requestLimit } from '../middleware/api-request.js';

type Auth = 'none' | 'access' | 'refresh' | 'optional-access';
const security: Record<Auth, Record<string, string[]>[]> = {
  none: [],
  access: [{ Access: [] }],
  refresh: [{ Refresh: [] }],
  'optional-access': [{}, { Access: [] }],
};

export type AuthHandlers = Partial<Record<Exclude<keyof typeof security, 'none'>, RequestHandler>>;

/** 分開保存固定與參數路由，並追蹤已使用的路徑及操作名稱。 */
export function createApi(origin: string, auth: AuthHandlers = {}) {
  return {
    ...createRegistry(), fixed: Router(), dynamic: Router(), origin, auth,
    operations: new Set<string>(), paths: new Set<string>(),
  };
}
export type Api = ReturnType<typeof createApi>;

interface Contract<P, Q, B> {
  method: 'get' | 'post' | 'put' | 'patch' | 'delete';
  path: string;
  operationId: string;
  summary: string;
  tags: readonly string[];
  auth: keyof typeof security;
  beforeValidation?: RequestHandler;
  request?: { params?: P; query?: Q; body?: B };
  responses: Record<number, { description: string; schema?: z.ZodType; headers?: ResponseConfig['headers'] }>;
}

// 將外部輸入轉成經過 Schema 驗證的資料，驗證失敗一律使用共用錯誤格式。
function parse<T extends z.ZodType>(schema: T | undefined, value: unknown): z.output<T> | undefined {
  if (!schema) return undefined;
  const result = z.safeParse(schema, value);
  if (!result.success) throw new ApiError('VALIDATION_ERROR');
  return result.data;
}

/** 以同一份契約註冊 Express 路由與 OpenAPI，讓認證、輸入與回應規則保持一致。 */
export function registerApiRoute<P extends z.ZodObject, Q extends z.ZodObject, B extends z.ZodObject>(
  api: Api, route: Contract<P, Q, B>,
  handler: (context: {
    params: z.output<P> | undefined; query: z.output<Q> | undefined;
    body: z.output<B> | undefined; res: Response;
  }) => unknown,
) {
  const { method, path, operationId, tags, summary, responses } = route;
  const { params, query, body } = route.request ?? {};
  const key = method + ' ' + path.toLowerCase().replace(/:\w+/g, ':');
  const names = Array.from(path.matchAll(/:(\w+)/g), match => match[1]);
  if (!/^\/api(?:\/(?:[\w-]+|:\w+))+$/.test(path) || api.paths.has(key) || api.operations.has(operationId)) {
    throw new Error('Invalid or duplicate API route');
  }
  if (params && Object.values(params.shape).some(field => z.safeParse(field, undefined).success)) {
    throw new Error('Path parameters must be required');
  }
  if (new Set(names).size !== names.length ||
      names.sort().join() !== Object.keys(params?.shape ?? {}).sort().join()) {
    throw new Error('Path parameter mismatch');
  }
  const success = Object.keys(responses).map(Number).filter(status => status >= 200 && status < 300);
  const status = success[0];
  const output = status && responses[status]?.schema;
  if (!status || success.length !== 1 || (status === 204) === Boolean(output)) {
    throw new Error('Expected one success response with a matching body policy');
  }

  // 依操作需求組裝檢查流程，並同步收集可能出現的 HTTP 錯誤狀態。
  const steps: RequestHandler[] = [];
  const errors = new Set([500]);
  if (method !== 'get') {
    steps.push(sameOrigin(api.origin));
    errors.add(403);
  }
  const limiter = requestLimit(operationId);
  if (limiter) {
    steps.push(limiter);
    errors.add(429);
  }
  if (route.beforeValidation) steps.push(route.beforeValidation);
  if (body) {
    steps.push(jsonBody);
    errors.add(413).add(415);
  }
  if (params || query || body) errors.add(400);
  if (route.auth !== 'none') {
    const authenticate = api.auth[route.auth];
    if (!authenticate) throw new Error('Missing authentication middleware');
    steps.push(authenticate);
    if (route.auth !== 'optional-access') errors.add(401);
  }

  // 共用錯誤使用一致的回應結構，個別端點可補上描述及標頭。
  const docs: Record<string, ResponseConfig> = {};
  for (const code of errors) docs[code] = {
    description: STATUS_CODES[code] ?? 'Error',
    content: { 'application/json': { schema: api.errorSchema } },
  };
  for (const [code, spec] of Object.entries(responses)) {
    const schema = Number(code) >= 400 ? api.errorSchema : spec.schema;
    docs[code] = { description: spec.description, headers: spec.headers,
      ...(schema && { content: { 'application/json': { schema } } }) };
  }
  api.registry.registerPath({
    method, path: path.replace(/:(\w+)/g, '{$1}'), operationId, tags: [...tags], summary,
    security: security[route.auth], responses: docs,
    request: { params, query, ...(body && { body: {
      required: true, content: { 'application/json': { schema: body } },
    } }) },
  });
  api.paths.add(key);
  api.operations.add(operationId);
  const router = names.length ? api.dynamic : api.fixed;
  // 將解析結果交給處理函式，送出前再驗證輸出，避免回傳未宣告的欄位。
  router[method](path, ...steps, async (req, res) => {
    const data = await handler({
      params: parse<P>(params, req.params),
      query: parse<Q>(query, req.query),
      body: parse<B>(body, req.body), res,
    });
    res.status(status);
    if (output) res.json(output.parse(data));
    else res.end();
  });
}
