// PBI-68a ゲームパッド: navigator.getGamepads() を step ごとに読み、左スティック/十字キーを Input の移動へ、
// ボタンをキーボードの同じキー（keydown/keyup）として window に出す。攻撃・防御（Shift+攻撃）・ジャンプ・突撃・武器切替・視点切替は
// キーボードの処理をそのまま通るので、層の ON/OFF・押し続けの扱いもキーボードと同じ。未接続なら何もしない。
import { GAMEPAD as G, GREATSWORD_CHARGE, INPUT, SPEAR_CHARGE, WEAPON, CAMERA_VIEW } from '../tuning';
import type { Input } from './input';

type Action = 'attack' | 'defense' | 'jump' | 'charge' | 'weapon' | 'view';
export type PadLayout = keyof typeof G.layouts;

/** 操作 → 出すキー（code と Shift）。防御は Shift+攻撃キー（攻撃と別のキーにして、片方を離しても他方が残るように） */
const keyFor = (a: Action): { codes: string[]; shift: boolean } => {
  switch (a) {
    case 'attack': return { codes: [INPUT.attackKeys[0]], shift: false };
    case 'defense': return { codes: [INPUT.attackKeys[INPUT.attackKeys.length - 1]], shift: true };
    case 'jump': return { codes: [INPUT.jumpKeys[0]], shift: false };
    case 'charge': return { codes: [...new Set([SPEAR_CHARGE.key, GREATSWORD_CHARGE.key])], shift: false };
    case 'weapon': return { codes: [WEAPON.switchKeys[0]], shift: false };
    case 'view': return { codes: [CAMERA_VIEW.switchKeys[0]], shift: false };
  }
};
const ACTIONS: Action[] = ['attack', 'defense', 'jump', 'charge', 'weapon', 'view'];

/** Gamepad.id から割当を選ぶ */
export const padLayout = (id: string): PadLayout => (G.switchProIds.some((s) => id.toLowerCase().includes(s)) ? 'switchPro' : 'standard');

/** 左スティックの傾き（ax, ay。y は下が +）→ 移動（y は上が +）。半径の不感帯の外を 0..1 に引き伸ばし、感度を掛けて長さ 1 で頭打ち */
export const shapeStick = (ax: number, ay: number, deadZone = G.deadZone, sensitivity = G.sensitivity): [number, number] => {
  const len = Math.hypot(ax, ay);
  if (len <= deadZone || len === 0) return [0, 0];
  const m = Math.min(1, ((Math.min(len, 1) - deadZone) / (1 - deadZone)) * sensitivity);
  return [(ax / len) * m, (-ay / len) * m];
};

/** PBI-68b2: 層パネルの十字キー操作（src/game/padPanelNav.ts）。step が true の間はゲームへ入力を渡さない */
export interface PadPanel { step(pad: Gamepad, layout: PadLayout): boolean; close(): void }

/** PBI-68b3: 接続中だけ出す案内（閉 = 開き方、開 = ページ送り・閉じ方） */
export const padHintText = (layout: PadLayout, open: boolean): string => (open ? G.hint.open : G.hint.closed)[layout];

const pressed = (b: GamepadButton | undefined): boolean => !!b && (b.pressed || b.value >= G.pressThreshold);

export class PadInput {
  /** 使っているパッドの index（未接続 = -1） */
  index = -1;
  id = '';
  layout: PadLayout = 'standard';
  /** 接続/切断を数える（smoke 用） */
  connects = 0;
  disconnects = 0;
  private held = new Set<Action>();
  /** パネルを閉じた時に押していたボタン: 離すまでゲームに渡さない（閉じる B が防御にならないように） */
  private swallow = new Set<Action>();
  private inPanel = false;
  panel: PadPanel | null = null;
  private toast: HTMLDivElement | null = null;
  private toastTimer = 0;
  private hint: HTMLDivElement | null = null;

  constructor(private input: Input, private parent: HTMLElement) {}

