// 地形（PBI-75a1。層 swStage、値は STAGE）: 地面の高さの口 stageHeight(x, z) 1 つと、同じ高さから作る地形のメッシュ。
// - 高さ = sin の波の和（どこも 0 以上）× 平らな場所の割合（flats。演出・プロップ・段差がまだ高さ 0 を前提にしている所。75b1 で縮める）。
// - OFF = 平らな床と格子（高さは常に 0）。OFF で開いた時はメッシュを作らない（three.js の生成は Math.random を使い、以後の乱数の列がずれるため）。
import * as THREE from 'three';
import { STAGE, STAGE_KINDS } from '../tuning';
import { layers } from '../engine/layers';

const LAYER = 'swStage';
/** 今の地形のデータ（切替は PBI-75d1） */
const K = STAGE_KINDS[STAGE.kind];

export const stageOn = (): boolean => layers.isOn(LAYER);

/** 平らな場所なら 0、外側の縁 fade を越えたら 1 */
function hilliness(x: number, z: number): number {
  let k = 1;
  for (const f of K.flats) k = Math.min(k, THREE.MathUtils.smoothstep(Math.hypot(x - f.x, z - f.z), f.radius, f.radius + f.fade));
  return k;
}

/** (x, z) の地面の高さ (m)。0 以上。層 OFF は 0。段差（jumpStep）は含まない: プレイヤーの足元は Jump.groundBelow */
export function stageHeight(x: number, z: number): number {
  if (!stageOn()) return 0;
  const k = hilliness(x, z);
  if (k === 0) return 0;
  let h = 0;
  for (const w of K.waves) h += w.height * (1 + Math.sin(x * w.kx + z * w.kz + w.phase)) / 2;
  return h * k;
}

/** 地形のメッシュ: 三角形ごとに平らな面と 1 色（ローポリ）。色は高さと、三角形の番号のむらで決める（乱数を使わない） */
function makeTerrain(): THREE.Mesh {
  const M = STAGE.mesh;
  const grid = new THREE.PlaneGeometry(M.size, M.size, M.divisions, M.divisions);
  grid.rotateX(-Math.PI / 2);
  const at = grid.getAttribute('position');
  for (let i = 0; i < at.count; i++) at.setY(i, stageHeight(at.getX(i), at.getZ(i)));
  const geo = grid.toNonIndexed();
  const pos = geo.getAttribute('position');
  const top = K.waves.reduce((s, w) => s + w.height, 0);
  const low = new THREE.Color(K.lowColor);
  const high = new THREE.Color(K.highColor);
  const c = new THREE.Color();
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 3) {
    const h = (pos.getY(i) + pos.getY(i + 1) + pos.getY(i + 2)) / 3;
    c.copy(low).lerp(high, Math.min(1, h / top)).multiplyScalar(1 + Math.sin(i * M.patchStep) * K.patch);
    for (let k = i; k < i + 3; k++) c.toArray(colors, k * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals(); // 頂点を共有しないので、面ごとの向きになる
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: M.roughness }));
  mesh.name = 'terrain';
  mesh.add(makeLines(at));
  return mesh;
}

/** 地面に沿う格子の線（メッシュの頂点をたどる） */
function makeLines(at: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.LineSegments {
  const { every, lift, opacity } = STAGE.lines;
  const n = STAGE.mesh.divisions;
  const index: number[] = [];
  for (let a = 0; a <= n; a += every) for (let b = 0; b < n; b++) index.push(a * (n + 1) + b, a * (n + 1) + b + 1, b * (n + 1) + a, (b + 1) * (n + 1) + a);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', at);
  geo.setIndex(index);
  const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: K.lineColor, transparent: true, opacity }));
  lines.position.y = lift;
  return lines;
}

/**
 * URL を反映した後に 1 回呼ぶ（それより前に作ると、swStage=0 で開いても地形を作ってしまう）。以後は層の切替に従う。
 * flat = OFF の時の床と格子、settle = 地面にいる全員を今の地面の高さへ置き直す
 */
export function startStage(scene: THREE.Scene, flat: readonly THREE.Object3D[], settle: () => void): void {
  let terrain: THREE.Mesh | null = null;
  const sync = (): void => {
    const on = stageOn();
    if (on && !terrain) scene.add(terrain = makeTerrain());
    if (terrain) terrain.visible = on;
    for (const o of flat) o.visible = !on;
  };
  layers.subscribe((id) => { if (id === LAYER) { sync(); settle(); } });
  sync();
  if (stageOn()) settle();
}
