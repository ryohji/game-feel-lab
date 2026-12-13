// プレイヤー: 移動と向き。武器のメッシュ（起動時の武器の model）はここで持ち、回転は combat が決める。
// 12b で武器を切り替える時はメッシュの寸法・色を作り直す必要がある。
import * as THREE from 'three';
import { PLAYER } from '../tuning';
import { currentWeapon } from '../weapons';
import type { InputState } from '../engine/input';
import { makeCapsule } from './capsule';

export class Player {
  readonly id = 'player';
  readonly root: THREE.Group;
  /** 剣の回転軸（rotation.y が剣の角度。0 = +X、反時計回り） */
  readonly swordPivot = new THREE.Group();
  readonly sword: THREE.Mesh;
  /** 向き（ラジアン。0 = +X、反時計回り＝画面上方向が +π/2） */
  facing = PLAYER.initialFacing;

  constructor() {
    this.root = makeCapsule(PLAYER);
    const m = currentWeapon().model;
    this.sword = new THREE.Mesh(
      new THREE.BoxGeometry(m.length, m.thickness, m.width),
      new THREE.MeshStandardMaterial({ color: m.color }),
    );
    this.sword.position.x = m.handleOffset + m.length / 2;
    this.swordPivot.position.y = m.height;
    this.swordPivot.add(this.sword);
    this.swordPivot.visible = false;
    this.root.add(this.swordPivot);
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
