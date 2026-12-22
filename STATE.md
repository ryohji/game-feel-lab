status: done
sprint: 051
started_at: 2026-12-23T05:18Z
last_run: 2026-12-23
next: S052 を計画する。候補 PBI-70（ジャンプ列を 2 列に 110k）→ PBI-09a1（入力の録画 130k）→ PBI-09a2（決定的な再生 130k、09a1 に依存）= 370k。余力の追加は Dev 計後の残り枠が QA+PO 140k を残せるときだけ。PBI-65e は smoke 同時刻 2 回の中央値 240s 超のときだけ。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 全体 smoke エラー 0 を報告必須。node_modules が空なら npm ci
next_sprint_owner_request: なし。上限は 1 スプリント 500k、実行は 5 時間ごと
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
