// 敵の守りの選択（PBI-80a。層 enemyDefend = 大スイッチ swEnemy に含む。値は ENEMY_DEFEND）: 自分に来る攻撃 1 つにつき 1 回だけ、どの守りを出すか（出さないか）を決める。
// - いつ選ぶか（攻撃の予告を見つける・選べる状態か）は EnemyAI、何を選ぶか・その動きはここ。守りの間、敵は状態 'defend' になる。
// - 守りを足す時（80b 受け流し）: tuning の EnemyDefendMove と ENEMY_DEFEND.chance に名前を足し、MOVES にその動き（DefendAction）を作る関数を書く。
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
export interface Incoming { key: string; from: Spot; area: Spot & { reach: number }; startsIn: number; byPlayer: boolean }

/** 選んだ守りの動き。EnemyAI が毎 tick step を呼び、true で終わる（ひるみ・押しで中断された時は呼ばれなくなる） */
export interface DefendAction {
  readonly move: EnemyDefendMove;
  readonly threat: Incoming;
  /** 下がる向き（体の姿勢用。動かない守りは null） */
  readonly evade: { dx: number; dz: number } | null;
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
    move: 'stepback', threat, evade: { dx, dz }, wait: t.wait,
    step(p, dt) {
      const d = distance * (eased(at + dt) - eased(at)) * groundPace(p.x, p.z);
      at += dt;
      p.x += dx * d;
      p.z += dz * d;
      return at >= t.time - tuning.timeEpsilon;
    },
  };
}

/** 守りごとの動き。今の場所で出せないなら null（下がる先がない等） */
const MOVES: Record<EnemyDefendMove, (enemy: Enemy, threat: Incoming, tuning: Tuning) => DefendAction | null> = { stepback };

export class EnemyDefend {
  readonly tuning = ENEMY_DEFEND;
  /** 守りごとの出した数・選んだが出せなかった数・来た攻撃の数（計測・スモーク用。戻さない） */
  readonly made: Record<EnemyDefendMove | 'blocked' | 'asked', number> = { stepback: 0, blocked: 0, asked: 0 };
  private rand = seededRandom(ENEMY_DEFEND.seed);

  /** 乱数を最初に戻す。seed を渡すと、次にやり直すまでそれを混ぜる（敵同士の戦闘の seed） */
  restart(seed = 0): void {
    this.rand = seededRandom(this.tuning.seed + seed * this.tuning.seedStep);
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
