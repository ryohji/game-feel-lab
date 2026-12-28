// 武器と動作の姿勢（PBI-74b。層 swModel）: 今の武器の角度・位置を読み、胴のひねり → 踏み込み → 足の接地 → 腕、の順に骨組みへ足す。
// 武器の側は一切変えない。主の手は柄の握り位置へ 2 関節で伸ばし、肩から届かない分は胴を倒して踏み込む（体の見た目だけが動く）。
// step = 1 tick 進める状態、apply = 状態と今の武器から姿勢を付ける（何度呼んでもよい。描画の直前にも呼ぶ = 弓・杖の反動は描画ごとに動く）。
// 物を作ると乱数の列が変わるので、動いている間は three.js の Object3D・材質・形を作らない。
import * as THREE from 'three';
import type { ActionSpec, HoldSpec, PoseTable, SwingFamily } from '../tuning';
import type { Rig } from './rig';

/** 今見えている武器。位置と向きは root（足元）から見た値 */
export interface BodyWeapon {
  id: string;
  /** 回転軸の位置・柄の手元の端・柄の向き（長さ 1） */
  axis: THREE.Vector3;
  base: THREE.Vector3;
  dir: THREE.Vector3;
  /** 水平の向き（rad） */
  yaw: number;
  /** 叩きつけ・縦斬りの段か */
  slam: boolean;
  /** 突きで前へ伸びた距離 (m) */
  thrust: number;
  /** 弦をつまむ位置（柄の手元の端から dir へ測った距離。弓だけ） */
  string: number | null;
}
/** 予備動作（敵の予兆・プレイヤーの溜め。PBI-74d1）: 振りの系統と進み（0..1） */
export interface BodyWind { family: SwingFamily; ratio: number }

/** 振りの系統（PBI-74d1）: 叩きつけ / 突き / 一周（1 回転以上）/ 横薙ぎ */
export function swingFamily(m: { kind?: string; thrust?: number; arc: number }): SwingFamily {
  if (m.kind === 'slam') return 'slam';
  if ((m.thrust ?? 0) > 0) return 'thrust';
  return Math.abs(m.arc) > TAU - 1e-6 ? 'spin' : 'sweep';
}

/** 体の姿勢を決める今の状態（game/playerAct.ts・enemyBodies.ts が作る） */
export interface BodyAct {
  weapon: BodyWeapon | null;
  air: boolean;
  rising: boolean;
  /** 急降下攻撃中 */
  diving: boolean;
  guard: boolean;
  /** 回避・突撃の向き（ワールド x, z）。していなければ null */
  evade: { dx: number; dz: number } | null;
  dash: { dx: number; dz: number } | null;
  /** 予備動作の途中ならその系統と進み */
  wind: BodyWind | null;
  /** 武器を構えているだけか（待機・接近・予備動作。胸を ActionSpec.readyTurn までしかひねらない） */
  ready: boolean;
}

const ARM = ['arm', 'fore'] as const;
const RAD = THREE.MathUtils.DEG2RAD;
const TAU = Math.PI * 2;
const SIDES = ['R', 'L'] as const;
type Side = (typeof SIDES)[number];
const ONE = new THREE.Vector3(1, 1, 1);
const DOWN = new THREE.Vector3(0, -1, 0);
const { clamp } = THREE.MathUtils;
const toward = (v: number, goal: number, d: number): number => v + clamp(goal - v, -d, d);

export class BodyAction {
  /** 姿勢ごとの混ぜる割合（0..1） */
  readonly k: Record<'hold' | 'rise' | 'fall' | 'dive' | 'land' | 'guard' | 'evade' | 'dash' | 'ready', number> =
    { hold: 0, rise: 0, fall: 0, dive: 0, land: 0, guard: 0, evade: 0, dash: 0, ready: 0 };
  /** 胴の向き（体の正面から。rad。回転斬りでは 1 周ぶん回る） */
  turn = 0;
  /** turn のうち胸だけがひねる角度 (rad)。残りは腰から回る */
  private chest = 0;
  /** 武器をしまった時の turn と chest・戻し始めてからの時間・戻し切る時間 (s)。戻していなければ time = 0（PBI-74e2） */
  private readonly back = { turn: 0, chest: 0, t: 0, time: 0 };
  /** 予備動作の深さ（0..1）と系統。振り始めたら releaseTime で抜く */
  wind = 0;
  family: SwingFamily | null = null;
  private wasAir = false;
  private spec: HoldSpec | null = null;
  /** 直前の踏み込み: 足を開き胴を倒す向き・腰のずれ (m)・足を開く角度・胴を倒す角度 (rad)。武器を下ろした後に戻す元になる */
  private readonly stride = { dx: 1, dz: 0, x: 0, z: 0, legs: 0, lean: 0 };
  private readonly arms = new Map<string, THREE.Quaternion>();
  private armUsed: Record<Side, boolean> = { R: false, L: false };
  private readonly legs = new Map<string, THREE.Quaternion>();
  private readonly v = [0, 1, 2, 3, 4, 5].map(() => new THREE.Vector3());
  private readonly q = [0, 1, 2].map(() => new THREE.Quaternion());
  private readonly m = new THREE.Matrix4();
  private readonly grip = new THREE.Vector3();
  private readonly offGrip = new THREE.Vector3();
  private readonly shaft = new THREE.Vector3();

