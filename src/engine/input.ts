// 入力: キーボード（WASD/矢印 + Space/J）とタッチ（左半分=仮想スティック、右半分タップ=攻撃）。
// setPicker で敵の拾い上げを渡すと（PBI-39b 敵タップで攻撃）、タッチ/マウスの押下が敵に当たればその敵を狙って攻撃する（左右どちらでも）。
// 拾えなければ従来どおり（マウスは無視、タッチは左右の領域）。
import { INPUT } from '../tuning';

export interface InputState {
  /** 移動ベクトル（-1..1, 長さ最大 1）。y は画面上方向が +1 */
  moveX: number;
  moveY: number;
  /** このフレームで攻撃が押されたか（consumeAttack で消費） */
  attackPressed: boolean;
  /** 攻撃キー/右半分のタッチを押し続けているか（溜め武器の「離したら振る」判定。PBI-15c） */
  attackHeld: boolean;
  /** 攻撃が敵のタップ/クリックで出たなら、その敵の id（PBI-39b）。キー/領域タップの攻撃は null */
  attackTarget: string | null;
  /** このフレームで防御が押されたか（PBI-41b。層 swDefense ON の時だけ。PC: Shift+攻撃キー、スマホ: 防御ボタン） */
  defensePressed: boolean;
  /** 防御を押し続けているか（タップ=回避 / 押し続け=ガードの判定） */
  defenseHeld: boolean;
  /** このフレームでジャンプが押されたか / 押し続けているか（PBI-10a1。層 swJump ON の時だけ。PC: INPUT.jumpKeys、スマホ: ジャンプボタン） */
  jumpPressed: boolean;
  jumpHeld: boolean;
}

/** 画面座標（clientX/Y）から狙う敵の id を返す。なければ null（層 OFF も null） */
export type TargetPicker = (clientX: number, clientY: number) => string | null;

const KEY_DIRS: Record<string, [number, number]> = {
  KeyW: [0, 1], ArrowUp: [0, 1],
  KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};

export class Input {
  private keys = new Set<string>();
  private attackQueued = false;
  private queuedTarget: string | null = null;
  private picker: TargetPicker | null = null;
  /** 押下を別の入力（槍の突撃の地面長押し。PBI-46）が引き取るか。true なら攻撃/スティックにしない */
  private groundClaim: ((e: PointerEvent) => boolean) | null = null;
  /** 防御入力を受け付けるか（層 swDefense。false なら Shift+攻撃も通常の攻撃） */
  private defenseOn: () => boolean = () => false;
  private defenseQueued = false;
  /** Shift と一緒に押した攻撃キー（防御として扱い、attackHeld に数えない） */
  private defenseKeys = new Set<string>();
  /** 防御ボタンを押している pointerId */
  private defensePointers = new Set<number>();
  /** ジャンプ入力を受け付けるか（層 swJump） */
  private jumpOn: () => boolean = () => false;
  private jumpQueued = false;
  private jumpKeys = new Set<string>();
  private jumpPointers = new Set<number>();
  private stickId: number | null = null;
  /** 押している攻撃タッチの pointerId */
  private attackPointers = new Set<number>();
  private stickOrigin = { x: 0, y: 0 };
  private stick = { x: 0, y: 0 };
  /** ゲームパッドの移動（PBI-68a。PadInput が step ごとに入れる。未接続なら 0） */
  private pad = { x: 0, y: 0 };

  constructor(private target: HTMLElement) {
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    target.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
  }

  /** ゲームパッドの左スティック/十字キーの移動（PBI-68a） */
  setPadMove(x: number, y: number): void { this.pad.x = x; this.pad.y = y; }
  /** 今のパッドの移動 [x, y]（PBI-09a1 録画が tick ごとに写す） */
  padMove(): [number, number] { return [this.pad.x, this.pad.y]; }

  /** 敵の拾い上げを設定する（PBI-39b） */
  setPicker(fn: TargetPicker | null): void { this.picker = fn; }

  /** 地面の押下を引き取る関数を設定する（PBI-46 層 swWeapon。敵の拾い上げより後に判定） */
  setGroundClaim(fn: ((e: PointerEvent) => boolean) | null): void { this.groundClaim = fn; }

  /** 攻撃を 1 回押したことにする（PBI-46: 地面の短いタップを離した時の通常の攻撃） */
  queueAttack(): void { this.attackQueued = true; this.queuedTarget = null; }

  /** 防御入力の有効/無効を設定する（PBI-41b。層 swDefense） */
  setDefenseEnabled(fn: () => boolean): void { this.defenseOn = fn; }

