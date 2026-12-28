# RecipeHub — Authentication

> MVP 認證：JWT Access Token + 資料庫管理的 Opaque Refresh Token。不要增加 Session、Rotation、Token Family 或裝置識別。非正式服務，但保留基本認證及授權。

## 1. 參數

| 項目 | 規格 |
| --- | --- |
| Access lifetime | 600 秒（10 分鐘） |
| Refresh lifetime | 3,600 秒（1 小時） |
| Refresh extension threshold | < 1,200 秒（20 分鐘），且仍大於 0 |
| 密碼雜湊 | bcryptjs；新的隨機 Salt；預設 cost 10 |
| Refresh 字串 | `crypto.randomBytes(32).toString('base64url')`；只在登入時產生 |
| Refresh Hash | SHA-256 hex（64 字元） |
| JWT signing | jsonwebtoken，HS256；獨立環境變數 JWT_SECRET |
| Cookie | access_token / refresh_token，兩者 HttpOnly |

HS256 signing secret 使用至少 32 bytes 的密碼學安全亂數（部署前設定，不提交、不印出、不與 DB 密碼共用）。驗證固定演算法、issuer=`recipehub`、audience=`recipehub-web`，禁止從任意 JWT header 選擇演算法。Secret 不存在／無效時啟動失敗。具體環境變數見 DEPLOYMENT.md。

## 2. 密碼

- 不設複雜度規則與額外最短長度，僅非空及 UTF-8 不超過 72 bytes。不要 trim、lowercase、截斷或預先 hash 密碼。
- 使用 `await bcrypt.hash(password, rounds)` 由 bcryptjs 產生新 Salt，或等價的 `genSalt()` + hash；不要重複加鹽。不保存 Salt 獨立欄位。登入 `await bcrypt.compare(password, passwordHash)`。
- 註冊 Email 唯一且正規化，Role 固定 USER；Seed 帳號小寫 name 不改變登入方式，仍使用 Email（見 DATABASE.md）。ADMIN 亦無額外食譜管理權限。登入錯誤一律 INVALID_CREDENTIALS，不區分無此 Email 或密碼錯誤。
- 不使用同步 hash／compare，仍有 CPU 成本。全展示預設 cost 10，調升需測量。

## 3. JWT claims

```json
{
  "sub":"36c80c92-3670-4c7a-8c99-1183fdda4900",
  "jti":"d252334c-4d20-453f-beec-0b4d5f2af270",
  "rtid":"1b433f07-afd1-4356-9ade-958c6521ad1f",
  "securityStamp":"3ffbc6b0-0b6a-4cc1-9acd-961bdcbc037b",
  "iss":"recipehub",
  "aud":"recipehub-web",
  "iat":1760000000,
  "exp":1760000600
}
```

- sub = users.id、rtid = refresh_tokens.id，不是 Refresh Token 原文字串或 hash。
- jti 每次簽發重新產生 UUID；securityStamp 取使用者目前憑證版本。JWT exp/iat 使用秒，差值 600。
- 不在 JWT 填入上游 Refresh 到期時間（可能延期變動）、Email、Role、密碼或其他不必要資料。Role 從 DB 取得。
- 簽章驗證後再驗證 claims 型別、UUID、issuer、audience、期限及關聯。不以 decode 結果認證。

## 4. Login 與受保護請求

1. 驗證 Email、密碼；查詢會員並 bcrypt compare；失敗 401。
2. 產生一組 Refresh 字串、SHA-256 hash、UUID row id，期限現在 + 3,600 秒，revoked_at=NULL。每次成功登入有獨立 row，不代表硬體裝置。
3. 建立 Refresh row，簽發 JWT，兩者用 HttpOnly Set-Cookie；憑證原文不在 JSON 回傳。
4. 密碼比對可於交易外進行；登入插入 Refresh row 前簡短交易內重新確認會員與 security_stamp 仍為同一版本，必要時與密碼變更使用相同會員 row 鎖，避免舊密碼驗證與新密碼更新競態。帳號刪除由 FK 防止插入不存在會員。

每次 `auth: access` 驗證：

- Cookie 存在、JWT 簽章與 claims 合法、exp 未到期。
- 用 rtid 查 Refresh row 及會員；rtid 所屬 user_id = sub；revoked_at IS NULL 且 expires_at > NOW()。
- 會員存在且 security_stamp 與 JWT 相符；將最小 Auth Context（userId、role、rtid、可信 claims）交給 Controller。不可相信 Client Role 或 userId。
- 無效回 401；權限不足 403。DB 基礎設施錯誤回 500。認證資料不在 process 內跨請求快取。
- `optional-access` 同樣驗證有 Cookie 的請求，無憑證／無效憑證降為匿名，不自動 refresh；嚴格區分 DB 錯誤。

