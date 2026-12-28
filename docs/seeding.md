# RecipeHub — Seeding

> 本文件為人類維護的 Seed 規格，建議放在 `docs/seeding.md`。現階段以 Docker Compose 一鍵啟動的求職展示版本為目標；Cloud Run 冷啟動最佳化留到獨立 Demo Repository。

## 1. 目的與限制

- 初次啟動時建立可立即操作的展示資料，不需要手動註冊或建立食譜。
- Node.js 容器負責透過 Prisma 執行 Migration 及 Seed；PostgreSQL 容器只提供資料庫服務。
- 只使用本地假資料；Runtime 不依賴 DummyJSON API 的可用性。
- Seed 只執行初始資料寫入一次，重啟時不得重設密碼、補回已刪除帳號、覆寫食譜或清除收藏。
- 保留 `DATABASE.md` 定義的四張業務資料表，不新增 Seed 管理表、使用者角色或食譜欄位。

## 2. 資料庫與目錄

| 項目 | 名稱 |
| --- | --- |
| 開發／Compose 資料庫 | `recipehub` |
| 整合測試資料庫 | `recipehub_test` |
| PostgreSQL 管理帳號 | `postgres` |
| 應用程式帳號 | `recipehub_app` |
| Schema | `public` |
| Compose DB service | `db` |
| Named Volume | `recipehub_pgdata` |

應用程式帳號為專案資料庫 Owner，非 PostgreSQL Superuser；具備 Migration、Seed 與操作業務資料所需權限。首次建立資料庫及角色由容器初始化設定處理，Node.js 不使用 postgres 管理帳號登入。資料庫密碼與連線資訊經環境變數提供，不提交真實憑證。

```text
recipe-hub/
├── docs/
│   └── seeding.md
├── prisma/
│   ├── schema.prisma
│   ├── migrations/
│   ├── seed.ts
│   └── seed-data/
│       └── recipes.json
├── scripts/
│   └── import-recipes.ts
├── prisma.config.ts
├── docker-entrypoint.sh
├── Dockerfile
└── compose.yaml
```

| 檔案 | 職責 |
| --- | --- |
| `scripts/import-recipes.ts` | 手動取得及驗證 DummyJSON 食譜，轉換成 Snapshot |
| `prisma/seed-data/recipes.json` | 已完成轉換的本地食譜資料 |
| `prisma/seed.ts` | 驗證 Snapshot、判斷首次初始化、建立資料 |
| `prisma/migrations/` | 建立資料表與資料庫約束，不放置會重覆寫入的展示資料 |
| `prisma.config.ts` | Prisma datasource、Migration 路徑及 Seed command |
| `docker-entrypoint.sh` | 啟動時等待 DB、Migration、Seed，再啟動 Node.js Server |

上述程式、Migration 與 Snapshot 均納入 Git 版本控制。目錄是實作目標，依鎖定的 Prisma 版本配置。

## 3. DummyJSON Snapshot

### 3.1 匯入規則

- 使用 DummyJSON Recipes API（`https://dummyjson.com/recipes`）取得資料，依回應分頁取足至少 50 筆不同且合法的食譜 ID。
- 匯入工具以 Zod 驗證原始資料，只保留 id、name、ingredients、instructions、image。
- 將 ingredients、instructions 各自以 `join('\n')` 轉成多行純文字；image 對應 imageUrl，未提供則為 null。
- 食譜名稱不得為空，最多 160 字元；兩個純文字欄位各 trim 後非空、最多 10,000 字元，保留內部換行；imageUrl 為 null 或符合 API.md 的 HTTPS URL。
- 驗證及轉換完成後選取 50 筆不同食譜，依外部 ID 固定排序並儲存至 `prisma/seed-data/recipes.json`。
- 原始資料不足 50 筆、驗證失敗且無法取得足夠合法資料、API 請求失敗時，終止匯入並保留舊的有效 Snapshot；不得以複製同一筆系統食譜湊數。
- 不下載遠端圖片；保留圖片 URL，前端處理缺少或載入失敗的圖片。

### 3.2 轉換範例

原始資料（格式示意，不代表實際 DummyJSON 記錄）：

```json
{
  "id": 1,
  "name": "Tomato and Eggs",
  "ingredients": ["2 tomatoes", "3 eggs", "Salt"],
  "instructions": ["Cut the tomatoes", "Beat the eggs", "Cook together"],
  "image": null
}
```

