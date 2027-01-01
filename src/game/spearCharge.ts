// 槍の突撃（PBI-46。層 swWeapon。槍だけ）。地面の長押しでその点へ突進し、進路の敵を左右へ弾く。
// 入力: スマホ = 右半分の攻撃域（下 touchAttackZoneFrac）より上の地面を長押し、PC = 右クリック長押し（マウス位置）、
// キー SPEAR_CHARGE.key 長押し = 向き x 最大距離。地面の短いタップは離した時に通常の攻撃（onTap）。OFF = 何も引き取らない（S013）。
// PBI-47: mode 'skewer'（層 swWeapon・大剣・GREATSWORD_CHARGE）で同じ入力・突進を流用し、進路の敵を串刺しにして到達点まで運び、切り上げて打ち上げる。
import * as THREE from 'three';
import { SPEAR_CHARGE, GREATSWORD_CHARGE, LOOP, PLAYER, STAGE } from '../tuning';
import { layers } from '../engine/layers';
import { currentWeapon } from '../weapons';
import { meleeLevel, stageHeight, stageRayHit } from './stage';
import { drapeOnStage } from './stageDrape';
import { pushFromCliff } from './cliffWalk';
import { bodyReach, type Enemy } from './enemies';
import { pushFromRocks } from './rockWalk';

type ChargeCfg = Pick<typeof SPEAR_CHARGE, 'weaponId' | 'holdSec' | 'maxDistance' | 'minDistance' | 'speed' | 'hitHalfWidth' | 'hitFront' | 'hitBack'
  | 'touchAttackZoneFrac' | 'mouseButton' | 'key' | 'marker'>;

/** 突撃の種類: knock = 槍（PBI-46。左右へ弾く）、skewer = 大剣（PBI-47。串刺しで運んで切り上げ） */
/** 突撃の層（槍・大剣とも） */
const LAYER = 'swWeapon';
export interface ChargeMode { cfg: ChargeCfg; mode: 'knock' | 'skewer' }
const SPEAR_MODE: ChargeMode = { cfg: SPEAR_CHARGE, mode: 'knock' };
export const GREATSWORD_MODE: ChargeMode = { cfg: GREATSWORD_CHARGE, mode: 'skewer' };
const G = GREATSWORD_CHARGE;

interface Foot { x: number; y: number; z: number }
interface Carried { e: Enemy; lat: number; from: THREE.Vector3 }
interface Airborne { e: Enemy; vy: number }

interface Press {
  kind: 'touch' | 'mouse' | 'key';
  pointerId: number;
  x: number;
  y: number;
  held: number;
  /** 長押しが成立して突撃を出した（離しても通常攻撃を出さない・押し続けても繰り返さない） */
  fired: boolean;
}

export interface SpearChargeDeps {
  /** 画面の点から地面の狙いを読むカメラ（PBI-75c4） */
  aimCamera: () => THREE.Camera;
  canvas: HTMLElement;
  enemies: Enemy[];
  playerPos: () => THREE.Vector3;
  getFacing: () => number;
  setFacing: (a: number) => void;
  /** 突撃を始めてよいか（振り中・被弾の操作不能中・防御中は待つ） */
  canStart: () => boolean;
  /** 練習用の段差の側面から p を出す / p の足が下りる地面の高さ（着く点の先読み。PBI-75c3） */
  stepOut: (p: Foot, prev: Foot) => void;
  groundUnder: (p: Foot) => number;
  push: (id: string, dx: number, dz: number, speed: number, maxDist: number) => void;
  hitStop: (steps: number) => void;
  /** 地面の短いタップを離した時の通常の攻撃 */
  onTap: () => void;
  /** PBI-58: 突撃のヒット（弾き・串刺し・切り上げ）を通常の攻撃と同じくヒット数・ダメージ・hitStreak に数える。押し・ヒットストップの前に呼ぶ */
  onHit: (e: Enemy, damage: number) => void;
}

