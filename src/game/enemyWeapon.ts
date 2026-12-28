// 敵の武器振り（PBI-69b。層 enemyWeapon）: 体格ごとの武器（ENEMY_WEAPON.bySize）の 1 段目を、武器定義の時間・判定形状のまま敵が振る。
// EnemySwing = 1 回の振り（時間と判定。的の種類を知らない）、EnemyWeaponView = 手に持った武器の見た目。いつ振るか・当てた後の処理は EnemyAI が持つ。
// 判定の式はプレイヤーと同じ weaponHit.ts。強さは常に 1（溜め武器は windup いっぱいまで自動で溜める）。
import * as THREE from 'three';
import { ENEMY_CHAIN, ENEMY_WEAPON as W, LOOP, type EnemyTunedSpec } from '../tuning';
import { WEAPONS, chainHeldByOther, stepsHeldByOther, type WeaponDef } from '../weapons';
import { cutsRecovery } from '../weapons/combo';
import type { AttackStep, WeaponChain, WeaponModel } from '../weapons/types';
import { swingFamily, type BodyWeapon } from './bodyAction';
import { bodySizeOf, reachAngle, type Enemy } from './enemies';
import { shapeTouches } from './weaponHit';
import type { Liftable } from './weaponLift';
import { disposeWeaponMesh, makeWeaponMesh } from './weaponMesh';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** 攻撃の的。プレイヤーか、敵同士の戦闘（層 enemyBattle。PBI-69d）の相手の敵 */
export interface AttackTarget {
  position: { x: number; z: number };
  /** 体の半径の補正 (m)（中の体との差。bodyReach と同じ意味） */
  body: number;
  /** 的が敵ならその敵。プレイヤーなら省略 */
  enemy?: Enemy;
}

/** 敵が今持つ武器 */
export const enemyWeaponOf = (e: Enemy): WeaponDef => WEAPONS[W.bySize[bodySizeOf(e)]];

/** 1 回の振り。武器定義の値は作った時に読む */
export class EnemySwing {
  readonly step: AttackStep;
  readonly model: WeaponModel;
  /** 攻撃の向き (rad)。予兆の間は AI が的へ向け、振り（溜めを含む）に入ったら固定 */
  facing = 0;
  /** この振りの当たり判定を使い切ったか（当たった・防がれた・避けられた）。1 振り 1 回だけ */
  spent = false;
  private elapsed = 0;
  private beat = 0;

  /** chained = 層 enemyChain: 連携の段（剣は連続コンボの段）で振る。tuned = 層 enemyTuned の値（null = 武器と共通の値のまま） */
  constructor(readonly weapon: WeaponDef, readonly chained = false, readonly stepIndex = 0, readonly tuned: EnemyTunedSpec | null = null) {
    const step = stepsHeldByOther(weapon, chained)[stepIndex];
    this.step = step.motion.windup && tuned?.windup !== undefined ? { ...step, motion: { ...step.motion, windup: tuned.windup } } : step;
    this.model = weapon.model;
  }