  /** スマホの防御ボタンを繋ぐ（押下=防御、押している間=押し続け） */
  bindDefenseButton(el: HTMLElement): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.defenseOn()) return;
      this.defenseQueued = true;
      this.defensePointers.add(e.pointerId);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** ジャンプ入力の有効/無効を設定する（PBI-10a1。層 swJump） */
  setJumpEnabled(fn: () => boolean): void { this.jumpOn = fn; }
  /** まだ poll されていないジャンプの押しを捨てる（PBI-10a2。ヒットストップ中は次の poll まで溜まる） */
  dropJump(): void { this.jumpQueued = false; }
  /** まだ poll されていない攻撃の押しを捨てる（PBI-19a1。空中での武器切替） */
  dropAttack(): void { this.attackQueued = false; this.queuedTarget = null; }

  /** ジャンプボタンを繋ぐ（押下=ジャンプ、押している間=押し続け） */
  bindJumpButton(el: HTMLElement): void {
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.jumpOn()) return;
      this.jumpQueued = true;
      this.jumpPointers.add(e.pointerId);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    this.target.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
  }

  /** 現在の入力を取得し、攻撃トリガーを消費する */
  poll(): InputState {
    let x = 0;
    let y = 0;
    for (const k of this.keys) {
      const d = KEY_DIRS[k];
      if (d) { x += d[0]; y += d[1]; }
    }
    if (this.stickId !== null) { x += this.stick.x; y += this.stick.y; }
    if (this.pad.x !== 0 || this.pad.y !== 0) { x += this.pad.x; y += this.pad.y; }
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    const attackPressed = this.attackQueued;
    const attackTarget = attackPressed ? this.queuedTarget : null;
    this.attackQueued = false;
    this.queuedTarget = null;
    const attackHeld = this.attackPointers.size > 0 || INPUT.attackKeys.some((k) => this.keys.has(k));
    const defenseOn = this.defenseOn();
    const defensePressed = this.defenseQueued && defenseOn;
    this.defenseQueued = false;
    if (!defenseOn) { this.defenseKeys.clear(); this.defensePointers.clear(); }
    const defenseHeld = defenseOn && (this.defenseKeys.size > 0 || this.defensePointers.size > 0);
    const jumpOn = this.jumpOn();
    if (!jumpOn) { this.jumpKeys.clear(); this.jumpPointers.clear(); }
    const jumpPressed = this.jumpQueued && jumpOn;
    this.jumpQueued = false;
    const jumpHeld = this.jumpKeys.size > 0 || this.jumpPointers.size > 0;
    return { moveX: x, moveY: y, attackPressed, attackHeld, attackTarget, defensePressed, defenseHeld, jumpPressed, jumpHeld };
  }

  private onKeyDown = (e: KeyboardEvent) => {
    // PBI-41b: 層 swDefense ON なら Shift+攻撃キー = 防御（攻撃は出さず、attackHeld にも数えない）
    if (INPUT.attackKeys.includes(e.code) && e.shiftKey && this.defenseOn()) {
      e.preventDefault();
      if (!e.repeat) this.defenseQueued = true;
      this.defenseKeys.add(e.code);
      return;
    }
    // PBI-10a1: ジャンプ（Ctrl+F などのブラウザの操作は通す）
    if (INPUT.jumpKeys.includes(e.code) && this.jumpOn() && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) { this.jumpQueued = true; this.jumpKeys.add(e.code); }
    if (INPUT.attackKeys.includes(e.code) && !e.repeat) { this.attackQueued = true; this.queuedTarget = null; }
    if (KEY_DIRS[e.code] || INPUT.attackKeys.includes(e.code)) e.preventDefault();
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent) => { this.keys.delete(e.code); this.defenseKeys.delete(e.code); this.jumpKeys.delete(e.code); };

  private onBlur = () => { this.keys.clear(); this.stickId = null; this.attackPointers.clear(); this.defenseKeys.clear(); this.defensePointers.clear(); this.jumpKeys.clear(); this.jumpPointers.clear(); };

  private onPointerDown = (e: PointerEvent) => {
    const target = this.picker?.(e.clientX, e.clientY) ?? null;
    if (target !== null && (e.pointerType !== 'mouse' || e.button === 0)) {
      this.attackQueued = true;
      this.queuedTarget = target;
      this.attackPointers.add(e.pointerId);
      return;
    }
    if (this.groundClaim?.(e)) return;
    if (e.pointerType === 'mouse') return; // マウスはキーボード操作を想定
    // 描画領域の左半分か（比較の分割 PBI-09b2 では A の領域が画面の一部。全面なら window の左半分と同じ）
    const r = this.target.getBoundingClientRect();
    const isLeft = e.clientX - r.left < r.width / 2;
    if (isLeft && this.stickId === null) {
      this.stickId = e.pointerId;
      this.stickOrigin = { x: e.clientX, y: e.clientY };
      this.stick = { x: 0, y: 0 };
    } else if (!isLeft) {
      this.attackQueued = true;
      this.queuedTarget = null;
      this.attackPointers.add(e.pointerId);
    }
  };

  private onPointerMove = (e: PointerEvent) => {
    if (e.pointerId !== this.stickId) return;
    const r = INPUT.stickRadius;
    let dx = (e.clientX - this.stickOrigin.x) / r;
    let dy = -(e.clientY - this.stickOrigin.y) / r;
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    if (len < INPUT.stickDeadZone) { dx = 0; dy = 0; }
    this.stick = { x: dx, y: dy };
  };

  private onPointerUp = (e: PointerEvent) => {
    this.attackPointers.delete(e.pointerId);
    this.defensePointers.delete(e.pointerId);
    this.jumpPointers.delete(e.pointerId);
    if (e.pointerId !== this.stickId) return;
    this.stickId = null;
    this.stick = { x: 0, y: 0 };
  };
}
