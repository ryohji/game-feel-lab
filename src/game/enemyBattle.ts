// 敵同士の戦闘（PBI-69d。層 enemyBattle。敵 AI が ON の時だけ）: 敵を 2 陣営に分け、EnemyAI の的を「一番近い相手陣営の敵」に差し替える。
// 接近・予兆・振り・硬直・連撃は EnemyAI のまま。当たりは記録（hits）して、その tick の全員の行動が済んでから押し・ひるみを渡す（並び順で先の敵だけが相打ちに勝たないように）。
// 陣営分けと迷い（行動の前の待ち）は seed から始まる乱数だけで決まる。始める時に全員を初期位置・初期状態へ戻すので、同じ seed・構成なら毎 tick 同じ。
import * as THREE from 'three';
import { ENEMY_BATTLE as B, ENEMY_TARGET, ENEMY_TIMING, ENEMY_TUNED, LOOP, type EnemySize, type EnemyTunedSpec } from '../tuning';
import { layers } from '../engine/layers';
import { seededRandom } from '../engine/rng';
import { bodyOf, bodyReach, bodySizeOf, type Enemy } from './enemies';
import { drapeOnStage } from './stageDrape';
import { angleDiff, type AiStateName } from './enemyAI';
import { pickTarget, type TargetTuning } from './enemyTarget';
import type { TimingTuning } from './enemyTiming';
import type { AttackTarget } from './enemyWeapon';
import { BattleLog, battleTable, type BattleRun, type Matchup, type SwingLogView } from './battleLog';

const LAYER = 'enemyBattle';
const TARGET_LAYER = 'enemyTarget';
const TIMING_LAYER = 'enemyTiming';
const TUNED_LAYER = 'enemyTuned';

/** 調整後の値の差し替え（計測用。体格・項目ごとに、書いたものだけ） */
export type TunedOverride = Partial<Record<EnemySize, Partial<EnemyTunedSpec>>>;

/** 1 体分の構成。size は層 enemyBody ON の時に効く */
export interface BattleMember { size: EnemySize; team: number }
/** 戦闘の条件。lineup は敵の並び順（足りない敵は参加せず立ったまま）。省略 = seed で半分ずつに分け、体格は今のまま（sizes があれば陣営 0・1 の体格をそれで揃える）。target = 狙い選びの値の差し替え（計測用。省略 = ENEMY_TARGET）、timing = 同じくずれ補正の値（省略 = ENEMY_TIMING）、tuned = 同じく調整後の値（省略 = ENEMY_TUNED） */
export interface BattleSetup { seed: number; lineup?: readonly BattleMember[]; sizes?: Matchup; target?: Partial<TargetTuning>; timing?: Partial<TimingTuning>; tuned?: TunedOverride }
/** 当たり 1 回。tick = 戦闘開始からの sim step（1 から）、step = 連撃の段（0 から）、armored = 振りの途中の踏ん張りで押し・ひるみなし */
export interface BattleHit { tick: number; attacker: string; target: string; step: number; armored: boolean }

export interface BattleDeps {
  aiOn: () => boolean;
  stateOf: (id: string) => AiStateName | undefined;
  /** 今の向き (rad)。層 enemyTarget の点数に使う */
  facingOf: (id: string) => number;
  /** 全員の行動・押し・ひるみを捨てて初期位置へ戻す */
  restart: () => void;
  /** 全員の行動を中断する（位置はそのまま。層を切った時） */
  interruptAll: () => void;
  /** 当たった敵を押してひるませる（(dx, dz) = 攻撃側から離れる向き） */
  strike: (targetId: string, dx: number, dz: number) => void;
  /** 振りの記録（読むだけ。PBI-69e） */
  swingLog: (id: string) => SwingLogView | undefined;
  /** 立っているか（倒れている敵は狙わない。PBI-82a） */
  alive: (enemy: Enemy) => boolean;
  /** シミュレーションを 1 step 進める（描画なし。一括実行用） */
  step: () => void;
}

