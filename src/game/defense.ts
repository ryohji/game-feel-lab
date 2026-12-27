// 防御派生の共通土台（PBI-41b。層 swDefense）: プレイヤー状態 idle/attack/evade/guard/hurt と防御入力。
// 防御入力（PC: Shift+攻撃キー、スマホ: 右下の防御ボタン）は、押し続けが DEFENSE.holdThreshold に達したらガード（離すまで）、
// それより前に離したら回避（DEFENSE.evadeTime で evadeDistance 動く）。攻撃と防御は排他:
// - 攻撃中の防御入力: 段の開始から attackCancelAfter 秒（tick 整数に切り上げて比べる。PBI-49）以降なら攻撃をキャンセルして防御へ。前なら保留（defenseBuffer 秒まで）して、その時刻に移る。
// - 防御中（判定待ち含む）の攻撃入力: attackBuffer 秒だけ保持し、防御が明けた時に残っていれば出す。
// 被弾の操作不能（playerHurt.stunned）中は hurt。防御を打ち切り、保留・バッファを捨てる。パリィ・回避の無敵は PBI-42〜45 でこの状態に乗せる。
// 層 OFF では入力をそのまま通す（Shift+攻撃も通常の攻撃）。状態（idle/attack/hurt）だけは smoke 用に出す。
import { DEFENSE as D, LOOP, PLAYER } from '../tuning';
import { mobileQuery } from '../engine/uiKind';
import { layers } from '../engine/layers';
import type { InputState } from '../engine/input';
import type { Combat } from './combat';
import type { Player } from './player';

export type PlayerState = 'idle' | 'attack' | 'evade' | 'guard' | 'hurt';

export interface StateChange {
  tick: number;
  from: PlayerState;
  to: PlayerState;
}

export class Defense {
  state: PlayerState = 'idle';
  /** 状態遷移のログ（smoke 用。最大 DEFENSE.logMax 件） */
  log: StateChange[] = [];
  /** 回避/ガードに入った回数・防御で攻撃をキャンセルした回数・防御明けにバッファから出した攻撃の回数（smoke 用） */
  evades = 0;
  guards = 0;
  cancels = 0;
  bufferedAttacks = 0;
  /** 直前のキャンセルが段の開始から何 tick 目だったか（smoke 用。-1 = なし） */
  lastCancelTicks = -1;
  /** 直前の防御入力の判定（押してから回避/ガードに決まるまでの step 数と結果。smoke 用。-1 / '' = なし） */
  lastJudgeTicks = -1;
  lastJudge: '' | 'evade' | 'guard' = '';
  /** 直前に防御入力の判定待ちを始めた tick（-1 = なし。パリィの窓用。PBI-43） */
  lastPressTick = -1;
  /** 防御入力の判定待ち（押してからの step 数。-1 = なし。浮動小数の積み上げで 1 tick ぶれないよう整数で数える。PBI-50）と、判定待ち中に離したか */
  private reqTicks = -1;
  private reqReleased = false;
  /** 段の開始からの tick 数（攻撃中だけ進む。浮動小数の積み上げで 1 tick 遅れないよう整数で数える） */
  private attackTicks = 0;
  private lastSwings = 0;
  /** 防御中の攻撃入力の残り寿命と狙い */
  private bufLeft = 0;
  private bufTarget: string | null = null;
  /** 回避の経過と方向（ワールド x/z の単位ベクトル） */
  private evadeT = 0;
  private evDx = 0;
  private evDz = 0;

  constructor(private player: Player, private combat: Combat, private isStunned: () => boolean, private tickOf: () => number) {}

  /** 回避の向き（ワールド x, z。体の姿勢用。PBI-74b） */
  get evadeDir(): { dx: number; dz: number } {
    return { dx: this.evDx, dz: this.evDz };
  }

  get on(): boolean {
    return layers.isOn('swDefense');
  }

  /** 防御の最中か（回避/ガード） */
  get defending(): boolean {
    return this.state === 'evade' || this.state === 'guard';
  }

  /** 防御の最中か、防御入力の判定待ち・保留中か（ジャンプを始められない。PBI-10a1） */
  get busy(): boolean {
    return this.defending || this.reqTicks >= 0;
  }

  /** 攻撃キャンセルが可能になる tick 数（attackCancelAfter を LOOP.fixedDt で割って切り上げ） */
  get cancelTicks(): number {
    return toTicks(D.attackCancelAfter);
  }

  /** ガードに決まる押し続けの tick 数（holdThreshold を切り上げ。PBI-50） */
  get holdTicks(): number {
    return Math.max(1, toTicks(D.holdThreshold));
  }

  /** 攻撃中に保留した防御入力の寿命 (tick。defenseBuffer を切り上げ。PBI-50) */
  get bufferTicks(): number {
    return toTicks(D.defenseBuffer);
  }

