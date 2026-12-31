// 崖と体の当たり（PBI-75c1。層 swStage）: 低い側では面から体の半径だけ離し、高い側から出たら落とす。敵の回り道もここ。
// - 1 tick の移動（歩き・回避・踏み込み・突撃・押し）を全部済ませた後に 1 回だけ見る。前の tick の位置から、来た側を決める。
// - 前の tick に足元が縁より高く、この tick に面を越えたなら上から乗ったとみなす（PBI-75c1f）: 奥の地面は縁より低いことがあり、降り切った高さだけで見ると面の低い側へ出してしまう。
// - 足元が面の上の縁より低い間だけ壁。体の下は丸いので、縁から少し下がっただけなら少しだけ離す（jumpStep.ts と同じ式）= 落ち始めに横へ飛ばない。
import { JUMP, STAGE, type Cliff } from '../tuning';
import { alongOf, awayOf, cliffs, climbs, pointX, pointZ, stepOf, wallEnd } from './cliff';
import { stageHeight, stageOn } from './stage';

const C = STAGE.cliff;
interface Spot { x: number; z: number }
interface Feet extends Spot { y: number }

/** 位置の置き直し（1 tick に歩きや突撃では動けない距離）か: 面を通り抜けたとはみなさない */
const placed = (p: Spot, prev: Spot): boolean => Math.hypot(p.x - prev.x, p.z - prev.z) > C.maxMove;

/** 縁から deep だけ下がった、底の丸い体（半径 r）が面から離れる距離 (m) */
const gapOf = (deep: number, r: number): number => (deep >= r ? r : Math.sqrt(deep * (2 * r - deep)));

const edgeHeight = (c: Cliff, u: number): number => stageHeight(pointX(c, u, 0), pointZ(c, u, 0));

/** prev（面の低い側 pn > 0）から p（n <= 0）へ、縁の上を越えたか。縁の高さは面を横切った所で見る（両端の斜面で斜めに入る時のため） */
function wentOver(c: Cliff, p: Spot, n: number, prev: Feet, pn: number): boolean {
  const pu = alongOf(c, prev.x, prev.z);
  return prev.y >= edgeHeight(c, pu + ((alongOf(c, p.x, p.z) - pu) * pn) / (pn - n)) - JUMP.landEpsilon;
}

/** p が食い込んでいる崖と、面から離すべき距離・縁の高さ。なければ null */
function hitOf(p: Feet, prev: Feet, r: number): { c: Cliff; u: number; margin: number; top: number } | null {
  if (!stageOn()) return null;
  for (const c of cliffs()) {
    const n = awayOf(c, p.x, p.z);
    if (n >= r) continue;
    if (n <= 0) {
      const pn = awayOf(c, prev.x, prev.z);
      if (pn <= 0 || placed(p, prev) || wentOver(c, p, n, prev, pn)) continue;
    }
    const u = alongOf(c, p.x, p.z);
    const step = stepOf(c, u);
    if (step <= C.climb) continue;
    const top = edgeHeight(c, u);
    const below = top - p.y;
    if (below <= JUMP.landEpsilon) continue;
    const margin = gapOf(Math.min(below, step - C.climb), r);
    if (n < margin) return { c, u, margin, top };
  }
  return null;
}

/** 低い側に立つ体（足元 foot）の一部 p（半径 r の球。y は底）が、崖の面に slack より深く食い込んでいるか（PBI-82b。倒れる体） */
export function partInCliff(p: Feet, foot: Spot, r: number, slack: number): boolean {
  return stageOn() && cliffs().some((c) => {
    const u = alongOf(c, p.x, p.z);
    const step = stepOf(c, u);
    if (step <= C.climb || awayOf(c, foot.x, foot.z) <= 0) return false;
    const below = edgeHeight(c, u) - p.y;
    return below > JUMP.landEpsilon && awayOf(c, p.x, p.z) < gapOf(Math.min(below, step - C.climb), r) - slack;
  });
}

/** 面に食い込んだ p を低い側へ戻し、当たった崖を返す（なければ null）。prev = 前の tick の位置と足元の高さ、r = 体の半径 */
export function pushFromCliff(p: Feet, prev: Feet, r: number): Cliff | null {
  let last: Cliff | null = null;
  for (let i = 0; i < cliffs().length; i++) {
    const hit = hitOf(p, prev, r);
    if (!hit) break;
    last = hit.c;
    p.x = pointX(hit.c, hit.u, hit.margin);
    p.z = pointZ(hit.c, hit.u, hit.margin);
  }
  return last;
}

/**
 * 角の補正（JUMP_CORNER）: 縁まで reach 以内の下で面に触れていれば、縁の内側へ寄せて true（高さは呼ぶ側）。
 * 1 tick に reach より深く降りる時（急降下など）も、この tick に縁から reach 下までの高さを通り、reach だけ下がった所で面に触れていたなら同じに扱う（PBI-75c1f。縁の外へ離れていく時は除く）
 */
export function liftOnCliff(p: Feet, prev: Feet, r: number, reach: number, inset: number): boolean {
  const hit = hitOf(p, prev, r);
  if (!hit) return false;
  if (hit.top - p.y > reach) {
    const n = awayOf(hit.c, p.x, p.z);
    if (prev.y < edgeHeight(hit.c, alongOf(hit.c, prev.x, prev.z)) - reach || n >= gapOf(reach, r) || n > awayOf(hit.c, prev.x, prev.z)) return false;
  }
  p.x = pointX(hit.c, hit.u, -inset);
  p.z = pointZ(hit.c, hit.u, -inset);
  return true;
}

/** この tick に高い側から面の外へ出たか（歩いて降りられない段だけ） */
export function leftCliff(p: Spot, prev: Spot): boolean {
  return stageOn() && !placed(p, prev) && cliffs().some((c) => awayOf(c, prev.x, prev.z) <= 0 && awayOf(c, p.x, p.z) > 0 && stepOf(c, alongOf(c, p.x, p.z)) > C.climb);
}

const probe = { x: 0, y: 0, z: 0 };
/** 高さ p.y の足が下りる地面の高さ。面に食い込んでいれば（押し戻す前）低い側の地面 */
export function footing(p: Feet, prev: Feet, r: number): number {
  probe.x = p.x; probe.y = p.y; probe.z = p.z;
  pushFromCliff(probe, prev, r);
  return stageHeight(probe.x, probe.z);
}

/** a と b の間に、歩いて越えられない面があるか（向きは問わない） */
export function cliffBetween(a: Spot, b: Spot): boolean {
  return stageOn() && cliffs().some((c) => climbs(c, a.x, a.z, b.x, b.z, 0) || climbs(c, b.x, b.z, a.x, a.z, 0));
}

/** 半径 r の体が a から b へ歩く時、次に向かう点。登れない面があれば近い方の端、なければ null（b へまっすぐ） */
export function wayAround(a: Spot, b: Spot, r: number): Spot | null {
  if (!stageOn()) return null;
  let to = b;
  for (let i = 0; i < cliffs().length; i++) {
    const c = cliffs().find((k) => climbs(k, a.x, a.z, to.x, to.z, r));
    if (!c) break;
    const goal = to;
    const [p, q] = [1, -1].map((s) => { const u = s * (wallEnd(c) + r + C.aroundGap); return { x: pointX(c, u, 0), z: pointZ(c, u, 0) }; });
    const cost = (w: Spot): number => Math.hypot(w.x - a.x, w.z - a.z) + Math.hypot(goal.x - w.x, goal.z - w.z);
    to = cost(p) <= cost(q) ? p : q;
  }
  return to === b ? null : to;
}
