// 敵の武器振り（PBI-69b。層 enemyWeapon）: 体格ごとの武器（ENEMY_WEAPON.bySize）の 1 段目を、武器定義の時間・判定形状のまま敵が振る。
// EnemySwing = 1 回の振り（時間と判定。的の種類を知らない）、EnemyWeaponView = 手に持った武器の見た目。いつ振るか・当てた後の処理は EnemyAI が持つ。
// 判定の式はプレイヤーと同じ weaponHit.ts。強さは常に 1（溜め武器は windup いっぱいまで自動で溜める）。
import * as THREE from 'three';
import { ENEMY_WEAPON as W, LOOP } from '../tuning';
import { WEAPONS, stepsHeldByOther, type WeaponDef } from '../weapons';
import type { AttackStep, WeaponModel } from '../weapons/types';
import { bodySizeOf, reachAngle, type Enemy } from './enemies';
import { shapeTouches } from './weaponHit';
import { disposeWeaponMesh, makeWeaponMesh } from './weaponMesh';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** 攻撃の的。今はプレイヤーだけ（敵同士の戦闘 PBI-69d では敵も的になる） */
export interface AttackTarget {
  position: { x: number; z: number };
  /** 体の半径の補正 (m)（中の体との差。bodyReach と同じ意味） */
  body: number;
}

/** 敵が今持つ武器 */
export const enemyWeaponOf = (e: Enemy): WeaponDef => WEAPONS[W.bySize[bodySizeOf(e)]];

/** 1 回の振り。武器定義の値は作った時に読む（振りの途中でスライダーが動いても変わらない） */
export class EnemySwing {
  readonly step: AttackStep;
  readonly model: WeaponModel;
  /** 攻撃の向き (rad)。予兆の間は AI が的へ向け、振り（溜めを含む）に入ったら固定 */
  facing = 0;
  /** この振りの当たり判定を使い切ったか（当たった・防がれた・避けられた）。1 振り 1 回だけ */
  spent = false;
  private elapsed = 0;
  private beat = 0;

  constructor(readonly weapon: WeaponDef, stepIndex = 0) {
    this.step = stepsHeldByOther(weapon)[stepIndex];
    this.model = weapon.model;
  }

  private get slam(): boolean {
    return this.step.motion.kind === 'slam';
  }

  private get startAngle(): number {
    return this.facing + (this.step.motion.startOffset ?? 0);
  }

  /** 予兆が終わってから判定が出るまで (s)。叩きつけは振り終わり（着弾）の瞬間だけ判定が出る */
  get lead(): number {
    const { windup = 0, duration } = this.step.motion;
    return this.step.hitShape.kind === 'circle' ? windup + duration : windup;
  }

  /** 判定が出ている時間 (s)。叩きつけは 1 tick */
  get activeTime(): number {
    return this.step.hitShape.kind === 'circle' ? LOOP.fixedDt : this.step.motion.duration;
  }

  /** 振り（溜め + 振り）の全体 (s) */
  get total(): number {
    return (this.step.motion.windup ?? 0) + this.step.motion.duration;
  }

  /** 判定の円（中心と半径）。扇・突きは振る側が中心、叩きつけは着弾点 */
  area(x: number, z: number): { x: number; z: number; reach: number } {
    const s = this.step.hitShape;
    if (s.kind === 'circle') return { x: x + Math.cos(this.startAngle) * s.forward, z: z - Math.sin(this.startAngle) * s.forward, reach: s.radius };
    return { x, z, reach: s.kind === 'line' ? s.length : s.radius };
  }

  /** 予兆が終わってから t 秒の状態にする。判定が出ている tick なら true */
  advance(t: number): boolean {
    const { windup = 0, duration } = this.step.motion;
    const at = t - windup;
    this.elapsed = at >= duration - W.timeEpsilon ? duration : Math.max(0, at);
    if (this.step.hitShape.kind === 'circle') return this.elapsed >= duration;
    return at > W.timeEpsilon;
  }

  done(t: number): boolean {
    return t >= this.total - W.timeEpsilon;
  }

