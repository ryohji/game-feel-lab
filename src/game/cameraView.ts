// 層4 カメラアングル（後半, PBI-07b。層 swCamera）: 俯瞰 / 寄りの 2 視点を切り替える（キー + 画面ボタン）。
// 視点 = 注視点・見下ろし角・距離。現在値を目標へ指数補間で寄せる（切替も追従も滑らか）。
// 層 OFF の間はカメラに一切触れない。OFF にした瞬間に S011 の CAMERA へ即戻す（位置・回転とも同じ計算）。
// シェイクは基準位置を持つので、視点を動かすたびに setBase で基準を渡す。
import * as THREE from 'three';
import { CAMERA, CAMERA_VIEW as V, LAYER_PANEL as P, PLAYER } from '../tuning';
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

/** 突撃の着く予定の点（PBI-75d1f）。running = 走っている間（false = 長押しの終わり際）、aimed = 画面の点を指して狙っている（PBI-75c4）、pad = 着く点のまわりに空ける幅。渡すと、注視点を今の所から、着く点が収まる分しか動かさない（PBI-83b）、started = 長押しが決まって動き出した（体のまわりも pad にする） */
export interface RushTarget { x: number; z: number; running: boolean; aimed: boolean; pad?: number; started?: boolean }

/** 目標を追う注視点 */
interface Chase {
  at: { fx: number; fz: number };
  /** 前の回の速さ (m/s) */
  speedX: number; speedZ: number;
  /** 視点を切り替えた後、注視点がまだ大きく動いている間（寄せる速さの上限を掛けない） */
  switching: boolean;
  /** PBI-75b6: 突撃・回避に追いつくため、寄せる速さの上限を上げている間 */
  rushing: boolean;
  /** 目標が一度に飛んだ後、注視点がまだ大きく動いている間 */
  jumping: boolean;
  /** PBI-75d1f: 突撃の先回りで動かした注視点が、まだ止まっていない間（行き過ぎないように減速する） */
  leading: boolean;
}

