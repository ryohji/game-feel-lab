// とどめの手応え（PBI-82b。層 swHit。値は DEFEAT_FX）: 倒した一撃だけ、長めのヒットストップ・飛び散るかけら・専用の音を足す。
// 吹き飛んで倒れるのは enemyLife.ts、着地で体が分かれる破片（shatter）と、戻る時の合図（back。縮む輪・かけら・音）はここ。
// 破片は 1 つの InstancedMesh を使い回す（描画物は増えない）。火花と同じく実時間で動く = 止まっている間も飛ぶ。乱数は自前の列（ほかの演出の列を変えない）。
import * as THREE from 'three';
import { DEFEAT_FX as D } from '../tuning';
import { onDefeat } from '../engine/events';
import { layers } from '../engine/layers';
import { seededRandom } from '../engine/rng';
import { bodyHeight, bodyOf, type Enemy } from './enemies';
import type { HitStop } from './hitFeedback';
import { hitFeedbackParts } from './hitFeedbackParts';
import type { Sfx } from './sfx';
import { flatMesh } from './slamFx';
import { drawnHeight, hitsFace, stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';

const LAYER = 'swHit';

interface Piece { pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; spin: number; size: number; life: number }
interface Ring { mesh: THREE.Mesh; t: number }

export class DefeatFx {
  /** 止めを足した回数・破片に分かれた回数・戻る合図の回数（smoke 用） */
  made = { stops: 0, shatters: 0, backs: 0 };
  private readonly mesh: THREE.InstancedMesh;
  private readonly pieces: Piece[];
  private readonly rings: Ring[];
  private next = 0;
  private nextRing = 0;
  /** 最後にとどめの止めを足してからのゲーム時間 (s) */
  private sinceStop = Infinity;
  private readonly rand = seededRandom(D.seed);
  private readonly dummy = new THREE.Object3D();
  private readonly color = new THREE.Color();

  constructor(scene: THREE.Scene, enemies: readonly Enemy[], private readonly hitStop: HitStop, private readonly sfx: Sfx) {
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial(), D.poolSize);
    this.mesh.name = 'defeatPieces';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.pieces = Array.from({ length: D.poolSize }, () => ({ pos: new THREE.Vector3(), vel: new THREE.Vector3(), rot: new THREE.Euler(), spin: 0, size: 0, life: 0 }));
    for (let i = 0; i < D.poolSize; i++) this.mesh.setColorAt(i, this.color); // 色の属性を先に作る（後から足すとシェーダーが変わる）
    this.rings = enemies.map(() => ({ mesh: drapeOnStage(flatMesh(scene, new THREE.RingGeometry(1 - D.back.ringWidth, 1, D.back.ringSegments), D.back.color)), t: -1 }));
    onDefeat(({ targetId, dx, dz }) => {
      const e = enemies.find((o) => o.id === targetId);
      if (!e) return;
      this.stop();
      sfx.playDefeat();
      const { x, y, z } = e.root.position;
      for (let i = 0; i < D.chips.count; i++) {
        const a = this.rand() * Math.PI * 2;
        const s = this.between(D.chips.speed);
        this.spawn(x, y + bodyHeight(e) * D.chips.height, z, Math.cos(a) * s + dx * D.chips.away, this.between(D.chips.up), Math.sin(a) * s + dz * D.chips.away,
          this.between(D.chips.size), D.chips.life, D.chips.color);
      }
    });
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.clear(); });
  }

  /** 見えている破片の数・輪の数（smoke 用） */
  get activePieces(): number { return this.pieces.filter((p) => p.life > 0).length; }
  get activeRings(): number { return this.rings.filter((r) => r.t >= 0).length; }

  /** とどめの止め: 今の残りより長く、合計は cap まで（もとの止めが長い一撃は、もと + over）。続けて倒した時（again 秒以内）は足さない */
  private stop(): void {
    if (!hitFeedbackParts.isOn('hitStop') || this.sinceStop < D.stop.again) return;
    this.sinceStop = 0;
    this.made.stops++;
    this.hitStop.finish(D.stop.steps, D.stop.extra, D.stop.cap, D.stop.over);
  }

  /** 倒れた体が破片に分かれる。(dx, dz) = 体が横たわる向き（足元 → 頭）、angle = 倒れた角度（rad。岩・崖にもたれていれば 90° より小さい） */
  shatter(e: Enemy, dx: number, dz: number, angle: number): void {
    this.made.shatters++;
    const { x, y, z } = e.root.position;
    const { radius } = bodyOf(e);
    const colors = e.body.colors();
    const S = D.shatter;
    const [lie, stand] = [Math.sin(angle), Math.cos(angle)];
    for (let i = 0; i < S.count; i++) {
      const along = bodyHeight(e) * ((i + this.rand()) / S.count);
      const side = (this.rand() * 2 - 1) * radius;
      const a = this.rand() * Math.PI * 2;
      const s = this.between(S.speed);
      this.spawn(x + dx * along * lie - dz * side, y + along * stand + this.rand() * radius, z + dz * along * lie + dx * side,
        Math.cos(a) * s + dx * S.away, this.between(S.up), Math.sin(a) * s + dz * S.away, radius * this.between(S.size), S.life, colors[i % colors.length]);
    }
  }

  /** 元の配置へ戻った合図 */
  back(e: Enemy): void {
    if (!layers.isOn(LAYER)) return;
    this.made.backs++;
    this.sfx.playReturn();
    const { x, y, z } = e.root.position;
    const ring = this.rings[this.nextRing];
    this.nextRing = (this.nextRing + 1) % this.rings.length;
    ring.t = 0;
    ring.mesh.position.set(x, stageHeight(x, z) + D.back.ringLift, z);
    this.drawRing(ring);
    const B = D.back;
    for (let i = 0; i < B.count; i++) {
      const a = (i / B.count) * Math.PI * 2;
      const r = bodyOf(e).radius * B.spread;
      this.spawn(x + Math.cos(a) * r, y + B.size, z + Math.sin(a) * r, 0, this.between(B.up), 0, B.size, B.life, B.color);
    }
  }

  /** ゲーム時間の step（ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void { this.sinceStop += dt; }

  /** 描画フレーム（実時間） */
  update(dt: number, freeze = false): void {
    if (freeze) return;
    for (const r of this.rings) {
      if (r.t < 0) continue;
      r.t += dt;
      if (r.t >= D.back.ringTime) { r.t = -1; r.mesh.visible = false; } else this.drawRing(r);
    }
    if (!this.mesh.visible) return;
    let alive = false;
    this.pieces.forEach((p, i) => {
      if (p.life > 0) { p.life -= dt; this.move(p, dt); alive ||= p.life > 0; }
      this.place(p, i);
    });
    this.mesh.visible = alive;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  clear(): void {
    for (const p of this.pieces) p.life = 0;
    for (const r of this.rings) { r.t = -1; r.mesh.visible = false; }
    this.mesh.visible = false;
  }

  private between([a, b]: readonly [number, number]): number { return a + this.rand() * (b - a); }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: THREE.ColorRepresentation): void {
    const i = this.next;
    this.next = (i + 1) % this.pieces.length;
    const p = this.pieces[i];
    p.pos.set(x, y, z);
    p.vel.set(vx, vy, vz);
    p.rot.set(this.rand() * Math.PI, this.rand() * Math.PI, 0);
    p.spin = (this.rand() * 2 - 1) * D.spin;
    p.size = size;
    p.life = life;
    this.mesh.setColorAt(i, this.color.set(color));
    this.mesh.instanceColor!.needsUpdate = true;
    if (!this.mesh.visible) this.pieces.forEach((q, j) => this.place(q, j)); // 前に残した行列を消す
    else this.place(p, i);
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.visible = true;
  }

  private move(p: Piece, dt: number): void {
    const { x, z } = p.pos;
    p.vel.y -= D.gravity * dt;
    p.pos.addScaledVector(p.vel, dt);
    if (hitsFace(x, z, p.pos.x, p.pos.y, p.pos.z)) { p.pos.x = x; p.pos.z = z; p.vel.x = p.vel.z = 0; } // 崖の面に当たったら、その場で落ちる
    p.rot.x += p.spin * dt;
    p.rot.y += p.spin * dt;
    const floor = drawnHeight(p.pos.x, p.pos.z) + p.size / 2;
    if (p.pos.y >= floor || p.vel.y > 0) return;
    p.pos.y = floor;
    p.vel.set(p.vel.x * D.slide, -p.vel.y * D.bounce, p.vel.z * D.slide);
    p.spin *= D.slide;
  }

  private place(p: Piece, i: number): void {
    this.dummy.position.copy(p.pos);
    this.dummy.rotation.copy(p.rot);
    this.dummy.scale.setScalar(p.life > 0 ? p.size * Math.min(1, p.life / D.shrinkTime) : 0);
    this.dummy.updateMatrix();
    this.mesh.setMatrixAt(i, this.dummy.matrix);
  }

  private drawRing({ mesh, t }: Ring): void {
    const k = t / D.back.ringTime;
    const r = D.back.ringFrom + (D.back.ringTo - D.back.ringFrom) * k;
    mesh.scale.set(r, r, 1);
    (mesh.material as THREE.MeshBasicMaterial).opacity = D.back.ringOpacity * (1 - k * k);
    mesh.visible = true;
  }
}
