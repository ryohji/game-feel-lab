// レーザー（PBI-27a）: 押し続けの間ビームを照射し、向きを変えると遅れて薙ぐ（game/laserSweep.ts）。振りはない。
// 値はすべて tuning.ts の LASER / LASER_SWEEP を参照する。手応えは game/laserFx.ts（層 laserImpact。PBI-27b）、見た目は同ファイルの層 laserPulse / laserScorch（PBI-27c）。
// motion / hitShape は振りには使わない（ソフトエイムの候補選び用に、ビームの通り道を細い線として渡す）。
import { LASER, LASER_SWEEP as L } from '../tuning';
import type { WeaponDef } from './types';

export const laser: WeaponDef = {
  id: 'laser',
  label: 'レーザー',
  get motion() {
    return { duration: L.recovery, arc: 0 };
  },
  get hitShape() {
    return { kind: 'line' as const, length: L.range, width: L.width, extendRatio: 1 };
  },
  get damage() {
    return L.damage;
  },
  model: LASER,
  layerDefaults: L.layerDefaults,
  layerOn: L.layerOn,
  laserBeam: true,
};
