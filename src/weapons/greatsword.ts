// 大剣: 長く重い 1 回転の振り。値はすべて tuning.ts の GREATSWORD / GREATSWING を参照する。
// PBI-38a: 層 greatswordWeight ON なら予備動作（後ろへ引く windup、ハンマーと同じ仕組み）の後、前半遅く後半速い加速カーブ（easeIn）で振る。
// OFF = S013（すぐ振る・等速）。毎回読むのでスライダー/URL の値が次の振りから効く。
// PBI-40a: 層 comboChain ON で連打が 横薙ぎ → 重い回転斬り（予備動作 + 加速カーブ）の 2 段（COMBO_CHAIN.greatsword）。OFF = S013。
// PBI-37b: 層 holdMoves ON なら短押し=縦斬り（slam）・長押し=溜め横薙ぎ（HOLD_MOVES_WEAPONS.greatsword）。振り始めの重さ（greatswordWeight）は両方に段 0 の倍率で効く。
// PBI-56: comboChain ON でも層 greatswordWeight ON なら各段に溜めと加速を倍率（COMBO_CHAIN.greatswordWeight）で足す。OFF = S022 の段のまま。
import { COMBO_CHAIN, GREATSWING, GREATSWORD, HOLD_MOVES, HOLD_MOVES_WEAPONS as HM, LUNGE } from '../tuning';
import { layers } from '../engine/layers';
import { comboChain, slashStep, type SlashStepDef } from './combo';
import type { AttackStep, WeaponDef, WeaponMotion } from './types';

const DEG = Math.PI / 180;
/** 振り始めの重さの層 */
const WEIGHT_LAYER = 'greatswordWeight' as const;

/** 段 i に振り始めの重さを足す（層 greatswordWeight OFF ならそのまま） */
function weighted(s: SlashStepDef, i: number): SlashStepDef {
  const w = COMBO_CHAIN.greatswordWeight[i];
  if (!w || !layers.isOn(WEIGHT_LAYER)) return s;
  return {
    ...s,
    windup: s.windup + GREATSWING.windup * w.windupScale,
    windupBackDeg: s.windupBackDeg + GREATSWING.windupBackDeg * w.windupScale,
    easeIn: s.easeIn + (GREATSWING.easeIn - 1) * w.easeInScale,
  };
}

/** 縦斬り（PBI-37b の短押し）: 頭上から前方へ振り下ろし、判定は前方の円。層 greatswordWeight ON なら溜めと加速を段 0 の倍率で足す */
function verticalSlash(): AttackStep {
  const t = HM.greatsword.tap;
  const w = COMBO_CHAIN.greatswordWeight[0];
  const heavy = w && layers.isOn(WEIGHT_LAYER);
  const motion: WeaponMotion = {
    duration: t.duration, arc: 0, kind: 'slam', raise: t.raiseDeg * DEG, land: t.landDeg * DEG, recovery: t.recovery,
    easeIn: heavy ? t.easeIn + (GREATSWING.easeIn - 1) * w.easeInScale : t.easeIn,
    ...(heavy ? { windup: GREATSWING.windup * w.windupScale, windupBack: GREATSWING.windupBackDeg * w.windupScale * DEG } : {}),
  };
  return { motion, hitShape: { kind: 'circle', forward: t.forward, radius: t.radius }, damage: GREATSWING.damage * t.damageScale };
}

export const greatsword: WeaponDef = {
  id: 'greatsword',
  label: '大剣',
  get motion(): WeaponMotion {
    const base = { duration: GREATSWING.duration, arc: GREATSWING.arc };
    if (!layers.isOn(WEIGHT_LAYER)) return base;
    return { ...base, windup: GREATSWING.windup, windupBack: GREATSWING.windupBackDeg * DEG, easeIn: GREATSWING.easeIn };
  },
  get hitShape() {
    return { kind: 'arc' as const, radius: GREATSWING.radius };
  },
  get damage() {
    return GREATSWING.damage;
  },
  model: GREATSWORD,
  lunge: LUNGE.greatsword,
  layerDefaults: GREATSWING.layerDefaults,
  layerOn: GREATSWING.layerOn,
  get chain() {
    return comboChain('comboChain', COMBO_CHAIN, () => COMBO_CHAIN.greatsword.map((s, i) => slashStep(weighted(s, i), GREATSWING.radius, GREATSWING.damage)));
  },
  get holdMoves() {
    return { tap: verticalSlash(), hold: slashStep(weighted(HM.greatsword.hold, 0), GREATSWING.radius, GREATSWING.damage), threshold: HOLD_MOVES.threshold };
  },
};
