// 吊り下げ物の揺れ（PBI-08a2。層 propHang。既定 OFF）: プレイヤーの初期位置の周りに柱から吊るしたランタンを置き、
// 振りの軌跡（草の揺れ propSway と同じ「刃の線が tick 間に掃いた四角形」）からの距離で、2 次元の振り子として揺らす。
// 刃が当たる（hitRadius 以内）と大きく、風圧だけ（windReach 以内）なら小さく。押す向きは草と同じ（刃の動く向き）。
// 距離は高さも見る（PBI-08a3: 刃の高さとランタンの高さの差が heightReach を超えた分を縦の隔たりとして足す）。
// 急降下（PBI-08a4。層 jumpSlam）: 急降下中は構えた刃の高さが落ちた範囲（x/z は武器の長さを超えた分）で同じように押し、着地の叩きつけは足元（着弾の高さ）から
// x/z が JUMP_SLAM.radius × slamImpactRadiusScale を超えた分と高さの差（heightReach を引いた分）の √ で同じ押す強さの式に通し、外向きに押す。
// 時間はシミュレーション時間（updateSim。ヒットストップ中は止まる）。見た目だけで、当たり・敵・プレイヤーには触らない。
import * as THREE from 'three';
import { PROP_HANG as H, JUMP_SLAM } from '../tuning';
import { layers } from '../engine/layers';
import { bladeSegs, sweepDir, sweptDist, type Seg } from './propSway';
import type { Player } from './player';
import { drawnHeight } from './stage';

const LAYER = 'propHang';
const axis = new THREE.Vector3();

interface Lantern {
  /** ランタン（吊り点の真下）の x/z と、静止したランタンの中心の高さ y (m。PBI-08a3) */
  x: number;
  z: number;
  y: number;
  /** 振れ角ベクトル（度。x/z の向きへ振れた量）と角速度（度/s） */
  ax: number;
  az: number;
  vx: number;
  vz: number;
  /** 揺れている間 true。動き出したシミュレーション時刻 (s) */
  moving: boolean;
  since: number;
  /** 今の振り（sweepId）で押した最大の強さ（度） */
  sweep: number;
  sweepAmp: number;
  /** smoke 用: resetPeaks からの最大振れ角（度）・押した回数・最後に止まるまでにかかった秒（-1 = まだ止まっていない／押されていない） */
  peak: number;
  pushes: number;
  stopSec: number;
  /** 揺らす吊り点（null = 試験用の点） */
  obj: THREE.Object3D | null;
}

/** 静止したランタンの中心の高さ (m): 吊り点から紐の長さとランタンの半分の高さだけ下 */
export function propHangRestY(): number {
  return H.pivotY - H.ropeLength - H.lanternHeight / 2;
}

/**
 * PBI-08a3: 高さを入れた距離 (m)。d = 地面へ投影した軌跡からの距離、y = ランタンの高さ、p/c = 前/今の刃の線分（i 番目）。
 * 刃の上でランタンに最も近い点（今の線分へ射影した割合 u）の、tick 間に通った高さの範囲 [前, 今] とランタンの高さの差から
 * heightReach を引いた分（負は 0）を縦の隔たりとし、√(d² + 隔たり²)。隔たりが 0（地上の振り）なら d そのまま
 */
export function propHangDist(d: number, x: number, z: number, y: number, p: Seg, c: Seg): number {
  const dx = c[2] - c[0], dz = c[3] - c[1];
  const l2 = dx * dx + dz * dz;
  const u = l2 > 0 ? Math.max(0, Math.min(1, ((x - c[0]) * dx + (z - c[1]) * dz) / l2)) : 0;
  const yc = c[4] + (c[5] - c[4]) * u, yp = p[4] + (p[5] - p[4]) * u;
  const dy = y < Math.min(yc, yp) ? Math.min(yc, yp) - y : y > Math.max(yc, yp) ? y - Math.max(yc, yp) : 0;
  const gap = Math.max(0, dy - Math.max(0, H.heightReach));
  return gap > 0 ? Math.hypot(d, gap) : d;
}

/** 軌跡からの距離 d (m) で押す強さ（度。ampScale を掛ける前。層の ON/OFF は見ない） */
export function propHangPush(d: number): number {
  if (d <= H.hitRadius) return H.hitAngleDeg;
  if (!(H.windReach > H.hitRadius) || d >= H.windReach) return 0;
  return H.windAngleDeg * (1 - (d - H.hitRadius) / (H.windReach - H.hitRadius));
}

