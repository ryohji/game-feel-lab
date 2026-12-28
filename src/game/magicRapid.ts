// 魔法連射（PBI-18a。層 swWeapon）: 押し続けで溜め、離すと溜め量に応じた弾数・連射時間で小魔弾を撃ち続ける。
// 溜めの割合 r = 押した秒数 / chargeTime（0..1）→ 弾数・連射時間（MAGIC_RAPID の min〜max を r で補間）、間隔 = 連射時間 / (弾数 − 1)。
// 1 発目は離した step で撃ち、以降は間隔ごと（step の端数は持ち越すので、フレームが粗くても弾数・連射時間は変わらない）。
// 弾は撃った瞬間の向き（player.facing）へまっすぐ飛び、通り道（前 step の位置からの線分）が hitRadius 以内を通った最初の敵 1 体に当たって消える。
// 狙い（PBI-18c）: aimMode 1 なら毎発、向きから ±aimMaxDeg・range 以内の最寄りの敵へ弾の向きを寄せる（0 = 向きのまま。体は回さない）。
// 層 OFF = 1 押しで offBolts 発（溜めなし。r = 0 の連射時間）。見た目（玉・弾の球）は仮（PBI-18b で決める）。値はすべて tuning.ts の MAGIC_RAPID（毎回読む）。
import * as THREE from 'three';
import { MAGIC_RAPID as M } from '../tuning';
import { layers } from '../engine/layers';
import type { Player } from './player';
import { bodyReach, type Enemy } from './enemies';
import type { Flight } from './blastFx';
import { angleDiff } from './softAim';
import { shotClearTo, ShotPath, type ShotSpec } from './shotPath';

const LAYER = 'swWeapon';

/** 弾の形（弾道用） */
const spec = (): ShotSpec => ({ forward: M.forward, range: M.range, height: M.height, radius: M.boltRadius, nose: 0, touch: (e) => M.hitRadius + bodyReach(e) });

interface Bolt {
  mesh: THREE.Mesh;
  path: ShotPath;
  x: number;
  z: number;
  dx: number;
  dz: number;
  traveled: number;
}

/** 直前の連射の記録（smoke 用）: 溜めの割合・予定の弾数/連射時間/間隔・実際に撃った弾数と 1 発目から最後の発までの秒数 */
export interface BurstRecord {
  ratio: number;
  count: number;
  burst: number;
  interval: number;
  fired: number;
  elapsed: number;
  charged: number;
}

export class MagicRapid {
  /** 着弾（呼び出し側 = Combat がヒット数・hit イベントに数える）。x・z は着弾点（PBI-28a1 の爆発の中心） */
  onBoltHit: (e: Enemy, x: number, z: number) => void = () => {};
  /** 溜めの割合の通知（武器の玉の見た目） */
  onCharge: (r: number) => void = () => {};
  /** 1 発撃った通知（PBI-18b の発射反動。見た目だけ） */
  onFire: () => void = () => {};
  /** 着弾の通知（PBI-18b の着弾の手応え。弾が敵に当たった位置。onBoltHit の直前） */
  onImpact: (x: number, y: number, z: number) => void = () => {};
  /** 撃った弾の累計・着弾の累計 */
  fired = 0;
  hits = 0;
  /** 敵へ寄せて撃った弾の累計（PBI-18c。smoke 用） */
  aimed = 0;
  lastBurst: BurstRecord | null = null;
  private charging = false;
  private charged = 0;
  private firing = false;
  private plan = { count: 0, interval: 0 };
  private next = 0;
  private clock = 0;
  private recoveryLeft = 0;
  private readonly bolts: Bolt[] = [];
  private readonly geo: THREE.SphereGeometry;
  private readonly mat: THREE.MeshBasicMaterial;

  constructor(private scene: THREE.Scene, private player: Player, private enemies: Enemy[]) {
    this.geo = new THREE.SphereGeometry(1, M.boltSegments, M.boltSegments);
    this.mat = new THREE.MeshBasicMaterial({ color: M.boltColor });
  }

  /** 溜め・連射・硬直のどれかの最中（次の押下を受けない） */
  get busy(): boolean {
    return this.charging || this.firing || this.recoveryLeft > 0;
  }

  get isCharging(): boolean {
    return this.charging;
  }

  /** 1 発のダメージ（倍率なし） */
  get damage(): number {
    return M.damage;
  }

  /** 今の溜めの割合（溜めていなければ 0） */
  get chargeRatio(): number {
    return this.charging ? this.ratio() : 0;
  }

  /** 飛んでいる弾の数 */
  get activeBolts(): number {
    return this.bolts.length;
  }

  /** 飛んでいる弾（PBI-28b の予兆用。読むだけ） */
  get flights(): Flight[] {
    return this.bolts.map(({ x, z, dx, dz, traveled, path }) => ({ x, z, dx, dz, traveled, path, speed: M.speed, hitRadius: M.hitRadius }));
  }

  /** 地形にさえぎられずに届く敵か（狙う相手選び用） */
  canReach(e: Enemy): boolean {
    return shotClearTo(this.player.position, spec(), e);
  }

  private ratio(): number {
    return M.chargeTime > 0 ? Math.min(1, this.charged / M.chargeTime) : 1;
  }

