// 攻撃: 現在の武器のモーションで回転（突きなら前へ伸ばし）、判定形状の範囲内の敵に 1 振り 1 回だけヒット。
// 判定形状: 'arc' = 掃いた角度範囲かつ半径内、'line' = 向きに沿った細長いカプセル（突き。伸びに合わせて長くなる）。
// 連携（WeaponDef.chain）を持つ武器は、振りの途中/硬直中の攻撃入力を 1 回だけ先行入力として持ち、硬直明けに次の段を出す。
// motion.windup のある武器は入力から windup 秒の溜め（判定なし・後ろへ引く）の後に振る。
// motion.charge のある武器（ハンマー）は押している間だけ溜まり（上限 windup）、離すと振る。最小溜め未満で離したら最小溜めまで待つ。
// 強さ（power）= minPower〜1 をダメージに掛け、hit イベントに載せる。層 swWeapon が OFF なら自動 windup（強さ 1・hit に載せない）。
// 層 attackFacingLock（PBI-36）ON なら攻撃の向きは 1 段目の開始時に固定し、連携の段もその向き（移動入力では回らない）。
// 剣・大剣は層 swWeapon ON の時だけ chain を持つ（PBI-40a。weapons/combo.ts）。
// chain を持たない武器（剣・大剣・ハンマー）は従来どおり 1 段・硬直 0・振りの途中の入力は無視。
// chain.step の層が ON（槍の 'swWeapon'）なら: 先行入力は inputBuffer 秒で失効、硬直の残りが cancelWindow 以下で
// 先行入力があれば硬直を切り上げて次の段へ、backstep の段は振り終わりに後方へ退く。層 OFF なら 14a と同じ。
// 層 swWeapon（PBI-37）ON で WeaponDef.holdMoves を持つ武器（槍・ハンマー。PBI-37b で剣・大剣・二刀も）: 押した瞬間は技を決めず、threshold 秒未満で離せば tap、
// 押し続けて threshold に達したら hold の段を出す（連携の自動の次段はなし。振りの途中の入力は先行入力として次の押下になる）。
// hold が押し続け溜め（ハンマー）なら押していた時間を溜めに数える。step.power のある段（ハンマーの短押し）はその強さで hit に載せる。
// 敵タップで攻撃（PBI-39b。層 tapAttack）: tryStart(target) に敵を渡すと、その敵の方向へ体を向け直し、攻撃の向き固定（lockedFacing）の開始値にする。
// 振りの途中のタップは先行入力と一緒に狙いも持ち、次の段/押下の開始時に向き直る。狙った敵は targetEnemy で参照できる（39c の間合い詰め用）。
// 叩きつけ（PBI-38b。motion.kind 'slam'）: 向きは振り始めのまま、柄の仰角（swordPivot.rotation.z）を raise → land へ回す。
// 判定（hitShape 'circle'）は着弾の瞬間だけ、向きの forward 先を中心にした円。'impact' もその着弾点で出す。
// 間合い詰めの間に押し続けた時間も溜めに数える（S015 の端: 長押しの溜めが間合い詰めで消えない）。
// 間合い詰め（PBI-39c。層 lunge）: 狙った敵（targetEnemy）が段の間合い（arc = 半径、line = 長さ）の外で、武器の lunge.maxRange 以内なら、
// 溜め/振りの前に敵へ踏み込む（LUNGE.stopRatio まで、最大 lunge.distance、lunge.speed m/s）。終端でまだ届かなければ LUNGE.snap まで吸着し、敵へ向き直ってから振る。
// 移動と攻撃の結びつき（PBI-36b。層 momentumLink）: 段の開始で体の向き（player.bodyFacing）を攻撃の向きへ MOMENTUM.turnTime 秒で回し、振り終わりまで保つ。
// 段の開始時の移動速度の攻撃方向成分を、振り始めの前への踏み込み（stepCoef）と hit の momentum（ノックバック倍率）に上乗せする。層 OFF = 36 のみ。
// ソフトエイム（PBI-39。層 softAim）: 攻撃開始時（aim）に softAim.ts の重み付きスコアで狙う敵を選び（タップした敵 > 直前に当てた敵 > 当てやすさ）、
// 向きを SOFT_AIM.strength の割合だけその敵へ回す（タップした敵なら真っすぐ）。選んだ敵は targetEnemy（間合い詰めの対象）。層 OFF = 39b/39c のまま（補正 0）。
// 拘束（PBI-17b1。AttackStep.bind。鞭の長押し）: 判定に入った敵のうち一番近い 1 体だけに当て（1 振りで 1 体）、bind.duration 秒でプレイヤーの方へ
// bind.distance m 引き寄せる（bind.stop より近くへは引かない）。hit は bind 付き（ノックバックしない）。引き寄せは振りが終わっても最後まで進める。
// 魔法連射（PBI-18a。WeaponDef.rapidFire）: 振らずに MagicRapid（attachMagic で渡す）へ押下・押し続けを渡す。溜め・連射・硬直の間は isSwinging。
// 着弾は registerExternalHit と同じくヒット数・hit イベント（hitStreak・コンボ）に数える（ダメージ倍率 damageScale 込み）。
// motion.multiHit（二刀。PBI-16a）: 振りを count 拍に等分し、拍ごとに半径内の各敵へ 1 回ずつ当てる（フレームが拍を飛ばしても取りこぼさない）。
import { swingFamily, type BodyWind } from './bodyAction';
import { currentWeapon, stepsOf } from '../weapons';
import { cutsRecovery } from '../weapons/combo';
import type { WeaponDef } from '../weapons';
import type { AttackStep, HoldMoves } from '../weapons/types';
import { events } from '../engine/events';
import { layers } from '../engine/layers';
import { JUMP_SLAM, LUNGE, MOMENTUM, PLAYER, SOFT_AIM, WHIP_HOLD, WHIP_SWING } from '../tuning';
import { angleDiff, chooseAimTarget, type AimScore } from './softAim';
import type { ChainStepFeel } from '../weapons/types';
import type { Player } from './player';
import { bodyAngle, bodyReach, type Enemy } from './enemies';
import { meleeLevel } from './stage';
import { shapeTouches, type SweepArea } from './weaponHit';
import type { MagicRapid } from './magicRapid';
import type { BowShot } from './bowShot';
import type { Blast } from './blast';
import type { LaserSweep } from './laserSweep';
import type { LightningStrike } from './lightningStrike';

/** 振らずに撃つ武器（魔法連射 PBI-18a・弓 PBI-26a・レーザー PBI-27a・雷撃 PBI-30a1）の共通の形 */
interface Shooter {
  readonly busy: boolean;
  readonly isCharging: boolean;
  readonly activeBolts: number;
  /** 武器を向ける角度（省略 = プレイヤーの向き。レーザーはビームの向き） */
  readonly angle?: number;
  fired: number;
  press(): void;
  cancel(): void;
  update(dt: number, held: boolean): void;
  /** 地形にさえぎられずに届く敵か（ソフトエイム用。PBI-75b2a） */
  canReach(e: Enemy): boolean;
}

const TAU = Math.PI * 2;
/** 鞭の見た目（仮）を置く距離の割合 */
const WHIP_VISUAL_FRACTION = WHIP_SWING.visualFraction;
/** 鞭の遅れの上限（1 だと根元が掃けない） */
const WHIP_MAX_LAG = WHIP_SWING.maxLag;

