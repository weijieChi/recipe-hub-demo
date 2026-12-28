# RecipeHub — API Conventions

> 註冊規約。API.md 定義 18 支業務 API；Zod + Route Contract 為實際可執行的 API 與 OpenAPI 單一來源。

## 1. 套件與設計

| 套件 | 責任 |
| --- | --- |
| express | Router / Middleware |
| zod | DTO、驗證及型別推導 |
| @asteasolutions/zod-to-openapi | OpenAPI Registry、Generator V31 |
| swagger-ui-express | Swagger UI |
| vitest / supertest | DTO、HTTP 與 OpenAPI 一致性測試 |

選擇與 Zod 4、Express 5 相容的版本並 lockfile。OpenAPI 3.1，由實際註冊自動產生；不反射掃描 Express 私有結構、不手寫另一份 OpenAPI YAML、無 Decorator。`registerApiRoute()` 是本專案的小型註冊函式，不是套件內建 API。

## 2. DTO 基本規則

- 每模組 `*.dto.ts` 使用 Zod Schema，從 `z.infer` / `z.output` 推導型別；不用重複的 interface。區分 `ParamsSchema`、`QuerySchema`、`BodySchema`、`ResponseSchema`。
- Body 採 `z.strictObject()` 等明確驗證，禁止接受未宣告欄位（尤其 role、userId、createdById、source）。Params/Query 嚴格驗證；不得寫回 Express 5 的 req.query，使用已驗證的 handler context 或 locals。
- DTO 描述 HTTP 傳輸，不直接暴露資料庫模型。明確 optional vs nullable。回應時間 ISO 8601 字串（日期不是 Date object）。
- 回應由 controller/service mapper 明確提取公開欄位；測試/開發驗證 Response Schema；正式展示可使用同一 helper 驗證，不需要額外框架。
- private user DTO 只供本人；食譜作者只提供 creatorName 顯示字串；不輸出 Hash、Token 原文、完整 Security Stamp。
- URL params/query 的傳輸是文字。若透過 coerce、transform 或 refine，需確認 OpenAPI 表示的實際輸入格式，必要時描述無法自動表達的約束；不要假設 Zod 的自訂 refine 會全部轉成 JSON Schema。

## 3. 集中驗證限制（展示初始值）

| 欄位 | 規則 |
| --- | --- |
| UUID | `z.uuid()`（實際建立預設 UUID v4） |
| User name | trim，1–100 字元 |
| Email | trim + lowercase，email format，max 254 |
| Password / currentPassword / newPassword | 非空且 UTF-8 <=72 bytes；不 trim、不要求複雜度 |
| Recipe name | trim，1–160 字元 |
| ingredients / instructions | 多行純文字，trim 後 1–10,000 字元，保留內部換行 |
| imageUrl | optional nullable HTTPS URL，max 2,048 字元；SSR 空白正規化 null |
| q | optional，trim，max 160 字元；空白不搜尋 |
| page | 正整數，預設 1，最大 10,000 |
| pageSize | 正整數，預設 12，最大 50 |
| sort（僅 GET /api/recipes） | recent / random，預設 recent；random 僅 page=1 |
| HTTP Body | JSON parser 上限 256 KiB，額外拒絕不支援的 content type |

最大長度指 Zod string length 規則，Password 例外以 `Buffer.byteLength(value, 'utf8')` 判斷，避免 bcryptjs 靜默截斷。以 Schema 共用常數集中管理，不為每支 API 重複設定。

## 4. 食譜 DTO 範例

```ts
import { z } from 'zod';

const RecipeTextSchema = z.string().trim().min(1).max(10000);

export const CreateRecipeBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  ingredients: RecipeTextSchema,
  instructions: RecipeTextSchema,
  imageUrl: z.string().max(2048).url()
    .refine(value => /^https:\/\//i.test(value))
    .describe('HTTPS 圖片網址，可省略或為 null')
    .nullable().optional(),
});
export type CreateRecipeBody = z.infer<typeof CreateRecipeBodySchema>;

export const UpdateRecipeBodySchema = CreateRecipeBodySchema;
export type UpdateRecipeBody = z.infer<typeof UpdateRecipeBodySchema>;

export const CreateRecipeResponseSchema = z.object({
  id: z.uuid(),
  name: z.string(),
});
export type CreateRecipeResponse = z.infer<typeof CreateRecipeResponseSchema>;

export const UpdateRecipeResponseSchema = CreateRecipeResponseSchema;
export type UpdateRecipeResponse = z.infer<typeof UpdateRecipeResponseSchema>;
```

食材／步驟與 DB `TEXT` / Prisma `String @db.Text` 一致；外部陣列於 import mapper 先轉純文字。PUT 完整替換可編輯欄位，省略 imageUrl 等同 null，建立與修改共用 DTO。RecipeSummaryResponse/RecipeDetailResponse 共用 creatorName、isFavorited 布林；訪客 isFavorited=false。圖片存在性由瀏覽器處理；不可於 refine 中向遠端 URL 發送請求。JSON API 的 imageUrl 空字串無效；SSR/瀏覽器表單先正規化為 null。詳細 Response Schema 依 API.md。

## 5. Route Contract 與註冊函式

| Field | 說明 |
| --- | --- |
| method | get/post/put/patch/delete 小寫 |
| path | 完整 Express 路徑，含 `/api` |
| operationId | 唯一、穩定的操作名稱，見 API.md |
| tags | Auth/Users/Recipes/Favorites |
| summary | 操作摘要 |
| auth | none / optional-access / access / refresh |
| request.params/query/body | 對應 Zod Schema（無則省略） |
| responses | Status → description、schema（可選）、headers（可選）、media type |
| handler | 由註冊函式接收，使用已驗證的 context |

