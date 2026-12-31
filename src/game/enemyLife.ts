// 敵の体力（PBI-82a。層 swHit。値は ENEMY_LIFE）: プレイヤーの攻撃の hit イベントだけで減り、尽きたら 吹き飛んで倒れる → 破片に分かれて消える（PBI-82b）→ 元の配置へ戻る。
// 倒れている間は standing（立っている敵の並び）から抜く = 当たり・狙い・押し合い・弾の的から外れる。AI は main の enemyBusy で止める。
// 当たりを出している途中に並びを変えないよう、倒すのは settle（その tick の当たりが出そろった後）でまとめて行う。
// とどめの演出（止め・かけら・破片・音・戻る合図）は defeatFx.ts。
import * as THREE from 'three';
import { ENEMY_LIFE as L } from '../tuning';
import { events, onHit } from '../engine/events';
import { layers } from '../engine/layers';
import { partInCliff } from './cliffWalk';
import { bodyHeight, bodyOf, bodySizeOf, type Enemy } from './enemies';
import { partInRock } from './rockWalk';

const LAYER = 'swHit';
const UP = new THREE.Vector3(0, 1, 0);

export interface EnemyLifeDeps {
  playerId: string;
  playerPos: () => { x: number; z: number };
  /** 打ち上げ・落下の途中か（倒れ始めるのは着地してから） */
  inAir: (e: Enemy) => boolean;
  /** 今の x, z の地面に立たせる（岩・崖の外へ動かすことがある） */
  stand: (e: Enemy) => void;
  /** 倒れた瞬間（defeat イベントの前）: その敵を狙う・運ぶ・攻撃させる物を片付ける */
  onDown: (e: Enemy) => void;
  /** 立たせた後。signal = 時間が来て戻った（reset では false） */
  onReturn: (e: Enemy, signal: boolean) => void;
  /** 体が消えて破片に分かれる時。(dx, dz) = 体が横たわる向き、angle = 倒れた角度 (rad) */
  onShatter: (e: Enemy, dx: number, dz: number, angle: number) => void;
}

interface Life {
  enemy: Enemy;
  /** 元の配置 */
  home: { x: number; z: number };
  /** 受けたダメージの合計。体格が変わっても体力と比べ直せる */
  taken: number;
  /** 最後に受けた 1 発 */
  last: number;
  down: Down | null;
}

/** t = 倒れ始め（着地）からの秒数、axis = 倒れる回転軸。(dx, dz) = 吹き飛ぶ向き、fly = 吹き飛ぶ距離 (m)、angle = 今の倒れた角度 (rad)。lifted = 横になった体を床に埋めないために上げた後の高さ（base = 上げる前） */
interface Down { t: number; landed: boolean; shattered: boolean; dx: number; dz: number; fly: number; angle: number; axis: THREE.Vector3; lifted: { base: number; y: number } | null }

export class EnemyLife {
  /** 倒した数・戻った数（smoke 用） */
  defeats = 0;
  returns = 0;
  /** false の間は体力が減らない（smoke・scripts が、倒れない前提の測定に使う。ゲームからは変えない） */
  mortal = true;
  private readonly lives: Map<string, Life>;

