// 層1 の個別切替（ヒットストップ・火花・斬撃の軌跡）。属する層は大スイッチと同じ id の swHit（PBI-73d2b1a）。
// 実効 ON = 層 swHit が ON かつ その部品が ON。
import { HIT_FEEDBACK_PARTS, type HitFeedbackPart } from '../tuning';
import { layers } from '../engine/layers';

const LAYER = 'swHit';
const parts = new Map<HitFeedbackPart, boolean>(
  (Object.keys(HIT_FEEDBACK_PARTS) as HitFeedbackPart[]).map((k) => [k, HIT_FEEDBACK_PARTS[k].defaultOn]),
);
type Listener = (part: HitFeedbackPart, on: boolean) => void;
const listeners: Listener[] = [];

export const hitFeedbackParts = {
  ids: (): HitFeedbackPart[] => [...parts.keys()],
  /** 部品自体の切替状態（層 swHit の状態は含まない） */
  partOn: (p: HitFeedbackPart): boolean => parts.get(p) ?? false,
  /** 実効 ON（層 swHit ON かつ 部品 ON） */
  isOn: (p: HitFeedbackPart): boolean => layers.isOn(LAYER) && (parts.get(p) ?? false),
  toggle(p: HitFeedbackPart): void {
    const on = !this.partOn(p);
    parts.set(p, on);
    listeners.forEach((l) => l(p, on));
  },
  /** 実効 OFF になった瞬間（部品 OFF、または層 swHit OFF）を通知する */
  onOff(p: HitFeedbackPart, fn: () => void): void {
    listeners.push((part, on) => { if (part === p && !on) fn(); });
    layers.subscribe((id, on) => { if (id === LAYER && !on) fn(); });
  },
};
