status: done
sprint: 035
started_at: 2026-12-15T04:52Z
last_run: 2026-12-15
next: Sprint 036 を計画。候補: PBI-28a1（180k・爆発の範囲攻撃）→ PBI-28a2（150k・爆風の遅れ）= 330k。28a1 が見積もりを超えたら 28a2 を PBI-64（100k・パネルの重なり）に替える。3 件目は入れない。QA は 105〜115k で見込む。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 2 分 20 秒）、node_modules が空なら npm ci、新しい smoke 節は最初から smokeHold を使い keyup を tick 送りより先に、直す箇所の上限数、件数行の変化は想定内として報告、他節の数値行は前後比較で不変確認、tuning.ts 外の調整値なし、中間プッシュ、パネルのグループは増やさず既存グループへ入れて 960x540 で確認、を入れる
blocked: なし（Q-3 の返事待ち。(b) 運用: started_at から 2 時間以内の in_progress は後発が何もせず終わる）
