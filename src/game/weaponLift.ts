// 坂で武器が地面に埋まる分だけ、手元の回転軸を中心に先を持ち上げる（PBI-75b3。層 swStage、値は STAGE.weapon）。見た目だけ。
// - 回転軸の仰角（rotation.z）を描画の始めに足し、次の tick の始めに戻す = 判定・草や樽を押す刃・AI は持ち上げる前の値を読む。体の手は描画の直前に柄へ合わせ直すので離れない。
// - 持ち上げは今の姿勢と地面だけから決まる（二刀のほかは前の tick を覚えない）。埋まらない時は 0、埋まり始めから連続に増えるので、振りの途中で飛ばない。
// - 二刀は回転軸を挟んで前後に刃があり、軸で傾けると片方を上げた分だけもう片方の先が下がる。被弾で体が縮む (scale.y 0.7)・傾く間は要る傾きが 1 tick で最大 約 0.7 rad 変わり、
//   先が跳ねていた（PBI-75b4）。傾けるのは両端の動きが W.tipSpare に収まる所まで。残りは埋まった側だけを上げる（反対側の先は動かさず、傾きと手元の高さを変える）ので、深さは毎 tick 守る。
// - 突撃の構えは速く走りながら出すので、足元の高さが変わるたびに先が動いていた（PBI-75b4）。進む向きの前後の場所で要る傾きも見て、早めに上げ・遅めに下ろす（前の tick は覚えない）。
// - 崖（PBI-75c1）: 面の上に掛かった刃は縁の上まで上げる（面の中に隠れない）。縁に掛かる・離れる tick には先が 0.1m より余分に動くことがある。
// - 物を作ると乱数の列が変わるので、three.js の Object3D は足さない。
import * as THREE from 'three';
import { STAGE } from '../tuning';
import { sideHeight, stageHeight, stageOn } from './stage';

const W = STAGE.weapon;
/** 地面より上に出したい高さ (m) */
const above = (x: number, z: number): number => stageHeight(x, z) + W.clear;
const feet = { x: 0, z: 0 };
/** 突撃の構え用: 足元 (feet) と同じ側の面で（前の場所まで見るので、崖の縁で構えが一度に跳ね上がらないように。面に当たれば突撃は終わる。PBI-75c1） */
const aboveSide = (x: number, z: number): number => sideHeight(x, z, feet.x, feet.z) + W.clear;

/** 持ち上げる武器: root（足元）の子の回転軸と、その子の箱（柄。頭・2 本目の刃はその子） */
export interface Liftable { root: THREE.Object3D; pivot: THREE.Object3D; mesh: THREE.Mesh;
  /** 速く走りながら出す構え: 前後の場所で要る傾きも見る */
  run?: boolean }

const p = new THREE.Vector3();
const body = new THREE.Matrix4();
const spot = new THREE.Vector3();

type Ends = [THREE.Vector3, THREE.Vector3];
const pose = (): { seen: boolean; turn: number; plain: Ends; lifted: Ends } => ({ seen: false, turn: 0, plain: [new THREE.Vector3(), new THREE.Vector3()], lifted: [new THREE.Vector3(), new THREE.Vector3()] });

export class WeaponLift {
  /** 足した仰角 (rad) */
  tilt = 0;
  private floor = above;
  private held: { pivot: THREE.Object3D; z: number; y: number; setZ: number; setY: number } | null = null;
  /** 箱ごとの [回転軸から見た端の位置 2 つ, 厚みの半分, 幅の半分] */
  private readonly boxes: [number, number, number, number][] = [];
  private readonly next: number[] = [];
  /** 二刀の、軸で傾けた角度 (rad) と、持ち上げる前・後の両端の位置: 今と、前の tick */
  private now = pose();
  private last = pose();
  private drawn = false;

  constructor(private readonly item: () => Liftable | null) {}

  /** 足した分を戻す（tick の始め）。間にほかの処理が書いた値は残す */
  remove(): void {
    if (this.drawn) [this.last, this.now] = [this.now, this.last]; // 描画なしで tick が続いた時は、最後に描いた姿勢と比べる
    this.drawn = false;
    this.undo();
  }

  private undo(): void {
    const h = this.held;
    this.held = null;
    this.tilt = 0;
    if (!h) return;
    if (h.pivot.rotation.z === h.setZ) h.pivot.rotation.z = h.z;
    if (h.pivot.position.y === h.setY) h.pivot.position.y = h.y;
  }

