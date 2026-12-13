// 画面右上のフィール層トグル（DOM ボタン。クリック/タップ両対応）。
// HUD は左下、仮想スティックは左半分のタッチ、攻撃は右半分のキャンバスタップ。
// ボタンはキャンバス外の要素なので攻撃入力にはならない。
import { LAYERS, LAYER_PANEL as P, TUNING_SLIDERS, TUNING_PANEL as T } from '../tuning';
import { layers } from '../engine/layers';

/** 層トグル以外の切替ボタン（例: ヒットストップの停止モード） */
export interface PanelOption {
  id: string;
  label: () => string;
  onClick: () => void;
}

export function createLayerPanel(parent: HTMLElement, options: PanelOption[] = []): void {
  const box = document.createElement('div');
  Object.assign(box.style, {
    position: 'absolute', top: P.margin, right: P.margin,
    display: 'flex', flexDirection: 'column', gap: P.gap, alignItems: 'flex-end',
    // 上下マージンを除いた高さに収め、超えたらパネル内スクロール（低い画面でボタンが画面外に出ないように）
    maxHeight: `calc(100% - 2 * ${P.margin})`, overflowY: 'auto', touchAction: 'pan-y',
    // 外枠は列の最大幅まで広がるので、空白部分が攻撃タップを吸わないようにする（子要素だけ auto）
    pointerEvents: 'none',
  });
  const buttons: HTMLButtonElement[] = [];
  for (const def of LAYERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.layer = def.id;
    Object.assign(btn.style, {
      font: P.font, padding: P.padding, minHeight: P.minHeight,
      border: P.border, borderRadius: P.radius, cursor: 'pointer',
      touchAction: 'manipulation', userSelect: 'none', pointerEvents: 'auto',
    });
    const paint = () => {
      const on = layers.isOn(def.id);
      btn.textContent = `${def.label}: ${on ? 'ON' : 'OFF'}`;
      btn.style.color = on ? P.colorOn : P.colorOff;
      btn.style.background = on ? P.bgOn : P.bgOff;
      btn.setAttribute('aria-pressed', String(on));
    };
    btn.addEventListener('click', () => { layers.toggle(def.id); btn.blur(); });
    layers.subscribe((id) => { if (id === def.id) paint(); });
    paint();
    buttons.push(btn);
    box.appendChild(btn);
  }
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.option = opt.id;
    Object.assign(btn.style, {
      font: P.font, padding: P.padding, minHeight: P.minHeight,
      border: P.border, borderRadius: P.radius, cursor: 'pointer',
      touchAction: 'manipulation', userSelect: 'none',
      color: P.colorOff, background: P.bgOff, pointerEvents: 'auto',
    });
    btn.textContent = opt.label();
    btn.addEventListener('click', () => { opt.onClick(); btn.textContent = opt.label(); btn.blur(); });
    buttons.push(btn);
    box.appendChild(btn);
  }
  // スライダー表示中は層・部品ボタンを隠し、パネルを右上に収める（右下の攻撃タップ領域を空ける）
  box.appendChild(createTuningSliders((open) => {
    for (const b of buttons) b.style.display = open ? 'none' : '';
  }));
  parent.appendChild(box);
}

const btnStyle = (): Partial<CSSStyleDeclaration> => ({
  font: P.font, padding: P.padding, minHeight: P.minHeight,
  border: P.border, borderRadius: P.radius, cursor: 'pointer',
  touchAction: 'manipulation', userSelect: 'none',
  color: P.colorOff, background: P.bgOff, pointerEvents: 'auto',
});

/** 調整値スライダー群（折りたたみ。既定は閉じる）。値は tuning のオブジェクトを直接書き換えて即反映 */
function createTuningSliders(onOpenChange: (open: boolean) => void): HTMLElement {
  const defaults = new Map(TUNING_SLIDERS.map((d) => [d.id, d.target[d.key] as number]));
  const wrap = document.createElement('div');
  Object.assign(wrap.style, { pointerEvents: 'none', display: 'flex', flexDirection: 'column', gap: P.gap, alignItems: 'flex-end' });

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.dataset.option = 'tuningToggle';
  Object.assign(toggle.style, btnStyle());

  const body = document.createElement('div');
  body.dataset.tuning = 'body';
  Object.assign(body.style, {
    flexDirection: 'column', gap: P.gap, width: T.width, maxHeight: T.maxHeight, overflowY: 'auto',
    padding: P.padding, border: P.border, borderRadius: P.radius, background: P.bgOff,
    color: P.colorOff, font: P.font, boxSizing: 'border-box', pointerEvents: 'auto',
  });

  let open = T.defaultOpen;
  const paintOpen = () => {
    body.style.display = open ? 'flex' : 'none';
    toggle.textContent = open ? T.toggleLabels.open : T.toggleLabels.closed;
    toggle.setAttribute('aria-expanded', String(open));
    onOpenChange(open);
  };
  toggle.addEventListener('click', () => { open = !open; paintOpen(); toggle.blur(); });

  const refreshers: (() => void)[] = [];
  for (const def of TUNING_SLIDERS) {
    const row = document.createElement('label');
    Object.assign(row.style, { display: 'flex', flexDirection: 'column' });
    const text = document.createElement('span');
    const input = document.createElement('input');
    input.type = 'range';
    input.dataset.tuning = def.id;
    input.min = String(def.min);
    input.max = String(def.max);
    input.step = String(def.step);
    input.style.width = T.sliderWidth;
    const refresh = () => {
      const v = def.target[def.key] as number;
      input.value = String(v);
      text.textContent = `${def.label}: ${Number.isInteger(def.step) ? v : v.toFixed(T.valueDigits)}`;
    };
    input.addEventListener('input', () => { def.target[def.key] = Number(input.value); refresh(); });
    refreshers.push(refresh);
    refresh();
    row.append(text, input);
    body.appendChild(row);
  }

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.dataset.option = 'tuningReset';
  Object.assign(reset.style, btnStyle());
  reset.textContent = T.resetLabel;
  reset.addEventListener('click', () => {
    for (const def of TUNING_SLIDERS) def.target[def.key] = defaults.get(def.id);
    refreshers.forEach((r) => r());
    reset.blur();
  });
  body.appendChild(reset);

  // テスト用: 現在値の参照
  (window as unknown as { __tuning: { get: (id: string) => number | undefined } }).__tuning = {
    get: (id) => { const d = TUNING_SLIDERS.find((x) => x.id === id); return d ? (d.target[d.key] as number) : undefined; },
  };

  paintOpen();
  wrap.append(toggle, body);
  return wrap;
}
