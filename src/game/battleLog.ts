// 敵同士の戦闘の集計（PBI-69e）。毎 tick、振りの記録（EnemyAI.swingLog）と当たりの列（EnemyBattle.hits）を読むだけで、戦闘には何も書かない。
//
// 1 行 = 1 回の戦闘（体格の組 × seed）の、振る側の体格 1 つ。体格の違う組は陣営ごとに 1 行ずつの 2 行、
// 同じ体格どうしの組は両陣営の 6 体をまとめて 1 行（どちらの陣営も同じ条件なので分けない）。
// 指標の定義（どれも時間の単位は tick。分母が 0 の割合・標本のない中央値は null = 表では「なし」）:
// - 振り   : 予兆を終えて（連撃の 2 段目からは受付から）振りに入った回数。溜めの途中で潰された振りも、打ち切りの時に振っている途中の振りも数える。予兆の間に潰れたものは数えない
// - 潰れ   : 振りのうち、判定が 1 tick も出ないまま中断されたもの
// - 振り出し遅れ: 予兆の開始 → 最初の判定が出た tick。1 段目で、判定が出た振りだけの中央値（潰れは含めない）
// - 命中率 : 当たった振り / 振り。1 振りは 1 回しか当たらない。踏ん張りで押せなかった当たりも当たりに数える
// - 連撃の受付: 次の段に入れた数 / 次の段の受付が開いた数。受付が開く = 次の段を持つ段を最後まで振り切った。
//             受付中に当てられた・的が間合いの外で閉じた・打ち切りの時に受付中のものは、入れなかった側。上限の段や連撃のない武器は分母に入らない
// - ヒット間隔: 同じ 1 体が続けて当てた 2 回の当たりの間。体ごとに取った間隔を行の全員分まとめた中央値（当たりが 1 回以下の体からは出ない）
// - 段ごとの命中: 段ごとの 当たった振り / 振り。一度も振っていない段は「なし」。「2 段目以降」はその当たりの合計
// - 踏ん張り中に受けた数: 受けた当たりのうち、踏ん張り（ENEMY_BATTLE.armor。層 enemyTuned は ENEMY_TUNED）で押し・ひるみがなかったもの / 受けた当たり全部。踏ん張りのない体格は null
import type { EnemySize } from '../tuning';
import type { AiStateName } from './enemyAI';
import type { BattleHit } from './enemyBattle';

/** 体格の組（陣営 0, 陣営 1） */
export type Matchup = readonly [EnemySize, EnemySize];

/** EnemyAI.swingLog のうち集計が読むもの */
export interface SwingLogView { lead: number; active: number; steps: number[]; linkOpen: boolean; lunged: number }

interface Swing { attacker: string; step: number; lead: number | null; cut: boolean; hits: number; linkOpened: boolean; linked: boolean; lunged: number }

export interface BattleRow {
  size: EnemySize;
  swings: number;
  cut: number;
  lead: number | null;
  landed: number;
  hitRate: number | null;
  linkOpened: number;
  linked: number;
  linkRate: number | null;
  hitGap: number | null;
  /** 段ごと（0 から）。振っていない段は配列に入らない */
  steps: { swings: number; hits: number }[];
  /** 2 段目以降が当たった数。2 段目以降を振っていなければ null */
  laterHits: number | null;
  taken: number;
  armored: number | null;
}

export interface BattleRun {
  seed: number;
  ticks: number;
  matchup: Matchup;
  fighters: { id: string; team: number; size: EnemySize }[];
  rows: BattleRow[];
  hits: BattleHit[];
  /** 狙う相手が別の敵に変わった回数（全員の合計。PBI-69f） */
  switches: number;
  /** 踏み込んだ振りの数と、1 振りの踏み込みの最大 (m)（PBI-69g） */
  lunges: { count: number; max: number };
}

const median = (v: number[]): number | null => {
  if (!v.length) return null;
  const s = [...v].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
};
const ratio = (n: number, of: number): number | null => (of ? n / of : null);

interface Source {
  stateOf: (id: string) => AiStateName | undefined;
  swingLog: (id: string) => SwingLogView | undefined;
}

export class BattleLog {
  private swings: Swing[] = [];
  /** 体ごとの、最後に見た段数と一番新しい振り */
  private seen: Map<string, { steps: number; last: Swing | null }>;
  private hitsRead = 0;

  /** 戦闘を始める前に作る（前の戦闘の記録が swingLog に残っていても、その分を振りと数えないように今の段数を控える） */
  constructor(ids: string[], private src: Source) {
    this.seen = new Map(ids.map((id) => [id, { steps: src.swingLog(id)?.steps.length ?? 0, last: null }]));
  }

