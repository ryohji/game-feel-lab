// 層2 被弾リアクション: ノックバック + 白フラッシュ + スクワッシュ&ストレッチ + よろめき。
// 層 swHit が ON のときだけ hit を処理する。OFF にすると敵を元の位置・色に戻す。
// 各部品は個別にも切り替えられる（層 ON 中のサブ切替）。OFF でスケール・回転も初期値に戻す。
import * as THREE from 'three';
import { CHARGE_FEEL, HIT_FLASH, KNOCKBACK, LOOP, MOMENTUM, SQUASH, STAGGER } from '../tuning';
import { powerScale } from './chargeFeel';
import { onHit } from '../engine/events';
import { layers } from '../engine/layers';
import { bodyOf, type Enemy } from './enemies';

const LAYER = 'swHit';

interface ReactState {
  enemy: Enemy;
  home: THREE.Vector3;
  /** 体の全材質（モデルを作ると増えるので、配列ごと持つ） */
  mats: readonly THREE.MeshStandardMaterial[];
  vx: number;
  vz: number;
  /** 今回のノックバックで動いた距離 (m) */
  traveled: number;
  /** 今のノックバックの倍率（溜めの強さ。初速と最大距離に掛ける。PBI-15d） */
  kbScale: number;
  /** 外からの押し（衝撃波）の総移動上限 (m)。undefined = KNOCKBACK.maxDistance × kbScale（通常のノックバック） */
  capDist?: number;
  flash: number;
  homeScale: THREE.Vector3;
  homeRot: THREE.Euler;
  /** スクワッシュ経過時間 (s)。<0 は非アクティブ */
  squashT: number;
  /** よろめき経過時間 (s)。<0 は非アクティブ */
  staggerT: number;
  /** よろめきの向き（攻撃者から離れる水平単位ベクトル） */
  sdx: number;
  sdz: number;
}

/** 減衰振動の包絡: t=0 で 1、以後 cos で振れながら指数減衰 */
const ring = (t: number, freq: number, decay: number): number => Math.exp(-decay * t) * Math.cos(2 * Math.PI * freq * t);

export class HitReaction {
  knockbackOn = true;
  /** 攻撃側ごとのノックバック倍率の上乗せ（層 swWeapon。PBI-40b）。既定 1 */
  knockbackScale: (attackerId: string) => number = () => 1;
  /** 鞭の拘束・固定（PBI-17b2）でその場に固定されている敵か。既定 = なし */
  pinned: (enemyId: string) => boolean = () => false;
  flashOn = true;
  squashOn = true;
  staggerOn = true;
  private states = new Map<string, ReactState>();
  private flashColor = new THREE.Color(HIT_FLASH.color);

