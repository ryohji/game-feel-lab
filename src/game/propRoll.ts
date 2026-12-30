// 樽が転がる（PBI-08b1。層 propRoll。既定 OFF）: プレイヤーの初期位置の周りに樽・木箱を置き、振りの軌跡（草の揺れ propSway と同じ
// 「刃の線が tick 間に掃いた四角形」）が contactRadius 以内に来たら、1 回の振りで 1 度だけ刃の動く向きへ押し出す。
// 押す速さは武器ごとの当たりの強さ × 倍率。地面の摩擦で一定に減速して止まる（樽は転がり、木箱は滑る）。
// 時間はシミュレーション時間（updateSim。ヒットストップ中は止まる）。見た目だけで、当たり・敵・プレイヤーには触らない。
// PBI-08b3: 樽・木箱は円。樽どうしは押し合って跳ね、敵・プレイヤーからは樽だけが押し出されて跳ね（一方向。敵・プレイヤーは動かさない）、
// 段差（層 jumpStep）と場の端で止まって跳ね返る。
// PBI-08b2（層 propBreak）: 木箱は breakHits 回目の当たりで割れて破片を飛ばし、debrisLife 秒で消える。
// PBI-08b4: propBreak だけ ON（propRoll OFF）なら木箱だけを置き（樽は出さない）、押さず・押し合わずに当たりを数えて割る。
// PBI-08b5: その固定の木箱は静的な障害物（足跡 = crateSize 角の箱）。足元が木箱の高さより下の敵・プレイヤーを箱の外へ押し戻す。割れたら通れる。
import * as THREE from 'three';
import { FLOOR, JUMP_STEP, PLAYER, PROP_BREAK as K, PROP_ROLL as R, STAGE } from '../tuning';
import { layers } from '../engine/layers';
import { bladeSegs, sweepDir, sweptDist, type Seg } from './propSway';
import type { Player } from './player';
import { bodyOf, type Enemy } from './enemies';
import { drawnHeight, hitsFace, stageHeight, stageOn, standOnStage } from './stage';
import { leftCliff, pushFromCliff } from './cliffWalk';
import { solids } from './rock';
import { pushFromRocks } from './rockWalk';

const LAYER = 'propRoll';
const BREAK = 'propBreak';
const yAxis = new THREE.Vector3(0, 1, 0);
const zAxis = new THREE.Vector3(0, 0, 1);
const qYaw = new THREE.Quaternion();
const qRoll = new THREE.Quaternion();

interface Barrel {
  /** 置いた位置と今の位置 (x, z) */
  x0: number;
  z0: number;
  x: number;
  z: number;
  /** 前の tick の位置（崖のどちら側か）と、崖から落ちている間の地面からの高さ・上向きの速さ (PBI-75c1) */
  px: number;
  pz: number;
  air: number;
  vy: number;
  /** 速度 (m/s) */
  vx: number;
  vz: number;
  /** 0 = 樽（転がる） / 1 = 木箱（滑る） */
  kind: number;
  /** 試験用: この物だけの摩擦（null = PROP_ROLL の値） */
  mu: number | null;
  /** 試験用: 押す速さに掛ける倍率（既定 1） */
  push: number;
  /** 進む向き（ラジアン。x 軸から反時計回り）と転がった角（ラジアン） */
  heading: number;
  roll: number;
  moving: boolean;
  since: number;
  /** 最後に押した振り（sweepId） */
  sweep: number;
  /** smoke 用: 押した回数・最後に押した向き（単位ベクトル）・止まるまでの秒（-1 = まだ） */
  pushes: number;
  dirX: number;
  dirZ: number;
  stopSec: number;
  obj: THREE.Object3D | null;
  /** PBI-08b2: 割れる当たりの回数（層 propBreak ON の時だけ数える）・割れたか・割れた時の当たりの回数（0 = まだ）・割れたシミュレーション時刻 */
  hits: number;
  broken: boolean;
  brokeAt: number;
  brokeTime: number;
  /** 破片（scene の木箱だけ。試験用の点は null） */
  debris: Debris[] | null;
}

interface Debris {
  mesh: THREE.Mesh;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number;
  alive: boolean;
}

/** 武器 id の当たりの強さで押す速さ (m/s。pushScale を掛けた後。層の ON/OFF は見ない) */
export function propRollSpeed(weaponId: string): number {
  return R.pushSpeed * (R.weaponPush[weaponId] ?? R.weaponPushDefault) * Math.max(0, R.pushScale);
}