  /** 1 step ごとに呼ぶ。未接続・API なしなら何もしない */
  update(): void {
    let pads: (Gamepad | null)[] = [];
    try { pads = typeof navigator.getGamepads === 'function' ? Array.from(navigator.getGamepads()) : []; } catch { pads = []; }
    let pad = this.index >= 0 ? pads[this.index] : null;
    if (pad && (!pad.connected || pad.id !== this.id)) pad = null;
    if (!pad && this.index >= 0) this.drop();
    if (!pad) {
      pad = pads.find((p) => p && p.connected) ?? null;
      if (!pad) return;
      this.index = pad.index;
      this.id = pad.id;
      this.layout = padLayout(pad.id);
      this.connects++;
      this.show(G.toast.connected + this.name() + G.toast.layoutLabels[this.layout]);
    }
    const map = G.layouts[this.layout];
    const panelOpen = this.panel?.step(pad, this.layout) ?? false;
    if (this.panel) this.paintHint(padHintText(this.layout, panelOpen));
    if (panelOpen) {
      if (!this.inPanel) { for (const a of this.held) this.key(a, false); this.held.clear(); this.input.setPadMove(0, 0); }
      this.inPanel = true;
      return;
    }
    if (this.inPanel) {
      this.inPanel = false;
      for (const a of ACTIONS) if (map[a].some((i) => pressed(pad!.buttons[i]))) this.swallow.add(a);
    }
    const [ax, ay] = G.stickAxes;
    let [x, y] = shapeStick(pad.axes[ax] ?? 0, pad.axes[ay] ?? 0);
    const d = G.dpad;
    const dx = Number(pressed(pad.buttons[d.right])) - Number(pressed(pad.buttons[d.left]));
    const dy = Number(pressed(pad.buttons[d.up])) - Number(pressed(pad.buttons[d.down]));
    if (dx || dy) { x += dx; y += dy; }
    this.input.setPadMove(x, y);
    for (const a of ACTIONS) {
      const on = map[a].some((i) => pressed(pad!.buttons[i]));
      if (this.swallow.has(a)) { if (!on) this.swallow.delete(a); continue; }
      if (on === this.held.has(a)) continue;
      if (on) this.held.add(a); else this.held.delete(a);
      this.key(a, on);
    }
  }

  /** 使っている Gamepad（未接続・API なしなら null。PBI-68b1 の振動用） */
  current(): Gamepad | null {
    if (this.index < 0) return null;
    try { return (typeof navigator.getGamepads === 'function' ? navigator.getGamepads()[this.index] : null) ?? null; } catch { return null; }
  }

  /** 切断: 押していたキーを離し、移動を 0 に */
  private drop(): void {
    for (const a of this.held) this.key(a, false);
    this.held.clear();
    this.input.setPadMove(0, 0);
    this.panel?.close();
    this.inPanel = false;
    this.swallow.clear();
    this.paintHint(null);
    this.disconnects++;
    this.show(G.toast.disconnected + this.name());
    this.index = -1;
    this.id = '';
  }

  private key(a: Action, down: boolean): void {
    const { codes, shift } = keyFor(a);
    for (const code of codes) window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, shiftKey: shift, cancelable: true }));
  }

  /** 表示名: Chrome の「名前 (STANDARD GAMEPAD Vendor: …)」の括弧を落とし、長ければ切る */
  private name(): string {
    const n = this.id.replace(/\s*\(.*$/, '').trim() || this.id;
    return n.length > G.toast.nameMax ? `${n.slice(0, G.toast.nameMax)}…` : n;
  }

  /** 案内を出す（null = 隠す）。未接続のうちは要素を作らない */
  private paintHint(text: string | null): void {
    if (text === null) { if (this.hint) this.hint.style.display = 'none'; return; }
    if (!this.hint) {
      const H = G.hint;
      const el = document.createElement('div');
      el.dataset.ui = 'padHint';
      Object.assign(el.style, {
        position: 'absolute', left: H.left, top: H.top, font: H.font, color: H.color, background: H.background,
        padding: H.padding, borderRadius: H.radius, pointerEvents: 'none', whiteSpace: 'nowrap',
      });
      this.parent.appendChild(el);
      this.hint = el;
    }
    if (this.hint.textContent !== text) this.hint.textContent = text;
    this.hint.style.display = '';
  }

  private show(text: string): void {
    const T = G.toast;
    if (!this.toast) {
      const el = document.createElement('div');
      el.dataset.ui = 'gamepad';
      Object.assign(el.style, {
        position: 'absolute', left: T.left, top: T.top, font: T.font, color: T.color,
        background: T.background, padding: T.padding, borderRadius: T.radius, pointerEvents: 'none', whiteSpace: 'nowrap',
        maxWidth: T.maxWidth, overflow: 'hidden', textOverflow: 'ellipsis', boxSizing: 'border-box',
      });
      this.parent.appendChild(el);
      this.toast = el;
    }
    this.toast.textContent = text;
    this.toast.style.display = '';
    window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => { if (this.toast) this.toast.style.display = 'none'; }, T.showMs);
  }
}