export class Combat {
  swings = 0;
  hits = 0;
  /** 今（または直前）の段の番号（0 始まり） */
  stepIndex = 0;
  private swinging = false;
  /** 溜めの残り（秒）。> 0 の間は振らず判定もしない（ハンマー。windup のない武器は常に 0） */
  private windupLeft = 0;
  /** 押し続け溜めの最中か（motion.charge のある武器） */
  private charging = false;
  /** 溜めた秒数（上限 motion.windup） */
  private charged = 0;
  /** 今（または直前）の振りの強さ（0..1。溜めのない武器は 1） */
  power = 1;
  /** 今の振りが押し続け溜めの振りか（true の時だけ hit に power を載せる） */
  private chargedSwing = false;
  /** 溜めの割合（0..1。溜めていない時 0） */
  chargeRatio = 0;
  private elapsed = 0;
  private startAngle = 0;
  /** 攻撃開始（1 段目）時の向き。層 attackFacingLock ON なら連携の段もこれを使う */
  private lockedFacing = 0;
  private recoveryLeft = 0;
  private linkLeft = 0;
  /** 先行入力の残り時間（0 = なし。層 OFF 時は Infinity = 振り終わりまで保持） */
  private bufferLeft = 0;
  /** 退き: 経過・所要時間・距離・方向（ワールド x/z） */
  private backElapsed = 0;
  private backDuration = 0;
  private backDistance = 0;
  private backDirX = 0;
  private backDirZ = 0;
  private step: AttackStep | null = null;
  private hitThisSwing = new Set<string>();
  /** 多段の今の拍（0 始まり。multiHit のない振りでは 0 のまま） */
  beat = 0;
  /** 振り始めの武器（振りの途中で切り替わっても最後まで同じ武器で振る） */
  private weapon: WeaponDef = currentWeapon();
  /** 短押し/長押しの判定待ち（層 swWeapon）と、押している秒数 */
  private pressing = false;
  private pressT = 0;
  /** PBI-37b（HoldMoves.tapChain）: この押下が短押しなら出す連携の段と、直前に短押しで出した連携の段（-1 = なし） */
  private pressChainNext = 0;
  private tapChainLast = -1;
  /** 今（または直前）の攻撃で狙った敵（敵タップ。PBI-39b）。タップなしで始めた攻撃では null */
  targetEnemy: Enemy | null = null;
  /** 先行入力と一緒に持っている狙い（振りの途中の敵タップ） */
  private pendingTarget: Enemy | null = null;
  /** 間合い詰めの最中か・残りの踏み込み距離（m） */
  private lunging = false;
  private lungeLeft = 0;
  /** 間合い詰めの前後で押し続けた秒数（詰め終わって押し続け溜めに入る時に溜めへ数える。PBI-38b / S015 の端） */
  private heldCredit = 0;
  /** 間合い詰めを始めた回数・直前の踏み込み距離（吸着込み）・そのうち吸着した距離（smoke 用） */
  lunges = 0;
  /** 直前の着弾点（smoke 用。PBI-38b） */
  lastImpact: { x: number; y: number; z: number } | null = null;
  lastLungeDistance = 0;
  lastLungeSnap = 0;
  /** 今の狙いがソフトエイムで選んだ敵（タップした敵以外）か（PBI-48。間合い詰めに LUNGE.softAimScale を掛ける） */
  targetBySoftAim = false;
  /** 直前の振りで移動の勢いの踏み込みが実際に動かした距離（m。smoke 用。PBI-48） */
  lastSurgeMoved = 0;
  /** 直前の間合い詰めに掛けた倍率（1 = タップ/層 softAim OFF。smoke 用） */
  lastLungeScale = 1;
  /** 結びつき（PBI-36b）: 体の回頭中/保持中か・回頭の開始角・経過・揃うまでの tick 数 */
  private bodyActive = false;
  private turnFrom = 0;
  private turnElapsed = 0;
  private turnTickCount = 0;
  /** 直前の段で体の向きが攻撃の向きに揃うまでの tick 数（smoke 用。-1 = 未計測） */
  lastTurnTicks = -1;
  /** 段の開始時の移動速度の攻撃方向成分（m/s、0 以上。層 OFF なら 0） */
  momentumSpeed = 0;
  /** 移動の勢いの踏み込み: 経過・所要時間・距離・方向（ワールド x/z） */
  private surgeElapsed = 0;
  private surgeDuration = 0;
  private surgeDistance = 0;
  private surgeDirX = 0;
  private surgeDirZ = 0;
  /** この tick に踏み込みで進んだ距離 (m)（突進の進路の判定。PBI-83） */
  private surgeStep = 0;
  /** 直前の振りで上乗せした踏み込み距離（m。smoke 用） */
  lastMomentumStep = 0;
  /** 拘束（PBI-17b1）: 引き寄せ中の敵・残りの距離(m)・速さ(m/s)・止める距離(m) */
  private pullEnemy: Enemy | null = null;
  private pullLeft = 0;
  private pullSpeed = 0;
  private pullStop = 0;
  /** 拘束した回数と直前の拘束（smoke 用）: 敵・当てた時と今のプレイヤーからの距離(m)・引き寄せた距離(m) */
  binds = 0;
  lastBind: { id: string; before: number; after: number; pulled: number } | null = null;
  /** 拘束・固定（PBI-17b2。層 swWeapon）: 引き寄せ後に固定している敵・残り時間(秒)・経過(秒)・拘束した武器。
   *  位置は書き戻さない（敵 AI の isBusy とノックバックの pinned が isPinned を見て動かさない。smoke の配置し直しと競合しない） */
  private holdEnemy: Enemy | null = null;
  private holdLeft = 0;
  private holdAge = 0;
  private holdWeapon: WeaponDef | null = null;
  /** 固定を始めた回数・解放した回数・直前の固定（smoke 用。seconds = 固定していたゲーム時間） */
  holds = 0;
  releases = 0;
  lastHold: { id: string; seconds: number } | null = null;

  /** ゲーム時間（秒。直前に当てた敵の猶予用）・直前に当てた敵とその時刻 */
  private clock = 0;
  private lastHitEnemy: Enemy | null = null;
  private lastHitAt = -Infinity;
  /** 直前のソフトエイム（smoke 用）: 補正前後の向き（度）・選んだ敵・候補のスコア。層 OFF/狙いなしなら aimed = false */
  lastSoftAim: { aimed: boolean; beforeDeg: number; afterDeg: number; target: string | null; scores: AimScore[] } = { aimed: false, beforeDeg: 0, afterDeg: 0, target: null, scores: [] };

  /** パリィの反撃（PBI-43。層 swDefense）: 当てた敵ごとのダメージ倍率と、判定の形に関係なく当てるか。既定 = 倍率 1・形どおり */
  damageScale: (enemyId: string) => number = () => 1;
  forceHit: (enemyId: string) => boolean = () => false;
  /** 敵の受け流し（PBI-80b。層 enemyDefend）: 当たる瞬間に聞き、true ならこの振り（key = meleeSwing.key）は当たらない。既定 = 弾かれない */
  deflected: (enemy: Enemy, key: string) => boolean = () => false;
  /** 溜めて返す（PBI-45。層 swDefense）: 判定範囲の倍率（今の振りに掛ける）と、振り始めに向き直る敵。既定 = 1・なし */
  rangeScale: () => number = () => 1;
  /** 連続ヒットの締め技（PBI-40c。層 swWeapon）: 振り始めに段の掃く角度（度）・長さの倍率を置き換えるか。既定 = null（置き換えない） */
  swingMotion: (weaponId: string, step: AttackStep) => { arcDeg: number; durationMul: number } | null = () => null;
  /** 今（または直前）の振りが専用モーションに置き換わったか（smoke 用。PBI-40c） */
  motionOverridden = false;
  swingAim: () => Enemy | null = () => null;
  /** 魔法連射（PBI-18a）。attachMagic で渡す。なければ魔法の押下は無視 */
  magic: MagicRapid | null = null;
  /** 弓（PBI-26a）。attachBow で渡す。なければ弓の押下は無視 */
  bow: BowShot | null = null;
  /** レーザー（PBI-27a）。attachLaser で渡す。なければレーザーの押下は無視 */
  laser: LaserSweep | null = null;
  /** 雷撃（PBI-30a1）。attachLightning で渡す。なければ雷撃の押下は無視 */
  lightning: LightningStrike | null = null;
  /** 爆発（PBI-28a1。層 swWeapon）。attachBlast で渡す。なければ弾は直撃だけ */
  blast: Blast | null = null;

  constructor(private player: Player, private enemies: Enemy[]) {}

  /** 魔法連射（PBI-18a）をつなぐ: 着弾をヒット数・hit イベントに、溜めを武器の玉の見た目に */
  attachMagic(m: MagicRapid): void {
    this.magic = m;
    m.onBoltHit = (e, x, z) => this.projectileHit(e, m.damage, x, z);
    m.onCharge = (r) => this.setChargeRatio(r);
  }

  /** 弓（PBI-26a）をつなぐ: 着弾をヒット数・hit イベントに（ダメージは溜めで決まった 1 本の値）、溜めを武器の見た目に */
  attachBow(b: BowShot): void {
    this.bow = b;
    b.onArrowHit = (e, damage, x, z) => this.projectileHit(e, damage, x, z);
    b.onCharge = (r) => this.setChargeRatio(r);
  }

