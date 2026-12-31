// 層1 攻撃フィードバック（前半）: ヒットストップ + ヒットスパーク。
// 層 swHit が ON のときだけ hit/swing を処理する。OFF にすると状態を即座に破棄する。
import * as THREE from 'three';
import { CHARGE_FEEL, HIT_SPARK, HIT_STOP, type HitStopMode } from '../tuning';
import { powerScale } from './chargeFeel';
import { onHit, onSwing } from '../engine/events';
import { hitFeedbackParts } from './hitFeedbackParts';
import { seededRandom } from '../engine/rng';
import { hitsFace, liftFromStage } from './stage';

/** ヒットストップ: シミュレーション step を止める残り数を管理する */
export class HitStop {
  private remaining = 0;
  private usedThisSwing = 0;
  /** 直前の振りで止めた step 数の合計（スモーク確認用） */
  get lastSwingSteps(): number { return this.usedThisSwing; }
  /** 停止モード（実行時に切り替え可能） */
  mode: HitStopMode = HIT_STOP.defaultMode;

  constructor() {
    onSwing(() => this.beginAttack());
    onHit(({ power, charge }) => {
      // 突撃のヒット（PBI-58）は突撃側が自前のヒットストップを足す（S027 の止まり方のまま）
      if (!hitFeedbackParts.isOn('hitStop') || charge) return;
      // 溜めの強さで step 数と上限を縮める（PBI-15d。power なし = 倍率 1）
      const k = powerScale(CHARGE_FEEL.hitStop, power);
      const want = Math.round((this.usedThisSwing === 0 ? HIT_STOP.firstHitSteps : HIT_STOP.extraHitSteps) * k);
      const add = Math.min(want, Math.round(HIT_STOP.maxStepsPerSwing * k) - this.usedThisSwing);
      if (add <= 0) return;
      this.usedThisSwing += add;
      this.remaining += add;
    });
    hitFeedbackParts.onOff('hitStop', () => { this.remaining = 0; });
  }

  /** 1 回の攻撃の始まり: 止める step 数の上限を数え直す（振り始め・ジャンプ叩きつけの着地 PBI-19a2） */
  beginAttack(): void {
    this.usedThisSwing = 0;
  }

  /** 停止モードを 'all' ⇔ 'keepMove' で切り替える */
  toggleMode(): void {
    this.mode = this.mode === 'all' ? 'keepMove' : 'all';
  }

  /** 外から止める step を足す（弾きなど。呼ぶ側の層が判定する。振りの上限には数えない） */
  add(steps: number): void {
    if (steps > 0) this.remaining += Math.round(steps);
  }

  /** とどめの止め（PBI-82b）: 残りに extra を足して少なくとも steps にし、合計を cap で頭打ちにする。もとの止めが長くて cap では短くなる・同じになる時は、もとの残り + over */
  finish(steps: number, extra: number, cap: number, over: number): void {
    this.remaining = Math.max(this.remaining + over, Math.min(cap, Math.max(steps, this.remaining + extra)));
  }

  /** 止める残りの step 数（読むだけ。PBI-68b1 の振動の長さ） */
  get remainingSteps(): number {
    return this.remaining;
  }

  /** 止める step が残っているか（スローとの重なりの規則。PBI-50） */
  get active(): boolean {
    return this.remaining > 0;
  }

  /** この step を止めるなら true（残りを 1 消費する） */
  consume(): boolean {
    if (this.remaining <= 0) return false;
    this.remaining--;
    return true;
  }
}

interface Spark {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
}

const Z_AXIS = new THREE.Vector3(0, 0, 1);
const tmpDir = new THREE.Vector3();

/** ヒットスパーク: 固定数のメッシュをプールして再利用する（実時間で動く＝ヒットストップ中も見える） */
export class HitSparks {
  private pool: Spark[] = [];
  private next = 0;
  active = 0;

  /** 放った破片の累計（smoke 用） */
  emitted = 0;
  /** ばらつき用の乱数（既定 Math.random。seed() で決まった列に。PBI-09a2 の録画・再生） */
  private rand: () => number = Math.random;