Snapshot 內的單筆記錄：

```json
{
  "id": 1,
  "name": "Tomato and Eggs",
  "ingredients": "2 tomatoes\n3 eggs\nSalt",
  "instructions": "Cut the tomatoes\nBeat the eggs\nCook together",
  "imageUrl": null
}
```

Snapshot 檔案為 50 筆上述結構的 JSON 陣列；**各記錄內的食材及步驟為字串，不是字串陣列**。Seed 讀取時再次驗證資料，不重新 fetch、不再次轉換外部陣列。後端 DTO、PostgreSQL TEXT 欄位與 Handlebars 直接使用多行文字。

## 4. 初始會員

| name | email（登入用） | role | 展示密碼 |
| --- | --- | --- | --- |
| admin | admin@example.test | ADMIN | 12345 |
| alice | alice@example.test | USER | 12345 |
| bob | bob@example.test | USER | 12345 |
| charlie | charlie@example.test | USER | 12345 |

- name 全部小寫英文；沿用既有 Email 登入，不新增 username 欄位。
- 四筆初始帳號使用各自的 UUID，初始 UUID 可採固定 Seed ID，方便測試；固定 ID 不得用於一般註冊或用來還原已刪除的帳號。
- 每位帳號獨立產生 Security Stamp。
- 使用 bcryptjs 非同步 hash，Work Factor 10，各自產生隨機 Salt。DB 只保存完整 password_hash，不保存原密碼或另外的 Salt 欄位。
- ADMIN 角色為未來管理功能預留，現階段沒有額外的食譜修改、刪除或其他管理權限。
- 密碼 12345 是明示的展示用密碼，絕不適用於正式服務、真實會員或資料庫角色。
- 不預先簽發 Access Token 或 Refresh Token。

## 5. 初始食譜

### 5.1 系統食譜（50 筆）

- 每筆 Snapshot 建立一筆獨立食譜。
- `source = dummyjson`、`source_id = String(外部 ID)`、`created_by_id = NULL`。
- 前端建立者顯示「系統提供」；一般會員及 ADMIN 均不可修改或刪除。
- 不另外加入其他系統 Seed 食譜，以免超出初始數量。

### 5.2 會員食譜（20 筆）

- admin、alice、bob、charlie 每人自同一份 50 筆 Snapshot 隨機抽取 5 筆不同來源。
- 每個帳號內不放回抽樣；不同帳號可以抽到相同食譜，亦可與系統食譜內容相同。
- 固定亂數種子，例如 42，並按固定會員順序及 Snapshot 排序取樣，便於新資料庫重現初始食譜內容。
- 按會員與選取的來源建立獨立穩定 Seed UUID；不得直接沿用系統食譜 ID。
- `source = user`、`created_by_id = 對應會員 UUID`、`source_id = NULL`。
- 會員可正常修改或刪除自己名下的 Seed 食譜；其他會員不可越權。
- 建立者刪除帳號後，依 DATABASE.md 保留其食譜及原 created_by_id，前端顯示「建立食譜的帳號已刪除」。

### 5.3 初始資料數量

| Table | 初始筆數 |
| --- | ---: |
| users | 4 |
| recipes | 70（50 系統 + 4 × 5 會員） |
| favorites | 0 |
| refresh_tokens | 0 |

這些數量是**首次 Seed 完成時**的驗收值，不是每次重新啟動後應強制維持的資料量。

## 6. 首次初始化與重複執行

不能以 users 或 recipes 是否為空、特定 Seed 帳號是否存在作為唯一判斷依據：這些資料皆可能因使用者操作而改變。

### 6.1 持久化完成標記

為維持四張業務表、不新增 Seed 管理表，求職版本使用 PostgreSQL `public` Schema 的 Comment 作為簡化的持久化初始化標記，保留給 Seed 使用。已初始化的資料庫必須隨 Named Volume 保存該標記。

讀取標記：

```sql
SELECT obj_description('public'::regnamespace, 'pg_namespace') AS seed_marker;
```

首次初始化成功後設定：

```sql
COMMENT ON SCHEMA public IS 'recipehub.seed.v1.completed';
```

