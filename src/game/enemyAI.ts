// 敵の簡易 AI（PBI-13a/13b）: 接近 → 停止距離で止まって予兆 → 攻撃 → 硬直。既定 OFF（OFF = S005 までの静止した敵）。
// 状態機械: idle（次の判断待ち・攻撃後の硬直） / approach（接近） / telegraph（攻撃予兆） / attack（攻撃の持続）。
// ノックバック・よろめき中（hooks.isBusy）は AI が動かさず、予兆/攻撃を中断して idle へ（斬って押し返すと攻撃が潰れる）。
// 攻撃の持続中にプレイヤーが attackReach 以内なら 1 回だけ onAttackHit を呼ぶ（体力処理なし）。判定の予定は threats() で公開（PBI-41a）。
// 層 enemyWeapon（PBI-69b）ON: 予兆の後に体格ごとの武器の 1 段目を振り（enemyWeapon.ts）、当たりはその判定形状で出す。attack は溜め + 振りの間。
// 層 enemyChain（PBI-69c）ON: 振り終わりの idle（硬直）の間、的が間合いにいれば連携の次の段の attack へ直接移る（EnemyLink。予兆なし）。
// 層 enemyTiming（PBI-69g）ON: 判定が出る時に的が間合いの少し外なら踏み込みで詰め（enemyTiming.ts）、連撃の受付を数 tick 延ばす。
// 層 enemyTuned（PBI-69h）ON: 予兆・溜め・次の段の入力遅れを体格ごとの調整後の値にする（振りごとに EnemySwing.tuned が持つ）。
// 層 enemyDefend（PBI-80a）ON: 自分に来る攻撃（敵の予兆の終わり・プレイヤーの振り）1 つに 1 回、守りを選ぶ（enemyDefend.ts）。守りの間は状態 defend。
// 的は target(敵, 状態) で 1 体ずつ引く（ふだんはプレイヤー、層 enemyBattle（PBI-69d）では相手陣営の敵。null = 的なしで何もしない）。
import * as THREE from 'three';
import { ENEMY_AI, LOOP, type EnemyTunedSpec } from '../tuning';
import { baseOff, layers } from '../engine/layers';
import { swingFamily, type BodyWeapon, type BodyWind } from './bodyAction';
import type { Enemy } from './enemies';
import { EnemyDefend, type Counter, type DefendAction, type Incoming } from './enemyDefend';
import { lungeStep, type TimingTuning } from './enemyTiming';
import { EnemyLink, EnemySwing, EnemyWeaponView, enemyWeaponOf, type AttackTarget } from './enemyWeapon';
import { cliffBetween, wayAround } from './cliffWalk';
import { groundPace } from './pace';
import { wayAroundRock } from './rockWalk';
import { bodyOf, bodyReach } from './enemies';
import { meleeLevel } from './stage';
import type { Liftable } from './weaponLift';

const WEAPON_LAYER = 'enemyWeapon';
const CHAIN_LAYER = 'enemyChain';
const DEFEND_LAYER = 'enemyDefend';

/** a − b を −π〜π に直した差 */
export const angleDiff = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b));

export type AiStateName = 'idle' | 'approach' | 'telegraph' | 'attack' | 'defend';

/**
 * 敵の攻撃判定の予定（PBI-41a）。回避/パリィ/ガード（PBI-41b〜45）が「いつ・どこに」当たるかを参照するための読み取り専用の情報。
 * 判定は「攻撃の持続中、中心 x/z からの水平距離 reach 以内にプレイヤー中心があれば 1 回当たる」円。
 * 層 enemyWeapon ON では武器の判定を囲む円（扇は掃く前の範囲も含む。叩きつけは着弾点の円）。
 */
export interface EnemyThreat {
  enemyId: string;
  /** telegraph = 予兆中（まだ当たらない）、attack = 判定が出ている */
  phase: 'telegraph' | 'attack';
  /** 判定の中心（敵の位置。叩きつけは着弾点。ワールド x/z） */
  x: number;
  z: number;
  /** 判定の半径 (m)（ENEMY_AI.attackReach。層 enemyWeapon は武器の値） */
  reach: number;
  /** 判定が出るまでの残り時間 (s)。attack 中は 0 */
  startsIn: number;
  /** 判定が消えるまでの残り時間 (s) */
  endsIn: number;
  /** 判定が出てからの時間 (s)。telegraph 中は 0 */
  activeFor: number;
  /** この攻撃がもう当たったか（1 攻撃 1 ヒット） */
  landed: boolean;
}

