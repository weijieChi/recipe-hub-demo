# RecipeHub — Testing

> 使用 Vitest（單元與整合）與 Supertest（HTTP API），重點驗證業務規則、資料庫約束、認證與 OpenAPI 契約。避免為 coverage 數字撰寫低價值測試。

## 1. 策略及隔離

| 層級 | 工具／範圍 |
| --- | --- |
| Unit | Vitest；Zod DTO、純函式、Token 時間判斷、Mapper、Service 重要分支 |
| Integration | Vitest + Supertest + 真實 PostgreSQL，驗證 Cookie、HTTP、Transaction、FK、Unique、原地延期 |
| Smoke | Docker Compose 與 Cloud Run 展示驗收（人工或簡單腳本） |

- `createApp(dependencies)` 供 Supertest 直接呼叫，不經 server.ts listen 或隨機 TCP Port 手動啟動；unit tests 可注入 fake repo／clock／logger。整合測試使用真實 PostgreSQL，不用 SQLite 模擬 UUID、TEXT、FK 及並行更新。
- `TEST_DATABASE_URL` 指向專用 test DB，`NODE_ENV=test`。開始前檢查資料庫名（例如 recipehub_test）及環境，避免清理展示、開發或正式 DB。每次測試套件套用 Migration；只在獨立 DB 重置測試資料／建立 fixture。
- 整合 DB 測試先設定單 worker／serial，確保資料隔離；單元測試可平行。每組 test 透過 fixture 新建會員、憑證、食譜、收藏，使用可預測 UUID 及 fake data；不依外部 API。
- 對有 HTTP Cookie 的流程使用 Supertest agent；每個「裝置」用不同 agent，不需要真的裝置資料。測試網站使用固定 APP_ORIGIN，非安全 HTTP 測試 Secure=false；單獨驗證雲端 Cookie 設定。
- 時間測試避免等十分鐘、一小時。Unit clock 測試純邏輯；Integration 直接在專用 DB 安排相對於 DB NOW() 的 expiry，HTTP 測試使用足夠遠離邊界的秒數；精確門檻使用同一固定時間基準／同一交易確認條件，不將 fake Date 當成更改 DB 時鐘。
- 不記錄完整 Cookie／Token 或密碼 fixture 到公開測試報告；保留必要斷言及 sanitized log。

## 2. 功能測試矩陣

### 2.1 DTO、密碼與註冊

- 合法 name/email/password 可註冊；Email 正規化後重複 409，包括同時重複註冊。
- 拒絕無效 Email、空密碼、UTF-8 >72 bytes（包括多位元中文字／emoji）；不因 trim 改變密碼。允許符合基本非空與 byte limit 的密碼，不要求複雜度。
- 相同密碼雜湊兩次，Hash/Salt 分別不同且皆比對成功；錯密碼失敗；不保存原文／獨立 Salt／不回傳 Hash。
- 公開註冊不能透過 Body 指定角色、UUID 或 stamp；固定 USER；成功不自動登入。

### 2.2 JWT、Refresh 直接延期（核心）

| Case | 預期 |
| --- | --- |
| 正確登入 | 200，Access/Refresh HttpOnly Cookie、新 Refresh row、JWT exp-iat=600、首次 expires_at-created_at 約 3,600 秒 |
| 登入失敗 | 401，沒有新憑證；錯 Email/密碼使用相同錯誤 |
| 有效 JWT | 受保護 API 成功，會員與 Role 從 DB 取得 |
| JWT 過期、簽章錯誤、缺 claims、rtid/sub 不一致 | 401；未執行業務寫入 |
| Refresh row 缺失、過期、 revoked_at 非 NULL、會員刪除或 stamp 不符 | 對應 Access 驗證失敗 |
| refresh 剩餘 >1,200 秒 | 200、新 JWT；同 rtid；DB row 數、hash、expiry 不變，無 Refresh Set-Cookie |
| refresh 剩餘恰 1,200 秒 | 不延期；新 JWT |
| refresh 剩餘 0 < 秒數 <1,200 | 200；原 expires_at 重設為 NOW()+3,600；同 row/id/hash/created_at；同 Refresh 字串，更新 Cookie TTL |
| refresh 到期等於或早於 NOW() | 401，不延期、不建立資料 |
| 重複使用仍有效同一 Refresh 字串 | 可以刷新；不新增 row、不進行 Rotation |
| 並行延期 | 只有必要條件更新生效，仍同一 row；兩次 JWT 均可有獨立 jti；Cookie expiry 不超過 DB expiry |
| refresh 與登出／改密碼／刪帳號併發 | revoked row 不得恢復；帳號刪除後不產生可用憑證；之後使用舊 JWT 必須被拒絕 |
| 舊 JWT 尚未過期、上游未撤銷 | 仍可使用；新 JWT 不自動撤銷舊 JWT |
| DB 重建或刪除舊 Refresh row | 舊 JWT 雖簽章仍正確，受保護 API 401 |

