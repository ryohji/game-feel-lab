status: done
sprint: 094
started_at: 2026-12-31T20:18Z
last_run: 2027-01-01
next: 【S094 済み】83b（二刀の突進のカメラ）合格で 83 も完了。84（smoke の短縮）は短縮幅の条件を PO が外して完了（QA は -14.7s で元の条件に未達）。S095 は 20b1（走り/ダッシュと停止時の滑り）→ QA → PO。20b1 の Dev が開始から 1.5 時間以内に終われば 20b2。詳細は BACKLOG の「S095 の計画」。S094 は約 4.7 時間かかったので件数は時間でも決める。毎 tick 比較の基準は a2a892b。突進・カメラの件は余白と戻りの両方を Dev に測らせてから QA に渡す。測る道具に scripts/twin-dash.mjs（当たりの表）・twin-cam.mjs（余白と戻り。`--stage` `--seed` `--size` `--run` `--q` `--at`）・lightning.mjs chain を追加。雷撃の測定は scripts/lightning.mjs（`shot 出力.png`・`stun`）。URL の武器指定のため maxOptionCycles は 16。敵は swHit ON で倒れるので、倒れて困る測定は __life.mortal=false にする（smoke 以外の古い stage-*.mjs などは未対応）。測定用に scripts/enemy-life.mjs・defeat-fx.mjs・defeat-check.mjs がある。LAYERS は 25。tick-compare に叩きつけだけの台本（jumpy='slam'）、沈み・輪・予兆円の値、回数の表示を追加。smoke は 150〜162s。S094 の所要は Dev 1 件 約 1 時間 40 分〜2 時間、QA 約 50 分。引き続き: enemy-defend.mjs に --part=counter（反撃の避けやすさ）を追加。使った seed に 441〜540 を追加（値選びは 101〜180 だけ）。tick-compare にジャンプの台本と swJump の構成を追加。返し技の回数は __chargeCounter.counterHits（__gfl.counterHits はパリィ）。 守りの測定の seed は 4〜23、101〜180（値選び）、201〜320、401〜540 が使用済み。クローンが浅いと main が分岐して見えるので git fetch --unshallow。node_modules が空なら npm ci。S088 以前のメモは docs/STATE-MEMO.md（必要な時だけ grep）。
blocked: なし（保険として started_at から 4 時間以内の in_progress は後発が何もせず終わる）
owner_request: なし（74・75 は分割済み。順番と 1,000k の決定は CLAUDE.md・decisions.md）
