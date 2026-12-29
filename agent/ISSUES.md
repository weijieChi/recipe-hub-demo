# 規格待確認事項

## 本機展示與首次初始化

- P02／P11 依 D07。展示用密碼和 JWT 金鑰由 db 啟動腳本產生，app 不接收開發 DB 設定。主機 .env 由 Compose 解析，不做原生 loadEnvironment 的重複鍵檢查。
- 啟動語意已有 seeding §11 解釋。建議同步 DATABASE §9、DEPLOYMENT §6 與 ARCHITECTURE §1，區分手動匯入、本機 entrypoint 在 listen 前執行 migrate deploy 和 Seed 檢查，以及 HTTP 服務運行期間不自動寫入展示資料。REQUIREMENTS §7 的 Cloud Run 驗收依 D01 留到獨立 Repository。
- P04 依 seeding §6.1 保留預設或 NULL 標記，按 D12 自動檢查。P11 僅在初始化流程執行，避免將無標記且已清空的舊庫視為新庫。
- P04 依 seeding §3、§6.2 實作。DATABASE §5.1 提到系統匯入 upsert，seeding §3、§6.2 只描述 Snapshot 和首次寫入。建議手動匯入只更新 Snapshot，首次 Seed 僅新增，已初始化的 DB 不同步後續 Snapshot。
- P04 可相容。依 DATABASE §1、§9 使用穩定會員與食譜 UUID，符合 seeding §4 允許的固定 ID 選項。一般註冊另產新 UUID。

## API 與測試邊界

- P06／P10 登入與註冊衝突已定案，見 D10。待人類同步 API §4.1、§5.1–2、AUTHENTICATION 與 TESTING。註冊時依錯誤碼區分 RELOGIN_REQUIRED 與 EMAIL_ALREADY_EXISTS，後者不可觸發登出。
- P05／P10 使用者希望忽略未定義 Query，與 API-CONVENTIONS §2 的嚴格 Query 驗證需同步。建議已知參數值錯誤或重複時 API 回 400 ErrorResponse，SSR 以 400 呈現統一錯誤頁。P09 依 API §4.6 明確拒絕收藏及未收藏列表的 sort。
- P07 已補測同時以同一舊密碼改密碼，驗證舊版本的請求不能覆寫先完成的變更。AUTHENTICATION §4、§6 與 TESTING §2.2–3 已涵蓋其他憑證競態，尚未明列此情境。
- P08 已補測 API §4.6 的子字串搜尋，百分號及底線按字面比對。P10 已補測公開頁帶失效 Access 時，API 仍匿名回應，SSR 的一次恢復失敗後維持訪客，避免重載循環。

## 會員密碼欄位

已解決欄位落差。可靠依據為 `docs/DATABASE.md` §3，password_hash 可為 NULL。一般註冊及四個 Seed 會員仍須建立 Hash。

P07 回應已確認，見 D05。待人類同步 API §5.2、§6.2、AUTHENTICATION §2、§4、§6 與 TESTING §2.2–2.3，明列 NULL 分支回 401 INVALID_CREDENTIALS。首次設定密碼留待未來，見 D06。
- 使用者確認單機 Compose 例外，AUTHENTICATION §7 固定 APP_ORIGIN 適用於原生環境，展示使用直接請求的 Host。未來部署版本恢復固定來源。
