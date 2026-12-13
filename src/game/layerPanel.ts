// 画面右上のフィール層トグル（DOM ボタン。クリック/タップ両対応）。
// HUD は左下、仮想スティックは左半分のタッチ、攻撃は右半分のキャンバスタップ。
// ボタンはキャンバス外の要素なので攻撃入力にはならない。
import { LAYERS, LAYER_PANEL as P } from '../tuning';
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
  });
  for (const def of LAYERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.layer = def.id;
    Object.assign(btn.style, {
      font: P.font, padding: P.padding, minHeight: P.minHeight,
      border: P.border, borderRadius: P.radius, cursor: 'pointer',
      touchAction: 'manipulation', userSelect: 'none',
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
      color: P.colorOff, background: P.bgOff,
    });
    btn.textContent = opt.label();
    btn.addEventListener('click', () => { opt.onClick(); btn.textContent = opt.label(); btn.blur(); });
    box.appendChild(btn);
  }
  parent.appendChild(box);
}
