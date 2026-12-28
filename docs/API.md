# RecipeHub — API Specification

> 18 支 JSON 業務 API。此處描述介面契約，Zod Schema 和 Express/OpenAPI 註冊依 API-CONVENTIONS.md。SSR 頁面、health check 與文件端點不算在內。

## 1. 共用規則

- 完整路徑前綴 `/api`；不加版本前綴。JSON camelCase，UUID 字串，時間 UTC ISO 8601。
- Zod 驗證 params、query、body；Response 明確白名單，不直接回傳 Prisma entity。204 無 JSON body。
- 有 Body 的 API 接受 application/json；SSR 表單可由前端 Fetch JSON，或經 Page Router 驗證後共用 Service。
- 認證皆使用同源 HttpOnly Cookie；所有非 GET/HEAD/OPTIONS 的修改資料請求，包括登入、註冊、刷新、登出，執行 AUTHENTICATION.md 的同源檢查。
- 不回傳/記錄密碼、Hash、Token 原文、完整 Security Stamp 或他人登入資訊。
- 個人化、認證及 Token 狀態回應（含公開食譜 API 的個人化版本）使用 Cache-Control: no-store；錯誤也不得洩漏秘密。
- 共用驗證細節、大小限制及錯誤由 API-CONVENTIONS.md 定義。

## 2. 認證類型

| auth | 行為 |
| --- | --- |
| none | 不要求身份；仍適用同源檢查與限流 |
| optional-access | 公開；有效 Access 得到個人化資訊，缺失／無效作為訪客；DB 錯誤不得靜默降級 |
| access | 有效 JWT + 上游 Refresh Token + 會員 + Security Stamp |
| refresh | 有效 Opaque Refresh Cookie、對應 DB 紀錄及會員；不要求 Access |

## 3. Endpoint 總覽（18 支）

| Tag | Method | Express Path | operationId | auth | Success |
| --- | --- | --- | --- | --- | --- |
| Auth | POST | `/api/auth/register` | register | none | 201 |
| Auth | POST | `/api/auth/login` | login | none | 200 |
| Auth | POST | `/api/auth/refresh` | refresh | refresh | 200 |
| Auth | POST | `/api/auth/logout` | logout | refresh | 204 |
| Auth | POST | `/api/auth/logout-all` | logoutAll | access | 204 |
| Auth | GET | `/api/auth/status` | getTokenStatus | access | 200 |
| Users | GET | `/api/users/me` | getCurrentUser | access | 200 |
| Users | PATCH | `/api/users/me/password` | changePassword | access | 204 |
| Users | DELETE | `/api/users/me` | deleteCurrentUser | access | 204 |
| Recipes | GET | `/api/recipes` | listRecipes | optional-access | 200 |
| Recipes | GET | `/api/recipes/unfavorited` | listUnfavoritedRecipes | access | 200 |
| Recipes | GET | `/api/recipes/:recipeId` | getRecipe | optional-access | 200 |
| Recipes | POST | `/api/recipes` | createRecipe | access | 201 |
| Recipes | PUT | `/api/recipes/:recipeId` | updateRecipe | access | 200 |
| Recipes | DELETE | `/api/recipes/:recipeId` | deleteRecipe | access | 204 |
| Favorites | GET | `/api/favorites` | listFavorites | access | 200 |
| Favorites | PUT | `/api/favorites/:recipeId` | addFavorite | access | 200 |
| Favorites | DELETE | `/api/favorites/:recipeId` | removeFavorite | access | 200 |

GET `/api/recipes/unfavorited` 必須先於 GET `/api/recipes/:recipeId` 註冊。`/api/recipes/:recipeId` 對應 OpenAPI `/api/recipes/{recipeId}`。

## 4. 共用 DTO

以下欄位表是契約，不另外維護相同 TypeScript interface；由 Zod Schema 推導。

### 4.1 ErrorResponse

```json
{
  "code": "VALIDATION_ERROR",
  "message": "輸入資料驗證失敗",
  "requestId": "example-request-id"
}
```

