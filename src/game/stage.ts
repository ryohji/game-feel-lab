// 地形（PBI-75a1。層 swStage、値は STAGE、種類ごとのデータは stageKind.ts の KIND）: 地面の高さの口 stageHeight(x, z) 1 つと、同じ高さから作る地形のメッシュ。
// - 高さ = sin の波の和（どこも 0 以上）× 平らな場所の割合（flats。初期位置と段差の足元だけ。PBI-75b1b で縮めた）。
// - OFF = 平らな床と格子（高さは常に 0）。OFF で開いた時はメッシュを作らない（three.js の生成は Math.random を使い、以後の乱数の列がずれるため）。
import * as THREE from 'three';
import { STAGE, STAGE_KINDS, type StageKind } from '../tuning';
import { layers } from '../engine/layers';
import { awayOf, cliffRise, cliffs } from './cliff';
import { makeCliff } from './cliffMesh';
import { rocks, trees } from './rock';
import { makeMud } from './mudMesh';
import { makeSlow } from './paceMesh';
import { riverRise } from './river';
import { makeRiver } from './riverMesh';
import { makeRock } from './rockMesh';
import { KIND, watchStage } from './stageKind';
import { makeTree } from './treeMesh';

const LAYER = 'swStage';

export const stageOn = (): boolean => layers.isOn(LAYER);

/** 平らな場所と川（PBI-75e1a1）なら 0、どの場所からも縁 fade より外なら 1。掛け合わせる（小さい方を取ると、縁の重なる所に折れ目ができて面と式がずれる） */
function hilliness(x: number, z: number): number {
  let k = 1;
  for (const f of KIND.flats) k *= THREE.MathUtils.smoothstep(Math.hypot(x - f.x, z - f.z), f.radius, f.radius + f.fade);
  const river = KIND.slow?.river;
  return river ? k * riverRise(river, x, z) : k;
}

/** (x, z) の地面の高さ (m)。0 以上。層 OFF は 0。崖（PBI-75c1）の面の上はちょうど高い側。段差（jumpStep.ts）は含まない: プレイヤーの足元は Jump.groundBelow */
export function stageHeight(x: number, z: number): number {
  return stageOn() ? waveHeight(x, z) + cliffRise(x, z) : 0;
}

/** 見た目用: (x, z) の高さを、(x0, z0) と同じ側の面を延ばして測る（PBI-75c1。崖の面をまたいで傾き・埋まりを測らない）。層 OFF は 0 */
export function sideHeight(x: number, z: number, x0: number, z0: number): number {
  return stageOn() ? waveHeight(x, z) + cliffRise(x, z, x0, z0) : 0;
}

/** 起伏だけの高さ（崖を除く） */
function waveHeight(x: number, z: number): number {
  const k = hilliness(x, z);
  if (k === 0) return 0;
  let h = 0;
  for (const w of KIND.waves) h += w.height * (1 + Math.sin(x * w.kx + z * w.kz + w.phase)) / 2;
  return h * k;
}

/**
 * 近接が届く高低差か（PBI-75b2b）。振る側 a と的 b の足元の地面の差が STAGE.melee.maxRise 以内。層 OFF は常に true。
 * 見るのは地面だけ: ジャンプ中・打ち上げ中・段差の上の高さは、層 OFF と同じく当たりに関わらない
 */
export function meleeLevel(a: { x: number; z: number }, b: { x: number; z: number }): boolean {
  return Math.abs(stageHeight(a.x, a.z) - stageHeight(b.x, b.z)) <= STAGE.melee.maxRise;
}

/** 種類ごとの、起伏の高さの上限と、崖も入れた上限 */
const TOPS = new Map<StageKind, { top: number; peak: number }>(Object.values<StageKind>(STAGE_KINDS).map((k) => {
  const top = k.waves.reduce((s, w) => s + w.height, 0);
  return [k, { top, peak: top + Math.max(0, ...k.cliffs.map((c) => c.height)) }];
}));

/**
 * 視線 ray（向きは長さ 1）が最初に当たる起伏の面を out に入れて返す（PBI-75a2）。
 * 層 OFF と、上限までに面に当たらない視線は null（呼ぶ側が y = 0 の面で決める）
 */
export function stageRayHit(ray: THREE.Ray, out: THREE.Vector3): THREE.Vector3 | null {
  if (!stageOn()) return null;
  const R = STAGE.ray;
  const { origin: o, direction: d } = ray;
  const above = (t: number): boolean => o.y + d.y * t > stageHeight(o.x + d.x * t, o.z + d.z * t);
  // 一番高い丘より上は飛ばす
  const { peak } = TOPS.get(KIND)!;
  let a = o.y > peak ? (d.y < 0 ? (peak - o.y) / d.y : Infinity) : 0;
  const end = a + R.reach;
  if (!Number.isFinite(a) || !above(a)) return null;
  while (a < end) {
    let b = a + R.step;
    if (above(b)) { a = b; continue; }
    for (let i = 0; i < R.refine; i++) { const m = (a + b) / 2; if (above(m)) a = m; else b = m; }
    return ray.at(b, out);
  }
  return null;
}