  /** 今の姿勢で埋まる分を足す（描画の始め。何度呼んでもよい） */
  apply(): void {
    this.undo();
    this.drawn = true;
    this.now.seen = false;
    const it = stageOn() ? this.item() : null;
    if (!it?.pivot.visible) return;
    const { root, pivot, mesh } = it;
    feet.x = root.position.x; feet.z = root.position.z;
    this.floor = it.run ? aboveSide : above;
    this.measure(mesh);
    body.compose(root.position, root.quaternion, root.scale);
    const base = pivot.rotation.z;
    const y = pivot.position.y;
    const twin = this.boxes.some(([from]) => from < 0);
    let pitch = twin ? this.balance(pivot, base) : this.solve(pivot, base);
    if (it.run) pitch = this.along(root, pivot, base, pitch);
    pivot.position.y += Math.max(0, this.deepest(pivot, pitch)) / body.elements[5];
    const setY = pivot.position.y;
    if (pitch === base && setY === y) return;
    this.tilt = pitch - base;
    pivot.rotation.z = pitch;
    this.held = { pivot, z: base, y, setZ: pivot.rotation.z, setY };
  }

  /** 前だけの武器: どの点も埋まらない、base に一番近い仰角 */
  private solve(pivot: THREE.Object3D, base: number): number {
    let pitch = base;
    for (let i = 0; i < W.passes; i++) {
      const next = Math.max(base, this.range(pivot, pitch)[0]);
      const done = Math.abs(next - pitch) < W.settled;
      pitch = next;
      if (done) break;
    }
    return pitch;
  }

  /** 前後 W.runReach m の場所で要る仰角から、離れた分 (W.runSlope rad/m) を引いた最大。走る間の 1 tick の変化が W.runSlope × 速さ までになる */
  private along(root: THREE.Object3D, pivot: THREE.Object3D, base: number, here: number): number {
    const { x, y, z } = root.position;
    const ground = stageHeight(x, z);
    spot.set(Math.cos(pivot.rotation.y), 0, -Math.sin(pivot.rotation.y)).applyQuaternion(root.quaternion);
    let pitch = here;
    for (let d = W.runStep; d <= W.runReach; d += W.runStep) for (const s of [-d, d]) {
      const [px, pz] = [x + spot.x * s, z + spot.z * s];
      body.setPosition(px, y + sideHeight(px, pz, x, z) - ground, pz);
      pitch = Math.max(pitch, this.solve(pivot, base) - d * W.runSlope);
    }
    body.setPosition(x, y, z);
    return pitch;
  }

  /** 二刀: 軸で傾けるのは両端の 1 tick の動きが「持ち上げない時の動き + W.tipSpare」に収まる所まで。足りない分は、下がる側の先を動かさずに上げる */
  private balance(pivot: THREE.Object3D, base: number): number {
    let pitch = base;
    for (let i = 0; i < W.passes; i++) {
      const [lo, hi] = this.range(pivot, pitch);
      const next = lo <= hi ? Math.min(hi, Math.max(lo, base)) : (lo + hi) / 2;
      const done = Math.abs(next - pitch) < W.settled;
      pitch = next;
      if (done) break;
    }
    const y = pivot.position.y;
    this.tips(pivot, base, this.now.plain);
    const lift = (turn: number): number => {
      pivot.position.y = y;
      const z = this.level(pivot, base + turn);
      this.tips(pivot, z, this.now.lifted);
      return z;
    };
    const { last, now } = this;
    const quick = (): boolean => last.seen && [0, 1].some((i) => now.lifted[i].distanceTo(last.lifted[i]) > now.plain[i].distanceTo(last.plain[i]) + W.tipSpare);
    now.seen = true;
    now.turn = pitch - base;
    let z = lift(now.turn);
    if (!quick()) return z;
    // 先が速すぎる: 前の tick の傾きから、間に合う所まで
    let [from, to] = [last.turn, now.turn];
    for (let i = 0; i < W.halvings; i++) {
      now.turn = (from + to) / 2;
      lift(now.turn);
      if (quick()) to = now.turn; else from = now.turn;
    }
    now.turn = from;
    z = lift(from);
    return z;
  }

  /** 前と後ろの先の、足元から見た位置 */
  private tips(pivot: THREE.Object3D, pitch: number, out: Ends): void {
    const { rotation: { y: ry }, position: o } = pivot;
    [Math.max(...this.boxes.map((b) => b[1])), Math.min(...this.boxes.map((b) => b[0]))].forEach((x, i) => {
      const u = x * Math.cos(pitch);
      out[i].set(o.x + u * Math.cos(ry), o.y + x * Math.sin(pitch), o.z - u * Math.sin(ry)).applyMatrix4(body);
      out[i].x -= body.elements[12]; out[i].y -= body.elements[13]; out[i].z -= body.elements[14];
    });
  }

