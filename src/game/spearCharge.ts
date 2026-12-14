// 槍の突撃（PBI-46。層 spearCharge。槍だけ）。地面の長押しでその点へ突進し、進路の敵を左右へ弾く。
// 入力: スマホ = 右半分の攻撃域（下 touchAttackZoneFrac）より上の地面を長押し、PC = 右クリック長押し（マウス位置）、
// キー SPEAR_CHARGE.key 長押し = 向き x 最大距離。地面の短いタップは離した時に通常の攻撃（onTap）。OFF = 何も引き取らない（S013）。
import * as THREE from 'three';
import { SPEAR_CHARGE as C } from '../tuning';
import { layers } from '../engine/layers';
import { currentWeapon } from '../weapons';
import type { Enemy } from './enemies';

const LAYER = 'spearCharge' as const;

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
  camera: THREE.Camera;
  canvas: HTMLElement;
  enemies: Enemy[];
  playerPos: () => THREE.Vector3;
  getFacing: () => number;
  setFacing: (a: number) => void;
  /** 突撃を始めてよいか（振り中・被弾の操作不能中・防御中は待つ） */
  canStart: () => boolean;
  push: (id: string, dx: number, dz: number, speed: number, maxDist: number) => void;
  hitStop: (steps: number) => void;
  /** 地面の短いタップを離した時の通常の攻撃 */
  onTap: () => void;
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

  constructor(scene: THREE.Scene, private d: SpearChargeDeps) {
    const m = C.marker;
    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(m.innerRadius, m.outerRadius, m.segments),
      new THREE.MeshBasicMaterial({ color: m.color, transparent: true, opacity: m.opacity, side: THREE.DoubleSide, depthWrite: false }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.visible = false;
    scene.add(this.marker);
    d.canvas.addEventListener('contextmenu', (e) => { if (this.active) e.preventDefault(); });
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.reset(); });
  }

  /** 層 ON かつ槍を持っている */
  get active(): boolean { return layers.isOn(LAYER) && currentWeapon().id === C.weaponId; }

  get charging(): boolean { return this.remaining > 0; }

  /** Input の押下を引き取るか（Input.setGroundClaim に渡す） */
  claim = (e: PointerEvent): boolean => {
    if (!this.active || this.press) return false;
    const isMouse = e.pointerType === 'mouse';
    const ground = isMouse ? e.button === C.mouseButton
      : e.clientX >= window.innerWidth / 2 && e.clientY < window.innerHeight * (1 - C.touchAttackZoneFrac);
    if (!ground) return false;
    this.press = { kind: isMouse ? 'mouse' : 'touch', pointerId: e.pointerId, x: e.clientX, y: e.clientY, held: 0, fired: false };
    if (isMouse) e.preventDefault();
    return true;
  };

  reset(): void {
    this.press = null;
    this.remaining = 0;
    this.marker.visible = false;
  }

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
    if (e.code !== C.key || e.repeat || !this.active || this.press) return;
    e.preventDefault();
    this.press = { kind: 'key', pointerId: -1, x: 0, y: 0, held: 0, fired: false };
  };

  private onKeyUp = (e: KeyboardEvent) => {
    if (e.code === C.key && this.press?.kind === 'key') this.press = null;
  };

  /** 画面座標 → 地面の点（当たらなければ null） */
  private groundAt(x: number, y: number): THREE.Vector3 | null {
    const r = this.d.canvas.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return null;
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.d.camera);
    return this.ray.ray.intersectPlane(this.plane, this.hitPoint);
  }

  private begin(p: Press): void {
    const pos = this.d.playerPos();
    const pt = p.kind === 'key' ? null : this.groundAt(p.x, p.y);
    let dist = C.maxDistance;
    let a = this.d.getFacing();
    this.aimedAtPoint = !!pt;
    if (pt) {
      const dx = pt.x - pos.x;
      const dz = pt.z - pos.z;
      const len = Math.hypot(dx, dz);
      if (len < C.minDistance) dist = C.minDistance;
      else { a = Math.atan2(-dz, dx); dist = Math.min(len, C.maxDistance); }
    }
    this.d.setFacing(a);
    this.dirX = Math.cos(a);
    this.dirZ = -Math.sin(a);
    this.remaining = dist;
    this.planned = dist;
    this.traveled = 0;
    this.knocked = 0;
    this.hitIds.clear();
    this.sides.clear();
    this.start.copy(pos);
    this.charges++;
    this.marker.position.set(pos.x + this.dirX * dist, C.marker.y, pos.z + this.dirZ * dist);
    this.marker.visible = true;
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない）。プレイヤー移動の後に呼ぶ */
  updateSim(dt: number): void {
    if (!this.active) { if (this.press || this.charging) this.reset(); return; }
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
      if (along < -C.hitBack || along > C.hitFront || Math.abs(lat) > C.hitHalfWidth) continue;
      const side = lat === 0 ? C.centerSide : Math.sign(lat);
      this.hitIds.add(e.id);
      this.sides.set(e.id, side);
      this.knocked++;
      this.d.push(e.id, nx * side + this.dirX * C.forwardMix, nz * side + this.dirZ * C.forwardMix, C.knockSpeed, C.knockDistance);
      this.d.hitStop(C.hitStopSteps);
    }
    if (this.remaining <= 0) { this.remaining = 0; this.marker.visible = false; }
  }
}