| Status | Code | 條件 |
| --- | --- | --- |
| 400 | VALIDATION_ERROR | params/query/body 驗證失敗或 JSON 無法解析 |
| 400 | INVALID_CURRENT_PASSWORD | 舊密碼驗證錯誤 |
| 401 | INVALID_CREDENTIALS | 登入失敗；Email 不存在與密碼錯誤不區分 |
| 401 | AUTH_REQUIRED | Access Cookie 缺失 |
| 401 | ACCESS_TOKEN_EXPIRED | 可信 JWT 已過期且仍可取得 |
| 401 | INVALID_ACCESS_TOKEN | JWT 無效、上游 Refresh 失效、會員不存在或 Stamp 不符 |
| 401 | INVALID_REFRESH_TOKEN | Refresh 缺失、過期、撤銷或查無紀錄 |
| 403 | CSRF_FAILED / FORBIDDEN | 同源檢查失敗或權限不足 |
| 404 | RECIPE_NOT_FOUND | 食譜不存在；修改／刪除時也代表不存在可由本人操作的食譜 |
| 404 | ROUTE_NOT_FOUND | API 路徑不存在 |
| 409 | EMAIL_ALREADY_EXISTS | Email 重複 |
| 413 | PAYLOAD_TOO_LARGE | Body 超過限制 |
| 415 | UNSUPPORTED_MEDIA_TYPE | Body API 不支援的內容類型 |
| 429 | TOO_MANY_REQUESTS | 觸發限流 |
| 500 | INTERNAL_SERVER_ERROR | 未預期錯誤或資料庫錯誤 |

`code`、`message` 必填，`requestId` 必填且與 Log 相同。實作時由共用 helper 併入實際可能回傳的共通錯誤（有 JSON body：400、413、415；修改資料：403；套用限流：429；皆有 500），不得漏登或增加不可能發生的狀態。錯誤不回傳 stack／SQL／敏感資料。

### 4.2 CurrentUserResponse

| Field | Type |
| --- | --- |
| id | UUID string |
| name | string |
| email | email string |
| role | USER / ADMIN |
| createdAt | datetime string |

全部必填，僅供本人或剛成功註冊之帳號回應；不當作公開作者 DTO。

### 4.3 creatorName（共用顯示欄位）

後端產生單一字串，列表及詳情共用，不另外回傳來源或作者 ID。

| 條件 | creatorName |
| --- | --- |
| created_by_id = NULL | 系統提供 |
| UUID 有對應會員 | 會員名稱（Seed 會員為小寫英文） |
| UUID 無對應會員 | 建立食譜的帳號已刪除 |

### 4.4 RecipeSummaryResponse

| Field | Type |
| --- | --- |
| id | UUID string |
| name | string |
| imageUrl | HTTPS URL string / null |
| creatorName | string |
| isFavorited | boolean |

全部欄位必填，訪客 isFavorited = false，會員為 true/false；UI 另外透過登入狀態決定是否顯示「登入後收藏」。後端一次查詢計算，不另外讀取逐筆收藏 API。imageUrl null 由前端顯示「沒有圖片」，瀏覽器載入 error 顯示「圖片不存在」；API 不回傳 imageExists、不遠端探測。

### 4.5 RecipeDetailResponse

包含全部 RecipeSummaryResponse 欄位，另有：

| Field | Type |
| --- | --- |
| ingredients | string（多行純文字） |
| instructions | string（多行純文字） |
| canEdit | boolean |
| canDelete | boolean |
| createdAt | datetime string |
| updatedAt | datetime string |

`canEdit`、`canDelete` 僅在登入會員是 source=user 食譜的建立者時同為 true，用以顯示修改／刪除按鈕；ADMIN 不例外。後端寫入仍須驗證權限，不信任 UI 值，不回傳原 created_by_id。

### 4.6 RecipePageQuery、RecipePageResponse

RecipePageQuery 為一般、已收藏及未收藏共用查詢；僅 GET /api/recipes 額外支援 RecipeListQuery（增加 sort）：

