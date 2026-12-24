status: in_progress
sprint: 061
started_at: 2026-12-24T20:18Z
last_run: 2026-12-25
next: S061 T2（73b2）から（T1 は 140.7k で完了、sprints/061.md を見る）。計画: PBI-73b1（大スイッチを足す 180k）→ PBI-73b2（細かい切替を消す 160k。73b1 の Dev が 170k 以下なら着手）= 340k。その次は 73f（点滅・数字の重なり・衝撃波、180k）。既定は全部 ON（例外は tuning.ts の LAYER_DEFAULT.except の 2 層）、smoke は goto が base=off を自動で足す（今の既定で開くのは p.gotoNow）。base=off の基準は 9153bf2。smoke は約 4 分（S060 は 221〜233s）。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 層を足したら smoke のパネル列の期待リストも更新 + 敵の層は「敵・プロップ」列 + エラー 0 と秒数を報告必須。node_modules が空なら npm ci。クローンが浅いと main が分岐して見える（git fetch --unshallow で直る）
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
owner_request: オーナー指示（2026-12-24 夜）のうち PBI-73 は分割済み（73a は完了）。PBI-74（ローポリモデル）・75（地形・ステージ）は未分割なので、上位に来たら PO が分割する。PBI-69 の残りより先。両方の分割が終わったらこの行を消す