- 完成標記存在：直接跳過 Seed，成功結束，不驗證初始筆數、不更新資料。
- 標記尚未設定（NULL 或 PostgreSQL 預設 public Schema comment）：只有在確定是新建／明確重建的資料庫、所有四張業務表為空時才允許 Seed。
- 無標記但已有業務資料，或遇到其他不認識的標記：停止啟動並回報問題；不得自行 reset、清空、補資料或覆寫既有 Comment。
- 完成標記不可由後續 Migration、一般應用程式或啟動腳本移除或改寫。
- 若日後匯出或還原資料庫，必須保留該 Comment；此機制只用於本專案的展示環境，非通用正式資料庫版本管理方案。
- 確保 Seed 使用的資料庫角色擁有 Schema 的修改權限。固定 SQL 語句由 Prisma 執行，不拼接使用者輸入。

### 6.2 交易與失敗

1. 使用 Prisma 連線，確認目標資料庫、Migration 與初始化狀態。
2. 若已完成，記錄 skip 並成功退出。
3. 若為合法新 DB，讀取並驗證本地 Snapshot，準備會員 Hash 與待寫入資料。
4. 使用單一 Prisma transaction，在交易內再次確認標記及資料狀態，依序建立會員、系統食譜、會員食譜。
5. 在同一 transaction 驗證初始數量並設定完成標記，最後 commit；標記寫入失敗亦須 rollback。
6. 若交易失敗，記錄錯誤、結束非零，不開始 HTTP Server；修復後可重新嘗試。

不以 upsert 更新現有會員或食譜，也不嘗試以固定 UUID 重新建立曾被刪除的帳號。現階段 Compose 僅一個 App 容器執行初始化；不得同時執行多個 Seed 程序。不為此建立分散式鎖或工作佇列。若日後可能有並行初始化，需先補充 DB 層序列化及相關測試。

## 7. Docker Compose 一鍵啟動（現階段）

目標：

```bash
docker compose up --build -d
```

```mermaid
flowchart TD
    A[Compose 啟動] --> B[PostgreSQL 初始化或載入 Named Volume]
    B --> C[Node.js 等待 DB Ready]
    C --> D[Prisma migrate deploy]
    D --> E[Prisma db seed]
    E --> F{已完成標記?}
    F -->|是| G[Skip Seed]
    F -->|否且全新 DB| H[Transaction 寫入及標記]
    F -->|狀態異常| X[退出非零]
    H --> I[啟動 Node.js Server]
    G --> I
    I --> J[開始接受 HTTP Request]
```

- PostgreSQL 使用官方 Image 及 Named Volume，首次建立角色與 DB。不是由 PostgreSQL 容器執行 Node.js Seed。
- Node.js 容器等待 DB healthcheck／有上限的連線重試，再執行初始化。Seed 只在啟動前執行，不阻塞已上線的 HTTP request。
- 使用已提交的 Migration；不可在自動啟動流程生成 Migration、執行 migrate dev、migrate reset 或 db push。
- 在 Prisma 設定中註冊 Seed command；以 Prisma 7 為例，Seed 需明確呼叫，不能假設 migrate deploy 自動執行。
- Node.js runtime image 必須包含 Prisma CLI、已產生的 Prisma Client、Seed 執行環境、Migration 與 Snapshot；不可因移除 dev dependencies 而使初始化指令失效，也不在啟動時從網路臨時安裝套件。

Entrypoint 順序示意（DB 等待及環境檢查先執行，使用已有的本地 Prisma CLI）：

```sh
#!/bin/sh
set -eu

# 在此執行有上限的 DB readiness 檢查
npx --no-install prisma migrate deploy
npx --no-install prisma db seed
exec node dist/server.js
```

`prisma db seed` 每次啟動可被呼叫，但已有完成標記時只進行檢查並跳過實際寫入。 `server.ts` 負責連線確認、HTTP listen、Lifecycle Log 與 Graceful Shutdown；不在 Service 或 Controller 內實作 Seed。

重新啟動或一般 `docker compose down` 再啟動時，保留 Named Volume 及使用者資料。只有使用者明確要求重建展示資料庫時才清除專案 Volume 或重建專用 DB。Agent 不可自行執行破壞性重置。

## 8. Logging

使用與應用程式一致的 Winston 結構化 JSON 格式及日誌設定。可記錄：

