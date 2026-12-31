// 雷撃の連鎖（PBI-30b。層 swWeapon）: 雷が当たった敵から、まだ当たっていない近い敵へ、稲妻が 1 本ずつ順に飛ぶ。
// - 1 段目は、雷に直接当たった敵たちと外の敵のうち一番近い組み合わせ。2 段目からは、最後に当てた敵から一番近い敵へ
// - 届くのは中心の間の距離 - 相手の体格の補正が reach 以内で、足元の地面の差が近接の届く高低差（meleeLevel）以内の敵。岩・木はさえぎらない（雷と同じ）
// - 飛び始めてから stepDelay step で当たる（ヒットストップ中は止まる）。1 発の雷につき、同じ敵には 1 回だけ（直接の当たりを含む）
// - 飛んでいる間に相手が倒れたら、同じ所から選び直す。元の敵が倒れたら、最後に立っていた所から続ける
// - 武器を替えても・打ち切っても最後まで飛ぶ（落ちる雷と同じ）。層を OFF にしたらその場で消える
// 見た目は lightningChainFx.ts。値はすべて tuning.ts の LIGHTNING_CHAIN（毎回読む）。
import { LIGHTNING_CHAIN as C } from '../tuning';
import { layers } from '../engine/layers';
import { bodyReach, type Enemy } from './enemies';
import type { Strike } from './lightningStrike';
import { meleeLevel } from './stage';

const LAYER = 'swWeapon';

/** 稲妻の出どころ。敵が立っている間は敵の今の位置、倒れたら最後の位置 */
export interface ChainEnd { readonly enemy: Enemy; x: number; y: number; z: number }

/** 飛んでいる稲妻 1 本。left = 当たるまでの残り step、index = 何段目か（1 から） */
export interface ChainLink {
  readonly ratio: number;
  readonly damage: number;
  readonly from: ChainEnd;
  readonly to: ChainEnd;
  readonly index: number;
  readonly max: number;
  readonly struck: Set<string>;
  left: number;
}

const endOf = (e: Enemy): ChainEnd => ({ enemy: e, x: e.root.position.x, y: e.root.position.y, z: e.root.position.z });

export class LightningChain {
  /** 敵に当たった（ヒット数・硬直は呼び出し側が付ける） */
  onHit: (link: ChainLink) => void = () => {};
  /** 飛び始めた・着く前に消えた通知（見た目用） */
  onLaunch: (link: ChainLink) => void = () => {};
  onDrop: (link: ChainLink) => void = () => {};
  /** 当たりの累計（確認用） */
  hits = 0;
  private links: ChainLink[] = [];

  /** enemies = 立っている敵 */
  constructor(private readonly enemies: readonly Enemy[]) {
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.links = []; });
  }

  /** 飛んでいる稲妻（古い順） */
  get active(): readonly ChainLink[] { return this.links; }

  /** 溜めの割合 r の段数の上限 */
  static linksOf(r: number): number { return Math.round(C.minLinks + (C.maxLinks - C.minLinks) * r); }

  /** 雷が落ちて targets に当たった時に呼ぶ */
  start(s: Strike, targets: readonly Enemy[]): void {
    if (!layers.isOn(LAYER) || targets.length === 0) return;
    this.launch({ ratio: s.ratio, damage: Math.max(1, Math.round(s.damage * C.damageScale)), max: LightningChain.linksOf(s.ratio), struck: new Set(targets.map((e) => e.id)) }, targets.map(endOf), 1);
  }

  /** シミュレーション step。strike.updateSim より先に呼ぶ（飛び始めた tick は進めない） */
  updateSim(): void {
    if (this.links.length === 0) return;
    const now = this.links;
    this.links = [];
    for (const k of now) {
      for (const end of [k.from, k.to]) this.follow(end);
      if (!this.enemies.includes(k.to.enemy)) {
        this.onDrop(k);
        this.launch(k, [k.from], k.index);
      } else if (--k.left > 0) this.links.push(k);
      else {
        k.struck.add(k.to.enemy.id);
        this.hits++;
        this.onHit(k);
        this.launch(k, [{ ...k.to }], k.index + 1);
      }
    }
  }

  private follow(end: ChainEnd): void {
    if (this.enemies.includes(end.enemy)) ({ x: end.x, y: end.y, z: end.z } = end.enemy.root.position);
  }

  /** froms のどれかから一番近い、まだ当たっていない敵へ飛ばす。届く敵がいなければ終わり */
  private launch(k: Pick<ChainLink, 'ratio' | 'damage' | 'max' | 'struck'>, froms: readonly ChainEnd[], index: number): void {
    if (index > k.max) return;
    let best: { from: ChainEnd; to: Enemy } | null = null;
    let bestD = C.reach;
    for (const from of froms) for (const to of this.enemies) {
      const p = to.root.position;
      const d = Math.hypot(p.x - from.x, p.z - from.z) - bodyReach(to);
      if (d > bestD || (best && d === bestD) || k.struck.has(to.id) || !meleeLevel(from, p)) continue;
      best = { from, to };
      bestD = d;
    }
    if (!best) return;
    const link: ChainLink = { ratio: k.ratio, damage: k.damage, max: k.max, struck: k.struck, from: best.from, to: endOf(best.to), index, left: Math.max(1, C.stepDelay) };
    this.links.push(link);
    this.onLaunch(link);
  }
}
