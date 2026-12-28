# RecipeHub — Requirements

> 修訂版 MVP 規格。食譜是後端功能的展示載體；不以完善的食譜平台為目標。所有資料均為展示用途，使用者不應填寫真實個人資料。

## 1. 專案目標與範圍

建立具備會員認證、食譜建立／修改／刪除、瀏覽／搜尋及收藏管理的 Web 應用程式，展示 REST API、關聯式資料庫、DTO、測試、Logging 與容器部署。前端以 SSR（express-handlebars）搭配原生 CSS、JavaScript 與 Fetch API。

固定 MVP：四張業務資料表、18 支 JSON API、四個食譜輸入欄位；不擴充食譜評分、營養、分類、標籤、社群等功能。

## 2. 技術需求

| 層級 | 技術 |
| --- | --- |
| Runtime / Language | Node.js 24、TypeScript、ESM、npm |
| Web / Frontend | Express 5、express-handlebars、HTML、CSS、Vanilla JS、Fetch API |
| DB | PostgreSQL、Prisma |
| DTO / API Docs | Zod 4、OpenAPI 3.1、Swagger UI |
| Auth | JWT Access Token、Opaque Refresh Token、HttpOnly Cookie、bcryptjs |
| Logging | Winston、winston-daily-rotate-file、Morgan |
| Quality | typescript-eslint Strict Type Checked、Vitest、Supertest |
| Deployment | Docker、Docker Compose、Google Cloud Run |

## 3. 會員角色

| 功能 | 訪客 | USER | ADMIN |
| --- | --- | --- | --- |
| 食譜瀏覽、隨機推薦、搜尋、分頁 | ✓ | ✓ | ✓ |
| 註冊、登入 | ✓ | — | — |
| 收藏、取消收藏、已收藏及未收藏 | — | ✓ | ✓ |
| 建立食譜、修改自己的食譜、刪除自己建立的食譜 | — | ✓ | ✓ |
| Token 狀態、個人資訊、修改密碼 | — | ✓ | ✓ |
| 登出目前裝置、登出所有裝置、刪除自己帳號 | — | ✓ | ✓ |

公開註冊固定 USER。ADMIN 僅保留資料欄位，MVP 沒有額外權限或後台。

## 4. 功能需求

### FR-01 會員管理

- 註冊、登入、查詢本人資訊、修改密碼、刪除帳號。
- Email 合法且唯一；統一使用 trim + lowercase 正規化。註冊後不自動登入。
- 會員 ID、Role、Security Stamp 由後端建立；不接受 Client 自行指定。
- 修改密碼須驗證舊密碼，成功後撤銷該會員所有 Refresh Token、更新 Security Stamp、清除 Cookie，使用新密碼重新登入。
- 刪除後相同 Email 可重新註冊，但取得新 UUID，不接管舊食譜。

### FR-02 密碼雜湊

- bcrypt.js（npm 套件 `bcryptjs`）非同步 hash／compare；每次註冊及修改密碼由套件產生新的隨機 Salt；完整 Hash 包含 Salt、cost，僅保存 `password_hash`，不另存 Salt。
- 展示預設 Work Factor 10，先不提高；如調整須依實際效能確認，正式環境不以本展示值為通用安全建議。
- 密碼只要求非空、UTF-8 長度不超過 72 bytes；不要求大小寫、數字、符號組合或其他複雜度規則；不得 trim 或截斷原密碼。
- 不記錄或回傳密碼、Hash。登入、註冊、修改密碼採基本限流。

### FR-03 認證與延期

| 項目 | Access Token | Refresh Token |
| --- | --- | --- |
| 格式 | JWT | 高熵隨機字串（Opaque Token） |
| 有效期限 | 600 秒（10 分鐘） | 3,600 秒（1 小時） |
| 資料庫 | 不存 JWT | 保存 SHA-256 hash 與狀態 |
| 傳輸 | HttpOnly Cookie | HttpOnly Cookie |
| 更新 | 重新簽發 JWT | 同一 Token 直接延長 expires_at |

