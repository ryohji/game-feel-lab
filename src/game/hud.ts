// 確認用の小さなテキスト（ヒット数のみ）。左下に置き、スマホ幅のボトムシート展開中はシート上端の上へ逃がす。
import { HUD } from '../tuning';

export interface Hud {
  update: (hits: number) => void;
  /** 下端に重なりうる要素（ボトムシート）を見張り、表示中かつ下端に貼り付いていればその上端の上へ移す */
  avoid: (sheet: HTMLElement) => void;
}

export function createHud(parent: HTMLElement): Hud {
  const el = document.createElement('div');
  el.dataset.ui = 'hud';
  Object.assign(el.style, {
    position: 'absolute', left: HUD.margin, bottom: HUD.margin,
    font: HUD.font, color: HUD.color, pointerEvents: 'none',
  });
  parent.appendChild(el);
  let last = -1;
  return {
    update: (hits) => {
      if (hits === last) return;
      last = hits;
      el.textContent = `hits: ${hits}`;
    },
    avoid: (sheet) => {
      const place = () => {
        const r = sheet.getBoundingClientRect();
        const shown = r.height > 0 && getComputedStyle(sheet).position === 'fixed';
        // 左下に掛かる時だけ逃がす（PC 幅の右上パネルでは従来の位置）
        el.style.bottom = shown ? `${Math.max(0, (el.offsetParent?.getBoundingClientRect().bottom ?? window.innerHeight) - r.top) + HUD.sheetGapPx}px` : HUD.margin; // 親の下端から（比較の分割 PBI-09b2 では A の領域の下端）
      };
      new ResizeObserver(place).observe(sheet);
      window.addEventListener('resize', place);
      place();
    },
  };
}
