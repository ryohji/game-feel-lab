// 岩と木の幹（PBI-75e2a1。葉は当たらない）が飛び道具をさえぎる所（PBI-75c2b。層 swStage は呼ぶ側の shotPath.ts が見る）。
// - 体の当たり（rockWalk.ts）と違い、岩の高さを見る: 線が岩の上端より上なら越える。越えている途中で上端まで下がれば、そこで止まる。
// - 岩の上端 = 見た目と同じ「岩の中心の地面 + height」。当たりは縦の円柱（見た目は上がすぼまる）。
import type { Rock } from '../tuning';
import { circleHit, solids } from './rock';
import { stageHeight } from './stage';

interface Spot { x: number; z: number }

/** 線から中心までの横のずれを r だけ縮めた円の中心。太さ（半径）r の、先の平らな物が円に当たる所 = 太さのない線がこの円に入る所 */
function nearer(k: Rock, a: Spot, b: Spot, r: number): Spot {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const len = Math.hypot(dx, dz);
  if (len === 0 || r === 0) return k;
  const side = ((k.x - a.x) * dz - (k.z - a.z) * dx) / len;
  const by = Math.sign(side) * Math.min(r, Math.abs(side)) / len;
  return { x: k.x - dz * by, z: k.z + dx * by };
}

/** 太さ（半径）r の物の下端が、a（高さ ya）から b（高さ yb）へまっすぐ動く時、最初に岩に当たる所（0〜1 の割合）。当たらなければ null。slack = 岩の半径を小さく見る量 (m) */
export function rockStop(a: Spot, b: Spot, ya: number, yb: number, r: number, slack = 0): number | null {
  let best: number | null = null;
  for (const k of solids()) {
    const c = nearer(k, a, b, r);
    const enter = circleHit(c, k.radius - slack, a, b);
    if (enter === null || (best !== null && enter >= best)) continue;
    const leave = 1 - (circleHit(c, k.radius - slack, b, a) ?? 0);
    const top = stageHeight(k.x, k.z) + k.height;
    let t = enter;
    if (ya + (yb - ya) * enter >= top) {
      if (ya + (yb - ya) * leave >= top) continue;
      t = (top - ya) / (yb - ya);
    }
    if (best === null || t < best) best = t;
  }
  return best;
}
