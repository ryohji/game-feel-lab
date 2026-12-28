// 叩きつけの予兆円（PBI-19b4。層 jumpSlamTelegraph。既定 OFF）: 急降下の間だけ、足元の真下の着地面（段差の上なら天面）に
// 当たりの範囲（JUMP_SLAM.radius。combat.slamHit と同じ x/z 距離）の円を出す。急降下は真下へ降りるので、円の中心 = 着地点。
// 着地・被弾・武器切替・層 OFF（どれも jump.slamming が false になる）で消す。見た目だけ（当たり・着地点は変えない）。
// 流用: 床に寝かせた平面は叩きつけの演出（slamFx.ts の flatMesh）。値は tuning.ts の JUMP_SLAM_TELEGRAPH（毎回参照）。
import * as THREE from 'three';
import { JUMP_SLAM, JUMP_SLAM_TELEGRAPH as T } from '../tuning';
import { layers } from '../engine/layers';
import { drapeOnStage } from './stageDrape';
import { flatMesh } from './slamFx';
import type { Jump } from './jump';
import type { Player } from './player';

const LAYER = 'jumpSlamTelegraph';

export class JumpSlamTelegraph {
  /** 円を出し始めた回数（急降下 1 回 = 1。smoke 用） */
  count = 0;
  /** 直前に描いた円の中心と半径 (m。smoke 用） */
  last = { x: 0, y: 0, z: 0, radius: 0 };
  private readonly edge: THREE.Mesh;
  private readonly fill: THREE.Mesh;
  private drawnRadius = -1;

  constructor(scene: THREE.Scene, private jump: Jump, private player: Player) {
    this.fill = drapeOnStage(flatMesh(scene, new THREE.CircleGeometry(1, T.segments), T.color));
    this.edge = drapeOnStage(flatMesh(scene, new THREE.RingGeometry(0, 1, T.segments), T.color));
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.hide(); });
  }

  /** 見えているか / 今の半径 (m。見えていなければ 0)（smoke 用） */
  get visible(): boolean { return this.edge.visible; }
  get radius(): number { return this.edge.visible ? this.last.radius : 0; }

  /** 今の急降下の状態に合わせる（sim の tick の終わりと描画の前に呼ぶ。何度呼んでも同じ） */
  sync(): void {
    if (!layers.isOn(LAYER) || !this.jump.slamming || !this.jump.airborne) { this.hide(); return; }
    const p = this.player.position;
    const y = this.jump.groundBelow();
    const r = JUMP_SLAM.radius;
    if (!this.edge.visible) this.count++;
    this.last = { x: p.x, y, z: p.z, radius: r };
    if (r !== this.drawnRadius) {
      this.drawnRadius = r;
      this.edge.geometry.dispose();
      this.edge.geometry = new THREE.RingGeometry(Math.max(0, r - T.width), r, T.segments);
      this.fill.scale.set(r, r, 1);
    }
    for (const m of [this.edge, this.fill]) { m.position.set(p.x, y + T.lift, p.z); m.visible = r > 0; }
    (this.edge.material as THREE.MeshBasicMaterial).opacity = T.edgeOpacity;
    (this.fill.material as THREE.MeshBasicMaterial).opacity = T.fillOpacity;
  }

  private hide(): void {
    this.edge.visible = false;
    this.fill.visible = false;
  }
}
