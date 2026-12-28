// 層1 攻撃フィードバック（後半1）: 斬撃の軌跡。
// 剣が見えている間、描画フレームごとに「回転軸の位置 + 剣の角度」をサンプルし、
// 内端〜剣先の帯をリボン（頂点アルファ付き）で描く。実時間で古いものから消える。
// 層 swHit かつ個別切替 trail が ON のときだけサンプルし、OFF にすると即座に消す。
// 帯の内端・外端は表示中の武器の model（柄の距離 + 長さ）から取る（大剣なら大剣の先端に沿う）。
// 突き（PBI-14c）: 角度がほぼ変わらず帯が潰れるので、判定（LineHitShape）の伸びた先端を向きに沿って並べた直線の帯にする。
// PBI-16a: 二刀（model.twin）は 2 本目の刃用にもう 1 本作る（angleOffset = 2 本目の角度、enabled = twin の時だけ）。
// 14d: 突きの帯は寿命・濃さ・フェードを振りと別の調整値（SWORD_TRAIL.line*）にして太く濃く見せる。振りの帯は従来のまま。
import * as THREE from 'three';
import { SWORD_TRAIL as T } from '../tuning';
import type { WeaponModel } from '../weapons/types';
import { hitFeedbackParts } from './hitFeedbackParts';

const PART = 'trail';

interface Sample {
  x: number;
  y: number;
  z: number;
  /** 剣の角度（連続化済み。rotation.y と同じ向き: 0 = +X、反時計回り） */
  angle: number;
  age: number;
  /** 突きの判定の先端距離（回転軸から）。-1 = 振り（円弧の帯） */
  reach: number;
  /** 坂で刃を持ち上げた角度 (rad。PBI-75b3)。帯も同じだけ傾ける */
  tilt: number;
  /** 突きの帯の半幅 */
  halfWidth: number;
}

const tmpPos = new THREE.Vector3();

/** サンプルの寿命: 突きの帯は lineLife、振りの帯は life */
const lifeOf = (s: Sample): number => (s.reach >= 0 ? T.lineLife : T.life);

export class SwordTrail {
  private samples: Sample[] = [];
  private readonly mesh: THREE.Mesh;
  private readonly geo = new THREE.BufferGeometry();
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly base = new THREE.Color(T.color);
  private readonly tint = new THREE.Color();
  private lastAngle = 0;
  private wasVisible = false;
  /** 帯の太さの倍率と色の上書き（層 swWeapon。PBI-40b）。既定 = 倍率 1・上書きなし */
  style: () => { widthMul: number; color?: number } = () => ({ widthMul: 1 });
  /** 最後に描いた帯の幅 (m)（スモーク確認用） */
  bandWidth = 0;
  /** 坂で刃を持ち上げている角度（rad。main がつなぐ。PBI-75b3） */
  tilt: () => number = () => 0;

  /** model = 今表示している武器の見た目を返す（振りの途中の切替でも見た目と軌跡を揃える） */
  /** thrust = 突きの途中なら判定の今の長さと幅（それ以外 null）。省略 = 突きなし（従来の帯だけ） */
  constructor(scene: THREE.Scene, private pivot: THREE.Object3D, private model: () => WeaponModel,
    private thrust: () => { reach: number; width: number } | null = () => null,
    private angleOffset = 0, private enabled: () => boolean = () => true) {
    const maxVerts = ((T.maxSamples - 1) * T.subdivisions + 1) * 2;
    this.pos = new Float32Array(maxVerts * 3);
    this.col = new Float32Array(maxVerts * 4);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < maxVerts / 2 - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    this.mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    hitFeedbackParts.onOff(PART, () => this.clear());
  }

  /** 生きているサンプル数（デバッグ・スモーク用） */
  get active(): number {
    return this.samples.length;
  }

  /** 今の外端半径（デバッグ・スモーク用） */
  get outerRadius(): number {
    const m = this.model();
    return m.handleOffset + m.length;
  }

  /** 突きの帯の今の先端距離（0 = 突きの帯なし。デバッグ・スモーク用） */
  get lineReach(): number {
    const s = this.samples[this.samples.length - 1];
    return s && s.reach >= 0 ? s.reach : 0;
  }

  /** 実時間 dt（秒）で古いサンプルを進め、剣が見えていれば今の位置を足す。freeze 中は加齢しない */
  update(dt: number, freeze = false): void {
    if (!freeze) for (const s of this.samples) s.age += dt;
    while (this.samples.length && this.samples[0].age >= lifeOf(this.samples[0])) this.samples.shift();
    const visible = hitFeedbackParts.isOn(PART) && this.pivot.visible && this.enabled();
    if (visible && !this.wasVisible) this.samples.length = 0; // 新しい斬撃: 前の残りと繋げない
    if (visible) this.addSample();
    this.wasVisible = visible;
    this.rebuild();
  }