  /**
   * keepPosition: true の間は OFF/リセットで位置を初期位置へ戻さない（ノックバックの速度だけ止める）。
   * 敵 AI が位置を動かしている間に層2 を OFF にしても、敵がスポーン位置へ瞬間移動しないようにする。
   */
  /** attackerFacing: 攻撃の向き（数学平面のラジアン）。KNOCKBACK.forwardBias > 0 の時だけ使う（14c） */
  constructor(enemies: Enemy[], private attackerPos: (id: string) => THREE.Vector3 | undefined,
    private keepPosition: () => boolean = () => false,
    private attackerFacing: (id: string) => number | undefined = () => undefined) {
    for (const e of enemies) {
      this.states.set(e.id, { enemy: e, home: e.root.position.clone(), mats: e.body.materials, vx: 0, vz: 0, traveled: 0, kbScale: 1, flash: 0,
        homeScale: e.root.scale.clone(), homeRot: e.root.rotation.clone(), squashT: -1, staggerT: -1, sdx: 1, sdz: 0 });
    }
    onHit(({ attackerId, targetId, power, momentum, bind }) => {
      if (!layers.isOn(LAYER)) return;
      const s = this.states.get(targetId);
      if (!s) return;
      const a = this.attackerPos(attackerId);
      const p = s.enemy.root.position;
      let dx = a ? p.x - a.x : 1;
      let dz = a ? p.z - a.z : 0;
      const len = Math.hypot(dx, dz);
      if (len > 0) { dx /= len; dz /= len; } else { dx = 1; dz = 0; }
      const f = KNOCKBACK.forwardBias > 0 ? this.attackerFacing(attackerId) : undefined;
      if (f !== undefined) {
        // 放射状と攻撃の向き（数学平面 → ワールド x = cos, z = -sin）を混ぜる
        const bx = dx * (1 - KNOCKBACK.forwardBias) + Math.cos(f) * KNOCKBACK.forwardBias;
        const bz = dz * (1 - KNOCKBACK.forwardBias) - Math.sin(f) * KNOCKBACK.forwardBias;
        const bl = Math.hypot(bx, bz);
        if (bl > 0) { dx = bx / bl; dz = bz / bl; }
      }
      if (this.squashOn) s.squashT = 0;
      if (this.staggerOn) { s.staggerT = 0; s.sdx = dx; s.sdz = dz; }
      if (bind) {
        // 鞭の拘束（PBI-17b1）: 引き寄せる側（combat）が動かすので押し返さず、残っているノックバックも止める
        s.vx = 0;
        s.vz = 0;
      } else if (this.knockbackOn) {
        // 移動の勢いの上乗せ（PBI-36b。momentum は層 momentumLink ON の時だけ載る）
        s.kbScale = powerScale(CHARGE_FEEL.knockback, power) * (1 + MOMENTUM.knockbackCoef * (momentum ?? 0)) * this.knockbackScale(attackerId)
          * bodyOf(s.enemy).knockback; // PBI-69a: 体格の重さ
        s.vx = dx * KNOCKBACK.speed * s.kbScale;
        s.vz = dz * KNOCKBACK.speed * s.kbScale;
        s.traveled = 0;
        s.capDist = undefined;
      }
      if (this.flashOn) s.flash = HIT_FLASH.duration;
    });
    layers.subscribe((id, on) => { if (id === LAYER && !on) this.reset(); });
  }

  /**
   * 外からの押し（衝撃波など。PBI-15b）。(dx, dz) の向きに speed で押す。層2 の ON/OFF に関係なく効く
   * （呼ぶ側の層が判定する）。層2 ON ならスクワッシュ・よろめき・フラッシュも出す。
   * maxDistance を渡すと総移動の上限を KNOCKBACK.maxDistance の代わりにそれにする（PBI-15e: 衝撃波だけ 1m 超え）。
   * flinch = 層2 OFF でもよろめき（ひるみ）だけは出す（PBI-69d: 敵同士の当たり）。
   */
  push(targetId: string, dx: number, dz: number, speed: number, maxDistance?: number, flinch = false): void {
    const s = this.states.get(targetId);
    if (!s) return;
    const len = Math.hypot(dx, dz);
    if (len > 0) { dx /= len; dz /= len; } else { dx = 1; dz = 0; }
    const k = bodyOf(s.enemy).knockback; // PBI-69a: 体格の重さ（初速と上限の両方）
    s.vx = dx * speed * k;
    s.vz = dz * speed * k;
    s.traveled = 0;
    s.kbScale = k;
    s.capDist = maxDistance === undefined ? undefined : maxDistance * k;
    const on = layers.isOn(LAYER);
    if (this.staggerOn && (on || flinch)) { s.staggerT = 0; s.sdx = dx; s.sdz = dz; }
    if (!on) return;
    if (this.squashOn) s.squashT = 0;
    if (this.flashOn) s.flash = HIT_FLASH.duration;
  }

  /** push(speed, maxDistance) で動く距離の見込み（m）: 1 step ごとに減衰する移動の合計を上限で頭打ちにしたもの（PBI-66。押しの大小を比べる用） */
  static pushReach(speed: number, maxDistance: number): number {
    return Math.min(maxDistance, (speed * LOOP.fixedDt) / (1 - Math.exp(-KNOCKBACK.damping * LOOP.fixedDt)));
  }

