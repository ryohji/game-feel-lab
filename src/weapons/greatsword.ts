// 大剣（仮）: 切替 UI の動作確認用の 2 本目。値はすべて tuning.ts の GREATSWORD / GREATSWING を参照する。
import { GREATSWING, GREATSWORD, LUNGE } from '../tuning';
import type { WeaponDef } from './types';

export const greatsword: WeaponDef = {
  id: 'greatsword',
  label: '大剣（仮）',
  get motion() {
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
};