const UP = new THREE.Vector3(0, 1, 0);
const normal = new THREE.Vector3();
const tilt = new THREE.Quaternion();

/** 地面に置いた影の円 o を (x, z) の斜面に寝かせ、少し持ち上げる（PBI-75a2。位置を決めた後に呼ぶ）。flat = 平らな床での向き。層 OFF と sloped = false（段差の天面）は flat のまま */
export function layOnStage(o: THREE.Object3D, flat: THREE.Quaternion, x: number, z: number, sloped = true): void {
  o.quaternion.copy(flat);
  if (!sloped || !stageOn()) return;
  const { probe: e, lift } = STAGE.shadow;
  o.position.y += lift;
  normal.set(sideHeight(x - e, z, x, z) - sideHeight(x + e, z, x, z), 2 * e, sideHeight(x, z - e, x, z) - sideHeight(x, z + e, x, z)).normalize();
  o.quaternion.premultiply(tilt.setFromUnitVectors(UP, normal));
}

/** 今描いている地形の格子点の高さ（奥の左から横へ順に。崖を除く） */
let drawn: Float32Array | null = null;

/** (x, z) の、描いている地形の面の高さ（三角形の上。式の stageHeight とは数 cm ずれる）。面に貼る見た目用（PBI-75b1a）。層 OFF は 0、メッシュの外は stageHeight。(x0, z0) = sideHeight と同じ */
export function drawnHeight(x: number, z: number, x0 = x, z0 = z): number {
  const { size, divisions: n } = STAGE.mesh;
  const u = (x / size + 0.5) * n;
  const w = (z / size + 0.5) * n;
  if (!drawn || !stageOn() || !(u >= 0 && w >= 0 && u < n && w < n)) return sideHeight(x, z, x0, z0);
  const [ix, iz] = [Math.floor(u), Math.floor(w)];
  const [fu, fw] = [u - ix, w - iz];
  const i = iz * (n + 1) + ix;
  const j = i + n + 1;
  // 1 マス = 三角形 (奥左, 手前左, 奥右) と (手前左, 手前右, 奥右)（PlaneGeometry の分け方）
  const rise = cliffRise(x, z, x0, z0); // 崖は 1 マスの中でほぼ平らなので、式のまま足す（メッシュとの差 1cm 未満）
  return rise + (fu + fw <= 1 ? drawn[i] * (1 - fu - fw) + drawn[j] * fw + drawn[i + 1] * fu : drawn[j + 1] * (fu + fw - 1) + drawn[j] * (1 - fu) + drawn[i + 1] * (1 - fw));
}

/**
 * 物 o（中心から底まで half）を (x, z) の描いた面に、斜面に合わせて傾けて立たせる（PBI-75b1b。樽・木箱）。o の向きは平らな床での向きにしてから呼ぶ。
 * 層 OFF は傾けず高さ half
 */
export function standOnStage(o: THREE.Object3D, x: number, z: number, half: number): void {
  if (!stageOn()) { o.position.set(x, half, z); return; }
  const e = STAGE.prop.probe;
  normal.set(drawnHeight(x - e, z, x, z) - drawnHeight(x + e, z, x, z), 2 * e, drawnHeight(x, z - e, x, z) - drawnHeight(x, z + e, x, z)).normalize();
  o.position.set(x, drawnHeight(x, z) + half / normal.y, z);
  o.quaternion.premultiply(tilt.setFromUnitVectors(UP, normal));
}

/** (x0, z0) から (x, y, z) へ動いた粒が、低い側から崖の面に当たったか（PBI-75c1。当たった粒を縁の上へ持ち上げないため）。層 OFF は false */
export function hitsFace(x0: number, z0: number, x: number, y: number, z: number): boolean {
  return stageOn() && cliffs().some((c) => awayOf(c, x0, z0) > 0 && awayOf(c, x, z) <= 0) && y < drawnHeight(x, z);
}

/** 細長い破片 o（長さの向き dir、長さ length・太さ thickness）の両端と中心が面に埋まる分だけ持ち上げる（PBI-75b1b。火花。崖では中心と同じ側の面を見る）。層 OFF は何もしない */
export function liftFromStage(o: THREE.Object3D, dir: THREE.Vector3, length: number, thickness: number): void {
  if (!stageOn()) return;
  const p = o.position;
  let up = 0;
  for (const k of [-length / 2, 0, length / 2]) up = Math.max(up, drawnHeight(p.x + dir.x * k, p.z + dir.z * k, p.x, p.z) + thickness / 2 - p.y - dir.y * k);
  p.y += up;
}

