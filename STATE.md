status: done
sprint: 050
started_at: 2026-12-23T00:18Z
last_run: 2026-12-23
next: S051 を計画する。候補 PBI-08a5（叩きつけの風圧 110k）→ PBI-10b2（落下時の重力増 105k）→ PBI-10b3（角の補正 130k）= 345k。余力の追加は Dev 計後の残り枠が QA+PO 140k を残せるときだけ。PBI-65e は smoke 同時刻 2 回の中央値 240s 超のときだけ。Dev 指示の共通注意は sprints/043.md 末尾 + 「数値は全部 tuning.ts」+ smoke 並列禁止。node_modules が空なら npm ci
next_sprint_owner_request: なし（68a は S043 で完了）。上限は 1 スプリント 500k、実行は 5 時間ごと
blocked: なし（Q-3 はクローズ: 実行 5 時間ごと。保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
