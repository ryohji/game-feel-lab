status: done
sprint: 034
started_at: 2026-12-15T03:53Z
last_run: 2026-12-15
next: Sprint 035 を計画。候補: PBI-27b（165k・レーザーの当たりの手応え+武器切替で照射を即停止）→ PBI-27c（160k・照射の見た目）= 325k。3 件目は入れない。S034 は PO 込み 492.8k で枠内だが見積もりの 1.64 倍だったので、Dev 2 件の実績が 310k を超えたら追加しない。QA は 110k 前後で見込む。Dev 指示には smoke の実行制限（timeout 600000・フォアグラウンド・最大 2 回・連結しない・並列/常駐なし、1 回約 2 分）、node_modules が空なら npm ci、新しい smoke 節は最初から smokeHold を使い keyup を tick 送りより先に、直す箇所の上限数、件数行の変化は想定内として報告、他節の数値行は前後比較で不変確認（既知の揺れなし。食い違いが出たら smokeHold なしの goto 16 箇所を疑う）、tuning.ts 外の数値なし、中間プッシュを入れる
blocked: なし（Q-3 の返事待ち。(b) 運用: started_at から 2 時間以内の in_progress は後発が何もせず終わる）
