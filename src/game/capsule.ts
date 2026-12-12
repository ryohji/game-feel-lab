import * as THREE from 'three';
import { CAPSULE } from '../tuning';

export interface CapsuleSpec {
  color: number;
  radius: number;
  length: number;
}

/** 床に立つカプセルを作る。返す Group の原点が足元 */
export function makeCapsule(spec: CapsuleSpec): THREE.Group {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    new THREE.CapsuleGeometry(spec.radius, spec.length, CAPSULE.capSegments, CAPSULE.radialSegments),
    new THREE.MeshStandardMaterial({ color: spec.color }),
  );
  mesh.position.y = spec.radius + spec.length / 2;
  root.add(mesh);
  return root;
}
