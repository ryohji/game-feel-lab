// 攻撃: 現在の武器のモーションで回転（突きなら前へ伸ばし）、判定形状の範囲内の敵に 1 振り 1 回だけヒット。
// 判定形状: 'arc' = 掃いた角度範囲かつ半径内、'line' = 向きに沿った細長いカプセル（突き。伸びに合わせて長くなる）。
// 連携（WeaponDef.chain）を持つ武器は、振りの途中/硬直中の攻撃入力を 1 回だけ先行入力として持ち、硬直明けに次の段を出す。
// chain を持たない武器（剣・大剣）は従来どおり 1 段・硬直 0・振りの途中の入力は無視。
import { currentWeapon } from '../weapons';
import type { WeaponDef } from '../weapons';
import type { AttackStep } from '../weapons/types';
import { events } from '../engine/events';
import type { Player } from './player';
import type { Enemy } from './enemies';

const TAU = Math.PI * 2;

function stepsOf(w: WeaponDef): AttackStep[] {
  return w.chain?.steps ?? [{ motion: w.motion, hitShape: w.hitShape, damage: w.damage }];
}

export class Combat {
  swings = 0;
  hits = 0;
  /** 今（または直前）の段の番号（0 始まり） */
  stepIndex = 0;
  private swinging = false;
  private elapsed = 0;
  private startAngle = 0;
  private recoveryLeft = 0;
  private linkLeft = 0;
  private buffered = false;
  private step: AttackStep | null = null;
  private hitThisSwing = new Set<string>();
  /** 振り始めの武器（振りの途中で切り替わっても最後まで同じ武器で振る） */
  private weapon: WeaponDef = currentWeapon();

  constructor(private player: Player, private enemies: Enemy[]) {}

  /** 振りの途中か硬直中（武器の見た目の差し替えを待つ） */
  get isSwinging(): boolean {
    return this.swinging || this.recoveryLeft > 0;
  }

  /** 攻撃入力。振りの途中/硬直中は、連携のある武器なら先行入力として持つ（ない武器は無視） */
  tryStart(): void {
    if (this.isSwinging) {
      if (this.weapon.chain && stepsOf(this.weapon).length > 1) this.buffered = true;
      return;
    }
    const w = currentWeapon();
    const chained = this.linkLeft > 0 && w === this.weapon && !!w.chain;
    this.weapon = w;
    this.startStep(chained ? this.stepIndex + 1 : 0);
  }

  private startStep(index: number): void {
    const steps = stepsOf(this.weapon);
    this.stepIndex = index % steps.length;
    this.step = steps[this.stepIndex];
    this.swinging = true;
    this.buffered = false;
    this.linkLeft = 0;
    // 振りの途中で切り替えた場合はここで見た目が追いつく
    this.player.setWeaponModel(this.weapon.model);
    this.player.setThrust(0);
    this.elapsed = 0;
    this.startAngle = this.player.facing + (this.step.motion.startOffset ?? 0);
    this.hitThisSwing.clear();
    this.swings++;
    this.player.swordPivot.visible = true;
    this.player.swordPivot.rotation.y = this.startAngle;
    const { x, y, z } = this.player.position;
    events.emit('swing', { attackerId: this.player.id, origin: { x, y, z }, facing: this.startAngle });
  }

  update(dt: number): void {
    if (this.swinging && this.step) {
      const { duration, arc, thrust = 0, recovery = 0 } = this.step.motion;
      this.elapsed = Math.min(this.elapsed + dt, duration);
      const progress = this.elapsed / duration;
      const swept = progress * arc;
      this.player.swordPivot.rotation.y = this.startAngle + swept;
      const shape = this.step.hitShape;
      const extend = shape.kind === 'line' ? Math.min(1, progress / Math.max(shape.extendRatio, Number.EPSILON)) : 1;
      if (thrust > 0) this.player.setThrust(thrust * extend);
      this.checkHits(swept, extend);
      if (this.elapsed >= duration) {
        this.swinging = false;
        this.player.swordPivot.visible = false;
        this.player.setThrust(0);
        this.recoveryLeft = recovery;
        if (this.recoveryLeft <= 0) this.endRecovery();
      }
      return;
    }
    if (this.recoveryLeft > 0) {
      this.recoveryLeft -= dt;
      if (this.recoveryLeft <= 0) {
        this.recoveryLeft = 0;
        this.endRecovery();
      }
      return;
    }
    if (this.linkLeft > 0) this.linkLeft = Math.max(0, this.linkLeft - dt);
  }

  /** 硬直明け: 先行入力があれば次の段、なければ連携の猶予を開く */
  private endRecovery(): void {
    if (this.buffered && this.weapon.chain) {
      this.startStep(this.stepIndex + 1);
      return;
    }
    this.buffered = false;
    this.linkLeft = this.weapon.chain?.linkWindow ?? 0;
  }

  private checkHits(swept: number, extend: number): void {
    if (!this.step) return;
    const p = this.player.position;
    const shape = this.step.hitShape;
    const cos = Math.cos(this.startAngle);
    const sin = Math.sin(this.startAngle);
    for (const e of this.enemies) {
      if (this.hitThisSwing.has(e.id)) continue;
      // 数学平面（x 右, y = 画面上 = -z）での相対位置
      const ux = e.root.position.x - p.x;
      const uy = -(e.root.position.z - p.z);
      if (shape.kind === 'arc') {
        if (Math.hypot(ux, uy) > shape.radius) continue;
        const a = Math.atan2(uy, ux);
        const offset = (((a - this.startAngle) % TAU) + TAU) % TAU;
        if (offset > swept) continue;
      } else {
        const len = shape.length * extend;
        const along = Math.min(len, Math.max(0, ux * cos + uy * sin));
        if (Math.hypot(ux - along * cos, uy - along * sin) > shape.width / 2) continue;
      }
      this.hitThisSwing.add(e.id);
      this.hits++;
      const { x, y, z } = e.root.position;
      events.emit('hit', {
        attackerId: this.player.id,
        targetId: e.id,
        point: { x, y, z },
        damage: this.step.damage,
      });
    }
  }
}
