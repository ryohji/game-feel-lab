// 確認用の小さなテキスト（ヒット数のみ）。
import { HUD } from '../tuning';

export function createHud(parent: HTMLElement): (hits: number) => void {
  const el = document.createElement('div');
  Object.assign(el.style, {
    position: 'absolute', left: HUD.margin, bottom: HUD.margin,
    font: HUD.font, color: HUD.color, pointerEvents: 'none',
  });
  parent.appendChild(el);
  let last = -1;
  return (hits) => {
    if (hits === last) return;
    last = hits;
    el.textContent = `hits: ${hits}`;
  };
}