export class PropRoll {
  private readonly group = new THREE.Group();
  private sceneBarrels: Barrel[] = [];
  /** 今の物（smoke の setTest 中は試験用の点。メッシュなし） */
  barrels: Barrel[] = [];
  private prev: Seg[] | null = null;
  private sweepId = 0;
  private time = 0;
  /** smoke 用: 試験用の点は押し合わない（setTest の collide = false。08b1 の転がりだけを測る） */
  private noCollide = false;
  /** 敵・プレイヤーの前 tick の位置（速さを出す） */
  private prevBody = new Map<object, [number, number]>();
  /** PBI-08b5: 固定の木箱で押し戻した後の敵・プレイヤーの位置（前 tick。中心まで入った時に来た側へ戻す） */
  private prevBlock = new Map<object, [number, number]>();

  constructor(scene: THREE.Scene, private player: Player, center: THREE.Vector3, private sweeping: () => boolean, private weaponId: () => string, private enemies: Enemy[] = []) {
    const barrelMat = new THREE.MeshStandardMaterial({ color: R.barrelColor });
    const crateMat = new THREE.MeshStandardMaterial({ color: R.crateColor });
    // 樽: 横倒し（軸 = 局所 z）。木箱: 立方体
    const barrelGeo = new THREE.CylinderGeometry(R.barrelRadius, R.barrelRadius, R.barrelLength, R.barrelSegments);
    barrelGeo.rotateX(Math.PI / 2);
    const crateGeo = new THREE.BoxGeometry(R.crateSize, R.crateSize, R.crateSize);
    const debrisGeo = new THREE.BoxGeometry(K.debrisSize, K.debrisSize, K.debrisSize);
    const debrisMat = new THREE.MeshStandardMaterial({ color: K.debrisColor });
    for (const [deg, r, kind] of R.places) {
      const a = THREE.MathUtils.degToRad(deg);
      const x = center.x + Math.cos(a) * r, z = center.z - Math.sin(a) * r;
      const m = kind ? new THREE.Mesh(crateGeo, crateMat) : new THREE.Mesh(barrelGeo, barrelMat);
      this.group.add(m);
      const b = this.newBarrel(x, z, kind, null, m);
      b.heading = a; // 樽の軸は置いた向きに直交（プレイヤーへ転がれる向き）
      if (kind) {
        b.debris = [];
        for (let i = 0; i < K.debrisCount; i++) {
          const dm = new THREE.Mesh(debrisGeo, debrisMat);
          dm.visible = false;
          this.group.add(dm);
          b.debris.push({ mesh: dm, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, alive: false });
        }
      }
      this.sceneBarrels.push(b);
    }
    this.barrels = this.sceneBarrels;
    this.reset();
    this.group.visible = layers.isOn(LAYER) || layers.isOn(BREAK);
    scene.add(this.group);
    layers.subscribe((id) => { if (id === LAYER || id === BREAK) { this.group.visible = layers.isOn(LAYER) || layers.isOn(BREAK); this.reset(); } });
  }

  private newBarrel(x: number, z: number, kind: number, mu: number | null, obj: THREE.Object3D | null): Barrel {
    return { x0: x, z0: z, x, z, px: x, pz: z, air: 0, vy: 0, vx: 0, vz: 0, kind, mu, push: 1, heading: 0, roll: 0, moving: false, since: 0, sweep: -1, pushes: 0, dirX: 0, dirZ: 0, stopSec: -1, obj, hits: 0, broken: false, brokeAt: 0, brokeTime: -1, debris: null };
  }

  /** 置いた位置・静止に戻し、刃の記録を捨てる */
  reset(): void {
    for (const b of this.barrels) {
      b.x = b.px = b.x0; b.z = b.pz = b.z0; b.air = b.vy = 0; b.vx = b.vz = 0; b.roll = 0; b.moving = false;
      b.hits = 0; b.broken = false; b.brokeAt = 0; b.brokeTime = -1;
      if (b.obj) b.obj.visible = !!b.kind || layers.isOn(LAYER); // PBI-08b4: propBreak だけ ON なら樽は出さない
      for (const d of b.debris ?? []) { d.alive = false; d.mesh.visible = false; }
      this.pose(b);
    }
    this.prev = null;
    this.prevBody.clear();
    this.prevBlock.clear();
  }

  /** smoke 用: 試験用の点（メッシュなし。[x, z, 摩擦（省略 = PROP_ROLL の値）, 種類, 押す強さの倍率（省略 = 1）]）に置き換える。null で元の物へ。
   *  collide = false（既定）なら押し合い・場の端・段差を見ない（転がりだけ）。true なら元の物と同じに押し合う */
  setTest(points: [number, number, number?, number?, number?][] | null, collide = false): void {
    this.reset();
    this.barrels = points ? points.map(([x, z, mu, kind, push]) => { const b = this.newBarrel(x, z, kind ?? 0, mu ?? null, null); b.push = push ?? 1; return b; }) : this.sceneBarrels;
    this.noCollide = !!points && !collide;
    this.reset();
  }