| Query | Type | Default / Rule |
| --- | --- | --- |
| q | optional string | trim；省略／空白不搜尋；max 160 字元；名稱不區分大小寫的子字串查詢 |
| page | optional positive integer | 1；最大 10,000 |
| pageSize | optional positive integer | 12；最大 50 |

`RecipeListQuery` 另有選填 `sort`：recent（預設）或 random；random 模式僅允許 page=1（含省略），可搭配 q/pageSize，其他值回 400。已收藏／未收藏不接受 sort，維持原本排序。

Query 的 wire 值是文字；驗證後轉為整數；拒絕重複、空數字、負數、小數及非數字。數字超過上限 400。

```json
{
  "items": [],
  "page": 1,
  "pageSize": 12,
  "total": 0,
  "totalPages": 0
}
```

- `items: RecipeSummaryResponse[]`；`total` 為套用篩選後分頁前總數。`totalPages = ceil(total/pageSize)`。一般分頁超出最後頁回傳 200、空 items；random 不允許 page>1。
- 一般（recent）與未收藏按 recipes.created_at DESC、id DESC；已收藏按 favorites.created_at DESC、id DESC。random 在篩選後以 ORDER BY RANDOM() LIMIT pageSize 取得每次不重複的樣本（不同請求可能重複），total／totalPages 仍依上述公式表示符合條件的資料量；UI 隱藏 random 分頁，使用「再隨機推薦」重新抽樣或切換 recent 分頁。
- 於 PostgreSQL 查詢及分頁；不先載全部再過濾。已收藏結果 isFavorited=true，未收藏=false。

### 4.7 RecipeIdParams、FavoriteStateResponse

- Params：`recipeId` 必填 UUID。
- FavoriteStateResponse：`recipeId` UUID、`isFavorited` boolean，皆必填。

## 5. Auth API

### 5.1 POST /api/auth/register

`auth: none`。RegisterBody：name、email、password 均必填；name trim 非空 max 100，email 合法 max 254 並正規化；password 非空且 UTF-8 <=72 bytes，不 trim、不檢查複雜度。拒絕其他欄位。

- bcryptjs 隨機 Salt 雜湊，保存完整 Hash。UUID/Role/Stamp 由後端設定。
- Email UNIQUE 防止重複。成功不自動登入、不簽發 Cookie。
- **201 CurrentUserResponse**；錯誤 400、403、409、413、415、429、500。

### 5.2 POST /api/auth/login

`auth: none`。LoginBody：email、password 必填，驗證同 register。密碼比對失敗回 401 INVALID_CREDENTIALS。

- 每次成功登入新建一筆 Refresh Token；Access Token exp 600 秒、Refresh expiry 3,600 秒。
- **200 CurrentUserResponse**，Set-Cookie：Access、Refresh。JSON 不包含任何 Token 原文。
- 錯誤 400、401、403、413、415、429、500。

### 5.3 POST /api/auth/refresh

`auth: refresh`。無 Body，不要求有效 Access。

- 驗證 Refresh Cookie hash、歸屬會員、未撤銷且未到期。
- 剩餘 >= 1,200 秒：不修改 Refresh DB／Cookie；只重新簽發 Access Token。
- 0 < 剩餘 < 1,200 秒：將原紀錄 expires_at 更新為現在 + 3,600 秒，延長同一 Refresh Cookie 期限。id/hash/字串/created_at 保持不變。
- 每次成功簽發新的 JWT（600 秒、相同 rtid、新 jti）。不 Rotation，不新增 Refresh row；前一 JWT 不因重新簽發立即無效。

**200 RefreshResponse**：

```json
{"accessTokenExpiresAt":"2026-01-01T00:10:00.000Z"}
```

Set-Cookie：Access 每次設定；Refresh 只有延期時重新設定（若並行請求觀察到已延期且要同步 Cookie，使用資料庫剩餘有效秒數，不另延 DB）。錯誤 401、403、429、500；失敗不清除可能被其他成功請求更新的 Cookie，不無限重試。

### 5.4 POST /api/auth/logout

