status: in_progress
sprint: 069
started_at: 2026-12-26T10:18Z
last_run: 2026-12-26
next: S069 進行中。sprints/069.md の未完了の最初のタスクから。（計画時のメモ）候補 PBI-73d2a1（165k）→ PBI-73d2a2（165k。73d2a1 の Dev が 140k 以下なら着手）。2 件の Dev 合計が 190k 以下なら PBI-73d2b2 も足す。毎 tick 比較の基準は eb87161（scripts/tick-compare.mjs の引数 switch = 全 ON と swWeapon OFF だけ比べる。base=off は対象外）。武器・鞭・魔法・弓の 21 層は層 swWeapon 1 つになった。計画前に board の Q-11（残りの 73 を 74・75 の後に回すか）の返事を見る。調整値の表 TUNING_SLIDERS・URL の調整値・window.__tuning は全廃（73c 完了）、武器の切替で変わるのは WeaponFeel の 5 値だけ（writeFeel）。SMOKE_ONLY で節 21・22 だけを流すと終わらない（16・17・18 と一緒なら通る）。画面の調整値は 73c1 で消した。73f の前後比較は scripts/look-compare.mjs。切替は「層 ▼」の中の大スイッチ 9 個 + 敵 AI（区分は tuning.ts の BIG_SWITCHES / LAYER_SWITCH）、smoke での層・部品の操作は補助関数 fine、列は openPanel。既定は全部 ON（例外は tuning.ts の LAYER_DEFAULT.except の enemyBattle だけ）、smoke は goto が base=off を自動で足す（今の既定で開くのは p.gotoNow）。base=off の基準は 9153bf2。smoke は約 3.5〜5 分（S063 は 282〜297s、S064 は 194〜199s、S065 は 211〜216s）。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 層を足したら smoke のパネル列の期待リストも更新 + 敵の層は「敵・プロップ」列 + エラー 0 と秒数を報告必須。node_modules が空なら npm ci。クローンが浅いと main が分岐して見える（git fetch --unshallow で直る）
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
owner_request: オーナー指示（2026-12-24 夜）のうち PBI-73 は分割済み（73a・73b1・73b2・73c 系・73f は完了）。PBI-74（ローポリモデル）・75（地形・ステージ）は未分割なので、上位に来たら PO が分割する。PBI-69 の残りより先。両方の分割が終わったらこの行を消す
