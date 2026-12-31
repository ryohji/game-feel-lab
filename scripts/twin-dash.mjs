// 二刀の突進斬り（長押し）の当たりの表（PBI-83）。npm run build の後に使う。
//   node scripts/twin-dash.mjs [測るビルドの dist/index.html]   0.5〜5.0m（0.5m 刻み）× 小・中・大 × 構え方 × ずれ。数字 = 1 回の長押しで当たった回数。決まりを外れたら FAIL
//     続けて、正面 0.3〜3.5m の 0.05m 刻みと、進路に敵 3 体を並べた時（1 体 1 回）も見る
//   node scripts/twin-dash.mjs [html] trace   正面 小・中の、当たるはずの頃の毎 tick の位置（原因を見る）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const args = process.argv.slice(2);
const html = pathToFileURL(resolve(args.find((a) => a.endsWith('.html')) ?? resolve(import.meta.dirname, '../dist/index.html'))).href;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (q) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${q}: ${m.text()}`); });
  await page.goto(`${html}?fixedClock=1&smokeHold=1&enemyAI=0&weapon=twin&swStage=0&${q}`);
  await page.waitForFunction(() => window.__smokeRaf && window.__life);
  await page.evaluate(() => {
    const E = window.__enemies; const P = window.__player; const C = window.__combat;
    window.__life.mortal = false;
    const tick = (n = 1) => { for (let i = 0; i < n; i++) window.__smokeRaf(() => {}); };
    const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
    window.sizes = () => Object.fromEntries(E.map((e, i) => [e.size ?? e.def?.size ?? i, i]).reverse());
    // who = 敵の番号、d = 前の距離、lat = 横のずれ (m)、run = 走りながら（押す前から → を押し続ける）
    window.dash = (who, d, lat, run, line = []) => { // line = 一緒に並べる敵 [番号, 前の距離, 横]
      tick(90);
      E.forEach((e, i) => e.root.position.set(60 + i * 4, 0, 60));
      const x0 = -6; P.position.set(x0, 0, 0); P.facing = 0; C.targetEnemy = null; C.lastHitEnemy = null;
      const e = E[who]; const log = []; const h0 = C.hits; let start = null;
      if (run) { key('KeyD', true); tick(20); }
      key('Space', true); let n = 0; const s0 = C.swings;
      const place = () => [[who, d, lat], ...line].forEach(([w, f, l]) => E[w].root.position.set((run ? P.position.x : x0) + f, 0, l));
      place();
      for (let t = 0; t < 90; t++) {
        const was = C.hits; tick();
        if (C.swings === s0 && !C.lunging) place(); // 押している間は同じ間合いに保つ（走りながらの時）
        if (start === null && C.swings > s0) { start = t; if (run) key('KeyD', false); }
        if (C.hits > was) n += C.hits - was;
        if (start !== null) log.push({ t: t - start, ahead: +(e.root.position.x - P.position.x).toFixed(2), deg: Math.round((C.elapsed / 0.3) * 120 - 60), hit: C.hits - was });
      }
      key('Space', false); if (run) key('KeyD', false);
      return { n: C.hits - h0, moved: +(P.position.x - x0).toFixed(2), at: log.find((l) => l.hit), log: log.slice(0, 22) };
    };
    tick(5);
  });
  return page;
};
const D = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5];
const SIZES = [['小', 0], ['中', 2], ['大', 1]];
if (args.includes('trace')) {
  const p = await open('');
  for (const [name, i] of SIZES) for (const d of [1.5, 3]) {
    const r = await p.evaluate(([i, d]) => window.dash(i, d, 0, false), [i, d]);
    console.log(`${name} ${d}m 当たり ${r.n}: ${r.log.map((l) => `${l.t}:${l.ahead}m/${l.deg}°${l.hit ? '*' : ''}`).join(' ')}`);
  }
} else {
  for (const [title, q, run] of [['止まって（既定）', '', false], ['走りながら（既定）', '', true], ['間合い詰めなし（swAssist=0）', 'swAssist=0', false], ['swHit=0', 'swHit=0', false]]) {
    const p = await open(q);
    for (const lat of [0, 0.5, -0.5, 1.5, -1.5]) for (const [name, i] of SIZES) {
      const r = await p.evaluate(([i, D, lat, run]) => D.map((d) => window.dash(i, d, lat, run)), [i, D, lat, run]);
      console.log(`${title} 横 ${lat}m ${name}: ${r.map((x, k) => `${D[k]}m=${x.n}${x.at ? `(${x.at.t}t)` : ''}`).join(' ')}`);
      if (lat === 0) r.forEach((x, k) => { if (D[k] <= 3.5 && x.n !== 1) errors.push(`${title} ${name} ${D[k]}m の当たりが ${x.n}`); });
      if (r.some((x) => x.n > 1)) errors.push(`${title} 横 ${lat} ${name} 重複`);
    }
    if (!run) {
      const fine = Array.from({ length: 65 }, (_, k) => +(0.3 + k * 0.05).toFixed(2));
      for (const [name, i] of SIZES) {
        const n = await p.evaluate(([i, D]) => D.map((d) => window.dash(i, d, 0, false).n), [i, fine]);
        const bad = fine.filter((_, k) => n[k] !== 1);
        console.log(`${title} 正面 0.3〜3.5m の 0.05m 刻み ${name}: 1 回でない所 ${bad.length ? bad.join() : 'なし'}`);
        if (bad.length) errors.push(`${title} 細かい刻み ${name}`);
      }
      const three = await p.evaluate(() => window.dash(0, 1.2, 0, false, [[2, 2, 0.4], [1, 2.8, -0.4]]).n);
      console.log(`${title} 進路に 3 体: 当たり ${three}`);
      if (three !== 3) errors.push(`${title} 3 体で ${three}`);
    }
    await p.close();
  }
}
await browser.close();
if (errors.length) { console.log(`FAIL ${errors.length}\n${errors.slice(0, 40).join('\n')}`); process.exit(1); }
console.log('OK');