  /** 押し続けの進み 0..1（判定待ち中だけ。1 でガード）。ボタンの表示用 */
  get holdProgress(): number {
    if (!this.on || this.reqTicks < 0 || this.reqReleased || this.defending) return 0;
    return Math.min(1, this.reqTicks / this.holdTicks);
  }

  /** ヒットストップ中（keepMove）: 押した防御入力だけ覚え、回避中なら移動を止める */
  capture(s: InputState): InputState {
    if (!this.on) return s;
    if (s.defensePressed && this.reqTicks < 0) { this.reqTicks = 0; this.reqReleased = !s.defenseHeld; }
    if (this.reqTicks >= 0 && !s.defenseHeld) this.reqReleased = true;
    return this.state === 'evade' ? { ...s, moveX: 0, moveY: 0 } : s;
  }

  /** 1 step: 入力を状態に通し、combat/player へ渡す入力を返す（攻撃と防御が同時に出ないように書き換える） */
  update(dt: number, s: InputState): InputState {
    if (!this.on) {
      if (this.defending || this.reqTicks >= 0 || this.bufLeft > 0) this.reset();
      this.set(this.isStunned() ? 'hurt' : this.combat.isSwinging ? 'attack' : 'idle');
      return s;
    }
    // 段の開始からの時間（連携の次の段でも数え直す）
    if (this.combat.swings !== this.lastSwings) { this.lastSwings = this.combat.swings; this.attackTicks = 0; }
    this.attackTicks = this.combat.isSwinging ? this.attackTicks + 1 : 0;

    if (s.defensePressed && this.reqTicks < 0 && !this.defending) { this.reqTicks = 0; this.reqReleased = false; this.lastPressTick = this.tickOf(); }
    if (this.reqTicks >= 0) {
      this.reqTicks++;
      if (!s.defenseHeld) this.reqReleased = true;
    }

    if (this.isStunned()) {
      this.reqTicks = -1;
      this.bufLeft = 0;
      this.set('hurt');
      return s;
    }

    let out = s;
    if (this.bufLeft > 0) this.bufLeft = Math.max(0, this.bufLeft - dt);

    if (this.state === 'evade') {
      this.evadeT += dt;
      const t0 = Math.max(0, this.evadeT - dt) / D.evadeTime;
      const t1 = Math.min(1, this.evadeT / Math.max(D.evadeTime, Number.EPSILON));
      const ease = (t: number): number => 1 - (1 - t) * (1 - t);
      const d = (ease(t1) - ease(Math.min(1, t0))) * D.evadeDistance;
      this.player.position.x += this.evDx * d;
      this.player.position.z += this.evDz * d;
      out = this.holdAttack({ ...out, moveX: 0, moveY: 0 });
      if (t1 >= 1) out = this.endDefense(out);
      return out;
    }
    if (this.state === 'guard') {
      if (!s.defenseHeld) return this.endDefense(this.holdAttack(out));
      return this.holdAttack({ ...out, moveX: out.moveX * D.guardMoveScale, moveY: out.moveY * D.guardMoveScale });
    }

    // 防御入力の保留・判定待ち
    if (this.reqTicks >= 0) {
      if (this.combat.isSwinging && this.attackTicks < this.cancelTicks) {
        // まだキャンセルできない: 保留（寿命切れなら捨てる）。攻撃はそのまま続く
        if (this.reqTicks > this.bufferTicks) this.reqTicks = -1;
        this.set('attack');
        return out;
      }
      const guard = !this.reqReleased && this.reqTicks >= this.holdTicks;
      if (this.reqReleased || guard) {
        if (this.combat.isSwinging) { this.combat.cancel(); this.cancels++; this.lastCancelTicks = this.attackTicks; }
        this.lastJudgeTicks = this.reqTicks;
        this.lastJudge = guard ? 'guard' : 'evade';
        this.reqTicks = -1;
        if (guard) this.startGuard();
        else this.startEvade(s);
        return this.holdAttack({ ...out, moveX: 0, moveY: 0, attackHeld: false });
      }
      // 判定待ち（タップか押し続けか）: 攻撃入力はバッファへ
      out = this.holdAttack(out);
    }
    this.set(this.combat.isSwinging ? 'attack' : 'idle');
    return out;
  }

  /** 防御中/判定待ちの攻撃入力をバッファへ移し、combat には渡さない */
  private holdAttack(s: InputState): InputState {
    if (s.attackPressed) {
      if (D.attackBuffer > 0) { this.bufLeft = D.attackBuffer; this.bufTarget = s.attackTarget; }
    }
    return { ...s, attackPressed: false, attackTarget: null, attackHeld: false };
  }

