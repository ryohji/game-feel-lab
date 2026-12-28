// 鞭の見せ方（PBI-17a2。層 swWeapon）: しなる形 + 先端の光 + 短い残像。
// 振りの途中、根元（WHIP.handleOffset）から先端（判定の半径）までを WHIP_FX.segments 本の節でつなぎ、
// 各節の角度は combat.whipPose（判定と同じ遅れの式）から取る。先端ほど遅れて追うので曲線に見え、whipLag = 0 ならまっすぐ。
// 層 OFF・鞭以外・振っていない間は何も出さず、武器メッシュ（S028 の仮の見た目）をそのまま見せる。
// 曲がりの深さは見た目だけの係数 WHIP_VISUAL.curveVisualMul（PBI-17b3）。値はすべて tuning.ts の WHIP / WHIP_FX / WHIP_VISUAL。
import * as THREE from 'three';
import { WHIP, WHIP_FX as F, WHIP_VISUAL } from '../tuning';
import { layers } from '../engine/layers';
import { liftOver } from './weaponLift';

export interface WhipPose {
  radius: number;
  inner: number;
  angleAt: (d: number) => number;
}

interface TipSample {
  pos: THREE.Vector3;
  age: number;
}

const LAYER = 'swWeapon';
const RAD2DEG = 180 / Math.PI;

export class WhipFx {
  /** 節と先端の光を置く組（回転軸と同じ親・同じ位置。角度は rotation.y と同じ向き） */
  private readonly group = new THREE.Group();
  private readonly segs: THREE.Mesh[] = [];
  private readonly segMat: THREE.MeshStandardMaterial;
  private readonly tip: THREE.Mesh;
  private readonly tipMat: THREE.MeshBasicMaterial;
  private readonly ghosts: THREE.Mesh[] = [];
  private samples: TipSample[] = [];
  private readonly pts: THREE.Vector3[] = [];
  private readonly tmp = new THREE.Vector3();
  /** いま鞭の見た目を出しているか（汎用の軌跡を止める判定にも使う） */
  active = false;
  /** 根元・先端の角度（度）と差（根元 − 先端。smoke 用） */
  rootDeg = 0;
  tipDeg = 0;
  bendDeg = 0;

