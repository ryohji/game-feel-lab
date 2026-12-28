// レーザー（PBI-27a。層 swWeapon）: 押し続けの間だけ照射し（最大 duration 秒）、ビームの向きがプレイヤーの向きを turnSpeedDeg 度/秒で追って薙ぐ。
// ビーム = プレイヤー中心から向きへ forward m 先を根元にした長さ range m・太さ width m の帯。敵の体（半径 bodyOf(e).radius）に触れたら当たり、
// 触れている間は敵ごとに hitInterval 秒おきに当たり続ける。離す・duration 経過・武器の切替・層 OFF で終わり、recovery 秒の硬直。
// 層 OFF = 1 押しで単発の直線弾（最初に当たった敵 1 体で消える）。値はすべて tuning.ts の LASER_SWEEP（毎回読む）。
import * as THREE from 'three';
import { LASER_FX, LASER_SWEEP as L, STAGE } from '../tuning';
import { layers } from '../engine/layers';
import { currentWeapon } from '../weapons';
import type { Player } from './player';
import { bodyOf, type Enemy } from './enemies';
import { angleDiff } from './softAim';
import { stageOn } from './stage';
import { shotClearTo, shotHeight, ShotPath, shotReach, shotSlope, shotTouches, type ShotSpec } from './shotPath';

const LAYER = 'swWeapon';

/** 当たり 1 回: 当たった敵・当たった点（ビーム/弾の中心線上）・ビームの向き（ワールド x/z） */
export interface LaserHit {
  enemy: Enemy;
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
}

/** ビームの形（弾道用。太さは脈動の一番太い時）と、層 OFF の弾の形 */
const BEAM: ShotSpec = { forward: L.forward, range: L.range, height: L.height, radius: (L.width / 2) * (1 + LASER_FX.pulse.amount), nose: 0, touch: (e) => L.width / 2 + bodyOf(e).radius };
const BOLT: ShotSpec = { ...BEAM, radius: L.width / 2 };

interface Bolt {
  mesh: THREE.Mesh;
  path: ShotPath;
  x: number;
  z: number;
  dx: number;
  dz: number;
  traveled: number;
}

export class LaserSweep {
  /** 当たり（呼び出し側 = Combat がヒット数・hit イベントに数える） */
  onBeamHit: (e: Enemy) => void = () => {};
  /** 当たりの通知（PBI-27b の小さな止め・火花の差し込み口。onBeamHit の直後） */
  onImpact: (hit: LaserHit) => void = () => {};
  /** 照射（層 OFF は弾）を始めた回数・当たりの累計 */
  fired = 0;
  hits = 0;
  /** 照射はすぐ始まるので溜めはない（Combat の Shooter の形） */
  readonly isCharging = false;
  /** 今（または直前）のビームの向き（数学平面のラジアン） */
  angle = 0;
  /** 今（または直前）の照射の経過（秒） */
  elapsed = 0;
  /** ビームの見た目の太さの倍率（PBI-27c の脈動の差し込み口。判定の太さは変えない） */
  private widthScale = 1;
  /** 今（または直前）のビームの上下の向き（rad）と長さ（水平 m。地面に当たる所まで）。PBI-75b2a。平らな床では 0 と range */
  private pitch = 0;
  length = L.range;
  private firing = false;
  private recoveryLeft = 0;
  /** 敵ごとの次に当たれる時刻（照射の経過秒） */
  private readonly nextHit = new Map<string, number>();
  private readonly bolts: Bolt[] = [];
  private readonly beam: THREE.Mesh;
  private readonly boltGeo: THREE.SphereGeometry;
  private readonly mat: THREE.MeshBasicMaterial;

