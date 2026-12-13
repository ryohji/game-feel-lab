// 溜めの強さ → 手応えの倍率（PBI-15d）。hit.power がない（押し続け溜めでない）ヒットは常に 1 = 従来どおり。
import type { CHARGE_FEEL } from '../tuning';

type Range = (typeof CHARGE_FEEL)[keyof typeof CHARGE_FEEL];

/** min + (max - min) * 強さ（0..1 に丸める）。power 省略 = 1 */
export function powerScale(range: Range, power: number | undefined): number {
  if (power === undefined) return 1;
  const p = Math.min(1, Math.max(0, power));
  return range.min + (range.max - range.min) * p;
}
