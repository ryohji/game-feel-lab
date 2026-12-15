// ジャンプの嘘（PBI-10a1。層 jump / jumpVariable）。高さはプレイヤーの root.position.y（足元）にだけ載せ、移動 x/z と敵の当たり（x/z で判定）は変えない。
// - jump: 押すと JUMP.height (m) まで上がり JUMP.airTime (s) で着地する放物線。重力・初速はこの 2 つから踏み切り時に決める。
// - jumpVariable: 上昇中に離すと、頂点まで重力を強める（PBI-67）。頂点を過ぎたら普通の重力。強さは「1 tick で離すと最高点が JUMP.shortHeight になる」ように
//   踏み切り時に調整値から決めるので、長く押すほど最高点は高く、着地は遅くなる（速さを一気に消さない）。
// 踏み切り・着地は onJump / onLand（engine/events.ts）で知らせる（10a2 の着地スカッシュ・10b の煙が乗る）。
// 空中では攻撃・防御の入力を捨てる（filter）。空中攻撃は PBI-19、コヨーテ・先行入力は PBI-10a2。
import * as THREE from 'three';
import { JUMP as J, LOOP, MOBILE_PANEL, PLAYER } from '../tuning';
import { layers } from '../engine/layers';
import { events } from '../engine/events';
import type { InputState } from '../engine/input';
import type { Player } from './player';

export class Jump {
  airborne = false;
  /** 踏み切り・着地の回数、直前のジャンプの最高点 (m。step ごとの高さの最大) と踏み切りから着地までの tick（smoke 用） */
  jumps = 0;
  lands = 0;
  peak = 0;
  airTicks = 0;
  /** 上向きの速さ (m/s) と、踏み切り時に決めた重力 (m/s²) */
  private vy = 0;
  private gravity = 0;
  /** 離した後、頂点までの重力 (m/s²)。gravity 以上 */
  private releaseGravity = 0;
  /** 上昇中に離したか（押し直しても戻らない） */
  private released = false;
  /** 足元の影（空中だけ出す。着地点の目安） */
  private readonly shadow: THREE.Mesh;

  constructor(scene: THREE.Scene, private player: Player) {
    const s = J.shadow;
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(PLAYER.radius * s.radiusScale, s.segments),
      new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: s.opacity, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadow.visible = false;
    scene.add(this.shadow);
    layers.subscribe((id, on) => { if (id === 'jump' && !on) this.reset(); });
  }

  get on(): boolean {
    return layers.isOn('jump');
  }

  /** 足元の高さ (m) */
  get height(): number {
    return this.player.position.y;
  }

  /** 空中では攻撃・防御の入力を捨てる（地上ならそのまま返す） */
  filter(s: InputState): InputState {
    if (!this.airborne) return s;
    return { ...s, attackPressed: false, attackTarget: null, attackHeld: false, defensePressed: false, defenseHeld: false };
  }

  /** 1 step 進める。canStart = 攻撃中・被弾中・防御中でない */
  update(dt: number, s: InputState, canStart: boolean): void {
    if (!this.on) return;
    if (!this.airborne) {
      if (!s.jumpPressed || !canStart) return;
      this.takeOff();
    }
    // 最短の押し = 1 tick（踏み切りの tick は必ず押している扱い）
    if (this.airTicks > 0 && !s.jumpHeld && this.vy > 0) this.released = true;
    // 等加速度の式どおりに進める（step の刻みで最高点・滞空がずれない）。離した後は、頂点が step の途中に来たらそこから普通の重力
    let y = this.height;
    let t = dt;
    if (this.released && this.vy > 0 && layers.isOn('jumpVariable')) {
      const rise = Math.min(dt, this.vy / this.releaseGravity);
      y += this.vy * rise - (this.releaseGravity * rise * rise) / 2;
      this.vy = rise < dt ? 0 : this.vy - this.releaseGravity * rise;
      t -= rise;
    }
    y = y + this.vy * t - (this.gravity * t * t) / 2;
    this.vy -= this.gravity * t;
    this.airTicks++;
    if (this.vy < 0 && y <= J.landEpsilon) { this.land(); return; }
    this.player.position.y = y;
    this.peak = Math.max(this.peak, y);
  }

  private takeOff(): void {
    const t = Math.max(J.airTime, LOOP.fixedDt);
    this.vy = (4 * J.height) / t;
    this.gravity = (8 * J.height) / (t * t);
    // 1 tick 押した時点の速さ・高さから、残りの高さで止まる重力 v²/2h
    const v1 = this.vy - this.gravity * LOOP.fixedDt;
    const y1 = ((this.vy + v1) / 2) * LOOP.fixedDt;
    this.releaseGravity = Math.max(this.gravity, (v1 * v1) / (2 * Math.max(J.minReleaseRise, J.shortHeight - y1)));
    this.airborne = true;
    this.released = false;
    this.peak = 0;
    this.airTicks = 0;
    this.jumps++;
    events.emit('jump', { entityId: this.player.id, speed: this.vy });
  }

  private land(): void {
    const speed = -this.vy;
    this.reset();
    this.lands++;
    events.emit('land', { entityId: this.player.id, speed });
  }

  /** 描画: 足元の影。高いほど小さく薄い */
  updateFx(): void {
    this.shadow.visible = this.airborne;
    if (!this.airborne) return;
    const s = J.shadow;
    const p = this.player.position;
    const k = Math.min(1, p.y / s.fadeHeight);
    this.shadow.position.set(p.x, s.y, p.z);
    this.shadow.scale.setScalar(1 - k * (1 - s.minScale));
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = s.opacity * (1 - k * (1 - s.minOpacity));
  }

  /** 地上へ戻す（層 OFF は途中でも即。着地イベントは出さない） */
  reset(): void {
    this.airborne = false;
    this.vy = 0;
    this.player.position.y = 0;
  }
}

/** ジャンプボタン。層 jump ON の時だけ表示。スマホ幅は右下の防御ボタンと説明の上、PC 幅は左下の防御ボタンの右 */
export function createJumpButton(parent: HTMLElement): HTMLButtonElement {
  const b = J.button;
  const el = document.createElement('button');
  el.type = 'button';
  el.dataset.option = 'jumpButton';
  Object.assign(el.style, {
    position: 'absolute', width: b.size, height: b.size, borderRadius: b.radius, font: b.font, color: b.color, background: b.bg, border: b.border,
    touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', padding: '0', whiteSpace: 'pre', zIndex: b.zIndex,
  });
  const mq = window.matchMedia(`(max-width: ${MOBILE_PANEL.maxWidth}px)`);
  const paint = (): void => {
    Object.assign(el.style, mq.matches ? { left: '', right: b.right, bottom: b.bottom } : { left: b.desktop.left, right: '', bottom: b.desktop.bottom });
    el.textContent = mq.matches ? b.label : b.desktop.label;
    el.style.display = layers.isOn('jump') ? 'block' : 'none';
  };
  mq.addEventListener('change', paint);
  layers.subscribe((id) => { if (id === 'jump') paint(); });
  paint();
  parent.appendChild(el);
  return el;
}
