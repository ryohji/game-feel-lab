// 拘束の印（PBI-17b4。層 swWeapon の部品）: 拘束中の敵の足元に平らな輪を敷き、線の輪と同じ速さで脈打たせる（残りわずかで速く）。
// 絡む線と輪（whipTether.ts）とは別に出すので、線が重なっても拘束中の敵が見分けられる。WHIP_HOLD.markAlpha = 0 で部品 OFF。
// 値はすべて tuning.ts の WHIP_HOLD / ENEMIES。
import * as THREE from 'three';
import { ENEMIES, WHIP_HOLD as H } from '../tuning';
import { layers } from '../engine/layers';
import { drapeOnStage } from './stageDrape';

const LAYER = 'swWeapon';

export class WhipHoldMark {
  private readonly mesh: THREE.Mesh;
  private readonly mat: THREE.MeshBasicMaterial;
  /** いま印を出しているか・脈の倍率（smoke 用） */
  active = false;
  pulse = 1;

  constructor(scene: THREE.Scene) {
    // 半径 1 の外径に対する内径の比で作り、外径 = 敵の半径 × markOuterMul に拡大する
    const ring = new THREE.RingGeometry(H.markInnerMul / Math.max(H.markOuterMul, Number.EPSILON), 1, H.markSegments);
    ring.rotateX(-Math.PI / 2); // 床と平行・上向き
    this.mat = new THREE.MeshBasicMaterial({ color: H.markColor, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(ring, this.mat);
    this.mesh.visible = false;
    scene.add(drapeOnStage(this.mesh));
  }

  /** 描画フレームごと。target = 拘束中の敵の root（なければ null）、hold = 残り(秒)・経過(秒) */
  update(target: THREE.Object3D | null, hold: { left: number; age: number } | null, radius: number = ENEMIES.radius): void {
    this.active = layers.isOn(LAYER) && H.markAlpha > 0 && !!target && !!hold;
    this.mesh.visible = this.active;
    this.pulse = 1;
    if (!this.active || !target || !hold) return;
    const hz = hold.left <= H.warnTime ? H.warnHz : H.pulseHz;
    this.pulse = 1 - H.pulseAmount * (0.5 - 0.5 * Math.cos(2 * Math.PI * hz * hold.age));
    this.mat.color.setHex(H.markColor);
    this.mat.opacity = H.markAlpha;
    this.mesh.position.set(target.position.x, target.position.y + H.markLift, target.position.z);
    this.mesh.scale.setScalar(Math.max(radius * H.markOuterMul * this.pulse, Number.EPSILON));
  }
}
