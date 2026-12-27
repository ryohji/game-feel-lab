// プレイヤーの今の動作を体の見た目（bodyAction.ts）へ渡す形にまとめる（PBI-74b）。読むだけで、武器・判定・状態は変えない。
import * as THREE from 'three';
import { DEFENSE, SPEAR, WHIP } from '../tuning';
import { layers } from '../engine/layers';
import { WEAPONS } from '../weapons';
import type { BodyAct, BodyWeapon, BodyWind } from './bodyAction';
import type { BowFx } from './bowFx';
import type { Combat } from './combat';
import type { Defense } from './defense';
import type { Jump } from './jump';
import type { Player } from './player';
import type { SpearCharge } from './spearCharge';
import type { SpearChargeFx } from './spearChargeFx';

export interface PlayerActDeps {
  player: Player; combat: Combat; jump: Jump; defense: Defense; bowFx: BowFx;
  charges: SpearCharge[]; spearChargeFx: SpearChargeFx;
}

export function makePlayerAct(d: PlayerActDeps): () => BodyAct {
  const w: BodyWeapon = { id: '', axis: new THREE.Vector3(), base: new THREE.Vector3(), dir: new THREE.Vector3(), yaw: 0, slam: false, thrust: 0, string: null };
  /** 軸 from から、柄の手元の端が handle m 先にある武器 */
  const set = (id: string, from: THREE.Object3D, handle: number): BodyWeapon => {
    w.id = id; w.yaw = from.rotation.y; w.slam = false; w.thrust = 0; w.string = null;
    w.axis.copy(from.position);
    w.dir.set(1, 0, 0).applyQuaternion(from.quaternion);
    w.base.copy(w.axis).addScaledVector(w.dir, handle);
    return w;
  };
  const weapon = (): BodyWeapon | null => {
    const { player, combat, bowFx } = d;
    if (d.spearChargeFx.stance.visible && d.charges.some((c) => c.charging)) return set('spear', d.spearChargeFx.stance, SPEAR.handleOffset);
    const pivot = player.swordPivot;
    if (!pivot.visible) return null;
    const model = player.weaponModel;
    const id = Object.keys(WEAPONS).find((k) => WEAPONS[k].model === model) ?? '';
    set(id, pivot, player.sword.position.x - model.length / 2);
    w.slam = combat.slamStep;
    w.thrust = player.sword.position.x - model.length / 2 - model.handleOffset;
    if (bowFx.shapeVisible) { w.base.copy(w.axis).addScaledVector(w.dir, bowFx.gripX); w.string = bowFx.nockX; }
    const whip = layers.isOn('swWeapon') ? combat.whipPose : null; // しなる鞭の根元は回転軸の角度とずれている
    if (whip) {
      w.yaw = whip.angleAt(WHIP.handleOffset);
      w.dir.set(Math.cos(w.yaw), 0, -Math.sin(w.yaw));
      w.base.copy(w.axis).addScaledVector(w.dir, WHIP.handleOffset);
    }
    return w;
  };
  /** 溜め（引く動作のある段）と、突撃の長押し（武器を出す前に身を沈める） */
  const wind = (): BodyWind | null => {
    const step = d.combat.windupPose;
    if (step) return step;
    const c = d.charges.find((x) => x.pressRatio > 0);
    return c && !d.combat.isSwinging ? { family: 'thrust', ratio: c.pressRatio } : null;
  };
  const dirOf = (c: SpearCharge): { dx: number; dz: number } => ({ dx: Math.cos(c.angle), dz: -Math.sin(c.angle) });
  return () => {
    const dash = d.charges.find((c) => c.charging);
    return {
      weapon: weapon(),
      air: d.jump.airborne, rising: d.jump.rising, diving: d.jump.slamming,
      guard: d.defense.state === 'guard',
      evade: d.defense.state === 'evade' && DEFENSE.evadeTime > 0 ? d.defense.evadeDir : null,
      dash: dash ? dirOf(dash) : null,
      wind: wind(), ready: false,
    };
  };
}
