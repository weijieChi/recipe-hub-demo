# RecipeHub — Deployment

> 目標：求職主 Repository 本地可開發／測試、每日單檔日誌；實際展示另建 Cloud Run Demo Repository、暫存假資料、降低冷啟動時間。不建立正式持久化、高可用或多 Instance 同步架構。部署須由使用者確認後執行。

## 1. Repository 分工與拓撲

| Repository | 用途 | Logging |
| --- | --- | --- |
| recipe-hub | 求職原始碼、本地開發、測試、Docker Compose | Winston JSON Console + Daily Rotate File |
| recipe-hub-demo | 之後從已驗收版本建立的實際 Cloud Run 展示 | Winston JSON Console only → Cloud Logging |

主 Repository 不加入 Cloud Run 專用 Transport、部署腳本或預置 PGDATA Dockerfile；本文件的雲端段落是之後 Demo Repository 的部署目標。兩邊共用業務、DTO、路由、認證、Seed 與測試規則；僅 logger transport、容器／部署配置隨環境調整，不需重寫 Service。

```mermaid
flowchart TD
    U[Browser HTTPS] --> C[Cloud Run Service]
    subgraph I[Single demo instance]
        A[Node.js Express ingress :PORT]
        P[(PostgreSQL sidecar :5432)]
        A -->|127.0.0.1| P
    end
    C --> A
```

- Cloud Run 每個 Instance 包含 App ingress、PostgreSQL sidecar 兩個容器；只有 App 接收公開 HTTP，DB 不暴露公開 TCP port。同 Instance 容器可走 localhost。服務設定最低 0、最高 1 Instance，避免一般情況下同一展示服務的資料分裂；部署修訂切換、啟動／終止或平台特殊情況仍可能短暫有不同 Instance，不能保證強一致或絕對單一。
- 不掛載持久化 DB Volume；所有假資料寫入暫存 DB，當 DB Container/Instance 以新映像檔或乾淨快照重建時復原。單純 App 重啟而 DB 不變並不必然重置。
- 不購買 Cloud SQL 或額外 Load Balancer；使用 Cloud Run 提供的 HTTPS URL。實際公開網路安全設定不為展示而放寬 DB 存取。

## 2. 本地開發與測試

- 使用 Docker Compose（app + db）或本機 npm dev + Docker db。Compose 內 DATABASE_URL 使用 `db:5432`；若本機 dev 可將 DB port 僅綁開發機 `127.0.0.1`。
- 開發 DB 用指定 named volume（便於保留練習資料）；另外的 test DB/compose profile 無共享資料，見 TESTING.md。不得意外執行 `down -v` 刪除工作資料。
- 初始化流程：npm ci、Prisma generate、依鎖定版本執行 migration、seed；開發變更 schema 用 migration dev，正式展示映像採 migration deploy；不要啟動時每次 reset。
- 假資料 Seed 使用已將食材／步驟轉成純文字的本地 JSON Snapshot。DummyJSON import 為手動腳本，不在 Cloud Run 冷啟動時 fetch。初始為 4 個展示帳號（admin、alice、bob、charlie，密碼均 12345）、50 系統食譜 + 20 會員食譜、0 收藏及 0 Refresh Token；參見 DATABASE.md 的 Email 與角色。
- `docker compose up --build` 可啟動，`docker compose down` 正常停止。Compose healthcheck 可檢查 DB；App 一樣實作 startup retry，方便 Cloud Run 平行啟動及本機測試。主 Repository 執行 JSON 每日單檔日誌，容器本地 logs 目錄以可寫權限執行；若需主機保留檔案可 bind mount ./logs 至應用程式 logs/ 目錄，勿提交 Git。

## 3. 環境變數

