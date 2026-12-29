# RecipeHub

以食譜為主題的 Node.js 24 全端展示。Express 5 與 Handlebars 提供 Mobile First 頁面，18 支 JSON API 共用同一組服務。PostgreSQL 16 保存會員、登入憑證、食譜及收藏。

## 單機快速開始

只需 Git、Docker Engine 與 Docker Compose v2（建議 2.24 以上）。在 Linux 主機執行下列指令，將範例網址換成自己的 Git repository。若已經 clone，直接在專案根目錄執行最後一行。

```sh
git clone "YOUR_REPOSITORY_URL" recipe-hub
cd recipe-hub
docker compose up --build -d
```

初次建置需要網路下載映像、npm 套件和 Prisma 引擎。**不需要建立 .env、安裝主機版 Node.js 或 PostgreSQL，也不需要手動執行 Migration 和 Seed。** 背景啟動後可用以下指令查看進度。

```sh
docker compose ps
docker compose logs --tail=60 app
```

等到 app 和 db 都是 healthy，或看到 `server.listening` 後開啟下列網址。

| 入口 | 預設網址 |
| --- | --- |
| 食譜首頁 | [localhost:8080](http://localhost:8080/) |
| 登入 | [會員登入](http://localhost:8080/auth/login) |
| API 測試 | [Swagger UI](http://localhost:8080/docs/) |
| API 定義 | [OpenAPI 3.1](http://localhost:8080/openapi.json) |
| 健康檢查 | [healthz](http://localhost:8080/healthz) |

### 從其他電腦連線

Compose 在所有主機網路介面發布網頁埠。資料庫沒有發布主機埠。這是 HTTP 展示環境，使用公開的假帳號，請以防火牆限制在可信任的網路內。

若 Docker 跑在 Linux VM，將專案根目錄 `.env` 的 `DEMO_HOST` 設成所有人用來連線的 VM IP 或主機名稱，不含協定、埠號或路徑。例如 VM 位址為 192.168.1.20 時，在 `.env` 加入以下一行。

```dotenv
DEMO_HOST=192.168.1.20
```

在 VM 的專案目錄套用設定。

```sh
docker compose up --build -d
```

所有用戶端都用同一個網址，例如 http://192.168.1.20:8080/ 。使用其他別名可能可以瀏覽，但登入、註冊及修改資料會因同源檢查回 403。未指定 DEMO_HOST 時，預設網址為 http://localhost:8080/ 。

## 試用展示資料

四個展示帳號的初始密碼均為 `12345`，只用於本機假資料。

| Email | 角色 |
| --- | --- |
| admin@example.test | ADMIN |
| alice@example.test | USER |
| bob@example.test | USER |
| charlie@example.test | USER |

1. 首頁隨機推薦 12 道食譜，切換最新食譜或搜尋名稱。
2. 以 alice 登入，收藏一道食譜，到「我的收藏」切換已收藏和未收藏。
3. 建立食譜，從「個人帳號」進入「我建立的食譜」修改。其他會員及 ADMIN 均不能修改別人的食譜。
4. 查看 Token 狀態。登入憑證由 HttpOnly Cookie 傳送，Swagger 與網頁共用登入狀態。修改密碼會登出所有裝置。

初次初始化從本地快照載入 50 道系統食譜及每位會員 5 道食譜，共 70 道。首次登入前有 4 位會員、0 筆收藏及 0 筆 Refresh Token。啟動和查詢不依賴 DummyJSON API。外部圖片無法載入時使用本地插圖。

## 停止、重啟與持久化

```sh
docker compose restart
docker compose down
docker compose up -d
```

上述三行分別是重啟、停止並移除容器、重新啟動。程式碼更新後使用 `docker compose up --build -d`。維持同一目錄及 Compose 專案名稱，才能沿用同一組 named volumes。

- `pgdata` 保存資料與 public schema 的 Seed 完成標記。重啟後看到 `seed.skipped` 是正常行為，已刪除的料理、會員或修改過的密碼不會復原。
- `credentials` 保存首次產生的隨機應用程式資料庫密碼和獨立 JWT 金鑰。app 唯讀掛載。備份或還原時請與 pgdata 一起處理，勿分享內容。
- **不要執行 `docker compose down -v`**，這會刪除資料及金鑰。日誌另存容器內的 /app/logs，移除容器不保留日誌。
- PostgreSQL 健康檢查通過後，app 驗證設定、有限次重試連線，依序執行 Prisma migrate deploy、db seed，最後以非 root 使用者執行編譯好的 Node.js Server。初始化錯誤會中止，無自動重設。

## 設定與排錯

若 8080 已被占用，可在專案根目錄的 `.env` 加入 `DEMO_PORT=18080`，再執行 `docker compose up -d`。瀏覽器網址的埠號也要改成 18080。

Compose 僅引用 DEMO_HOST、DEMO_PORT、LOG_LEVEL（預設 info）和 BCRYPT_ROUNDS（預設 10）。開發用的 DATABASE_URL、TEST_DATABASE_URL、JWT_SECRET 和 APP_ORIGIN 不會帶進展示容器。不要提交私人 .env。每行使用一組 KEY=value，避免重複鍵。Compose 由 CLI 解析主機 .env，可先執行 `docker compose config --quiet` 檢查。容器內另由 Zod 驗證生效值，不會讀取主機原檔。

| 現象 | 檢查方法 |
| --- | --- |
| app 未就緒或退出 | `docker compose ps -a`、`docker compose logs --tail=80 db app`，找第一個失敗的步驟 |
| db 連線或驗證失敗 | 確認相同專案的兩個資料卷都在，沒有混用其他展示環境的金鑰 |
| seed.failed | 查看 reason。未知標記或已有未標記資料會拒絕寫入，先確認資料來源，不要清空資料庫 |
| 修改操作回 403 | 確認瀏覽器網址與啟動日誌的 homeUrl 相同 |
| 重新啟動後看似沒有原資料 | 檢查目錄、專案名稱及 `docker volume ls`，切勿刪除舊卷 |

## 驗收與完整回歸

**持久化驗收（Linux）** 在專案根目錄執行。腳本建立全新 Compose 專案，預設使用主機 18080 埠，可用 CHECK_PORT 更改。每次執行會建立並保留一組專用資料卷，終端會列出專案名稱。

```sh
sh docker/smoke.sh
```

驗收包括首次筆數和標記、首頁、Swagger、18 支 API 定義、註冊登入、新增修改收藏及刪除，接著分別在 restart 和 down 再 up 後核對資料及 Seed 跳過紀錄。腳本使用容器內的 Node.js，不需主機安裝 npm。

**完整 Vitest 回歸** 使用獨立 Compose 專案和暫存 PostgreSQL 16。test-db 的 PGDATA 掛載 tmpfs，資料庫停止後即消失，不共用展示資料或憑證。第一行以 tests 容器的退出碼表示結果，第二行用於收尾。

```sh
docker compose -f compose.test.yaml up --build --abort-on-container-exit --exit-code-from tests
docker compose -f compose.test.yaml down
```

## 選用的原生開發流程

需要 Node.js 24、npm 及自行準備的 PostgreSQL。依 [.env.example](.env.example) 建立 .env，填入開發庫 recipehub、專用測試庫 recipehub_test 的 PostgreSQL URL 和至少 32 隨機 bytes 的 JWT_SECRET。系統環境變數優先。原生啟動會檢查 .env 格式和重複鍵。請勿將展示容器的憑證複製到開發設定。

```sh
npm ci
npm run db:migrate
npm run db:seed
npm run dev
```

db:seed 僅供新建的空白開發庫初始化。開發伺服器不會自動執行 Seed。以下命令在專案根目錄執行，整合測試只接受專用測試庫。

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

參考 [業務需求](docs/REQUIREMENTS.md)、[API 契約](docs/API.md)、[資料庫](docs/DATABASE.md)、[認證](docs/AUTHENTICATION.md) 和 [測試策略](docs/TESTING.md)。
