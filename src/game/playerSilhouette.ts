// 体の透かし（PBI-73f。層 playerSilhouette）: プレイヤーの体が敵・プロップの陰になった部分だけに単色を重ねる。
// 奥行きの比べ方を逆（手前に何かある所だけ通す）にした同じ形のメッシュを、敵などの後・自分の体と武器の前に描く。
// 自分の体と武器はその後に普通に描くので、武器の後ろの体は透けない。層 OFF なら出さず、描く順も元のまま。
import * as THREE from 'three';
import { PLAYER_SILHOUETTE as S } from '../tuning';
import { layers } from '../engine/layers';
import type { Player } from './player';

const LAYER = 'playerSilhouette';

export class PlayerSilhouette {
  /** 初めて ON になった時に作る（three.js は作るたびに Math.random を使うので、OFF のままなら乱数の列も変えない） */
  private mesh: THREE.Mesh | null = null;

  constructor(private readonly player: Player, private readonly body: THREE.Mesh) {
    this.apply(layers.isOn(LAYER));
    layers.subscribe((id, on) => { if (id === LAYER) this.apply(on); });
  }

  private apply(on: boolean): void {
    if (!on && !this.mesh) return;
    this.mesh ??= this.make();
    this.mesh.visible = on;
    // Group の renderOrder は子の描く順の上位になる（入れ子のグループは別に数える）
    this.player.root.traverse((o) => { if (o instanceof THREE.Group) o.renderOrder = on ? S.renderOrder : 0; });
  }

  private make(): THREE.Mesh {
    const mesh = new THREE.Mesh(this.body.geometry, new THREE.MeshBasicMaterial({
      color: S.color, opacity: S.opacity, depthFunc: THREE.GreaterDepth, depthWrite: false,
      blending: THREE.CustomBlending, // transparent にせず混ぜる（不透明の列の中で描く順を決めるため）。式の既定は普通の半透明と同じ
    }));
    mesh.name = 'silhouette'; // scripts/look-compare.mjs と smoke が見る
    mesh.renderOrder = -S.renderOrder; // 自分のグループの中で最初
    this.body.add(mesh);
    return mesh;
  }
}