interface AiState {
  enemy: Enemy;
  home: THREE.Vector3;
  state: AiStateName;
  /** 現在の状態に入ってからの経過時間 (s) */
  t: number;
  /** idle の残り待ち時間 (s) */
  wait: number;
  /** 今回の攻撃が当たったか（1 攻撃 1 ヒット） */
  landed: boolean;
  /** 攻撃を出した回数（デバッグ・スモーク用） */
  attacks: number;
  /** 的への向き (rad)。武器の構えに使う。攻撃中は固定 */
  facing: number;
  /** 体の見た目の向き (rad)。武器なし（層 enemyWeapon OFF）でも的を見る。null = まだ的を見ていない */
  look: number | null;
  /** 層 enemyWeapon: 予兆・攻撃中の振り。null = 以前の円の攻撃 */
  swing: EnemySwing | null;
  /** 層 enemyChain: 振り終わりの硬直中の、次の段の受付。null = 続きなし */
  link: EnemyLink | null;
  /** 今の的が敵か（層 enemyBattle） */
  versusEnemy: boolean;
  /** 今の的の敵（層 enemyBattle）。プレイヤー・的なしは null */
  aimed: Enemy | null;
  /** 予兆・連撃の段に入った回数（攻撃 1 つごとの名前） */
  cue: number;
  /** 攻撃の後の硬直の残り (s)。この間は守らない */
  recover: number;
  /** 層 enemyDefend: 今の守り・最後に選んだ攻撃・次に守れるまで (s) */
  defend: DefendAction | null;
  /** 層 enemyDefend: 反撃の予兆・振りの間だけ。null = ふだんの予兆 */
  counter: Counter | null;
  judged: string;
  defendRest: number;
  view: EnemyWeaponView;
  /**
   * 直近の振りの記録 (tick)。ticks = 予兆開始からの数、lead = 予兆開始（連撃の 2 段目からは段の開始）→ 最初の判定、active = 判定が出た tick 数、
   * steps = 段ごとの振りの開始（予兆開始から。連撃で増える）、lunged = 今の段で踏み込んだ距離 (m)（デバッグ・スモーク用）
   */
  log: { ticks: number; lead: number; active: number; steps: number[]; lunged: number };
}

export interface EnemyAiHooks {
  /** 位置を外部（ノックバック等）が動かしている間は true。AI は動かさない */
  isBusy?: (id: string) => boolean;
  /** 予兆が満了して攻撃を始めた瞬間に呼ばれる */
  onTelegraphEnd?: (enemy: Enemy) => void;
  /** 攻撃が的に当たった瞬間に呼ばれる（1 攻撃につき 1 回）。step = 連撃の段（0 から） */
  onAttackHit?: (enemy: Enemy, target: AttackTarget, step: number) => void;
  /** idle に入る時の待ちに足す時間 (s)（層 enemyBattle の迷い。省略 = 0） */
  hesitate?: () => number;
  /** 予兆の間に向き直れる速さの上限 (rad/s)（層 enemyTarget。省略・Infinity = 即座に向く） */
  turnSpeed?: () => number;
  /** プレイヤーの近接の振り（層 enemyDefend）。振っていなければ null（省略 = 守らない） */
  playerSwing?: () => Omit<Incoming, 'byPlayer'> & { facing: number } | null;
  /** 守りの乱数に混ぜる種（敵同士の戦闘の seed。省略 = 0） */
  defendSeed?: () => number;
  /** タイミングずれ補正の値（層 enemyTiming。省略・null = 補正なし） */
  timing?: () => TimingTuning | null;
  /** その敵の調整後の値（層 enemyTuned。省略・null = 調整前） */
  tuned?: (enemy: Enemy) => EnemyTunedSpec | null;
  /** 当たる直前に呼ばれ、false なら今回の tick は当てない（無敵・回避用。持続中は毎 tick 再判定。層 enemyWeapon は 1 振り 1 回だけ聞く。省略 = 常に当たる） */
  canHit?: (enemy: Enemy, target: AttackTarget) => boolean;
}

