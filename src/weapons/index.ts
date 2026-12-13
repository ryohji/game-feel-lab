// 武器の登録簿。切替 UI（12b）は setWeapon / cycleWeapon / onWeaponChange を使う。
import { TUNING_SLIDERS, WEAPON } from '../tuning';
import { sword } from './sword';
import { greatsword } from './greatsword';
import { spear } from './spear';
import { hammer } from './hammer';
import { twinblades } from './twinblades';
import type { WeaponDef } from './types';

export type { WeaponDef } from './types';

/** 登録順 = 切替の順 */
export const WEAPONS: Record<string, WeaponDef> = { [sword.id]: sword, [greatsword.id]: greatsword, [spear.id]: spear, [hammer.id]: hammer, [twinblades.id]: twinblades };

/** tuning.ts の初期値（読み込み時点）。layerDefaults を持たない武器に戻した時にここへ戻す */
const baseSliderValues = new Map(TUNING_SLIDERS.map((d) => [d.id, d.target[d.key] as number]));

let current: WeaponDef = WEAPONS[WEAPON.defaultId] ?? sword;
const listeners: ((w: WeaponDef) => void)[] = [];

export function currentWeapon(): WeaponDef {
  return current;
}

/** 切替の通知（メッシュ作り直し・UI 更新用） */
export function onWeaponChange(fn: (w: WeaponDef) => void): void {
  listeners.push(fn);
}

/** 武器 w を持っている時の、スライダー id の「既定値」（layerDefaults か tuning.ts の初期値。範囲内に丸める） */
function weaponDefault(w: WeaponDef, d: (typeof TUNING_SLIDERS)[number]): number | undefined {
  const v = w.layerDefaults[d.id] ?? baseSliderValues.get(d.id);
  return v === undefined ? undefined : Math.min(d.max, Math.max(d.min, v));
}

/** ユーザーがスライダー/URL で触った調整値の id（PBI-33）。値が前の武器の既定値と同じでも「変更済み」として保つ */
const touched = new Set<string>();

/** スライダー/URL で値を設定したら呼ぶ。以後の武器切替でその値は上書きされない */
export function markTouched(id: string): void {
  touched.add(id);
}

/** 全値を未変更扱いに戻す */
export function clearTouched(): void {
  touched.clear();
}

/**
 * 「既定に戻す」（PBI-33b）: 全スライダーを今の武器の既定値（layerDefaults か tuning.ts の初期値）に戻し、touched を消す。
 * 剣は layerDefaults が空なので、従来どおり起動時の値に戻る。
 */
export function resetToWeaponDefaults(): void {
  for (const d of TUNING_SLIDERS) {
    const want = weaponDefault(current, d);
    if (want !== undefined) d.target[d.key] = want;
  }
  touched.clear();
}

/**
 * 武器の layerDefaults を調整値に適用する（PBI-12c / PBI-33）。
 * ユーザーが触っていない値だけを新しい武器の既定値にし、触った値（touched）はそのまま保つ。
 */
function applyLayerDefaults(prev: WeaponDef, next: WeaponDef): void {
  for (const d of TUNING_SLIDERS) {
    if (touched.has(d.id)) continue;
    const was = weaponDefault(prev, d);
    const want = weaponDefault(next, d);
    if (was === undefined || want === undefined) continue;
    d.target[d.key] = want;
  }
}

/** 武器を切り替える。未知の id は無視して false。同じ武器なら何もしない（true） */
export function setWeapon(id: string): boolean {
  const w = WEAPONS[id];
  if (!w) return false;
  if (w === current) return true;
  const prev = current;
  current = w;
  applyLayerDefaults(prev, w);
  for (const fn of listeners) fn(w);
  return true;
}

/** 登録順で次の武器へ */
export function cycleWeapon(): WeaponDef {
  const ids = Object.keys(WEAPONS);
  setWeapon(ids[(ids.indexOf(current.id) + 1) % ids.length]);
  return current;
}
