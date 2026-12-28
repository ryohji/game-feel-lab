// 受けの手応え（PBI-51。層 swDefense）: 弾き・ジャスト回避・パリィ・溜め返しの吸収の瞬間に火花（層1 の火花片を流用、色・数は GUARD_FX）、
// 吸収は短い白い閃光、効果音（Sfx.playGuard。層 swHit も ON の時だけ）。実被弾のヒットストップの step 数も返す。
// 層 OFF では何もしない。OFF にした瞬間に火花・閃光を消す。
import * as THREE from 'three';
import { GUARD_FX as G, type GuardFxKind } from '../tuning';
import { layers } from '../engine/layers';
import { HitSparks } from './hitFeedback';
import type { Sfx } from './sfx';
import { stageHeight } from './stage';

const LAYER = 'swDefense' as const;
const KINDS: GuardFxKind[] = ['guardBounce', 'justEvade', 'parry', 'chargeCounter'];
const zero = (): Record<GuardFxKind, number> => ({ guardBounce: 0, justEvade: 0, parry: 0, chargeCounter: 0 });

export class GuardFx {
  private sparks: HitSparks;
  private flashMesh: THREE.Mesh;
  private flashMat: THREE.MeshBasicMaterial;
  private flashLife = 0;
  /** smoke 用: 種類別の発生回数・放った火花の数・閃光の回数 */
  events = zero();
  sparkCount = zero();
  flashes = 0;

  constructor(scene: THREE.Scene, private sfx: Sfx, private playerPos: () => THREE.Vector3) {
    this.sparks = new HitSparks(scene, false);
    this.flashMat = new THREE.MeshBasicMaterial({ color: G.flash.color, transparent: true, opacity: 0, depthWrite: false });
    this.flashMesh = new THREE.Mesh(new THREE.SphereGeometry(1, G.flash.segments, G.flash.segments), this.flashMat);
    this.flashMesh.visible = false;
    scene.add(this.flashMesh);
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.clear(); });
  }

  get on(): boolean {
    return layers.isOn(LAYER);
  }

  /** 実被弾のヒットストップ (step)。層 OFF なら 0 */
  get hurtHitStopSteps(): number {
    return this.on ? Math.max(0, Math.round(G.hurtHitStopSteps)) : 0;
  }

  /** 受けた瞬間に呼ぶ。from = 相手の敵の位置（なければプレイヤーの位置に出す） */
  trigger(kind: GuardFxKind, from?: THREE.Vector3): void {
    if (!this.on) return;
    const p = this.playerPos();
    const k = from ? G.sparkAlong : 0;
    const [x, z] = [p.x + ((from?.x ?? p.x) - p.x) * k, p.z + ((from?.z ?? p.z) - p.z) * k];
    const at = { x, y: stageHeight(x, z) + G.sparkY, z };
    const s = G.sparks[kind];
    const before = this.sparks.emitted;
    this.sparks.emit(at, s.count, s.color);
    this.sparkCount[kind] += this.sparks.emitted - before;
    this.events[kind]++;
    if (kind === 'chargeCounter') this.startFlash();
    this.sfx.playGuard(kind);
  }

  private startFlash(): void {
    this.flashes++;
    this.flashLife = G.flash.life;
    this.flashMesh.visible = true;
    this.placeFlash();
  }

  private placeFlash(): void {
    const p = this.playerPos();
    const t = 1 - this.flashLife / Math.max(G.flash.life, Number.EPSILON);
    this.flashMesh.position.set(p.x, stageHeight(p.x, p.z) + G.flash.y, p.z);
    this.flashMesh.scale.setScalar(G.flash.radiusStart + (G.flash.radiusEnd - G.flash.radiusStart) * t);
    this.flashMat.opacity = G.flash.opacity * (1 - t);
  }

  /** 描画: 火花と閃光を実時間で進める（freeze = smoke 撮影用に止める） */
  update(realDt: number, freeze = false): void {
    if (freeze) return;
    this.sparks.update(realDt);
    if (this.flashLife > 0) {
      this.flashLife = Math.max(0, this.flashLife - realDt);
      if (this.flashLife <= 0) this.flashMesh.visible = false;
      else this.placeFlash();
    }
  }

  /** 表示中の火花の数 / 閃光の表示中か（smoke 用） */
  get activeSparks(): number { return this.sparks.active; }
  get flashing(): boolean { return this.flashLife > 0; }

  /** smoke 用: 種類別の発生・音・火花の数 */
  stats(): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const k of KINDS) out[k] = { events: this.events[k], soundReq: this.sfx.guardRequested[k], sparks: this.sparkCount[k] };
    return { ...out, flashes: this.flashes, activeSparks: this.activeSparks, flashing: this.flashing };
  }

  clear(): void {
    this.sparks.clear();
    this.flashLife = 0;
    this.flashMesh.visible = false;
  }
}
