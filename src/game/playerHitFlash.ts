// 敵の攻撃がプレイヤーに当たった時の被弾表示（PBI-13b）。体力処理はなく、プレイヤーの体を短く発光させるだけ。
// 敵 AI の一部（AI OFF なら呼ばれない）。描画フレームの実時間で減衰する。
import * as THREE from 'three';
import { PLAYER_HIT } from '../tuning';

export class PlayerHitFlash {
  private t = 0;
  private color = new THREE.Color(PLAYER_HIT.color);

  /** mats: プレイヤーの体（剣は含めない）のマテリアル */
  constructor(private mats: THREE.MeshStandardMaterial[]) {}

  get active(): boolean {
    return this.t > 0;
  }

  trigger(): void {
    this.t = PLAYER_HIT.duration;
  }

  update(realDt: number, freeze = false): void {
    if (this.t <= 0) return;
    if (!freeze) this.t = Math.max(0, this.t - realDt);
    if (this.t > 0) this.paint((this.t / PLAYER_HIT.duration) * PLAYER_HIT.intensity);
    else this.clear();
  }

  clear(): void {
    this.t = 0;
    for (const m of this.mats) { m.emissive.setHex(0); m.emissiveIntensity = 1; }
  }

  private paint(k: number): void {
    for (const m of this.mats) { m.emissive.copy(this.color); m.emissiveIntensity = k; }
  }
}
