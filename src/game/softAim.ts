// ソフトエイム（PBI-39。層 softAim）: 攻撃開始時に狙う敵を重み付きスコアで選ぶ（純粋な計算だけ。向きの補正は combat が行う）。
// 候補 = 向きから ±SOFT_AIM.angleDeg かつ SOFT_AIM.range 以内の敵 + タップした敵（範囲外でも）。
// スコア = タップ + 直前に当てた敵（猶予内） + 角度ずれの小ささ + 距離の近さ + 巻き込める他の敵の数（その敵へ向けた時に段の判定形状へ入る数）。
import { SOFT_AIM as S } from '../tuning';
import type { AttackStep } from '../weapons/types';
import { bodyAngle, bodyReach, type Enemy } from './enemies';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** a から b への最短の回転量（-π..π） */
export function angleDiff(a: number, b: number): number {
  return ((((b - a) % TAU) + TAU + Math.PI) % TAU) - Math.PI;
}

export interface AimScore {
  id: string;
  score: number;
  /** 向きからの角度ずれ（度、符号付き）・距離（m）・巻き込める他の敵の数 */
  offsetDeg: number;
  dist: number;
  crowd: number;
  tapped: boolean;
  recent: boolean;
}

export interface AimChoice {
  target: Enemy | null;
  /** 選んだ敵がタップした敵か（タップなら真っすぐ向く） */
  tapped: boolean;
  scores: AimScore[];
}

export interface AimContext {
  x: number;
  z: number;
  /** 今の向き（数学平面のラジアン） */
  facing: number;
  enemies: Enemy[];
  tapped: Enemy | null;
  /** 直前に当てた敵（猶予内のときだけ渡す） */
  recent: Enemy | null;
  /** 出す段（巻き込み数の判定形状） */
  step: AttackStep | null;
  /** 飛び道具: 地形にさえぎられずに届く敵か（PBI-75b2a。届かない敵はタップした時だけ狙う）。null = 見ない */
  canReach: ((e: Enemy) => boolean) | null;
}

/** 向き facing の段 step の判定形状（伸び切り・掃き切り）に、数学平面の相対位置 (ux, uy) が入るか */
function inShape(step: AttackStep, facing: number, ux: number, uy: number, o: Enemy): boolean {
  const body = bodyReach(o); // PBI-69a: combat の判定と同じ体格の補正
  const slack = bodyAngle(o, Math.hypot(ux, uy));
  const shape = step.hitShape;
  // 鞭（PBI-17a1）も振り終わりには扇全体を掃くので、当てやすさは扇で見る
  if (shape.kind === 'arc' || shape.kind === 'whip') {
    if (Math.hypot(ux, uy) - body > shape.radius) return false;
    const arc = step.motion.arc;
    // 逆向きの段（arc < 0。PBI-40a の返し）は掃き終えた側を起点にする
    const base = facing + (step.motion.startOffset ?? 0) + Math.min(arc, 0);
    const offset = (((Math.atan2(uy, ux) - base + slack) % TAU) + TAU) % TAU;
    return offset <= Math.abs(arc) + 2 * slack;
  }
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  // 叩きつけ（PBI-38b）: 向きに forward 先の着弾点を中心にした円
  if (shape.kind === 'circle') return Math.hypot(ux - shape.forward * cos, uy - shape.forward * sin) - body <= shape.radius;
  const along = Math.min(shape.length, Math.max(0, ux * cos + uy * sin));
  return Math.hypot(ux - along * cos, uy - along * sin) - body <= shape.width / 2;
}

/** 狙う敵を選ぶ。候補がなければ target null */
export function chooseAimTarget(c: AimContext): AimChoice {
  const scores: AimScore[] = [];
  let best: Enemy | null = null;
  let bestScore = -Infinity;
  const maxAngle = S.angleDeg * DEG;
  for (const e of c.enemies) {
    // 数学平面（x 右, y = 画面上 = -z）での相対位置
    const ux = e.root.position.x - c.x;
    const uy = -(e.root.position.z - c.z);
    const dist = Math.hypot(ux, uy);
    const a = Math.atan2(uy, ux);
    const off = angleDiff(c.facing, a);
    const tapped = e === c.tapped;
    if (!tapped && (dist > S.range || Math.abs(off) > maxAngle || (c.canReach && !c.canReach(e)))) continue;
    const recent = e === c.recent;
    let crowd = 0;
    if (c.step) {
      for (const o of c.enemies) {
        if (o === e) continue;
        if (inShape(c.step, a, o.root.position.x - c.x, -(o.root.position.z - c.z), o)) crowd++;
      }
    }
    const angleScore = maxAngle > 0 ? Math.max(0, 1 - Math.abs(off) / maxAngle) : 0;
    const distScore = S.range > 0 ? Math.max(0, 1 - dist / S.range) : 0;
    const score = (tapped ? S.tapWeight : 0) + (recent ? S.recentWeight : 0) + S.angleWeight * angleScore + S.distWeight * distScore + S.crowdWeight * crowd;
    scores.push({ id: e.id, score, offsetDeg: off / DEG, dist, crowd, tapped, recent });
    if (score > bestScore) {
      bestScore = score;
      best = e;
    }
  }
  return { target: best, tapped: !!best && best === c.tapped, scores };
}
