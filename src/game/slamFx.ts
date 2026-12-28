// ハンマー縦叩きつけの見せ方（PBI-53 / 53b）。層 swWeapon の部品（slamTrail / slamShadow / slamSideCam）。
// 実効 ON = 層 swWeapon ON かつ部品 ON かつ今の段が slam（combat.slamPreview が null でない）。シミュレーションには触らない（見た目だけ）。
// slamTrail: 振り下ろしの間、描画フレームごとに柄先のワールド位置をサンプルし、2 枚のリボン（頂点アルファ付き・加算合成）で描く:
//   縦の帯 = 柄先〜柄の根元側 trailWidth（横から見た弧）、横の帯 = 頭の幅方向に ±trailSideWidth/2（俯瞰で通り道が帯に見える）。
//   実時間で古いものから消える。新しい振り下ろしで前の残りと繋げない。
// slamShadow: 溜め〜振り下ろしの間、頭の真下の地面に影（高いほど大きく薄い）、着弾点に判定の円の予兆円（縁 + 振り下ろした割合で満ちる中の円）。
// PBI-53b: 俯瞰で軌跡が頭に隠れないよう、外端を柄先より外へ伸ばし（trailOuterExtend）、横の帯を頭の幅方向へずらし（trailSideShift）、
//   全体を上へ持ち上げる（trailLift。俯瞰のカメラ側なので頭より手前に描かれる）。0/0/0 で S021 の位置。
// slamSideCam（既定 OFF。層 swCamera も ON の時だけ。PBI-76）: 振り下ろし中だけカメラを右方向へ sideCamOffset 寄せ、向きを肩へ向け直す（プレイヤーは画面の同じ位置）。
//   removeCamera / applyCamera で前フレームの分を外してから掛け直す（衝撃波の沈み込みと同じ作法）。
// 値はすべて tuning.ts の HAMMER_SLAM_FX。部品 OFF・層 OFF で即消す。
// PBI-53c: 大剣の短押し=縦斬り（層 swWeapon の slam）にも同じ軌跡・影・予兆円を付ける。
//   寸法（軌跡の幅・横の帯・外への伸び・ずらし・持ち上げ・影の半径）は GREATSWORD_SLAM_FX で上書き、強さ・寿命・色・不透明度はハンマーと共用。横寄りカメラはハンマーだけ。
import * as THREE from 'three';
import { GREATSWORD_SLAM_FX as G, HAMMER_SLAM_FX as F, HAMMER_SLAM_FX_PARTS, type HammerSlamFxPart } from '../tuning';
import { layers } from '../engine/layers';
import { layOnStage, stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';
import type { WeaponModel } from '../weapons/types';

const LAYER = 'swWeapon';
const CAMERA_LAYER = 'swCamera';

/** 武器ごとに上書きする寸法（PBI-53c） */
type Dims = Pick<typeof F, 'trailWidth' | 'trailSideWidth' | 'trailOuterExtend' | 'trailSideShift' | 'trailLift' | 'shadowRadius' | 'ringWidth'>;

export interface SlamPreview {
  x: number;
  z: number;
  radius: number;
  progress: number;
  swinging: boolean;
}

interface Sample {
  /** 縦の帯の両端（柄先・根元側）と横の帯の両端（頭の幅方向）のワールド位置 */
  pts: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
  age: number;
}

/** 頂点アルファ付きの帯 1 本（2 頂点 × サンプル数） */
class Strip {
  readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly col: Float32Array;

  constructor(scene: THREE.Scene, max: number) {
    this.pos = new Float32Array(max * 2 * 3);
    this.col = new Float32Array(max * 2 * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < max - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** i 番目の頂点（加算合成なので RGB にもアルファを掛ける） */
  write(i: number, p: THREE.Vector3, c: THREE.Color, a: number): void {
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.col[i * 4] = c.r * a; this.col[i * 4 + 1] = c.g * a; this.col[i * 4 + 2] = c.b * a; this.col[i * 4 + 3] = a;
  }

  /** n サンプル分を描く（n < 2 なら隠す） */
  commit(n: number): void {
    this.geo.setDrawRange(0, n < 2 ? 0 : (n - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.mesh.visible = n >= 2;
  }
}

/** 床に寝かせた平面（最初は隠す・不透明度 0）。叩きつけの輪（PBI-19b2。jumpSlamRing.ts）も使う */
export function flatMesh(scene: THREE.Scene, geo: THREE.BufferGeometry, color: number): THREE.Mesh {
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.visible = false;
  scene.add(m);
  return m;
}

const tmp = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class SlamFx {
  private readonly parts = new Map<HammerSlamFxPart, boolean>(
    (Object.keys(HAMMER_SLAM_FX_PARTS) as HammerSlamFxPart[]).map((k) => [k, HAMMER_SLAM_FX_PARTS[k].defaultOn]),
  );
  private samples: Sample[] = [];
  private wasSwinging = false;
  private readonly radial: Strip;
  private readonly side: Strip;
  private readonly color = new THREE.Color();
  private readonly shadow: THREE.Mesh;
  private readonly shadowFlat: THREE.Quaternion;
  private readonly ring: THREE.Mesh;
  private readonly fill: THREE.Mesh;
  private ringWidth = -1;
  /** smoke 用: 直近の描画での影の半径・予兆円の中の割合（見えていなければ 0） */
  shadowRadius = 0;
  fillRatio = 0;
  /** slamSideCam の寄りの重み（0〜1）と、カメラに掛けている位置ずれ・回転 */
  private sideW = 0;
  private sideOn = false;
  private readonly camOff = new THREE.Vector3();
  private readonly camRot = new THREE.Quaternion();
  private readonly camRotInv = new THREE.Quaternion();
  private readonly v0 = new THREE.Vector3();
  private readonly v1 = new THREE.Vector3();
  /** smoke 用: 直近に掛けた横寄りの量 (m) */
  sideCamAmount = 0;

  constructor(scene: THREE.Scene, private readonly pivot: THREE.Object3D, private readonly model: () => WeaponModel,
    private readonly preview: () => SlamPreview | null, private readonly weaponId: () => string = () => '') {
    this.radial = new Strip(scene, F.trailMaxSamples);
    this.side = new Strip(scene, F.trailMaxSamples);

    const flat = (geo: THREE.BufferGeometry, color: number): THREE.Mesh => flatMesh(scene, geo, color);
    this.shadow = flat(new THREE.CircleGeometry(1, F.segments), F.shadowColor);
    this.shadowFlat = this.shadow.quaternion.clone();
    this.fill = drapeOnStage(flat(new THREE.CircleGeometry(1, F.segments), F.ringColor));
    this.ring = drapeOnStage(flat(new THREE.RingGeometry(1, 1, F.segments), F.ringColor));
    layers.subscribe((id, on) => {
      if (id === LAYER && !on) this.clear();
      // カメラは swCamera の OFF で基準へ置き直される（CameraView）ので、掛けた分は外さずに忘れる
      if (id === CAMERA_LAYER && !on) { this.sideOn = false; this.sideW = 0; this.forgetCamera(); }
    });
  }

  ids(): HammerSlamFxPart[] { return [...this.parts.keys()]; }
  /** 部品自体の切替状態（層の状態は含まない） */
  partOn(p: HammerSlamFxPart): boolean { return this.parts.get(p) ?? false; }
  /** 大剣を持っているか（PBI-53c） */
  private get great(): boolean { return this.weaponId() === G.weaponId; }
  /** 今の武器の寸法（大剣は GREATSWORD_SLAM_FX で上書き） */
  private dims(): Dims { return this.great ? G : F; }
  /** 実効 ON（今の武器の層 ON かつ部品 ON。横寄りカメラはハンマーだけで、層 swCamera も ON の時だけ） */
  isOn(p: HammerSlamFxPart): boolean {
    if (p === 'slamSideCam' && (this.great || !layers.isOn(CAMERA_LAYER))) return false;
    return layers.isOn(LAYER) && this.partOn(p);
  }
  toggle(p: HammerSlamFxPart): void {
    this.parts.set(p, !this.partOn(p));
    if (!this.partOn(p)) this.clear(p);
  }

  /** 生きている軌跡のサンプル数（smoke 用） */
  get trailSamples(): number { return this.samples.length; }
  /** 影・予兆円が見えているか（smoke 用） */
  get shadowVisible(): boolean { return this.shadow.visible && this.ring.visible; }

  /** 実時間 dt（秒）で軌跡を進め、今の振り下ろし・影・予兆円を更新する。freeze 中は加齢しない */
  update(dt: number, freeze = false): void {
    const pv = this.preview();
    this.updateTrail(dt, freeze, pv);
    this.updateShadow(pv);
    this.sideOn = this.isOn('slamSideCam');
    const target = this.sideOn && !!pv?.swinging && this.pivot.visible ? 1 : 0;
    if (!this.sideOn) this.sideW = 0;
    else if (!freeze) {
      const t = target > this.sideW ? F.sideCamInTime : F.sideCamOutTime;
      const step = dt / Math.max(t, Number.EPSILON);
      this.sideW = target > this.sideW ? Math.min(target, this.sideW + step) : Math.max(target, this.sideW - step);
    }
  }

  /** 前フレームの横寄りを外す（視点・シェイクの更新より先に呼ぶ） */
  removeCamera(camera: THREE.Camera): void {
    if (this.camOff.lengthSq() === 0 && this.camRot.w === 1) return;
    camera.quaternion.premultiply(this.camRotInv);
    camera.position.sub(this.camOff);
    this.forgetCamera();
  }

  private forgetCamera(): void {
    this.camOff.set(0, 0, 0);
    this.camRot.identity();
    this.camRotInv.identity();
  }

  /** 横寄りを掛ける（視点・シェイクの更新の後に呼ぶ）。部品 OFF・層 OFF・重み 0 なら何もしない */
  applyCamera(camera: THREE.Camera): void {
    this.removeCamera(camera);
    const off = this.sideOn ? this.sideW * F.sideCamOffset : 0;
    this.sideCamAmount = off;
    if (off === 0) return;
    // カメラの右方向（水平）へ寄せ、肩（pivot）が画面の同じ位置に残るよう向きを回す
    this.camOff.set(1, 0, 0).applyQuaternion(camera.quaternion).projectOnPlane(UP).normalize().multiplyScalar(off);
    this.pivot.getWorldPosition(tmp);
    this.v0.subVectors(tmp, camera.position).normalize();
    this.v1.copy(camera.position).add(this.camOff);
    this.v1.subVectors(tmp, this.v1).normalize();
    this.camRot.setFromUnitVectors(this.v0, this.v1);
    this.camRotInv.copy(this.camRot).invert();
    camera.position.add(this.camOff);
    camera.quaternion.premultiply(this.camRot);
  }

  /** smoke 用: 頭（柄先）・最新の軌跡（縦の帯の外端・横の帯の中心）・影・予兆円の中心のワールド位置（無ければ null） */
  debugPoints(): Record<string, [number, number, number] | null> {
    const m = this.model();
    this.pivot.updateWorldMatrix(true, false);
    const head = this.pivot.localToWorld(tmp.set(m.handleOffset + m.length, 0, 0)).toArray() as [number, number, number];
    const s = this.samples[this.samples.length - 1];
    const mid = s ? s.pts[2].clone().add(s.pts[3]).multiplyScalar(0.5).toArray() as [number, number, number] : null;
    return {
      head,
      trailTip: s ? s.pts[0].toArray() as [number, number, number] : null,
      trailSide: mid,
      shadow: this.shadow.visible ? this.shadow.position.toArray() as [number, number, number] : null,
      ring: this.ring.visible ? this.ring.position.toArray() as [number, number, number] : null,
    };
  }

  private updateTrail(dt: number, freeze: boolean, pv: SlamPreview | null): void {
    if (!this.isOn('slamTrail')) { if (this.samples.length || this.radial.mesh.visible || this.side.mesh.visible) this.clear('slamTrail'); this.wasSwinging = false; return; }
    if (!freeze) for (const s of this.samples) s.age += dt;
    while (this.samples.length && this.samples[0].age >= F.trailLife) this.samples.shift();
    const swinging = !!pv?.swinging && this.pivot.visible;
    if (swinging && !this.wasSwinging) this.samples.length = 0; // 新しい振り下ろし: 前の残りと繋げない
    if (swinging) this.addSample();
    this.wasSwinging = swinging;
    this.rebuild();
  }

  private addSample(): void {
    const m = this.model();
    const d = this.dims();
    const tip = m.handleOffset + m.length;
    const inner = tip - Math.min(d.trailWidth, tip);
    const outer = tip + d.trailOuterExtend;
    const hw = d.trailSideWidth / 2;
    const sh = d.trailSideShift;
    this.pivot.updateWorldMatrix(true, false);
    const pts = [new THREE.Vector3(outer, 0, 0), new THREE.Vector3(inner, 0, 0), new THREE.Vector3(outer, 0, sh - hw), new THREE.Vector3(outer, 0, sh + hw)]
      .map((v) => { const w = this.pivot.localToWorld(v); w.y += d.trailLift; return w; }) as Sample['pts'];
    const last = this.samples[this.samples.length - 1];
    if (last && last.pts[0].equals(pts[0])) { last.age = 0; return; } // 止まっている間は重ねない
    if (this.samples.length >= F.trailMaxSamples) this.samples.shift();
    this.samples.push({ pts, age: 0 });
  }

  private rebuild(): void {
    const n = this.samples.length;
    this.color.setHex(F.trailColor);
    const k = Math.max(0, F.strength);
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const a = Math.min(1, k * F.trailAlpha * Math.pow(Math.max(0, 1 - s.age / F.trailLife), F.trailFadePower));
      this.radial.write(i * 2, s.pts[1], this.color, a * F.trailInnerAlphaScale);
      this.radial.write(i * 2 + 1, s.pts[0], this.color, a);
      this.side.write(i * 2, s.pts[2], this.color, a * F.trailSideAlphaScale);
      this.side.write(i * 2 + 1, s.pts[3], this.color, a * F.trailSideAlphaScale);
    }
    this.radial.commit(n);
    this.side.commit(n);
  }

  private updateShadow(pv: SlamPreview | null): void {
    if (!pv || !this.isOn('slamShadow')) { this.hideShadow(); return; }
    const k = Math.max(0, F.strength);
    // 影: 頭（柄先）の真下。高いほど大きく薄い
    const m = this.model();
    this.pivot.updateWorldMatrix(true, false);
    this.pivot.localToWorld(tmp.set(m.handleOffset + m.length, 0, 0));
    const ground = stageHeight(tmp.x, tmp.z);
    const h = Math.max(0, tmp.y - ground);
    const r = this.dims().shadowRadius * (1 + F.shadowGrowPerMeter * h);
    const fade = 1 - (1 - F.shadowMinAlphaRatio) * Math.min(1, h / Math.max(F.shadowFadeHeight, Number.EPSILON));
    this.shadow.position.set(tmp.x, ground + F.shadowHeight, tmp.z);
    layOnStage(this.shadow, this.shadowFlat, tmp.x, tmp.z);
    this.shadow.scale.setScalar(r);
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * F.shadowAlpha * fade);
    this.shadow.visible = this.pivot.visible;
    this.shadowRadius = this.shadow.visible ? r : 0;
    // 予兆円: 着弾点に判定の円。縁は溜め中 → 着弾直前で濃く、中は振り下ろした割合で満ちる
    const rw = this.dims().ringWidth;
    if (this.ringWidth !== rw || this.ring.scale.x !== pv.radius) {
      const inner = Math.max(0, 1 - rw / Math.max(pv.radius, Number.EPSILON));
      this.ring.geometry.dispose();
      this.ring.geometry = new THREE.RingGeometry(inner, 1, F.segments);
      this.ringWidth = rw;
    }
    const ringY = stageHeight(pv.x, pv.z) + F.ringHeight;
    this.ring.position.set(pv.x, ringY, pv.z);
    this.ring.scale.setScalar(pv.radius);
    (this.ring.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * (F.ringAlphaStart + (F.ringAlphaEnd - F.ringAlphaStart) * pv.progress));
    this.ring.visible = true;
    const fr = pv.radius * pv.progress;
    this.fill.position.set(pv.x, ringY, pv.z);
    this.fill.scale.setScalar(Math.max(fr, Number.EPSILON));
    (this.fill.material as THREE.MeshBasicMaterial).opacity = Math.min(1, k * F.fillAlpha);
    this.fill.visible = fr > 0;
    this.fillRatio = pv.progress;
  }

  private hideShadow(): void {
    this.shadow.visible = false;
    this.ring.visible = false;
    this.fill.visible = false;
    this.shadowRadius = 0;
    this.fillRatio = 0;
  }

  clear(p?: HammerSlamFxPart): void {
    if (!p || p === 'slamTrail') {
      this.samples.length = 0;
      this.wasSwinging = false;
      this.rebuild();
    }
    if (!p || p === 'slamShadow') this.hideShadow();
  }
}
