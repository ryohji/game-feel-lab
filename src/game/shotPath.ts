// 坂の飛び道具の弾道（PBI-75b2a。層 swStage、値は STAGE.shot）: 弾・矢・レーザーはまっすぐ飛び、地面の盛り上がりと岩（PBI-75c2b。rockShot.ts）に当たると止まる。描画・当たり・予兆・照準線が同じ線を読む。
// - 線は撃った所の地面 + height から始まる。通り道にいて地形に隠れていない一番近い敵の、足元 + height を通るように上下へ傾ける。
//   敵がいなければ、届く距離の先の地面 + height へ向ける。平らな所では傾き 0 = 層 OFF と同じ線。
// - 届く距離・速さ・当たる幅は水平で測る（層 OFF と同じ）。高さは、線が体の足元〜頭（+ 弾の太さ）を通る時だけ当たる。
// - 当たる幅は体より広いので、岩の陰に隠れた敵には、線がそばを通っても当てない（撃つ側から、体の一番近い点が見える時だけ）。
// - 層 OFF = 高さは床 + height のまま、地面にも敵の高さにも左右されない。
import { STAGE } from '../tuning';
import { bodyHeight, bodyOf, type Enemy } from './enemies';
import { rockStop } from './rockShot';
import { drawnHeight, stageHeight, stageOn } from './stage';
import { KIND } from './stageKind';

const S = STAGE.shot;

/** 撃つ物の形。forward = 体の中心から出る所まで、range = 出る所から届く距離、radius = 見た目の太さの半分、nose = 中心から先端まで（m） */
export interface ShotSpec {
  forward: number;
  range: number;
  height: number;
  radius: number;
  nose: number;
  /** 当たる幅: 敵の中心からこの水平距離以内を通ると触れる */
  touch: (e: Enemy) => number;
}

interface Point {
  readonly x: number;
  readonly z: number;
}

/** 体の中心 p から水平の向き (dx, dz) へ傾き slope の線の、出る所から d m 先の高さ */
export function shotHeight(p: Point, s: ShotSpec, slope: number, d: number): number {
  return stageOn() ? stageHeight(p.x, p.z) + s.height + slope * (s.forward + d) : s.height;
}

/** その線が、描いた地面と岩に触れずに進める水平距離（出る所から。最大 range） */
export function shotReach(p: Point, dx: number, dz: number, s: ShotSpec, slope: number): number {
  if (!stageOn()) return s.range;
  const y0 = stageHeight(p.x, p.z) + s.height - s.radius * S.girth;
  const clear = (d: number): boolean => {
    const t = s.forward + d + s.nose;
    return y0 + slope * t > drawnHeight(p.x + dx * t, p.z + dz * t);
  };
  if (!clear(0)) return 0;
  const range = rockReach(p, dx, dz, s, slope);
  for (let a = 0; a < range;) {
    let b = Math.min(range, a + S.step);
    if (clear(b)) { a = b; continue; }
    for (let i = 0; i < S.refine; i++) { const m = (a + b) / 2; if (clear(m)) a = m; else b = m; }
    return a;
  }
  return range;
}

/** その線が岩に触れずに進める水平距離（出る所から。最大 range。出る所が岩の中・向こうなら 0）。体の中心から見る */
function rockReach(p: Point, dx: number, dz: number, s: ShotSpec, slope: number): number {
  const tip = s.forward + s.nose;
  const end = tip + s.range;
  const y = stageHeight(p.x, p.z) + s.height - s.radius;
  const t = rockStop(p, { x: p.x + dx * end, z: p.z + dz * end }, y, y + slope * end, s.radius);
  return t === null ? s.range : Math.max(0, t * end - tip);
}

/** 線の、出る所から d m 先に一番近い敵 e の体の点が、撃つ側 p から見て岩の陰か */
function rockHides(p: Point, dx: number, dz: number, s: ShotSpec, slope: number, e: Enemy, d: number): boolean {
  const [x, z] = [p.x + dx * (s.forward + d), p.z + dz * (s.forward + d)];
  const [ex, ez] = [e.root.position.x - x, e.root.position.z - z];
  const k = Math.max(0, 1 - bodyOf(e).radius / Math.max(Math.hypot(ex, ez), Number.EPSILON));
  return rockStop(p, { x: x + ex * k, z: z + ez * k }, shotHeight(p, s, slope, -s.forward), shotHeight(p, s, slope, d), 0, S.rockSlack) !== null;
}

/** 傾き slope の線の、出る所から d m 先で敵の体（足元〜頭）の高さを通り、岩の陰でもないか。打ち上げ中の敵は地面から頭まで。層 OFF は高さも岩も見ない */
export function shotTouches(p: Point, dx: number, dz: number, s: ShotSpec, slope: number, e: Enemy, d: number): boolean {
  if (!stageOn()) return true;
  const r = e.root.position;
  const foot = stageHeight(r.x, r.z);
  const y = shotHeight(p, s, slope, d);
  return y >= foot - s.radius && y <= Math.max(foot, r.y) + bodyHeight(e) + s.radius && !rockHides(p, dx, dz, s, slope, e, d);
}

