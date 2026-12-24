status: in_progress
sprint: 059
started_at: 2026-12-24T10:18Z
last_run: 2026-12-24
next: T4（PO レビュー + PBI-73 の分割）から（T1 ed1b3f2・T2 4c8e345 は実装済み。Q-69g の猶予の条件が未達で PO 判断待ち）。計画は sprints/059.md。内訳 PBI-69g（タイミングずれ補正 190k）→ PBI-69h（敵の調整 180k）= 370k（Dev+QA の枠 400k、PO は別に 70〜90k）。合否は seed 4〜23 の合計で判定（`node scripts/battle-table.mjs`・`scripts/target-compare.mjs`、先に npm run build）。QA は f4044a1 と HEAD の smoke を同時刻に各 1 回測り、差が 15s を超えたら起票。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 層を足したら smoke のパネル列の期待リストも更新 + 敵の層は「敵・プロップ」列 + エラー 0 と秒数を報告必須。node_modules が空なら npm ci。クローンが浅いと main が分岐して見える（git fetch --unshallow で直る）
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
owner_request: S059 の次から、BACKLOG 冒頭の「オーナーからの指示（2026-12-24 夜）」を PO が分割し、PBI-73（スイッチ統廃合）→74（ローポリモデル）→75（地形・ステージ）を PBI-69 の残りより先に進める。この行は PO が分割を終えたら消す
