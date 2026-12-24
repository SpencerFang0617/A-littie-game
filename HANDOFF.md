# 交接文檔 — 螺旋登山 3D 升級（spiral-mountain-3d 分支）

> 給接手的人：這份文件說明「目前做到哪、怎麼跑、還剩什麼、哪裡有坑」。
> 產出時間：2026-12-24。Branch：`spiral-mountain-3d`（從 `main` 開出）。

---

## 1. 這是什麼

原本是 `英文報告遊戲/` 資料夾裡的 Flask 骰子陷阱遊戲（21 格平面路徑、7 人、3 條命、 randomly 陷阱）。
這次升級目標（已全部拍板）：

| 決定 | 結果 |
|---|---|
| 總步數 | **84 格**（每圈 14 格 × 6 圈螺旋） |
| 山形 | **漏斗形**（越高路徑越窄） |
| 鏡頭 | 換回合**自動沿路徑聚焦**當前玩家 + **滑鼠自由環繞**（OrbitControls） |
| Three.js 載入 | **本地端** `static/vendor/`（three 0.170.0，無網路也能跑） |
| 架構 | 全新分支重來，**不保留** `英文報告遊戲/` 舊資料夾，只搬走兩支音效 |

## 2. 目錄結構（新）

```
app.py                      # Flask 後端（重寫，非 app03  Modifications）
templates/index.html        # 頁面骨架 + import map
static/
  script.js                 # 全部 3D 邏輯（ES module）
  style.css                 # HUD 玻璃质感样式
  sounds/turn.wav           # 原 y1249.wav（輪到你了）
  sounds/trap.wav           # 原 xm3522.wav（踩陷阱）
  vendor/
    three.module.min.js     # three@0.170.0
    OrbitControls.js        # 同版本，只 import 'three'
HANDOFF.md                  # 本文件
README.md                   # ⚠ 還是舊內容，待更新
```

## 3. 怎麼跑

```powershell
pip install flask
python app.py        # http://localhost:5000，同 LAN 可用 0.0.0.0:5000 連
```

開無痕視窗 ×N（同一個 cookie jar 會认成同一人），加入 → 取名字 → 按準備。
≥2 人全部準備後開局。按 **L 鍵**切換低階模式（關陰影/雲/雪，給投影機舊筆電）。

## 4. 遊戲規則（沿用舊版）

- 每回合擲 1d6，沿螺旋路徑前進。
- 落點有其他玩家 → 額外 +1 格（可連鎖）。
- 踩到陷阱（紅格+尖刺）→ 扣 1 命、摔回山腳（位置 0）；命歸零 → 退出計時。
- 到達 83 格山頂 → 登頂。剩餘未登頂玩家 ≤1 時遊戲結束，登頂者獲勝。
- 重置採投票制（提議 → 全员同意才重置）。

## 5. 已完成的部分

- ✅ 後端 `app.py` 重寫：84 格、`event_seq` + `last_event`（含 dice/from/to/trap_hit/encounters/reached_summit）供前端做動畫與音效；`py_compile` 通過。
- ✅ 前端 `script.js`：
  - 螺旋山路徑數學（`pathPoint`/`trailPoint`，連小數格號都適用）
  - 低多邊形山體（自製 BufferGeometry，±jitter、按高度 VERTEX COLOR 分層：森林→岩壁→雲線→雪頂）
  - 步道 TubeGeometry + 84 個格墊（陷阱紅格+尖刺、起點綠、終點金+旗幟）
  - 190 個 seeded 裝飾（樹/岩，避開步道角域）、9 簇雲、700 粒雪粒子、煙火/塵土粒子系統
  - 玩家錐形棋子（10 色 palette + 錯開站位 + idle 浮動）
  - Tween 系統：逐格跳躍移動動畫、陷阱摔回旋轉動畫
  - 鏡頭：俯瞰全景 ↔ 玩家特寫（自動 fly + 到崗後 autoRotate）
  - HUD：回合横幅、玩家列表、訊息日誌、海拔進度條（垂直漸層軌 + 各玩家標記）、骰子動畫、重置投票、加入弹窗
  - 音效沿用两支 wav
