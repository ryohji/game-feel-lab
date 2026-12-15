// レーザーの手応え（PBI-27b）: 27a（LaserSweep。判定・当たりの間隔）の上に重ねる層。当たりの数・間隔は変えない（ヒットストップは止める時間だけ）。
// - laserImpact: ビームが敵に当たるたびに小ヒットストップ（1 回の照射で上限あり）と当たった点の火花（MagicFx の magicImpact と同じ仕組み）
// 値はすべて tuning.ts の LASER_FX（毎回読む）。
import type * as THREE from 'three';
import { HIT_SPARK, LASER_FX as F } from '../tuning';
import { layers } from '../engine/layers';
import { HitSparks } from './hitFeedback';
import type { LaserHit, LaserSweep } from './laserSweep';

const LAYER = 'laserImpact';

export class LaserFx {
  /** 当たりで止めた step の累計・今（または直前）の照射で止めた step・火花の累計（smoke 用） */
  impactStops = 0;
  beamStops = 0;
  sparksEmitted = 0;
  private readonly sparks: HitSparks;
  /** beamStops を数えている照射（LaserSweep.fired の値） */
  private beam = 0;

  constructor(scene: THREE.Scene, private readonly laser: LaserSweep, private readonly hitStop: (steps: number) => void) {
    this.sparks = new HitSparks(scene, false);
    laser.onImpact = (h) => this.impact(h);
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.sparks.clear(); });
  }

  /** 火花の今の数（smoke 用） */
  get sparkActive(): number {
    return this.sparks.active;
  }

  private impact(h: LaserHit): void {
    if (this.beam !== this.laser.fired) {
      this.beam = this.laser.fired;
      this.beamStops = 0;
    }
    if (!layers.isOn(LAYER)) return;
    const f = F.impact;
    const add = Math.min(f.hitStopSteps, f.maxStopPerBeam - this.beamStops);
    if (add > 0) {
      this.beamStops += add;
      this.impactStops += add;
      this.hitStop(add);
    }
    this.sparks.emit({ x: h.x, y: h.y - HIT_SPARK.offsetY, z: h.z }, f.sparkCount, f.sparkColor);
    this.sparksEmitted += f.sparkCount;
  }

  /** 描画ごと（実時間 dt）。freeze = smoke の撮影用に動きを止める */
  update(dt: number, freeze: boolean): void {
    this.sparks.update(freeze ? 0 : dt);
  }
}
