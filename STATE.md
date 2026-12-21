status: in_progress
sprint: 042
started_at: 2026-12-15T12:52Z
last_run: 2026-12-15
next: S042 の T3（QA）から（T1 b226819 133.2k、T2 4588bae 139.3k で済み）。計画: PBI-19a3（185k・同時押しの猶予と段差 0.9m）→ PBI-19a2（200k・急降下の当たり）= 385k。3 件目は入れない。S041 の 19a1 は見積の 1.46 倍だったので、19a3 の Dev が 150k を超えたら 19a2 は次へ送る。QA は項目を 3 つまでに絞り（1 件でも 110k かかった）、PO は 50k を目安に。続きは PBI-19b1、08a は次の PO レビューで分割。smoke は続きの短縮をしない（3 回の中央値が 240s を超えたら節 18 だけ試す。S041 は 19a1 込み 175.9s・176.7s、各 1 回）。長い節を調べる時は SMOKE_PROFILE=1。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 3 分半）、新しい節は使い捨てスクリプトで先に確かめて 10 秒以内・lightDraw と tickify を使う、smokeHold を使い keyup を tick 送りより先に、読み込み直後の project(cam) の前に cam.updateMatrixWorld()、件数行の変化は想定内として報告、他節の数値行は前後比較で不変確認、tuning.ts 外の調整値なし、中間プッシュ、960x540 と 390x844 で確認、を入れる。node_modules が空なら npm ci。ローカル main が古い時は git checkout -B main origin/main（浅い clone で履歴が分かれて見えるだけ）
next_sprint_owner_request: S043 は PBI-68a（ゲームパッド前半）を最優先で入れる（オーナー要望 2026-12-21）。上限は 1 スプリント 500k のまま、実行は 5 時間ごと
blocked: なし（Q-3 の返事待ち。(b) 運用: started_at から 2 時間以内の in_progress は後発が何もせず終わる）