- 不再測試「同一舊 Refresh Token 只能成功刷新一次」；該規則屬 Rotation，與本設計相反。
- 不假設延期後 `expires_at - created_at = 3,600 秒`；created_at 是首次簽發時間。

### 2.3 登出與會員管理

- `GET /api/users/me` 回傳本人資料，不回傳 hash/stamp；他人 UUID 不可用於此操作。
- agent A、B 登入同會員取得不同 Refresh row；A 單一登出後 A 不能再使用舊 JWT/Refresh，B 仍有效；不同會員完全不受影響。
- A、B 皆登入後任一裝置 logout-all，所有該會員既有 Refresh row 撤銷，兩裝置下次受保護 API／refresh 401；其他會員仍有效；不新增裝置資料、不必改 stamp。
- 當前 logout 清除 Cookie，即使 Refresh 已失效仍回 401 並清除；logout-all 成功 204、清除目前 Cookie；兩種登出都不回傳 JSON body。
- 修改密碼須驗證 currentPassword；錯誤 400，未變更憑證；成功 hash/stamp 更新、全部 Refresh 撤銷且清 Cookie。舊密碼失敗、新密碼可重新登入。
- 刪帳號 row 實體移除，Token 與本人收藏 CASCADE；原 Email 可再註冊、新 UUID；舊食譜數據與作者 UUID 保留，其他會員收藏不變。

### 2.4 Access Token 狀態

- `/api/auth/status` 需要有效 Access Cookie（不是單靠 Refresh），200 回傳 type/jti/issuedAt/expiresAt/三個驗證布林值；期限與 JWT 對應、無 Refresh expiry 或敏感值。
- 缺 Access Cookie（含瀏覽器已移除過期 Cookie）／JWT 過期或上游已撤銷回 401，狀態查詢不延期 Refresh、不重設 Cookie、不寫入資料庫。

### 2.5 食譜與資料庫

- 公開 list/detail 可查 seed/dummyjson/user 三來源；搜尋名稱、穩定排序、預設／限制分頁、空結果及超出末頁；訪客 isFavorited=false，會員得布林值。random 預設抽 12（最多 pageSize 且不重複 ID），可搜尋，page>1 回 400。不以「兩次抽樣一定不同」為斷言。登入及訪客隨機抽樣的 isFavorited 與 DB 一致；詳細頁一致。
- 會員建立只需要 name、ingredients、instructions；imageUrl optional nullable；非空 HTTPS URL 合法；其餘未宣告欄位拒絕。DB `TEXT` 保存多行純文字及內部換行；拒絕陣列、空白文字和超過 10,000 字元；無需任意 JSON。建立／編輯 textarea 直接送字串，圖片 null/省略可清除。
- 來源由後端建立，`created_by_id` 為本人；系統 Seed/外部作者 NULL、creatorName=系統提供，source_id 合法，Unique 防止重複匯入；會員名下 Seed 食譜 source=user、source_id=NULL、創作者非 NULL；顯示其小寫名稱。
- created_by_id 沒有 FK、仍有 index；會員實體刪除後食譜保留，公開作者顯示已刪除；LEFT JOIN／批次查詢不遺漏食譜。
- 本人修改食譜（PUT 200）更新四個可編輯欄位及 updated_at；保持 ID、created_at、建立者、來源和既有收藏，省略 imageUrl 清除圖片。未登入 401；他人、系統、未知 ID 為 404，ADMIN 也不得越權；拒絕不合法 DTO 及來源／建立者欄位。
- 食譜作者可刪自己食譜（204），他人及系統食譜被拒絕（404），不接受偽造 UUID；相關 favorites CASCADE 被刪除，其他食譜與會員保留。
- SSR 本人食譜列表只顯示當前會員食譜；未登入及非本人不可進入修改頁；建立與修改共用表單，模板 escape 正常、純文字換行顯示。
- 刪除帳號與食譜新增競態不得以已刪除帳號建立新食譜；測試交易／必要 row lock 行為。
- 圖片未提供與載入失敗前端 fallback 不同提示；錯誤時原 URL 不變；本地 placeholder 失效不無限重試。可用簡單 JS DOM 行為測試或手動檢查。
- 外部 import Zod 驗證及 Mapper 僅取指定欄位；將 ingredients/instructions 陣列 join("\n") 後，Snapshot、DB、API 都為純文字。資料不足 50 或無效時明確失敗、不覆寫既有有效 Snapshot。Runtime 不呼叫 DummyJSON。
- Fresh Seed 驗證 4 個小寫展示名稱、Email、角色（1 ADMIN、3 USER）、密碼 12345 各自 bcryptjs Hash 不同且可驗證；50 筆系統 + 每位會員 5 筆（同帳號不重複抽來源）的獨立食譜，共 70 筆，無收藏／Refresh Token；固定亂數種子使選擇可重現。初始化階段重跑不重複插入或覆寫已有會員資料，使用中的 DB 不執行 Seed 來恢復被刪除的帳號。

