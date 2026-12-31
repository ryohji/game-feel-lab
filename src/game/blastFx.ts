// 爆発の見た目（PBI-28b）: 28a1/28a2（Blast。当たり・ダメージ・時刻）の上に重ねる 2 つの演出（層 swWeapon で爆発とまとめて ON/OFF）。当たり・時刻・位置は変えない（読むだけ）。
// - 予兆（telegraph）: 飛んでいる弾が今の敵の位置で着弾しそうな点の床に、爆風の届く半径の輪と、着弾に向けて縮む輪を出す。当たらない弾には出さない。近い着弾点はまとめる
// - 炸裂と爆風の輪（visual）: 炸裂の瞬間に中心で玉が膨らんで消え、破片が散り、床の輪が広がる。輪の外側の縁は Blast の front そのもの
//   （輪が届いた所で敵が動く）、遅れなし（BLAST.wave.speed = 0）の時は BLAST.visual.ringSpeed。玉と輪の時間はシミュレーションの step で進む = ヒットストップ中は当たり側と一緒に止まる
// 玉・輪は BLAST.visual.maxBursts 組のプールを使い回す（足りなければ一番古い組を替える）。新しい炸裂があるほど古い組を薄くして、重なっても真っ白にしない。
// 値はすべて tuning.ts の BLAST.telegraph / BLAST.visual（毎回読む）。
import * as THREE from 'three';
import { BLAST, HIT_SPARK, LOOP } from '../tuning';
import { layers } from '../engine/layers';
import { stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';
import { HitSparks } from './hitFeedback';
import type { Blast, BlastBurst } from './blast';
import { bodyReach, type Enemy } from './enemies';
import type { ShotPath } from './shotPath';

const LAYER = 'swWeapon';
const V = BLAST.visual;
const T = BLAST.telegraph;

/** 飛んでいる弾 1 発（MagicRapid / BowShot の flights） */
export interface Flight {
  x: number;
  z: number;
  dx: number;
  dz: number;
  traveled: number;
  /** 弾道（進める距離と、敵の体の高さを通るか。PBI-75b2a） */
  path: ShotPath;
  speed: number;
  hitRadius: number;
}

/** 着弾しそうな点。progress = 発射から着弾までの進み（0..1） */
export interface Landing {
  x: number;
  z: number;
  left: number;
  progress: number;
}

/** 床に寝かせた輪。頂点を書き換えて内径・外径を変える（毎フレーム geometry を作り直さない） */
export class FloorRing {
  readonly mesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;

  constructor(scene: THREE.Scene, private readonly segments: number, color: number, private readonly height: number) {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, side: THREE.DoubleSide, depthWrite: false });
    this.mesh = new THREE.Mesh(new THREE.RingGeometry(0, 1, segments, 1), mat);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.position.y = height;
    this.mesh.frustumCulled = false; // 頂点を書き換えるので境界球は当てにしない
    this.mesh.visible = false;
    scene.add(drapeOnStage(this.mesh));
  }

  show(x: number, z: number, outer: number, width: number, opacity: number): void {
    this.mesh.visible = outer > 0 && opacity > 0;
    if (!this.mesh.visible) return;
    const pos = this.mesh.geometry.attributes.position;
    const inner = Math.max(0, outer - width);
    for (let i = 0; i <= this.segments; i++) {
      const a = (i / this.segments) * Math.PI * 2;
      pos.setXY(i, Math.cos(a) * inner, Math.sin(a) * inner);
      pos.setXY(this.segments + 1 + i, Math.cos(a) * outer, Math.sin(a) * outer);
    }
    pos.needsUpdate = true;
    this.mesh.position.set(x, stageHeight(x, z) + this.height, z);
    this.mesh.material.opacity = opacity;
  }

  hide(): void {
    this.mesh.visible = false;
  }
}

interface Burst {
  burst: BlastBurst;
  /** 炸裂してからのシミュレーション時間（秒）、今の輪の半径（m）、端に着いてからの時間（秒） */
  age: number;
  front: number;
  faded: number;
}

export class BlastFx {
  /** 出した炸裂の累計（smoke 用） */
  shown = 0;
  private bursts: Burst[] = [];
  private readonly cores: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>[] = [];
  private readonly rings: FloorRing[] = [];
  private readonly marks: { edge: FloorRing; closing: FloorRing }[] = [];
  private landings: Landing[] = [];
  private readonly sparks: HitSparks;

