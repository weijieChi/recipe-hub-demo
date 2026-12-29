# RecipeHub 開發流程

本輪交付目標是從乾淨的 Git clone 執行 `docker compose up --build -d`，只需 Docker 與 Compose 即可操作展示網站。Cloud Run 留給獨立 Repository。

## 每次接手

1. 讀取 [專案規則](../AGENTS.md)、[進度](PROGRESS.md)、[決策](DECISIONS.md) 與 [問題](ISSUES.md)。用 `git status --short`、差異及現有測試核對現況，區分使用者修改和本次工作。
2. 以使用者指定階段為範圍。對照 [需求](../docs/REQUIREMENTS.md)、[架構](../docs/ARCHITECTURE.md)、[測試矩陣](../docs/TESTING.md) 和下表專項規格。列出本次交付、排除項、受影響檔案與驗收案例。未指定實作階段時不自行開工。
3. 先確認相依功能可用。若有規格衝突，將來源、影響、選項與待確認問題寫入 ISSUES，向使用者詢問，只暫停受影響的工作。未經授權不改 AGENTS.md 或 docs/。
4. 依案例建立測試或重現失敗，完成最小修改後重跑。API 從契約、DTO 到 Service、資料存取與 HTTP 整合逐項驗證。缺陷修復保留回歸測試。
   遇到錯誤先查 [除錯紀錄](TROUBLESHOOTING.md)，將有重用價值的失敗嘗試、解法與驗證結果追加或更新，於進度紀錄引用條目編號。
5. 執行 [查核表](CHECKLIST.md) 的共通項及當階段項目。失敗先排除原因再重跑。無法驗證時記錄阻礙與恢復條件，不能以略過測試結案。
6. 更新進度、查核結果及有變動的計畫、決策和問題。只暫存本階段檔案，檢查 staged diff 後提交。回報成果、實測結果、限制及 commit 短碼，停止等待指示。

## 建議階段與依賴

依序安排。每列是可獨立交付的範圍，實作與測試在同一階段完成。API 數量只計業務端點。

| 階段 | 交付與驗收重點 | 專項規格 | 新增 API |
|---|---|---|---:|
| P01 | Node 24、ESM、TypeScript、lint、測試與 build，建立可重現的工具環境 | ARCHITECTURE §7、TESTING §3 | 0 |
| P02 | 環境驗證、共用 Logger、Express app 工廠、HTTP 基礎測試 | ARCHITECTURE §4–5、DEPLOYMENT §3、§6 | 0 |
| P03 | Prisma、四表 Migration、測試 DB 防護、Server 連線與關閉 | DATABASE、TESTING §1、DEPLOYMENT §6 | 0 |
| P04 | 手動 Import、本地 Snapshot、首次 Seed 與重跑保護 | seeding §1–9、DATABASE §9 | 0 |
| P05 | API 註冊、錯誤格式、同源與限流、OpenAPI 3.1、Swagger UI | API-CONVENTIONS、AUTHENTICATION §7–9 | 0 |
| P06 | Auth 全部端點與認證中介層 | API 的 Auth、AUTHENTICATION、TESTING §2.1–2.4 | 6 |
| P06.1 | Prisma 連線固定 UTC，分別驗證時間參數與讀取 | DATABASE 時間欄位、TESTING 整合測試 | 0 |
| P07 | 本人查詢、改密碼、刪帳號及撤銷競態 | API 的 Users、TESTING §2.3 | 3 |
| P08 | 食譜列表、詳情、新增、修改、刪除，含收藏狀態 | API 的 Recipes、TESTING §2.5 | 5 |
| P09 | 收藏列表、新增、移除及未收藏食譜查詢，完整契約比對 | API 的 Favorites 與 listUnfavoritedRecipes、TESTING §2.6–2.7 | 4 |
| P10 | 全站 Mobile First RWD、Handlebars 頁面、Fetch、登入恢復 | REQUIREMENTS §5、ARCHITECTURE §6、AUTHENTICATION §8 | 0 |
| P11 | Compose 獨立 DB、乾淨 clone 啟動、持久化、完整回歸與 README | seeding §7–9、DEPLOYMENT 本機段落、TESTING §2.8 | 0 |

P03 可用隔離 fixture 驗證資料約束，P06–P10 的測試也應可獨立建立 fixture。P04 的標記決策不應迫使其他功能依賴展示帳號。P05 用測試專用路由驗證註冊機制，不在產品新增示範 API。

### P06.2 共用環境設定
統一應用、Prisma CLI、Seed 與整合測試的載入與 Zod 驗證，保留測試隔離、D12 與無憑證產生 Client 的能力。

### P09 驗收
收藏與未收藏共用查詢，完整契約回歸納入 tests/integration/contracts.test.ts。驗收結果見 PROGRESS P09。

### P10 驗收
以小螢幕為基準，560px 雙欄、900px 三欄與完整導覽。頁面、Session 恢復及瀏覽器實測結果見 PROGRESS P10。

### P11 Linux VM 驗收
依 README 使用乾淨 clone 執行 sh docker/smoke.sh，再以 compose.test.yaml 執行完整回歸。保留資料卷。單機以外的部署不在本階段範圍內。