  /** smoke 用: 押した回数・止まるまでの秒を数え直す */
  resetPeaks(): void {
    for (const b of this.barrels) { b.pushes = 0; b.stopSec = -1; }
  }

  /** smoke 用: 見えている物の数（層 OFF なら 0。propBreak だけ ON なら木箱の数。割れた木箱も数える） */
  get visibleCount(): number {
    if (!this.group.visible) return 0;
    return layers.isOn(LAYER) ? this.sceneBarrels.length : this.sceneBarrels.filter((b) => b.kind).length;
  }

  /** smoke 用（PBI-08b2）: 飛んでいる破片の数・割れた木箱の数 */
  get debrisAlive(): number {
    let n = 0;
    for (const b of this.barrels) for (const d of b.debris ?? []) if (d.alive && d.mesh.visible) n++;
    return n;
  }

  get brokenCount(): number {
    return this.barrels.filter((b) => b.broken).length;
  }

  /** 置いた位置からの移動距離 (m) */
  movedOf(b: Barrel): number {
    return Math.hypot(b.x - b.x0, b.z - b.z0);
  }

  /** 減速度 (m/s²) */
  private decel(b: Barrel): number {
    return Math.max(0, b.mu ?? R.friction) * R.gravity * (b.kind ? 1 : R.rollFrictionMul);
  }

  /** シミュレーション step（combat・移動の後。ヒットストップ中は呼ばれない） */
  updateSim(dt: number): void {
    const roll = layers.isOn(LAYER);
    const breakOn = layers.isOn(BREAK);
    if (!roll && !breakOn) return;
    this.time += dt;
    if (!roll) this.block(); // PBI-08b5: propBreak だけ ON の木箱は動かない障害物（刃の判定より先に、移動を済ませた位置を押し戻す）
    // 進めて摩擦で減速（速さが 0 を跨いだら止める）
    this.updateDebris(dt);
    for (const b of this.barrels) {
      if (!roll || !b.moving || b.broken) continue;
      const v = Math.hypot(b.vx, b.vz);
      const nv = v - this.decel(b) * dt;
      if (nv <= R.stopSpeed) {
        // 残りの距離（v²/2a のうちこの tick で進む分）だけ進めて止める
        const a = this.decel(b);
        const rest = a > 0 ? Math.min(v * dt, (v * v) / (2 * a)) : v * dt;
        this.advance(b, rest, v);
        b.vx = b.vz = 0; b.moving = false;
        b.stopSec = this.time - b.since;
        continue;
      }
      const s = nv / v;
      b.vx *= s; b.vz *= s;
      this.advance(b, ((v + nv) / 2) * dt, v);
    }
    // 刃で押す（草の揺れと同じ軌跡。溜め・予備動作の刃は覚えない）
    const cur = this.sweeping() ? bladeSegs(this.player) : [];
    const prev = this.prev && this.prev.length === cur.length ? this.prev : null;
    if (cur.length && !this.prev) this.sweepId++;
    this.prev = cur.length ? cur : null;
    if (prev) {
      const yaw = this.player.swordPivot.rotation.y;
      const speed = propRollSpeed(this.weaponId());
      for (const b of this.barrels) {
        if (b.sweep === this.sweepId || b.broken || (!roll && !b.kind)) continue; // PBI-08b4: propBreak だけ ON なら木箱だけ
        let best = Infinity; let bi = 0;
        for (let i = 0; i < cur.length; i++) {
          const d = sweptDist(b.x, b.z, prev[i], cur[i]);
          if (d < best) { best = d; bi = i; }
        }
        if (best > R.contactRadius || (roll && speed <= 0)) continue; // PBI-08b4: 割るだけなら押す強さは見ない
        b.sweep = this.sweepId;
        const [mx, mz] = sweepDir(b.x, b.z, prev[bi], cur[bi], yaw);
        const ml = Math.hypot(mx, mz);
        b.dirX = mx / ml; b.dirZ = mz / ml;
        // PBI-08b2: 木箱は耐久回数目の当たりで割れる（押さない）
        if (breakOn && b.kind) {
          b.hits++;
          if (b.hits >= Math.max(1, Math.round(K.breakHits))) { b.pushes++; this.shatter(b); continue; }
        }
        if (!roll) { b.pushes++; continue; } // PBI-08b4: propBreak だけ ON なら置いたまま（押さない）
        b.vx += b.dirX * speed * b.push; b.vz += b.dirZ * speed * b.push;
        if (!b.moving) { b.moving = true; b.since = this.time; b.stopSec = -1; }
        b.pushes++;
      }
    }
    if (roll) this.collide(dt);
    for (const b of this.barrels) { if (stageOn()) this.drop(b, dt); this.pose(b); }
  }

