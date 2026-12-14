// 鞭（PBI-17a1）: しなって遅れて届く広い払い（hitShape 'whip'。先端ほど遅れて当たる）。1 入力 1 払い・連携なし。
// 値はすべて tuning.ts の WHIP / WHIP_SWING を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。見た目は層 whipVisual（PBI-17a2、game/whipFx.ts）。OFF なら S028 の仮の見た目。
import { WHIP, WHIP_SWING as W } from '../tuning';
import type { WeaponDef, WeaponMotion } from './types';

const DEG = Math.PI / 180;

function motion(): WeaponMotion {
  const arc = W.arcDeg * DEG;
  return { duration: W.duration, arc, startOffset: -arc / 2, recovery: W.recovery, easeIn: W.easeIn };
}

export const whip: WeaponDef = {
  id: 'whip',
  label: '鞭',
  get motion() {
    return motion();
  },
  get hitShape() {
    return { kind: 'whip' as const, radius: W.radius, inner: W.inner, lag: W.lag };
  },
  get damage() {
    return W.damage;
  },
  model: WHIP,
  layerDefaults: W.layerDefaults,
  layerOn: W.layerOn,
};
