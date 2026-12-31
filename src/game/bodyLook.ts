// 体の見た目の口（PBI-74a）: カプセルと、層 swModel ON の時の関節つきモデルをまとめて扱う。
// 被弾の色・光り・点滅・透かし・残像はここだけを通り、今どちらを表示しているかを知らなくてよい。
// カプセルは root.children[0] のまま残し、モデル表示中は隠す。モデルは初めて ON になった時に作る（作るだけで Math.random を使うため、OFF のままなら乱数の列も変えない）。
import * as THREE from 'three';
import type { MotionSpec, RigSpec } from '../tuning';
import { layers } from '../engine/layers';
import type { BodyAct } from './bodyAction';
import { BodyMotion } from './bodyMotion';
import { Rig } from './rig';

const LAYER = 'swModel';
const all: BodyLook[] = [];

/** 半透明の材質に渡す: 部品どうしが重なった所も 1 回だけ塗る（ref = 描く物ごとに違う番号） */
export const paintOnce = (ref: number): THREE.MaterialParameters =>
  ({ stencilWrite: true, stencilRef: ref, stencilFunc: THREE.NotEqualStencilFunc, stencilZPass: THREE.ReplaceStencilOp });

export interface BodyModelSpec { rig: RigSpec; motion: MotionSpec }

export class BodyLook {
  readonly capsule: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
  rig: Rig | null = null;
  motion: BodyMotion | null = null;
  /** 体の全材質（カプセルとモデル。モデルを作った時に増えるので、配列ごと持って毎回回す） */
  readonly materials: THREE.MeshStandardMaterial[];
  private readonly baseColors: THREE.Color[];
  /** 点滅で消していない間 true */
  shown = true;
  /** カプセル表示の時だけ見せる物（向きの目印） */
  readonly capsuleOnly: THREE.Object3D[] = [];
  /** 今の武器と動作を返す口（PBI-74b）。null = 待機と歩きだけ */
  act: (() => BodyAct) | null = null;
  private facing = 0;
  private readonly overlays: { material: THREE.Material; name: string; order: number; meshes: THREE.Mesh[]; visible: boolean }[] = [];
  /** 作ったモデル（体格ごと。使っていない物は root から外しておく） */
  private readonly made = new Map<BodyModelSpec, { rig: Rig; motion: BodyMotion }>();
  private ghostMax = 0;
  private ghostGeos: THREE.BufferGeometry[] = [];
  private ghostNext = 0;

  /** root = makeCapsule の Group。model = null なら常にカプセル */
  constructor(private readonly root: THREE.Group, private model: BodyModelSpec | null) {
    this.capsule = root.children[0] as BodyLook['capsule'];
    this.materials = [this.capsule.material];
    this.baseColors = [this.capsule.material.color.clone()];
    all.push(this);
  }

  /** モデルを表示する設定か */
  get modelOn(): boolean {
    return this.model !== null && layers.isOn(LAYER);
  }

  /** 今表示しているメッシュ（1 つ。モデルは色ごとの材質を持つ） */
  get mesh(): THREE.Mesh {
    return this.modelOn && this.rig ? this.rig.mesh : this.capsule;
  }

  /** 重ね描き name が今の体に出ているか（smoke・scripts 用） */
  overlayShown(name: string): boolean {
    const o = this.overlays.find((x) => x.name === name);
    return this.shown && !!o?.visible && o.meshes.length > (this.modelOn ? 1 : 0);
  }

  /** 今見えている体の色（倒した時の破片の色。PBI-82b） */
  colors(): THREE.Color[] {
    return (this.modelOn && this.rig ? this.rig.materials : [this.capsule.material]).map((m) => m.color);
  }

  /** モデルを差し替える（体格の切替。PBI-74c）。カプセルの形を替えた後に呼ぶ。残像のある体（プレイヤー）には使わない */
  setModel(model: BodyModelSpec): void {
    for (const o of this.overlays) o.meshes[0].geometry = this.capsule.geometry;
    if (model === this.model) return;
    this.model = model;
    if (!this.rig) return; // まだ表示していない: 要る時に sync が作る
    this.root.remove(this.rig.group);
    const made = this.made.get(model);
    this.rig = made?.rig ?? null;
    this.motion = made?.motion ?? null;
    if (this.rig) { this.root.add(this.rig.group); this.face(this.facing); }
    this.sync();
    this.refresh();
  }

  /** 層と点滅を表示に写す。モデルが要るのにまだなければ作る */
  sync(): void {
    const on = this.modelOn;
    if (on && !this.rig) this.make();
    this.capsule.visible = this.shown && !on;
    for (const o of this.capsuleOnly) o.visible = !on;
    if (this.rig) this.rig.group.visible = this.shown && on;
  }