  /** 爆発（PBI-28a1）をつなぐ: 爆風が届いた敵ごとにヒット数・hit イベントに。遅れて届いた分（PBI-28a2）は「直前に当てた敵」を奪わない（28a1 と同じく着弾点に最も近い敵のまま） */
  attachBlast(b: Blast): void {
    this.blast = b;
    b.onBlastHit = (e, damage, _distance, delayed) => {
      const [last, at] = [this.lastHitEnemy, this.lastHitAt];
      this.registerExternalHit(e, damage * this.damageScale(e.id));
      if (delayed) [this.lastHitEnemy, this.lastHitAt] = [last, at];
    };
  }

  /** 雷撃の連鎖（PBI-30b）の当たり: ヒット数・hit イベントに。遅れて届く爆風と同じく「直前に当てた敵」は奪わない（次の狙いは雷を落とした敵のまま） */
  chainHit(e: Enemy, damage: number): void {
    const [last, at] = [this.lastHitEnemy, this.lastHitAt];
    this.registerExternalHit(e, damage * this.damageScale(e.id));
    [this.lastHitEnemy, this.lastHitAt] = [last, at];
  }

  /** 魔法・弓の弾の着弾: 層 swWeapon ON なら着弾点で炸裂（直撃した敵も爆風で数える）、OFF なら直撃の 1 体だけ */
  private projectileHit(e: Enemy, damage: number, x: number, z: number): void {
    this.startAngle = this.player.facing;
    const p = this.player.position;
    if (this.blast?.active) this.blast.explode(x, z, damage, e, x - p.x, z - p.z);
    else this.registerExternalHit(e, damage * this.damageScale(e.id));
  }

  /** レーザー（PBI-27a）をつなぐ: 当たりをヒット数・hit イベントに（押す向きはビームの向き） */
  attachLaser(l: LaserSweep): void {
    this.laser = l;
    l.onBeamHit = (e) => {
      this.startAngle = l.angle;
      this.registerExternalHit(e, l.damage * this.damageScale(e.id));
    };
  }

  /** 雷撃（PBI-30a1）をつなぐ: 当たりをヒット数・hit イベントに（前寄せの向きは落ちた所の方向）、溜めを武器の見た目に */
  attachLightning(l: LightningStrike): void {
    this.lightning = l;
    l.aimed = () => this.targetEnemy;
    l.onStrikeHit = (e, damage, x, z) => {
      const p = this.player.position;
      const held = this.startAngle;
      this.startAngle = Math.atan2(p.z - z, x - p.x);
      this.registerExternalHit(e, damage * this.damageScale(e.id));
      this.startAngle = held; // 次の振りが始まっていても、その向きを変えない
    };
    l.onCharge = (r) => this.setChargeRatio(r);
  }

  /** 魔法連射（溜め・連射・硬直）・弓（引き絞り・硬直）・レーザー（照射・硬直）・雷撃（溜め・硬直）の最中か */
  private get magicBusy(): boolean {
    return !!this.magic?.busy || !!this.bow?.busy || !!this.laser?.busy || !!this.lightning?.busy;
  }

  /** 今の段の倍率なしのダメージ（smoke 用。パリィ反撃の倍率の確認。PBI-43） */
  get baseDamage(): number {
    return this.step ? Math.max(1, Math.round(this.step.damage * this.power)) : 0;
  }

  /** 押し続け溜めの最中か（PBI-45） */
  get isCharging(): boolean {
    return this.charging && !!this.step;
  }

  /** 振り始め〜着弾（振り終わり）の間か。溜め・硬直は含まない（PBI-81） */
  get isStriking(): boolean {
    return this.swinging;
  }

  /** 溜め（後ろへ引く動作）の系統と進み。溜めていなければ null（体の見た目用。PBI-74d1） */
  get windupPose(): BodyWind | null {
    const m = this.step?.motion;
    if (!m?.windup || !(this.isCharging || this.windupLeft > 0)) return null;
    return { family: swingFamily(m), ratio: this.isCharging ? Math.min(1, this.charged / m.windup) : 1 - this.windupLeft / m.windup };
  }

  /** 溜めを割合 r（溜め上限に対して）だけ足す。溜め中だけ（PBI-45） */
  addChargeRatio(r: number): void {
    if (!this.isCharging) return;
    const cap = this.step!.motion.windup ?? 0;
    this.charged = Math.min(cap, this.charged + Math.max(0, r) * cap);
    this.setChargeRatio(this.charged / Math.max(cap, Number.EPSILON));
  }

  /** 今（または直前）の段の判定の間合い（範囲の倍率込み。smoke 用。PBI-45） */
  get reach(): number {
    return this.step ? this.reachOf(this.step) * this.rangeScale() : 0;
  }

  /** 今（または直前）の段の攻撃の向き（数学平面のラジアン。startOffset を除いた振り始めの向き） */
  get attackFacing(): number {
    return this.startAngle - (this.step?.motion.startOffset ?? 0);
  }

  /** 拘束（PBI-17b1）で引き寄せ中の敵（なければ null）。鞭の絡む線（PBI-17b3）の対象 */
  get bindTarget(): Enemy | null {
    return this.pullEnemy;
  }

  /** 拘束・固定（PBI-17b2）で引き寄せ後に固定している敵（なければ null） */
  get heldTarget(): Enemy | null {
    return this.holdEnemy;
  }

  /** 固定の残り時間（秒）と経過（秒）。固定していなければ null（絡む線の脈・smoke 用） */
  get holdState(): { left: number; age: number } | null {
    return this.holdEnemy ? { left: this.holdLeft, age: this.holdAge } : null;
  }

  /** その敵がその場に固定されているか（層 swWeapon ON の時だけ。引き寄せ中も含む）。敵 AI・ノックバックが動かさない */
  isPinned(id: string): boolean {
    return layers.isOn('swWeapon') && (this.pullEnemy?.id === id || this.holdEnemy?.id === id);
  }

  /** 突き（line）の振りの途中なら、判定の今の長さ（伸び込み）と幅。それ以外は null（軌跡用。14c） */
  get thrustReach(): { reach: number; width: number } | null {
    const shape = this.step?.hitShape;
    if (!this.swinging || !this.step || shape?.kind !== 'line') return null;
    const progress = this.elapsed / this.step.motion.duration;
    return { reach: shape.length * Math.min(1, progress / Math.max(shape.extendRatio, Number.EPSILON)), width: shape.width };
  }

  /**
   * 縦の叩きつけ（slam）の溜め〜振り下ろしの途中なら、着弾点（ワールド x/z。判定の円の中心）・円の半径・振り下ろした割合（溜め中 0）・振り下ろし中か。
   * それ以外 null（PBI-53 の見た目用。判定には使わない）
   */
  get slamPreview(): { x: number; z: number; radius: number; progress: number; swinging: boolean } | null {
    const shape = this.step?.hitShape;
    if (!this.slam || shape?.kind !== 'circle' || !(this.charging || this.windupLeft > 0 || this.swinging)) return null;
    const p = this.player.position;
    const progress = this.swinging ? Math.min(1, this.elapsed / this.step!.motion.duration) : 0;
    return {
      x: p.x + Math.cos(this.startAngle) * shape.forward,
      z: p.z - Math.sin(this.startAngle) * shape.forward,
      radius: shape.radius * this.rangeScale(),
      progress,
      swinging: this.swinging,
    };
  }

  /** 今（または直前）の段の判定形状（'line' | 'arc'。まだ振っていなければ ''） */
  /** 今の段の掃く角度（ラジアン。負 = 逆向き。PBI-40a の smoke 用） */
  get stepArc(): number {
    return this.step?.motion.arc ?? 0;
  }

  get hitShapeKind(): string {
    return this.step?.hitShape.kind ?? '';
  }

  /** 今振っている（最後に振り始めた）武器の id（PBI-53c の見た目用） */
  get weaponId(): string {
    return this.weapon.id;
  }

  /** 振りの途中か硬直中（武器の見た目の差し替えを待つ） */
  /** 刃が振りの最中か（溜め・予備動作・硬直を除く。射撃武器は撃っている/構えている間）。草の揺れ（PBI-08a1）が読む */
  get sweeping(): boolean {
    return this.swinging || this.magicBusy;
  }

