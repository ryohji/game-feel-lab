// ぬかるみの見た目（PBI-75e1b2。範囲と色は STAGE_KINDS の slow、大きさは STAGE.mud）: いびつなふちの濡れた土、2 色の泥のむら、水たまり。形は地面に沿う平らな面で、うねりは法線だけに付けて照りを出す。
import * as THREE from 'three';
import { STAGE, type SlowGround } from '../tuning';

const L = STAGE.mud;

/** 格子点の値（0〜1）をなめらかにつないだむら */
function noise(x: number, z: number): number {
  const at = (i: number, j: number): number => { const h = Math.sin(i * 127.1 + j * 311.7) * 43758.5453; return h - Math.floor(h); };
  const [i, j] = [Math.floor(x), Math.floor(z)];
  const [u, v] = [THREE.MathUtils.smoothstep(x - i, 0, 1), THREE.MathUtils.smoothstep(z - j, 0, 1)];
  const { lerp } = THREE.MathUtils;
  return lerp(lerp(at(i, j), at(i + 1, j), u), lerp(at(i, j + 1), at(i + 1, j + 1), u), v);
}

/** height = 地面の高さ。slow.mud のあるステージだけ */
export function makeMud(slow: SlowGround, height: (x: number, z: number) => number): THREE.Mesh {
  const pos: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const [dark, light, rim, pool] = [slow.color, slow.stripeColor, slow.rimColor, slow.mud!.poolColor].map((c) => new THREE.Color(c));
  const color = new THREE.Color();
  const normal = new THREE.Vector3();
  const up = (x: number, z: number): number => noise(x * L.bumpK, z * L.bumpK);
  for (const s of slow.spots) {
    const base = pos.length / 3;
    const n = Math.ceil((2 * Math.PI * s.radius) / L.cell);
    const rings = Math.ceil(s.radius / L.cell);
    for (let i = 0; i <= rings; i++) for (let k = 0; k < n; k++) {
      const a = (k / n) * 2 * Math.PI;
      const edge = s.radius * (1 + L.wobble * (Math.sin(a * L.lobes + s.x) + Math.sin(a * (L.lobes + 2) + s.z)));
      const r = (edge * i) / rings;
      const [x, z] = [s.x + Math.cos(a) * r, s.z - Math.sin(a) * r];
      const inside = THREE.MathUtils.smoothstep(edge - r, 0, L.rim); // ふち 0 → 泥 1
      const wet = THREE.MathUtils.smoothstep(noise(x * L.poolK + s.z, z * L.poolK), ...L.pool) * THREE.MathUtils.smoothstep(edge - r, L.rim, L.rim * 2);
      color.copy(dark).lerp(light, noise(x * L.patchK, z * L.patchK)).lerp(pool, wet).lerp(rim, 1 - inside).toArray(colors, colors.length);
      const e = L.cell;
      const tilt = L.bump * (1 - wet); // 水たまりは平ら
      normal.set(
        (height(x - e, z) - height(x + e, z)) / (2 * e) + (up(x - e, z) - up(x + e, z)) * tilt,
        1,
        (height(x, z - e) - height(x, z + e)) / (2 * e) + (up(x, z - e) - up(x, z + e)) * tilt,
      ).normalize().toArray(normals, normals.length);
      pos.push(x, height(x, z) + STAGE.slow.lift, z);
      if (i === rings) continue;
      const [p, q] = [base + i * n + k, base + i * n + ((k + 1) % n)];
      index.push(p, p + n, q, q, p + n, q + n);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: L.roughness }));
  mesh.name = 'slow';
  return mesh;
}
