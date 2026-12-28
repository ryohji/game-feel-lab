// 俯瞰で自キャラ（足元〜頭の円柱）が画面の内側に収まるかを、原因の切り分けつきで測る（PBI-75b5）: node scripts/stage-view.mjs [dist/index.html] [--shots=<前置き>]
// 余白 = 円柱（半径 PLAYER.radius・高さ = 体の全高）の画面上の外枠と、画面の 4 辺との最小の距離 (px。負 = 切れる)
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLAYER } from '../src/tuning.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const setup = ({ radius: R, length: L }) => {
  const P = window.__player; const E = window.__enemies; const C = window.__camera; const H = window.__stage.height; const V = window.__cameraView;
  const step = (n, each) => new Promise((res) => { const g = () => { each?.(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
  if (window.__ai.enabled) window.__ai.toggle();
  E.forEach((e, i) => { e.root.position.set(-20 + i * 2, 0, -20); e.root.position.y = H(e.root.position.x, -20); });
  const v = P.position.clone();
  /** 余白 [左, 右, 上, 下] (px)。lift = 高さを変えた時 */
  const margin = (y = P.position.y) => {
    C.updateMatrixWorld(); const m = [1e9, 1e9, 1e9, 1e9]; const { clientWidth: w, clientHeight: h } = document.querySelector('canvas');
    for (let i = 0; i < 16; i++) for (const up of [0, 2 * R + L]) {
      v.set(P.position.x + Math.cos(i * Math.PI / 8) * R, y + up, P.position.z + Math.sin(i * Math.PI / 8) * R).project(C);
      const x = (v.x + 1) / 2 * w; const q = (1 - v.y) / 2 * h; m[0] = Math.min(m[0], x); m[1] = Math.min(m[1], w - x); m[2] = Math.min(m[2], q); m[3] = Math.min(m[3], h - q);
    }
    return m;
  };
  window.__sv = { P, H, V, step, margin };
};
const POINTS = [[0, 0], [3, 0], [4, 0], [5, 0], [5, 2], [6, 2], [6, -1], [8, 5], [10, 0], [-4, 0], [-5, 3], [-7, -2], [-10, 0], [3, 6], [0, 5], [0, 8], [0, -6], [0, -9], [15, 15], [-15, -15], [22, 0]];
const f = (x, n = 2) => x.toFixed(n).padStart(7);
for (const size of [{ width: 390, height: 844 }, { width: 960, height: 540 }]) {
  const got = {};
  for (const on of [0, 1]) {
    const page = await browser.newPage({ viewport: size });
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=${on}&weapon=sword&cameraView=overhead`);
    await page.waitForFunction(() => window.__stage && window.__smokeRaf); await page.evaluate(setup, PLAYER);
    got[on] = await page.evaluate(async (pts) => {
      const { P, H, V, step, margin } = window.__sv; const out = [];
      for (const [x, z] of pts) { P.position.set(x, H(x, z), z); P.facing = 0; await step(400); const m = margin(); out.push({ x, z, h: H(x, z), m, low: Math.min(...margin(0)), min: Math.min(...m), focus: V.focusPoint }); }
      return out;
    }, POINTS);
    // 動いている間: 毎 tick の余白の最小と注視点の移動の最大。最後に視点を切り替えた時の移動（参考）
    got[`w${on}`] = await page.evaluate(async () => {
      const { P, H, V, step, margin } = window.__sv; const out = {};
      const key = (code, down, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, shiftKey, bubbles: true }));
      const run = async (name, x, z, act) => {
        P.position.set(x, H(x, z), z); await step(200); const r = { min: 1e9, move: 0, off: 0, end: 0 }; let last = V.focusPoint;
        await act((n) => step(n, () => { const m = Math.min(...margin()); r.min = Math.min(r.min, m); if (m < 24) r.off++; const q = V.focusPoint; r.move = Math.max(r.move, Math.hypot(q[0] - last[0], q[2] - last[2])); last = q; }));
        r.end = Math.min(...margin()); out[name] = r;
      };
      const walk = (codes, n) => async (s) => { codes.forEach((c) => key(c, true)); await s(n); codes.forEach((c) => key(c, false)); await s(60); };
      for (const [name, codes] of [['右', ['KeyD']], ['左', ['KeyA']], ['奥', ['KeyW']], ['手前', ['KeyS']], ['右手前', ['KeyD', 'KeyS']], ['左奥', ['KeyA', 'KeyW']]]) await run(`歩き ${name}`, 0, 0, walk(codes, 240));
      await run('歩き 右→左', 0, 0, async (s) => { await walk(['KeyD'], 120)(s); await walk(['KeyA'], 240)(s); });
      await run('ジャンプ 右端', 6, 2, async (s) => { key('KeyF', true); await s(8); key('KeyF', false); await s(80); });
      await run('回避 5 回 右', 3, 0, async (s) => { key('KeyD', true); for (let i = 0; i < 5; i++) { key('ShiftLeft', true, true); await s(6); key('ShiftLeft', false); key('Space', true, true); await s(3); key('Space', false, true); await s(25); } key('KeyD', false); await s(120); });
      await run('視点の切替 (6,2)', 6, 2, async (s) => { V.toggle(); await s(120); V.toggle(); await s(120); });
      // 寄せた所で揺れと急降下の沈みを出す: 注視点は動かず、カメラのずれは原点での同じ演出と同じ量で、終わると基準へ戻る
      const fx = async (x, z) => {
        P.position.set(x, H(x, z), z); await step(400); const C = window.__camera; const K = window.__shake; const c0 = C.position.clone(); const f0 = V.focusPoint; const r = { cam: 0, focus: 0 };
        K.time = 0; K.trauma = 1; window.__slamSink.land(3);
        await step(90, () => { r.cam = Math.max(r.cam, C.position.distanceTo(c0)); r.focus = Math.max(r.focus, ...V.focusPoint.map((q, i) => Math.abs(q - f0[i]))); });
        await step(120); r.back = C.position.distanceTo(c0); return r;
      };
      out.fx = [await fx(0, 0), await fx(8, 5)];
      return out;
    });
    if (shots) for (const [x, z] of [[6, 2], [8, 5], [-7, -2], [15, 15]]) {
      await page.evaluate(async ([a, b]) => { const { P, H, step } = window.__sv; P.position.set(a, H(a, b), b); await step(400); }, [x, z]);
      await page.screenshot({ path: `${shots}-${size.width}-stage${on}_${x}_${z}.png` });
    }
    await page.close();
  }
  console.log(`\n${size.width}x${size.height}  (x, z)  地面の高さ | OFF の余白 | ON の余白  同じ視点で高さ 0 なら | ON の左 右 上 下 | 注視点 ON`);
  POINTS.forEach((p, i) => { const a = got[0][i]; const b = got[1][i]; console.log(`${String(p).padStart(8)} ${f(b.h)} |${f(a.min, 0)} |${f(b.min, 0)} ${f(b.low, 0)} |${b.m.map((q) => f(q, 0)).join('')} | ${b.focus.map((q) => f(q)).join('')}`); });
  console.log('動き: 余白の最小 (px) OFF → ON、24px 未満の tick、終わりの余白 | 注視点の移動の最大 (m/tick)');
  const fx = got.w1.fx; delete got.w1.fx;
  console.log(`  揺れ + 急降下の沈み（原点 / (8,5)）: カメラのずれ ${fx.map((r) => f(r.cam, 4))}m、注視点の動き ${fx.map((r) => r.focus.toExponential(1))}、終わった後のずれ ${fx.map((r) => r.back.toExponential(1))}`);
  for (const n of Object.keys(got.w1)) { const a = got.w0[n]; const b = got.w1[n]; console.log(`  ${n}: ${f(a.min, 0)} → ${f(b.min, 0)}、${b.off}t、${f(b.end, 0)} | ${f(b.move, 4)}（OFF ${f(a.move, 4)}）`); }
}
console.log(`エラー ${errors.length}`, errors.slice(0, 3)); await browser.close();
