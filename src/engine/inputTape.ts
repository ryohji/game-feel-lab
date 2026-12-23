// PBI-09a1 比較モード（入力の録画）: キーボード・タッチ（ポインタ）・パッドの入力を tick ごとのスナップショット（InputFrame）にまとめる。
// 1 か所で集める: window の捕捉フェーズで生の入力イベントを受け（読むだけ。preventDefault/stopPropagation はしない = 録画の有無で挙動は同じ）、
// main の update が tick を進めるたびに capture() で 1 tick 分を切り出す。パッドのボタンは PadInput がキーボードのキーとして window に出すので
// キーの列に入り、左スティック/十字キーの移動は Input.padMove() を frame.p に写す。
// PBI-09a2（決定的な再生）: inputReplay.ts が frames を tick ごとに取り出し、e を同じ順で dispatch し直し、p を Input.setPadMove へ入れる。
import { INPUT_TAPE as R } from '../tuning';
import type { Input } from './input';

/**
 * 1 件の入力イベント（短い配列。JSON にそのまま載る）
 * - ['kd' | 'ku', code, flags]           keydown / keyup。flags = INPUT_TAPE.keyFlags のビット和
 * - ['pd', id, kind, button, x, y, target, pick?] pointerdown。kind = pointerType の頭文字（m/t/p）、target = targetOf() の記述、
 *   pick = キャンバスを押した時に敵タップの判定が選んだ敵 id（null = なし。PBI-09a2: 再生でカメラの揺れに左右されず同じ敵を狙う）
 * - ['pm' | 'pu' | 'pc', id, x, y]        押している間の pointermove / pointerup / pointercancel
 * - ['b']                                 window の blur（押しっぱなしの解除）
 */
export type TapeEvent =
  | ['kd' | 'ku', string, number]
  | ['pd', number, string, number, number, number, string, (string | null)?]
  | ['pm' | 'pu' | 'pc', number, number, number]
  | ['b'];

/** 1 tick 分の入力。e = その tick の update までに届いたイベント（届いた順）、p = その tick のパッドの移動 [x, y] */
export interface InputFrame { e: TapeEvent[]; p: [number, number] }

/** 録画 1 本。frames[i] = 録画開始から i 番目の tick。q = 開始時の URL クエリ（層・武器・調整値。再生の初期状態用）、startTick = 開始時の tick */
export interface Recording { v: number; startTick: number; q: string; frames: InputFrame[] }

/** keydown/keyup の修飾キー → flags（ビットの定義は INPUT_TAPE.keyFlags の 1 か所） */
const keyFlags = (e: KeyboardEvent): number =>
  (e.shiftKey ? R.keyFlags.shift : 0) | (e.repeat ? R.keyFlags.repeat : 0) | (e.ctrlKey ? R.keyFlags.ctrl : 0)
  | (e.metaKey ? R.keyFlags.meta : 0) | (e.altKey ? R.keyFlags.alt : 0);

/** flags → KeyboardEvent の修飾キー（再生で作り直す。keyFlags の逆） */
export const keyFlagsInit = (fl: number): Pick<KeyboardEventInit, 'shiftKey' | 'repeat' | 'ctrlKey' | 'metaKey' | 'altKey'> => ({
  shiftKey: (fl & R.keyFlags.shift) !== 0, repeat: (fl & R.keyFlags.repeat) !== 0, ctrlKey: (fl & R.keyFlags.ctrl) !== 0,
  metaKey: (fl & R.keyFlags.meta) !== 0, altKey: (fl & R.keyFlags.alt) !== 0,
});

