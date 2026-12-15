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
- `sim/spells.ts` + `data/spells.json`：法術定義；`sim/commands.ts` 的 `castSpell` 是玩家唯一能改變世界的入口（扣點、冷卻、效果、事件），`castBlocker` 回傳不能施法的原因
- `sim/systems/power.ts`：力量回補（神看希望、魔看焦慮/慾望，超過 50 才有貢獻）；`Modifier` 放在居民身上、到期自動移除
- `sim/systems/social.ts`：同房間的人會聊天或吵架，改變好感；好感跨過門檻就變朋友／仇人，好朋友會告白成戀人，戀人吵翻就分手。關係標籤存在 `Resident.ties`（對稱），短暫互動（💬❤️💢）存在 `Resident.moment`
- `sim/events.ts`：`logEvent`／`tell` 記錄事件；戲劇分數 1–3 丟掉、4–6 進人生紀錄、7+ 進城市大事記並吸引導演鏡頭。事件文字樣板放 `data/stories.json`
- `ui/director.ts`：導演模式的選鏡邏輯（不碰 DOM，有測試）；`ui/chronicle.ts`：大事記面板
- `render/fx.ts`：施法的視覺回饋（爆光、飄字、全城波紋、光環），不進 World
- `render/`：只讀 World 畫圖；`ui/`：DOM 面板；`main.ts`：遊戲迴圈與輸入
- 開發模式下瀏覽器 console 有 `city`（`city.world`、`city.skip(分鐘)`、`city.follow(id)`、`city.cast(法術id, [居民id])`、`city.startSpell(id)` + `city.addTarget(id)` 模擬點選、`city.director`、`city.goToEvent(e)`），方便快轉測試
