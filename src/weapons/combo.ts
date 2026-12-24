// 連続入力コンボの共通部品（PBI-40a）: 段の列・連携の猶予・先行入力・キャンセル猶予を 1 つの WeaponChain にまとめる。
// 二刀の剣舞（層 twinCombo）と剣・大剣の連続コンボ（層 comboChain）が使う。段の進め方そのものは combat.ts（chain）が共通で持つ。
// 層が OFF なら undefined（= 武器の motion/hitShape/damage の 1 段だけ。以前の挙動）。
import { layers } from '../engine/layers';
import type { LayerId } from '../tuning';
import type { AttackStep, WeaponChain, WeaponHitShape } from './types';

const DEG = Math.PI / 180;

/** 猶予・先行入力の値（TWIN_COMBO / COMBO_CHAIN が満たす） */
export interface ComboTiming {
  linkWindow: number;
  inputBuffer: number;
  cancelWindow: number;
  backstepDistance: number;
  backstepDuration: number;
}

/** 先行入力がある時、残り left 秒の硬直を切り上げて次の段へ進んでよいか（プレイヤー combat.ts と敵の連撃 enemyWeapon.ts が共用） */
export function cutsRecovery(feel: { cancelWindow: number } | null | undefined, left: number): boolean {
  return !!feel && left <= feel.cancelWindow;
}

/** 層 layer が ON なら steps() の段で連携を作る（毎回読むのでスライダー/URL の値が次の段から効く） */
export function comboChain(layer: LayerId, timing: ComboTiming, steps: () => AttackStep[]): WeaponChain | undefined {
  if (!layers.isOn(layer)) return undefined;
  const { linkWindow, inputBuffer, cancelWindow, backstepDistance, backstepDuration } = timing;
  return { steps: steps(), linkWindow, step: { layer, inputBuffer, cancelWindow, backstepDistance, backstepDuration } };
}

/** 剣・大剣の段の値（COMBO_CHAIN.sword / greatsword の要素） */
export interface SlashStepDef {
  arcDeg: number;
  startOffsetDeg: number;
  duration: number;
  recovery: number;
  radiusScale: number;
  damageScale: number;
  windup: number;
  windupBackDeg: number;
  easeIn: number;
}

/** 扇の振り 1 段（半径・ダメージは武器の値に倍率を掛ける）。windup 0 なら予備動作なし */
export function slashStep(s: SlashStepDef, radius: number, damage: number): AttackStep {
  const hitShape: WeaponHitShape = { kind: 'arc', radius: radius * s.radiusScale };
  const motion = {
    duration: s.duration,
    arc: s.arcDeg * DEG,
    startOffset: s.startOffsetDeg * DEG,
    recovery: s.recovery,
    ...(s.windup > 0 ? { windup: s.windup, windupBack: s.windupBackDeg * DEG } : {}),
    ...(s.easeIn !== 1 ? { easeIn: s.easeIn } : {}),
  };
  return { motion, hitShape, damage: damage * s.damageScale };
}
