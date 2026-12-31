// 敵タップで攻撃（PBI-39b。層 tapAttack）: 画面のタップ/クリック位置から狙う敵を拾い、狙った敵の足元に目印の輪を一瞬出す。
// 拾い上げ: カメラからタップ位置へ伸ばした視線と、敵の縦軸（足元〜頭）の最短距離が TAP_ATTACK.radius 以下の敵のうち最も近いもの
// （嘘: 見た目のカプセルより広く拾う）。層 OFF なら何も拾わず、目印も出さない。
import * as THREE from 'three';
import { TAP_ATTACK as T } from '../tuning';
import { layers } from '../engine/layers';
import { stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';
import { bodyHeight, bodyReach, type Enemy } from './enemies';

/** 敵の縦軸の高さ（カプセルの全高 = 胴の長さ + 半径 x 2） */

export class TapAttack {
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private marker: THREE.Mesh;
  private material: THREE.MeshBasicMaterial;
  private markerT = 0;
  private markerEnemy: Enemy | null = null;
  /** 目印を表示した回数（smoke 用） */
  markersShown = 0;
  /** 直前の拾い上げ: 視線と敵の縦軸の距離（m。smoke 用。拾えなかった時 -1） */
  lastPickDistance = -1;

  constructor(scene: THREE.Scene, private camera: THREE.Camera, private canvas: HTMLElement, private enemies: Enemy[]) {
    this.material = new THREE.MeshBasicMaterial({ color: T.marker.color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    this.marker = new THREE.Mesh(new THREE.RingGeometry(T.marker.innerRadius, T.marker.outerRadius, T.marker.segments), this.material);
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    scene.add(drapeOnStage(this.marker));
  }

  /** 画面座標の敵を拾う（層 OFF なら null） */
  pick(clientX: number, clientY: number): Enemy | null {
    this.lastPickDistance = -1;
    if (!layers.isOn('tapAttack')) return null;
    const r = this.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    this.ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
    let best: Enemy | null = null;
    let bestD = T.radius;
    for (const e of this.enemies) {
      const p = e.root.position;
      this.a.set(p.x, p.y, p.z);
      this.b.set(p.x, p.y + bodyHeight(e), p.z);
      // 視線が縦軸をほぼ通ると距離の 2 乗が浮動小数の誤差で僅かに負になり、sqrt が NaN になって拾えない（PBI-39c で発見）→ 0 で下限を切る
      const d = Math.sqrt(Math.max(0, this.ray.ray.distanceSqToSegment(this.a, this.b))) - bodyReach(e); // PBI-69a: 体格の補正
      if (d <= bestD) { best = e; bestD = d; }
    }
    if (best) this.lastPickDistance = bestD;
    return best;
  }

  /** 敵の胴の中心の画面座標（clientX/Y）。smoke でタップ位置を決める用 */
  screenPoint(enemy: Enemy): { x: number; y: number } {
    const r = this.canvas.getBoundingClientRect();
    this.a.copy(enemy.root.position);
    this.a.y += bodyHeight(enemy) / 2;
    this.a.project(this.camera);
    return { x: r.left + ((this.a.x + 1) / 2) * r.width, y: r.top + ((1 - this.a.y) / 2) * r.height };
  }

  /** 狙った敵の足元に目印を出す（T.marker.life 秒で広がりながら消える） */
  showMarker(enemy: Enemy): void {
    if (!layers.isOn('tapAttack')) return;
    this.markerEnemy = enemy;
    this.markerT = T.marker.life;
    this.markersShown++;
  }

  /** 倒れた敵（PBI-82a）の目印を消す */
  forget(enemy: Enemy): void {
    if (this.markerEnemy === enemy) this.markerEnemy = null;
  }

  /** 表示中か（smoke 用） */
  get markerVisible(): boolean {
    return this.marker.visible;
  }

  update(realDt: number, freeze: boolean): void {
    if (!freeze) this.markerT = Math.max(0, this.markerT - realDt);
    const e = this.markerEnemy;
    const on = !!e && this.markerT > 0 && layers.isOn('tapAttack');
    this.marker.visible = on;
    if (!on || !e) return;
    const k = 1 - this.markerT / Math.max(T.marker.life, Number.EPSILON);
    this.marker.position.set(e.root.position.x, stageHeight(e.root.position.x, e.root.position.z) + T.marker.y, e.root.position.z);
    this.marker.scale.setScalar(1 + (T.marker.growScale - 1) * k);
    this.material.opacity = T.marker.opacity * (1 - k);
  }
}
