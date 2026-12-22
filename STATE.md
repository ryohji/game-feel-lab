status: done
sprint: 048
started_at: 2026-12-22T14:18Z
last_run: 2026-12-22
next: S049 を計画する。候補 PBI-68b3（LB/RB ページ送り+Back 案内 100k）→ PBI-08b4（propBreak 単独 ON・段差の止まり位置 100k）→ PBI-08a3（ランタンの高さ 100k）= 300k、Dev 計 240k 以下かつ smoke が同時刻基準 +15s 超か 210s 超なら PBI-65d（100k）。QA は項目 3 つまで、PO は 60〜80k。Dev 指示の共通注意は sprints/043.md 末尾 + 「破片・見た目の係数も tuning.ts へ」。SMOKE_ONLY=N で節単独実行可。node_modules が空なら npm ci
next_sprint_owner_request: なし（68a は S043 で完了）。上限は 1 スプリント 500k、実行は 5 時間ごと
blocked: なし（Q-3 はクローズ: 実行 5 時間ごと。保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