  /** 二刀: 前と後ろの先をそれぞれ埋まる分だけ上げる（埋まらない側の先は高さを変えない）。pivot の高さを変え、仰角を返す */
  private level(pivot: THREE.Object3D, base: number): number {
    const front = Math.max(...this.boxes.map((b) => b[1]));
    const back = -Math.min(...this.boxes.map((b) => b[0]));
    const span = front + back;
    const y = pivot.position.y;
    const [s0, side] = [Math.sin(base), Math.cos(base) < 0 ? -1 : 1];
    let [a, b, pitch] = [0, 0, base]; // 前の先・後ろの先を上げる高さ（足元の座標）
    for (let i = 0; i < W.passes; i++) {
      let [da, db] = [-a, -b]; // 上げすぎなら戻す（0 まで）
      this.each(pivot, pitch, (x, deep) => {
        const d = deep / body.elements[5];
        if (x > 0) da = Math.max(da, (d * span) / (x + back)); else db = Math.max(db, (d * span) / (front - x));
      });
      a += da;
      b += db;
      const s = THREE.MathUtils.clamp(s0 + (a - b) / span, -1, 1);
      pitch = a === 0 && b === 0 ? base : base + side * (Math.asin(s) - Math.asin(s0));
      pivot.position.y = y + a - front * (Math.sin(pitch) - s0);
      if (Math.max(Math.abs(da), Math.abs(db)) < W.settled) break;
    }
    return pitch;
  }

  private measure(mesh: THREE.Mesh): void {
    this.boxes.length = 0;
    const add = (o: THREE.Object3D, x: number, dir: number): void => {
      const b = ((o as THREE.Mesh).geometry as THREE.BoxGeometry).parameters;
      const half = (b.width / 2) * o.scale.x;
      this.boxes.push([(x - half) * dir, (x + half) * dir, (b.height / 2) * o.scale.y, (b.depth / 2) * o.scale.z]);
    };
    const x = mesh.position.x;
    add(mesh, x, 1);
    for (const c of mesh.children) {
      if (c.name === 'head') add(c, x + c.position.x, 1);
      else if (c.name === 'twin') add(c, x, -1); // 回転軸を挟んだ反対側
    }
  }

  /** 仰角 pitch の時の、箱の下の辺の点ごとに f(軸からの距離, 埋まる深さ m)。いつも同じ順 */
  private each(pivot: THREE.Object3D, pitch: number, f: (x: number, deep: number) => void): void {
    const [c, s] = [Math.cos(pitch), Math.sin(pitch)];
    const [cy, sy] = [Math.cos(pivot.rotation.y), Math.sin(pivot.rotation.y)];
    const o = pivot.position;
    for (const [from, to, t, half] of this.boxes) for (let i = 0; i <= W.along; i++) for (const w of [-half, half]) {
      const x = from + ((to - from) * i) / W.along;
      const u = x * c + t * s;
      p.set(o.x + u * cy + w * sy, o.y + x * s - t * c, o.z - u * sy + w * cy).applyMatrix4(body);
      f(x, this.floor(p.x, p.z) - p.y);
    }
  }

  private deepest(pivot: THREE.Object3D, pitch: number): number {
    let d = -Infinity;
    this.each(pivot, pitch, (_x, deep) => { d = Math.max(d, deep); });
    return d;
  }

  /** どの点も地面の上に出る仰角の範囲（前の刃が下限、反対側の刃が上限）。深さの傾きから 1 回分だけ近づける（ニュートン法） */
  private range(pivot: THREE.Object3D, pitch: number): [number, number] {
    this.next.length = 0;
    this.each(pivot, pitch + W.probe, (_x, deep) => { this.next.push(deep); });
    let lo = -Infinity;
    let hi = Infinity;
    let i = 0;
    this.each(pivot, pitch, (x, deep) => {
      const slope = (this.next[i++] - deep) / W.probe;
      if (x > 0 ? slope >= 0 : slope <= 0) return; // 真上を越えて倒れている: 傾けても上がらない
      const a = pitch + THREE.MathUtils.clamp(-deep / slope, -W.maxStep, W.maxStep);
      if (x > 0) lo = Math.max(lo, a); else hi = Math.min(hi, a);
    });
    return [lo, hi];
  }
}

/** 高さ y の点を、地面（+ half）に埋まらない高さまで上げた分（鞭の節。層 OFF は 0） */
export const liftOver = (x: number, y: number, z: number, half: number): number => (stageOn() ? Math.max(0, above(x, z) + half - y) : 0);
