// 層3b UI フィードバック: ダメージ数字。ヒットした敵の頭上に DOM の数字をポップさせ、浮き上がりながらフェードアウトする。
// 値は見た目用（体力処理なし）。同じスイングの多段ヒットほど値・サイズ・色が強くなる。
// PBI-73f: 同じ敵に続けて当たった分は 1 つの数字に足し（D.merge）、数字どうし・プレイヤーの体と重ならない所へずらして出す（D.layout）。base=off ではどちらもしない
import * as THREE from 'three';
import { DAMAGE_NUMBERS as D, PLAYER } from '../tuning';
import { baseOff, layers } from '../engine/layers';
import { onHit, onSwing } from '../engine/events';
import { seededRandom } from '../engine/rng';

interface Popup {
  el: HTMLDivElement;
  active: boolean;
  age: number;
  combo: number;
  pos: THREE.Vector3;
  /** まとめ（PBI-73f）: 敵・合計の値・最初のヒットからと最後のヒットからの秒数・跳ねの経過と大きさ */
  target: string;
  value: number;
  since: number;
  last: number;
  popAge: number;
  popScale: number;
  /** 置き場所のずれ (px) */
  ox: number;
  oy: number;
}

interface Box { x: number; y: number; w: number; h: number }
/** a と b が重なる面積 / 小さい方の面積（x, y は中心） */
const overlap = (a: Box, b: Box): number => {
  const w = Math.min(a.x + a.w / 2, b.x + b.w / 2) - Math.max(a.x - a.w / 2, b.x - b.w / 2);
  const h = Math.min(a.y + a.h / 2, b.y + b.h / 2) - Math.max(a.y - a.h / 2, b.y - b.h / 2);
  return w > 0 && h > 0 ? (w * h) / Math.min(a.w * a.h, b.w * b.h) : 0;
};
const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
const fontSize = (combo: number): number => D.fontPx * Math.min(D.comboSizeMax, 1 + D.comboSizeStep * (combo - 1));

export class DamageNumbers {
  private readonly layer: HTMLDivElement;
  private readonly pool: Popup[] = [];
  private comboThisSwing = 0;
  private readonly tmp = new THREE.Vector3();
  /** ばらつき用の乱数（既定 Math.random。seed() で決まった列に） */
  private rand: () => number = Math.random;

