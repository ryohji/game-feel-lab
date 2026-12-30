// ジャンプの嘘（PBI-10a1。層 jump / jumpVariable）。高さはプレイヤーの root.position.y（足元）にだけ載せ、移動 x/z と敵の当たり（x/z で判定）は変えない。
// - jump: 押すと JUMP.height (m) まで上がり JUMP.airTime (s) で着地する放物線。重力・初速はこの 2 つから踏み切り時に決める。
// - jumpVariable: 上昇中に離すと、頂点まで重力を強める（PBI-67）。頂点を過ぎたら普通の重力。強さは「1 tick で離すと最高点が JUMP.shortHeight になる」ように
//   踏み切り時に調整値から決めるので、長く押すほど最高点は高く、着地は遅くなる（速さを一気に消さない）。
// 踏み切り・着地は onJump / onLand（engine/events.ts）で知らせる（10a2 の着地スカッシュ・10b の煙が乗る）。
// - jumpBuffer: 空中で押したジャンプを JUMP.bufferTime だけ覚え、着地した tick に踏み切る（PBI-10a2）。その tick は足が地面に着いた姿のまま、次の tick から上がる
//   （着地の次の tick にぴったり押した時と同じ軌道）。着地前に離していたら 1 tick の短押しと同じ高さ。
// - jumpStep: 練習用の段差（PBI-10a3。jumpStep.ts）。上がり下がりは update、横の押し戻しと縁から落ち始める判定は、その tick の移動を全部済ませた後の settle で行う。
// - coyote: 跳ばずに縁を離れて落ちている間、JUMP.coyoteTime だけは押した tick に跳べる（PBI-10a3）。跳んで離れた時・1 度跳んだ後は猶予なし。
// - jumpSlam: 空中で攻撃を押すと急降下する（PBI-19a1。全武器共通）。急降下のまま着地した tick に onSlamLand を 1 回呼ぶ（PBI-19a2。当たりは combat.slamHit。普通の着地では呼ばない）。降りる速さは JUMP_SLAM.speed（普通に落ちる方が速ければそちら = 押さない時より遅く着地しない）。
//   踏み切りと同じ tick の攻撃と、踏み切りから JUMP_SLAM.grace 以内の上昇中の攻撃（PBI-19a3）は、頂点まで待ってから降りる（先行入力の踏み切りは、足がまだ地面にある次の tick を 0 と数える）。待つ間に猶予の外でもう一度押したら、その場で降りる。急降下中は攻撃・防御・コヨーテのジャンプを受けない（先行入力は着地の tick に跳ぶ）。被弾・武器切替・層 OFF で普通の落下に戻る。
// - jumpHang: |vy| が踏み切りの初速 × JUMP_HANG.speedRatio より小さい間、重力を JUMP_HANG.gravityScale 倍に弱める（PBI-10b1。跳ばずに縁から落ちる間と急降下中は効かない）。速さの帯の出入りは step の途中で区切って積分する（integrate）。
//   帯は「vy の境目と、境目より下で掛ける倍率」の組なので、落下時の重力増（PBI-10b2）は gravityScale に vy < −帯 の倍率を足すだけで同時 ON にできる。層 OFF の時は 10a の式のまま（毎 tick 同じ値）。
// - jumpFall: 頂点を過ぎたら（vy ≤ 0。jumpHang も ON なら帯の下 vy ≤ −帯）重力を JUMP_FALL.gravityScale 倍に強める（PBI-10b2。跳ばずに縁から落ちる間と急降下中は効かない）。integrate の倍率に足してある。
// - jumpCorner: 段差の角に足がわずかに掛かった（上昇中でなく、天面より JUMP_CORNER.reach 以内の下で側面に触れた）tick に、settle で縁の内側へ寄せて天面に乗せる（PBI-10b3。jumpStep.ts の liftOnCorner）。
//   跳ばずに縁から落ちる間は効かない。段差の下側がないので頭の補正はない。層 OFF の時は何もしない（押し戻しの前に 1 回見るだけ）。
// - 層 jump OFF でもステージの崖はあるので、縁から出た体は落ちて着地する（PBI-75c5）。
// - 崖（PBI-75c1。層 swStage。cliffWalk.ts）: 段差と同じく settle で面から押し戻し、縁から出たら落ちる（コヨーテ・角の補正も段差と同じ）。縁より上から面を越えたら、奥の地面が縁より低くても乗る（PBI-75c1f）。
// 空中では攻撃・防御の入力を捨てる（filter）。攻撃の押しは層 jumpSlam ON の時だけ、捨てる前に控えて急降下に使う。
import * as THREE from 'three';
import { JUMP as J, JUMP_CORNER, JUMP_FALL, JUMP_HANG, JUMP_SLAM, JUMP_STEP, LOOP, PLAYER } from '../tuning';
import { mobileQuery } from '../engine/uiKind';
import { layers } from '../engine/layers';
import { events } from '../engine/events';
import type { InputState } from '../engine/input';
import { toTicks } from './defense';
import { JumpStep } from './jumpStep';
import type { Player } from './player';
import { leftCliff, liftOnCliff, pushFromCliff } from './cliffWalk';
import { pushFromRocks } from './rockWalk';
import { layOnStage, stageHeight, stageOn } from './stage';