export class PropHang {
  private readonly group = new THREE.Group();
  private sceneLanterns: Lantern[] = [];
  /** 吊り下げ物ごとの柱・腕・吊り点（柱の根元の地面の高さに合わせて一緒に上げる。PBI-75b1b） */
  private stands: { pole: THREE.Mesh; arm: THREE.Mesh; pivot: THREE.Group; lantern: Lantern }[] = [];
  /** 今のランタン（smoke の setTest 中は試験用の点。メッシュなし） */
  lanterns: Lantern[] = [];
  private prev: Seg[] | null = null;
  private sweepId = 0;
  /** シミュレーション時刻 (s。層 ON の間だけ進む) */
  private time = 0;
  /** 着地の叩きつけ（次の updateSim で押す。PBI-08a4）: 着弾点と落差 (m) */
  private impact: { x: number; y: number; z: number; drop: number } | null = null;
  /** smoke 用: 急降下中の刃だけ／叩きつけだけで押す（'' = 両方） */
  only: '' | 'descent' | 'impact' = '';
  /** 急降下中の前 tick の構えた刃の高さ (m。急降下していなければ null) */
  private slamPrevY: number | null = null;

  constructor(scene: THREE.Scene, private player: Player, center: THREE.Vector3, private sweeping: () => boolean, private slamming: () => boolean = () => false) {
    const poleMat = new THREE.MeshStandardMaterial({ color: H.poleColor });
    const lampMat = new THREE.MeshStandardMaterial({ color: H.lanternColor, emissive: H.lanternEmissive });
    const poleGeo = new THREE.CylinderGeometry(H.poleRadius, H.poleRadius, H.pivotY, H.lanternSegments);
    poleGeo.translate(0, H.pivotY / 2, 0);
    const armGeo = new THREE.BoxGeometry(H.armLength, H.poleRadius * 2, H.poleRadius * 2);
    armGeo.translate(H.armLength / 2, 0, 0);
    const ropeGeo = new THREE.CylinderGeometry(H.ropeRadius, H.ropeRadius, H.ropeLength, H.lanternSegments);
    ropeGeo.translate(0, -H.ropeLength / 2, 0);
    const lampGeo = new THREE.CylinderGeometry(H.lanternRadius, H.lanternRadius, H.lanternHeight, H.lanternSegments);
    lampGeo.translate(0, -H.ropeLength - H.lanternHeight / 2, 0);
    for (const [deg, r] of H.places) {
      const a = THREE.MathUtils.degToRad(deg);
      const ux = Math.cos(a), uz = -Math.sin(a);
      const x = center.x + ux * r, z = center.z + uz * r;
      // 柱は吊り点から外へ armLength。腕は柱の上から吊り点へ
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(x + ux * H.armLength, 0, z + uz * H.armLength);
      const arm = new THREE.Mesh(armGeo, poleMat);
      arm.position.set(x + ux * H.armLength, H.pivotY, z + uz * H.armLength);
      arm.rotation.y = a + Math.PI; // +x の腕を吊り点の向き（内向き）へ
      const pivot = new THREE.Group();
      pivot.position.set(x, H.pivotY, z);
      pivot.add(new THREE.Mesh(ropeGeo, poleMat), new THREE.Mesh(lampGeo, lampMat));
      this.group.add(pole, arm, pivot);
      const lantern = this.newLantern(x, z, propHangRestY(), pivot);
      this.sceneLanterns.push(lantern);
      this.stands.push({ pole, arm, pivot, lantern });
    }
    this.lanterns = this.sceneLanterns;
    this.group.visible = layers.isOn(LAYER);
    scene.add(this.group);
    layers.subscribe((id, on) => { if (id === LAYER) { this.group.visible = on; this.reset(); } });
  }

  private newLantern(x: number, z: number, y: number, obj: THREE.Object3D | null): Lantern {
    return { x, z, y, ax: 0, az: 0, vx: 0, vz: 0, moving: false, since: 0, sweep: -1, sweepAmp: 0, peak: 0, pushes: 0, stopSec: -1, obj };
  }

  /** 柱の根元を描いた地面に置き、腕・吊り点・ランタンの高さも同じだけ上げる（PBI-75b1b。地形を作った後と、層 swStage の切替で呼ぶ） */
  settle(): void {
    for (const { pole, arm, pivot, lantern } of this.stands) {
      const y = drawnHeight(pole.position.x, pole.position.z);
      pole.position.y = y;
      arm.position.y = pivot.position.y = y + H.pivotY;
      lantern.y = y + propHangRestY();
    }
  }

