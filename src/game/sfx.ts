// 効果音。WebAudio でその場で合成する。層 swHit が ON のときだけ鳴らす。
// AudioContext は最初のユーザー操作で作成/resume する（スマホの自動再生制限）。
// 非対応環境・音量 0・層 OFF では何もしない（例外を出さない）。
import { SFX, type GuardFxKind } from '../tuning';
import { onHit, onSwing } from '../engine/events';
import { layers } from '../engine/layers';

const LAYER = 'swHit';

type AudioCtor = typeof AudioContext;
type RingSound = (typeof SFX.guard)[GuardFxKind];

export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastHit = -Infinity;
  /** テスト用: 鳴らした回数 */
  played = { hit: 0, swing: 0 };
  /** テスト用: 切替が許して鳴らそうとした回数（AudioContext の有無に依らない） */
  requested = { hit: 0, swing: 0 };
  /** テスト用: 受けの音（PBI-51）を鳴らそうとした回数 / 鳴らした回数（種類別） */
  guardRequested: Record<GuardFxKind, number> = { guardBounce: 0, justEvade: 0, parry: 0, chargeCounter: 0 };
  guardPlayed: Record<GuardFxKind, number> = { guardBounce: 0, justEvade: 0, parry: 0, chargeCounter: 0 };

  /** テスト用: 敵の受け流しの音（PBI-80b）を鳴らそうとした回数 */
  enemyParryRequested = 0;
  private lastEnemyParry = -Infinity;

  constructor() {
    const unlock = () => this.unlock();
    SFX.unlockEvents.forEach((ev) => window.addEventListener(ev, unlock, { passive: true }));
    onSwing(() => { if (layers.isOn(LAYER)) { this.requested.swing++; this.playSwing(); } });
    onHit(() => { if (layers.isOn(LAYER)) { this.requested.hit++; this.playHit(); } });
  }

  private unlock(): void {
    try {
      if (!this.ctx) {
        const w = window as unknown as { AudioContext?: AudioCtor; webkitAudioContext?: AudioCtor };
        const Ctor = w.AudioContext ?? w.webkitAudioContext;
        if (!Ctor) return;
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = SFX.masterVolume;
        this.master.connect(this.ctx.destination);
        this.noise = this.makeNoise(this.ctx);
      }
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    } catch {
      this.ctx = null;
      this.master = null;
    }
  }

  private makeNoise(ctx: AudioContext): AudioBuffer {
    const len = Math.ceil(ctx.sampleRate * Math.max(SFX.swing.duration, SFX.hit.noiseDuration, SFX.enemyParry.noiseDuration, ...Object.values(SFX.guard).map((g) => g.noiseDuration)));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  /** 鳴らせる状態なら ctx を返す */
  private ready(volume: number): AudioContext | null {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return null;
    if (ctx.state !== 'running' || SFX.masterVolume <= 0 || volume <= 0) return null;
    this.master.gain.value = SFX.masterVolume;
    return ctx;
  }

  private envelope(ctx: AudioContext, peak: number, t0: number, attack: number, dur: number): GainNode {
    const g = ctx.createGain();
    g.gain.setValueAtTime(attack > 0 ? SFX.floorGain : peak, t0);
    if (attack > 0) g.gain.linearRampToValueAtTime(peak, t0 + attack);
    g.gain.exponentialRampToValueAtTime(SFX.floorGain, t0 + dur);
    g.connect(this.master!);
    return g;
  }

  private noiseBurst(ctx: AudioContext): AudioBufferSourceNode {
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true; // 素材より長い音（PBI-82b のとどめ）は繰り返す。素材を延ばすと Math.random を使う数が変わり、前の版と毎 tick 比べられなくなる
    return src;
  }

  playSwing(): void {
    const c = SFX.swing;
    try {
      const ctx = this.ready(c.volume);
      if (!ctx) return;
      const t0 = ctx.currentTime;
      const env = this.envelope(ctx, c.volume, t0, c.attack, c.duration);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = c.q;
      bp.frequency.setValueAtTime(c.freqStart, t0);
      bp.frequency.exponentialRampToValueAtTime(c.freqEnd, t0 + c.duration);
      bp.connect(env);
      const src = this.noiseBurst(ctx);
      src.connect(bp);
      src.start(t0);
      src.stop(t0 + c.duration);
      this.played.swing++;
    } catch { /* 音は演出なので失敗しても無視 */ }
  }

  playHit(): void {
    const c = SFX.hit;
    try {
      const ctx = this.ready(c.volume);
      if (!ctx) return;
      const t0 = ctx.currentTime;
      if (t0 - this.lastHit < c.minInterval) return;
      this.lastHit = t0;
      // 打撃トーン
      const toneEnv = this.envelope(ctx, c.volume, t0, 0, c.toneDuration);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(c.toneFreqStart, t0);
      osc.frequency.exponentialRampToValueAtTime(c.toneFreqEnd, t0 + c.toneDuration);
      osc.connect(toneEnv);
      osc.start(t0);
      osc.stop(t0 + c.toneDuration);
      // アタックのノイズ
      const nEnv = this.envelope(ctx, c.volume * c.noiseGain, t0, 0, c.noiseDuration);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = c.noiseFreq;
      bp.Q.value = c.noiseQ;
      bp.connect(nEnv);
      const src = this.noiseBurst(ctx);
      src.connect(bp);
      src.start(t0);
      src.stop(t0 + c.noiseDuration);
      this.played.hit++;
    } catch { /* 無視 */ }
  }

  /** 受けの音（PBI-51）。層 swHit が OFF なら鳴らさない（guardFx 層の判定は呼ぶ側） */
  playGuard(kind: GuardFxKind): void {
    if (!layers.isOn(LAYER)) return;
    this.guardRequested[kind]++;
    if (this.playRing(SFX.guard[kind])) this.guardPlayed[kind]++;
  }

  /** 敵の受け流しの音（PBI-80b）。byPlayer = プレイヤーの攻撃を弾いた（敵同士は小さく） */
  playEnemyParry(byPlayer: boolean): void {
    if (!layers.isOn(LAYER)) return;
    this.enemyParryRequested++;
    const c = SFX.enemyParry;
    const now = this.ctx?.currentTime ?? 0;
    if (now - this.lastEnemyParry < c.minInterval) return;
    if (this.playRing(byPlayer ? c : { ...c, volume: c.volume * c.battleGain })) this.lastEnemyParry = now;
  }

  /** テスト用: とどめの音・敵が戻る音（PBI-82b）を鳴らそうとした回数 */
  lifeRequested = { defeat: 0, back: 0 };
  private lastLife = { defeat: -Infinity, back: -Infinity };

  playDefeat(): void { this.playLife('defeat'); }
  playReturn(): void { this.playLife('back'); }

  private playLife(kind: 'defeat' | 'back'): void {
    if (!layers.isOn(LAYER)) return;
    this.lifeRequested[kind]++;
    const c = SFX[kind];
    const now = this.ctx?.currentTime ?? 0;
    if (now - this.lastLife[kind] >= c.minInterval && this.playRing(c)) this.lastLife[kind] = now;
  }

  /** 金属音（トーン + 短いノイズ）を鳴らす。鳴らせたら true */
  private playRing(c: RingSound): boolean {
    try {
      const ctx = this.ready(c.volume);
      if (!ctx) return false;
      const t0 = ctx.currentTime;
      const toneEnv = this.envelope(ctx, c.volume, t0, 0, c.duration);
      const osc = ctx.createOscillator();
      osc.type = c.type;
      osc.frequency.setValueAtTime(c.freqStart, t0);
      osc.frequency.exponentialRampToValueAtTime(c.freqEnd, t0 + c.duration);
      osc.connect(toneEnv);
      osc.start(t0);
      osc.stop(t0 + c.duration);
      const nEnv = this.envelope(ctx, c.volume * c.noiseGain, t0, 0, c.noiseDuration);
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = c.noiseFreq;
      bp.Q.value = c.noiseQ;
      bp.connect(nEnv);
      const src = this.noiseBurst(ctx);
      src.connect(bp);
      src.start(t0);
      src.stop(t0 + c.noiseDuration);
      return true;
    } catch { return false; }
  }
}