/** 今の予兆の長さ (s)。武器の振りは調整後の値があればそれ */
const telegraphOf = (s: AiState): number => s.counter?.telegraph ?? s.swing?.tuned?.telegraphTime ?? ENEMY_AI.telegraphTime;

export class EnemyAI {
  enabled = !baseOff || ENEMY_AI.defaultOn;
  private states = new Map<string, AiState>();
  private telegraphColor = new THREE.Color(ENEMY_AI.telegraphColor);
  private telegraphEnd = new THREE.Color(ENEMY_AI.telegraphEndColor);
  private telegraphNow = new THREE.Color();
  /** 攻撃がプレイヤーに当たった回数（デバッグ・スモーク用） */
  playerHits = 0;
  /** 守りの選択（層 enemyDefend） */
  readonly defend = new EnemyDefend();

  constructor(enemies: Enemy[], private target: (enemy: Enemy, state: AiStateName) => AttackTarget | null, private hooks: EnemyAiHooks = {}) {
    for (const e of enemies) {
      this.states.set(e.id, { enemy: e, home: e.root.position.clone(),
        state: 'idle', t: 0, wait: 0, landed: false, attacks: 0,
        facing: 0, look: null, swing: null, link: null, versusEnemy: false, aimed: null, cue: 0, recover: 0, defend: null, counter: null, judged: '', defendRest: 0, view: new EnemyWeaponView(e), log: { ticks: 0, lead: 0, active: 0, steps: [], lunged: 0 } });
    }
    layers.subscribe((id, on) => { if (id === WEAPON_LAYER && !on) this.dropWeapons(); if (id === DEFEND_LAYER) this.resetDefend(); });
  }

  toggle(): void {
    this.enabled = !this.enabled;
    if (!this.enabled) this.reset();
  }

  /** 全員を初期の位置・色・状態へ戻してやり直す（層 enemyBattle の開始） */
  restart(): void {
    this.reset();
    this.interruptAll();
  }

