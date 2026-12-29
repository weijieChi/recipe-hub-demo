# RecipeHub 開發查核表

每次將共通項 A–D 的結果記入 [進度](PROGRESS.md)，階段項目在本檔逐項勾選。只有實際驗證且符合預期才勾選。未跑、受阻或失敗保留空格並記錄原因。後續發生回歸時重新開啟受影響的項目。完整案例以 [TESTING](../docs/TESTING.md) 為準。

## 每階段共通查核

| 編號 | 檢查方式 | 通過條件 |
|---|---|---|
| A 範圍 | 檢查 Git 狀態、規格、依賴及未決問題 | 僅實作指定階段，未覆蓋他人工作或擅改人類文件 |
| B 品質 | 審查 diff、正常及錯誤分支、輸入與日誌 | strict、無 any 或規避檢查，外部輸入經 Zod，無秘密外洩，核心規則有測試 |
| C 驗證 | 依序執行下列指令並核對當階段項目 | 記錄各指令的實際結果、測試數與未跑原因。必要檢查未通過不得標完成 |
| D 提交 | 更新 agent/，以明確路徑 git add，檢查 git diff --cached --check、git diff --cached 與 git status --short | 只提交本階段程式、測試與紀錄。確認無憑證、日誌、DB 或無關檔案。提交後核對 git log -1 --format=full 與工作區，回報後停止 |

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

P01 建立以上 scripts。後續階段可先跑個別案例定位問題，結案時再跑上述指令。純文件工作檢查內容、連結與差異，明示未跑的程式檢查。

提交訊息範例，標題與尾註間留空行。

```text
feat(auth): implement refresh expiry extension

Co-authored-by: Codex <noreply@openai.com>
```

## P01 專案工具

- [x] Node.js 24、npm、ESM、lockfile 可由 npm ci 還原，TypeScript strict 與 ESLint strict type-checked 實際涵蓋程式及測試。
- [x] 四個指令可執行，Vitest 至少執行一項有意義的測試，build 產物可載入。環境範例不含真實憑證。

## P02 應用程式與日誌

- [x] 無效環境設定明確失敗且不輸出秘密。createApp 可注入依賴、使用 Supertest，不自行 listen 或 exit。
- [x] Morgan、Winston 與錯誤回應共用 requestId。暫存目錄驗證 Console、UTC 每日單一 JSON 檔、跨日與預設 14 天保留設定。確認敏感欄位不出現在日誌。

## P03 資料與生命週期

- [x] 測試啟動前檢查 NODE_ENV=test、TEST_DATABASE_URL 及實際 current_database() 為 recipehub_test。缺值、誤指開發庫或展示庫必須在寫入前中止，禁止回退至 DATABASE_URL。
- [x] 專用 PostgreSQL 套用 Migration、單 worker 隔離 fixture。驗證四張業務表、Unique、CHECK、索引、FK 及級聯。created_by_id 有索引無 FK，刪會員保留食譜及作者 ID。password_hash 可空。
- [x] DB 未就緒時有限重試及退避，失敗非零退出，就緒才 listen。驗證健康檢查、SIGTERM 停止收件與限時釋放資源。

## P04 離線展示資料

- [x] 先確認 [ISSUES](ISSUES.md) 的初始化判定。匯入驗證不同外部 ID、兩組陣列轉多行文字，失敗保留舊 Snapshot。Seed 離線驗證 50 筆。
- [x] 首次建立 4 名指定會員、50 筆系統食譜、每人 5 筆獨立食譜，收藏與 Refresh 各 0。驗證角色、獨立 Hash 與 Stamp、固定抽樣可重現。
- [x] 交易中途或寫標記失敗全部回滾。重跑不改 Hash、不補回已刪資料、不清收藏。完成標記加空表仍跳過，未知標記或無標記但有資料時拒絕寫入。

## P05 API 基礎

- [x] registerApiRoute 同步註冊 Express 與 OpenAPI 3.1，各 app registry 隔離。驗證 Zod 請求與回應分離、path 參數及 security scheme。
- [x] 測試同源允許與拒絕、JSON 類型及大小、限流與統一錯誤。API 404 為 JSON，204 無 body，錯誤不洩漏 stack。Swagger 排除頁面、文件及健康檢查。

## P06 認證 6 支

- [x] D10：兩個獨立登入中，A 帶有效 Refresh 再次 POST 登入或註冊，回 409 RELOGIN_REQUIRED，不註冊、不簽發憑證，A 的 Cookie 清除且舊憑證失效，B 仍有效。GET 或同源檢查失敗不撤銷登入。Email 重複回不同錯誤碼。