  /** 押下: 層 ON なら溜め始め、OFF なら offBolts 発をすぐ撃ち始める */
  press(): void {
    if (this.busy) return;
    if (layers.isOn(LAYER)) {
      this.charging = true;
      this.charged = 0;
      this.onCharge(0);
      return;
    }
    this.startBurst(0, Math.max(1, Math.round(M.offBolts)));
  }

  /** 溜め・連射を打ち切る（被弾・防御へのキャンセル）。飛んでいる弾はそのまま */
  cancel(): void {
    if (this.charging) this.onCharge(0);
    this.charging = false;
    this.firing = false;
    this.recoveryLeft = 0;
  }

  private startBurst(r: number, count: number): void {
    const burst = M.minBurst + (M.maxBurst - M.minBurst) * r;
    const interval = count > 1 ? burst / (count - 1) : 0;
    this.plan = { count, interval };
    this.lastBurst = { ratio: r, count, burst: count > 1 ? burst : 0, interval, fired: 0, elapsed: 0, charged: this.charged };
    this.firing = true;
    this.next = 0;
    this.clock = 0;
    this.fireDue();
  }

  /** 予定の時刻を過ぎた弾を撃つ（1 step に複数発も） */
  private fireDue(): void {
    while (this.next < this.plan.count && this.next * this.plan.interval <= this.clock + M.timeEpsilon) {
      this.spawn();
      this.next++;
      if (this.lastBurst) { this.lastBurst.fired = this.next; this.lastBurst.elapsed = this.clock; }
    }
    if (this.next >= this.plan.count) {
      this.firing = false;
      this.recoveryLeft = M.recovery;
    }
  }

  /** 毎発の弾の向き（PBI-18c）: aimMode 1 なら ±aimMaxDeg・range 以内の最寄りの敵の方向、なければ（または 0 なら）プレイヤーの向き */
  private aimDir(): number {
    const f = this.player.facing;
    if (Math.round(M.aimMode) !== 1) return f;
    const p = this.player.position;
    const max = (M.aimMaxDeg * Math.PI) / 180;
    let best = f;
    let bestD = Infinity;
    for (const e of this.enemies) {
      const ux = e.root.position.x - p.x;
      const uy = -(e.root.position.z - p.z);
      const d = Math.hypot(ux, uy);
      if (d > M.range || d >= bestD) continue;
      const a = Math.atan2(uy, ux);
      if (Math.abs(angleDiff(f, a)) > max || !this.canReach(e)) continue;
      best = a;
      bestD = d;
    }
    if (bestD < Infinity) this.aimed++;
    return best;
  }

  private spawn(): void {
    const f = this.aimDir();
    // 数学平面の向き: ワールド x = cos, 画面上（-z）= sin
    const dx = Math.cos(f);
    const dz = -Math.sin(f);
    const p = this.player.position;
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.scale.setScalar(M.boltRadius);
    const path = new ShotPath(p, dx, dz, spec(), this.enemies);
    const b: Bolt = { mesh, path, x: p.x + dx * M.forward, z: p.z + dz * M.forward, dx, dz, traveled: 0 };
    mesh.position.set(b.x, path.height(0), b.z);
    this.scene.add(mesh);
    this.bolts.push(b);
    this.fired++;
    this.onFire();
  }

  /** held = 攻撃を押し続けているか */
  update(dt: number, held: boolean): void {
    this.updateBolts(dt);
    if (this.charging) {
      if (held) {
        this.charged = Math.min(M.chargeTime, this.charged + dt);
        this.onCharge(this.ratio());
        return;
      }
      this.charging = false;
      this.onCharge(0);
      const r = this.ratio();
      this.startBurst(r, Math.max(1, Math.round(M.minBolts + (M.maxBolts - M.minBolts) * r)));
      return;
    }
    if (this.firing) {
      this.clock += dt;
      this.fireDue();
      return;
    }
    if (this.recoveryLeft > 0) this.recoveryLeft = Math.max(0, this.recoveryLeft - dt);
  }

  /** 弾を進め、通り道の線分が hitRadius 以内を通った敵のうち一番手前の 1 体に当てて消す。range まで飛んだら消す */
  private updateBolts(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      const step = Math.min(M.speed * dt, Math.max(0, b.path.reach - b.traveled));
      let best: Enemy | null = null;
      let bestT = Infinity;
      for (const e of this.enemies) {
        const ex = e.root.position.x - b.x;
        const ez = e.root.position.z - b.z;
        const t = Math.max(0, Math.min(step, ex * b.dx + ez * b.dz));
        if (Math.hypot(ex - b.dx * t, ez - b.dz * t) - bodyReach(e) > M.hitRadius || !b.path.touches(e, b.traveled + t)) continue;
        if (t < bestT) { bestT = t; best = e; }
      }
      if (best) {
        const [x, z] = [b.x + b.dx * bestT, b.z + b.dz * bestT];
        this.onImpact(x, b.path.height(b.traveled + bestT), z);
        this.remove(i);
        this.hits++;
        this.onBoltHit(best, b.x + b.dx * bestT, b.z + b.dz * bestT);
        continue;
      }
      b.x += b.dx * step;
      b.z += b.dz * step;
      b.traveled += step;
      b.mesh.position.set(b.x, b.path.height(b.traveled), b.z);
      if (b.traveled >= b.path.reach - Number.EPSILON) this.remove(i);
    }
  }

  private remove(i: number): void {
    this.scene.remove(this.bolts[i].mesh);
    this.bolts.splice(i, 1);
  }
}
