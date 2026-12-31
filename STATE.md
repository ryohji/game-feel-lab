status: in_progress
sprint: 094
started_at: 2026-12-31T20:18Z
last_run: 2027-01-01
next: 【S094 進行中】T1（PBI-84）から。sprints/094.md を見る。／前回: 【S093 済み】雷撃の連鎖（30b）完了。二刀の突進（83）は当たるようになったが、突進後のカメラの戻り（草原 0.89m・条件 0.75m）で未完了、コードは残して 83b へ。S094 は PBI-84（smoke の短縮）→ 83b（どちらも無条件）→ QA（2 件まとめて 1 回）→ 直しなしで合格し実消費 590k 以下なら相談なしで 20b1。詳細は BACKLOG の「S094 の計画」。突進・カメラの件は余白と戻りの両方を Dev に測らせてから QA に渡す。測る道具に scripts/twin-dash.mjs（当たりの表）・twin-cam.mjs（余白と戻り。`--stage` `--seed` `--size` `--run` `--q` `--at`）・lightning.mjs chain を追加。毎 tick 比較の基準は a724ffc。雷撃の測定は scripts/lightning.mjs（`shot 出力.png`・`stun`）。URL の武器指定のため maxOptionCycles は 16。敵は swHit ON で倒れるので、倒れて困る測定は __life.mortal=false にする（smoke 以外の古い stage-*.mjs などは未対応）。測定用に scripts/enemy-life.mjs・defeat-fx.mjs・defeat-check.mjs がある。LAYERS は 25。tick-compare に叩きつけだけの台本（jumpy='slam'）、沈み・輪・予兆円の値、回数の表示を追加。smoke は 185〜204s（PBI-84 で短縮する）。1 回の実行は Dev 1 件 約 25〜30 分、QA 約 10 分。引き続き: enemy-defend.mjs に --part=counter（反撃の避けやすさ）を追加。使った seed に 441〜540 を追加（値選びは 101〜180 だけ）。tick-compare にジャンプの台本と swJump の構成を追加。返し技の回数は __chargeCounter.counterHits（__gfl.counterHits はパリィ）。 守りの測定の seed は 4〜23、101〜180（値選び）、201〜320、401〜540 が使用済み。クローンが浅いと main が分岐して見えるので git fetch --unshallow。node_modules が空なら npm ci。S088 以前のメモは docs/STATE-MEMO.md（必要な時だけ grep）。
blocked: なし（保険として started_at から 4 時間以内の in_progress は後発が何もせず終わる）
owner_request: なし（74・75 は分割済み。順番と 1,000k の決定は CLAUDE.md・decisions.md）
