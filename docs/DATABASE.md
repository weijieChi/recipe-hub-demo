# RecipeHub — Database Specification

> PostgreSQL + Prisma。四張業務資料表，recipes 精簡為 10 欄位。尚未建立 Schema 或 Migration。

## 1. 命名與型別

- DB table／column 使用 snake_case；Prisma model 使用 PascalCase／camelCase，`@@map`／`@map` 映射實體名稱。
- UUID 主鍵：暫定由應用程式 `crypto.randomUUID()` 產生 UUID v4；Seed 使用穩定 UUID，避免 upsert 重複。ID 不重複分配給新會員。
- 時間欄位統一 TIMESTAMPTZ，SQL 以 NOW() 判斷有效期，API 使用 UTC ISO 8601；updated_at 修改時更新。
- 密碼雜湊、Token Hash 僅保存完整安全雜湊值；不新增 Salt、Access Token 或 Session 表。

## 2. ER Diagram

```mermaid
erDiagram
    USERS ||--o{ REFRESH_TOKENS : owns
    USERS ||--o{ FAVORITES : owns
    RECIPES ||--o{ FAVORITES : referenced_by
    USERS {
        uuid id PK
        varchar email UK
        varchar name
        varchar password_hash
        enum role
        uuid security_stamp
        timestamptz created_at
        timestamptz updated_at
    }
    REFRESH_TOKENS {
        uuid id PK
        uuid user_id FK
        varchar token_hash UK
        timestamptz expires_at
        timestamptz revoked_at
        timestamptz created_at
    }
    RECIPES {
        uuid id PK
        uuid created_by_id "nullable; no FK"
        varchar source
        varchar source_id "nullable"
        varchar name
        text ingredients
        text instructions
        text image_url "nullable"
        timestamptz created_at
        timestamptz updated_at
    }
    FAVORITES {
        uuid id PK
        uuid user_id FK
        uuid recipe_id FK
        timestamptz created_at
    }
```

ER 關聯線只代表真實 FK。`recipes.created_by_id` 為邏輯參照，不宣告 Foreign Key、不使用 Prisma @relation；可使用 LEFT JOIN 查詢。

## 3. users

| Column | Type | Nullable | Constraint / 說明 |
| --- | --- | --- | --- |
| id | UUID | No | PK |
| email | VARCHAR(254) | No | UNIQUE；trim、lowercase 後保存 |
| name | VARCHAR(100) | No | 會員名稱 |
| password_hash | VARCHAR(60) | Yes | 完整 bcryptjs Hash，內含 Salt 及 cost ， nullable 保留未來使用 oauth 登入功能使用 |
| role | ENUM | No | USER（預設）／ADMIN |
| security_stamp | UUID | No | 註冊時產生，修改密碼時更新 |
| created_at | TIMESTAMPTZ | No | NOW() |
| updated_at | TIMESTAMPTZ | No | NOW()；修改時更新 |

- 帳號實體刪除，不建立 deleted_at 或已刪除會員表。Email 釋放，可重新註冊，新 UUID。
- 不在資料庫保存密碼原文或獨立 salt。註冊一律 USER。
- bcryptjs Work Factor 初始 10；密碼只需非空、UTF-8 不超過 72 bytes（詳細驗證見 API-CONVENTIONS.md）。

## 4. refresh_tokens

| Column | Type | Nullable | Constraint / 說明 |
| --- | --- | --- | --- |
| id | UUID | No | PK；JWT claim rtid 指向本欄位 |
| user_id | UUID | No | FK -> users.id；ON DELETE CASCADE |
| token_hash | VARCHAR(64) | No | UNIQUE；SHA-256 hex |
| expires_at | TIMESTAMPTZ | No | 登入時 NOW() + 3,600 秒；可延期 |
| revoked_at | TIMESTAMPTZ | Yes | NULL 表示未撤銷 |
| created_at | TIMESTAMPTZ | No | 紀錄建立／首次簽發時間 |

- 每次登入才建立新的 Refresh Token 紀錄。JWT 不入庫。
- rtid 所對應的紀錄必須屬於 JWT sub、未撤銷且未到期；Security Stamp 須與會員一致。
- Token 有效期限：Access Token 600 秒；Refresh Token 3,600 秒（首次登入或有效延期後重新計算）。
- refresh 請求若有效且 expiry 剩餘 **不足 1,200 秒（20 分鐘）**，原地更新 expires_at（同 id、user_id、token_hash、created_at）。直接延期、不 Rotation；剩餘 >= 1,200 秒不改原紀錄。
- 更新延期時必須在 WHERE 同時檢查未撤銷、expires_at > 資料庫目前時間、剩餘不足門檻；不可將已過期或撤銷紀錄恢復。並行延期時可重新讀取最新有效紀錄，不新增 Token row。詳細流程見 AUTHENTICATION.md。
- 單一登出將該筆 revoked_at 設為現在；全部登出、改密碼撤銷該會員所有未撤銷紀錄。改密碼另外更新 hash、security_stamp，使用同一交易。
- `created_at` 不因延期修改；不得宣稱 expires_at - created_at 延期後仍為 3,600 秒。
- 暫不增加自動清理排程；展示 DB 重建即還原，過期及撤銷紀錄可留存至重建。若需正式長期服務再設清理策略。

