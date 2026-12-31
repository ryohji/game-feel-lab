// 雷撃（PBI-30a1。層 swWeapon）: 押して狙い、離すと狙った地点へ雷が落ちて、半径内の敵全員に 1 回ずつ当たる。
// 溜めは弓（BowShot）と同じ: 押した秒数 / chargeTime = r（0..1）→ ダメージと半径を min〜max で補間。溜め切っても離すまで落ちない。
// 落ちる所（離した時に決める）: 押した時に狙った敵（タップ・ソフトエイム）→ 向きから aimDeg 以内・range 以内の一番近い敵 → 向きの emptyDistance 先。
//   狙った敵が range の外なら、その方向の range 先へ落ちる（外れる）。敵のいない所が岩・幹の中なら、体のある側の縁へずらす。
// 上から落ちるので、間にある岩・木・崖はさえぎらない。落ちた所と足元の地面の差が近接の届く高低差（meleeLevel）を超える敵には、半径内でも当たらない（崖の上と下）。
// 離してから fallSteps step で当たる（ヒットストップ中は止まる）。待ちの間に武器を替えても・打ち切っても落ちる（飛んでいる矢と同じ）。
// 層 OFF = 押した瞬間に溜めなし（r = offRatio）で落とす。閃光・輪・止めは lightningFx.ts。硬直は enemyStun.ts（30a2）、連鎖（30b）は onLand の targets から始める。
// 値はすべて tuning.ts の LIGHTNING_STRIKE（毎回読む）。
import { LIGHTNING_STRIKE as L } from '../tuning';
import { layers } from '../engine/layers';
import { bodyReach, type Enemy } from './enemies';
import type { Player } from './player';
import { solids } from './rock';
import { angleDiff } from './softAim';
import { meleeLevel, stageOn } from './stage';

const LAYER = 'swWeapon';
const DEG = Math.PI / 180;

interface Spot { x: number; z: number }

/** 落ちる雷 1 本。left = 当たるまでの残り step */
export interface Strike extends Spot {
  readonly ratio: number;
  readonly radius: number;
  readonly damage: number;
  left: number;
}

const lerp = (a: number, b: number, r: number): number => a + (b - a) * r;

export class LightningStrike {
  /** 敵に当たった（呼び出し側 = Combat がヒット数・hit イベントに数える）。(x, z) = 落ちた所 */
  onStrikeHit: (e: Enemy, damage: number, x: number, z: number) => void = () => {};
  /** 溜めの割合の通知（武器の見た目） */
  onCharge: (r: number) => void = () => {};
  /** 離して落ち始めた通知・落ちた通知（見た目と手応え用。targets = 当たった敵。落ちた所に近い順） */
  onFire: (s: Strike) => void = () => {};
  onLand: (s: Strike, targets: readonly Enemy[]) => void = () => {};
  /** 押した時に狙った敵（Combat が渡す） */
  aimed: () => Enemy | null = () => null;
  /** 落とした数・当たりの累計 */
  fired = 0;
  hits = 0;
  /** 落ちている雷は updateSim が進めるので、Combat に進めてもらう弾はない */
  readonly activeBolts = 0;
  private target: Enemy | null = null;
  private charging = false;
  private charged = 0;
  private recoveryLeft = 0;
  private falling: Strike[] = [];

  constructor(private readonly player: Player, private readonly enemies: readonly Enemy[]) {}

  /** 溜め・硬直の最中（次の押下を受けない） */
  get busy(): boolean { return this.charging || this.recoveryLeft > 0; }
  get isCharging(): boolean { return this.charging; }
  /** 今の溜めの割合（溜めていない時 0） */
  get chargeRatio(): number { return this.charging ? this.ratio() : 0; }
  /** 落ちている途中の雷（古い順） */
  get strikes(): readonly Strike[] { return this.falling; }

  /** 溜めの割合 r の当たる半径（m） */
  static radiusOf(r: number): number { return lerp(L.minRadius, L.maxRadius, r); }