  /** 今の押しの残り（(dx, dz) の向きの分）が、これから speed・maxDistance で押すより遠くまで動くか（PBI-73f: 衝撃波が強い直撃を弱めないように見る） */
  outruns(targetId: string, dx: number, dz: number, speed: number, maxDistance: number): boolean {
    const s = this.states.get(targetId);
    const len = Math.hypot(dx, dz);
    if (!s || len === 0) return false;
    const k = bodyOf(s.enemy).knockback;
    const room = Math.max(0, (s.capDist ?? KNOCKBACK.maxDistance * s.kbScale) - s.traveled);
    return HitReaction.pushReach((s.vx * dx + s.vz * dz) / len, room) >= HitReaction.pushReach(speed * k, maxDistance * k);
  }

  /** 全員の押し・つぶれ・よろめき・光を捨てる（位置は keepPosition に従う） */
  clear(): void {
    this.reset();
  }

  /** 倒れた敵（PBI-82a）の押し・つぶれ・よろめきをやめ、形と傾きを戻す（光りは消えるまで続ける） */
  release(id: string): void {
    const s = this.states.get(id);
    if (!s) return;
    s.vx = 0; s.vz = 0; s.traveled = 0;
    s.squashT = -1; s.staggerT = -1;
    s.enemy.root.scale.copy(s.homeScale);
    s.enemy.root.rotation.copy(s.homeRot);
  }

  /** ノックバックだけを止める（PBI-30a2: 雷の硬直。つぶれ・よろめき・光りは続ける） */
  halt(id: string): void {
    const s = this.states.get(id);
    if (s) { s.vx = 0; s.vz = 0; }
  }

  toggleKnockback(): void {
    this.knockbackOn = !this.knockbackOn;
    if (!this.knockbackOn) this.reset(true, false);
  }

  toggleFlash(): void {
    this.flashOn = !this.flashOn;
    if (!this.flashOn) this.reset(false, true);
  }

  toggleSquash(): void {
    this.squashOn = !this.squashOn;
    if (!this.squashOn) this.reset(false, false, true, false);
  }

  toggleStagger(): void {
    this.staggerOn = !this.staggerOn;
    if (!this.staggerOn) this.reset(false, false, false, true);
  }

  /** スケール・回転が初期値から変わっている敵の数（デバッグ用） */
  get deformed(): number {
    let n = 0;
    this.states.forEach((s) => { if (!s.enemy.root.scale.equals(s.homeScale) || !s.enemy.root.rotation.equals(s.homeRot)) n++; });
    return n;
  }

  /** 光っている敵の数（デバッグ用） */
  get flashing(): number {
    let n = 0;
    this.states.forEach((s) => { if (s.flash > 0) n++; });
    return n;
  }

  /** ノックバックで動かされている最中か（敵 AI はこの間は動かさない） */
  isKnockedBack(id: string): boolean {
    const s = this.states.get(id);
    return !!s && (s.vx !== 0 || s.vz !== 0);
  }

  /** よろめき中か */
  isStaggered(id: string): boolean {
    const s = this.states.get(id);
    return !!s && s.staggerT >= 0;
  }

  /** 元位置から動いている敵の数（デバッグ用） */
  get displaced(): number {
    let n = 0;
    this.states.forEach((s) => { if (!s.enemy.root.position.equals(s.home)) n++; });
    return n;
  }

  /** 直近のノックバックで最も遠く押された距離 (m)（スモーク確認用） */
  get maxTraveled(): number {
    let m = 0;
    this.states.forEach((s) => { m = Math.max(m, s.traveled); });
    return m;
  }