interface Fighter { enemy: Enemy; team: number | null; foe: Fighter | null; foeSince: number; asTarget: AttackTarget; ownSize: EnemySize; ring: THREE.Mesh | null }

export class EnemyBattle {
  /** 戦闘開始からの当たりの列 */
  readonly hits: BattleHit[] = [];
  tick = 0;
  /** 戦闘開始から、狙う相手が別の敵に変わった回数（全員の合計。最初の 1 体目は数えない） */
  switches = 0;
  private running = false;
  private setup: BattleSetup = { seed: B.seed };
  private rand = seededRandom(B.seed);
  private fighters: Map<string, Fighter>;
  private pending: { hit: BattleHit; from: Fighter; to: Fighter }[] = [];

  constructor(enemies: Enemy[], private deps: BattleDeps) {
    this.fighters = new Map(enemies.map((enemy) => [enemy.id, { enemy, team: null, foe: null, foeSince: 0, ownSize: enemy.size, ring: null,
      asTarget: { position: enemy.root.position, get body() { return bodyReach(enemy); }, enemy } }]));
  }

  get active(): boolean { return this.running; }

  teamOf(id: string): number | null { return this.fighters.get(id)?.team ?? null; }

  /** 今狙っている敵の id（デバッグ・スモーク用） */
  foeOf(id: string): string | null { return this.fighters.get(id)?.foe?.enemy.id ?? null; }

  /** 条件を変えて、次の tick に最初から始める */
  configure(setup: BattleSetup): void {
    this.end();
    this.setup = setup;
  }

  /**
   * 1 回の戦闘（matchup の 3 対 3）を描画なしでその場で ticks 回し、集計を返す（PBI-69e）。終わったら元の条件に戻し、次の tick に最初から始める。
   * 層は変えない: 測りたい構成（敵 AI・enemyBody・enemyWeapon・enemyBattle は必須、enemyChain など）を先に ON にしておく
   */
  run(seed: number, ticks: number, matchup: Matchup, target?: Partial<TargetTuning>, timing?: Partial<TimingTuning>, tuned?: TunedOverride): BattleRun {
    const missing = (['enemyBody', 'enemyWeapon', LAYER] as const).filter((id) => !layers.isOn(id));
    if (missing.length || !this.deps.aiOn()) throw new Error(`battle.run: ON にする: ${[...missing, ...(this.deps.aiOn() ? [] : ['enemyAI'])].join(', ')}`);
    const before = this.setup;
    this.configure({ seed, sizes: matchup, target, timing, tuned });
    try {
      const log = new BattleLog([...this.fighters.keys()], this.deps);
      for (let done = 0, stalled = 0; done < ticks;) {
        this.deps.step();
        if (this.running && this.tick === done + 1) { done++; stalled = 0; log.poll(this.tick, this.hits); }
        else if (++stalled > B.report.stallSteps) throw new Error('battle.run: シミュレーションが止まっている');
      }
      const fighters = [...this.fighters.values()].map((f) => ({ id: f.enemy.id, team: f.team!, size: bodySizeOf(f.enemy) }));
      return { seed, ticks, matchup, fighters, rows: log.rows(fighters, this.hits, (size) => this.armorOf(size)), hits: this.hits.map((h) => ({ ...h })), switches: this.switches, lunges: log.lunges() };
    } finally {
      this.configure(before);
    }
  }

  /** report の既定の条件（計測スクリプトが読む） */
  readonly reportDefaults = B.report;

  /** 体格の組 × seed を全部回す。table = Markdown の表 */
  report(seeds: readonly number[] = B.report.seeds, ticks: number = B.report.ticks, target?: Partial<TargetTuning>, timing?: Partial<TimingTuning>, tuned?: TunedOverride): { runs: BattleRun[]; table: string } {
    const runs = B.report.matchups.flatMap((m) => seeds.map((seed) => this.run(seed, ticks, m, target, timing, tuned)));
    return { runs, table: battleTable(runs) };
  }

