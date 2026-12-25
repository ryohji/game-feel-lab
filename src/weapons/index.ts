// 武器の登録簿。切替 UI（12b）は setWeapon / cycleWeapon / onWeaponChange を使う。
import { TUNING_SLIDERS, WEAPON, type LayerId } from '../tuning';
import { layerDefault, layers } from '../engine/layers';
import { sword } from './sword';
import { greatsword } from './greatsword';
import { spear } from './spear';
import { hammer } from './hammer';
import { twinblades } from './twinblades';
import { whip } from './whip';
import { magic } from './magic';
import { bow } from './bow';
import { laser } from './laser';
import type { AttackStep, WeaponChain, WeaponDef } from './types';

export type { WeaponDef } from './types';

/** 登録順 = 切替の順 */
export const WEAPONS: Record<string, WeaponDef> = { [sword.id]: sword, [greatsword.id]: greatsword, [spear.id]: spear, [hammer.id]: hammer, [twinblades.id]: twinblades, [whip.id]: whip, [magic.id]: magic, [bow.id]: bow, [laser.id]: laser };

/** tuning.ts の初期値（読み込み時点）。layerDefaults を持たない武器に戻した時にここへ戻す */
const baseSliderValues = new Map(TUNING_SLIDERS.map((d) => [d.id, d.target[d.key] as number]));

type TuningDef = (typeof TUNING_SLIDERS)[number];

let current: WeaponDef = WEAPONS[WEAPON.defaultId] ?? sword;
const listeners: ((w: WeaponDef) => void)[] = [];

export function currentWeapon(): WeaponDef {
  return current;
}

/** 切替の通知（メッシュ作り直し・UI 更新用） */
export function onWeaponChange(fn: (w: WeaponDef) => void): void {
  listeners.push(fn);
}

/** 武器 w を持っている時の、スライダー id の「既定値」（layerDefaults か tuning.ts の初期値。範囲内に丸める）。URL の差分の基準（PBI-33c） */
export function weaponDefault(w: WeaponDef, d: TuningDef): number | undefined {
  const v = w.layerDefaults[d.id] ?? baseSliderValues.get(d.id);
  return v === undefined ? undefined : Math.min(d.max, Math.max(d.min, v));
}

/** URL（とテスト用の口）で触った調整値の id（PBI-33）。値が前の武器の既定値と同じでも「変更済み」として保つ */
const touched = new Set<string>();

/** URL で値を設定したら呼ぶ。以後の武器切替でその値は上書きされない */
export function markTouched(id: string): void {
  touched.add(id);
}

/**
 * テスト用の口で値を設定したら呼ぶ（PBI-48: 33c の残）。今の武器の既定値と同じ値に戻したら「未変更」に戻し、
 * 以後の武器切替でその武器の既定値に追従させる（違う値なら markTouched と同じ）
 */
export function markSliderSet(d: TuningDef): void {
  const def = weaponDefault(current, d);
  const v = d.target[d.key] as number;
  if (def !== undefined && Math.abs(v - def) < d.step / 2) touched.delete(d.id);
  else touched.add(d.id);
}

/** 調整値を 1 つ書く（範囲内に丸める）。武器切替・URL・テスト用の口が通る唯一の書き込み口（PBI-73c1） */
export function writeTuning(d: TuningDef, v: number): void {
  d.target[d.key] = Math.min(d.max, Math.max(d.min, v));
}

/** テスト用の口（window.__tuning.set）: id の調整値を設定する。以前のスライダーと同じく「変更済み」の印も付ける */
export function setTuningValue(id: string, v: number): void {
  const d = TUNING_SLIDERS.find((x) => x.id === id);
  if (!d || !Number.isFinite(v)) throw new Error(`調整値 ${id} に ${v} を設定できない`);
  writeTuning(d, v);
  markSliderSet(d);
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
    writeTuning(d, want);
  }
}

/** URL/トグルで触った層の id（PBI-16c）。武器の layerOn はこれを上書きしない */
const touchedLayers = new Set<LayerId>();

/** 層を URL/トグルで設定したら呼ぶ */
export function markLayerTouched(id: LayerId): void {
  touchedLayers.add(id);
}

/** 武器 w を持っている時の層の既定（w.layerOn か層の既定）。URL は これと違う時だけ書き出す */
export function weaponLayerDefault(w: WeaponDef, id: LayerId): boolean {
  return w.layerOn?.[id] ?? layerDefault(id);
}

/** 武器の layerOn を層に適用する（PBI-16c）: 前の武器か次の武器が持つ層だけ、触られていなければ次の武器の既定にする */
function applyLayerOn(prev: WeaponDef | undefined, next: WeaponDef): void {
  const ids = new Set([...Object.keys(prev?.layerOn ?? {}), ...Object.keys(next.layerOn ?? {})] as LayerId[]);
  for (const id of ids) if (!touchedLayers.has(id)) layers.set(id, weaponLayerDefault(next, id));
}
applyLayerOn(undefined, current);

/** 武器の段の並び（連携がなければ 1 段） */
export function stepsOf(w: WeaponDef): AttackStep[] {
  return w.chain?.steps ?? [{ motion: w.motion, hitShape: w.hitShape, damage: w.damage }];
}

/**
 * プレイヤー以外（敵。PBI-69b）が武器 w を持った時の段の並び。w の layerOn（ハンマーの縦の叩きつけ・二刀の剣舞）を、
 * プレイヤーが今持つ武器に関係なく効かせて読む。ユーザーが URL/トグルで触った層はその値のまま。
 * force = 触られていても必ずこの値で読む層（敵の連撃。PBI-69c）
 */
export function stepsHeldByOther(w: WeaponDef, force?: Partial<Record<LayerId, boolean>>): AttackStep[] {
  return heldByOther(w, force, () => stepsOf(w));
}

/** プレイヤー以外が武器 w を持った時の連携（PBI-69c）。層の読み方は stepsHeldByOther と同じ */
export function chainHeldByOther(w: WeaponDef, force?: Partial<Record<LayerId, boolean>>): WeaponChain | undefined {
  return heldByOther(w, force, () => w.chain);
}

function heldByOther<R>(w: WeaponDef, force: Partial<Record<LayerId, boolean>> | undefined, read: () => R): R {
  const over: Partial<Record<LayerId, boolean>> = {};
  for (const id of Object.keys(w.layerOn ?? {}) as LayerId[]) if (!touchedLayers.has(id)) over[id] = w.layerOn![id];
  return layers.withOverrides({ ...over, ...force }, read);
}

/** 武器を切り替える。未知の id は無視して false。同じ武器なら何もしない（true） */
export function setWeapon(id: string): boolean {
  const w = WEAPONS[id];
  if (!w) return false;
  if (w === current) return true;
  const prev = current;
  current = w;
  applyLayerDefaults(prev, w);
  applyLayerOn(prev, w);
  for (const fn of listeners) fn(w);
  return true;
}

/** 登録順で次の武器へ */
export function cycleWeapon(): WeaponDef {
  const ids = Object.keys(WEAPONS);
  setWeapon(ids[(ids.indexOf(current.id) + 1) % ids.length]);
  return current;
}
