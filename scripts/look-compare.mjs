// 全部 ON の見え方と打ち消しを 2 つのビルドで並べる（PBI-73f）: node scripts/look-compare.mjs <dist/index.html> [... ] [--shots=<dir>]
// 数え方（描画フレーム = 1 tick ごと。1 つの数字も 1 フレームに 1 と数える）:
//   体なし = 体のメッシュが描かれないフレーム
//   数字の重なり = 濃さ 0.5 以上の数字のうち、別の数字 1 つと小さい方の面積の 25% 以上が重なるもの / 全部（箱は文字の幅 × 行の高さの中央 70%）
//   体の上の数字 = 数字の箱の合計がプレイヤーの体（投影した箱）の 25% 以上を覆うフレーム / 数字か敵の出ている全フレーム
//   敵の陰 = 体の 15 点のうち半分以上がカメラから見て敵の体の陰になるフレーム（うち「透かしなし」= 輪郭の透かしも出ていない）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS } from './play-input.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const builds = process.argv.slice(2).filter((a) => !a.startsWith('--'));
if (!builds.length) builds.push('dist/index.html');
const errors = [];
const watch = () => {
  const m = window.__look = { frames: 0, noBody: 0, nums: 0, numsOver: 0, onBody: 0, behind: 0, noSil: 0, worst: 0 };
  const body = window.__player.root.children[0]; const look = window.__player.body; const cam = window.__cameraView.camera; const v = window.__player.position.clone();
  window.__smokeEach(() => {
    m.frames++;
    if (!(look?.shown ?? body.visible) || body.material.opacity <= 0) m.noBody++;
    const px = (x, y, z) => { v.set(x, y, z).project(cam); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; };
    const p = window.__player.position;
    const q = [-0.4, 0.4].flatMap((x) => [0, 1.6].flatMap((y) => [-0.4, 0.4].map((z) => px(p.x + x, p.y + y, p.z + z))));
    const pb = { l: Math.min(...q.map((a) => a[0])), r: Math.max(...q.map((a) => a[0])), t: Math.min(...q.map((a) => a[1])), b: Math.max(...q.map((a) => a[1])) };
    const box = [...document.querySelectorAll('[data-ui="damageNumbers"] > div')].filter((d) => d.style.display !== 'none' && Number(d.style.opacity) >= 0.5).map((d) => { const r = d.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top + r.height * 0.15, b: r.bottom - r.height * 0.15 }; });
    const inter = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t));
    const area = (a) => (a.r - a.l) * (a.b - a.t);
    const over = box.filter((a, i) => box.some((b, j) => i !== j && inter(a, b) >= 0.25 * Math.min(area(a), area(b)))).length;
    m.nums += box.length; m.numsOver += over; m.worst = Math.max(m.worst, over);
    if (box.reduce((s, a) => s + inter(a, pb), 0) >= 0.25 * area(pb)) m.onBody++;
    const c = cam.position; let hid = 0;
    const es = window.__enemies.map((e) => { const g = e.root.children[0].geometry.parameters; const k = e.root.children[0].scale; return { x: e.root.position.x, z: e.root.position.z, r: g.radius * k.x, y: e.root.position.y, len: g.height ?? g.length }; });
    for (const dx of [-0.25, 0, 0.25]) for (const y of [0.2, 0.5, 0.8, 1.1, 1.4]) {
      const to = [p.x + dx, p.y + y, p.z];
      let h = false;
      for (let s = 0; s < 80 && !h; s++) { // 体から手前 4m を 5cm ごとに見る
        const d = Math.hypot(c.x - to[0], c.y - to[1], c.z - to[2]); const f = (s * 0.05) / d;
        const x = to[0] + (c.x - to[0]) * f; const yy = to[1] + (c.y - to[1]) * f; const z = to[2] + (c.z - to[2]) * f;
        h = es.some((e) => { const ay = Math.min(Math.max(yy, e.y + e.r), e.y + e.r + e.len); return Math.hypot(x - e.x, yy - ay, z - e.z) < e.r; });
      }
      if (h) hid++;
    }
    if (hid >= 8) { m.behind++; if (!(look ? look.overlayShown('silhouette') : body.children.some((o) => o.name === 'silhouette' && o.visible))) m.noSil++; }
  });
};
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (file, q, [w, h] = [960, 540]) => {
  const page = await browser.newPage({ viewport: { width: w, height: h } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (e) => { if (e.type() === 'error') errors.push(e.text()); });
  await page.addInitScript(() => { let r = 7; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
  await page.goto(`${pathToFileURL(resolve(file)).href}?fixedClock=1&smokeHold=1&swStage=0&${q}`);
  await page.evaluate(watch);
  return page;
};
const pct = (a, b) => `${a}/${b}（${b ? ((a / b) * 100).toFixed(1) : 0}%）`;
const line = (m) => `体なし ${m.noBody} / 数字の重なり ${pct(m.numsOver, m.nums)} 同時最大 ${m.worst} / 体の上の数字 ${pct(m.onBody, m.frames)} / 敵の陰 ${pct(m.behind, m.frames)} うち透かしなし ${m.noSil}`;
const wait = (page, n) => page.evaluate((n) => new Promise((res) => { const f = () => (n-- > 0 ? window.__smokeRaf(f) : res()); f(); }), n);
const key = (page, on, code) => page.evaluate(([on, code]) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true })), [on, code]);
/** 描画ありの 1 枚（進めずに撮る） */
const shot = async (page, name) => { if (shots) { await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); await page.screenshot({ path: resolve(shots, `${name}.png`) }); } };
try {
  for (const [bi, file] of builds.entries()) {
    console.log(`== ${file}`);
    const sum = { frames: 0, noBody: 0 };
    let page = await open(file, 'weapon=sword');
    await wait(page, 3600);
    let m = await page.evaluate(() => window.__look);
    console.log(`(1) 棒立ち 3600 フレーム 被弾 ${await page.evaluate(() => window.__gfl.hurtCount)}: ${line(m)}`);
    await page.close();
    for (const w of WEAPONS) {
      page = await open(file, `weapon=${w}`);
      await page.evaluate(play, { seed: 5, ticks: 1800 });
      m = await page.evaluate(() => window.__look);
      sum.frames += m.frames; sum.noBody += m.noBody;
      await page.close();
    }
    console.log(`(1) 操作 9 武器 × 1800 フレーム: 体なし ${pct(sum.noBody, sum.frames)}`);
    for (const size of [[960, 540], [390, 844]]) {
      const tag = `${bi}-${size[0]}`;
      page = await open(file, 'weapon=twin&enemyAI=0', size);
      await page.evaluate(() => window.__enemies.slice(0, 3).forEach((e, i) => { const p = window.__player.position; const a = (i - 1) * 0.7; e.root.position.set(p.x + Math.cos(a) * 1.3, 0, p.z + Math.sin(a) * 1.3); }));
      for (let i = 0; i < 6; i++) { await key(page, true, 'Space'); await wait(page, 3); await key(page, false, 'Space'); await wait(page, 9); if (i === 2) await shot(page, `twin3-${tag}`); }
      await shot(page, `twin6-${tag}`);
      await wait(page, 60);
      console.log(`(2) 二刀 6 連打 ${size.join('x')} 当たり ${await page.evaluate(() => window.__gfl.hits)}: ${line(await page.evaluate(() => window.__look))}`);
      await page.close();
      for (const w of ['twin', 'sword']) {
        page = await open(file, `weapon=${w}`, size);
        for (let i = 0; i < 6; i++) { await page.evaluate(play, { seed: 5 + i, ticks: 300 }); if (w === 'twin') await shot(page, `melee${i}-${tag}`); }
        console.log(`(2) 乱戦 ${w} ${size.join('x')} 当たり ${await page.evaluate(() => window.__gfl.hits)}: ${line(await page.evaluate(() => window.__look))}`);
        await page.close();
      }
    }
    for (const [name, hold] of [['短押し', 3], ['溜め', 60]]) {
      const row = [];
      for (const d of [1.2, 1.6, 2.0, 2.4, 2.8, 3.2]) {
        const r = [];
        for (const on of [0, 1]) {
          page = await open(file, `weapon=hammer&enemyAI=0&swWeapon=${on}`);
          await page.evaluate((d) => { const p = window.__player.position; window.__enemies.forEach((e, i) => e.root.position.set(p.x + (i ? 30 + i * 3 : d), 0, p.z)); }, d);
          await key(page, true, 'Space'); await wait(page, hold); await key(page, false, 'Space'); await wait(page, 150);
          r.push(await page.evaluate(() => window.__enemies[0].root.position.distanceTo(window.__player.position)));
          await page.close();
        }
        row.push(`${d}m ${r.map((x) => x.toFixed(2)).join('→')}${r[1] >= r[0] - 1e-9 ? '' : ' 手前へ'}`);
      }
      console.log(`(3) 衝撃波 ${name} 最後の距離 OFF→ON: ${row.join(' / ')}`);
    }
  }
} finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.slice(0, 5).join('\n')}`); process.exit(1); }
