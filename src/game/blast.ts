// 爆発の範囲攻撃（PBI-28a1。層 blast）: 魔法・弓の弾が敵に着弾した点で炸裂し、半径内の敵全員へ中心からの距離で減衰したダメージを与える。
// 直撃した敵も含めて 1 体 1 ヒット（直撃のダメージを爆発のダメージで置き換える）。弾の動き・着弾の判定は magicRapid / bowShot のまま。
// 層 OFF = 直撃 1 体だけ（combat 側が従来どおり数える）。見た目は PBI-28b。値はすべて tuning.ts の BLAST（毎回読む）。
//
// 爆風の伝わり方（PBI-28a2。層 blastWave。blast も ON の時だけ）: 着弾点から輪が BLAST.wave.speed で広がり、届いた敵から順に当たって外向きに押される。
// - 当たる敵・ダメージ・届くまでの距離は炸裂の瞬間に決める（待ちの間に敵が動いても当たり外れは変わらない）。押す向きは届いた時の位置で決める
// - 直撃した敵は弾そのものが当たっているので、距離に関係なく炸裂の tick に当たる
// - 遅れはシミュレーションの step で数える。ヒットストップ中は爆風も止まり、明けてから続きが広がる（敵・弾と同じ。スローでも同じ割合で遅くなる）
// - 待ちの間の武器切替では消えない（飛んでいる弾と同じ）。層 blastWave OFF → 残りは次の step に全員へ（28a1 の向き）。層 blast OFF → 残りは消える。一覧から消えた敵には当てない
import { BLAST as B, KNOCKBACK } from '../tuning';
import { layers } from '../engine/layers';
import { bodyReach, type Enemy } from './enemies';

const LAYER = 'blast';
const WAVE_LAYER = 'blastWave';

/** 爆風が届く敵と、中心からの水平距離（m） */
export interface BlastTarget {
  enemy: Enemy;
  distance: number;
}

/** 1 回の炸裂（PBI-28b の見た目もこれを読む）。広がっている間は Blast.waves に残り、front がヒットストップ・スロー込みで進む */
export interface BlastBurst {
  /** 中心 */
  readonly x: number;
  readonly z: number;
  /** 爆風の届く半径（m） */
  readonly radius: number;
  /** 爆風の速さ（m/s）。0 = 遅れなし（全員同時。waves には載らない） */
  readonly speed: number;
  /** 炸裂してからのシミュレーション時間（秒）と、今の輪の半径（m） */
  age: number;
  front: number;
}

/** 押しの初速（m/s）と総移動の上限（m） */
export interface BlastPush {
  speed: number;
  maxDist: number;
}

interface Wave extends BlastBurst {
  /** まだ届いていない敵（近い順）と、届いた時のダメージ */
  pending: (BlastTarget & { damage: number })[];
  /** 直撃した敵（炸裂の tick に必ず当たる） */
  direct: Enemy;
  /** 弾の来た向き（中心付近の敵を押す向き。長さは問わない） */
  shotX: number;
  shotZ: number;
  /** 外向きの押しの初速（m/s）と総移動の上限（m）。0 = 押さない。炸裂した時の武器の値で固定する（待ちの間に武器を替えても変わらない） */
  pushSpeed: number;
  pushDist: number;
}

export class Blast {
  /** 爆風が敵に届いた（呼び出し側 = Combat がヒット数・hit イベントに数える）。damage は距離で減衰した値（丸め前）、delayed = 炸裂より後の step に届いた */
  onBlastHit: (e: Enemy, damage: number, distance: number, delayed: boolean) => void = () => {};
  /** 外向きの押し（PBI-28a2。main で hitReaction.push につなぐ。onBlastHit の直後 = 汎用のノックバックを上書きする。弓の直撃は層 bowImpact の押しの方が遠くへ動く時だけそちらが上書きする。PBI-66） */
  push: (id: string, dx: number, dz: number, speed: number, maxDist: number) => void = () => {};
  /** 炸裂した瞬間の通知（PBI-28b の見た目用） */
  onBurst: (b: BlastBurst) => void = () => {};
  /** 炸裂の累計 */
  count = 0;
  /** 直前の炸裂の中心（smoke 用） */
  last: { x: number; z: number } | null = null;
  private spreading: Wave[] = [];
  private direct: BlastPush | null = null;