/** 地形のメッシュ: 三角形ごとに平らな面と 1 色（ローポリ）。色は高さと、三角形の番号のむらで決める（乱数を使わない） */
function makeTerrain(): { mesh: THREE.Mesh; drawn: Float32Array } {
  const M = STAGE.mesh;
  const grid = new THREE.PlaneGeometry(M.size, M.size, M.divisions, M.divisions);
  grid.rotateX(-Math.PI / 2);
  const at = grid.getAttribute('position');
  for (let i = 0; i < at.count; i++) at.setY(i, waveHeight(at.getX(i), at.getZ(i)));
  const heights = Float32Array.from({ length: at.count }, (_, i) => at.getY(i));
  const geo = grid.toNonIndexed();
  const pos = geo.getAttribute('position');
  // 崖: 三角形ごとに、その中心と同じ側の高さを足す（面の所で上下に分かれる。間は makeCliff の縦の面がふさぐ）
  for (let i = 0; cliffs().length && i < pos.count; i += 3) {
    const mid = (get: (k: number) => number): number => (get(i) + get(i + 1) + get(i + 2)) / 3;
    const [cx, cz] = [mid((k) => pos.getX(k)), mid((k) => pos.getZ(k))];
    for (let k = i; k < i + 3; k++) pos.setY(k, pos.getY(k) + cliffRise(pos.getX(k), pos.getZ(k), cx, cz));
  }
  const { top } = TOPS.get(KIND)!;
  const low = new THREE.Color(KIND.lowColor);
  const high = new THREE.Color(KIND.highColor);
  const c = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const h = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    c.copy(low).lerp(high, Math.min(1, h / top)).multiplyScalar(1 + Math.sin(i * M.patchStep) * KIND.patch);
    for (let k = i; k < i + 3; k++) c.toArray(colors, k * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals(); // 頂点を共有しないので、面ごとの向きになる
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: M.roughness }));
  mesh.name = 'terrain';
  mesh.add(makeLines(at));
  for (const c of cliffs()) {
    const high = (x: number, z: number): number => waveHeight(x, z) + cliffRise(x, z, c.x - c.nx, c.z - c.nz);
    mesh.add(makeCliff(c, KIND, M.size / M.divisions, waveHeight, high));
  }
  for (const r of rocks()) mesh.add(makeRock(r, KIND.rockColor, stageHeight));
  if (KIND.woods) for (const [i, t] of trees().entries()) mesh.add(makeTree(t, i, KIND.woods, stageHeight));
  if (KIND.slow?.spots.length) mesh.add((KIND.slow.mud ? makeMud : makeSlow)(KIND.slow, stageHeight));
  if (KIND.slow?.river) mesh.add(makeRiver(KIND.slow, KIND.slow.river, M.size, stageHeight));
  return { mesh, drawn: heights };
}

/** 地面に沿う格子の線（メッシュの頂点をたどる） */
function makeLines(at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.LineSegments {
  const { every, lift, opacity } = STAGE.lines;
  const n = STAGE.mesh.divisions;
  const index: number[] = [];
  for (let a = 0; a <= n; a += every) for (let b = 0; b < n; b++) index.push(a * (n + 1) + b, a * (n + 1) + b + 1, b * (n + 1) + a, (b + 1) * (n + 1) + a);
  // 線 1 本ずつ、中点と同じ側の高さ（崖の面をまたがない）
  const pos = new Float32Array(index.length * 3);
  for (let i = 0; i < index.length; i += 2) {
    const [a, b] = [index[i], index[i + 1]];
    const [mx, mz] = [(at.getX(a) + at.getX(b)) / 2, (at.getZ(a) + at.getZ(b)) / 2];
    [a, b].forEach((v, k) => pos.set([at.getX(v), at.getY(v) + cliffRise(at.getX(v), at.getZ(v), mx, mz), at.getZ(v)], (i + k) * 3));
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: KIND.lineColor, transparent: true, opacity }));
  lines.position.y = lift;
  return lines;
}

/**
 * URL を反映した後に 1 回呼ぶ（それより前に作ると、swStage=0 で開いても地形を作ってしまう）。以後は層と種類の切替に従う。
 * flat = OFF の時の床と格子、settle = 地面にいる全員を今の地面の高さへ置き直す。
 * restage = 種類の切替（PBI-75d1a）の前に呼び、返った関数を切替の後（新しい地形ができた後）に呼ぶ: 空中の体・破片・貼った見た目も含めて置き直す
 */
export function startStage(scene: THREE.Scene, flat: readonly THREE.Object3D[], settle: () => void, restage: () => () => void): void {
  // 一度見た種類の地形は取っておき、シーンには今の 1 つだけ入れる（往復してもメッシュは種類の数より増えない）
  const made = new Map<StageKind, { mesh: THREE.Mesh; drawn: Float32Array }>();
  let terrain: THREE.Mesh | null = null;
  const sync = (): void => {
    const on = stageOn();
    if (on) {
      let t = made.get(KIND);
      if (!t) made.set(KIND, t = makeTerrain());
      drawn = t.drawn;
      if (terrain !== t.mesh) {
        if (terrain) scene.remove(terrain);
        scene.add(terrain = t.mesh);
      }
    }
    if (terrain) terrain.visible = on;
    for (const o of flat) o.visible = !on;
  };
  layers.subscribe((id) => { if (id === LAYER) { sync(); settle(); } });
  watchStage(() => {
    if (!stageOn()) return () => {}; // 平らな床では何も変わらない（地形は次に ON にした時に作る）
    const after = restage();
    return () => { sync(); after(); };
  });
  sync();
  if (stageOn()) settle();
}
