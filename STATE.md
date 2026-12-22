status: done
sprint: 049
started_at: 2026-12-22T10:18Z
last_run: 2026-12-22
next: S050 を計画する。候補 PBI-08b5（単独 ON 木箱の静的な当たり 120k）→ PBI-08a4（実ジャンプ・叩きつけでランタン計測 110k）→ PBI-10b1（頂点の滞空 130k）= 360k、Dev 計が見込みを下回り smoke が同時刻基準 +15s 超か 210s 超なら PBI-65d（100k）。QA は項目 3 つまで、PO は 60〜80k。Dev 指示の共通注意は sprints/043.md 末尾 + 「数値は全部 tuning.ts」。SMOKE_ONLY=N で節単独実行可。node_modules が空なら npm ci
next_sprint_owner_request: なし（68a は S043 で完了）。上限は 1 スプリント 500k、実行は 5 時間ごと
blocked: なし（Q-3 はクローズ: 実行 5 時間ごと。保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
