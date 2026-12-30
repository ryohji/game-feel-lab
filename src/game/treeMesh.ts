// 木の見た目（PBI-75e2a1。色は STAGE_KINDS の woods、形は STAGE.tree）: 上がすぼまった幹と、面の少ない葉のかたまり。むらは番号で決める（乱数を使わない）。
// 葉は 1 本ごとに材質を持ち、体を隠す時だけ treeFade.ts が薄くする。
import * as THREE from 'three';
import { ENEMY_SILHOUETTE, STAGE, type StageKind, type Tree } from '../tuning';

const L = STAGE.tree;

/** 番号ごとの -1〜1 のむら */
const wobble = (i: number, seed: number): number => Math.sin(i * 2.4 + seed * 1.7);

/** 三角形ごとに少しずつ明るさの違う 1 色の形にする */
function paint(geo: THREE.BufferGeometry, color: number, seed: number): THREE.BufferGeometry {
  const n = geo.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  const c = new THREE.Color();
  for (let i = 0; i < n; i += 3) {
    c.set(color).multiplyScalar(1 + wobble(i, seed) * L.patch);
    for (let k = i; k < i + 3; k++) c.toArray(colors, k * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  return geo;
}

function trunkShape(t: Tree): THREE.BufferGeometry {
  const height = t.height + L.sink;
  const geo = new THREE.CylinderGeometry(t.radius * L.top, t.radius * L.root, height, L.sides).toNonIndexed();
  return geo.translate(0, height / 2 - L.sink, 0);
}

/** 葉のかたまりを 1 つの形にまとめる。同じ所の頂点は同じだけずらす（すき間を作らない） */
function leavesShape(t: Tree, seed: number): THREE.BufferGeometry {
  const pos: number[] = [];
  for (const [x, z, up, size] of L.blobs) {
    const ball = new THREE.IcosahedronGeometry(1, 1).getAttribute('position');
    for (let i = 0; i < ball.count; i++) {
      const [bx, by, bz] = [ball.getX(i), ball.getY(i), ball.getZ(i)];
      const r = size * (1 + Math.sin(bx * 5 + by * 7 + bz * 9 + seed) * L.jitter);
      pos.push((x + bx * r) * t.leaves, t.height + (up + by * r * L.flat) * t.leaves, (z + bz * r) * t.leaves);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

/** i = 並び順（葉の色を決める）、ground(x, z) = 地面の高さ */
export function makeTree(t: Tree, i: number, look: NonNullable<StageKind['woods']>, ground: (x: number, z: number) => number): THREE.Group {
  const seed = t.x + t.z;
  const tree = new THREE.Group();
  tree.name = 'tree';
  tree.position.set(t.x, ground(t.x, t.z), t.z);
  const mat = { vertexColors: true, roughness: STAGE.mesh.roughness };
  const trunk = new THREE.Mesh(paint(trunkShape(t), look.trunkColor, seed), new THREE.MeshStandardMaterial(mat));
  trunk.renderOrder = ENEMY_SILHOUETTE.trunkOrder; // 敵の透かしより先（enemySilhouette.ts）
  tree.add(trunk);
  const leaves = new THREE.Mesh(paint(leavesShape(t, seed), look.leafColors[i % look.leafColors.length], seed), new THREE.MeshStandardMaterial({ ...mat, transparent: true }));
  leaves.name = 'leaves';
  leaves.geometry.computeBoundingSphere();
  tree.add(leaves);
  return tree;
}