### 2.6 收藏

- 收藏正確食譜，PUT 200 true；重複 PUT 不新增紀錄；並行 PUT 仍唯一。
- DELETE 回 200 false，重複刪除已不存在的收藏仍成功；食譜不存在回 404。僅修改本人收藏，不影響其他會員。
- 已收藏清單及未收藏清單正確、搜尋與分頁符合條件；隨機／一般／詳細頁正確回傳 isFavorited，訪客顯示登入後收藏。Fetch 成功後 UI 局部更新按鈕、失敗保留原狀，不逐筆呼叫收藏查詢 API。

### 2.7 API 共用規則

- 18 支 API 的 method/path/opId/auth/params/request/response 與 API.md 相符；401、400、403、404、409、413、415、429、500（適用的分支）回傳 ErrorResponse 含 requestId，不含 stack/秘密。
- Origin 精確匹配允許，跨來源／null／無可信來源被拒；同源登入、註冊、refresh、刪除等正常。
- JSON Body 大小與 content-type 驗證；限制登入／註冊／改密碼／refresh 的適用 API，429 回應符合文件。
- 204 無 JSON body。Cookie Secure/HttpOnly/SameSite/Path/MaxAge/清除屬性符合規格；不記錄認證敏感資料。
- 生成 OpenAPI 3.1 具有正確 18 支 method+path，不含 SSR、/docs、/healthz。Path required parameter、security schemes、共用錯誤、response schema 與實際一致；不同 app instance 不污染 registry。

### 2.8 Logging、Server、部署

- 主 Repository 以暫存測試目錄驗證 Winston 每日單一檔案（混合 level、JSON 可解析、UTC 檔名），跨日建立下一檔、保留期限預設 14 天，避免使用正式 logs/；requestId 與錯誤 DTO 一致。可注入 clock 或在隔離 transport 測試，不等待真實跨日。
- 測試 Log 包含必要 lifecycle、DB retry、HTTP、認證、seed/import 事件且不含密碼、Cookie、完整 Token/Hash、完整 query 或 DB 憑證。Demo Repository 測試 JSON stdout/stderr、沒有本地日誌 transport；Cloud Run smoke 檢查 Cloud Logging 收集。

- DB 尚未 ready 時 retry 次數／Backoff+Jitter 有上限，成功後才 listen；超過等待上限退出非零，Startup Log 正確。
- `createApp()` 不 listen／不呼叫 process.exit，能用 Supertest 隔離測試。
- 模擬 SIGTERM 或 smoke test，記錄 server shutdown、停止新 HTTP request、限時釋放 DB；不要求每個強制終止都產生 shutdown Log。
- `docker compose up` 可從空 DB 遷移及 Seed，並可使用完整功能。獨立 Demo Repository 的展示映像在新 DB 內已完成 Migration/Seed（4 帳號、70 食譜、0 收藏、0 Token）；Runtime 不依賴外部 API。
- Cloud Run Demo Repository smoke：首次請求正常、healthz、Swagger、偽造／有效 Cookie、登入與收藏、修改本人食譜、新 DB Instance 重建會復原暫存 DB；不使用真實個資或正式環境測試破壞性操作。

## 3. 執行與驗收

建議 npm scripts（實作階段建立）：

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

可再用 `npm run test:watch`、coverage 報告定位未覆蓋核心分支。第一版不以固定 coverage % 當完成條件，優先測試資料完整性與安全相關行為。每階段回報實際執行結果、測試失敗或未執行原因；本文件不代表測試已寫好或通過。
