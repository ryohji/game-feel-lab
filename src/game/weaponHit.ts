// 武器の判定形状に点が入るか（純粋な計算）。プレイヤー（combat.ts）と敵の武器振り（enemyWeapon.ts。PBI-69b）が同じ式を使う。
// 座標は数学平面（x 右、y = 画面上 = -z）。原点は振る側の中心。
import type { WeaponHitShape } from '../weapons/types';

/** 振りの今の範囲 */
export interface SweepArea {
  /** 振り始めの角度（突き・叩きつけの向き） */
  startAngle: number;
  /** 掃いた範囲の起点と、そこから掃いた角度（負なら時計回り）。period ごとに繰り返す */
  base: number;
  swept: number;
  period: number;
  /** 突きの伸び（0..1） */
  extend: number;
  /** 間合いの倍率 */
  scale: number;
  /** 鞭: 距離の割合 f の点が掃いた角度 */
  whipSwept: (f: number) => number;
}

/** (ux, uy) の的に触れるか。body = 的の体の半径の補正 (m)、slack = 扇の両端の補正 (rad)（PBI-69a。中は 0） */
export function shapeTouches(shape: WeaponHitShape, ux: number, uy: number, body: number, slack: number, a: SweepArea): boolean {
  const cos = Math.cos(a.startAngle);
  const sin = Math.sin(a.startAngle);
  const { base, swept, period, scale } = a;
  if (shape.kind === 'circle') {
    // 叩きつけ: 向きに forward 先の着弾点からの距離が radius 以内
    return Math.hypot(ux - shape.forward * cos, uy - shape.forward * sin) - body <= shape.radius * scale;
  }
  if (shape.kind === 'whip') {
    // 鞭: 距離ごとに遅れた掃き角度（先端ほど遅い）の範囲に入れば当たる
    const d = Math.hypot(ux, uy);
    const r = shape.radius * scale;
    if (d - body > r) return false;
    const f = Math.min(1, Math.max(0, (d - shape.inner) / Math.max(r - shape.inner, Number.EPSILON)));
    const sw = a.whipSwept(f);
    const offset = (((Math.atan2(uy, ux) - base + slack) % period) + period) % period;
    return offset <= sw + 2 * slack;
  }
  if (shape.kind === 'arc') {
    if (Math.hypot(ux, uy) - body > shape.radius * scale) return false;
    const at = Math.atan2(uy, ux);
    // 逆向きの振り（arc < 0。剣のコンボの返し PBI-40a）は掃き終えた側を起点に正の範囲として見る
    const from = swept < 0 ? base + swept : base;
    const offset = (((at - from + slack) % period) + period) % period;
    return offset <= Math.abs(swept) + 2 * slack;
  }
  const len = shape.length * scale * a.extend;
  const along = Math.min(len, Math.max(0, ux * cos + uy * sin));
  return Math.hypot(ux - along * cos, uy - along * sin) - body <= shape.width / 2;
}
