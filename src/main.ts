import * as THREE from 'three';
import { CAMERA, CAMERA_VIEW, CAMERA_ZOOM, GAMEPAD, DAMAGE_NUMBERS, ENEMIES, ENEMY_AI, ENEMY_BATTLE, ENEMY_DEFEND, INPUT_TAPE, WEAPON, FLOOR, LAYER_DEFAULT, LAYER_SWITCH, LIGHT, LOOP, PLAYER, STAGE, PLAYER_HURT, RENDER, HIT_STOP, KNOCKBACK, CAMERA_SHAKE, SMOKE_RUN, SMOKE_TICKS, SWING, TWIN, URL_SHARE, WHIP_VISUAL } from './tuning';
import { CompareSim, configName, isCompareB, type CompareB } from './engine/compareSim'; // PBI-09b1: 先に評価（main が DOM を足す前の HTML を控える）
import { startLoop } from './engine/loop';
import { Input, type InputState } from './engine/input';
import { PadInput } from './engine/gamepad';
import { InputTape, type Recording } from './engine/inputTape';
import { InputReplay } from './engine/inputReplay';
import { createRecordPanel } from './game/recordPanel';
import { PadRumble } from './game/padRumble';
import { PadPanelNav } from './game/padPanelNav';
import { Player } from './game/player';
import { bodyOf, bodySizeOf, spawnEnemies } from './game/enemies';
import { Combat } from './game/combat';
import { currentWeapon, cycleWeapon, onWeaponChange, markLayerTouched, weaponLayerDefault } from './weapons';
import { createWeaponSwitcher } from './game/weaponSwitcher';
import { createHud } from './game/hud';
import { switches } from './engine/bigSwitch';
import { layers, type LayerId } from './engine/layers';
import { createLayerPanel, layerEditor } from './game/layerPanel';
import { HitSparks, HitStop } from './game/hitFeedback';
import { hitFeedbackParts } from './game/hitFeedbackParts';
import { SwordTrail } from './game/swordTrail';
import { Sfx } from './game/sfx';
import { HitReaction } from './game/hitReaction';
import { CameraShake } from './game/cameraShake';
import { CameraZoom } from './game/cameraZoom';
import { CameraView, createViewSwitcher } from './game/cameraView';
import { DefeatFx } from './game/defeatFx';
import { EnemyLife } from './game/enemyLife';
import { EnemyBodies } from './game/enemyBodies';
import { EnemyAI, type EnemyThreat } from './game/enemyAI';
import { EnemyBattle } from './game/enemyBattle';
import type { AttackTarget } from './game/enemyWeapon';
import { startBodyModels } from './game/bodyLook';
import { solids, trees } from './game/rock';
import { drawnHeight, meleeLevel, stageHeight, stageOn, startStage } from './game/stage';
import { groundPace } from './game/pace';
import { fadeLeaves } from './game/treeFade';
import { startEnemySilhouettes } from './game/enemySilhouette';
import { KIND, nextStage, setStage, stageId, watchStage, type StageId } from './game/stageKind';
import { EnemyFeet } from './game/enemyFeet';
import { WeaponLift } from './game/weaponLift';
import { restageDrapes, updateDrapes } from './game/stageDrape';
import { makePlayerAct } from './game/playerAct';
import { PlayerHitFlash } from './game/playerHitFlash';
import { PlayerHurt } from './game/playerHurt';
import { DamageNumbers } from './game/damageNumbers';
import { ComboCounter } from './game/comboCounter';
import { Shockwave } from './game/shockwave';
import { PlayerSilhouette } from './game/playerSilhouette';
import { TapAttack } from './game/tapAttack';
import { Defense, createDefenseButton } from './game/defense';
import { Jump, createJumpButton } from './game/jump';
import { JumpSlamStop } from './game/jumpSlamStop';
import { JumpSlamSink } from './game/jumpSlamSink';
import { JumpSlamRing } from './game/jumpSlamRing';
import { JumpSlamTelegraph } from './game/jumpSlamTelegraph';
import { PropSway } from './game/propSway';
import { PropHang } from './game/propHang';
import { PropRoll } from './game/propRoll';
import { JustEvade } from './game/justEvade';
import { GuardBounce } from './game/guardBounce';
import { Parry } from './game/parry';
import { ChargeCounter } from './game/chargeCounter';
import { HitStreak } from './game/hitStreak';
import { GuardFx } from './game/guardFx';
import { EnemyParryFx } from './game/enemyParryFx';
import { SlamFx } from './game/slamFx';
import { WhipFx } from './game/whipFx';
import { WhipTether } from './game/whipTether';
import { WhipHoldMark } from './game/whipHoldMark';
import { SpearCharge, GREATSWORD_MODE } from './game/spearCharge';
import { SpearChargeFx } from './game/spearChargeFx';
import { MudSplash } from './game/mudSplash';
import { Splash } from './game/splash';
import { GreatswordChargeFx } from './game/greatswordChargeFx';
import { MagicRapid } from './game/magicRapid';
import { BowShot } from './game/bowShot';
import { Blast } from './game/blast';
import { BlastFx } from './game/blastFx';
import { LaserSweep } from './game/laserSweep';
import { MagicFx } from './game/magicFx';
import { BowFx } from './game/bowFx';
import { LaserFx } from './game/laserFx';
import { LightningStrike } from './game/lightningStrike';
import { LightningFx } from './game/lightningFx';
import { LightningChain } from './game/lightningChain';
import { LightningChainFx } from './game/lightningChainFx';
import { EnemyStun } from './game/enemyStun';
import { EnemyStunFx } from './game/enemyStunFx';
import { onHit } from './engine/events';

const app = document.getElementById('app')!;
// PBI-09b1: 比較モードの B（iframe）は音を出さない（A と二重に鳴らさない。効果音は描画と同じく見た目側でシミュレーションに影響しない）
if (isCompareB) Object.assign(window, { AudioContext: undefined, webkitAudioContext: undefined });

const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, RENDER.maxPixelRatio));
renderer.setClearColor(RENDER.clearColor);
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(CAMERA.fov, 1, CAMERA.near, CAMERA.far);
camera.position.set(CAMERA.position.x, CAMERA.position.y, CAMERA.position.z);
camera.lookAt(CAMERA.lookAt.x, CAMERA.lookAt.y, CAMERA.lookAt.z);