  constructor(private enemies: Enemy[]) {}

  get active(): boolean {
    return layers.isOn(LAYER);
  }

  /** 直前の炸裂で直撃の敵へ出した外向きの押し（PBI-66。bowImpact の押しと比べる用）。押していない・層 OFF なら null */
  get directPush(): BlastPush | null {
    return this.active ? this.direct : null;
  }

  /** 広がっている最中の爆風（古い順。PBI-28b の見た目用） */
  get waves(): readonly BlastBurst[] {
    return this.spreading;
  }

  /** 中心から d m のダメージの割合: 中心 1 → 半径の端 edgeRatio（curve で減り方を曲げる）。半径外は 0 */
  static falloff(d: number): number {
    if (d > B.radius) return 0;
    const near = B.radius > 0 ? 1 - d / B.radius : 1;
    return B.edgeRatio + (1 - B.edgeRatio) * near ** B.curve;
  }

  /** 中心 (x, z) の爆風が届く敵を、敵ごとの距離（体格の補正込み。PBI-69a）つきで近い順に返す */
  targets(x: number, z: number): BlastTarget[] {
    return this.enemies
      .map((enemy) => ({ enemy, distance: Math.max(0, Math.hypot(enemy.root.position.x - x, enemy.root.position.z - z) - bodyReach(enemy)) }))
      .filter((t) => t.distance <= B.radius)
      .sort((a, b) => a.distance - b.distance);
  }

  /**
   * (x, z) で炸裂する。damage = 弾 1 発のダメージ、direct = 直撃した敵、(shotX, shotZ) = 弾の来た向き。
   * 同じ step に届く敵は遠い順に数える（直前に当てた敵 = 最も近い敵にする）
   */
  explode(x: number, z: number, damage: number, direct: Enemy, shotX: number, shotZ: number): void {
    this.count++;
    this.last = { x, z };
    this.direct = null;
    const speed = layers.isOn(WAVE_LAYER) ? B.wave.speed : 0;
    const pending = this.targets(x, z).map((t) => ({ ...t, damage: damage * B.power * Blast.falloff(t.distance) }));
    const w: Wave = { x, z, radius: B.radius, speed, age: 0, front: 0, pending, direct, shotX, shotZ, pushSpeed: KNOCKBACK.speed * B.wave.push, pushDist: KNOCKBACK.maxDistance * B.wave.push };
    this.onBurst(w);
    this.deliver(w, (t) => speed <= 0 || t.enemy === direct, false);
    if (speed > 0) this.spreading.push(w);
  }

  /** シミュレーション step: 輪を広げ、届いた敵に当てる（ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    if (this.spreading.length === 0) return;
    if (!this.active) { this.spreading = []; return; }
    const flush = !layers.isOn(WAVE_LAYER);
    for (const w of this.spreading) {
      w.age += dt;
      w.front = Math.min(w.radius, w.speed * w.age);
      this.deliver(w, (t) => flush || t.distance <= w.front, true);
    }
    this.spreading = flush ? [] : this.spreading.filter((w) => w.front < w.radius);
  }

  /** 待っている敵のうち arrived のものへ、遠い順に当てて押す */
  private deliver(w: Wave, arrived: (t: BlastTarget) => boolean, delayed: boolean): void {
    const now = w.pending.filter(arrived).reverse();
    w.pending = w.pending.filter((t) => !now.includes(t));
    for (const t of now) {
      if (!this.enemies.includes(t.enemy)) continue;
      this.onBlastHit(t.enemy, t.damage, t.distance, delayed);
      const pushed = this.pushOut(w, t.enemy);
      if (pushed && t.enemy === w.direct) this.direct = { speed: w.pushSpeed, maxDist: w.pushDist };
    }
  }

  /** 着弾点から外向きに押す（層 blastWave ON の時だけ）。押したら true */
  private pushOut(w: Wave, e: Enemy): boolean {
    if (!layers.isOn(WAVE_LAYER) || w.pushSpeed <= 0) return false;
    const dx = e.root.position.x - w.x;
    const dz = e.root.position.z - w.z;
    const center = Math.hypot(dx, dz) <= B.wave.centerRadius;
    this.push(e.id, center ? w.shotX : dx, center ? w.shotZ : dz, w.pushSpeed, w.pushDist);
    return true;
  }
}
