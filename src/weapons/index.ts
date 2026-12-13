// 武器の登録簿。切替 UI（12b）は setWeapon / WEAPONS を使う。
import { WEAPON } from '../tuning';
import { sword } from './sword';
import type { WeaponDef } from './types';

export type { WeaponDef } from './types';

export const WEAPONS: Record<string, WeaponDef> = { [sword.id]: sword };

let current: WeaponDef = WEAPONS[WEAPON.defaultId] ?? sword;

export function currentWeapon(): WeaponDef {
  return current;
}

/** 武器を切り替える。未知の id は無視して false */
export function setWeapon(id: string): boolean {
  const w = WEAPONS[id];
  if (!w) return false;
  current = w;
  return true;
}
