# 開發進度

P01–P03 的失敗嘗試、修正方式與驗證結果見 [除錯紀錄 T01–T07](TROUBLESHOOTING.md)。T02 為環境繞過，尚未確認根因。

P11 單機展示已實作，Docker 實機驗收待 Linux VM 執行。階段範圍見 [PLANS](PLANS.md)，驗收證據對應 [CHECKLIST](CHECKLIST.md)。

| 階段 | 狀態 | 依賴或注意事項 |
|---|---|---|
| P01 | 已完成 | 工具鏈驗收詳見下方紀錄 |
| P02 | 已完成 | 環境驗證、Express 工廠、HTTP 日誌及錯誤處理 |
| P03 | 已完成 | 專用測試庫已套用 Migration，開發庫未變更 |
| P04 | 已完成 | 50 筆快照、首次初始化與重跑保護，見 D12 |
| P05 | 已完成 | 共用路由、驗證、限流、OpenAPI 3.1 與 Swagger UI |
| P06 | 已完成 | 六支認證 API、D10、Cookie 與撤銷驗證 |
| P07 | 已完成 | 本人查詢、改密碼、刪帳與撤銷競態，D05、D15 |
| P08 | 已完成 | 食譜五支 API、收藏狀態與作者權限 |
| P09 | 已完成 | 收藏、未收藏、18 支 API 契約 |
| P10 | 已完成 | P06–P09，所有前端頁面依 REQUIREMENTS §5 採 Mobile First RWD |
| P11 | 待 Docker 實測 | 已提供 Compose、獨立回歸與持久化驗收腳本 |

先前以 psql 驗證兩個資料庫登入及暫存表讀寫並回滾。尚未驗證 Prisma Migration、Seed、應用程式或 Compose。本次規劃未執行 npm 驗收。

## 規格複查

已靜態比對 API 總表與 18 個端點章節，method 與 path 相符，operationId 共 18 個且無重複。P02、P04、P05–P08、P10、P11 的待確認事項及補測建議見 [ISSUES](ISSUES.md)。未建立應用程式，未執行 npm、DB 或 Compose 驗收。階段狀態不變。

## 每次工作追加紀錄

狀態使用「未開始／進行中／受阻／待驗收／已完成」。僅在查核完成並成功提交後，以 Git 歷史和進度紀錄共同判定完成。提交短碼在回報提供，無須為記錄自身短碼再提交。

```text
日期、階段、狀態及使用者指定範圍
變更檔案與實際行為
查核項目、實際指令、環境、結果與測試數量
手動驗收步驟、預期與實際結果
失敗或未執行原因、影響、重跑條件
決策／問題參照、下次接手位置
```
規格討論補記：D07–D10 已記錄。登入／註冊衝突列為 P06、P10 邊緣案例。Query 例外與 Seed 初始標記見 ISSUES。尚未實作或測試。

## 2026-12-27 P01 專案工具

- A／B：Node 24.11.1、npm 11.6.2。package.json、lockfile、ESLint 10、TS NodeNext strict、Vitest、tsx、空白憑證範例與版本檢查。測試納入型別與 lint，build 只輸出 src。未啟動 HTTP 或連線資料庫。
- C：npm ci 成功，npm 回報 0 項漏洞。初次 lint 指出兩處 void 回傳，改用區塊後通過。tsx 在沙盒讀取 Windows 使用者資訊失敗，一般本機環境重跑 npm run check:runtime、npm run lint、npm run typecheck、npm test（1 檔 4/4）、npm run build 全通過。node dist/check-runtime.js 成功，dist 只有該 JS。
- D：先前 RWD 規劃獨立提交。P01 隨程式提交查核與進度，P02 尚未開始。dev、start 待 Server 入口建立後加入。

## 2026-12-27 P02 應用程式與日誌

- A／B：新增 config、composition、app、shared/logging/logger、設定單元測試、Supertest 整合測試與 npm 依賴。D07 支援選用的單行 .env，環境變數優先。測試只選 TEST_DATABASE_URL，實際資料庫名稱防護留 P03。
- C：首次測試發現無效 URL 例外可能含輸入，已改用 URL.parse 並去重錯誤欄位。Winston 輸出先驗證 Transport 實例。npm run lint、npm run typecheck、npm test（3 檔 14/14）、npm run build 及編譯後 composition 模組匯入通過。隔離目錄驗證 JSON Console、混合層級、UTC 跨日、14 天設定、requestId 與敏感資料排除。
- D：僅 P02 提交。未連 DB 或常駐監聽，頁面錯誤先回純文字，P10 補模板。等待 P03 指示。

## 2026-12-27 P03 資料與生命週期

