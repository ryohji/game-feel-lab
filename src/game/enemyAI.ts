// 敵の簡易 AI（PBI-13a/13b）: 接近 → 停止距離で止まって予兆 → 攻撃 → 硬直。既定 OFF（OFF = S005 までの静止した敵）。
// 状態機械: idle（次の判断待ち・攻撃後の硬直） / approach（接近） / telegraph（攻撃予兆） / attack（攻撃の持続）。
// ノックバック・よろめき中（hooks.isBusy）は AI が動かさず、予兆/攻撃を中断して idle へ（斬って押し返すと攻撃が潰れる）。
// 攻撃の持続中にプレイヤーが attackReach 以内なら 1 回だけ onAttackHit を呼ぶ（体力処理なし）。判定の予定は threats() で公開（PBI-41a）。
import * as THREE from 'three';
import { ENEMY_AI } from '../tuning';
import type { Enemy } from './enemies';

export type AiStateName = 'idle' | 'approach' | 'telegraph' | 'attack';

/**
 * 敵の攻撃判定の予定（PBI-41a）。回避/パリィ/ガード（PBI-41b〜45）が「いつ・どこに」当たるかを参照するための読み取り専用の情報。
 * 判定は「攻撃の持続中、敵中心からの水平距離 reach 以内にプレイヤー中心があれば 1 回当たる」円。
 */
export interface EnemyThreat {
  enemyId: string;
  /** telegraph = 予兆中（まだ当たらない）、attack = 判定が出ている */
  phase: 'telegraph' | 'attack';
  /** 判定の中心（敵の位置。ワールド x/z） */
  x: number;
  z: number;
  /** 判定の半径 (m)（ENEMY_AI.attackReach） */
  reach: number;
  /** 判定が出るまでの残り時間 (s)。attack 中は 0 */
  startsIn: number;
  /** 判定が消えるまでの残り時間 (s) */
  endsIn: number;
  /** この攻撃がもう当たったか（1 攻撃 1 ヒット） */
  landed: boolean;
}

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
  /** 今回の攻撃が当たったか（1 攻撃 1 ヒット） */
  landed: boolean;
  /** 攻撃を出した回数（デバッグ・スモーク用） */
  attacks: number;
}

export interface EnemyAiHooks {
  /** 位置を外部（ノックバック等）が動かしている間は true。AI は動かさない */
  isBusy?: (id: string) => boolean;
  /** 予兆が満了して攻撃を始めた瞬間に呼ばれる */
  onTelegraphEnd?: (enemy: Enemy) => void;
  /** 攻撃がプレイヤーに当たった瞬間に呼ばれる（1 攻撃につき 1 回） */
  onAttackHit?: (enemy: Enemy) => void;
  /** 当たる直前に呼ばれ、false なら今回の tick は当てない（無敵・回避用。持続中は毎 tick 再判定。省略 = 常に当たる） */
  canHit?: (enemy: Enemy) => boolean;
}

export class EnemyAI {
  enabled = ENEMY_AI.defaultOn;
  private states = new Map<string, AiState>();
  private telegraphColor = new THREE.Color(ENEMY_AI.telegraphColor);
  private attackColor = new THREE.Color(ENEMY_AI.attackColor);
  /** 攻撃がプレイヤーに当たった回数（デバッグ・スモーク用） */
  playerHits = 0;
  private tmp = new THREE.Color();

  constructor(enemies: Enemy[], private target: () => THREE.Vector3, private hooks: EnemyAiHooks = {}) {
    for (const e of enemies) {
      const mats: THREE.MeshStandardMaterial[] = [];
      e.root.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m instanceof THREE.MeshStandardMaterial) mats.push(m);
      });
      this.states.set(e.id, { enemy: e, home: e.root.position.clone(), mats, baseColors: mats.map((m) => m.color.clone()),
        state: 'idle', t: 0, wait: 0, landed: false, attacks: 0 });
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

  /** その敵が攻撃を出した回数 */
  attacksOf(id: string): number {
    return this.states.get(id)?.attacks ?? 0;
  }

  /** 予兆中・攻撃中の敵の攻撃判定の予定（AI OFF なら空） */
  threats(): EnemyThreat[] {
    const out: EnemyThreat[] = [];
    if (!this.enabled) return out;
    this.states.forEach((s) => {
      if (s.state !== 'telegraph' && s.state !== 'attack') return;
      const p = s.enemy.root.position;
      const startsIn = s.state === 'telegraph' ? Math.max(0, ENEMY_AI.telegraphTime - s.t) : 0;
      const endsIn = s.state === 'telegraph' ? startsIn + ENEMY_AI.attackDuration : Math.max(0, ENEMY_AI.attackDuration - s.t);
      out.push({ enemyId: s.enemy.id, phase: s.state, x: p.x, z: p.z, reach: ENEMY_AI.attackReach, startsIn, endsIn, landed: s.landed });
    });
    return out;
  }

  /** 行動（予兆・攻撃を含む）を中断して idle へ（被弾・よろめき用） */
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
            this.enter(s, 'attack');
            s.attacks++;
            this.hooks.onTelegraphEnd?.(s.enemy);
            this.paint(s, this.attackColor, 1);
            this.tryLand(s, dist);
            break;
          }
          this.paintTelegraph(s);
          break;
        case 'attack':
          this.tryLand(s, dist);
          if (s.t >= ENEMY_AI.attackDuration) this.enter(s, 'idle', ENEMY_AI.recoverTime);
          break;
      }
    });
  }

  private enter(s: AiState, next: AiStateName, wait = 0): void {
    if (s.state === 'telegraph' || s.state === 'attack') this.restoreColor(s);
    s.state = next;
    s.t = 0;
    s.wait = wait;
    s.landed = false;
  }

  /** 攻撃の持続中、届く距離にいれば 1 回だけ当てる */
  private tryLand(s: AiState, dist: number): void {
    if (s.landed || dist > ENEMY_AI.attackReach) return;
    if (this.hooks.canHit && !this.hooks.canHit(s.enemy)) return;
    s.landed = true;
    this.playerHits++;
    this.hooks.onAttackHit?.(s.enemy);
  }

  private paint(s: AiState, color: THREE.Color, k: number): void {
    s.mats.forEach((m, i) => m.color.copy(this.tmp.copy(s.baseColors[i]).lerp(color, k)));
  }

  /** 予兆の見た目: 進行に合わせて予兆色へ寄せ、点滅させる */
  private paintTelegraph(s: AiState): void {
    const progress = Math.min(1, s.t / ENEMY_AI.telegraphTime);
    const pulse = ENEMY_AI.telegraphPulseAmount * (0.5 + 0.5 * Math.cos(2 * Math.PI * ENEMY_AI.telegraphPulseHz * s.t));
    this.paint(s, this.telegraphColor, progress * (1 - pulse));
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
      s.landed = false;
      s.enemy.root.position.copy(s.home);
    });
  }
}
