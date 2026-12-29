// 地面に貼る見た目（輪・予兆円・印・軌跡）を起伏に沿わせる（PBI-75b1a。層 swStage、値は STAGE.drape）。
// - 使い方: 平らな板のメッシュを drapeOnStage(mesh) で 1 回登録し、位置は「原点の真下の地面の高さ（stageHeight）+ 床からの高さ」に置く。形・大きさ・濃さ・表示は今までどおり mesh 側を変える。
// - ON: 描く直前（updateDrapes）に、mesh の三角形を細かく分けて頂点の高さを「真下の描いた面 + 原点の床からの高さ」にした写しを子に作り、それを描く（板の厚みと、のけぞりなどの傾きは消える）。mesh 自身は描かない（visible や形状は変えない）。
// - OFF: 写しを作らず、mesh をそのまま描く。
import * as THREE from 'three';
import { STAGE } from '../tuning';
import { drawnHeight, stageHeight, stageOn } from './stage';

const D = STAGE.drape;

interface Sheet { mesh: THREE.Mesh; key: string }

/** 登録した板と、その写し（初めて見えた時に作る） */
const sheets = new Map<THREE.Mesh, Sheet | null>();
const a = new THREE.Vector3();
const b = new THREE.Vector3();
const c = new THREE.Vector3();
const p = new THREE.Vector3();
const up = new THREE.Vector3();
const inv = new THREE.Matrix4();

export function drapeOnStage<T extends THREE.Mesh>(mesh: T): T {
  sheets.set(mesh, null);
  return mesh;
}

/** 描画の直前に 1 回呼ぶ。シーンから外した板の登録はここで消す */
export function updateDrapes(): void {
  const on = stageOn();
  for (const [mesh, sheet] of sheets) {
    if (!mesh.parent) { sheet?.mesh.geometry.dispose(); sheets.delete(mesh); continue; }
    if (sheet) sheet.mesh.visible = on;
    mesh.layers.mask = on ? 0 : 1;
    if (on && shown(mesh)) sheets.set(mesh, lay(mesh, sheet ?? make(mesh)));
  }
}

/** ステージの種類の切替（PBI-75d1a）の前に呼ぶ。返した関数を切替の後（体を置き直した後）に呼ぶと、見えている板の地面からの高さを保つ（置いた時に高さを決めたきりの輪・閃光など） */
export function restageDrapes(): () => void {
  const up = [...sheets.keys()].filter(shown).map((mesh) => {
    mesh.getWorldPosition(p);
    return { mesh, up: p.y - stageHeight(p.x, p.z) };
  });
  return () => {
    for (const { mesh, up: was } of up) {
      mesh.getWorldPosition(p);
      mesh.position.y += stageHeight(p.x, p.z) + was - p.y;
    }
  };
}

function shown(o: THREE.Object3D | null): boolean {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
}

function make(src: THREE.Mesh): Sheet {
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), src.material);
  mesh.name = 'drape';
  mesh.frustumCulled = false; // 頂点を書き換えるので境界球は当てにしない
  mesh.matrixAutoUpdate = false; // 板と同じ座標
  src.add(mesh);
  return { mesh, key: '' };
}

/** 写しの頂点を今の板の形・位置に合わせる */
function lay(src: THREE.Mesh, s: Sheet): Sheet {
  src.updateWorldMatrix(true, false);
  const M = src.matrixWorld;
  const from = src.geometry.getAttribute('position');
  const color = src.geometry.getAttribute('color');
  const index = src.geometry.index;
  const count = index ? index.count : from.count;
  const at = (i: number): number => (index ? index.getX(i) : i);
  // 一番長い辺から分ける数を決める（板全体で同じ数 = 継ぎ目に隙間ができない）
  let long = 0;
  for (let i = 0; i < count; i += 3) {
    a.fromBufferAttribute(from, at(i)).applyMatrix4(M);
    b.fromBufferAttribute(from, at(i + 1)).applyMatrix4(M);
    c.fromBufferAttribute(from, at(i + 2)).applyMatrix4(M);
    long = Math.max(long, a.distanceToSquared(b), b.distanceToSquared(c), c.distanceToSquared(a));
  }
  const n = THREE.MathUtils.clamp(Math.ceil(Math.sqrt(long) / D.cell), 1, D.maxSplit);
  const g = s.mesh.geometry;
  const key = `${n}/${count}`;
  if (key !== s.key) { s.key = key; allocate(g, n, count / 3, color?.itemSize ?? 0); }
  s.mesh.material = src.material;
  const pos = g.getAttribute('position');
  const col = g.getAttribute('color');
  const above = M.elements[13] - stageHeight(M.elements[12], M.elements[14]) + D.lift;
  inv.copy(M).invert();
  up.setFromMatrixColumn(inv, 1); // 世界の上 1m を板の座標で
  let v = 0;
  for (let i = 0; i < count; i += 3) {
    const [ia, ib, ic] = [at(i), at(i + 1), at(i + 2)];
    a.fromBufferAttribute(from, ia);
    b.fromBufferAttribute(from, ib);
    c.fromBufferAttribute(from, ic);
    for (let j = 0; j <= n; j++) {
      for (let k = 0; k <= n - j; k++, v++) {
        const [wb, wc] = [j / n, k / n];
        const wa = 1 - wb - wc;
        p.set(0, 0, 0).addScaledVector(a, wa).addScaledVector(b, wb).addScaledVector(c, wc);
        const [x, y, z] = [p.x, p.y, p.z];
        p.applyMatrix4(M);
        const dy = drawnHeight(p.x, p.z) + above - p.y;
        pos.setXYZ(v, x + up.x * dy, y + up.y * dy, z + up.z * dy);
        if (col) for (let q = 0; q < col.itemSize; q++) col.setComponent(v, q, color.getComponent(ia, q) * wa + color.getComponent(ib, q) * wb + color.getComponent(ic, q) * wc);
      }
    }
  }
  pos.needsUpdate = true;
  if (col) col.needsUpdate = true;
  return s;
}

/** 三角形 tris 個をそれぞれ n × n に分けた頂点の入れ物とつなぎ方 */
function allocate(g: THREE.BufferGeometry, n: number, tris: number, colorSize: number): void {
  g.dispose();
  const per = ((n + 1) * (n + 2)) / 2;
  const index: number[] = [];
  for (let t = 0; t < tris; t++) {
    let row = t * per;
    for (let j = 0; j < n; j++) {
      const len = n - j + 1;
      for (let k = 0; k < len - 1; k++) {
        index.push(row + k, row + len + k, row + k + 1);
        if (k < len - 2) index.push(row + k + 1, row + len + k, row + len + k + 1);
      }
      row += len;
    }
  }
  g.setIndex(index);
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(tris * per * 3), 3).setUsage(THREE.DynamicDrawUsage));
  if (colorSize) g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(tris * per * colorSize), colorSize).setUsage(THREE.DynamicDrawUsage));
}
