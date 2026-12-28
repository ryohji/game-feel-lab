// 坂で武器が地面に埋まる分だけ、手元の回転軸を中心に先を持ち上げる（PBI-75b3。層 swStage、値は STAGE.weapon）。見た目だけ。
// - 回転軸の仰角（rotation.z）を描画の始めに足し、次の tick の始めに戻す = 判定・草や樽を押す刃・AI は持ち上げる前の値を読む。体の手は描画の直前に柄へ合わせ直すので離れない。
// - 持ち上げは今の姿勢と地面だけから決まる（前の tick を覚えない）。埋まらない時は 0、埋まり始めから連続に増えるので、振りの途中で飛ばない。
// - 二刀は先と後ろの刃が一緒に傾く。両方を同時に出せない谷では間の角度にして、残りを高さで持ち上げる。
// - 物を作ると乱数の列が変わるので、three.js の Object3D は足さない。
import * as THREE from 'three';
import { STAGE } from '../tuning';
import { stageHeight, stageOn } from './stage';

const W = STAGE.weapon;
/** 地面より上に出したい高さ (m) */
const above = (x: number, z: number): number => stageHeight(x, z) + W.clear;

/** 持ち上げる武器: root（足元）の子の回転軸と、その子の箱（柄。頭・2 本目の刃はその子） */
export interface Liftable { root: THREE.Object3D; pivot: THREE.Object3D; mesh: THREE.Mesh }

const p = new THREE.Vector3();
const body = new THREE.Matrix4();

export class WeaponLift {
  /** 足した仰角 (rad) */
  tilt = 0;
  private held: { pivot: THREE.Object3D; z: number; y: number; setZ: number; setY: number } | null = null;
  /** 箱ごとの [回転軸から見た端の位置 2 つ, 厚みの半分, 幅の半分] */
  private readonly boxes: [number, number, number, number][] = [];
  private readonly next: number[] = [];

  constructor(private readonly item: () => Liftable | null) {}

  /** 足した分を戻す（tick の始め）。間にほかの処理が書いた値は残す */
  remove(): void {
    const h = this.held;
    this.held = null;
    this.tilt = 0;
    if (!h) return;
    if (h.pivot.rotation.z === h.setZ) h.pivot.rotation.z = h.z;
    if (h.pivot.position.y === h.setY) h.pivot.position.y = h.y;
  }

  /** 今の姿勢で埋まる分を足す（描画の始め。何度呼んでもよい） */
  apply(): void {
    this.remove();
    const it = stageOn() ? this.item() : null;
    if (!it?.pivot.visible) return;
    const { root, pivot, mesh } = it;
    this.measure(mesh);
    body.compose(root.position, root.quaternion, root.scale);
    const base = pivot.rotation.z;
    let pitch = base;
    for (let i = 0; i < W.passes; i++) {
      const [lo, hi] = this.range(pivot, pitch);
      const next = lo <= hi ? Math.min(hi, Math.max(lo, base)) : (lo + hi) / 2;
      const done = Math.abs(next - pitch) < W.settled;
      pitch = next;
      if (done) break;
    }
    const up = Math.max(0, this.deepest(pivot, pitch)) / root.scale.y;
    if (pitch === base && up === 0) return;
    this.tilt = pitch - base;
    const y = pivot.position.y;
    pivot.rotation.z = pitch;
    pivot.position.y = y + up;
    this.held = { pivot, z: base, y, setZ: pivot.rotation.z, setY: pivot.position.y };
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
      f(x, above(p.x, p.z) - p.y);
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