  /** PBI-08b5: 固定の木箱（割れていない木箱）の当たりに加わる敵・プレイヤー [位置, 半径, 前 tick の位置を覚える鍵] */
  private blockBodies(): [THREE.Vector3, number, object][] {
    const out: [THREE.Vector3, number, object][] = [[this.player.position, PLAYER.radius, this.player]];
    for (const e of this.enemies) if (e.root.visible) out.push([e.root.position, bodyOf(e).radius, e]);
    return out;
  }

  /** PBI-08b5: 敵・プレイヤーの円を、割れていない木箱の足跡（crateSize 角。向きは固定）の外へ押し戻す。足元が木箱の高さ以上なら越える。
   *  外にいれば一番近い点から半径だけ離し、中心まで入っていたら前 tick に外にいた軸の側へ（両方・不明なら浅い方へ）出す */
  private block(): void {
    const h = R.crateSize / 2;
    const crates = this.barrels.filter((b) => b.kind && !b.broken);
    for (const [p, r, key] of this.blockBodies()) {
      const pv = this.prevBlock.get(key);
      for (const b of crates) {
        if (p.y - stageHeight(b.x, b.z) >= R.crateSize) continue;
        const dx = p.x - b.x, dz = p.z - b.z;
        const ox = dx - THREE.MathUtils.clamp(dx, -h, h), oz = dz - THREE.MathUtils.clamp(dz, -h, h);
        const d = Math.hypot(ox, oz);
        if (d > 0) {
          if (d < r) { p.x += ox * (r / d - 1); p.z += oz * (r / d - 1); }
          continue;
        }
        const px = pv ? pv[0] - b.x : dx, pz = pv ? pv[1] - b.z : dz;
        const outX = Math.abs(px) > h, outZ = Math.abs(pz) > h;
        const sx = Math.sign(outX ? px : dx) || 1, sz = Math.sign(outZ ? pz : dz) || 1;
        const alongX = outX !== outZ ? outX : h - sx * dx < h - sz * dz;
        if (alongX) p.x = b.x + sx * (h + r); else p.z = b.z + sz * (h + r);
      }
      this.prevBlock.set(key, [p.x, p.z]);
    }
  }

  /** smoke 用（PBI-08b5）: 割れていない木箱の足跡への食い込み (m。負 = 一番近い隙間)。player / enemy と、中心が足跡の中にある数（足元が木箱の高さ以上は除く） */
  blockOverlaps(): { player: number; enemy: number; inside: number } {
    const h = R.crateSize / 2; let player = -Infinity, enemy = -Infinity, inside = 0;
    for (const b of this.barrels) {
      if (!b.kind || b.broken) continue;
      for (const [p, r, key] of this.blockBodies()) {
        if (p.y - stageHeight(b.x, b.z) >= R.crateSize) continue;
        const dx = Math.abs(p.x - b.x) - h, dz = Math.abs(p.z - b.z) - h;
        const d = dx > 0 || dz > 0 ? Math.hypot(Math.max(dx, 0), Math.max(dz, 0)) : Math.max(dx, dz);
        if (d <= 0) inside++;
        if (key === this.player) player = Math.max(player, r - d); else enemy = Math.max(enemy, r - d);
      }
    }
    return { player, enemy, inside };
  }

  /** PBI-08b2: 木箱を割る。押し合いから外し、破片を当たりの向きへ飛ばす（乱数なし） */
  private shatter(b: Barrel): void {
    b.broken = true; b.brokeAt = b.hits; b.brokeTime = this.time;
    b.vx = b.vz = 0; b.moving = false;
    if (b.obj) b.obj.visible = false;
    const n = b.debris?.length ?? 0;
    b.debris?.forEach((d, i) => {
      const a = (i / n) * Math.PI * 2;
      d.x = b.x + Math.cos(a) * R.crateSize * K.debrisRingFrac; d.z = b.z - Math.sin(a) * R.crateSize * K.debrisRingFrac; d.y = drawnHeight(d.x, d.z) + R.crateSize / 2;
      d.vx = b.dirX * K.debrisSpeed + Math.cos(a) * K.debrisSpread;
      d.vz = b.dirZ * K.debrisSpeed - Math.sin(a) * K.debrisSpread;
      d.vy = K.debrisUp * (i % 2 ? 1 : K.debrisUpAlt);
      d.age = 0; d.alive = true; d.mesh.visible = true;
      d.mesh.rotation.set(0, a, 0); d.mesh.scale.setScalar(1);
      d.mesh.position.set(d.x, d.y, d.z);
    });
  }

