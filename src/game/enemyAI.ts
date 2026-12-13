// 敵の簡易 AI（PBI-13a）: 接近 → 停止距離で止まって予兆。既定 OFF（OFF = S005 までの静止した敵）。
// 状態機械: idle（次の判断待ち） / approach（接近） / telegraph（攻撃予兆）。
// ノックバック中は AI が動かさない（中断扱いで idle へ）。離されたら再接近する。
// PBI-13b 用の拡張点: onTelegraphEnd（攻撃の開始）と interrupt()（被弾・よろめきでの中断）。
import * as THREE from 'three';
import { ENEMY_AI } from '../tuning';
import type { Enemy } from './enemies';

export type AiStateName = 'idle' | 'approach' | 'telegraph';

interface AiState {
  enemy: Enemy;
  home: THREE.Vector3;
  mats: THREE.MeshStandardMaterial[];
  baseColors: THREE.Color[];
  state: AiStateName;
  /** 現在の状態に入ってからの経過時間 (s) */
  t: number;
  /** idle の残り待ち時間 (s) */
  wait: number;
}

export interface EnemyAiHooks {
  /** 位置を外部（ノックバック等）が動かしている間は true。AI は動かさない */
  isBusy?: (id: string) => boolean;
  /** 予兆が満了した瞬間に呼ばれる（PBI-13b でここから攻撃を始める） */
  onTelegraphEnd?: (enemy: Enemy) => void;
}

export class EnemyAI {
  enabled = ENEMY_AI.defaultOn;
  private states = new Map<string, AiState>();
  private telegraphColor = new THREE.Color(ENEMY_AI.telegraphColor);
  private tmp = new THREE.Color();

  constructor(enemies: Enemy[], private target: () => THREE.Vector3, private hooks: EnemyAiHooks = {}) {
    for (const e of enemies) {
      const mats: THREE.MeshStandardMaterial[] = [];
      e.root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshStandardMaterial) mats.push(m);
      });
      this.states.set(e.id, { enemy: e, home: e.root.position.clone(), mats, baseColors: mats.map((m) => m.color.clone()),
        state: 'idle', t: 0, wait: 0 });
    }
  }

  toggle(): void {
    this.enabled = !this.enabled;
    if (!this.enabled) this.reset();
  }

  /** 状態ごとの敵の数（デバッグ用） */
  count(name: AiStateName): number {
    let n = 0;
    this.states.forEach((s) => { if (s.state === name) n++; });
    return n;
  }

  stateOf(id: string): AiStateName | undefined {
    return this.states.get(id)?.state;
  }

  /** 行動を中断して idle へ（被弾・よろめき用。PBI-13b で攻撃中断にも使う） */
  interrupt(id: string, wait = 0): void {
    const s = this.states.get(id);
    if (s) this.enter(s, 'idle', wait);
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない） */
  update(dt: number): void {
    if (!this.enabled) return;
    const target = this.target();
    this.states.forEach((s) => {
      if (this.hooks.isBusy?.(s.enemy.id)) {
        if (s.state !== 'idle') this.enter(s, 'idle', 0);
        return;
      }
      s.t += dt;
      const p = s.enemy.root.position;
      const dx = target.x - p.x;
      const dz = target.z - p.z;
      const dist = Math.hypot(dx, dz);
      switch (s.state) {
        case 'idle':
          s.wait -= dt;
          if (s.wait > 0) break;
          this.enter(s, dist > ENEMY_AI.stopDistance ? 'approach' : 'telegraph');
          break;
        case 'approach': {
          const gap = dist - ENEMY_AI.stopDistance;
          if (gap <= 0) { this.enter(s, 'telegraph'); break; }
          const k = Math.min(ENEMY_AI.approachSpeed * dt, gap) / dist;
          p.x += dx * k;
          p.z += dz * k;
          break;
        }
        case 'telegraph':
          if (dist > ENEMY_AI.stopDistance + ENEMY_AI.resumeMargin) { this.enter(s, 'approach'); break; }
          if (s.t >= ENEMY_AI.telegraphTime) {
            this.hooks.onTelegraphEnd?.(s.enemy);
            this.enter(s, 'idle', ENEMY_AI.recoverTime);
            break;
          }
          this.paintTelegraph(s);
          break;
      }
    });
  }

  private enter(s: AiState, next: AiStateName, wait = 0): void {
    if (s.state === 'telegraph') this.restoreColor(s);
    s.state = next;
    s.t = 0;
    s.wait = wait;
  }

  /** 予兆の見た目: 進行に合わせて予兆色へ寄せ、点滅させる */
  private paintTelegraph(s: AiState): void {
    const progress = Math.min(1, s.t / ENEMY_AI.telegraphTime);
    const pulse = ENEMY_AI.telegraphPulseAmount * (0.5 + 0.5 * Math.cos(2 * Math.PI * ENEMY_AI.telegraphPulseHz * s.t));
    const k = progress * (1 - pulse);
    s.mats.forEach((m, i) => m.color.copy(this.tmp.copy(s.baseColors[i]).lerp(this.telegraphColor, k)));
  }

  private restoreColor(s: AiState): void {
    s.mats.forEach((m, i) => m.color.copy(s.baseColors[i]));
  }

  /** OFF: 位置・色・状態を初期に戻す（S005 と同じ静止した敵） */
  private reset(): void {
    this.states.forEach((s) => {
      this.restoreColor(s);
      s.state = 'idle';
      s.t = 0;
      s.wait = 0;
      s.enemy.root.position.copy(s.home);
    });
  }
}
