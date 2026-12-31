// いなして逆襲（PBI-43。層 swDefense）。防御入力に乗せる:
// - 窓: EnemyAI.canHit（攻撃が当たる tick）で、防御入力を押した tick（Defense.lastPressTick）から window + earlyExtra 秒以内ならパリィ。
//   当てさせない（被弾処理を呼ばない）。B-44: 弾き（guardBounce）より先に見る = 窓内ならパリィ優先、窓外は弾き（有効角内のガード）。
// - 成功: 敵を少し押して enemyStun 秒よろめかせる（EnemyAI.isBusy）。ヒットストップ → スロー（step 数。ヒットストップとの重なりは
//   JUST_EVADE.pauseSlowOnHitStop / hitStopRealSpeed と同じ規則）。足元に輪を広げる。
// - 反撃: counterTime 秒以内に始めた振りは、パリィした敵へ吸着（counterTarget を tryStart の狙いに）、magnetRange 以内なら必ず当たり、damageMul 倍。
// 層 OFF では何もしない（防御入力そのものがない）。
import * as THREE from 'three';
import { DEFENSE, JUST_EVADE, LOOP, PARRY as P } from '../tuning';
import { layers } from '../engine/layers';
import { onSwing } from '../engine/events';
import type { Enemy } from './enemies';
import { stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';

const toTicks = (sec: number): number => Math.max(0, Math.ceil(sec / LOOP.fixedDt - DEFENSE.tickEpsilon));

export class Parry {
  private stun = new Map<string, number>();
  /** 反撃猶予の残り (s。シミュレーション時間) と、パリィした敵 */
  private counterLeft = 0;
  private target: Enemy | null = null;
  /** 反撃の振り（Combat.swings の番号。-1 = なし） */
  private counterSwing = -1;
  /** スローの残り（シミュレーション step） */
  private slowLeft = 0;
  private readonly ring: THREE.Mesh;
  private ringLife = 0;
  /** smoke 用: パリィ回数・最後の tick・押してから当たるまでの tick 数・反撃の振りの回数・反撃で当てた回数・最後の反撃ダメージ倍率・スローの step 数 */
  parries = 0;
  lastTick = -1;
  lastLeadTicks = -1;
  counterSwings = 0;
  counterHits = 0;
  lastMul = 1;
  slowSteps = 0;

  constructor(scene: THREE.Scene, private playerPos: () => THREE.Vector3, private pressTick: () => number, private tickOf: () => number,
    private swings: () => number, private push: (id: string, dx: number, dz: number, speed: number, maxDist: number) => void,
    private addHitStop: (steps: number) => void) {
    this.ring = new THREE.Mesh(new THREE.RingGeometry(P.ring.innerRatio, 1, P.ring.segments),
      new THREE.MeshBasicMaterial({ color: P.ring.color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.visible = false;
    scene.add(drapeOnStage(this.ring));
    onSwing(() => {
      if (!this.on || this.counterLeft <= 0 || !this.target) return;
      this.counterSwing = this.swings();
      this.counterSwings++;
    });
  }

  get on(): boolean {
    return layers.isOn('swDefense');
  }

  /** パリィの窓（押してから当たるまでの tick 数の上限） */
  get windowTicks(): number {
    return toTicks(P.window + P.earlyExtra);
  }

  /** EnemyAI.canHit から（guardBounce より先に）呼ぶ。窓内ならパリィして true（当てさせない） */
  tryParry(enemy: Enemy): boolean {
    if (!this.on) return false;
    const pt = this.pressTick();
    if (pt < 0) return false;
    const lead = this.tickOf() - pt;
    if (lead < 0 || lead > this.windowTicks) return false;
    const e = enemy.root.position;
    const p = this.playerPos();
    this.push(enemy.id, e.x - p.x, e.z - p.z, P.knockbackSpeed, P.knockbackDistance);
    this.stun.set(enemy.id, P.enemyStun);
    this.addHitStop(P.hitStopSteps);
    this.slowLeft = toTicks(P.slowTime * P.slowScale);
    this.counterLeft = P.counterTime;
    this.target = enemy;
    this.parries++;
    this.lastTick = this.tickOf();
    this.lastLeadTicks = lead;
    this.ringLife = P.ring.life;
    return true;
  }

  /** よろめき中か（EnemyAI.isBusy へ） */
  isStunned(id: string): boolean {
    return this.on && (this.stun.get(id) ?? 0) > 0;
  }

  /** 反撃猶予中なら狙う敵（攻撃入力に狙いがない時の吸着先）。それ以外 null */
  get counterTarget(): Enemy | null {
    return this.on && this.counterLeft > 0 ? this.target : null;
  }

  private isCounter(): boolean {
    return this.on && this.counterSwing >= 0 && this.counterSwing === this.swings();
  }

  /** Combat.damageScale へ: 反撃の振りなら damageMul */
  damageScale(id: string): number {
    if (!this.isCounter()) return 1;
    this.counterHits++;
    this.lastMul = P.damageMul;
    void id;
    return P.damageMul;
  }

  /** Combat.forceHit へ: 反撃の振りでパリィした敵が magnetRange 以内なら必ず当てる */
  forceHit(id: string): boolean {
    if (!this.isCounter() || !this.target || this.target.id !== id) return false;
    const e = this.target.root.position;
    const p = this.playerPos();
    return Math.hypot(e.x - p.x, e.z - p.z) <= P.magnetRange;
  }

  /** ループの時間倍率（スロー中だけ 1 未満）。ヒットストップ中は JUST_EVADE.hitStopRealSpeed に従う */
  timeScale(hitStopping = false): number {
    if (hitStopping && JUST_EVADE.hitStopRealSpeed) return 1;
    return this.on && this.slowLeft > 0 ? Math.max(Number.EPSILON, P.slowScale) : 1;
  }

  /** ヒットストップで止めた step ごとに呼ぶ（JUST_EVADE.pauseSlowOnHitStop が false ならスローも進める） */
  onHitStopStep(): void {
    if (this.on && this.slowLeft > 0 && !JUST_EVADE.pauseSlowOnHitStop) this.slowLeft--;
  }

  /** 倒れた敵（PBI-82a）のよろめきと、その敵への反撃の構えを捨てる */
  forget(id: string): void {
    this.stun.delete(id);
    if (this.target?.id !== id) return;
    this.target = null;
    this.counterLeft = 0;
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    if (!this.on) { if (this.stun.size || this.counterLeft > 0 || this.slowLeft > 0) this.reset(); return; }
    this.stun.forEach((t, id) => { if (t - dt <= 0) this.stun.delete(id); else this.stun.set(id, t - dt); });
    if (this.slowLeft > 0) { this.slowSteps++; this.slowLeft--; }
    if (this.counterLeft > 0) { this.counterLeft = Math.max(0, this.counterLeft - dt); if (this.counterLeft === 0) this.target = null; }
  }

  /** 描画: パリィの輪を広げて消す */
  updateFx(realDt: number, freeze = false): void {
    if (!this.on || this.ringLife <= 0) { this.ring.visible = false; return; }
    if (!freeze) this.ringLife = Math.max(0, this.ringLife - realDt);
    const k = 1 - this.ringLife / Math.max(P.ring.life, Number.EPSILON);
    const p = this.playerPos();
    this.ring.visible = true;
    this.ring.position.set(p.x, stageHeight(p.x, p.z) + P.ring.y, p.z);
    this.ring.scale.setScalar(Math.max(Number.EPSILON, P.ring.radius * (P.ring.startScale + (1 - P.ring.startScale) * k)));
    (this.ring.material as THREE.MeshBasicMaterial).opacity = P.ring.opacity * (1 - k);
  }

  /** 層 OFF / 敵 AI OFF */
  reset(): void {
    this.stun.clear();
    this.counterLeft = 0;
    this.target = null;
    this.counterSwing = -1;
    this.slowLeft = 0;
    this.ringLife = 0;
    this.ring.visible = false;
  }
}