  /** 近接の予備動作（溜め切った後）か振りの途中なら、振りの番号・当たる円・向き・判定が出るまで（敵の守りが読む。PBI-80a）。溜めの間・射撃武器は null */
  get meleeSwing(): { key: string; from: { x: number; z: number }; area: { x: number; z: number; reach: number }; startsIn: number; facing: number } | null {
    if (!this.step || this.magicBusy || !(this.swinging || this.windupLeft > 0)) return null;
    const { x, z } = this.player.position;
    const slam = this.slamPreview;
    const falling = slam ? this.step.motion.duration - (this.swinging ? this.elapsed : 0) : 0;
    return { key: this.swingKey(this.swings + (this.swinging ? 0 : 1)), from: { x, z }, area: slam ? { x: slam.x, z: slam.z, reach: slam.radius } : { x, z, reach: this.reach },
      startsIn: this.windupLeft + falling, facing: this.attackFacing };
  }

  get isSwinging(): boolean {
    return this.pressing || this.lunging || this.charging || this.windupLeft > 0 || this.swinging || this.recoveryLeft > 0 || this.magicBusy;
  }

  /** 攻撃入力。振りの途中/硬直中は、連携のある武器なら先行入力として持つ（ない武器は無視） */
  tryStart(target: Enemy | null = null): void {
    if (this.isSwinging) {
      if (this.weapon.chain && stepsOf(this.weapon).length > 1) {
        this.bufferLeft = this.feel()?.inputBuffer ?? Infinity;
        this.pendingTarget = target;
      }
      return;
    }
    this.aim(target);
    const w = currentWeapon();
    const shooter = this.shooterOf(w);
    if (shooter) {
      this.weapon = w;
      this.step = null;
      this.linkLeft = 0;
      this.player.setWeaponModel(w.model);
      this.startAngle = this.lockedFacing = this.player.facing;
      this.player.swordPivot.visible = true;
      this.player.swordPivot.rotation.y = this.startAngle;
      const before = shooter.fired;
      shooter.press();
      if (shooter.fired > before) this.swings++;
      return;
    }
    const hm = this.holdOf(w);
    if (hm) {
      const next = hm.tapChain && w === this.weapon && this.linkLeft > 0 && this.tapChainLast >= 0 ? this.tapChainLast + 1 : 0;
      this.weapon = w;
      this.beginPress(next);
      return;
    }
    const chained = this.linkLeft > 0 && w === this.weapon && !!w.chain;
    this.weapon = w;
    this.startStep(chained ? this.stepIndex + 1 : 0);
  }

  /** 攻撃を途中で打ち切る（PBI-41b。防御へのキャンセル）。溜め・間合い詰め・振り・硬直・先行入力・連携の猶予・踏み込みをすべて止める */
  cancel(): void {
    this.magic?.cancel();
    this.bow?.cancel();
    this.laser?.cancel();
    this.lightning?.cancel();
    this.pressing = false;
    this.lunging = false;
    this.charging = false;
    this.windupLeft = 0;
    this.swinging = false;
    this.recoveryLeft = 0;
    this.bufferLeft = 0;
    this.linkLeft = 0;
    this.pendingTarget = null;
    this.tapChainLast = -1;
    this.backElapsed = this.backDuration;
    this.surgeElapsed = this.surgeDuration;
    this.endBodyTurn();
    this.player.swordPivot.visible = false;
    this.player.setThrust(0);
    if (this.chargeRatio > 0) this.setChargeRatio(0);
  }

  /**
   * 狙った敵の方向へ体と攻撃の向きを合わせる（敵タップ。PBI-39b）。target null なら狙いなし（向きはそのまま）。
   * player.facing と lockedFacing の両方を書くので、段の開始で facing を読み直しても固定のままでも敵の方向になる。
   */
  private aim(target: Enemy | null): void {
    this.pendingTarget = null;
    const soft = this.softAim(target);
    this.targetEnemy = soft ? soft.target : target;
    this.targetBySoftAim = !!soft && !!soft.target && !soft.tapped;
    if (this.targetEnemy) this.faceTo(this.targetEnemy, soft && !soft.tapped ? SOFT_AIM.strength : 1);
    if (soft) {
      this.lastSoftAim.afterDeg = this.player.facing / (Math.PI / 180);
      this.lastSoftAim.target = this.targetEnemy?.id ?? null;
    }
  }

  /** 振らずに撃つ武器の本体（近接は null） */
  private shooterOf(w: WeaponDef): Shooter | null {
    return w.rapidFire ? this.magic : w.bowShot ? this.bow : w.laserBeam ? this.laser : w.lightningStrike ? this.lightning : null;
  }

  /** 層 softAim ON（武器の layerOn 込み）なら狙う敵を重み付きスコアで選ぶ。OFF なら null（39b の狙いのまま） */
  private softAim(tapped: Enemy | null): { target: Enemy | null; tapped: boolean } | null {
    if (!layers.isOn('softAim')) {
      this.lastSoftAim = { aimed: false, beforeDeg: 0, afterDeg: 0, target: null, scores: [] };
      return null;
    }
    const w = currentWeapon();
    const shooter = this.shooterOf(w);
    const h = this.holdOf(w);
    const step = h ? h.tap : stepsOf(w)[0];
    const recent = this.lastHitEnemy && this.clock - this.lastHitAt <= SOFT_AIM.recentGrace ? this.lastHitEnemy : null;
    const p = this.player.position;
    const facing = this.player.facing;
    const c = chooseAimTarget({ x: p.x, z: p.z, facing, enemies: this.enemies, tapped, recent, step, canReach: shooter && ((e) => shooter.canReach(e)) });
    const deg = facing / (Math.PI / 180);
    this.lastSoftAim = { aimed: !!c.target, beforeDeg: deg, afterDeg: deg, target: null, scores: c.scores };
    return c;
  }

  /** 敵の方向へ player.facing と lockedFacing を向ける（strength = 今の向きから敵の方向までの補正の割合。1 = 真っすぐ） */
  private faceTo(target: Enemy, strength = 1): void {
    const p = this.player.position;
    const dx = target.root.position.x - p.x;
    const dz = target.root.position.z - p.z;
    if (Math.hypot(dx, dz) < Number.EPSILON) return;
    // 数学平面の向き: ワールド x = cos, 画面上（-z）= sin
    const to = Math.atan2(-dz, dx);
    const a = strength >= 1 ? to : this.player.facing + angleDiff(this.player.facing, to) * Math.max(0, strength);
    this.player.facing = a;
    this.lockedFacing = a;
  }

  /** 層 swWeapon ON でその武器が短押し/長押しの技を持つなら、その定義 */
  private holdOf(w: WeaponDef): HoldMoves | null {
    return layers.isOn('swWeapon') ? (w.holdMoves ?? null) : null;
  }

  /** 先行入力の段: 狙いを持っていればその敵へ向き直る（なければ前の攻撃の狙いを引き継ぐ） */
  private aimBuffered(): void {
    if (this.pendingTarget) this.aim(this.pendingTarget);
  }

  /** 押下の開始: 離すか threshold に達するまで技を決めない。向きは押した時に固定（層 attackFacingLock） */
  private beginPress(chainNext = 0): void {
    this.pressing = true;
    this.pressT = 0;
    this.pressChainNext = chainNext;
    this.bufferLeft = 0;
    this.linkLeft = 0;
    this.player.setWeaponModel(this.weapon.model);
    this.lockedFacing = this.player.facing;
  }

  /** 押下の判定を進める。離したら短押し技、threshold まで押し続けたら長押し技 */
  private updatePress(dt: number, held: boolean): void {
    this.pressT += dt;
    const h = this.holdOf(this.weapon) ?? this.weapon.holdMoves;
    if (!h) return;
    const long = held && this.pressT >= h.threshold;
    if (held && !long) return;
    this.pressing = false;
    // PBI-37b: tapChain の短押しは連携の段を連打で進める（二刀の剣舞。連携がなければ tap）
    const chain = !long && h.tapChain && this.weapon.chain ? stepsOf(this.weapon) : null;
    if (chain && chain.length > 0) {
      const i = this.pressChainNext % chain.length;
      this.runStep(chain[i], i, !layers.isOn('attackFacingLock'));
      this.tapChainLast = i;
    } else {
      this.runStep(long ? h.hold : h.tap, long ? 1 : 0, !layers.isOn('attackFacingLock'));
      this.tapChainLast = -1;
    }
    // 長押しが押し続け溜めなら、押していた時間を溜めに数える（S013 の押した瞬間からの溜めと同じ強さになる）
    if (long && this.charging) this.charged = Math.min(this.pressT, this.step!.motion.windup ?? 0);
    // 間合い詰めに入ったなら、押していた時間は詰め終わりの溜めに数える
    if (long && this.lunging) this.heldCredit = this.pressT;
  }

