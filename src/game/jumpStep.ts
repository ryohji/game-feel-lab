// 練習用の段差（PBI-10a3。層 jumpStep、調整値 JUMP_STEP）: 箱 1 つ。プレイヤーだけが当たる（敵と弾は無視）。OFF = 表示も当たりもなし。
// - 天面: 足元の中心が箱の上にあり、足元が天面より下でなければ支える。
// - 側面: 足元が天面より低い間は壁。カプセルの下端は丸いので、天面から depth 下がった時に縁から離れる距離は √(depth(2r - depth))（depth ≥ r で r）。
//   縁から歩いて落ちる時も 0 から広がるので、急に横へ飛ばされない。角は丸く、壁沿いに滑る。
import * as THREE from 'three';
import { JUMP, JUMP_CORNER, JUMP_STEP as S, PLAYER } from '../tuning';
import { layers } from '../engine/layers';
import { footing } from './cliffWalk';

export class JumpStep {
  private readonly group = new THREE.Group();

  constructor(scene: THREE.Scene) {
    const geo = new THREE.BoxGeometry(S.width, S.height, S.depth);
    this.group.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: S.color })));
    this.group.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), new THREE.LineBasicMaterial({ color: S.edgeColor })));
    this.group.position.set(S.x, S.height / 2, S.z);
    this.group.visible = this.on;
    scene.add(this.group);
    layers.subscribe((id, on) => { if (id === 'jumpStep') this.group.visible = on; });
  }

  get on(): boolean {
    return layers.isOn('jumpStep');
  }

  private over(x: number, z: number): boolean {
    return Math.abs(x - S.x) <= S.width / 2 && Math.abs(z - S.z) <= S.depth / 2;
  }

  /** (x, z) で、高さ fromY の足を段差の天面が支えるか */
  supports(x: number, z: number, fromY: number): boolean {
    return this.on && fromY >= S.height - JUMP.landEpsilon && this.over(x, z);
  }

  /** (x, z) で、高さ fromY から下りた時に足を支える地面の高さ (m)。段差がなければ地形（層 swStage OFF は床 0）。prev = 前の tick の位置（崖の面のどちら側か。PBI-75c1） */
  ground(x: number, z: number, fromY: number, prevX = x, prevZ = z): number {
    return this.supports(x, z, fromY) ? S.height : footing({ x, y: fromY, z }, { x: prevX, y: fromY, z: prevZ }, PLAYER.radius);
  }

  /**
   * 角の補正（PBI-10b3。層 jumpCorner は呼ぶ側で見る）: 足元が天面より下・reach 以内で、側面に触れている（pushOut が動かす）なら、
   * 足元の中心を天面の縁の内側（JUMP_CORNER.edgeInset）へ寄せて true を返す（高さは呼ぶ側で天面に乗せる）。触れていなければ何もせず false
   */
  liftOnCorner(p: THREE.Vector3, reach: number): boolean {
    const below = S.height - p.y;
    if (!this.on || below <= JUMP.landEpsilon || below > reach) return false;
    const r = PLAYER.radius;
    const margin = below >= r ? r : Math.sqrt(below * (2 * r - below));
    const hx = S.width / 2;
    const hz = S.depth / 2;
    const cx = Math.min(hx, Math.max(-hx, p.x - S.x));
    const cz = Math.min(hz, Math.max(-hz, p.z - S.z));
    if (Math.hypot(p.x - S.x - cx, p.z - S.z - cz) >= margin) return false;
    const ix = Math.max(0, hx - JUMP_CORNER.edgeInset);
    const iz = Math.max(0, hz - JUMP_CORNER.edgeInset);
    p.x = S.x + Math.min(ix, Math.max(-ix, cx));
    p.z = S.z + Math.min(iz, Math.max(-iz, cz));
    return true;
  }

  /** 側面に食い込んだ p を外へ戻す。prevX / prevZ = 前の tick の位置（速い移動でも、来た側へ戻す） */
  pushOut(p: { x: number; y: number; z: number }, prevX: number, prevZ: number): void {
    const below = S.height - p.y;
    if (!this.on || below <= JUMP.landEpsilon) return;
    const r = PLAYER.radius;
    const margin = below >= r ? r : Math.sqrt(below * (2 * r - below));
    const hx = S.width / 2;
    const hz = S.depth / 2;
    const dx = p.x - S.x;
    const dz = p.z - S.z;
    if (!this.over(p.x, p.z)) {
      const ox = dx - Math.min(hx, Math.max(-hx, dx));
      const oz = dz - Math.min(hz, Math.max(-hz, dz));
      const d = Math.hypot(ox, oz);
      if (d >= margin) return;
      p.x += ox * (margin / d - 1);
      p.z += oz * (margin / d - 1);
      return;
    }
    // 中心まで入った: 前の tick に外にいた軸の、いた側へ。両方の軸（または中で層を ON にした時）は浅い方へ
    const px = prevX - S.x;
    const pz = prevZ - S.z;
    const outX = Math.abs(px) > hx;
    const outZ = Math.abs(pz) > hz;
    const sx = Math.sign(outX ? px : dx) || 1;
    const sz = Math.sign(outZ ? pz : dz) || 1;
    const alongX = outX !== outZ ? outX : hx - sx * dx < hz - sz * dz;
    if (alongX) p.x = S.x + sx * (hx + margin);
    else p.z = S.z + sz * (hz + margin);
  }
}
