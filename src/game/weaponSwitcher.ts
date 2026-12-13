// 武器切替 UI: PC はキー（WEAPON.switchKeys）、スマホ・PC 共通で画面左上（コンボ表示の下）のボタン。
// ボタンはキャンバス外の DOM なので仮想スティック・攻撃タップの入力にはならない。
import { LAYER_PANEL as P, MOBILE_PANEL as M, WEAPON, WEAPON_UI as W } from '../tuning';
import { currentWeapon, cycleWeapon, onWeaponChange } from '../weapons';

export function createWeaponSwitcher(parent: HTMLElement): void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.option = 'weaponSwitch';
  Object.assign(btn.style, {
    position: 'absolute', left: W.left, top: W.top,
    font: P.font, padding: P.padding, minHeight: P.minHeight,
    border: P.border, borderRadius: P.radius, cursor: 'pointer',
    touchAction: 'manipulation', userSelect: 'none',
    color: P.colorOff, background: P.bgOff,
  });
  const mq = window.matchMedia(`(max-width: ${M.maxWidth}px)`);
  // キー表示は PC 幅だけ（スマホにはキーがない）
  const paint = () => { btn.textContent = W.labelPrefix + currentWeapon().label + (mq.matches ? '' : W.keyHint); };
  mq.addEventListener('change', paint);
  onWeaponChange(paint);
  btn.addEventListener('click', () => { cycleWeapon(); btn.blur(); });
  window.addEventListener('keydown', (e) => {
    if (!WEAPON.switchKeys.includes(e.code) || e.repeat) return;
    // テキスト欄（URL のフォールバック表示）への入力中は切り替えない
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
    e.preventDefault();
    cycleWeapon();
  });
  paint();
  parent.appendChild(btn);
}
