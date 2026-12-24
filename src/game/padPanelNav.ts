// PBI-68b2 ゲームパッドで層パネルを操作する。Back/−（GAMEPAD.panelNav.toggleButtons）で開閉し、開いている間は
// 十字キー上下でパネルの見えているボタン・スライダーを順に選び（端で反対側へ回る）、A で押す（層の ON/OFF・グループの開閉・調整値の開閉など）。
// 左右はスライダーなら値を 1 目盛り動かし（押し続けで繰り返し・加速）、ボタンなら隣の列の一番近いボタンへ移る。B でも閉じる。
// 開いている間は PadInput がゲームへの移動・ボタンを止める。閉じている間は Back の押下を見張るだけで何もしない。
// PBI-68b3: 開いている間だけ LB/RB でページ（グループ）の先頭へ飛ぶ（閉じている間の LB/RB は従来どおりゲームへ）。
import { GAMEPAD as G } from '../tuning';
import type { PadLayout } from '../engine/gamepad';

type Dir = 'up' | 'down' | 'left' | 'right';
const DIRS: Dir[] = ['up', 'down', 'left', 'right'];
const N = G.panelNav;

const pressed = (b: GamepadButton | undefined): boolean => !!b && (b.pressed || b.value >= G.pressThreshold);
const shown = (el: HTMLElement): boolean => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden' && !(el as HTMLButtonElement).disabled;
const isRange = (el: HTMLElement | null): el is HTMLInputElement => el instanceof HTMLInputElement && el.type === 'range';

/** 層ボタンか大スイッチ（PBI-73b1） */
const isToggle = (el: HTMLElement): boolean => el.dataset.layer !== undefined || el.dataset.switch !== undefined;

export class PadPanelNav {
  open = false;
  selected: HTMLElement | null = null;
  /** smoke 用: 開いた回数・A で押した回数・スライダーを動かした回数 */
  opens = 0;
  clicks = 0;
  nudges = 0;
  /** smoke 用: LB/RB でページを送った回数 */
  pages = 0;
  private prev = new Set<number>();
  private held: Record<Dir, number> = { up: 0, down: 0, left: 0, right: 0 };
  private blocked: Record<Dir, boolean> = { up: false, down: false, left: false, right: false };
  private saved = { outline: '', outlineOffset: '' };

  constructor(private root: HTMLElement) {}

  /** 1 step ごとに PadInput から呼ぶ。開いている間（この step の入力をパネルが使った）なら true */
  step(pad: Gamepad, layout: PadLayout): boolean {
    const now = new Set<number>();
    pad.buttons.forEach((b, i) => { if (pressed(b)) now.add(i); });
    const edge = (list: readonly number[]) => list.some((i) => now.has(i) && !this.prev.has(i));
    const toggle = edge(N.toggleButtons);
    const cancel = edge(N.cancel[layout]);
    const confirm = edge(N.confirm[layout]);
    const pageNext = edge(N.pageNext);
    const pagePrev = edge(N.pagePrev);
    this.prev = now;
    if (!this.open) {
      if (!toggle) return false;
      this.open = true;
      this.opens++;
      for (const d of DIRS) { this.held[d] = 0; this.blocked[d] = now.has(G.dpad[d]); } // 開いた時に押していた向きは離すまで効かせない
      this.select(this.initial());
      return true;
    }
    if (toggle || cancel) { this.close(); return false; }
    if (!this.selected || !this.root.contains(this.selected) || !shown(this.selected)) this.select(this.initial());
    if (confirm && this.selected && !isRange(this.selected)) {
      this.clicks++;
      this.selected.click();
      if (!shown(this.selected)) this.select(this.initial());
      else this.reveal();
    }
    if (pageNext !== pagePrev) this.page(pageNext ? 1 : -1);
    for (const d of DIRS) {
      if (!now.has(G.dpad[d])) { this.held[d] = 0; this.blocked[d] = false; continue; }
      if (this.blocked[d]) continue;
      const k = this.held[d]++; // 押した step = 0
      const fire = k === 0 || (k >= N.repeatDelaySteps && (k - N.repeatDelaySteps) % N.repeatIntervalSteps === 0);
      if (!fire) continue;
      const repeats = k < N.repeatDelaySteps ? 0 : (k - N.repeatDelaySteps) / N.repeatIntervalSteps + 1;
      this.move(d, repeats >= N.fastAfterRepeats ? N.fastStepMul : 1);
    }
    return true;
  }

