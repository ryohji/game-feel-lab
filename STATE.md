status: in_progress
sprint: 091
started_at: 2026-12-31T05:18Z
last_run: 2026-12-31
next: 【S091 進行中】T4（82b の直し、基準 1fa83d3。30a・30b は見送り）から。タスクは sprints/091.md。ハンマーの返し技の直し（81）・叩きつけの細かい層 5 つを swJump へ（73e1b2a・73e1b2b）完了。S091 は PBI-82a → 82b（着手時の実消費 600k 以下）→ QA → 30a（580k 以下）→ 30b（620k 以下）→ QA。詳細は BACKLOG の「S091 の計画」。毎 tick 比較の基準は 3f57f47。LAYERS は 25。tick-compare に叩きつけだけの台本（jumpy='slam'）、沈み・輪・予兆円の値、回数の表示を追加。smoke は 151〜163s（190s を超えたら BACKLOG の手順で測る）。1 回の実行は Dev 1 件 約 25〜30 分、QA 約 10 分。引き続き: enemy-defend.mjs に --part=counter（反撃の避けやすさ）を追加。使った seed に 441〜540 を追加（値選びは 101〜180 だけ）。tick-compare にジャンプの台本と swJump の構成を追加。返し技の回数は __chargeCounter.counterHits（__gfl.counterHits はパリィ）。 守りの測定の seed は 4〜23、101〜180（値選び）、201〜320、401〜540 が使用済み。クローンが浅いと main が分岐して見えるので git fetch --unshallow。node_modules が空なら npm ci。S088 以前のメモは docs/STATE-MEMO.md（必要な時だけ grep）。
blocked: なし（保険として started_at から 4 時間以内の in_progress は後発が何もせず終わる）
owner_request: なし（74・75 は分割済み。順番と 1,000k の決定は CLAUDE.md・decisions.md）
