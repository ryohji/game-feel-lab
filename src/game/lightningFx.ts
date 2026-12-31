// 雷撃の見た目と手応え（PBI-30a1）: LightningStrike（狙い・当たり・ダメージ）の上に重ねる（層 swWeapon でまとめて ON/OFF）。当たる敵・ダメージは変えない。
// - 狙いの輪: 溜めている間、今離すと落ちる所に、当たる半径の輪を出す
// - 稲妻: 離した tick から上から下へ伸び、当たった所から枝分かれした光る線が flash 秒で消える（rejagSteps ごとに折れ方が変わる）。落ちた所の玉と火花
// - 輪: 落ちた所から当たる半径まで広がって消える
// - 手応え: 当たった時だけ短い止め（溜めで長くなる）。画面の揺れは落ちるたび（層 swCamera が ON の時だけ）
// 稲妻・玉・輪の時間はシミュレーションの step で進む = ヒットストップ中は光ったまま止まる。形の乱数は自前の列（ほかの演出の並びを変えない）。
// 値はすべて tuning.ts の LIGHTNING_FX（毎回読む）。
import * as THREE from 'three';
import { HIT_SPARK, LIGHTNING_FX as F, LIGHTNING_STRIKE } from '../tuning';
import { layers } from '../engine/layers';
import { seededRandom } from '../engine/rng';
import { FloorRing } from './blastFx';
import type { CameraShake } from './cameraShake';
import type { Enemy } from './enemies';
import { HitSparks } from './hitFeedback';
import { LightningStrike, type Strike } from './lightningStrike';
import { stageHeight } from './stage';

const LAYER = 'swWeapon';
const UP = new THREE.Vector3(0, 1, 0);
const lerp = (a: number, b: number, r: number): number => a + (b - a) * r;

/** 稲妻 1 本分の描画物（芯と外側の光。どちらも線分ごとの箱の InstancedMesh） */
interface Bolt {
  core: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  glow: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  ring: FloorRing;
  strike: Strike | null;
  /** 落ちてからのシミュレーション時間（秒。落ちるまで -1）と、折れ方を変えてからの step */
  age: number;
  sinceJag: number;
}

export class LightningFx {
  /** 落ちた数・足した止めの step の累計（smoke 用） */
  shown = 0;
  stops = 0;
  private readonly bolts: Bolt[];
  private readonly aim: FloorRing;
  private readonly sparks: HitSparks;
  private readonly rand = seededRandom(F.seed);
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly dir = new THREE.Vector3();
  private readonly mid = new THREE.Vector3();
  private readonly size = new THREE.Vector3();

  constructor(scene: THREE.Scene, private readonly strike: LightningStrike, private readonly shake: CameraShake, private readonly hitStop: (steps: number) => void) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const ball = new THREE.SphereGeometry(1, F.ball.segments, F.ball.segments);
    const mat = (color: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    const lines = F.bolt.segments + F.bolt.branches * F.bolt.branchSegments;
    const line = (color: number, order: number): Bolt['core'] => {
      const mesh = new THREE.InstancedMesh(box, mat(color), lines);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    };
    this.bolts = Array.from({ length: F.maxStrikes }, () => {
      const b: Bolt = { glow: line(F.bolt.glowColor, 1), core: line(F.bolt.coreColor, 2), ball: new THREE.Mesh(ball, mat(F.ball.color)), ring: new FloorRing(scene, F.ring.segments, F.ring.color, F.ring.height), strike: null, age: -1, sinceJag: 0 };
      b.ball.visible = false;
      scene.add(b.ball);
      return b;
    });
    this.aim = new FloorRing(scene, F.ring.segments, F.aim.color, F.ring.height);
    this.sparks = new HitSparks(scene, false);
    strike.onFire = (s) => this.fire(s);
    strike.onLand = (s, targets) => this.land(s, targets);
    layers.subscribe((id, on) => {
      if (on || id !== LAYER) return;
      for (const b of this.bolts) this.hide(b);
      this.aim.hide();
      this.sparks.clear();
    });
  }

  /** 見えている数（smoke 用） */
  get visible(): { bolts: number; balls: number; rings: number; aim: number; sparks: number } {
    const count = (f: (b: Bolt) => boolean): number => this.bolts.filter(f).length;
    return { bolts: count((b) => b.core.visible), balls: count((b) => b.ball.visible), rings: count((b) => b.ring.mesh.visible), aim: this.aim.mesh.visible ? 1 : 0, sparks: this.sparks.active };
  }

  private fire(s: Strike): void {
    if (!layers.isOn(LAYER)) return;
    // 空きがなければ一番古いものを替える（並びは古い順）
    const b = this.bolts.find((o) => !o.strike) ?? this.bolts[0];
    this.hide(b);
    this.bolts.push(...this.bolts.splice(this.bolts.indexOf(b), 1));
    b.strike = s;
    this.jag(b);
  }