  /** standing = 立っている敵の並び（ここが中身を入れ替える） */
  constructor(private readonly enemies: readonly Enemy[], private readonly standing: Enemy[], private readonly deps: EnemyLifeDeps) {
    this.lives = new Map(enemies.map((enemy) => [enemy.id, { enemy, home: { x: enemy.root.position.x, z: enemy.root.position.z }, taken: 0, last: 0, down: null }]));
    onHit(({ attackerId, targetId, damage }) => {
      const l = this.lives.get(targetId);
      if (!l || l.down || !this.mortal || attackerId !== deps.playerId || !layers.isOn(LAYER)) return;
      l.taken += damage;
      l.last = damage;
    });
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.reset(); });
  }

  isAlive(id: string): boolean { return !this.lives.get(id)?.down; }

  /** 残りの体力（倒れていれば 0） */
  hpOf(id: string): number {
    const l = this.lives.get(id);
    return l && !l.down ? Math.max(0, L.hp[bodySizeOf(l.enemy)] - l.taken) : 0;
  }

  /** この tick の当たりで体力が尽きた敵を倒す */
  settle(): void {
    for (const l of this.lives.values()) if (!l.down && l.taken > 0 && this.hpOf(l.enemy.id) <= 0) this.defeat(l);
  }

  /** 敵の足元を決める前に呼ぶ: 床に埋めないために上げた分を戻す */
  lower(): void {
    for (const { enemy, down } of this.lives.values()) {
      if (!down?.lifted) continue;
      const p = enemy.root.position;
      if (p.y === down.lifted.y) p.y = down.lifted.base; // 違えば、ほかが置き直した後（ステージの切替）
      down.lifted = null;
    }
  }

  /** 吹き飛ばす（lower の後、敵の足元を決める前に呼ぶ: 岩・崖は足元の側が止める）。ヒットストップ中は呼ばれない */
  fly(dt: number): void {
    for (const { enemy, down } of this.lives.values()) {
      if (!down || down.fly <= 0 || down.t >= L.fallTime) continue;
      const at = (t: number): number => 1 - (1 - Math.min(1, t / L.fallTime)) ** L.flyEase;
      const step = down.fly * (at(down.t + dt) - at(down.t));
      enemy.root.position.x += down.dx * step;
      enemy.root.position.z += down.dz * step;
    }
  }

  /** 倒れている敵を 1 tick 進める（敵の足元が決まった後。ヒットストップ中は呼ばれない） */
  step(dt: number): void {
    for (const l of this.lives.values()) if (l.down) this.stepDown(l, l.down, dt);
  }

  /** 全員をすぐ立たせて体力を満タンにする（層 OFF・敵 AI OFF・敵同士の戦闘の開始） */
  reset(): void {
    for (const l of this.lives.values()) {
      if (l.down) { if (!this.findSpot(l)) this.moveTo(l, l.home.x, l.home.z); this.revive(l, false); }
      l.taken = 0;
    }
  }

  private defeat(l: Life): void {
    const e = l.enemy;
    const { x, y, z } = e.root.position;
    const from = this.deps.playerPos();
    const d = Math.hypot(x - from.x, z - from.z);
    const [dx, dz] = d > 0 ? [(x - from.x) / d, (z - from.z) / d] : [1, 0];
    l.down = { t: 0, landed: false, shattered: false, dx, dz, fly: this.deps.inAir(e) ? 0 : L.flyDistance * bodyOf(e).knockback, angle: 0, axis: new THREE.Vector3(dx, 0, dz).cross(UP).negate(), lifted: null };
    this.defeats++;
    this.arrange();
    this.deps.onDown(e);
    events.emit('defeat', { targetId: e.id, point: { x, y, z }, dx, dz, damage: l.last });
  }

  private stepDown(l: Life, down: Down, dt: number): void {
    const root = l.enemy.root;
    down.landed ||= !this.deps.inAir(l.enemy);
    if (!down.landed) return;
    down.t += dt;
    const gone = L.fallTime + L.lieTime;
    if (down.t >= gone) {
      if (!down.shattered) { down.shattered = true; this.deps.onShatter(l.enemy, down.dx, down.dz, down.angle); }
      root.visible = false;
      if (down.t >= gone + L.returnDelay && this.findSpot(l)) this.revive(l, true);
      return;
    }
    const k = Math.min(1, down.t / L.fallTime);
    const wide = Math.min(THREE.MathUtils.degToRad(L.fallDeg) * k ** L.fallEase, down.angle + THREE.MathUtils.degToRad(L.lean.maxDegPerSec) * dt);
    const angle = this.leanAngle(l.enemy, down, wide);
    down.angle = angle;
    root.quaternion.setFromAxisAngle(down.axis, angle);
    const base = root.position.y;
    root.position.y += bodyOf(l.enemy).radius * (1 - Math.cos(angle)) + (down.fly > 0 ? L.flyHeight * 4 * k * (1 - k) : 0);
    down.lifted = { base, y: root.position.y };
  }

  /** 岩・木・崖の面に食い込まずに倒せる角度 (rad)。wide まで倒せるなら wide（PBI-82b） */
  private leanAngle(e: Enemy, down: Down, wide: number): number {
    if (!this.leansInto(e, down, wide)) return wide;
    let [free, hit] = [0, wide];
    for (let i = 0; i < L.lean.tries; i++) {
      const mid = (free + hit) / 2;
      if (this.leansInto(e, down, mid)) hit = mid; else free = mid;
    }
    return free;
  }

  /** 足元の位置のまま angle だけ倒すと、体（カプセル）が岩・木・崖の面に食い込むか */
  private leansInto(e: Enemy, { dx, dz }: Down, angle: number): boolean {
    const foot = e.root.position;
    const { radius } = bodyOf(e);
    const { slack, parts } = L.lean;
    const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
    const at = (s: number): { x: number; y: number; z: number } => ({ x: foot.x + dx * s * sin, y: foot.y + (s - radius) * cos, z: foot.z + dz * s * sin }); // y = 底（倒れる分の持ち上げ込み）
    const top = bodyHeight(e) - radius;
    if (partInRock(foot, at(top), radius, slack)) return true;
    for (let i = 0; i < parts; i++) if (partInCliff(at(radius + ((top - radius) * i) / (parts - 1)), foot, radius, slack)) return true;
    return false;
  }

  /** 戻る所へ動かす。プレイヤーから離れた所がなければ false（体は隠れたまま） */
  private findSpot(l: Life): boolean {
    const p = this.deps.playerPos();
    const { x, z } = l.home;
    const ring = Array.from({ length: L.spots }, (_, i) => {
      const a = (i / L.spots) * Math.PI * 2;
      return { x: p.x + Math.cos(a) * L.aside, z: p.z + Math.sin(a) * L.aside };
    }).sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
    return [l.home, ...ring].some((s) => {
      this.moveTo(l, s.x, s.z);
      const at = l.enemy.root.position;
      return Math.hypot(at.x - p.x, at.z - p.z) >= L.minPlayerDistance;
    });
  }

  private moveTo(l: Life, x: number, z: number): void {
    l.enemy.root.position.set(x, 0, z);
    this.deps.stand(l.enemy);
  }

  private revive(l: Life, signal: boolean): void {
    const root = l.enemy.root;
    root.rotation.set(0, 0, 0);
    root.scale.setScalar(1);
    root.visible = true;
    l.down = null;
    l.taken = 0;
    this.returns++;
    this.arrange();
    this.deps.onReturn(l.enemy, signal);
  }

  /** 立っている敵の並びを作り直す（元の並び順のまま） */
  private arrange(): void {
    this.standing.splice(0, this.standing.length, ...this.enemies.filter((e) => this.isAlive(e.id)));
  }
}
