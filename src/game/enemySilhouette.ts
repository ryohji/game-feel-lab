// 敵の体の透かし（PBI-75e2b2。値は ENEMY_SILHOUETTE。層 swCamera。見た目だけ）: 敵の体が木の幹の陰になった部分だけに単色を重ねる（葉は treeFade.ts が薄くする）。
// 幹 → 透かし → ほかの全部の順に描く。透かしを描く時は幹の奥行きしかないので、岩・丘・ほかの敵の陰では出ず、幹より手前の物は後から普通に上へ描かれる。
import * as THREE from 'three';
import { ENEMY_SILHOUETTE as S } from '../tuning';
import { layers } from '../engine/layers';
import { paintOnce } from './bodyLook';
import type { Enemy } from './enemies';
import { trees } from './rock';
import { stageOn } from './stage';
import { watchStage } from './stageKind';

const LAYER = 'swCamera';

/** URL を反映した後に 1 回呼ぶ。以後は層と種類の切替に従う。木のある種類で初めて ON になった時に作る（作るだけで Math.random を使うため） */
/** alive = 立っている敵か（倒れた敵には出さない。PBI-82a）。戻り値 = 倒れた・戻った時に呼ぶ */
export function startEnemySilhouettes(enemies: readonly Enemy[], alive: (e: Enemy) => boolean): () => void {
  let shows: ((on: boolean) => void)[] | null = null;
  const sync = (): void => {
    const on = layers.isOn(LAYER) && stageOn() && trees().length > 0;
    if (!on && !shows) return;
    shows ??= enemies.map((e) => e.body.addOverlay(new THREE.MeshBasicMaterial({
      color: S.color, opacity: S.opacity, depthFunc: THREE.GreaterDepth, depthWrite: false,
      blending: THREE.CustomBlending, // 不透明の列の中で描く順を決めるため（PlayerSilhouette と同じ）
      ...paintOnce(S.stencilRef),
    }), 'silhouette', S.renderOrder));
    shows.forEach((show, i) => show(on && alive(enemies[i])));
  };
  layers.subscribe(sync);
  watchStage(() => sync);
  sync();
  return sync;
}