export class SpearCharge {
  private press: Press | null = null;
  private dirX = 0;
  private dirZ = 0;
  private remaining = 0;
  private hitIds = new Set<string>();
  private ray = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  private hitPoint = new THREE.Vector3();
  private marker: THREE.Mesh;
  /** 突撃の回数・直近の到達距離・予定距離・弾いた敵の数・狙いが地面の点か（smoke 用） */
  charges = 0;
  traveled = 0;
  planned = 0;
  knocked = 0;
  aimedAtPoint = false;
  /** 直近の突撃の始点・向き（smoke で弾いた側を確かめる） */
  readonly start = new THREE.Vector3();
  /** 弾いた敵 id → 側（1 = 左、-1 = 右） */
  readonly sides = new Map<string, number>();

  /** PBI-47（skewer）: 串刺しにして運んだ敵の数・運んだ距離 (m。敵ごと、串刺し位置 → 切り上げ位置)・切り上げた敵の最高点 (m)・切り上げ回数 */
  carriedCount = 0;
  readonly carriedDist = new Map<string, number>();
  maxLaunchY = 0;
  launches = 0;
  /** PBI-47b: 直近の切り上げで足したヒットストップ (step)・切り上げの初速 (m/s)・切り上げた tick の位置と向き（見せ方が使う）・切り上げの通し番号 */
  lastLaunchStop = 0;
  lastLaunchVy = 0;
  readonly launchPos = new THREE.Vector3();
  launchAngle = 0;
  /** PBI-47b 部品 gcLaunchLift が実効 ON か（main で GreatswordChargeFx に繋ぐ。OFF = S027 の初速 launchUp） */
  launchLift: () => boolean = () => false;
  private carried: Carried[] = [];
  /** 岩・崖に当たって止まった大剣の突撃が、次の tick に切り上げる（PBI-75c3） */
  private launchDue = false;
  private airborne: Airborne[] = [];
  private carryClock = 0;
  /** この tick に運びが位置を書いた敵と、書く前の位置（PBI-75c2f。切り上げた tick も含む） */
  private readonly dragged = new Map<Enemy, { x: number; z: number }>();

  private get C(): ChargeCfg { return this.m.cfg; }

