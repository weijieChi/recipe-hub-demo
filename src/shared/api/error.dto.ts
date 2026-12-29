import { z } from './zod.js';

export const errorResponse = z.strictObject({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
});

// 集中定義 HTTP 狀態與可公開的錯誤訊息，避免直接回傳底層例外。
const errors = {
  VALIDATION_ERROR: [400, '輸入資料驗證失敗'],
  INVALID_CURRENT_PASSWORD: [400, '舊密碼驗證錯誤'],
  INVALID_CREDENTIALS: [401, '帳號或密碼錯誤'],
  AUTH_REQUIRED: [401, '請先登入'],
  ACCESS_TOKEN_EXPIRED: [401, '登入憑證已過期'],
  INVALID_ACCESS_TOKEN: [401, '登入憑證無效'],
  INVALID_REFRESH_TOKEN: [401, '刷新憑證無效'],
  CSRF_FAILED: [403, '同源驗證失敗'],
  FORBIDDEN: [403, '無權執行此操作'],
  RECIPE_NOT_FOUND: [404, '找不到食譜'],
  ROUTE_NOT_FOUND: [404, '找不到頁面或資源'],
  EMAIL_ALREADY_EXISTS: [409, '此 Email 已註冊'],
  RELOGIN_REQUIRED: [409, '操作衝突，即將登出該裝置'],
  PAYLOAD_TOO_LARGE: [413, '請求內容過大'],
  UNSUPPORTED_MEDIA_TYPE: [415, '不支援的內容類型'],
  TOO_MANY_REQUESTS: [429, '請稍後再試'],
  INTERNAL_SERVER_ERROR: [500, '伺服器內部錯誤'],
} as const;

export class ApiError extends Error {
  readonly status: number;
  constructor(readonly code: keyof typeof errors) {
    const [status, message] = errors[code];
    super(message);
    this.status = status;
  }
}
