// 弓（PBI-26a。層 swWeapon）: 押してつがえ、押し続けで引き絞り（溜め 0..1）、離して 1 本放つ。18a（MagicRapid）の押し続け溜め・弾の仕組みを流用。
// 溜めの割合 r = 押した秒数 / drawTime（0..1）→ 届く距離・矢の速さ・ダメージ（BOW_SHOT の min〜max を r で補間）。
// 矢は放った瞬間の向き（player.facing）へまっすぐ飛び、通り道（前 step の位置からの線分）が hitRadius 以内を通った最初の敵 1 体に当たって消える。
// 層 OFF = 押した瞬間に溜めなしの即射（r = offRatio）。溜め段階・反動・着弾の手応えは game/bowFx.ts（PBI-26b）。値はすべて tuning.ts の BOW_SHOT（毎回読む）。
import * as THREE from 'three';
import { BOW_SHOT as B } from '../tuning';
import { layers } from '../engine/layers';
import type { Player } from './player';
import { bodyReach, type Enemy } from './enemies';
import type { Flight } from './blastFx';
import { shotClearTo, ShotPath, type ShotSpec } from './shotPath';

const LAYER = 'swWeapon';

interface Arrow {
  mesh: THREE.Mesh;
  path: ShotPath;
  x: number;
  z: number;
  dx: number;
  dz: number;
  traveled: number;
  speed: number;
  damage: number;
}

/** 直前の 1 本の記録（smoke 用）: 溜めの割合・届く距離・速さ・ダメージ */
export interface ShotRecord {
  ratio: number;
  range: number;
  speed: number;
  damage: number;
}

/** 着弾 1 回: 当たった敵・着弾点・矢の向き（ワールド x/z）・飛んだ距離（m） */
export interface ArrowImpact {
  enemy: Enemy;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  traveled: number;
}

/** 矢の形（弾道用）。range = その溜めで届く距離 */
const specOf = (range: number): ShotSpec => ({ forward: B.forward, range, height: B.height, radius: B.arrowThickness / 2, nose: B.arrowLength / 2, touch: (e) => B.hitRadius + bodyReach(e) });

const lerp = (a: number, b: number, r: number): number => a + (b - a) * r;

export class BowShot {
  /** 着弾（呼び出し側 = Combat がヒット数・hit イベントに数える）。damage は溜めで決まった 1 本のダメージ、x・z は着弾点（PBI-28a1 の爆発の中心） */
  onArrowHit: (e: Enemy, damage: number, x: number, z: number) => void = () => {};
  /** 溜めの割合の通知（武器の見た目） */
  onCharge: (r: number) => void = () => {};
  /** 放った通知（PBI-26b の反動用） */
  onFire: () => void = () => {};
  /** 着弾の通知（PBI-26b の着弾の手応え用。onArrowHit の直後 = 汎用のノックバックを上書きできる） */
  onImpact: (hit: ArrowImpact) => void = () => {};
  /** 放った矢の累計・着弾の累計 */
  fired = 0;
  hits = 0;
  lastShot: ShotRecord | null = null;
  private charging = false;
  private charged = 0;
  private recoveryLeft = 0;
  private readonly arrows: Arrow[] = [];
  private readonly geo = new THREE.BoxGeometry(1, 1, 1);
  private readonly mat: THREE.MeshBasicMaterial;

  constructor(private scene: THREE.Scene, private player: Player, private enemies: Enemy[]) {
    this.mat = new THREE.MeshBasicMaterial({ color: B.arrowColor });
  }

  /** 引き絞り・硬直の最中（次の押下を受けない） */
  get busy(): boolean {
    return this.charging || this.recoveryLeft > 0;
  }

  get isCharging(): boolean {
    return this.charging;
  }

  /** 今の溜めの割合（引き絞っていない時 0） */
  get chargeRatio(): number {
    return this.charging ? this.ratio() : 0;
  }

  /** 飛んでいる矢の数 */
  get activeBolts(): number {
    return this.arrows.length;
  }

  /** 飛んでいる矢（PBI-28b の予兆用。読むだけ） */
  get flights(): Flight[] {
    return this.arrows.map(({ x, z, dx, dz, traveled, path, speed }) => ({ x, z, dx, dz, traveled, path, speed, hitRadius: B.hitRadius }));
  }

  /** 向き angle（数学平面）へ、平地で range m 届く矢を今放つと届く距離（m。地面に当たるならそこまで。照準線用） */
  reachAt(angle: number, range: number): number {
    return new ShotPath(this.player.position, Math.cos(angle), -Math.sin(angle), specOf(range), this.enemies).reach;
  }

