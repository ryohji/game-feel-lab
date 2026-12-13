// 層1 攻撃フィードバック（前半）: ヒットストップ + ヒットスパーク。
// 'hitFeedback' 層が ON のときだけ hit/swing を処理する。OFF にすると状態を即座に破棄する。
import * as THREE from 'three';
import { HIT_SPARK, HIT_STOP, type HitStopMode } from '../tuning';
import { onHit, onSwing } from '../engine/events';
import { layers } from '../engine/layers';

const LAYER = 'hitFeedback';

/** ヒットストップ: シミュレーション step を止める残り数を管理する */
export class HitStop {
  private remaining = 0;
  private usedThisSwing = 0;
  /** 停止モード（実行時に切り替え可能） */
  mode: HitStopMode = HIT_STOP.defaultMode;

  constructor() {
    onSwing(() => { this.usedThisSwing = 0; });
    onHit(() => {
      if (!layers.isOn(LAYER)) return;
      const want = this.usedThisSwing === 0 ? HIT_STOP.firstHitSteps : HIT_STOP.extraHitSteps;
      const add = Math.min(want, HIT_STOP.maxStepsPerSwing - this.usedThisSwing);
      if (add <= 0) return;
      this.usedThisSwing += add;
      this.remaining += add;
    });
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.remaining = 0; });
  }

  /** 停止モードを 'all' ⇔ 'keepMove' で切り替える */
  toggleMode(): void {
    this.mode = this.mode === 'all' ? 'keepMove' : 'all';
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

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(HIT_SPARK.thickness, HIT_SPARK.thickness, HIT_SPARK.length);
    const mat = new THREE.MeshBasicMaterial({ color: HIT_SPARK.color });
    for (let i = 0; i < HIT_SPARK.poolSize; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.pool.push({ mesh, vel: new THREE.Vector3(), life: 0, maxLife: 1 });
    }
    onHit(({ point }) => { if (layers.isOn(LAYER)) this.emit(point); });
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.clear(); });
  }

  private emit(p: { x: number; y: number; z: number }): void {
    const base = Math.random() * Math.PI * 2;
    for (let i = 0; i < HIT_SPARK.count; i++) {
      const s = this.pool[this.next];
      this.next = (this.next + 1) % this.pool.length;
      if (s.life <= 0) this.active++;
      const ang = base + (i / HIT_SPARK.count) * Math.PI * 2;
      const speed = HIT_SPARK.speedMin + Math.random() * (HIT_SPARK.speedMax - HIT_SPARK.speedMin);
      s.vel.set(Math.cos(ang) * speed, (Math.random() * 2 - 1) * HIT_SPARK.upSpread, -Math.sin(ang) * speed);
      s.maxLife = s.life = HIT_SPARK.lifeMin + Math.random() * (HIT_SPARK.lifeMax - HIT_SPARK.lifeMin);
      tmpDir.copy(s.vel).normalize();
      s.mesh.position.set(p.x, p.y + HIT_SPARK.offsetY, p.z).addScaledVector(tmpDir, HIT_SPARK.spawnRadius);
      s.mesh.quaternion.setFromUnitVectors(Z_AXIS, tmpDir);
      s.mesh.scale.setScalar(1);
      s.mesh.visible = true;
    }
  }

  /** 実時間 dt（秒）で更新 */
  update(dt: number): void {
    if (this.active === 0) return;
    const drag = Math.pow(HIT_SPARK.dragPerSec, dt);
    for (const s of this.pool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.mesh.visible = false;
        this.active--;
        continue;
      }
      s.vel.multiplyScalar(drag);
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.scale.setScalar(s.life / s.maxLife);
    }
  }

  clear(): void {
    for (const s of this.pool) { s.life = 0; s.mesh.visible = false; }
    this.active = 0;
  }
}
