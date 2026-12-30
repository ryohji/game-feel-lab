// 足元の地面の移動の倍率（PBI-75d1b。層 swStage、値は STAGE_KINDS の slow）: 砂漠の深い砂・雪原の深い雪・川べりの浅瀬・湿地のぬかるみ。歩きだけに掛ける（掛けない動きは tuning の SlowGround）。
import type { Mud, River } from '../tuning';
import { riverEdge } from './river';
import { stageOn } from './stage';
import { KIND } from './stageKind';

/** (x, z) が浅瀬の中ならその川（しぶき splash.ts と突撃の土煙も同じ範囲を見る）。層 OFF・川のないステージ・水の外は null */
export function riverAt(x: number, z: number): River | null {
  const river = KIND.slow?.river;
  return river && stageOn() && riverEdge(river, x, z) < 0 ? river : null;
}

const inSpot = (x: number, z: number): boolean => !!KIND.slow?.spots.some((s) => Math.hypot(x - s.x, z - s.z) < s.radius);

/** (x, z) がぬかるみの中ならその泥（PBI-75e1b2。泥はね mudSplash.ts と突撃の土煙が見る）。層 OFF・泥のないステージ・円の外は null */
export function mudAt(x: number, z: number): Mud | null {
  const mud = KIND.slow?.mud;
  return mud && stageOn() && inSpot(x, z) ? mud : null;
}

/** (x, z) に立つ体の歩きの倍率。層 OFF・足を取られる場所のないステージ・円と浅瀬の外は 1 */
export function groundPace(x: number, z: number): number {
  const slow = KIND.slow;
  if (!slow || !stageOn()) return 1;
  return inSpot(x, z) || riverAt(x, z) ? slow.scale : 1;
}

/** 跳ぶ体の倍率: 空中では踏み切った所の倍率を保つ（砂からの跳びで急に速くならず、砂の上へ跳んでも着くまで遅くならない）。途中でステージが変わったら、今の足元を見直す */
export class Pace {
  scale = 1;
  private kind = KIND;

  step(x: number, z: number, airborne: boolean): number {
    if (!airborne || this.kind !== KIND || !stageOn()) this.scale = groundPace(x, z);
    this.kind = KIND;
    return this.scale;
  }
}
