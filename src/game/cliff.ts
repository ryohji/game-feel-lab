// 崖の形（PBI-75c1。値は STAGE_KINDS の cliffs と STAGE.cliff）: まっすぐな面 1 枚。面の高い側だけ地面が高くなり、奥へ depth m かけて元の起伏へ戻る。
// - 面の高さは中央 height、両端 taper m で 0 へ下がる = 端を回れば歩いて登れる（跳べない敵の通り道）。面の角はない。
// - 位置は面に沿う u と、面から低い側への距離 n で表す（n <= 0 = 高い側）。ここは形だけ: 起伏は知らない（体の当たりは cliffWalk.ts、見た目は cliffMesh.ts）。
import { STAGE, type Cliff } from '../tuning';
import { KIND } from './stageKind';

/** 今の種類の崖（切替で変わり、検査が空にすることもあるので毎回読む） */
export const cliffs = (): Cliff[] => KIND.cliffs;

export const alongOf = (c: Cliff, x: number, z: number): number => (z - c.z) * c.nx - (x - c.x) * c.nz;
export const awayOf = (c: Cliff, x: number, z: number): number => (x - c.x) * c.nx + (z - c.z) * c.nz;
export const pointX = (c: Cliff, u: number, n: number): number => c.x - u * c.nz + n * c.nx;
export const pointZ = (c: Cliff, u: number, n: number): number => c.z + u * c.nx + n * c.nz;

/** 面の u の所の段の高さ (m) */
export function stepOf(c: Cliff, u: number): number {
  return c.height * Math.min(1, Math.max(0, (c.half + c.taper - Math.abs(u)) / c.taper));
}

/** 歩いて越えられない面の、中央から端までの長さ (m) */
export const wallEnd = (c: Cliff): number => c.half + c.taper * Math.max(0, 1 - STAGE.cliff.climb / c.height);

/** (x, z) で崖が地面を持ち上げる高さ (m)。(x0, z0) を渡すと、その点と同じ側の面を延ばした高さ（面をまたいで傾きを測らないため） */
export function cliffRise(x: number, z: number, x0 = x, z0 = z): number {
  let h = 0;
  for (const c of cliffs()) {
    if (awayOf(c, x0, z0) > 0) continue;
    h += stepOf(c, alongOf(c, x, z)) * Math.max(0, 1 + Math.min(0, awayOf(c, x, z)) / c.depth);
  }
  return h;
}

/** a から b へまっすぐ行くと、歩いて登れない面に低い側から当たるか（体の半径 r。逆向きは降りられるので false） */
export function climbs(c: Cliff, ax: number, az: number, bx: number, bz: number, r: number): boolean {
  const an = awayOf(c, ax, az);
  const bn = awayOf(c, bx, bz);
  if (an <= 0 || bn > 0) return false;
  const ua = alongOf(c, ax, az);
  return Math.abs(ua + ((alongOf(c, bx, bz) - ua) * an) / (an - bn)) < wallEnd(c) + r;
}