- A／B：Prisma 7.10.1 四表與 SQL CHECK、DB adapter、app 健康檢查、composition、server、測試隔離與 npm scripts。生成的 Client 不提交，postinstall 產生。兩個 CLI 間接依賴鎖定修補版本，安裝稽核 0 項漏洞。
- C：npm run lint、npm run typecheck、npm test（5 檔 29/29）、npm run build 全部通過。初次 CLI 路徑與 CHECK 錯誤碼問題已修正，使用 PostgreSQL 23514 判斷。僅 recipehub_test 套用 Migration，重跑成功，fixture 交易回滾。測試需自行提供 TEST_DATABASE_URL，本次僅注入進程環境。
- 真實 HTTP 暫用連接埠驗證 503／200 和模擬 SIGTERM。編譯後程式以本機未開放埠驗證 9 次 retry、未 listen、關閉 DB、退出碼 1。未測強制關閉逾時分支。
- D：開發庫未套用 Migration，未執行 Seed 或 Compose。等待 P04 指示。

## 2026-12-27 P04 離線展示資料

- A／B：scripts/import-recipes.ts、prisma/snapshot.ts、seed.ts、seed-data/recipes.json、Prisma 與 npm 設定、匯入及交易測試。npm run import:recipes 已實際取得 50 筆不同 ID，先驗證後以暫存檔替換。npm run db:seed 使用 tsx，需保留執行工具與原始檔。詳見 D12。
- C：npm run lint、npm run typecheck、npm test（7 檔 33/33）、npm run build 通過。修正 T08。未提供新庫確認時 CLI 回 1。recipehub_test 在外層交易與儲存點中驗證 4/70/0/0、重跑、修改刪除及標記回滾，最終未留資料。未以 CLI 永久寫入，未測 Compose 或實際斷網瀏覽。
- D：除錯紀錄獨立提交 d02fb8e。開發庫未修改。等待 P05 指示。

## 2026-12-27 P05 API 基礎

- A／B：src/shared/api 與 middleware/api-request.ts、app、composition、套件與整合測試。每個 app 獨立建立 registry、限流器和路由。固定路徑先掛載，缺少必要認證 middleware 時註冊失敗。參見 D13、T09。
- C：npm run lint、npm run typecheck、npm test（8 檔 39/39，含專用 PostgreSQL）、npm run build 通過。另以 Supertest 載入編譯產物確認 /openapi.json 的 paths 為空、/docs/、CSS、JS 回 200，測試路徑回 404。未進行瀏覽器視覺檢查。
- D：僅測試使用示範端點與替代認證處理器。正式業務路由自 P06 開始，等待指示。

## 2026-12-27 P06 認證

- A／B：新增 Auth DTO、服務、路由、Token 工具、會員及 Refresh 資料存取，composition 註冊六支 API。Swagger UI 沿用 dev。登入與註冊依 D10 處理衝突，畫面提示留 P10。未開始 P07。
- C：npm run lint、npm run typecheck、npm run build 通過。npm test 連續兩次 10 檔 50/50，使用 recipehub_test，清理本次 UUID 測試會員。驗證重複註冊、無密碼、JWT、Cookie、延期邊界、並行更新、撤銷及多會員隔離。編譯產物 /docs/ 和 /openapi.json 回 200，六個 operationId 相符；最後補上 Email 文件格式並以整合測試驗證。
- D：見 T10。未在開發庫建立帳號，未實測瀏覽器互動。P07 再驗證改密碼與刪帳並行。

## P06.1 Prisma 時區回歸

- 共用 Prisma 連線固定 UTC，保留 TIMESTAMPTZ(3) 與 API 的 UTC ISO 8601。詳見 T11。
- recipehub_test 修正前新增三項皆失敗，修正後 npm test 10 檔 53/53 通過，含 Refresh 延期。lint、typecheck、build 通過。未修改既有資料或 PostgreSQL 全域設定。

## P06.2 統一環境設定

- loadEnvironment 檢查可選 .env，程序變數優先，不改寫 process.env。parseDatabaseConfig 共用模式與 URL 檢查，HTTP 另驗證應用設定。首次初始化確認方式後續依 D12 簡化。
- 沙箱內測試庫驗證失敗，沙箱外 npm.cmd test 直接讀 .env，10 檔 54/54 通過。lint、typecheck、build、db:generate 通過。另在無 .env 與資料庫變數的 tests 目錄確認 generate 成功、validate 因缺 NODE_ENV 中止。未對開發庫執行 Seed。

## P07 會員

- A／B：依 D05、D15 實作 Users 三支 API，沿用 Access、同源、限流與清除 Cookie，Auth 共用密碼驗證、本人 DTO 和測試 fixture。OpenAPI 累計九支。未變更資料表及人類文件。
- C：lint、typecheck、npm test（recipehub_test，11 檔 60/60）、build 通過。兩輪全套皆通過，第二輪將並行 Refresh 設為可延期並驗證舊 Stamp 無法建立登入。另驗證刪帳級聯、他人收藏、原作者 UUID 及同 Email 重註冊。
- D：見 T12。P08 驗證新 UUID 無法編輯舊食譜，P10 確認無密碼會員的 INVALID_CREDENTIALS 不觸發自動刷新。本階段未實測瀏覽器。

