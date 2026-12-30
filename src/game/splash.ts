// 浅瀬の水しぶき（PBI-75e1a2。層 swStage、値は STAGE.splash、範囲は pace.ts の riverAt）: 歩き・踏み切り・着地・突撃（回避などの速い移動も）で、水の粒と、水面を広がる輪を出す。見た目だけ。
// - step は体の移動が済んだ tick ごと（出す所を決める）、update は描画ごと（粒と輪を動かす。ヒットストップ中も進む）。
// - 物は川のあるステージを初めて開いた時に作る。ばらつきは自前の種つき乱数（以後の Math.random の列をずらさない）。
import * as THREE from 'three';
import { onJump, onLand } from '../engine/events';
import { layers } from '../engine/layers';
import { seededRandom } from '../engine/rng';
import { INPUT_TAPE, STAGE, type River } from '../tuning';
import { riverAt } from './pace';
import { riverEdge } from './river';
import { stageHeight, stageOn } from './stage';
import { KIND, watchStage } from './stageKind';

const S = STAGE.splash;
export type SplashKind = keyof typeof S.kinds;
interface Drop { pos: THREE.Vector3; vel: THREE.Vector3; size: number; age: number; life: number }
interface Ring { x: number; z: number; end: number; phase: number; age: number; alive: boolean }
interface Foot { root: THREE.Object3D; scale: number; x: number; z: number; run: number }

const Z = new THREE.Vector3(0, 0, 1);
const EDGES = 3; // 輪の頂点の列: 内側（透明）・真ん中・外側（透明）

export class Splash {
  /** 種類ごとに粒を出した回数（smoke 用。enemy = そのうち敵の分） */
  readonly count: Record<SplashKind | 'enemy', number> = { walk: 0, jump: 0, land: 0, rush: 0, enemy: 0 };
  /** 出した粒の累計・見えている粒と輪の数 */
  emitted = 0;
  activeDrops = 0;
  activeRings = 0;
  private readonly rand = seededRandom(INPUT_TAPE.seed);
  private readonly feet: Foot[];
  private readonly drops: Drop[] = [];
  private readonly rings: Ring[] = [];
  private nextDrop = 0;
  private nextRing = 0;
  private group: THREE.Group | null = null;
  private dropMesh!: THREE.InstancedMesh;
  private ringGeo!: THREE.BufferGeometry;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();

  /** startStage の後に作る。enemies の粒は S.enemyScale 倍 */
  constructor(private readonly scene: THREE.Scene, player: { id: string; root: THREE.Object3D }, enemies: readonly { root: THREE.Object3D }[]) {
    const foot = (root: THREE.Object3D, scale: number): Foot => ({ root, scale, x: root.position.x, z: root.position.z, run: 0 });
    this.feet = [foot(player.root, 1), ...enemies.map((e) => foot(e.root, S.enemyScale))];
    const at = (kind: SplashKind) => ({ entityId, speed }: { entityId: string; speed: number }): void => {
      const p = player.root.position;
      if (entityId === player.id) this.emit(kind, p.x, p.z, 0, 0, Math.min(S.maxPower, speed / S.powerSpeed));
    };
    onJump(at('jump'));
    onLand(at('land'));
    layers.subscribe((id) => { if (id === 'swStage') this.sync(); });
    watchStage(() => () => this.sync());
    this.sync();
  }

  /** 1 tick ごと（体の移動が済んだ後）: 浅瀬を進んだ距離で出す */
  step(dt: number): void {
    if (!stageOn() || !KIND.slow?.river) return;
    for (const f of this.feet) {
      const { x, y, z } = f.root.position;
      const [dx, dz] = [x - f.x, z - f.z];
      const move = Math.hypot(dx, dz);
      f.x = x;
      f.z = z;
      // 水の外・宙にいる間・位置の置き直しは数えない。水に入った最初の一歩はすぐ出す
      if (!riverAt(x, z) || y - stageHeight(x, z) > S.touch) { f.run = Infinity; continue; }
      if (move > STAGE.cliff.maxMove || move === 0) continue;
      const kind = move / dt >= S.rushSpeed ? 'rush' : 'walk';
      f.run += move;
      if (f.run < S.kinds[kind].spacing) continue;
      f.run = 0;
      this.emit(kind, x, z, dx / move, dz / move, f.scale);
      if (f.scale !== 1) this.count.enemy++;
    }
  }

  /** (x, z) が浅瀬なら出す。(dx, dz) = 進む向き（0, 0 = その場）、power = 粒の数の倍率 */
  private emit(kind: SplashKind, x: number, z: number, dx: number, dz: number, power: number): void {
    const river = riverAt(x, z);
    if (!river || !this.group) return;
    const k = S.kinds[kind];
    const n = Math.max(1, Math.round(k.drops * power));
    const between = ([lo, hi]: readonly [number, number]): number => lo + (hi - lo) * this.rand();
    const ahead = Math.atan2(dz, dx);
    this.count[kind]++;
    this.emitted += n;
    for (let i = 0; i < n; i++) {
      // 進む向きの左右へ交互に、spread の幅で散らす（spread = 90° で全方向）
      const a = ahead + (i % 2 ? 1 : -1) * Math.PI / 2 + (2 * this.rand() - 1) * THREE.MathUtils.degToRad(k.spreadDeg);
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const out = between(k.out);
      const d = this.drops[this.nextDrop];
      this.nextDrop = (this.nextDrop + 1) % this.drops.length;
      d.pos.set(x + c * S.radius, stageHeight(x, z) + STAGE.slow.lift, z + s * S.radius);
      if (riverEdge(river, d.pos.x, d.pos.z) > 0) d.pos.set(x, d.pos.y, z); // 岸からは湧かせない
      d.vel.set(c * out + dx * k.along, between(k.up), s * out + dz * k.along);
      d.size = between(S.size);
      d.age = 0;
      d.life = S.life;
    }
    if ((this.count[kind] - 1) % k.ringEvery) return;
    const r = this.rings[this.nextRing];
    this.nextRing = (this.nextRing + 1) % this.rings.length;
    Object.assign(r, { x, z, end: k.ring, phase: this.rand() * Math.PI * 2, age: 0, alive: true });
  }

