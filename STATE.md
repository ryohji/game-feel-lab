status: in_progress
sprint: 093
started_at: 2026-12-31T15:18Z
last_run: 2027-01-01
next: 【S093 進行中】T1（PBI-30b、78d6673）済み。T2（PBI-83、8485b25）済み。T3（QA）済み: 30b 合格、83 はカメラの余白で不合格。T3b（83 の直し、a724ffc）済み → T3c（再 QA）→ PO（smoke 短縮 PBI の起票込み）。タスクは sprints/093.md。【S092 済み】10 番目の武器「雷撃」の本体（30a1）と硬直（30a2）完了。連鎖（30b）は未着手。S093 は PBI-30b → 83（どちらも無条件）→ QA（2 件まとめて 1 回）→ 直しなしで合格し実消費 590k 以下なら相談なしで 20b1。詳細は BACKLOG の「S093 の計画」。毎 tick 比較の基準は 84de929。雷撃の測定は scripts/lightning.mjs（`shot 出力.png`・`stun`）。30b は LightningStrike.onLand と enemyStun.hit(enemy, 溜めの割合) から足す。URL の武器指定のため maxOptionCycles は 16。敵は swHit ON で倒れるので、倒れて困る測定は __life.mortal=false にする（smoke 以外の古い stage-*.mjs などは未対応）。測定用に scripts/enemy-life.mjs・defeat-fx.mjs・defeat-check.mjs がある。LAYERS は 25。tick-compare に叩きつけだけの台本（jumpy='slam'）、沈み・輪・予兆円の値、回数の表示を追加。smoke は 164〜180s（190s を超えたら BACKLOG の手順で測る）。1 回の実行は Dev 1 件 約 25〜30 分、QA 約 10 分。引き続き: enemy-defend.mjs に --part=counter（反撃の避けやすさ）を追加。使った seed に 441〜540 を追加（値選びは 101〜180 だけ）。tick-compare にジャンプの台本と swJump の構成を追加。返し技の回数は __chargeCounter.counterHits（__gfl.counterHits はパリィ）。 守りの測定の seed は 4〜23、101〜180（値選び）、201〜320、401〜540 が使用済み。クローンが浅いと main が分岐して見えるので git fetch --unshallow。node_modules が空なら npm ci。S088 以前のメモは docs/STATE-MEMO.md（必要な時だけ grep）。
blocked: なし（保険として started_at から 4 時間以内の in_progress は後発が何もせず終わる）
owner_request: なし（74・75 は分割済み。順番と 1,000k の決定は CLAUDE.md・decisions.md）
