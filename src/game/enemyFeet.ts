// 敵の足元（層 swStage）: 敵の移動（押し・運び・歩き）を全部済ませた後に 1 回、岩（PBI-75c2a）と崖の面から離し、地面の高さに置く。崖の上から出たら落とす（PBI-75c1）。
import { STAGE } from '../tuning';
import { leftCliff, pushFromCliff } from './cliffWalk';
import { bodyOf, type Enemy } from './enemies';
import { pushFromRocks } from './rockWalk';
import { stageHeight } from './stage';

interface Foot { x: number; y: number; z: number; /** 落ちている間の上向きの速さ (m/s)。null = 地面にいる */ vy: number | null }

export class EnemyFeet {
  private readonly feet = new Map<Enemy, Foot>();

  /** launched = 打ち上げの途中（高さは突撃が決める）、onWall = 面に当たって止まった時（この tick に戻された量 m）、draggedFrom = この tick に突撃が運んだ敵の、運ぶ前の位置（PBI-75c2f） */
  constructor(private readonly enemies: readonly Enemy[], private readonly launched: (e: Enemy) => boolean, private readonly onWall: (e: Enemy, dx: number, dz: number) => void,
    private readonly draggedFrom: (e: Enemy) => { x: number; z: number } | undefined) {}

  /** 落ちている途中か（検査用） */
  falling(e: Enemy): boolean { return this.feet.get(e)?.vy != null; }

  /** 全員をその場の地面へ置く（層の切替・位置の置き直し） */
  place(): void {
    for (const e of this.enemies) {
      const p = e.root.position;
      pushFromRocks(p, p, bodyOf(e).radius);
      if (!this.launched(e)) p.y = stageHeight(p.x, p.z);
      this.feet.set(e, { x: p.x, y: p.y, z: p.z, vy: null });
    }
  }

  /** 1 体を今の x, z の地面に立たせる（岩と崖の面の外へ。落下は捨てる。PBI-82a） */
  stand(e: Enemy): void {
    const p = e.root.position;
    const r = bodyOf(e).radius;
    pushFromRocks(p, p, r);
    p.y = stageHeight(p.x, p.z);
    pushFromCliff(p, { x: p.x, y: p.y, z: p.z }, r);
    p.y = stageHeight(p.x, p.z);
    this.feet.set(e, { x: p.x, y: p.y, z: p.z, vy: null });
  }

  /** ステージの種類の切替（PBI-75d1a）の前に呼ぶ。返した関数を切替の後に呼ぶと、岩と崖の面の外の地面に置く。打ち上げ・落下の途中なら地面からの高さと速さを保つ */
  restage(): () => void {
    const up = this.enemies.map((e) => Math.max(0, e.root.position.y - stageHeight(e.root.position.x, e.root.position.z)));
    return () => this.enemies.forEach((e, i) => {
      const p = e.root.position;
      const r = bodyOf(e).radius;
      const vy = this.feet.get(e)?.vy ?? null;
      pushFromRocks(p, p, r);
      p.y = stageHeight(p.x, p.z);
      pushFromCliff(p, { x: p.x, y: p.y, z: p.z }, r);
      p.y = stageHeight(p.x, p.z) + (this.launched(e) || vy !== null ? up[i] : 0);
      this.feet.set(e, { x: p.x, y: p.y, z: p.z, vy });
    });
  }

  step(dt: number): void {
    for (const e of this.enemies) {
      const p = e.root.position;
      let f = this.feet.get(e);
      if (!f) this.feet.set(e, f = { x: p.x, y: p.y, z: p.z, vy: null });
      const [x, z] = [p.x, p.z];
      const from = this.draggedFrom(e);
      const moved = from && Math.hypot(from.x - f.x, from.z - f.z) > STAGE.cliff.maxMove; // 運ぶ前に置き直されていた: 置かれた所からの線で見る
      const rock = pushFromRocks(p, moved ? from : f, bodyOf(e).radius, !!from);
      if (pushFromCliff(p, f, bodyOf(e).radius) || rock) this.onWall(e, p.x - x, p.z - z);
      const ground = stageHeight(p.x, p.z);
      if (this.launched(e)) { f.vy = null; p.y = Math.max(p.y, ground); } // 押しで上り坂へ入った分（着地は次の tick に突撃が決める）
      else {
        if (f.vy === null && leftCliff(p, f)) f.vy = 0;
        if (f.vy !== null) {
          f.vy -= STAGE.cliff.gravity * dt;
          p.y += f.vy * dt;
          if (p.y <= ground) f.vy = null;
        }
        if (f.vy === null) p.y = ground;
      }
      f.x = p.x;
      f.y = p.y;
      f.z = p.z;
    }
  }
}
