// 敵: 層 swModel ON で体格ごとのモデル（ENEMY_MODEL。PBI-74c。動きは enemyBodies.ts）、OFF はピンクのカプセル。層0では反応しない。
// 体格（PBI-69a。層 enemyBody）: ON で ENEMY_BODY.sizes の小・中・大になる。大きさは見た目（ジオメトリ）と当たりが同じ表を読む。
// OFF は全員が中（= ENEMIES の値）。ほかの部品は bodyOf / bodySizeOf / bodyReach で 1 体ごとに引く。
import * as THREE from 'three';
import { ENEMIES, ENEMY_BODY, ENEMY_MODEL, type EnemyBodySpec, type EnemySize } from '../tuning';
import { layers } from '../engine/layers';
import { BodyLook } from './bodyLook';
import { capsuleCenterY, capsuleGeometry, makeCapsule } from './capsule';

const LAYER = 'enemyBody';

export interface Enemy {
  id: string;
  root: THREE.Group;
  /** 体の見た目（カプセルか、今の体格のモデル） */
  body: BodyLook;
  /** 割り当てられた体格（層 enemyBody ON の時に効く。今効いている体格は bodySizeOf） */
  size: EnemySize;
  /** 割り当てを変えて見た目も合わせる（層 enemyBattle の構成。PBI-69d） */
  setSize: (size: EnemySize) => void;
}

/** 今効いている体格。層 OFF は全員 medium（69b の武器の割り当てもこれで引く） */
export const bodySizeOf = (e: Enemy): EnemySize => (layers.isOn(LAYER) ? e.size : 'medium');
/** 今効いている体格の値（大きさ・ノックバック倍率・ひるみ倍率） */
export const bodyOf = (e: Enemy): EnemyBodySpec => ENEMY_BODY.sizes[bodySizeOf(e)];
/** 体の高さ (m)。足元〜頭 */
export const bodyHeight = (e: Enemy): number => bodyOf(e).length + bodyOf(e).radius * 2;
/**
 * 当たりの距離の補正 (m) = 体の半径 - 中の半径。武器の判定は「敵の中心が形に入るか」で、中の体を前提に調整してある。
 * 中心までの距離からこれを引くと、体の表面と刃の位置関係がどの体格でも中と同じになる。中・層 OFF は 0
 */
export const bodyReach = (e: Enemy): number => bodyOf(e).radius - ENEMIES.radius;
/**
 * 距離 d から見た当たりの角度の補正（rad、0 以上）。大きい体は刃が中心へ来る前から触れる。中・層 OFF は 0。
 * 小さい体も 0（扇の端は中心で見る）: 負にすると一周する振りの始まりと終わりの継ぎ目に、当たらない隙間ができる
 */
export const bodyAngle = (e: Enemy, d: number): number => {
  return reachAngle(bodyReach(e), d);
};
/** 体の半径の補正 r (m) を距離 d から見た角度 (rad)。r <= 0 は 0 */
export const reachAngle = (r: number, d: number): number => {
  return r <= 0 ? 0 : Math.asin(Math.min(1, r / Math.max(d, Number.EPSILON)));
};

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
    const e: Enemy = { id: `enemy-${i}`, root, body: new BodyLook(root, ENEMY_MODEL.medium), size: ENEMY_BODY.assign[i % ENEMY_BODY.assign.length],
      setSize: (size) => { if (size !== e.size) { e.size = size; applyBody(e); } } };
    e.body.face(a + Math.PI); // 最初は中央（プレイヤー）を向く
    list.push(e);
  }
  // 見た目: 層の切替で胴のジオメトリとモデルだけを差し替える（root の拡縮・傾きは層2 が使うので触らない）
  const geometries = new Map<EnemySize, THREE.BufferGeometry>();
  const applyBody = (e: Enemy): void => {
    const mesh = e.body.capsule;
    const size = bodySizeOf(e);
    let g = geometries.get(size);
    if (!g) geometries.set(size, (g = capsuleGeometry(bodyOf(e))));
    mesh.geometry = g;
    mesh.position.y = capsuleCenterY(bodyOf(e));
    e.body.setModel(ENEMY_MODEL[size]);
  };
  const applyBodies = (): void => list.forEach(applyBody);
  layers.subscribe((id) => { if (id === LAYER) applyBodies(); });
  if (layers.isOn(LAYER)) applyBodies();
  return list;
}