export class Jump {
  airborne = false;
  /** 踏み切り・着地の回数、直前のジャンプの最高点 (m。step ごとの高さの最大) と踏み切りから着地までの tick（smoke 用） */
  jumps = 0;
  lands = 0;
  peak = 0;
  airTicks = 0;
  /** 跳ばずに縁から落ちた回数（smoke 用。その時の airTicks は落ち始めからの tick） */
  falls = 0;
  /** 急降下を始めた回数（smoke 用） */
  slams = 0;
  /** 急降下中か / 頂点を待っている急降下があるか（ジャンプと攻撃の同時押し） */
  slamming = false;
  slamQueued = false;
  /** 急降下を始めた足元の高さ (m) と、直前の急降下の着地での落差 = 始めた高さ − 着地面の高さ (m。0 以上。層 jumpSlamStop が使う。PBI-19b1) */
  private slamFrom = 0;
  slamDrop = 0;
  /** 急降下で着地した tick に呼ぶ（足元は着地点に置いた後、先行入力の踏み切りより前） */
  onSlamLand: () => void = () => {};
  /** 崖の面に当たり、この tick に (dx, dz) だけ戻された時に呼ぶ（PBI-75c1。突撃を止める） */
  onWall: (dx: number, dz: number) => void = () => {};
  /** この tick に空中で攻撃が押されたか（filter が控え、update が使う） */
  private slamPressed = false;
  /** 上向きの速さ (m/s) と、踏み切り時に決めた重力 (m/s²) */
  private vy = 0;
  private gravity = 0;
  /** 離した後、頂点までの重力 (m/s²)。gravity 以上 */
  private releaseGravity = 0;
  /** 踏み切りの初速 (m/s。層 jumpHang の帯の基準) */
  private launchSpeed = 0;
  /** 上昇中に離したか（押し直しても戻らない） */
  private released = false;
  /** 覚えているジャンプの押し（層 jumpBuffer）。age = 押してからの tick、tapped = 押した後に離したか。null = なし */
  private buffered: { age: number; tapped: boolean } | null = null;
  /** 覚えた押しで踏み切ったジャンプか / それを最初に上がる tick までに離していたか（その後に押し直しても短押し） */
  private fromBuffer = false;
  private tapped = false;
  /** 跳ばずに縁から落ちている最中か（この間の airTicks = 縁を離れてからの tick。層 coyote の猶予を数える） */
  private falling = false;
  /** 足元の影（空中だけ出す。着地点の目安） */
  private readonly shadow: THREE.Mesh;
  private readonly shadowFlat: THREE.Quaternion;
  /** 練習用の段差（層 jumpStep）と、前の tick の終わりの位置 */
  private readonly step: JumpStep;
  private lastX: number;
  private lastZ: number;
  private lastY: number;
  /** 前の tick の終わりに段差の天面に立っていたか（層 swStage: 縁から落ちるのは段差から出た時だけ。坂の下りは地面に付いたまま） */
  private onStep = false;

