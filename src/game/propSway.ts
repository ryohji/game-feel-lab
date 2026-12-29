// 草の揺れ（PBI-08a1。層 propSway。既定 OFF）: 敵の初期配置の周りにプリミティブ（円錐の葉）の草むらを置き、
// 振りの軌跡から届く距離以内の草を振りの向きに倒し、減衰振動で戻す。当たり・空振りを問わない（刃の位置だけを見る）。
// 軌跡 = 見えている武器の刃の線（柄の端〜先端。二刀は 2 本目も）が前の tick から今の tick までに掃いた四角形を地面へ投影したもの。
// 時間はシミュレーション時間（updateSim。ヒットストップ中は止まる）。見た目だけで、当たり・敵・プレイヤーには触らない。
import * as THREE from 'three';
import { PROP_SWAY as S } from '../tuning';
import { layers } from '../engine/layers';
import type { Player } from './player';
import type { Enemy } from './enemies';
import { drawnHeight, stageOn } from './stage';
import { KIND } from './stageKind';

const LAYER = 'propSway';

interface Tuft {
  x: number;
  z: number;
  /** 倒れた時の最大角（度）と、倒れてからの時間（秒。-1 = 直立） */
  amp: number;
  t: number;
  /** 倒れる向き（ワールド x/z の単位ベクトル） */
  dirX: number;
  dirZ: number;
  /** smoke 用: resetPeaks からの最大角（度）・倒した回数 */
  peak: number;
  pushes: number;
  /** 今の振り（sweepId）で倒した最大角（度） */
  sweep: number;
  sweepAmp: number;
  obj: THREE.Object3D | null;
}

/** 刃の線分: 柄の端 (x, z)・先端 (x, z)・柄の端と先端の高さ y（距離は地面へ投影した x/z で測り、向きの「手元へ戻る分」は 3D で見る） */
export type Seg = [number, number, number, number, number, number];

const v0 = new THREE.Vector3();
const v1 = new THREE.Vector3();
const axis = new THREE.Vector3();
/** 三角形の面積（の 2 倍。m²）がこれ未満なら潰れているとみなす */
const AREA_EPS = 1e-9;
const mRoot = new THREE.Matrix4();
const mTmp = new THREE.Matrix4();
const mTmp2 = new THREE.Matrix4();
const mTwin = new THREE.Matrix4();

/** 2D の点 p と線分 ab の距離 */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const u = l2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * u), pz - (az + dz * u));
}

