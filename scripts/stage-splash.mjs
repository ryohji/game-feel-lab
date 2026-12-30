// 浅瀬の水しぶき（PBI-75e1a2）を場面ごとに数える: npm run build && node scripts/stage-splash.mjs [dist/index.html] [--shots=<前置き>][--stage=marsh]（960x540 と 390x844 で 4 場面 + 敵を撮る。--stage=marsh = ぬかるみの泥はね PBI-75e1b2）
//   splashing はブラウザの中で動く。smoke.mjs も同じ物を回す。歩き・踏み切り・降りる・突撃・回避・敵の歩きを、水の真ん中・岸のすぐ外（水際から 0.15m）・離れた草地で行う
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { STAGE_KINDS } from '../src/tuning.ts';

export const RIVER = STAGE_KINDS.river.slow.river;
/** 湿地: 1 つ目のぬかるみの真ん中・そのすぐ外・離れた草地（どれも +x へ進んで別のぬかるみに入らない） */
export const MARSH = { spots: STAGE_KINDS.marsh.slow.spots, grass: [-2.5, -2] };
/** 引数 [RIVER か MARSH, stop]。MARSH では「水」を泥と読む（rings = 跡の数）。戻り値: 場所 → 動き → { 種類ごとの回数の増え, drops = 粒の増え, peak / rings = 同時に見えた粒と輪の最大, wrong = 水の外にいる tick に増えた回数 }。stop = [動き, 種類] なら、水の真ん中でその種類が出た数 tick 後に止めて返す（撮影用） */
export const splashing = ([R, stop]) => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const tick = window.__battle.deps.step;
  const mud = R.spots; const W = mud ? window.__mudSplash : window.__splash;
  const mid = (x) => R.z + R.bend * Math.sin(x * R.bendK + R.phase); const half = (x) => R.half + R.swell * Math.sin(x * R.swellK);
  const edge = (q) => (mud ? Math.min(...mud.map((s) => Math.hypot(q.x - s.x, q.z - s.z) - s.radius)) : Math.abs(q.z - mid(q.x)) - half(q.x));
  const places = mud ? [['水', mud[0].x - 0.5, mud[0].z], ['岸', mud[0].x, mud[0].z - mud[0].radius - 0.15], ['草地', ...R.grass]] : [['水', -0.5, mid(-0.5)], ['岸', -0.5, mid(-0.5) - half(-0.5) - 0.15], ['草地', 2, 0]];
  const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
  const put = (q, x, z) => { q.x = x; q.z = z; q.y = S.height(x, z); };
  const ai = (on) => { if (A.enabled !== on) A.toggle(); };
  let m; let body; let left = -1;
  const run = (n, until) => {
    for (let i = 0; i < n && left !== 0 && !until?.(); i++) {
      const c = { ...W.count }; tick(); W.update(1 / 60);
      const add = Object.keys(c).filter((k) => W.count[k] > c[k]);
      if (add.length && ![body, ...(mud && A.enabled ? E.map((e) => e.root) : [])].some((b) => edge(b.position) < 0)) m.wrong++; // 湿地の「敵」は、ほかの敵が踏む分も正しい
      m.peak = Math.max(m.peak, W.activeDrops); m.rings = Math.max(m.rings, W.activeRings ?? W.activeMarks);
      if (left > 0) left--; else if (stop && add.includes(stop[1])) left = stop[2];
    }
  };
  const acts = {
    歩く: (x, z) => { key('KeyD', true); run(45); key('KeyD', false); run(20); },
    跳ぶ: () => { key('KeyF', true); run(60, () => J.airborne); run(200, () => !J.airborne); key('KeyF', false); run(40); },
    突撃: () => { key('KeyK', true); run(60); key('KeyK', false); run(60); },
    回避: () => { key('KeyD', true); key('Space', true, true); run(3); key('Space', false, true); run(40); key('KeyD', false); run(20); },
    敵: (x, z) => { const e = E[0]; body = e.root; put(e.root.position, x - 1.5, z); put(P.position, x + 3, z); S.settleEnemies(); J.snap(); ai(true); run(60); if (left) ai(false); run(20); },
  };
  const out = {};
  for (const [where, x, z] of places) {
    out[where] = {};
    for (const [name, act] of Object.entries(acts)) {
      if (stop && (where !== '水' || name !== stop[0])) continue;
      ai(false); body = P.root; m = { peak: 0, rings: 0, wrong: 0 };
      E.forEach((e, i) => put(e.root.position, -22 + i * 1.5, 22)); put(P.position, x, z); S.settleEnemies(); J.snap(); window.__reaction.clear(); P.facing = 0;
      const [l] = [left]; left = -1; const s = stop; stop = undefined; run(60); stop = s; left = l; put(P.position, x, z); J.snap(); P.facing = 0;
      m = { peak: 0, rings: 0, wrong: 0 }; const c = { ...W.count }; const n = W.emitted; body = P.root;
      act(x, z);
      out[where][name] = { ...Object.fromEntries(Object.keys(c).map((k) => [k, W.count[k] - c[k]])), drops: W.emitted - n, ...m };
      if (stop) return out;
    }
  }
  return out;
};
/** 水の真ん中で、動きごとに 1 回以上出るはずの種類 */
export const SPLASH_WANT = { 歩く: ['walk'], 跳ぶ: ['jump', 'land'], 突撃: ['rush'], 回避: ['rush'], 敵: ['walk', 'enemy'] };

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
  const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
  const stage = process.argv.find((a) => a.startsWith('--stage='))?.slice(8) ?? 'river'; const where = stage === 'marsh' ? MARSH : RIVER;
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }); const errors = [];
  const open = async (viewport, q) => {
    const page = await browser.newPage({ viewport }); page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&stage=${stage}&weapon=spear&enemyBattle=0&${q}`); await page.waitForFunction(() => window.__stage && window.__smokeRaf); return page;
  };
  if (!shots) for (const q of ['swStage=1', 'swStage=0']) {
    const page = await open({ width: 960, height: 540 }, q); const r = await page.evaluate(splashing, [where]); await page.close();
    for (const [at, acts] of Object.entries(r)) for (const [k, v] of Object.entries(acts)) console.log(`${q} ${at} ${k} ${JSON.stringify(v)}`);
  } else for (const [w, h] of [[960, 540], [390, 844]]) for (const [name, act, kind, after] of [['walk', '歩く', 'walk', 12], ['jump', '跳ぶ', 'jump', 6], ['land', '跳ぶ', 'land', 7], ['rush', '突撃', 'rush', 9], ['enemy', '敵', 'enemy', 12]]) {
    const page = await open({ width: w, height: h }, 'swStage=1'); await page.evaluate(splashing, [where, [act, kind, after]]);
    await page.evaluate(() => { window.__gfl.simPaused = true; window.__gfl.freezeFx = true; return new Promise((r) => { let n = 90; const g = () => (n-- > 0 ? window.__smokeRaf(g) : r()); g(); }); });
    await page.screenshot({ path: `${shots}-${name}-${w}.png` }); await page.close();
  }
  console.log(`エラー ${errors.length}`, errors.slice(0, 3));
  await browser.close();
}