/** 文字入力の欄（録画の書き出し欄など）へのキーはゲームの入力ではない */
const editable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || (t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range'));

export class InputTape {
  private pending: TapeEvent[] = [];
  private frames: InputFrame[] = [];
  private down = new Set<number>();
  private startTick = 0;
  private startQuery = '';
  /** 録画中か */
  recording = false;
  /** PBI-09b1: 録画していなくても入力を集める（比較モードで B に毎 tick 渡す。frames には積まない） */
  feeding = false;
  /** 最後に止めた（または読み込んだ）録画。メモリ上の保存先 */
  last: Recording | null = null;

  /**
   * canvas: 攻撃・スティックのタッチを受ける要素（target 記述 'c'）。ignore: パネル内など録らない要素なら true
   */
  constructor(private input: Input, private canvas: HTMLElement, private ignore: (t: EventTarget | null) => boolean,
    private pick: ((x: number, y: number) => string | null) | null = null) {
    const o = { capture: true, passive: true };
    window.addEventListener('keydown', (e) => this.key('kd', e), o);
    window.addEventListener('keyup', (e) => this.key('ku', e), o);
    window.addEventListener('blur', (e) => { if (this.collecting && e.target === window) this.pending.push(['b']); }, o);
    window.addEventListener('pointerdown', this.onDown, o);
    window.addEventListener('pointermove', (e) => this.ptr('pm', e), o);
    window.addEventListener('pointerup', (e) => this.ptr('pu', e), o);
    window.addEventListener('pointercancel', (e) => this.ptr('pc', e), o);
  }

  private get collecting(): boolean { return this.recording || this.feeding; }

  /** 録画中の tick 数 */
  get length(): number { return this.frames.length; }

  /** 録画を始める（tick = 今の tick、query = 層などの今の URL クエリ） */
  start(tick: number, query: string): void {
    this.recording = true;
    this.pending = [];
    this.frames = [];
    this.down.clear();
    this.startTick = tick;
    this.startQuery = query;
  }

  /** 録画を止めて last に保存する */
  stop(): Recording | null {
    if (!this.recording) return this.last;
    this.recording = false;
    this.pending = [];
    this.last = { v: R.formatVersion, startTick: this.startTick, q: this.startQuery, frames: this.frames };
    this.frames = [];
    return this.last;
  }

  /**
   * 1 tick 分の入力を切り出す（tick を進める update で 1 回だけ呼ぶ）。録画中なら frames に積む。
   * 録画も feeding もしていない時の e は空（イベントは溜めない）
   */
  capture(): InputFrame {
    const f: InputFrame = { e: this.pending, p: this.input.padMove() };
    this.pending = [];
    if (this.recording) this.frames.push(f);
    return f;
  }

  private key(kind: 'kd' | 'ku', e: KeyboardEvent): void {
    if (!this.collecting || editable(e.target) || this.ignore(e.target)) return;
    this.pending.push([kind, e.code, keyFlags(e)]);
  }

  private onDown = (e: PointerEvent): void => {
    if (!this.collecting || editable(e.target) || this.ignore(e.target)) return;
    this.down.add(e.pointerId);
    const target = this.targetOf(e.target);
    this.pending.push(target === R.canvasTarget && this.pick
      ? ['pd', e.pointerId, e.pointerType.charAt(0), e.button, e.clientX, e.clientY, target, this.pick(e.clientX, e.clientY)]
      : ['pd', e.pointerId, e.pointerType.charAt(0), e.button, e.clientX, e.clientY, target]);
  };

  private ptr(kind: 'pm' | 'pu' | 'pc', e: PointerEvent): void {
    if (!this.collecting || !this.down.has(e.pointerId)) return; // 押していない間の移動（マウスのホバー）は録らない
    if (kind !== 'pm') this.down.delete(e.pointerId);
    this.pending.push([kind, e.pointerId, e.clientX, e.clientY]);
  }

  /** 押した要素の記述: canvas = 'c'、data-* を持つ一番近い祖先 = '[data-k="v"]'、どれでもなければ '' */
  private targetOf(t: EventTarget | null): string {
    if (t === this.canvas) return R.canvasTarget;
    for (let el = t instanceof HTMLElement ? t : null; el; el = el.parentElement) {
      const k = Object.keys(el.dataset)[0];
      if (k !== undefined) return `[data-${k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}="${el.dataset[k]}"]`;
    }
    return '';
  }
}

/** 録画を URL/テキスト欄に載せる文字列にする（JSON → UTF-8 → base64url）。パッドの移動は前の tick から変わった時だけ載せる */
export function encodeRecording(rec: Recording): string {
  let prev: [number, number] = [0, 0];
  const f: unknown[] = [];
  rec.frames.forEach((fr, i) => {
    const padChanged = fr.p[0] !== prev[0] || fr.p[1] !== prev[1];
    if (fr.e.length === 0 && !padChanged) return;
    f.push(padChanged ? [i, fr.e, fr.p] : [i, fr.e]);
    prev = fr.p;
  });
  const json = JSON.stringify({ v: rec.v, s: rec.startTick, q: rec.q, n: rec.frames.length, f });
  let bin = '';
  for (const b of new TextEncoder().encode(json)) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** encodeRecording の逆。URL ごと（`rec=` を含む）でも可。読めなければ null */
export function decodeRecording(text: string): Recording | null {
  let s = text.trim();
  const m = new RegExp(`[?&#]${R.urlKey}=([^&#\\s]*)`).exec(s);
  if (m) s = m[1];
  try {
    const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
    const o = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))) as
      { v: number; s: number; q: string; n: number; f: [number, TapeEvent[], [number, number]?][] };
    if (o.v !== R.formatVersion || !Number.isInteger(o.n) || o.n < 0 || !Array.isArray(o.f)) return null;
    const frames: InputFrame[] = [];
    let pad: [number, number] = [0, 0];
    let k = 0;
    for (let i = 0; i < o.n; i++) {
      const row = o.f[k]?.[0] === i ? o.f[k++] : null;
      if (row?.[2]) pad = row[2];
      frames.push({ e: row ? row[1] : [], p: [pad[0], pad[1]] });
    }
    return { v: o.v, startTick: o.s, q: o.q, frames };
  } catch {
    return null;
  }
}