## 5. recipes（精簡）

| Column | Type | Nullable | Constraint / 說明 |
| --- | --- | --- | --- |
| id | UUID | No | PK；站內 ID |
| created_by_id | UUID | Yes | **無 Foreign Key**；保留原會員 UUID |
| source | VARCHAR(16) | No | seed / dummyjson / user |
| source_id | VARCHAR(128) | Yes | 外部食譜 ID（轉為字串） |
| name | VARCHAR(160) | No | 食譜名稱 |
| ingredients | TEXT | No | 非空多行純文字；食材及份量不拆欄位 |
| instructions | TEXT | No | 非空多行純文字；保留內部換行 |
| image_url | TEXT | Yes | HTTPS 原始網址；NULL 代表未提供 |
| created_at | TIMESTAMPTZ | No | NOW() |
| updated_at | TIMESTAMPTZ | No | NOW()；會員修改或匯入更新時更新 |

使用 PostgreSQL 原生 `TEXT`；Prisma 欄位 `ingredients String @db.Text`、`instructions String @db.Text`。各欄 Zod trim 後非空、最多 10,000 字元，保留內部換行。外部陣列只存在於匯入工具的原始輸入。不建立食材／步驟獨立資料表，不使用任意 JSON 容器、不保存其他 DummyJSON 欄位。

```json
{
  "name": "番茄炒蛋",
  "ingredients": "番茄 2 顆\n雞蛋 3 顆",
  "instructions": "將番茄切塊\n將雞蛋打散\n炒熟",
  "imageUrl": null
}
```

### 5.1 來源約束

| source | created_by_id | source_id |
| --- | --- | --- |
| seed | NULL | NULL |
| dummyjson | NULL | 外部 ID |
| user | 原建立者 UUID（會員刪除後仍保留） | NULL |

- source、createdById、sourceId 由後端／匯入工具控制。會員建立時 source=user、來源 ID NULL。
- 建立會員食譜時確認會員仍存在且有權限；為避免因無 FK 在刪除會員後新增食譜，可於寫入交易內鎖定並確認會員存在（SELECT ... FOR KEY SHARE）。
- UNIQUE(source, source_id)，PostgreSQL 預設允許多筆 NULL；初始 Seed 以穩定 id／外部來源鍵去重；系統匯入以 source + source_id upsert。會員名下 Seed 食譜視為 user，不設定外部 ID，重跑初始化跳過既存會員及其食譜，不覆寫修改內容。
- 圖片未提供使用 NULL；非空網址通過 Zod 格式驗證。瀏覽器載入失敗不改寫原始網址。

### 5.2 建立者查詢、修改與刪除

`LEFT JOIN` 不需要 FK；或 Prisma 用一次批次查詢取會員公開資訊，而非逐筆 N+1。

```sql
SELECT r.id, r.name,
  CASE
    WHEN r.created_by_id IS NULL THEN '系統提供'
    WHEN u.id IS NULL THEN '建立食譜的帳號已刪除'
    ELSE u.name
  END AS creator_name
FROM recipes AS r
LEFT JOIN users AS u ON u.id = r.created_by_id;
```

- 後端映射為 DTO creatorName（string），顯示字串依上方 CASE，不必公開來源、作者 UUID、Email 或憑證。
- 非 NULL 但查無會員即視為已刪除屬於本專案業務約定；無 FK 也意味資料庫不會替此欄位查錯。新資料建立時驗證來源，不重複使用會員 UUID。
- 會員修改／刪除自己的食譜使用原子條件 `WHERE id = ... AND created_by_id = ... AND source = 'user'`；參數化 UPDATE/DELETE，修改只更新 name、ingredients、instructions、image_url、updated_at，保留所有權及相關收藏。未影響任何紀錄統一回傳 404（不存在或非本人可操作）。
- 刪除食譜時 FK CASCADE 移除所有對該食譜的收藏；不會刪除會員。

## 6. favorites

| Column | Type | Nullable | Constraint / 說明 |
| --- | --- | --- | --- |
| id | UUID | No | PK |
| user_id | UUID | No | FK -> users.id；ON DELETE CASCADE |
| recipe_id | UUID | No | FK -> recipes.id；ON DELETE CASCADE |
| created_at | TIMESTAMPTZ | No | NOW() |