- [x] register、login 驗證 Email 正規化及並行重複 409、密碼 UTF-8 72 bytes 邊界、不可指定角色。註冊必須產生 Hash 且不自動登入。以 password_hash 為 NULL 的 fixture 驗證密碼登入回 401 INVALID_CREDENTIALS，不傳 NULL 給 bcrypt.compare、不建立 Refresh row、不簽發 Cookie。
- [x] 驗證 Cookie 屬性、JWT 600 秒、簽章與 claims、會員和 Refresh row 關聯、Stamp。getTokenStatus 不寫 DB、不延期、不輸出 Token。
- [x] refresh 初始 3600 秒。剩餘 1201、1200 秒不延期，1199 秒原地延至 NOW()+3600 秒，0 秒拒絕。驗證 row、字串、Hash 不變及 Cookie TTL，並行刷新不重複新增。
- [x] logout 僅撤銷當前登入，logoutAll 撤銷同會員全部登入，其他會員不受影響。失效登出仍清 Cookie，並行 refresh 不復活憑證。

## P07 會員 3 支

- [x] 有效 Access、合法請求且 password_hash 為 NULL 時，修改密碼回 401 INVALID_CREDENTIALS，訊息同登入帳密錯誤。不寫入密碼、不更新 Stamp、不撤銷登入、不變更 Cookie。

- [x] getCurrentUser 僅回本人公開欄位。changePassword 驗證舊密碼，失敗無副作用，成功更新 Hash、Stamp、撤銷全部登入並清 Cookie。
- [x] deleteCurrentUser 後本人收藏與 Token 級聯刪除，他人收藏與原食譜保留。同 Email 重註冊取得新 UUID，不能接管舊食譜。改密碼、刪帳與刷新併發後舊憑證無效。

## P08 食譜 5 支

- [x] listRecipes、getRecipe 覆蓋搜尋、穩定分頁、隨機預設 12 筆不重複、隨機第二頁拒絕、三種作者顯示。訪客收藏為 false，會員批次取得狀態。
- [x] createRecipe、updateRecipe、deleteRecipe 驗證多行文字、HTTPS 圖片及清除、拒絕偽造來源。只有本人可寫，ADMIN 無例外。修改保留收藏，刪除級聯，併發刪帳不得新增孤兒食譜。

## P09 收藏與契約 4 支

- [x] listFavorites、listUnfavoritedRecipes 搜尋分頁與本人狀態一致。unfavorited 先於動態 ID 路由。addFavorite、removeFavorite 可重複，並行新增仍唯一，未知食譜 404。
- [x] 比對 [API](../docs/API.md) 全部 18 組 method/path、operationId、認證、DTO、成功與失敗回應，確認實際 HTTP 與 OpenAPI 一致。

## P10 頁面

- [x] D05：確認無密碼會員修改密碼回 401 INVALID_CREDENTIALS 時不觸發自動 refresh。
- [x] D10 驗證登入衝突提示與導向，Email 重複的 409 不觸發登出。

- [x] 全站採 Mobile First RWD。原生 CSS 以小螢幕為預設，隨可用寬度擴展版面。逐頁檢查手機、平板與桌面，含登入恢復及錯誤頁。確認長文、圖片、表單和導覽不溢出或遮擋，觸控與鍵盤皆可完成操作。

- [x] 依 REQUIREMENTS §5 逐頁驗證訪客與會員導覽、收藏及未收藏、本人食譜入口、共用表單、Token 狀態、帳號操作、SSR 404／500。共用 Service，檢查 escaping、換行、缺圖與壞圖、行動版及鍵盤操作。
- [x] 收藏成功局部更新，失敗保留原狀。可恢復的 401 共用一次刷新，原請求最多重試一次。SSR GET 不延期，失敗不循環，登出後不自動重登。

## P11 本機展示交付

- [ ] 從乾淨 clone 使用隔離 Compose 專案與全新專用 Volume，無私人 .env、無主機 Node.js 或 PostgreSQL 依賴。確認 DB 指向 Compose 的 db，無外部開發庫連線。
- [ ] 執行 docker compose up --build -d，檢查 docker compose ps、脫敏日誌、健康端點與 Swagger。驗證首次 Migration、Seed 筆數，再登入操作。啟動失敗不得開始接收 HTTP。
- [ ] 建立、修改、收藏及刪除展示資料，執行 docker compose restart，再執行 docker compose down 和 docker compose up -d。兩次都驗證修改保留、已刪資料未復原、Seed 跳過。不使用 down -v。
- [ ] 映像建好後在無外部 API 下驗證啟動、瀏覽及圖片 fallback。完整回歸並依 README 重走啟動、操作與停止流程，核對 Git 已包含所有必要檔案。

- [x] 本機原生回歸 78/78，無 .env 的 Git 索引副本能安裝、建置、精簡依賴及準備 Seed。Docker 驗收獨立記錄，待 Linux VM 實測。
