// 固定タイムステップのゲームループ。
import { LOOP } from '../tuning';

export interface LoopCallbacks {
  /** 固定 dt で呼ばれる */
  update: (dt: number) => void;
  /** 毎フレーム。alpha は補間係数 (0..1) */
  render: (alpha: number) => void;
}

export function startLoop(cb: LoopCallbacks): () => void {
  const dt = LOOP.fixedDt;
  let acc = 0;
  let last = performance.now();
  let raf = 0;

  const frame = (now: number) => {
    acc += Math.min((now - last) / 1000, dt * LOOP.maxStepsPerFrame);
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
