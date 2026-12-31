// 雷撃の連鎖の見た目と手応え（PBI-30b。層 swWeapon）: 当たりは lightningChain.ts。
// - 稲妻: 前の敵の胴から次の敵の胴へ、折れ曲がった光る線が伸びる。着いたら flash 秒で細くなって消える（rejagSteps ごとに折れ方が変わる）
// - 着いた所の玉と、短い止め（1 段ごと）
// 時間はシミュレーションの step で進む = ヒットストップ中は光ったまま止まる。乱数は自前の列。値は LIGHTNING_CHAIN.fx（毎回読む）。
import * as THREE from 'three';
import { LIGHTNING_CHAIN } from '../tuning';
import { layers } from '../engine/layers';
import { seededRandom } from '../engine/rng';
import { bodyHeight } from './enemies';
import type { ChainEnd, ChainLink, LightningChain } from './lightningChain';
import { Spans } from './spans';

const F = LIGHTNING_CHAIN.fx;
const LAYER = 'swWeapon';
const UP = new THREE.Vector3(0, 1, 0);

interface Arc {
  core: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  glow: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  link: ChainLink | null;
  /** 着いてからのシミュレーション時間（秒。着くまで -1）と、折れ方を変えてからの step */
  age: number;
  sinceJag: number;
  /** 途中の点の横・上へのずれ（-1..1） */
  readonly bends: { side: number; up: number }[];
}

export class LightningChainFx {
  /** 足した止めの step の累計（確認用） */
  stops = 0;
  private readonly arcs: Arc[];
  private readonly rand = seededRandom(F.seed);
  private readonly spans = new Spans();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly points = Array.from({ length: F.segments + 1 }, () => new THREE.Vector3());

  constructor(scene: THREE.Scene, chain: LightningChain, private readonly hitStop: (steps: number) => void) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const sphere = new THREE.SphereGeometry(1, F.ball.segments, F.ball.segments);
    const mat = (color: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    const line = (color: number, order: number): Arc['core'] => {
      const mesh = new THREE.InstancedMesh(box, mat(color), F.segments);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    };
    this.arcs = Array.from({ length: F.maxArcs }, () => {
      const arc: Arc = { glow: line(F.glowColor, 1), core: line(F.coreColor, 2), ball: new THREE.Mesh(sphere, mat(F.ball.color)), link: null, age: -1, sinceJag: 0, bends: Array.from({ length: F.segments + 1 }, () => ({ side: 0, up: 0 })) };
      arc.ball.visible = false;
      scene.add(arc.ball);
      return arc;
    });
    chain.onLaunch = (k) => this.launch(k);
    chain.onDrop = (k) => { const arc = this.arcs.find((o) => o.link === k); if (arc) this.hide(arc); };
    layers.subscribe((id, on) => { if (id === LAYER && !on) for (const arc of this.arcs) this.hide(arc); });
  }

  /** 見えている稲妻の数（確認用） */
  get visible(): number { return this.arcs.filter((o) => o.core.visible).length; }

  /** 稲妻が着いた（敵に当たった） */
  hit(k: ChainLink): void {
    const arc = this.arcs.find((o) => o.link === k);
    if (arc) arc.age = 0;
    this.stops += LIGHTNING_CHAIN.hitStop;
    this.hitStop(LIGHTNING_CHAIN.hitStop);
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない）。chain.updateSim より先に呼ぶ（着いた tick は 0 秒のまま描く） */
  updateSim(dt: number): void {
    for (const arc of this.arcs) {
      if (!arc.link) continue;
      if (++arc.sinceJag >= F.rejagSteps) this.jag(arc);
      if (arc.age < 0) continue;
      arc.age += dt;
      if (arc.age >= F.flash) this.hide(arc);
    }
  }

  /** 描画ごと */
  update(): void {
    for (const arc of this.arcs) if (arc.link) this.paint(arc, arc.link);
  }

  private launch(k: ChainLink): void {
    // 空きがなければ一番古いものを替える（並びは古い順）
    const arc = this.arcs.find((o) => !o.link) ?? this.arcs[0];
    this.hide(arc);
    this.arcs.push(...this.arcs.splice(this.arcs.indexOf(arc), 1));
    arc.link = k;
    this.jag(arc);
  }

  private hide(arc: Arc): void {
    arc.link = null;
    arc.age = -1;
    arc.core.visible = arc.glow.visible = arc.ball.visible = false;
  }

  private jag(arc: Arc): void {
    arc.sinceJag = 0;
    for (const p of arc.bends) { p.side = this.rand() * 2 - 1; p.up = this.rand() * 2 - 1; }
  }

  private place(out: THREE.Vector3, end: ChainEnd): void { out.set(end.x, end.y + bodyHeight(end.enemy) * F.height, end.z); }

  private paint(arc: Arc, k: ChainLink): void {
    this.place(this.a, k.from);
    this.place(this.b, k.to);
    this.side.subVectors(this.b, this.a).cross(UP).normalize();
    this.points.forEach((p, i) => {
      const u = i / F.segments;
      const bend = i === 0 || i === F.segments ? 0 : F.jag;
      p.lerpVectors(this.a, this.b, u).addScaledVector(this.side, arc.bends[i].side * bend);
      p.y += arc.bends[i].up * bend + Math.sin(u * Math.PI) * F.arch;
    });
    const left = arc.age < 0 ? 1 : Math.max(0, 1 - arc.age / F.flash);
    const count = arc.age < 0 ? Math.max(1, Math.round(F.segments * (1 - k.left / (LIGHTNING_CHAIN.stepDelay + 1)))) : F.segments;
    for (let i = 0; i < count; i++) {
      this.spans.set(arc.core, i, this.points[i], this.points[i + 1], F.coreWidth * left);
      this.spans.set(arc.glow, i, this.points[i], this.points[i + 1], F.glowWidth * left);
    }
    for (const mesh of [arc.core, arc.glow]) {
      mesh.count = count;
      mesh.visible = left > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    arc.glow.material.opacity = F.glowOpacity;
    arc.ball.visible = arc.age >= 0 && left > 0;
    arc.ball.position.copy(this.b);
    arc.ball.scale.setScalar(F.ball.radius * (2 - left));
    arc.ball.material.opacity = F.ball.opacity * left;
  }
}
