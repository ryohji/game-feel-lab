// 武器の登録簿。切替 UI（12b）は setWeapon / cycleWeapon / onWeaponChange を使う。
import { CAMERA_SHAKE, ENEMY_CHAIN, HIT_STOP, KNOCKBACK, WEAPON, type LayerId, type WeaponFeel } from '../tuning';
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
import { lightning } from './lightning';
import type { AttackStep, WeaponChain, WeaponDef } from './types';

export type { WeaponDef } from './types';

/** 登録順 = 切替の順 */
export const WEAPONS: Record<string, WeaponDef> = { [sword.id]: sword, [greatsword.id]: greatsword, [spear.id]: spear, [hammer.id]: hammer, [twinblades.id]: twinblades, [whip.id]: whip, [magic.id]: magic, [bow.id]: bow, [laser.id]: laser, [lightning.id]: lightning };

/** 手応えの値を全部書く。切替時に値を書くのはここだけ */
function writeFeel(f: Required<WeaponFeel>): void {
  HIT_STOP.firstHitSteps = f.hitStopFirst;
  HIT_STOP.maxStepsPerSwing = f.hitStopMax;
  CAMERA_SHAKE.traumaPerHit = f.shakeTrauma;
  KNOCKBACK.speed = f.knockbackSpeed;
  KNOCKBACK.forwardBias = f.knockbackForward;
}

/** tuning.ts の初期値（読み込み時点）。武器の layerDefaults にない値はこれになる */
const baseFeel: Required<WeaponFeel> = {
  hitStopFirst: HIT_STOP.firstHitSteps,
  hitStopMax: HIT_STOP.maxStepsPerSwing,
  shakeTrauma: CAMERA_SHAKE.traumaPerHit,
  knockbackSpeed: KNOCKBACK.speed,
  knockbackForward: KNOCKBACK.forwardBias,
};

let current: WeaponDef = WEAPONS[WEAPON.defaultId] ?? sword;
const listeners: ((w: WeaponDef) => void)[] = [];

export function currentWeapon(): WeaponDef {
  return current;
}

/** 切替の通知（メッシュ作り直し・UI 更新用） */
export function onWeaponChange(fn: (w: WeaponDef) => void): void {
  listeners.push(fn);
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
 * chained = 敵の連撃（PBI-69c）: 連携のある武器は、プレイヤー側の ON/OFF に関係なく連携の段
 */
export function stepsHeldByOther(w: WeaponDef, chained = false): AttackStep[] {
  const chain = chained ? chainHeldByOther(w) : undefined;
  return chain?.steps ?? heldByOther(w, () => stepsOf(w));
}

/** プレイヤー以外が武器 w を持った時の連携（PBI-69c）。触られていても ENEMY_CHAIN.layerOn の層は ON として読む */
export function chainHeldByOther(w: WeaponDef): WeaponChain | undefined {
  return layers.withOverrides(ENEMY_CHAIN.layerOn, () => w.chain);
}

function heldByOther<R>(w: WeaponDef, read: () => R): R {
  const over: Partial<Record<LayerId, boolean>> = {};
  for (const id of Object.keys(w.layerOn ?? {}) as LayerId[]) if (!touchedLayers.has(id)) over[id] = w.layerOn![id];
  return layers.withOverrides(over, read);
}

/** 武器を切り替える。未知の id は無視して false。同じ武器なら何もしない（true） */
export function setWeapon(id: string): boolean {
  const w = WEAPONS[id];
  if (!w) return false;
  if (w === current) return true;
  const prev = current;
  current = w;
  writeFeel({ ...baseFeel, ...w.layerDefaults });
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
