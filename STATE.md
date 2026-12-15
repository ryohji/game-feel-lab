status: done
sprint: 031
started_at: 2026-12-15T00:52Z
last_run: 2026-12-15
next: Sprint 032 を計画。候補: PBI-61（90k・smoke の 18b 着弾待ち keyup 競合・startsIn・damageNumbers 揺らぎ）・PBI-18c（100k・魔法連射の狙い）・PBI-18d（80k・魔法 FX のスライダー）・PBI-26a（130k・弓の仕組み）= 400k。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 2 分）、新しい smoke 節は keyup を tick 回しより先に送る、見た目の後修正後も smoke を通す、tick 送り中は層 OFF 後 1 tick 進めて読む、ヒット数・HUD の一致、tuning.ts 外の数値なし、中間プッシュを入れる
blocked: なし（Q-3 の返事待ち。(b) 運用: started_at から 2 時間以内の in_progress は後発が何もせず終わる）
