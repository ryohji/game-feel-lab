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

  private static makeWeaponMesh(m: WeaponModel): THREE.Mesh {
    const mesh = new THREE.Mesh(
      new THREE.BoxGeometry(m.length, m.thickness, m.width),
      new THREE.MeshStandardMaterial({ color: m.color }),
    );
    mesh.position.x = m.handleOffset + m.length / 2;
    return mesh;
  }

  /** 武器の見た目を差し替える（同じ model なら何もしない）。古いメッシュは破棄する */
  setWeaponModel(m: WeaponModel): void {
    if (m === this.model) return;
    this.model = m;
    this.swordPivot.remove(this.sword);
    this.sword.geometry.dispose();
    (this.sword.material as THREE.Material).dispose();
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
