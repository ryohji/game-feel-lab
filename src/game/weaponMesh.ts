// 武器の見た目のメッシュ（WeaponModel → 箱）。プレイヤーと敵（PBI-69b）が同じものを使う。
import * as THREE from 'three';
import type { WeaponModel } from '../weapons/types';

/** 柄（または刀身）の箱。model.head があれば柄の先端に頭の箱を子として付ける（T 字。PBI-15c） */
export function makeWeaponMesh(m: WeaponModel): THREE.Mesh {
  // emissive（PBI-16c）: 色そのものを光らせる（省略 = 0 で従来の見た目）
  const mat = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: m.color, emissive: m.color, emissiveIntensity: m.emissive ?? 0 });
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(m.length, m.thickness, m.width), mat());
  mesh.position.x = m.handleOffset + m.length / 2;
  if (m.head) {
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(m.head.length, m.head.thickness, m.head.width),
      new THREE.MeshStandardMaterial({ color: m.head.color }),
    );
    head.name = 'head';
    head.position.x = (m.length - m.head.length) / 2;
    mesh.add(head);
  }
  if (m.twin) {
    // 2 本目の刃: 回転軸を挟んで angleDeg 回した位置（親メッシュからの相対で置く）
    const a = THREE.MathUtils.degToRad(m.twin.angleDeg);
    const c = mesh.position.x;
    const twin = new THREE.Mesh(mesh.geometry.clone(), mat());
    twin.name = 'twin';
    twin.position.set(c * Math.cos(a) - c, 0, -c * Math.sin(a));
    twin.rotation.y = a;
    mesh.add(twin);
  }
  return mesh;
}

/** メッシュ（頭・2 本目の刃を含む）の資源を破棄する */
export function disposeWeaponMesh(mesh: THREE.Mesh): void {
  mesh.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    (o.material as THREE.Material).dispose();
  });
}
