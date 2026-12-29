// プレイヤー: 移動と向き。武器のメッシュ（起動時の武器の model）はここで持ち、回転は combat が決める。
// 武器を切り替えたら setWeaponModel でメッシュの寸法・色を作り直す（振りの途中は combat が振り終わりまで待つ）。
import * as THREE from 'three';
import { MOMENTUM, MOVE_ACCEL as A, PLAYER, PLAYER_MOTION, PLAYER_RIG } from '../tuning';
import { layers } from '../engine/layers';
import { currentWeapon } from '../weapons';
import type { InputState } from '../engine/input';
import type { WeaponModel } from '../weapons/types';
import { BodyLook } from './bodyLook';
import { makeCapsule } from './capsule';
import { Pace } from './pace';
import { disposeWeaponMesh, makeWeaponMesh } from './weaponMesh';

export class Player {
  readonly id = 'player';
  readonly root: THREE.Group;
  /** 体の見た目（カプセルか、層 swModel のモデル。PBI-74a） */
  readonly body: BodyLook;
  /** 剣の回転軸（rotation.y が剣の角度。0 = +X、反時計回り。rotation.z = 仰角、叩きつけだけ使う） */
  readonly swordPivot = new THREE.Group();
  sword: THREE.Mesh;
  /** 今のメッシュの元になった見た目 */
  private model: WeaponModel;
  /** 今表示している武器の見た目（切替は振り終わりまで遅れることがある） */
  get weaponModel(): WeaponModel {
    return this.model;
  }
  /** 向き（ラジアン。0 = +X、反時計回り＝画面上方向が +π/2） */
  facing = PLAYER.initialFacing;
  /**
   * 体の向き（PBI-36b）。層 momentumLink OFF なら常に facing と同じ。ON なら攻撃中は combat が攻撃の向きへ回す（turnBodyTo）。
   */
  bodyFacing = PLAYER.initialFacing;
  /** combat が体の向きを持っている間 true（その間 update は bodyFacing を facing に合わせない） */
  bodyHeld = false;
  /** 直前の update の移動速度（ワールド m/s。z は画面下が +） */
  vx = 0;
  vz = 0;
  /** PBI-20a1（層 moveAccel）: 速度の倍率（0..1）と、最後に入力があった時の入力（減速中はこの向きで滑る） */
  moveScale = 0;
  /** 足元の地面の移動の倍率（PBI-75d1b） */
  readonly pace = new Pace();
  private lastMoveX = 0;
  private lastMoveY = 0;
  /** 体の向きの目印（層 momentumLink ON の時だけ見える） */
  private readonly bodyPivot = new THREE.Group();

  constructor() {
    this.root = makeCapsule(PLAYER);
    this.body = new BodyLook(this.root, { rig: PLAYER_RIG, motion: PLAYER_MOTION });
    this.model = currentWeapon().model;
    this.sword = makeWeaponMesh(this.model);
    this.swordPivot.position.y = this.model.height;
    // 向き（y）の後に仰角（z。ハンマーの縦の叩きつけ PBI-38b）を掛ける。z = 0 なら従来どおり水平
    this.swordPivot.rotation.order = 'YZX';
    this.swordPivot.add(this.sword);
    this.swordPivot.visible = false;
    this.root.add(this.swordPivot);
    const n = MOMENTUM.nose;
    const nose = new THREE.Mesh(new THREE.BoxGeometry(n.size, n.size, n.size), new THREE.MeshStandardMaterial({ color: n.color }));
    nose.position.set(n.forward, n.height, 0);
    this.bodyPivot.add(nose);
    this.bodyPivot.visible = false;
    this.root.add(this.bodyPivot);
    this.body.capsuleOnly.push(nose);
    this.body.face(this.bodyFacing);
  }

  /** 体の向き（モデルと目印）を bodyFacing に合わせる（数学平面の角度 = rotation.y） */
  private syncBody(): void {
    this.bodyPivot.visible = layers.isOn('momentumLink');
    this.bodyPivot.rotation.y = this.bodyFacing;
    this.body.face(this.bodyFacing);
  }

  /** 体の向きを a にする（combat が攻撃中に回す） */
  setBodyFacing(a: number): void {
    this.bodyFacing = a;
    this.syncBody();
  }

