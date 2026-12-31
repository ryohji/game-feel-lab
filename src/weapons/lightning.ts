// 雷撃（PBI-30a1）: 押して離すと、狙った地点へほぼ即着で雷が落ちる（game/lightningStrike.ts）。振りはない。
// 値はすべて tuning.ts の LIGHTNING / LIGHTNING_STRIKE を参照する。見た目は game/lightningFx.ts（LIGHTNING_FX）。
// motion / hitShape は振りには使わない（ソフトエイムの候補選び用に、狙う敵がいない時に落ちる所の円を渡す）。
import { LIGHTNING, LIGHTNING_STRIKE as L } from '../tuning';
import type { WeaponDef } from './types';

export const lightning: WeaponDef = {
  id: 'lightning',
  label: '雷撃',
  get motion() {
    return { duration: L.recovery, arc: 0 };
  },
  get hitShape() {
    return { kind: 'circle' as const, forward: L.emptyDistance, radius: L.minRadius };
  },
  get damage() {
    return L.minDamage;
  },
  model: LIGHTNING,
  layerDefaults: L.layerDefaults,
  layerOn: L.layerOn,
  lightningStrike: true,
};
