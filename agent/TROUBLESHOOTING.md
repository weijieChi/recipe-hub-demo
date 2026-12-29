# RecipeHub 除錯紀錄

按錯誤訊息或階段搜尋。每次遇到值得保留的失敗，依文末格式追加。若同一問題再發生，在原條目補上新環境、嘗試與結果。規格爭議另見 [ISSUES](ISSUES.md)，階段驗收見 [PROGRESS](PROGRESS.md)。

以下回溯自 2026-12-27 的開發紀錄。驗證結果屬於各階段當時的版本。

## P01 開發工具 · 8d19993

### T01｜ESLint 拒絕回傳 void 的簡寫箭頭函式 · 已解決

- 現象：`npm run lint` 回報 `no-confusing-void-expression`，型別檢查與測試卻都通過。
- 失敗嘗試：測試以 `() => checkRuntime(version)` 包裝預期會拋錯的呼叫。簡寫會隱含回傳 void。
- 解法：改成 `() => { checkRuntime(version); }`，保留延遲執行及嚴格規則。P03 的 verifyDatabase 測試也採用此寫法。
- 驗證：重新執行 lint 通過，P01 四項測試全數通過。

### T02｜Windows 沙盒執行 tsx 出現 uv_os_get_passwd ENOMEM · 已繞過

- 現象：`npm run check:runtime` 在 tsx 取得暫存目錄時中止，尚未執行專案的版本檢查。
- 排查：堆疊指向 `os.userInfo()`。僅憑 ENOMEM 無法判定記憶體不足，也未確認沙盒內的底層原因。
- 處理：取得授權後在一般 Windows 環境重跑同一指令，再執行 `node dist/check-runtime.js`。
- 驗證：兩者均成功。沙盒內的問題仍未修復。

## P02 設定與日誌 · d316185

### T03｜無效 URL 例外帶出原始輸入 · 已解決

- 現象：設定測試預期只顯示欄位名稱，實際收到含 input 的 `ERR_INVALID_URL`。
- 失敗嘗試：在 Zod refine 內直接呼叫 `new URL(value)`，解析失敗會拋出例外。改用 `URL.parse` 後，APP_ORIGIN 仍被重複列出。
- 解法：解析失敗時讓驗證回傳 false，再用 Set 去除重複欄位。錯誤訊息只組合欄位名稱。
- 驗證：[設定測試](../tests/unit/config.test.ts) 以假值核對完整錯誤訊息。P02 共 14 項測試通過。

### T04｜Winston Transport 通過 tsc 卻未通過 ESLint · 已解決

- 現象：`no-unsafe-class-instance-assignment` 指向 Console 與 DailyRotateFile。
- 失敗嘗試：改用陣列變數或逐一 logger.add 仍報錯。直接引用 winston.Transport 又觸發 TS2551。
- 解法：[logger.ts](../src/shared/logging/logger.ts) 直接引入 winston-transport，以 instanceof 和型別守衛逐一驗證，再傳給 createLogger。
- 驗證：lint、typecheck 通過。[整合測試](../tests/integration/app.test.ts) 驗證兩個輸出、UTC 跨日及敏感內容排除。

## P03 PostgreSQL 與 Prisma · 9c9ca71

### T05｜npm audit 建議的版本無法成套安裝 · 已解決

- 現象：Prisma 6.19 安裝後 npm 回報四項高嚴重度警示。
- 失敗嘗試：將 CLI、Client、adapter 一起指定為 8.0.1，adapter 回報 ETARGET。改用 7.10.1 後仍有警示，首次指定的 mysql2 3.24.7 也無法取得。
- 解法：分別以 npm view 查詢三個套件，採用共同可用的 7.10.1。依當時稽核結果限定 effect 3.22.1、mysql2 3.26.1，詳見 [D11](DECISIONS.md)。日後升級須重新評估 overrides。
- 驗證：安裝時稽核回報 0 項漏洞，Client 生成、Migration 與整合測試成功。

### T06｜Prisma CLI 入口解析失敗，整組資料庫測試略過 · 已解決

- 現象：beforeAll 失敗，11 項資料庫測試未執行。其他測試通過無法證明 Migration 成功。
- 失敗嘗試：`require.resolve('prisma')` 指向不存在的 build/types.js。
- 解法：執行 `node -p "require('prisma/package.json').bin"` 核對入口。[測試初始化](../tests/db.ts) 先驗證測試庫名稱，再從套件目錄定位 build/index.js 執行 migrate deploy。
- 驗證：專用測試庫首次套用及再次執行均成功。升級 Prisma 後若再遇到 MODULE_NOT_FOUND，先核對 bin。

### T07｜CHECK 約束已生效，測試卻判定失敗 · 已解決

- 現象：非法來源、空白食材或步驟、錯誤到期時間共七個案例失敗。
- 失敗嘗試：斷言 Prisma 回傳 P2004，實際 adapter 包裝為 P2039。只比對 P2039 也可能誤接受其他資料庫錯誤。
- 解法：在 [資料庫測試](../tests/integration/database.test.ts) 精確比對 `meta.driverAdapterError.cause.originalCode` 為 PostgreSQL CHECK 違規碼 `23514`，保留交易回滾。
- 驗證：P03 最終 5 個測試檔、29 項測試全部通過。

## P04 離線展示資料

### T08｜合法 PostgreSQL 連線遭 Zod 拒絕 · 已解決