- 每次登入建立一筆新的 Refresh Token 紀錄，以 `rtid` 連結 Access Token 與該筆紀錄。
- 每次受保護請求驗證 JWT、有效且未撤銷的上游 Refresh Token、會員存在性、Security Stamp；Role 取自最新會員紀錄。
- `POST /api/auth/refresh` 只需有效 Refresh Token。若剩餘時間不足 1,200 秒但尚未到期，直接更新同一筆 `expires_at` 為現在加 3,600 秒，並重新設定原 Refresh Cookie 期限；初次驗證剩餘時間 >= 1,200 秒則不修改 Refresh Token 及 Cookie。每次成功 refresh 都重新簽發有效 600 秒的 Access Token。
- 不使用 Refresh Token Rotation、Token Family、Session 中介層、Redis 或登入裝置表。已到期、撤銷或遺失的 Refresh Token 不得續期；重新登入才產生新字串。
- JWT 不保存 Refresh Token 的原文或到期時間。前一個 JWT 仍可使用至到期或其認證條件失效。
- 不設定固定登入總時限，按實際 refresh 請求延期。這是無 Session 的應用程式；認證撤銷與延期仍依賴資料庫狀態。
- 詳見 AUTHENTICATION.md。

### FR-04 食譜瀏覽

- 公開食譜列表及詳細資料、名稱關鍵字搜尋、分頁；首頁預設顯示 12 筆隨機推薦，可重新抽取或切換一般列表。隨機模式不提供跨頁導航。
- 登入後每筆食譜顯示該會員的收藏狀態（isFavorited），含隨機列表及詳細頁；後端查詢時計算，不另發逐筆請求、不儲存衍生欄位。訪客回傳 false，UI 顯示「登入後收藏」。註冊、資料來源不影響公開瀏覽。
- 食譜作者只展示公開顯示名稱，不回傳其 Email 或帳號認證資訊。

### FR-05 收藏

- 登入後收藏、取消收藏、查看已收藏及尚未收藏的食譜；同一會員不可重複收藏相同食譜。
- 收藏與取消收藏使用 Fetch API，局部更新畫面。只允許修改自己的收藏；身分從認證取得。

### FR-06 建立、修改及刪除食譜

| 欄位 | 必填 | 形式 |
| --- | --- | --- |
| name | 是 | 食譜名稱 |
| ingredients | 是 | 非空多行純文字；食材及份量自行填寫，不拆欄位 |
| instructions | 是 | 非空多行純文字；步驟自行填寫，不拆欄位 |
| imageUrl | 否 | HTTPS URL 或 null |

- 前端兩個 textarea 直接送出字串 JSON，保留內部換行；建立與修改共用表單 Partial，使用 Handlebars escape 與 CSS white-space: pre-wrap、overflow-wrap: anywhere 顯示，不拆成陣列。
- 後端從有效認證指定 created_by_id 與 source=user；Client 不可指定這些欄位。
- 會員只可修改或刪除本人建立的食譜（刪除前確認）；修改完整提交可編輯欄位（前三項必填；省略或 null 的 imageUrl 清除），更新 updated_at，不更動來源、建立者、ID 或其他會員收藏。刪除才由 FK CASCADE 清除相關收藏。系統或其他人建立的食譜不可修改／刪除，ADMIN 亦同。
- 個人帳號頁提供「我建立的食譜」連結，SSR 清單只顯示本人食譜及編輯／刪除操作；不新增管理後台、食譜版本或修改歷史。

### FR-07 圖片

| 狀態 | 顯示 |
| --- | --- |
| imageUrl 為 null | 預設圖片及「沒有圖片」 |
| 有網址且正常載入 | 原始圖片 |
| 有網址但瀏覽器載入失敗 | 預設圖片及「圖片不存在」 |

- 省略或 null 正規化為 NULL；SSR 表單空白值先轉為 null。
- 保留失效原始網址；不在後端同步檢查遠端圖片，不下載任意會員 URL，不上傳實體檔案。
- 本地預設圖片不依賴第三方；防止 fallback 失敗時無限重試。提示文字僅為 UI 說明，不代表遠端 HTTP 404。