`auth: refresh`。無 Body；有效 Refresh 即可登出，不要求未過期 Access。只撤銷該筆 Refresh、清除目前 Cookie。

**204 無內容**，Set-Cookie 清除。若 Refresh 無效仍清除目前 Cookie 並回傳 401，前端視為已登出；其他一般 401 不採這種清除行為。錯誤 401、403、500。

### 5.5 POST /api/auth/logout-all

`auth: access`。無 Body；後端以目前會員 ID 更新所有未撤銷 Refresh Token（不接受 userId、deviceId）。不新增裝置表，不需更新 Security Stamp。其他裝置下一次 Auth 驗證即拒絕。**204 無內容**並清除目前 Cookie；錯誤 401、403、500。

### 5.6 GET /api/auth/status

`auth: access`。無 Body / Query，只讀目前有效 JWT 的必要資訊。

**200 AccessTokenStatusResponse**：

```json
{
  "type": "JWT",
  "jti": "f47ac10b-58cc-4372-a567-0e02b2c3d479",
  "issuedAt": "2026-01-01T00:00:00.000Z",
  "expiresAt": "2026-01-01T00:10:00.000Z",
  "valid": true,
  "upstreamRefreshTokenValid": true,
  "securityStampVerified": true
}
```

全部必填；只驗證成功才 200，因此三個驗證狀態皆為 true。前端可依到期時間顯示倒數，但後端才是有效性權威。不回傳 Refresh Token 紀錄、到期時間、raw token、完整 stamp。Access 無效、缺失或過期回 401；不試圖 decode 已失效/已被瀏覽器移除的憑證，不在本 API 自動延期。錯誤 401、500。

## 6. Users API

### 6.1 GET /api/users/me

`auth: access`。無 Body/Query，查詢本人。**200 CurrentUserResponse**；錯誤 401、500。

### 6.2 PATCH /api/users/me/password

`auth: access`。ChangePasswordBody：currentPassword、newPassword 均必填、非空、UTF-8 <=72 bytes、不 trim；不要求不同複雜度。

驗證舊密碼，bcryptjs 新 Salt，交易內更新 hash、stamp 及撤銷所有 Refresh Token；清除目前 Cookie、要求用新密碼登入。**204 無內容**；錯誤 400（包含舊密碼錯誤）、401、403、413、415、429、500。

### 6.3 DELETE /api/users/me

`auth: access`。無 Body；前端確認，不額外要求再輸入密碼。只刪本人 users row；CASCADE 清除 Token 與本人收藏，保留其食譜、created_by_id、其他會員對這些食譜的收藏。**204 無內容**並清除 Cookie；錯誤 401、403、500。

## 7. Recipes API

### 7.1 GET /api/recipes

`auth: optional-access`。RecipeListQuery（預設 recent；首頁 SSR 預設 random，預設 pageSize=12）。例如 `GET /api/recipes?sort=random&pageSize=12`。**200 RecipePageResponse**；錯誤 400、500。

### 7.2 GET /api/recipes/unfavorited

`auth: access`。RecipePageQuery；以本人 ID 篩選未收藏資料。**200 RecipePageResponse**；錯誤 400、401、500。

### 7.3 GET /api/recipes/:recipeId

`auth: optional-access`。RecipeIdParams。**200 RecipeDetailResponse**；作者刪除仍可瀏覽。錯誤 400、404、500。

### 7.4 POST /api/recipes

`auth: access`。CreateRecipeBody：

| Field | Type | Required | Rule |
| --- | --- | --- | --- |
| name | string | Yes | trim 非空，max 160 |
| ingredients | string | Yes | trim 非空，max 10,000；保留內部換行 |
| instructions | string | Yes | trim 非空，max 10,000；保留內部換行 |
| imageUrl | HTTPS URL string / null | No | max 2,048；省略/NULL -> NULL；表單空白先轉 null |

```json
{"name":"番茄炒蛋","ingredients":"番茄 2 顆\n雞蛋 3 顆","instructions":"切番茄\n打蛋\n炒熟","imageUrl":null}
```