  constructor(private readonly a: ActionSpec) {
    for (const s of SIDES) for (const n of ['arm', 'fore']) this.arms.set(n + s, new THREE.Quaternion());
    for (const n of ['chest', 'thighR', 'thighL', 'shinR', 'shinL', 'footR', 'footL']) this.legs.set(n, new THREE.Quaternion());
  }

  /** 空中で足を浮かせる割合 */
  get air(): number {
    return this.wasAir ? Math.min(1, this.k.rise + this.k.fall + this.k.dive) : 0;
  }

  step(dt: number, act: BodyAct, facing: number): void {
    const { a, k } = this;
    const go = (name: keyof typeof this.k, on: boolean): void => { k[name] = toward(k[name], on ? 1 : 0, dt / (on ? a.inTime : a.outTime)); };
    go('hold', !!act.weapon);
    go('dive', act.diving);
    go('rise', act.air && act.rising && !act.diving);
    go('fall', act.air && !act.rising && !act.diving);
    go('guard', act.guard);
    go('evade', !!act.evade);
    go('dash', !!act.dash);
    go('ready', act.ready && !!act.weapon);
    if (this.wasAir && !act.air) k.land = 1;
    else k.land = act.air ? 0 : Math.max(0, k.land - dt / a.landTime);
    this.wasAir = act.air;
    const w = act.weapon;
    if (w) this.spec = a.holds[w.id] ?? null;
    let goal = w && this.spec ? w.yaw - facing + (this.spec.twist + (this.spec.thrustTwist ?? 0) * Math.max(0, w.thrust) + (w.slam ? (this.spec.raisedTwist ?? 0) * Math.max(0, w.dir.y) : 0)) * RAD : 0;
    // 予備動作: 進みに合わせて深め、系統ごとに胴をひねり足す。構えているだけの間は胸を正面の近くに保つ
    const deep = act.wind ? Math.pow(act.wind.ratio, a.windEase) : 0;
    if (act.wind) this.family = act.wind.family;
    this.wind = deep > 0 ? deep : Math.max(0, this.wind - dt / a.releaseTime);
    if (act.ready && a.readyTurn !== undefined) {
      goal = Math.atan2(Math.sin(goal), Math.cos(goal));
      goal = THREE.MathUtils.lerp(clamp(goal, -a.readyTurn * RAD, a.readyTurn * RAD), goal, deep);
    }
    if (act.wind) goal += (a.windups[act.wind.family]?.turn ?? 0) * RAD * deep;
    const lag = a.hipLag * RAD;
    if (!w && !act.wind) { this.unwind(dt); return; }
    this.back.time = 0;
    goal += TAU * Math.round((this.turn - goal) / TAU); // 近い方の回り方で追う
    // 敵が構えへ戻る時は武器の角度が 1 tick で変わるので、胴も一緒に戻す（遅れると刃が頭に重なる。PBI-74d2）
    const snap = act.ready && !act.wind && !!w && a.readyTurn !== undefined;
    this.turn = snap ? goal : toward(this.turn, goal, (w ? a.turnSpeed : a.returnSpeed) * RAD * dt);
    // 腰は胸の向きから hipLag まで遅れてついていく（正面へ戻る途中から構え直した時は、胸のひねりも turnSpeed で追いつく）
    const chest = clamp(this.turn, -lag, lag);
    this.chest = snap ? chest : toward(this.chest, chest, a.turnSpeed * RAD * dt);
  }

