import * as THREE from 'three';
import { CAPSULE } from '../tuning';

export interface CapsuleSpec {
  color: number;
  radius: number;
  length: number;
}

type CapsuleSize = Pick<CapsuleSpec, 'radius' | 'length'>;
export const capsuleGeometry = (s: CapsuleSize): THREE.CapsuleGeometry =>
  new THREE.CapsuleGeometry(s.radius, s.length, CAPSULE.capSegments, CAPSULE.radialSegments);
/** 足元を原点にした時の胴の中心の高さ */
export const capsuleCenterY = (s: CapsuleSize): number => s.radius + s.length / 2;

/** 床に立つカプセルを作る。返す Group の原点が足元 */
export function makeCapsule(spec: CapsuleSpec): THREE.Group {
  const root = new THREE.Group();
  const mesh = new THREE.Mesh(
    capsuleGeometry(spec),
    new THREE.MeshStandardMaterial({ color: spec.color }),
  );
  mesh.position.y = capsuleCenterY(spec);
  root.add(mesh);
  return root;
}
