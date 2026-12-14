# 神魔之城

設計規格見 docs/DESIGN.md，一次只做一個里程碑。

- 指令：`npm run dev`（開發）、`npm test`（Vitest）、`npm run build`（型別檢查 + 打包）
- `src/sim/` 不可 import 任何 DOM 或 Canvas；所有隨機數走 `sim/rng.ts`（有測試把關）
- 建築類型、房間、職業、名字等內容放在 `src/data/*.json`
- 完成一個勾選項後，在 docs/DESIGN.md 把它打勾

## 程式地圖

- `sim/tick.ts`：`step(world)` 推進遊戲內 1 分鐘；每位居民依序跑 needs → move → decide
- `sim/actions.ts`：行動定義（急迫度、個性權重、地點選項、結束條件）；`systems/decide.ts` 是 Utility AI 打分與路線規劃
- `sim/world.ts`：`World` 必須維持可 JSON 序列化；快取（尋路、房間索引）放在 WeakMap，不放進 World
- `render/`：只讀 World 畫圖；`ui/`：DOM 面板；`main.ts`：遊戲迴圈與輸入
- 開發模式下瀏覽器 console 有 `city`（`city.world`、`city.skip(分鐘)`、`city.follow(id)`），方便快轉測試
