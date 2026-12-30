// 川の見た目（PBI-75e1a1。形は river.ts、色は STAGE_KINDS の slow、大きさは STAGE.river）: 岸の砂利・濡れた土・水（岸は明るく真ん中は深い色）・水際の泡・流れの筋。水の縁 = 遅くなる範囲の縁。
// 乱数は使わない（three.js の生成と違い、以後の乱数の列をずらさないため）。
import * as THREE from 'three';
import { STAGE, type River, type SlowGround } from '../tuning';
import { riverHalf, riverMid } from './river';

const L = STAGE.river;
type P = readonly [number, number];

/** 番号から決まる 0〜1 の散らばり */
const scatter = (n: number): number => { const s = Math.sin(n * 12.9898) * 43758.5453; return s - Math.floor(s); };

/** size = 地形の一辺 (m)、height = 地面の高さ */
export function makeRiver(slow: SlowGround, r: River, size: number, height: (x: number, z: number) => number): THREE.Group {
  const color = new THREE.Color();
  const tint = new THREE.Color();
  const make = (roughness: number, draw: (quad: (a: P, b: P, c: P, d: P, k: number, lift?: number) => void) => void): THREE.Mesh => {
    const pos: number[] = [];
    const colors: number[] = [];
    draw((a, b, c, d, k, lift = 0) => {
      tint.copy(color).multiplyScalar(k);
      for (const [x, z] of [a, b, c, a, c, d]) { pos.push(x, height(x, z) + STAGE.slow.lift + lift, z); tint.toArray(colors, colors.length); }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness }));
  };
  const cols = Math.ceil(size / L.cell);
  const xAt = (i: number): number => -size / 2 + (size * i) / cols;
  /** 真ん中から side（-1 = 奥、1 = 手前）へ、水際から d (m) 外の点 */
  const bank = (i: number, side: number, d: number): P => [xAt(i), riverMid(r, xAt(i)) + side * (riverHalf(r, xAt(i)) + d)];
  /** 幅の中の位置 t（-1 = 奥の水際、1 = 手前の水際） */
  const across = (x: number, t: number): P => [x, riverMid(r, x) + t * riverHalf(r, x)];
  const mottle = (n: number): number => 1 + (2 * scatter(n) - 1) * L.patch;

  const shore = make(STAGE.mesh.roughness, (quad) => {
    for (let i = 0; i < cols; i++) for (const side of [-1, 1]) {
      const band = (from: number, to: number, hex: number): void => {
        const [near, far] = side < 0 ? [from, to] : [to, from]; // 面が上を向く順
        color.set(hex);
        quad(bank(i, side, far), bank(i, side, near), bank(i + 1, side, near), bank(i + 1, side, far), mottle(i * 2 + side + to));
      };
      band(0, L.wet, slow.rimColor);
      band(L.wet, L.shore, r.shoreColor);
    }
  });
  const water = make(L.roughness, (quad) => {
    const edge = new THREE.Color(r.edgeColor);
    const foam = (i: number, side: number): number => -L.foam * (1 + L.foamWave * Math.sin(xAt(i) * L.foamK + side));
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < L.rows; j++) {
        const [t0, t1] = [(2 * j) / L.rows - 1, (2 * (j + 1)) / L.rows - 1];
        const mid = (t0 + t1) / 2;
        color.set(slow.color).lerp(edge, mid * mid);
        quad(across(xAt(i), t0), across(xAt(i), t1), across(xAt(i + 1), t1), across(xAt(i + 1), t0), mottle(i * L.rows + j));
      }
      color.set(r.foamColor);
      quad(bank(i, -1, 0), bank(i, -1, foam(i, -1)), bank(i + 1, -1, foam(i + 1, -1)), bank(i + 1, -1, 0), 1, L.streak.lift);
      quad(bank(i, 1, foam(i, 1)), bank(i, 1, 0), bank(i + 1, 1, 0), bank(i + 1, 1, foam(i + 1, 1)), 1, L.streak.lift);
    }
    // 流れの筋: 流れに沿う細いひし形を、列ごとにずらして並べる
    const S = L.streak;
    color.set(slow.stripeColor);
    for (let lane = 0; lane < S.lanes; lane++) for (let k = 0; k * S.gap < size - 2 * S.gap; k++) {
      const n = lane * 97 + k;
      const x = -size / 2 + S.gap * (1 + k + scatter(n));
      const long = S.min + (S.max - S.min) * scatter(n + 0.5);
      const t = (2 * (lane + 0.5 + (scatter(n + 0.25) - 0.5) * 0.8)) / S.lanes - 1;
      const [, z] = across(x, t);
      quad(across(x - long, t), [x, z + S.half], across(x + long, t), [x, z - S.half], 1, S.lift);
    }
  });
  const group = new THREE.Group();
  group.name = 'river';
  group.add(shore, water);
  return group;
}