  /** 頭のメッシュ（なければ null） */
  private get head(): THREE.Mesh | null {
    return (this.sword.getObjectByName('head') as THREE.Mesh | undefined) ?? null;
  }

  private readonly tmpColor = new THREE.Color();

  /** 溜めの見た目（0..1。1 = 溜め切り）。model.charge と head がある武器だけ変わる */
  setCharge(r: number): void {
    const c = this.model.charge;
    const head = this.head;
    if (!c || !head || !this.model.head) return;
    const mat = head.material as THREE.MeshStandardMaterial;
    if (r >= 1) mat.color.setHex(c.fullColor);
    else mat.color.setHex(this.model.head.color).lerp(this.tmpColor.setHex(c.chargeColor), r);
    mat.emissive.copy(mat.color);
    mat.emissiveIntensity = r * c.emissiveMax;
    head.scale.setScalar(1 + r * c.grow);
  }

  /** 武器の見た目を差し替える（同じ model なら何もしない）。古いメッシュは破棄する */
  setWeaponModel(m: WeaponModel): void {
    if (m === this.model) return;
    this.model = m;
    this.swordPivot.remove(this.sword);
    disposeWeaponMesh(this.sword);
    this.sword = makeWeaponMesh(m);
    this.swordPivot.position.y = m.height;
    this.swordPivot.add(this.sword);
  }

  /** 突きの伸び: 武器メッシュを回転軸から前へ d だけずらす（0 で元の位置） */
  setThrust(d: number): void {
    this.sword.position.x = this.model.handleOffset + this.model.length / 2 + d;
  }

  get position(): THREE.Vector3 {
    return this.root.position;
  }

  /** PBI-20a1: 1 tick 後の速度の倍率。今の倍率から進み u を逆算して dt / 時間 だけ進める（MOVE_ACCEL の式） */
  static nextScale(m: number, moving: boolean, dt: number): number {
    if (moving) {
      if (A.accelTime <= 0) return 1;
      const u = 1 - Math.pow(1 - m, 1 / A.accelCurve) + dt / A.accelTime;
      return u >= 1 - A.epsilon ? 1 : 1 - Math.pow(1 - u, A.accelCurve);
    }
    if (A.decelTime <= 0) return 0;
    const u = 1 - Math.pow(m, 1 / A.decelCurve) + dt / A.decelTime;
    return u >= 1 - A.epsilon ? 0 : Math.pow(1 - u, A.decelCurve);
  }

  /**
   * 入力に従って移動する。moveY(+) は画面上方向 = ワールド -Z。
   * forced = のけぞり・突撃・回避など自分の入力以外で動かされている間（PBI-20a2）。層 moveAccel ON ならその間は倍率を掛けず（滑らない）倍率 0 に戻し、明けたら 0 から立ち上げる。OFF には効かない（入力は呼び出し側で 0 にしてある）
   * airborne = 跳んでいる・落ちている間（足元の倍率を踏み切りのまま保つ。PBI-75d1b）
   */
  update(dt: number, input: InputState, forced = false, airborne = false): void {
    const p = this.root.position;
    const speed = PLAYER.speed * this.pace.step(p.x, p.z, airborne);
    const moving = input.moveX !== 0 || input.moveY !== 0;
    if (moving) { this.lastMoveX = input.moveX; this.lastMoveY = input.moveY; }
    if (layers.isOn('moveAccel') && forced) {
      this.moveScale = 0;
      this.vx = 0;
      this.vz = 0;
    } else if (layers.isOn('moveAccel')) {
      this.moveScale = Player.nextScale(this.moveScale, moving, dt);
      this.vx = this.lastMoveX * speed * this.moveScale;
      this.vz = -this.lastMoveY * speed * this.moveScale;
    } else {
      // OFF = 入力そのまま（以前と同じ）。倍率は ON にした瞬間に途切れないよう今の状態へ合わせる
      this.moveScale = moving ? 1 : 0;
      this.vx = input.moveX * speed;
      this.vz = -input.moveY * speed;
    }
    p.x += this.vx * dt;
    p.z += this.vz * dt;
    if (Math.hypot(input.moveX, input.moveY) >= PLAYER.facingThreshold) {
      this.facing = Math.atan2(input.moveY, input.moveX);
    }
    if (!this.bodyHeld || !layers.isOn('momentumLink')) this.bodyFacing = this.facing;
    this.syncBody();
  }
}