  /** 描画ごと: 実時間 dt（秒）。freeze 中は進めない */
  update(dt: number, freeze = false): void {
    const river = KIND.slow?.river;
    if (freeze || !this.group?.visible || !river) return;
    this.activeDrops = 0;
    for (const d of this.drops) {
      if (d.age >= d.life) continue;
      d.age += dt;
      d.vel.y -= S.gravity * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < stageHeight(d.pos.x, d.pos.z)) d.age = d.life; // 水面・岸に落ちたら消える
      if (d.age >= d.life) continue;
      const w = d.size * Math.sqrt(1 - d.age / d.life);
      const speed = d.vel.length();
      this.q.setFromUnitVectors(Z, this.v.copy(d.vel).divideScalar(speed || 1));
      this.m.compose(d.pos, this.q, this.s.set(w, w, w * (1 + speed * S.stretch)));
      this.dropMesh.setMatrixAt(this.activeDrops++, this.m);
    }
    this.dropMesh.count = this.activeDrops;
    this.dropMesh.instanceMatrix.needsUpdate = true;
    this.updateRings(dt, river);
  }

  private updateRings(dt: number, river: River): void {
    const pos = this.ringGeo.getAttribute('position') as THREE.BufferAttribute;
    const col = this.ringGeo.getAttribute('color') as THREE.BufferAttribute;
    const n = S.ring.segments;
    this.activeRings = 0;
    for (const r of this.rings) {
      if (!r.alive) continue;
      r.age += dt;
      const t = r.age / S.ring.life;
      if (t >= 1) { r.alive = false; continue; }
      const mid = S.radius + (r.end - S.radius) * (1 - (1 - t) ** 2);
      const base = this.activeRings++ * (n + 1) * EDGES;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const broken = 1 - S.ring.gaps * (0.5 + 0.5 * Math.sin(a * S.ring.lobes + r.phase));
        const wavy = mid * (1 + S.ring.wobble * Math.sin(a * (S.ring.lobes - 2) - r.phase));
        for (let e = 0; e < EDGES; e++) {
          const d = wavy + (e - 1) * S.ring.half;
          const [x, z] = [r.x + Math.cos(a) * d, r.z + Math.sin(a) * d];
          const wet = THREE.MathUtils.clamp(-riverEdge(river, x, z) / S.ring.half, 0, 1); // 水際で消える（岸には出ない）
          const at = base + i * EDGES + e;
          pos.setXYZ(at, x, stageHeight(x, z) + S.ring.lift, z);
          col.setW(at, e === 1 ? S.ring.alpha * (1 - t) * wet * broken : 0);
        }
      }
    }
    this.ringGeo.setDrawRange(0, this.activeRings * n * (EDGES - 1) * 6);
    pos.needsUpdate = col.needsUpdate = true;
  }

  /** 層・ステージの切替: 出ている物を消し、川があれば（初めてなら作って）見せる */
  private sync(): void {
    const show = stageOn() && !!KIND.slow?.river;
    if (show && !this.group) this.build();
    for (const f of this.feet) { f.x = f.root.position.x; f.z = f.root.position.z; f.run = Infinity; }
    for (const d of this.drops) d.age = d.life;
    for (const r of this.rings) r.alive = false;
    this.activeDrops = this.activeRings = 0;
    if (!this.group) return;
    this.group.visible = show;
    this.dropMesh.count = 0;
    this.ringGeo.setDrawRange(0, 0);
  }

  private build(): void {
    const river = KIND.slow!.river!;
    for (let i = 0; i < S.maxDrops; i++) this.drops.push({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), size: 0, age: 0, life: 0 });
    for (let i = 0; i < S.maxRings; i++) this.rings.push({ x: 0, z: 0, end: 0, phase: 0, age: 0, alive: false });
    this.dropMesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.5), new THREE.MeshBasicMaterial({ color: S.color, transparent: true, opacity: S.alpha }), S.maxDrops);
    const n = S.ring.segments;
    const verts = S.maxRings * (n + 1) * EDGES;
    const index: number[] = [];
    for (let r = 0; r < S.maxRings; r++) for (let i = 0; i < n; i++) for (let e = 0; e < EDGES - 1; e++) {
      const a = (r * (n + 1) + i) * EDGES + e;
      index.push(a, a + EDGES, a + 1, a + 1, a + EDGES, a + EDGES + 1);
    }
    const c = new THREE.Color(river.foamColor);
    const colors = new Float32Array(verts * 4);
    for (let i = 0; i < verts; i++) c.toArray(colors, i * 4);
    this.ringGeo = new THREE.BufferGeometry();
    this.ringGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    this.ringGeo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
    this.ringGeo.setIndex(index);
    const rings = new THREE.Mesh(this.ringGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    this.group = new THREE.Group();
    this.group.name = 'splash';
    this.group.add(rings, this.dropMesh);
    for (const o of this.group.children) o.frustumCulled = false; // 位置は中身が持つ
    this.scene.add(this.group);
  }
}
