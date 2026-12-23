// PBI-09a2 比較モード（決定的な再生）: 録画（Recording）の入力を tick ごとに流し直す。
// 初期状態は読み込み直し（INPUT_TAPE.modeUrlKey）でそろえ、録画も再生も読み込み直後の tick 1 から始める（敵・プロップ・乱数の種が同じ）。
// 層・武器・調整値は読み込み直す時の現在値なので、層を切り替えてから同じ入力で再生できる。
// 流し方: main の update が tick を進めるたびに step() を呼び、その tick の e を届いた順に dispatch し直し、p を Input.setPadMove へ入れる。
// 再生中のライブ入力（キー・ポインタ・クリック・blur）は window の捕捉フェーズで止める（パネル内の操作 = ignore は通す）。
import { INPUT_TAPE as R } from '../tuning';
import type { Input } from './input';
import { keyFlagsInit, type InputFrame, type Recording, type TapeEvent } from './inputTape';

const GATED = ['keydown', 'keyup', 'keypress', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'click', 'contextmenu', 'blur'] as const;

/** 再生を止めた tick の入力（stop() と同じ: 押しっぱなしを blur で離し、パッドの移動を 0 に） */
const STOP_FRAME: InputFrame = { e: [['b']], p: [0, 0] };

export class InputReplay {
  private rec: Recording | null = null;
  private i = 0;
  /** 自分で dispatch している間 true（ゲートを通す） */
  private dispatching = false;
  /** pointerdown を出した要素（後の move/up も同じ要素から出す） */
  private ptrEl = new Map<number, { el: EventTarget; type: string }>();
  /** 再生中か */
  playing = false;
  /** 再生が終わった（または止めた）時に呼ぶ */
  onEnd: (() => void) | null = null;

  /**
   * canvas: 録画の target 'c'。ignore: パネル内などライブ入力を通す要素なら true。
   * setPick: 敵タップの判定を録画の値に差し替える（undefined = 元に戻す）
   */
  constructor(private input: Input, private canvas: HTMLElement, private ignore: (t: EventTarget | null) => boolean,
    private setPick: (id: string | null | undefined) => void) {
    const gate = (e: Event): void => {
      if (!this.playing || this.dispatching || this.ignore(e.target)) return;
      e.stopImmediatePropagation();
    };
    for (const t of GATED) window.addEventListener(t, gate, { capture: true });
  }

  /** 流した tick 数 / 全体の tick 数 */
  get index(): number { return this.i; }
  get length(): number { return this.rec?.frames.length ?? 0; }
  get recording(): Recording | null { return this.rec; }

  /** 再生を始める（次の step() が frames[0]） */
  start(rec: Recording): void {
    this.rec = rec;
    this.i = 0;
    this.ptrEl.clear();
    this.playing = true;
  }

  /** 再生を止める。押しっぱなしの入力は blur で離す */
  stop(): void {
    if (!this.playing) return;
    this.playing = false;
    this.dispatching = true;
    try { window.dispatchEvent(new Event('blur')); } finally { this.dispatching = false; }
    this.input.setPadMove(0, 0);
    this.ptrEl.clear();
    this.onEnd?.();
  }

  /**
   * tick を進める update で 1 回だけ呼ぶ。再生中ならこの tick の入力を流す。最後の tick を流した次の呼び出しで止める。
   * 戻り値（PBI-09b1: 比較モードの B に同じ入力を渡す）: 流した frame / 止めた tick は STOP_FRAME（blur とパッド 0）/ 再生していなければ null
   */
  step(): InputFrame | null {
    if (!this.playing || !this.rec) return null;
    if (this.i >= this.rec.frames.length) { this.stop(); return STOP_FRAME; }
    const f = this.rec.frames[this.i++];
    this.dispatching = true;
    try {
      for (const ev of f.e) this.dispatch(ev);
    } finally {
      this.dispatching = false;
      this.setPick(undefined);
    }
    this.input.setPadMove(f.p[0], f.p[1]);
    return f;
  }

  private dispatch(ev: TapeEvent): void {
    switch (ev[0]) {
      case 'kd':
      case 'ku': {
        window.dispatchEvent(new KeyboardEvent(ev[0] === 'kd' ? 'keydown' : 'keyup', { code: ev[1], bubbles: true, cancelable: true, ...keyFlagsInit(ev[2]) }));
        return;
      }
      case 'pd': {
        const [, id, kind, button, x, y, target, pick] = ev;
        const el: EventTarget = target === R.canvasTarget ? this.canvas : (target ? document.querySelector(target) : null) ?? document.body;
        const pType = R.pointerTypes[kind] ?? kind;
        this.ptrEl.set(id, { el, type: pType });
        this.setPick(pick);
        el.dispatchEvent(this.pointer('pointerdown', id, x, y, pType, button));
        this.setPick(undefined);
        return;
      }
      case 'pm':
      case 'pu':
      case 'pc': {
        const [kind, id, x, y] = ev;
        const down = this.ptrEl.get(id);
        const el = down?.el ?? window;
        const type = kind === 'pm' ? 'pointermove' : kind === 'pu' ? 'pointerup' : 'pointercancel';
        el.dispatchEvent(this.pointer(type, id, x, y, down?.type ?? '', 0));
        if (kind === 'pm') return;
        this.ptrEl.delete(id);
        // ボタン（武器・視点の切替など）は click で反応する。押して離した = click を出し直す
        if (kind === 'pu' && el instanceof HTMLButtonElement) el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: x, clientY: y }));
        return;
      }
      case 'b':
        window.dispatchEvent(new Event('blur'));
    }
  }

  private pointer(type: string, id: number, x: number, y: number, pointerType: string, button: number): PointerEvent {
    return new PointerEvent(type, { pointerId: id, pointerType, button, clientX: x, clientY: y, bubbles: true, cancelable: true, isPrimary: true });
  }
}