### P07 後續啟動診斷
- server.listening 增加 Swagger UI、OpenAPI、健康檢查網址。開發庫已套用初始 migration，詳見 T13。npm run dev 實測三個網址與 Swagger 初始化腳本皆 HTTP 200。lint、typecheck、build 及 database.test.ts 16/16 通過。

## P08 食譜
- A／B：新增 Recipes DTO、Repository、Service、API 及整合測試。查詢採參數化 SQL，列表與總數共用一致快照，收藏狀態以 EXISTS 計算。寫入限定本人，建立時鎖定作者。未修改 schema、開發庫或人類文件。
- C：lint、typecheck、build 通過。修正 T14 後 npm test 12 檔 66/66 通過，含重註冊、ADMIN、刪帳競態及 Seed。建置產物 /openapi.json 200，共 14 個操作，已核對分頁欄位。未實測瀏覽器。
- D：P09 收藏 API、P10 SSR 與圖片顯示尚未實作。

## P09 收藏與契約
- A／B：Favorites 模組及共用食譜查詢，固定路徑先註冊。本人收藏依收藏時間排序，未收藏依食譜時間排序。覆蓋五次並行新增、重複取消、不同會員隔離、搜尋分頁、同源及錯誤回應。
- C：lint、typecheck、npm test（recipehub_test，14 檔 70/70）、build 通過。以 /openapi.json 比對 18 支 method、path、operationId、認證、參數、請求及回應欄位、狀態碼，配合 HTTP 整合測試。未逐支注入所有 500 故障。
- D：未修改資料表、開發資料或人類文件。瀏覽器互動與 Mobile First RWD 留 P10。

## P10 Mobile First RWD

- A／B：獨立 Page Router 共用服務，新增 Handlebars 模板、本地 SVG、CSS 與 Fetch。本人清單由 DB 篩選，Token 狀態共用顯示欄位。啟動日誌加入首頁。無新增 JSON API、無變更資料表或人類文件。
- C：lint、typecheck、build 成功，recipehub_test 完整測試兩次 16 檔 77/77。SSR 測試驗證錯誤、權限、跳脫、狀態頁無秘密及 GET 不延期。瀏覽器邏輯單元測試驗證 D05、D10、並行刷新、重試與登出順序。
- 臨時 Edge 無頭測試以 320、768、1440px 檢查頁面無水平溢出，含模擬 500 模板及恢復頁。鍵盤開關選單、觸控註冊登入、建立與編輯長文、缺圖及壞圖、收藏失敗及成功、登入恢復、刪食譜、改密碼重登、刪帳通過。最終無腳本錯誤。測試資料已清理，未使用實機或其他瀏覽器。
- D：見 T15。未初始化開發庫展示資料。臨時工具僅在忽略的 .cache 內。P11 尚未開始。

### Seed 操作簡化
- 移除首次 Seed 的額外環境變數，保留交易內外檢查，失敗與跳過均顯示安全原因。lint、typecheck、build、Seed 與設定相關測試 15/15 通過，未寫入開發庫。

## P11 單機展示

- A／B：完成 Dockerfile、Compose、啟動檢查、暫存測試庫、Linux 驗收腳本及 README。不涉及雲端或 VM 部署。Prisma CLI 及 tsx 為啟動所需，保留在正式依賴。詳見 D19。
- C：本機 lint、typecheck、build、npm test（recipehub_test，16 檔 78/78）通過。Windows 暫存目錄用 git checkout-index 匯出待提交檔，無 .env，npm ci、build、prune --omit=dev 後能載入 Prisma CLI、tsx、Handlebars，prepareSeed 回 4/50/20。YAML 解析、shell 與 smoke.mjs 語法、阻擋 localhost DB 檢查通過。
- D：此機沒有 Docker CLI／Engine，無可用 WSL Linux 環境。尚未驗證 Docker Compose config、映像建置、容器啟動、網路隔離、Volume 重啟、離線瀏覽、tmpfs 回歸。保留查核表相關空格。於 Linux VM 依 README 執行，見 T16。

### P11 網路存取調整
- 依 VM 紀錄，原版 app、db healthy，localhost 回 200，Docker 回歸 78/78。改為發布所有介面的 HTTP 埠，以 DEMO_HOST 保留精確同源比對。模擬三種主機設定檢查 YAML、同源及跨源請求通過。新版尚未在 VM 重建。
- P11 後續取消 DEMO_HOST。Compose 設定 ORIGIN_MODE=request-host，原生預設 fixed。API 與設定測試 17/17，未在 VM 重建。