/** 点 p が三角形 abc の中（辺上を含む）か */
function inTri(px: number, pz: number, ax: number, az: number, bx: number, bz: number, cx: number, cz: number): boolean {
  // 潰れた三角形（刃が動いていない tick）は中を持たない（辺の距離だけで測る）
  if (Math.abs((bx - ax) * (cz - az) - (bz - az) * (cx - ax)) < AREA_EPS) return false;
  const d1 = (px - bx) * (az - bz) - (ax - bx) * (pz - bz);
  const d2 = (px - cx) * (bz - cz) - (bx - cx) * (pz - cz);
  const d3 = (px - ax) * (cz - az) - (cx - ax) * (pz - az);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

/** 刃が前の線分 prev から今の線分 cur まで掃いた四角形と点の距離（中なら 0） */
export function sweptDist(px: number, pz: number, p: Seg, c: Seg): number {
  if (inTri(px, pz, p[0], p[1], p[2], p[3], c[2], c[3]) || inTri(px, pz, p[0], p[1], c[2], c[3], c[0], c[1])) return 0;
  return Math.min(
    segDist(px, pz, p[0], p[1], p[2], p[3]), segDist(px, pz, c[0], c[1], c[2], c[3]),
    segDist(px, pz, p[2], p[3], c[2], c[3]), segDist(px, pz, p[0], p[1], c[0], c[1]),
  );
}

/** 軌跡からの距離 d (m) での最大角（度。層の ON/OFF は見ない。reach 以上は 0） */
export function propSwayAngle(d: number): number {
  if (!(S.reach > 0) || d >= S.reach) return 0;
  return Math.max(0, S.maxAngleDeg) * (1 - Math.max(0, d) / S.reach);
}

/** 見えている刃の線分（地面へ投影。柄の端 → 先端）。武器が見えていなければ空 */
export function bladeSegs(player: Player): Seg[] {
  const pv = player.swordPivot;
  const sword = player.sword;
  if (!pv.visible) return []; // 鞭はしなりの見た目（whipFx）が刃のメッシュを隠すので、回転軸の表示だけを見る
  // matrixWorld は書き換えない（描画前の行列の更新に任せ、層 ON/OFF で他の処理が読む行列を変えない）。局所の位置・回転から組み立てる
  const local = (o: THREE.Object3D, m: THREE.Matrix4) => m.compose(o.position, o.quaternion, o.scale);
  const base = local(player.root, mRoot).multiply(local(pv, mTmp)).multiply(local(sword, mTmp2));
  const half = player.weaponModel.length / 2;
  const out: Seg[] = [];
  const twin = sword.getObjectByName('twin');
  for (const m of [base, twin ? mTwin.copy(base).multiply(local(twin, mTmp)) : null]) {
    if (!m) continue;
    v0.set(-half, 0, 0).applyMatrix4(m);
    v1.set(half, 0, 0).applyMatrix4(m);
    out.push([v0.x, v0.z, v1.x, v1.z, v0.y, v1.y]);
  }
  return out;
}

/** 草・吊り下げ物を押す向き。yaw = 回転軸の y 回転（刃が動いていない時の向き） */
export function sweepDir(px: number, pz: number, p: Seg, c: Seg, yaw: number): [number, number] {
  // 向き: 刃の上で最も近い点（今の線分への射影の割合 u）が tick 間に動いた向き。動いていなければ刃の水平の向き（構え・撃つ向き）
  const dx = c[2] - c[0], dz = c[3] - c[1];
  const l2 = dx * dx + dz * dz;
  const u = l2 > 0 ? Math.max(0, Math.min(1, ((px - c[0]) * dx + (pz - c[1]) * dz) / l2)) : 1;
  let mx = (c[0] + dx * u) - (p[0] + (p[2] - p[0]) * u);
  let mz = (c[1] + dz * u) - (p[1] + (p[3] - p[1]) * u);
  // 刃の向き（3D）に沿って手元へ戻る分（弓・魔法の反動、突きの戻り）は捨てる: 草は振り・突き・撃つ向きにだけ倒れる。
  // 3D で見るのは、頭上を越える縦の振り（ハンマー）では投影した刃が後ろを向き、前への振りを「戻る」と取り違えるため
  const dy = c[5] - c[4];
  const my = (c[4] + dy * u) - (p[4] + (p[5] - p[4]) * u);
  const l3 = l2 + dy * dy;
  const back = l3 > 0 ? Math.min(0, (mx * dx + my * dy + mz * dz) / l3) : 0;
  mx -= back * dx; mz -= back * dz;
  if (Math.hypot(mx, mz) < S.minMove) {
    // 刃の水平の向き（回転軸の y 回転）。投影した刃は頭上の縦の振りで後ろを向くので使わない
    mx = Math.cos(yaw); mz = -Math.sin(yaw);
  }
  return [mx, mz];
}

export class PropSway {
  private readonly group = new THREE.Group();
  private readonly geo: THREE.ConeGeometry;
  private readonly mat: THREE.MeshStandardMaterial;
  private sceneTufts: Tuft[] = [];
  /** 今の草むら（smoke の setTest 中は試験用の点。メッシュなし） */
  tufts: Tuft[] = [];
  /** 前の tick の刃の線分（null = 前の tick は武器が見えていなかった） */
  private prev: Seg[] | null = null;
  /** 振りの通し番号（刃が見えない tick を挟むと次の振り） */
  private sweepId = 0;

  /** sweeping = 刃が振りの最中か（溜め・予備動作・硬直の間は刃を見ない） */
  constructor(scene: THREE.Scene, private player: Player, enemies: Enemy[], private sweeping: () => boolean) {
    this.geo = new THREE.ConeGeometry(S.bladeRadius, S.bladeHeight, S.bladeSegments);
    this.geo.translate(0, S.bladeHeight / 2, 0); // 根元を原点に（倒す回転の中心）
    this.mat = new THREE.MeshStandardMaterial({ color: S.color });
    for (const e of enemies) {
      const ex = e.root.position.x, ez = e.root.position.z;
      for (let i = 0; i < S.tuftsPerEnemy; i++) {
        const a = S.clusterStartAngle + (i / S.tuftsPerEnemy) * Math.PI * 2;
        const x = ex + Math.cos(a) * S.clusterRadius, z = ez - Math.sin(a) * S.clusterRadius;
        const obj = this.makeTuft(i);
        obj.position.set(x, 0, z);
        this.group.add(obj);
        this.sceneTufts.push(this.newTuft(x, z, obj));
      }
    }
    this.tufts = this.sceneTufts;
    this.group.visible = layers.isOn(LAYER);
    scene.add(this.group);
    layers.subscribe((id, on) => { if (id === LAYER) { this.group.visible = on; this.reset(); } });
  }

  private newTuft(x: number, z: number, obj: THREE.Object3D | null): Tuft {
    return { x, z, amp: 0, t: -1, dirX: 1, dirZ: 0, peak: 0, pushes: 0, sweep: -1, sweepAmp: 0, obj };
  }

  /** 葉 S.blades 本を根元の小さな輪に並べ、少し外へ開く（i で向きをずらす） */
  private makeTuft(i: number): THREE.Group {
    const g = new THREE.Group();
    for (let k = 0; k < S.blades; k++) {
      const a = ((k + i * 0.5) / S.blades) * Math.PI * 2;
      const m = new THREE.Mesh(this.geo, this.mat);
      m.position.set(Math.cos(a) * S.bladeSpread, 0, -Math.sin(a) * S.bladeSpread);
      m.rotation.set(-Math.sin(a) * S.bladeLean, 0, -Math.cos(a) * S.bladeLean);
      g.add(m);
    }
    return g;
  }

  /** 直立に戻し、刃の記録を捨てる */
  reset(): void {
    for (const t of this.tufts) { t.amp = 0; t.t = -1; this.pose(t, 0); }
    this.prev = null;
  }

  /** 根元を描いた地面に置く（PBI-75b1b。地形を作った後と、層 swStage の切替で呼ぶ） */
  settle(): void {
    this.mat.color.set(stageOn() ? KIND.tuftColor : S.color); // PBI-75d1a: 草の色は種類ごと
    for (const t of this.sceneTufts) t.obj?.position.setY(drawnHeight(t.x, t.z));
  }

  /** smoke 用: 試験用の点（メッシュなし）に置き換える。null で元の草むらへ */
  setTest(points: [number, number][] | null): void {
    this.reset();
    this.tufts = points ? points.map(([x, z]) => this.newTuft(x, z, null)) : this.sceneTufts;
    this.reset();
  }

  /** smoke 用: 最大角と倒した回数を数え直す */
  resetPeaks(): void {
    for (const t of this.tufts) { t.peak = 0; t.pushes = 0; }
  }

  /** smoke 用: 見えている草むらの数（層 OFF なら 0） */
  get visibleCount(): number {
    return this.group.visible ? this.sceneTufts.length : 0;
  }

  /** 今の角度（度。振動中は負にもなる） */
  angleOf(t: Tuft): number {
    if (t.t < 0) return 0;
    return t.amp * Math.exp(-S.decay * t.t) * Math.cos(2 * Math.PI * S.freq * t.t);
  }

  private blades(): Seg[] {
    return bladeSegs(this.player);
  }

  /** シミュレーション step（combat・移動の後。ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    if (!layers.isOn(LAYER)) return;
    for (const t of this.tufts) {
      if (t.t < 0) continue;
      t.t += dt;
      if (t.t > S.duration) { t.t = -1; t.amp = 0; }
    }
    // 溜め・予備動作の刃は覚えない（振り始めに刃が構えの位置へ跳ぶのを、逆向きの掃きとして数えない）
    const cur = this.sweeping() ? this.blades() : [];
    const prev = this.prev && this.prev.length === cur.length ? this.prev : null;
    if (cur.length && !this.prev) this.sweepId++; // 新しい振り
    this.prev = cur.length ? cur : null;
    if (prev) {
      const yaw = this.player.swordPivot.rotation.y;
      for (const t of this.tufts) {
        let best = Infinity; let bi = 0;
        for (let i = 0; i < cur.length; i++) {
          const d = sweptDist(t.x, t.z, prev[i], cur[i]);
          if (d < best) { best = d; bi = i; }
        }
        const amp = propSwayAngle(best);
        // 1 回の振りでは、それまでより近づいた tick だけ倒し直す（刃が留まって触れ続けても、最後の tick の向きで上書きしない）
        if (t.sweep !== this.sweepId) { t.sweep = this.sweepId; t.sweepAmp = 0; }
        if (amp <= t.sweepAmp || amp <= Math.abs(this.angleOf(t))) continue;
        t.sweepAmp = amp;
        const [mx, mz] = sweepDir(t.x, t.z, prev[bi], cur[bi], yaw);
        const ml = Math.hypot(mx, mz);
        t.dirX = mx / ml; t.dirZ = mz / ml;
        t.amp = amp; t.t = 0; t.pushes++;
        t.peak = Math.max(t.peak, amp);
      }
    }
    for (const t of this.tufts) this.pose(t, this.angleOf(t));
  }

  /** 草むらを向き (dirX, dirZ) へ deg 度倒す（軸 = 上 × 向き） */
  private pose(t: Tuft, deg: number): void {
    if (!t.obj) return;
    axis.set(t.dirZ, 0, -t.dirX);
    t.obj.quaternion.setFromAxisAngle(axis, THREE.MathUtils.degToRad(deg));
  }
}
