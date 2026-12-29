import type { Response } from 'express';
import { ApiError } from '../../shared/api/error.dto.js';
import { registerApiRoute, type Api } from '../../shared/api/register-api-route.js';
import type { AppLogger } from '../../shared/logging/logger.js';
import { authenticated, clearHeaders } from '../auth/auth.api.routes.js';
import { changePasswordBody, currentUser } from './users.dto.js';
import type { usersService } from './users.service.js';

/** 查詢、改密碼及刪帳都取用已驗證的身分，敏感操作成功後才清除登入 Cookie。 */
export function registerUsers(api: Api, service: ReturnType<typeof usersService>,
  clear: (res: Response) => void, logger: AppLogger) {
  const common = { tags: ['Users'], auth: 'access' } as const;
  registerApiRoute(api, {
    ...common, method: 'get', path: '/api/users/me', operationId: 'getCurrentUser', summary: '查詢本人資料',
    responses: { 200: { description: '目前登入會員', schema: currentUser } },
  }, ({ res }) => {
    const { userId, claims } = authenticated(res);
    return service.getCurrentUser(userId, claims.securityStamp);
  });
  registerApiRoute(api, {
    ...common, method: 'patch', path: '/api/users/me/password', operationId: 'changePassword',
    summary: '修改密碼並登出所有裝置', request: { body: changePasswordBody },
    responses: {
      204: { description: '密碼已修改，請重新登入', headers: clearHeaders },
      400: { description: '輸入資料或舊密碼錯誤' },
      401: { description: '登入憑證無效或帳號未設定密碼' },
    },
  }, async ({ body, res }) => {
    if (!body) throw new ApiError('VALIDATION_ERROR');
    const { userId, claims } = authenticated(res);
    await service.changePassword(userId, claims.securityStamp, body);
    clear(res);
    logger.info('users.changePassword', { requestId: res.getHeader('X-Request-Id') });
  });
  registerApiRoute(api, {
    ...common, method: 'delete', path: '/api/users/me', operationId: 'deleteCurrentUser',
    summary: '刪除本人帳號', responses: { 204: { description: '帳號已刪除', headers: clearHeaders } },
  }, async ({ res }) => {
    const { userId, claims } = authenticated(res);
    await service.deleteCurrentUser(userId, claims.securityStamp);
    clear(res);
    logger.info('users.delete', { requestId: res.getHeader('X-Request-Id') });
  });
}
