status: done
sprint: 056
started_at: 2026-12-23T20:18Z
last_run: 2026-12-24
next: S057 を計画する。候補 PBI-69c（敵の連撃 165k）→ 69c の Dev が 130k 以下なら PBI-69d（敵同士の戦闘 196k）。見積もりは S056 で実績倍率に合わせ済み。モデル切り替え後の計測 3/3 回目（終わったら PO が ESTIMATES.md を付け直し、CLAUDE.md の計測の節を消す）。500k 枠は PO 込み（S056 は 522.6k で超過、PO・QA の読む範囲を絞る）。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 層を足したら smoke のパネル列の期待リストも更新 + 敵の層は「敵・プロップ」列 + エラー 0 と秒数を報告必須。node_modules が空なら npm ci
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