  /** 毎 step、EnemyAI.update の前に呼ぶ: 層と敵 AI の ON/OFF を見て始める・終える */
  beforeAi(): void {
    const on = layers.isOn(LAYER) && this.deps.aiOn();
    if (!on) { this.end(); return; }
    if (!this.running) this.begin();
    this.tick++;
    this.fighters.forEach((f) => {
      if (!f.ring) return;
      f.ring.scale.setScalar(bodyOf(f.enemy).radius); // 途中で体格の層が変わっても足元に合わせる
      f.ring.visible = f.team !== null && this.deps.alive(f.enemy);
    });
  }

  /** EnemyAI.update の後に呼ぶ: この tick の当たりの押し・ひるみをまとめて渡す */
  afterAi(): void {
    for (const { hit, from, to } of this.pending) {
      hit.armored = this.armorOf(bodySizeOf(to.enemy)) && this.deps.stateOf(to.enemy.id) === 'attack';
      if (hit.armored) continue;
      const a = from.enemy.root.position;
      const b = to.enemy.root.position;
      this.deps.strike(to.enemy.id, b.x - a.x, b.z - a.z);
    }
    this.pending.length = 0;
  }

  /** その敵の的。予兆・攻撃の間は変えず、それ以外は一番近い相手陣営の敵。層 enemyTarget ON は近さの代わりに点数と保持時間で選ぶ。相手がいなければ null */
  targetOf(enemy: Enemy, state: AiStateName): AttackTarget | null {
    const f = this.fighters.get(enemy.id)!;
    if (f.foe && !this.deps.alive(f.foe.enemy)) f.foe = null;
    if (!f.foe || (state !== 'telegraph' && state !== 'attack')) this.aim(f, layers.isOn(TARGET_LAYER) ? this.bestFoe(f) : this.nearestFoe(f));
    return f.foe?.asTarget ?? null;
  }

  /** 予兆の間の旋回速度の上限 (rad/s)（層 enemyTarget。OFF = 上限なし） */
  turnSpeed(): number {
    return layers.isOn(TARGET_LAYER) ? this.targeting.turnSpeed : Infinity;
  }

  /** タイミングずれ補正の値（層 enemyTiming。OFF = null）。戦闘中でなくても（プレイヤーを狙う時も）効く */
  timing(): TimingTuning | null {
    if (!layers.isOn(TIMING_LAYER)) return null;
    return this.running && this.setup.timing ? { ...ENEMY_TIMING, ...this.setup.timing } : ENEMY_TIMING;
  }

  /** その敵の調整後の値（層 enemyTuned。OFF = null）。戦闘中でなくても（プレイヤーを狙う時も）効く */
  tuned(enemy: Enemy): EnemyTunedSpec | null {
    return this.tunedOf(bodySizeOf(enemy));
  }

  /** 守りの乱数に混ぜる種（戦闘中でなければ 0。PBI-80a） */
  get defendSeed(): number { return this.running ? this.setup.seed : 0; }

  /** 行動に入る前の迷い (s)。戦闘中でなければ 0 */
  hesitate(): number {
    return this.running ? B.hesitate.min + (B.hesitate.max - B.hesitate.min) * this.rand() : 0;
  }

  record(attacker: Enemy, target: Enemy, step: number): void {
    const hit = { tick: this.tick, attacker: attacker.id, target: target.id, step, armored: false };
    this.hits.push(hit);
    this.pending.push({ hit, from: this.fighters.get(attacker.id)!, to: this.fighters.get(target.id)! });
  }

  private tunedOf(size: EnemySize): EnemyTunedSpec | null {
    if (!layers.isOn(TUNED_LAYER)) return null;
    const over = this.running ? this.setup.tuned?.[size] : undefined;
    return over ? { ...ENEMY_TUNED[size], ...over } : ENEMY_TUNED[size];
  }

