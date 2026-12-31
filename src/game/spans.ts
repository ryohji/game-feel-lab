// 2 点を結ぶ細い箱を InstancedMesh に置く（稲妻 lightningFx・硬直の電気 enemyStunFx の線）
import * as THREE from 'three';

const UP = new THREE.Vector3(0, 1, 0);

export class Spans {
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  /** i 番目の箱を from → to に置く。width = 太さ (m) */
  set(mesh: THREE.InstancedMesh, i: number, from: THREE.Vector3, to: THREE.Vector3, width: number): void {
    this.dir.subVectors(to, from);
    const len = this.dir.length();
    this.q.setFromUnitVectors(UP, this.dir.normalize());
    this.mid.addVectors(from, to).multiplyScalar(0.5);
    mesh.setMatrixAt(i, this.m.compose(this.mid, this.q, this.size.set(width, len, width)));
  }
}