### FR-08 食譜來源

- 資料來源為 seed（可選本地測試資料）、dummyjson（系統提供）、user（會員建立）。後端只選取 DummyJSON 的 id、name、ingredients、instructions、image（轉 imageUrl），不保存其他第三方欄位。
- 系統食譜（source=seed/dummyjson）建立者為 NULL；第三方 ID 只供系統匯入去重，不使用外部 userId。Seed 建立在會員名下的食譜則是 source=user、本人 UUID、source_id=NULL，與一般會員建立的食譜一致。
- 匯入工具先驗證 DummyJSON 原始資料，將 ingredients、instructions 字串陣列各自 join("\n") 轉為多行純文字，再寫入本地 JSON Snapshot。Seed 直接讀取已轉換的 Snapshot；Runtime 食譜查詢不依賴外部 API，圖片可能仍由瀏覽器向第三方載入。
- Seed 與匯入使用穩定 ID／外部 ID 去重；初始化階段重跑不新增重複食譜。Seed 只用在尚未對外服務的新 DB 初始化，不於使用中的 DB 重建已刪除帳號或覆寫會員內容。

預設 Seed 帳號（既有 name 欄位；登入仍用 Email，不新增 username）：

| name | Email | Role | 展示密碼 | 食譜數 |
| --- | --- | --- | --- | --- |
| admin | admin@example.test | ADMIN | 12345 | 5 |
| alice | alice@example.test | USER | 12345 | 5 |
| bob | bob@example.test | USER | 12345 | 5 |
| charlie | charlie@example.test | USER | 12345 | 5 |

- 初始化建立 50 筆不同的 DummyJSON 系統食譜及 20 筆會員食譜，共 70 筆；每位帳號從同一份 Snapshot 隨機選 5 筆不同來源，各自建立獨立 UUID。不同會員或系統可使用相同來源內容。固定亂數種子以便重現結果；每筆會員食譜不保存外部 ID。
- 每個展示帳號使用 bcryptjs 獨立隨機 Salt 雜湊密碼 12345；此為公開假資料，不使用於正式服務。初始化無收藏、無 Refresh Token；詳見 DATABASE.md。

### FR-09 Access Token 狀態展示

- 登入後 Navigation Bar 顯示 Token 狀態連結；頁面只展示目前有效 Access Token 的類型、JWT ID、簽發及到期時間、有效狀態、上游 Refresh Token 與 Security Stamp 檢查結果（僅布林狀態）。
- 由後端取得資料，不顯示 JWT 原文、Refresh Token 資料／到期時間、Token Hash 或完整 Security Stamp，不需要保存舊 Access Token。
- 狀態 API 使用一般 Access 認證，只讀，不續期；無效／過期時依正常刷新／登入流程處理。

### FR-10 登出及帳號刪除

- Navigation Bar 登出：撤銷目前 Refresh Token 並清除本分頁所屬瀏覽器的認證 Cookie。
- 個人帳號頁提供「登出所有裝置」：透過 user_id 撤銷帳號現有的所有 Refresh Token，清除目前 Cookie；其他裝置下次請求即被拒絕，不需要裝置識別、推播或 Session 管理。
- 刪除帳號：確認後 Hard Delete users；FK 自動移除該會員所有 Refresh Token 及個人收藏。保留其食譜、原始 created_by_id 與其他會員對其食譜的收藏。
- 所有非會員建立的食譜顯示「系統提供」；會員存在時顯示名稱；created_by_id 非 NULL 但查無會員顯示「建立食譜的帳號已刪除」。後端統一輸出 creatorName，UI 不必判斷來源。

## 5. 頁面及互動

