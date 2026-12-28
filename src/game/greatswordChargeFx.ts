// 大剣の突撃の見せ方（PBI-47b）。層 swWeapon の部品（gcUpperArc / gcAirMark / gcLaunchLift）。大剣の突撃（SpearCharge mode 'skewer'）だけ。
// gcUpperArc: 切り上げた瞬間、到達点に突撃の向きの縦の面で弧（前の下 → 上。後ろ = 振り始めほど薄い）を出し、arcLife 秒で薄れる。見た目だけ。
// gcAirMark: 打ち上げた敵の真下に影（高いほど小さく薄い）と、地面から敵の足元までの縦の線。見た目だけ。
// gcLaunchLift: 打ち上げ高さを GREATSWORD_CHARGE.launchHeight で決める（SpearCharge.launchLift から読む。シミュレーション側）。OFF = S027 の初速 launchUp。
// 値はすべて tuning.ts の GREATSWORD_CHARGE_FX。部品 OFF・層 OFF で即消す（S027 と同じ見た目）。
import * as THREE from 'three';
import { GREATSWORD_CHARGE_FX as F, GREATSWORD_CHARGE_FX_PARTS, type GreatswordChargeFxPart } from '../tuning';
import { layers } from '../engine/layers';
import { layOnStage, stageHeight } from './stage';
import type { SpearCharge } from './spearCharge';

const LAYER = 'swWeapon';
/** 影の円は頂点の方を寝かせてあるので、平らな床では回さない */
const FLAT = new THREE.Quaternion();

interface Mark { shadow: THREE.Mesh; line: THREE.Mesh }

export class GreatswordChargeFx {
  private readonly parts = new Map<GreatswordChargeFxPart, boolean>(
    (Object.keys(GREATSWORD_CHARGE_FX_PARTS) as GreatswordChargeFxPart[]).map((k) => [k, GREATSWORD_CHARGE_FX_PARTS[k].defaultOn]),
  );
  private readonly arcGroup = new THREE.Group();
  private readonly arc: THREE.Mesh;
  private readonly marks: Mark[] = [];
  private arcAge = 0;
  private arcAlive = false;
  private seenLaunches = 0;
  /** smoke 用: 弧の不透明度・弧の上端の高さ (m)・印を出している敵の数・線の最高 (m)・影の最小半径 (m) */
  arcAlpha = 0;
  arcTopY = 0;
  markCount = 0;
  markTopY = 0;
  shadowMinR = 0;