  /** その敵の直近のノックバックで押された距離 (m)（スモーク確認用。PBI-40c） */
  traveledOf(id: string): number {
    return this.states.get(id)?.traveled ?? 0;
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない = ノックバックも止まる） */
  updateSim(dt: number): void {
    const decay = Math.exp(-KNOCKBACK.damping * dt);
    this.states.forEach((s) => {
      this.stepShape(s, dt);
      // 鞭の拘束・固定（PBI-17b2。層 swWeapon）中の敵はノックバックで動かさない
      if (this.pinned(s.enemy.id)) { s.vx = 0; s.vz = 0; }
      if (s.vx === 0 && s.vz === 0) return;
      // 1 回のノックバックの総移動量を KNOCKBACK.maxDistance（× 溜めの倍率）で頭打ちにする（衝撃波は capDist）
      const step = Math.hypot(s.vx, s.vz) * dt;
      const room = Math.max(0, (s.capDist ?? KNOCKBACK.maxDistance * s.kbScale) - s.traveled);
      const k = step > room ? room / step : 1;
      s.enemy.root.position.x += s.vx * dt * k;
      s.enemy.root.position.z += s.vz * dt * k;
      s.traveled += step * k;
      s.vx *= decay;
      s.vz *= decay;
      if (k < 1 || Math.hypot(s.vx, s.vz) < KNOCKBACK.minSpeed) { s.vx = 0; s.vz = 0; }
    });
  }

  /** 描画フレーム（実時間）。freeze 中はフラッシュを止める */
  updateFx(realDt: number, freeze = false): void {
    this.states.forEach((s) => {
      if (s.flash <= 0) return;
      if (!freeze) s.flash = Math.max(0, s.flash - realDt);
      const k = (s.flash / HIT_FLASH.duration) * HIT_FLASH.intensity;
      for (const m of s.mats) {
        if (s.flash > 0) { m.emissive.copy(this.flashColor); m.emissiveIntensity = k; } else { m.emissive.setHex(0); m.emissiveIntensity = 1; }
      }
    });
  }

  /** スクワッシュ&ストレッチとよろめき（シミュレーション時間。ヒットストップ中はつぶれた姿勢で止まる） */
  private stepShape(s: ReactState, dt: number): void {
    const r = s.enemy.root;
    if (s.squashT >= 0) {
      if (s.squashT >= SQUASH.duration) { s.squashT = -1; r.scale.copy(s.homeScale); } else {
        // 縦 sy、横 1/sqrt(sy) で体積 (sx*sy*sz) をおおむね一定に保つ
        const sy = 1 - SQUASH.amount * ring(s.squashT, SQUASH.frequency, SQUASH.decay);
        const sxz = 1 / Math.sqrt(sy);
        r.scale.set(s.homeScale.x * sxz, s.homeScale.y * sy, s.homeScale.z * sxz);
        s.squashT += dt;
      }
    }
    if (s.staggerT >= 0) {
      const k = bodyOf(s.enemy).stagger; // PBI-69a: 体格でひるみを伸び縮み（揺れの形は同じ）
      if (s.staggerT >= STAGGER.duration * k) { s.staggerT = -1; r.rotation.copy(s.homeRot); } else {
        // 攻撃者から離れる向きへ頭を傾け、減衰振動で揺れ戻す
        const ang = STAGGER.angle * ring(s.staggerT / k, STAGGER.frequency, STAGGER.decay);
        r.rotation.set(s.homeRot.x + s.sdz * ang, s.homeRot.y, s.homeRot.z - s.sdx * ang);
        s.staggerT += dt;
      }
    }
  }

  private reset(pos = true, flash = true, squash = pos && flash, stagger = pos && flash): void {
    this.states.forEach((s) => {
      if (squash) { s.squashT = -1; s.enemy.root.scale.copy(s.homeScale); }
      if (stagger) { s.staggerT = -1; s.enemy.root.rotation.copy(s.homeRot); }
      if (pos) {
        s.vx = 0; s.vz = 0; s.traveled = 0;
        if (!this.keepPosition()) s.enemy.root.position.copy(s.home);
      }
      if (flash) {
        s.flash = 0;
        for (const m of s.mats) { m.emissive.setHex(0); m.emissiveIntensity = 1; }
      }
    });
  }
}
