// 岩・木の幹（PBI-75e2a1。以下まとめて岩と書く）と体の当たり・敵の回り道（PBI-75c2a。層 swStage、値は STAGE.rock）。
// - 崖と同じく、1 tick の移動を全部済ませた後に 1 回だけ見る。前の tick の位置から細かく分けて進め、そのつど岩の外へ出す = 速い突撃もすり抜けず、斜めに当たれば岩に沿って滑る。
// - 高さは見ない: 跳んでも越えられず、上に着地することもない。
import { STAGE, type Rock } from '../tuning';
import { circleHit, rockHit, solids } from './rock';
import { stageOn } from './stage';

const S = STAGE.rock;
interface Spot { x: number; z: number }

const inside = (p: Spot, r: number): Rock | undefined => solids().find((k) => Math.hypot(p.x - k.x, p.z - k.z) < k.radius + r);

/** 岩に重なる p を、中心から外へ出す。出した岩を返す */
function eject(p: Spot, r: number): Rock | null {
  let last: Rock | null = null;
  for (let i = 0; i < solids().length; i++) {
    const k = inside(p, r);
    if (!k) break;
    last = k;
    const [dx, dz] = [p.x - k.x, p.z - k.z];
    const d = Math.hypot(dx, dz);
    p.x = k.x + (d > 0 ? dx / d : 1) * (k.radius + r);
    p.z = k.z + (d > 0 ? dz / d : 0) * (k.radius + r);
  }
  return last;
}

/** 足元 foot の体から to まで伸びた部分（半径 r）が、岩に slack より深く食い込んでいるか（PBI-82b。倒れる体） */
export const partInRock = (foot: Spot, to: Spot, r: number, slack: number): boolean => stageOn() && rockHit(foot, to, r - slack) !== null;

/**
 * prev から p への移動を岩で止め（沿って滑らせ）、当たった岩を返す（なければ null で p はそのまま）。位置の置き直し（STAGE.cliff.maxMove より遠い）と岩の中からの移動は、p から外へ出すだけ。
 * dragged = 突撃が運んだ移動（PBI-75c2f）: 刃の前へ寄せる 1 tick は maxMove より遠いことがあるので、距離によらず線で止める。岩に沿って回り込むのは、前の位置からの線が岩に入らない所まで（続きは次の tick）。
 * 運び以外も、線が chord より深く入る所まで回り込んだら止める（PBI-75e2a1。細い幹を最大の速さの押しで回り込む時。岩では届かない深さ） */
export function pushFromRocks(p: Spot, prev: Spot, r: number, dragged = false): Rock | null {
  if (!stageOn()) return null;
  const dist = Math.hypot(p.x - prev.x, p.z - prev.z);
  if (dist === 0 || (!dragged && dist > STAGE.cliff.maxMove) || inside(prev, r - S.touch)) return eject(p, r);
  if (!rockHit(prev, p, r)) return eject(p, r);
  const n = Math.ceil(dist / S.step);
  const [dx, dz] = [(p.x - prev.x) / n, (p.z - prev.z) / n];
  let last: Rock | null = null;
  p.x = prev.x;
  p.z = prev.z;
  for (let i = 0; i < n; i++) {
    const [x, z] = [p.x, p.z];
    p.x += dx;
    p.z += dz;
    last = eject(p, r) ?? last;
    if (last && rockHit(prev, p, r - (dragged ? S.touch : S.chord))) { p.x = x; p.z = z; break; }
  }
  return last;
}

/** 半径 r の体が a から b へ歩く時、手前の岩を近い側から回るために次に向かう点。さえぎる岩がなければ null（b へまっすぐ） */
export function wayAroundRock(a: Spot, b: Spot, r: number): Spot | null {
  if (!stageOn()) return null;
  let near: Rock | null = null;
  let first = Infinity;
  for (const k of solids()) {
    // b が岩のそばなら、b までの距離で見る（岩に触れて立つ的へは、直接見える所まで回ればよい）
    const t = circleHit(k, Math.min(k.radius + r, Math.hypot(b.x - k.x, b.z - k.z)) - S.touch, a, b);
    if (t !== null && t < first) { near = k; first = t; }
  }
  if (!near) return null;
  const reach = near.radius + r + S.aroundGap;
  const [ax, az] = [a.x - near.x, a.z - near.z];
  const [bx, bz] = [b.x - near.x, b.z - near.z];
  const side = ax * bz - az * bx >= 0 ? 1 : -1;
  // 円に接する線の先（円の中にいる時は minTurn だけ先の円の上）
  const turn = Math.max(S.minTurn, Math.acos(Math.min(1, reach / Math.hypot(ax, az))));
  const at = Math.atan2(az, ax) + side * turn;
  return { x: near.x + Math.cos(at) * reach, z: near.z + Math.sin(at) * reach };
}
