# RecipeHub

Node.js 食譜管理展示專案。目前正在規劃，以下為預定的本機啟動方式。Compose、環境範例及啟動檢查尚未實作。

## 本機展示

安裝 Docker 與 Docker Compose 後，在專案根目錄執行：

```sh
docker compose up --build -d
```

預設開啟 [本機首頁](http://localhost:8080)。首次建置需要網路下載映像與套件。展示使用獨立的 PostgreSQL 容器和本地食譜快照。

## 啟動前的設定檢查

- **直接展示可省略 `.env`**，由 Compose 提供本機設定。不要把開發或測試資料庫連線填入展示設定。
- 需要自訂時，依 `.env.example` 建立根目錄的 `.env`。每行一組 `KEY=value`，同一個鍵只寫一次。請勿提交 `.env`。
- 若檔案存在但格式錯誤，或生效設定缺少必要值、格式不符，啟動流程會在 Migration 與 Seed 前停止。依提示修正欄位後重試，分享錯誤時請勿附上憑證。
- 一般停止使用 `docker compose down`。請保留資料卷，避免刪除已建立的會員、食譜及收藏。