  constructor(private scene: THREE.Scene, private player: Player, private enemies: Enemy[]) {
    this.mat = new THREE.MeshBasicMaterial({ color: L.color });
    this.boltGeo = new THREE.SphereGeometry(1, L.boltSegments, L.boltSegments);
    this.beam = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.mat);
    this.beam.visible = false;
    scene.add(this.beam);
  }

  /** 照射・硬直の最中（次の押下を受けない） */
  get busy(): boolean {
    return this.firing || this.recoveryLeft > 0;
  }

  /** 照射中か */
  get isFiring(): boolean {
    return this.firing;
  }

  /** ビームの見た目の太さ（m。照射していなければ 0） */
  get beamWidth(): number {
    return this.beam.visible ? this.beam.scale.y : 0;
  }

  /** 見た目の太さの倍率を変える（1 = 判定と同じ太さ） */
  setWidthScale(s: number): void {
    this.widthScale = s;
    this.beam.scale.set(this.length * Math.hypot(1, Math.tan(this.pitch)), L.width * s, L.width * s);
  }

  /** 1 回の当たりのダメージ（倍率なし） */
  get damage(): number {
    return L.damage;
  }

  /** 飛んでいる弾の数（層 OFF の直線弾） */
  get activeBolts(): number {
    return this.bolts.length;
  }

  /** 押下: 層 ON なら今の向きへ照射を始め、OFF なら直線弾を 1 発撃つ */
  press(): void {
    if (this.busy) return;
    this.fired++;
    this.angle = this.player.facing;
    if (!layers.isOn(LAYER)) {
      this.spawnBolt();
      this.recoveryLeft = L.recovery;
      return;
    }
    this.firing = true;
    this.elapsed = 0;
    this.pitch = this.pitchTo();
    this.nextHit.clear();
  }

  /** 地形にさえぎられずに届く敵か（狙う相手選び用） */
  canReach(e: Enemy): boolean {
    return shotClearTo(this.player.position, BEAM, e);
  }

  /** 今の向きで合わせたい上下の向き（rad）。薙ぐ先の敵には触れる前から合わせ始める */
  private pitchTo(): number {
    return Math.atan(shotSlope(this.player.position, Math.cos(this.angle), -Math.sin(this.angle), BEAM, this.enemies, THREE.MathUtils.degToRad(STAGE.shot.leadDeg)));
  }

  /** 照射を打ち切る（被弾・防御へのキャンセル）。飛んでいる弾はそのまま */
  cancel(): void {
    this.firing = false;
    this.beam.visible = false;
    this.recoveryLeft = 0;
  }

  /** held = 攻撃を押し続けているか */
  update(dt: number, held: boolean): void {
    this.updateBolts(dt);
    if (this.firing) {
      // 層は ON のままでも、武器を切り替えたら止める（PBI-27b）
      if (!held || !currentWeapon().laserBeam || !layers.isOn(LAYER) || this.elapsed + L.timeEpsilon >= L.duration) {
        this.cancel();
        this.recoveryLeft = L.recovery;
        return;
      }
      this.sweep(dt);
      this.elapsed += dt;
      this.drawBeam();
      return;
    }
    if (this.recoveryLeft > 0) this.recoveryLeft = Math.max(0, this.recoveryLeft - dt);
  }

  /** 向きを追わせながら、なぞった敵に当てる。1 step の回転が maxStepDeg を超えるなら刻んで、速い薙ぎでも敵を飛び越さない */
  private sweep(dt: number): void {
    const max = THREE.MathUtils.degToRad(L.turnSpeedDeg) * dt;
    const turn = THREE.MathUtils.clamp(angleDiff(this.angle, this.player.facing), -max, max);
    const tilt = THREE.MathUtils.degToRad(STAGE.shot.pitchSpeedDeg) * dt;
    this.pitch = stageOn() ? this.pitch + THREE.MathUtils.clamp(this.pitchTo() - this.pitch, -tilt, tilt) : 0;
    const n = Math.max(1, Math.ceil(Math.abs(turn) / THREE.MathUtils.degToRad(L.maxStepDeg)));
    for (let i = 0; i < n; i++) {
      this.angle += turn / n;
      this.hitAlongBeam();
    }
  }

  private hitAlongBeam(): void {
    // 数学平面の向き: ワールド x = cos, 画面上（-z）= sin
    const dx = Math.cos(this.angle);
    const dz = -Math.sin(this.angle);
    const x = this.player.position.x + dx * L.forward;
    const z = this.player.position.z + dz * L.forward;
    const p = this.player.position;
    const slope = Math.tan(this.pitch);
    this.length = shotReach(p, dx, dz, BEAM, slope);
    for (const e of this.enemies) {
      if (this.elapsed + L.timeEpsilon < (this.nextHit.get(e.id) ?? 0)) continue;
      const t = LaserSweep.touch(e, x, z, dx, dz, this.length);
      if (t === null || !shotTouches(e, BEAM, shotHeight(p, BEAM, slope, t))) continue;
      this.nextHit.set(e.id, this.elapsed + L.hitInterval);
      this.hit(e, x + dx * t, shotHeight(p, BEAM, slope, t), z + dz * t, dx, dz);
    }
  }

  /** 根元 (x, z) から向き (dx, dz) へ長さ len の帯が敵の体に触れていれば、敵に一番近い中心線上の距離。触れていなければ null */
  private static touch(e: Enemy, x: number, z: number, dx: number, dz: number, len: number): number | null {
    const ex = e.root.position.x - x;
    const ez = e.root.position.z - z;
    const t = Math.max(0, Math.min(len, ex * dx + ez * dz));
    return Math.hypot(ex - dx * t, ez - dz * t) <= L.width / 2 + bodyOf(e).radius ? t : null;
  }

  private hit(enemy: Enemy, x: number, y: number, z: number, dx: number, dz: number): void {
    this.hits++;
    this.onBeamHit(enemy);
    this.onImpact({ enemy, x, y, z, dx, dz });
  }

  private drawBeam(): void {
    // sweep の最後の刻みの長さ（向き・位置はそこから変わっていない）
    const d = L.forward + this.length / 2;
    const p = this.player.position;
    this.beam.position.set(p.x + Math.cos(this.angle) * d, shotHeight(p, BEAM, Math.tan(this.pitch), this.length / 2), p.z - Math.sin(this.angle) * d);
    this.beam.rotation.set(0, this.angle, this.pitch);
    this.setWidthScale(this.widthScale);
    this.beam.visible = true;
  }

  private spawnBolt(): void {
    const dx = Math.cos(this.angle);
    const dz = -Math.sin(this.angle);
    const p = this.player.position;
    const mesh = new THREE.Mesh(this.boltGeo, this.mat);
    mesh.scale.setScalar(L.width / 2);
    const path = new ShotPath(p, dx, dz, BOLT, this.enemies);
    const b: Bolt = { mesh, path, x: p.x + dx * L.forward, z: p.z + dz * L.forward, dx, dz, traveled: 0 };
    mesh.position.set(b.x, path.height(0), b.z);
    this.scene.add(mesh);
    this.bolts.push(b);
  }

  /** 弾を進め、通り道で触れた敵のうち一番手前の 1 体に当てて消す。range まで飛んだら消す */
  private updateBolts(dt: number): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      const step = Math.min(L.boltSpeed * dt, Math.max(0, b.path.reach - b.traveled));
      let best: Enemy | null = null;
      let bestT = Infinity;
      for (const e of this.enemies) {
        const t = LaserSweep.touch(e, b.x, b.z, b.dx, b.dz, step);
        if (t !== null && t < bestT && b.path.touches(e, b.traveled + t)) { bestT = t; best = e; }
      }
      const hitY = b.path.height(b.traveled + bestT);
      b.x += b.dx * step;
      b.z += b.dz * step;
      b.traveled += step;
      b.mesh.position.set(b.x, b.path.height(b.traveled), b.z);
      if (!best && b.traveled < b.path.reach - Number.EPSILON) continue;
      this.scene.remove(b.mesh);
      this.bolts.splice(i, 1);
      if (best) this.hit(best, b.x + b.dx * (bestT - step), hitY, b.z + b.dz * (bestT - step), b.dx, b.dz);
    }
  }
}
