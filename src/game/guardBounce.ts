// 受けて弾く（PBI-44。層 swDefense）。防御のガード（41b）に乗せる:
// - ガード中、向きから ±(見た目の扇 + 上乗せ) 度以内の敵の攻撃は EnemyAI の canHit で当てさせない（削りダメージなし = 被弾処理を呼ばない）。
// - 受けた瞬間に弾く: 敵を大きく押し（HitReaction.push）、GUARD_BOUNCE.enemyStun 秒は AI を止める（isBusy）。弾きのヒットストップを足す。
// - 足元の扇（見た目の角度）をガード中だけ出し、弾いた瞬間に明るくする。
// 層 OFF では何もしない（ガードそのものも出ない）。
import * as THREE from 'three';
import { GUARD_BOUNCE as G } from '../tuning';
import { layers } from '../engine/layers';
import type { Enemy } from './enemies';
import { stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';

const DEG = Math.PI / 180;

export class GuardBounce {
  /** 弾いた敵の AI を止める残り秒（シミュレーション時間） */
  private stun = new Map<string, number>();
  private readonly group = new THREE.Group();
  private readonly mat: THREE.MeshBasicMaterial;
  private mesh: THREE.Mesh | null = null;
  private builtHalf = -1;
  private flash = 0;
  /** smoke 用: 弾いた回数・最後に弾いた敵・その攻撃の向きのずれ（度）・ガードで止めた tick 数 */
  bounces = 0;
  lastEnemy = '';
  lastAngleDeg = -1;
  blockedTicks = 0;
  /** smoke 用: 最後に弾いた tick（-1 = なし。PBI-50 の同 tick スクショ） */
  lastTick = -1;

  constructor(scene: THREE.Scene, private playerPos: () => THREE.Vector3, private facing: () => number, private guarding: () => boolean,
    private push: (id: string, dx: number, dz: number, speed: number, maxDist: number) => void, private addHitStop: (steps: number) => void,
    private tickOf: () => number = () => -1) {
    this.mat = new THREE.MeshBasicMaterial({ color: G.arc.color, transparent: true, opacity: G.arc.opacity, depthWrite: false, side: THREE.DoubleSide });
    this.group.visible = false;
    scene.add(this.group);
  }

  get on(): boolean {
    return layers.isOn('swDefense');
  }

  /** 見た目の半角（度）と有効な半角（度） */
  get visualHalfDeg(): number {
    return G.visualHalfAngleDeg;
  }

  get effectiveHalfDeg(): number {
    return G.visualHalfAngleDeg + G.angleExtraDeg;
  }

  /** 敵の位置が向きから何度ずれているか（0..180） */
  angleTo(x: number, z: number): number {
    const p = this.playerPos();
    const a = Math.atan2(-(z - p.z), x - p.x);
    let d = a - this.facing();
    d = Math.atan2(Math.sin(d), Math.cos(d));
    return Math.abs(d) / DEG;
  }

  /** EnemyAI.canHit から呼ぶ。ガードで受けたら true（当てさせない）。受けた最初の tick で弾く */
  tryBlock(enemy: Enemy): boolean {
    if (!this.on || !this.guarding()) return false;
    const e = enemy.root.position;
    const ang = this.angleTo(e.x, e.z);
    if (ang > this.effectiveHalfDeg) return false;
    this.blockedTicks++;
    if ((this.stun.get(enemy.id) ?? 0) > 0) return true;
    const p = this.playerPos();
    this.push(enemy.id, e.x - p.x, e.z - p.z, G.knockbackSpeed, G.knockbackDistance);
    this.stun.set(enemy.id, G.enemyStun);
    this.addHitStop(G.hitStopSteps);
    this.bounces++;
    this.lastTick = this.tickOf();
    this.lastEnemy = enemy.id;
    this.lastAngleDeg = ang;
    this.flash = G.arc.flashTime;
    return true;
  }

  /** 弾かれてのけぞり中か（EnemyAI.isBusy へ） */
  isStunned(id: string): boolean {
    return this.on && (this.stun.get(id) ?? 0) > 0;
  }

  /** 倒れた敵（PBI-82a）ののけぞりを捨てる */
  forget(id: string): void {
    this.stun.delete(id);
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない = のけぞりも止まる） */
  updateSim(dt: number): void {
    if (!this.on) { if (this.stun.size) this.stun.clear(); return; }
    this.stun.forEach((t, id) => { if (t - dt <= 0) this.stun.delete(id); else this.stun.set(id, t - dt); });
  }

  /** 描画: ガード中だけ足元の扇（見た目の角度）。弾いた瞬間は明るくする */
  updateFx(realDt: number): void {
    const show = this.on && this.guarding();
    this.group.visible = show;
    if (!show) { this.flash = 0; return; }
    if (this.builtHalf !== G.visualHalfAngleDeg) this.build();
    const p = this.playerPos();
    this.group.position.set(p.x, stageHeight(p.x, p.z) + G.arc.y, p.z);
    this.group.rotation.y = this.facing();
    this.flash = Math.max(0, this.flash - realDt);
    const k = this.flash / Math.max(G.arc.flashTime, Number.EPSILON);
    this.mat.opacity = G.arc.opacity + (G.arc.flashOpacity - G.arc.opacity) * k;
  }

  private build(): void {
    if (this.mesh) { this.group.remove(this.mesh); this.mesh.geometry.dispose(); }
    const half = G.visualHalfAngleDeg * DEG;
    // リングは XY 平面で +x が中心。x 軸回りに -90° 倒すと (cos θ, 0, -sin θ) = 数学平面の角度 θ になる
    const geo = new THREE.RingGeometry(G.arc.inner, G.arc.outer, G.arc.segments, 1, -half, 2 * half);
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.group.add(drapeOnStage(this.mesh));
    this.builtHalf = G.visualHalfAngleDeg;
  }

  /** 層 OFF / 敵 AI OFF: のけぞり・扇を捨てる */
  reset(): void {
    this.stun.clear();
    this.flash = 0;
    this.group.visible = false;
  }
}
