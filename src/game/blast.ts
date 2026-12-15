// 爆発の範囲攻撃（PBI-28a1。層 blast）: 魔法・弓の弾が敵に着弾した点で炸裂し、半径内の敵全員へ中心からの距離で減衰したダメージを同時に与える。
// 直撃した敵も含めて 1 体 1 ヒット（直撃のダメージを爆発のダメージで置き換える）。弾の動き・着弾の判定は magicRapid / bowShot のまま。
// 層 OFF = 直撃 1 体だけ（combat 側が従来どおり数える）。見た目は PBI-28b。値はすべて tuning.ts の BLAST（毎回読む）。
import { BLAST as B } from '../tuning';
import { layers } from '../engine/layers';
import type { Enemy } from './enemies';

const LAYER = 'blast';

/** 爆風が届く敵と、中心からの水平距離（m） */
export interface BlastTarget {
  enemy: Enemy;
  distance: number;
}

export class Blast {
  /** 爆風が敵に届いた（呼び出し側 = Combat がヒット数・hit イベントに数える）。damage は距離で減衰した値（丸め前） */
  onBlastHit: (e: Enemy, damage: number, distance: number) => void = () => {};
  /** 炸裂の累計 */
  count = 0;
  /** 直前の炸裂の中心（smoke 用） */
  last: { x: number; z: number } | null = null;

  constructor(private enemies: Enemy[]) {}

  get active(): boolean {
    return layers.isOn(LAYER);
  }

  /** 中心から d m のダメージの割合: 中心 1 → 半径の端 edgeRatio（curve で減り方を曲げる）。半径外は 0 */
  static falloff(d: number): number {
    if (d > B.radius) return 0;
    const near = B.radius > 0 ? 1 - d / B.radius : 1;
    return B.edgeRatio + (1 - B.edgeRatio) * near ** B.curve;
  }

  /** 中心 (x, z) の爆風が届く敵を、敵ごとの距離つきで近い順に返す（PBI-28a2 の遅れはこの距離から決める） */
  targets(x: number, z: number): BlastTarget[] {
    return this.enemies
      .map((enemy) => ({ enemy, distance: Math.hypot(enemy.root.position.x - x, enemy.root.position.z - z) }))
      .filter((t) => t.distance <= B.radius)
      .sort((a, b) => a.distance - b.distance);
  }

  /** (x, z) で炸裂する。damage = 弾 1 発のダメージ。全員へ同時に届く（遠い順に数え、直前に当てた敵 = 最も近い敵にする） */
  explode(x: number, z: number, damage: number): void {
    this.count++;
    this.last = { x, z };
    for (const t of this.targets(x, z).reverse()) this.onBlastHit(t.enemy, damage * B.power * Blast.falloff(t.distance), t.distance);
  }
}
