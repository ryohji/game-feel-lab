// 叩きつけの輪（PBI-19b2。層 jumpSlamRing。既定 OFF）: 急降下の着地で、着地点（着地面の高さ）に輪を出し、当たりの半径（JUMP_SLAM.radius）まで広げて薄れさせる。
// 当たる敵がいない着地でも出る。見た目だけ（敵は押さない・当たりは combat.slamHit のまま）。
// 流用: 輪の色・不透明度・分割数と薄れ方はハンマーの衝撃波（shockwave.ts の SHOCKWAVE・ringFadeOpacity）、床に寝かせた平面は叩きつけの演出（slamFx.ts の flatMesh）。
// 時間はシミュレーション時間（updateSim。ヒットストップ中は止まる）。値は tuning.ts の JUMP_SLAM_RING（毎回参照）。
import * as THREE from 'three';
import { JUMP_SLAM, JUMP_SLAM_RING as R, SHOCKWAVE as W } from '../tuning';
import { layers } from '../engine/layers';
import { drapeOnStage } from './stageDrape';
import { ringFadeOpacity } from './shockwave';
import { flatMesh } from './slamFx';

const LAYER = 'jumpSlamRing';

/** 着地から t 秒の外径 (m)（最大 maxR。expandTime 0 なら最初から maxR） */
export function slamRingRadius(t: number, maxR: number): number {
  const k = R.expandTime > 0 ? Math.min(1, t / R.expandTime) : 1;
  return maxR * (R.startRatio + (1 - R.startRatio) * k);
}

export class JumpSlamRing {
  /** 輪を出した回数（smoke 用） */
  count = 0;
  /** 直前の輪の中心（着地点）と最大の外径 (m)（smoke 用） */
  last = { x: 0, y: 0, z: 0, radius: 0 };
  /** 今までに描いた外径の最大 (m。直前の輪。smoke 用） */
  widest = 0;
  private readonly mesh: THREE.Mesh;
  private t = -1;

  constructor(scene: THREE.Scene) {
    this.mesh = drapeOnStage(flatMesh(scene, new THREE.RingGeometry(0, 1, W.ringSegments), W.ringColor));
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.clear(); });
  }

  /** 見えているか（smoke 用） */
  get visible(): boolean { return this.mesh.visible; }
  /** 今の外径 (m。見えていなければ 0。smoke 用） */
  get radius(): number { return this.mesh.visible ? this.outer() : 0; }

  /** 急降下の着地 1 回（当たりの有無を問わない）。(x, y, z) = 着地点（y は着地面の高さ） */
  land(x: number, y: number, z: number): void {
    if (!layers.isOn(LAYER)) return;
    this.count++;
    this.last = { x, y, z, radius: JUMP_SLAM.radius };
    this.widest = 0;
    this.t = 0;
    this.mesh.position.set(x, y + R.lift, z);
    this.draw();
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    if (this.t > R.expandTime + R.holdTime) { this.clear(); return; }
    this.draw();
  }

  private outer(): number { return slamRingRadius(this.t, this.last.radius); }

  private draw(): void {
    const r = this.outer();
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.RingGeometry(Math.max(0, r - R.width), r, W.ringSegments);
    // 広がる間は衝撃波の輪の濃さ、広がりきったら衝撃波と同じ式（1 − 経過/最大）で holdTime かけて 0 へ
    const held = Math.max(0, this.t - R.expandTime);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = R.holdTime > 0 ? Math.max(0, ringFadeOpacity(W.ringOpacity, held, R.holdTime)) : W.ringOpacity;
    this.mesh.visible = r > 0;
    this.widest = Math.max(this.widest, r);
  }

  clear(): void {
    this.t = -1;
    this.mesh.visible = false;
  }
}
