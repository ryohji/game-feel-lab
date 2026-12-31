// 溜めて返す（PBI-45。層 swDefense）。押し続け溜め（層 swWeapon。長押しも溜めに入ってから）に乗せる:
// - 吸収: EnemyAI.canHit（攻撃が当たる tick）で溜め中なら当てさせない（被弾処理なし = のけぞらず溜めも切れない。スーパーアーマー）。
//   溜めを boostStages 段ぶん足し（Combat.addCharge）、短いヒットストップと発光。受けた敵を覚えて「返し技」を構える。
// - 返し技: 構えたまま離した振り（溜めの振り）は、振り始めに受けた敵へ向き直り（Combat.swingAim）、範囲 rangeMul 倍（Combat.rangeScale）・
//   ダメージ damageMul 倍（Combat.damageScale）、受けた敵が magnetRange 以内なら必ず当たる（Combat.forceHit）。作りは parry.ts と同じ。
// - 返し技の受け（PBI-81）: 返し技の振り始め〜着弾の間に来た攻撃も当てさせない（連撃の 2 発目で振りが止まらないように）。
//   溜めの追加・吸収の数・ヒットストップはなし、火花だけ。着弾後の硬直は無防備。
// 層 OFF では何もしない = 37 の溜めのみ（溜め中に当たっても発光だけで溜めは続く）。
import { CHARGE_COUNTER as C } from '../tuning';
import { layers } from '../engine/layers';
import { onSwing } from '../engine/events';
import type { Enemy } from './enemies';

/** 溜めの割合（0..1）→ 溜め段階（0..stages） */
export function chargeStage(ratio: number): number {
  const n = Math.max(1, Math.round(C.stages));
  return Math.min(n, Math.floor(Math.max(0, ratio) * n + 1e-9));
}

export interface ChargeHost {
  readonly isCharging: boolean;
  readonly chargeRatio: number;
  /** 振り始め〜着弾の間か（溜め・硬直は含まない） */
  readonly isStriking: boolean;
  readonly swings: number;
  /** 溜めを足す（割合で。溜め中だけ） */
  addChargeRatio(r: number): void;
}

export class ChargeCounter {
  /** 受けた敵（返し技の吸着先。溜め中だけ） */
  private target: Enemy | null = null;
  /** 返し技の振りの吸着先 */
  private lastTarget: Enemy | null = null;
  /** 吸収した攻撃の敵（その攻撃の持続が終わるまで当てさせない。離した後に同じ攻撃が当たり直さないように） */
  private absorbed = new Set<string>();
  /** 返し技の振り（Combat.swings の番号。-1 = なし） */
  private counterSwing = -1;
  /** smoke 用: 吸収回数・吸収前後の段階・返し技の振りの回数・当てた回数 */
  absorbs = 0;
  stageBefore = -1;
  stageAfter = -1;
  counterSwings = 0;
  counterHits = 0;

  constructor(private combat: ChargeHost, private playerPos: () => { x: number; z: number },
    private addHitStop: (steps: number) => void, private flash: () => void, private isAttacking: (id: string) => boolean) {
    onSwing(() => {
      if (!this.on || !this.target) return;
      this.counterSwing = this.combat.swings;
      this.lastTarget = this.target;
      this.target = null;
      this.counterSwings++;
    });
  }

  get on(): boolean {
    return layers.isOn('swDefense');
  }

  /** 今の溜め段階（0..stages） */
  get stage(): number {
    return chargeStage(this.combat.chargeRatio);
  }

  /** EnemyAI.canHit から呼ぶ。溜め中なら吸収して true（当てさせない）。返し技の振りの間は受けるだけで true（PBI-81） */
  tryAbsorb(enemy: Enemy): boolean {
    if (!this.on) return false;
    if (this.absorbed.has(enemy.id)) return true;
    if (this.combat.isStriking && this.isCounter()) {
      this.absorbed.add(enemy.id);
      return true;
    }
    if (!this.combat.isCharging) return false;
    this.stageBefore = this.stage;
    this.combat.addChargeRatio(Math.max(0, C.boostStages) / Math.max(1, Math.round(C.stages)));
    this.stageAfter = this.stage;
    this.target = enemy;
    this.absorbed.add(enemy.id);
    this.absorbs++;
    this.addHitStop(C.absorbHitStopSteps);
    this.flash();
    return true;
  }

  private isCounter(): boolean {
    return this.on && this.counterSwing >= 0 && this.counterSwing === this.combat.swings;
  }

  /** Combat.swingAim へ: 構えていれば受けた敵（振り始めにその敵へ向き直る） */
  swingAim(): Enemy | null {
    return this.on ? this.target : null;
  }

  /** Combat.rangeScale へ: 返し技なら rangeMul */
  rangeScale(): number {
    return this.isCounter() ? C.rangeMul : 1;
  }

  /** Combat.damageScale へ: 返し技なら damageMul */
  damageScale(): number {
    if (!this.isCounter()) return 1;
    this.counterHits++;
    return C.damageMul;
  }

  /** Combat.forceHit へ: 返し技で受けた敵が magnetRange 以内なら必ず当てる */
  forceHit(id: string): boolean {
    const t = this.counterTargetOf();
    if (!t || t.id !== id) return false;
    const p = this.playerPos();
    return Math.hypot(t.root.position.x - p.x, t.root.position.z - p.z) <= C.magnetRange;
  }

  private counterTargetOf(): Enemy | null {
    return this.isCounter() ? this.lastTarget : null;
  }

  /** シミュレーション step（combat.update の後）。振らずに溜めが終わった（キャンセル等）なら構えを解く */
  updateSim(): void {
    if (!this.on) { if (this.target || this.counterSwing >= 0 || this.absorbed.size) this.reset(); return; }
    if (this.target && !this.combat.isCharging) this.target = null;
    this.absorbed.forEach((id) => { if (!this.isAttacking(id)) this.absorbed.delete(id); });
  }

  /** 倒れた敵（PBI-82a）への返し技の狙いを捨てる */
  forget(id: string): void {
    if (this.target?.id === id) this.target = null;
    if (this.lastTarget?.id === id) this.lastTarget = null;
    this.absorbed.delete(id);
  }

  /** 層 OFF / 敵 AI OFF */
  reset(): void {
    this.target = null;
    this.lastTarget = null;
    this.counterSwing = -1;
    this.absorbed.clear();
  }
}
