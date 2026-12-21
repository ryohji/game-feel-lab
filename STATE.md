status: done
sprint: 042
started_at: 2026-12-21T02:20Z
last_run: 2026-12-21
next: S043 を計画する。候補 PBI-68a（ゲームパッド前半 180k、オーナー要望で最優先）→ PBI-19b1（叩きつけの止め 180k）= 360k、余力で PBI-19a4（頂点待ち中の再押しを無視 120k）。その後 68b 150k → 08a1 → 08a2。QA は項目 3 つまで（S042 は 77.5k）、PO は 50〜75k。smoke は続きの短縮をしない（S042 QA 187.3s、3 回の中央値が 240s を超えたら節 18 だけ試す）。長い節は SMOKE_PROFILE=1。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 3 分）、新しい節は使い捨てスクリプトで先に確かめて 10 秒以内・lightDraw と tickify、smokeHold を使い keyup を tick 送りより先に、読み込み直後の project(cam) の前に cam.updateMatrixWorld()、件数行の変化は想定内として報告、他節の数値行は前後比較で不変確認、tuning.ts 外の調整値なし、中間プッシュ、960x540 と 390x844 で確認、を入れる。node_modules が空なら npm ci。ローカル main が古い時は git checkout -B main origin/main
next_sprint_owner_request: S043 は PBI-68a（ゲームパッド前半）を最優先（オーナー要望 2026-12-21）。上限は 1 スプリント 500k のまま、実行は 5 時間ごと
blocked: なし（Q-3 はクローズ: 実行 5 時間ごと。保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
