# RecipeHub — Architecture

> 輕量、功能模組化的 Express 專案。以可讀性、可測試及可維護性為主；不追求完整 Clean Architecture／自訂 Framework。未開始實作的檔案為建議目錄。

## 1. 系統結構

```mermaid
flowchart TD
    B[Browser HTML CSS Vanilla JS] --> A[Express app.ts]
    A --> P[Page Router / Handlebars]
    A --> J[JSON API Router / Register API Route]
    J --> V[Zod Validation Auth Middleware]
    P --> C[Page Controller]
    V --> K[API Controller]
    C --> S[Feature Services]
    K --> S
    S --> R[Prisma Repositories]
    R --> DB[(PostgreSQL)]
    J --> O[OpenAPI Registry / Swagger UI]
    I[Build-time import and Seed] --> DB
```

- Modular Monolith：Auth、Users、Recipes、Favorites 四個功能模組。共用 Service 的業務規則，SSR 不自呼叫自己的 HTTP API。
- HTTP 層包含 auth、input、status code、render、Cookie；Service 管理業務與交易；Repository 只處理資料查詢及保存。可使用函式或 class，無需為簡單操作建立額外的 UseCase/Entity/ValueObject 層。
- 共用 DB、logger、config、route registry。Prisma Client 建立一次於 composition root，測試可注入隔離實例；不要在每個 request new PrismaClient。

## 2. 建議目錄

```text
recipe-hub/
├── AGENTS.md
├── README.md                        # 後續撰寫
├── docs/
│   ├── REQUIREMENTS.md
│   ├── DATABASE.md
│   ├── API.md
│   ├── API-CONVENTIONS.md
│   ├── ARCHITECTURE.md
│   ├── AUTHENTICATION.md
│   ├── TESTING.md
│   └── DEPLOYMENT.md
├── src/
│   ├── app.ts                       # createApp(dependencies)
│   ├── server.ts                    # lifecycle, DB retry, listen, shutdown
│   ├── config.ts                    # Zod env validation
│   ├── composition.ts               # 明確建立及注入依賴
│   ├── shared/
│   │   ├── db/prisma.ts
│   │   ├── logging/logger.ts
│   │   ├── errors/app-error.ts
│   │   ├── api/
│   │   │   ├── api-route.types.ts
│   │   │   ├── register-api-route.ts
│   │   │   ├── openapi-registry.ts
│   │   │   ├── openapi-document.ts
│   │   │   └── error.dto.ts
│   │   └── middleware/
│   │       ├── request-id.ts
│   │       ├── request-logger.ts
│   │       ├── auth.middleware.ts
│   │       ├── origin.middleware.ts
│   │       ├── rate-limit.ts
│   │       └── error-handler.ts
│   └── modules/
│       ├── auth/
│       │   ├── auth.dto.ts
│       │   ├── auth.api.routes.ts
│       │   ├── auth.page.routes.ts
│       │   ├── auth.controller.ts
│       │   ├── auth.service.ts
│       │   └── refresh-token.repository.ts
│       ├── users/
│       ├── recipes/
│       └── favorites/              # 依實際需求各建 dto/routes/service/repository
├── views/
│   ├── layouts/main.handlebars
│   ├── partials/nav.handlebars
│   ├── partials/recipe-form.handlebars
│   ├── auth/
│   ├── users/
│   ├── recipes/
│   ├── favorites/
│   └── errors/
├── public/
│   ├── css/style.css
│   ├── js/api.js                    # 同源 Fetch、一次刷新、錯誤處理
│   ├── js/recipes.js                # 收藏、建/改/刪食譜及圖片 fallback
│   └── images/recipe-placeholder.png
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   ├── seed.ts
│   └── seed-data/recipes.json
├── scripts/import-recipes.ts
├── tests/
│   ├── unit/
│   ├── integration/
│   └── helpers/
├── logs/                            # 本地執行產生；Git ignore
├── docker/postgres/                 # Demo Repository 才加入 PGDATA 映像建置腳本
├── Dockerfile
├── compose.yaml
├── .dockerignore
├── .gitignore
├── .env.example
├── package.json
├── package-lock.json
├── tsconfig.json
├── eslint.config.js
└── vitest.config.ts
```

不因目錄樹提前建立空檔案或無用 class。Prisma 版本可能要求 `prisma.config.ts` 等對應配置，依實際鎖定版本建立。PLANS.md、PROGRESS.md 可於開始階段開發前依需求另建立；本次更新九份規格及既有 schema 目錄說明，未建立應用程式。

## 3. 模組職責

| 模組 | API | 主要依賴 |
| --- | --- | --- |
| Auth | 6 | users、refresh_tokens、password/hash/JWT helper |
| Users | 3 | users、refresh_tokens；改密碼、刪除帳號 |
| Recipes | 6 | recipes、建立者公開資訊、favorites 查詢 |
| Favorites | 3 | favorites、recipes |

Repository 簡單暴露實際查詢操作，不寫 generic repository；服務層驗證所有權與業務狀態，DB 最後以 Unique、FK、atomic WHERE 防護。可在 Service 以同一 Prisma Transaction 進行相關資料操作，Repository 支援 tx client；不單獨巢狀 Transaction。