UNIQUE(user_id, recipe_id) 避免重複收藏；收藏／取消收藏均只用登入會員 UUID。`isFavorited` 是衍生查詢欄位，不存入 recipes。未收藏用 NOT EXISTS / ORM 關聯篩選。隨機推薦及一般列表、詳細頁使用目前會員 ID 的 EXISTS／JOIN 或一次批次查詢得出 isFavorited；訪客固定 false。小型資料量使用 ORDER BY RANDOM() LIMIT（預設 12、上限 50），不做逐筆收藏查詢。

## 7. FK、Index、CHECK

| 欄位 | References | On Delete |
| --- | --- | --- |
| refresh_tokens.user_id | users.id | CASCADE |
| favorites.user_id | users.id | CASCADE |
| favorites.recipe_id | recipes.id | CASCADE |
| recipes.created_by_id | users.id（邏輯關聯） | **無 FK，不適用** |

| Table | Index / Constraint |
| --- | --- |
| users | PK(id)、UNIQUE(email) |
| refresh_tokens | PK(id)、UNIQUE(token_hash)、INDEX(user_id) |
| recipes | PK(id)、INDEX(created_by_id)、UNIQUE(source, source_id) |
| favorites | PK(id)、UNIQUE(user_id, recipe_id)、INDEX(recipe_id) |

主鍵、UNIQUE 已有對應索引，不重複新增。第一版不建全文搜尋索引或額外清理索引。建議 CHECK：來源組合一致；ingredients/instructions 為 TEXT NOT NULL，CHECK 使用非空白文字（如 PostgreSQL POSIX 非空白字元檢查），Zod trim 及長度驗證為輸入規則；expires_at > created_at。Zod 驗證字串非空、長度及 URI；必要時手寫 SQL Migration 管理 Prisma 無法直接表達的 CHECK。

## 8. 刪除帳號與其他寫入

- `DELETE FROM users WHERE id = $1` 由後端取得目前會員 ID；單一 SQL 的 FK CASCADE 原子移除 Refresh Token、本人收藏；不需更新 recipes 或自行依序刪除。
- 禁止 SET NULL、CASCADE 或 RESTRICT 關聯 recipes.created_by_id。其他會員對其食譜的收藏保留。
- 登出所有裝置：`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`，不需更新 Security Stamp。
- 所謂登出所有裝置指撤銷操作時該帳號已有的憑證；不禁止後續新登入。
- Token 延期條件不得被並行的撤銷覆蓋；欄位更新及密碼修改交易相容。已通過驗證且正在執行的請求不會自動取消。

## 9. Migration、Seed、展示

- `prisma/schema.prisma`、`prisma/migrations/`、`prisma/seed.ts`、`prisma/seed-data/recipes.json`、`scripts/import-recipes.ts`。
- DummyJSON import：Fetch -> Zod 驗證原始資料 -> Mapper 將兩個 string[] 各自 join("\n") 並驗證本地多行文字 DTO -> 本地 Snapshot。僅保存 id、name、純文字 ingredients、instructions、imageUrl（原 image 對應欄位）；不儲存原始陣列供 Runtime 使用。
- Seed 從已轉換的 Snapshot 離線初始化；至少須有 50 筆不同且合法的 DummyJSON 記錄，初始系統取 50 筆。匯入若不足 50 筆需明確失敗、保留既有有效 Snapshot，不捏造或重複系統資料。
- 固定會員（name 為小寫英文，既有 Email 登入）：admin/admin@example.test（ADMIN）、alice/alice@example.test（USER）、bob/bob@example.test（USER）、charlie/charlie@example.test（USER）。每位密碼 12345，各自使用 bcryptjs 隨機 Salt、cost 10，分別建立 UUID 與 Security Stamp。
- 50 筆系統食譜 source=dummyjson、created_by_id=NULL、source_id=外部 ID；每位會員從同一 50 筆中以固定亂數種子不放回抽 5 筆，複製至獨立 UUID，source=user、created_by_id=會員 UUID、source_id=NULL。會員間可重複取樣；資料庫不共享食譜 row。使用穩定 Seed UUID，首次初始化共 4 users、70 recipes、0 favorites、0 refresh_tokens。
- Seed 僅用於尚未對外服務的新 DB（或明確重建後的空 DB），以交易初始化；初始化階段重跑不得產生重複 row 或覆寫既有內容。不可在使用中的 DB 補回已刪除的 Seed 帳號／食譜，避免沿用已刪除會員 UUID；絕不在 Runtime 自動 seed 或 reset。對外前確認數量符合預期，不增加 Seed 管理表。
- 展示資料庫映像預置 Migration + Seed；重建還原。開發／測試使用獨立資料庫；不得對展示 DB 執行測試清理。
- 詳見 DEPLOYMENT.md、TESTING.md。四張業務表不含 Prisma 自身 migration metadata 表。
