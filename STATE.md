status: done
sprint: 040
started_at: 2026-12-15T09:53Z
last_run: 2026-12-15
next: Sprint 041 を計画。候補: PBI-19a1（195k・急降下とジャンプ列の新設）→ PBI-19a2（195k・当たりと段差 0.9m）= 390k。3 件目は入れない。S040 は PO 込み 536k で 500k 枠を超えたので、19a1 の Dev が 150k を超えたら 19a2 は次へ送る。QA は 2 件なら 110k・1 件なら 70k、PO は 50k を目安に項目を絞る。続きは PBI-19b1 → 19b2、3 番目の PBI-08a は PO が分割と付け直し。smoke は続きの短縮をしない（3 回の中央値が 240s を超えたら節 18 だけ試す。S040 の QA では 10a3 込み 176.6s、1 回のみ）。長い節を調べる時は SMOKE_PROFILE=1。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 3 分半）、新しい節は使い捨てスクリプトで先に確かめて 10 秒以内・lightDraw と tickify を使う、smokeHold を使い keyup を tick 送りより先に、読み込み直後の project(cam) の前に cam.updateMatrixWorld()、件数行の変化は想定内として報告、他節の数値行は前後比較で不変確認、tuning.ts 外の調整値なし、中間プッシュ、960x540 と 390x844 で確認、を入れる。node_modules が空なら npm ci。ローカル main が古い時は git checkout -B main origin/main（浅い clone で履歴が分かれて見えるだけ）
blocked: なし（Q-3 の返事待ち。(b) 運用: started_at から 2 時間以内の in_progress は後発が何もせず終わる）