  /** 静止に戻し、刃の記録を捨てる */
  reset(): void {
    for (const l of this.lanterns) { l.ax = l.az = l.vx = l.vz = 0; l.moving = false; this.pose(l); }
    this.prev = null;
    this.impact = null;
    this.slamPrevY = null;
  }

  /** 急降下のまま着地した（PBI-08a4）: 着弾点（足元）と落差 (m)。層 OFF なら覚えない */
  slamLand(x: number, y: number, z: number, drop: number): void {
    if (layers.isOn(LAYER)) this.impact = { x, y, z, drop };
  }

  /** 着弾点からの距離 (m。PBI-08a4): x/z は叩きつけの半径を超えた分、高さは差から slamImpactHeightReach を引いた分（PBI-08a5。S050 は heightReach） */
  static impactDist(l: { x: number; z: number; y: number }, ix: number, iy: number, iz: number): number {
    const dh = Math.max(0, Math.hypot(l.x - ix, l.z - iz) - JUMP_SLAM.radius * Math.max(0, H.slamImpactRadiusScale));
    const gap = Math.max(0, Math.abs(l.y - iy) - Math.max(0, H.slamImpactHeightReach));
    return gap > 0 ? Math.hypot(dh, gap) : dh;
  }

  /** 叩きつけの強さの倍率（PBI-08a4）: 落差 0 で slamImpactMinScale、slamImpactFullDrop (m) 以上で 1。それに slamImpactBoost を掛ける（PBI-08a5） */
  static impactScale(drop: number): number {
    const k = H.slamImpactFullDrop > 0 ? Math.min(1, Math.max(0, drop) / H.slamImpactFullDrop) : 1;
    return (H.slamImpactMinScale + (1 - H.slamImpactMinScale) * k) * Math.max(0, H.slamImpactBoost);
  }

  /** smoke 用: 試験用の点（メッシュなし。[x, z] か [x, z, 高さ]。高さを省くと静止したランタンの高さ）に置き換える。null で元のランタンへ */
  setTest(points: ([number, number] | [number, number, number])[] | null): void {
    this.reset();
    this.lanterns = points ? points.map(([x, z, y]) => this.newLantern(x, z, y ?? propHangRestY(), null)) : this.sceneLanterns;
    this.reset();
  }

  /** smoke 用: 最大振れ角・押した回数・止まるまでの秒を数え直す */
  resetPeaks(): void {
    for (const l of this.lanterns) { l.peak = 0; l.pushes = 0; l.stopSec = -1; }
  }

  /** smoke 用: 見えているランタンの数（層 OFF なら 0） */
  get visibleCount(): number {
    return this.group.visible ? this.sceneLanterns.length : 0;
  }

  /** 今の振れ角（度。向きを問わない大きさ） */
  angleOf(l: Lantern): number {
    return Math.hypot(l.ax, l.az);
  }

  /** 固有角振動数 ω0 (rad/s) */
  private get omega(): number {
    return Math.sqrt(H.gravity / H.ropeLength);
  }