  /** 振りの間に踏ん張る体格か */
  private armorOf(size: EnemySize): boolean {
    return (this.tunedOf(size) ?? { armor: B.armor[size] }).armor;
  }

  private get targeting(): TargetTuning {
    return this.setup.target ? { ...ENEMY_TARGET, ...this.setup.target } : ENEMY_TARGET;
  }

  private aim(f: Fighter, foe: Fighter | null): void {
    if (foe === f.foe) return;
    if (f.foe && foe) this.switches++;
    f.foe = foe;
    f.foeSince = this.tick;
  }

  private bestFoe(f: Fighter): Fighter | null {
    if (f.team === null) return null;
    const p = f.enemy.root.position;
    const facing = this.deps.facingOf(f.enemy.id);
    const foes = [...this.fighters.values()].filter((o) => o.team !== null && o.team !== f.team && this.deps.alive(o.enemy));
    return pickTarget(f.foe, (this.tick - f.foeSince) * LOOP.fixedDt, foes, (o) => {
      const dx = o.enemy.root.position.x - p.x;
      const dz = o.enemy.root.position.z - p.z;
      return { distance: Math.hypot(dx, dz), turn: Math.abs(angleDiff(Math.atan2(-dz, dx), facing)), stunned: this.deps.stateOf(o.enemy.id) === 'idle' };
    }, this.targeting);
  }

  private nearestFoe(f: Fighter): Fighter | null {
    if (f.team === null) return null;
    const p = f.enemy.root.position;
    let best: Fighter | null = null;
    let bestD = Infinity;
    this.fighters.forEach((o) => {
      if (o.team === null || o.team === f.team || !this.deps.alive(o.enemy)) return;
      const d = Math.hypot(o.enemy.root.position.x - p.x, o.enemy.root.position.z - p.z);
      if (d < bestD) { best = o; bestD = d; }
    });
    return best;
  }

  private begin(): void {
    const { seed, lineup, sizes } = this.setup;
    this.rand = seededRandom(seed);
    this.tick = 0;
    this.switches = 0;
    this.hits.length = 0;
    const teams = lineup ? null : this.drawTeams(this.fighters.size);
    let i = 0;
    this.fighters.forEach((f) => {
      const m = lineup?.[i];
      f.team = teams ? teams[i] : m?.team ?? null;
      f.foe = null;
      f.ownSize = f.enemy.size;
      const size = m?.size ?? (teams ? sizes?.[teams[i]] : undefined);
      if (size) f.enemy.setSize(size);
      this.mark(f);
      i++;
    });
    this.running = true; // restart より先（初期の待ちにも迷いを入れる）
    this.deps.restart();
  }

  private end(): void {
    if (!this.running) return;
    this.running = false;
    this.pending.length = 0;
    this.fighters.forEach((f) => {
      f.team = null;
      f.foe = null;
      f.enemy.setSize(f.ownSize);
      if (f.ring) f.ring.visible = false;
    });
    this.deps.interruptAll();
  }

  /** 半分ずつの陣営を乱数で並べ替える（Fisher-Yates） */
  private drawTeams(n: number): number[] {
    const t = Array.from({ length: n }, (_, i) => i % B.teamColors.length);
    for (let i = n - 1; i > 0; i--) {
      const j = Math.floor(this.rand() * (i + 1));
      [t[i], t[j]] = [t[j], t[i]];
    }
    return t;
  }

  /** 足元の輪を陣営の色で出す（最初に要る時に作る） */
  private mark(f: Fighter): void {
    if (f.team === null) { if (f.ring) f.ring.visible = false; return; }
    if (!f.ring) {
      const { inner, outer, segments, y } = B.ring;
      f.ring = new THREE.Mesh(new THREE.RingGeometry(inner, outer, segments).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial());
      f.ring.position.y = y;
      f.enemy.root.add(drapeOnStage(f.ring));
    }
    (f.ring.material as THREE.MeshBasicMaterial).color.setHex(B.teamColors[f.team % B.teamColors.length]);
    f.ring.visible = true;
  }
}
