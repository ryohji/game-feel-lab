// 坂の飛び道具（弾・矢・レーザー）の弾道を測る（PBI-75b2a）: node scripts/stage-shot.mjs [前の版の dist/index.html] [--ticks=1200]
// 面 = 描いている地形のメッシュ。1) プレイヤーと敵 1 体を高低差ごとに置いて撃つ（格子の全組 + 丘が間に入る組）。
//   「見通し」= 足元 + 0.9m どうしを結ぶ線が、触れる所まで面の下に入らないか（ゲームの計算は使わず、ここで数える。余裕が -0.05〜0.35m の微妙な組は別に数える）
//   見通しありは当たり、なしは外れるのが正しい。描いた弾・ビームの頂点と面の差の最小（負 = 埋まる）、当たった時の弾の高さが敵の足元〜頭に入るか、照準線・予兆と実際の差も見る
// 2) 操作の台本（play-input.mjs）を坂の 4 か所から回し、描いた弾の頂点と面の差を毎 tick 測る
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play } from './play-input.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const before = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ticks = Number(process.argv.find((a) => a.startsWith('--ticks='))?.slice(8) ?? 1200);
const now = resolve(import.meta.dirname, '../dist/index.html');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const setup = () => {
  const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const drawn = window.__stage.drawn; const v = P.position.clone();
  // PBI-75c1: 崖の面では高さが一度に変わるので、面に横から WALL m までしか入っていない点は、出てきた側の面で測る（弾の角・ビームの脇が面をかする分。深く入れば面の上との差 = 負になる）
  const WALL = 0.2; const cliffs = window.__stage.cliffs ?? [];
  const face = (x, z) => { const c = cliffs.find((k) => { const n = (x - k.x) * k.nx + (z - k.z) * k.nz; return n <= 0 && n > -WALL && Math.abs((z - k.z) * k.nx - (x - k.x) * k.nz) < k.half + k.taper; }); return c ? drawn(x, z, x + c.nx * WALL, z + c.nz * WALL) : drawn(x, z); };
  const low = (m) => { m.updateWorldMatrix(true, false); const g = m.geometry.getAttribute('position'); let d = 9; const n = g.count; const c = [];
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(g, i).applyMatrix4(m.matrixWorld); d = Math.min(d, v.y - face(v.x, v.z)); c.push([v.x, v.y, v.z]); }
    if (n === 24) for (let i = 0; i < 4; i++) for (let j = 20; j < 24; j++) for (let k = 0; k <= 60; k++) { const [a, b] = [c[i], c[4 + (j - 20)]]; const q = [0, 1, 2].map((t) => a[t] + ((b[t] - a[t]) * k) / 60); d = Math.min(d, q[1] - face(q[0], q[2])); } // 箱: 長さ方向（+x の面と -x の面）の途中も
    return d; };
  const shots = () => [...window.__magic.bolts, ...window.__bow.arrows, ...window.__laser.bolts].map((b) => b.mesh).concat(window.__laser.beam.visible ? [window.__laser.beam] : []);
  Object.assign(window, { __sh: { P, E, H, face: drawn, low, shots } });
};
const open = async (file, q) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { let r = 7; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&${q}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  await page.evaluate(setup);
  return page;
};
const duels = async (file, stage) => {
  const page = await open(file, `weapon=laser&swStage=${stage}`);
  const out = await page.evaluate(() => {
    const { P, E, H, face, low, shots } = window.__sh; if (window.__ai.enabled) window.__ai.toggle();
    window.__stage.rocks?.splice(0); // PBI-75c2b: ここで測るのは地面の遮りだけ（岩は stage-rockshot.mjs）。操作の台本は岩ありのまま
    const e = E[0]; const rows = []; const W = { 魔法: [window.__magic, 9], 弓: [window.__bow, 14], レーザー: [window.__laser, 9] };
    for (const o of E) o.root.position.set(-20, 0, 20);
    // 見通しの余裕: 触れる所（最大 1.2m 手前）まで
    const gapOf = (x, z, a, d) => { const [dx, dz] = [Math.cos(a), -Math.sin(a)]; const y0 = H(x, z) + 0.9; const y1 = H(x + dx * d, z + dz * d) + 0.9; let gap = 9; for (let t = 0.6; t <= Math.max(0.6, d - 1.2); t += 0.05) gap = Math.min(gap, y0 + ((y1 - y0) * t) / d - face(x + dx * t, z + dz * t)); return gap; };
    const one = (name, x, z, a, d) => {
      const [g, range] = W[name]; const ex = x + Math.cos(a) * d; const ez = z - Math.sin(a) * d;
      P.position.set(x, H(x, z), z); P.facing = a; e.root.position.set(ex, H(ex, ez), ez);
      const gap = gapOf(x, z, a, d);
      const r = { name, x, z, d, dh: H(ex, ez) - H(x, z), gap, hit: false, low: 9, body: true, aim: 0, mark: 0 };
      const h0 = g.hits; g.cancel(); let reach = null; let last = 0;
      const im = g.onImpact; g.onImpact = (...q) => { const y = typeof q[0] === 'number' ? q[1] : q[0].y; r.body &&= y >= H(ex, ez) - 0.25 && y <= H(ex, ez) + 1.85; r.at = y - H(ex, ez); };
      const hs = [g.onBoltHit, g.onArrowHit, g.onBeamHit]; if (g.onBoltHit) g.onBoltHit = () => {}; if (g.onArrowHit) g.onArrowHit = () => {}; if (g.onBeamHit) g.onBeamHit = () => {};
      const see = () => { for (const m of shots()) r.low = Math.min(r.low, low(m)); };
      if (name === '弓') { reach = g.reachAt?.(a, 14) ?? null; g.release(1); } else g.press();
      if (name === '魔法') { g.update(1 / 60, false); }
      see(); let mark = null;
      for (let i = 0; i < 90; i++) { if (i === 1 && window.__blastFx.landingOf && g.flights?.length) mark = window.__blastFx.landingOf(g.flights[0]); const f = g.flights?.[0]; g.update(1 / 60, name === 'レーザー' && i < 20); if (f) last = Math.max(last, f.traveled); see(); if (name === '魔法' && i > 40 && !g.activeBolts) break; if (name === '弓' && !g.activeBolts) break; }
      r.hit = g.hits > h0; g.onImpact = im; [g.onBoltHit, g.onArrowHit, g.onBeamHit].forEach((_, i) => { const k = ['onBoltHit', 'onArrowHit', 'onBeamHit'][i]; if (hs[i]) g[k] = hs[i]; });
      if (name !== 'レーザー') r.mark = !!mark === r.hit; if (reach !== null && !r.hit) r.aim = Math.max(0, reach - last - 0.6); // 1 tick（最大 0.53m）の刻みの分は引く
      return r;
    };
    const places = []; const spots = (R, step, turns, ds, keep) => { for (let x = -R; x <= R; x += step) for (let z = -R; z <= R; z += step) for (let k = 0; k < turns; k++) for (const d of ds) { const a = (k * 2 * Math.PI) / turns + 0.2; if (Math.abs(x + Math.cos(a) * d) < 16 && Math.abs(z - Math.sin(a) * d) < 16 && keep(x, z, a, d)) places.push([x, z, a, d]); } };
    spots(8, 4, 8, [3, 5, 8], () => true);
    const hidden = (ds) => { places.length = 0; spots(14, 2, 16, ds, (...q) => gapOf(...q) <= -0.05); return places.slice(); };
    const grid = places.slice(); const far = hidden([12, 14]); const near = hidden([8, 9]);
    for (const name of Object.keys(W)) for (const q of [...grid, ...(name === '弓' ? far : near)]) rows.push(one(name, ...q));
    // 薙ぎ: レーザーを 30° 手前から敵へ薙いで、見通しのある敵に当たるか
    const sweep = { n: 0, hit: 0, low: 9, hill: 0, hillHit: 0 }; const L = window.__laser; const keep = [L.onImpact, L.onBeamHit]; L.onImpact = () => {}; L.onBeamHit = () => {};
    for (const s of [-1, 1]) for (const [x, z, a, d] of [...grid, ...near]) {
      const gap = gapOf(x, z, a, d); if (gap > -0.05 && gap < 0.35) continue;
      const ex = x + Math.cos(a) * d; const ez = z - Math.sin(a) * d; P.position.set(x, H(x, z), z); e.root.position.set(ex, H(ex, ez), ez); L.cancel(); const h0 = L.hits; P.facing = a + (s * Math.PI) / 6; L.press(); P.facing = a - (s * Math.PI) / 6;
      for (let i = 0; i < 40; i++) { L.update(1 / 60, true); if (L.beam.visible) sweep.low = Math.min(sweep.low, low(L.beam)); }
      if (gap > 0) { sweep.n++; sweep.hit += L.hits > h0; } else { sweep.hill++; sweep.hillHit += L.hits > h0; }
    }
    [L.onImpact, L.onBeamHit] = keep; L.cancel();
    return { rows, sweep };
  });
  await page.close();
  return out;
};
const script = async (file, weapon) => {
  const page = await open(file, `weapon=${weapon}&swStage=1`);
  const out = { low: 9, n: 0 };
  await page.evaluate(() => { window.__lo = { low: 9, n: 0 }; window.__smokeEach(() => { for (const m of window.__sh.shots()) { window.__lo.n++; const d = window.__sh.low(m); if (d < window.__lo.low) window.__lo = { ...window.__lo, low: d, at: m.position.toArray() }; } }); });
  for (const [i, [x, z]] of [[0, 0], [6, 3], [-6, 3], [3, 5]].entries()) {
    await page.evaluate(([x, z]) => { const { P, E, H } = window.__sh; P.position.set(x, H(x, z), z); E.forEach((e, i) => { const a = i * 1.05 + 0.3; const r = 3 + (i % 3) * 1.5; e.root.position.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); }); window.__stage.settleEnemies(); }, [x, z]);
    await page.evaluate(play, { seed: 5 + i, ticks: Math.ceil(ticks / 4) });
  }
  Object.assign(out, await page.evaluate(() => window.__lo));
  await page.close();
  return out;
};
const f = (n) => n.toFixed(2);
for (const [tag, file, stage] of [...(before ? [['前の版', resolve(before), 1]] : []), ['今', now, 1], ['今 swStage=0', now, 0]]) {
  const { rows, sweep } = await duels(file, stage);
  for (const name of ['魔法', '弓', 'レーザー']) {
    const all = rows.filter((r) => r.name === name); const see = all.filter((r) => r.gap >= 0.35); const hid = all.filter((r) => r.gap <= -0.05); const low = Math.min(...all.map((r) => r.low));
    const bad = [see.filter((r) => !r.hit), hid.filter((r) => r.hit), all.filter((r) => r.hit && !r.body), all.filter((r) => r.mark === false)];
    console.log(`${tag} ${name}: ${all.length} 組 見通しあり 当たり ${see.length - bad[0].length}/${see.length}・丘の向こう 当たり ${bad[1].length}/${hid.length}・微妙 ${all.length - see.length - hid.length}・面との差の最小 ${low.toFixed(3)}m・体の外に当たり ${bad[2].length}・予兆と結果の食い違い ${bad[3].length}・照準線の余り 最大 ${f(Math.max(...all.map((r) => r.aim)))}m`);
    if (tag === '今') {
      if (bad.some((b) => b.length) || low < 0) errors.push(`${name} ${JSON.stringify(bad.map((b) => b.slice(0, 2)))}`);
      const pick = []; for (const dh of [-2, -1.5, -1, -0.5, 0, 0.5, 1, 1.5, 2]) for (const set of [see, hid]) { const r = [...set].sort((a, b) => Math.abs(a.dh - dh) - Math.abs(b.dh - dh))[0]; if (r && Math.abs(r.dh - dh) < 0.25) pick.push(`${f(r.dh)}m/${r.d}m ${r.gap > 0 ? '見通し' : '丘越し'} ${r.hit ? '当' : '外'}`); }
      console.log(`  高低差/距離: ${pick.join('、')}`);
    }
  }
  console.log(`${tag} レーザーの薙ぎ: 見通しあり ${sweep.hit}/${sweep.n}・丘の向こう ${sweep.hillHit}/${sweep.hill}・面との差の最小 ${sweep.low.toFixed(3)}m`);
  if (tag === '今' && (sweep.low < 0 || sweep.hillHit || sweep.hit < sweep.n)) errors.push('薙ぎ');
}
for (const w of ['magic', 'bow', 'laser']) { const r = await script(now, w); console.log(`台本 ${w}: 面との差の最小 ${r.low.toFixed(3)}m（${r.n} 点）`); if (!r.n || r.low < 0) errors.push(`台本 ${w} ${JSON.stringify(r)}`); }
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.join(' / ').slice(0, 1500)}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