  /** シミュレーション step（combat・移動の後。ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    if (!layers.isOn(LAYER)) return;
    this.time += dt;
    const w = this.omega;
    // 振り子を進める（半陰的オイラー）。振幅が stopDeg 未満になったら止める
    for (const l of this.lanterns) {
      if (!l.moving) continue;
      l.vx += (-w * w * l.ax - H.damping * l.vx) * dt;
      l.vz += (-w * w * l.az - H.damping * l.vz) * dt;
      l.ax += l.vx * dt; l.az += l.vz * dt;
      l.peak = Math.max(l.peak, this.angleOf(l));
      if (this.amplitude(l) < H.stopDeg) {
        l.ax = l.az = l.vx = l.vz = 0; l.moving = false;
        l.stopSec = this.time - l.since;
      }
    }
    // 刃で押す（草の揺れと同じ軌跡。溜め・予備動作の刃は覚えない）
    const imp = this.impact;
    this.impact = null;
    const cur = this.sweeping() ? bladeSegs(this.player) : [];
    const prev = this.prev && this.prev.length === cur.length ? this.prev : null;
    if (cur.length && !this.prev) this.sweepId++;
    this.prev = cur.length ? cur : null;
    if (prev) {
      const yaw = this.player.swordPivot.rotation.y;
      for (const l of this.lanterns) {
        let best = Infinity; let bi = 0;
        for (let i = 0; i < cur.length; i++) {
          const d = propHangDist(sweptDist(l.x, l.z, prev[i], cur[i]), l.x, l.z, l.y, prev[i], cur[i]);
          if (d < best) { best = d; bi = i; }
        }
        const [mx, mz] = sweepDir(l.x, l.z, prev[bi], cur[bi], yaw);
        this.push(l, propHangPush(best) * Math.max(0, H.ampScale), mx, mz);
      }
    }
    const yaw = this.player.swordPivot.rotation.y;
    // 急降下中（PBI-08a4）: 刃のメッシュは振りの間しか出ないので、構えた刃の高さ（足元 + 回転軸の高さ）が tick 間に落ちた範囲と、
    // x/z はプレイヤーから武器の長さ × slamDescentReachScale を超えた分で距離を測る。急降下 1 回で 1 回（着地した tick の落ちた分も含む）
    const descending = H.slamDescent && this.only !== 'impact' && (this.slamming() || imp !== null);
    if (descending) {
      const p = this.player.position;
      const by = p.y + this.player.swordPivot.position.y;
      if (this.slamPrevY === null) { this.sweepId++; this.slamPrevY = by; }
      const lo = Math.min(by, this.slamPrevY), hi = Math.max(by, this.slamPrevY);
      const reach = this.player.weaponModel.length * Math.max(0, H.slamDescentReachScale);
      for (const l of this.lanterns) {
        const dh = Math.max(0, Math.hypot(l.x - p.x, l.z - p.z) - reach);
        const gap = Math.max(0, (l.y < lo ? lo - l.y : l.y > hi ? l.y - hi : 0) - Math.max(0, H.heightReach));
        let mx = l.x - p.x, mz = l.z - p.z;
        if (Math.hypot(mx, mz) === 0) { mx = Math.sin(yaw); mz = Math.cos(yaw); }
        this.push(l, propHangPush(gap > 0 ? Math.hypot(dh, gap) : dh) * Math.max(0, H.ampScale), mx, mz);
      }
      this.slamPrevY = by;
    } else this.slamPrevY = null;
    // 着地の叩きつけ（PBI-08a4）: 新しい 1 回として、着弾点から外向きに
    if (imp && H.slamImpact && this.only !== 'descent') {
      this.sweepId++;
      const s = PropHang.impactScale(imp.drop) * Math.max(0, H.ampScale);
      for (const l of this.lanterns) {
        let mx = l.x - imp.x, mz = l.z - imp.z;
        if (Math.hypot(mx, mz) === 0) { mx = Math.sin(yaw); mz = Math.cos(yaw); }
        this.push(l, propHangPush(PropHang.impactDist(l, imp.x, imp.y, imp.z)) * s, mx, mz);
      }
    }
    for (const l of this.lanterns) this.pose(l);
  }

  /** 今の 1 回（sweepId）で強さ push（度）・向き (mx, mz) に押す。それまでの最大を超えた分だけ角速度を足す（刃が触れ続けても押し続けない） */
  private push(l: Lantern, push: number, mx: number, mz: number): void {
    const w = this.omega;
    if (l.sweep !== this.sweepId) { l.sweep = this.sweepId; l.sweepAmp = 0; }
    if (push <= l.sweepAmp) return;
    const add = push - l.sweepAmp;
    l.sweepAmp = push;
    const ml = Math.hypot(mx, mz);
    l.vx += (mx / ml) * add * w; l.vz += (mz / ml) * add * w;
    // 振幅の頭打ち（角速度を縮める）
    const a = this.amplitude(l);
    if (a > H.maxAngleDeg) {
      const vmax2 = (H.maxAngleDeg ** 2 - Math.min(H.maxAngleDeg ** 2, l.ax * l.ax + l.az * l.az)) * w * w;
      const s = Math.sqrt(vmax2 / (l.vx * l.vx + l.vz * l.vz));
      l.vx *= s; l.vz *= s;
    }
    if (!l.moving) { l.moving = true; l.since = this.time; l.stopSec = -1; }
    l.pushes++;
  }

  /** 振幅相当（度）: √(θ² + (θ'/ω0)²)。減衰があれば単調に減る */
  private amplitude(l: Lantern): number {
    const w = this.omega;
    return Math.sqrt(l.ax * l.ax + l.az * l.az + (l.vx * l.vx + l.vz * l.vz) / (w * w));
  }

  /** 吊り点を回し、ランタンを (ax, az) の向きへ振る（軸 = (−az, 0, ax)。下向きの紐が +θ の向きへ動く） */
  private pose(l: Lantern): void {
    if (!l.obj) return;
    const a = this.angleOf(l);
    if (a <= 0) { l.obj.quaternion.identity(); return; }
    axis.set(-l.az / a, 0, l.ax / a);
    l.obj.quaternion.setFromAxisAngle(axis, THREE.MathUtils.degToRad(a));
  }
}