- ✅ Three.js vendor 下載完成、`node --check` 語法通過、git 分支建好、舊資料夾已 `git rm`。
- ✅ `git config --global --add safe.directory D:/Github/A-littie-game` 已設（資料夾拥有者是别個帳號，不设会一直报 dubious ownership）。

## 6. 还没做完 / 接手清单（依建议顺序）

### 6.1 必做（能跑之前）
1. **.commit**：branch 上目前是新檔 untracked + 旧资料夹 staged-deletion，尚未 commit/push。
2. **装 Flask 实际跑一轮**：`pip install flask` 后开两个无痕窗口完整走一局：加入→准备→擲骰→动画→镜头→陷阱→登頂→重置投票。目前**从未在浏览器里跑过**，这是最大的未验证项。
3. **修已知小问题**（写代码时注意到、来不及验的）：
   - `processEvent` 里陷阱尘土爆在 `trailPoint(ev.from)`，但玩家其实是**停在陷阱格再摔下去**——应爆在陷阱格。陷阱格 = `ev.to` 之前的落点；可在后端的 `last_event` 加一个 `trap_position` 字段最干净（`roll_dice` 里 `new_pos in traps` 时的 `new_pos`）。
   - 胜利横幅可能**重复显示**：`processEvent`（`ev.game_over`）和 `applyState`（`wasGameOver`）各发一次，去耦其一。
   - `focusPlayer` 在动画结束后用 `latestState.current_player_id`，若轮询晚一拍可能聚焦错人；建议改成 `focusPlayer(data.current_player_id)` 直接传。
   - `g.roundRect`（标签 canvas）需要 Chrome 99+/Safari 16+；教室旧机的话换成手动画圆角矩形。
4. **更新 README.md**：现在还是旧版说明，照第 1、3、4 节改写。

### 6.2 建议做（计划里提出、被暂时搁置的加分项）
- 海拔環境音分層（蟲鳴→風聲→雪原，可再找 wav）。
- 「簡化 2D 視角」按鈕：Three.js 跑不動時的備援（原 2D 網格可從 `main` 分支撈）。
- 玩家人數上限可設定（現在是來幾個算幾個，`NUM_PLAYERS` 概念已刪）。
- 3D 骰子取代现在的 emoji 翻转动效。
- 登山/checkpoint 横福（每进入新高度的第一次）。
- 登顶排名 podium 结算画面（后端已有 `finish_turn` 可用）。

### 6.3 已知取舍（不用修）
- 轮询 1 秒一次（沿用旧架构）；多人时 `last_event` 会被覆盖，**同一秒两人擲骰**会丢动画事件（实际上回合制不会发生）。
- 陷阱只在开局生成一次，沿用 `app03.py` 行为（`check_players_on_new_traps` 那套旧机制没有搬过来）。
- 影子只有 sun 一盏，装饰物 `castShadow` 只给树/岩/棋子，效能优先。

## 7. 关键同步点（改一边要改另一边）

| 常數 | 後端 `app.py` | 前端 `script.js` |
|---|---|---|
| 總格數 | `PATH_LENGTH = 84` | `PATH_LENGTH = 84` |
| 每圈格數 | —（純前端） | `CELLS_PER_LOOP = 14` |
| 山尺寸 | — | `BASE_RADIUS/TOP_RADIUS/MOUNTAIN_HEIGHT` |
| 分層界線 | — | `zoneOf()` + `style.css` 的 `#elevation-track` 漸層 + 山體 `mountainColor()`，三處要一起改 |
| API 形狀 | `/roll_dice` 回 `last_event` | `processEvent()` 讀同一名稱 |

## 8. 环境备注

- 本机：Windows、Python 3.14.2（无 flask）、Node v24（只用来做语法检查）、gh CLI 已登入 SpencerFang0617、remote `origin = github.com/SpencerFang0617/A-littie-game`。
- 资料夹拥有者不是目前用户 → 已加 safe.directory；若换机接手遇到同样的 Windows 权限问题，参考 git 提示加 safe.directory 即可。
- 旧版完整版在 `main` 分支（`英文報告遊戲/`），随时可对照或回滚。