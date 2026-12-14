// 剣: 既存の一回転斬り。値はすべて tuning.ts の SWORD / SWING を参照する（スライダー等で書き換えても追従する）。
import { SWING, SWORD, LUNGE } from '../tuning';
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
};