  constructor(scene: THREE.Scene, private player: Player) {
    this.step = new JumpStep(scene);
    this.lastX = player.position.x;
    this.lastZ = player.position.z;
    this.lastY = player.position.y;
    const s = J.shadow;
    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(PLAYER.radius * s.radiusScale, s.segments),
      new THREE.MeshBasicMaterial({ color: s.color, transparent: true, opacity: s.opacity, depthWrite: false }),
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.shadowFlat = this.shadow.quaternion.clone();
    this.shadow.visible = false;
    scene.add(this.shadow);
    layers.subscribe((id, on) => { if (on) return; if (id === 'jump') this.reset(); else if (id === 'jumpBuffer') this.forget(); else if (id === 'jumpSlam') this.cancelSlam(); });
  }

  /** 上昇中か（体の姿勢用。PBI-74b） */
  get rising(): boolean {
    return this.airborne && this.vy > 0;
  }

  get on(): boolean {
    return layers.isOn('jump');
  }

  /** 足元の高さ (m) */
  get height(): number {
    return this.player.position.y;
  }

  /** 空中では攻撃・防御の入力を捨てる（地上ならそのまま返す）。攻撃の押しは急降下用に控える（層 jumpSlam） */
  filter(s: InputState): InputState {
    this.slamPressed = this.on && this.airborne && s.attackPressed && layers.isOn('jumpSlam');
    if (!this.airborne) return s;
    return { ...s, attackPressed: false, attackTarget: null, attackHeld: false, defensePressed: false, defenseHeld: false };
  }

  /** 1 step 進める。canStart = 攻撃中・被弾中・防御中でない。層 jump OFF でも、崖の縁から落ちている間は地面まで下ろす（跳ぶ・急降下は受けない。PBI-75c5） */
  update(dt: number, s: InputState, canStart: boolean): void {
    if (!this.on && !this.falling) return;
    const slamPressed = this.slamPressed;
    this.slamPressed = false;
    if (!this.airborne) {
      if (!s.jumpPressed || !canStart) return;
      this.takeOff();
      this.slamQueued = s.attackPressed && layers.isOn('jumpSlam');
    } else if (!this.on) {
      this.cancelSlam();
      this.forget();
    } else if (this.falling && !this.slamming && s.jumpPressed && canStart && layers.isOn('coyote') && this.airTicks < toTicks(J.coyoteTime)) {
      this.takeOff();
      this.slamQueued = slamPressed;
    } else {
      this.remember(s, canStart);
      if (!canStart) this.cancelSlam();
      else if (slamPressed && this.inSlamGrace) this.slamQueued = true;
      else if (!this.slamming && ((this.slamQueued && this.vy <= 0) || (slamPressed && !this.waitsForPeak))) this.startSlam();
    }
    // 最短の押し = 1 tick（踏み切りの tick は必ず押している扱い）
    if (this.airTicks === 0) this.tapped ||= this.fromBuffer && !s.jumpHeld;
    else if ((!s.jumpHeld || this.tapped) && this.vy > 0) this.released = true;
    // 等加速度の式どおりに進める（step の刻みで最高点・滞空がずれない）。離した後は、頂点が step の途中に来たらそこから普通の重力
    const from = this.height;
    let y = from;
    let t = dt;
    if ((layers.isOn('jumpHang') || layers.isOn('jumpFall')) && !this.slamming && !this.falling) {
      t = 0;
      y = this.integrate(y, dt);
    }
    if (t > 0 && this.released && this.vy > 0 && layers.isOn('jumpVariable')) {
      const rise = Math.min(dt, this.vy / this.releaseGravity);
      y += this.vy * rise - (this.releaseGravity * rise * rise) / 2;
      this.vy = rise < dt ? 0 : this.vy - this.releaseGravity * rise;
      t -= rise;
    }
    y = y + this.vy * t - (this.gravity * t * t) / 2;
    this.vy -= this.gravity * t;
    if (this.slamming) y = Math.min(y, from - JUMP_SLAM.speed * dt);
    this.airTicks++;
    const ground = this.step.ground(this.player.position.x, this.player.position.z, from, this.lastX, this.lastZ);
    if (this.vy < 0 && y <= ground + J.landEpsilon) {
      if (this.cliffCorner(ground, from)) return; // 低い段で、縁の高さから下の地面まで 1 tick で降りた時（PBI-75c1f）
      this.touchDown(ground);
      return;
    }
    this.player.position.y = y;
    this.peak = Math.max(this.peak, y);
  }

