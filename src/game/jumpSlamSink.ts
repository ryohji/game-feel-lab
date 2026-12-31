// 叩きつけの沈み（PBI-19b3。層 swJump。急降下は swJump ON の時しか起きないので、着地では swCamera だけ見る）: 急降下の着地で、叩き始めた高さ（着地面からの落差。19b1 と同じ jump.slamDrop）に応じてカメラを沈ませる。
// 当たる敵がいない着地でも沈む。式はハンマーの衝撃波の沈み込み（shockwave.ts の cameraDipOffset）を流用し、層 swWeapon とは別に切り替える。層 swCamera が OFF なら沈まない（PBI-76）。
// 時間はシミュレーション時間（updateSim。ヒットストップ中は沈んだまま）。removeCamera / applyCamera で前フレームの分を外してから掛け直す。見た目だけ。
import type * as THREE from 'three';
import { JUMP_SLAM_SINK as S } from '../tuning';
import { layers } from '../engine/layers';
import { cameraDipOffset } from './shockwave';

const LAYER = 'swJump';
const CAMERA_LAYER = 'swCamera';

/** 落差 drop (m) の着地での沈みの深さ (m)（層の ON/OFF は見ない。高いほど減らない） */
export function slamSinkDip(drop: number): number {
  return Math.min(S.maxDip, Math.max(0, drop) * Math.max(0, S.dipPerMeter));
}

export class JumpSlamSink {
  /** 直前の急降下の着地（smoke 用）: 落差 (m)・沈みの深さ (m) */
  last = { drop: 0, dip: 0 };
  /** 沈ませた回数（smoke 用） */
  count = 0;
  /** 今の沈み (m。下向きが負。smoke 用) */
  offset = 0;
  /** 沈みの最も深い値 (m。正。直前の着地から。smoke 用) */
  deepest = 0;
  private t = -1;
  private dip = 0;
  private applied = 0;

  constructor() {
    layers.subscribe((id, on) => {
      if (id === LAYER && !on) this.t = -1;
      // カメラは swCamera の OFF で基準へ置き直される（CameraView）ので、掛けた分は外さずに忘れる
      if (id === CAMERA_LAYER && !on) { this.t = -1; this.applied = 0; this.offset = 0; }
    });
  }

  /** 急降下の着地 1 回（当たりの有無を問わない） */
  land(drop: number): void {
    const dip = layers.isOn(CAMERA_LAYER) ? slamSinkDip(drop) : 0;
    this.last = { drop, dip };
    if (dip <= 0) return;
    this.count++;
    this.dip = dip;
    this.t = 0;
    this.deepest = 0;
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    if (this.t >= 0) this.t += dt;
  }

  /** 前フレームの分を外してから今の分を足す（シェイクの後に呼ぶ） */
  applyCamera(camera: THREE.Camera): void {
    this.removeCamera(camera);
    this.offset = 0;
    if (this.t < 0) return;
    if (this.t > S.duration) { this.t = -1; return; }
    const off = cameraDipOffset(this.dip, this.t, S.freq, S.decay);
    camera.position.y += off;
    this.applied = off;
    this.offset = off;
    this.deepest = Math.max(this.deepest, -off);
  }

  /** 前フレームの沈みを外す（シェイクより先に呼ぶ） */
  removeCamera(camera: THREE.Camera): void {
    camera.position.y -= this.applied;
    this.applied = 0;
  }
}