  /** 防御明け: バッファに攻撃が残っていれば出す */
  private endDefense(s: InputState): InputState {
    this.set('idle');
    if (this.bufLeft > 0) {
      this.bufLeft = 0;
      this.bufferedAttacks++;
      const target = this.bufTarget;
      this.bufTarget = null;
      return { ...s, attackPressed: true, attackTarget: target };
    }
    return s;
  }

  private startEvade(s: InputState): void {
    let dx: number;
    let dz: number;
    if (Math.hypot(s.moveX, s.moveY) >= PLAYER.facingThreshold) {
      // 画面上 (+moveY) = ワールド -z
      const l = Math.hypot(s.moveX, s.moveY);
      dx = s.moveX / l;
      dz = -s.moveY / l;
    } else {
      // 入力なし: 向きの逆（後ろへ）
      const f = this.player.facing;
      dx = -Math.cos(f);
      dz = Math.sin(f);
    }
    this.evDx = dx;
    this.evDz = dz;
    this.evadeT = 0;
    this.evades++;
    this.set('evade');
  }

  private startGuard(): void {
    this.guards++;
    this.set('guard');
  }

  private set(to: PlayerState): void {
    if (to === this.state) return;
    this.log.push({ tick: this.tickOf(), from: this.state, to });
    if (this.log.length > D.logMax) this.log.shift();
    this.state = to;
  }

  /** 層 OFF / 敵 AI OFF: 途中の防御・保留・バッファを捨てる */
  reset(): void {
    this.reqTicks = -1;
    this.reqReleased = false;
    this.bufLeft = 0;
    this.bufTarget = null;
    this.evadeT = 0;
    if (this.defending) this.set(this.combat.isSwinging ? 'attack' : 'idle');
  }
}

/** スマホの防御ボタン（右下）。層 swDefense ON の時だけ表示。ラベルは状態（防御/回避/ガード） */
/** 秒を tick 整数へ（LOOP.fixedDt 単位で切り上げ。浮動小数の誤差 DEFENSE.tickEpsilon は許容） */
export function toTicks(sec: number): number {
  return Math.max(0, Math.ceil(sec / LOOP.fixedDt - D.tickEpsilon));
}

export function createDefenseButton(parent: HTMLElement): { el: HTMLButtonElement; update: (on: boolean, state: PlayerState, hold?: number) => void } {
  const b = D.button;
  const el = document.createElement('button');
  el.dataset.option = 'defense';
  el.textContent = b.labels.idle;
  Object.assign(el.style, {
    position: 'absolute', right: b.right, bottom: b.bottom, width: b.size, height: b.size, borderRadius: b.radius,
    font: b.font, color: b.color, background: b.bg, border: b.border, display: 'none',
    touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', padding: '0', zIndex: b.zIndex,
  });
  parent.appendChild(el);
  // 操作説明（PBI-49）: ボタンの上に「タップ 回避 / 長押し ガード」
  const h = b.hint;
  const hint = document.createElement('div');
  hint.dataset.ui = 'defense-hint';
  hint.textContent = h.text;
  Object.assign(hint.style, {
    position: 'absolute', right: h.right, bottom: h.bottom, font: h.font, lineHeight: h.lineHeight, color: h.color,
    background: h.bg, padding: h.padding, borderRadius: h.radius, whiteSpace: 'pre', textAlign: 'center',
    pointerEvents: 'none', display: 'none', zIndex: b.zIndex,
  });
  parent.appendChild(hint);
  // PC 幅は左下へ（右上の層列と重ならない。PBI-50 / QA-18a）。スマホ幅は右下（親指の位置）
  const mq = mobileQuery();
  const k = b.desktop;
  const paintLayout = (): void => {
    const mobile = mq.matches;
    Object.assign(el.style, mobile ? { left: '', right: b.right, bottom: b.bottom } : { left: k.left, right: '', bottom: k.bottom });
    Object.assign(hint.style, mobile ? { left: '', right: h.right, bottom: h.bottom } : { left: k.hintLeft, right: '', bottom: k.hintBottom });
    hint.textContent = mobile ? h.text : k.hintText;
  };
  mq.addEventListener('change', paintLayout);
  paintLayout();
  let last = '';
  return {
    el,
    update: (on, state, hold = 0) => {
      // 押し続け中は縁から満ちる（1% 刻みで更新）
      const fill = Math.round(Math.min(1, Math.max(0, hold)) * 100);
      const key = `${on}:${state}:${fill}`;
      if (key === last) return;
      last = key;
      el.style.display = on ? 'block' : 'none';
      hint.style.display = on ? 'block' : 'none';
      const active = state === 'evade' || state === 'guard';
      el.textContent = state === 'evade' ? b.labels.evade : state === 'guard' ? b.labels.guard : b.labels.idle;
      el.style.background = active ? b.bgActive : fill > 0 ? `conic-gradient(${b.holdFill} ${fill}%, ${b.bg} ${fill}%)` : b.bg;
    },
  };
}
