# RecipeHub — Agent Instructions

## 1. Project Objective

開發小型 Node.js 後端求職展示專案：會員、JWT 與 Opaque Refresh Token、食譜、收藏、資料庫約束、REST API、自動化測試、Logging 與 Cloud Run 部署。食譜僅為業務載體，不擴充完整料理平台。優先完成、可維護、低耦合、可測試。

## 2. Source of Truth

開始工作前，閱讀與任務相關的規格：

| 文件 | 責任 |
| --- | --- |
| `docs/REQUIREMENTS.md` | MVP 功能、業務範圍、驗收 |
| `docs/DATABASE.md` | PostgreSQL 資料表、FK、索引、Seed |
| `docs/API.md` | 18 支 JSON API 契約 |
| `docs/API-CONVENTIONS.md` | Zod DTO、路由及 OpenAPI 註冊規約 |
| `docs/ARCHITECTURE.md` | 模組、分層、目錄、依賴方向 |
| `docs/AUTHENTICATION.md` | Token、Cookie、認證、登出與延期 |
| `docs/TESTING.md` | Vitest、Supertest、測試策略 |
| `docs/DEPLOYMENT.md` | Docker、Cloud Run、Server lifecycle |

若同一要求出現衝突，優先以 REQUIREMENTS.md 的業務決策及對應責任文件的細節為依據；不可自行更改已確認的業務契約。先指出衝突並詢問，確認後同步相關文件。若 `PLANS.md`、`PROGRESS.md` 已存在，閱讀及更新；未建立時不得假設已有完成的階段。

## 3. Technology Stack

- Node.js 24、TypeScript、npm、ESM。
- Express 5、express-handlebars、HTML/CSS/Vanilla JavaScript、Fetch API。
- PostgreSQL、Prisma ORM、Zod 4；相容版本鎖於 package-lock.json。
- bcryptjs、jsonwebtoken、Node.js crypto、cookie-parser。
- typescript-eslint Strict Type Checked；Vitest、Supertest。
- Winston、winston-daily-rotate-file、Morgan、OpenAPI 3.1、Swagger UI。
- Docker、Docker Compose、Google Cloud Run。

## 4. Architecture and Scope Constraints

- 不使用 NestJS、Passport、express-session、SPA 框架、Decorator、Reflection、自訂大型 DI Container、微服務、Redis 或 Kubernetes。
- 使用函式／建構式的明確 Dependency Injection（DI）；不強迫每個模組建立 interface、class 或 use case。
- `app.ts` 與 `server.ts` 分離；Page Router 與 JSON API Router 分離並共用 Service。
- JSON API 使用完整 `/api/...` path；僅透過 `registerApiRoute()` 同時註冊 Express 與 OpenAPI。Page Router 不列入 Swagger。
- 僅四張業務資料表、18 支業務 API。食譜只需要名稱、食材（多行純文字）、步驟（多行純文字）、選填 HTTPS 圖片網址。DummyJSON 陣列在匯入 Snapshot 前轉為文字。
- `recipes.created_by_id` 不設 FK，刪除會員時保留食譜與原 ID。只有建立者可修改及刪除自己建立的食譜；ADMIN 無額外權限。系統食譜作者統一顯示「系統提供」，已刪除帳號的食譜保留。
- Refresh Token 每次登入產生一次。有效期 1 小時，剩餘不足 20 分鐘才直接更新 `expires_at`；不更換字串、不建立新紀錄、不實作 Rotation。Access Token 10 分鐘。
- 不增加裝置識別、Token Family、Session 資料表、管理員後台、食譜版本管理、實體圖片上傳等未要求功能。
- 公開首頁隨機推薦及一般列表共用 GET /api/recipes；登入會員的收藏狀態由後端一次查詢計算 isFavorited。個人帳號連結「我建立的食譜」，SSR 與 API 共用 Service。
- Seed：固定 admin、alice、bob、charlie 四個小寫英文展示名稱，密碼 12345 各自 bcryptjs 雜湊；系統 50 筆 DummyJSON、每人 5 筆隨機來源的獨立會員食譜，共 70 筆，初始無收藏、無 Token。沿用 Email 登入。
- 求職主 Repository 使用 Winston 本地 JSON 每日單檔與 Console；Cloud Run 另建 recipe-hub-demo Repository，僅調整 Logger transport 與部署設定，使用 Cloud Logging 收集 stdout/stderr。詳細見 DEPLOYMENT.md。

## 5. Development Rules

- 每次只實作目前指定階段；不要自行開始下一階段。
- 不任意更換框架、主要套件、API Contract；未確認的重大決策先詢問。
- 保持修改範圍最小；使用模組化、簡單而明確的程式碼，避免不必要抽象層。
- TypeScript strict；ESLint 使用 type-aware strict config。不得以 `any`、任意型別斷言、停用全域 lint 或忽略錯誤來規避檢查。
- 外部資料先經 Zod 驗證；DTO 型別從 Schema 推導；Request 與 Response 分開。
- 核心業務規則須有自動化測試。不要刪除測試或降低驗收標準來消除失敗。
- 不執行真實資料環境的清理、重置或部署；除非使用者明確要求，不操作雲端服務。

## 6. Basic Security

- 展示只使用假資料；不因非正式服務而取消認證、授權、所有權、輸入驗證及基本限流。
- 不記錄或回傳明文密碼、完整 bcrypt Hash、Token 原文、Cookie、資料庫憑證或 JWT signing secret。
- 不提交 `.env` 或真正憑證；不建立 Swagger／開發帳號的認證繞過機制。
- 不由前端決定 User ID、Role、食譜建立者或資料來源。
- 只使用參數化 SQL／Prisma；Handlebars 預設 HTML escaping，不渲染未信任的 HTML。
- Cookie 認證的修改請求遵守 AUTHENTICATION.md 的同源檢查。

## 7. Completion Rules

每階段完成後依實際可用 npm scripts 執行 lint、typecheck、相關 test、build。初始尚未建立的 script 應先隨該階段實作，不可假稱通過。回報修改檔案、測試結果、設計決策及限制；如有 PROGRESS.md 同步更新；完成當前階段後停止並等待下一項指示。

## Documentation Ownership

### Human-owned Documents

- AGENTS.md 與 docs/ 由人類維護。
- Agent 可以讀取文件，但不得自行新增、
  修改、刪除或重新命名其中的文件。
- 不得自行變更需求、API 契約、資料庫設計、
  認證規則或驗收標準。
- 發現規格衝突時，記錄於 agent/ISSUES.md，
  並向使用者提出問題。
- 只有取得使用者明確授權後，
  才能修改人類維護的規格文件。

### Agent-owned Documents

- Agent 必須自行建立及維護 agent/ 目錄。
- 在 agent/ 內保存開發計畫、實作進度、
  技術決策及待處理問題。
- 不得將尚未執行的測試記錄為通過。
- 不得以 Agent 自行產生的文件覆蓋
  AGENTS.md 或 docs/ 中的規格。
- 每個開發階段完成後更新相關紀錄，
  並隨該階段程式碼建立 Git Commit。