  /** 武器をしまった後: 胸と腰を同じ割合で正面へ戻す。どれだけ回っていても returnTime で戻し切る（PBI-74e2） */
  private unwind(dt: number): void {
    const { a, back: b } = this;
    if (b.time === 0) {
      if (this.turn === 0 && this.chest === 0) return;
      // 胸と腰の真ん中から見て近い方へ回る（別々に決めると胸と腰が逆へ回る）
      b.turn = this.turn - TAU * Math.round((this.turn - this.chest / 2) / TAU);
      b.chest = this.chest;
      b.t = 0;
      b.time = Math.min(a.returnTime, Math.max(Math.abs(b.turn), Math.abs(b.turn - b.chest)) / (a.returnSpeed * RAD));
    }
    b.t += dt;
    const left = b.t < b.time ? Math.pow(1 - b.t / b.time, a.returnEase) : 0;
    this.turn = b.turn * left;
    this.chest = b.chest * left;
    if (left === 0) b.time = 0;
  }

  /** 待機・歩きを足した後の骨組みに足す。facing = 体の向き、lift = 歩きで体が浮く高さ、walk = 走りの割合 */
  apply(rig: Rig, act: BodyAct, facing: number, lift: number, walk: number): void {
    const { a, k } = this;
    const w = act.weapon;
    const spec = this.spec;
    const hold = w ? 1 : k.hold;
    const mix = (t: PoseTable, x: number): void => { if (x > 0) rig.add(t, x); };
    let up = 0;
    if (spec) {
      mix(spec.pose, k.hold * (1 - walk)); // 走る間は足の運びを優先（膝を二重に曲げない）
      if (spec.carry && k.ready > 0) mix(spec.carry, k.hold * walk * k.ready);
      if (w?.slam) {
        up = Math.max(0, w.dir.y);
        mix(a.raised, up * (1 - walk)); mix(a.struck, (1 - up) * (1 - k.ready));
      }
    }
    // 動作の姿勢。沈んだまま振りかぶると頭上の柄に届かないので、振りかぶる間は抜く
    for (const n of ['rise', 'fall', 'dive', 'land', 'guard', 'evade'] as const) mix(a[n], k[n] * (1 - up));
    const windup = this.family && a.windups[this.family];
    if (windup) mix(windup.pose, this.wind);
    // 胴のひねり: 頭は正面を見ようとする
    rig.turn('hips', 0, this.turn - this.chest);
    rig.turn('chest', 0, this.chest);
    rig.turn('head', 0, -Math.sin(this.turn) * a.headTurn * RAD);

    if (!w && !act.evade && !act.dash && this.wind === 0 && Object.values(k).every((x) => x === 0)) { rig.ground(lift); return; }
    for (const [n, q] of this.legs) { const b = rig.bones.get(n); if (b) q.copy(b.quaternion); }
    const s = this.stride;
    const go = act.dash ?? act.evade;
    const c = Math.cos(facing); const sn = Math.sin(facing);
    if (go) { s.dx = go.dx * c - go.dz * sn; s.dz = go.dx * sn + go.dz * c; }
    const goK = act.dash ? k.dash : k.evade;
    const min = act.dash ? a.dashStride : a.evadeStride;
    if (w && spec) {
      this.toModel(this.grip.copy(w.base).addScaledVector(w.dir, spec.grip), c, sn);
      this.reach(rig, spec, w, up, facing, lift, go ? min.legs * RAD * goK * (1 - up) : 0, go ? min.lean * RAD * goK * (1 - up) : 0, (1 - Math.max(walk, a.raisedStand) * up) * (1 - walk * (1 - k.ready) * a.runClose));
    } else if (go) {
      s.x = s.z = 0; s.legs = min.legs * RAD; s.lean = min.lean * RAD;
      this.plant(rig, goK, lift);
    } else this.plant(rig, Math.max(hold, k.evade, k.dash), lift);

    for (const side of SIDES) {
      if (w && spec) {
        const main = side === spec.main;
        this.armUsed[side] = main || spec.off !== null;
        if (main) this.reachArm(rig, side, this.grip);
        else if (spec.off !== null) {
          this.reachArm(rig, side, this.offTarget(rig, side, spec, w, c, sn));
        }
      } else if (this.armUsed[side] && k.hold > 0) {
        for (const n of ARM) rig.bones.get(n + side)!.quaternion.slerp(this.arms.get(n + side)!, k.hold);
      }
    }
  }

