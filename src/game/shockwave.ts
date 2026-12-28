// ハンマーの地面衝撃波（PBI-15b）。'swWeapon' 層が ON の時だけ 'impact' を処理する。
// 着弾点から輪が広がり（シミュレーション時間）、輪が届いた敵を 1 回だけ外へ押す（遠い敵ほど遅れる）。
// 攻撃した側へ引き戻す向きになる敵（着弾点より手前）と、直撃のノックバックの方が遠くまで動く敵は押さない（PBI-73f。直撃を打ち消さない）。
// 着弾の瞬間にカメラを下へ沈ませ、減衰振動で戻す（層 swCamera も ON の時だけ。PBI-76。前フレームの分を外してから足す）。
// 値はすべて tuning.ts の SHOCKWAVE。
import * as THREE from 'three';
import { SHOCKWAVE as S } from '../tuning';
import { baseOff, layers } from '../engine/layers';
import { onImpact } from '../engine/events';
import { bodyReach, type Enemy } from './enemies';
import { stageHeight } from './stage';
import { drapeOnStage } from './stageDrape';

const LAYER = 'swWeapon';
/** カメラの沈み込みだけが従う層（輪・押しは従わない） */
const CAMERA_LAYER = 'swCamera';

/** 沈み込みの式（着弾から t 秒、深さ dip m）。叩きつけの沈み（PBI-19b3。jumpSlamSink.ts）も同じ式を使う */
export function cameraDipOffset(dip: number, t: number, freq: number, decay: number): number {
  return -dip * Math.exp(-decay * t) * Math.cos(2 * Math.PI * freq * t);
}

/** 輪の不透明度: 半径 r が最大 maxR に近づくほど薄く（maxR 0 なら 0）。叩きつけの輪（PBI-19b2。jumpSlamRing.ts）も同じ式を使う */
export function ringFadeOpacity(base: number, r: number, maxR: number): number {
  return base * (1 - (maxR > 0 ? r / maxR : 1));
}

interface Wave {
  x: number;
  z: number;
  /** 着弾した時の攻撃者の位置（引き戻しの判定） */
  ax: number;
  az: number;
  /** 経過 (s) */
  t: number;
  /** 強さの倍率（溜めの強さから） */
  scale: number;
  mesh: THREE.Mesh;
  /** まだ輪が届いていない敵 */
  pending: Set<string>;
}

export class Shockwave {
  /** 今までに押した回数（smoke 用） */
  pushes = 0;
  /** 押した順の記録（id と着弾からの秒数。smoke 用） */
  readonly log: { id: string; t: number; dist: number }[] = [];
  private waves: Wave[] = [];
  private camT = -1;
  private camScale = 1;
  private camApplied = 0;

  constructor(
    private readonly scene: THREE.Scene,
    private readonly enemies: Enemy[],
    /** 攻撃者の位置 */
    private readonly attacker: () => THREE.Vector3,
    private readonly push: (id: string, dx: number, dz: number, speed: number, maxDistance: number) => void,
    /** 今の押しの方が遠くまで動くか */
    private readonly outruns: (id: string, dx: number, dz: number, speed: number, maxDistance: number) => boolean,
  ) {
    onImpact(({ point, power }) => {
      if (!layers.isOn(LAYER)) return;
      const scale = S.powerScaleMin + (1 - S.powerScaleMin) * Math.min(1, Math.max(0, power));
      const mesh = new THREE.Mesh(
        new THREE.RingGeometry(1, 1, S.ringSegments),
        new THREE.MeshBasicMaterial({ color: S.ringColor, transparent: true, opacity: S.ringOpacity, side: THREE.DoubleSide, depthWrite: false }),
      );
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(point.x, stageHeight(point.x, point.z) + S.ringHeight, point.z);
      mesh.visible = false;
      this.scene.add(drapeOnStage(mesh));
      this.waves.push({ x: point.x, z: point.z, ax: this.attacker().x, az: this.attacker().z, t: 0, scale, mesh, pending: new Set(this.enemies.map((e) => e.id)) });
      if (!layers.isOn(CAMERA_LAYER)) return;
      this.camT = 0;
      this.camScale = scale;
    });
    layers.subscribe((id, on) => {
      if (id === LAYER && !on) this.clear();
      // カメラは swCamera の OFF で基準へ置き直される（CameraView）ので、掛けた分は外さずに忘れる
      if (id === CAMERA_LAYER && !on) { this.camT = -1; this.camApplied = 0; }
    });
  }

