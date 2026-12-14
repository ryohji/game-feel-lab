// ハンマー（PBI-15a/15c）: 押し続けで溜め・離して振る → 遅い振り（向きを中心にした扇）→ 重いヒットストップ（layerDefaults）。
// PBI-37: 層 holdMoves ON なら短押し=溜めなしの速い一撃（強さ minPower）、長押し=溜め振り（しきい値 = chargeMin）。
// 値はすべて tuning.ts の HAMMER / HAMMER_SWING を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。
import { HAMMER, HAMMER_SWING as H, LUNGE } from '../tuning';
import type { AttackStep, WeaponDef, WeaponMotion } from './types';

const DEG = Math.PI / 180;
/** 押し続け溜めの層（OFF = 自動 windup） */
const CHARGE_LAYER = 'hammerCharge' as const;

function chargeMotion(): WeaponMotion {
  const arc = H.arcDeg * DEG;
  return { duration: H.duration, arc, startOffset: -arc / 2, recovery: H.recovery, windup: H.windup, windupBack: H.windupBackDeg * DEG, charge: { min: H.chargeMin, minPower: H.minPower, layer: CHARGE_LAYER } };
}

/** 短押し技（PBI-37）: 溜めなしで tapDuration 秒の速い一撃。強さは最小溜めと同じ minPower */
function tap(): AttackStep {
  const arc = H.arcDeg * DEG;
  return {
    motion: { duration: H.tapDuration, arc, startOffset: -arc / 2, recovery: H.recovery },
    hitShape: { kind: 'arc', radius: H.radius },
    damage: H.damage,
    power: H.minPower,
  };
}

export const hammer: WeaponDef = {
  id: 'hammer',
  label: 'ハンマー',
  get motion() {
    return chargeMotion();
  },
  get hitShape() {
    return { kind: 'arc' as const, radius: H.radius };
  },
  get damage() {
    return H.damage;
  },
  model: HAMMER,
  lunge: LUNGE.hammer,
  layerDefaults: H.layerDefaults,
  groundImpact: true,
  /** PBI-37（層 holdMoves）: 短押し=溜めなしの速い一撃、長押し=従来の溜め振り。しきい値は最小溜め chargeMin と共用（押した時間は溜めに数える） */
  get holdMoves() {
    return { tap: tap(), hold: { motion: chargeMotion(), hitShape: { kind: 'arc' as const, radius: H.radius }, damage: H.damage }, threshold: H.chargeMin };
  },
};