  constructor(scene: THREE.Scene, private d: SpearChargeDeps, private m: ChargeMode = SPEAR_MODE) {
    const C = m.cfg;
    const mk = C.marker;
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(mk.innerRadius, mk.outerRadius, mk.segments),
      new THREE.MeshBasicMaterial({ color: mk.color, transparent: true, opacity: mk.opacity, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    scene.add(drapeOnStage(this.marker));
    d.canvas.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    layers.subscribe((id, on) => { if (id === LAYER && !on) { this.stopRise(); this.reset(); } });
  }

  /** 層 ON かつ槍を持っている */
  get active(): boolean { return layers.isOn(LAYER) && currentWeapon().id === this.C.weaponId; }

  get charging(): boolean { return this.remaining > 0; }
  /** 突撃までの長押しの進み（0..1。押していない・始まった後は 0。体の見た目用。PBI-74d1） */
  get pressRatio(): number { return this.press && !this.press.fired && !this.charging ? Math.min(1, this.press.held / this.C.holdSec) : 0; }
  /**
   * 突撃の着く予定の点（PBI-75d1f。俯瞰のカメラが先に向かう）。走っている間と、長押しが終わる leadSec 秒前から（始まった後の running で分かる）。
   * aimed = 画面の点を指している（PBI-75c4。カメラが動いても指した地面がずれないよう、狙いは aimCamera で読む）
   */
  rushTo(leadSec: number): { x: number; z: number; running: boolean; aimed: boolean } | null {
    const pos = this.d.playerPos();
    if (this.charging) return { ...this.endOf(pos, this.dirX, this.dirZ, this.remaining), running: true, aimed: false };
    const p = this.press;
    if (!this.active || !p || p.fired || p.held < this.C.holdSec - leadSec || !this.d.canStart()) return null;
    const { a, dist } = this.aimOf(p);
    return { ...this.endOf(pos, Math.cos(a), -Math.sin(a), dist), running: false, aimed: p.kind !== 'key' };
  }

  /** pos から (dx, dz) へ dist 進む突撃の終わりの点（PBI-75c3）。岩・崖・練習用の段差で止まる・滑るなら、実際と同じ刻みと当たりで進めた所。どちらにも触れなければまっすぐ先の点。二刀の突進斬りの先回りも使う（PBI-83 直し）。slides = 岩に正面から当たっても止まらずに滑り続ける動き（二刀。PBI-83b） */
  endOf(pos: THREE.Vector3, dx: number, dz: number, dist: number, slides = false): { x: number; z: number } {
    const p = { x: pos.x, y: pos.y, z: pos.z };
    let touched = false;
    for (let left = dist; left > 0;) {
      const prev = { ...p };
      const step = Math.min(this.C.speed * LOOP.fixedDt, left);
      left -= step;
      p.x += dx * step;
      p.z += dz * step;
      const [sx, sz] = [p.x, p.z];
      this.d.stepOut(p, prev);
      if (this.pushedBack(p.x - sx, p.z - sz, dx, dz) > 0) touched = true; // PBI-75c4
      else { p.x = sx; p.z = sz; }
      const [x, z] = [p.x, p.z];
      const rock = pushFromRocks(p, prev, PLAYER.radius);
      if (pushFromCliff(p, prev, PLAYER.radius) || rock) {
        const back = this.pushedBack(p.x - x, p.z - z, dx, dz);
        if (back > 0) touched = true;
        else { p.x = x; p.z = z; } // 崖の上から出て落ち始めた分（ここでは落ちる途中の高さを見ない）
        if (!slides && this.halts(back)) break;
      }
      p.y = this.d.groundUnder(p);
    }
    return touched ? { x: p.x, z: p.z } : { x: pos.x + dx * dist, z: pos.z + dz * dist };
  }

  /** (x, z) だけ戻された量のうち、向き (dx, dz) と逆の分 (m) */
  private pushedBack(x: number, z: number, dx: number, dz: number): number { return -(x * dx + z * dz); }
  /** 1 tick にこれだけ戻されたら、正面から当たったとみなして止まるか */
  private halts(back: number): boolean { return back > this.C.speed * LOOP.fixedDt * STAGE.cliff.haltRatio; }
  /** 直近の突撃の向き（数学平面の角度。PBI-46b の見せ方が使う） */
  get angle(): number { return Math.atan2(-this.dirZ, this.dirX); }

  /** タッチの溜めの領域（描画領域の右半分の上側。比較の分割 PBI-09b2 では A の領域が画面の一部。全面なら window と同じ） */
  private inGroundZone(e: PointerEvent): boolean {
    const r = this.d.canvas.getBoundingClientRect();
    return e.clientX - r.left >= r.width / 2 && e.clientY - r.top < r.height * (1 - this.C.touchAttackZoneFrac);
  }

  /** Input の押下を引き取るか（Input.setGroundClaim に渡す） */
  claim = (e: PointerEvent): boolean => {
    if (!this.active || this.press) return false;
    const C = this.C;
    const isMouse = e.pointerType === 'mouse';
    const ground = isMouse ? e.button === C.mouseButton
      : this.inGroundZone(e);
    if (!ground) return false;
    this.press = { kind: isMouse ? 'mouse' : 'touch', pointerId: e.pointerId, x: e.clientX, y: e.clientY, held: 0, fired: false };
    if (isMouse) e.preventDefault();
    return true;
  };

  /** 押下・突進・運びを捨てる。打ち上げた敵は層 OFF・持ち替え後も同じ重力で落ちて着地する（PBI-58。S027 は 1 tick で y = 0） */
  reset(): void {
    this.press = null;
    this.remaining = 0;
    this.marker.visible = false;
    this.carried = [];
    this.launchDue = false;
  }

  /**
   * PBI-59（PO 決定 S028）: 層 OFF の瞬間、打ち上げ中の敵の上向きの速さを捨て（下向きはそのまま）、運び中で宙にいる敵も落ちる列へ入れる。
   * 次の step からその高さで通常の重力（G.gravity）だけで落ち、着地で y = 0。OFF 後に上がり続けない。
   */
  private stopRise(): void {
    for (const a of this.airborne) a.vy = Math.min(a.vy, 0);
    for (const c of this.carried) {
      const q = c.e.root.position;
      if (q.y > stageHeight(q.x, q.z) && !this.airborne.some((a) => a.e === c.e)) this.airborne.push({ e: c.e, vy: 0 });
    }
  }

  /** PBI-59: 上向きの速さを持って落ちる列にいる敵の数（smoke 用。層 OFF の次 tick で 0） */
  get rising(): number { return this.airborne.filter((a) => a.vy > 0).length; }

  /** PBI-47b: 打ち上げて落ちている途中の敵（見せ方の影・高さ線が使う） */
  get airborneEnemies(): Enemy[] { return this.airborne.map((a) => a.e); }

  /** PBI-58: 層 OFF 後に落ちている途中の敵の数（smoke 用） */
  get falling(): number { return this.airborne.length; }

  private onMove = (e: PointerEvent) => {
    if (this.press && this.press.kind !== 'key' && e.pointerId === this.press.pointerId) { this.press.x = e.clientX; this.press.y = e.clientY; }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || p.kind === 'key' || e.pointerId !== p.pointerId) return;
    this.press = null;
    if (p.kind === 'touch' && !p.fired && this.active) this.d.onTap();
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.code !== this.C.key || e.repeat || !this.active || this.press) return;
    e.preventDefault();
    this.press = { kind: 'key', pointerId: -1, x: 0, y: 0, held: 0, fired: false };
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === this.C.key && this.press?.kind === 'key') this.press = null;
  };

  /** 画面座標 → 地面の点（起伏の面。層 swStage OFF は y = 0。当たらなければ null） */
  private groundAt(x: number, y: number): THREE.Vector3 | null {
    const r = this.d.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.d.aimCamera());
    return stageRayHit(this.ray.ray, this.hitPoint) ?? this.ray.ray.intersectPlane(this.plane, this.hitPoint);
  }

  /** 押下が指す突撃の向き（数学平面の角度）と距離。atPoint = 地面の点を指している（PBI-75c4 で begin から分けた） */
  private aimOf(p: Press): { a: number; dist: number; atPoint: boolean } {
    const C = this.C;
    const a = this.d.getFacing();
    const pt = p.kind === 'key' ? null : this.groundAt(p.x, p.y);
    if (!pt) return { a, dist: C.maxDistance, atPoint: false };
    const pos = this.d.playerPos();
    const dx = pt.x - pos.x;
    const dz = pt.z - pos.z;
    const len = Math.hypot(dx, dz);
    if (len < C.minDistance) return { a, dist: C.minDistance, atPoint: true };
    return { a: Math.atan2(-dz, dx), dist: Math.min(len, C.maxDistance), atPoint: true };
  }

  private begin(p: Press): void {
    const C = this.C;
    const pos = this.d.playerPos();
    const { a, dist, atPoint } = this.aimOf(p);
    this.aimedAtPoint = atPoint;
    this.d.setFacing(a);
    this.dirX = Math.cos(a);
    this.dirZ = -Math.sin(a);
    this.remaining = dist;
    this.planned = dist;
    this.traveled = 0;
    this.knocked = 0;
    this.hitIds.clear();
    this.sides.clear();
    this.carried = [];
    this.carriedCount = 0;
    this.carriedDist.clear();
    this.carryClock = 0;
    this.start.copy(pos);
    this.charges++;
    const mx = pos.x + this.dirX * dist;
    const mz = pos.z + this.dirZ * dist;
    this.marker.position.set(mx, stageHeight(mx, mz) + C.marker.y, mz);
    this.marker.visible = true;
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない）。プレイヤー移動の後に呼ぶ */
  updateSim(dt: number): void {
    this.dragged.clear();
    this.updateAirborne(dt);
    if (!this.active) { if (this.press || this.charging || this.carried.length) this.reset(); return; }
    if (this.launchDue) { this.launchDue = false; this.launch(); }
    const C = this.C;
    const p = this.press;
    if (p && !p.fired && !this.charging) {
      p.held += dt;
      if (p.held >= C.holdSec && this.d.canStart()) { p.fired = true; this.begin(p); }
    }
    if (!this.charging) return;
    const pos = this.d.playerPos();
    const step = Math.min(C.speed * dt, this.remaining);
    pos.x += this.dirX * step;
    pos.z += this.dirZ * step;
    this.remaining -= step;
    this.traveled += step;
    // 進路の敵を左右へ弾く（左の法線 = (dirZ, -dirX)。facing は atan2(-dz, dx) なので左 = +90°）
    const nx = this.dirZ;
    const nz = -this.dirX;
    for (const e of this.d.enemies) {
      if (this.hitIds.has(e.id)) continue;
      const rx = e.root.position.x - pos.x;
      const rz = e.root.position.z - pos.z;
      const along = rx * this.dirX + rz * this.dirZ;
      const lat = rx * nx + rz * nz;
      const body = bodyReach(e); // PBI-69a
      if (along + body < -C.hitBack || along - body > C.hitFront || Math.abs(lat) - body > C.hitHalfWidth) continue;
      if (!meleeLevel(pos, e.root.position)) continue; // PBI-75b2b: 進むうちに高低差が縮めば、その時に当たる
      this.hitIds.add(e.id);
      if (this.m.mode === 'skewer') { this.skewer(e, lat); continue; }
      const S = SPEAR_CHARGE;
      const side = lat === 0 ? S.centerSide : Math.sign(lat);
      this.sides.set(e.id, side);
      this.knocked++;
      this.d.onHit(e, S.knockDamage);
      this.d.push(e.id, nx * side + this.dirX * S.forwardMix, nz * side + this.dirZ * S.forwardMix, S.knockSpeed, S.knockDistance);
      this.d.hitStop(S.hitStopSteps);
    }
    if (this.m.mode === 'skewer') this.carry(pos, dt);
    if (this.remaining <= 0) {
      this.remaining = 0;
      this.marker.visible = false;
      if (this.m.mode === 'skewer') this.launch();
    }
  }

  /** PBI-47: 串刺しにする（押しの速度を止め、運ぶ列に入れる。短いヒットストップ） */
  private skewer(e: Enemy, lat: number): void {
    this.carried.push({ e, lat: lat * G.carryLateralKeep, from: e.root.position.clone() });
    this.carriedCount++;
    this.d.onHit(e, G.skewerDamage);
    this.d.push(e.id, this.dirX, this.dirZ, 0, 0);
    this.d.hitStop(G.carryHitStopSteps);
  }

  /** PBI-47: 運ぶ（刃の前 carryFront に寄せる）。運ぶ間は carryHitInterval ごとに短いヒットストップ */
  private carry(pos: THREE.Vector3, dt: number): void {
    if (!this.carried.length) return;
    const nx = this.dirZ;
    const nz = -this.dirX;
    for (const c of this.carried) {
      this.dragged.set(c.e, { x: c.e.root.position.x, z: c.e.root.position.z });
      c.e.root.position.x = pos.x + this.dirX * G.carryFront + nx * c.lat;
      c.e.root.position.z = pos.z + this.dirZ * G.carryFront + nz * c.lat;
    }
    this.carryClock += dt;
    if (this.carryClock >= G.carryHitInterval) { this.carryClock -= G.carryHitInterval; this.d.hitStop(G.carryHitStopSteps); }
  }

  /** PBI-47: 到達点で切り上げ（上へ放物線 + 前へ押す。大きめのヒットストップ） */
  private launch(): void {
    if (!this.carried.length) return;
    const vy = this.launchLift() ? liftVy(G.launchHeight, G.gravity, LOOP.fixedDt) : G.launchUp;
    for (const c of this.carried) {
      const q = c.e.root.position;
      this.carriedDist.set(c.e.id, Math.hypot(q.x - c.from.x, q.z - c.from.z));
      this.d.onHit(c.e, G.launchDamage);
      this.d.push(c.e.id, this.dirX, this.dirZ, G.launchForwardSpeed, G.launchForwardDistance);
      this.airborne = this.airborne.filter((a) => a.e !== c.e);
      this.airborne.push({ e: c.e, vy });
    }
    this.carried = [];
    this.launches++;
    this.maxLaunchY = 0;
    this.lastLaunchVy = vy;
    this.launchPos.copy(this.d.playerPos());
    this.launchAngle = this.angle;
    // 切り上げのヒットストップは振りのもの（HIT_STOP）とは別の値（PBI-47b。GREATSWORD_CHARGE）
    this.lastLaunchStop = Math.max(0, Math.round(G.launchHitStopSteps));
    this.d.hitStop(this.lastLaunchStop);
  }

  /** 崖の面に当たり、この tick に (dx, dz) だけ戻された（PBI-75c1）: 正面からなら突撃をそこで終える（大剣は次の tick に切り上げ） */
  hitWall(dx: number, dz: number): void {
    if (!this.charging || !this.halts(this.pushedBack(dx, dz, this.dirX, this.dirZ))) return;
    this.remaining = 0;
    this.marker.visible = false; // PBI-75c3
    this.launchDue = this.carried.length > 0;
  }

  /** 倒れた敵（PBI-82a）を運ぶ列から外す。打ち上げの途中なら、そのまま着地まで落とす */
  forget(e: Enemy): void {
    this.carried = this.carried.filter((c) => c.e !== e);
    if (!this.carried.length) this.launchDue = false;
  }

  /** 串刺しで運んでいる敵か（PBI-75c1） */
  carries(e: Enemy): boolean { return this.carried.some((c) => c.e === e); }

  /** この tick に運びが敵 e の位置を書いたなら、書く前の位置（PBI-75c2f） */
  draggedFrom(e: Enemy): { x: number; z: number } | undefined { return this.dragged.get(e); }

  /** 敵 e が打ち上げの途中か（地面の高さに乗せない。PBI-75a1） */
  isAirborne(e: Enemy): boolean { return this.airborne.some((a) => a.e === e); }

  /** PBI-47: 打ち上げた敵の放物線（着地で地面の高さ。層 swStage OFF は y = 0） */
  private updateAirborne(dt: number): void {
    if (!this.airborne.length) return;
    this.airborne = this.airborne.filter((a) => {
      const r = a.e.root.position;
      a.vy -= G.gravity * dt;
      r.y += a.vy * dt;
      if (r.y > this.maxLaunchY) this.maxLaunchY = r.y;
      const ground = stageHeight(r.x, r.z);
      if (r.y <= ground) { r.y = ground; return false; }
      return true;
    });
  }
}

/**
 * PBI-47b: updateAirborne と同じ離散積分（vy -= g dt; y += vy dt）で、最高点がちょうど h (m) になる初速を二分法で求める。
 * 連続の式 sqrt(2gh) だと 1 step ずれで低く出るため。
 */
function liftVy(h: number, g: number, dt: number): number {
  if (!(h > 0) || !(g > 0) || !(dt > 0)) return 0;
  const peak = (v0: number): number => {
    let y = 0; let v = v0; let top = 0;
    for (let i = 0; i < 10000; i++) { v -= g * dt; y += v * dt; if (y > top) top = y; if (v <= 0) break; }
    return top;
  };
  let lo = 0; let hi = Math.sqrt(2 * g * h) + g * dt * 2;
  while (peak(hi) < h) hi *= 2;
  for (let i = 0; i < 50; i++) { const mid = (lo + hi) / 2; if (peak(mid) < h) lo = mid; else hi = mid; }
  return hi;
}