  /** PBI-08b2: 破片を進める。重力で落ち地面で跳ね、debrisLife 秒で消える（最後の debrisShrink 秒で縮む） */
  private updateDebris(dt: number): void {
    for (const b of this.barrels) for (const d of b.debris ?? []) {
      if (!d.alive) continue;
      d.age += dt;
      if (d.age >= K.debrisLife - 1e-9) { d.alive = false; d.mesh.visible = false; continue; }
      d.vy -= K.gravity * dt;
      d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt;
      let floor = drawnHeight(d.x, d.z) + K.debrisSize / 2;
      if (hitsFace(d.x - d.vx * dt, d.z - d.vz * dt, d.x, d.y, d.z)) { // PBI-75c1: 崖の面に当たった
        d.x -= d.vx * dt; d.z -= d.vz * dt; d.vx *= -K.debrisBounce; d.vz *= -K.debrisBounce;
        floor = drawnHeight(d.x, d.z) + K.debrisSize / 2;
      }
      if (d.y < floor) {
        d.y = floor;
        if (d.vy < 0) { d.vy = -K.debrisBounce * d.vy; d.vx *= K.debrisGroundFriction; d.vz *= K.debrisGroundFriction; }
      }
      const spin = K.debrisSpin * Math.hypot(d.vx, d.vz) / Math.max(1e-6, K.debrisSpeed);
      d.mesh.rotation.x += spin * dt; d.mesh.rotation.z += spin * dt * K.debrisSpinZRatio;
      const rest = K.debrisLife - d.age;
      d.mesh.scale.setScalar(K.debrisShrink > 0 ? Math.min(1, rest / K.debrisShrink) : 1);
      d.mesh.position.set(d.x, d.y, d.z);
    }
  }

  /** 押し合いに加わる敵・プレイヤー: [x, z, 半径, 速度 x, 速度 z]（足元が bodyHeight 以上なら除く）と、動かない岩（PBI-75c2a。層 swStage） */
  private bodies(dt: number): [number, number, number, number, number][] {
    const out: [number, number, number, number, number][] = [];
    const add = (key: object, p: THREE.Vector3, r: number): void => {
      const pv = this.prevBody.get(key);
      this.prevBody.set(key, [p.x, p.z]);
      if (p.y - stageHeight(p.x, p.z) >= R.bodyHeight) return;
      let ux = 0, uz = 0;
      if (pv && dt > 0) {
        ux = (p.x - pv[0]) / dt; uz = (p.z - pv[1]) / dt;
        const u = Math.hypot(ux, uz);
        if (u > R.bodySpeedMax) { ux *= R.bodySpeedMax / u; uz *= R.bodySpeedMax / u; }
      }
      out.push([p.x, p.z, r, ux, uz]);
    };
    add(this.player, this.player.position, PLAYER.radius);
    for (const e of this.enemies) if (e.root.visible) add(e, e.root.position, bodyOf(e).radius);
    if (stageOn()) for (const k of solids()) out.push([k.x, k.z, k.radius, 0, 0]);
    return out;
  }

