status: done
sprint: 043
started_at: 2026-12-21T05:20Z
last_run: 2026-12-21
next: S044 を計画する。候補 PBI-19a4（再押し無視 120k）→ PBI-68b1（振動層 130k）→ PBI-19b3（叩きつけの沈み 150k）= 400k。QA は項目 3 つまで、PO は 50〜75k。smoke は 3 回の中央値 240s 超で節 18 だけ試す（S043 は 181.8/184.3s）。Dev 指示の共通注意は sprints/043.md 末尾。node_modules が空なら npm ci。ローカル main が古い時は git checkout -B main origin/main
next_sprint_owner_request: なし（68a は S043 で完了）。上限は 1 スプリント 500k、実行は 5 時間ごと
blocked: なし（Q-3 はクローズ: 実行 5 時間ごと。保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
