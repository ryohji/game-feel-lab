// 層 hitStreak（PBI-40b）: 連続ヒットで振りが強化される。
// プレイヤーのヒットを HIT_STREAK.graceSec（ゲーム時間）内に重ねた数 count から段階（0 通常 / 1 強化 / 2 締め技）を決め、
// 振り始め（swing イベント）にその段階を振り全体へ固定する（swingStage）。締め技の振りを始めたら count は 0 から数え直す。
// 倍率は Combat.damageScale / rangeScale・HitReaction.knockbackScale・SwordTrail の style へ渡す。層 OFF では常に段階 0・倍率 1。
import { HIT_STREAK as H } from '../tuning';
import { layers } from '../engine/layers';
import { onHit, onSwing } from '../engine/events';

const LAYER = 'hitStreak';

export class HitStreak {
  /** 猶予内に重ねたヒット数（途切れたら 0） */
  count = 0;
  /** 今の振りに固定した段階（振っていない間は最後の振りの段階） */
  swingStage = 0;
  /** 今の振りを始めた時の count（締め技で数え直す前の値。スモーク確認用） */
  swingCount = 0;
  /** 段階の最高到達・途切れ回数・締め技の回数（スモーク確認用） */
  peakStage = 0;
  breaks = 0;
  finishers = 0;
  private sinceHit = 0;

  constructor(private playerId: string, private isSwinging: () => boolean) {
    onHit(({ attackerId }) => {
      if (attackerId !== this.playerId || !layers.isOn(LAYER)) return;
      this.count++;
      this.sinceHit = 0;
    });
    onSwing(({ attackerId }) => {
      if (attackerId !== this.playerId || !layers.isOn(LAYER)) return;
      this.swingStage = this.stage;
      this.swingCount = this.count;
      this.peakStage = Math.max(this.peakStage, this.swingStage);
      if (this.swingStage >= H.finisherStage) { this.finishers++; this.count = 0; this.sinceHit = 0; }
    });
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.reset(); });
  }

  /** 今の count での段階（次の振りに乗る段階） */
  get stage(): number {
    if (!layers.isOn(LAYER)) return 0;
    if (this.count >= H.finisherHits) return H.finisherStage;
    return this.count >= H.boostHits ? 1 : 0;
  }

  /** 振りの最中だけ固定段階を効かせる（振り終わり後の余韻・層 OFF は 0） */
  private get active(): number {
    return layers.isOn(LAYER) && this.isSwinging() ? this.swingStage : 0;
  }

  get trailWidthMul(): number { return H.trailWidthMul[this.active]; }
  get trailColor(): number | undefined { return this.active >= H.finisherStage ? H.finisherTrailColor : undefined; }
  get knockbackMul(): number { return H.knockbackMul[this.active]; }
  get damageMul(): number { return H.damageMul[this.active]; }
  get rangeMul(): number { return H.rangeMul[this.active]; }

  /**
   * 締め技の専用モーション（PBI-40c）。振り始め（swing イベントの直後）に Combat から呼ばれ、今の振りが締め技で、
   * 武器が HIT_STREAK.finisherMotion に載っていて、段が掃く払い（arc・多段でない）なら置き換え値を返す。それ以外 null
   */
  finisherMotion(weaponId: string, step: { hitShape: { kind: string }; motion: { multiHit?: unknown } }): { arcDeg: number; durationMul: number } | null {
    if (this.active < H.finisherStage || step.hitShape.kind !== 'arc' || step.motion.multiHit) return null;
    return H.finisherMotion[weaponId] ?? null;
  }

  /** シミュレーション step ごと（ヒットストップで止まった step では呼ばない）。猶予切れで途切れる */
  tickGame(dt: number, freeze = false): void {
    if (freeze || this.count === 0) return;
    this.sinceHit += dt;
    if (this.sinceHit > H.graceSec) { this.count = 0; this.sinceHit = 0; this.breaks++; }
  }

  reset(): void {
    this.count = 0;
    this.sinceHit = 0;
    this.swingStage = 0;
    this.swingCount = 0;
  }
}
