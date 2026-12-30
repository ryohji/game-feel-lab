// 受け流し（PBI-80b）の並び: node scripts/enemy-parry-shots.mjs [出力.png] [--size=390x844]
// 小（右・二刀）が中（左・剣）を攻撃する場面を 受け流し / ステップバック / 守り OFF（被弾）× モデル ON / OFF で、続けてプレイヤーの剣を中が受け流す / 受ける場面を撮る。乱数を固定して守りを選ばせる
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const html = pathToFileURL(resolve(import.meta.dirname, '../dist/index.html')).href;
const args = process.argv.slice(2);
const out = args.find((a) => !a.startsWith('--')) ?? 'screenshots/pbi80b-parry.png'; const cells = [];
const [width, height] = (args.find((a) => a.startsWith('--size='))?.slice(7) ?? '960x540').split('x').map(Number);
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const ROWS = [['受け流し', 'parry', 1, ''], ['ステップバック', 'stepback', 1, ''], ['守り OFF', '', 0, ''], ['受け流し・モデル OFF', 'parry', 1, '&swModel=0'], ['プレイヤーの剣を受け流す', 'parry', 1, '', true], ['プレイヤーの剣・守り OFF', '', 0, '', true]];
for (const [name, move, defend, q, player] of ROWS) {
  const p = await b.newPage({ viewport: { width, height } }); p.on('pageerror', (e) => console.log(e.message));
  await p.goto(`${html}?fixedClock=1&smokeHold=1&weapon=sword&enemyDefend=${defend}${q}`);
  await p.evaluate(([move, player]) => { const E = window.__enemies, A = window.__ai, P = window.__player.position; for (let i = 0; i < 5; i++) window.__smokeRaf(() => {});
    const c = A.defend.tuning.chance[player ? 'player' : 'enemy'].medium; A.defend.rand = () => (move === 'parry' ? c.stepback + c.parry / 2 : 0); const T = A.target;
    const F = window.__player.facing; const M = E[2], K = E[0];
    E.forEach((e, i) => { A.enter(A.states.get(e.id), 'idle', 99); e.root.position.set(P.x + (i === 2 ? -0.9 : i === 0 ? 0.5 : 50 + i * 4), 0, P.z - (i === 2 || i === 0 ? 1.8 : 50)); });
    if (player) { K.root.position.set(80, 0, 80); M.root.position.set(P.x + Math.cos(F) * 1.4, 0, P.z - Math.sin(F) * 1.4); }
    window.__stage.settleEnemies();
    if (player) return;
    const as = (e) => ({ position: e.root.position, body: 0, enemy: e });
    A.target = (e) => (e === M ? as(K) : e === K ? as(M) : T(e, 'idle')); A.states.get(K.id).wait = 0; A.enter(A.states.get(K.id), 'telegraph'); }, [move, player]);
  // 弾いた（当たった）tick を 0 として並べる
  let t = 0; let hit = -1; let seen = 0;
  const shot = async (label) => {
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    const clip = { x: width / 2 - 190, y: height / 2 - 210, width: 360, height: 290 };
    cells.push([`${name} ${label}`, (await p.screenshot({ clip })).toString('base64')]);
  };
  const step = () => p.evaluate(() => { window.__smokeRaf(() => {}); const A = window.__ai, M = window.__enemies[2]; return { s: A.stateOf(M.id), n: (A.defend.made.deflected ?? 0) + window.__combat.hits + (window.__reaction.isStaggered(M.id) ? 1 : 0), d: !!A.states.get(M.id).defend }; });
  if (player) await p.evaluate(() => { const k = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true })); k('keydown'); window.__smokeRaf(() => {}); k('keyup'); });
  for (; t < 90 && seen < 4; t++) {
    const r = await step();
    if (seen === 0 && (r.d || (!defend && t === (player ? 1 : 26)))) { for (let i = 0; i < 3 && !player; i++, t++) await step(); seen = 1; await shot(`前 t${t}`); }
    if (hit < 0 && (r.n > 0 || (move === 'stepback' && seen && !r.d))) { hit = t; await shot(`0 ${r.s}`); seen = 2; }
    else if (hit >= 0 && (t === hit + 5 || t === hit + 12)) { await shot(`+${t - hit} ${r.s}`); seen++; }
  }
  while (cells.length % 4) cells.push(['—', '']);
  await p.close();
}
const p = await b.newPage({ viewport: { width: 1100, height: 900 } });
await p.setContent('<style>body{margin:4px;background:#111;color:#eee;font:12px sans-serif}div{display:inline-block;margin:2px}img{width:262px}</style>' + cells.map(([n, s]) => `<div>${n}<br><img src="data:image/png;base64,${s}"></div>`).join(''));
await p.screenshot({ path: out, fullPage: true }); await b.close();
