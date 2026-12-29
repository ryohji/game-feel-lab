// 確認用の小さなテキスト（ヒット数のみ）。左下に置き、スマホ幅のボトムシート展開中はシート上端の上へ逃がす。
import { HUD } from '../tuning';

export interface Hud {
  update: (hits: number) => void;
}

export function createHud(parent: HTMLElement): Hud {
  const el = document.createElement('div');
  el.dataset.ui = 'hud';
  Object.assign(el.style, {
    position: 'absolute', left: HUD.margin, bottom: HUD.margin,
    font: HUD.font, color: HUD.color, textShadow: HUD.outline, pointerEvents: 'none',
  });
  parent.appendChild(el);
  let last = -1;
  return {
    update: (hits) => {
      if (hits === last) return;
      last = hits;
      el.textContent = `hits: ${hits}`;
    },
  };
}
