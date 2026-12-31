// 雷撃の硬直の見た目（PBI-30a2。層 swWeapon）: 固まっている敵の体のまわりに、折れ曲がった小さい電気を走らせる。解ける前の fadeTime 秒で細くなる。
// 折れ方は描画ではなくシミュレーションの step で変わる = ヒットストップ中は止まる。乱数は自前の列。値は ENEMY_STUN.arc（毎回読む）。
import * as THREE from 'three';
import { ENEMY_STUN } from '../tuning';
import { seededRandom } from '../engine/rng';
import { bodyHeight, bodyOf, type Enemy } from './enemies';
import type { EnemyStun } from './enemyStun';
import { Spans } from './spans';

const A = ENEMY_STUN.arc;

export class EnemyStunFx {
  private readonly core: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  private readonly glow: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
  private readonly rand = seededRandom(A.seed);
  private readonly spans = new Spans();
  /** 敵ごとの折れ線の点（足元から。arcs 本 × segments + 1 点） */
  private readonly points: THREE.Vector3[][];
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private sinceJag = 0;

  constructor(scene: THREE.Scene, private readonly enemies: readonly Enemy[], private readonly stun: EnemyStun) {
    const box = new THREE.BoxGeometry(1, 1, 1);
    const line = (color: number, opacity: number, order: number): EnemyStunFx['core'] => {
      const mesh = new THREE.InstancedMesh(box, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }), enemies.length * A.arcs * A.segments);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.visible = false;
      scene.add(mesh);
      return mesh;
    };
    this.glow = line(A.glowColor, A.glowOpacity, 1);
    this.core = line(A.coreColor, 1, 2);
    this.points = enemies.map(() => Array.from({ length: A.arcs * (A.segments + 1) }, () => new THREE.Vector3()));
    this.enemies.forEach((_, i) => this.jag(i));
  }

  /** 電気が出ている敵の数（確認用） */
  get visible(): number { return this.core.visible ? this.core.count / (A.arcs * A.segments) : 0; }

  /** シミュレーション step（ヒットストップ中は呼ばれない） */
  updateSim(): void {
    if (++this.sinceJag < A.rejagSteps) return;
    this.sinceJag = 0;
    this.enemies.forEach((e, i) => { if (this.stun.isStunned(e.id)) this.jag(i); });
  }

  /** 描画ごと */
  update(): void {
    let n = 0;
    this.enemies.forEach((e, i) => {
      const left = this.stun.leftOf(e.id);
      if (left <= 0) return;
      const wide = Math.min(1, left / A.fadeTime);
      for (let a = 0; a < A.arcs; a++) for (let k = 0; k < A.segments; k++, n++) {
        const at = a * (A.segments + 1) + k;
        this.from.copy(this.points[i][at]).add(e.root.position);
        this.to.copy(this.points[i][at + 1]).add(e.root.position);
        this.spans.set(this.core, n, this.from, this.to, A.coreWidth * wide);
        this.spans.set(this.glow, n, this.from, this.to, A.glowWidth * wide);
      }
    });
    for (const mesh of [this.core, this.glow]) {
      mesh.count = n;
      mesh.visible = n > 0;
      if (n > 0) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** 1 体分の折れ線を作り直す: 体の表面の少し外を、横へ回りながら上下に折れる */
  private jag(i: number): void {
    const e = this.enemies[i];
    const r = bodyOf(e).radius * A.radius;
    const h = bodyHeight(e);
    const off = (w: number): number => (this.rand() * 2 - 1) * w;
    for (let a = 0; a < A.arcs; a++) {
      const start = ((a + this.rand()) / A.arcs) * Math.PI * 2;
      const mid = h * (a + this.rand()) / A.arcs;
      for (let k = 0; k <= A.segments; k++) {
        const angle = start + (k / A.segments) * A.sweep;
        const out = r + off(A.jag / 2);
        this.points[i][a * (A.segments + 1) + k].set(Math.cos(angle) * out, Math.max(0, Math.min(h, mid + off(A.jag))), Math.sin(angle) * out);
      }
    }
  }
}