  /** 閉じる（切断時も）。選択の枠を外す */
  close(): void {
    if (!this.open) return;
    this.open = false;
    this.select(null);
  }

  /** 見えているボタン・スライダー（DOM の順 = 列ごとに上から） */
  items(): HTMLElement[] {
    return [...this.root.querySelectorAll<HTMLElement>('button, input[type="range"]')].filter(shown);
  }

  /** ページの先頭（items() の index）。説明は tuning の GAMEPAD.panelNav.sliderPageSize */
  pageStarts(all = this.items()): number[] {
    const kind = (el: HTMLElement) => (isRange(el) ? 'range' : isToggle(el) ? 'layer' : 'other');
    const starts: number[] = [];
    let ranges = 0;
    all.forEach((el, i) => {
      const r = isRange(el);
      const head = i === 0 || el.hasAttribute('aria-expanded') || kind(el) !== kind(all[i - 1]) || (r && ranges % N.sliderPageSize === 0);
      if (r) ranges++;
      if (head) starts.push(i);
    });
    return starts;
  }

  private page(dir: 1 | -1): void {
    const all = this.items();
    const starts = this.pageStarts(all);
    if (!starts.length) return;
    const i = this.selected ? all.indexOf(this.selected) : -1;
    let to: number;
    if (dir > 0) to = starts.find((s) => s > i) ?? starts[0];
    else to = [...starts].reverse().find((s) => s < i) ?? starts[starts.length - 1]; // 途中ならそのページの先頭、先頭なら前のページ
    this.pages++;
    this.select(all[to] ?? null);
  }

  private initial(): HTMLElement | null {
    const all = this.items();
    return all.find((el) => isToggle(el) && el.closest('[data-panel="layers"]')) ?? all[0] ?? null;
  }

  private move(d: Dir, mul: number): void {
    const cur = this.selected;
    if (!cur) return;
    if ((d === 'left' || d === 'right') && isRange(cur)) {
      const step = Number(cur.step) || 1;
      const v = Math.min(Number(cur.max), Math.max(Number(cur.min), Number(cur.value) + (d === 'right' ? 1 : -1) * step * mul));
      if (v === Number(cur.value)) return;
      cur.value = String(v);
      cur.dispatchEvent(new Event('input', { bubbles: true }));
      this.nudges++;
      return;
    }
    const all = this.items();
    if (d === 'up' || d === 'down') {
      const i = all.indexOf(cur);
      const n = all.length;
      this.select(all[((i < 0 ? 0 : i) + (d === 'down' ? 1 : -1) + n) % n] ?? null);
      return;
    }
    // 左右: 横にずれた（重ならない）要素のうち、縦のずれを重く見て一番近いもの
    const a = cur.getBoundingClientRect();
    const ay = a.top + a.height / 2;
    let best: HTMLElement | null = null;
    let score = Infinity;
    for (const el of all) {
      const b = el.getBoundingClientRect();
      const dx = d === 'left' ? a.left - b.right : b.left - a.right;
      if (el === cur || dx < -N.columnSlackPx) continue;
      const s = Math.abs(b.top + b.height / 2 - ay) * N.columnYWeight + Math.max(0, dx);
      if (s < score) { score = s; best = el; }
    }
    if (best) this.select(best);
  }

  private select(el: HTMLElement | null): void {
    if (this.selected) Object.assign(this.selected.style, this.saved);
    this.selected = el;
    if (!el) return;
    this.saved = { outline: el.style.outline, outlineOffset: el.style.outlineOffset };
    Object.assign(el.style, { outline: N.ring.outline, outlineOffset: N.ring.outlineOffset });
    this.reveal();
  }

  /** 選択をスクロールで見せる（スライダーは名前と値の行ごと） */
  private reveal(): void {
    const el = this.selected;
    if (el) (isRange(el) ? el.parentElement ?? el : el).scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