  /** subscribeHits: 層1 のヒットに反応する（false = emit を呼ぶ側が決める。受けの火花 PBI-51 用） */
  constructor(scene: THREE.Scene, subscribeHits = true) {
    const geo = new THREE.BoxGeometry(HIT_SPARK.thickness, HIT_SPARK.thickness, HIT_SPARK.length);
    for (let i = 0; i < HIT_SPARK.poolSize; i++) {
      // 色を emit ごとに変えられるよう破片ごとに材質を持つ（既定色 = HIT_SPARK.color）
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: HIT_SPARK.color }));
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 1 });
    }
    if (!subscribeHits) return;
    onHit(({ point }) => { if (hitFeedbackParts.isOn('sparks')) this.emit(point); });
    hitFeedbackParts.onOff('sparks', () => this.clear());
  }

  /** 乱数を seed から始まる決まった列にする */
  seed(seed: number): void { this.rand = seededRandom(seed); }

  /** p から count 個の破片を放射状に出す（色 color） */
  emit(p: { x: number; y: number; z: number }, count: number = HIT_SPARK.count, color: number = HIT_SPARK.color): void {
    const base = this.rand() * Math.PI * 2;
    const n = Math.min(Math.max(0, Math.round(count)), this.pool.length);
    this.emitted += n;
    for (let i = 0; i < n; i++) {
      const s = this.pool[this.next];
      this.next = (this.next + 1) % this.pool.length;
      if (s.life <= 0) this.active++;
      const ang = base + (i / n) * Math.PI * 2;
      (s.mesh.material as THREE.MeshBasicMaterial).color.setHex(color);
      const speed = HIT_SPARK.speedMin + this.rand() * (HIT_SPARK.speedMax - HIT_SPARK.speedMin);
      s.vel.set(Math.cos(ang) * speed, (this.rand() * 2 - 1) * HIT_SPARK.upSpread, -Math.sin(ang) * speed);
      s.maxLife = s.life = HIT_SPARK.lifeMin + this.rand() * (HIT_SPARK.lifeMax - HIT_SPARK.lifeMin);
      tmpDir.copy(s.vel).normalize();
      s.mesh.position.set(p.x, p.y + HIT_SPARK.offsetY, p.z).addScaledVector(tmpDir, HIT_SPARK.spawnRadius);
      s.mesh.quaternion.setFromUnitVectors(Z_AXIS, tmpDir);
      s.mesh.scale.setScalar(1);
      if (hitsFace(p.x, p.z, s.mesh.position.x, s.mesh.position.y, s.mesh.position.z)) { this.stop(s); continue; }
      liftFromStage(s.mesh, tmpDir, HIT_SPARK.length, HIT_SPARK.thickness);
      s.mesh.visible = true;
    }
  }

  private stop(s: Spark): void {
    s.life = 0;
    s.mesh.visible = false;
    this.active--;
  }

  /** 実時間 dt（秒）で更新 */
  update(dt: number): void {
    if (this.active === 0) return;
    const drag = Math.pow(HIT_SPARK.dragPerSec, dt);
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { this.stop(s); continue; }
      s.vel.multiplyScalar(drag);
      const q = s.mesh.position;
      const [x, z] = [q.x, q.z];
      q.addScaledVector(s.vel, dt);
      if (hitsFace(x, z, q.x, q.y, q.z)) { this.stop(s); continue; } // PBI-75c1: 崖の面に当たった火花は消す
      const k = s.life / s.maxLife;
      s.mesh.scale.setScalar(k);
      liftFromStage(s.mesh, tmpDir.copy(s.vel).normalize(), HIT_SPARK.length * k, HIT_SPARK.thickness * k); // PBI-75b1b: 斜面に埋まらない
    }
  }

  clear(): void {
    for (const s of this.pool) { s.life = 0; s.mesh.visible = false; }
    this.active = 0;
  }
}