  constructor(scene: THREE.Scene, private readonly pivot: THREE.Object3D, private readonly weaponMesh: () => THREE.Object3D,
    private readonly pose: () => WhipPose | null) {
    const unit = new THREE.BoxGeometry(1, 1, 1);
    this.segMat = new THREE.MeshStandardMaterial({ color: WHIP.color });
    for (let i = 0; i < F.segments; i++) {
      const m = new THREE.Mesh(unit, this.segMat);
      this.segs.push(m);
      this.group.add(m);
    }
    for (let i = 0; i <= F.segments; i++) this.pts.push(new THREE.Vector3());
    const ball = new THREE.SphereGeometry(1, F.tipDetail, F.tipDetail);
    this.tipMat = new THREE.MeshBasicMaterial({ color: F.tipColor, transparent: true, depthWrite: false });
    this.tip = new THREE.Mesh(ball, this.tipMat);
    this.group.add(this.tip);
    for (let i = 0; i < F.trailMax; i++) {
      const g = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color: F.tipColor, transparent: true, depthWrite: false }));
      g.visible = false;
      this.ghosts.push(g);
      scene.add(g);
    }
    this.group.visible = false;
    pivot.parent?.add(this.group);
  }

  /** 鞭本体（仮の直線メッシュ・しなりの節と先端の光）を隠しているか（PBI-17b4。smoke 用） */
  bodyHidden = false;

  /** PBI-17b4: 絡む線を張っている間は本体を隠す（update の後に毎フレーム呼ぶ。false なら update の決めた見た目のまま） */
  hideBody(hide: boolean): void {
    this.bodyHidden = hide;
    if (!hide) return;
    this.weaponMesh().visible = false;
    this.group.visible = false;
  }

  /** 描画フレームごと（実時間 dt）。freeze 中は残像を加齢しない */
  update(dt: number, freeze = false): void {
    const on = layers.isOn(LAYER);
    const pose = on && this.pivot.visible ? this.pose() : null;
    this.active = !!pose;
    this.weaponMesh().visible = !this.active;
    this.group.visible = this.active;
    if (!on) this.samples.length = 0;
    if (!freeze) for (const s of this.samples) s.age += dt;
    this.samples = this.samples.filter((s) => s.age < F.trailLife);
    if (pose) {
      if (this.pivot.parent && this.group.parent !== this.pivot.parent) this.pivot.parent.add(this.group);
      this.group.position.copy(this.pivot.position);
      this.layout(pose);
      if (!freeze && F.trailLife > 0) {
        this.tip.getWorldPosition(this.tmp);
        this.samples.push({ pos: this.tmp.clone(), age: 0 });
        while (this.samples.length > F.trailMax) this.samples.shift();
      }
    }
    this.drawGhosts();
  }

  /** 節を根元から先端へ並べ、先端に光を置く */
  private layout(pose: WhipPose): void {
    const n = this.segs.length;
    const h = WHIP.handleOffset;
    // PBI-17b3: 根元の角度からの遅れを見た目だけ curveVisualMul 倍（1 = 判定と同じ曲がり）
    const a0 = pose.angleAt(h);
    const mul = WHIP_VISUAL.curveVisualMul;
    for (let i = 0; i <= n; i++) {
      const d = h + ((pose.radius - h) * i) / n;
      const a = a0 + (pose.angleAt(d) - a0) * mul;
      const [x, z] = [d * Math.cos(a), -d * Math.sin(a)];
      const o = this.pivot.getWorldPosition(this.tmp);
      this.pts[i].set(x, liftOver(o.x + x, o.y, o.z + z, i === n ? F.tipRadius : F.thickness / 2), z); // PBI-75b3: 坂では節ごとに地面の上へ
      if (i === 0) this.rootDeg = a * RAD2DEG;
      if (i === n) this.tipDeg = a * RAD2DEG;
    }
    this.bendDeg = this.rootDeg - this.tipDeg;
    for (let i = 0; i < n; i++) {
      const p = this.pts[i];
      const q = this.pts[i + 1];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const dy = q.y - p.y;
      const len = Math.max(Math.hypot(dx, dy, dz), F.minSegment) + F.overlap;
      const w = F.rootWidth + ((F.tipWidth - F.rootWidth) * (i + 0.5)) / n;
      const m = this.segs[i];
      m.position.set((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2);
      m.rotation.set(0, Math.atan2(-dz, dx), Math.atan2(dy, Math.hypot(dx, dz)), 'YZX');
      m.scale.set(len, F.thickness, w);
    }
    this.tip.position.copy(this.pts[n]);
    this.tip.scale.setScalar(F.tipRadius);
    this.tipMat.opacity = F.tipAlpha;
    this.tip.visible = F.tipAlpha > 0;
  }

  /** 先端の残像（古いほど薄く小さく） */
  private drawGhosts(): void {
    const life = Math.max(F.trailLife, Number.EPSILON);
    this.ghosts.forEach((g, i) => {
      const s = this.samples[i];
      g.visible = !!s && F.tipAlpha > 0;
      if (!s) return;
      const r = Math.min(1, s.age / life);
      (g.material as THREE.MeshBasicMaterial).opacity = F.trailAlpha * F.tipAlpha * Math.pow(1 - r, F.trailFadePower);
      g.position.copy(s.pos);
      g.scale.setScalar(F.tipRadius * (1 + (F.trailMinScale - 1) * r));
    });
  }

  /** smoke 用: 見えている残像の数 */
  get ghostCount(): number {
    return this.ghosts.filter((g) => g.visible).length;
  }

  /** smoke 用: 先端の光の不透明度（見えていなければ 0） */
  get tipGlow(): number {
    return this.active && this.tip.visible ? this.tipMat.opacity : 0;
  }

  /** smoke 用: 根元・中ほど・先端のワールド座標（見えていなければ null） */
  debugPoints(): Record<string, [number, number, number] | null> {
    const n = this.segs.length;
    const at = (i: number): [number, number, number] | null => {
      if (!this.active) return null;
      this.group.updateMatrixWorld();
      return this.group.localToWorld(this.tmp.copy(this.pts[i])).toArray() as [number, number, number];
    };
    return { root: at(0), mid: at(Math.round(n / 2)), tip: at(n) };
  }
}