| 名稱 | 用途 / 初始值 |
| --- | --- |
| NODE_ENV | development / test / production |
| PORT | Cloud Run 注入；本機預設 8080 |
| APP_ORIGIN | 站點完整 origin，無末尾路徑，例如 http://localhost:8080 或 Cloud Run HTTPS URL |
| DATABASE_URL | 實際 PostgreSQL connection string；不得記錄原文 |
| TEST_DATABASE_URL | 專用測試資料庫；測試以此取代一般 DB |
| JWT_SECRET | 至少 32 bytes 高熵 secret，必填；測試使用獨立假 secret |
| BCRYPT_ROUNDS | 預設 10，驗證不低於 10 |
| LOG_LEVEL | info（dev 可 debug，但同樣不記錄秘密） |

- Zod 啟動前驗證 env；不存在的必要設定直接失敗。不在 `.env.example` 放有效 secret 或真實憑證。
- 600/3,600/1,200 秒為已確認的 auth 常數，集中於 Auth config；不為每個部署複製或更改任意預設 TTL。
- Cloud Run runtime 以環境變數/Secret Manager 注入 JWT_SECRET；不把 signing key、正式 DB 密碼等放 Docker image 或公開 repo。Cookie Secure 根據明確 production HTTPS 設定，APP_ORIGIN 必須與實際網址一致。

## 4. Application Image

- Node.js 24 相容映像，multi-stage：安裝 lockfile（npm ci）、Prisma generate、TypeScript build、複製 runtime dependencies、dist、views、public。
- 執行編譯後 JavaScript，避免 prod image 使用 tsx watch、全套 dev tools。Prisma 版本相容的 runtime 生成檔須完整保留。
- 非 root 執行；使用 exec-form `CMD ["node", "dist/server.js"]`，讓 Node 正常接收 SIGTERM。明確在 `0.0.0.0:$PORT` listen。
- .dockerignore 排除 node_modules、.git、coverage、log、真實 .env、DB data、測試產物。image 不包含真實資料或秘密。

## 5. PostgreSQL 展示 Image（預先 Seed；僅 Demo Repository）

目標是 Runtime 直接啟動已初始化的 PGDATA，避免 Instance 冷啟動重複 initdb、migration、import、seed。初期先建立可正常運作的本地 migration/seed，再製作預置映像；不宣稱尚未量測的效能提升。

### 5.1 Build-time 建置原則

1. 使用固定且相同版本／架構的 PostgreSQL 16 或已確認相容之固定版本（暫定 16）。在獨立 builder 用 postgres OS user `initdb` 初始化至不受預設 VOLUME 遮蓋的明確路徑。
2. 暫時啟動該 DB，透過本地連線執行與 App 同版的 `prisma migrate deploy`，自本地 Snapshot seed（不需網路、不可放有效 Token）；建立對 recipes 等表具必要 DML／序列權限但非 superuser 的 app role。
3. 確認 migration 完整、四張業務表、4 users／70 recipes／0 favorites／0 refresh_tokens，再以 `pg_ctl stop` 正常關閉，確認 DB 已停止才將 PGDATA 複製至最終 sidecar image。不得複製運行中的 PGDATA 或跨 major version 使用。
4. 確保最終 PGDATA 位置可寫、擁有者/權限符合 postgres 非 root 程序，沒有殘留 pid file；啟動時不執行第二次 initdb，不使用會遮蓋資料目錄的 Volume。
5. Runtime 直接以 exec 方式啟動 postgres 指向已預置資料目錄；新 Instance 從 image layer 初始資料開始。DB 版本與 App/Migration 同步發佈，並以完整 smoke test 確認。

預置 builder 的具體 Dockerfile、Prisma generate 與 local role 認證順序需在實作階段編寫驗證。若預置 PGDATA 無法穩定建置，先使用官方 postgres image + 由本地 SQL/Seed 初始化的替代 demo image，量測後再優化；不以未驗證預置流程阻塞核心功能。

### 5.2 DB 網路與展示帳號

