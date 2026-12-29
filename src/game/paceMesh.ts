// 足を取られる場所の見た目（PBI-75d1b。範囲と色は STAGE_KINDS の slow、大きさは STAGE.slow）: 円いっぱいの風紋（2 色の縞）と、縁の帯。全部の円を 1 つのメッシュにする。
import * as THREE from 'three';
import { STAGE, type SlowGround } from '../tuning';

const L = STAGE.slow;

/** height = 地面の高さ */
export function makeSlow(slow: SlowGround, height: (x: number, z: number) => number): THREE.Mesh {
  const pos: number[] = [];
  const colors: number[] = [];
  const color = new THREE.Color();
  type P = readonly [number, number];
  const quad = (a: P, b: P, c: P, d: P, hex: number): void => {
    color.set(hex);
    for (const [x, z] of [a, b, c, a, c, d]) { pos.push(x, height(x, z) + L.lift, z); color.toArray(colors, colors.length); }
  };
  for (const s of slow.spots) {
    const inner = s.radius - L.rim;
    // 円を横の弦で縞に分ける。うねりは縁で 0 になるように掛ける（円の形は崩さない）
    const rows = Math.ceil((2 * inner) / L.stripe);
    const cols = Math.ceil((2 * inner) / L.cell);
    const at = (row: number, col: number): P => {
      const z = -inner + (2 * inner * row) / rows;
      const x = Math.sqrt(Math.max(0, inner * inner - z * z)) * ((2 * col) / cols - 1);
      return [s.x + x, s.z + z + L.wave * Math.sin((s.x + x) * L.waveK) * (1 - (x * x + z * z) / (inner * inner))];
    };
    for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), i % 2 ? slow.stripeColor : slow.color);
    const n = Math.ceil((2 * Math.PI * s.radius) / L.cell);
    const edge = (k: number, r: number): P => [s.x + Math.cos((k / n) * 2 * Math.PI) * r, s.z - Math.sin((k / n) * 2 * Math.PI) * r];
    for (let k = 0; k < n; k++) quad(edge(k, inner), edge(k, s.radius), edge(k + 1, s.radius), edge(k + 1, inner), slow.rimColor);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: STAGE.mesh.roughness }));
  mesh.name = 'slow';
  return mesh;
}
