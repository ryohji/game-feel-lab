// 小剣二刀（PBI-16a/16b）: 短い刃 2 本で回転斬り。1 入力で hitCount 拍の多段（左右の刃が交互に前を通る）。
// 16b: 層 'twinCombo' ON で連打が 3 段の剣舞につながる（入力猶予・先行入力。間が空くと 1 段目へ）。OFF = 16a と同じ 1 段。
// 値はすべて tuning.ts の TWIN / TWIN_MOVES / TWIN_COMBO を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。
import { TWIN, TWIN_COMBO as C, TWIN_MOVES as M } from '../tuning';
import { layers } from '../engine/layers';
import type { AttackStep, WeaponMotion } from './types';
import type { WeaponDef } from './types';

const DEG = Math.PI / 180;

/** 拍の数（スライダーの端数を整数に丸め、最低 1） */
const beats = (scale = 1): number => Math.max(1, Math.round(M.hitCount * scale));

/** n 拍・間隔 interval 秒の多段の振り */
function spin(n: number, interval: number, recovery = 0): WeaponMotion {
  return {
    duration: n * interval,
    arc: n * M.beatArcDeg * DEG,
    multiHit: { count: n, period: TWIN.twin.angleDeg * DEG },
    recovery,
  };
}

/** 剣舞の段 i（TWIN_COMBO.steps[i]） */
function comboStep(i: number): AttackStep {
  const s = C.steps[i];
  return {
    motion: spin(beats(s.beatScale), M.hitInterval * s.intervalScale, s.recovery),
    hitShape: { kind: 'arc', radius: M.radius * s.radiusScale },
    damage: M.damage,
  };
}

export const twinblades: WeaponDef = {
  id: 'twin',
  label: '二刀',
  get motion() {
    return spin(beats(), M.hitInterval);
  },
  get hitShape() {
    return { kind: 'arc' as const, radius: M.radius };
  },
  get damage() {
    return M.damage;
  },
  model: TWIN,
  layerDefaults: M.layerDefaults,
  get chain() {
    if (!layers.isOn('twinCombo')) return undefined;
    return { steps: C.steps.map((_, i) => comboStep(i)), linkWindow: C.linkWindow, step: { layer: 'twinCombo' as const, ...C } };
  },
};
