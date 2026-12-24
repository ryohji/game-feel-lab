// 敵のタイミングずれ補正（PBI-69g。層 enemyTiming。層 enemyWeapon の振りだけ）: 判定が出る時に的が間合いの少し外なら踏み込みで詰める。
// ここは「この tick にどれだけ踏み込むか」の計算だけ。位置を動かすのは EnemyAI、連撃の受付の猶予（linkGrace）は EnemyLink が持つ。
import { ENEMY_WEAPON, type ENEMY_TIMING } from '../tuning';

export type TimingTuning = { [K in keyof typeof ENEMY_TIMING]: number };

/** 1 tick 分の踏み込みの条件。area = 判定の円、body = 的の体の半径の補正、t = 予兆が終わってからの時間 (s)、lead = 判定が出る時刻 (s)、moved = この振りで踏み込んだ距離 (m) */
export interface LungeView { area: { x: number; z: number; reach: number }; target: { x: number; z: number }; body: number; t: number; lead: number; moved: number }

/**
 * この tick の踏み込み (m)。しないなら null。踏み込めるのは lungeTime の間だけ（溜めのある武器は判定が出る時に終わり、ない武器は判定の始まりから）。
 * 上限の残りで届かない相手へは動かない
 */
export function lungeStep(v: LungeView, dt: number, t: TimingTuning): { x: number; z: number; length: number } | null {
  const start = Math.max(0, v.lead - t.lungeTime);
  if (v.t <= start + ENEMY_WEAPON.timeEpsilon || v.t > start + t.lungeTime + ENEMY_WEAPON.timeEpsilon) return null;
  const dx = v.target.x - v.area.x;
  const dz = v.target.z - v.area.z;
  const dist = Math.hypot(dx, dz);
  const gap = dist - (v.area.reach + v.body);
  const left = t.lungeMax - v.moved;
  if (gap <= 0 || gap > left) return null;
  const length = Math.min(gap + t.lungeInside, left, (t.lungeMax / t.lungeTime) * dt);
  return { x: (dx / dist) * length, z: (dz / dist) * length, length };
}
