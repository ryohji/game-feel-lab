// 魔法連射（PBI-18a）: 押し続けで溜め、離すと溜め量に応じた弾数・連射時間で小魔弾を撃ち続ける（game/magicRapid.ts）。振りはない。
// 値はすべて tuning.ts の MAGIC / MAGIC_RAPID を参照する（毎回読むのでスライダー/URL の値が次の押下から効く）。見た目・既定値は PBI-18b。
// motion / hitShape は振りには使わない（ソフトエイムの候補選び用に、弾の通り道を細い線として渡す）。
import { MAGIC, MAGIC_RAPID as M } from '../tuning';
import type { WeaponDef } from './types';

export const magic: WeaponDef = {
  id: 'magic',
  label: '魔法',
  get motion() {
    return { duration: M.recovery, arc: 0 };
  },
  get hitShape() {
    return { kind: 'line' as const, length: M.range, width: M.hitRadius * 2, extendRatio: 1 };
  },
  get damage() {
    return M.damage;
  },
  model: MAGIC,
  layerDefaults: M.layerDefaults,
  layerOn: M.layerOn,
  rapidFire: true,
};
