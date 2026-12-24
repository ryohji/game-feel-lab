// 敵の狙い選び（PBI-69f。層 enemyTarget。敵同士の戦闘の中だけ）: 候補の相手に距離・向き・硬直で点数を付け、一番高い相手を狙う。
// 一度狙いを変えたら保持時間 (holdTime) が過ぎるまでは変えない（ふらつき防止）。誰を狙うかだけを決め、向き直り・攻撃は EnemyAI が持つ。
import type { ENEMY_TARGET } from '../tuning';

export type TargetTuning = { [K in keyof typeof ENEMY_TARGET]: number };

/** 候補 1 体。distance = 中心間 (m)、turn = 今の向きからの角度の差（0〜π）、stunned = ひるみ・攻撃後の硬直などで攻撃していない */
export interface TargetCandidate { distance: number; turn: number; stunned: boolean }

/** 狙いの点数（大きいほど狙う）。距離は range で 0 になり、向きは真後ろで 0 */
export function targetScore(c: TargetCandidate, t: TargetTuning): number {
  return t.distanceWeight * Math.max(0, 1 - c.distance / t.range) + t.facingWeight * (1 - c.turn / Math.PI) + (c.stunned ? t.stunWeight : 0);
}

/** 今の狙いと比べ、変えるべき相手を返す（変えないなら current）。heldFor = 今の狙いにしてからの時間 (s) */
export function pickTarget<T>(current: T | null, heldFor: number, foes: readonly T[], view: (foe: T) => TargetCandidate, t: TargetTuning): T | null {
  if (current && heldFor < t.holdTime) return current;
  let best = current;
  let bestScore = current ? targetScore(view(current), t) : -Infinity;
  for (const foe of foes) {
    const score = targetScore(view(foe), t);
    if (score > bestScore) { best = foe; bestScore = score; } // 同点なら今の狙いのまま
  }
  return best;
}
