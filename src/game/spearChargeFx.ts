// 槍の突撃の見せ方（PBI-46b）。層 swWeapon の部品（chargeStance / chargeDust）。槍の突撃（SpearCharge mode 'knock'）だけ。見た目だけ。
// chargeStance: 突撃中だけ、プレイヤーの子に置いた槍（SPEAR の寸法）を突撃の向きへ、握りを低く・後ろへ、穂先を stancePitchDeg 下げて構える（穂先は tipMinHeight より下げない）。
//   通常の振りの槍（player.swordPivot）とは別のメッシュなので、剣の軌跡・叩きつけの見せ方には影響しない。
// chargeDust: 突撃中、dustSpacing m 進むごとに足元の少し後ろへ土煙（地面の円が広がりながら上がって薄れる。左右交互）、
//   始点〜今の位置の地面に軌跡の帯。突撃が終わると帯は streakLife 秒で消える。
// streakFade（PBI-47b）: 帯を後ろ（始点）ほど薄くする（頂点アルファのグラデーション）。OFF = S027 の一様な帯。
// 値はすべて tuning.ts の SPEAR_CHARGE_FX。部品 OFF・層 OFF で即消す（S026 と同じ見た目）。
import * as THREE from 'three';
import { SPEAR, SPEAR_CHARGE_FX as F, SPEAR_CHARGE_FX_PARTS, type SpearChargeFxPart } from '../tuning';
import { layers } from '../engine/layers';
import { stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';
import type { SpearCharge } from './spearCharge';
import { mudAt, riverAt } from './pace';

const LAYER = 'swWeapon';

interface Puff { mesh: THREE.Mesh; age: number; alive: boolean }

export class SpearChargeFx {
  private readonly parts = new Map<SpearChargeFxPart, boolean>(
    (Object.keys(SPEAR_CHARGE_FX_PARTS) as SpearChargeFxPart[]).map((k) => [k, SPEAR_CHARGE_FX_PARTS[k].defaultOn]),
  );
  readonly stance = new THREE.Group();
  readonly spear: THREE.Mesh;
  private readonly puffs: Puff[] = [];
  private readonly streak: THREE.Mesh;
  /** PBI-47b: 後ろほど薄い帯（頂点アルファ。streakFade ON の時だけ streak の代わりに出す） */
  private readonly streakGrad: THREE.Mesh;
  private readonly gradAlpha: THREE.BufferAttribute;
  private streakAge = 0;
  private wasCharging = false;
  private distAcc = 0;
  private side = 1;
  private readonly last = new THREE.Vector3();
  private readonly tip = new THREE.Vector3();
  /** smoke 用: 直近の描画での構えの穂先の下げ（度。見えていなければ 0）・穂先のワールド位置・土煙の数と最大不透明度・軌跡の長さと不透明度 */
  stancePitch = 0;
  readonly tipPos = new THREE.Vector3();
  dustCount = 0;
  dustMaxAlpha = 0;
  streakLength = 0;
  streakAlpha = 0;
  /** PBI-47b: 軌跡の後ろ端・前端の実効不透明度（streakFade OFF なら両方 streakAlpha） */
  streakRearAlpha = 0;
  streakFrontAlpha = 0;

  constructor(scene: THREE.Scene, private readonly playerRoot: THREE.Object3D, private readonly charge: SpearCharge) {
    this.spear = new THREE.Mesh(new THREE.BoxGeometry(SPEAR.length, SPEAR.thickness, SPEAR.width), new THREE.MeshStandardMaterial({ color: SPEAR.color }));
    this.spear.position.x = SPEAR.handleOffset + SPEAR.length / 2;
    this.stance.rotation.order = 'YZX';
    this.stance.add(this.spear);
    this.stance.visible = false;
    playerRoot.add(this.stance);

    const dustGeo = new THREE.CircleGeometry(1, F.dustSegments);
    dustGeo.rotateX(-Math.PI / 2);
    for (let i = 0; i < F.dustMax; i++) {
      const mesh = new THREE.Mesh(dustGeo, new THREE.MeshBasicMaterial({ color: F.dustColor, transparent: true, opacity: 0, depthWrite: false }));
      mesh.visible = false;
      scene.add(drapeOnStage(mesh));
      this.puffs.push({ mesh, age: 0, alive: false });
    }
    const streakGeo = new THREE.PlaneGeometry(1, 1);
    streakGeo.rotateX(-Math.PI / 2);
    streakGeo.translate(0.5, 0, 0); // 始点 = 原点、+X へ長さ 1
    this.streak = new THREE.Mesh(streakGeo, new THREE.MeshBasicMaterial({ color: F.streakColor, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.streak.visible = false;
    scene.add(drapeOnStage(this.streak));
    const gradGeo = new THREE.PlaneGeometry(1, 1, F.streakFadeSegments, 1);
    gradGeo.rotateX(-Math.PI / 2);
    gradGeo.translate(0.5, 0, 0);
    const n = gradGeo.attributes.position.count;
    this.gradAlpha = new THREE.BufferAttribute(new Float32Array(n * 4).fill(1), 4);
    gradGeo.setAttribute('color', this.gradAlpha);
    this.streakGrad = new THREE.Mesh(gradGeo, new THREE.MeshBasicMaterial({ color: F.streakColor, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
    this.streakGrad.visible = false;
    scene.add(drapeOnStage(this.streakGrad));
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.clear(); });
  }

  ids(): SpearChargeFxPart[] { return [...this.parts.keys()]; }
  /** 部品自体の切替状態（層の状態は含まない） */
  partOn(p: SpearChargeFxPart): boolean { return this.parts.get(p) ?? false; }
  /** 実効 ON（層 swWeapon ON かつ部品 ON） */
  isOn(p: SpearChargeFxPart): boolean { return layers.isOn(LAYER) && this.partOn(p); }
  toggle(p: SpearChargeFxPart): void {
    this.parts.set(p, !this.partOn(p));
    if (!this.partOn(p) && p !== 'streakFade') this.clear(p);
  }

  /** 実時間 dt（秒）で更新する。freeze 中は加齢しない */
  update(dt: number, freeze = false): void {
    const charging = this.charge.charging;
    this.updateStance(charging);
    this.updateDust(dt, freeze, charging);
    this.wasCharging = charging;
  }

  private updateStance(charging: boolean): void {
    const show = charging && this.isOn('chargeStance');
    this.stance.visible = show;
    this.stancePitch = 0;
    if (!show) return;
    const a = this.charge.angle;
    const reach = SPEAR.handleOffset + SPEAR.length;
    const maxPitch = Math.asin(THREE.MathUtils.clamp((F.stanceHeight - F.tipMinHeight) / reach, 0, 1));
    const pitch = Math.min(THREE.MathUtils.degToRad(F.stancePitchDeg), maxPitch);
    this.stance.rotation.set(0, a, -pitch);
    this.stance.position.set(-Math.cos(a) * F.stanceBack, F.stanceHeight, Math.sin(a) * F.stanceBack);
    this.stancePitch = +THREE.MathUtils.radToDeg(pitch).toFixed(1);
    this.stance.updateMatrixWorld(true);
    this.tip.set(reach, 0, 0);
    this.tipPos.copy(this.stance.localToWorld(this.tip));
  }

  private updateDust(dt: number, freeze: boolean, charging: boolean): void {
    if (!this.isOn('chargeDust')) { this.clear('chargeDust'); return; }
    const pos = this.playerRoot.position;
    const a = this.charge.angle;
    const dx = Math.cos(a);
    const dz = -Math.sin(a);
    if (charging && !this.wasCharging) { this.last.copy(pos); this.distAcc = F.dustSpacing; this.streakAge = 0; }
    if (charging) {
      this.distAcc += Math.hypot(pos.x - this.last.x, pos.z - this.last.z);
      this.last.copy(pos);
      while (this.distAcc >= F.dustSpacing) { this.distAcc -= F.dustSpacing; this.spawn(pos, dx, dz); }
    }
    const age = freeze ? 0 : dt;
    this.dustCount = 0;
    this.dustMaxAlpha = 0;
    for (const p of this.puffs) {
      if (!p.alive) continue;
      p.age += age;
      const t = p.age / F.dustLife;
      if (t >= 1) { p.alive = false; p.mesh.visible = false; continue; }
      const r = F.dustRadiusStart + (F.dustRadiusEnd - F.dustRadiusStart) * t;
      p.mesh.scale.set(r, 1, r);
      p.mesh.position.y = stageHeight(p.mesh.position.x, p.mesh.position.z) + F.dustHeight + F.dustRise * t;
      const alpha = Math.min(1, F.dustAlpha * F.strength * Math.pow(1 - t, F.dustFadePower));
      (p.mesh.material as THREE.MeshBasicMaterial).opacity = alpha;
      p.mesh.visible = alpha > 0;
      this.dustCount++;
      this.dustMaxAlpha = Math.max(this.dustMaxAlpha, alpha);
    }
    // 軌跡: 突撃中は始点〜今の位置、終わったら streakLife で消える
    if (!charging) this.streakAge += age;
    const s = this.charge.start;
    const len = Math.hypot(pos.x - s.x, pos.z - s.z);
    const fade = charging ? 1 : Math.max(0, 1 - this.streakAge / F.streakLife);
    const sa = Math.min(1, F.streakAlpha * F.strength * fade);
    const show = (charging || this.charge.charges > 0) && fade > 0 && sa > 0 && len > 0;
    const grad = show && this.isOn('streakFade');
    const m = grad ? this.streakGrad : this.streak;
    this.streak.visible = show && !grad;
    this.streakGrad.visible = grad;
    this.streakLength = show ? len : 0;
    this.streakAlpha = show ? sa : 0;
    this.streakRearAlpha = grad ? sa * this.fadeAt(0) : this.streakAlpha;
    this.streakFrontAlpha = grad ? sa * this.fadeAt(1) : this.streakAlpha;
    if (!show) return;
    if (grad) this.updateGrad();
    m.position.set(s.x, stageHeight(s.x, s.z) + F.streakHeight, s.z);
    m.rotation.y = a;
    m.scale.set(len, 1, F.streakWidth);
    (m.material as THREE.MeshBasicMaterial).opacity = sa;
  }

  /** 後ろ（0）→ 前（1）の不透明度の倍率 */
  private fadeAt(u: number): number {
    const lo = THREE.MathUtils.clamp(F.streakFadeMin, 0, 1);
    return lo + (1 - lo) * Math.pow(THREE.MathUtils.clamp(u, 0, 1), F.streakFadePower);
  }

  private updateGrad(): void {
    const pos = this.streakGrad.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) this.gradAlpha.setW(i, this.fadeAt(pos.getX(i)));
    this.gradAlpha.needsUpdate = true;
  }

  private spawn(pos: THREE.Vector3, dx: number, dz: number): void {
    const p = this.puffs.find((q) => !q.alive) ?? this.puffs.reduce((o, q) => (q.age > o.age ? q : o));
    // 左の法線 = (dz, -dx)。左右交互
    p.mesh.position.set(pos.x - dx * F.dustBack + dz * F.dustSide * this.side, F.dustHeight, pos.z - dz * F.dustBack - dx * F.dustSide * this.side);
    this.side = -this.side;
    // PBI-75e1a2・75e1b2: 浅瀬の中では水の泡、ぬかるみの中では泥の色
    (p.mesh.material as THREE.MeshBasicMaterial).color.setHex(riverAt(p.mesh.position.x, p.mesh.position.z)?.foamColor ?? mudAt(p.mesh.position.x, p.mesh.position.z)?.dustColor ?? F.dustColor);
    p.age = 0;
    p.alive = true;
    p.mesh.scale.set(F.dustRadiusStart, 1, F.dustRadiusStart);
    (p.mesh.material as THREE.MeshBasicMaterial).opacity = Math.min(1, F.dustAlpha * F.strength);
    p.mesh.visible = F.strength > 0;
  }

  clear(p?: SpearChargeFxPart): void {
    if (!p || p === 'chargeStance') { this.stance.visible = false; this.stancePitch = 0; }
    if (!p || p === 'chargeDust') {
      for (const q of this.puffs) { q.alive = false; q.mesh.visible = false; }
      this.streak.visible = false;
      this.streakGrad.visible = false;
      this.streakRearAlpha = 0;
      this.streakFrontAlpha = 0;
      this.streakAge = F.streakLife;
      this.dustCount = 0;
      this.dustMaxAlpha = 0;
      this.streakLength = 0;
      this.streakAlpha = 0;
    }
  }

  /** 見せ方の物が 1 つでも見えているか（smoke: 部品 OFF で S026 と同じ見た目か） */
  get anyVisible(): boolean {
    return this.stance.visible || this.streak.visible || this.streakGrad.visible || this.puffs.some((q) => q.mesh.visible);
  }
}
