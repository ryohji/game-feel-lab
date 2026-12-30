// 水や泥を踏む足（PBI-75e1b2 で水しぶき splash.ts から分けた。泥はね mudSplash.ts と共用）: 進んだ距離で歩き・突撃を、イベントで踏み切り・着地を知らせる。
import type * as THREE from 'three';
import { onJump, onLand } from '../engine/events';
import { STAGE } from '../tuning';
import { stageHeight } from './stage';

type Kind = 'walk' | 'jump' | 'land' | 'rush';
interface Config { touch: number; rushSpeed: number; enemyScale: number; powerSpeed: number; maxPower: number; kinds: Record<Kind, { spacing: number }> }
interface Foot { root: THREE.Object3D; scale: number; x: number; z: number; run: number }
/** (dx, dz) = 進む向き（0, 0 = その場）、power = 粒の数の倍率 */
type Emit = (kind: Kind, x: number, z: number, dx: number, dz: number, power: number) => void;

export class Footfall {
  private readonly feet: Foot[];

  /** enemies の粒は C.enemyScale 倍 */
  constructor(private readonly C: Config, player: { id: string; root: THREE.Object3D }, enemies: readonly { root: THREE.Object3D }[], private readonly emit: Emit) {
    const foot = (root: THREE.Object3D, scale: number): Foot => ({ root, scale, x: root.position.x, z: root.position.z, run: 0 });
    this.feet = [foot(player.root, 1), ...enemies.map((e) => foot(e.root, C.enemyScale))];
    const at = (kind: Kind) => ({ entityId, speed }: { entityId: string; speed: number }): void => {
      const p = player.root.position;
      if (entityId === player.id) emit(kind, p.x, p.z, 0, 0, Math.min(C.maxPower, speed / C.powerSpeed));
    };
    onJump(at('jump'));
    onLand(at('land'));
  }

  /** 1 tick ごと（体の移動が済んだ後）。inside = その場所が水・泥の中か、onEnemy = 敵の分を出した後 */
  step(dt: number, inside: (x: number, z: number) => unknown, onEnemy: () => void): void {
    for (const f of this.feet) {
      const { x, y, z } = f.root.position;
      const [dx, dz] = [x - f.x, z - f.z];
      const move = Math.hypot(dx, dz);
      f.x = x;
      f.z = z;
      // 外・宙にいる間・位置の置き直しは数えない。入った最初の一歩はすぐ出す
      if (!inside(x, z) || y - stageHeight(x, z) > this.C.touch) { f.run = Infinity; continue; }
      if (move > STAGE.cliff.maxMove || move === 0) continue;
      const kind = move / dt >= this.C.rushSpeed ? 'rush' : 'walk';
      f.run += move;
      if (f.run < this.C.kinds[kind].spacing) continue;
      f.run = 0;
      this.emit(kind, x, z, dx / move, dz / move, f.scale);
      if (f.scale !== 1) onEnemy();
    }
  }

  reset(): void {
    for (const f of this.feet) { f.x = f.root.position.x; f.z = f.root.position.z; f.run = Infinity; }
  }
}
