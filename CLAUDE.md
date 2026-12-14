# 神魔之城

設計規格見 docs/DESIGN.md，一次只做一個里程碑。

- 指令：`npm run dev`（開發）、`npm test`（Vitest）、`npm run build`（型別檢查 + 打包）
- `src/sim/` 不可 import 任何 DOM 或 Canvas；所有隨機數走 `sim/rng.ts`
- 建築類型等內容放在 `src/data/*.json`
- 完成一個勾選項後，在 docs/DESIGN.md 把它打勾
