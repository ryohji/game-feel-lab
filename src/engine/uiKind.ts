// スマホ幅の UI か（MOBILE_PANEL.maxWidth 以下）の判定。回転・リサイズで変わる（change を購読する）。
// PBI-09b4: 比較の B 側（iframe）は分割で幅が半分になるので、iframe の幅ではなく A のページの幅で判定する（A と同じ UI 種別になる）
import { MOBILE_PANEL as M } from '../tuning';
import { isCompareB } from './compareSim';

export const mobileQuery = (): MediaQueryList =>
  (isCompareB ? window.parent : window).matchMedia(`(max-width: ${M.maxWidth}px)`);
