// ステップバック（PBI-80a）の前後の並び: node scripts/enemy-defend-shots.mjs [出力.png]
// 小（右・二刀）が中（左・剣）を攻撃する同じ場面を、守り ON（必ず下がる）/ OFF × 今の既定 / モデル OFF で、予兆の始まりから同じ tick に撮る。見出し = 中の状態と 2 体の距離
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const html = pathToFileURL(resolve(import.meta.dirname, '../dist/index.html')).href;
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const out = process.argv[2] ?? 'screenshots/pbi80a-stepback.png'; const cells = [];
for (const [q, name] of [['', '既定'], ['&swModel=0', 'モデル OFF']]) for (const defend of [1, 0]) {
  const p = await b.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => console.log(e.message));
  await p.goto(`${html}?fixedClock=1&smokeHold=1&enemyDefend=${defend}${q}`);
  await p.evaluate(() => { const E = window.__enemies, A = window.__ai, P = window.__player.position; for (let i = 0; i < 5; i++) window.__smokeRaf(() => {});
    A.defend.rand = () => 0; const T = A.target;
    // 中（剣）が左、小（二刀）が右: 小が中を攻撃する。ほかは遠く
    E.forEach((e, i) => { A.enter(A.states.get(e.id), 'idle', 99); e.root.position.set(P.x + (i === 2 ? -0.9 : i === 0 ? 0.5 : 50 + i * 4), 0, P.z - (i === 2 || i === 0 ? 1.8 : 50)); }); window.__stage.settleEnemies();
    const M = E[2], K = E[0]; const as = (e) => ({ position: e.root.position, body: 0, enemy: e });
    A.target = (e) => (e === M ? as(K) : e === K ? as(M) : null); A.states.get(K.id).wait = 0; A.enter(A.states.get(K.id), 'telegraph'); });
  let t = 0;
  for (const at of [24, 30, 36, 42, 50]) {
    await p.evaluate((n) => { while (n--) window.__smokeRaf(() => {}); }, at - t); t = at;
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const st = await p.evaluate(() => { const E = window.__enemies; const m = E[2].root.position; const k = E[0].root.position; return `${window.__ai.stateOf(E[2].id)} ${Math.hypot(m.x - k.x, m.z - k.z).toFixed(2)}m`; });
    cells.push([`${name} 守り${defend ? 'ON' : 'OFF'} t${at} ${st}`, (await p.screenshot({ clip: { x: 270, y: 60, width: 360, height: 270 } })).toString('base64')]);
  }
  await p.close();
}
const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
await p.setContent('<style>body{margin:4px;background:#111;color:#eee;font:13px sans-serif}div{display:inline-block;margin:2px}img{width:290px}</style>' + cells.map(([n, s]) => `<div>${n}<br><img src="data:image/png;base64,${s}"></div>`).join(''));
await p.screenshot({ path: out, fullPage: true }); await b.close();