- Sidecar 只監聽 `127.0.0.1:5432`，不建立 Cloud Run 獨立 DB ingress。兩容器共享 Instance 網路，App 用 127.0.0.1，開發 Compose 則由私有網路 db hostname 連線。
- 為避免將可用 DB 密碼烤入展示 image，可在**只允許可信 App container 的暫存展示環境**使用限定 loopback、限定 database=recipehub、user=recipehub_app（非超級使用者）的 pg_hba.conf trust rule；不得設定 host all all 任意來源 trust。其他 TCP 連線拒絕、管理者僅在 DB 容器內用適當 local socket 認證。確認無其他不受信任的 sidecar／process。
- 此方案意指允許可達該 loopback 的可信程序以該 app role 連線，並非 DB 無條件安全，不適用正式/多租戶服務。若環境不能保證隔離，改用 runtime secret 的密碼認證，不暴露資料庫。一般開發 Compose 使用明確開發密碼，放本機 .env。
- 示例（僅符合上述限定時）：`postgresql://recipehub_app@127.0.0.1:5432/recipehub?schema=public`。正式部署設定依實際驗證結果確認。

## 6. Server 生命週期與平行啟動

不設定 App->DB container startup dependency；兩容器可平行啟動，App 自己 bounded retry。待 DB 連線和目前 schema 可用才 listen。

```mermaid
flowchart TD
    A[server start / validate config] --> B[Create DB client]
    B --> C{Connect and required schema ready?}
    C -- Yes --> D[Build Express app and listen PORT]
    C -- No --> E{Retry budget remains?}
    E -- Yes --> F[Backoff + Jitter, log attempt]
    F --> C
    E -- No --> X[Log failure, close DB, exit nonzero]
    D --> G[SIGTERM or SIGINT]
    G --> H[Stop accepting new requests]
    H --> J[Drain HTTP and disconnect DB]
    J --> K[Shutdown log and exit]
```

- 初始建議：最多 10 次連線檢查、每次嘗試連線 timeout 2 秒左右（依 driver 支援）、Backoff 由 250ms 指數增加至 cap 4s、full jitter 在 0 到 cap 之間抽樣、整體 deadline 45 秒。實際 Prisma driver 連線與查詢需配置 timeout，不以單純 Promise.race 假裝取消持續的背景操作。可依 cold-start 測量調整。
- `SELECT 1` 只確認連線；另驗證必要資料表/已套用的 schema migration 可用，先前映像版本不相容則 fail startup，而非接受 HTTP 後才出錯；展示不在 App 啟動時偷偷 migrate/reset。
- `GET /healthz`：無認證，App 完成初始 DB/schema readiness、且不在 shutdown 時回 200；否則 503 或尚未 listen。只作啟動/程序狀態檢查，不宣稱持續驗證 DB；不回傳 env/DB secret。Cloud Run 設 HTTP startup probe `/healthz`，容許時間高於應用 DB retry budget，受平台 startup 上限限制。
- app/server 啟動的 retry 不與每個 HTTP request 的 query retry 混用；DB 運行中錯誤回統一 500，不無限重試業務寫入。

### 6.1 Logging 與 Shutdown

**求職主 Repository — 本地日誌**

- Winston + winston-daily-rotate-file；以 ISO 8601 UTC timestamp、JSON 結構化格式寫入 logs/application-YYYY-MM-DD.log，按 UTC 日界每日一個主日誌檔，所有 level 同檔、不開啟按大小分檔；預設保留 14 天。套件輪替 metadata 不算日誌檔，logs/（包含 metadata）整體 Git ignore。Console 亦輸出 JSON。
- Morgan 轉交共用 Logger，使用同一 requestId，記錄 method/path/status/duration；另記登入結果、refresh、logout、logout-all、Seed/Import 結果、應用錯誤、DB lifecycle。不得輸出完整 query/body、Cookie、Token 原文／Hash、密碼／Hash、完整 Stamp 或 connection string。錯誤 stack 只用於日誌且須 sanitize。

**Cloud Run Demo Repository — Cloud Logging**

