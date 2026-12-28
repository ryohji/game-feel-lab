// 層4 カメラアングル（後半, PBI-07b。層 swCamera）: 俯瞰 / 寄りの 2 視点を切り替える（キー + 画面ボタン）。
// 視点 = 注視点・見下ろし角・距離。現在値を目標へ指数補間で寄せる（切替も追従も滑らか）。
// 層 OFF の間はカメラに一切触れない。OFF にした瞬間に S011 の CAMERA へ即戻す（位置・回転とも同じ計算）。
// シェイクは基準位置を持つので、視点を動かすたびに setBase で基準を渡す。
import * as THREE from 'three';
import { CAMERA, CAMERA_VIEW as V, LAYER_PANEL as P } from '../tuning';
import { mobileQuery } from '../engine/uiKind';
import { layers } from '../engine/layers';
import { stageHeight, stageOn } from './stage';

const LAYER = 'swCamera';

export type ViewMode = 'overhead' | 'close';

/** fy = 注視点の地面の高さ（CAMERA.lookAt.y に足す） */
interface Pose { pitch: number; distance: number; fx: number; fy: number; fz: number; fov: number }

const DEG = Math.PI / 180;

/** S011 の CAMERA を「注視点・角度・距離」で表したもの（ON にした直後の補間の出発点） */
function s011Pose(): Pose {
  const dy = CAMERA.position.y - CAMERA.lookAt.y;
  const dz = CAMERA.position.z - CAMERA.lookAt.z;
  return { pitch: Math.atan2(dy, dz), distance: Math.hypot(dy, dz), fx: CAMERA.lookAt.x, fy: 0, fz: CAMERA.lookAt.z, fov: CAMERA.fov };
}