  /** 広がっている輪の数 */
  get active(): number { return this.waves.length; }

  /** 一番大きい輪の今の半径（smoke 用） */
  get ringRadius(): number {
    return this.waves.reduce((m, w) => Math.max(m, w.mesh.visible ? this.radiusOf(w) : 0), 0);
  }

  private radiusOf(w: Wave): number {
    return Math.min(w.t * S.speed, S.radius * w.scale);
  }

  /** シミュレーション step（ヒットストップ中は呼ばれない = 輪も止まる） */
  updateSim(dt: number): void {
    if (this.camT >= 0) this.camT += dt;
    for (const w of this.waves) {
      w.t += dt;
      const maxR = S.radius * w.scale;
      const r = this.radiusOf(w);
      for (const e of this.enemies) {
        if (!w.pending.has(e.id)) continue;
        const dx = e.root.position.x - w.x;
        const dz = e.root.position.z - w.z;
        const d = Math.max(0, Math.hypot(dx, dz) - bodyReach(e)); // PBI-69a: 体格の補正
        if (d > maxR) { w.pending.delete(e.id); continue; }
        if (d > r) continue;
        w.pending.delete(e.id);
        if (!baseOff && dx * (e.root.position.x - w.ax) + dz * (e.root.position.z - w.az) < 0) continue;
        const k = 1 - (1 - S.strengthFalloff) * (maxR > 0 ? d / maxR : 0);
        const speed = S.strength * w.scale * k;
        if (!baseOff && this.outruns(e.id, dx, dz, speed, S.maxPushDistance)) continue;
        this.push(e.id, dx, dz, speed, S.maxPushDistance);
        this.pushes++;
        this.log.push({ id: e.id, t: w.t, dist: d });
      }
      // 見た目: 内径 = 半径 - 太さ（0 未満にしない）。広がるにつれ薄く
      const inner = Math.max(0, r - S.ringWidth);
      w.mesh.visible = r > 0;
      if (r > 0) {
        w.mesh.geometry.dispose();
        w.mesh.geometry = new THREE.RingGeometry(inner, r, S.ringSegments);
      }
      (w.mesh.material as THREE.MeshBasicMaterial).opacity = ringFadeOpacity(S.ringOpacity, r, maxR);
    }
    const done = this.waves.filter((w) => this.radiusOf(w) >= S.radius * w.scale);
    for (const w of done) this.dispose(w);
    if (done.length) this.waves = this.waves.filter((w) => !done.includes(w));
  }

  /** カメラの沈み込み: 前フレームの分を外してから今の分を足す（シェイクの後に呼ぶ） */
  applyCamera(camera: THREE.Camera): void {
    camera.position.y -= this.camApplied;
    this.camApplied = 0;
    if (this.camT < 0) return;
    if (this.camT > S.cameraDuration) { this.camT = -1; return; }
    const off = cameraDipOffset(S.cameraDip * this.camScale, this.camT, S.cameraFreq, S.cameraDecay);
    camera.position.y += off;
    this.camApplied = off;
  }

  /** 前フレームの沈み込みを外す（シェイクより先に呼ぶ。シェイクが基準位置を取り直しても二重にならない） */
  removeCamera(camera: THREE.Camera): void {
    camera.position.y -= this.camApplied;
    this.camApplied = 0;
  }

  private dispose(w: Wave): void {
    this.scene.remove(w.mesh);
    w.mesh.geometry.dispose();
    (w.mesh.material as THREE.Material).dispose();
  }

  clear(): void {
    for (const w of this.waves) this.dispose(w);
    this.waves = [];
    this.camT = -1;
  }
}