  private addSample(): void {
    this.pivot.getWorldPosition(tmpPos);
    let angle = this.pivot.rotation.y;
    const t = this.thrust();
    const reach = t ? t.reach : -1;
    const halfWidth = t ? (t.width / 2) * T.lineWidthFraction * this.style().widthMul : 0;
    if (this.samples.length && (this.samples[this.samples.length - 1].reach < 0) !== (reach < 0)) this.samples.length = 0; // 突き⇔振りは繋げない
    const prev = this.samples[this.samples.length - 1];
    if (prev) {
      // 直前のサンプルから最短の向きで連続化（補間が逆回りしないように）
      const d = Math.atan2(Math.sin(angle - this.lastAngle), Math.cos(angle - this.lastAngle));
      angle = prev.angle + d;
      if (d === 0 && prev.x === tmpPos.x && prev.z === tmpPos.z && prev.reach === reach) { prev.age = 0; return; } // 停止中は重ねない
    }
    this.lastAngle = this.pivot.rotation.y;
    if (this.samples.length >= T.maxSamples) this.samples.shift();
    this.samples.push({ x: tmpPos.x, y: tmpPos.y + T.offsetY, z: tmpPos.z, angle, age: 0, reach, halfWidth, tilt: this.tilt() });
  }

  private rebuild(): void {
    const n = this.samples.length;
    if (n < 2) {
      this.mesh.visible = false;
      this.geo.setDrawRange(0, 0);
      return;
    }
    let v = 0;
    const m = this.model();
    const outerRadius = m.handleOffset + m.length;
    // 帯の幅・色は武器の model.trail（二刀。PBI-16c）、なければ SWORD_TRAIL
    const st = this.style();
    const baseInner = m.handleOffset + m.length * (m.trail ? 1 - m.trail.width : T.innerFraction);
    const innerRadius = st.widthMul === 1 ? baseInner : Math.max(m.handleOffset, outerRadius - (outerRadius - baseInner) * st.widthMul);
    this.bandWidth = outerRadius - innerRadius;
    if (st.color !== undefined) this.tint.setHex(st.color); else if (m.trail) this.tint.setHex(m.trail.color); else this.tint.copy(this.base);
    const r = this.tint.r, g = this.tint.g, b = this.tint.b;
    const line = this.samples[n - 1].reach >= 0;
    for (let i = 0; i < n - 1; i++) {
      const s0 = this.samples[i], s1 = this.samples[i + 1];
      const steps = i === n - 2 ? T.subdivisions + 1 : T.subdivisions;
      for (let k = 0; k < steps; k++) {
        const t = k / T.subdivisions;
        const x = s0.x + (s1.x - s0.x) * t;
        const y = s0.y + (s1.y - s0.y) * t;
        const z = s0.z + (s1.z - s0.z) * t;
        const a = s0.angle + (s1.angle - s0.angle) * t + this.angleOffset;
        const age = s0.age + (s1.age - s0.age) * t;
        const alpha = line
          ? T.lineAlpha * Math.pow(Math.max(0, 1 - age / T.lineLife), T.lineFadePower)
          : T.headAlpha * Math.pow(Math.max(0, 1 - age / T.life), T.fadePower);
        const tilt = s0.tilt + (s1.tilt - s0.tilt) * t;
        const flat = Math.cos(tilt), up = Math.sin(tilt) * Math.cos(this.angleOffset);
        const cx = Math.cos(a) * flat, cz = -Math.sin(a) * flat;
        if (line) {
          // 突き: 先端（判定の伸び）を中心に、向きと直角へ半幅ずつ広げる
          const reach = s0.reach + (s1.reach - s0.reach) * t;
          const hw = s0.halfWidth + (s1.halfWidth - s0.halfWidth) * t;
          const px = x + cx * reach, pz = z + cz * reach;
          this.writeVert(v++, px - cz * hw, y + reach * up, pz + cx * hw, r, g, b, alpha);
          this.writeVert(v++, px + cz * hw, y + reach * up, pz - cx * hw, r, g, b, alpha);
          continue;
        }
        this.writeVert(v++, x + cx * innerRadius, y + innerRadius * up, z + cz * innerRadius, r, g, b, alpha * T.innerAlphaScale);
        this.writeVert(v++, x + cx * outerRadius, y + outerRadius * up, z + cz * outerRadius, r, g, b, alpha);
      }
    }
    this.geo.setDrawRange(0, (v / 2 - 1) * 6);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
    this.mesh.visible = true;
  }

  private writeVert(i: number, x: number, y: number, z: number, r: number, g: number, b: number, a: number): void {
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    // 加算合成なので RGB にもアルファを掛けて薄くする
    this.col[i * 4] = r * a; this.col[i * 4 + 1] = g * a; this.col[i * 4 + 2] = b * a; this.col[i * 4 + 3] = a;
  }

  clear(): void {
    this.samples.length = 0;
    this.rebuild();
  }
}
