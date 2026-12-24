status: done
sprint: 057
started_at: 2026-12-24T00:18Z
last_run: 2026-12-24
next: S058 を計画する。候補 PBI-69e（戦闘ログと一括実行 180k）→ PBI-69f（自動ターゲッティング 190k）= 370k（Dev+QA の枠 400k、PO は別に 70〜90k）。69e の調整前の基準表を FINDINGS に残してから 69f に進む。Dev 指示の共通注意は sprints/043.md 末尾 +「数値は全部 tuning.ts」+ smoke 並列禁止 + 層を足したら smoke のパネル列の期待リストも更新 + 敵の層は「敵・プロップ」列 + エラー 0 と秒数を報告必須。node_modules が空なら npm ci
blocked: なし（保険として started_at から 2 時間以内の in_progress は後発が何もせず終わる）
