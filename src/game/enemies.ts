// 敵: 静止したピンクのカプセル。層0では反応しない。
import * as THREE from 'three';
import { ENEMIES } from '../tuning';
import { makeCapsule } from './capsule';

export interface Enemy {
  id: string;
  root: THREE.Group;
}

/** center の周囲に円形に配置する */
export function spawnEnemies(scene: THREE.Scene, center: THREE.Vector3): Enemy[] {
  const list: Enemy[] = [];
  for (let i = 0; i < ENEMIES.count; i++) {
    const a = ENEMIES.ringStartAngle + (i / ENEMIES.count) * Math.PI * 2;
    const root = makeCapsule(ENEMIES);
    root.position.set(
      center.x + Math.cos(a) * ENEMIES.ringRadius,
      0,
      center.z - Math.sin(a) * ENEMIES.ringRadius,
    );
    scene.add(root);
    list.push({ id: `enemy-${i}`, root });
  }
  return list;
}
