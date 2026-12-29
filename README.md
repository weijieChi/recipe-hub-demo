# RecipeHub

RecipeHub 是一個食譜管理系統。訪客可以搜尋食譜、瀏覽隨機推薦；會員可以收藏食譜、管理自己的作品，並查看或撤銷登入狀態。

前端採用 Mobile First 響應式設計。Express 5 與 Handlebars 負責伺服器端渲染，網頁與 18 支 REST API 共用業務邏輯。後端使用 Node.js 24、TypeScript、Prisma 與 PostgreSQL 16。

## 系統需求與啟動方式

選擇其中一種方式即可。兩種方式預設都使用 8080 埠，請勿同時啟動。

| 啟動方式 | 主機需要安裝 | 適用情境 |
| --- | --- | --- |
| [本機直接啟動](#本機直接啟動) | Node.js 24、npm、可連線的 PostgreSQL 16 | 閱讀程式、修改功能、除錯 |
| [Docker 快速開始](#docker-快速開始) | Docker Engine 與 Compose v2，或 Docker Desktop | 直接試用網站，自動建立資料庫與展示資料 |

使用 `git clone` 取得專案需安裝 Git。若已下載並解壓縮專案，可以略過 Git。首次安裝依賴或建置映像需要網路。

## 取得專案

將 `YOUR_REPOSITORY_URL` 換成此儲存庫的 Clone URL。後續指令都在含有 `package.json` 和 `compose.yaml` 的專案根目錄執行。

```sh
git clone YOUR_REPOSITORY_URL recipe-hub
cd recipe-hub
```

## 本機直接啟動

以下流程不需要 Docker。第一次使用請依序完成 1–5 步。**完成初始設定後，日常啟動只需確認 PostgreSQL 正在運行，再執行 `npm run dev`。**

### 1. 安裝並檢查必要軟體

| 軟體 | 版本及用途 | 檢查指令 |
| --- | --- | --- |
| [Node.js](https://nodejs.org/en/download) | 24.x，建議使用 24 系列最新修補版 | `node --version` |
| npm | 使用 Node.js 隨附版本，依鎖定檔安裝套件 | `npm --version` |
| [PostgreSQL](https://www.postgresql.org/download/) | 本專案使用 16，預設埠號 5432。可使用本機或既有伺服器 | `psql --version` |
| [Git](https://git-scm.com/downloads) | 僅在 clone 或更新程式碼時需要 | `git --version` |

下方資料庫指令使用 PostgreSQL 命令列工具 `psql`。Windows 若找不到指令，可從開始功能表開啟 **SQL Shell (psql)**。使用遠端 PostgreSQL 時，應用程式主機不用另外安裝資料庫伺服器。

### 2. 安裝專案套件

```sh
npm ci
npm run check:runtime
```

`npm ci` 依 [package-lock.json](package-lock.json) 安裝 [package.json](package.json) 列出的執行與開發套件，並自動產生 Prisma Client。Express、Handlebars、Prisma、TypeScript、tsx 和 Vitest 都不需要全域安裝。請保留開發依賴，建置與測試會用到。

### 3. 建立資料庫與專用帳號

先啟動 PostgreSQL 服務。若已有符合下列條件的資料庫與帳號，可跳到第 4 步。

使用有建立角色和資料庫權限的管理帳號連線。以下以本機的 `postgres` 為例。

```sh
psql -h localhost -p 5432 -U postgres -d postgres
```

進入 **psql** 後逐行執行。執行 `\password` 時，依提示輸入兩次自行設定的密碼。建議使用密碼管理器產生隨機英數密碼，方便填入連線網址。

```sql
CREATE ROLE recipehub_app LOGIN;
\password recipehub_app
CREATE DATABASE recipehub OWNER recipehub_app;
```

只想啟動網站時，建立 `recipehub` 即可。若要執行 `npm test`，請另外建立專用測試庫。

```sql
CREATE DATABASE recipehub_test OWNER recipehub_app;
```

輸入 `\q` 離開 psql，回到專案終端機。使用既有資料庫時，請確認應用程式帳號有權建立資料表、執行 Migration，並能寫入 `public` schema 的初始化標記。

### 4. 設定環境變數

將 [.env.example](.env.example) 複製成專案根目錄的 `.env`。若已有 `.env`，請直接編輯，避免覆蓋原設定。

**Windows PowerShell**

```powershell
Copy-Item .env.example .env
```

**Linux / macOS**

```sh
cp .env.example .env
```

使用 Node.js 產生獨立的 JWT 簽章金鑰，將輸出的 64 個十六進位字元填入 `JWT_SECRET`。

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

編輯 `.env` 內對應的欄位，將 `YOUR_DB_PASSWORD` 換成第 3 步設定的密碼，並替換金鑰佔位文字。若資料庫在其他主機，請修改連線網址中的主機與埠號。

```dotenv
NODE_ENV=development
PORT=8080
APP_ORIGIN=http://localhost:8080
DATABASE_URL=postgresql://recipehub_app:YOUR_DB_PASSWORD@localhost:5432/recipehub
TEST_DATABASE_URL=postgresql://recipehub_app:YOUR_DB_PASSWORD@localhost:5432/recipehub_test
JWT_SECRET=YOUR_GENERATED_SECRET
BCRYPT_ROUNDS=10
LOG_LEVEL=info
```

- 密碼若含有 `@`、`#`、`/` 等 URL 保留字元，請在連線網址中使用百分比編碼。
- 不跑測試時，`TEST_DATABASE_URL` 可留空。測試只接受獨立的 `recipehub_test`，不可指向開發庫。
- 原生開發會精確比對 `APP_ORIGIN`。若改用 18080 埠，請同時設定 `PORT=18080` 和 `APP_ORIGIN=http://localhost:18080`。網址結尾不要加斜線。
- 每個鍵只設定一次，系統環境變數優先於檔案設定。請勿提交或分享 `.env`。

### 5. 初始化並啟動

依序執行以下指令。第二行會匯入展示帳號與食譜，僅在首次初始化空白開發庫時需要。若要自行註冊並從空資料開始，可略過第二行。

```sh
npm run db:migrate
npm run db:seed
npm run dev
```

看到 `server.listening` 後，開啟 [首頁](http://localhost:8080/) 或 [Swagger UI](http://localhost:8080/docs/)。已匯入展示資料的使用者可直接跳到[登入並試用](#登入並試用)。未匯入資料時，請先[註冊帳號](http://localhost:8080/auth/register)。

開發模式會監看程式變更。按 **Ctrl+C** 停止伺服器。若想執行編譯後的版本，先停止開發伺服器，再執行以下指令。

```sh
npm run build
npm start
```

## Docker 快速開始

建議使用 Docker Compose v2.24 以上。無需建立 `.env`、安裝主機版 Node.js 或手動初始化 PostgreSQL。

### 1. 啟動服務

```sh
docker compose up --build -d --wait
```

Compose 會啟動獨立的 PostgreSQL，建立資料表並在首次啟動時匯入展示資料。`--wait` 會等到服務就緒才結束。需要查看狀態時，執行 `docker compose ps`，確認 `app` 和 `db` 都顯示 `healthy`。

### 2. 開啟網站

| 使用情境 | 首頁網址 |
| --- | --- |
| Docker 和瀏覽器在同一台電腦 | [http://localhost:8080/](http://localhost:8080/) |
| Docker 跑在 Linux VM 或另一台電腦 | `http://主機IP:8080/`，例如 `http://192.168.1.20:8080/` |

從其他電腦連線時，請將範例 IP 換成 **Docker 主機的 IP**。若不確定 Linux VM 的 IP，可在 VM 執行 `hostname -I`，選擇瀏覽器所在網路可連到的位址。以下連結以本機為例，從 VM 試用時請沿用同一個主機位址。

> 展示版透過 HTTP 在所有網路介面開放網頁埠，請只在可信任的網路內使用假資料。PostgreSQL 沒有對主機發布連接埠。

## 登入並試用

開啟 [會員登入](http://localhost:8080/auth/login)，輸入以下展示帳號。

| Email | 初始密碼 |
| --- | --- |
| `alice@example.test` | `12345` |

首次啟動提供 70 道食譜，包含 50 道系統食譜和 4 位會員各自建立的 5 道食譜。另可使用 `bob@example.test`、`charlie@example.test` 或 `admin@example.test`，初始密碼相同。

| 想體驗的功能 | 操作方式 |
| --- | --- |
| 搜尋與推薦 | 首頁預設隨機推薦 12 道食譜。點「再隨機推薦」換一批，或點「最新食譜」按時間分頁瀏覽。 |
| 收藏 | 在食譜卡片點「收藏」，進入「我的收藏」，切換「已收藏」與「尚未收藏」查看結果。 |
| 建立與修改 | 點「建立食譜」，填入名稱、食材與步驟。儲存後從「個人帳號」→「我建立的食譜」進入編輯。 |
| 驗證所有權 | 登出後改用另一個帳號開啟剛才的食譜。只有原作者能修改或刪除，ADMIN 也沒有例外。 |
| 登入狀態 | 在「Token 狀態」查看憑證有效期限。從「個人帳號」可以登出所有裝置。 |

手機版請先點右上角「選單」。修改密碼或刪除帳號會保留變更，建議另行註冊測試帳號來試用這些操作。

## 停止 Docker 展示環境

試用結束後，在專案根目錄執行下列指令，移除容器並保留資料。

```sh
docker compose down
```

下次在同一目錄執行 `docker compose up -d --wait` 即可繼續使用。**請勿加上 `-v`**，否則會一併刪除資料庫與金鑰。

## API 與 Docker 服務管理

在同一瀏覽器以相同主機網址登入後，開啟 [Swagger UI](http://localhost:8080/docs/)，展開 `GET /api/users/me`，點 **Try it out → Execute**。成功時會收到 HTTP 200 和目前會員的資料。瀏覽器會自動帶入 HttpOnly Cookie，無需複製 Token。

- [OpenAPI 3.1 定義](http://localhost:8080/openapi.json)
- [健康檢查](http://localhost:8080/healthz)

| 目的 | 在專案根目錄執行 |
| --- | --- |
| 查看容器狀態，包含已退出的容器 | `docker compose ps -a` |
| 查看最近 80 筆日誌 | `docker compose logs --tail=80 db app` |
| 重啟現有容器 | `docker compose restart` |
| 程式碼或 Dockerfile 更新後重新建置 | `docker compose up --build -d --wait` |
| 檢查 Compose 設定 | `docker compose config --quiet` |

## Docker 常見問題

### 8080 已被占用

在專案根目錄建立 `.env`，或在現有檔案中新增或修改以下設定。每個鍵只保留一行。

```dotenv
DEMO_PORT=18080
```

重新執行 `docker compose up --build -d --wait`，改用 [http://localhost:18080/](http://localhost:18080/) 開啟網站。從其他電腦連線時也要改用新埠號。

### 網頁打不開或操作失敗

| 現象 | 檢查方式 |
| --- | --- |
| 啟動失敗或服務未就緒 | 先用上方指令查看容器狀態與日誌，找出第一個失敗的步驟。初始化失敗時，伺服器不會接受 HTTP 請求。 |
| VM 內能開啟，其他電腦無法連線 | 確認使用的是 VM 的 IP，並檢查 VM 網路模式及防火牆是否允許該 TCP 埠。 |
| 登入或修改資料回傳 403 | 直接從同一網站操作。Compose 依請求的協定、主機與埠號檢查同源，請確認代理沒有改寫 Host 或協定。 |
| 出現 `seed.failed` | 查看日誌的 `reason`。若已有資料但缺少完成標記，或遇到未知標記，先確認資料來源，切勿直接清空資料庫。 |
| 圖片無法顯示 | 食譜來自本地快照，圖片由瀏覽器另行載入。外部圖片失效時會顯示本地插圖，仍可閱讀食材和步驟。 |

### 重啟後資料會保留嗎？

會。請沿用相同的 Compose 專案名稱，預設取自目錄名稱。若搬移專案後看不到原資料，可用 `docker volume ls` 檢查舊資料卷。

- `pgdata` 保存 PostgreSQL 資料與初始化完成標記。看到 `seed.skipped` 代表已完成初始化，不會重設密碼或補回刪除的資料。
- `credentials` 保存首次產生的資料庫密碼與 JWT 金鑰。請與 `pgdata` 一起備份及還原，勿分享內容。
- 應用程式日誌位於容器內的 `/app/logs`，移除容器後不保留。

## 測試與驗收（選用）

### 本機開發檢查

完成本機設定並建立專用測試庫後，在專案根目錄執行以下指令。整合測試會自行在測試庫套用 Migration，請勿預先匯入展示資料。

```sh
npm run lint
npm run typecheck
npm test
npm run build
```

### Docker 完整回歸測試

下列流程使用獨立的 Compose 專案，不必先啟動展示環境。

```sh
docker compose -f compose.test.yaml up --build --abort-on-container-exit --exit-code-from tests
```

查看 Vitest 結果與 `tests` 容器的退出碼，`0` 表示成功。測試庫使用 PostgreSQL 16 與 tmpfs，停止後資料即消失。確認結果後執行下列指令移除測試容器。

```sh
docker compose -f compose.test.yaml down
```

### 持久化驗收（Linux）

```sh
sh docker/smoke.sh
```

腳本檢查首次資料筆數、首頁、Swagger、18 支 API 定義、註冊登入、食譜增修刪及收藏，再分別驗證容器重啟和移除重建後的資料。每次執行都會建立並保留一組專用資料卷，終端機會列出專案名稱。若預設的 18080 已被占用，可改用 `CHECK_PORT=18081 sh docker/smoke.sh`。

## 專案文件

[業務需求](docs/REQUIREMENTS.md) · [API 契約](docs/API.md) · [資料庫](docs/DATABASE.md) · [認證](docs/AUTHENTICATION.md) · [測試策略](docs/TESTING.md)
