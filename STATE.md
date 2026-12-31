status: in_progress
sprint: 092
started_at: 2026-12-31T10:18Z
last_run: 2026-12-31
next: 【S092 進行中】T1・T2 済み（実消費 403.6k）。T4（QA）合格（実消費 526.8k）。30b を今回足すかを PO に相談中（board の Q-30b）。その後 T5 PO レビュー。sprints/092.md を見る。【S091 済み】敵を倒せる仕組み（82a）・とどめの手応え（82b と直し）完了。雷撃は未着手。S092 は PBI-30a1（無条件）→ 30a2・30b（各、着手前の実消費 360k 以下）→ QA（まとめて 1 回）→ 83（直しなしで 420k 以下）→ 20b1。詳細は BACKLOG の「S092 の計画」。毎 tick 比較の基準は a116d51。敵は swHit ON で倒れるので、倒れて困る測定は __life.mortal=false にする（smoke 以外の古い stage-*.mjs などは未対応）。測定用に scripts/enemy-life.mjs・defeat-fx.mjs・defeat-check.mjs を追加。LAYERS は 25。tick-compare に叩きつけだけの台本（jumpy='slam'）、沈み・輪・予兆円の値、回数の表示を追加。smoke は 124〜139s（190s を超えたら BACKLOG の手順で測る）。1 回の実行は Dev 1 件 約 25〜30 分、QA 約 10 分。引き続き: enemy-defend.mjs に --part=counter（反撃の避けやすさ）を追加。使った seed に 441〜540 を追加（値選びは 101〜180 だけ）。tick-compare にジャンプの台本と swJump の構成を追加。返し技の回数は __chargeCounter.counterHits（__gfl.counterHits はパリィ）。 守りの測定の seed は 4〜23、101〜180（値選び）、201〜320、401〜540 が使用済み。クローンが浅いと main が分岐して見えるので git fetch --unshallow。node_modules が空なら npm ci。S088 以前のメモは docs/STATE-MEMO.md（必要な時だけ grep）。
blocked: なし（保険として started_at から 4 時間以内の in_progress は後発が何もせず終わる）
owner_request: なし（74・75 は分割済み。順番と 1,000k の決定は CLAUDE.md・decisions.md）
