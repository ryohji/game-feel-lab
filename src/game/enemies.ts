// 敵: 静止したピンクのカプセル。層0では反応しない。
import * as THREE from 'three';
import { ENEMIES } from '../tuning';
import { makeCapsule } from './capsule';

export interface Enemy {
  id: string;
  root: THREE.Group;
}

/** center の周囲に等角度・個別距離で配置する */
export function spawnEnemies(scene: THREE.Scene, center: THREE.Vector3): Enemy[] {
  const list: Enemy[] = [];
  const n = ENEMIES.distances.length;
  for (let i = 0; i < n; i++) {
    const a = ENEMIES.ringStartAngle + (i / n) * Math.PI * 2;
    const d = ENEMIES.distances[i];
    const root = makeCapsule(ENEMIES);
    root.position.set(
      center.x + Math.cos(a) * d,
      0,
      center.z - Math.sin(a) * d,
    );
    scene.add(root);
    list.push({ id: `enemy-${i}`, root });
  }
  return list;
}