會員 ID 與 source=user 由後端取得，source_id=NULL；不接受其他 Body 欄位。寫入確認會員仍存在，防止帳號刪除後新建食譜。**201 CreateRecipeResponse**：`{"id":"f47ac10b-58cc-4372-a567-0e02b2c3d479","name":"番茄炒蛋"}`，Location `/api/recipes/{id}`。錯誤 400、401、403、413、415、500。

### 7.5 PUT /api/recipes/:recipeId

`auth: access`。RecipeIdParams + UpdateRecipeBody（共用 CreateRecipeBodySchema）；完整替換可編輯欄位 name、ingredients、instructions、imageUrl。前 3 項必填；imageUrl 省略或 null 都清除，不是部分更新。其他欄位一律拒絕。

以 `id + created_by_id + source=user` 原子條件更新，設定 updated_at；不修改食譜 ID、建立者、來源、created_at 或既有收藏。系統、其他人建立的食譜（包含 ADMIN 操作）或不存在的 ID 統一 404 RECIPE_NOT_FOUND。**200 UpdateRecipeResponse**（同 CreateRecipeResponse，id/name）；錯誤 400、401、403、404、413、415、500。

### 7.6 DELETE /api/recipes/:recipeId

`auth: access`。RecipeIdParams，無 Body。使用 `id + created_by_id + source=user` 原子條件刪除；不得刪除其他會員或系統／外部食譜。成功移除食譜與所有相關收藏（FK CASCADE）。**204 無內容**；未刪到可操作食譜統一 404 RECIPE_NOT_FOUND。錯誤 400、401、403、404、500。

## 8. Favorites API

### 8.1 GET /api/favorites

`auth: access`。RecipePageQuery，以本人 ID 篩選。**200 RecipePageResponse**；錯誤 400、401、500。

### 8.2 PUT /api/favorites/:recipeId

`auth: access`。RecipeIdParams，無 Body。食譜須存在；以登入會員 ID 安全 upsert/conflict handling，重複操作不建立第二筆。**200 FavoriteStateResponse**：`{"recipeId":"f47ac10b-58cc-4372-a567-0e02b2c3d479","isFavorited":true}`；錯誤 400、401、403、404、500。

### 8.3 DELETE /api/favorites/:recipeId

`auth: access`。RecipeIdParams，無 Body。食譜須存在；只移除本人收藏，原本未收藏仍成功。**200 FavoriteStateResponse**（isFavorited=false）；錯誤 400、401、403、404、500。

## 9. 頁面與 HTTP 配合

- SSR 直接使用相同 Service，不經 HTTP 自呼叫 API。登入、註冊、建立、修改、刪除、收藏、修改密碼、登出等可用 Fetch API；結果更新局部頁面或導回對應頁面。食材／步驟的 textarea 直接送文字，以 CSS 保留換行。
- SSR `/recipes/mine` 由個人帳號頁連入，以目前登入 userId 篩選本人食譜，使用既有 Service 分頁，不新增公開 JSON API；`/recipes/:recipeId/edit` 僅允許建立者。
- 隨機推薦和一般列表的收藏按鈕由 isFavorited（FavoriteStateResponse 同名欄位）初始化；收藏 PUT/DELETE 成功才局部更新按鈕，失敗保留原狀態。
- 另提供 `/docs` Swagger UI、`GET /openapi.json`、`GET /healthz`；這些基礎設施端點不屬 18 支業務 API。SSR route 不進 OpenAPI registry。
- Token 失效時，前端正常嘗試一次 `POST /api/auth/refresh`，按 AUTHENTICATION.md 處理；非冪等操作只在確定被認證 Middleware 拒絕、尚未執行時才重試。
- 公開列表／詳情可以用匿名身份瀏覽；已登入的個人化操作仍需受保護 API。

## 10. 驗收

所有 18 支 API 的請求、回應、認證、狀態碼、Header 與 OpenAPI 註冊一致；依 TESTING.md 執行。不要另外手寫 Swagger YAML 或複製 Zod 型別。此處 URI、分頁上限、修改／刪除 404、Response 欄位等為 v3 統一介面決策。
