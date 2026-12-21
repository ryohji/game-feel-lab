// 層 padRumble（PBI-68b1）: ゲームパッドの振動。ヒット・ヒットストップの始まり・ジャンプ叩きつけの着地を、
// 接続中のパッドの vibrationActuator.playEffect('dual-rumble', …) で震わせる。ゲームの状態は読むだけで変えない（OFF と毎 tick 同じ）。
// 1 step に重なった出来事は成分ごとの最大にまとめ、次の step の頭（update）で 1 回だけ渡す。層 OFF・未接続・非対応・倍率 0 なら呼ばない。
import { PAD_RUMBLE as R } from '../tuning';
import { layers } from '../engine/layers';
import { onHit } from '../engine/events';

export type RumbleKind = keyof typeof R.effects;
export interface RumbleParams { startDelay: number; duration: number; strongMagnitude: number; weakMagnitude: number }
interface Pending { kinds: RumbleKind[]; strong: number; weak: number; duration: number }

type Actuator = { playEffect?: (type: string, params: RumbleParams) => Promise<unknown> | unknown };

/** 出来事 1 件の渡す値（倍率を掛け、強さは 1 で頭打ち）。steps = ヒットストップの step 数（stop だけ使う） */
export const rumbleParams = (kind: RumbleKind, steps = 1, strength = R.strengthScale, length = R.durationScale): RumbleParams => {
  const e = R.effects[kind];
  const n = kind === 'stop' ? steps : 1;
  return { startDelay: 0, duration: e.durationMs * n * length, strongMagnitude: Math.min(1, e.strong * strength), weakMagnitude: Math.min(1, e.weak * strength) };
};

export class PadRumble {
  /** 直近の呼び出し（smoke 用。kinds = まとめた出来事） */
  log: { kinds: RumbleKind[]; params: RumbleParams }[] = [];
  /** playEffect を呼んだ回数 / 出来事はあったが呼ばなかった回数（未接続・非対応・倍率 0）/ 呼び出しの例外・拒否 */
  calls = 0;
  skipped = 0;
  failures = 0;
  private pending: Pending | null = null;
  private wasStopping = false;

  /** pad = 接続中の Gamepad（なければ null）、stopSteps = ヒットストップの残り step 数 */
  constructor(private pad: () => Gamepad | null, private stopSteps: () => number) {
    onHit(() => this.request('hit'));
    layers.subscribe((id, on) => { if (id === 'padRumble' && !on) this.pending = null; });
  }

  /** 出来事を受ける（層 OFF なら何もしない） */
  request(kind: RumbleKind, steps = 1): void {
    if (!layers.isOn('padRumble')) return;
    const p = rumbleParams(kind, steps);
    const q = this.pending;
    if (!q) { this.pending = { kinds: [kind], strong: p.strongMagnitude, weak: p.weakMagnitude, duration: p.duration }; return; }
    q.kinds.push(kind);
    q.strong = Math.max(q.strong, p.strongMagnitude);
    q.weak = Math.max(q.weak, p.weakMagnitude);
    q.duration = Math.max(q.duration, p.duration);
  }

  /** 1 step ごとに頭で呼ぶ: ヒットストップの始まりを拾い、溜まった出来事を 1 回渡す */
  update(): void {
    const steps = this.stopSteps();
    const stopping = steps > 0;
    if (stopping && !this.wasStopping) this.request('stop', steps);
    this.wasStopping = stopping;
    const q = this.pending;
    this.pending = null;
    if (!q || !layers.isOn('padRumble')) return;
    const act = (this.pad()?.vibrationActuator ?? null) as Actuator | null;
    if (!act || typeof act.playEffect !== 'function' || q.duration <= 0 || (q.strong <= 0 && q.weak <= 0)) { this.skipped++; return; }
    const params: RumbleParams = { startDelay: 0, duration: q.duration, strongMagnitude: q.strong, weakMagnitude: q.weak };
    try {
      const r = act.playEffect(R.effectType, params);
      if (r && typeof (r as Promise<unknown>).catch === 'function') (r as Promise<unknown>).catch(() => { this.failures++; });
    } catch { this.failures++; return; }
    this.calls++;
    this.log.push({ kinds: q.kinds, params });
    if (this.log.length > R.logMax) this.log.shift();
  }
}