  private startStep(index: number): void {
    const steps = stepsOf(this.weapon);
    const i = index % steps.length;
    // 層 attackFacingLock ON: 向きは 1 段目の開始時に固定し、連携の段も同じ向き。OFF: 段ごとに読み直す（S013）
    this.runStep(steps[i], i, i === 0 || !layers.isOn('attackFacingLock'));
  }

  /** 段を始める。readFacing = 今の player.facing を攻撃の向きにするか（false = lockedFacing のまま） */
  private runStep(step: AttackStep, index: number, readFacing: boolean): void {
    this.stepIndex = index;
    this.step = step;
    this.bufferLeft = 0;
    this.linkLeft = 0;
    // 振りの途中で切り替えた場合はここで見た目が追いつく
    this.player.setWeaponModel(this.weapon.model);
    this.player.setThrust(0);
    this.elapsed = 0;
    if (readFacing) this.lockedFacing = this.player.facing;
    this.startAngle = this.lockedFacing + (this.step.motion.startOffset ?? 0);
    this.hitThisSwing.clear();
    this.player.swordPivot.visible = true;
    this.player.swordPivot.rotation.y = this.startAngle;
    this.player.swordPivot.rotation.z = this.restPitch();
    this.heldCredit = 0;
    this.power = this.step.power ?? 1;
    this.chargedSwing = this.step.power !== undefined;
    this.charged = 0;
    this.setChargeRatio(0);
    this.startBodyTurn();
    if (this.startLunge()) return;
    this.beginPhase();
  }

  /** 結びつき（層 momentumLink）: 体の回頭を始め、移動速度の攻撃方向成分を記録する。OFF なら何もしない */
  private startBodyTurn(): void {
    this.momentumSpeed = 0;
    if (!layers.isOn('momentumLink')) {
      this.bodyActive = false;
      this.player.bodyHeld = false;
      return;
    }
    const f = this.lockedFacing;
    // 数学平面（x, y = 画面上 = -z）での移動速度の攻撃方向成分
    this.momentumSpeed = Math.max(0, this.player.vx * Math.cos(f) - this.player.vz * Math.sin(f));
    this.bodyActive = true;
    this.player.bodyHeld = true;
    this.turnFrom = this.player.bodyFacing;
    this.turnElapsed = 0;
    this.turnTickCount = 0;
    this.lastTurnTicks = Math.abs(angleDiff(this.turnFrom, f)) <= MOMENTUM.alignEpsilon ? 0 : -1;
  }

  /** 体を攻撃の向き（lockedFacing。間合い詰めの向き直りにも追従）へ回す */
  private updateBodyTurn(dt: number): void {
    if (!this.bodyActive) return;
    if (!layers.isOn('momentumLink')) {
      this.endBodyTurn();
      return;
    }
    this.turnElapsed += dt;
    this.turnTickCount++;
    const t = MOMENTUM.turnTime > 0 ? Math.min(1, this.turnElapsed / MOMENTUM.turnTime) : 1;
    const to = this.lockedFacing;
    const a = this.turnFrom + angleDiff(this.turnFrom, to) * t;
    this.player.setBodyFacing(a);
    if (this.lastTurnTicks < 0 && Math.abs(angleDiff(a, to)) <= MOMENTUM.alignEpsilon) this.lastTurnTicks = this.turnTickCount;
  }

  /** 振り終わり: 体の向きを移動の向きへ返す（次の player.update から） */
  private endBodyTurn(): void {
    this.bodyActive = false;
    this.player.bodyHeld = false;
  }

  /** 移動の勢いで踏み込む距離 */
  private get momentumDistance(): number {
    return layers.isOn('momentumLink') && this.momentumSpeed > 0 ? this.momentumSpeed * MOMENTUM.stepCoef : 0;
  }

  /** 移動の勢いの踏み込みを始める（振り始め。層 momentumLink ON で前へ動いていた時だけ）。段に dash（PBI-37b 突進斬り）があればその距離を足す */
  private startSurge(): void {
    this.lastMomentumStep = 0;
    this.lastSurgeMoved = 0;
    const dash = this.step?.dash;
    const momentum = this.momentumDistance;
    if (!dash && momentum <= 0) return;
    const a = this.attackFacing;
    this.surgeDirX = Math.cos(a);
    this.surgeDirZ = -Math.sin(a);
    this.surgeDistance = momentum + (dash?.distance ?? 0);
    this.surgeDuration = Math.max(dash ? Math.max(dash.duration, momentum > 0 ? MOMENTUM.stepTime : 0) : MOMENTUM.stepTime, Number.EPSILON);
    this.surgeElapsed = 0;
    this.lastMomentumStep = momentum;
  }

  /** 移動の勢いの踏み込みを進める（イーズアウト） */
  private updateSurge(dt: number): void {
    this.surgeStep = 0;
    if (this.surgeElapsed >= this.surgeDuration) return;
    const ease = (t: number) => 1 - (1 - t) * (1 - t);
    const t0 = this.surgeElapsed / this.surgeDuration;
    this.surgeElapsed = Math.min(this.surgeElapsed + dt, this.surgeDuration);
    const d = (ease(this.surgeElapsed / this.surgeDuration) - ease(t0)) * this.surgeDistance;
    this.player.position.x += this.surgeDirX * d;
    this.player.position.z += this.surgeDirZ * d;
    this.lastSurgeMoved += d;
    this.surgeStep = d;
  }

  /**
   * 突進斬り（長押しの段の dash）が進む向きと残りの距離（PBI-83 直し。俯瞰のカメラが着く点へ先に向かう）。
   * 長押しのしきい値の leadSec 秒前から、突進し終わるまで。突進と関係ない時は null。started = 長押しが決まり、もう止まらない（PBI-83b）
   */
  dashAhead(leadSec: number): { dx: number; dz: number; distance: number; started: boolean } | null {
    const go = (a: number, distance: number) => ({ dx: Math.cos(a), dz: -Math.sin(a), distance, started: !this.pressing });
    if (this.pressing) {
      const h = this.holdOf(this.weapon);
      if (!h?.hold.dash || this.pressT < h.threshold - leadSec) return null;
      return go(layers.isOn('attackFacingLock') ? this.lockedFacing : this.player.facing, h.hold.dash.distance);
    }
    const dash = this.step?.dash;
    if (!dash) return null;
    if (this.lunging) return go(this.lockedFacing, this.lungeLeft + this.momentumDistance + dash.distance); // 間合い詰めの後に続けて、勢いの踏み込みと突進
    if (this.surgeElapsed >= this.surgeDuration) return null;
    return go(this.attackFacing, this.surgeDistance - this.lastSurgeMoved);
  }

  /** 今の段が突進斬り（step.dash）か。カメラが遅れている間は当たりの寄りを弱める（PBI-83b） */
  get dashStep(): boolean {
    return this.step?.dash !== undefined;
  }

  /** 突進（step.dash）で進んだ tick に、(ux, uy) の敵が進路にいるか（PBI-83）。後ろは、この tick に追い越した分まで見る */
  private inDashPath(ux: number, uy: number, body: number): boolean {
    const dash = this.step?.dash;
    if (!dash || this.surgeStep <= 0) return false;
    const along = ux * this.surgeDirX - uy * this.surgeDirZ;
    const lat = ux * this.surgeDirZ + uy * this.surgeDirX;
    return along + body >= -this.surgeStep && along - body <= dash.front && Math.abs(lat) - body <= dash.halfWidth;
  }

