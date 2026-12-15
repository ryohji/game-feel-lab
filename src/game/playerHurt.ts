// プレイヤーの被弾リアクション（PBI-41a。層 playerHurt）。敵 AI の攻撃が当たると:
// のけぞり（敵から離れる向きへ押し出し + 体を傾ける）・点滅（無敵の間）・短い操作不能・HP 表示（体力処理なし）。
// 層 OFF では何もしない（S016: 発光だけ）。押し出し・タイマーはシミュレーション step（updateSim）、点滅・傾きは描画（updateFx）。
import * as THREE from 'three';
import { MOBILE_PANEL, PLAYER_HURT as H } from '../tuning';
import { layers } from '../engine/layers';
import type { Player } from './player';

export class PlayerHurt {
  /** 操作不能の残り (s) */
  private stun = 0;
  /** 無敵の残り (s) */
  private invuln = 0;
  /** 押し出し（向きの単位ベクトルと速度、進んだ距離） */
  private kdx = 0;
  private kdz = 0;
  private kv = 0;
  private traveled = 0;
  /** 傾きの残り (s) */
  private leanT = 0;
  /** 被弾の経過時間 (s)（点滅の位相） */
  private since = 0;
  /** 被弾した回数・最後に被弾した tick（スモーク用） */
  count = 0;
  lastTick = -1;
  /** 押し出しで動いた距離の最大（スモーク用） */
  maxTraveled = 0;
  hp = H.maxHp;
  private readonly hpEl: HTMLDivElement;
  private readonly axis = new THREE.Vector3();

  constructor(private player: Player, parent: HTMLElement, private body: THREE.Object3D) {
    this.hpEl = document.createElement('div');
    this.hpEl.dataset.ui = 'hp';
    Object.assign(this.hpEl.style, {
      position: 'absolute',
      font: H.hpFont, color: H.hpColor, pointerEvents: 'none', display: 'none',
    });
    // PC 幅は左下へ（上端の層列の見出しボタンと重ならない。PBI-67）。スマホ幅は上端の中央
    const mq = window.matchMedia(`(max-width: ${MOBILE_PANEL.maxWidth}px)`);
    const place = (): void => {
      Object.assign(this.hpEl.style, mq.matches
        ? { top: H.hpTop, bottom: '', left: '50%', transform: 'translateX(-50%)' }
        : { top: '', bottom: H.hpDesktop.bottom, left: H.hpDesktop.left, transform: '' });
    };
    mq.addEventListener('change', place);
    place();
    parent.appendChild(this.hpEl);
  }

  get on(): boolean {
    return layers.isOn('playerHurt');
  }

  /** 操作不能中（入力を捨てる） */
  get stunned(): boolean {
    return this.on && this.stun > 0;
  }

  /** 無敵中（敵の攻撃が当たらない） */
  get invulnerable(): boolean {
    return this.on && this.invuln > 0;
  }

  /** 敵の攻撃が当たった（from = 敵の位置、tick = 被弾した step 番号）。層 OFF なら何もしない。のけぞりに入ったら true */
  hit(from: THREE.Vector3, tick: number): boolean {
    if (!this.on) return false;
    const p = this.player.position;
    let dx = p.x - from.x;
    let dz = p.z - from.z;
    const d = Math.hypot(dx, dz);
    if (d > 1e-6) { dx /= d; dz /= d; } else { dx = -Math.cos(this.player.facing); dz = Math.sin(this.player.facing); }
    this.kdx = dx;
    this.kdz = dz;
    this.kv = H.knockbackSpeed;
    this.traveled = 0;
    this.stun = H.stunTime;
    this.invuln = H.invulnTime;
    this.leanT = H.leanTime;
    this.since = 0;
    this.count++;
    this.lastTick = tick;
    this.hp -= H.damage;
    if (this.hp <= 0) this.hp = H.maxHp;
    return true;
  }

  updateSim(dt: number): void {
    if (!this.on) { if (this.stun > 0 || this.invuln > 0 || this.kv > 0 || this.leanT > 0 || !this.body.visible) this.reset(); return; }
    this.stun = Math.max(0, this.stun - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.since += dt;
    if (this.kv > 0) {
      const step = Math.min(this.kv * dt, H.knockbackDistance - this.traveled);
      if (step > 0) {
        const p = this.player.position;
        p.x += this.kdx * step;
        p.z += this.kdz * step;
        this.traveled += step;
        this.maxTraveled = Math.max(this.maxTraveled, this.traveled);
      }
      this.kv *= Math.exp(-H.knockbackDecay * dt);
      if (step <= 0 || this.traveled >= H.knockbackDistance || this.kv < 1e-3) this.kv = 0;
    }
  }

  updateFx(realDt: number, freeze = false): void {
    const on = this.on;
    this.hpEl.style.display = on ? 'block' : 'none';
    if (on) this.hpEl.textContent = `${H.hpLabel} ${this.hp}/${H.maxHp}`;
    if (!on) return;
    if (!freeze) this.leanT = Math.max(0, this.leanT - realDt);
    const k = H.leanTime > 0 ? this.leanT / H.leanTime : 0;
    if (k > 0) {
      // 敵から離れる向きへ倒す: 軸 = 上 × 押し出し方向
      this.axis.set(this.kdz, 0, -this.kdx).normalize();
      this.player.root.quaternion.setFromAxisAngle(this.axis, H.leanAngle * k);
    } else this.player.root.quaternion.identity();
    this.body.visible = this.invuln <= 0 || Math.floor(this.since * H.blinkHz * 2) % 2 === 0;
  }

  /** のけぞりの傾き (rad)（スモーク用） */
  get lean(): number {
    return 2 * Math.acos(Math.min(1, Math.abs(this.player.root.quaternion.w)));
  }

  /** 層 OFF: 途中の被弾をすべて戻す（S016 と同じ見た目） */
  reset(): void {
    this.stun = 0;
    this.invuln = 0;
    this.kv = 0;
    this.leanT = 0;
    this.player.root.quaternion.identity();
    this.body.visible = true;
  }
}
