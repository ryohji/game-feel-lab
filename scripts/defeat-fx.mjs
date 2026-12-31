// とどめの手応え（PBI-82b）の測定と並び: node scripts/defeat-fx.mjs [出力.png] [--size=390x844] [--weapon=sword] [--q=追加のクエリ]
// 測定: 武器ごとに「ふつうの一撃 / とどめ」の止めの tick 数、同じ tick に 3 体倒した時の止め、10 回倒して戻った後の描画物の数。並び: 同じ入力の「ふつう / とどめ」と、戻る合図
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { chromium } = createRequire(import.meta.url)('playwright');
const html = pathToFileURL(resolve(import.meta.dirname, '../dist/index.html')).href;
const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const out = args.find((a) => !a.startsWith('--')) ?? 'screenshots/pbi82b-defeat.png';
const [width, height] = opt('size', '960x540').split('x').map(Number);
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (weapon) => {
  const p = await b.newPage({ viewport: { width, height } }); p.on('pageerror', (e) => console.log(e.message));
  await p.goto(`${html}?fixedClock=1&smokeHold=1&weapon=${weapon}&${opt('q', '')}`);
  await p.evaluate(() => {
    const E = window.__enemies; const P = window.__player; const L = window.__life; const S = window.__hitStop;
    window.tick = (n = 1) => { for (let i = 0; i < n; i++) window.__smokeRaf(() => {}); };
    window.key = (on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'Space', key: ' ', bubbles: true }));
    if (window.__ai.enabled) window.__ai.toggle();
    window.tick(5);
    // 前 1.6m に list の敵を並べ、ほかは遠くへ。kill = 次の 1 発で倒れる体力にする
    window.put = (list, kill, d = 1.6) => {
      L.reset(); L.mortal = kill; // ふつう = 強い一撃でも倒れないようにして測る
      const f = P.facing;
      E.forEach((e, i) => { const k = list.indexOf(i); const a = f + (k - (list.length - 1) / 2) * 0.35; if (k < 0) e.root.position.set(40 + i * 6, 0, 40); else e.root.position.set(P.position.x + Math.cos(a) * d, 0, P.position.z - Math.sin(a) * d); });
      window.__stage.settleEnemies(); for (const i of list) L.lives.get(E[i].id).taken = kill ? L.hpOf(E[i].id) - 0.01 : 0;
    };
    // 1 回攻撃し、当たった tick からの止めの長さを数える
    window.swing = (hold = 3) => { const n = window.__combat.hits; const s0 = window.__gfl.stoppedSteps; let t = 0; window.key(true); for (let i = 0; i < hold && window.__combat.hits === n; i++) window.tick(); window.key(false); while (window.__combat.hits === n && t++ < 200) window.tick(); return { hit: window.__combat.hits > n, stop: window.__gfl.stoppedSteps - s0 + S.remainingSteps }; };
  });
  return p;
};
const rows = [];
for (const w of ['sword', 'greatsword', 'hammer', 'spear', 'twin', 'whip', 'magic', 'bow', 'laser', 'lightning']) {
  const p = await open(w);
  rows.push(await p.evaluate((w) => {
    const d = w === 'bow' || w === 'magic' || w === 'laser' || w === 'lightning' ? 3 : 1.6; const r = { 武器: w };
    for (const kill of [false, true]) { window.put([1], kill, d); const s = window.swing(); r[kill ? 'とどめ' : 'ふつう'] = s.hit ? s.stop : '当たらず'; if (kill) r.倒れた = !window.__life.isAlive(window.__enemies[1].id); window.tick(120); }
    for (const kill of [false, true]) { window.put([1], kill, d); const s = window.swing(90); r[kill ? '長押しとどめ' : '長押しふつう'] = s.hit ? s.stop : '当たらず'; window.tick(260); }
    window.put([0, 2, 3], true, d); const n = window.__life.defeats; const m = window.__defeatFx.made.stops; const s = window.swing(); r['3体'] = `${s.stop}（${window.__life.defeats - n} 体・足した回数 ${window.__defeatFx.made.stops - m}）`; return r;
  }, w));
  await p.close();
}
console.table(rows);
{
  const p = await open('sword');
  console.log(JSON.stringify(await p.evaluate(() => {
    let scene = window.__player.root; while (scene.parent) scene = scene.parent;
    const count = () => { let all = 0; let shown = 0; const f = (o, v) => { all++; v &&= o.visible; if (v && o.isMesh) shown++; o.children.forEach((c) => f(c, v)); }; f(scene, true); return { all, shown }; };
    window.put([1, 2, 4], false); window.tick(200); const before = count(); const n = window.__life.defeats; const X = window.__defeatFx; let peak = 0; let stop3 = 0;
    for (let i = 0; i < 10; i++) { window.put([1, 2, 4], true); for (const k of [1, 2, 4]) window.__combat.registerExternalHit(window.__enemies[k], 99); const s0 = window.__gfl.stoppedSteps; for (let t = 0; t < 420; t++) { window.tick(); if (t === 40) stop3 = Math.max(stop3, window.__gfl.stoppedSteps - s0); peak = Math.max(peak, X.activePieces); } }
    window.put([1, 2, 4], false); window.tick(200); return { 前: before, 後: count(), 倒した数: window.__life.defeats - n, 同時3体の止め: stop3, 破片の最大: peak, 残り: [X.activePieces, X.activeRings], made: X.made, 音: window.__sfx.lifeRequested };
  })));
  await p.close();
}
const cells = [];
const W = Math.min(width, 520); const clip = { x: (width - W) / 2, y: height / 2 - 230, width: W, height: 380 };
const weapon = opt('weapon', 'sword');
const shot = async (p, label) => { await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); cells.push([label, (await p.screenshot({ clip })).toString('base64')]); };
for (const i of [2, 1]) for (const kill of [false, true]) {
  const p = await open(weapon);
  await p.evaluate(([i, kill, d]) => { window.put([i], kill, d); window.swing(); }, [i, kill, ['bow', 'magic', 'laser', 'lightning'].includes(weapon) ? 3 : 1.6]);
  let at = 0;
  for (const t of [1, 6, 14, 24, 34, 46, 62]) { await p.evaluate((n) => window.tick(n), t - at); at = t; await shot(p, `${kill ? 'とどめ' : 'ふつう'} ${i === 2 ? '中' : '大'} +${t}`); }
  await p.close();
}
{
  const p = await open(weapon);
  await p.evaluate(() => { window.put([2], true, 2.4); const L = window.__life.lives.get(window.__enemies[2].id); const q = window.__enemies[2].root.position; L.home.x = q.x; L.home.z = q.z; window.__combat.registerExternalHit(window.__enemies[2], 99); window.tick(); while (!window.__life.isAlive(window.__enemies[2].id)) window.tick(); });
  let at = 0; for (const t of [0, 4, 8, 14, 20, 26, 40]) { await p.evaluate((n) => window.tick(n), t - at); at = t; await shot(p, `戻る合図 +${t}`); }
  await p.close();
}
const p = await b.newPage({ viewport: { width: 1500, height: 900 } });
await p.setContent('<style>body{margin:4px;background:#111;color:#eee;font:12px sans-serif}div{display:inline-block;margin:1px}img{width:208px}</style>' + cells.map(([n, s]) => `<div>${n}<br><img src="data:image/png;base64,${s}"></div>`).join(''));
await p.screenshot({ path: out, fullPage: true }); await b.close();
