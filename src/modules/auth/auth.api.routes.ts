import type { CookieOptions, Request, RequestHandler, Response } from 'express';
import { z } from '../../shared/api/zod.js';
import { ApiError } from '../../shared/api/error.dto.js';
import { registerApiRoute, type Api } from '../../shared/api/register-api-route.js';
import type { AppLogger } from '../../shared/logging/logger.js';
import { currentUser } from '../users/users.dto.js';
import { loginBody, refreshResponse, registerBody, statusResponse } from './auth.dto.js';
import type { AuthService } from './auth.service.js';
import { accessSeconds, refreshSeconds } from './tokens.js';

const cookies = z.object({
  access_token: z.string().optional().catch(undefined),
  refresh_token: z.string().optional().catch(undefined),
});
/** 解析 Cookie 中的兩種憑證，格式不符時交由對應的認證流程處理。 */
export function read(req: Request) {
  const values: unknown = req.cookies;
  return cookies.parse(values);
}

type Session = Awaited<ReturnType<AuthService['access']>>;
/** 取得本次請求已驗證的登入身分，公開頁面可接受訪客。 */
export function accessContext(res: Response): Session | undefined {
  const locals: { access?: Session } = res.locals;
  return locals.access;
}

/** 受保護的操作必須取得登入身分，缺少時統一回傳 401。 */
export function authenticated(res: Response) {
  const context = accessContext(res);
  if (!context) throw new ApiError('AUTH_REQUIRED');
  return context;
}

function cookieHeader(description: string) {
  return { 'Set-Cookie': { description, schema: { type: 'string' as const } } };
}
export const clearHeaders = cookieHeader('清除目前 Access 與 Refresh Cookie');
const conflict = { description: '已登入，撤銷目前登入並清除 Cookie', headers: clearHeaders };

