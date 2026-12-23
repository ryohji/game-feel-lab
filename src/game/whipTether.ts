// 鞭の絡む演出（PBI-17b3。層 whipVisual）: 手元から対象の敵まで張った線 + 敵に巻き付いた輪。
// 対象は呼び出し側が渡す（今は引き寄せ中の敵 = combat.bindTarget。17b2 の拘束中の敵も同じく target に渡せば出る）。
// 線の敵側の端は対象の足元の真上（x/z が一致）・一番下の輪の高さ。層 OFF・対象なしでは何も出さない。
// PBI-17b2（層 whipHold）: 固定中（hold を渡す）は輪が脈打ち（残りわずかで速く）、固定が解けた瞬間に線が消えて輪が広がりながら消える（ほどける）。
// PBI-17b4: 線は引き寄せの後も拘束が終わるまで張ったまま（main が bindTarget ?? heldTarget を渡す）。太さは WHIP_VISUAL.tetherThickness。
// 値はすべて tuning.ts の WHIP_TETHER / WHIP_HOLD / WHIP_VISUAL / ENEMIES（毎回読む）。
import * as THREE from 'three';
import { ENEMIES, WHIP_HOLD as H, WHIP_TETHER as T, WHIP_VISUAL as V } from '../tuning';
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
  /** 直前のフレームで固定中だったか・ほどける演出の経過（秒。-1 = なし）と位置 */
  private wasHeld = false;
  private releaseAge = -1;
  private readonly releasePos = new THREE.Vector3();
  /** いま線と輪を出しているか（smoke 用） */
  active = false;
  /** 拘束中の輪の脈の倍率（1 = 脈なし）・ほどける演出中か（smoke 用） */
  pulse = 1;
  releasing = false;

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

  /** 絡め取っている敵の体格（PBI-69a） */
  private body: { radius: number; length: number } = ENEMIES;

  /** 描画フレームごと（実時間 dt）。target = 絡め取っている敵の root（なければ null） */
  /** hold = 固定中なら残り(秒)・経過(秒)（PBI-17b2。層 whipHold OFF なら常に null） */
  update(dt: number, target: THREE.Object3D | null, freeze = false, hold: { left: number; age: number } | null = null, body: { radius: number; length: number } = ENEMIES): void {
    if (target) this.body = body; // ほどける間は最後の敵の体格
    const t = layers.isOn(LAYER) ? target : null;
    const held = !!t && !!hold;
    if (this.wasHeld && !t && this.target && layers.isOn(LAYER)) {
      // 固定が解けた: 最後の位置で輪がほどける
      this.releaseAge = 0;
      this.releasePos.copy(this.target.position);
    } else if (t || !layers.isOn(LAYER)) this.releaseAge = -1;
    this.wasHeld = held;
    if (t !== this.target) this.wrapAge = 0;
    else if (!freeze) this.wrapAge += dt;
    this.target = t;
    this.active = !!t;
    this.line.visible = this.active;
    this.rings.forEach((r) => (r.visible = this.active));
    this.pulse = 1;
    this.mat.color.setHex(T.color);
    if (!t) {
      this.updateRelease(dt, freeze);
      return;
    }
    this.setFade(1);
    if (hold) {
      const hz = hold.left <= H.warnTime ? H.warnHz : H.pulseHz;
      this.pulse = 1 - H.pulseAmount * (0.5 - 0.5 * Math.cos(2 * Math.PI * hz * hold.age));
    }
    const tall = this.body.length + this.body.radius * 2;
    const base = t.position.y + tall * T.ringHeightRatio;
    const grow = T.wrapIn > 0 ? Math.min(1, this.wrapAge / T.wrapIn) : 1;
    const rr = this.body.radius * T.ringRadiusMul * grow * this.pulse;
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
    this.line.scale.set(len, V.tetherThickness, V.tetherThickness);
  }

  /** 固定が解けた後: 輪を releaseScale 倍へ広げながら releaseTime 秒で消す（線は出さない） */
  private updateRelease(dt: number, freeze: boolean): void {
    this.releasing = this.releaseAge >= 0 && this.releaseAge < H.releaseTime;
    if (!this.releasing) {
      this.releaseAge = -1;
      this.setFade(1);
      return;
    }
    const k = this.releaseAge / Math.max(H.releaseTime, Number.EPSILON);
    const tall = this.body.length + this.body.radius * 2;
    const base = this.releasePos.y + tall * T.ringHeightRatio;
    const rr = this.body.radius * T.ringRadiusMul * (1 + (H.releaseScale - 1) * k);
    this.setFade(1 - k);
    this.rings.forEach((r, i) => {
      r.visible = true;
      r.position.set(this.releasePos.x, base + tall * T.ringSpacingRatio * i, this.releasePos.z);
      r.scale.setScalar(Math.max(rr, Number.EPSILON));
    });
    if (!freeze) this.releaseAge += dt;
  }

  /** 不透明度（1 = 不透明のまま。ほどける間だけ半透明にする） */
  private setFade(a: number): void {
    const tr = a < 1;
    if (this.mat.transparent !== tr) {
      this.mat.transparent = tr;
      this.mat.needsUpdate = true;
    }
    this.mat.opacity = a;
  }

  /** smoke 用: 線の両端（ワールド座標。出ていなければ null） */
  debugEnds(): { from: [number, number, number]; to: [number, number, number] } | null {
    if (!this.active) return null;
    return { from: this.from.toArray() as [number, number, number], to: this.to.toArray() as [number, number, number] };
  }

  /** smoke 用: 線の中点（ワールド座標）と太さ(m) */
  debugLine(): { mid: [number, number, number]; thickness: number } | null {
    if (!this.active) return null;
    return { mid: this.mid.toArray() as [number, number, number], thickness: this.line.scale.z };
  }

  /** smoke 用: 見えている輪の数 */
  get ringCount(): number {
    return this.rings.filter((r) => r.visible).length;
  }
}
