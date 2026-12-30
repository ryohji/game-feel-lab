// ぬかるみの泥はね（PBI-75e1b2。層 swStage、値は STAGE.mudSplash、範囲は pace.ts の mudAt）: 歩き・踏み切り・着地・突撃（回避などの速い移動も）で、重いかたまりが低く飛び、落ちた所と足元に跡が残る。見た目だけ。
// 水しぶき splash.ts と違い、粒は伸びも透けもせず、輪は広がらず、跡がしばらく残ってから沈む。step・update の呼び方、作る時、乱数は splash.ts と同じ。
import * as THREE from 'three';
import { layers } from '../engine/layers';
import { seededRandom } from '../engine/rng';
import { INPUT_TAPE, STAGE } from '../tuning';
import { Footfall } from './footfall';
import { mudAt } from './pace';
import { stageHeight, stageOn } from './stage';
import { KIND, watchStage } from './stageKind';

const S = STAGE.mudSplash;
export type MudKind = keyof typeof S.kinds;
interface Clod { pos: THREE.Vector3; vel: THREE.Vector3; turn: number; size: number; age: number; alive: boolean }
/** 地面の跡: q = 地面の傾きと向き、wide・long = 半分の幅と長さ */
interface Mark { pos: THREE.Vector3; q: THREE.Quaternion; wide: number; long: number; age: number; alive: boolean }

const Y = new THREE.Vector3(0, 1, 0);

export class MudSplash {
  /** 種類ごとに泥を出した回数（smoke 用。enemy = そのうち敵の分） */
  readonly count: Record<MudKind | 'enemy', number> = { walk: 0, jump: 0, land: 0, rush: 0, enemy: 0 };
  /** 出したかたまりの累計・見えているかたまりと跡の数 */
  emitted = 0;
  activeDrops = 0;
  activeMarks = 0;
  private readonly rand = seededRandom(INPUT_TAPE.seed);
  private readonly feet: Footfall;
  private readonly clods: Clod[] = [];
  private readonly marks: Mark[] = [];
  private nextClod = 0;
  private nextMark = 0;
  private side = 1;
  private group: THREE.Group | null = null;
  private clodMesh!: THREE.InstancedMesh;
  private markMesh!: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  /** startStage の後に作る */
  constructor(private readonly scene: THREE.Scene, player: { id: string; root: THREE.Object3D }, enemies: readonly { root: THREE.Object3D }[]) {
    this.feet = new Footfall(S, player, enemies, (...a) => this.emit(...a));
    layers.subscribe((id) => { if (id === 'swStage') this.sync(); });
    watchStage(() => () => this.sync());
    this.sync();
  }

  step(dt: number): void {
    if (!stageOn() || !KIND.slow?.mud) return;
    this.feet.step(dt, mudAt, () => this.count.enemy++);
  }

  private emit(kind: MudKind, x: number, z: number, dx: number, dz: number, power: number): void {
    if (!this.group || !mudAt(x, z)) return;
    const k = S.kinds[kind];
    const n = Math.max(1, Math.round(k.drops * power));
    const between = ([lo, hi]: readonly [number, number]): number => lo + (hi - lo) * this.rand();
    const ahead = Math.atan2(dz, dx);
    this.count[kind]++;
    this.emitted += n;
    for (let i = 0; i < n; i++) {
      const a = ahead + (i % 2 ? 1 : -1) * Math.PI / 2 + (2 * this.rand() - 1) * THREE.MathUtils.degToRad(k.spreadDeg);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const out = between(k.out);
      const d = this.clods[this.nextClod];
      this.nextClod = (this.nextClod + 1) % this.clods.length;
      const [px, pz] = [x + c * S.radius, z + s * S.radius];
      const wet = mudAt(px, pz); // 泥の外からは湧かせない
      d.pos.set(wet ? px : x, 0, wet ? pz : z);
      d.pos.y = stageHeight(d.pos.x, d.pos.z) + STAGE.slow.lift;
      d.vel.set(c * out + dx * k.along, between(k.up), s * out + dz * k.along);
      Object.assign(d, { size: between(S.size), turn: this.rand() * Math.PI * 2, age: 0, alive: true });
    }
    // 足跡: 進む時は左右交互、その場なら丸く 1 つ
    const moving = dx !== 0 || dz !== 0;
    this.side = -this.side;
    const off = moving ? S.mark.side * this.side : 0;
    this.mark(x - dz * off, z + dx * off, ahead, S.mark.print * k.mark, moving ? S.mark.long : 1);
  }