## 5. Refresh：原地延期，不更換字串

`POST /api/auth/refresh` 接受 Refresh Cookie，不要求有效 Access Token，不從 body 接收 Token。

```mermaid
flowchart TD
    A[Refresh Cookie -> SHA256 hash] --> B{Record valid and user exists?}
    B -- No --> X[401 Unauthorized]
    B -- Yes --> C{Remaining less than 1200 seconds?}
    C -- No --> D[Keep refresh record and cookie unchanged]
    C -- Yes --> E[Update same expires_at to now + 3600]
    E --> F[Set same Refresh Cookie with new expiry]
    D --> G[Sign new JWT 600s with same rtid]
    F --> G
    G --> H[Set Access Cookie and return 200]
```

- 過期（expires_at <= NOW()）、撤銷、查無紀錄或會員不存在，直接 401。即使 TTL 即將到期，也不能恢復已失效的紀錄。
- 剩餘 >= 1,200 秒（包含剛好 20 分鐘）：不改 Refresh 任何欄位、一般情況不重設 Refresh Cookie TTL；只簽發新 JWT。
- 0 < 剩餘 < 1,200 秒：在 DB 以條件更新同一筆 row；保留原 id、token_hash、user_id、created_at 與原字串。更新成功後重新設定同一 Refresh Cookie，期限與 DB 目前 expiry 對齊（通常 3,600 秒）。
- 每個成功 refresh 都簽發新的 jti、同 rtid、600 秒的 JWT。前一個 JWT 不被自動撤銷；在到期或上游被撤銷／過期／Stamp 變更後才失效。
- 沒有固定登入總時限；活躍使用者可續期。但同一 Refresh 字串一旦遭竊可被重複使用／續期，沒有 Rotation 的重放偵測。這是本暫存假資料展示的取捨，不是正式服務認證的安全性承諾。

延期概念 SQL（參數綁定）：

```sql
UPDATE refresh_tokens
SET expires_at = NOW() + INTERVAL '3600 seconds'
WHERE id = $1
  AND revoked_at IS NULL
  AND expires_at > NOW()
  AND expires_at < NOW() + INTERVAL '1200 seconds'
RETURNING id, expires_at;
```

初次讀取有效紀錄後，若判定需延期但條件更新未命中，重新讀取最新狀態：若已失效則拒絕；若另一請求已延期則沿用新期限，可將同一 Cookie expiry 對齊 DB 實際剩餘時間（不再增加 DB TTL）。若開始即剩餘 >= 門檻則不進更新分支。此處只做必要的原子條件與查詢，不需要額外鎖服務。簽發前取最新可用會員 stamp；已撤銷的 JWT 即使競態中被簽發，也無法通過後續 access 檢查。

## 6. 登出、改密碼、刪除帳號

| 操作 | DB 動作 | Cookie |
| --- | --- | --- |
| 登出目前裝置 | 撤銷 Refresh Cookie 對應的 row；不影響其他登入 | 清除本瀏覽器兩 Cookie |
| 登出所有裝置 | 依目前 userId 撤銷所有未撤銷 Refresh row | 清除本瀏覽器兩 Cookie |
| 修改密碼 | 驗證舊密碼；交易更新 hash/stamp，撤銷所有該會員 Refresh row | 清除；須用新密碼登入 |
| 刪除帳號 | Hard Delete users，FK CASCADE 移除所有 Refresh 與本人收藏 | 清除 |

- 單一登出 auth=refresh，Access 過期亦可登出；若 Refresh 已無效仍清 Cookie、回 401，前端視為已登出。
- 全部登出 auth=access，單一 SQL `UPDATE ... SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL`，不需額外更新 Stamp。（改密碼一定更新 stamp。）
- 不做裝置名稱、IP 紀錄、管理裝置清單或推播。其他裝置下一次受保護請求才收到 401；已通過驗證的 in-flight request 不會自動取消。
- 撤銷與延期競態只能更新原本有效的 row，不可把 revoked_at 清回 NULL。新明確登入可取得新憑證，不是登出所有裝置永久禁登。

## 7. Cookie 與基本同源防護