  /** 叩きつけの段か */
  get slam(): boolean {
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

  /** 構え・予兆の見た目の角度。ratio = 予兆の進み（0 = 構え）。model なら縦振りの武器を下げて構え、予兆で頭上へ上げる（PBI-74d2）、ほかは系統ごとの角度で引く（PBI-74f）。model = 体がモデルの時 */
  restPose(ratio: number, model = false): { yaw: number; pitch: number } {
    if (model && this.slam) {
      const ready = W.slamReadyDeg * DEG;
      return { yaw: this.startAngle, pitch: ready + ((this.step.motion.raise ?? 0) - ready) * Math.pow(ratio, W.slamRaiseEase) };
    }
    const own = model ? W.modelBack[swingFamily(this.step.motion)] : undefined;
    const back = own ? (1 - Math.pow(1 - ratio, own.ease)) * own.deg : ratio * W.telegraphBackDeg;
    return this.pulled(this.step.motion.windup ? 0 : back * DEG);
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

/**
 * 振り終わりから次の段を出せる間の受付（PBI-69c。層 enemyChain）。猶予（linkWindow）と硬直の切り上げ（cancelWindow）はプレイヤーと同じ chain の値。
 * 的が間合いにいるかを毎 tick 見て、いつ出すかだけを決める（状態は EnemyAI が持つ）
 */
export class EnemyLink {
  /** 振り終わりからの時間 (s) */
  private t = 0;

  private constructor(readonly next: EnemySwing, private chain: WeaponChain, private recovery: number, private inputDelay: number) {}

  /** prev の次の段の受付。連携がない・上限の段まで出したなら null */
  static after(prev: EnemySwing, enemy: Enemy): EnemyLink | null {
    if (!prev.chained) return null;
    const chain = chainHeldByOther(prev.weapon);
    const { maxSteps, inputDelay } = { ...ENEMY_CHAIN.bySize[bodySizeOf(enemy)], ...(prev.tuned && { inputDelay: prev.tuned.inputDelay }) };
    const index = prev.stepIndex + 1;
    if (!chain || index >= Math.min(maxSteps, chain.steps.length)) return null;
    return new EnemyLink(new EnemySwing(prev.weapon, true, index, prev.tuned), chain, prev.step.motion.recovery ?? 0, inputDelay);
  }

  /** 1 tick 進める。start = 次の段を今出す、closed = 受付が終わった。grace = 受付を延ばす時間 (s)、lunge = 間合いの外でも踏み込みで届く距離 (m)（どちらも層 enemyTiming。OFF = 0） */
  update(dt: number, x: number, z: number, facing: number, target: AttackTarget, grace: number, lunge: number): 'wait' | 'start' | 'closed' {
    this.t += dt;
    const left = this.recovery - this.t;
    if (-left > this.chain.linkWindow + grace + W.timeEpsilon) return 'closed';
    this.next.facing = facing;
    if (this.t < this.inputDelay - W.timeEpsilon) return 'wait';
    if (left > W.timeEpsilon && !cutsRecovery(this.chain.step, left)) return 'wait';
    const a = this.next.area(x, z);
    return Math.hypot(target.position.x - a.x, target.position.z - a.z) <= a.reach + target.body + lunge ? 'start' : 'wait';
  }
}

/** 敵が手に持つ武器の見た目。最初に見せる時に作る（層 OFF の間は何も足さない） */
export class EnemyWeaponView {
  private pivot: THREE.Group | null = null;
  private mesh: THREE.Mesh | null = null;
  private model: WeaponModel | null = null;
  /** 体の見た目（bodyAction.ts）へ渡す今の武器 */
  private readonly held: BodyWeapon = { id: '', axis: new THREE.Vector3(), base: new THREE.Vector3(), dir: new THREE.Vector3(), yaw: 0, slam: false, thrust: 0, string: null };

  constructor(private enemy: Enemy) {}

  get visible(): boolean {
    return !!this.pivot?.visible;
  }

  hide(): void {
    if (this.pivot) this.pivot.visible = false;
  }

  /** 坂で持ち上げる物（PBI-75b3）。出していなければ null */
  get liftable(): Liftable | null {
    return this.pivot?.visible && this.mesh ? { root: this.enemy.root, pivot: this.pivot, mesh: this.mesh } : null;
  }

  /** 今見えている武器の位置と向き（root から見た値）。出していなければ null */
  get weapon(): BodyWeapon | null {
    const { pivot, model, held: w } = this;
    if (!pivot?.visible || !model) return null;
    w.yaw = pivot.rotation.y;
    w.axis.copy(pivot.position);
    w.dir.set(1, 0, 0).applyQuaternion(pivot.quaternion);
    w.base.copy(w.axis).addScaledVector(w.dir, model.handleOffset);
    return w;
  }

  show(swing: EnemySwing, pose: { yaw: number; pitch: number }): void {
    const { model } = swing;
    this.held.id = swing.weapon.id;
    this.held.slam = swing.slam;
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
