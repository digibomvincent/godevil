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
- `sim/time.ts`：曆法（一週 7 天、一季 7 天、一年 28 天，第 1 天是週一）、`solarHour` 把各季日出日落換算成 6:00／18:00 給畫面用；`jobs.json` 的 `days: "weekdays"` 表示週末放假
- `sim/systems/life.ts`：每天午夜的人生大事——新年長一歲（6 歲上學、22 歲畢業、65 歲退休）、生病與死亡、戀人結婚、夫妻生子、失業者找工作、悲慘的人搬走、城市吸引新居民（上限 `MAX_POPULATION`）；`sim/homes.ts` 處理住處（空屋、搬家、`removeResident` 清掉一個人的所有關聯）
- `sim/systems/incidents.ts` + `data/incidents.json`：每遊戲小時擲骰的隨機事件（火災、停電、颱風、股市）；進行中的事件存在 `World.incidents`，`isClosed` 決定哪些建築暫停開放；畫面效果在 `render/hazards.ts`
- `sim/save.ts`：存檔格式（`SAVE_VERSION`）與 `migrate` 補齊舊存檔缺的欄位，World 欄位有增減時要一起改；`ui/saveMenu.ts` 是 💾 選單（localStorage 三格 + 自動存檔 + 匯出匯入）
- `meta/achievements.ts` + `data/achievements.json`：玩家自己的進度（不在 World 裡）——成就判定（`AchievementTracker`：施法、事件、全城情緒維持）、信仰／魂、等級；`ui/profileStore.ts` 存 localStorage，`ui/achievementsPanel.ts` 是成就面板（H）。等級同步到 `world.player.rank` 給 `castBlocker` 擋高級法術；`world.player.touched` 記錄誰被施過法（「你的影響」）
- `render/avatar.ts`：神魔造型（依等級變化），用在頂欄、成就面板與顯靈（`World.apparitions`，畫在 `render/hazards.ts` 的 `drawApparition`）
- `ui/director.ts`：導演模式的選鏡邏輯（不碰 DOM，有測試）；`ui/chronicle.ts`：大事記面板
- `render/fx.ts`：施法的視覺回饋（爆光、飄字、全城波紋、光環），不進 World
- `render3d/`：3D 主畫面（Three.js，動態載入；按 T 切到平面，選擇存在 localStorage `godevil.view`）。`cityView3d.ts` 建城市場景、`OrbitCamera`（和 2D `Camera` 同樣的 x/y/panBy/zoomAt/fit 介面）、放下牆壁（`open`/`close`/`floorBy`），每幀 `render` 畫 3D 後在 2D canvas 疊圖示與法術效果並回傳點選用的 `ResidentMark`；`interior.ts` 房間家具與座位/床位；`people.ts` 方塊人（模型載入前的替身）與姿勢清單；`models.ts` 居民模型（`public/models/people/`，Quaternius CC0；所有模型共用骨架，動畫集中在 `animations.glb`；依職業選模型、依材質名重新上色；`tools/compress-people.mjs` 重新壓縮來源模型）；`expression.ts` 決定表情（不碰 three，有測試）、`faces.ts` 畫臉部貼片（貼在頭骨上，以模型原本的眼睛定位）；`textures.ts` 程式畫的材質；`street.ts` 路燈與車流；`weather.ts` 雨雪粒子；`apparition.ts` 顯靈光柱。`ui/floorBar.ts` 是換樓層的小面板
- `render/`：只讀 World 畫圖；`ui/`：DOM 面板；`main.ts`：遊戲迴圈與輸入
- 開發模式下瀏覽器 console 有 `city`（`city.world`、`city.skip(分鐘)`、`city.follow(id)`、`city.cast(法術id, [居民id])`、`city.startSpell(id)` + `city.addTarget(id)` 模擬點選、`city.director`、`city.goToEvent(e)`、`city.incident('fire'|'blackout'|'typhoon'|'market', [建築id])`、`city.load(world)`）；成就進度在 localStorage 的 `godevil.profile`，改它再重新整理可以快速測高等級，方便快轉測試