| 頁面 | 權限／功能 |
| --- | --- |
| 食譜首頁 | 公開隨機推薦、搜尋、列表、分頁；登入後顯示收藏狀態並可收藏 |
| 食譜詳情 | 公開；登入後可收藏，建立者可修改及刪除自身食譜 |
| 登入、註冊 | 訪客使用 |
| 我的收藏 | 登入會員；已收藏與尚未收藏兩個清單入口 |
| 建立食譜 | 登入會員 |
| 我建立的食譜 | 登入會員；從個人帳號頁進入；列表、修改與刪除 |
| 修改食譜 | 僅該食譜建立者，與建立頁共用表單 |
| Token 狀態 | 登入會員；Access Token 狀態 |
| 個人帳號 | 登入會員；查詢、修改密碼、登出所有裝置、刪除帳號、我建立的食譜 |
| 404 / 500 | 友善錯誤頁面 |

Navigation Bar：訪客顯示首頁／登入／註冊；登入後顯示首頁／我的收藏（含未收藏入口）／建立食譜／Token 狀態／個人帳號／登出。Mobile-first RWD，原生 CSS；清楚表單標籤、鍵盤操作、圖片替代文字。

## 6. 非功能需求與部署

- Zod DTO、自動化 OpenAPI 文件、統一 JSON Error、SSR 錯誤頁；同一 Service，不重複業務邏輯。
- TypeScript strict、ESLint type-aware；Vitest / Supertest 單元與整合測試。
- 求職主 Repository 使用 Winston、winston-daily-rotate-file 與 Morgan，JSON Console + logs/application-YYYY-MM-DD.log 每日單檔（UTC 日期，預設保留 14 天，不按 level 或大小額外分檔）。記錄 requestId、method、path、status、duration、啟動、DB retry、shutdown、認證事件、應用錯誤、Seed／Import 結果，不記錄認證秘密；logs/ 不提交 Git。
- 實際 Cloud Run 展示另建 recipe-hub-demo Repository，移除檔案 transport，統一 JSON stdout/stderr 由 Cloud Logging 收集；不加入 Cloud Logging SDK 或集中式日誌服務。功能契約與主 Repository 一致。
- Cloud Run 兩容器（App ingress + PostgreSQL sidecar）平行啟動；後端有限次 Backoff + Jitter，DB/Schema 準備完成才監聽 HTTP。SIGTERM 正常關閉。
- 展示 DB 預先完成 Migration 與 Seed 的映像為目標；暫存無持久化 Volume。Instance 重建後回復初始假資料；舊 Token 因資料庫不存在其紀錄而失效。
- 設定最小 Instance 0、最大 Instance 1 作展示目標，不宣稱絕對單一或高可用。詳見 DEPLOYMENT.md。

## 7. 驗收摘要

- 18 支 JSON API 按 API.md 正常工作，Zod 驗證與自動 OpenAPI 一致。
- bcryptjs 同密碼隨機 Salt 不同且可正確比對；空值／超過 72 bytes 拒絕。
- JWT 600 秒，Refresh 3,600 秒；剩餘恰 1,200 秒不延期；剩餘不足 1,200 秒且仍有效才延期，按 AUTHENTICATION.md；直接延期不建立額外紀錄、不改字串。
- 單一與所有裝置登出、改密碼、帳號刪除、DB 重建後，對應舊憑證失效。
- 食譜隨機／覽／搜／建／本人修改／刪除、本人食譜清單與收藏流程完成；所有清單收藏狀態正確，預設圖及作者名稱正確。初始 4 帳號／70 食譜／0 收藏／0 Refresh Token；本地每日單檔 Log。
- 無外部 API 仍能使用本地食譜；測試、lint、typecheck、build、Docker Compose 與 Cloud Run 展示驗證。

## 8. Out of Scope 不實做的部分

OAuth（可日後擴充）、管理員後台、Redis、Session、Refresh Token Rotation／重放偵測、裝置管理、Email 驗證／忘記密碼／MFA、食譜版本管理／評分／留言／分類／營養、實體圖片上傳、微服務、Kubernetes、正式持久化及多 Instance 資料同步。

本文件為 v3 重新統一的規格，尚非完成的應用程式。
