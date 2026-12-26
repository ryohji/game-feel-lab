// 層3a カメラシェイク（層 swCamera）: トラウマ方式。基準の位置・回転は保持し、毎フレーム基準へ戻してからオフセットを足す。
import * as THREE from 'three';
import { CAMERA_SHAKE as S, CHARGE_FEEL } from '../tuning';
import { powerScale } from './chargeFeel';
import { layers } from '../engine/layers';
import { onHit } from '../engine/events';

const LAYER = 'swCamera';

/** 整数格子のハッシュ → [-1, 1] */
function hash(i: number, seed: number): number {
  const x = Math.sin(i * 127.1 + seed * 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/** 1D 値ノイズ（smoothstep 補間）。[-1, 1] で滑らかに変化する */
function valueNoise(t: number, seed: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  return hash(i, seed) * (1 - u) + hash(i + 1, seed) * u;
}

export class CameraShake {
  trauma = 0;
  /** 発射反動の細かい揺れ（PBI-18b。魔法の MagicFx・弓の BowFx が kick で足す。層 swCamera が ON の時だけ。上限・減衰は呼ぶ側の値） */
  kickTrauma = 0;
  private kickDecay = 0;
  /** 直近フレームの揺れ量（オフセット長 + 回転角の絶対値）。0 なら基準どおり */
  amount = 0;
  private time = 0;
  private readonly basePos = new THREE.Vector3();
  private readonly baseQuat = new THREE.Quaternion();
  private readonly right = new THREE.Vector3();
  private readonly up = new THREE.Vector3();

  constructor(private readonly camera: THREE.Camera) {
    this.basePos.copy(camera.position);
    this.baseQuat.copy(camera.quaternion);
    onHit(({ power }) => {
      // 溜めの強さでトラウマ加算を縮める（PBI-15d。power なし = 倍率 1）
      if (layers.isOn(LAYER)) this.trauma = Math.min(S.maxTrauma, this.trauma + S.traumaPerHit * powerScale(CHARGE_FEEL.shake, power));
    });
    layers.subscribe((id, on) => {
      if (id === LAYER && !on) this.reset();
    });
  }

  /** 基準の位置・回転を差し替える（視点切替 PBI-07b。揺れていなければカメラはそのまま） */
  setBase(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    this.basePos.copy(pos);
    this.baseQuat.copy(quat);
  }

  /** 揺れを止め、カメラを基準へ即座に戻す */
  reset(): void {
    this.trauma = 0;
    this.kickTrauma = 0;
    this.amount = 0;
    this.camera.position.copy(this.basePos);
    this.camera.quaternion.copy(this.baseQuat);
  }

  /** 細かい揺れを足す（PBI-18b 発射反動・PBI-26b 着弾。層 swCamera が OFF なら足さない = 揺れない。PBI-73d2b1a）: kickTrauma += amount（max で頭打ち）、decayPerSec で減衰 */
  kick(amount: number, max: number, decayPerSec: number): void {
    if (!layers.isOn(LAYER)) return;
    this.kickTrauma = Math.min(max, this.kickTrauma + amount);
    this.kickDecay = decayPerSec;
  }

  update(realDt: number): void {
    // 層 swCamera が OFF の間は trauma も kickTrauma も足されない（OFF にした瞬間に reset で 0）
    if (this.trauma <= 0 && this.kickTrauma <= 0) {
      if (this.amount !== 0 || this.trauma !== 0) this.reset();
      return;
    }
    this.time += realDt;
    const k = Math.pow(Math.min(S.maxTrauma, this.trauma + this.kickTrauma), S.exponent);
    const t = this.time * S.noiseFrequency;
    const ox = valueNoise(t, S.seeds[0]) * S.maxOffset * k;
    const oy = valueNoise(t, S.seeds[1]) * S.maxOffset * k;
    const roll = valueNoise(t, S.seeds[2]) * S.maxAngle * k;
    this.right.set(1, 0, 0).applyQuaternion(this.baseQuat);
    this.up.set(0, 1, 0).applyQuaternion(this.baseQuat);
    this.camera.position.copy(this.basePos).addScaledVector(this.right, ox).addScaledVector(this.up, oy);
    this.camera.quaternion.copy(this.baseQuat);
    this.camera.rotateZ(roll);
    this.amount = Math.hypot(ox, oy) + Math.abs(roll);
    this.trauma = Math.max(0, this.trauma - S.decayPerSec * realDt);
    this.kickTrauma = Math.max(0, this.kickTrauma - this.kickDecay * realDt);
  }

  /** カメラが基準からどれだけずれているか（スモーク確認用） */
  deviation(): number {
    return this.camera.position.distanceTo(this.basePos) + this.camera.quaternion.angleTo(this.baseQuat);
  }
}