/** 敵を狙う線の傾きと、触れる所まで地面・岩に当たらないか */
interface Seen {
  slope: number;
  clear: boolean;
}

/** 向き (dx, dz) へ撃って敵 e（線に沿って along m 先、線から side m）の足元 + height を狙う傾きと、触れる所まで地面・岩に当たらないか */
function toward(p: Point, dx: number, dz: number, s: ShotSpec, e: Enemy, along: number, side: number): Seen {
  const r = e.root.position;
  const slope = (stageHeight(r.x, r.z) - stageHeight(p.x, p.z)) / Math.max(along, s.forward);
  const enter = along - Math.sqrt(Math.max(0, s.touch(e) ** 2 - side ** 2)) - s.forward;
  const reach = shotReach(p, dx, dz, s, slope);
  return { slope, clear: enter <= s.range && reach >= enter && !rockHides(p, dx, dz, s, slope, e, Math.max(0, Math.min(reach, along - s.forward))) };
}

/** p から敵 e へまっすぐ撃つと、地形にさえぎられずに届くか（狙う相手選び用）。層 OFF は true */
export function shotClearTo(p: Point, s: ShotSpec, e: Enemy): boolean {
  if (!stageOn()) return true;
  const ex = e.root.position.x - p.x;
  const ez = e.root.position.z - p.z;
  const d = Math.hypot(ex, ez);
  return d < s.forward || toward(p, ex / d, ez / d, s, e, d, 0).clear;
}

/**
 * 向き (dx, dz) へ撃つ線の傾き。通り道の敵（見えている方・近い方が先）→ lead（rad）以内にいる向きの近い敵（薙ぐビームの先読み）→ 届く距離の先の地面。層 OFF は 0
 */
export function shotSlope(p: Point, dx: number, dz: number, s: ShotSpec, enemies: readonly Enemy[], lead = 0): number {
  if (!stageOn()) return 0;
  let best: Seen | null = null;
  let bestKey = [Infinity, Infinity, Infinity];
  for (const e of enemies) {
    const ex = e.root.position.x - p.x;
    const ez = e.root.position.z - p.z;
    const along = ex * dx + ez * dz;
    const side = Math.abs(ex * dz - ez * dx);
    const d = Math.hypot(ex, ez);
    const on = side <= s.touch(e);
    const off = on ? 0 : Math.atan2(side, along);
    if (along <= 0 || off > lead || along > s.forward + s.range + s.touch(e)) continue;
    const seen = on ? toward(p, dx, dz, s, e, along, side) : toward(p, ex / d, ez / d, s, e, d, 0);
    const key = [seen.clear ? 0 : 1, off, d];
    const i = key.findIndex((k, n) => k !== bestKey[n]);
    if (i >= 0 && key[i] < bestKey[i]) { best = seen; bestKey = key; }
  }
  if (best) return best.slope;
  const end = s.forward + s.range;
  return (stageHeight(p.x + dx * end, p.z + dz * end) - stageHeight(p.x, p.z)) / end;
}

/** 飛んでいく弾 1 発の線。撃った時に決めて変えない（層を途中で ON にした時と、種類の切替（PBI-75d1a）の後は、その時に撃った所から決め直す = 切替で通り道が地面・岩にふさがれた弾は消える） */
export class ShotPath {
  private readonly from: Point;
  private line: { slope: number; reach: number } | null = null;
  private kind = KIND;

  constructor(p: Point, private readonly dx: number, private readonly dz: number, private readonly spec: ShotSpec, private readonly enemies: readonly Enemy[]) {
    this.from = { x: p.x, z: p.z };
    this.aim();
  }

  private aim(): { slope: number; reach: number } {
    if (!stageOn()) return { slope: 0, reach: this.spec.range };
    if (!this.line || this.kind !== KIND) {
      this.kind = KIND;
      const slope = shotSlope(this.from, this.dx, this.dz, this.spec, this.enemies);
      this.line = { slope, reach: shotReach(this.from, this.dx, this.dz, this.spec, slope) };
    }
    return this.line;
  }

  /** 進める水平距離（m。地面か岩に当たる所か range） */
  get reach(): number { return this.aim().reach; }
  /** 見た目の上向きの角度（rad） */
  get pitch(): number { return Math.atan(this.aim().slope); }
  /** 出る所から d m 進んだ時の高さ */
  height(d: number): number { return shotHeight(this.from, this.spec, this.aim().slope, d); }
  /** d m 進んだ所で敵 e の体に触れるか（高さと岩の陰） */
  touches(e: Enemy, d: number): boolean { return shotTouches(this.from, this.dx, this.dz, this.spec, this.aim().slope, e, d); }
}
