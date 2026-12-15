status: in_progress
sprint: 038
started_at: 2026-12-15T07:52Z
last_run: 2026-12-15
next: T4 PO レビュー（sprints/038.md）から（T1〜T3 完了）。前スプリントの引き継ぎ: QA は 105〜115k で見込む。smoke が 1 回でも 180s を超えたら同じコードで計 3 回計り、中央値が 180s 超の時だけ PBI-65 を先頭へ。武器固有グループは 12 件で一杯（足すと 960x540 の検査に落ちる）。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 3 分）、新しい節は使い捨てスクリプトで先に確かめて最終コードで全体を通す、所要時間も報告、node_modules が空なら npm ci、smokeHold を使い keyup を tick 送りより先に、直す箇所の上限数、件数行の変化は想定内として報告、他節の数値行は前後比較で不変確認、tuning.ts 外の調整値なし、中間プッシュ、960x540 で確認、を入れる。ローカル main が古い時は git checkout -B main origin/main（浅い clone で履歴が分かれて見えるだけ）
blocked: なし（Q-3 の返事待ち。(b) 運用: started_at から 2 時間以内の in_progress は後発が何もせず終わる）