  constructor(
    scene: THREE.Scene,
    private readonly blast: Blast,
    private readonly enemies: Enemy[],
    private readonly flights: () => Flight[],
  ) {
    const geo = new THREE.SphereGeometry(1, V.coreSegments, V.coreSegments);
    for (let i = 0; i < V.maxBursts; i++) {
      const core = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: V.coreColor, transparent: true, depthWrite: false }));
      core.visible = false;
      scene.add(core);
      this.cores.push(core);
      this.rings.push(new FloorRing(scene, V.ringSegments, V.ringColor, V.ringHeight));
    }
    for (let i = 0; i < T.maxMarks; i++) {
      this.marks.push({ edge: new FloorRing(scene, V.ringSegments, T.color, T.height), closing: new FloorRing(scene, V.ringSegments, T.color, T.height) });
    }
    this.sparks = new HitSparks(scene, false);
    blast.onBurst = (b) => this.start(b);
    layers.subscribe((id, on) => {
      if (!on && id === LAYER) this.clear();
    });
  }

  /** 出ている炸裂（古い順）と予兆（smoke 用） */
  get active(): readonly Burst[] {
    return this.bursts;
  }

  get telegraphs(): readonly Landing[] {
    return this.landings;
  }

  /** 今見えているメッシュの数（smoke 用） */
  get visible(): { cores: number; rings: number; marks: number } {
    return {
      cores: this.cores.filter((m) => m.visible).length,
      rings: this.rings.filter((r) => r.mesh.visible).length,
      marks: this.marks.filter((m) => m.edge.mesh.visible).length,
    };
  }

  private start(burst: BlastBurst): void {
    if (this.bursts.length >= V.maxBursts) this.bursts.shift();
    this.bursts.push({ burst, age: 0, front: 0, faded: 0 });
    this.shown++;
    this.sparks.emit({ x: burst.x, y: stageHeight(burst.x, burst.z) + V.coreHeight - HIT_SPARK.offsetY, z: burst.z }, V.sparkCount, V.sparkColor);
  }

  private clear(): void {
    this.bursts = [];
    this.sparks.clear();
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない）。blast.updateSim の直後に呼ぶ（同じ tick の front を写す） */
  updateSim(dt: number): void {
    if (this.bursts.length === 0) return;
    for (const b of this.bursts) {
      b.age += dt;
      if (b.front >= b.burst.radius) b.faded += dt;
      // 遅れあり: 広がっている間は当たり側の front、終わったら端まで
      else if (b.burst.speed > 0) b.front = this.blast.waves.includes(b.burst) ? b.burst.front : b.burst.radius;
      else b.front = Math.min(b.burst.radius, V.ringSpeed * b.age);
    }
    this.bursts = this.bursts.filter((b) => b.faded < V.ringFade || b.age < V.coreTime);
  }

  /** 描画ごと（実時間 dt は破片だけに使う）。freeze = smoke の撮影用に動きを止める */
  update(dt: number, freeze: boolean): void {
    this.sparks.update(freeze ? 0 : dt);
    for (let i = 0; i < V.maxBursts; i++) this.paintBurst(i);
    this.landings = this.blast.active ? this.predict() : [];
    this.marks.forEach((m, i) => {
      const l = this.landings[i];
      if (!l) { m.edge.hide(); m.closing.hide(); return; }
      m.edge.show(l.x, l.z, BLAST.radius, T.edgeWidth, T.opacity);
      m.closing.show(l.x, l.z, BLAST.radius * (1 - l.progress), T.closingWidth, T.opacity);
    });
  }

  private paintBurst(i: number): void {
    const b = this.bursts[i];
    const core = this.cores[i];
    if (!b) { core.visible = false; this.rings[i].hide(); return; }
    const dim = V.crowdDim ** (this.bursts.length - 1 - i);
    const k = V.coreTime > 0 ? b.age / V.coreTime : 1;
    core.visible = k < 1;
    if (core.visible) {
      core.position.set(b.burst.x, stageHeight(b.burst.x, b.burst.z) + V.coreHeight, b.burst.z);
      core.scale.setScalar(V.coreRadius * (V.coreStart + (1 - V.coreStart) * k));
      core.material.opacity = V.coreOpacity * dim * (1 - k * k);
    }
    const fade = V.ringFade > 0 ? Math.max(0, 1 - b.faded / V.ringFade) : b.faded > 0 ? 0 : 1;
    this.rings[i].show(b.burst.x, b.burst.z, b.front, V.ringWidth, V.ringOpacity * dim * fade);
  }

  /** 飛んでいる弾ごとに着弾しそうな点を出し、着弾が近い順に、近い点をまとめて maxMarks まで返す */
  private predict(): Landing[] {
    const all = this.flights().map((f) => this.landingOf(f)).filter((l): l is Landing => l !== null).sort((a, b) => a.left - b.left);
    const out: Landing[] = [];
    for (const l of all) {
      if (out.length >= T.maxMarks) break;
      if (out.every((o) => Math.hypot(o.x - l.x, o.z - l.z) > T.mergeDistance)) out.push(l);
    }
    return out;
  }

  /** 敵が今の位置から動かない時の着弾点。弾の判定（step ごとの線分が hitRadius 以内）と同じ刻みで数える */
  private landingOf(f: Flight): Landing | null {
    const step = f.speed * LOOP.fixedDt;
    const room = f.path.reach - f.traveled;
    if (step <= 0) return null;
    let left = Infinity;
    for (const e of this.enemies) {
      const ex = e.root.position.x - f.x;
      const ez = e.root.position.z - f.z;
      const along = ex * f.dx + ez * f.dz;
      const side = Math.abs(ex * f.dz - ez * f.dx);
      const hitR = f.hitRadius + bodyReach(e); // PBI-69a
      if (side > hitR) continue;
      const enter = along - Math.sqrt(hitR ** 2 - side ** 2);
      if (enter > room || along + hitR < 0) continue;
      let t = Math.max(0, Math.min(along, Math.ceil(enter / step) * step, room));
      // 坂では、触れる幅に入ってから体の高さを通るまで進める（層 OFF は入った所）
      const end = Math.min(room, 2 * along - enter);
      while (!f.path.touches(e, f.traveled + t) && t < end) t = Math.min(end, t + step);
      if (!f.path.touches(e, f.traveled + t)) continue;
      left = Math.min(left, t);
    }
    if (left === Infinity) return null;
    const total = f.traveled + left;
    return { x: f.x + f.dx * left, z: f.z + f.dz * left, left, progress: total > 0 ? f.traveled / total : 1 };
  }
}
