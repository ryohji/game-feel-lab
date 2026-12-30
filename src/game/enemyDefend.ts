// 敵の守りの選択（PBI-80a。層 enemyDefend = 大スイッチ swEnemy に含む。値は ENEMY_DEFEND）: 自分に来る攻撃 1 つにつき 1 回だけ、どの守りを出すか（出さないか）を決める。
// - いつ選ぶか（攻撃の予告を見つける・選べる状態か）は EnemyAI、何を選ぶか・その動きはここ。守りの間、敵は状態 'defend' になる。
// - 受け流し（80b）: 選んだ攻撃だけを弾く。当たる瞬間に EnemyAI.deflect が block を聞く（敵同士 = main の canHit、プレイヤーの攻撃 = Combat.deflected）。
// - 反撃（80c）: 守りの終わりに counter() を聞き、出すなら EnemyAI が短い予兆（Counter）に入る。予兆の最後に踏み込み、ふだんと同じ振りを出す。
// - 守りを足す時: tuning の EnemyDefendMove と ENEMY_DEFEND.chance に名前を足し、MOVES にその動き（DefendAction）を作る関数を書く。
// - 乱数は守り専用の列（ENEMY_DEFEND.seed）で、来た攻撃 1 つに必ず 1 個使う。敵 AI のやり直し（戦闘の開始・AI の ON/OFF）と層の切替で最初に戻る。OFF では引かない。
import { ENEMY_DEFEND, STAGE, type EnemyDefendMove } from '../tuning';
import { seededRandom } from '../engine/rng';
import { cliffBetween } from './cliffWalk';
import { bodyOf, bodySizeOf, type Enemy } from './enemies';
import { groundPace } from './pace';
import { rockHit } from './rock';
import { stageOn } from './stage';

interface Spot { x: number; z: number }

/** 自分に来る攻撃。key = 攻撃 1 つごとに違う名前（同じ攻撃で 2 回選ばない）、from = 攻撃する側の位置、area = 当たる円、startsIn = 判定が出るまで (s) */
export interface Incoming { key: string; from: Spot; area: Spot & { reach: number }; startsIn: number; byPlayer: boolean; /** 攻撃する敵の id（プレイヤーは省略） */ by?: string }

/** 選んだ守りの動き。EnemyAI が毎 tick step を呼び、true で終わる（ひるみ・押しで中断された時は呼ばれなくなる） */
export interface DefendAction {
  readonly move: EnemyDefendMove;
  readonly threat: Incoming;
  /** 下がる向き（体の姿勢用。動かない守りは null） */
  readonly evade: { dx: number; dz: number } | null;
  /** 武器の角度 (rad。yaw = 正面から左、pitch = 上)。省略 = ふだんの構え */
  readonly pose?: { yaw: number; pitch: number };
  /** その攻撃（Incoming.key）を今弾けるか。弾いたら true（省略 = 弾かない守り） */
  block?(key: string): boolean;
  /** 守りが成功して、反撃してよいか（終わった時に聞く） */
  succeeded(): boolean;
  /** 終わった後の待ち (s) */
  readonly wait: number;
  step(p: Spot, dt: number): boolean;
}

type Tuning = typeof ENEMY_DEFEND;

/** p から (dx, dz) の向きへ、岩・幹・崖（上からも下からも）・地面の端に掛からずに下がれる距離 (m)。want から刻みずつ縮め、min 未満なら 0 */
export function roomBehind(p: Spot, dx: number, dz: number, r: number, want: number, t: Tuning['stepback']): number {
  const edge = STAGE.mesh.size / 2 - r;
  for (let d = want; d >= t.minDistance; d -= t.shrink) {
    const end = { x: p.x + dx * d, z: p.z + dz * d };
    if (Math.max(Math.abs(end.x), Math.abs(end.z)) > edge) continue;
    // 体の半径 + 余裕の先まで見る: 中心が縁を越えなくても、体が掛かる所では止まる
    const ahead = d + r + t.cliffGap;
    if (stageOn() && (rockHit(p, end, r - STAGE.rock.touch) || cliffBetween(p, { x: p.x + dx * ahead, z: p.z + dz * ahead }))) continue;
    return d;
  }
  return 0;
}

/** ステップバック: 攻撃から離れる向きへ、始めが速く終わりが遅い動きで下がる。遅い地面では距離が縮む */
function stepback(enemy: Enemy, threat: Incoming, tuning: Tuning): DefendAction | null {
  const t = tuning.stepback;
  const p = enemy.root.position;
  const [ax, az] = [p.x - threat.from.x, p.z - threat.from.z];
  const away = Math.hypot(ax, az);
  if (away === 0) return null;
  const [dx, dz] = [ax / away, az / away];
  const distance = roomBehind(p, dx, dz, bodyOf(enemy).radius, t.distance, t);
  if (distance === 0) return null;
  const eased = (at: number): number => 1 - Math.pow(1 - Math.min(1, at / t.time), t.ease);
  let at = 0;
  return {
    move: 'stepback', threat, evade: { dx, dz }, wait: t.wait, succeeded: () => true,
    step(p, dt) {
      const d = distance * (eased(at + dt) - eased(at)) * groundPace(p.x, p.z);
      at += dt;
      p.x += dx * d;
      p.z += dz * d;
      return at >= t.time - tuning.timeEpsilon;
    },
  };
}

