// 敵の受け流しの手応え（PBI-80b。層 enemyDefend）: 2 体の間に水色の火花（層1 の火花片を流用。値は ENEMY_DEFEND.parry.sparks）と金属音（Sfx.playEnemyParry。層 swHit も ON の時だけ）。
// 押し・止めは main.ts。層 OFF では呼ばれず、OFF にした瞬間に火花を消す。
import type * as THREE from 'three';
import { ENEMY_DEFEND } from '../tuning';
import { layers } from '../engine/layers';
import { HitSparks } from './hitFeedback';
import type { Sfx } from './sfx';
import { stageHeight } from './stage';

export class EnemyParryFx {
  private readonly sparks: HitSparks;
  /** 弾いた回数（smoke 用） */
  events = 0;

  constructor(scene: THREE.Scene, private readonly sfx: Sfx) {
    this.sparks = new HitSparks(scene, false);
    layers.subscribe((id, on) => { if (id === 'enemyDefend' && !on) this.sparks.clear(); });
  }

  seed(seed: number): void { this.sparks.seed(seed); }

  /** 弾いた瞬間に呼ぶ。at = 守る側、from = 攻める側の位置 */
  trigger(at: THREE.Vector3, from: THREE.Vector3, byPlayer: boolean): void {
    const s = ENEMY_DEFEND.parry.sparks;
    const [x, z] = [at.x + (from.x - at.x) * s.along, at.z + (from.z - at.z) * s.along];
    this.sparks.emit({ x, y: stageHeight(x, z) + s.y, z }, s.count, s.color);
    this.events++;
    this.sfx.playEnemyParry(byPlayer);
  }

  update(realDt: number, freeze = false): void {
    if (!freeze) this.sparks.update(realDt);
  }

  get activeSparks(): number { return this.sparks.active; }
}
