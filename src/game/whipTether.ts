// 鞭の絡む演出（PBI-17b3。層 whipVisual）: 手元から対象の敵まで張った線 + 敵に巻き付いた輪。
// 対象は呼び出し側が渡す（今は引き寄せ中の敵 = combat.bindTarget。17b2 の拘束中の敵も同じく target に渡せば出る）。
// 線の敵側の端は対象の足元の真上（x/z が一致）・一番下の輪の高さ。層 OFF・対象なしでは何も出さない。
// 値はすべて tuning.ts の WHIP_TETHER / ENEMIES（毎回読む）。
import * as THREE from 'three';
import { ENEMIES, WHIP_TETHER as T } from '../tuning';
import { layers } from '../engine/layers';

const LAYER = 'whipVisual';

export class WhipTether {
  private readonly line: THREE.Mesh;
  private readonly rings: THREE.Mesh[] = [];
  private readonly mat: THREE.MeshStandardMaterial;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly xAxis = new THREE.Vector3(1, 0, 0);
  private target: THREE.Object3D | null = null;
  private wrapAge = 0;
  /** いま線と輪を出しているか（smoke 用） */
  active = false;

  /** anchor = 手元のワールド座標を out に書く関数 */
  constructor(scene: THREE.Scene, private readonly anchor: (out: THREE.Vector3) => void) {
    this.mat = new THREE.MeshStandardMaterial({ color: T.color });
    this.line = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.mat);
    this.line.visible = false;
    scene.add(this.line);
    // 半径 1 の輪（管の太さは元の大きさの輪で ringTube m になる比）を等倍で拡大して使う
    const ring = new THREE.TorusGeometry(1, T.ringTube / Math.max(ENEMIES.radius * T.ringRadiusMul, Number.EPSILON), T.ringTubeSegments, T.ringSegments);
    ring.rotateX(Math.PI / 2); // 床と平行（敵の胴に水平に巻く）
    for (let i = 0; i < T.ringCount; i++) {
      const m = new THREE.Mesh(ring, this.mat);
      m.visible = false;
      this.rings.push(m);
      scene.add(m);
    }
  }

  /** 描画フレームごと（実時間 dt）。target = 絡め取っている敵の root（なければ null） */
  update(dt: number, target: THREE.Object3D | null, freeze = false): void {
    const t = layers.isOn(LAYER) ? target : null;
    if (t !== this.target) this.wrapAge = 0;
    else if (!freeze) this.wrapAge += dt;
    this.target = t;
    this.active = !!t;
    this.line.visible = this.active;
    this.rings.forEach((r) => (r.visible = this.active));
    if (!t) return;
    this.mat.color.setHex(T.color);
    const tall = ENEMIES.radius * 2 + ENEMIES.length;
    const base = t.position.y + tall * T.ringHeightRatio;
    const grow = T.wrapIn > 0 ? Math.min(1, this.wrapAge / T.wrapIn) : 1;
    const rr = ENEMIES.radius * T.ringRadiusMul * grow;
    this.rings.forEach((r, i) => {
      r.position.set(t.position.x, base + tall * T.ringSpacingRatio * i, t.position.z);
      r.scale.setScalar(Math.max(rr, Number.EPSILON));
      r.visible = grow > 0;
    });
    this.anchor(this.from);
    this.to.set(t.position.x, base, t.position.z);
    this.dir.subVectors(this.to, this.from);
    const len = Math.max(this.dir.length(), Number.EPSILON);
    this.mid.addVectors(this.from, this.to).multiplyScalar(0.5);
    this.line.position.copy(this.mid);
    this.line.quaternion.setFromUnitVectors(this.xAxis, this.dir.divideScalar(len));
    this.line.scale.set(len, T.thickness, T.width);
  }

  /** smoke 用: 線の両端（ワールド座標。出ていなければ null） */
  debugEnds(): { from: [number, number, number]; to: [number, number, number] } | null {
    if (!this.active) return null;
    return { from: this.from.toArray() as [number, number, number], to: this.to.toArray() as [number, number, number] };
  }

  /** smoke 用: 見えている輪の数 */
  get ringCount(): number {
    return this.rings.filter((r) => r.visible).length;
  }
}
