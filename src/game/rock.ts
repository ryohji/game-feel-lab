// 岩の形と、線・円との交差（PBI-75c2a。値は STAGE_KINDS の rocks と、木の幹 = woods。PBI-75e2a1）: 縦の円柱。高さは見ない。
// - ここは形だけで、層 swStage を見ない（体の当たりと回り道は rockWalk.ts、見た目は rockMesh.ts）。弾・矢・レーザーの遮り（PBI-75c2b。岩の高さも見る）は rockShot.ts。
import type { Rock, Tree } from '../tuning';
import { KIND } from './stageKind';

/** 今の種類の岩（切替で変わり、検査が空にすることもあるので毎回読む） */
export const rocks = (): Rock[] => KIND.rocks;
export const trees = (): Tree[] => KIND.woods?.trees ?? [];
/** さえぎる円柱の全部（岩 + 木の幹。PBI-75e2a1）。当たりはすべてこれを見る */
export const solids = (): Rock[] => (KIND.woods ? [...KIND.rocks, ...KIND.woods.trees] : KIND.rocks);

interface Spot { x: number; z: number }

/** 半径 reach の円（中心 c）に、a から b への線が最初に入る所（0〜1 の割合）。a が中なら 0、当たらなければ null */
export function circleHit(c: Spot, reach: number, a: Spot, b: Spot): number | null {
  const [fx, fz] = [a.x - c.x, a.z - c.z];
  const out = fx * fx + fz * fz - reach * reach;
  if (out < 0) return 0;
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const len = dx * dx + dz * dz;
  const toward = fx * dx + fz * dz;
  const disc = toward * toward - len * out;
  if (toward >= 0 || disc <= 0) return null;
  const t = (-toward - Math.sqrt(disc)) / len;
  return t <= 1 ? t : null;
}

/** 太さ（半径）r の物が a から b へまっすぐ動く時、最初に当たる岩・幹と所（0〜1 の割合）。なければ null */
export function rockHit(a: Spot, b: Spot, r: number): { rock: Rock; t: number } | null {
  let best: { rock: Rock; t: number } | null = null;
  for (const rock of solids()) {
    const t = circleHit(rock, rock.radius + r, a, b);
    if (t !== null && (!best || t < best.t)) best = { rock, t };
  }
  return best;
}
