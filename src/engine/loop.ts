// 固定タイムステップのゲームループ。
import { LOOP } from '../tuning';

export interface LoopCallbacks {
  /** 固定 dt で呼ばれる */
  update: (dt: number) => void;
  /** 毎フレーム。alpha は補間係数 (0..1) */
  render: (alpha: number) => void;
  /** 時間の倍率（省略 = 1）。1 未満で step の頻度を落とす（ジャスト回避のスロー。PBI-42）。dt は固定のまま */
  timeScale?: () => number;
  /** true: 壁時計を読まず 1 フレーム = dt として進める（固定クロック。PBI-52） */
  fixedClock?: boolean;
}

export function startLoop(cb: LoopCallbacks): () => void {
  const dt = LOOP.fixedDt;
  let acc = 0;
  let last = performance.now();
  let raf = 0;

  const frame = (now: number) => {
    const elapsed = cb.fixedClock ? dt : Math.min((now - last) / 1000, dt * LOOP.maxStepsPerFrame);
    acc += elapsed * (cb.timeScale?.() ?? 1);
    last = now;
    while (acc >= dt) {
      cb.update(dt);
      acc -= dt;
    }
    cb.render(acc / dt);
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  return () => cancelAnimationFrame(raf);
}