  interruptAll(): void {
    this.states.forEach((s) => this.enter(s, 'idle'));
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

  /** 今の向き (rad)（層 enemyWeapon ON の時だけ更新される） */
  facingOf(id: string): number {
    return this.states.get(id)?.facing ?? 0;
  }

  /** 体の見た目の向き (rad)。null = まだ的を見ていない（今の向きのまま） */
  lookOf(id: string): number | null {
    return this.states.get(id)?.look ?? null;
  }

  /** 坂で持ち上げる武器（出していなければ null。PBI-75b3） */
  liftableOf(id: string): Liftable | null {
    return this.states.get(id)?.view.liftable ?? null;
  }

  /** 手に出している武器（体の見た目用）。なければ null */
  weaponOf(id: string): BodyWeapon | null {
    return this.states.get(id)?.view.weapon ?? null;
  }

  /** 予備動作（予兆と、武器の溜め）の系統と進みを out に書く。予備動作でなければ null（体の見た目用。PBI-74d1） */
  windOf(id: string, out: BodyWind): BodyWind | null {
    const s = this.states.get(id);
    const m = s?.swing?.step.motion;
    if (!s || !m || (s.state !== 'telegraph' && s.state !== 'attack')) return null;
    const tele = telegraphOf(s);
    const windup = m.windup ?? 0;
    if (s.state === 'attack' && s.t >= windup) return null;
    out.family = swingFamily(m);
    out.ratio = Math.min(1, (s.state === 'attack' ? tele + s.t : Math.min(s.t, tele)) / (tele + windup));
    return out;
  }

  /** 下がっている向き（ワールド x, z。体の見た目用）。下がっていなければ null */
  evadeOf(id: string): { dx: number; dz: number } | null {
    return this.states.get(id)?.defend?.evade ?? null;
  }

  /** 受け流しの構え・払いの途中か（体の見た目用） */
  parryingOf(id: string): boolean {
    return !!this.states.get(id)?.defend?.block;
  }

  /** 当たる瞬間に呼ぶ: 守る側 id がその攻撃を受け流したら true（当てない。PBI-80b）。key = プレイヤーの振りの名前、省略 = 敵 from の今の振り */
  deflect(id: string, from: string, key?: string): boolean {
    const s = this.states.get(id);
    if (!s?.defend?.block || !layers.isOn(DEFEND_LAYER)) return false;
    const o = this.states.get(from);
    if (!s.defend.block(key ?? `${from}:${o?.cue}`)) return false;
    if (o && !key) o.landed = true; // 弾かれた攻撃は持続の残りでも当たらない
    this.defend.made.deflected++;
    return true;
  }

  /** その敵が攻撃を出した回数 */
  attacksOf(id: string): number {
    return this.states.get(id)?.attacks ?? 0;
  }

  /** 直近の振りの記録と武器。steps = 段ごとの開始 tick（予兆開始から）、gaps = その間隔、linkOpen = 今、次の段の受付中か（層 enemyWeapon / enemyChain。デバッグ・スモーク用） */
  swingLog(id: string): { lead: number; active: number; weapon: string; armed: boolean; steps: number[]; gaps: number[]; linkOpen: boolean; lunged: number } | undefined {
    const s = this.states.get(id);
    return s && { lead: s.log.lead, active: s.log.active, weapon: enemyWeaponOf(s.enemy).id, armed: s.view.visible,
      steps: [...s.log.steps], gaps: s.log.steps.slice(1).map((t, i) => t - s.log.steps[i]), linkOpen: !!s.link, lunged: s.log.lunged };
  }

  /** 予兆中・攻撃中の敵の、プレイヤーへの攻撃判定の予定（AI OFF なら空。敵同士の攻撃は含めない） */
  threats(): EnemyThreat[] {
    const out: EnemyThreat[] = [];
    if (!this.enabled) return out;
    this.states.forEach((s) => {
      if (!s.versusEnemy && (s.state === 'telegraph' || s.state === 'attack')) out.push(this.threatOf(s));
    });
    return out;
  }

  /** 予兆中・攻撃中の敵の、攻撃判定の予定（的は問わない） */
  private threatOf(s: AiState): EnemyThreat {
    if (s.swing) return this.swingThreat(s, s.swing);
    const p = s.enemy.root.position;
    const attacking = s.state === 'attack';
    const startsIn = attacking ? 0 : Math.max(0, telegraphOf(s) - s.t);
    const endsIn = attacking ? Math.max(0, ENEMY_AI.attackDuration - s.t) : startsIn + ENEMY_AI.attackDuration;
    return { enemyId: s.enemy.id, phase: attacking ? 'attack' : 'telegraph', x: p.x, z: p.z, reach: ENEMY_AI.attackReach, startsIn, endsIn,
      activeFor: attacking ? ENEMY_AI.attackDuration - endsIn : 0, landed: s.landed };
  }

  /** 武器の振りの予定。溜め・振り下ろし中（まだ当たらない）は telegraph */
  private swingThreat(s: AiState, w: EnemySwing): EnemyThreat {
    const p = s.enemy.root.position;
    // 予兆の終わりを 0 とした今の時刻
    const now = s.state === 'telegraph' ? Math.min(0, s.t - telegraphOf(s)) : s.t;
    const phase = s.state === 'attack' && s.log.active > 0 ? 'attack' : 'telegraph';
    const startsIn = phase === 'attack' ? 0 : Math.max(0, w.lead - now);
    const endsIn = phase === 'attack' ? Math.max(0, w.lead + w.activeTime - now) : startsIn + w.activeTime;
    return { enemyId: s.enemy.id, phase, ...w.area(p.x, p.z), startsIn, endsIn, activeFor: phase === 'attack' ? now - w.lead : 0, landed: s.landed };
  }

  /** 行動（予兆・攻撃を含む）を中断して idle へ（被弾・よろめき用） */
  interrupt(id: string, wait = 0): void {
    const s = this.states.get(id);
    if (s) this.enter(s, 'idle', wait);
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない） */
  update(dt: number): void {
    if (!this.enabled) return;
    const armed = layers.isOn(WEAPON_LAYER);
    this.states.forEach((s) => {
      this.step(s, dt, armed);
      if (armed) this.poseWeapon(s);
    });
  }

  private step(s: AiState, dt: number, armed: boolean): void {
    const target = this.target(s.enemy, s.state);
    s.versusEnemy = !!target?.enemy;
    s.aimed = target?.enemy ?? null;
    if (this.hooks.isBusy?.(s.enemy.id)) {
      s.link = null;
      if (s.state !== 'idle') this.enter(s, 'idle', 0);
      return;
    }
    if (!target) {
      if (s.state !== 'idle') this.enter(s, 'idle');
      return;
    }
    s.t += dt;
    const p = s.enemy.root.position;
    const dx = target.position.x - p.x;
    const dz = target.position.z - p.z;
    const dist = Math.hypot(dx, dz);
    if (armed && s.state !== 'attack') s.facing = this.turned(s, Math.atan2(-dz, dx), dt);
    if (s.state !== 'attack') s.look = armed ? s.facing : Math.atan2(-dz, dx);
    // PBI-75c1: 崖の上下で近接が届かない相手は、近くても間合いに入っていない（回るか降りて詰める）
    const cut = !meleeLevel(p, target.position) && cliffBetween(p, target.position);
    s.log.ticks++;
    if (layers.isOn(DEFEND_LAYER)) this.tryDefend(s, dt);
    switch (s.state) {
      case 'defend':
        if (s.defend) this.face(s, s.defend.threat.from, armed);
        if (!s.defend || s.defend.step(p, dt)) this.endDefend(s, target, dist);
        break;
      case 'idle':
        s.recover -= dt;
        if (s.link && this.updateLink(s, s.link, dt, target)) break;
        s.wait -= dt;
        if (s.wait > 0) break;
        this.enter(s, dist > ENEMY_AI.stopDistance || cut ? 'approach' : 'telegraph');
        break;
      case 'approach': {
        const gap = dist - ENEMY_AI.stopDistance;
        const step = ENEMY_AI.approachSpeed * groundPace(p.x, p.z) * dt;
        if (cut || gap > ENEMY_AI.arriveSlack) {
          const r = bodyOf(s.enemy).radius;
          const past = wayAround(p, target.position, r);
          const way = wayAroundRock(p, past ?? target.position, r) ?? past; // PBI-75c2a: 崖の端へ向かう途中の岩も回る
          if (way || cut) { this.walkTo(s, way ?? target.position, step, armed); break; }
        }
        if (gap <= ENEMY_AI.arriveSlack) { this.enter(s, 'telegraph'); break; }
        const k = Math.min(step, gap) / dist;
        p.x += dx * k;
        p.z += dz * k;
        break;
      }
      case 'telegraph':
        s.counter?.step(p, target.position, s.t, dt);
        if (dist > ENEMY_AI.stopDistance + ENEMY_AI.resumeMargin && !this.committed(s)) { this.enter(s, 'approach'); break; }
        if (s.t >= telegraphOf(s)) {
          this.enter(s, 'attack');
          s.attacks++;
          this.hooks.onTelegraphEnd?.(s.enemy);
          if (s.swing) { this.beginSwing(s, s.swing); break; } // 判定は次の tick から
          this.tryLand(s, dist, target);
          break;
        }
        this.paintTelegraph(s);
        break;
      case 'attack':
        if (s.swing) { this.updateSwing(s, s.swing, target, dt); break; }
        this.tryLand(s, dist, target);
        if (s.t >= ENEMY_AI.attackDuration) { this.enter(s, 'idle', ENEMY_AI.recoverTime); s.recover = ENEMY_AI.recoverTime; }
        break;
    }
  }

  /** 自分に来る攻撃があれば、1 つにつき 1 回だけ守りを選ぶ（層 enemyDefend）。振りの途中・攻撃の後の硬直・守りの直後は選ばない */
  private tryDefend(s: AiState, dt: number): void {
    s.defendRest -= dt;
    if (s.state === 'attack' || s.state === 'defend' || s.defendRest > 0 || (s.state === 'idle' && s.recover > 0)) return;
    const threat = this.incoming(s);
    if (!threat) return;
    s.judged = threat.key;
    const action = this.defend.choose(s.enemy, threat);
    if (!action) return;
    this.enter(s, 'defend');
    s.defend = action;
    s.defendRest = this.defend.tuning.cooldown;
  }

  /** まだ選んでいない、もうすぐ当たる攻撃のうち一番早いもの。自分の予兆の方が先に終わるなら守らずに振る */
  private incoming(s: AiState): Incoming | null {
    const D = this.defend.tuning;
    const p = s.enemy.root.position;
    let first: Incoming | null = null;
    const add = (t: Incoming): void => {
      if (t.key === s.judged || t.startsIn > D.decideLead || (first && first.startsIn <= t.startsIn)) return;
      if (s.state === 'telegraph' && telegraphOf(s) - s.t < t.startsIn) return;
      if (Math.hypot(p.x - t.area.x, p.z - t.area.z) > t.area.reach + bodyReach(s.enemy) + D.margin || !meleeLevel(t.from, p)) return;
      first = t;
    };
    this.states.forEach((o) => {
      if (o.aimed !== s.enemy || (o.state !== 'telegraph' && o.state !== 'attack') || o.landed || o.swing?.spent) return;
      const t = this.threatOf(o);
      const from = o.enemy.root.position;
      add({ key: `${o.enemy.id}:${o.cue}`, from: { x: from.x, z: from.z }, area: { x: t.x, z: t.z, reach: t.reach }, startsIn: t.startsIn, byPlayer: false, by: o.enemy.id });
    });
    const swing = this.hooks.playerSwing?.();
    if (swing) {
      const { facing, ...rest } = swing;
      const off = angleDiff(Math.atan2(-(p.z - rest.from.z), p.x - rest.from.x), facing);
      if (Math.abs(off) <= THREE.MathUtils.degToRad(D.playerArcDeg)) add({ ...rest, byPlayer: true });
    }
    return first;
  }

  /** 守りの終わり: 成功していて守った相手が踏み込みで届く所にいれば、反撃の予兆に入ることがある。それ以外はふだんの行動へ（PBI-80c） */
  private endDefend(s: AiState, target: AttackTarget, dist: number): void {
    const done = s.defend;
    const p = s.enemy.root.position;
    const at = target.position;
    const near = dist <= ENEMY_AI.stopDistance + ENEMY_AI.resumeMargin + this.defend.tuning.counter.stepMax;
    let counter: Counter | null = null;
    if (done?.succeeded() && done.threat.by === target.enemy?.id && near && meleeLevel(p, at)) {
      const r = bodyOf(s.enemy).radius;
      if (!cliffBetween(p, at) && !wayAround(p, at, r) && !wayAroundRock(p, at, r)) counter = this.defend.counter(s.enemy, done, ENEMY_AI.stopDistance);
    }
    if (!counter) { this.enter(s, 'idle', done?.wait ?? 0, true); return; }
    this.enter(s, 'telegraph');
    s.counter = counter;
  }

  /** 的が守っている間・反撃の予兆の間は、離れても予兆をやめずに振り切る（空振りになる。層 enemyDefend） */
  private committed(s: AiState): boolean {
    return !!s.counter || !!s.aimed && this.states.get(s.aimed.id)?.state === 'defend';
  }

  private face(s: AiState, at: { x: number; z: number }, armed: boolean): void {
    const p = s.enemy.root.position;
    s.look = Math.atan2(-(at.z - p.z), at.x - p.x);
    if (armed) s.facing = s.look;
  }

  /** 守りをやめて、乱数と選んだ記録を最初に戻す */
  private resetDefend(): void {
    this.defend.restart(this.hooks.defendSeed?.() ?? 0);
    this.states.forEach((s) => {
      if (s.state === 'defend' || (s.counter && s.state === 'telegraph')) this.enter(s, 'idle');
      s.judged = '';
      s.defendRest = 0;
    });
  }

  /** 崖を回る・降りる: at へ歩き、歩く方を向く（PBI-75c1） */
  private walkTo(s: AiState, at: { x: number; z: number }, step: number, armed: boolean): void {
    const p = s.enemy.root.position;
    const [dx, dz] = [at.x - p.x, at.z - p.z];
    const d = Math.hypot(dx, dz);
    if (d <= 0) return;
    const k = Math.min(step, d) / d;
    p.x += dx * k;
    p.z += dz * k;
    s.look = Math.atan2(-dz, dx);
    if (armed) s.facing = s.look;
  }

  /** 今の tick の向き。予兆の間だけ、旋回速度の上限内で的の向きへ近づける */
  private turned(s: AiState, toward: number, dt: number): number {
    const max = s.state === 'telegraph' ? (this.hooks.turnSpeed?.() ?? Infinity) * dt : Infinity;
    const diff = angleDiff(toward, s.facing);
    return Math.abs(diff) <= max ? toward : s.facing + Math.sign(diff) * max;
  }

  /** 振り（溜め + 振り）の開始: 向きを固定して段の開始 tick を記録する */
  private beginSwing(s: AiState, w: EnemySwing): void {
    w.facing = s.facing;
    s.log.steps.push(s.log.ticks);
    s.log.lunged = 0;
    this.paint(s, this.telegraphEnd, 1);
  }

  /** 連撃の受付を 1 tick 進め、次の段を出したら true（層を切ったら受付を捨てる） */
  private updateLink(s: AiState, link: EnemyLink, dt: number, target: AttackTarget): boolean {
    const p = s.enemy.root.position;
    const timing = this.hooks.timing?.();
    const next = layers.isOn(CHAIN_LAYER) ? link.update(dt, p.x, p.z, s.facing, target, (timing?.linkGrace ?? 0) * LOOP.fixedDt, timing?.lungeMax ?? 0) : 'closed';
    if (next === 'wait') return false;
    s.link = null;
    if (next === 'closed') return false;
    this.enter(s, 'attack');
    s.swing = link.next;
    s.attacks++;
    s.cue++;
    s.log.active = 0;
    this.beginSwing(s, link.next);
    return true;
  }

  /** 武器の振りを 1 tick 進める。判定に触れた最初の tick だけ canHit を聞き、結果によらずこの振りの判定を使い切る（1 振り 1 ヒット） */
  private updateSwing(s: AiState, w: EnemySwing, target: AttackTarget, dt: number): void {
    this.lunge(s, w, target, dt);
    if (w.advance(s.t)) {
      if (s.log.active === 0) { s.log.lead = s.log.ticks - (w.stepIndex > 0 ? s.log.steps[s.log.steps.length - 1] : 0); this.restoreColor(s); } // PBI-79: 判定が出たら元の色（赤は被弾に見える）
      s.log.active++;
      const p = s.enemy.root.position;
      if (!w.spent && w.touches(p.x, p.z, target) && meleeLevel(p, target.position)) {
        w.spent = true;
        this.land(s, target);
      }
    }
    // 防がれて弾かれた時は次の tick の isBusy で idle へ移る
    if (!w.done(s.t)) return;
    this.enter(s, 'idle', (w.step.motion.recovery ?? 0) + ENEMY_AI.recoverTime);
    s.recover = (w.step.motion.recovery ?? 0) + ENEMY_AI.recoverTime;
    s.link = EnemyLink.after(w, s.enemy);
  }

  /** 的が間合いの少し外なら踏み込む（層 enemyTiming。判定を見る前） */
  private lunge(s: AiState, w: EnemySwing, target: AttackTarget, dt: number): void {
    const timing = w.spent ? null : this.hooks.timing?.();
    if (!timing) return;
    const p = s.enemy.root.position;
    const move = lungeStep({ area: w.area(p.x, p.z), target: target.position, body: target.body, t: s.t, lead: w.lead, moved: s.log.lunged }, dt, timing);
    if (!move) return;
    p.x += move.x;
    p.z += move.z;
    s.log.lunged += move.length;
  }

  /** 手の武器を今の状態の角度に置く */
  private poseWeapon(s: AiState): void {
    const w = s.swing;
    if (w && s.state === 'attack') { s.view.show(w, w.swingPose(s.t)); return; }
    const parry = s.defend?.pose;
    if (parry) {
      const held = this.firstSwing(s);
      s.view.show(held, { yaw: s.facing + parry.yaw, pitch: parry.pitch });
      return;
    }
    const rest = w ?? s.link?.next ?? this.firstSwing(s);
    rest.facing = s.facing;
    s.view.show(rest, rest.restPose(s.state === 'telegraph' ? Math.min(1, s.t / telegraphOf(s)) : 0, !!s.enemy.body.rig?.group.visible && !s.link));
  }

  private firstSwing(s: AiState): EnemySwing {
    return new EnemySwing(enemyWeaponOf(s.enemy), layers.isOn(CHAIN_LAYER), 0, this.hooks.tuned?.(s.enemy) ?? null);
  }

  /** 層 enemyWeapon を切った: 武器を隠し、武器の振りの途中なら idle へ（円の攻撃はそのまま続ける） */
  private dropWeapons(): void {
    this.states.forEach((s) => {
      s.view.hide();
      s.link = null;
      if (s.swing) this.enter(s, 'idle', 0);
    });
  }

  /** decided = 守りの後: 迷い（hesitate）を足さずにすぐ次の行動へ移る */
  private enter(s: AiState, next: AiStateName, wait = 0, decided = false): void {
    if (s.state === 'telegraph' || s.state === 'attack') this.restoreColor(s);
    s.state = next;
    s.t = 0;
    s.wait = next === 'idle' ? wait + (decided ? 0 : this.hooks.hesitate?.() ?? 0) : wait;
    s.landed = false;
    s.link = null;
    s.defend = null;
    if (next !== 'attack') s.counter = null;
    s.recover = 0;
    if (next === 'telegraph') {
      s.cue++;
      s.swing = layers.isOn(WEAPON_LAYER) ? this.firstSwing(s) : null;
      if (s.swing) s.swing.facing = s.facing;
      s.log.ticks = 0;
      s.log.active = 0;
      s.log.steps = [];
    } else if (next !== 'attack') s.swing = null;
  }

  /** 攻撃の持続中、届く距離にいれば 1 回だけ当てる */
  private tryLand(s: AiState, dist: number, target: AttackTarget): void {
    if (s.landed || dist > ENEMY_AI.attackReach || !meleeLevel(s.enemy.root.position, target.position)) return;
    this.land(s, target);
  }

  private land(s: AiState, target: AttackTarget): void {
    if (this.hooks.canHit && !this.hooks.canHit(s.enemy, target)) return;
    s.landed = true;
    if (!target.enemy) this.playerHits++;
    this.hooks.onAttackHit?.(s.enemy, target, s.swing?.stepIndex ?? 0);
  }

  private paint(s: AiState, color: THREE.Color, k: number): void {
    s.enemy.body.tint(color, k);
  }

  /** 予兆の見た目: 最初の telegraphLeadTicks で橙へ移り、進行に合わせて橙 → 黄へ。点滅は橙の側へ戻す（元の色へは戻さない。PBI-79b） */
  private paintTelegraph(s: AiState): void {
    const progress = Math.min(1, s.t / telegraphOf(s));
    const pulse = ENEMY_AI.telegraphPulseAmount * (0.5 + 0.5 * Math.cos(2 * Math.PI * ENEMY_AI.telegraphPulseHz * s.t));
    this.telegraphNow.lerpColors(this.telegraphColor, this.telegraphEnd, progress * (1 - pulse));
    this.paint(s, this.telegraphNow, Math.min(1, s.t / (ENEMY_AI.telegraphLeadTicks * LOOP.fixedDt)));
  }

  private restoreColor(s: AiState): void {
    s.enemy.body.tint(this.telegraphColor, 0);
  }

  /** OFF: 位置・色・状態を初期に戻す（S005 と同じ静止した敵） */
  private reset(): void {
    this.states.forEach((s) => {
      this.restoreColor(s);
      s.state = 'idle';
      s.t = 0;
      s.wait = 0;
      s.landed = false;
      s.facing = 0; // 前の戦闘の向きを、狙い選び（層 enemyTarget）の最初の点数に残さない
      s.swing = null;
      s.counter = null;
      s.link = null;
      s.view.hide();
      s.enemy.root.position.copy(s.home);
    });
    this.resetDefend();
  }
}