  /** この tick の移動（歩き・回避・踏み込み・突撃・被弾）を全部済ませた後に 1 回: 段差の側面から押し戻し、足元に地面がなければ落ち始める（層 jumpStep） */
  settle(): void {
    const p = this.player.position;
    if (this.airborne && !this.falling && this.vy <= 0 && layers.isOn('jumpCorner') && this.step.liftOnCorner(p, JUMP_CORNER.reach)) this.touchDown(JUMP_STEP.height);
    this.cliffCorner(p.y, this.lastY);
    const prev = { x: this.lastX, y: this.lastY, z: this.lastZ };
    this.step.pushOut(p, this.lastX, this.lastZ);
    const [x, z] = [p.x, p.z];
    const rock = pushFromRocks(p, prev, PLAYER.radius); // PBI-75c2a
    if (pushFromCliff(p, prev, PLAYER.radius) || rock) this.onWall(p.x - x, p.z - z);
    const left = leftCliff(p, prev);
    this.lastX = p.x;
    this.lastZ = p.z;
    const ground = this.step.ground(p.x, p.z, p.y);
    if (!this.airborne) {
      if (!stageOn() || this.onStep) { if (p.y > ground) this.fall(); } else if (left && p.y > ground) this.fall(); else p.y = ground;
    } else if (stageOn()) p.y = Math.max(p.y, ground); // 突撃・押しで上り坂へ入った分（着地は次の tick）
    this.lastY = p.y;
    this.onStep = !this.airborne && this.step.supports(p.x, p.z, p.y);
  }

  /** 崖の角の補正（層 jumpCorner）: 高さ fromY から y へ降りる体が縁に掛かれば、縁の内側へ乗せて着地し true。ここから先は上にいる扱い */
  private cliffCorner(y: number, fromY: number): boolean {
    if (!this.airborne || this.falling || this.vy > 0 || !layers.isOn('jumpCorner')) return false;
    const p = this.player.position;
    const at = { x: p.x, y, z: p.z };
    if (!liftOnCliff(at, { x: this.lastX, y: fromY, z: this.lastZ }, PLAYER.radius, JUMP_CORNER.reach, JUMP_CORNER.edgeInset)) return false;
    p.x = this.lastX = at.x;
    p.z = this.lastZ = at.z;
    this.touchDown(stageHeight(at.x, at.z));
    this.lastY = p.y;
    return true;
  }

  /** 前の tick に prev にいた足 p を練習用の段差の側面から出す / p の足が下りる地面の高さ（PBI-75c3。突撃の終わりの点の先読み） */
  stepOut(p: { x: number; y: number; z: number }, prev: { x: number; z: number }): void { this.step.pushOut(p, prev.x, prev.z); }
  groundUnder(p: { x: number; y: number; z: number }): number { return this.step.ground(p.x, p.z, p.y); }

  /** 地面にいるなら足元を今の地面の高さに置き直す（層 swStage の切替。空中・段差の上はそのまま）。岩の中なら先に外へ出す（PBI-75c2a） */
  snap(): void {
    const p = this.player.position;
    if (pushFromRocks(p, p, PLAYER.radius)) { this.lastX = p.x; this.lastZ = p.z; }
    if (!this.airborne && !this.step.supports(p.x, p.z, p.y)) p.y = this.step.ground(p.x, p.z, 0);
  }

  /** ステージの種類の切替（PBI-75d1a）の前に呼ぶ。返した関数を切替の後に呼ぶと、岩と崖の面の外へ出し、足元の地面からの高さ（空中・急降下の途中も）を保って新しい地面に置く */
  restage(): () => void {
    const p = this.player.position;
    const up = p.y - this.step.ground(p.x, p.z, p.y);
    return () => {
      const was = p.y;
      pushFromRocks(p, p, PLAYER.radius);
      p.y = stageHeight(p.x, p.z);
      pushFromCliff(p, { x: p.x, y: p.y, z: p.z }, PLAYER.radius);
      p.y = this.step.ground(p.x, p.z, was) + (this.airborne ? up : 0);
      this.slamFrom += p.y - was;
      this.lastX = p.x;
      this.lastY = p.y;
      this.lastZ = p.z;
      this.onStep = !this.airborne && this.step.supports(p.x, p.z, p.y);
    };
  }

