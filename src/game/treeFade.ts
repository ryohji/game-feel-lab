// 葉の透かし（PBI-75e2a1。値は STAGE.tree.fade。見た目だけ）: カメラから見て体（プレイヤー・敵）が葉の陰に入る木は、葉を薄くする。木のない種類と層 swStage OFF では何もしない。
import * as THREE from 'three';
import { PLAYER, STAGE } from '../tuning';
import { bodyHeight, bodyOf, type Enemy } from './enemies';
import { stageOn } from './stage';
import { trees } from './rock';

const F = STAGE.tree.fade;
const center = new THREE.Vector3();
const near = new THREE.Vector3();
const body = new THREE.Vector3();
const sight = new THREE.Line3();

/** カメラから、足元 foot・高さ height の体の足元・真ん中・頭への線のどれかが、中心 center・半径 r の球を通るか */
function hides(eye: THREE.Vector3, foot: THREE.Vector3, height: number, r: number): boolean {
  for (const k of [0, 0.5, 1]) {
    body.copy(foot).y += height * k;
    if (sight.set(eye, body).closestPointToPoint(center, true, near).distanceTo(center) < r) return true;
  }
  return false;
}

export function fadeLeaves(scene: THREE.Scene, camera: THREE.Camera, player: THREE.Vector3, enemies: readonly Enemy[], dt: number): void {
  if (!stageOn() || !trees().length) return;
  const k = 1 - Math.exp(-F.rate * dt);
  scene.getObjectByName('terrain')?.children.forEach((tree) => {
    const leaves = tree.getObjectByName('leaves') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;
    if (!leaves) return;
    const ball = leaves.geometry.boundingSphere!;
    center.copy(ball.center).add(tree.position);
    const r = ball.radius + F.margin;
    const hidden = hides(camera.position, player, PLAYER.length + PLAYER.radius * 2, r) || enemies.some((e) => e.root.visible && hides(camera.position, e.root.position, bodyHeight(e), r + bodyOf(e).radius - PLAYER.radius));
    const m = leaves.material;
    m.opacity += ((hidden ? F.opacity : 1) - m.opacity) * k;
    m.depthWrite = !hidden; // 薄い間は、後ろの体の光りや予兆を消さない
  });
}