- Auth Service 依賴 Users Repository，不依賴 Users Service/Controller；Users Service 可使用共用 password/hash 與 Refresh Repository。避免 Auth↔Users 循環依賴。
- Recipes 與 Favorites 共享必要查詢／DTO mapper，避免互相調用兩個 Service 形成循環。沒有真 FK 的作者透過批次查詢或參數化 LEFT JOIN。
- 讀取 recipe detail 組合 `canEdit`/`canDelete`，全部列表與詳情（含隨機推薦）組合 `isFavorited`，作者只輸出 `creatorName`。以 JOIN/EXISTS 或批次查詢避免 N+1；訪客 isFavorited=false。修改／刪除在 DB 執行 id + creator + source 條件，前端值不是授權。個人帳號的本人食譜清單共用 Recipe Service，以認證 userId 篩選，不新增 API。
- 外部 DummyJSON importer 是獨立 scripts，不加入 HTTP 依賴或公開匯入 Endpoint。Zod 驗證原始外部陣列 -> Mapper join("\n") -> 驗證本地 TEXT DTO -> 本地 Snapshot -> Seed。Runtime 不接觸外部陣列，也不呼叫 DummyJSON；Seed 僅使用 Snapshot 與固定展示帳號設定初始化 4 帳號與 70 筆食譜。

## 4. Application Composition

`composition.ts` 建立 config、Prisma Client、repositories、services、auth middleware、logger，將明確依賴傳入 `createApp()`，無 service locator 或 DI container。可用 object/function injection，不必為每項依賴建立 class。

`app.ts`：配置 express、依 route 掛載 body parser、cookie-parser、Handlebars、靜態檔案、requestId、Morgan、API/SSR router、404/500、OpenAPI 生成。匯入 app module 不自動 listen 或 process.exit；測試可使用 Supertest 直接呼叫 Express app。

`server.ts`：驗證環境變數、建立 Log、執行有限次 DB startup retry、確認 schema 準備完成後 listen；註冊 SIGTERM/SIGINT，停止 HTTP、釋放 DB；生命週期細節見 DEPLOYMENT.md。

## 5. Middleware 順序

1. requestId（後端產生）、HTTP request logging。
2. 共用設定、安全 Header、靜態資源、cookie-parser。
3. 對修改請求進行同源檢查；有 Body Schema 的 JSON API 掛載 body/content-type 限制與解析；對指定 Auth API 套用限流（可前置以保護 CPU）。
4. 註冊函式依 contract 選 auth/validation、handler。各 Route 保留一致順序，認證拒絕發生在任何業務寫入前。
5. `/api/...` 不存在回 JSON 404；Page Router 不存在回 SSR 404；最後 Error Handler 依 API/SSR 轉成安全回應。

公開 API `optional-access` 非必要不認證；可判斷 Cookie 是否存在。JWT/DB 認證在同一請求最多做一次，非必要不加重資料庫。

## 6. 頁面路由（非 OpenAPI）

| Page GET | 功能 |
| --- | --- |
| `/` | 首頁預設隨機 12 筆，sort=random/recent、q/page/pageSize；random 不分頁 |
| `/recipes/new` | 建立食譜（先於參數路由） |
| `/recipes/mine` | 我建立的食譜（登入，先於參數路由） |
| `/recipes/:recipeId/edit` | 修改食譜（僅建立者） |
| `/recipes/:recipeId` | 詳情、收藏及可修改／刪除的本人按鈕 |
| `/favorites` | 已收藏 |
| `/favorites/unfavorited` | 未收藏 |
| `/auth/login` | 登入 |
| `/auth/register` | 註冊 |
| `/auth/status` | Access Token 狀態頁 |
| `/users/me` | 個人帳號、我建立的食譜入口、改密碼、登出所有裝置、刪帳號 |

Handlebars layouts/partials 依 SSR auth context 顯示 Navigation Bar；登入有「登出」，個人帳號頁有「登出所有裝置」。我的收藏頁提供未收藏入口，個人帳號頁連往本人食譜清單。建立與修改頁共用 recipe-form Partial；textarea 直接提交純文字，詳細頁以 escape、white-space: pre-wrap、overflow-wrap: anywhere 顯示。隨機列表顯示 isFavorited，使用既有收藏 API Fetch 成功後局部更新；不逐筆發送查詢。不把 API path 當 Page path。操作使用 JSON API/Fetch 共用 Service；讀取 SSR 頁面不得直接改變 DB 或延長 Refresh Token，刷新按 AUTHENTICATION.md。

## 7. 設計與程式品質

- 使用 TypeScript strict、NodeNext ESM；相容的 tsx dev、tsc build、typescript-eslint strict-type-checked。避免實作時用全域 any 或非必要 type assertion。
- 環境變數集中 Zod 驗證，Secret 不設公開預設值；時間與 TTL 明確秒／毫秒轉換。
- 主 Repository 的共用 Logger 為 Winston JSON Console + winston-daily-rotate-file，UTC 每日單檔 logs/application-YYYY-MM-DD.log、預設保留 14 天、不另按 level 或大小分檔。Morgan 使用同一 requestId，記錄 method/path/status/duration；另記 server lifecycle、DB retry、認證事件、錯誤、Seed／Import。不得記錄 Cookie、Authorization、Body／完整 query、密碼或其他秘密。實際 Cloud Run 另建 recipe-hub-demo Repository，只切換共用 Logger transport 為 JSON stdout/stderr 並加入部署配置；Service/Controller 無需感知日誌寫入位置。
- 所有 API 使用同一 ErrorResponse；頁面使用 Handlebars 404/500；未預期錯誤 Log 可包含必要技術上下文但必須去除秘密。
- npm scripts 建議：`dev`（tsx watch）、`typecheck`（tsc --noEmit）、`lint`、`test`（vitest run）、`test:watch`、`build`（tsc）、`start`（node dist/server.js）、`db:migrate`、`db:seed`、`import:recipes`。script 實際參數依專案版本；views/public 放於 runtime 可用路徑並納入 Docker image。

## 8. 可擴充性而非現階段實作

OAuth 將來增加新 Auth provider 與必要資料表；ADMIN 角色已預留，可新增管理路由及權限；Redis 將來可替換部分狀態／限流 adapter；不先建立空介面或實作。MVP 不改四張表／18 支 API。