/** 建立認證中介層和六支認證 API，集中管理 Cookie 的簽發與清除。 */
export function authRoutes(service: AuthService, logger: AppLogger, secure: boolean) {
  const options: CookieOptions = { httpOnly: true, sameSite: 'lax', secure, path: '/' };
  function clear(res: Response) {
    res.clearCookie('access_token', options);
    res.clearCookie('refresh_token', options);
  }
  // 每次更新 Access Cookie，只有登入或實際延期時才設定 Refresh Cookie。
  function issue(res: Response, access: string, refresh: string, remaining?: number) {
    res.cookie('access_token', access, { ...options, maxAge: accessSeconds * 1000 });
    if (remaining !== undefined) {
      const maxAge = Math.max(0, Math.min(refreshSeconds, remaining)) * 1000;
      res.cookie('refresh_token', refresh, { ...options, maxAge });
    }
  }
  function log(res: Response, event: string) {
    logger.info(event, { requestId: res.getHeader('X-Request-Id') });
  }
  // 公開查詢僅將認證失敗的 401 降為訪客，資料庫等其他錯誤仍向上傳遞。
  const access = (optional: boolean): RequestHandler => async (req, res, next) => {
    try {
      res.locals.access = await service.access(read(req).access_token);
    } catch (error) {
      if (!optional || !(error instanceof ApiError) || error.status !== 401) throw error;
    }
    next();
  };
  const refresh: RequestHandler = async (req, res, next) => {
    try {
      await service.requireRefresh(read(req).refresh_token);
    } catch (error) {
      if (error instanceof ApiError && /^\/api\/auth\/logout\/?$/i.test(req.path)) clear(res);
      throw error;
    }
    next();
  };
  // 已登入者再次登入或註冊時，只撤銷目前這筆登入，避免直接切換帳號。
  const guest: RequestHandler = async (req, res, next) => {
    const token = read(req).refresh_token;
    if (token && await service.revoke(token)) {
      clear(res);
      log(res, 'auth.conflict');
      throw new ApiError('RELOGIN_REQUIRED');
    }
    next();
  };
  const common = { method: 'post', tags: ['Auth'] } as const;
  function register(api: Api) {
    registerApiRoute(api, {
      ...common, path: '/api/auth/register', operationId: 'register', summary: '註冊會員',
      auth: 'none', beforeValidation: guest, request: { body: registerBody },
      responses: { 201: { description: '註冊成功，不自動登入', schema: currentUser },
        409: { ...conflict, description: 'Email 已存在或目前已有登入，僅後者清除 Cookie' } },
    }, async ({ body, res }) => {
      if (!body) throw new ApiError('VALIDATION_ERROR');
      const user = await service.register(body);
      log(res, 'auth.register');
      return user;
    });
    registerApiRoute(api, {
      ...common, path: '/api/auth/login', operationId: 'login', summary: '登入',
      auth: 'none', beforeValidation: guest, request: { body: loginBody },
      responses: { 200: { description: '登入成功', schema: currentUser,
        headers: cookieHeader('設定 HttpOnly Access 與 Refresh Cookie') },
        401: { description: '帳號或密碼錯誤' }, 409: conflict },
    }, async ({ body, res }) => {
      if (!body) throw new ApiError('VALIDATION_ERROR');
      try {
        const result = await service.login(body);
        issue(res, result.access.token, result.refresh, result.remaining);
        log(res, 'auth.login.success');
        return result.user;
      } catch (error) {
        log(res, 'auth.login.failed');
        throw error;
      }
    });
    registerApiRoute(api, {
      ...common, path: '/api/auth/refresh', operationId: 'refresh', summary: '更新登入憑證',
      auth: 'refresh', responses: { 200: { description: '簽發新的 Access Token', schema: refreshResponse,
        headers: cookieHeader('設定 Access Cookie，僅延期時重設同一 Refresh Cookie') } },
    }, async ({ res }) => {
      const token = read(res.req).refresh_token;
      if (!token) throw new ApiError('INVALID_REFRESH_TOKEN');
      const result = await service.refresh(token);
      issue(res, result.access.token, token, result.remaining);
      log(res, 'auth.refresh');
      return { accessTokenExpiresAt: result.access.expiresAt };
    });
    registerApiRoute(api, {
      ...common, path: '/api/auth/logout', operationId: 'logout', summary: '登出目前裝置',
      auth: 'refresh', responses: { 204: { description: '已登出', headers: clearHeaders },
        401: { description: 'Refresh 無效，仍清除 Cookie', headers: clearHeaders } },
    }, async ({ res }) => {
      const token = read(res.req).refresh_token;
      const revoked = token && await service.revoke(token);
      clear(res);
      if (!revoked) throw new ApiError('INVALID_REFRESH_TOKEN');
      log(res, 'auth.logout');
    });
    registerApiRoute(api, {
      ...common, path: '/api/auth/logout-all', operationId: 'logoutAll', summary: '登出所有裝置',
      auth: 'access', responses: { 204: { description: '已登出所有裝置', headers: clearHeaders } },
    }, async ({ res }) => {
      await service.logoutAll(authenticated(res).userId);
      clear(res);
      log(res, 'auth.logoutAll');
    });
    registerApiRoute(api, {
      ...common, method: 'get', path: '/api/auth/status', operationId: 'getTokenStatus',
      summary: '查詢 Access Token 狀態', auth: 'access',
      responses: { 200: { description: '有效的登入憑證', schema: statusResponse } },
    }, ({ res }) => {
      return tokenStatus(authenticated(res));
    });
  }
  return { auth: { access: access(false), 'optional-access': access(true), refresh }, register, clear };
}

/** 網頁與 API 共用的狀態資料只公開 JWT 識別碼、時間及驗證結果。 */
export function tokenStatus({ claims: { jti, iat, exp } }: Session) {
  return { type: 'JWT', jti, issuedAt: new Date(iat * 1000).toISOString(),
    expiresAt: new Date(exp * 1000).toISOString(), valid: true,
    upstreamRefreshTokenValid: true, securityStampVerified: true };
}
