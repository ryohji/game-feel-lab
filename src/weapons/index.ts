// 武器の登録簿。切替 UI（12b）は setWeapon / cycleWeapon / onWeaponChange を使う。
import { TUNING_SLIDERS, WEAPON } from '../tuning';
import { sword } from './sword';
import { greatsword } from './greatsword';
import type { WeaponDef } from './types';

export type { WeaponDef } from './types';

/** 登録順 = 切替の順 */
export const WEAPONS: Record<string, WeaponDef> = { [sword.id]: sword, [greatsword.id]: greatsword };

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

/**
 * 武器の layerDefaults を調整値に適用する。前の武器が上書きしていて新しい武器が持たない値は tuning.ts の初期値へ戻す。
 * それ以外のスライダー（どちらの武器も触らない値）はユーザーの調整を保つ。
 */
function applyLayerDefaults(prev: WeaponDef, next: WeaponDef): void {
  for (const d of TUNING_SLIDERS) {
    const v = next.layerDefaults[d.id];
    if (v !== undefined) d.target[d.key] = Math.min(d.max, Math.max(d.min, v));
    else if (prev.layerDefaults[d.id] !== undefined) d.target[d.key] = baseSliderValues.get(d.id);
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
