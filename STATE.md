status: in_progress
sprint: 060
started_at: 2026-12-24T15:18Z
last_run: 2026-12-24
next: T1 済み、73b は S061 へ見送り。T3 QA（73a のみ）→ T4 PO から再開。以下は計画時のメモ: T1（73a）から。計画は sprints/060.md。PBI-73a（全部 ON を既定に 190k）→ PBI-73b（パネルを大スイッチだけに 190k）= 380k（Dev+QA の枠 400k、PO は別に 70〜90k）。73a の層一致の基準は 9153bf2（`base=off`）。smoke は約 4〜5 分（S059 は 237〜288s。f4044a1 も同じ時に測ると 270.4s なので環境差）。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 層を足したら smoke のパネル列の期待リストも更新 + 敵の層は「敵・プロップ」列 + エラー 0 と秒数を報告必須。node_modules が空なら npm ci。クローンが浅いと main が分岐して見える（git fetch --unshallow で直る）
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
owner_request: オーナー指示（2026-12-24 夜）のうち PBI-73 は 73a〜73e に分割済み。PBI-74（ローポリモデル）・75（地形・ステージ）は未分割なので、上位に来たら PO が分割する。PBI-69 の残りより先。両方の分割が終わったらこの行を消す
