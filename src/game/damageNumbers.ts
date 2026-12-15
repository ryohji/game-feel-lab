// 層3b UI フィードバック: ダメージ数字。ヒットした敵の頭上に DOM の数字をポップさせ、浮き上がりながらフェードアウトする。
// 値は見た目用（体力処理なし）。同じスイングの多段ヒットほど値・サイズ・色が強くなる。
import * as THREE from 'three';
import { DAMAGE_NUMBERS as D } from '../tuning';
import { layers } from '../engine/layers';
import { onHit, onSwing } from '../engine/events';

interface Popup {
  el: HTMLDivElement;
  active: boolean;
  age: number;
  combo: number;
  pos: THREE.Vector3;
}

export class DamageNumbers {
  private readonly layer: HTMLDivElement;
  private readonly pool: Popup[] = [];
  private comboThisSwing = 0;
  private readonly tmp = new THREE.Vector3();
  /** ばらつき用の乱数（既定 Math.random。seed() で決まった列に） */
  private rand: () => number = Math.random;

  constructor(parent: HTMLElement, private readonly camera: THREE.Camera) {
    this.layer = document.createElement('div');
    this.layer.dataset.ui = 'damageNumbers';
    Object.assign(this.layer.style, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none' });
    for (let i = 0; i < D.poolSize; i++) {
      const el = document.createElement('div');
      Object.assign(el.style, {
        position: 'absolute', left: '0', top: '0', display: 'none', whiteSpace: 'nowrap',
        fontFamily: D.fontFamily, fontWeight: D.fontWeight, textShadow: D.outline, willChange: 'transform, opacity',
      });
      this.layer.appendChild(el);
      this.pool.push({ el, active: false, age: 0, combo: 0, pos: new THREE.Vector3() });
    }
    parent.appendChild(this.layer);
    onSwing(() => { this.comboThisSwing = 0; });
    onHit(({ point, damage }) => {
      this.comboThisSwing++;
      if (layers.isOn('uiFeedback')) this.spawn(point, damage, this.comboThisSwing);
    });
    layers.subscribe((id, on) => { if (id === 'uiFeedback' && !on) this.clear(); });
  }

  /** PBI-61: 乱数を seed から始まる決まった列（mulberry32）にする。固定クロックの smoke で数字を回ごとに一致させる */
  seed(seed: number): void {
    let a = seed >>> 0;
    this.rand = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** 表示中の数 */
  get active(): number {
    let n = 0;
    for (const p of this.pool) if (p.active) n++;
    return n;
  }

  private spawn(point: { x: number; y: number; z: number }, damage: number, combo: number): void {
    // 空きがなければ一番古いものを使い回す
    let p = this.pool.find((q) => !q.active);
    if (!p) p = this.pool.reduce((a, b) => (b.age > a.age ? b : a));
    const rand = 1 + D.variance * (this.rand() * 2 - 1);
    const value = Math.max(1, Math.round(damage * D.displayScale * (1 + D.comboBonus * (combo - 1)) * rand));
    p.active = true;
    p.age = 0;
    p.combo = combo;
    p.pos.set(point.x + D.jitterX * (this.rand() * 2 - 1), point.y + D.headOffsetY, point.z);
    p.el.textContent = String(value);
    p.el.style.color = D.colors[Math.min(combo, D.colors.length) - 1];
    p.el.style.display = 'block';
  }

  /** すべて消す（層 OFF 時） */
  clear(): void {
    for (const p of this.pool) {
      p.active = false;
      p.el.style.display = 'none';
    }
  }

  /** 描画フレームごと（実時間）。freeze 中は経過を止める（スモーク撮影用） */
  update(realDt: number, freeze = false): void {
    if (!layers.isOn('uiFeedback')) return;
    const w = this.layer.clientWidth;
    const h = this.layer.clientHeight;
    this.camera.updateMatrixWorld();
    for (const p of this.pool) {
      if (!p.active) continue;
      if (!freeze) p.age += realDt;
      const t = p.age / D.life;
      if (t >= 1) {
        p.active = false;
        p.el.style.display = 'none';
        continue;
      }
      const easeOut = 1 - (1 - t) * (1 - t);
      this.tmp.copy(p.pos);
      this.tmp.y += D.rise * easeOut;
      this.tmp.project(this.camera);
      const sx = (this.tmp.x + 1) * 0.5 * w;
      const sy = (1 - this.tmp.y) * 0.5 * h;
      const pop = p.age < D.popTime ? D.popScale + (1 - D.popScale) * (p.age / D.popTime) : 1;
      const size = D.fontPx * Math.min(D.comboSizeMax, 1 + D.comboSizeStep * (p.combo - 1));
      const alpha = t < D.fadeStart ? 1 : 1 - (t - D.fadeStart) / (1 - D.fadeStart);
      p.el.style.fontSize = `${size}px`;
      p.el.style.opacity = String(alpha);
      p.el.style.visibility = this.tmp.z > 1 ? 'hidden' : 'visible';
      p.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(${pop})`;
    }
  }
}
