// 剣: 既存の一回転斬り。値はすべて tuning.ts の SWORD / SWING を参照する（スライダー等で書き換えても追従する）。
// PBI-40a: 層 comboChain ON で連打が 横薙ぎ → 返し → 回転斬り の 3 段（COMBO_CHAIN.sword）。OFF = 1 入力 1 回転（S013）。
// PBI-37b: 層 holdMoves ON なら短押し=横薙ぎ・長押し=溜め回転斬り（HOLD_MOVES_WEAPONS.sword）。
import { COMBO_CHAIN, HOLD_MOVES, HOLD_MOVES_WEAPONS as HM, SWING, SWORD, LUNGE } from '../tuning';
import { comboChain, slashStep } from './combo';
import type { WeaponDef } from './types';

export const sword: WeaponDef = {
  id: 'sword',
  label: '剣',
  get motion() {
    return { duration: SWING.duration, arc: SWING.arc };
  },
  get hitShape() {
    return { kind: 'arc' as const, radius: SWING.radius };
  },
  get damage() {
    return SWING.damage;
  },
  model: SWORD,
  lunge: LUNGE.sword,
  // 剣は tuning.ts の初期値が基準なので上書きなし
  layerDefaults: {},
  get chain() {
    return comboChain('comboChain', COMBO_CHAIN, () => COMBO_CHAIN.sword.map((s) => slashStep(s, SWING.radius, SWING.damage)));
  },
  get holdMoves() {
    return { tap: slashStep(HM.sword.tap, SWING.radius, SWING.damage), hold: slashStep(HM.sword.hold, SWING.radius, SWING.damage), threshold: HOLD_MOVES.threshold };
  },
};