  /** 上から落ちるので、地形はさえぎらない。距離だけ見る（狙う相手選び用） */
  canReach(e: Enemy): boolean {
    const p = this.player.position;
    return Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z) <= L.range;
  }

  /** 今離すと落ちる所 */
  aimPoint(): Spot {
    const p = this.player.position;
    const locked = this.target && this.enemies.includes(this.target) && this.offset(this.target) <= L.aimDeg * DEG ? this.target : null;
    const e = locked ?? this.nearestAhead();
    if (e && this.canReach(e)) return { x: e.root.position.x, z: e.root.position.z };
    if (e) {
      const [dx, dz] = [e.root.position.x - p.x, e.root.position.z - p.z];
      const k = L.range / Math.hypot(dx, dz);
      return this.offRock({ x: p.x + dx * k, z: p.z + dz * k });
    }
    const f = this.player.facing;
    return this.offRock({ x: p.x + Math.cos(f) * L.emptyDistance, z: p.z - Math.sin(f) * L.emptyDistance });
  }

  /** 押下: 層 ON なら狙って溜め始め、OFF ならすぐ落とす */
  press(): void {
    if (this.busy) return;
    this.target = this.aimed();
    if (!layers.isOn(LAYER)) { this.release(Math.min(1, Math.max(0, L.offRatio))); return; }
    this.charging = true;
    this.charged = 0;
    this.onCharge(0);
  }

  /** 溜め・硬直を打ち切る（被弾・防御へのキャンセル）。落ち始めた雷はそのまま */
  cancel(): void {
    if (this.charging) this.onCharge(0);
    this.charging = false;
    this.recoveryLeft = 0;
    this.target = null;
  }

  /** held = 攻撃を押し続けているか */
  update(dt: number, held: boolean): void {
    if (!this.charging) { this.recoveryLeft = Math.max(0, this.recoveryLeft - dt); return; }
    if (held) {
      this.charged = Math.min(L.chargeTime, this.charged + dt);
      this.onCharge(this.ratio());
      return;
    }
    const r = this.ratio();
    this.charging = false;
    this.onCharge(0);
    this.release(r);
  }

  /** シミュレーション step: 落ちている雷を進め、着いたら当てる。combat.update より先に呼ぶ（離した tick は進めない） */
  updateSim(): void {
    if (this.falling.length === 0) return;
    for (const s of this.falling) s.left--;
    const landed = this.falling.filter((s) => s.left <= 0);
    this.falling = this.falling.filter((s) => s.left > 0);
    for (const s of landed) this.land(s);
  }

  private ratio(): number { return L.chargeTime > 0 ? Math.min(1, this.charged / L.chargeTime) : 1; }

  private release(r: number): void {
    const s: Strike = { ...this.aimPoint(), ratio: r, radius: LightningStrike.radiusOf(r), damage: Math.round(lerp(L.minDamage, L.maxDamage, r)), left: L.fallSteps };
    this.target = null;
    this.falling.push(s);
    this.fired++;
    this.recoveryLeft = L.recovery;
    this.onFire(s);
  }

  private land(s: Strike): void {
    const gap = (e: Enemy): number => Math.hypot(e.root.position.x - s.x, e.root.position.z - s.z) - bodyReach(e);
    const targets = this.enemies.filter((e) => gap(e) <= s.radius && meleeLevel(s, e.root.position)).sort((a, b) => gap(a) - gap(b));
    // 遠い順に数える（直前に当てた敵 = 落ちた所に一番近い敵にする。爆発と同じ）
    for (const e of [...targets].reverse()) { this.hits++; this.onStrikeHit(e, s.damage, s.x, s.z); }
    this.onLand(s, targets);
  }

  /** 向きから敵の方向までの角度（rad、0 以上） */
  private offset(e: Enemy): number {
    const p = this.player.position;
    return Math.abs(angleDiff(this.player.facing, Math.atan2(p.z - e.root.position.z, e.root.position.x - p.x)));
  }

  private nearestAhead(): Enemy | null {
    const p = this.player.position;
    let best: Enemy | null = null;
    let bestD = Infinity;
    for (const e of this.enemies) {
      const d = Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z);
      if (d < bestD && this.canReach(e) && this.offset(e) <= L.aimDeg * DEG) { best = e; bestD = d; }
    }
    return best;
  }

  /** 岩・幹の中なら、プレイヤーへ向かって縁の外 rockGap m まで戻す */
  private offRock(to: Spot): Spot {
    if (!stageOn()) return to;
    const p = this.player.position;
    const len = Math.hypot(to.x - p.x, to.z - p.z);
    let d = len;
    const at = (m: number): Spot => ({ x: p.x + ((to.x - p.x) * m) / len, z: p.z + ((to.z - p.z) * m) / len });
    const inside = (m: number): boolean => { const q = at(m); return solids().some((k) => Math.hypot(q.x - k.x, q.z - k.z) < k.radius + L.rockGap); };
    while (d > 0 && inside(d)) d -= L.rockStep;
    return at(Math.max(0, d));
  }
}
