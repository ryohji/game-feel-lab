// 雷撃の硬直（PBI-30a2。層 swWeapon）: 雷に当たった敵をその場で固める。固まっている間、敵は自分で動かず・攻撃せず・守らない（enemyBusy が見る）。
// 雷の当たりのノックバックは止める（その場で固める）。ほかの攻撃の押し・運び・落下は、固まっている間もふつうに効く。
// 重ねて当てた時: 残りと新しい長さの長い方にする（足し算しない）。続けて固まるのは合計 maxTotal 秒まで。上限で解けた後 immuneTime 秒は固まらない。
// hit は「当たった敵 1 体」ごとの口なので、落ちた所の外の敵（連鎖。lightningChain.ts）にも使う。見た目は enemyStunFx.ts。値は ENEMY_STUN（毎回読む）。
import { ENEMY_STUN as S } from '../tuning';
import { layers } from '../engine/layers';
import type { Enemy } from './enemies';

const LAYER = 'swWeapon';

/** left = 残り、age = 固まってからの時間、immune = 上限で解けた後の固まらない残り（すべてシミュレーション時間の秒） */
interface Stun { enemy: Enemy; left: number; age: number; immune: number }

export class EnemyStun {
  /** 固めた回数（延ばした分を含む。確認用） */
  count = 0;
  private readonly stuns = new Map<string, Stun>();

  /** halt = その敵のノックバックを止める */
  constructor(private readonly halt: (id: string) => void) {
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.reset(); });
  }

  static timeOf(ratio: number): number { return S.minTime + (S.maxTime - S.minTime) * ratio; }

  /** 固める。ratio = 溜めの割合（0..1）。固めたら true */
  hit(enemy: Enemy, ratio: number): boolean {
    if (!layers.isOn(LAYER)) return false;
    const old = this.stuns.get(enemy.id);
    if (old && old.immune > 0) return false;
    const s = old ?? { enemy, left: 0, age: 0, immune: 0 };
    s.left = Math.max(s.left, Math.min(EnemyStun.timeOf(ratio), S.maxTotal - s.age));
    this.stuns.set(enemy.id, s);
    this.halt(enemy.id);
    this.count++;
    return true;
  }

  isStunned(id: string): boolean { return this.leftOf(id) > 0; }

  /** 姿勢も止めているか（構えに戻る poseTime 秒の後） */
  isFrozen(id: string): boolean { return this.isStunned(id) && this.stuns.get(id)!.age >= S.poseTime; }

  leftOf(id: string): number { return this.stuns.get(id)?.left ?? 0; }

  forget(id: string): void { this.stuns.delete(id); }

  reset(): void { this.stuns.clear(); }

  /** シミュレーション step（ヒットストップ中は呼ばれない = 硬直も止まる） */
  updateSim(dt: number): void {
    this.stuns.forEach((s, id) => {
      if (s.immune > 0) { s.immune -= dt; if (s.immune <= 0) this.stuns.delete(id); return; }
      s.age += dt;
      s.left -= dt;
      if (s.left > 0 && s.age < S.maxTotal) return;
      s.left = 0;
      if (s.age >= S.maxTotal - dt / 2) s.immune = S.immuneTime;
      if (s.immune <= 0) this.stuns.delete(id);
    });
  }
}
