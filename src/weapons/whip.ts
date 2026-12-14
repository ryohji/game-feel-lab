// 鞭（PBI-17a1）: しなって遅れて届く広い払い（hitShape 'whip'。先端ほど遅れて当たる）。1 入力 1 払い・連携なし。
// 値はすべて tuning.ts の WHIP / WHIP_SWING を参照する（毎回読むのでスライダー/URL の値が次の振りから効く）。見た目は層 whipVisual（PBI-17a2、game/whipFx.ts）。OFF なら S028 の仮の見た目。
// PBI-17b1: 層 holdMoves ON（鞭では既定 ON）なら短押し=払い・長押し=拘束（向きへ打ち出す線で一番近い 1 体を絡め取り引き寄せる。WHIP_BIND）。OFF = S028 の払いだけ。
import { HOLD_MOVES, WHIP, WHIP_BIND as B, WHIP_SWING as W } from '../tuning';
import type { AttackStep, WeaponDef, WeaponMotion } from './types';

const DEG = Math.PI / 180;

function motion(): WeaponMotion {
  const arc = W.arcDeg * DEG;
  return { duration: W.duration, arc, startOffset: -arc / 2, recovery: W.recovery, easeIn: W.easeIn };
}

function hitShape() {
  return { kind: 'whip' as const, radius: W.radius, inner: W.inner, lag: W.lag };
}

/** 払い（短押し。S028 の 1 段と同じ） */
function sweep(): AttackStep {
  return { motion: motion(), hitShape: hitShape(), damage: W.damage };
}

/** 拘束（長押し）: 向きへまっすぐ打ち出し、一番近い 1 体を引き寄せる */
function bind(): AttackStep {
  return {
    motion: { duration: B.duration, arc: 0, thrust: B.thrust, recovery: B.recovery },
    hitShape: { kind: 'line', length: B.length, width: B.width, extendRatio: B.extendRatio },
    damage: B.damage,
    bind: { distance: B.pullDistance, duration: B.pullDuration, stop: B.stopDistance },
  };
}

export const whip: WeaponDef = {
  id: 'whip',
  label: '鞭',
  get motion() {
    return motion();
  },
  get hitShape() {
    return hitShape();
  },
  get damage() {
    return W.damage;
  },
  get holdMoves() {
    return { tap: sweep(), hold: bind(), threshold: HOLD_MOVES.threshold };
  },
  model: WHIP,
  layerDefaults: W.layerDefaults,
  layerOn: W.layerOn,
};