  constructor(parent: HTMLElement, private readonly camera: THREE.Camera, private readonly playerPos: () => THREE.Vector3) {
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
      this.pool.push({ el, active: false, age: 0, combo: 0, pos: new THREE.Vector3(), target: '', value: 0, since: 0, last: 0, popAge: 0, popScale: D.popScale, ox: 0, oy: 0 });
    }
    parent.appendChild(this.layer);
    onSwing(() => { this.comboThisSwing = 0; });
    onHit(({ point, damage, targetId }) => {
      this.comboThisSwing++;
      if (layers.isOn('uiFeedback')) this.spawn(point, damage, this.comboThisSwing, targetId);
    });
    layers.subscribe((id, on) => { if (id === 'uiFeedback' && !on) this.clear(); });
  }

  /** PBI-61: 乱数を seed から始まる決まった列（mulberry32）にする。固定クロックの smoke で数字を回ごとに一致させる */
  seed(seed: number): void {
    this.rand = seededRandom(seed);
  }

  /** 表示中の数 */
  get active(): number {
    let n = 0;
    for (const p of this.pool) if (p.active) n++;
    return n;
  }

  private spawn(point: { x: number; y: number; z: number }, damage: number, combo: number, target: string): void {
    const rand = 1 + D.variance * (this.rand() * 2 - 1);
    const value = Math.max(1, Math.round(damage * D.displayScale * (1 + D.comboBonus * (combo - 1)) * rand));
    const same = baseOff ? undefined : this.pool.find((q) => q.active && q.target === target && Math.min(q.last, q.since) <= D.merge.window && q.since <= D.merge.maxTime);
    if (same) {
      same.value += value;
      same.combo = combo;
      same.last = same.popAge = 0;
      same.popScale = D.merge.popScale;
      this.label(same);
      return;
    }
    // 空きがなければ一番古いものを使い回す
    let p = this.pool.find((q) => !q.active);
    if (!p) p = this.pool.reduce((a, b) => (b.age > a.age ? b : a));
    p.active = true;
    p.age = p.since = p.popAge = 0;
    p.last = Infinity; // 足されるまでは浮き上がりを止めない
    p.popScale = D.popScale;
    p.target = target;
    p.value = value;
    p.combo = combo;
    p.pos.set(point.x + D.jitterX * (this.rand() * 2 - 1), point.y + D.headOffsetY, point.z);
    this.label(p);
    p.el.style.display = 'block';
    p.ox = p.oy = 0;
    if (!baseOff) this.place(p);
  }

  private label(p: Popup): void {
    p.el.textContent = String(p.value);
    p.el.style.color = D.colors[Math.min(p.combo, D.colors.length) - 1];
  }

  /** ワールドの点の画面位置 (px) */
  private screen(x: number, y: number, z: number): [number, number] {
    this.tmp.set(x, y, z).project(this.camera);
    return [(this.tmp.x + 1) * 0.5 * this.layer.clientWidth, (1 - this.tmp.y) * 0.5 * this.layer.clientHeight];
  }

  /** p の置き場所を決める（D.layout）。他の数字の動きは浮き上がりの式で先まで分かるので、寿命の途中の重なりも見る */
  private place(p: Popup): void {
    const L = D.layout;
    this.camera.updateMatrixWorld();
    const track = (q: Popup): { box: Box; up: number; age: number } => {
      const [x, y] = this.screen(q.pos.x, q.pos.y, q.pos.z);
      const f = D.fontPx * D.comboSizeMax;
      return { box: { x: x + q.ox, y: y + q.oy, w: Math.max(L.minChars, String(q.value).length) * L.charWidth * f, h: L.lineHeight * f }, up: y - this.screen(q.pos.x, q.pos.y + D.rise, q.pos.z)[1], age: q.age };
    };
    const me = track(p);
    const others = this.pool.filter((q) => q.active && q !== p).map(track);
    const b = this.playerPos();
    const [bx, top] = this.screen(b.x, b.y + PLAYER.length + PLAYER.radius * 2, b.z);
    const [, bottom] = this.screen(b.x, b.y, b.z);
    const [side] = this.screen(b.x + PLAYER.radius, b.y, b.z);
    const body: Box = { x: bx, y: (top + bottom) / 2, w: Math.abs(side - bx) * 2, h: Math.abs(bottom - top) };
    const at = (o: { box: Box; up: number }, t: number): Box => ({ ...o.box, y: o.box.y - o.up * easeOut(t) });
    let best = Infinity;
    for (const row of L.rows) for (const col of L.cols) {
      const cand = { box: { ...me.box, x: me.box.x + col * me.box.w, y: me.box.y - row * me.box.h }, up: me.up };
      let cost = L.farWeight * Math.hypot(col, row);
      for (const s of L.samples) {
        const c = at(cand, s);
        cost += L.bodyWeight * overlap(c, body);
        for (const o of others) { const t = o.age / D.life + s; if (t < 1) cost += overlap(c, at(o, t)); }
        if (c.x < c.w / 2 || c.x > this.layer.clientWidth - c.w / 2 || c.y < c.h / 2) cost += L.outWeight;
      }
      if (cost < best) { best = cost; p.ox = cand.box.x - me.box.x; p.oy = cand.box.y - me.box.y; }
    }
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
      if (!freeze) {
        if (p.last > D.merge.window) p.age += realDt; // 足している間は浮き上がりを止める
        p.since += realDt;
        p.last += realDt;
        p.popAge += realDt;
      }
      const t = p.age / D.life;
      if (t >= 1) {
        p.active = false;
        p.el.style.display = 'none';
        continue;
      }
      this.tmp.copy(p.pos);
      this.tmp.y += D.rise * easeOut(t);
      this.tmp.project(this.camera);
      const sx = (this.tmp.x + 1) * 0.5 * w + p.ox;
      const sy = (1 - this.tmp.y) * 0.5 * h + p.oy;
      const pop = p.popAge < D.popTime ? p.popScale + (1 - p.popScale) * (p.popAge / D.popTime) : 1;
      const alpha = t < D.fadeStart ? 1 : 1 - (t - D.fadeStart) / (1 - D.fadeStart);
      p.el.style.fontSize = `${fontSize(p.combo)}px`;
      p.el.style.opacity = String(alpha);
      p.el.style.visibility = this.tmp.z > 1 ? 'hidden' : 'visible';
      p.el.style.transform = `translate(${sx}px, ${sy}px) translate(-50%, -50%) scale(${pop})`;
    }
  }
}
