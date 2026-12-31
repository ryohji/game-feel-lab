// 型付きの小さなイベントバス。

export type Vec3Like = { x: number; y: number; z: number };

export interface GameEvents {
  swing: { attackerId: string; origin: Vec3Like; facing: number };
  hit: { attackerId: string; targetId: string; point: Vec3Like; damage: number; /** 溜めの強さ（0..1）。押し続け溜めの振りだけ載る。省略 = 溜めなし（手応えの倍率 1） */ power?: number; /** 移動の勢い（0..1 = 攻撃方向の移動速度 / PLAYER.speed。層 momentumLink ON で前へ動いて振った時だけ。PBI-36b） */ momentum?: number; /** 突撃（PBI-58。槍の弾き・大剣の串刺し/切り上げ）のヒット。押し・ヒットストップは突撃側が持つので、振りのヒットストップ予算は使わない */ charge?: boolean; /** 鞭の拘束（PBI-17b1）のヒット。引き寄せは combat が行うのでノックバックしない */ bind?: boolean };
  /** 敵を倒した（PBI-82a）。(dx, dz) = プレイヤーから離れる向き（単位ベクトル）、damage = とどめの 1 発。敵の動き・攻撃を止めた後に 1 回だけ出す */
  defeat: { targetId: string; point: Vec3Like; dx: number; dz: number; damage: number };
  /** 地面への着弾（ハンマーの振り終わり。WeaponDef.groundImpact の武器だけ） */
  impact: { attackerId: string; point: Vec3Like; power: number };
  /** 踏み切り（PBI-10a1。speed = 上向きの初速 m/s）と着地（speed = 落ちてきた速さ m/s） */
  jump: { entityId: string; speed: number };
  land: { entityId: string; speed: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus<E extends object> {
  private handlers: { [K in keyof E]?: Set<Handler<E[K]>> } = {};

  on<K extends keyof E>(type: K, fn: Handler<E[K]>): () => void {
    const set = (this.handlers[type] ??= new Set());
    set.add(fn);
    return () => set.delete(fn);
  }

  emit<K extends keyof E>(type: K, payload: E[K]): void {
    this.handlers[type]?.forEach((fn) => fn(payload));
  }

  clear(): void {
    this.handlers = {};
  }
}

export const events = new EventBus<GameEvents>();

export const onSwing = (fn: Handler<GameEvents['swing']>) => events.on('swing', fn);
export const onHit = (fn: Handler<GameEvents['hit']>) => events.on('hit', fn);
export const onDefeat = (fn: Handler<GameEvents['defeat']>) => events.on('defeat', fn);
export const onImpact = (fn: Handler<GameEvents['impact']>) => events.on('impact', fn);
export const onJump = (fn: Handler<GameEvents['jump']>) => events.on('jump', fn);
export const onLand = (fn: Handler<GameEvents['land']>) => events.on('land', fn);
