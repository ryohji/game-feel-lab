// レーザーの焦げ跡（PBI-27c。層 swWeapon）: 照射中、ビームの真下の地面に細長い跡を gap m おきに残す。熾火の色から焦げ色へ冷め、life 秒で薄れて消える。
// 跡は max 個まで（超えたら古い順に消す）。全部の跡を 1 つの形状にまとめて描く（描画 1 回）。値はすべて tuning.ts の LASER_FX.scorch / LASER_SWEEP。
import * as THREE from 'three';
import { LASER_FX, LASER_SWEEP as L, STAGE } from '../tuning';
import type { LaserSweep } from './laserSweep';
import { angleDiff } from './softAim';
import { drawnHeight, stageOn } from './stage';
import { currentWeapon } from '../weapons';

const S = LASER_FX.scorch;

/** 跡 1 本: 撃った時のプレイヤー中心 (x, z) とビームの向き（数学平面のラジアン） */
interface Mark {
  x: number;
  z: number;
  angle: number;
  /** その時のビームの長さ（m。坂では地面に当たる所まで。PBI-75b2a） */
  length: number;
  age: number;
}

/** 跡 1 本の頂点: 長さ方向の列（両端 = 透明）× 幅方向 3 点（両脇 = 透明）。列は平らな床なら 4、起伏の上では STAGE.drape.cell おきに足して面に沿わせる（PBI-75b1a） */
const ACROSS = 3;

/** 列の位置（根元からの距離 m）と濃さ（0..1） */
function columns(on: boolean): { d: number; k: number }[] {
  const ends = [0, S.endFade, L.range - S.endFade, L.range];
  const out = [{ d: 0, k: 0 }];
  for (let i = 1; i < ends.length; i++) {
    const [d0, d1, k0, k1] = [ends[i - 1], ends[i], i === 1 ? 0 : 1, i === ends.length - 1 ? 0 : 1];
    const n = on ? Math.max(1, Math.ceil((d1 - d0) / STAGE.drape.cell)) : 1;
    for (let j = 1; j < n; j++) out.push({ d: d0 + ((d1 - d0) * j) / n, k: k0 + ((k1 - k0) * j) / n });
    out.push({ d: d1, k: k1 });
  }
  return out;
}

export class LaserScorch {
  /** 残した跡の累計（smoke 用） */
  stamped = 0;
  private readonly marks: Mark[] = [];
  /** 今の照射で最後に跡を残した位置（null = 照射していない） */
  private last: Mark | null = null;
  private beam = 0;
  private readonly geo = new THREE.BufferGeometry();
  private pos = new Float32Array(0);
  private col = new Float32Array(0);
  private cols = columns(false);
  private draped = false;
  private readonly mesh: THREE.Mesh;
  private readonly hot = new THREE.Color();
  private readonly burnt = new THREE.Color();
  private readonly now = new THREE.Color();

  constructor(scene: THREE.Scene, private readonly laser: LaserSweep, private readonly origin: THREE.Vector3) {
    this.allocate(false);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /** 頂点の入れ物とつなぎ方（draped = 起伏に沿わせる列の数） */
  private allocate(draped: boolean): void {
    this.geo.dispose();
    this.draped = draped;
    this.cols = columns(draped);
    const along = this.cols.length;
    const verts = along * ACROSS;
    this.pos = new Float32Array(S.max * verts * 3);
    this.col = new Float32Array(S.max * verts * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let m = 0; m < S.max; m++) {
      for (let i = 0; i < along - 1; i++) {
        for (let j = 0; j < ACROSS - 1; j++) {
          const a = m * verts + i * ACROSS + j;
          const b = a + ACROSS;
          idx.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    this.geo.setIndex(idx);
  }

  /** 残っている跡の数 */
  get active(): number {
    return this.marks.length;
  }

  clear(): void {
    this.marks.length = 0;
    this.last = null;
    this.mesh.visible = false;
  }

  /** 描画ごと（実時間 dt。層 ON の間だけ LaserFx が呼ぶ） */
  update(dt: number): void {
    for (const m of this.marks) m.age += dt;
    while (this.marks.length && this.marks[0].age >= S.life) this.marks.shift();
    this.follow();
    this.rebuild();
  }

  /** 照射中: 最後の跡からビームの先か根元が gap m 動くごとに跡を足す（速い薙ぎでも間を埋める）。動かない間は真下の跡を冷まさない */
  private follow(): void {
    // 武器を替えた直後（ヒットストップで照射がまだ止まっていない間）は残さない
    if (!this.laser.isFiring || !currentWeapon().laserBeam) {
      this.last = null;
      return;
    }
    const to: Mark = { x: this.origin.x, z: this.origin.z, angle: this.laser.angle, length: this.laser.length, age: 0 };
    const from = this.last;
    if (!from || this.beam !== this.laser.fired) {
      this.beam = this.laser.fired;
      this.add(to);
      return;
    }
    const turn = angleDiff(from.angle, to.angle);
    const moved = Math.hypot(to.x - from.x, to.z - from.z) + Math.abs(turn) * (L.forward + L.range);
    const n = Math.floor(moved / S.gap);
    if (n === 0) {
      from.age = 0;
      return;
    }
    // 1 フレームで max 本を超えて動いたら新しい側だけ残す
    for (let i = Math.max(1, n - S.max + 1); i <= n; i++) {
      const t = (i * S.gap) / moved;
      this.add({ x: from.x + (to.x - from.x) * t, z: from.z + (to.z - from.z) * t, angle: from.angle + turn * t, length: from.length + (to.length - from.length) * t, age: 0 });
    }
  }

  private add(m: Mark): void {
    if (this.marks.length >= S.max) this.marks.shift();
    this.marks.push(m);
    this.last = m;
    this.stamped++;
  }

  private rebuild(): void {
    this.mesh.visible = this.marks.length > 0;
    if (!this.mesh.visible) return;
    const on = stageOn();
    if (on !== this.draped) this.allocate(on);
    const lift = S.y + (on ? STAGE.drape.lift : 0);
    const along = this.cols.length;
    this.hot.set(S.hotColor);
    this.burnt.set(S.color);
    this.marks.forEach((m, k) => {
      const dx = Math.cos(m.angle);
      const dz = -Math.sin(m.angle);
      this.now.lerpColors(this.hot, this.burnt, Math.min(1, m.age / S.coolTime));
      const alpha = S.opacity * Math.min(1, (S.life - m.age) / Math.min(S.fadeTime, S.life));
      for (let i = 0; i < along; i++) {
        const d = L.forward + this.cols[i].d * (m.length / L.range);
        for (let j = 0; j < ACROSS; j++) {
          const w = (j - 1) * (S.width / 2);
          const v = (k * along + i) * ACROSS + j;
          const x = m.x + dx * d - dz * w;
          const z = m.z + dz * d + dx * w;
          this.pos.set([x, drawnHeight(x, z) + lift, z], v * 3);
          this.col.set([this.now.r, this.now.g, this.now.b, j === 1 ? alpha * this.cols[i].k : 0], v * 4);
        }
      }
    });
    this.geo.setDrawRange(0, this.marks.length * (along - 1) * (ACROSS - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}