- 移除 Daily Rotate File Transport（可移除相關套件），保留 Winston JSON Console，stdout/stderr 交由 Cloud Run 收集至 Cloud Logging；不寫本地應用日誌、不加 Cloud Logging SDK、Loki/Grafana。事件名稱、欄位、requestId 與主 Repository 保持一致。

**兩個版本共用生命週期事件**

- `server.starting`、`db.connect.retry`、`db.ready`、`server.listening`、`server.startup.failed`、`server.shutdown.started`、`server.shutdown.completed` / `server.shutdown.timeout`，以及 `db.disconnect.completed` 等，附 attempt、duration、port 等非敏感欄位。
- 捕捉 SIGTERM/SIGINT 一次，標記 shutting down、server.close() 停止新請求、限時等待既有請求、Prisma `$disconnect()`；必要時關閉剩餘連線。正常關閉時在寫入末筆日誌後限時 flush/close Logger transport（本地檔案或 Console），不要直接 process.exit() 丟失 buffered logs；總 budget 建議 8 秒以配合 Cloud Run 約 10 秒終止窗口；無法完成記錄 timeout，避免等待無限久。
- Cloud Run 可向所有容器同時發 SIGTERM；DB 可能比 App 更早結束，shutdown 是 best effort。idle 回收、revision 更換、擴縮容都可能出現多次 start/shutdown 訊息；不保證每次強制終止都留下 shutdown 完整 Log。不自行建立 idle timer 阻止平台擴縮。

## 7. Cloud Run 展示設定與驗收（僅 Demo Repository）

| 設定 | 初始建議 |
| --- | --- |
| Service | Demo Repository 的 Cloud Run service，兩個容器，App 為唯一 ingress |
| Min / Max Instance | 0 / 1（展示目標，非硬性跨 revision 交易一致性） |
| CPU / RAM | App 1 vCPU / 512 MiB、DB 1 vCPU / 512 MiB 起步；依實際配額、PGDATA writable memory 與量測調整 |
| Startup | 平行；App 有限 retry、startup probe；可評估 startup CPU boost，先量測成本／cold-start |
| Billing / idle | 選適合展示的 request-based 配置；依平台規則縮至 0，不承諾固定閒置秒數 |
| Port | App 8080（讀 PORT），DB 5432 loopback |
| Storage | 暫存、無持久 DB 資料掛載；新 DB Instance 恢復 Seed |
| UI | 顯示「展示環境，資料會重置，請勿輸入真實個人資料」；Swagger 同源 |

- 以相同 commit/tag 建置 App/DB 兩 image，為 revision 記錄版本；Demo Repository 以主 Repository 已驗收 commit/tag 為基準，不直接改動求職原始碼版本；不用預先在本文件指定 GCP project、region、帳號或真實 Secret。
- 本機成功 `npm run lint` / `npm run typecheck` / `npm test` / `npm run build`，再 build images、驗證 Docker Compose、確認 DB seed（4/70/0/0）及 logger transport。部署前由使用者確認雲端設定、成本及公開權限。
- 部署後測試冷啟動、首頁、登入、更新 Cookie、隨機食譜收藏狀態、建立／修改／刪除本人食譜、作者刪除狀態、Swagger、Cloud Logging 和 DB 重建後舊 Token 無效。記錄實際啟動時間，再調整映像與資源；不宣稱本文件已實測或部署。
- 無外部 API 仍可使用本地食譜；外部圖片若失效顯示 placeholder。平台閒置回收與舊 revision／重建期間的資料遺失為展示已知限制。

## 8. 參考文件

- [Cloud Run container configuration and startup order](https://docs.cloud.google.com/run/docs/configuring/services/containers)
- [Cloud Run service deployment and sidecars](https://docs.cloud.google.com/run/docs/deploying)
- [Cloud Run container runtime contract](https://docs.cloud.google.com/run/docs/container-contract)
- [PostgreSQL trust authentication](https://www.postgresql.org/docs/current/auth-trust.html)（只適用上文限定且可信的 loopback 展示）

本文件為部署規格與建議初始配置，尚未建置映像、測量或部署。
