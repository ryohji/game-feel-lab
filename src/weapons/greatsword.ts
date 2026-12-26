// 大剣: 長く重い 1 回転の振り。値はすべて tuning.ts の GREATSWORD / GREATSWING を参照する。
// 層 swWeapon ON なら短押し=縦斬り（slam）・長押し=溜め横薙ぎ（PBI-37b。HOLD_MOVES_WEAPONS.greatsword）、連携の段は 横薙ぎ → 重い回転斬り（PBI-40a。COMBO_CHAIN.greatsword）。
// どの段にも振り始めの重さ（PBI-38a/56。後ろへ引く予備動作 + 前半遅く後半速い加速カーブ）を倍率（COMBO_CHAIN.greatswordWeight）で足す。OFF = S013（すぐ振る・等速の 1 回転）。
import { COMBO_CHAIN, GREATSWING, GREATSWORD, HOLD_MOVES, HOLD_MOVES_WEAPONS as HM, LUNGE } from '../tuning';
import { comboChain, slashStep, type SlashStepDef } from './combo';
import type { AttackStep, WeaponDef, WeaponMotion } from './types';

const DEG = Math.PI / 180;
/** 段 i に振り始めの重さを足す */
function weighted(s: SlashStepDef, i: number): SlashStepDef {
  const w = COMBO_CHAIN.greatswordWeight[i];
  return {
    ...s,
    windup: s.windup + GREATSWING.windup * w.windupScale,
    windupBackDeg: s.windupBackDeg + GREATSWING.windupBackDeg * w.windupScale,
    easeIn: s.easeIn + (GREATSWING.easeIn - 1) * w.easeInScale,
  };
}

/** 縦斬り（PBI-37b の短押し）: 頭上から前方へ振り下ろし、判定は前方の円。溜めと加速を段 0 の倍率で足す */
function verticalSlash(): AttackStep {
  const t = HM.greatsword.tap;
  const w = COMBO_CHAIN.greatswordWeight[0];
  const motion: WeaponMotion = {
    duration: t.duration, arc: 0, kind: 'slam', raise: t.raiseDeg * DEG, land: t.landDeg * DEG, recovery: t.recovery,
    easeIn: t.easeIn + (GREATSWING.easeIn - 1) * w.easeInScale,
    windup: GREATSWING.windup * w.windupScale,
    windupBack: GREATSWING.windupBackDeg * w.windupScale * DEG,
  };
  return { motion, hitShape: { kind: 'circle', forward: t.forward, radius: t.radius }, damage: GREATSWING.damage * t.damageScale };
}

export const greatsword: WeaponDef = {
  id: 'greatsword',
  label: '大剣',
  /** 層 swWeapon OFF の振り（ON は chain / holdMoves の段） */
  get motion(): WeaponMotion {
    return { duration: GREATSWING.duration, arc: GREATSWING.arc };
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
    return comboChain(COMBO_CHAIN, () => COMBO_CHAIN.greatsword.map((s, i) => slashStep(weighted(s, i), GREATSWING.radius, GREATSWING.damage)));
  },
  get holdMoves() {
    return { tap: verticalSlash(), hold: slashStep(weighted(HM.greatsword.hold, 0), GREATSWING.radius, GREATSWING.damage), threshold: HOLD_MOVES.threshold };
  },
};
