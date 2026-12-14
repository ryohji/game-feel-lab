// 大剣: 長く重い 1 回転の振り。値はすべて tuning.ts の GREATSWORD / GREATSWING を参照する。
// PBI-38a: 層 greatswordWeight ON なら予備動作（後ろへ引く windup、ハンマーと同じ仕組み）の後、前半遅く後半速い加速カーブ（easeIn）で振る。
// OFF = S013（すぐ振る・等速）。毎回読むのでスライダー/URL の値が次の振りから効く。
// PBI-40a: 層 comboChain ON で連打が 横薙ぎ → 重い回転斬り（予備動作 + 加速カーブ）の 2 段（COMBO_CHAIN.greatsword）。OFF = S013。
import { COMBO_CHAIN, GREATSWING, GREATSWORD, LUNGE } from '../tuning';
import { layers } from '../engine/layers';
import { comboChain, slashStep } from './combo';
import type { WeaponDef, WeaponMotion } from './types';

const DEG = Math.PI / 180;
/** 振り始めの重さの層 */
const WEIGHT_LAYER = 'greatswordWeight' as const;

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
    return comboChain('comboChain', COMBO_CHAIN, () => COMBO_CHAIN.greatsword.map((s) => slashStep(s, GREATSWING.radius, GREATSWING.damage)));
  },
};