  /** 押し合い（PBI-08b3）: 樽どうし・敵とプレイヤー・段差・場の端。位置を押し戻し、法線方向の速度を跳ね返す */
  private collide(dt: number): void {
    if (this.noCollide) return;
    const bs = this.barrels.filter((b) => !b.broken);
    const bodies = this.bodies(dt);
    const step = layers.isOn('jumpStep');
    for (let it = 0; it < R.solveIters; it++) {
      {
        for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i], c = bs[j];
          const min = R.bodyRadius[a.kind] + R.bodyRadius[c.kind];
          let dx = a.x - c.x, dz = a.z - c.z;
          const d = Math.hypot(dx, dz);
          if (d >= min) continue;
          if (d > 0) { dx /= d; dz /= d; } else { dx = 1; dz = 0; }
          const h = (min - d) / 2;
          a.x += dx * h; a.z += dz * h; c.x -= dx * h; c.z -= dz * h;
          const vn = (a.vx - c.vx) * dx + (a.vz - c.vz) * dz;
          if (vn < 0) {
            const k = (-(1 + R.barrelBounce) * vn) / 2;
            a.vx += dx * k; a.vz += dz * k; c.vx -= dx * k; c.vz -= dz * k;
          }
        }
      }
      for (const b of bs) {
        for (const [x, z, r, ux, uz] of bodies) this.pushFrom(b, x, z, r + R.bodyRadius[b.kind], ux, uz, R.bodyBounce);
        if (step) this.wallBox(b);
        if (stageOn()) this.wallCliff(b);
        this.edge(b);
      }
    }
    // 挟まれて解き切れない（敵とプレイヤーの間など、押し戻しが往復する）物は、重ならない一番近い点へ逃がして止める
    for (const b of bs) if (!this.free(b, b.x, b.z, bodies, step, R.squeezeSlack)) this.escape(b, bodies, step);
    for (const b of bs) {
      const v = Math.hypot(b.vx, b.vz);
      if (v > R.stopSpeed && !b.moving) { b.moving = true; b.since = this.time; b.stopSec = -1; }
      else if (v <= R.stopSpeed && b.moving) { b.vx = b.vz = 0; b.moving = false; b.stopSec = this.time - b.since; }
    }
  }

  /** b を (x, z) に置いた時、敵・プレイヤー・他の物・段差に重ならず場の内側か（slack (m) までの重なりは許す） */
  private free(b: Barrel, x: number, z: number, bodies: [number, number, number, number, number][], step: boolean, slack: number): boolean {
    const r = R.bodyRadius[b.kind];
    const lim = FLOOR.size / 2 - R.edgeInset - r;
    if (Math.abs(x) > lim + slack || Math.abs(z) > lim + slack) return false;
    for (const [bx, bz, br] of bodies) if (Math.hypot(x - bx, z - bz) < br + r - slack) return false;
    for (const c of this.barrels) if (c !== b && !c.broken && Math.hypot(x - c.x, z - c.z) < R.bodyRadius[c.kind] + r - slack) return false;
    if (stageOn()) {
      const y = stageHeight(b.px, b.pz) + b.air;
      if (pushFromCliff({ x, y, z }, { x: b.px, y, z: b.pz }, r - slack)) return false;
    }
    if (step) {
      const qx = THREE.MathUtils.clamp(x, JUMP_STEP.x - JUMP_STEP.width / 2, JUMP_STEP.x + JUMP_STEP.width / 2);
      const qz = THREE.MathUtils.clamp(z, JUMP_STEP.z - JUMP_STEP.depth / 2, JUMP_STEP.z + JUMP_STEP.depth / 2);
      if (Math.hypot(x - qx, z - qz) < r - slack) return false;
    }
    return true;
  }

  /** 重ならない一番近い点へ移して止める。候補 = 近くの円（敵・プレイヤー・他の物の中心から半径の和）への射影と、円どうしの交点（少し外へ） */
  private escape(b: Barrel, bodies: [number, number, number, number, number][], step: boolean): void {
    const r = R.bodyRadius[b.kind];
    const circles: [number, number, number][] = bodies.map(([x, z, br]) => [x, z, br + r + R.escapeGap]);
    for (const c of this.barrels) if (c !== b && !c.broken) circles.push([c.x, c.z, R.bodyRadius[c.kind] + r + R.escapeGap]);
    const near = circles.filter(([x, z, m]) => Math.hypot(b.x - x, b.z - z) < m + R.escapeReach);
    const cand: [number, number][] = [];
    for (const [x, z, m] of near) {
      const d = Math.hypot(b.x - x, b.z - z);
      if (d > 0) cand.push([x + ((b.x - x) / d) * m, z + ((b.z - z) / d) * m]);
    }
    for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
      const [x1, z1, m1] = near[i], [x2, z2, m2] = near[j];
      const d = Math.hypot(x2 - x1, z2 - z1);
      if (d <= 0 || d > m1 + m2 || d < Math.abs(m1 - m2)) continue;
      const a = (m1 * m1 - m2 * m2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, m1 * m1 - a * a));
      const mx = x1 + ((x2 - x1) * a) / d, mz = z1 + ((z2 - z1) * a) / d;
      cand.push([mx + ((z2 - z1) * h) / d, mz - ((x2 - x1) * h) / d], [mx - ((z2 - z1) * h) / d, mz + ((x2 - x1) * h) / d]);
    }
    let best: [number, number] | null = null; let bd = Infinity;
    for (const [x, z] of cand) {
      const d = Math.hypot(x - b.x, z - b.z);
      if (d < bd && this.free(b, x, z, bodies, step, 0)) { bd = d; best = [x, z]; }
    }
    if (!best) return;
    b.x = best[0]; b.z = best[1]; b.vx = b.vz = 0;
  }

  /** 円 (x, z, min) の外へ b を押し出し、相手の速度 (ux, uz) に対して反発係数 e で跳ねる */
  private pushFrom(b: Barrel, x: number, z: number, min: number, ux: number, uz: number, e: number): void {
    let dx = b.x - x, dz = b.z - z;
    const d = Math.hypot(dx, dz);
    if (d >= min) return;
    if (d > 0) { dx /= d; dz /= d; } else { dx = 1; dz = 0; }
    b.x = x + dx * min; b.z = z + dz * min;
    const vn = (b.vx - ux) * dx + (b.vz - uz) * dz;
    if (vn < 0) { b.vx -= (1 + e) * vn * dx; b.vz -= (1 + e) * vn * dz; }
  }

  /** 崖の面から離し、面へ向かう速度を跳ね返す（PBI-75c1） */
  private wallCliff(b: Barrel): void {
    const at = { x: b.x, y: stageHeight(b.px, b.pz) + b.air, z: b.z };
    const c = pushFromCliff(at, { x: b.px, y: at.y, z: b.pz }, R.bodyRadius[b.kind]);
    if (!c) return;
    b.x = at.x; b.z = at.z;
    const vn = b.vx * c.nx + b.vz * c.nz;
    if (vn < 0) { b.vx -= (1 + R.wallBounce) * vn * c.nx; b.vz -= (1 + R.wallBounce) * vn * c.nz; }
  }

  /** 崖の縁から出たら、その高さから落とす（PBI-75c1）。tick の終わりに 1 回 */
  private drop(b: Barrel, dt: number): void {
    const prev = { x: b.px, z: b.pz };
    if (leftCliff(b, prev)) { b.air += Math.max(0, stageHeight(b.px, b.pz) - stageHeight(b.x, b.z)); b.vy = 0; }
    if (b.air > 0) { b.vy -= STAGE.cliff.gravity * dt; b.air = Math.max(0, b.air + b.vy * dt); }
    b.px = b.x; b.pz = b.z;
  }

  /** 段差の箱（天面 width × depth）の外へ押し出す（角は丸く、辺は平らな壁） */
  private wallBox(b: Barrel): void {
    const r = R.bodyRadius[b.kind];
    const hx = JUMP_STEP.width / 2, hz = JUMP_STEP.depth / 2;
    const qx = THREE.MathUtils.clamp(b.x, JUMP_STEP.x - hx, JUMP_STEP.x + hx);
    const qz = THREE.MathUtils.clamp(b.z, JUMP_STEP.z - hz, JUMP_STEP.z + hz);
    if (qx !== b.x || qz !== b.z) { this.pushFrom(b, qx, qz, r, 0, 0, R.wallBounce); return; }
    // 中心が箱の中: 一番近い辺から外へ
    const ex = [b.x - (JUMP_STEP.x - hx), JUMP_STEP.x + hx - b.x, b.z - (JUMP_STEP.z - hz), JUMP_STEP.z + hz - b.z];
    const k = ex.indexOf(Math.min(...ex));
    if (k < 2) { b.x = k ? JUMP_STEP.x + hx + r : JUMP_STEP.x - hx - r; if ((k ? -1 : 1) * b.vx > 0) b.vx = -R.wallBounce * b.vx; }
    else { b.z = k === 3 ? JUMP_STEP.z + hz + r : JUMP_STEP.z - hz - r; if ((k === 3 ? -1 : 1) * b.vz > 0) b.vz = -R.wallBounce * b.vz; }
  }

  /** 場の端（床の内側 edgeInset）に収め、外へ向かう速度を跳ね返す */
  private edge(b: Barrel): void {
    const lim = FLOOR.size / 2 - R.edgeInset - R.bodyRadius[b.kind];
    if (b.x > lim) { b.x = lim; if (b.vx > 0) b.vx = -R.wallBounce * b.vx; }
    if (b.x < -lim) { b.x = -lim; if (b.vx < 0) b.vx = -R.wallBounce * b.vx; }
    if (b.z > lim) { b.z = lim; if (b.vz > 0) b.vz = -R.wallBounce * b.vz; }
    if (b.z < -lim) { b.z = -lim; if (b.vz < 0) b.vz = -R.wallBounce * b.vz; }
  }

  /** smoke 用: 今の重なり (m。負 = 一番近い隙間)。bb 樽どうし・be 樽と敵・bp 樽とプレイヤー（足元が bodyHeight 以上は除く）、
   *  edge = 場の端までの一番近い隙間、step = 段差までの一番近い隙間（層 jumpStep OFF なら -Infinity）、out = 場の外の数、inStep = 段差に食い込んだ数 */
  overlaps(): { bb: number; be: number; bp: number; edge: number; step: number; out: number; inStep: number } {
    const bs = this.barrels.filter((b) => !b.broken); let bb = -Infinity, be = -Infinity, bp = -Infinity, edge = -Infinity, st = -Infinity, out = 0, inStep = 0;
    for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) bb = Math.max(bb, R.bodyRadius[bs[i].kind] + R.bodyRadius[bs[j].kind] - Math.hypot(bs[i].x - bs[j].x, bs[i].z - bs[j].z));
    const pen = (b: Barrel, p: THREE.Vector3, r: number): number => (p.y - stageHeight(p.x, p.z) >= R.bodyHeight ? -Infinity : r + R.bodyRadius[b.kind] - Math.hypot(b.x - p.x, b.z - p.z));
    const step = layers.isOn('jumpStep');
    for (const b of bs) {
      const r = R.bodyRadius[b.kind];
      bp = Math.max(bp, pen(b, this.player.position, PLAYER.radius));
      for (const e of this.enemies) if (e.root.visible) be = Math.max(be, pen(b, e.root.position, bodyOf(e).radius));
      const lim = FLOOR.size / 2 - R.edgeInset - r;
      const e = Math.max(Math.abs(b.x), Math.abs(b.z)) - lim;
      edge = Math.max(edge, e);
      if (e > 1e-9) out++;
      if (step) {
        const qx = THREE.MathUtils.clamp(b.x, JUMP_STEP.x - JUMP_STEP.width / 2, JUMP_STEP.x + JUMP_STEP.width / 2);
        const qz = THREE.MathUtils.clamp(b.z, JUMP_STEP.z - JUMP_STEP.depth / 2, JUMP_STEP.z + JUMP_STEP.depth / 2);
        const g = r - Math.hypot(b.x - qx, b.z - qz);
        st = Math.max(st, g);
        if (g > 1e-6) inStep++;
      }
    }
    return { bb, be, bp, edge, step: st, out, inStep };
  }

  /** 今の速度の向きへ dist (m) 進め、樽は進む向きへ向きを変えて転がす */
  private advance(b: Barrel, dist: number, v: number): void {
    if (v <= 0) return;
    const ux = b.vx / v, uz = b.vz / v;
    b.x += ux * dist; b.z += uz * dist;
    b.heading = Math.atan2(-uz, ux);
    if (!b.kind) b.roll += dist / R.barrelRadius;
  }

  /** 今の場所の地面に置き直す（PBI-75b1b。地形を作った後と、層 swStage の切替で呼ぶ） */
  settle(): void {
    for (const b of this.sceneBarrels) { if (!b.broken) pushFromRocks(b, b, R.bodyRadius[b.kind]); this.pose(b); } // PBI-75c2a: 岩の中なら外へ
  }

  /** ステージの種類の切替（PBI-75d1a）の前に呼ぶ。返した関数を切替の後に呼ぶと、岩と崖の面の外の地面に置き、破片は地面からの高さを保つ（転がる速さ・落ちる途中の高さはそのまま） */
  restage(): () => void {
    const bits = this.sceneBarrels.flatMap((b) => (b.debris ?? []).filter((d) => d.alive)).map((d) => ({ d, up: d.y - drawnHeight(d.x, d.z) }));
    return () => {
      for (const b of this.sceneBarrels) {
        if (b.broken) continue;
        const r = R.bodyRadius[b.kind];
        pushFromRocks(b, b, r);
        const at = { x: b.x, y: stageHeight(b.x, b.z), z: b.z };
        pushFromCliff(at, { ...at }, r);
        b.x = b.px = at.x;
        b.z = b.pz = at.z;
        this.pose(b);
      }
      for (const { d, up } of bits) { d.y = drawnHeight(d.x, d.z) + up; d.mesh.position.y = d.y; }
    };
  }

  /** メッシュを描いた地面に置く（斜面では傾ける。坂では転がらない = x/z の動きは平らな床と同じ）。樽は軸（局所 z）を進む向きに直交させ、軸まわりに転がす */
  private pose(b: Barrel): void {
    if (!b.obj) return;
    if (b.kind) { b.obj.quaternion.identity(); standOnStage(b.obj, b.x, b.z, R.crateSize / 2); b.obj.position.y += b.air; return; }
    // 局所 x を進む向きへ（y 回転 = heading）。局所 z（軸）まわりに −roll で前へ転がる
    qYaw.setFromAxisAngle(yAxis, b.heading);
    qRoll.setFromAxisAngle(zAxis, -b.roll);
    b.obj.quaternion.copy(qYaw).multiply(qRoll);
    standOnStage(b.obj, b.x, b.z, R.barrelRadius);
    b.obj.position.y += b.air;
  }
}
