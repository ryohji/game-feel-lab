// ハンマー（PBI-15a/15c）: 押し続けで溜め・離して振る → 遅い振り（向きを中心にした扇）→ 重いヒットストップ（layerDefaults）。
// PBI-37: 層 holdMoves ON なら短押し=溜めなしの速い一撃（強さ minPower）、長押し=溜め振り（しきい値 = chargeMin）。
// PBI-38b: 層 hammerSlam ON なら縦の叩きつけ（motion 種別 slam: 頭上→前方へ振り下ろし、判定は前方の着弾点の円）。OFF = S013 の横扇。
// 値はすべて tuning.ts の HAMMER / HAMMER_SWING / HAMMER_SLAM を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。
import { HAMMER, HAMMER_SLAM as SL, HAMMER_SWING as H, LUNGE } from '../tuning';
import { layers } from '../engine/layers';
import type { AttackStep, WeaponDef, WeaponHitShape, WeaponMotion } from './types';

const DEG = Math.PI / 180;
/** 押し続け溜めの層（OFF = 自動 windup） */
const CHARGE_LAYER = 'hammerCharge' as const;
/** 縦の叩きつけの層（OFF = 横扇） */
const SLAM_LAYER = 'hammerSlam' as const;

/** 振りの形（時間・硬直以外）: 層 hammerSlam ON なら縦の振り下ろし、OFF なら向きを中心にした横扇 */
function shapeMotion(): Pick<WeaponMotion, 'arc' | 'startOffset' | 'kind' | 'raise' | 'land' | 'easeIn'> {
  if (layers.isOn(SLAM_LAYER)) return { arc: 0, kind: 'slam', raise: SL.raiseDeg * DEG, land: SL.landDeg * DEG, easeIn: SL.easeIn };
  const arc = H.arcDeg * DEG;
  return { arc, startOffset: -arc / 2 };
}

function hitShape(): WeaponHitShape {
  return layers.isOn(SLAM_LAYER) ? { kind: 'circle', forward: SL.forward, radius: SL.radius } : { kind: 'arc', radius: H.radius };
}

function chargeMotion(): WeaponMotion {
  return { duration: H.duration, ...shapeMotion(), recovery: H.recovery, windup: H.windup, windupBack: H.windupBackDeg * DEG, charge: { min: H.chargeMin, minPower: H.minPower, layer: CHARGE_LAYER } };
}

/** 短押し技（PBI-37）: 溜めなしで tapDuration 秒の速い一撃。強さは最小溜めと同じ minPower */
function tap(): AttackStep {
  return {
    motion: { duration: H.tapDuration, ...shapeMotion(), recovery: H.recovery },
    hitShape: hitShape(),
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
    return hitShape();
  },
  get damage() {
    return H.damage;
  },
  model: HAMMER,
  lunge: LUNGE.hammer,
  layerDefaults: H.layerDefaults,
  layerOn: H.layerOn,
  groundImpact: true,
  /** PBI-37（層 holdMoves）: 短押し=溜めなしの速い一撃、長押し=従来の溜め振り。しきい値は最小溜め chargeMin と共用（押した時間は溜めに数える） */
  get holdMoves() {
    return { tap: tap(), hold: { motion: chargeMotion(), hitShape: hitShape(), damage: H.damage }, threshold: H.chargeMin };
  },
};