/** 受け流し: 武器を体の前へ上げて待ち、選んだ攻撃が当たる瞬間に反対側へ払う。来なければ構えを解く */
function parry(_enemy: Enemy, threat: Incoming, tuning: Tuning): DefendAction {
  const t = tuning.parry;
  const until = threat.startsIn + t.hold;
  const pose = { yaw: 0, pitch: 0 };
  let at = 0;
  /** 弾いてからの時間（弾く前は -1）。同じ振りの続きの当たり（多段）も弾き、そのたびに払い直す */
  let since = -1;
  return {
    move: 'parry', threat, evade: null, wait: t.wait, pose, succeeded: () => since >= 0,
    block(key) {
      if (key !== threat.key || at < t.raise - tuning.timeEpsilon) return false;
      since = 0;
      return true;
    },
    step(_p, dt) {
      at += dt;
      if (since >= 0) since += dt;
      const up = Math.min(1, at / t.raise);
      const over = since < 0 ? 0 : 1 - Math.pow(1 - Math.min(1, since / t.follow), t.sweepEase);
      const mix = (k: 'yaw' | 'pitch'): number => (t.ready[k] * up + (t.swept[k] - t.ready[k]) * over) * Math.PI / 180;
      pose.yaw = mix('yaw');
      pose.pitch = mix('pitch');
      return since >= 0 ? since >= t.follow - tuning.timeEpsilon : at >= until - tuning.timeEpsilon;
    },
  };
}

/** 反撃の予兆 1 回分。予兆の最後の stepTime で、予兆の始めに相手がいた位置の stop (m) 手前まで詰める（後から動いた相手は追わない） */
export class Counter {
  private move: Spot | null = null;

  constructor(private t: Tuning['counter'], private stop: number, private epsilon: number) {}

  get telegraph(): number { return this.t.telegraph; }

  /** 予兆に入って at 秒の tick。踏み込みの間だけ p を動かす */
  step(p: Spot, target: Spot, at: number, dt: number): void {
    if (!this.move) {
      const [dx, dz] = [target.x - p.x, target.z - p.z];
      const dist = Math.hypot(dx, dz);
      const length = Math.min(Math.max(0, dist - this.stop), this.t.stepMax);
      const k = dist > 0 ? length / dist : 0;
      this.move = { x: dx * k, z: dz * k };
    }
    if (at <= this.t.telegraph - this.t.stepTime + this.epsilon) return;
    const k = (dt / this.t.stepTime) * groundPace(p.x, p.z);
    p.x += this.move.x * k;
    p.z += this.move.z * k;
  }
}

/** 守りごとの動き。今の場所で出せないなら null（下がる先がない等） */
const MOVES: Record<EnemyDefendMove, (enemy: Enemy, threat: Incoming, tuning: Tuning) => DefendAction | null> = { stepback, parry };

export class EnemyDefend {
  readonly tuning = ENEMY_DEFEND;
  /** 守りごとの出した数・選んだが出せなかった数・来た攻撃の数・受け流しで弾いた数・反撃の数（計測・スモーク用。戻さない） */
  readonly made: Record<EnemyDefendMove | 'blocked' | 'asked' | 'deflected' | 'counter', number> = { stepback: 0, parry: 0, blocked: 0, asked: 0, deflected: 0, counter: 0 };
  private rand = seededRandom(ENEMY_DEFEND.seed);
  private counterRand = seededRandom(ENEMY_DEFEND.seed + ENEMY_DEFEND.counter.seedOffset);

  /** 乱数を最初に戻す。seed を渡すと、次にやり直すまでそれを混ぜる（敵同士の戦闘の seed） */
  restart(seed = 0): void {
    this.rand = seededRandom(this.tuning.seed + seed * this.tuning.seedStep);
    this.counterRand = seededRandom(this.tuning.seed + this.tuning.counter.seedOffset + seed * this.tuning.seedStep);
  }

  /** 守りが成功した時に 1 回呼ぶ: 反撃するなら予兆を返す。stop = 相手の手前で止まる距離 (m) */
  counter(enemy: Enemy, action: DefendAction, stop: number): Counter | null {
    const chance = this.tuning.counter.chance[action.threat.byPlayer ? 'player' : 'enemy'][bodySizeOf(enemy)][action.move];
    if (this.counterRand() >= chance) return null;
    this.made.counter++;
    return new Counter(this.tuning.counter, stop, this.tuning.timeEpsilon);
  }

  /** 来た攻撃 1 つに 1 回呼ぶ: 確率の順に 1 つ選んで動きを返す。何もしないなら null */
  choose(enemy: Enemy, threat: Incoming): DefendAction | null {
    this.made.asked++;
    let left = this.rand();
    const chance = this.tuning.chance[threat.byPlayer ? 'player' : 'enemy'][bodySizeOf(enemy)];
    for (const [move, k] of Object.entries(chance) as [EnemyDefendMove, number][]) {
      if (left >= k) { left -= k; continue; }
      const action = MOVES[move](enemy, threat, this.tuning);
      this.made[action ? move : 'blocked']++;
      return action;
    }
    return null;
  }
}