  private land(s: Strike, targets: readonly Enemy[]): void {
    const b = this.bolts.find((o) => o.strike === s);
    if (!layers.isOn(LAYER)) return;
    if (b) b.age = 0;
    this.shown++;
    const { hitStopMin, hitStopMax, shakeMin, shakeMax, shakeCap, shakeDecayPerSec } = F.impact;
    if (targets.length > 0) {
      const steps = Math.round(lerp(hitStopMin, hitStopMax, s.ratio));
      this.stops += steps;
      this.hitStop(steps);
    }
    this.shake.kick(lerp(shakeMin, shakeMax, s.ratio), shakeCap, shakeDecayPerSec);
    this.sparks.emit({ x: s.x, y: stageHeight(s.x, s.z) + F.ball.height - HIT_SPARK.offsetY, z: s.z }, F.impact.sparkCount, F.impact.sparkColor);
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない）。strike.updateSim より先に呼ぶ（落ちた tick は 0 秒のまま描く） */
  updateSim(dt: number): void {
    for (const b of this.bolts) {
      if (!b.strike) continue;
      if (++b.sinceJag >= F.bolt.rejagSteps) this.jag(b);
      if (b.age < 0) continue;
      b.age += dt;
      if (b.age >= Math.max(F.bolt.flash, F.ring.time)) this.hide(b);
    }
  }

  /** 描画ごと（実時間 dt は火花だけに使う）。freeze = smoke の撮影用に動きを止める */
  update(dt: number, freeze: boolean): void {
    this.sparks.update(freeze ? 0 : dt);
    for (const b of this.bolts) this.paint(b);
    if (!layers.isOn(LAYER) || !this.strike.isCharging) { this.aim.hide(); return; }
    const p = this.strike.aimPoint();
    const r = this.strike.chargeRatio;
    this.aim.show(p.x, p.z, LightningStrike.radiusOf(r), F.aim.width, lerp(F.aim.opacityMin, F.aim.opacityMax, r));
  }

  private hide(b: Bolt): void {
    b.strike = null;
    b.age = -1;
    b.core.visible = b.glow.visible = b.ball.visible = false;
    b.ring.hide();
  }

  private paint(b: Bolt): void {
    const s = b.strike;
    if (!s) return;
    const y = stageHeight(s.x, s.z);
    const left = b.age < 0 ? 1 : Math.max(0, 1 - b.age / F.bolt.flash);
    const wide = lerp(1, F.bolt.fullScale, s.ratio);
    for (const mesh of [b.core, b.glow]) {
      mesh.visible = left > 0;
      mesh.position.set(s.x, y, s.z);
      mesh.scale.set(wide, 1, wide);
    }
    // 落ちるまでは、上から残り step の割合だけ伸ばす（枝は落ちてから）
    b.core.count = b.glow.count = b.age < 0 ? Math.max(1, Math.round(F.bolt.segments * (1 - s.left / (LIGHTNING_STRIKE.fallSteps + 1)))) : b.core.instanceMatrix.count;
    b.core.material.opacity = left;
    b.glow.material.opacity = F.bolt.glowOpacity * left;
    b.ball.visible = b.age >= 0 && left > 0;
    if (b.ball.visible) {
      b.ball.position.set(s.x, y + F.ball.height, s.z);
      b.ball.scale.setScalar(s.radius * lerp(F.ball.end, F.ball.start, left));
      b.ball.material.opacity = F.ball.opacity * left;
    }
    const k = b.age < 0 ? 0 : Math.min(1, b.age / F.ring.time);
    if (b.age < 0) b.ring.hide();
    else b.ring.show(s.x, s.z, s.radius * lerp(F.ring.start, 1, 1 - (1 - k) ** 2), F.ring.width, F.ring.opacity * (1 - k * k));
  }

  /** 折れ線を作り直す（落ちた所が原点。上 → 下の順に幹、その後に枝） */
  private jag(b: Bolt): void {
    b.sinceJag = 0;
    const B = F.bolt;
    const off = (w: number): number => (this.rand() * 2 - 1) * w;
    const trunk: THREE.Vector3[] = [];
    for (let i = 0; i <= B.segments; i++) {
      const u = 1 - i / B.segments;
      trunk.push(new THREE.Vector3(i < B.segments ? off(B.jag) : 0, B.top * u, i < B.segments ? off(B.jag) : 0));
    }
    let n = 0;
    for (let i = 0; i < B.segments; i++) this.span(b, n++, trunk[i], trunk[i + 1], 1);
    for (let k = 0; k < B.branches; k++) {
      let from = trunk[1 + Math.floor(this.rand() * (B.segments - 1))];
      const a = this.rand() * Math.PI * 2;
      for (let i = 0; i < B.branchSegments; i++) {
        const to = new THREE.Vector3(from.x + Math.cos(a) * B.branchReach + off(B.jag), Math.max(0, from.y - B.branchDrop), from.z + Math.sin(a) * B.branchReach + off(B.jag));
        this.span(b, n++, from, to, B.branchWidth);
        from = to;
      }
    }
    b.core.instanceMatrix.needsUpdate = b.glow.instanceMatrix.needsUpdate = true;
  }

  private span(b: Bolt, i: number, from: THREE.Vector3, to: THREE.Vector3, w: number): void {
    this.dir.subVectors(to, from);
    const len = this.dir.length();
    this.q.setFromUnitVectors(UP, this.dir.normalize());
    this.mid.addVectors(from, to).multiplyScalar(0.5);
    b.core.setMatrixAt(i, this.m.compose(this.mid, this.q, this.size.set(F.bolt.coreWidth * w, len, F.bolt.coreWidth * w)));
    b.glow.setMatrixAt(i, this.m.compose(this.mid, this.q, this.size.set(F.bolt.glowWidth * w, len, F.bolt.glowWidth * w)));
  }
}
