# 技術決策紀錄

只記錄已確認的決策與適用範圍。提案保留在 [ISSUES](ISSUES.md)。變更決策時保留原紀錄並註明取代關係。

| 編號 | 依據 | 決策與影響 |
|---|---|---|
| D01 | 使用者指定展示方式 | 主專案以本機 Compose 一鍵啟動為交付目標。Cloud Run 另建 Repository，本輪不部署、不製作預置 PGDATA。 |
| D02 | 使用者指定開發環境、TESTING §1 | 開發用 recipehub，整合測試只用 recipehub_test。展示 DB 位於獨立 Compose 網路與 Volume。即使名稱相同也不可共用開發連線。 |
| D03 | 使用者指定、DATABASE §3 | password_hash 允許 NULL，預留未來 OAuth。一般註冊與四個 Seed 帳號仍需密碼雜湊。未實作 OAuth，不增加表。 |
| D04 | 使用者指定 Git 共同作者 | 保留原 Git Author，每階段提交加入 Co-authored-by 尾註，格式見查核表。 |
| D05 | 使用者確認無密碼帳號行為 | MVP 中，password_hash 為 NULL 時，密碼登入及已認證的修改密碼請求均沿用登入帳密錯誤的 401 INVALID_CREDENTIALS 與相同訊息，不變更憑證。已有密碼但舊密碼錯誤仍為 400 INVALID_CURRENT_PASSWORD。 |
| D06 | 使用者提出的未來流程，排除於 MVP | 未來無本地密碼的會員顯示「設定新密碼」，不要求舊密碼。送出後須重新完成 OAuth 身分驗證，後端確認為同一會員後才可建立密碼雜湊。本輪不新增入口、API 或 OAuth 流程。 |
| D07 | 使用者指定本機設定 | .env 可省略，缺少時由 Compose 提供設定。存在時先檢查格式，啟動前驗證實際生效值，錯誤停止並提示欄位，不輸出值。README 說明。 |
| D08 | 使用者指示、seeding §6 | seed.ts 先檢查目標 DB、遷移、標記與資料狀態。依既有規格在交易內複查、寫入、驗數量與標記，失敗全部回滾。 |
| D09 | 使用者指示、AUTHENTICATION §8 | Access 失效且有 Refresh Cookie 時由前端嘗試刷新一次。失效時公開首頁維持訪客，受保護頁導向登入。狀態頁更新可公開的 JWT 資訊，不顯示原文。 |
| D10 | 使用者確認登入／註冊衝突 | 正常導覽隱藏已登入者的登入與註冊入口。通過同源檢查的登入或註冊 POST 若帶有效 Refresh Cookie，停止原操作，僅撤銷該筆 Refresh 並清除目前兩個 Cookie，回 409 RELOGIN_REQUIRED。前端顯示「操作衝突，即將登出該裝置」並導向登入頁。GET 不登出，其他登入不受影響。 |
| D11 | P03 實作 | Prisma CLI、Client、PostgreSQL adapter 同用 7.10.1。依 npm audit 鎖定間接套件 effect 3.22.1、mysql2 3.26.1，升級時重新檢查。測試 URL 限定 recipehub_test 且不接受額外 query，再核對實際 DB 名稱後執行 migrate deploy。 |
| D12 | P04 實作，seeding §3、§6 | 手動匯入只更新本地快照。依使用者更新，手動執行 npm run db:seed 即確認初始化，檢查目標、結構、標記及四表空白，不需要額外環境變數。完成標記優先跳過。採固定種子 42、不放回抽樣，穩定 UUID 與隨機 Stamp 分離。 |
| D13 | P05 實作 | 依使用者指示，Query DTO 採 z.object 忽略未宣告項目，已知欄位驗證失敗回 400。Body 採 z.strictObject。每支路由宣告單一成功狀態，註冊函式依中介層補上共用錯誤。未收藏及已收藏的 sort 例外留待 P09 依 API §4.6 核對。 |
| D14 | P06 認證 | Swagger UI 維持整合 dev。Refresh 使用 PostgreSQL 毫秒精度判斷到期與延期，Cookie TTL 由 DB 剩餘秒數向下取整。Access JWT 由 Node.js 簽發，驗證時另查上游紀錄、會員與 Stamp。 |
| D15 | P07 會員 | bcrypt 比對與雜湊在交易外完成，寫入前以 FOR UPDATE 鎖定同一會員並重驗 Stamp，再於同一交易更新密碼、Stamp 及撤銷所有登入。刪帳以本人 UUID 和 Stamp 限定單次刪除。 |
| D16 | P08 食譜 | strpos 搭配 lower 做字面子字串搜尋。分頁及總數用 RepeatableRead，避免超出末頁時遺失總數。交易內 FOR KEY SHARE 確認作者仍存在，修改與刪除均以 ID、作者和 user 來源作為原子條件。 |
| D17 | P09 收藏 | 交易內以 FOR KEY SHARE 確認會員及食譜，唯一約束搭配 skipDuplicates 保留首次收藏時間。DELETE 限本人且允許零筆。API §4.6 明禁 sort，兩個收藏清單均回 400，其他未定義參數忽略。 |
| D18 | P10 | SSR GET 僅讀取登入狀態，恢復流程由同源 Fetch 發起。history.state 只記錄已嘗試恢復，避免循環。瀏覽器共用刷新 Promise，不存原始憑證。缺圖及失效圖片共用本地 SVG。 |
| D19 | P11 單機 | 依使用者更新，所有介面發布網頁埠，Compose 依直接請求的協定與 Host 驗證同源，不需指定展示 IP，DB 不發布主機埠。pgdata 與 credentials 成對保存。app 以非超級使用者透過 db:5432 連線，先驗證再 migrate、seed、exec。回歸使用獨立 Compose 專案和 tmpfs，不接觸展示資料。 |
