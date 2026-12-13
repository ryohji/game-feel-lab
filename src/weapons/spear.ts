// 槍（PBI-14a/14b）: 突き（細長い判定）→ 払い（扇）の 2 段連携。14b: 層 'spearStep' ON で突きの後に退き、キャンセル猶予・入力バッファが効く。
// 値はすべて tuning.ts の SPEAR / SPEAR_MOVES / SPEAR_STEP を参照する。
import { SPEAR, SPEAR_MOVES as M, SPEAR_STEP as S } from '../tuning';
import type { AttackStep, WeaponDef } from './types';

function thrust(): AttackStep {
  const t = M.thrust;
  return {
    motion: { duration: t.duration, arc: 0, thrust: t.reach, recovery: t.recovery },
    hitShape: { kind: 'line', length: t.length, width: t.width, extendRatio: t.extendRatio },
    damage: t.damage,
    backstep: true,
  };
}

function sweep(): AttackStep {
  const s = M.sweep;
  return {
    motion: { duration: s.duration, arc: s.arc, startOffset: -s.arc / 2, recovery: s.recovery },
    hitShape: { kind: 'arc', radius: s.radius },
    damage: s.damage,
  };
}

export const spear: WeaponDef = {
  id: 'spear',
  label: '槍',
  get motion() {
    return thrust().motion;
  },
  get hitShape() {
    return thrust().hitShape;
  },
  get damage() {
    return M.thrust.damage;
  },
  model: SPEAR,
  layerDefaults: M.layerDefaults,
  get chain() {
    return { steps: [thrust(), sweep()], linkWindow: M.linkWindow, step: { layer: 'spearStep' as const, ...S } };
  },
};
