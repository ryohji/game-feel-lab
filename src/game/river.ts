// 川の形（PBI-75e1a1。値は STAGE_KINDS の slow.river と STAGE.river）: 浅瀬の範囲（pace.ts）・谷（stage.ts）・見た目（riverMesh.ts）が同じ式を使う。
import { MathUtils } from 'three';
import { STAGE, type River } from '../tuning';

/** x での川の真ん中の z */
export const riverMid = (r: River, x: number): number => r.z + r.bend * Math.sin(x * r.bendK + r.phase);
/** x での水の幅の半分 (m) */
export const riverHalf = (r: River, x: number): number => r.half + r.swell * Math.sin(x * r.swellK);
/** 水際から z 方向に測った距離 (m)。負 = 水の中 */
export const riverEdge = (r: River, x: number, z: number): number => Math.abs(z - riverMid(r, x)) - riverHalf(r, x);

/** 起伏に掛ける割合: 水と岸は 0、岸から fade 離れると 1 */
export function riverRise(r: River, x: number, z: number): number {
  const { shore } = STAGE.river;
  return MathUtils.smoothstep(riverEdge(r, x, z), shore, shore + r.fade);
}
