status: done
sprint: 033
started_at: 2026-12-15T02:52Z
last_run: 2026-12-15
next: Sprint 034 を計画。候補: PBI-27a（160k・レーザー仕組み）・PBI-63（100k・smoke に残る実時間待ち）= 260k、Dev 実績 290k 以下なら余力で PBI-27b（130k）。S033 は PO 込み 540.6k で 500k 枠を超えたため、途中の着手判定を続け、QA 指示は受け入れ条件+前版比較 1 本に絞る（80k 目安）。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 2.5 分）、node_modules が空なら npm ci、新しい smoke 節は keyup を tick 送りより先に、件数行の変化は想定内として報告、他節の数値行は前後比較で不変確認（view portrait url の dist 7.87/7.88 だけは既知の揺れ、PBI-63）、tuning.ts 外の数値なし、中間プッシュを入れる
blocked: なし（Q-3 の返事待ち。(b) 運用: started_at から 2 時間以内の in_progress は後発が何もせず終わる）