  /** root から見た位置・向きを、体の向きで回した入れ物（rig.group）から見た値へ */
  private toModel(v: THREE.Vector3, c: number, s: number): THREE.Vector3 {
    return v.set(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
  }

  /** 主の手・添える手の肩が柄へ届くまで、踏み込みを足しながら腰をずらす。縦振りでは頭も柄から離す */
  private reach(rig: Rig, spec: HoldSpec, w: BodyWeapon, up: number, facing: number, lift: number, minLegs: number, minLean: number, open: number): void {
    const { a, stride: s } = this;
    const [shoulder] = this.v;
    const yaw = w.yaw - facing;
    const c = Math.cos(yaw); const sn = Math.sin(yaw);
    // 振りかぶり: 柄が体を突き抜けないよう、柄の横・後ろへ体を逃がす
    let x = (c * a.raisedShift[0] + sn * a.raisedShift[1]) * up;
    let z = (-sn * a.raisedShift[0] + c * a.raisedShift[1]) * up;
    const other: Side | null = spec.off ? (spec.main === 'R' ? 'L' : 'R') : null;
    const max = rig.armLength - a.armSlack;
    for (let i = 0; i < a.reachPasses; i++) {
      const shift = Math.hypot(x, z);
      s.x = x; s.z = z;
      if (shift > 0 && minLegs <= 0) { s.dx = x / shift; s.dz = z / shift; } // 突撃中は進む向きのまま
      s.legs = Math.max(minLegs, Math.asin(Math.min(1, shift / rig.legLength)));
      s.legs = Math.min(s.legs, a.maxLegs * RAD) * open; // 走りながら振りかぶる間は開かない（腰が落ちて頭上の柄に届かなくなる）
      s.lean = Math.max(minLean, Math.min(1, shift / a.leanAt) * (spec.lean ?? a.lean) * RAD * (1 - up));
      this.plant(rig, 1, lift);
      const x0 = x; const z0 = z;
      /** この pass で動いた分を足した肩から、target へ届くまで腰をずらす。ずらしたら true */
      const pull = (side: Side, target: THREE.Vector3, max: number): boolean => {
        this.jointAt(rig, `arm${side}`, shoulder);
        const dx = target.x - shoulder.x - (x - x0); const dy = target.y - shoulder.y; const dz = target.z - shoulder.z - (z - z0);
        const flat = Math.hypot(dx, dz);
        const over = flat - Math.sqrt(Math.max(0, max * max - dy * dy));
        if (over <= 0 || flat === 0) return false;
        x += (dx / flat) * over; z += (dz / flat) * over;
        return true;
      };
      // 後のものほど優先: 頭を縦振りの柄から離す → 添える手 → 主の手
      let moved = false;
      if (w.slam && a.headClear) {
        const [, , , head, near] = this.v;
        this.jointAt(rig, 'head', head).y += a.headClear.up;
        this.toModel(near.copy(w.base), Math.cos(facing), Math.sin(facing));
        this.toModel(this.shaft.copy(w.dir), Math.cos(facing), Math.sin(facing));
        near.addScaledVector(this.shaft, Math.max(0, head.dot(this.shaft) - near.dot(this.shaft)));
        head.sub(near);
        // 柄の縦の面から横へ（raisedShift と同じ側）
        const side = Math.sign(a.raisedShift[1]);
        const across = (head.x * sn + head.z * c) * side;
        const rest = head.lengthSq() - across * across;
        const need = Math.sqrt(Math.max(0, a.headClear.radius ** 2 - rest)) - across;
        if (rest < a.headClear.radius ** 2 && need > 0) { x += sn * side * need; z += c * side * need; moved = true; }
      }
      if (other) moved = pull(other, this.offTarget(rig, other, spec, w, Math.cos(facing), Math.sin(facing)), max + a.offSlack) || moved;
      moved = pull(spec.main, this.grip, max) || moved;
      if (!moved) return;
    }
    // 最後の足し込みは足の開きを変えずに腰だけ動かす
    s.x = x; s.z = z;
    this.plant(rig, 1, lift);
  }

  /** 踏み込みを k 倍して付け、低い方の足を地面に合わせる */
  private plant(rig: Rig, k: number, lift: number): void {
    const s = this.stride;
    const [, axis, side] = this.v;
    const [q, parent, inv] = this.q;
    for (const [n, base] of this.legs) rig.bones.get(n)?.quaternion.copy(base);
    const hips = rig.bones.get('hips')!;
    parent.copy(hips.quaternion);
    inv.copy(parent).invert();
    const turn = (name: string, x: number, z: number, angle: number): void => {
      const b = rig.bones.get(name);
      if (b) b.quaternion.premultiply(q.setFromAxisAngle(axis.set(x, 0, z), angle).premultiply(inv).multiply(parent));
    };
    // 踏み込む向きに近い側の足を前へ、反対の足を後ろへ
    side.set(0, 0, 1).applyQuaternion(parent);
    const lead = clamp((side.x * s.dx + side.z * s.dz) * this.a.leadSharp + this.a.leadBias, -1, 1);
    const legs = s.legs * k;
    turn('thighR', -s.dz, s.dx, legs * lead);
    turn('thighL', -s.dz, s.dx, -legs * lead);
    rig.turn(lead > 0 ? 'shinR' : 'shinL', -legs * Math.abs(lead) * this.a.frontKnee);
    turn('chest', s.dz, -s.dx, s.lean * k);
    hips.position.x = s.x * k;
    hips.position.z = s.z * k;
    const level = Math.min(1, legs * this.a.footLevel);
    if (level > 0) for (const d of SIDES) {
      const thigh = rig.bones.get(`thigh${d}`)!; const shin = rig.bones.get(`shin${d}`)!;
      inv.copy(parent).multiply(thigh.quaternion).multiply(shin.quaternion).invert();
      rig.bones.get(`foot${d}`)!.quaternion.slerp(q.copy(inv).multiply(parent), level);
    }
    rig.groundFeet(lift, this.air);
  }

  /** 関節の位置（rig.group から見た値） */
  private jointAt(rig: Rig, name: string, out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    for (let b: THREE.Object3D | null = rig.bones.get(name)!; b && (b as THREE.Bone).isBone; b = b.parent) out.applyQuaternion(b.quaternion).add(b.position);
    return out;
  }

  /** もう片方の手: 両手持ちは柄の範囲で一番近い所、弓は弦、二刀は 2 本目の柄 */
  private offTarget(rig: Rig, side: Side, spec: HoldSpec, w: BodyWeapon, c: number, s: number): THREE.Vector3 {
    const t = this.offGrip;
    if (spec.off === 'twin') return this.toModel(t.copy(w.axis).multiplyScalar(2).sub(w.base).addScaledVector(w.dir, -spec.grip), c, s);
    if (spec.off === 'string') return this.toModel(t.copy(w.base).addScaledVector(w.dir, w.string ?? 0), c, s);
    const [shoulder, base, dir] = this.v;
    const [from, to] = spec.off!;
    this.jointAt(rig, `arm${side}`, shoulder);
    this.toModel(base.copy(w.base), c, s);
    this.toModel(dir.copy(w.dir), c, s);
    return t.copy(base).addScaledVector(dir, clamp(shoulder.sub(base).dot(dir), from, to));
  }

  /** 肩とひじの 2 関節で、手の中心を target（rig.group から見た位置）へ。届かない時は伸ばし切る */
  private reachArm(rig: Rig, side: Side, target: THREE.Vector3): void {
    const arm = rig.bones.get(`arm${side}`)!; const fore = rig.bones.get(`fore${side}`)!;
    const chest = rig.bones.get('chest')!; const hips = rig.bones.get('hips')!;
    const [to, pole, elbow, down] = this.v.slice(2);
    const [q, inv] = this.q;
    const upper = rig.upperArm; const lower = rig.armLength - upper;
    // 胸から見た肩 → 手
    this.m.compose(hips.position, hips.quaternion, ONE).invert();
    to.copy(target).applyMatrix4(this.m).sub(chest.position).applyQuaternion(q.copy(chest.quaternion).invert()).sub(arm.position);
    const d = clamp(to.length(), Math.abs(upper - lower) + this.a.armSlack, upper + lower);
    to.normalize();
    const [px, py, pz] = this.a.elbow;
    pole.set(px, py, side === 'R' ? pz : -pz).addScaledVector(to, -pole.dot(to)).normalize();
    const cos = clamp((upper * upper + d * d - lower * lower) / (2 * upper * d), -1, 1);
    elbow.copy(to).multiplyScalar(cos).addScaledVector(pole, Math.sqrt(1 - cos * cos)); // 上腕の向き
    arm.quaternion.setFromUnitVectors(DOWN, elbow);
    down.copy(to).multiplyScalar(d).addScaledVector(elbow, -upper).normalize().applyQuaternion(inv.copy(arm.quaternion).invert());
    fore.quaternion.setFromUnitVectors(DOWN, down);
    this.arms.get(`arm${side}`)!.copy(arm.quaternion);
    this.arms.get(`fore${side}`)!.copy(fore.quaternion);
  }

  /** 手と握り位置の距離 (m)。[主の手, もう片方の手]（武器が出ていない時は null。scripts・smoke 用） */
  handGap(rig: Rig, act: BodyAct): [number, number] | null {
    if (!act.weapon || !this.spec) return null;
    const { main } = this.spec;
    const gap = (side: Side, t: THREE.Vector3): number => rig.handAt(side, this.v[0]).distanceTo(t);
    return [gap(main, this.grip), this.spec.off ? gap(main === 'R' ? 'L' : 'R', this.offGrip) : 0];
  }
}
