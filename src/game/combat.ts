// 斬撃: 剣が一回転し、掃いた角度範囲かつ半径内の敵に 1 斬撃 1 回だけヒット。
import { SWING } from '../tuning';
import { events } from '../engine/events';
import type { Player } from './player';
import type { Enemy } from './enemies';

const TAU = Math.PI * 2;

export class Combat {
  swings = 0;
  hits = 0;
  private swinging = false;
  private elapsed = 0;
  private startAngle = 0;
  private hitThisSwing = new Set<string>();

  constructor(private player: Player, private enemies: Enemy[]) {}

  get isSwinging(): boolean {
    return this.swinging;
  }

  /** 攻撃入力。斬撃中は無視 */
  tryStart(): void {
    if (this.swinging) return;
    this.swinging = true;
    this.elapsed = 0;
    this.startAngle = this.player.facing;
    this.hitThisSwing.clear();
    this.swings++;
    this.player.swordPivot.visible = true;
    this.player.swordPivot.rotation.y = this.startAngle;
    const { x, y, z } = this.player.position;
    events.emit('swing', { attackerId: this.player.id, origin: { x, y, z }, facing: this.startAngle });
  }

  update(dt: number): void {
    if (!this.swinging) return;
    this.elapsed = Math.min(this.elapsed + dt, SWING.duration);
    const swept = (this.elapsed / SWING.duration) * SWING.arc;
    this.player.swordPivot.rotation.y = this.startAngle + swept;
    this.checkHits(swept);
    if (this.elapsed >= SWING.duration) {
      this.swinging = false;
      this.player.swordPivot.visible = false;
    }
  }

  private checkHits(swept: number): void {
    const p = this.player.position;
    for (const e of this.enemies) {
      if (this.hitThisSwing.has(e.id)) continue;
      const dx = e.root.position.x - p.x;
      const dz = e.root.position.z - p.z;
      if (Math.hypot(dx, dz) > SWING.radius) continue;
      const a = Math.atan2(-dz, dx);
      const offset = (((a - this.startAngle) % TAU) + TAU) % TAU;
      if (offset > swept) continue;
      this.hitThisSwing.add(e.id);
      this.hits++;
      const { x, y, z } = e.root.position;
      events.emit('hit', {
        attackerId: this.player.id,
        targetId: e.id,
        point: { x, y, z },
        damage: SWING.damage,
      });
    }
  }
}
