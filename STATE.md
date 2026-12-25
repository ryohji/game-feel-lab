status: in_progress
sprint: 066
started_at: 2026-12-25T20:18Z
last_run: 2026-12-26
next: S066 T3（QA。73c3c・d1・d2 を 30c234e と比べる）から。Dev は 3 件完了（3e128d8・a0dcf53・052ffd5）。計画は sprints/066.md。計画: PBI-73c3c（200k）→ PBI-73c3d1（190k。73c3c の Dev が 150k 以下なら着手）= 390k。計画前に board の Q-11（残りの 73 を 74・75 の後に回すか）の返事を見る。SMOKE_ONLY で節 21・22 だけを流すと終わらない（16・17・18 と一緒なら通る）。画面の調整値は 73c1 で消した。値の書き込みは writeTuning 1 か所、smoke は window.__tuning を使わない（73c2。URL の調整値はまだ使う）。73f の前後比較は scripts/look-compare.mjs。切替は「層 ▼」の中の大スイッチ 9 個 + 敵 AI（区分は tuning.ts の BIG_SWITCHES / LAYER_SWITCH）、smoke での層・部品の操作は補助関数 fine、列は openPanel。既定は全部 ON（例外は tuning.ts の LAYER_DEFAULT.except の enemyBattle だけ）、smoke は goto が base=off を自動で足す（今の既定で開くのは p.gotoNow）。base=off の基準は 9153bf2。smoke は約 3.5〜5 分（S063 は 282〜297s、S064 は 194〜199s、S065 は 211〜216s）。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 層を足したら smoke のパネル列の期待リストも更新 + 敵の層は「敵・プロップ」列 + エラー 0 と秒数を報告必須。node_modules が空なら npm ci。クローンが浅いと main が分岐して見える（git fetch --unshallow で直る）
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
owner_request: オーナー指示（2026-12-24 夜）のうち PBI-73 は分割済み（73a・73b1・73b2・73c1・73c2・73f は完了）。PBI-74（ローポリモデル）・75（地形・ステージ）は未分割なので、上位に来たら PO が分割する。PBI-69 の残りより先。両方の分割が終わったらこの行を消す
