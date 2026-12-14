// 小剣二刀（PBI-16a/16b）: 短い刃 2 本で回転斬り。1 入力で hitCount 拍の多段（左右の刃が交互に前を通る）。
// 16b: 層 'twinCombo' ON で連打が 3 段の剣舞につながる（入力猶予・先行入力。間が空くと 1 段目へ）。OFF = 16a と同じ 1 段。
// 16c: 剣舞の拍数（3/3/6）・締めの倍率・刃の長さ/幅/色相・軌跡の幅をスライダー+URL に。二刀に切り替えると twinCombo が ON（layerOn）。
// 値はすべて tuning.ts の TWIN / TWIN_MOVES / TWIN_COMBO を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。
import { TWIN, TWIN_COMBO as C, TWIN_MOVES as M, LUNGE } from '../tuning';
import { layers } from '../engine/layers';
import type { AttackStep, WeaponModel, WeaponMotion } from './types';
import type { WeaponDef } from './types';

const DEG = Math.PI / 180;

/** 拍の数（スライダーの端数を整数に丸め、最低 1） */
const beats = (n: number): number => Math.max(1, Math.round(n));

/** HSL（h: 度、s/l: 0..1）→ 0xRRGGBB */
function hslHex(h: number, s: number, l: number): number {
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return (f(0) << 16) | (f(8) << 8) | f(4);
}

/** 見た目は TWIN の値から作る。値が変わった時だけ新しい object にする（player はそれを見てメッシュを作り直す＝次の振りから効く） */
let modelKey = '';
let modelCache: WeaponModel | undefined;
function twinModel(): WeaponModel {
  const key = [TWIN.length, TWIN.width, TWIN.thickness, TWIN.hue, TWIN.saturation, TWIN.lightness, TWIN.emissive, TWIN.trailWidth].join();
  if (!modelCache || key !== modelKey) {
    const color = hslHex(TWIN.hue, TWIN.saturation, TWIN.lightness);
    modelKey = key;
    modelCache = {
      color, length: TWIN.length, width: TWIN.width, thickness: TWIN.thickness, handleOffset: TWIN.handleOffset, height: TWIN.height,
      twin: TWIN.twin, emissive: TWIN.emissive, trail: { width: TWIN.trailWidth, color },
    };
  }
  return modelCache;
}

/** n 拍・間隔 interval 秒の多段の振り */
function spin(n: number, interval: number, recovery = 0): WeaponMotion {
  return {
    duration: n * interval,
    arc: n * M.beatArcDeg * DEG,
    multiHit: { count: n, period: TWIN.twin.angleDeg * DEG },
    recovery,
  };
}

/** 剣舞の段 i（TWIN_COMBO.steps[i]） */
function comboStep(i: number): AttackStep {
  const s = C.steps[i];
  return {
    motion: spin(beats(s.beats), M.hitInterval * s.intervalScale, s.recovery),
    hitShape: { kind: 'arc', radius: M.radius * s.radiusScale },
    damage: M.damage,
  };
}

export const twinblades: WeaponDef = {
  id: 'twin',
  label: '二刀',
  get motion() {
    return spin(beats(M.hitCount), M.hitInterval);
  },
  get hitShape() {
    return { kind: 'arc' as const, radius: M.radius };
  },
  get damage() {
    return M.damage;
  },
  get model() {
    return twinModel();
  },
  layerDefaults: M.layerDefaults,
  layerOn: M.layerOn,
  lunge: LUNGE.twin,
  get chain() {
    if (!layers.isOn('twinCombo')) return undefined;
    return { steps: C.steps.map((_, i) => comboStep(i)), linkWindow: C.linkWindow, step: { layer: 'twinCombo' as const, ...C } };
  },
};
