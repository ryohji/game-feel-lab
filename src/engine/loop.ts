// 固定タイムステップのゲームループ。
import { LOOP } from '../tuning';

export interface LoopCallbacks {
  /** 固定 dt で呼ばれる */
  update: (dt: number) => void;
  /** 毎フレーム。alpha は補間係数 (0..1)。draw=false は GL の描画だけ省く（smoke の同期フレーム送り。PBI-55b） */
  render: (alpha: number, draw: boolean) => void;
  /** 時間の倍率（省略 = 1）。1 未満で step の頻度を落とす（ジャスト回避のスロー。PBI-42）。dt は固定のまま */
  timeScale?: () => number;
  /** true: 壁時計を読まず 1 フレーム = dt として進める（固定クロック。PBI-52） */
  fixedClock?: boolean;
  /** true の間、通常の rAF フレームでは時間を進めず draw だけ呼ぶ（smoke の tick 送り。PBI-55c）。stepFrame は進める */
  hold?: boolean;
  /** hold 中のフレームで呼ぶ描画（時間は進めない） */
  draw?: () => void;
}

export interface LoopHandle {
  stop: () => void;
  /** 固定クロック時のみ: rAF 1 回分のフレームを同期で進める（描画は省く）。smoke の tick 送り（PBI-55b） */
  stepFrame: () => void;
}

export function startLoop(cb: LoopCallbacks): LoopHandle {
  const dt = LOOP.fixedDt;
  let acc = 0;
  let last = performance.now();
  let raf = 0;

  const advance = (now: number, draw: boolean) => {
    const elapsed = cb.fixedClock ? dt : Math.min((now - last) / 1000, dt * LOOP.maxStepsPerFrame);
    acc += elapsed * (cb.timeScale?.() ?? 1);
    last = now;
    while (acc >= dt) {
      cb.update(dt);
      acc -= dt;
    }
    cb.render(acc / dt, draw);
  };
  const frame = (now: number) => {
    if (cb.hold) { last = now; cb.draw?.(); }
    else advance(now, true);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return {
    stop: () => cancelAnimationFrame(raf),
    stepFrame: () => { if (cb.fixedClock) advance(performance.now(), false); },
  };
}