  constructor(scene: THREE.Scene, private readonly charge: SpearCharge, private readonly camera?: THREE.Camera) {
    const th = F.arcThickness / 2;
    const from = THREE.MathUtils.degToRad(F.arcFromDeg);
    const len = THREE.MathUtils.degToRad(F.arcToDeg - F.arcFromDeg);
    const geo = new THREE.RingGeometry(F.arcRadius - th, F.arcRadius + th, F.arcSegments, 1, from, len);
    // 振り始め（前の下）ほど薄く、振り終わり（上）ほど濃い（頂点アルファ）
    const pos = geo.attributes.position;
    const col = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp((Math.atan2(pos.getY(i), pos.getX(i)) - from) / len, 0, 1);
      col.set([1, 1, 1, t], i * 4);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 4));
    this.arc = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: F.arcColor, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.arc.position.set(F.arcCenterFwd, F.arcCenterY, 0);
    this.arcGroup.add(this.arc);
    this.arcGroup.visible = false;
    scene.add(this.arcGroup);

    const shadowGeo = new THREE.CircleGeometry(1, F.shadowSegments);
    shadowGeo.rotateX(-Math.PI / 2);
    const lineGeo = new THREE.BoxGeometry(1, 1, 1);
    lineGeo.translate(0, 0.5, 0); // 足元 = 原点、+Y へ高さ 1
    for (let i = 0; i < F.markMax; i++) {
      const shadow = new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ color: F.shadowColor, transparent: true, opacity: 0, depthWrite: false }));
      const line = new THREE.Mesh(lineGeo, new THREE.MeshBasicMaterial({ color: F.lineColor, transparent: true, opacity: 0, depthWrite: false }));
      shadow.visible = false;
      line.visible = false;
      scene.add(shadow, line);
      this.marks.push({ shadow, line });
    }
    charge.launchLift = () => this.isOn('gcLaunchLift');
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.clear(); });
  }

  ids(): GreatswordChargeFxPart[] { return [...this.parts.keys()]; }
  partOn(p: GreatswordChargeFxPart): boolean { return this.parts.get(p) ?? false; }
  /** 実効 ON（層 swWeapon ON かつ部品 ON） */
  isOn(p: GreatswordChargeFxPart): boolean { return layers.isOn(LAYER) && this.partOn(p); }
  toggle(p: GreatswordChargeFxPart): void {
    this.parts.set(p, !this.partOn(p));
    if (!this.partOn(p)) this.clear(p);
  }

  /** 実時間 dt（秒）で更新する。freeze 中は加齢しない */
  update(dt: number, freeze = false): void {
    this.updateArc(freeze ? 0 : dt);
    this.updateMarks();
  }

  private updateArc(age: number): void {
    const c = this.charge;
    if (c.launches !== this.seenLaunches) {
      this.seenLaunches = c.launches;
      if (this.isOn('gcUpperArc')) {
        this.arcAlive = true;
        this.arcAge = 0;
        this.arcGroup.position.copy(c.launchPos);
        this.arcGroup.position.y = stageHeight(c.launchPos.x, c.launchPos.z);
        this.arcGroup.rotation.y = this.facingYaw(c.launchAngle);
      }
    }
    if (!this.isOn('gcUpperArc')) { this.clear('gcUpperArc'); return; }
    if (!this.arcAlive) return;
    this.arcAge += age;
    const t = Math.max(0, this.arcAge - F.arcHold) / F.arcLife;
    if (t >= 1) { this.clear('gcUpperArc'); return; }
    const a = Math.min(1, F.arcAlpha * F.strength * Math.pow(1 - t, F.arcFadePower));
    (this.arc.material as THREE.MeshBasicMaterial).opacity = a;
    this.arcGroup.visible = a > 0;
    this.arcAlpha = a;
    this.arcTopY = a > 0 ? F.arcCenterY + F.arcRadius + F.arcThickness / 2 : 0;
  }

  /**
   * PBI-59: 弧の面の向き（Y 回転）。突撃の向きがカメラの視線（水平）に近いと面が真横から見えて細いので、
   * 前の軸と視線のなす角の |sin| が F.arcMinFacing 未満なら、元の向きに一番近い |sin| = arcMinFacing の向きまで回す。
   * 横向きの突撃（|sin| が大きい）はそのまま。arcMinFacing = 0 で S028 と同じ（常に突撃の向き）。
   */
  private facingYaw(angle: number): number {
    const m = THREE.MathUtils.clamp(F.arcMinFacing, 0, 1);
    if (!this.camera || m <= 0) return angle;
    const vx = this.arcGroup.position.x - this.camera.position.x;
    const vz = this.arcGroup.position.z - this.camera.position.z;
    if (vx === 0 && vz === 0) return angle;
    const va = Math.atan2(-vz, vx); // 視線の水平の向き（launchAngle と同じ数学平面の角度）
    const phi = angle - va;
    const s = Math.sin(phi);
    if (Math.abs(s) >= m) return angle;
    const side = s < 0 ? -1 : 1;
    const lim = Math.asin(m);
    return va + (Math.cos(phi) >= 0 ? side * lim : Math.PI - side * lim);
  }

  /** smoke 用: 弧のメッシュ（画面上の見かけの幅を測る） */
  get arcMesh(): THREE.Object3D { return this.arc; }

  private updateMarks(): void {
    this.markCount = 0;
    this.markTopY = 0;
    this.shadowMinR = 0;
    const on = this.isOn('gcAirMark');
    const list = on ? this.charge.airborneEnemies : [];
    for (let i = 0; i < this.marks.length; i++) {
      const m = this.marks[i];
      const e = list[i];
      const ground = e ? stageHeight(e.root.position.x, e.root.position.z) : 0;
      const y = e ? e.root.position.y - ground : 0; // 地面からの高さ
      if (!e || y <= F.lineMinY || F.strength <= 0) { m.shadow.visible = false; m.line.visible = false; continue; }
      const p = e.root.position;
      const k = THREE.MathUtils.clamp(y / F.shadowFullHeight, 0, 1);
      const r = F.shadowRadius * (1 - (1 - F.shadowRadiusMinMul) * k);
      m.shadow.position.set(p.x, ground + F.shadowHeight, p.z);
      layOnStage(m.shadow, FLAT, p.x, p.z);
      m.shadow.scale.set(r, 1, r);
      (m.shadow.material as THREE.MeshBasicMaterial).opacity = Math.min(1, F.shadowAlpha * F.strength * (1 - (1 - F.shadowAlphaMinMul) * k));
      m.shadow.visible = true;
      m.line.position.set(p.x, ground, p.z);
      m.line.scale.set(F.lineWidth, y, F.lineWidth);
      (m.line.material as THREE.MeshBasicMaterial).opacity = Math.min(1, F.lineAlpha * F.strength);
      m.line.visible = true;
      this.markCount++;
      this.markTopY = Math.max(this.markTopY, y);
      this.shadowMinR = this.shadowMinR ? Math.min(this.shadowMinR, r) : r;
    }
  }

  clear(p?: GreatswordChargeFxPart): void {
    if (!p || p === 'gcUpperArc') { this.arcAlive = false; this.arcGroup.visible = false; this.arcAlpha = 0; this.arcTopY = 0; }
    if (!p || p === 'gcAirMark') {
      for (const m of this.marks) { m.shadow.visible = false; m.line.visible = false; }
      this.markCount = 0; this.markTopY = 0; this.shadowMinR = 0;
    }
  }

  /** 見せ方の物が 1 つでも見えているか（smoke: 部品 OFF で S027 と同じ見た目か） */
  get anyVisible(): boolean {
    return this.arcGroup.visible || this.marks.some((m) => m.shadow.visible || m.line.visible);
  }
}