| Cookie Option | 開發 http://localhost | Cloud Run HTTPS |
| --- | --- | --- |
| HttpOnly | true | true |
| Secure | false | true |
| SameSite | Lax | Lax |
| Path | / | / |
| Domain | 省略（host-only） | 省略（host-only） |
| Access Max-Age | 600 秒 | 600 秒 |
| Refresh Max-Age | DB 剩餘秒數（登入／延期約 3,600 秒） | 同左 |

Express cookie() maxAge 使用毫秒，與 DB/JWT 秒單位轉換。clearCookie 需使用相同 Path／Domain 等設定，不帶有效 TTL。Access Cookie Path=/ 供 SSR 和 API 使用；Refresh 亦 Path=/，讓 SSR 可判斷是否可能恢復登入。未認證時不向前端暴露 Cookie 內容；狀態頁僅 API 查詢。

- 不開跨來源 CORS。使用設定好的 APP_ORIGIN 作為預期 scheme/host/port。
- 對 POST/PATCH/PUT/DELETE（含未登入的 register/login）等修改請求，檢查 Origin；若 Origin 不存在才檢查合法 Referer 的 origin；精確比對 APP_ORIGIN。Origin:null、錯誤或無可信來源皆 403 CSRF_FAILED。這個小型同源展示不另建立 CSRF token/session 表，不僅依賴 SameSite。
- GET/HEAD 不改業務資料、不延期 Token。SSR form 與 Fetch JSON 均遵守同源檢查。Supertest/CLI 測試顯式設定允許的 Origin；不新增測試用正式認證旁路。
- Cookie、Auth header、password、Token、hash、Stamp 原文不寫 Log。Handlebars 預設 escape；不直接輸出未信任 HTML。

## 8. 瀏覽器刷新與狀態頁

- Fetch 同源，自動攜帶 Cookie；不在 localStorage/sessionStorage 或 JS 變數保存原 Token。前端用一個共用 refresh promise（single-flight）避免該頁同時送多支 refresh。
- 受保護 API 的可刷新 401（AUTH_REQUIRED / ACCESS_TOKEN_EXPIRED / INVALID_ACCESS_TOKEN）：先嘗試一次 refresh，成功後最多重新送原請求一次，只在原請求未執行業務時重試。刷新失敗則提示登入，不遞迴。
- SSR GET 已有有效 Access 則正常呈現；缺少/無效 Access 且有 Refresh Cookie 時，公用頁可由 JS 嘗試一次 POST refresh 成功後重新載入，受保護頁顯示簡單恢復登入頁並執行相同步驟；失敗導向登入或維持訪客。無 Refresh 直接呈現訪客／登入。避免 GET 自動變更 DB、避免無限 reload。回到原頁只用目前站內路徑，不接受任意外部 URL。
- 登出、登出全部、改密碼、刪除帳號成功後不觸發自動 refresh；本頁若正在刷新，先等待／結束該流程再登出，防止 Cookie 回應順序混亂；不建立跨標籤同步機制。
- `GET /api/auth/status` 用 `auth: access`，直接呈現可信 JWT 的 jti、iat/exp、valid、upstreamRefreshTokenValid、securityStampVerified；不顯示 Refresh 到期時間、Token 原文或 stamp 值。狀態 API 本身不延長有效期。無效時 401，若需恢復登入依一般流程。

## 9. 基本限流

- 使用簡單 per-process memory limiter（建議 express-rate-limit），不用 Redis。register、login、changePassword 建議各 IP 每 60 秒 10 次，refresh 每 60 秒 30 次；超過回 429。測試可注入短時間窗口，不在部署中停用。
- 開發使用直連 IP；Cloud Run 依實際代理拓撲驗證 `trust proxy` 及 IP 解析，不盲目信任任意 X-Forwarded-For。這不是跨 Instance 全域限流，Instance 重建會重置。

## 10. 暫存展示失效規則

- Instance 資料庫重建為初始 Seed 後，原 Refresh row 不存在，舊 JWT 即使簽章/期限正常也 401；已消失的註冊會員須再次註冊，Seed 假帳號可重新登入。
- App 程序單獨重啟而 DB 保留時，不自動宣告所有 Token 失效；簽章 key 及 DB 狀態決定。無 Session 中介層不代表完全不依賴伺服器資料。

參考：[bcrypt.js](https://github.com/dcodeIO/bcrypt.js)、[OWASP Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)（新正式系統優先考慮 Argon2id，本展示依需求使用 bcryptjs）、[OWASP CSRF Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html)。
