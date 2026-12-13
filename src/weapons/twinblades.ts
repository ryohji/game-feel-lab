// 小剣二刀（PBI-16a）: 短い刃 2 本で回転斬り。1 入力で hitCount 拍の多段（左右の刃が交互に前を通る）。
// 値はすべて tuning.ts の TWIN / TWIN_MOVES を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。
import { TWIN, TWIN_MOVES as M } from '../tuning';
import type { WeaponDef } from './types';

const DEG = Math.PI / 180;

/** 拍の数（スライダーの端数を整数に丸め、最低 1） */
const count = (): number => Math.max(1, Math.round(M.hitCount));

export const twinblades: WeaponDef = {
  id: 'twin',
  label: '二刀',
  get motion() {
    const n = count();
    return {
      duration: n * M.hitInterval,
      arc: n * M.beatArcDeg * DEG,
      multiHit: { count: n, period: TWIN.twin.angleDeg * DEG },
    };
  },
  get hitShape() {
    return { kind: 'arc' as const, radius: M.radius };
  },
  get damage() {
    return M.damage;
  },
  model: TWIN,
  layerDefaults: M.layerDefaults,
};
