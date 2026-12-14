// プレイヤー: 移動と向き。武器のメッシュ（起動時の武器の model）はここで持ち、回転は combat が決める。
// 武器を切り替えたら setWeaponModel でメッシュの寸法・色を作り直す（振りの途中は combat が振り終わりまで待つ）。
import * as THREE from 'three';
import { PLAYER } from '../tuning';
import { currentWeapon } from '../weapons';
import type { InputState } from '../engine/input';
import type { WeaponModel } from '../weapons/types';
import { makeCapsule } from './capsule';

export class Player {
  readonly id = 'player';
  readonly root: THREE.Group;
  /** 剣の回転軸（rotation.y が剣の角度。0 = +X、反時計回り） */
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

  constructor() {
    this.root = makeCapsule(PLAYER);
    this.model = currentWeapon().model;
    this.sword = Player.makeWeaponMesh(this.model);
    this.swordPivot.position.y = this.model.height;
    this.swordPivot.add(this.sword);
    this.swordPivot.visible = false;
    this.root.add(this.swordPivot);
  }

  /** 柄（または刀身）の箱。model.head があれば柄の先端に頭の箱を子として付ける（T 字。PBI-15c） */
  private static makeWeaponMesh(m: WeaponModel): THREE.Mesh {
    // emissive（PBI-16c）: 色そのものを光らせる（省略 = 0 で従来の見た目）
    const mat = (): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: m.color, emissive: m.color, emissiveIntensity: m.emissive ?? 0 });
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(m.length, m.thickness, m.width), mat());
    mesh.position.x = m.handleOffset + m.length / 2;
    if (m.head) {
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(m.head.length, m.head.thickness, m.head.width),
        new THREE.MeshStandardMaterial({ color: m.head.color }),
      );
      head.name = 'head';
      head.position.x = (m.length - m.head.length) / 2;
      mesh.add(head);
    }
    if (m.twin) {
      // 2 本目の刃: 回転軸を挟んで angleDeg 回した位置（親メッシュからの相対で置く）
      const a = THREE.MathUtils.degToRad(m.twin.angleDeg);
      const c = mesh.position.x;
      const twin = new THREE.Mesh(mesh.geometry.clone(), mat());
      twin.name = 'twin';
      twin.position.set(c * Math.cos(a) - c, 0, -c * Math.sin(a));
      twin.rotation.y = a;
      mesh.add(twin);
    }
    return mesh;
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
    this.sword.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.geometry.dispose();
      (o.material as THREE.Material).dispose();
    });
    this.sword = Player.makeWeaponMesh(m);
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

  /** 入力に従って移動する。moveY(+) は画面上方向 = ワールド -Z */
  update(dt: number, input: InputState): void {
    const p = this.root.position;
    p.x += input.moveX * PLAYER.speed * dt;
    p.z -= input.moveY * PLAYER.speed * dt;
    if (Math.hypot(input.moveX, input.moveY) >= PLAYER.facingThreshold) {
      this.facing = Math.atan2(input.moveY, input.moveX);
    }
  }
}