  /** 段の溜め/振りを始める（間合い詰めがあれば詰め終わってから） */
  private beginPhase(): void {
    if (!this.step) return;
    this.windupLeft = this.step.motion.windup ?? 0;
    const charge = this.step.motion.charge;
    if (charge && layers.isOn('swWeapon') && this.windupLeft > 0) {
      // 押し続け溜め: 離すまで（かつ最小溜めまで）振らない。間合い詰めの間に押し続けた時間は溜めに数える
      this.charging = true;
      this.charged = Math.min(this.heldCredit, this.windupLeft);
      this.heldCredit = 0;
      this.windupLeft = 0;
      this.swinging = false;
      return;
    }
    this.heldCredit = 0;
    if (this.windupLeft > 0) {
      // 溜め: 振り（swing イベント・判定）は溜めが明けてから
      this.swinging = false;
      return;
    }
    this.beginSwing();
  }

  /** 段の間合い（arc = 半径、line = 長さ。プレイヤー中心から） */
  private reachOf(step: AttackStep): number {
    const s = step.hitShape;
    return s.kind === 'arc' || s.kind === 'whip' ? s.radius : s.kind === 'circle' ? s.forward + s.radius : s.length;
  }

  /** 倒れた敵（PBI-82a）を、狙い・直前に当てた敵・引き寄せ・固定から外す */
  forget(e: Enemy): void {
    if (this.targetEnemy === e) this.targetEnemy = null;
    if (this.pendingTarget === e) this.pendingTarget = null;
    if (this.lastHitEnemy === e) this.lastHitEnemy = null;
    if (this.pullEnemy === e) this.pullEnemy = null;
    if (this.holdEnemy === e) this.release();
  }

  /** 今の段が縦の叩きつけ（motion.kind 'slam'）か */
  private get slam(): boolean {
    return this.step?.motion.kind === 'slam';
  }

  /** 今の段が叩きつけ・縦斬りか（体の姿勢用。PBI-74b） */
  get slamStep(): boolean {
    return this.slam;
  }

  /** 溜め/振り始めの柄の仰角（slam = raise、それ以外 = 0 = 水平） */
  private restPitch(): number {
    return this.slam ? (this.step!.motion.raise ?? 0) : 0;
  }

  /** 溜め/予備動作の見た目: 割合 ratio だけ後ろへ引く（横振り = 向きを戻す、slam = 頭上からさらに後ろへ） */
  private pullBack(ratio: number): void {
    const back = ratio * (this.step?.motion.windupBack ?? 0);
    const pivot = this.player.swordPivot;
    if (this.slam) {
      pivot.rotation.y = this.startAngle;
      pivot.rotation.z = this.restPitch() + back;
    } else pivot.rotation.y = this.startAngle - back;
  }