  private get swept(): number {
    const { duration, arc, easeIn = 1 } = this.step.motion;
    return Math.pow(this.elapsed / duration, easeIn) * arc;
  }

  /** 今の判定に的が触れているか（x, z = 振る側の位置） */
  touches(x: number, z: number, target: AttackTarget): boolean {
    const ux = target.position.x - x;
    const uy = -(target.position.z - z);
    const slack = reachAngle(target.body, Math.hypot(ux, uy));
    const { duration, arc, multiHit } = this.step.motion;
    const shape = this.step.hitShape;
    const extend = shape.kind === 'line' ? Math.min(1, this.elapsed / duration / Math.max(shape.extendRatio, Number.EPSILON)) : 1;
    const { startAngle, swept } = this;
    const check = (base: number, sw: number, period: number): boolean =>
      shapeTouches(shape, ux, uy, target.body, slack, { startAngle, base, swept: sw, period, extend, scale: 1, whipSwept: () => sw });
    if (!multiHit) return check(startAngle, swept, TAU);
    // 多段（二刀）: combat.updateMultiHit と同じ拍ごとの範囲。過ぎた拍は掃き切った扱いで 1 回見る
    const perBeat = arc / multiHit.count;
    const now = Math.min(multiHit.count - 1, Math.floor((this.elapsed / duration) * multiHit.count));
    let hit = false;
    for (; this.beat < now; this.beat++) hit = check(startAngle + this.beat * perBeat, perBeat, multiHit.period) || hit;
    return check(startAngle + now * perBeat, Math.min(perBeat, swept - now * perBeat), multiHit.period) || hit;
  }

  /** 構え・予兆の見た目の角度。ratio = 予兆の進み（0 = 構え） */
  restPose(ratio: number): { yaw: number; pitch: number } {
    return this.pulled(this.step.motion.windup ? 0 : ratio * W.telegraphBackDeg * DEG);
  }

  /** 予兆が終わってから t 秒の見た目の角度（combat の pullBack・振りと同じ動き） */
  swingPose(t: number): { yaw: number; pitch: number } {
    const { windup = 0, windupBack = 0, raise = 0, land = 0, arc, easeIn = 1, duration } = this.step.motion;
    if (t < windup) return this.pulled((t / windup) * windupBack);
    if (!this.slam) return { yaw: this.startAngle + this.swept, pitch: 0 };
    return { yaw: this.startAngle + arc, pitch: raise + (land - raise) * Math.pow(this.elapsed / duration, easeIn) };
  }

  private pulled(back: number): { yaw: number; pitch: number } {
    return this.slam ? { yaw: this.startAngle, pitch: (this.step.motion.raise ?? 0) + back } : { yaw: this.startAngle - back, pitch: 0 };
  }
}

/** 敵が手に持つ武器の見た目。最初に見せる時に作る（層 OFF の間は何も足さない） */
export class EnemyWeaponView {
  private pivot: THREE.Group | null = null;
  private mesh: THREE.Mesh | null = null;
  private model: WeaponModel | null = null;

  constructor(private enemy: Enemy) {}

  get visible(): boolean {
    return !!this.pivot?.visible;
  }

  hide(): void {
    if (this.pivot) this.pivot.visible = false;
  }

  show(model: WeaponModel, pose: { yaw: number; pitch: number }): void {
    if (!this.pivot) {
      this.pivot = new THREE.Group();
      this.pivot.rotation.order = 'YZX'; // player.swordPivot と同じ（向き → 仰角）
      this.enemy.root.add(this.pivot);
    }
    if (model !== this.model) {
      if (this.mesh) { this.pivot.remove(this.mesh); disposeWeaponMesh(this.mesh); }
      this.mesh = makeWeaponMesh(model);
      this.pivot.add(this.mesh);
      this.pivot.position.y = model.height;
      this.model = model;
    }
    this.pivot.visible = true;
    this.pivot.rotation.y = pose.yaw;
    this.pivot.rotation.z = pose.pitch;
  }
}