export class CameraView {
  mode: ViewMode = V.defaultMode;
  private readonly pose: Pose = s011Pose();
  private target: Pose = s011Pose();
  private active = false;
  /** 画面の注視点 */
  private readonly chase: Chase = { at: this.pose, speedX: 0, speedZ: 0, switching: false, rushing: false, jumping: false, leading: false };
  /** PBI-75c4: 画面の点を指す突撃の長押しで先回りしている間の、先回りをしない注視点（指した地面が画面と一緒に動かないように、狙いはこちらで読む。他は null） */
  private still: Chase | null = null;
  private readonly stillCamera = new THREE.PerspectiveCamera();
  private readonly basePos = new THREE.Vector3();
  private readonly baseQuat = new THREE.Quaternion();
  private readonly offset = new THREE.Vector3();
  /** 前の回の目標（先回りなし） */
  private readonly lastTarget = { x: 0, z: 0 };
  /** 先回りなしの、体だけで決めた目標の注視点（置き直しと、目標の速さを見る） */
  private readonly own = { x: 0, z: 0 };
  /** 目標の動く速さをならした値 (m/s) */
  private targetSpeed = 0;
  private rush: RushTarget | null = null;
  private readonly ndc = new THREE.Vector3();

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private readonly focus: () => THREE.Vector3,
    private readonly onBase: (pos: THREE.Vector3, quat: THREE.Quaternion) => void,
    /** PBI-75d1f: 突撃の着く予定の点と、もう走り出したか（突撃と関係ない時は null） */
    private readonly rushTo: () => RushTarget | null = () => null,
  ) {
    layers.subscribe((id, on) => {
      if (id === LAYER && !on) this.restoreS011();
    });
  }

  private readonly listeners: (() => void)[] = [];

  onChange(fn: () => void): void { this.listeners.push(fn); }

  toggle(): void {
    this.mode = this.mode === 'overhead' ? 'close' : 'overhead';
    this.chase.switching = true;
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
    if (!this.active) { this.active = true; Object.assign(this.pose, s011Pose()); }
    this.computeTarget();
    const k = 1 - Math.exp(-V.blendRate * realDt);
    const p = this.pose; const t = this.target;
    p.pitch += (t.pitch - p.pitch) * k;
    p.distance += (t.distance - p.distance) * k;
    const jumped = this.watchTarget(realDt);
    // PBI-75c4: 先回りしない注視点は、先回りを始めた時の画面の注視点から分かれて、体だけを追う
    if (this.rush?.aimed && !this.rush.running) this.still ??= { ...this.chase, at: { fx: p.fx, fz: p.fz } };
    else this.still = null;
    if (this.still) this.focusMove(this.still, this.own.x, this.own.z, null, jumped, k, realDt);
    this.focusMove(this.chase, t.fx, t.fz, this.rush, jumped, k, realDt);
    p.fy = stageOn() ? p.fy + (t.fy - p.fy) * k : 0;
    p.fov += (t.fov - p.fov) * k;
    const c = this.camera;
    if (c.fov !== p.fov) { c.fov = p.fov; c.updateProjectionMatrix(); }
    this.place(c, p.fx, p.fz);
    this.basePos.copy(c.position); this.baseQuat.copy(c.quaternion);
    this.onBase(c.position, c.quaternion);
  }

  /** 今の角度・距離で (fx, fz) を注視する位置に c を置く */
  private place(c: THREE.PerspectiveCamera, fx: number, fz: number): void {
    const p = this.pose; const y = CAMERA.lookAt.y + p.fy;
    c.position.set(fx, y + Math.sin(p.pitch) * p.distance, fz + Math.cos(p.pitch) * p.distance);
    c.lookAt(fx, y, fz);
  }

  /** PBI-75c4: 突撃の狙い（画面の点 → 地面）を読むカメラ。先回りしている間は、先回りをしない注視点から見たもの（揺れは画面と同じ）。他は画面のカメラ */
  get aimCamera(): THREE.PerspectiveCamera {
    if (!this.still) return this.camera;
    const a = this.stillCamera; const c = this.camera;
    this.place(a, this.still.at.fx, this.still.at.fz);
    a.position.add(this.offset.subVectors(c.position, this.basePos));
    if (!c.quaternion.equals(this.baseQuat)) a.quaternion.copy(c.quaternion);
    a.updateMatrixWorld();
    a.projectionMatrix.copy(c.projectionMatrix); a.projectionMatrixInverse.copy(c.projectionMatrixInverse);
    return a;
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
    this.aimAt(f, v.follow);
    this.target.fy = stageHeight(f.x, f.z) * v.follow; // PBI-75a2: 足元の地面の高さ（ジャンプの高さは追わない。層 swStage OFF は 0）
    const keep = this.mode === 'overhead' && stageOn();
    if (keep) this.keepInside(f, tanV, tanH);
    this.own.x = this.target.fx; this.own.z = this.target.fz;
    this.rush = keep ? this.rushTo() : null;
    // PBI-75d1f: 上り坂の突撃では、体を収める注視点が速さの上限より速く動いて追いつけない。着く点が収まる所へ先に向かう（今の体が収まる範囲で）
    // PBI-75c4: 着いた後に落ち着く所そのものを目標にする（今の体で寄せた所から測ると、横の行き先が着いた後とずれて、行って戻る）
    if (!this.rush) return;
    // PBI-83b: 二刀の突進は岩・敵に沿って曲がり、着く点の読みも途中で変わる。途中の体や読みを全部追うと行って戻るので、はみ出す分だけ動かす
    if (this.rush.pad === undefined) this.aimAt(this.rush, v.follow);
    else if (this.rush.started) { this.target.fx = this.pose.fx; this.target.fz = this.pose.fz; }
    this.keepInside(this.rush, tanV, tanH, this.rush.pad);
    const end = this.target.fx;
    this.keepInside(f, tanV, tanH, this.rush.started ? this.rush.pad : undefined);
    // 縦に動く途中の奥行きで横の幅が狭まっても、今の体だけの所と着いた後の所の間から出さない（横へ行って戻らない）
    this.target.fx = THREE.MathUtils.clamp(this.target.fx, Math.min(this.own.x, end), Math.max(this.own.x, end));
  }

  /** 目標の注視点を、画面の端を見る前の所（原点と f の間。割合 follow）に置く */
  private aimAt(f: { x: number; z: number }, follow: number): void {
    this.target.fx = CAMERA.lookAt.x + (f.x - CAMERA.lookAt.x) * follow;
    this.target.fz = CAMERA.lookAt.z + (f.z - CAMERA.lookAt.z) * follow;
  }

  /** 目標（先回りなし）の動く速さをならして覚える。true = 一度に飛んだ（位置の置き直し） */
  private watchTarget(realDt: number): boolean {
    const R = V.edge.rush;
    const moved = Math.hypot(this.own.x - this.lastTarget.x, this.own.z - this.lastTarget.z);
    const jumped = moved > R.jumpDistance;
    if (realDt > 0) this.targetSpeed += ((jumped ? 0 : moved / realDt) - this.targetSpeed) * (1 - Math.exp(-realDt / R.speedTau));
    this.lastTarget.x = this.own.x; this.lastTarget.z = this.own.z;
    return jumped;
  }

  /**
   * 注視点 q をこの回の分だけ (tx, tz) へ動かす。起伏の上の俯瞰（端で寄せる時）だけ、速さの上限と加速の上限を掛ける。
   * PBI-75b6: 目標が歩きより速く動くか（V.edge.rush.startSpeed）、体が画面の端に近づいたら（startMargin）、速さの上限を rush.maxSpeed へ上げて追う。
   * 視点の切替と、目標が一度に飛んだ時（位置の置き直し）は急がず、加速の上限も掛けない。
   */
  private focusMove(q: Chase, tx: number, tz: number, rush: RushTarget | null, jumped: boolean, k: number, realDt: number): void {
    const E = V.edge; const R = E.rush;
    const [dx, dz] = [tx - q.at.fx, tz - q.at.fz];
    const lag = Math.hypot(dx, dz);
    const move = { x: dx * k, z: dz * k };
    if (this.mode === 'overhead' && stageOn() && realDt > 0) {
      const max = E.maxSpeed * realDt;
      if (jumped) { q.jumping = true; q.rushing = false; }
      if (lag * k <= max) { q.switching = false; q.jumping = false; }
      const free = q.switching || q.jumping;
      let length = q.switching ? lag * k : Math.min(lag * k, max);
      if (!free && (this.targetSpeed > R.startSpeed || (lag > 0 && this.nearEdge(tx, tz, dx * (1 - length / lag), dz * (1 - length / lag))))) q.rushing = true;
      if (rush) { q.leading = true; if (rush.running && !free) q.rushing = true; }
      if (q.rushing) length = Math.min(lag * (1 - Math.exp(-R.rate * realDt)), R.maxSpeed * realDt);
      if (q.leading && !free) length = Math.min(length, Math.sqrt(2 * R.accel * lag) * realDt); // 加速の上限で止まりきれる速さ
      const scale = lag > 0 ? length / lag : 0;
      move.x = dx * scale; move.z = dz * scale;
      if (!free) {
        const [ax, az] = [move.x - q.speedX * realDt, move.z - q.speedZ * realDt];
        const change = Math.hypot(ax, az); const most = R.accel * realDt * realDt;
        if (change > most) { move.x += ax * (most / change - 1); move.z += az * (most / change - 1); }
      }
      if (Math.hypot(move.x, move.z) <= R.endSpeed * realDt) { q.rushing = false; if (!rush) q.leading = false; } // 止まりかけるまでは急ぐ（回避の合間の歩きで遅れを戻さない）
    } else { q.rushing = false; q.leading = false; }
    if (realDt > 0) { q.speedX = move.x / realDt; q.speedZ = move.z / realDt; }
    q.at.fx += move.x; q.at.fz += move.z;
  }

  /** PBI-75b6: 目標 (tx, tz) から (dx, dz) だけ遅れた注視点で見て、体（足元〜頭の円柱）が画面の端から V.edge.rush.startMargin の内側へ入り込むか */
  private nearEdge(tx: number, tz: number, dx: number, dz: number): boolean {
    const f = this.focus(); const p = this.pose;
    const x = Math.abs(f.x - (tx - dx)) + PLAYER.radius;
    const z = f.z - (tz - dz);
    const foot = stageHeight(f.x, f.z);
    const head = foot + PLAYER.length + 2 * PLAYER.radius;
    const [s, c] = [Math.sin(p.pitch), Math.cos(p.pitch)];
    const tan = Math.tan((p.fov * DEG) / 2);
    const depth = (y: number, q: number): number => (p.distance - y * s - q * c) * tan;
    const up = (y: number, q: number): number => (y * c - q * s) / depth(y, q);
    // 画面の縦・横を -1..1 とした位置。余白は画面の高さに対する割合（1 = 高さの半分 → 2 倍で引く）
    const most = 1 - 2 * V.edge.rush.startMargin;
    return up(head, z - PLAYER.radius) > most || -up(foot, z + PLAYER.radius) > most || x / depth(head, z) > this.camera.aspect - 2 * V.edge.rush.startMargin;
  }

  /**
   * PBI-75b5: 足元の地面に立つ体（半径 + pad、足元〜頭）が画面に収まる一番近い所へ、目標の注視点を寄せる。収まっていれば動かさない。
   * 注視点から見た体の位置を (x, y, z) とすると、奥行き = 距離 − y·sin − z·cos、画面の縦 = (y·cos − z·sin) / 奥行き、横 = x / 奥行き
   */
  private keepInside(f: { x: number; z: number }, tanV: number, tanH: number, pad: number = V.edge.pad): void {
    const t = this.target;
    const [s, c] = [Math.sin(t.pitch), Math.cos(t.pitch)];
    const r = PLAYER.radius + pad;
    const foot = stageHeight(f.x, f.z);
    const head = foot + PLAYER.length + 2 * PLAYER.radius;
    const near = (y: number): number => t.distance - y * s;
    // 奥の端は頭、手前の端は足元で決まる
    const back = (head * c - tanV * near(head)) / (s - tanV * c) + r;
    const front = (foot * c + tanV * near(foot)) / (s + tanV * c) - r;
    t.fz = f.z - THREE.MathUtils.clamp(f.z - t.fz, back, front);
    // 横は一番カメラに近い頭の高さで決まる
    const side = Math.max(0, tanH * (near(head) - (f.z - t.fz) * c) - r);
    t.fx = f.x - THREE.MathUtils.clamp(f.x - t.fx, -side, side);
  }

  private restoreS011(): void {
    this.active = false;
    this.still = null;
    Object.assign(this.pose, s011Pose());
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
