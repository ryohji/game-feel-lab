// 槍（PBI-14a/14b）: 突き（細長い判定）→ 払い（扇）の 2 段連携。14b: 層 'spearStep' ON で突きの後に退き、キャンセル猶予・入力バッファが効く。
// PBI-37: 層 holdMoves ON なら短押し=突き・長押し=払い（自動の連携はなし。短押しの連打は突きの連続）。PBI-37c: 槍では holdMoves 既定 ON（layerOn）。
// 値はすべて tuning.ts の SPEAR / SPEAR_MOVES / SPEAR_STEP を参照する（毎回読むのでスライダー/URL の値が次の段から効く。14c）。
import { HOLD_MOVES, SPEAR, SPEAR_MOVES as M, SPEAR_STEP as S, LUNGE } from '../tuning';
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

const DEG = Math.PI / 180;

function sweep(): AttackStep {
  const s = M.sweep;
  const arc = s.arcDeg * DEG;
  return {
    motion: { duration: s.duration, arc, startOffset: -arc / 2, recovery: s.recovery },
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
  lunge: LUNGE.spear,
  layerDefaults: M.layerDefaults,
  layerOn: M.layerOn,
  get chain() {
    return { steps: [thrust(), sweep()], linkWindow: M.linkWindow, step: { layer: 'spearStep' as const, ...S } };
  },
  get holdMoves() {
    return { tap: thrust(), hold: sweep(), threshold: HOLD_MOVES.threshold };
  },
};
