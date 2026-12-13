// 層2 被弾リアクション（前半）: ノックバック + 白フラッシュ。
// 'hitReaction' 層が ON のときだけ hit を処理する。OFF にすると敵を元の位置・色に戻す。
// ノックバック/フラッシュは個別にも切り替えられる（層 ON 中のサブ切替）。
import * as THREE from 'three';
import { HIT_FLASH, KNOCKBACK } from '../tuning';
import { onHit } from '../engine/events';
import { layers } from '../engine/layers';
import type { Enemy } from './enemies';

const LAYER = 'hitReaction';

interface ReactState {
  enemy: Enemy;
  home: THREE.Vector3;
  mats: THREE.MeshStandardMaterial[];
  vx: number;
  vz: number;
  /** 今回のノックバックで動いた距離 (m) */
  traveled: number;
  flash: number;
}

export class HitReaction {
  knockbackOn = true;
  flashOn = true;
  private states = new Map<string, ReactState>();
  private flashColor = new THREE.Color(HIT_FLASH.color);

  constructor(enemies: Enemy[], private attackerPos: (id: string) => THREE.Vector3 | undefined) {
    for (const e of enemies) {
      const mats: THREE.MeshStandardMaterial[] = [];
      e.root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshStandardMaterial) mats.push(m);
      });
      this.states.set(e.id, { enemy: e, home: e.root.position.clone(), mats, vx: 0, vz: 0, traveled: 0, flash: 0 });
    }
    onHit(({ attackerId, targetId }) => {
      if (!layers.isOn(LAYER)) return;
      const s = this.states.get(targetId);
      if (!s) return;
      if (this.knockbackOn) {
        const a = this.attackerPos(attackerId);
        const p = s.enemy.root.position;
        let dx = a ? p.x - a.x : 1;
        let dz = a ? p.z - a.z : 0;
        const len = Math.hypot(dx, dz);
        if (len > 0) { dx /= len; dz /= len; } else { dx = 1; dz = 0; }
        s.vx = dx * KNOCKBACK.speed;
        s.vz = dz * KNOCKBACK.speed;
        s.traveled = 0;
      }
      if (this.flashOn) s.flash = HIT_FLASH.duration;
    });
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.reset(); });
  }

  toggleKnockback(): void {
    this.knockbackOn = !this.knockbackOn;
    if (!this.knockbackOn) this.reset(true, false);
  }

  toggleFlash(): void {
    this.flashOn = !this.flashOn;
    if (!this.flashOn) this.reset(false, true);
  }

  /** 光っている敵の数（デバッグ用） */
  get flashing(): number {
    let n = 0;
    this.states.forEach((s) => { if (s.flash > 0) n++; });
    return n;
  }

  /** 元位置から動いている敵の数（デバッグ用） */
  get displaced(): number {
    let n = 0;
    this.states.forEach((s) => { if (!s.enemy.root.position.equals(s.home)) n++; });
    return n;
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない = ノックバックも止まる） */
  updateSim(dt: number): void {
    const decay = Math.exp(-KNOCKBACK.damping * dt);
    this.states.forEach((s) => {
      if (s.vx === 0 && s.vz === 0) return;
      // 1 回のノックバックの総移動量を KNOCKBACK.maxDistance で頭打ちにする
      const step = Math.hypot(s.vx, s.vz) * dt;
      const room = Math.max(0, KNOCKBACK.maxDistance - s.traveled);
      const k = step > room ? room / step : 1;
      s.enemy.root.position.x += s.vx * dt * k;
      s.enemy.root.position.z += s.vz * dt * k;
      s.traveled += step * k;
      s.vx *= decay;
      s.vz *= decay;
      if (k < 1 || Math.hypot(s.vx, s.vz) < KNOCKBACK.minSpeed) { s.vx = 0; s.vz = 0; }
    });
  }

  /** 描画フレーム（実時間）。freeze 中はフラッシュを止める */
  updateFx(realDt: number, freeze = false): void {
    this.states.forEach((s) => {
      if (s.flash <= 0) return;
      if (!freeze) s.flash = Math.max(0, s.flash - realDt);
      const k = (s.flash / HIT_FLASH.duration) * HIT_FLASH.intensity;
      for (const m of s.mats) {
        if (s.flash > 0) { m.emissive.copy(this.flashColor); m.emissiveIntensity = k; } else { m.emissive.setHex(0); m.emissiveIntensity = 1; }
      }
    });
  }

  private reset(pos = true, flash = true): void {
    this.states.forEach((s) => {
      if (pos) { s.vx = 0; s.vz = 0; s.traveled = 0; s.enemy.root.position.copy(s.home); }
      if (flash) {
        s.flash = 0;
        for (const m of s.mats) { m.emissive.setHex(0); m.emissiveIntensity = 1; }
      }
    });
  }
}
