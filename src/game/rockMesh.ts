// 岩の見た目（PBI-75c2a。色は STAGE_KINDS、形は STAGE.rock.look）: 面の少ない、上がすぼまった塊。むらは番号で決める（乱数を使わない）。
import * as THREE from 'three';
import { STAGE, type Rock } from '../tuning';

const L = STAGE.rock.look;
type P = [number, number, number];

/** 番号ごとの -1〜1 のむら */
const wobble = (i: number, j: number, seed: number): number => Math.sin(i * 2.4 + j * 4.1 + seed * 1.7);

/** ground(x, z) = 地面の高さ。上端は岩の中心の地面から height、下端は頂点ごとに地面へ埋める */
export function makeRock(k: Rock, color: number, ground: (x: number, z: number) => number): THREE.Mesh {
  const base = ground(k.x, k.z);
  const seed = k.x + k.z;
  const rings = L.rings.map(([h, w], j) => Array.from({ length: L.sides }, (_, i): P => {
    const a = ((i + (j % 2) / 2) / L.sides) * Math.PI * 2;
    const r = k.radius * w * (1 + wobble(i, j, seed) * L.jitter);
    const [x, z] = [k.x + Math.cos(a) * r, k.z + Math.sin(a) * r];
    return [x, j ? base + k.height * h * (1 + (j < L.rings.length - 1 ? wobble(j, i, seed) * L.jitter : 0)) : ground(x, z) - L.sink, z];
  }));
  const pos: number[] = [];
  const colors: number[] = [];
  const c = new THREE.Color();
  const tri = (a: P, b: P, d: P): void => {
    pos.push(...a, ...b, ...d);
    c.set(color).multiplyScalar(1 + wobble(pos.length / 9, 0, seed) * L.patch);
    for (let i = 0; i < 3; i++) colors.push(c.r, c.g, c.b);
  };
  for (let j = 0; j + 1 < rings.length; j++) for (let i = 0; i < L.sides; i++) {
    const [lo, up, n] = [rings[j], rings[j + 1], (i + 1) % L.sides];
    if (j % 2) { tri(lo[i], up[n], lo[n]); tri(lo[i], up[i], up[n]); } else { tri(lo[i], up[i], lo[n]); tri(lo[n], up[i], up[n]); }
  }
  const top = rings[rings.length - 1];
  for (let i = 0; i < L.sides; i++) tri([k.x, base + k.height, k.z], top[(i + 1) % L.sides], top[i]);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: STAGE.mesh.roughness }));
  mesh.name = 'rock';
  return mesh;
}