- CLI 負向測試雖以 1 退出，錯誤類型卻是 ZodError，表示尚未走到目標資料庫名稱比對。
- 原本沿用 URL.protocol 含冒號的規則。以本機假網址比對發現 Zod 的 protocol 驗證只接收協定名，移除規則尾端冒號後合法值通過。
- 抽出 seedConfig 測試開發與測試目標、缺值及名稱不符。CLI 再測未確認新庫仍拒絕寫入，完整 33 項測試通過。

## P05 API 基礎

### T09｜zodSchema.openapi is not a function · 已解決

- 初次 HTTP 測試在建立 registry 時失敗。即使在文件生成模組呼叫 extendZodWithOpenApi，靜態 import 的錯誤 DTO 已經先建立。
- 改由 shared/api/zod.ts 初始化擴充後匯出 z，ErrorResponse 由此入口建立。後續需要 .openapi() 的 DTO 也應由此匯入。
- HTTP 與文件測試通過，完整 39 項通過，編譯產物可回傳 OpenAPI JSON。

## P06 認證

### T10｜Refresh 延期測試的時間偏移與毫秒精度 · 已解決

- 測試用 Node.js 當下時間加十分鐘寫入 expires_at，資料庫回 23514。改由 SQL 使用資料庫時間設定測試期限。Cookie 有效秒數也由 DB 計算，避免跨主機相減。
- 另一個邊界案例在剩餘零秒時仍延期。欄位為 TIMESTAMPTZ(3)，未指定精度的 NOW() 可能比四捨五入後的到期值早不到一毫秒。
- 到期及延期比較統一使用 CURRENT_TIMESTAMP(3)。在同一交易測試 1201、1200、1199、0、-1 秒，並以並行 HTTP 測試確認同一筆紀錄延期且撤銷後不可恢復。兩次完整測試均通過。

### T11｜Prisma adapter-pg 7.10.1 時區偏移 · 專案已避開

- T10 的 23514 不能據此歸因於主機時鐘差。使用 Asia/Taipei 連線時，先前對照測試發現 Date 參數早八小時，讀回 TIMESTAMPTZ 晚八小時。兩者可能抵消。毫秒精度則是獨立問題，保留 CURRENT_TIMESTAMP(3)。
- database.test.ts 分別驗證 Session、SQL 端 Date 與 UTC ISO 參數相等、明確 +08:00 的跨年時間讀回為正確 UTC ISO。修正前三項皆失敗。
- createDatabase 在連線啟動時指定 UTC，涵蓋連線池每條連線。API 沿用 toISOString()，SQL 期限由資料庫計算。升級 adapter 後重跑這三項，避免只做 Date 往返測試。
- 上游追蹤 [寫入](https://github.com/prisma/orm/issues/28629)、[讀取](https://github.com/prisma/orm/issues/26786)。

### T12｜P07 刪帳方法綁定 · 已解決

- 將 Repository 方法直接指定給 Service 時，typecheck 通過，ESLint unbound-method 提示可能失去 this。改為箭頭函式明確呼叫 users.remove，未停用規則。lint、typecheck 與會員整合測試通過。

### T13｜npm run dev 未監聽 · 已解決

- 出現 db.connect.retry 且未出現 server.listening。開發庫 recipehub 可連線，但 public 沒有資料表。確認空庫及初始 migration 後執行 npm run db:migrate，再啟動 dev。未 reset 或 Seed。
- 監聽成功後依 server.listening 中的 swaggerUrl 開啟 /docs/。P10 前根路徑 / 回 404，/healthz 可確認服務狀態。

### T14｜並行刪帳測試未觀察到等待 · 已解決

- 首輪透過 pg_stat_activity 與 SQL 文字判斷阻塞，未及時觀察到等待。測試拋錯使刪帳回滾，未等待的新增請求留下單筆 fixture，後續 Seed 非空庫保護正確拒絕。
- 核對建立時間及隨機名稱後，僅刪除 recipehub_test 內符合該 UUID、名稱且沒有收藏的單筆測試資料。改查 pg_locks 與 pg_blocking_pids，交易完成後等待 HTTP 請求再斷言。確認阻塞、401、無殘留，完整測試 66/66 通過。

### T15｜瀏覽器選單與圖片錯誤 · 已解決

- Edge 首次測試顯示全域 document 重複宣告，導致選單無法操作。改為 ES module。瀏覽器單元測試的 Fetch 模擬改為回傳 Promise，符合實際介面。
- 圖片快取失敗檢查和 error 事件可能重複觸發，圖片移除後再次操作父節點會失敗。處理時先移除事件並確認父節點存在。以故障圖片重跑 Edge，確認只出現提示且無未捕捉例外。

### T16｜本機無 Docker · 待 Linux VM 驗收

- Windows 找不到 docker、Docker Desktop CLI 或 Podman，WSL 未提供可用的 Linux 執行環境。採用無 .env 索引副本驗證安裝與精簡依賴，未將靜態解析視為容器測試。
- Linux 上以 docker compose config --quiet 驗證組態，再依 README 執行 smoke 與獨立 tmpfs 回歸。若啟動失敗，先核對 ps -a、db 與 app 的第一個錯誤，不刪除展示卷。

## 新增紀錄範本

只保留已脫敏的錯誤摘要。不得貼上完整連線字串、Cookie、Token、密碼、雜湊或環境檔。沒有驗證的推測須明確標註。

```md
### Txx｜可搜尋的錯誤訊息或現象 · 排查中／已繞過／已解決

- 日期、階段、環境與相關檔案：
- 重現步驟、預期與實際影響：
- 嘗試順序與各次結果：
- 確認原因或待驗證假設：
- 解決步驟與採用理由：
- 驗證指令、結果、未驗證項目與後續注意事項：
```