export class CameraView {
  mode: ViewMode = V.defaultMode;
  private pose: Pose = s011Pose();
  private target: Pose = s011Pose();
  private active = false;
  private readonly ndc = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly focus: () => THREE.Vector3,
    private readonly onBase: (pos: THREE.Vector3, quat: THREE.Quaternion) => void,
  ) {
    layers.subscribe((id, on) => {
      if (id === LAYER && !on) this.restoreS011();
    });
  }

  private readonly listeners: (() => void)[] = [];

  onChange(fn: () => void): void { this.listeners.push(fn); }

  toggle(): void {
    this.mode = this.mode === 'overhead' ? 'close' : 'overhead';
    for (const fn of this.listeners) fn();
  }

  /** 目標との差（角度ラジアン + 距離 + 注視点）。小さければ切替が落ち着いた */
  get settle(): number {
    const a = this.pose; const b = this.target;
    return Math.abs(a.pitch - b.pitch) + Math.abs(a.distance - b.distance) + Math.hypot(a.fx - b.fx, a.fy - b.fy, a.fz - b.fz)
      + Math.abs(a.fov - b.fov) * DEG;
  }

  update(realDt: number): void {
    if (!layers.isOn(LAYER)) return;
    if (!this.active) { this.active = true; this.pose = s011Pose(); }
    this.computeTarget();
    const k = 1 - Math.exp(-V.blendRate * realDt);
    const p = this.pose; const t = this.target;
    p.pitch += (t.pitch - p.pitch) * k;
    p.distance += (t.distance - p.distance) * k;
    p.fx += (t.fx - p.fx) * k;
    p.fy = stageOn() ? p.fy + (t.fy - p.fy) * k : 0;
    p.fz += (t.fz - p.fz) * k;
    p.fov += (t.fov - p.fov) * k;
    const c = this.camera;
    if (c.fov !== p.fov) { c.fov = p.fov; c.updateProjectionMatrix(); }
    const y = CAMERA.lookAt.y + p.fy;
    c.position.set(p.fx, y + Math.sin(p.pitch) * p.distance, p.fz + Math.cos(p.pitch) * p.distance);
    c.lookAt(p.fx, y, p.fz);
    this.onBase(c.position, c.quaternion);
  }

  /** 注視点（smoke・測定用） */
  get focusPoint(): [number, number, number] { return [this.pose.fx, CAMERA.lookAt.y + this.pose.fy, this.pose.fz]; }

  /** 現在の注視点からの距離（スモークの数値出力用） */
  get distance(): number { return this.pose.distance; }

  /** 縦長画面（スマホ縦）か。縦長は portrait の画角・半径・距離下限を使う */
  get portrait(): boolean { return this.camera.aspect < V.portrait.maxAspect; }

  /** 目標の視点。狭い画面では fitRadius の円が収まるまで距離を伸ばす */
  private computeTarget(): void {
    const v = V[this.mode];
    const fit = this.portrait ? V.portrait[this.mode] : v;
    const fov = this.portrait ? V.portrait.fovDeg : CAMERA.fov;
    const pitch = v.pitchDeg * DEG;
    const tanV = Math.tan((fov * DEG) / 2);
    const tanH = tanV * this.camera.aspect;
    const r = fit.fitRadius;
    const fitH = (V.fitMargin * r) / tanH;
    // 手前側の地面（注視点から r 手前）が画面下端に入る距離: r·sinθ / (d − r·cosθ) ≤ tanV / margin
    const fitV = r * Math.cos(pitch) + (V.fitMargin * r * Math.sin(pitch)) / tanV;
    const f = this.focus();
    this.target.pitch = pitch;
    this.target.fov = fov;
    this.target.distance = Math.min(V.maxDistance, Math.max(fit.distance, fitH, fitV));
    this.target.fx = CAMERA.lookAt.x + (f.x - CAMERA.lookAt.x) * v.follow;
    this.target.fy = stageHeight(f.x, f.z) * v.follow; // PBI-75a2: 足元の地面の高さ（ジャンプの高さは追わない。層 swStage OFF は 0）
    this.target.fz = CAMERA.lookAt.z + (f.z - CAMERA.lookAt.z) * v.follow;
  }

  private restoreS011(): void {
    this.active = false;
    this.pose = s011Pose();
    this.camera.fov = CAMERA.fov;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(CAMERA.position.x, CAMERA.position.y, CAMERA.position.z);
    this.camera.lookAt(CAMERA.lookAt.x, CAMERA.lookAt.y, CAMERA.lookAt.z);
    this.onBase(this.camera.position, this.camera.quaternion);
  }

  /** スモーク確認用: ワールド座標を NDC（-1..1）へ */
  project(p: THREE.Vector3): [number, number] {
    this.ndc.copy(p).project(this.camera);
    return [this.ndc.x, this.ndc.y];
  }
}

/** 画面ボタン（武器ボタンの下）と切替キー。層 OFF の間はボタンを隠し、キーも効かない */
export function createViewSwitcher(parent: HTMLElement, view: CameraView): void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.option = 'cameraView';
  Object.assign(btn.style, {
    position: 'absolute', left: V.ui.left, top: V.ui.top,
    font: P.font, padding: P.padding, minHeight: P.minHeight,
    border: P.border, borderRadius: P.radius, cursor: 'pointer',
    touchAction: 'manipulation', userSelect: 'none',
    color: P.colorOff, background: P.bgOff,
  });
  const mq = mobileQuery();
  const paint = () => {
    btn.textContent = V.labels[view.mode] + (mq.matches ? '' : V.keyHint);
    btn.style.display = layers.isOn(LAYER) ? '' : 'none';
  };
  const flip = () => view.toggle();
  view.onChange(paint);
  mq.addEventListener('change', paint);
  layers.subscribe((id) => { if (id === LAYER) paint(); });
  btn.addEventListener('click', () => { flip(); btn.blur(); });
  window.addEventListener('keydown', (e) => {
    if (!V.switchKeys.includes(e.code) || e.repeat || !layers.isOn(LAYER)) return;
    if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
    e.preventDefault();
    flip();
  });
  paint();
  parent.appendChild(btn);
}