  private make(): void {
    const { rig: spec, motion } = this.model!;
    const rig = (this.rig = new Rig(spec));
    this.motion = new BodyMotion(motion, () => this.act?.() ?? null);
    this.made.set(this.model!, { rig, motion: this.motion });
    rig.materials.forEach((m) => {
      this.baseColors.push(m.color.clone());
      m.emissive.copy(this.capsule.material.emissive);
      m.emissiveIntensity = this.capsule.material.emissiveIntensity;
      this.materials.push(m);
    });
    for (const o of this.overlays) this.overlayModel(o, rig);
    for (let i = 0; i < this.ghostMax; i++) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', rig.mesh.geometry.getAttribute('position').clone());
      g.setIndex(rig.mesh.geometry.index);
      this.ghostGeos.push(g);
    }
    rig.group.renderOrder = this.root.renderOrder; // 透かしの描く順（PlayerSilhouette）は Group ごと
    rig.group.rotation.y = this.facing;
    this.motion.pose(rig, this.facing);
    this.root.add(rig.group);
  }

  setShown(on: boolean): void {
    this.shown = on;
    this.sync();
  }

  /** 体の正面を a (rad) へ向ける。root は被弾の傾き・つぶれが使うので、モデルの入れ物だけを回す */
  face(a: number): void {
    this.facing = a;
    if (this.rig) this.rig.group.rotation.y = a;
  }

  /** 1 tick 動かす（ヒットストップで止まった tick は呼ばない）。層 OFF なら何もしない。pace = 足元の地面の移動の倍率（PBI-75d1b）。pose = false なら姿勢は付けず、描画の前の refresh に任せる */
  step(dt: number, vx: number, vz: number, pace = 1, pose = true): void {
    if (!this.modelOn || !this.rig || !this.motion) return;
    this.motion.step(dt, vx, vz, this.facing, pace);
    if (pose) this.motion.pose(this.rig, this.facing);
  }

  /** 描画の直前に、時間を進めずに姿勢だけ付け直す（武器の反動は描画ごとに動き、向きも後から変わるため。PBI-74b） */
  refresh(): void {
    if (this.modelOn && this.rig && this.motion) this.motion.pose(this.rig, this.facing);
  }

  /** 全部の色を元の色から color へ k の割合だけ寄せる（0 = 元の色） */
  tint(color: THREE.Color, k: number): void {
    this.materials.forEach((m, i) => m.color.copy(this.baseColors[i]).lerp(color, k));
  }

  /** 体と同じ形を material でもう 1 回描く（透かし）。order = Group の中での描く順。戻り値で表示を切り替える */
  addOverlay(material: THREE.Material, name: string, order: number): (on: boolean) => void {
    const o = { material, name, order, meshes: [new THREE.Mesh(this.capsule.geometry, material)], visible: true };
    o.meshes[0].name = name;
    o.meshes[0].renderOrder = order;
    this.capsule.add(o.meshes[0]);
    this.overlays.push(o);
    for (const { rig } of this.made.values()) this.overlayModel(o, rig);
    return (on) => { o.visible = on; for (const m of o.meshes) m.visible = on; };
  }

  private overlayModel(o: (typeof this.overlays)[number], rig: Rig): void {
    const body = rig.mesh;
    const mesh = new THREE.SkinnedMesh(body.geometry, o.material);
    mesh.bind(body.skeleton, body.bindMatrix);
    mesh.boundingSphere = body.boundingSphere;
    mesh.name = o.name;
    mesh.renderOrder = o.order;
    mesh.visible = o.visible;
    rig.group.add(mesh);
    o.meshes.push(mesh);
  }

  /** 残像を同時に max 個まで使う。形の入れ物はモデルを作る時に用意する（出すたびに作ると乱数の列が変わる） */
  reserveGhosts(max: number): void {
    this.ghostMax = max;
  }

  /** 今の体の形と置き場所（残像用）。形は max 個を使い回す */
  ghost(): { geometry: THREE.BufferGeometry; matrix: THREE.Matrix4 } {
    this.capsule.updateWorldMatrix(true, false);
    const matrix = this.capsule.matrixWorld;
    if (!this.modelOn || !this.rig || !this.ghostGeos.length) return { geometry: this.capsule.geometry, matrix };
    const geometry = this.ghostGeos[this.ghostNext];
    this.ghostNext = (this.ghostNext + 1) % this.ghostGeos.length;
    this.rig.bake(geometry.getAttribute('position') as THREE.BufferAttribute, this.capsule);
    geometry.boundingSphere = null; // 形が変わったので画面外の判定を計算し直させる
    return { geometry, matrix };
  }
}

/** URL を反映した後に 1 回呼ぶ（それより前に作ると、swModel=0 で開いてもモデルを作ってしまう）。以後は層の切替に従う */
export function startBodyModels(): void {
  const sync = (): void => all.forEach((b) => b.sync());
  layers.subscribe((id) => { if (id === LAYER) sync(); });
  sync();
}
