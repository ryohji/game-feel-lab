// 弓（PBI-26a）: 押してつがえ、押し続けで引き絞り、離して 1 本放つ（game/bowShot.ts）。振りはない。
// 値はすべて tuning.ts の BOW / BOW_SHOT を参照する。見た目・既定値は PBI-26b。
// motion / hitShape は振りには使わない（ソフトエイムの候補選び用に、溜め切りの矢の通り道を細い線として渡す）。
import { BOW, BOW_SHOT as B } from '../tuning';
import type { WeaponDef } from './types';

export const bow: WeaponDef = {
  id: 'bow',
  label: '弓',
  get motion() {
    return { duration: B.recovery, arc: 0 };
  },
  get hitShape() {
    return { kind: 'line' as const, length: B.maxRange, width: B.hitRadius * 2, extendRatio: 1 };
  },
  get damage() {
    return B.minDamage;
  },
  model: BOW,
  layerDefaults: B.layerDefaults,
  layerOn: B.layerOn,
  bowShot: true,
};
