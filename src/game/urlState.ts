// 設定（層・部品・敵 AI・武器の切替）をクエリ文字列に書き出す／URL から復元する。
// 既定値と違う項目だけを書き出す（例: ?swHit=1&enemyAI=1&weapon=spear）。
// 未知のキーや不正な値は黙って無視する。以前の URL に付いていた調整値（knockbackSpeed=12 など）も未知のキーとして無視する（PBI-73c3c）。
import { LAYERS, LAYER_DEFAULT as D, URL_SHARE as U, type LayerId } from '../tuning';
import { layerKeys, switches, switchPlan } from '../engine/bigSwitch';
import { baseOff, layers } from '../engine/layers';
import { currentWeapon, markLayerTouched, weaponLayerDefault } from '../weapons';

/** 切替ボタンの状態（URL 用の値と、1 段進める操作） */
export interface ShareableOption {
  id: string;
  value: () => string;
  onClick: () => void;
  open?: (value: string) => boolean;
}

export interface Defaults {
  layers: Map<LayerId, boolean>;
  options: Map<string, string>;
}

export function captureDefaults(options: ShareableOption[]): Defaults {
  return {
    layers: new Map(LAYERS.map((l) => [l.id, layers.isOn(l.id)])),
    options: new Map(options.map((o) => [o.id, o.value()])),
  };
}

/** 現在の設定のうち既定値と違うものをクエリ文字列（先頭 ? なし）にする */
export function encodeState(options: ShareableOption[], defaults: Defaults): string {
  const q = new URLSearchParams();
  // 武器が層の既定を持つ時（ハンマーの swWeapon。PBI-16c）はその既定と比べる（URL の武器で既定が復元されるので）
  const changed = (id: LayerId): boolean => layers.isOn(id)
    !== (currentWeapon().layerOn?.[id] !== undefined ? weaponLayerDefault(currentWeapon(), id) : defaults.layers.get(id));
  // PBI-73b1: 大スイッチ 1 つで表せる変化はその id で書く（以前の既定 base=off では層ごとのまま）
  const written = new Set<LayerId>();
  if (!baseOff) for (const s of switches) {
    if (!s.layers.some(changed)) continue;
    const on = s.layers.some(layers.isOn);
    if (on && !s.layers.every((id) => layers.isOn(id) === s.on.includes(id))) continue;
    q.set(s.id, on ? U.on : U.off);
    s.layers.forEach((id) => written.add(id));
  }
  for (const id of layerKeys(layers.isOn, changed)) if (!written.has(id)) q.set(id, layers.isOn(id) ? U.on : U.off);
  for (const o of options) {
    const v = o.value();
    if (v !== defaults.options.get(o.id)) q.set(o.id, v);
  }
  return q.toString();
}

/** クエリ文字列の設定を反映する。反映した項目数を返す */
export function applyState(search: string, options: ShareableOption[]): number {
  let q: URLSearchParams;
  try { q = new URLSearchParams(search); } catch { return 0; }
  let applied = 0;
  // 大スイッチを先に反映し、層ごとの指定はその上に重ねる（PBI-73b1）
  for (const s of switches) {
    const raw = q.get(s.id);
    if (raw !== U.on && raw !== U.off) continue;
    for (const [id, on] of switchPlan(s, raw === U.on)) { layers.set(id, on); markLayerTouched(id); }
    applied++;
  }
  for (const l of LAYERS) {
    if (switches.some((s) => s.id === l.id)) continue; // 大スイッチと同じ id の層は上で反映済み
    const raw = q.get(l.id);
    if (raw === U.on || raw === U.off) { layers.set(l.id, raw === U.on); markLayerTouched(l.id); applied++; }
  }
  for (const o of options) {
    const want = q.get(o.id);
    if (want === null) continue;
    if (o.open?.(want)) { applied++; continue; }
    const start = o.value();
    // 目的の値まで押す。1 周して戻ったら（未知の値）そこで止める＝元の値のまま
    for (let i = 0; i < U.maxOptionCycles && o.value() !== want; i++) {
      o.onClick();
      if (o.value() === start) break;
    }
    if (o.value() === want && want !== start) applied++;
  }
  return applied;
}

/** 現在の設定を表す URL（クエリなし = 既定値） */
export function shareUrl(query: string): string {
  const { origin, pathname, hash } = window.location;
  // file:// の origin は 'null' になるので href から組み立てる
  const base = origin === 'null' ? window.location.href.split(/[?#]/)[0] : origin + pathname;
  // base=off で開いたページの URL は、同じ既定で開き直せるように base=off も載せる（PBI-73a）
  const q = new URLSearchParams(query);
  if (baseOff) q.set(D.urlKey, D.baseOff);
  const full = baseOff ? q.toString() : query;
  return base + (full ? `?${full}` : '') + hash;
}
