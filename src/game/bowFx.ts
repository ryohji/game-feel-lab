// 弓の見た目と手応え（PBI-26b）: 26a（BowShot。判定・矢）の上に重ねる 3 つの演出（層 swWeapon でまとめて ON/OFF）。矢の届く距離・速さ・ダメージ・hits は変えない。
// - 溜め段階: 仮の棒を弓の形に替え、溜めの割合 r で弦を引く。地面の照準線 2 本が収束し（長さ = 今放った時の届く距離）、段ごとに色が変わる
// - 発射反動: 放った瞬間に弓を手元へ押し戻し、画面を揺らす（CameraShake.kick）。溜めるほど大きい
// - 着弾の手応え: 矢が飛んだ距離で大きくなるヒットストップ・ノックバック・揺れ・火花・輪
// 値はすべて tuning.ts の BOW_FX（毎回読む）。
import * as THREE from 'three';
import { BOW, BOW_FX as F, BOW_SHOT, HIT_SPARK } from '../tuning';
import { layers } from '../engine/layers';
import { stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';
import { HitSparks } from './hitFeedback';
import type { ArrowImpact, BowShot } from './bowShot';
import type { Player } from './player';
import type { CameraShake } from './cameraShake';

const LAYER = 'swWeapon';
const lerp = THREE.MathUtils.lerp;

export class BowFx {
  /** 溜め段階（0..stages）・弦を引いた距離（m）・照準の開き（度）。出ていない時 0 / 0 / -1（smoke 用） */
  stage = 0;
  pull = 0;
  aimDeg = -1;
  /** 今の押し戻し（m）・揺れを足した回数・着弾で止めた step の累計・火花の累計（smoke 用） */
  recoil = 0;
  kicks = 0;
  impactStops = 0;
  sparksEmitted = 0;
  /** 直前の着弾: 飛んだ距離（m）・強さ 0..1・止めた step（smoke 用） */
  lastImpact: { dist: number; k: number; steps: number } | null = null;
  private recoilFrom = 0;
  /** 弓の形（武器の回転軸の子。前 = +x、弓幹は ±z へ伸びる） */
  private readonly shape = new THREE.Group();
  private readonly limbs: THREE.Mesh[] = [];
  private readonly strings: THREE.Mesh[] = [];
  private readonly nocked: THREE.Mesh;
  private readonly aims: THREE.Mesh[] = [];
  private readonly mat: THREE.MeshBasicMaterial;
  private readonly aimMat: THREE.MeshBasicMaterial;
  private readonly sparks: HitSparks;
  private readonly ring: THREE.Mesh;
  private readonly ringMat: THREE.MeshBasicMaterial;
  private ringLeft = 0;
  private ringRadius = 0;

  constructor(
    scene: THREE.Scene,
    private readonly camera: THREE.Camera,
    private readonly bow: BowShot,
    private readonly player: Player,
    private readonly shake: CameraShake,
    private readonly hitStop: (steps: number) => void,
    private readonly push: (id: string, dx: number, dz: number, speed: number, maxDist: number) => void,
  ) {
    const s = F.stage;
    const box = new THREE.BoxGeometry(1, 1, 1, s.aimSegments);
    this.mat = new THREE.MeshBasicMaterial({ color: s.colors[0] });
    this.aimMat = new THREE.MeshBasicMaterial({ color: s.colors[0], transparent: true, opacity: s.aimAlpha, depthWrite: false });
    const part = (): THREE.Mesh => { const m = new THREE.Mesh(box, this.mat); this.shape.add(m); return m; };
    for (let i = 0; i < s.limbSegments; i++) this.limbs.push(part());
    for (const _ of [-1, 1]) {
      this.strings.push(part());
      const aim = new THREE.Mesh(box, this.aimMat);
      aim.visible = false;
      scene.add(drapeOnStage(aim));
      this.aims.push(aim);
    }
    this.nocked = part();
    this.shape.visible = false;
    player.swordPivot.add(this.shape);

    const f = F.impact;
    this.sparks = new HitSparks(scene, false);
    this.ringMat = new THREE.MeshBasicMaterial({ color: f.ringColor, transparent: true, opacity: 0, depthTest: false, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(1 - f.ringThickness, 1, f.ringSegments), this.ringMat);
    this.ring.visible = false;
    scene.add(this.ring);

    bow.onFire = () => this.fire();
    bow.onImpact = (hit) => this.impact(hit);
    layers.subscribe((id, on) => {
      if (on || id !== LAYER) return;
      this.hideStage();
      this.clearRecoil();
      this.clearImpact();
    });
  }

  /** 火花の今の数・輪が出ているか（smoke 用） */
  get sparkActive(): number { return this.sparks.active; }
  get ringVisible(): boolean { return this.ring.visible; }
  /** 弓の形が出ているか（smoke 用。OFF なら仮の棒） */
  get shapeVisible(): boolean { return this.shape.visible; }

  /** 握り・弦をつまむ所の位置（m。回転軸から前へ、握りから前へ。体の姿勢用。PBI-74b） */
  get gripX(): number { return F.stage.grip - this.recoil; }
  get nockX(): number { const s = F.stage; const r = this.bow.chargeRatio; return -(s.curve + s.curvePull * r) - s.pull * r; }

  private get holding(): boolean { return this.player.weaponModel === BOW; }

  /** 溜めの割合 r → 段（0..stages） */
  static stageOf(r: number): number {
    const s = F.stage;
    return Math.max(0, Math.min(s.stages, Math.floor(r * s.stages + s.epsilon)));
  }

  private fire(): void {
    if (!layers.isOn(LAYER)) return;
    const c = F.recoil;
    const r = this.bow.lastShot?.ratio ?? 0;
    this.recoil = this.recoilFrom = lerp(c.distanceMin, c.distanceMax, r);
    this.shake.kick(lerp(c.shakeKickMin, c.shakeKickMax, r), c.shakeMax, c.shakeDecayPerSec);
    this.kicks++;
  }

  private impact(hit: ArrowImpact): void {
    if (!layers.isOn(LAYER)) return;
    const f = F.impact;
    const k = THREE.MathUtils.clamp((hit.traveled - f.nearDist) / Math.max(f.farDist - f.nearDist, Number.EPSILON), 0, 1);
    const steps = Math.round(lerp(f.stopNear, f.stopFar, k));
    this.lastImpact = { dist: hit.traveled, k, steps };
    this.impactStops += steps;
    this.hitStop(steps);
    this.push(hit.enemy.id, hit.dx, hit.dz, lerp(f.pushSpeedNear, f.pushSpeedFar * f.pushFarMul, k), lerp(f.pushDistNear, f.pushDistFar * f.pushFarMul, k));
    const kick = lerp(f.shakeKickNear, f.shakeKickFar, k);
    if (kick > 0) this.shake.kick(kick, f.shakeMax, f.shakeDecayPerSec);
    const n = Math.round(lerp(f.sparkNear, f.sparkFar, k));
    this.sparks.emit({ x: hit.x, y: hit.y - HIT_SPARK.offsetY, z: hit.z }, n, f.sparkColor);
    this.sparksEmitted += n;
    this.ring.position.set(hit.x, hit.y, hit.z);
    this.ringRadius = lerp(f.ringNear, f.ringFar, k);
    this.ringLeft = f.ringTime;
  }

  private hideStage(): void {
    if (this.holding) this.player.sword.visible = true;
    this.shape.visible = false;
    for (const a of this.aims) a.visible = false;
    this.stage = 0;
    this.pull = 0;
    this.aimDeg = -1;
  }

  private clearRecoil(): void {
    if (this.recoil > 0 && this.holding) this.player.setThrust(0);
    this.recoil = 0;
    this.shake.kickTrauma = 0;
  }

  private clearImpact(): void {
    this.sparks.clear();
    this.ringLeft = 0;
    this.ring.visible = false;
    this.shake.kickTrauma = 0;
  }

  /** 描画ごと（実時間 dt）。freeze = smoke の撮影用に動きを止める */
  update(dt: number, freeze: boolean): void {
    const t = freeze ? 0 : dt;
    this.updateRecoil(t);
    this.updateStage();
    this.sparks.update(t);
    this.updateRing(t);
  }

  private updateRecoil(dt: number): void {
    if (this.recoil <= 0) return;
    if (!this.holding) { this.recoil = 0; return; }
    const c = F.recoil;
    this.recoil = c.returnTime > 0 ? Math.max(0, this.recoil - (this.recoilFrom / c.returnTime) * dt) : 0;
    this.player.setThrust(-this.recoil);
  }

  /** 箱 mesh を (ax, az) から (bx, bz) への細い棒にする（弓の形の中の座標） */
  private static span(mesh: THREE.Mesh, ax: number, az: number, bx: number, bz: number, w: number): void {
    const dx = bx - ax;
    const dz = bz - az;
    mesh.position.set((ax + bx) / 2, 0, (az + bz) / 2);
    mesh.rotation.y = Math.atan2(-dz, dx);
    mesh.scale.set(Math.hypot(dx, dz), w, w);
  }

  private updateStage(): void {
    if (!layers.isOn(LAYER) || !this.holding) {
      if (this.shape.visible) this.hideStage();
      return;
    }
    const s = F.stage;
    const r = this.bow.chargeRatio;
    this.player.sword.visible = false;
    this.shape.visible = true;
    this.stage = BowFx.stageOf(r);
    this.pull = s.pull * r;
    const full = this.stage >= s.stages;
    const color = s.colors[Math.min(this.stage, s.colors.length - 1)];
    this.mat.color.setHex(color);
    // 弓幹: 握り（x = 0）から先へ行くほど手元（-x）へ反る放物線
    const half = s.half * (1 - s.halfShrink * r);
    const curve = s.curve + s.curvePull * r;
    const n = this.limbs.length;
    const at = (i: number): [number, number] => { const u = (i / n) * 2 - 1; return [-curve * u * u, half * u]; };
    for (let i = 0; i < n; i++) BowFx.span(this.limbs[i], ...at(i), ...at(i + 1), s.limbWidth);
    const nock = -curve - this.pull;
    this.strings.forEach((m, i) => BowFx.span(m, ...at(i * n), nock, 0, s.stringWidth));
    this.shape.position.x = s.grip - this.recoil;
    const charging = this.bow.isCharging;
    this.nocked.visible = charging;
    if (charging) BowFx.span(this.nocked, nock, 0, nock + s.arrowLength, 0, s.arrowWidth);
    this.updateAim(charging, r, full, color);
  }

  private updateAim(charging: boolean, r: number, full: boolean, color: number): void {
    const s = F.stage;
    this.aimDeg = charging ? s.spreadDeg * (1 - r) : -1;
    this.aimMat.color.setHex(color);
    this.aimMat.opacity = full ? s.aimFullAlpha : s.aimAlpha;
    const range = lerp(BOW_SHOT.minRange, BOW_SHOT.maxRange, r);
    const p = this.player.position;
    const f = this.player.facing;
    const w = full ? s.aimFullWidth : s.aimWidth;
    // 坂では矢が地面に当たる所まで（PBI-75b2a）。矢は中心の向きへ飛ぶので、開いた 2 本とも中心の向きで届く距離にする（PBI-75b2c）
    const len = charging ? this.bow.reachAt(f, range) : 0;
    this.aims.forEach((m, i) => {
      // 溜め切りは 2 本が重なるので 1 本だけ出す
      m.visible = charging && (i === 0 || !full);
      if (!m.visible) return;
      const a = f + THREE.MathUtils.degToRad(this.aimDeg) * (i * 2 - 1);
      const mid = BOW_SHOT.forward + len / 2;
      const x = p.x + Math.cos(a) * mid;
      const z = p.z - Math.sin(a) * mid;
      m.position.set(x, stageHeight(x, z) + s.aimHeight, z);
      m.rotation.y = a;
      m.scale.set(len, s.aimHeight, w);
    });
  }

  private updateRing(dt: number): void {
    if (this.ringLeft <= 0) return;
    const f = F.impact;
    const left = f.ringTime > 0 ? this.ringLeft / f.ringTime : 0;
    this.ring.visible = true;
    this.ring.quaternion.copy(this.camera.quaternion);
    this.ring.scale.setScalar(this.ringRadius * lerp(1, f.ringStart, left));
    this.ringMat.opacity = f.ringAlpha * left;
    this.ringLeft = Math.max(0, this.ringLeft - dt);
    if (this.ringLeft <= 0) this.ring.visible = false;
  }
}
