// 予兆の色と被弾の色を並べた画像を作る（PBI-79b）: node scripts/telegraph-shots.mjs dist/index.html <出力.png>
// 960x540 と 390x844 で、体格 3 種の 元 / 予兆 0.25 / 予兆 0.9 / 溜め / 敵の被弾 / プレイヤーの被弾。敵の状態を直接作って撮る
import { createRequire } from 'node:module'; import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const [,, html, out] = process.argv; const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader'] });
const cells = [];
for (const size of [[960,540],[390,844]]) {
  const p = await b.newPage({ viewport: { width: size[0], height: size[1] } }); p.on('pageerror', e => console.log(e.message));
  await p.goto(pathToFileURL(html).href + '?fixedClock=1&smokeHold=1&swStage=0');
  await p.evaluate(() => { let n = 5; while (n--) window.__smokeRaf(() => {}); });
  for (const st of ['元','予兆0.25','予兆0.9','溜め','被弾(予兆中)','被弾(ふだん)','プレイヤー被弾']) {
    await p.evaluate((st) => {
      const E = window.__enemies, A = window.__ai, P = window.__player, R = window.__reaction; const H = window.__hurt; H.hit = () => false;
      A.target = () => null; const tick = (n) => { while (n-- > 0) window.__smokeRaf(() => {}); };
      E.forEach((e, i) => { A.enter(A.states.get(e.id), 'idle'); A.states.get(e.id).wait = 99; e.root.position.set(P.position.x + (i < 3 ? [-1.8, 0, 1.8][i] : 60 + i * 5), 0, P.position.z - (i < 3 ? [.6, 2, .6][i] : 60)); });
      tick(40);
      E.slice(0, 3).forEach((e) => { const s = A.states.get(e.id);
        if (/予兆/.test(st)) { A.enter(s, 'telegraph'); const tt = (s.swing?.tuned?.telegraphTime ?? window.__T.ENEMY_AI.telegraphTime); s.t = tt * (/0\.25/.test(st) ? .25 : .9); A.paintTelegraph(s); }
        if (st === '溜め') { A.enter(s, 'telegraph'); const w = s.swing; A.enter(s, 'attack'); s.swing = w; A.beginSwing(s, w); }
        if (/^被弾/.test(st)) { R.push(e.id, 1, 0, 1); const r = R.states.get(e.id); r.flash = 0.08; R.updateFx(0); }
      });
      if (st === 'プレイヤー被弾') { delete H.hit; A.hooks.onAttackHit(E[0], { position: P.position, body: 0 }, 0); tick(2); }
    }, st);
    await p.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    const c = size[0] > 500 ? { x: 280, y: 90, width: 400, height: 260 } : { x: 45, y: 250, width: 300, height: 260 };
    cells.push([size.join('x') + ' ' + st, (await p.screenshot({ clip: c })).toString('base64'), c]);
  }
  await p.close();
}
const p = await b.newPage({ viewport: { width: 1640, height: 900 } });
await p.setContent('<style>body{margin:4px;background:#111;color:#eee;font:13px sans-serif}div{display:inline-block;margin:2px}</style>' + cells.map(([n, s]) => `<div>${n}<br><img src="data:image/png;base64,${s}"></div>`).join(''));
await p.screenshot({ path: out, fullPage: true }); await b.close();
