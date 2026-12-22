// 樽が転がる（PBI-08b1。層 propRoll。既定 OFF）: プレイヤーの初期位置の周りに樽・木箱を置き、振りの軌跡（草の揺れ propSway と同じ
// 「刃の線が tick 間に掃いた四角形」）が contactRadius 以内に来たら、1 回の振りで 1 度だけ刃の動く向きへ押し出す。
// 押す速さは武器ごとの当たりの強さ × 倍率。地面の摩擦で一定に減速して止まる（樽は転がり、木箱は滑る）。
// 時間はシミュレーション時間（updateSim。ヒットストップ中は止まる）。見た目だけで、当たり・敵・プレイヤーには触らない。
import * as THREE from 'three';
import { PROP_ROLL as R } from '../tuning';
import { layers } from '../engine/layers';
import { bladeSegs, sweepDir, sweptDist, type Seg } from './propSway';
import type { Player } from './player';

const LAYER = 'propRoll';
const yAxis = new THREE.Vector3(0, 1, 0);
const zAxis = new THREE.Vector3(0, 0, 1);
const qYaw = new THREE.Quaternion();
const qRoll = new THREE.Quaternion();

interface Barrel {
  /** 置いた位置と今の位置 (x, z) */
  x0: number;
  z0: number;
  x: number;
  z: number;
  /** 速度 (m/s) */
  vx: number;
  vz: number;
  /** 0 = 樽（転がる） / 1 = 木箱（滑る） */
  kind: number;
  /** 試験用: この物だけの摩擦（null = スライダーの値） */
  mu: number | null;
  /** 進む向き（ラジアン。x 軸から反時計回り）と転がった角（ラジアン） */
  heading: number;
  roll: number;
  moving: boolean;
  since: number;
  /** 最後に押した振り（sweepId） */
  sweep: number;
  /** smoke 用: 押した回数・最後に押した向き（単位ベクトル）・止まるまでの秒（-1 = まだ） */
  pushes: number;
  dirX: number;
  dirZ: number;
  stopSec: number;
  obj: THREE.Object3D | null;
}

/** 武器 id の当たりの強さで押す速さ (m/s。pushScale を掛けた後。層の ON/OFF は見ない) */
export function propRollSpeed(weaponId: string): number {
  return R.pushSpeed * (R.weaponPush[weaponId] ?? R.weaponPushDefault) * Math.max(0, R.pushScale);
}

export class PropRoll {
  private readonly group = new THREE.Group();
  private sceneBarrels: Barrel[] = [];
  /** 今の物（smoke の setTest 中は試験用の点。メッシュなし） */
  barrels: Barrel[] = [];
  private prev: Seg[] | null = null;
  private sweepId = 0;
  private time = 0;

  constructor(scene: THREE.Scene, private player: Player, center: THREE.Vector3, private sweeping: () => boolean, private weaponId: () => string) {
    const barrelMat = new THREE.MeshStandardMaterial({ color: R.barrelColor });
    const crateMat = new THREE.MeshStandardMaterial({ color: R.crateColor });
    // 樽: 横倒し（軸 = 局所 z）。木箱: 立方体
    const barrelGeo = new THREE.CylinderGeometry(R.barrelRadius, R.barrelRadius, R.barrelLength, R.barrelSegments);
    barrelGeo.rotateX(Math.PI / 2);
    const crateGeo = new THREE.BoxGeometry(R.crateSize, R.crateSize, R.crateSize);
    for (const [deg, r, kind] of R.places) {
      const a = THREE.MathUtils.degToRad(deg);
      const x = center.x + Math.cos(a) * r, z = center.z - Math.sin(a) * r;
      const m = kind ? new THREE.Mesh(crateGeo, crateMat) : new THREE.Mesh(barrelGeo, barrelMat);
      this.group.add(m);
      const b = this.newBarrel(x, z, kind, null, m);
      b.heading = a; // 樽の軸は置いた向きに直交（プレイヤーへ転がれる向き）
      this.sceneBarrels.push(b);
    }
    this.barrels = this.sceneBarrels;
    this.reset();
    this.group.visible = layers.isOn(LAYER);
    scene.add(this.group);
    layers.subscribe((id, on) => { if (id === LAYER) { this.group.visible = on; this.reset(); } });
  }

  private newBarrel(x: number, z: number, kind: number, mu: number | null, obj: THREE.Object3D | null): Barrel {
    return { x0: x, z0: z, x, z, vx: 0, vz: 0, kind, mu, heading: 0, roll: 0, moving: false, since: 0, sweep: -1, pushes: 0, dirX: 0, dirZ: 0, stopSec: -1, obj };
  }

  /** 置いた位置・静止に戻し、刃の記録を捨てる */
  reset(): void {
    for (const b of this.barrels) { b.x = b.x0; b.z = b.z0; b.vx = b.vz = 0; b.roll = 0; b.moving = false; this.pose(b); }
    this.prev = null;
  }