| Event | 內容 |
| --- | --- |
| seed.started | 初始化開始 |
| seed.skipped | 已完成初始化，無需重新寫入 |
| seed.completed | 初始會員、系統食譜、會員食譜數量及耗時 |
| seed.failed | 錯誤類型與必要的非敏感資訊 |
| import.completed / import.failed | 手動匯入結果 |

不得將展示密碼、完整 Hash、Cookie、Token、Security Stamp 或 DATABASE_URL 寫入 Log。主 Repository 使用每日單檔及 Console；未來 Demo Repository 改為 JSON stdout/stderr。

## 9. 測試與驗收

以 Vitest 及隔離的 PostgreSQL 測試資料庫 `recipehub_test` 驗證：

| 測試情境 | 預期結果 |
| --- | --- |
| DummyJSON 轉換 | 陣列轉為多行 string，只保留指定欄位 |
| 有效 Snapshot | 恰 50 筆不同 ID；食材及步驟皆為文字 |
| 無效／不足 50 筆來源 | 匯入失敗，舊 Snapshot 不被破壞 |
| 空白 DB 執行 Migration + Seed | 4 users、70 recipes、0 favorites、0 refresh_tokens，標記存在 |
| 會員分配 | 各會員 5 筆，系統 50 筆；來源、作者及 UUID 正確 |
| 密碼與角色 | 四個 Hash 皆可驗證 12345、各自不同；1 ADMIN、3 USER |
| 同一 DB 再次 Seed | 不新增資料、不更新 Hash 或 Stamp |
| 修改／刪除 Seed 資料或新增收藏後再啟動 | 保留操作結果，不還原已刪除會員及食譜 |
| 已完成標記但業務資料為空 | 仍然跳過 Seed |
| 無標記但已有業務資料 | 明確拒絕初始化，不寫入、不刪除 |
| 模擬交易中途失敗 | 資料及完成標記同時 rollback |
| 無外部網路 | 已有合法 Snapshot 時仍能 Migration、Seed、啟動與瀏覽 |
| Compose 重啟與保留 Volume 重建 App | 登入、已建立／修改的食譜及收藏均維持（登入憑證有效性另依認證規格） |

上述數量與快照正確性測試在全新 DB 進行。禁止清理開發、展示或正式資料庫來執行測試。

## 10. 未來 Cloud Run 版本（暫不實作）

從已完成的 `recipe-hub` 建立獨立 `recipe-hub-demo` Repository，沿用同一組 Prisma Migration、Seed、Snapshot：

1. 在 PostgreSQL Image 建置階段初始化空白 DB。
2. 執行 Prisma Migration 與 Seed，驗證 4 帳號、70 食譜及完成標記。
3. 正常停止 PostgreSQL 後，將預置的 PGDATA 放入相容 PostgreSQL Image。
4. Cloud Run Runtime 平行啟動 App 與 DB；App 只等待 DB ready，不重新 Migration、Seed 或呼叫 DummyJSON。
5. 使用暫存資料，Instance／DB 重建時回到預置初始狀態。

DB image 版本、角色權限及資料目錄處理依 DEPLOYMENT.md。Cloud Run 版本的效能量測與部署腳本不屬於現階段交付。

## 11. 文件與實作分工

- 本文件是較新的 Seed 初始化規格：首次 Compose 啟動自動 Migration + Seed，以及完成標記後跳過寫入。
- v3 的「不在 Runtime 自動 Seed」應解讀為不在已上線 HTTP 服務執行 Seed、不重置既有資料；與容器啟動前的首次初始化分開。
- 與 DATABASE.md、DEPLOYMENT.md、TESTING.md 或 AGENTS.md 有衝突時，Agent 須記錄並請人類確認；不得自行修改 docs/ 內的人類規格或放寬驗收。
- Agent 可於 agent/ 記錄實作計畫、測試結果及問題。
- 本文件不表示程式、Snapshot、容器或測試已完成。

## 參考

- [Prisma ORM v7 — Seeding](https://www.prisma.io/docs/orm/v7/prisma-migrate/workflows/seeding)
- [Prisma CLI — migrate deploy](https://www.prisma.io/docs/cli/v7/migrate/deploy)
- [PostgreSQL 16 — COMMENT](https://www.postgresql.org/docs/16/sql-comment.html)
- [PostgreSQL 16 — Predefined Roles](https://www.postgresql.org/docs/16/predefined-roles.html)
