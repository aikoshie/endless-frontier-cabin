# 無盡邊境與小屋 3D（Endless Frontier & Cabin 3D）

結合 **模擬市民（3D 剖面小屋佈置與互動）**、**模擬城市（3D 等角迷霧沙盤與荒野聚落擴建）**、**Gemini 即時生成式地下城主（AI DM ＋ 3D 奇觀地標）** 與 **Google Sheets 免費雲端記憶庫** 的單檔免伺服器 HTML 沙盒探險系統。

## 特色亮點
- **零相依單檔運行**：原生 WebGL 1.0（即時 `1024×1024` 3×3 PCF 軟陰影、大氣天空漸層、動態反光水面），無外部 CDN 相依，支援電腦與 iPad 觸控。
- **模擬市民 3D 捏臉換裝（造型工作室）**：即時自訂角色名稱、性別體型（女／男／中性）、5 種 3D 服飾剪裁、6 種髮型、6 種帽飾頭飾、4 種背飾配件與 4 組色票，支援近景特寫、360° 轉身、一鍵套裝與雲端同步。
- **小屋佈置 ＋ 荒野聚落**：打造小屋 3D 傢俱（鑄鐵暖心火爐、地毯、草藥架、典籍書架、草藥茶几）與荒野設施（前哨營火、驅霧瞭望塔、每日收成星露農田、減耗補給驛站）。
- **Gemini 4 / 3.x AI 即時敘事（Phase 2B）**：預設支援最新 `gemini-4-hydrogen`、`gemini-4-neon`、`gemini-4-carbon` 與 `gemini-3.8-flash` / `3.6-flash` / `3.5-flash-lite`（並可一鍵同步最新可用模型或自訂模型 ID），支援 `responseSchema` 結構化輸出、五層防呆引擎與 6 種 AI 驅動 3D 奇觀；API Key 僅儲存在玩家本機瀏覽器 `localStorage`。
- **Google Sheets 雲端自動存讀（Phase 3）**：搭配 `cloud-sync/Code.gs` 部署免費 Google Apps Script Web App，支援跨裝置自動背景同步、時間戳衝突保護，以及 `WorldLog`、`WorldTags`、`FrontierMap` 可讀編年史。

## 快速啟用雲端存讀（3 步驟）
1. 建立一份含 `LatestSave`、`WorldLog`、`WorldTags`、`FrontierMap` 分頁的 Google 試算表。
2. 點「擴充功能 → Apps Script」，貼上 `cloud-sync/Code.gs`，將最上方的 `SYNC_TOKEN` 改為你的自訂密鑰並儲存。
3. 點「部署 → 新增部署作業 → 網頁應用程式（執行身分：我；誰可以存取：所有人）」，複製 `/exec` 網址，回到遊戲上方「☁️ 本機 → Google Sheets 雲端同步」貼上網址與密鑰即可。
