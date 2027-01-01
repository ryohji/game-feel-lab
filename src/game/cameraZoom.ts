// 層4 カメラアングル（前半。層 swCamera）: 攻撃ヒット時の微ズーム。ヒットで寄り（inTime）→ 保持（hold）→ 戻る（outTime）。
// PerspectiveCamera.zoom だけを動かす（位置・回転は触らないのでシェイク・衝撃波の沈みと干渉しない）。OFF = zoom 1（S011 と同じ）。
import * as THREE from 'three';
import { CAMERA_ZOOM as Z } from '../tuning';
import { layers } from '../engine/layers';
import { onHit } from '../engine/events';

const LAYER = 'swCamera';

const easeOut = (x: number): number => 1 - (1 - x) * (1 - x);
const easeInOut = (x: number): number => x * x * (3 - 2 * x);

export class CameraZoom {
  /** 現在の寄り量（camera.zoom - 1）。0 なら基準どおり */
  amount = 0;
  /** 直近のヒットからの経過（実時間秒）。負 = 非アクティブ */
  private t = -1;
  /** 寄り始めの値（連続ヒットで今の寄りから続けて寄る） */
  private from = 0;

  /** 今の寄りの最大（当たった技で変わる） */
  private peak: number = Z.amount;

  constructor(private readonly camera: THREE.PerspectiveCamera, /** 当たった時の寄りの倍率 */ private readonly scale: () => number = () => 1) {
    onHit(() => {
      if (!layers.isOn(LAYER)) return;
      this.from = this.amount;
      this.t = 0;
      this.peak = Z.amount * this.scale();
    });
    layers.subscribe((id, on) => {
      if (id === LAYER && !on) this.reset();
    });
  }

  reset(): void {
    this.t = -1;
    this.from = 0;
    this.set(0);
  }

  update(realDt: number, frozen = false): void {
    if (!layers.isOn(LAYER) || this.t < 0) {
      if (this.amount !== 0 || this.camera.zoom !== 1) this.reset();
      return;
    }
    if (!frozen) this.t += realDt;
    const { peak } = this;
    const t = this.t;
    let v: number;
    if (t < Z.inTime) v = this.from + (peak - this.from) * easeOut(t / Z.inTime);
    else if (t < Z.inTime + Z.hold) v = peak;
    else if (t < Z.inTime + Z.hold + Z.outTime) v = peak * (1 - easeInOut((t - Z.inTime - Z.hold) / Z.outTime));
    else { this.reset(); return; }
    this.set(v);
  }

  private set(v: number): void {
    this.amount = v;
    this.camera.zoom = 1 + v;
    this.camera.updateProjectionMatrix();
  }
}