  /** 溜め切れば地形にさえぎられずに届く敵か（狙う相手選び用） */
  canReach(e: Enemy): boolean {
    return shotClearTo(this.player.position, specOf(B.maxRange), e);
  }

  private ratio(): number {
    return B.drawTime > 0 ? Math.min(1, this.charged / B.drawTime) : 1;
  }

  /** 押下: 層 ON ならつがえて引き絞り始め、OFF なら溜めなしですぐ放つ */
  press(): void {
    if (this.busy) return;
    if (layers.isOn(LAYER)) {
      this.charging = true;
      this.charged = 0;
      this.onCharge(0);
      return;
    }
    this.release(Math.min(1, Math.max(0, B.offRatio)));
  }

  /** 引き絞りを打ち切る（被弾・防御へのキャンセル）。飛んでいる矢はそのまま */
  cancel(): void {
    if (this.charging) this.onCharge(0);
    this.charging = false;
    this.recoveryLeft = 0;
  }

  private release(r: number): void {
    const shot: ShotRecord = { ratio: r, range: lerp(B.minRange, B.maxRange, r), speed: lerp(B.minSpeed, B.maxSpeed, r), damage: Math.round(lerp(B.minDamage, B.maxDamage, r) * B.damageMul) };
    this.lastShot = shot;
    const f = this.player.facing;
    // 数学平面の向き: ワールド x = cos, 画面上（-z）= sin
    const dx = Math.cos(f);
    const dz = -Math.sin(f);
    const p = this.player.position;
    const mesh = new THREE.Mesh(this.geo, this.mat);
    mesh.scale.set(B.arrowLength, B.arrowThickness, B.arrowThickness);
    const path = new ShotPath(p, dx, dz, specOf(shot.range), this.enemies);
    mesh.rotation.set(0, f, path.pitch);
    const a: Arrow = { mesh, path, x: p.x + dx * B.forward, z: p.z + dz * B.forward, dx, dz, traveled: 0, speed: shot.speed, damage: shot.damage };
    mesh.position.set(a.x, path.height(0), a.z);
    this.scene.add(mesh);
    this.arrows.push(a);
    this.fired++;
    this.recoveryLeft = B.recovery;
    this.onFire();
  }

  /** held = 攻撃を押し続けているか */
  update(dt: number, held: boolean): void {
    this.updateArrows(dt);
    if (this.charging) {
      if (held) {
        this.charged = Math.min(B.drawTime, this.charged + dt);
        this.onCharge(this.ratio());
        return;
      }
      this.charging = false;
      this.onCharge(0);
      this.release(this.ratio());
      return;
    }
    if (this.recoveryLeft > 0) this.recoveryLeft = Math.max(0, this.recoveryLeft - dt);
  }

  /** 矢を進め、通り道の線分が hitRadius 以内を通った敵のうち一番手前の 1 体に当てて消す。届く距離まで飛んだら消す */
  private updateArrows(dt: number): void {
    for (let i = this.arrows.length - 1; i >= 0; i--) {
      const a = this.arrows[i];
      const step = Math.min(a.speed * dt, Math.max(0, a.path.reach - a.traveled));
      let best: Enemy | null = null;
      let bestT = Infinity;
      for (const e of this.enemies) {
        const ex = e.root.position.x - a.x;
        const ez = e.root.position.z - a.z;
        const t = Math.max(0, Math.min(step, ex * a.dx + ez * a.dz));
        if (Math.hypot(ex - a.dx * t, ez - a.dz * t) - bodyReach(e) > B.hitRadius || !a.path.touches(e, a.traveled + t)) continue;
        if (t < bestT) { bestT = t; best = e; }
      }
      if (best) {
        this.remove(i);
        this.hits++;
        this.onArrowHit(best, a.damage, a.x + a.dx * bestT, a.z + a.dz * bestT);
        const [x, z] = [a.x + a.dx * bestT, a.z + a.dz * bestT];
        this.onImpact({ enemy: best, x, y: a.path.height(a.traveled + bestT), z, dx: a.dx, dz: a.dz, traveled: a.traveled + bestT });
        continue;
      }
      a.x += a.dx * step;
      a.z += a.dz * step;
      a.traveled += step;
      a.mesh.position.set(a.x, a.path.height(a.traveled), a.z);
      a.mesh.rotation.z = a.path.pitch;
      if (a.traveled >= a.path.reach - Number.EPSILON) this.remove(i);
    }
  }

  private remove(i: number): void {
    this.scene.remove(this.arrows[i].mesh);
    this.arrows.splice(i, 1);
  }
}
