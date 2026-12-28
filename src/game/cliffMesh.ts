// 崖の見た目（PBI-75c1。色は STAGE_KINDS、大きさは STAGE.cliff.look）: 縦の面、高い側の縁の明るい帯、低い側の足元の暗い帯。
// 俯瞰では横を向いた面がほとんど線にしか見えないので、縁と足元の帯で段と向きが分かるようにする。帯は段が低い所ほど細い。
import * as THREE from 'three';
import { STAGE, type Cliff, type StageKind } from '../tuning';
import { pointX, pointZ, stepOf } from './cliff';

const L = STAGE.cliff.look;

/** base = 崖を除いた地面の高さ、high = 高い側の面を延ばした高さ、cell = 地形のメッシュの 1 マス (m) */
export function makeCliff(c: Cliff, kind: StageKind, cell: number, base: (x: number, z: number) => number, high: (x: number, z: number) => number): THREE.Mesh {
  const pos: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  type P = readonly [number, number, number];
  const quad = (a: P, b: P, d: P, e: P, hex: number, tone: number): void => {
    color.set(hex).multiplyScalar(tone);
    for (const p of [a, b, d, a, d, e]) { pos.push(...p); color.toArray(colors, colors.length); }
  };
  const end = c.half + c.taper;
  const count = Math.round((2 * end) / cell);
  const at = (u: number, n: number, y: (x: number, z: number) => number, up: number): P => { const [x, z] = [pointX(c, u, n), pointZ(c, u, n)]; return [x, y(x, z) + up, z]; };
  for (let i = 0; i < count; i++) {
    const [u, v] = [-end + i * cell, -end + (i + 1) * cell];
    const [ru, rv] = [stepOf(c, u) / c.height, stepOf(c, v) / c.height];
    const tone = 1 + (i % 2 ? L.patch : -L.patch);
    quad(at(u, 0, base, 0), at(v, 0, base, 0), at(v, 0, high, 0), at(u, 0, high, 0), kind.cliffColor, tone);
    quad(at(u, 0, high, L.lift), at(v, 0, high, L.lift), at(v, -L.rim * rv, high, L.lift), at(u, -L.rim * ru, high, L.lift), kind.cliffRimColor, tone);
    quad(at(u, L.foot * ru, base, L.lift), at(v, L.foot * rv, base, L.lift), at(v, 0, base, L.lift), at(u, 0, base, L.lift), kind.cliffFootColor, 1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: STAGE.mesh.roughness, side: THREE.DoubleSide }));
  mesh.name = 'cliff';
  return mesh;
}