  /** 縁から落ち始める（次の tick から、踏み切りと同じ重力で下がる） */
  private fall(): void {
    const t = Math.max(J.airTime, LOOP.fixedDt);
    this.vy = 0;
    this.gravity = (8 * J.height) / (t * t);
    this.airborne = true;
    this.falling = true;
    this.released = false;
    this.fromBuffer = false;
    this.tapped = false;
    this.peak = this.height;
    this.airTicks = 0;
    this.falls++;
  }

  /** 空中の押しを覚える・古くする。攻撃・被弾・防御中（!canStart）は覚えず、覚えていた分も消す */
  private remember(s: InputState, canStart: boolean): void {
    const window = layers.isOn('jumpBuffer') && canStart ? toTicks(J.bufferTime) : 0;
    if (window === 0) { this.buffered = null; return; }
    if (s.jumpPressed) this.buffered = { age: 0, tapped: false };
    else if (this.buffered && ++this.buffered.age > window) this.buffered = null;
    if (this.buffered && !s.jumpHeld) this.buffered.tapped = true;
  }

  /** 覚えたジャンプの押しを忘れる（層 OFF・武器切替・リセット・blur） */
  forget(): void {
    this.buffered = null;
  }

  /** 今の攻撃を同時押しとみなすか: 先行入力で踏み切った直後でまだ足が地面、または踏み切りから猶予以内の上昇中（頂点を過ぎたら待つものがない） */
  private get inSlamGrace(): boolean {
    return this.airTicks === 0 || (!this.falling && this.vy > 0 && this.airTicks <= toTicks(JUMP_SLAM.grace));
  }

  /** 頂点を待っている急降下があるか。猶予がある時は、待つ間の再押しでその場で降りず頂点まで待つ（PBI-19a4）。猶予 0 は 19a1 と同じく再押しで降りる */
  private get waitsForPeak(): boolean {
    return this.slamQueued && toTicks(JUMP_SLAM.grace) > 0;
  }

  /** 急降下を始める。上昇中ならその場で上昇をやめる */
  private startSlam(): void {
    this.slamming = true;
    this.slamQueued = false;
    this.vy = Math.min(this.vy, 0);
    this.slamFrom = this.height;
    this.slams++;
  }

  /** 急降下と、待っている急降下をやめて普通の落下に戻す（被弾・武器切替・層 OFF・着地） */
  cancelSlam(): void {
    this.slamming = false;
    this.slamQueued = false;
    this.slamPressed = false;
  }

  /**
   * 層 jumpHang（PBI-10b1）/ jumpFall（PBI-10b2）: dt 秒ぶん vy と高さを進め、新しい高さを返す。重力 = 土台（離した後の上昇中は releaseGravity、他は gravity）× gravityScale(vy)。
   * 倍率や土台が変わる vy の境目（0 と ±帯）に step の途中で達したら、そこで区切って残りを次の重力で進める（区切りごとは等加速度の式どおり）。
   */
  private integrate(y: number, dt: number): number {
    const band = layers.isOn('jumpHang') ? this.launchSpeed * Math.max(0, JUMP_HANG.speedRatio) : 0;
    const variable = this.released && layers.isOn('jumpVariable');
    let t = dt;
    while (t > 0) {
      const g = (variable && this.vy > 0 ? this.releaseGravity : this.gravity) * this.gravityScale(this.vy, band);
      // vy は減る一方なので、今の vy より下にある一番近い境目まで
      let next = -Infinity;
      for (const b of [band, 0, -band]) if (b < this.vy && b > next) next = b;
      const s = Math.min(t, (this.vy - next) / g);
      y = y + this.vy * s - (g * s * s) / 2;
      this.vy = s < t ? next : this.vy - g * s;
      t -= s;
    }
    return y;
  }

  /** vy (m/s) で掛ける重力の倍率。境目ちょうどの vy は、これから入る下側の区間の倍率（−band < vy ≤ band が帯。band 0 = 帯なし）。帯の下 vy ≤ −band は層 jumpFall の倍率（PBI-10b2） */
  private gravityScale(vy: number, band: number): number {
    if (vy <= band && vy > -band) return Math.max(JUMP_HANG.minGravityScale, JUMP_HANG.gravityScale);
    if (vy <= -band && layers.isOn('jumpFall')) return Math.max(JUMP_FALL.minGravityScale, JUMP_FALL.gravityScale);
    return 1;
  }