  private mark(x: number, z: number, angle: number, wide: number, long: number): void {
    const r = this.marks[this.nextMark];
    this.nextMark = (this.nextMark + 1) % this.marks.length;
    const e = S.mark.probe;
    this.v.set(stageHeight(x - e, z) - stageHeight(x + e, z), 2 * e, stageHeight(x, z - e) - stageHeight(x, z + e)).normalize();
    r.q.setFromUnitVectors(Y, this.v).multiply(this.q.setFromAxisAngle(Y, -angle));
    r.pos.set(x, stageHeight(x, z) + S.mark.lift, z);
    Object.assign(r, { wide, long: wide * long, age: 0, alive: true });
  }

  /** 描画ごと: 実時間 dt（秒）。freeze 中は進めない */
  update(dt: number, freeze = false): void {
    if (freeze || !this.group?.visible) return;
    this.activeDrops = this.activeMarks = 0;
    for (const [i, d] of this.clods.entries()) {
      if (!d.alive) continue;
      d.age += dt;
      d.vel.y -= S.gravity * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < stageHeight(d.pos.x, d.pos.z)) {
        d.alive = false;
        this.mark(d.pos.x, d.pos.z, d.turn, d.size * S.mark.splat, 1);
      } else if (d.age >= S.life) d.alive = false;
      if (!d.alive) continue;
      this.m.compose(d.pos, this.q.setFromAxisAngle(Y, d.turn), this.s.setScalar(d.size));
      this.clodMesh.setMatrixAt(this.activeDrops, this.m);
      this.clodMesh.setColorAt(this.activeDrops++, this.colors[i % this.colors.length]);
    }
    for (const r of this.marks) {
      if (!r.alive) continue;
      r.age += dt;
      const t = r.age / S.mark.life;
      if (t >= 1) { r.alive = false; continue; }
      const w = 1 - THREE.MathUtils.smoothstep(t, S.mark.sink, 1); // 泥が戻るように縮んで消える
      this.m.compose(r.pos, r.q, this.s.set(r.long * w, 1, r.wide * w));
      this.markMesh.setMatrixAt(this.activeMarks++, this.m);
    }
    this.clodMesh.count = this.activeDrops;
    this.markMesh.count = this.activeMarks;
    this.clodMesh.instanceMatrix.needsUpdate = this.markMesh.instanceMatrix.needsUpdate = true;
    if (this.clodMesh.instanceColor) this.clodMesh.instanceColor.needsUpdate = true;
  }

  /** 層・ステージの切替: 出ている物を消し、泥があれば（初めてなら作って）見せる */
  private sync(): void {
    const show = stageOn() && !!KIND.slow?.mud;
    if (show && !this.group) this.build();
    this.feet.reset();
    for (const o of [...this.clods, ...this.marks]) o.alive = false;
    this.activeDrops = this.activeMarks = 0;
    if (!this.group) return;
    this.group.visible = show;
    this.clodMesh.count = this.markMesh.count = 0;
  }

  private colors: THREE.Color[] = [];

  private build(): void {
    const mud = KIND.slow!.mud!;
    this.colors = mud.clodColors.map((c) => new THREE.Color(c));
    for (let i = 0; i < S.maxDrops; i++) this.clods.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), turn: 0, size: 0, age: 0, alive: false });
    for (let i = 0; i < S.maxMarks; i++) this.marks.push({ pos: new THREE.Vector3(), q: new THREE.Quaternion(), wide: 0, long: 0, age: 0, alive: false });
    this.clodMesh = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.5), new THREE.MeshLambertMaterial(), S.maxDrops);
    const disc = new THREE.CircleGeometry(1, S.mark.sides).rotateX(-Math.PI / 2);
    this.markMesh = new THREE.InstancedMesh(disc, new THREE.MeshBasicMaterial({ color: mud.markColor, transparent: true, depthWrite: false }), S.maxMarks);
    this.markMesh.renderOrder = -1; // 影・予兆の輪より先に描く（上に重ならない）
    this.group = new THREE.Group();
    this.group.name = 'mudSplash';
    this.group.add(this.markMesh, this.clodMesh);
    for (const o of this.group.children) o.frustumCulled = false; // 位置は中身が持つ
    this.scene.add(this.group);
  }
}
