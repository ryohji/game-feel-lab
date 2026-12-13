// ハンマー（PBI-15a/15c）: 押し続けで溜め・離して振る → 遅い振り（向きを中心にした扇）→ 重いヒットストップ（layerDefaults）。
// 値はすべて tuning.ts の HAMMER / HAMMER_SWING を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。
import { HAMMER, HAMMER_SWING as H } from '../tuning';
import type { WeaponDef } from './types';

const DEG = Math.PI / 180;
/** 押し続け溜めの層（OFF = 自動 windup） */
const CHARGE_LAYER = 'hammerCharge' as const;

export const hammer: WeaponDef = {
  id: 'hammer',
  label: 'ハンマー',
  get motion() {
    const arc = H.arcDeg * DEG;
    return { duration: H.duration, arc, startOffset: -arc / 2, recovery: H.recovery, windup: H.windup, windupBack: H.windupBackDeg * DEG, charge: { min: H.chargeMin, minPower: H.minPower, layer: CHARGE_LAYER } };
  },
  get hitShape() {
    return { kind: 'arc' as const, radius: H.radius };
  },
  get damage() {
    return H.damage;
  },
  model: HAMMER,
  layerDefaults: H.layerDefaults,
  groundImpact: true,
};
