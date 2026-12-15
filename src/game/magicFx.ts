// 魔法連射の見た目（PBI-18b）: 18a（MagicRapid。判定・弾数）の上に重ねる 3 層。どれも判定・弾数・hits は変えない（着弾のヒットストップは止める時間だけ）。
// - magicMotes: 溜めの割合 r を MAGIC_FX.motes.stages 段に分け、段ごとに杖の先を回る光の粒が増える（溜め切りは色と大きさが変わる）
// - magicRecoil: 1 発ごとに杖を手元へ押し戻し（setThrust の負方向）、画面を細かく揺らす（CameraShake.kick）
// - magicImpact: 着弾ごとに小ヒットストップ（1 回の連射で上限あり）と着弾点の火花
// 値はすべて tuning.ts の MAGIC_FX（毎回読む）。
import * as THREE from 'three';
import { HIT_SPARK, MAGIC, MAGIC_FX as F } from '../tuning';
import { layers } from '../engine/layers';
import { HitSparks } from './hitFeedback';
import type { MagicRapid } from './magicRapid';
import type { Player } from './player';
import type { CameraShake } from './cameraShake';

const TAU = Math.PI * 2;

export class MagicFx {
  /** 今出ている粒の数・今の溜め段階（smoke 用） */
  motes = 0;
  stage = 0;
  /** 今の押し戻し（m）と、直前の連射での最大（smoke 用） */
  recoil = 0;
  recoilPeak = 0;
  /** 揺れを足した回数・着弾で止めた step の累計・直前の連射で止めた step・火花の累計（smoke 用） */
  kicks = 0;
  impactStops = 0;
  burstStops = 0;
  sparksEmitted = 0;
  private readonly moteMeshes: THREE.Mesh[] = [];
  private readonly moteMat: THREE.MeshBasicMaterial;
  private readonly moteGeo: THREE.SphereGeometry;
  private readonly sparks: HitSparks;
  private spin = 0;
  private burst: object | null = null;
  private readonly tip = new THREE.Vector3();

  constructor(
    private readonly scene: THREE.Scene,
    private readonly magic: MagicRapid,
    private readonly player: Player,
    private readonly shake: CameraShake,
    private readonly hitStop: (steps: number) => void,
  ) {
    const m = F.motes;
    this.moteGeo = new THREE.SphereGeometry(1, m.segments, m.segments);
    this.moteMat = new THREE.MeshBasicMaterial({ color: m.color });
    this.ensureMotes(MagicFx.motesOf(m.stages));
    this.sparks = new HitSparks(scene, false);
    magic.onFire = () => this.fire();
    magic.onImpact = (x, y, z) => this.impact(x, y, z);
    layers.subscribe((id, on) => {
      if (on) return;
      if (id === 'magicMotes') this.hideMotes();
      if (id === 'magicRecoil') this.clearRecoil();
      if (id === 'magicImpact') this.sparks.clear();
    });
  }

  /** 火花の今の数（smoke 用） */
  get sparkActive(): number {
    return this.sparks.active;
  }

  /** 溜めの割合 r → 段（0..stages） */
  static stageOf(r: number): number {
    const m = F.motes;
    return Math.max(0, Math.min(m.stages, Math.floor(r * m.stages + m.epsilon)));
  }

  /** 段 s → 粒の数 */
  static motesOf(s: number): number {
    return F.motes.baseMotes + s * F.motes.motesPerStage;
  }

  private newBurst(): void {
    if (this.magic.lastBurst === this.burst) return;
    this.burst = this.magic.lastBurst;
    this.burstStops = 0;
    this.recoilPeak = 0;
  }

  private fire(): void {
    this.newBurst();
    if (!layers.isOn('magicRecoil')) return;
    const r = F.recoil;
    this.recoil = r.distance;
    this.recoilPeak = Math.max(this.recoilPeak, this.recoil);
    this.shake.kick(r.shakeKick, r.shakeMax, r.shakeDecayPerSec);
    this.kicks++;
  }

  private impact(x: number, y: number, z: number): void {
    this.newBurst();
    if (!layers.isOn('magicImpact')) return;
    const f = F.impact;
    const add = Math.min(f.hitStopSteps, f.maxStopPerBurst - this.burstStops);
    if (add > 0) {
      this.burstStops += add;
      this.impactStops += add;
      this.hitStop(add);
    }
    this.sparks.emit({ x, y: y - HIT_SPARK.offsetY, z }, f.sparkCount, f.sparkColor);
    this.sparksEmitted += Math.round(f.sparkCount);
  }

  /** 粒のメッシュを n 個まで用意する（PBI-18d: 段数スライダーで増えた分を足す。減らす時は余りを隠すだけ） */
  private ensureMotes(n: number): void {
    while (this.moteMeshes.length < n) {
      const mesh = new THREE.Mesh(this.moteGeo, this.moteMat);
      mesh.visible = false;
      this.scene.add(mesh);
      this.moteMeshes.push(mesh);
    }
  }

  private hideMotes(): void {
    for (const m of this.moteMeshes) m.visible = false;
    this.motes = 0;
    this.stage = 0;
  }

  private clearRecoil(): void {
    if (this.recoil > 0 && this.player.weaponModel === MAGIC) this.player.setThrust(0);
    this.recoil = 0;
    this.shake.kickTrauma = 0;
  }

  /** 描画ごと（実時間 dt）。freeze = smoke の撮影用に動きを止める */
  update(dt: number, freeze: boolean): void {
    const t = freeze ? 0 : dt;
    this.sparks.update(t);
    this.updateRecoil(t);
    this.updateMotes(t);
  }

  private updateRecoil(dt: number): void {
    if (this.recoil <= 0) return;
    if (this.player.weaponModel !== MAGIC) { this.recoil = 0; return; }
    const r = F.recoil;
    this.recoil = r.returnTime > 0 ? Math.max(0, this.recoil - (r.distance / r.returnTime) * dt) : 0;
    this.player.setThrust(-this.recoil);
  }

  private updateMotes(dt: number): void {
    const charging = layers.isOn('magicMotes') && this.magic.isCharging && this.player.weaponModel === MAGIC;
    if (!charging) {
      if (this.motes > 0) this.hideMotes();
      return;
    }
    const m = F.motes;
    this.stage = MagicFx.stageOf(this.magic.chargeRatio);
    this.ensureMotes(MagicFx.motesOf(this.stage));
    this.motes = Math.min(this.moteMeshes.length, MagicFx.motesOf(this.stage));
    const full = this.stage >= m.stages;
    this.moteMat.color.setHex(full ? m.fullColor : m.color);
    this.spin = (this.spin + m.spin * dt) % TAU;
    // 杖の先（武器メッシュの +x 端）のワールド位置
    this.player.sword.updateWorldMatrix(true, false);
    this.tip.set(MAGIC.length / 2, 0, 0);
    this.player.sword.localToWorld(this.tip);
    const scale = m.radius * (full ? m.fullScale : 1);
    for (let i = 0; i < this.moteMeshes.length; i++) {
      const mesh = this.moteMeshes[i];
      mesh.visible = i < this.motes;
      if (!mesh.visible) continue;
      const a = this.spin + (i / this.motes) * TAU;
      mesh.position.set(this.tip.x + Math.cos(a) * m.orbit, this.tip.y + Math.sin(a * 2) * m.bob, this.tip.z - Math.sin(a) * m.orbit);
      mesh.scale.setScalar(scale);
    }
  }
}
