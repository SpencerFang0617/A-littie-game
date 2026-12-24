# 交接與架構說明 — 聖誕樹大冒險 3D（純前端可部署版）

> 更新日期：2026-12-24  
> 分支：`spiral-mountain-3d`

---

## 1. 目前架構總覽

100% 純前端架構，無需後端即可直接托管於任何靜態網頁服務（GitHub Pages、Cloudflare Pages、Vercel、Netlify）：

```
index.html                  # 靜態首頁入口（含三階段模擬配對大廳與中央大骰子提示層）
app.py                      # 選用的本地靜態預覽伺服器（http://localhost:5000）
static/
  script.js                 # 4 圈起伏聖誕樹 + 小鋼珠珠鍊 + 隨機陷阱 + 模擬配對確認 + 繞樹到位鏡頭
  style.css                 # 聖誕夜毛玻璃 HUD、綠色打勾確認動畫、中央大骰子脈衝光暈樣式
  sounds/turn.wav           # 輪到玩家提示音效
  sounds/trap.wav           # 踩中冰刺陷阱球滑落音效
  vendor/
    three.module.min.js     # three@0.170.0（離線可用）
    OrbitControls.js        # three@0.170.0 OrbitControls
README.md                   # 遊戲介紹、快捷鍵與靜態部署教學
HANDOFF.md                  # 本文件
```

## 2. 核心設計與常數對照

- **4 圈三種主題風格路徑與樹葉法線修正（`buildPineTierGeometry` + `trailPoint` + `buildPathNodes`）**：
  - `buildPineTierGeometry()` 修正三角形繞序為外法線朝外（`(a, a+1, b)` / `(b, a+1, b+1)`），並將樹冠抬高至 `FOLIAGE_BOT_Y = 14.5`（露出樹幹與內圈裝飾禮物空間）。
  - `PATH_LENGTH = 84`，第 1 圈 **29 格**（`0..28` 堆疊禮物盒跳躍層）、第 2～3 圈 **41 格**（`29..69` 5 種形狀吊飾，由上方松枝以垂直吊線垂掛；僅 `CHAIN_SEGMENTS` 區段有小鋼珠鍊連線）、第 4 圈 **14 格**（`70..83` 嚴格靜止的六角雪花平臺 `isStaticPlatform: true`，旁邊新增 `topSnow` 六角冰晶雪花，且樹冠本身仍以 `buildUpperDecorativeOrnaments()` 垂掛裝飾吊飾）。
- **跳躍 vs. 珠鍊滑行雙動作切換（`animateMoveAlongPath`）**：
  - 無連線區段執行拋物線跳躍（`applyJumpPose`）；有小鋼珠鍊連線區段執行貼鍊滑行（`glideChainPoint` + `applyChainGlidePose` 與腳下微火花）。
- **全格落點對應表 × 每局隨機陷阱（`CELL_DROP_MAP` + `generateRandomTraps`）**：
  - `CELL_DROP_MAP` 明確列出 `1..82` 每一格對應正下方那一圈最近裝飾球的編號。
  - 每局於第 2～4 圈隨機挑選 14～21 顆不重疊、不連續二次觸發的冰刺陷阱球並重繪結霜滑道。
- **模擬 4 人連線配對大廳與強制 `#XXXX` 編號（`CHAOTIC_NAME_POOL` + `startMatchmakingFlow` + `startReadyCheckPhase`）**：
  - 移除所有 `🤖` / `AI` 標記與人數選擇器，固定 4 人派對房間（玩家 + 3 名亂入玩家）。
  - 所有玩家（包含使用者自行輸入的暱稱）都會透過 `makeTaggedName()` 強制加上不重複的隨機 `#1000..#9999` 編號；3D 頭頂姓名牌自動縮放字級完整顯示 `#XXXX`。
  - 點擊「開始連線配對」後先執行假搜尋房間載入（`1/4 → 4/4`），再進入確認準備畫面：其餘 3 位玩家各自於隨機 **1～10 秒**（相鄰至少錯開 650ms）逐一亮起綠色打勾（`✓ 已確認`），全員確認後自動進入賽場。
- **醒目中央擲骰提示與對手思考延遲（`showCenterTurnPrompt` + `beginTurnForCurrentActor`）**：
  - 輪到玩家且鏡頭繞樹到位後，螢幕邊緣顯示金紅脈衝光暈，正中央彈出大型可點擊骰子卡片與 `🔔 輪到你的回合！` 按鈕。
  - 其他玩家回合於鏡頭到位後，在原本 420ms 基礎上額外加上隨機 **1～5 秒** 的思考延遲再擲骰前進。
  - 玩家點擊「重新配對」時，透過 `game.sessionToken` 立即作廢所有未完成的配對／確認／思考計時器。