  /** smoke 用: 試験用の点（メッシュなし。[x, z, 摩擦（省略 = スライダー）, 種類]）に置き換える。null で元の物へ */
  setTest(points: [number, number, number?, number?][] | null): void {
    this.reset();
    this.barrels = points ? points.map(([x, z, mu, kind]) => this.newBarrel(x, z, kind ?? 0, mu ?? null, null)) : this.sceneBarrels;
    this.reset();
  }

  /** smoke 用: 押した回数・止まるまでの秒を数え直す */
  resetPeaks(): void {
    for (const b of this.barrels) { b.pushes = 0; b.stopSec = -1; }
  }

  /** smoke 用: 見えている物の数（層 OFF なら 0） */
  get visibleCount(): number {
    return this.group.visible ? this.sceneBarrels.length : 0;
  }

  /** 置いた位置からの移動距離 (m) */
  movedOf(b: Barrel): number {
    return Math.hypot(b.x - b.x0, b.z - b.z0);
  }

  /** 減速度 (m/s²) */
  private decel(b: Barrel): number {
    return Math.max(0, b.mu ?? R.friction) * R.gravity * (b.kind ? 1 : R.rollFrictionMul);
  }

  /** シミュレーション step（combat・移動の後。ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    if (!layers.isOn(LAYER)) return;
    this.time += dt;
    // 進めて摩擦で減速（速さが 0 を跨いだら止める）
    for (const b of this.barrels) {
      if (!b.moving) continue;
      const v = Math.hypot(b.vx, b.vz);
      const nv = v - this.decel(b) * dt;
      if (nv <= R.stopSpeed) {
        // 残りの距離（v²/2a のうちこの tick で進む分）だけ進めて止める
        const a = this.decel(b);
        const rest = a > 0 ? Math.min(v * dt, (v * v) / (2 * a)) : v * dt;
        this.advance(b, rest, v);
        b.vx = b.vz = 0; b.moving = false;
        b.stopSec = this.time - b.since;
        continue;
      }
      const s = nv / v;
      b.vx *= s; b.vz *= s;
      this.advance(b, ((v + nv) / 2) * dt, v);
    }
    // 刃で押す（草の揺れと同じ軌跡。溜め・予備動作の刃は覚えない）
    const cur = this.sweeping() ? bladeSegs(this.player) : [];
    const prev = this.prev && this.prev.length === cur.length ? this.prev : null;
    if (cur.length && !this.prev) this.sweepId++;
    this.prev = cur.length ? cur : null;
    if (prev) {
      const yaw = this.player.swordPivot.rotation.y;
      const speed = propRollSpeed(this.weaponId());
      for (const b of this.barrels) {
        if (b.sweep === this.sweepId) continue;
        let best = Infinity; let bi = 0;
        for (let i = 0; i < cur.length; i++) {
          const d = sweptDist(b.x, b.z, prev[i], cur[i]);
          if (d < best) { best = d; bi = i; }
        }
        if (best > R.contactRadius || speed <= 0) continue;
        b.sweep = this.sweepId;
        const [mx, mz] = sweepDir(b.x, b.z, prev[bi], cur[bi], yaw);
        const ml = Math.hypot(mx, mz);
        b.dirX = mx / ml; b.dirZ = mz / ml;
        b.vx += b.dirX * speed; b.vz += b.dirZ * speed;
        if (!b.moving) { b.moving = true; b.since = this.time; b.stopSec = -1; }
        b.pushes++;
      }
    }
    for (const b of this.barrels) this.pose(b);
  }

  /** 今の速度の向きへ dist (m) 進め、樽は進む向きへ向きを変えて転がす */
  private advance(b: Barrel, dist: number, v: number): void {
    if (v <= 0) return;
    const ux = b.vx / v, uz = b.vz / v;
    b.x += ux * dist; b.z += uz * dist;
    b.heading = Math.atan2(-uz, ux);
    if (!b.kind) b.roll += dist / R.barrelRadius;
  }

  /** メッシュを置く。樽は軸（局所 z）を進む向きに直交させ、軸まわりに転がす */
  private pose(b: Barrel): void {
    if (!b.obj) return;
    b.obj.position.set(b.x, b.kind ? R.crateSize / 2 : R.barrelRadius, b.z);
    if (b.kind) { b.obj.quaternion.identity(); return; }
    // 局所 x を進む向きへ（y 回転 = heading）。局所 z（軸）まわりに −roll で前へ転がる
    qYaw.setFromAxisAngle(yAxis, b.heading);
    qRoll.setFromAxisAngle(zAxis, -b.roll);
    b.obj.quaternion.copy(qYaw).multiply(qRoll);
  }
}