  /** 踏み切る。buffered = 覚えた押しで着地の tick に跳ぶ時 */
  private takeOff(buffered: { tapped: boolean } | null = null): void {
    const t = Math.max(J.airTime, LOOP.fixedDt);
    this.vy = (4 * J.height) / t;
    this.launchSpeed = this.vy;
    this.gravity = (8 * J.height) / (t * t);
    // 1 tick 押した時点の速さ・高さから、残りの高さで止まる重力 v²/2h
    const v1 = this.vy - this.gravity * LOOP.fixedDt;
    const y1 = ((this.vy + v1) / 2) * LOOP.fixedDt;
    this.releaseGravity = Math.max(this.gravity, (v1 * v1) / (2 * Math.max(J.minReleaseRise, J.shortHeight - y1)));
    this.airborne = true;
    this.falling = false;
    this.buffered = null;
    this.released = false;
    this.fromBuffer = buffered !== null;
    this.tapped = buffered?.tapped ?? false;
    this.peak = 0;
    this.airTicks = 0;
    this.jumps++;
    events.emit('jump', { entityId: this.player.id, speed: this.vy });
  }

  /** 着地し、覚えていたジャンプの押しがあればその tick に踏み切る */
  private touchDown(ground: number): void {
    const b = this.buffered;
    this.land(ground);
    if (b) this.takeOff(b);
  }

  private land(ground: number): void {
    const slammed = this.slamming;
    const speed = slammed ? Math.max(-this.vy, JUMP_SLAM.speed) : -this.vy;
    if (slammed) this.slamDrop = Math.max(0, this.slamFrom - ground);
    this.reset();
    this.player.position.y = ground;
    this.lands++;
    events.emit('land', { entityId: this.player.id, speed });
    if (slammed) this.onSlamLand();
  }

  /** 今の足元の真下で支える地面の高さ (m。段差の上なら天面。急降下の予兆円 PBI-19b4 が使う) */
  groundBelow(): number {
    const p = this.player.position;
    return this.step.ground(p.x, p.z, p.y);
  }

  /** 描画: 足元の影。高いほど小さく薄い */
  updateFx(): void {
    this.shadow.visible = this.airborne;
    if (!this.airborne) return;
    const s = J.shadow;
    const p = this.player.position;
    const ground = this.step.ground(p.x, p.z, p.y);
    const k = Math.min(1, (p.y - ground) / s.fadeHeight);
    this.shadow.position.set(p.x, ground + s.y, p.z);
    layOnStage(this.shadow, this.shadowFlat, p.x, p.z, !this.step.supports(p.x, p.z, p.y));
    this.shadow.scale.setScalar(1 - k * (1 - s.minScale));
    (this.shadow.material as THREE.MeshBasicMaterial).opacity = s.opacity * (1 - k * (1 - s.minOpacity));
  }

  /** 地上へ戻す（層 OFF は途中でも即。着地イベントは出さない） */
  reset(): void {
    this.airborne = false;
    this.falling = false;
    this.cancelSlam();
    this.forget();
    this.vy = 0;
    this.player.position.y = this.step.ground(this.player.position.x, this.player.position.z, 0);
  }
}

/** ジャンプボタン。層 jump ON の時だけ表示。スマホ幅は右下の防御ボタンと説明の上、PC 幅は左下の防御ボタンの右 */
export function createJumpButton(parent: HTMLElement): HTMLButtonElement {
  const b = J.button;
  const el = document.createElement('button');
  el.type = 'button';
  el.dataset.option = 'jumpButton';
  Object.assign(el.style, {
    position: 'absolute', width: b.size, height: b.size, borderRadius: b.radius, font: b.font, color: b.color, background: b.bg, border: b.border,
    touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', padding: '0', whiteSpace: 'pre', zIndex: b.zIndex,
  });
  const mq = mobileQuery();
  const paint = (): void => {
    Object.assign(el.style, mq.matches ? { left: '', right: b.right, bottom: b.bottom } : { left: b.desktop.left, right: '', bottom: b.desktop.bottom });
    el.textContent = mq.matches ? b.label : b.desktop.label;
    el.style.display = layers.isOn('jump') ? 'block' : 'none';
  };
  mq.addEventListener('change', paint);
  layers.subscribe((id) => { if (id === 'jump') paint(); });
  paint();
  parent.appendChild(el);
  return el;
}