  /** 1 tick の終わりごとに呼ぶ */
  poll(tick: number, hits: readonly BattleHit[]): void {
    this.seen.forEach((f, attacker) => {
      const log = this.src.swingLog(attacker)!;
      if (log.steps.length > f.steps) {
        const step = log.steps.length - 1;
        if (step > 0 && f.last) f.last.linked = true;
        f.last = { attacker, step, lead: null, cut: false, hits: 0, linkOpened: false, linked: false, lunged: 0 };
        this.swings.push(f.last);
      }
      f.steps = log.steps.length;
      const s = f.last;
      if (!s) return;
      const swinging = this.src.stateOf(attacker) === 'attack';
      if (s.lead === null && !s.cut) {
        if (log.active > 0) s.lead = log.lead; // 叩きつけは判定の tick に振り終わるので、状態より先に見る
        else if (!swinging) s.cut = true;
      }
      if (log.linkOpen) s.linkOpened = true;
      s.lunged = Math.max(s.lunged, log.lunged);
    });
    for (; this.hitsRead < hits.length; this.hitsRead++) {
      const h = hits[this.hitsRead];
      const s = this.seen.get(h.attacker)?.last;
      if (!s || s.step !== h.step || h.tick !== tick) throw new Error(`BattleLog: 振りのない当たり ${JSON.stringify(h)}`);
      s.hits++;
    }
  }

  /** 踏み込んだ振りの数と、1 振りの踏み込みの最大 (m)（層 enemyTiming。PBI-69g） */
  lunges(): { count: number; max: number } {
    const all = this.swings.map((s) => s.lunged).filter((m) => m > 0);
    return { count: all.length, max: Math.max(0, ...all) };
  }

  rows(fighters: BattleRun['fighters'], hits: readonly BattleHit[], armorOf: (size: EnemySize) => boolean): BattleRow[] {
    return [...new Set([...fighters].sort((a, b) => a.team - b.team).map((f) => f.size))].map((size) => {
      const ids = fighters.filter((f) => f.size === size).map((f) => f.id);
      const mine = this.swings.filter((s) => ids.includes(s.attacker));
      const landed = mine.filter((s) => s.hits > 0).length;
      const opened = mine.filter((s) => s.linkOpened);
      const linked = opened.filter((s) => s.linked).length;
      const gaps = ids.flatMap((id) => {
        const at = hits.filter((h) => h.attacker === id).map((h) => h.tick);
        return at.slice(1).map((t, i) => t - at[i]);
      });
      const steps: BattleRow['steps'] = [];
      for (const s of mine) {
        const at = (steps[s.step] ??= { swings: 0, hits: 0 });
        at.swings++;
        if (s.hits > 0) at.hits++;
      }
      const taken = hits.filter((h) => ids.includes(h.target));
      return {
        size, swings: mine.length, cut: mine.filter((s) => s.cut).length,
        lead: median(mine.filter((s) => s.step === 0 && s.lead !== null).map((s) => s.lead!)),
        landed, hitRate: ratio(landed, mine.length),
        linkOpened: opened.length, linked, linkRate: ratio(linked, opened.length),
        hitGap: median(gaps), steps,
        laterHits: steps.length > 1 ? steps.slice(1).reduce((n, s) => n + s.hits, 0) : null,
        taken: taken.length, armored: armorOf(size) ? taken.filter((h) => h.armored).length : null,
      };
    });
  }
}

const NONE = 'なし';
const NAMES: Record<EnemySize, string> = { small: '小', medium: '中', large: '大' };
const num = (v: number | null): string => (v === null ? NONE : String(v));
const share = (rate: number | null, n: number, of: number): string => (rate === null ? NONE : `${Math.round(rate * 100)}% (${n}/${of})`);

/** 集計を Markdown の表にする */
export function battleTable(runs: readonly BattleRun[]): string {
  const head = ['組', 'seed', '振る側', '振り', '潰れ', '振り出し遅れ', '命中率', '連撃の受付', 'ヒット間隔', '段ごとの命中', '2 段目以降', '踏ん張り中/受けた数'];
  const body = runs.flatMap((run) => run.rows.map((r) => [
    run.matchup.map((s) => NAMES[s]).join('対'), run.seed, NAMES[r.size], r.swings, r.cut, num(r.lead),
    share(r.hitRate, r.landed, r.swings), share(r.linkRate, r.linked, r.linkOpened), num(r.hitGap),
    r.steps.map((s) => `${s.hits}/${s.swings}`).join('・') || NONE, num(r.laterHits), r.armored === null ? NONE : `${r.armored}/${r.taken}`,
  ]));
  return [head, head.map(() => '---'), ...body].map((c) => `| ${c.join(' | ')} |`).join('\n');
}
