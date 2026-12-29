// 体の動き（PBI-74a。層 swModel）: 待機と歩きの姿勢を骨組みに付ける。見た目だけで、シミュレーションの値は読むだけ。
// 1 tick = reset → 待機 → 歩き → 足を地面に合わせる、の順に足し合わせる。動作の口（act）がある体は、武器の構え・跳躍・回避など（PBI-74b、bodyAction.ts）を続けて足す。
import { type MotionSpec } from '../tuning';
import { BodyAction, type BodyAct } from './bodyAction';
import type { Rig } from './rig';

export class BodyMotion {
  /** 歩きの位相 (rad) と混ぜる割合（0 = 待機、1 = 走り） */
  phase = 0;
  walk = 0;
  private time = 0;

  readonly action: BodyAction | null;

  constructor(private readonly spec: MotionSpec, private readonly act: () => BodyAct | null) {
    this.action = spec.action ? new BodyAction(spec.action) : null;
  }

  /** 手と握り位置の距離（scripts・smoke 用） */
  handGap(rig: Rig): [number, number] | null {
    const act = this.act();
    return act ? this.action?.handGap(rig, act) ?? null : null;
  }

  /** 1 tick 進める。vx, vz = 移動速度（ワールド m/s）、facing = 体の向き（rad）、pace = 足元の地面の移動の倍率（PBI-75d1b: 遅い地面では歩幅を縮めず、運ぶ速さだけ落とす = 足が滑らない） */
  step(dt: number, vx: number, vz: number, facing: number, pace = 1): void {
    const w = this.spec.walk;
    const speed = Math.hypot(vx, vz);
    const goal = Math.min(1, speed / (w.fullSpeed * pace));
    const d = dt / w.blendTime;
    this.walk += Math.max(-d, Math.min(d, goal - this.walk));
    // 向きと逆へ動く間は足を後ろへ運ぶ（z は画面下が +）
    const back = vx * Math.cos(facing) - vz * Math.sin(facing) < 0;
    this.phase = this.walk > 0 ? (this.phase + (back ? -1 : 1) * speed * dt * w.phasePerMeter) % (Math.PI * 2) : 0;
    this.time = (this.time + dt) % this.spec.breath.period;
    const act = this.act();
    if (act) this.action?.step(dt, act, facing);
  }

  pose(rig: Rig, facing: number): void {
    const { idle, breath, walk: w } = this.spec;
    const k = this.walk;
    rig.reset();
    rig.add(idle, 1);
    rig.add(breath.add, ((1 - Math.cos((this.time / breath.period) * Math.PI * 2)) / 2) * (1 - k));
    if (k > 0) {
      const s = Math.sin(this.phase); const c = Math.cos(this.phase);
      rig.add(w.lean, k);
      rig.add(w.swing, s * k, true);
      for (const [side, z] of [['R', 1], ['L', -1]] as const) {
        rig.turn(`shin${side}`, -Math.max(0, c * z) * w.kneeLift * k * (Math.PI / 180));
        const leg = (rig.bones.get(`thigh${side}`)?.rotation.z ?? 0) + (rig.bones.get(`shin${side}`)?.rotation.z ?? 0);
        rig.turn(`foot${side}`, -leg * w.footLevel);
      }
    }
    const lift = w.bounce * k * Math.abs(Math.cos(this.phase));
    const act = this.act();
    if (this.action && act) this.action.apply(rig, act, facing, lift, k);
    else rig.ground(lift);
  }
}