  /** 狙った敵との水平距離（体格の補正込み。PBI-69a） */
  private distTo(e: Enemy): number {
    const p = this.player.position;
    return Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z) - bodyReach(e);
  }

  /** 層 lunge ON で狙った敵が間合いの外（かつ上限以内）なら間合い詰めを始める。始めたら true */
  private startLunge(): boolean {
    this.lunging = false;
    this.lastLungeDistance = 0;
    this.lastLungeSnap = 0;
    this.lastLungeScale = 1;
    const w = this.weapon.lunge;
    const e = this.targetEnemy;
    if (!layers.isOn('lunge') || !w || w.distance <= 0 || !e || !this.step) return false;
    const reach = this.reachOf(this.step);
    const d = this.distTo(e);
    if (d <= reach || d > w.maxRange) return false;
    // ソフトエイムで選んだ敵（タップ以外）は LUNGE.softAimScale 倍だけ詰める（0 = 詰めない。PBI-48）
    const scale = this.targetBySoftAim ? Math.max(0, LUNGE.softAimScale) : 1;
    this.lastLungeScale = scale;
    if (scale <= 0) return false;
    this.lungeLeft = Math.min(d - reach * LUNGE.stopRatio, w.distance) * scale;
    this.lunges++;
    this.lunging = true;
    this.swinging = false;
    this.charging = false;
    this.windupLeft = 0;
    return true;
  }

  /** 敵へ向かって踏み込む。距離を使い切るか止まる位置に着いたら、届かない分を吸着して向き直り、溜め/振りへ */
  private updateLunge(dt: number, held: boolean): void {
    if (held) this.heldCredit += dt;
    const e = this.targetEnemy;
    const w = this.weapon.lunge;
    if (!e || !w || !this.step) {
      this.lunging = false;
      this.beginPhase();
      return;
    }
    const stop = this.reachOf(this.step) * LUNGE.stopRatio;
    const moved = this.moveToward(e, Math.min(this.lungeLeft, w.speed * dt), stop);
    this.lungeLeft -= moved;
    this.lastLungeDistance += moved;
    if (this.lungeLeft > Number.EPSILON && this.distTo(e) > stop + Number.EPSILON) return;
    // 嘘: 終端でまだ止まる位置の外なら snap まで吸い付く（空振りさせない）
    const snapped = this.moveToward(e, LUNGE.snap * this.lastLungeScale, stop);
    this.lastLungeSnap = snapped;
    this.lastLungeDistance += snapped;
    this.lunging = false;
    this.lungeLeft = 0;
    this.faceTo(e);
    this.startAngle = this.lockedFacing + (this.step.motion.startOffset ?? 0);
    this.player.swordPivot.rotation.y = this.startAngle;
    this.beginPhase();
  }

  /** 敵へ向かって最大 max だけ進む（敵との距離が stop を割らない範囲）。進んだ距離を返す */
  private moveToward(e: Enemy, max: number, stop: number): number {
    const p = this.player.position;
    const dx = e.root.position.x - p.x;
    const dz = e.root.position.z - p.z;
    const d = Math.hypot(dx, dz);
    const m = Math.max(0, Math.min(max, d - stop - bodyReach(e)));
    if (m <= 0 || d < Number.EPSILON) return 0;
    p.x += (dx / d) * m;
    p.z += (dz / d) * m;
    return m;
  }

  /** 振り始め（溜めのない武器は入力と同時。溜めのある武器は溜め明け） */
  private beginSwing(): void {
    this.swinging = true;
    // PBI-45: 返し技は受けた敵へ向き直ってから振る（層 swDefense OFF なら null）
    const aimAt = this.swingAim();
    if (aimAt && this.step) {
      this.faceTo(aimAt);
      this.startAngle = this.lockedFacing + (this.step.motion.startOffset ?? 0);
    }
    this.swings++;
    this.beat = 0;
    this.player.swordPivot.rotation.y = this.startAngle;
    this.player.swordPivot.rotation.z = this.restPitch();
    this.startSurge();
    const { x, y, z } = this.player.position;
    events.emit('swing', { attackerId: this.player.id, origin: { x, y, z }, facing: this.startAngle });
    // PBI-40c: swing イベントで段階が決まった後に、締め技なら段のモーションを置き換える（この振りの間だけ。次の段は武器定義から読み直す）
    const fm = this.step ? this.swingMotion(this.weapon.id, this.step) : null;
    this.motionOverridden = !!fm;
    if (fm && this.step) {
      const m = this.step.motion;
      this.step = { ...this.step, motion: { ...m, arc: (m.arc < 0 ? -1 : 1) * (fm.arcDeg * Math.PI) / 180, duration: m.duration * fm.durationMul } };
    }
  }

  private setChargeRatio(r: number): void {
    this.chargeRatio = r;
    this.player.setCharge(r);
  }

  /** 押し続け溜めを進める。離して最小溜めを過ぎていれば振る */
  private updateCharge(dt: number, held: boolean): void {
    const m = this.step!.motion;
    const cap = m.windup ?? 0;
    const minT = Math.min(m.charge!.min, cap);
    const prev = this.charged;
    this.charged = Math.min(prev + dt, cap);
    // 最小溜めの前に離していたら、最小溜めちょうどで振る（フレームの端数で強さがずれないように）
    if (!held && prev < minT) this.charged = Math.min(this.charged, minT);
    const ratio = this.charged / Math.max(cap, Number.EPSILON);
    this.pullBack(ratio);
    this.setChargeRatio(ratio);
    if (held || this.charged < minT) return;
    const span = cap - minT;
    const t = span > 0 ? Math.min(1, (this.charged - minT) / span) : 1;
    this.power = m.charge!.minPower + (1 - m.charge!.minPower) * t;
    this.chargedSwing = true;
    this.charging = false;
    this.beginSwing();
  }

  /** 退き・キャンセルの設定（層が ON の時だけ） */
  private feel(): ChainStepFeel | null {
    const f = this.weapon.chain?.step;
    return f && layers.isOn('swWeapon') ? f : null;
  }

  /** キャンセル猶予内で先行入力があるか（層 OFF なら常に false） */
  private canCancel(): boolean {
    return this.bufferLeft > 0 && cutsRecovery(this.feel(), this.recoveryLeft);
  }

  private startBackstep(f: ChainStepFeel): void {
    if (f.backstepDistance <= 0) return;
    const a = this.startAngle - (this.step?.motion.startOffset ?? 0);
    // 数学平面の向き (cos, sin) の逆 → ワールド x = -cos, z = +sin（画面上 = -z）
    this.backDirX = -Math.cos(a);
    this.backDirZ = Math.sin(a);
    this.backDistance = f.backstepDistance;
    this.backDuration = Math.max(f.backstepDuration, Number.EPSILON);
    this.backElapsed = 0;
  }

  /** 退きを進める（イーズアウト）。次の段が始まっても最後まで退く */
  private updateBackstep(dt: number): void {
    if (this.backElapsed >= this.backDuration) return;
    const ease = (t: number) => 1 - (1 - t) * (1 - t);
    const t0 = this.backElapsed / this.backDuration;
    this.backElapsed = Math.min(this.backElapsed + dt, this.backDuration);
    const d = (ease(this.backElapsed / this.backDuration) - ease(t0)) * this.backDistance;
    this.player.position.x += this.backDirX * d;
    this.player.position.z += this.backDirZ * d;
  }

  /** held = 攻撃を押し続けているか（溜め武器だけが使う） */
  update(dt: number, held = false): void {
    this.clock += dt;
    this.updateBackstep(dt);
    this.updateSurge(dt);
    this.updatePull(dt);
    this.updateHold(dt);
    this.updateBodyTurn(dt);
    for (const s of [this.magic, this.bow, this.laser, this.lightning] as (Shooter | null)[]) {
      if (!s || !(s.busy || s.activeBolts > 0)) continue;
      const wasBusy = s.busy;
      const wasCharging = s.isCharging;
      s.update(dt, held);
      if (wasCharging && !s.isCharging) this.swings++;
      if (s.busy) {
        this.player.swordPivot.rotation.y = this.startAngle = s.angle ?? this.player.facing;
        return;
      }
      if (wasBusy) this.player.swordPivot.visible = false;
    }
    if (this.bufferLeft > 0) this.bufferLeft = Math.max(0, this.bufferLeft - dt);
    if (this.pressing) {
      this.updatePress(dt, held);
      return;
    }
    if (this.lunging) {
      this.updateLunge(dt, held);
      return;
    }
    if (this.charging && this.step) {
      this.updateCharge(dt, held);
      return;
    }
    if (this.windupLeft > 0 && this.step) {
      this.windupLeft = Math.max(0, this.windupLeft - dt);
      const total = Math.max(this.step.motion.windup ?? 0, Number.EPSILON);
      this.pullBack(1 - this.windupLeft / total);
      if (this.windupLeft <= 0) this.beginSwing();
      return;
    }
    if (this.swinging && this.step) {
      const { duration, arc, thrust = 0, recovery = 0 } = this.step.motion;
      this.elapsed = Math.min(this.elapsed + dt, duration);
      const progress = this.elapsed / duration;
      const eased = Math.pow(progress, this.step.motion.easeIn ?? 1);
      // 鞭（PBI-17a1）は判定が距離ごとに遅れるので、見た目（仮）は中ほど（f = WHIP_VISUAL_FRACTION）の角度に置く
      const swept = this.step.hitShape.kind === 'whip' ? this.whipSwept(WHIP_VISUAL_FRACTION) : eased * arc;
      this.player.swordPivot.rotation.y = this.startAngle + swept;
      if (this.slam) {
        const { raise = 0, land = 0 } = this.step.motion;
        this.player.swordPivot.rotation.z = raise + (land - raise) * eased;
      }
      const shape = this.step.hitShape;
      const extend = shape.kind === 'line' ? Math.min(1, progress / Math.max(shape.extendRatio, Number.EPSILON)) : 1;
      if (thrust > 0) this.player.setThrust(thrust * extend);
      const multi = this.step.motion.multiHit;
      if (multi) this.updateMultiHit(swept, multi.count, multi.period);
      else if (shape.kind !== 'circle' || this.elapsed >= duration) this.checkHits(swept, extend);
      if (this.elapsed >= duration) {
        this.swinging = false;
        this.endBodyTurn();
        this.player.swordPivot.visible = false;
        this.player.setThrust(0);
        if (this.weapon.groundImpact) this.emitImpact(arc);
        if (this.chargeRatio > 0) this.setChargeRatio(0);
        this.recoveryLeft = recovery;
        const f = this.feel();
        if (f && this.step.backstep) this.startBackstep(f);
        if (this.recoveryLeft <= 0 || this.canCancel()) {
          this.recoveryLeft = 0;
          this.endRecovery();
        }
      }
      return;
    }
    if (this.recoveryLeft > 0) {
      this.recoveryLeft -= dt;
      if (this.recoveryLeft <= 0 || this.canCancel()) {
        this.recoveryLeft = 0;
        this.endRecovery();
      }
      return;
    }
    if (this.linkLeft > 0) this.linkLeft = Math.max(0, this.linkLeft - dt);
  }

  /** 硬直明け: 先行入力があれば次の段、なければ連携の猶予を開く */
  private endRecovery(): void {
    if (this.bufferLeft > 0 && this.holdOf(this.weapon)) {
      this.aim(this.pendingTarget);
      this.beginPress(this.tapChainLast >= 0 ? this.tapChainLast + 1 : 0);
      return;
    }
    if (this.bufferLeft > 0 && this.weapon.chain) {
      this.aimBuffered();
      this.startStep(this.stepIndex + 1);
      return;
    }
    this.bufferLeft = 0;
    this.linkLeft = this.weapon.chain?.linkWindow ?? 0;
  }

  /** 振り終わりの頭の位置（掃き終えた向きに判定半径だけ先。叩きつけは向きに forward 先 = 判定の円の中心）を着弾点として 'impact' を出す */
  private emitImpact(arc: number): void {
    const shape = this.step?.hitShape;
    const r = shape?.kind === 'arc' ? shape.radius : shape?.kind === 'circle' ? shape.forward : 0;
    const a = this.startAngle + arc;
    const p = this.player.position;
    const point = { x: p.x + Math.cos(a) * r, y: 0, z: p.z - Math.sin(a) * r };
    this.lastImpact = point;
    events.emit('impact', { attackerId: this.player.id, point, power: this.power });
  }

  /**
   * 鞭（PBI-17a1）: 根元からの距離の割合 f（0 = inner 以内、1 = 先端）の点が今までに掃いた角度。
   * 局所の経過割合 = (経過割合 − lag × f) / (1 − lag) を 0..1 に丸め、easeIn を掛けて arc に掛ける（先端ほど遅れる）
   */
  private whipSwept(f: number): number {
    const step = this.step;
    if (!step || step.hitShape.kind !== 'whip') return 0;
    const { duration, arc, easeIn = 1 } = step.motion;
    const lag = Math.min(Math.max(step.hitShape.lag, 0), WHIP_MAX_LAG);
    const local = Math.min(1, Math.max(0, (this.elapsed / duration - lag * f) / (1 - lag)));
    return Math.pow(local, easeIn) * arc;
  }

  /**
   * 鞭の見た目（PBI-17a2）: 振りの途中なら判定と同じ半径・根元の半径と、根元から距離 d(m) の点の今の角度（rotation.y と同じ向き）を返す。
   * 角度は checkHits と同じ f（(d − inner)/(radius − inner)）で whipSwept を引くので、判定の遅れと同じ遅れで見える。それ以外は null
   */
  get whipPose(): { radius: number; inner: number; angleAt: (d: number) => number } | null {
    const shape = this.step?.hitShape;
    if (!this.swinging || !shape || shape.kind !== 'whip') return null;
    const r = shape.radius * this.rangeScale();
    const span = Math.max(r - shape.inner, Number.EPSILON);
    return {
      radius: r,
      inner: shape.inner,
      angleAt: (d) => this.startAngle + this.whipSwept(Math.min(1, Math.max(0, (d - shape.inner) / span))),
    };
  }

  /** 多段: 過ぎた拍は掃き切った扱いで判定してから記録を消し、今の拍はそこまで掃いた角度で判定する */
  private updateMultiHit(swept: number, count: number, period: number): void {
    const { duration, arc } = this.step!.motion;
    const perBeat = arc / count;
    const now = Math.min(count - 1, Math.floor((this.elapsed / duration) * count));
    while (this.beat < now) {
      this.checkHits(perBeat, 1, this.startAngle + this.beat * perBeat, period);
      this.beat++;
      this.hitThisSwing.clear();
    }
    const local = Math.min(perBeat, swept - this.beat * perBeat);
    this.checkHits(local, 1, this.startAngle + this.beat * perBeat, period);
  }

  /** base から反時計回りに swept 掃いた範囲（負なら時計回り）（period ごとに繰り返す）と判定形状に入る敵に当てる */
  private checkHits(swept: number, extend: number, base = this.startAngle, period = TAU): void {
    if (!this.step) return;
    const p = this.player.position;
    const shape = this.step.hitShape;
    const area: SweepArea = { startAngle: this.startAngle, base, swept, period, extend, scale: this.rangeScale(), whipSwept: (f) => this.whipSwept(f) };
    const bind = this.step.bind;
    // 拘束（PBI-17b1）は 1 振りで 1 体だけ: 当てた後は判定しない。範囲に入った敵から一番近い 1 体を選ぶ
    if (bind && this.hitThisSwing.size > 0) return;
    let nearest: Enemy | null = null;
    let nearestD = Infinity;
    for (const e of this.enemies) {
      if (this.hitThisSwing.has(e.id)) continue;
      // 数学平面（x 右, y = 画面上 = -z）での相対位置
      const ux = e.root.position.x - p.x;
      const uy = -(e.root.position.z - p.z);
      // PBI-69a: 体格の補正（層 enemyBody。中・OFF は 0）。距離は体の半径の差、扇の角度は両端へ slack ずつ
      const body = bodyReach(e);
      const slack = bodyAngle(e, Math.hypot(ux, uy));
      // パリィの反撃は必ず当たる（層 swDefense）。高低差が大きい敵には、どちらも届かない（PBI-75b2b）
      if (!this.forceHit(e.id) && !shapeTouches(shape, ux, uy, body, slack, area) && !this.inDashPath(ux, uy, body)) continue;
      if (!meleeLevel(p, e.root.position)) continue;
      if (bind) {
        const d = Math.hypot(ux, uy);
        if (d < nearestD) {
          nearest = e;
          nearestD = d;
        }
        continue;
      }
      if (this.isDeflected(e)) continue;
      this.applyHit(e);
    }
    if (bind && nearest && !this.isDeflected(nearest)) {
      this.applyHit(nearest, true);
      this.startPull(nearest, nearestD, bind);
    }
  }

  /** 敵が受け流したか。弾かれた振り（多段は拍）はその敵にもう当たらない。パリィの反撃（forceHit）は弾けない */
  private isDeflected(e: Enemy): boolean {
    if (this.forceHit(e.id) || !this.deflected(e, this.swingKey(this.swings))) return false;
    this.hitThisSwing.add(e.id);
    return true;
  }

  private swingKey(n: number): string {
    return `player:${n}`;
  }

  /** 拘束した敵の引き寄せを始める（前の引き寄せは打ち切る） */
  private startPull(e: Enemy, d: number, bind: NonNullable<AttackStep['bind']>): void {
    this.binds++;
    this.release();
    this.pullEnemy = e;
    this.pullLeft = Math.max(0, bind.distance);
    this.pullSpeed = this.pullLeft / Math.max(bind.duration, Number.EPSILON);
    this.pullStop = bind.stop;
    this.lastBind = { id: e.id, before: d, after: d, pulled: 0 };
  }

  /** 引き寄せを進める: 敵をプレイヤーの方へ動かす（止める距離を割らない） */
  private updatePull(dt: number): void {
    const e = this.pullEnemy;
    if (!e) return;
    const p = this.player.position;
    const dx = p.x - e.root.position.x;
    const dz = p.z - e.root.position.z;
    const d = Math.hypot(dx, dz);
    const m = Math.max(0, Math.min(this.pullSpeed * dt, this.pullLeft, d - this.pullStop - bodyReach(e)));
    if (m > 0 && d > Number.EPSILON) {
      e.root.position.x += (dx / d) * m;
      e.root.position.z += (dz / d) * m;
      this.pullLeft -= m;
    }
    if (this.lastBind && this.lastBind.id === e.id) {
      this.lastBind.pulled += m;
      this.lastBind.after = d - m;
    }
    if (m <= 0 || this.pullLeft <= Number.EPSILON) {
      this.pullEnemy = null;
      if (layers.isOn('swWeapon')) this.startHold(e);
    }
  }

  /** 引き寄せが終わった敵をその場に固定する（PBI-17b2） */
  private startHold(e: Enemy): void {
    this.holds++;
    this.holdEnemy = e;
    this.holdLeft = Math.max(0, WHIP_HOLD.duration);
    this.holdAge = 0;
    this.holdWeapon = this.weapon;
  }

  /** 固定を進める: 時間切れ・層 OFF・武器の切替で解放 */
  private updateHold(dt: number): void {
    const e = this.holdEnemy;
    if (!e) return;
    if (!layers.isOn('swWeapon') || currentWeapon() !== this.holdWeapon) { this.release(); return; }
    if (this.holdLeft <= 0) { this.release(); return; }
    this.holdAge += dt;
    this.holdLeft -= dt;
  }

  /** 固定を解く（固定していなければ何もしない） */
  private release(): void {
    if (!this.holdEnemy) return;
    this.releases++;
    this.lastHold = { id: this.holdEnemy.id, seconds: this.holdAge };
    this.holdEnemy = null;
    this.holdLeft = 0;
    this.holdAge = 0;
    this.holdWeapon = null;
  }

  /** 1 体に当てる（ヒット数・直前に当てた敵・hit イベント）。bind = 拘束のヒット（ノックバックしない） */
  private applyHit(e: Enemy, bind = false): void {
    if (!this.step) return;
    this.hitThisSwing.add(e.id);
    this.hits++;
    this.lastHitEnemy = e;
    this.lastHitAt = this.clock;
    const { x, y, z } = e.root.position;
    events.emit('hit', {
      attackerId: this.player.id,
      targetId: e.id,
      point: { x, y, z },
      damage: Math.max(1, Math.round(this.step.damage * this.power * this.damageScale(e.id))),
      power: this.chargedSwing ? this.power : undefined,
      momentum: this.momentumSpeed > 0 ? this.momentumSpeed / PLAYER.speed : undefined,
      bind: bind || undefined,
    });
  }

  /** ジャンプ叩きつけの着地（PBI-19a2）: 足元の半径内の敵へ 1 回ずつ当てる。高さは地面の高低差だけ見る（checkHits と同じ。meleeLevel）。振りではないので振りの倍率は掛けない */
  slamHit(): number {
    this.startAngle = this.player.facing + (this.step?.motion.startOffset ?? 0); // attackFacing（押す向きの前方寄せ）= 今の向き
    const p = this.player.position;
    let n = 0;
    for (const e of this.enemies) {
      if (Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z) - bodyReach(e) <= JUMP_SLAM.radius && meleeLevel(p, e.root.position)) { this.registerExternalHit(e, JUMP_SLAM.damage, false); n++; }
    }
    return n;
  }

  /** 振り以外のヒット（PBI-58: 突撃の弾き・串刺し・切り上げ）を通常の攻撃と同じくヒット数・hit イベント（ダメージ・hitStreak など）に数える。charge = ヒットストップは呼ぶ側が持つ */
  registerExternalHit(e: Enemy, damage: number, charge = true): void {
    this.hits++;
    this.lastHitEnemy = e;
    this.lastHitAt = this.clock;
    const { x, y, z } = e.root.position;
    events.emit('hit', { attackerId: this.player.id, targetId: e.id, point: { x, y, z }, damage: Math.max(1, Math.round(damage)), charge: charge || undefined });
  }
}
