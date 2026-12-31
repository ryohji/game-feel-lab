// 敵の体の動き（PBI-74c。層 swModel）: AI の向き・武器・位置の変化を読み、体格ごとのモデルに待機・歩き・武器の構えを付ける。見た目だけで、AI・位置・判定は変えない。
import type { BodyAct, BodyWind } from './bodyAction';
import type { Enemy } from './enemies';
import type { EnemyAI } from './enemyAI';
import { groundPace } from './pace';

export class EnemyBodies {
  /** 前の tick の位置（歩く速さを出す） */
  private readonly last: { x: number; z: number }[];

  /** carried = 自分の足で動いていない敵か（ノックバック・ひるみ・拘束。足を運ばせない）、frozen = 姿勢も止める敵か（PBI-30a2: 雷の硬直） */
  constructor(private readonly enemies: Enemy[], private readonly ai: EnemyAI, private readonly carried: (id: string) => boolean,
    private readonly frozen: (id: string) => boolean = () => false) {
    this.last = enemies.map((e) => ({ x: e.root.position.x, z: e.root.position.z }));
    for (const e of enemies) {
      const act: BodyAct = { weapon: null, air: false, rising: false, diving: false, guard: false, evade: null, dash: null, wind: null, ready: true };
      const wind: BodyWind = { family: 'sweep', ratio: 0 };
      e.body.act = () => {
        act.weapon = ai.weaponOf(e.id);
        act.wind = ai.windOf(e.id, wind);
        act.evade = ai.evadeOf(e.id); // PBI-80a: 下がる間は回避の姿勢
        act.guard = ai.parryingOf(e.id); // PBI-80b: 受け流す間はガードの姿勢
        act.ready = act.wind !== null || ai.stateOf(e.id) !== 'attack';
        return act;
      };
    }
  }

  /** 1 tick 進める（ヒットストップ中は呼ばれない）。姿勢は描画の前にまとめて付ける（戦闘の一括実行で毎 tick 計算しない） */
  step(dt: number): void {
    this.enemies.forEach((e, i) => {
      const p = e.root.position;
      const last = this.last[i];
      const still = this.carried(e.id);
      const look = this.ai.lookOf(e.id);
      if (look !== null) e.body.face(look);
      e.body.step(this.frozen(e.id) ? 0 : dt, still ? 0 : (p.x - last.x) / dt, still ? 0 : (p.z - last.z) / dt, groundPace(last.x, last.z), false);
      last.x = p.x; last.z = p.z;
    });
  }

  /** 位置を置き直した敵（PBI-82a）: 動いた速さに数えない */
  placed(e: Enemy): void {
    const last = this.last[this.enemies.indexOf(e)];
    last.x = e.root.position.x;
    last.z = e.root.position.z;
  }

  /** 描画の直前に姿勢を付ける */
  refresh(): void {
    for (const e of this.enemies) e.body.refresh();
  }
}