scene.add(new THREE.AmbientLight(LIGHT.ambientColor, LIGHT.ambientIntensity));
const sun = new THREE.DirectionalLight(LIGHT.sunColor, LIGHT.sunIntensity);
sun.position.set(LIGHT.sunPosition.x, LIGHT.sunPosition.y, LIGHT.sunPosition.z);
scene.add(sun);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(FLOOR.size, FLOOR.size),
  new THREE.MeshStandardMaterial({ color: FLOOR.color }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const grid = new THREE.GridHelper(FLOOR.size, FLOOR.gridDivisions, FLOOR.gridCenterColor, FLOOR.gridColor);
grid.position.y = FLOOR.gridOffsetY;
scene.add(grid);

function resize() {
  const w = app.clientWidth;
  const h = app.clientHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const input = new Input(renderer.domElement);

// --- 層0: ベースライン（フィールなし） ---
const player = new Player();
scene.add(player.root);
const enemies = spawnEnemies(scene, player.position);
/** 立っている敵（PBI-82a。倒れている間は抜ける。並びは enemies と同じ。中身だけを入れ替えるので、持ったままでよい）。当たり・狙い・押し合いはこちらを見る */
const standing = [...enemies];
const combat = new Combat(player, standing);
// 魔法連射（PBI-18a。層 swWeapon）: 押し続けで溜め、離すと小魔弾を撃ち続ける。着弾は combat のヒット数・hit イベントに数える
const magic = new MagicRapid(scene, player, standing);
combat.attachMagic(magic);
Object.assign(window, { __magic: magic });
// 弓（PBI-26a。層 swWeapon）: 押し続けで引き絞り、離して 1 本放つ。着弾は combat のヒット数・hit イベントに数える
const bow = new BowShot(scene, player, standing);
combat.attachBow(bow);
Object.assign(window, { __bow: bow });
// 爆発（PBI-28a1。層 swWeapon）: 魔法・弓の弾の着弾点で炸裂し、半径内の敵全員へ距離で減衰したダメージを与える
const blast = new Blast(standing);
combat.attachBlast(blast);
Object.assign(window, { __blast: blast });
// レーザー（PBI-27a。層 swWeapon）: 押し続けで照射し、向きを変えると薙ぐ。当たりは combat のヒット数・hit イベントに数える
const laser = new LaserSweep(scene, player, standing);
combat.attachLaser(laser);
Object.assign(window, { __laser: laser });
// 雷撃（PBI-30a1。層 swWeapon）: 押して離すと狙った地点へ雷が落ちる。当たりは combat のヒット数・hit イベントに数える
const lightning = new LightningStrike(player, standing);
combat.attachLightning(lightning);
const hud = createHud(app);

// --- 敵タップで攻撃（PBI-39b。層 tapAttack）: 敵をタップ/クリックするとその敵へ向き直って振る。狙った敵は combat.targetEnemy ---
const tapAttack = new TapAttack(scene, camera, renderer.domElement, standing);
/** PBI-09a2: 再生中だけ、録画の pointerdown が選んだ敵に差し替える（undefined = いつもどおり判定） */
let pickOverride: string | null | undefined;
input.setPicker((x, y) => (pickOverride !== undefined ? pickOverride : tapAttack.pick(x, y)?.id ?? null));
const enemyById = (id: string | null) => (id === null ? null : standing.find((e) => e.id === id) ?? null);
Object.assign(window, { __tapAttack: tapAttack, __combat: combat });

// freezeFx: スモーク撮影用に火花の時間を止める（ゲームには影響しない）
const debug = { hits: 0, swings: 0, sparks: 0, trail: 0, stoppedSteps: 0, flashing: 0, displaced: 0, deformed: 0, shake: 0, zoom: 0, aiApproach: 0, aiTelegraph: 0, aiAttack: 0, playerHits: 0, playerFlashing: 0, damageNumbers: 0, combo: 0, comboBreaks: 0, weapon: currentWeapon().id, attackStep: 0, attackArc: 0, attackFacing: 0, hitShape: '', weaponLength: 0, trailOuter: 0, trailReach: 0, trailTwin: 0, beat: 0, freezeFx: false, power: 1, charge: 0, hitStopSwing: 0, pushed: 0, bodyFacing: 0, turnTicks: -1, momentumSpeed: 0, momentumStep: 0, tick: 0, hurtCount: 0, hurtTick: -1, hurtStunned: 0, hurtInvuln: 0, hurtPushed: 0, hurtLean: 0, hurtLeanPeak: 0, hp: 0, defState: 'idle', evades: 0, guards: 0, defCancels: 0, defBuffered: 0, defCancelTicks: -1, swingStartTick: -1, swingEndTick: -1, hurtCancels: 0, pauseSwingTicks: 0, simPaused: false, justEvades: 0, justTick: -1, justLead: -1, evadeInvulnTicks: 0, evadeInvuln: 0, evadeDodged: 0, slowSteps: 0, timeScale: 1, ghosts: 0, bounces: 0, bounceAngle: -1, bounceEnemy: '', guardBlocked: 0, stepBudget: -1, pauseAtTick: -1, defJudgeTicks: -1, defJudge: '', evadeTick: -1, bounceTick: -1, playerHitTick: -1, slowHitStopSteps: 0, parries: 0, parryTick: -1, parryLead: -1, parryWindow: 0, counterSwings: 0, counterHits: 0, parrySlowSteps: 0, lastHitDamage: 0, lastHitBase: 0, lastHitTarget: '', slamSideCam: 0 };

// --- 層1: 攻撃フィードバック（層 swHit が ON のときだけ反応） ---
const hitStop = new HitStop();
const sparks = new HitSparks(scene);
Object.assign(window, { __hitSparks: sparks });
// PBI-17a2: 鞭のしなりの見た目が出ている間は汎用の軌跡を止める（先端の短い残像だけにする）
const trail = new SwordTrail(scene, player.swordPivot, () => player.weaponModel, () => combat.thrustReach, 0, () => !whipFx.active);
// 二刀（PBI-16a）の 2 本目の刃の軌跡: model.twin の角度だけずらした帯（twin のない武器では出ない）
const twinTrail = new SwordTrail(scene, player.swordPivot, () => player.weaponModel, () => null,
  THREE.MathUtils.degToRad(TWIN.twin.angleDeg), () => !!player.weaponModel.twin);
// ハンマー縦叩きつけの見せ方（PBI-53。層 swWeapon の部品: 縦の軌跡・影/予兆円）
const slamFx = new SlamFx(scene, player.swordPivot, () => player.weaponModel, () => combat.slamPreview, () => combat.weaponId);
(window as unknown as { __slamFx: typeof slamFx }).__slamFx = slamFx;
// 鞭のしなりの見た目（PBI-17a2。層 swWeapon）: 節が判定と同じ遅れで追う曲線 + 先端の光・短い残像
const whipFx = new WhipFx(scene, player.swordPivot, () => player.sword, () => combat.whipPose);
(window as unknown as { __whipFx: typeof whipFx }).__whipFx = whipFx;
// 鞭の絡む線と巻き付いた輪（PBI-17b3。層 swWeapon）: 手元（武器の回転軸）から引き寄せ中の敵まで。17b2 の拘束も target に渡して流用する
const whipTether = new WhipTether(scene, (out) => player.swordPivot.getWorldPosition(out));
Object.assign(window, { __whipTether: whipTether });
// 拘束の印（PBI-17b4。層 swWeapon の部品）: 拘束中の敵の足元の輪。
const whipHoldMark = new WhipHoldMark(scene);
Object.assign(window, { __whipHoldMark: whipHoldMark });
(window as unknown as { __camera: THREE.PerspectiveCamera }).__camera = camera; // PBI-53b smoke: 軌跡・影・予兆円の画面上の位置を出す
const sfx = new Sfx();
(window as unknown as { __sfx: typeof sfx }).__sfx = sfx;
// 層 swDefense（PBI-51）: 受けた瞬間の火花/閃光・音、実被弾のヒットストップ
const guardFx = new GuardFx(scene, sfx, () => player.position);
Object.assign(window, { __guardFx: guardFx });
const enemyParryFx = new EnemyParryFx(scene, sfx); // PBI-80b
Object.assign(window, { __enemyParryFx: enemyParryFx });

// --- 層2: 被弾リアクション（層 swHit が ON のときだけ反応） ---
// AI ON 中は敵の位置を AI が持つので、層2 OFF でも初期位置へ戻さない（ノックバックだけ止める）
const reaction = new HitReaction(enemies, (id) => (id === player.id ? player.position : undefined), (): boolean => ai.enabled,
  (id) => (id === player.id ? combat.attackFacing : undefined));
(window as unknown as { __reaction: typeof reaction }).__reaction = reaction;

// --- 層0: 敵の簡易 AI（既定 OFF。ノックバック・よろめき中は動かさず、予兆/攻撃を中断する） ---
// 攻撃が当たるとプレイヤーを短く発光させる（体力処理なし。剣は光らせない）
const playerHitFlash = new PlayerHitFlash(player.body.materials);
new PlayerSilhouette(player); // PBI-73f: 層 swCamera
// 層 swDefense（PBI-41a）: ON なら当たった時にのけぞり・点滅・操作不能・HP 表示。無敵中は当たらない。OFF = S016（発光だけ）
const hurt = new PlayerHurt(player, app, player.body);
/** シミュレーション step の通し番号（被弾 tick の記録用） */
let tick = 0;
/** 振りの開始/終了 tick の記録用（smoke。PBI-49） */
let wasSwinging = false;
let lastSwingCount = 0;
/** 敵の攻撃の的（PBI-69b）。今は全員プレイヤー */
const playerTarget: AttackTarget = { position: player.position, body: PLAYER.radius - ENEMIES.radius };
/** 層 enemyBattle（PBI-69d）: 敵が 2 陣営に分かれて戦う。戦闘中はプレイヤーを狙わない。OFF = 全員がプレイヤーを狙う */
const battle: EnemyBattle = new EnemyBattle(enemies, {
  aiOn: () => ai.enabled,
  stateOf: (id) => ai.stateOf(id),
  restart: () => { life.reset(); reaction.clear(); enemyStun.reset(); ai.restart(); },
  interruptAll: () => ai.interruptAll(),
  strike: (id, dx, dz) => reaction.push(id, dx, dz, ENEMY_BATTLE.push.speed, ENEMY_BATTLE.push.maxDistance, true),
  facingOf: (id) => ai.facingOf(id),
  swingLog: (id) => ai.swingLog(id),
  alive: (e) => life.isAlive(e.id),
  step: () => update(LOOP.fixedDt),
});
Object.assign(window, { __battle: battle });
/** 敵が自分で動けない間（倒れている・ノックバック・ひるみ・硬直・拘束） */
const enemyBusy = (id: string): boolean => !life.isAlive(id) || reaction.isKnockedBack(id) || reaction.isStaggered(id) || guardBounce.isStunned(id) || parry.isStunned(id) || combat.isPinned(id) || enemyStun.isStunned(id);
const ai: EnemyAI = new EnemyAI(enemies, (e, state) => (battle.active ? battle.targetOf(e, state) : playerTarget), {
  hesitate: () => battle.hesitate(),
  turnSpeed: () => battle.turnSpeed(),
  timing: () => battle.timing(),
  tuned: (enemy) => battle.tuned(enemy),
  playerSwing: () => (battle.active ? null : combat.meleeSwing), // PBI-80a
  defendSeed: () => battle.defendSeed,
  isBusy: (id): boolean => enemyBusy(id),
  onAttackHit: (enemy, target, step) => {
    if (target.enemy) { battle.record(enemy, target.enemy, step); return; }
    playerHitFlash.trigger();
    // PBI-51: 実被弾のヒットストップ（層 swDefense。スローとの重なりは JUST_EVADE の規則 = ヒットストップ中はスロー時計停止）
    hitStop.add(guardFx.hurtHitStopSteps);
    // PBI-49: のけぞりに入ったら振り途中の攻撃をその step で止める（層 swDefense OFF なら hit は false で S017 と同じ）
    if (hurt.hit(enemy.root.position, tick) && PLAYER_HURT.interruptSwing && combat.isSwinging) { combat.cancel(); debug.hurtCancels++; }
  },
  canHit: (enemy, target): boolean => {
    if (target.enemy) { // 敵同士: 受け流し（PBI-80b。層 enemyDefend）だけ。弾かれた側は押されてひるむ
      if (!ai.deflect(target.enemy.id, enemy.id)) return true;
      const [a, b] = [enemy.root.position, target.enemy.root.position];
      const { recoil } = ENEMY_DEFEND.parry;
      reaction.push(enemy.id, a.x - b.x, a.z - b.z, recoil.speed, recoil.maxDistance, true);
      enemyParryFx.trigger(b, a, false);
      return false;
    }
    if (hurt.invulnerable) return false;
    // PBI-44: ガード中に正面（見た目より広い角度）から受けたら当たらず、敵を弾く（層 swDefense）
    // PBI-43: 当たる瞬間の窓内に防御入力していればパリィ（層 swDefense。弾きより優先 = B-44）
    if (parry.tryParry(enemy)) { guardFx.trigger('parry', enemy.root.position); return false; }
    if (guardBounce.tryBlock(enemy)) { guardFx.trigger('guardBounce', enemy.root.position); return false; }
    // PBI-45: 押し続け溜めの最中なら吸収（のけぞらない）して溜め段階を進め、返し技を構える（層 swDefense）。PBI-81: 返し技の振り始め〜着弾も受ける
    if (chargeCounter.tryAbsorb(enemy)) { guardFx.trigger('chargeCounter', enemy.root.position); return false; }
    // PBI-42: 回避の無敵中は当たらない（層 swDefense）
    if (justEvade.invulnerable) { justEvade.blocked(); return false; }
    return true;
  },
});
(window as unknown as { __ai: typeof ai }).__ai = ai;
const enemyBodies = new EnemyBodies(enemies, ai, enemyBusy, (id) => enemyStun.isFrozen(id)); // PBI-74c: 層 swModel
Object.assign(window, { __hurt: hurt });
// 層 swDefense（PBI-41b）: プレイヤー状態 idle/attack/evade/guard/hurt と防御入力（PC: Shift+攻撃、スマホ: 右下の防御ボタン）。OFF = 防御入力なし
const defense = new Defense(player, combat, () => hurt.stunned, () => tick);
input.setDefenseEnabled(() => layers.isOn('swDefense'));
Object.assign(window, { __defense: defense });
// 層 swJump（PBI-10a1）: ジャンプ（F / ジャンプボタン）。空中は横移動だけ（攻撃・防御の入力は捨てる。攻撃は急降下に使う）。敵の攻撃の当たりは跳んだ高さを見ない。OFF = 跳ばない
const jump = new Jump(scene, player);
const slamStop = new JumpSlamStop();
const slamSink = new JumpSlamSink();
const slamRing = new JumpSlamRing(scene);
/** 層 swJump（PBI-19b4）: 急降下の間、着地面に当たりの範囲の円（見た目だけ） */
const slamTelegraph = new JumpSlamTelegraph(scene, jump, player);
input.setJumpEnabled(() => jump.on);
/** 跳べるか: 攻撃中・被弾中・防御中（判定待ち含む）・突撃中は跳べない */
const canJump = (): boolean => !combat.isSwinging && !hurt.stunned && !defense.busy && !spearCharge.charging && !greatswordCharge.charging;
Object.assign(window, { __jump: jump, __slamStop: slamStop, __slamSink: slamSink, __slamRing: slamRing, __slamTelegraph: slamTelegraph });
// PBI-19a2: 急降下の着地で足元の敵に当てる。止め・のけぞり・音などは他の攻撃と同じ hit イベントで動く
// 層 swJump（PBI-19b1）: 当たった着地だけ、叩き始めた高さに応じた止めを足す（ヒットの層の止めとは別。当たり・ダメージ・着地点は変えない）
// 層 swJump（PBI-19b3。層 swCamera も）: 当たりの有無を問わず、叩き始めた高さに応じてカメラを沈ませる（見た目だけ）
// 層 swJump（PBI-19b2）: 当たりの有無を問わず、着地点（着地面の高さ）に当たりの半径まで広がる輪を出す（見た目だけ）
jump.onSlamLand = () => { hitStop.beginAttack(); slamStop.land(jump.slamDrop, combat.slamHit(), (steps) => hitStop.add(steps)); slamSink.land(jump.slamDrop); slamRing.land(player.position.x, player.position.y, player.position.z); };
/** 先行入力（PBI-10a2）: 覚えたジャンプと、空中で押してまだ poll されていない押しを捨てる（武器切替・リセット・blur。層 swJump の OFF は jump.reset が捨てる） */
const forgetJump = (): void => { jump.forget(); if (jump.airborne) input.dropJump(); };
window.addEventListener('blur', forgetJump);
onWeaponChange(forgetJump);
// 層 swJump（PBI-19a1）: 武器切替で急降下をやめる。空中で押してまだ poll されていない攻撃も捨てる（切替後の武器で急降下しない）
onWeaponChange(() => { jump.cancelSlam(); if (jump.airborne && jump.on) input.dropAttack(); });
// 層 swDefense（PBI-42）: 回避の無敵（見た目より長い）・すり抜け・ジャスト回避（スロー + 残像）
const justEvade = new JustEvade(scene, player.body, () => player.position, () => tick);
let lastEvades = 0;
/** 高低差で届かない敵の攻撃（PBI-75b2b）は避ける相手に数えない */
const levelThreats = (): EnemyThreat[] => ai.threats().filter((t) => enemies.some((e) => e.id === t.enemyId && meleeLevel(e.root.position, player.position)));
Object.assign(window, { __justEvade: justEvade });
// 層 swDefense（PBI-44）: ガードで受けると被弾せず（削りなし）、敵が大きくのけぞる + 弾きのヒットストップ
/** 雷撃の硬直（PBI-30a2。層 swWeapon） */
const enemyStun = new EnemyStun((id) => reaction.halt(id));
const guardBounce = new GuardBounce(scene, () => player.position, () => player.facing, () => defense.state === 'guard',
  (id, dx, dz, speed, maxDist) => reaction.push(id, dx, dz, speed, maxDist), (steps) => hitStop.add(steps), () => tick);
Object.assign(window, { __guardBounce: guardBounce });
// 層 swDefense（PBI-43）: 当たる瞬間の窓内の防御入力でパリィ → 敵がよろめき、ヒットストップ + スロー、反撃猶予中の振りは吸着・必中・ダメージ倍率
const parry = new Parry(scene, () => player.position, () => defense.lastPressTick, () => tick, () => combat.swings,
  (id, dx, dz, speed, maxDist) => reaction.push(id, dx, dz, speed, maxDist), (steps) => hitStop.add(steps));
// 層 swDefense（PBI-45）: 押し続け溜め中の被弾を吸収して溜め段階を進め、離すと返し技（範囲・威力増、受けた敵へ吸着・必中）。OFF = 37 の溜めのみ
const chargeCounter = new ChargeCounter(combat, () => player.position, (steps) => hitStop.add(steps), () => playerHitFlash.trigger(),
  (id) => ai.threats().some((t) => t.enemyId === id && t.phase === 'attack'));
Object.assign(window, { __chargeCounter: chargeCounter });
// 層 swWeapon（PBI-40b）: 猶予内のヒット数で振りが段階強化（軌跡の太さ・ノックバック、締め技はダメージ・範囲も）。OFF = 倍率 1
const hitStreak = new HitStreak(player.id, () => combat.isSwinging);
Object.assign(window, { __hitStreak: hitStreak, __trail: trail });
combat.damageScale = (id) => parry.damageScale(id) * chargeCounter.damageScale() * hitStreak.damageMul;
combat.forceHit = (id) => parry.forceHit(id) || chargeCounter.forceHit(id);
// PBI-80b: 敵がプレイヤーの振りを受け流す（層 enemyDefend）。当たりの代わりに、止め・火花・音で弾かれたと分かる
combat.deflected = (e, key) => {
  if (!ai.deflect(e.id, player.id, key)) return false;
  hitStop.add(ENEMY_DEFEND.parry.hitStopSteps);
  enemyParryFx.trigger(e.root.position, player.position, true);
  return true;
};
combat.rangeScale = () => chargeCounter.rangeScale() * hitStreak.rangeMul;
combat.swingMotion = (weaponId, step) => hitStreak.finisherMotion(weaponId, step);
reaction.knockbackScale = (id) => (id === player.id ? hitStreak.knockbackMul : 1);
reaction.pinned = (id) => combat.isPinned(id); // PBI-17b2: 鞭の拘束・固定中はノックバックで動かさない（層 swWeapon OFF なら常に false）
trail.style = twinTrail.style = () => ({ widthMul: hitStreak.trailWidthMul, color: hitStreak.trailColor });
combat.swingAim = () => chargeCounter.swingAim();
onHit((h) => { if (h.attackerId === player.id) { debug.lastHitDamage = h.damage; debug.lastHitBase = combat.baseDamage; debug.lastHitTarget = h.targetId; } });
Object.assign(window, { __parry: parry });
// 層 swWeapon（PBI-46）: 地面の長押し（スマホ: 右半分の攻撃域より上 / PC: 右クリック長押し）でその点へ突進し、進路の敵を左右へ弾く。槍だけ。OFF = S013
const chargeDeps: ConstructorParameters<typeof SpearCharge>[1] = {
  aimCamera: () => view.aimCamera, canvas: renderer.domElement, enemies: standing, playerPos: () => player.position,
  getFacing: () => player.facing, setFacing: (a) => { player.facing = a; },
  canStart: () => !jump.airborne && !combat.isSwinging && !hurt.stunned && (!defense.on || defense.state === 'idle'),
  stepOut: (p, prev) => jump.stepOut(p, prev), groundUnder: (p) => jump.groundUnder(p),
  push: (id, dx, dz, speed, maxDist) => reaction.push(id, dx, dz, speed, maxDist),
  hitStop: (steps) => { if (hitFeedbackParts.isOn('hitStop')) hitStop.add(steps); },
  onTap: () => input.queueAttack(),
  onHit: (e, damage) => combat.registerExternalHit(e, damage),
};
const spearCharge = new SpearCharge(scene, chargeDeps);
// 層 swWeapon（PBI-47）: 槍の突撃と同じ入力・突進で、進路の敵を串刺しにして到達点まで運び、切り上げて打ち上げる。大剣だけ。OFF = S013
const greatswordCharge = new SpearCharge(scene, chargeDeps, GREATSWORD_MODE);
input.setGroundClaim((e) => spearCharge.claim(e) || greatswordCharge.claim(e));
// PBI-46b: 槍の突撃の見せ方（層 swWeapon の部品 chargeStance / chargeDust。大剣の突撃には付けない）
const spearChargeFx = new SpearChargeFx(scene, player.root, spearCharge);
// PBI-47b: 大剣の突撃の見せ方（層 swWeapon の部品 gcUpperArc / gcAirMark / gcLaunchLift）
const greatswordChargeFx = new GreatswordChargeFx(scene, greatswordCharge, camera);
Object.assign(window, { __spearCharge: spearCharge, __greatswordCharge: greatswordCharge, __spearChargeFx: spearChargeFx, __greatswordChargeFx: greatswordChargeFx });
// テスト用: 槍の突きが遠い敵に届くかを smoke で確かめる（向きと敵位置）
Object.assign(window, { __player: player, __enemies: enemies });
Object.assign(window, { __enemyBody: (i: number) => ({ size: bodySizeOf(enemies[i]), ...bodyOf(enemies[i]) }) }); // PBI-69a smoke
// 層 propSway（PBI-08a1）: 敵の初期配置の周りの草むら。振りの軌跡から届く距離以内の草が振りの向きに倒れて戻る（見た目だけ）
const propSway = new PropSway(scene, player, enemies, () => combat.sweeping);
Object.assign(window, { __propSway: propSway });
// 層 propHang（PBI-08a2）: プレイヤーの初期位置の周りの吊り下げランタン。刃が当たると大きく、風圧だけなら小さく振り子として揺れる（見た目だけ）
const propHang = new PropHang(scene, player, player.position.clone(), () => combat.sweeping, () => jump.slamming);
Object.assign(window, { __propHang: propHang });
// PBI-08a4: 急降下のまま着地した tick に、着弾点（足元）と落差を吊り下げ物へ渡す
const slamLandHang = jump.onSlamLand;
jump.onSlamLand = () => { slamLandHang(); propHang.slamLand(player.position.x, player.position.y, player.position.z, jump.slamDrop); };
// 層 propRoll（PBI-08b1）: プレイヤーの初期位置の周りの樽・木箱。刃が当たると振りの向きに押されて転がり/滑り、摩擦で止まる（見た目だけ）
const propRoll = new PropRoll(scene, player, player.position.clone(), () => combat.sweeping, () => combat.weaponId, standing); // PBI-08b3: 敵・プレイヤーと押し合う（樽だけが動く）
Object.assign(window, { __propRoll: propRoll });

// --- 層3a: カメラシェイク（swCamera 層が ON のときだけ反応） ---
const shake = new CameraShake(camera);
(window as unknown as { __shake: typeof shake }).__shake = shake;
// 魔法連射の見た目（PBI-18b。層 swWeapon）: 溜め段階の光の粒・発射反動・着弾の小ヒットストップと火花
const magicFx = new MagicFx(scene, magic, player, shake, (steps) => hitStop.add(steps));
Object.assign(window, { __magicFx: magicFx });
// 弓の見た目と手応え（PBI-26b。層 swWeapon）: 弦の張りと照準の収束・反動・距離で大きくなる着弾
const bowFx = new BowFx(scene, camera, bow, player, shake, (steps) => hitStop.add(steps),
  (id, dx, dz, speed, maxDist) => {
    // PBI-66: 同じ矢の爆風の押しの方が遠くへ動くなら、そちらを残す（足さない。着弾の向きも爆風のまま）
    const scale = reaction.knockbackScale(player.id);
    const b = blast.directPush;
    if (b && HitReaction.pushReach(b.speed * scale, b.maxDist) >= HitReaction.pushReach(speed * scale, maxDist)) return;
    reaction.push(id, dx, dz, speed * scale, maxDist);
  });
Object.assign(window, { __bowFx: bowFx });
// 爆発の見た目（PBI-28b。層 swWeapon）
const blastFx = new BlastFx(scene, blast, standing, () => [...magic.flights, ...bow.flights]);
Object.assign(window, { __blastFx: blastFx });
// 爆風の外向きの押し（PBI-28a2。層 swWeapon）
blast.push = (id, dx, dz, speed, maxDist) => reaction.push(id, dx, dz, speed * reaction.knockbackScale(player.id), maxDist);
// レーザーの手応え（PBI-27b。層 swWeapon）: 当たりごとの小ヒットストップ（1 照射で上限あり）と火花。見た目（PBI-27c）: 太さの脈動と地面の焦げ跡
const laserFx = new LaserFx(scene, laser, player.position, (steps) => hitStop.add(steps));
Object.assign(window, { __laserFx: laserFx });
// 雷撃の見た目と手応え（PBI-30a1。層 swWeapon）: 狙いの輪・稲妻・広がる輪・止め
const lightningFx = new LightningFx(scene, lightning, shake, (steps) => hitStop.add(steps));
Object.assign(window, { __lightning: lightning, __lightningFx: lightningFx });
const flashLand = lightning.onLand;
// 雷撃の連鎖（PBI-30b。層 swWeapon）: 当たった敵から近い敵へ順に飛ぶ。当たりごとにヒット数・止め・硬直を付ける
const lightningChain = new LightningChain(standing);
const lightningChainFx = new LightningChainFx(scene, lightningChain, (steps) => hitStop.add(steps));
lightningChain.onHit = (k) => { combat.chainHit(k.to.enemy, k.damage); lightningChainFx.hit(k); enemyStun.hit(k.to.enemy, k.ratio); };
lightning.onLand = (s, targets) => { flashLand(s, targets); for (const e of targets) enemyStun.hit(e, s.ratio); lightningChain.start(s, targets); };
Object.assign(window, { __lightningChain: lightningChain, __lightningChainFx: lightningChainFx });
const enemyStunFx = new EnemyStunFx(scene, enemies, enemyStun);
Object.assign(window, { __enemyStun: enemyStun, __enemyStunFx: enemyStunFx });
// --- 層4: カメラアングル（前半）ヒット時の微ズーム（swCamera 層が ON のときだけ） ---
const zoom = new CameraZoom(camera, () => (combat.dashStep && view.mode === 'overhead' ? Math.max(0, 1 - view.settle / CAMERA_ZOOM.dashLag) : 1));
// --- 層4: カメラアングル（後半）俯瞰 / 寄りの視点切替（swCamera 層が ON のときだけ。OFF で S011 の視点へ即戻す） ---
const view = new CameraView(camera, () => player.position, (pos, quat) => shake.setBase(pos, quat), () => {
  const dash = combat.dashAhead(CAMERA_VIEW.edge.rush.dashLeadSec); // PBI-83 直し: 二刀の突進斬りも、着く点へ先に向かう
  return dash ? { ...spearCharge.endOf(player.position, dash.dx, dash.dz, dash.distance, dash.started), running: true, aimed: false, pad: CAMERA_VIEW.edge.rush.dashPad, started: dash.started } : spearCharge.rushTo(CAMERA_VIEW.edge.rush.leadSec);
});
Object.assign(window, { __cameraView: view, __swingRadius: SWING.radius });

// --- ハンマー衝撃波（swWeapon 層が ON のときだけ。振り終わりの着弾から輪が広がり、届いた敵を押す） ---
const shockwave = new Shockwave(scene, standing, () => player.position, (id, dx, dz, speed, maxDist) => reaction.push(id, dx, dz, speed, maxDist),
  (id, dx, dz, speed, maxDist) => reaction.outruns(id, dx, dz, speed, maxDist));
(window as unknown as { __shockwave: typeof shockwave }).__shockwave = shockwave;

// --- 層3b: UI フィードバック（層 swHit が ON のときだけ。ダメージ数字は見た目用で体力処理なし） ---
// パネルより先に DOM へ足す（パネルのボタンが数字より手前に来るように）
const damageNumbers = new DamageNumbers(app, camera, () => player.position);
// コンボ表示（層 swHit）: 左上に連続ヒット数と猶予バー
const combo = new ComboCounter(app);
// 武器切替（PC: Q キー、スマホ: 左上のボタン）。振っていなければ即メッシュを作り直す（振り中は次の振り始めで追いつく）
createWeaponSwitcher(app);
createViewSwitcher(app, view);
const defenseButton = createDefenseButton(app);
input.bindDefenseButton(defenseButton.el);
input.bindJumpButton(createJumpButton(app));
onWeaponChange((w) => { if (!combat.isSwinging) player.setWeaponModel(w.model); });
let lastRender = performance.now();
/** 固定クロック（PBI-52。smoke の計測用）: 1 フレーム = fixedDt。演出の realDt も fixedDt */
const fixedClock = new URLSearchParams(window.location.search).get(LOOP.fixedClockUrlKey) === '1';
if (fixedClock) damageNumbers.seed(DAMAGE_NUMBERS.fixedClockSeed); // PBI-61: smoke で数字を回ごとに一致させる
/** PBI-55c: smoke の tick 送り専用。fixedClock と併用時だけ、通常フレームでは時間を進めない（__smokeRaf でだけ進む） */
const smokeHold = fixedClock && new URLSearchParams(window.location.search).get(LOOP.smokeHoldUrlKey) === '1';
/** PBI-55c: smoke の毎フレーム監視（__smokeEach）。同期フレーム送りでも取りこぼさないよう render の最後で呼ぶ */
const smokeEach = new Set<() => void>();
/** のけぞりの傾きの最大値（被弾ごとに測り直す。描画で拾うので smoke が後から読んでも同じ値） */
let leanPeakCount = 0;
let pendingAttack = false;
/** ヒットストップ中に溜めた攻撃入力の狙い（敵タップ） */
let pendingTarget: string | null = null;
(window as unknown as { __gfl: typeof debug }).__gfl = debug;
(window as unknown as { __smokeTicks: typeof SMOKE_TICKS }).__smokeTicks = SMOKE_TICKS; // PBI-55a: smoke の tick 送り
(window as unknown as { __smokeRun: typeof SMOKE_RUN }).__smokeRun = SMOKE_RUN; // PBI-55b: smoke の並行本数・所要時間の目安

/** 層 swHit（PBI-82a）: 敵の体力。プレイヤーの攻撃だけで減り、尽きたら倒れて消え、数秒後に元の配置へ戻る。パネルより先に作る（URL の反映で敵 AI の切替が呼ぶ）。とどめの演出は defeatFx（PBI-82b） */
const life: EnemyLife = new EnemyLife(enemies, standing, {
  playerId: player.id,
  playerPos: () => player.position,
  inAir: (e) => enemyFeet.falling(e) || spearCharge.isAirborne(e) || greatswordCharge.isAirborne(e),
  stand: (e) => { enemyFeet.stand(e); enemyBodies.placed(e); },
  onDown: (e) => {
    for (const c of [combat, spearCharge, greatswordCharge, tapAttack]) c.forget(e);
    for (const c of [guardBounce, parry, chargeCounter, enemyStun]) c.forget(e.id);
    ai.interrupt(e.id);
    reaction.release(e.id);
    syncSilhouettes();
  },
  onReturn: (e, signal) => { ai.interrupt(e.id); syncSilhouettes(); if (signal) defeatFx.back(e); },
  onShatter: (e, dx, dz, angle) => defeatFx.shatter(e, dx, dz, angle),
});
Object.assign(window, { __life: life });

// 切替パネル（テスト用に window.__layers も公開）。label のない部品はボタンを出さず URL だけ。value は URL 共有用
const onOff = (on: boolean): string => (on ? URL_SHARE.on : URL_SHARE.off);
const layerPanelBox = createLayerPanel(app, [{
  id: 'enemyAI',
  label: () => (ai.enabled ? ENEMY_AI.labels.on : ENEMY_AI.labels.off),
  onClick: () => { ai.toggle(); if (!ai.enabled) { life.reset(); playerHitFlash.clear(); hurt.reset(); justEvade.reset(); guardBounce.reset(); parry.reset(); enemyStun.reset(); chargeCounter.reset(); guardFx.clear(); forgetJump(); } },
  value: () => onOff(ai.enabled),
}, { // PBI-75d1a: ステージの種類。地形が ON の間だけボタンを出す（URL は OFF でも効く）
  id: STAGE.urlKey,
  label: () => KIND.label,
  onClick: nextStage,
  value: stageId,
  shown: stageOn,
}, ...hitFeedbackParts.ids().map((p) => ({
  id: p,
  onClick: () => hitFeedbackParts.toggle(p),
  value: () => onOff(hitFeedbackParts.partOn(p)),
})), ...slamFx.ids().map((p) => ({
  id: p,
  onClick: () => slamFx.toggle(p),
  value: () => onOff(slamFx.partOn(p)),
})), ...spearChargeFx.ids().map((p) => ({
  id: p,
  onClick: () => spearChargeFx.toggle(p),
  value: () => onOff(spearChargeFx.partOn(p)),
})), ...greatswordChargeFx.ids().map((p) => ({
  id: p,
  onClick: () => greatswordChargeFx.toggle(p),
  value: () => onOff(greatswordChargeFx.partOn(p)),
})), {
  id: 'hitStopMode',
  onClick: () => hitStop.toggleMode(),
  value: () => hitStop.mode,
}, {
  id: 'comboClock',
  onClick: () => combo.toggleClock(),
  value: () => combo.clock,
}, {
  id: 'knockback',
  onClick: () => reaction.toggleKnockback(),
  value: () => onOff(reaction.knockbackOn),
}, {
  id: 'hitFlash',
  onClick: () => reaction.toggleFlash(),
  value: () => onOff(reaction.flashOn),
}, {
  id: 'squash',
  onClick: () => reaction.toggleSquash(),
  value: () => onOff(reaction.squashOn),
}, {
  id: 'stagger',
  onClick: () => reaction.toggleStagger(),
  value: () => onOff(reaction.staggerOn),
}], [{ id: WEAPON.urlKey, value: () => currentWeapon().id, onClick: () => { cycleWeapon(); } },
  { id: CAMERA_VIEW.urlKey, value: () => view.mode, onClick: () => view.toggle() }]);
player.body.act = makePlayerAct({ player, combat, jump, defense, bowFx, charges: [spearCharge, greatswordCharge], spearChargeFx });
startBodyModels(); // PBI-74a: 層 swModel（URL を反映した後）
/** PBI-75c1: 敵を崖の面から離し、地面に置く・落とす。運んでいる敵か自分が面に当たった突撃はそこで終える */
const enemyFeet = new EnemyFeet(enemies, (e) => spearCharge.isAirborne(e) || greatswordCharge.isAirborne(e),
  (e, dx, dz) => { for (const c of [spearCharge, greatswordCharge]) if (c.carries(e)) c.hitWall(dx, dz); },
  (e) => spearCharge.draggedFrom(e) ?? greatswordCharge.draggedFrom(e));
jump.onWall = (dx, dz) => { spearCharge.hitWall(dx, dz); greatswordCharge.hitWall(dx, dz); };
/** PBI-75a1: 打ち上げの途中でない敵の足元を地面の高さに置く */
const settleEnemies = (): void => {
  enemyFeet.place();
};
startStage(scene, [floor, grid], () => { jump.snap(); settleEnemies(); for (const p of [propSway, propHang, propRoll]) p.settle(); }, () => {
  const after = [jump.restage(), enemyFeet.restage(), propRoll.restage(), restageDrapes()]; // PBI-75d1a: 種類の切替（体を先に、貼った見た目を最後に）
  return () => { for (const f of after) f(); propSway.settle(); propHang.settle(); };
});
const syncSilhouettes = startEnemySilhouettes(enemies, (e) => life.isAlive(e.id)); // PBI-75e2b2: 層 swCamera // PBI-75a1: 層 swStage（URL を反映した後）
const splash = new Splash(scene, player, enemies); // PBI-75e1a2: 浅瀬のしぶき（地形と体の置き直しの後）
const mudSplash = new MudSplash(scene, player, enemies); // PBI-75e1b2: ぬかるみの泥はね
Object.assign(window, { __splash: splash, __mudSplash: mudSplash });
Object.assign(window, { __stage: { height: stageHeight, drawn: drawnHeight, settleEnemies, get waves() { return KIND.waves; }, get cliffs() { return KIND.cliffs; }, get rocks() { return KIND.rocks; }, get trees() { return trees(); }, get solids() { return solids(); }, get slow() { return KIND.slow; }, pace: groundPace, kind: stageId, set: setStage, feet: enemyFeet } }); // smoke: 足元・火花と地面の差を見る（drawn = 描いた三角形の面）
(window as unknown as { __hitStop: typeof hitStop }).__hitStop = hitStop;
// PBI-73c2: 武器切替で変わる手応えの値（読むだけ。smoke が各武器の既定になっているかを見る）
Object.assign(window, { __weaponFeel: () => ({
  hitStopFirst: HIT_STOP.firstHitSteps, hitStopMax: HIT_STOP.maxStepsPerSwing, shakeTrauma: CAMERA_SHAKE.traumaPerHit,
  knockbackSpeed: KNOCKBACK.speed, knockbackForward: KNOCKBACK.forwardBias,
}) });
(window as unknown as { __layers: typeof layers }).__layers = layers;
Object.assign(window, { __switches: { list: switches, of: LAYER_SWITCH, except: Object.keys(LAYER_DEFAULT.except) } }); // PBI-73b1: smoke が区分の漏れ・重複を見る
(window as unknown as { __hitFeedbackParts: typeof hitFeedbackParts }).__hitFeedbackParts = hitFeedbackParts;

/** 被弾の操作不能中（層 swDefense）: 移動と新しい攻撃入力を捨てる。押し続け（attackHeld）は通す（溜めの離しで暴発させない） */
const stunFilter = (s: InputState): InputState => (hurt.stunned ? { ...s, moveX: 0, moveY: 0, attackPressed: false, attackTarget: null } : s);
// PBI-20a2: 自分の入力以外で動かされている間（のけぞり・回避・突撃）。層 moveAccel の倍率をこの間は掛けない
const forcedMove = (): boolean => hurt.stunned || defense.state === 'evade' || spearCharge.charging || greatswordCharge.charging;

// PBI-68a: ゲームパッド（未接続なら何もしない）。step の頭で読み、ボタンはキーボードの同じキーとして出す
const pad = new PadInput(input, app);
Object.assign(window, { __pad: pad, __padTuning: GAMEPAD, __input: input });
// PBI-68b2: Back/− で層パネルを開き、十字キーと A で操作する（開いている間はゲームに入力を渡さない）
pad.panel = new PadPanelNav(layerPanelBox);
Object.assign(window, { __padNav: pad.panel }); // smoke: 偽パッドで不感帯を変えて確かめる
// パッドの振動（PBI-68b1。層 swHit）: ヒット・ヒットストップの始まり・叩きつけの着地でパッドを震わせる（読むだけ。未接続・非対応なら呼ばない）
// PBI-09a1 比較モード（入力の録画）: 入力を tick ごとのスナップショットにまとめる（パネル内の操作は録らない）。ボタンと書き出し/読み込みは切替の列
const inPanel = (t: EventTarget | null) => t instanceof Node && layerPanelBox.contains(t);
// PBI-09b1 比較モード: URL に B の構成（COMPARE.urlKey）があれば B の iframe を作り、毎 tick 同じ入力で並走させる（InputTape・InputReplay より先に作る = 表示切替キーを先に受ける）
const urlQuery = () => (window as unknown as { __urlState: { query: () => string } }).__urlState.query();
const cmp = new CompareSim(app, urlQuery(), (id) => weaponLayerDefault(currentWeapon(), id as LayerId));
const tape = new InputTape(input, renderer.domElement, inPanel, (x, y) => tapAttack.pick(x, y)?.id ?? null);
tape.feeding = cmp.active;
/** PBI-72: 比較 OFF（URL に cmp= がない）では tick・描画ごとの比較の処理を呼ばない（比較 ON は読み込み直しで URL に載る = その時だけ B を用意する） */
const cmpOn = cmp.active;
if (cmpOn) {
  // PBI-09b2: 分割の出入りで A の描画領域が変わる → A のキャンバス・カメラの縦横比を合わせ直す。ラベルの A の構成名は今の層から
  cmp.onLayout = resize;
  cmp.nameA = () => configName(new Set(layers.ids().filter((id) => layers.isOn(id))));
  // PBI-09b3: 共有 URL・録画のクエリに B の構成を載せ、A の層の変化でもアドレスバーを合わせる（B の変化は CompareSim）
  layerEditor.setQueryExtra((q) => cmp.withB(q));
  layers.subscribe(() => cmp.syncUrl());
  // PBI-75d1a: ステージの種類は両方の構成で同じにする
  watchStage(() => () => { cmp.b?.setStage(stageId()); cmp.syncUrl(); });
}
// PBI-09a2 比較モード（決定的な再生）: 録画開始と再生は読み込み直して同じ初期状態から。再生中はライブ入力を止め、tick ごとに録画の入力を流す
const replay = new InputReplay(input, renderer.domElement, inPanel, (id) => { pickOverride = id; });
const switchList = layerPanelBox.querySelector<HTMLElement>('[data-panel="layers"]')!;
const recordPanel = createRecordPanel(tape, replay, switchList, () => tick, urlQuery);
cmp.mountButtons(switchList, layerPanelBox, urlQuery, layerEditor);
switchList.appendChild(recordPanel.io);
// 録画・再生・比較の読み込み直しでは見た目のばらつき（ダメージ数字・火花）も同じ種から
if (recordPanel.mode || cmp.active || isCompareB) { damageNumbers.seed(INPUT_TAPE.seed); sparks.seed(INPUT_TAPE.seed); enemyParryFx.seed(INPUT_TAPE.seed); }
/** 録画中・再生中の tick ごとの状態（その tick の入力を流す直前 = 前の tick の結果）。smoke が録画と再生の一致を見る */
const replayTrace: number[][] = [];
const traceState = (): number[] => [tick, player.position.x, player.position.y, player.position.z, combat.hits, hurt.hp,
  ...enemies.flatMap((e) => [e.root.position.x, e.root.position.z])];
Object.assign(window, { __tape: tape, __replay: replay, __replayTrace: replayTrace, __cmp: cmp });
/** PBI-09b1: B 側で毎 tick の状態を記録するか（A が録画中・再生中の tick だけ。A が tick ごとに渡す） */
let cmpTraceOn = false;
const rumble = new PadRumble(() => pad.current(), () => hitStop.remainingSteps);
const slamLand = jump.onSlamLand;
jump.onSlamLand = () => { slamLand(); rumble.request('land'); };
Object.assign(window, { __padRumble: rumble });

// PBI-75b3: 坂で埋まる武器を持ち上げる（見た目だけ）。描画の始めに足し、次の tick の始めに戻す
const playerLift = new WeaponLift(() => ({ root: player.root, pivot: player.swordPivot, mesh: player.sword }));
const stanceLift = new WeaponLift(() => ({ root: player.root, pivot: spearChargeFx.stance, mesh: spearChargeFx.spear, run: true }));
const lifts = [playerLift, ...enemies.map((e) => new WeaponLift(() => (life.isAlive(e.id) ? ai.liftableOf(e.id) : null)))];
trail.tilt = twinTrail.tilt = () => playerLift.tilt;

const update = (dt: number): void => {
    for (const l of lifts) l.remove();
    if (!replay.playing) pad.update(); // 再生中はライブのパッドを読まない（移動は録画の p を入れる）
    if (!isCompareB) rumble.update(); // B（比較モード）はパッドを震わせない
    // ヒットストップ中: 'all' はシミュレーション全体を止める（入力も溜めたまま次の step へ）。
    // 'keepMove' はプレイヤー移動だけ進め、攻撃（斬撃）と敵は止める。攻撃入力は停止明けまで保留する。
    // smoke 撮影用: pauseSwingTicks > 0 なら振り始めからその tick 数でシミュレーションを止める（描画は続く）。既定 0 = 止めない
    // smoke 用（PBI-50）: stepBudget >= 0 なら残りの数だけ step を進める（1 step ずつ入力を確かめる）。pauseAtTick に達したら止めて描画の時間も止める（同 tick の ON/OFF スクショ）
    if (debug.simPaused) return;
    if (cmpOn && !cmp.ready) return; // PBI-09b1: 比較中は B の読み込みが終わるまで tick を進めない（A・B とも tick 1 から）
    if (debug.stepBudget >= 0) { if (debug.stepBudget === 0) return; debug.stepBudget--; }
    if (debug.pauseAtTick >= 0 && tick >= debug.pauseAtTick) { debug.simPaused = true; debug.freezeFx = true; return; }
    tick++;
    debug.tick = tick;
    const traceOn = tape.recording || (replay.playing && replay.index < replay.length);
    if (isCompareB ? cmpTraceOn : traceOn) replayTrace.push(traceState());
    const captured = tape.capture(); // PBI-09a1: この tick までに届いた入力を 1 tick 分として切り出す（録画中だけ積む）
    const played = replay.step(); // PBI-09a2: 再生中ならこの tick の入力を流す（録画の capture と同じ位置）
    if (cmpOn) cmp.step(played ?? captured, traceOn); // PBI-09b1: A がこの tick に受けた入力で B も 1 tick 進める
    if (replay.playing && replay.index % INPUT_TAPE.playPaintEvery === 0) recordPanel.paint();
    if (hitStop.consume()) {
      // ヒットストップ中はコンボ猶予（ゲーム時間）を進めない
      debug.stoppedSteps++;
      // スロー中に止めた step（規則 JUST_EVADE.pauseSlowOnHitStop / hitStopRealSpeed の確認用。PBI-50）
      if (justEvade.slowing) debug.slowHitStopSteps++;
      justEvade.onHitStopStep();
      parry.onHitStopStep();
      if (hitStop.mode === 'all') return;
      const s = defense.capture(jump.filter(stunFilter(input.poll())));
      player.update(dt, s, forcedMove(), jump.airborne);
      jump.update(dt, s, canJump() && !pendingAttack); // 移動と同じく停止中も進める
      jump.settle();
      life.settle(); // 停止中の着地の叩きつけで倒した分
      player.body.step(dt, player.vx, player.vz, player.pace.scale);
      splash.step(dt);
      mudSplash.step(dt);
      slamTelegraph.sync();
      pendingAttack ||= s.attackPressed && !jump.slamQueued; // 同時押しの攻撃は急降下に使った
      if (s.attackPressed) pendingTarget = s.attackTarget;
      return;
    }
    combo.tickGame(dt, debug.freezeFx);
    hitStreak.tickGame(dt, debug.freezeFx);
    const raw = jump.filter(stunFilter(input.poll()));
    if (hurt.stunned) { pendingAttack = false; pendingTarget = null; }
    // 防御中/判定待ちはヒットストップ中に溜めた攻撃入力も防御のバッファへ回す（攻撃と防御は排他）
    const state = defense.update(dt, defense.on && pendingAttack ? { ...raw, attackPressed: true, attackTarget: raw.attackPressed ? raw.attackTarget : pendingTarget } : raw);
    if (defense.on) { pendingAttack = false; pendingTarget = null; }
    if (defense.evades !== lastEvades) { lastEvades = defense.evades; debug.evadeTick = tick; if (justEvade.onEvadeStart(levelThreats())) guardFx.trigger('justEvade'); }
    // PBI-46: 突撃中は移動・新しい攻撃入力を捨てる（層 swWeapon OFF なら charging は常に false）
    const charging = spearCharge.charging || greatswordCharge.charging;
    player.update(dt, charging ? { ...state, moveX: 0, moveY: 0 } : state, forcedMove(), jump.airborne);
    jump.update(dt, state, canJump());
    spearCharge.updateSim(dt);
    greatswordCharge.updateSim(dt);
    if (!charging && !jump.airborne && (state.attackPressed || pendingAttack)) {
      // PBI-43: 反撃猶予中で狙いがなければパリィした敵へ吸着（層 swDefense OFF なら counterTarget は null）
      const target = enemyById(state.attackPressed ? state.attackTarget : pendingTarget) ?? parry.counterTarget;
      if (target) tapAttack.showMarker(target);
      combat.tryStart(target);
    }
    pendingAttack = false;
    pendingTarget = null;
    blast.updateSim(dt); // PBI-28a2: combat より先（炸裂した tick は進めない）。ヒットストップ中は呼ばれない
    blastFx.updateSim(dt); // PBI-28b: 同じ tick の輪の半径を写す
    lightningFx.updateSim(dt); // PBI-30a1: 前の tick までに落ちた分を進めてから、この tick の雷を落とす
    lightningChainFx.updateSim(dt); // PBI-30b: 連鎖も、この tick に落ちる雷より先に進める
    lightningChain.updateSim();
    lightning.updateSim();
    combat.update(dt, state.attackHeld);
    life.settle(); // PBI-82a: この tick のプレイヤーの当たりが出そろった後
    shockwave.updateSim(dt);
    slamSink.updateSim(dt);
    slamRing.updateSim(dt);
    reaction.updateSim(dt);
    hurt.updateSim(dt);
    jump.settle(); // PBI-10a3: プレイヤーの移動を全部済ませた後に 1 回だけ（段差の押し戻し・縁からの落下）
    slamTelegraph.sync();
    battle.beforeAi();
    ai.update(dt);
    battle.afterAi();
    defeatFx.updateSim(dt);
    life.lower();
    life.fly(dt);
    if (stageOn()) enemyFeet.step(dt); // PBI-75a1: 敵の移動（押し・運び・歩き）を全部済ませた後に 1 回
    life.step(dt);
    splash.step(dt); // PBI-75e1a2: 移動を全部済ませた後（見た目だけ）
    mudSplash.step(dt);
    justEvade.updateSim();
    guardBounce.updateSim(dt);
    enemyStun.updateSim(dt);
    enemyStunFx.updateSim();
    parry.updateSim(dt);
    chargeCounter.updateSim();
    player.body.step(dt, player.vx, player.vz, player.pace.scale); // PBI-74a: 待機・歩きの姿勢（見た目だけ）
    enemyBodies.step(dt); // PBI-74c
    propSway.updateSim(dt); // PBI-08a1: combat・移動の後の刃の位置で草を倒す（見た目だけ）
    propHang.updateSim(dt); // PBI-08a2: 同じ刃の位置で吊り下げ物を押す（見た目だけ）
    propRoll.updateSim(dt); // PBI-08b1: 同じ刃の位置で樽・木箱を押す（見た目だけ）
    if (combat.swings !== lastSwingCount) { lastSwingCount = combat.swings; debug.swingStartTick = tick; }
    if (wasSwinging && !combat.isSwinging) debug.swingEndTick = tick;
    wasSwinging = combat.isSwinging;
    if (debug.pauseSwingTicks > 0 && combat.isSwinging && tick - debug.swingStartTick >= debug.pauseSwingTicks) debug.simPaused = true;
    debug.defCancelTicks = defense.lastCancelTicks;
    debug.defJudgeTicks = defense.lastJudgeTicks;
    debug.defJudge = defense.lastJudge;
    debug.bounceTick = guardBounce.lastTick;
    if (ai.playerHits !== debug.playerHits) debug.playerHitTick = tick;
    debug.hurtCount = hurt.count;
    debug.hurtTick = hurt.lastTick;
    debug.hurtStunned = hurt.stunned ? 1 : 0;
    debug.hurtInvuln = hurt.invulnerable ? 1 : 0;
    debug.hurtPushed = hurt.maxTraveled;
    debug.hp = hurt.on ? hurt.hp : 0;
    debug.defState = defense.state;
    debug.evades = defense.evades;
    debug.guards = defense.guards;
    debug.defCancels = defense.cancels;
    debug.defBuffered = defense.bufferedAttacks;
    debug.justEvades = justEvade.justs;
    debug.justTick = justEvade.lastJustTick;
    debug.justLead = justEvade.lastJustLead;
    debug.evadeInvulnTicks = justEvade.lastInvulnTicks;
    debug.evadeInvuln = justEvade.invulnerable ? 1 : 0;
    debug.evadeDodged = justEvade.dodged;
    debug.slowSteps = justEvade.slowSteps;
    debug.bounces = guardBounce.bounces;
    debug.bounceAngle = guardBounce.lastAngleDeg;
    debug.bounceEnemy = guardBounce.lastEnemy;
    debug.guardBlocked = guardBounce.blockedTicks;
    debug.parries = parry.parries;
    debug.parryTick = parry.lastTick;
    debug.parryLead = parry.lastLeadTicks;
    debug.parryWindow = parry.windowTicks;
    debug.counterSwings = parry.counterSwings;
    debug.counterHits = parry.counterHits;
    debug.parrySlowSteps = parry.slowSteps;
    debug.aiApproach = ai.count('approach');
    debug.aiTelegraph = ai.count('telegraph');
    debug.aiAttack = ai.count('attack');
    debug.playerHits = ai.playerHits;
    debug.displaced = reaction.displaced;
    debug.deformed = reaction.deformed;
    debug.hits = combat.hits;
    debug.beat = combat.beat;
    debug.swings = combat.swings;
    debug.weapon = currentWeapon().id;
    debug.attackStep = combat.stepIndex;
    debug.attackArc = combat.stepArc;
    debug.hitShape = combat.hitShapeKind;
    debug.attackFacing = combat.attackFacing;
    debug.bodyFacing = player.bodyFacing;
    debug.turnTicks = combat.lastTurnTicks;
    debug.momentumSpeed = combat.momentumSpeed;
    debug.momentumStep = combat.lastMomentumStep;
    debug.power = combat.power;
    debug.charge = combat.chargeRatio;
    debug.hitStopSwing = hitStop.lastSwingSteps;
    debug.pushed = reaction.maxTraveled;
    debug.weaponLength = (player.sword.geometry as THREE.BoxGeometry).parameters.width;
    hud.update(combat.hits);
};
const render = (_alpha: number, draw: boolean): void => {
    const now = performance.now();
    const realDt = fixedClock ? LOOP.fixedDt : Math.min((now - lastRender) / 1000, LOOP.fixedDt * LOOP.maxStepsPerFrame);
    lastRender = now;
    for (const l of lifts) l.apply();
    if (!debug.freezeFx) sparks.update(realDt);
    debug.sparks = sparks.active;
    splash.update(realDt, debug.freezeFx);
    mudSplash.update(realDt, debug.freezeFx);
    magicFx.update(realDt, debug.freezeFx);
    laserFx.update(realDt, debug.freezeFx);
    lightningFx.update(realDt, debug.freezeFx);
    lightningChainFx.update();
    enemyStunFx.update();
    whipFx.update(realDt, debug.freezeFx); // 汎用の軌跡より先（同じフレームで active を決める）
    whipTether.update(realDt, (combat.bindTarget ?? combat.heldTarget)?.root ?? null, debug.freezeFx, combat.holdState, bodyOf(combat.bindTarget ?? combat.heldTarget ?? enemies[0]));
    whipFx.hideBody(whipTether.active && WHIP_VISUAL.hideBodyWhileTethered); // PBI-17b4: 線を張っている間は本体を隠す
    whipHoldMark.update(combat.heldTarget?.root ?? null, combat.holdState, bodyOf(combat.heldTarget ?? enemies[0]).radius);
    bowFx.update(realDt, debug.freezeFx); // whipFx（仮の武器メッシュの表示を毎フレーム決める）より後
    blastFx.update(realDt, debug.freezeFx);
    trail.update(realDt, debug.freezeFx);
    debug.trail = trail.active;
    twinTrail.update(realDt, debug.freezeFx);
    debug.trailTwin = twinTrail.active;
    slamFx.update(realDt, debug.freezeFx);
    spearChargeFx.update(realDt, debug.freezeFx);
    greatswordChargeFx.update(realDt, debug.freezeFx);
    stanceLift.apply(); // 構えの角度は spearChargeFx が毎回決める
    player.body.refresh(); // PBI-74b: 武器の見た目が決まった後に手を合わせる
    enemyBodies.refresh();
    debug.trailOuter = trail.outerRadius;
    debug.trailReach = trail.lineReach;
    tapAttack.update(realDt, debug.freezeFx);
    reaction.updateFx(realDt, debug.freezeFx);
    debug.flashing = reaction.flashing;
    playerHitFlash.update(realDt, debug.freezeFx);
    debug.playerFlashing = playerHitFlash.active ? 1 : 0;
    hurt.updateFx(realDt, debug.freezeFx);
    const hitStopping = hitStop.active;
    justEvade.updateFx(realDt, debug.freezeFx, hitStopping);
    guardBounce.updateFx(realDt);
    parry.updateFx(realDt, debug.freezeFx);
    guardFx.update(realDt, debug.freezeFx);
    enemyParryFx.update(realDt, debug.freezeFx);
    defeatFx.update(realDt, debug.freezeFx);
    debug.timeScale = Math.min(justEvade.timeScale(hitStopping), parry.timeScale(hitStopping));
    debug.ghosts = justEvade.ghostCount;
    jump.updateFx();
    slamTelegraph.sync();
    defenseButton.update(defense.on, defense.state, defense.holdProgress);
    debug.hurtLean = hurt.lean;
    if (hurt.count !== leanPeakCount) { leanPeakCount = hurt.count; debug.hurtLeanPeak = 0; }
    debug.hurtLeanPeak = Math.max(debug.hurtLeanPeak, hurt.lean);
    slamFx.removeCamera(camera);
    shockwave.removeCamera(camera);
    slamSink.removeCamera(camera);
    view.update(realDt);
    shake.update(realDt);
    debug.shake = shake.amount;
    shockwave.applyCamera(camera);
    slamSink.applyCamera(camera);
    slamFx.applyCamera(camera);
    debug.slamSideCam = slamFx.sideCamAmount;
    zoom.update(realDt, debug.freezeFx);
    fadeLeaves(scene, camera, player.position, standing, realDt); // カメラが決まった後
    debug.zoom = zoom.amount;
    damageNumbers.update(realDt, debug.freezeFx);
    debug.damageNumbers = damageNumbers.active;
    combo.update(realDt, debug.freezeFx);
    debug.combo = combo.visible;
    debug.comboBreaks = combo.breaks;
    updateDrapes(); // PBI-75b1a: 地面に貼る見た目を起伏に沿わせる（位置と形が全部決まった後）
    if (draw && !(cmpOn && cmp.showingB)) renderer.render(scene, camera); // 比較中に B を全面に表示している間は A を描かない（分割は両方描く）
    else { scene.updateMatrixWorld(); camera.updateMatrixWorld(); } // 描画を省くフレームでも行列は render と同じく更新する
    if (cmpOn) cmp.render(draw); // PBI-09b1: B の見た目（火花・カメラなど）も A の描画フレームごとに進める
    smokeEach.forEach((f) => f());
};
// PBI-82b: とどめの手応え。最後に作る（three.js は物を作るたびに Math.random を使うので、先に作ると敵 AI の初めの待ち時間が変わり、前の版と毎 tick 比べられない）
const defeatFx = new DefeatFx(scene, enemies, hitStop, sfx);
Object.assign(window, { __defeatFx: defeatFx });
const loop = startLoop({
  update,
  render,
  timeScale: () => Math.min(justEvade.timeScale(hitStop.active), parry.timeScale(hitStop.active)),
  fixedClock,
  // PBI-09b1: B（比較モード）は自分のループで時間を進めない（A の tick と描画フレームで進む）
  hold: smokeHold || isCompareB,
  draw: isCompareB ? () => {} : !cmpOn ? () => renderer.render(scene, camera) : () => { if (!cmp.showingB) renderer.render(scene, camera); if (cmp.drawB) cmp.b?.draw(); },
});
// PBI-09b1: B 側の口。A から渡された入力を録画の再生と同じ道（InputReplay）で流す。層パネルは A のものを上に出すので隠す
if (isCompareB) {
  const feed: Recording = { v: INPUT_TAPE.formatVersion, startTick: 0, q: '', frames: [] };
  replay.start(feed);
  layerPanelBox.style.display = 'none';
  const b: CompareB = {
    step: (frame, trace) => { feed.frames.push(frame); cmpTraceOn = trace; update(LOOP.fixedDt); },
    render: (draw) => render(0, draw),
    draw: () => renderer.render(scene, camera),
    trace: replayTrace,
    setStage: (id) => setStage(id as StageId),
    visible: false,
    isOn: (id) => layers.isOn(id as LayerId),
    toggle: (id) => { layers.toggle(id as LayerId); markLayerTouched(id as LayerId); },
    onLayer: null,
  };
  layers.subscribe((id) => b.onLayer?.(id));
  Object.assign(window, { __cmpB: b });
}
// PBI-55b: smoke の tick 送り。固定クロック時だけ window.__smokeRaf(fn) を出す。requestAnimationFrame の代わりに呼ぶと、
// 1 フレーム（描画なし）を同期で進めてから fn を呼ぶ。rAF 1 回 = 1 フレームの順序（ゲーム → fn）は同じで、壁時計を待たない
if (fixedClock) {
  // PBI-55c: fn をフレーム（通常・同期とも）ごとに呼ぶ。fn が false を返したら外す
  (window as unknown as { __smokeEach: (fn: () => boolean | void) => void }).__smokeEach = (fn) => {
    const w = () => { if (fn() === false) smokeEach.delete(w); };
    smokeEach.add(w);
  };
  let queue: FrameRequestCallback[] = [];
  let driving = false;
  (window as unknown as { __smokeRaf: (fn: FrameRequestCallback) => void }).__smokeRaf = (fn) => {
    queue.push(fn);
    if (driving) return;
    driving = true;
    try {
      for (let n = 0; queue.length && n < SMOKE_TICKS.syncFrameMax; n++) {
        const fns = queue;
        queue = [];
        loop.stepFrame();
        const now = performance.now();
        fns.forEach((f) => f(now));
      }
      // 上限に達した残りは通常の rAF へ戻す（止まらないループで固まらないように）
      queue.forEach((f) => requestAnimationFrame(f));
      queue = [];
    } finally {
      driving = false;
    }
  };
}