```ts
registerApiRoute(apiRouter, {
  method: 'post',
  path: '/api/recipes',
  operationId: 'createRecipe',
  tags: ['Recipes'],
  summary: '建立食譜',
  auth: 'access',
  request: { body: CreateRecipeBodySchema },
  responses: {
    201: {
      description: '食譜建立成功',
      schema: CreateRecipeResponseSchema,
      // Location header 由共用 route metadata 轉成 OpenAPI header 定義
      headers: { Location: { description: '新食譜資源位置', schema: z.string() } },
    },
    ...commonJsonBodyErrors,
    ...commonAccessErrors,
    ...commonWriteErrors,
    ...commonServerErrors,
  },
}, recipeController.create);
```

以上是本專案介面範例，並非已可執行的程式。各 common error helper 應是簡單且明確的對應表，不建立自訂框架；只加入實際可回傳的狀態。`registerApiRoute`：

1. 驗證 Method + Path、operationId 唯一，path params 與 Schema 一致。
2. 按 auth、method、limit policy 加入對應 Middleware（同源檢查、認證、限流、Zod 驗證）；執行實際安全檢查。
3. 使用同一 method/path/handler 註冊 Express；API Router 掛載 `/`，不再加一次 `/api`。
4. 轉換 Express `:recipeId` 為 OpenAPI `{recipeId}`。只使用固定路徑與單段命名參數；所有 Path Params required。固定路徑優先註冊；GET /api/recipes/unfavorited 先於 GET /api/recipes/:recipeId。PUT 與 DELETE 可共用 path 但 method/opId 不同。
5. 將 request body/response schema 包成 `application/json` 內容；204 只含 description/header，不帶 body。登錄到 OpenAPIRegistry.registerPath()。

共用錯誤 Schema 與轉換小函式即可；不處理真正業務、SQL、JWT 驗證實作。

## 6. OpenAPI 產生

```mermaid
flowchart TD
    D[Zod DTO] --> R[Route Contract]
    R --> E[Express Router and middleware]
    R --> O[OpenAPIRegistry]
    O --> J[OpenApiGeneratorV31 / openapi.json]
    J --> S[Swagger UI / docs]
```

- 初始化 Zod OpenAPI 擴充（使用 `.openapi()` 時呼叫 `extendZodWithOpenApi(z)` 一次並確保載入順序）；可重用 Schema 使用穩定唯一名稱，必要時 `registry.register()`。
- `createApp()` 使用獨立 registry，modules 完成註冊後 `new OpenApiGeneratorV31(registry.definitions).generateDocument(...)`。OpenAPI 3.1，`servers` 採同源相對路徑，不依未信任 Host header 生成任意網址。
- `GET /openapi.json` 回傳生成文件；`/docs` Swagger UI。不要在每次請求重新註冊。CI 可匯出但不手動維護 JSON。
- Cookie security schemes：`type: apiKey`, `in: cookie`, name 依 AUTHENTICATION.md 的 access_token 與 refresh_token。`none` 用空 security 陣列；`optional-access` 用 `{}` 與 Access 替代；`access`/`refresh` 各自正確引用 scheme。
- 登入／Refresh 的 Set-Cookie 行為列於 Response；logout/logout-all/改密碼/刪帳戶清除 Cookie。Refresh metadata 註明只有實際延期才重設同一 Refresh Cookie；Token 狀態只用 Access Cookie。
- Swagger UI 同源；正常登入後供瀏覽器自動帶 Cookie。瀏覽器不能手動設定 Cookie header，不建立 Bearer 或 bypass 只為 Swagger 展示；用 Supertest agent 驗證完整流程。

## 7. 錯誤、Logging 與 HTTP

```ts
export const ErrorResponseSchema = z.object({
  code: z.string(),
  message: z.string(),
  requestId: z.string(),
});
```

- JSON API 全域 Error Handler 對應 API.md；400 輸入、401 認證、403 CSRF/權限、404、409、413、415、429、500。未預期 Response contract 不符屬 500，不當成使用者錯誤。
- 每個 Request 產生 requestId，Winston、Morgan 與 error DTO 使用同一 ID；主 Repository 透過共用 Logger 輸出每日單檔及 Console，Cloud Run demo 另建 Repository 改為 JSON stdout/stderr。500 不暴露堆疊、SQL 或敏感資料。
- 有 Request Body Schema 的 JSON route 掛載 256 KiB 限制的 JSON parser 並驗證 Content-Type；無 Body 的操作不解析／不使用 Body，也不要求 Content-Type。有限流的 API 列出 429，其他依實際 middleware。
- 不使用 `GET` 改變業務或認證狀態。敏感與個人化回應 `Cache-Control: no-store`。

## 8. 驗收

- 18 支業務 API 的 Method/Path/operationId/Auth/Schema/Response 一致，重複路由、操作名稱拒絕。
- Path param 格式一致；Zod 驗證與 API response DTO 正確；204 無 body；Session/Rotation 相關舊契約不再存在。
- `/openapi.json` 是有效 OpenAPI 3.1，`/docs` 正常；未收藏固定路由不是 UUID；建立與修改 Body/Response Schema 共用；sort=random 僅首頁列表支援；SSR、health、docs 不被當成業務 API。

參考：[zod-to-openapi](https://github.com/asteasolutions/zod-to-openapi)、[Swagger UI limitations](https://swagger.io/docs/open-source-tools/swagger-ui/usage/limitations/)。
