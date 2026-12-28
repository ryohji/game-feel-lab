// 火花・破片・爆発の玉・プロップと足元が、描いた起伏の面から埋まらない・浮かないかを測る（PBI-75b1b）: node scripts/stage-fx.mjs [前の版の dist/index.html] [--ticks=1800] [--shots=<前置き>]
// 面 = 描いている地形のメッシュ（高さの式は使わない）。操作の台本（play-input.mjs）を全武器 × swStage=1 で、広場と斜面 3 か所から回して毎 tick 測る。
//   出る高さ: 火花の出た点・玉・閃光の、面からの高さ − 決まりの高さ（0 = 平らな床と同じ）
//   一番低い所: 火花・破片・樽・木箱の頂点のうち面に一番近い所（負 = 埋まる）。樽と木箱は正 = 浮く。草・柱は根元
//   破片が地面に着いた時: 破片 1 個が出てから消えるまでで、下端が面に一番近づいた値（正 = 浮いたまま消えた）
//   足元: 空中・打ち上げ・段差の上を除いたプレイヤーと敵の足元 − 面
// 最後に、樽・木箱・破片を斜面の格子点へ順に置いて同じ値を測る（台本で行かない急な所）。前の版を渡すと同じ表を並べる（前の版は平らな範囲も違う）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS } from './play-input.mjs';
import { BLAST, BOW_SHOT, GUARD_FX, HIT_SPARK, LASER_SWEEP, MAGIC_RAPID, PROP_BREAK } from '../src/tuning.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const before = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ticks = Number(arg('ticks') ?? 1800);
const now = resolve(import.meta.dirname, '../dist/index.html');
const LIMIT = 0.1;
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const NOMINAL = { hit: HIT_SPARK.offsetY, guard: GUARD_FX.sparkY + HIT_SPARK.offsetY, blast: BLAST.visual.coreHeight, magic: MAGIC_RAPID.height, laser: LASER_SWEEP.height, bow: BOW_SHOT.height, flash: GUARD_FX.flash.y, offset: HIT_SPARK.offsetY, life: PROP_BREAK.debrisLife };

const setup = (N0) => {
  const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const J = window.__jump; const G = window.__gfl; const R = window.__propRoll;
  let scene = P.root; while (scene.parent) scene = scene.parent;
  const at = scene.getObjectByName('terrain').geometry.getAttribute('position'); const N = Math.sqrt(at.count / 6); const L = -at.getX(0); const cell = (2 * L) / N;
  const face = (x, z) => { // 描いた面の高さ（stage-aim.mjs と同じ）
    const ix = Math.min(N - 1, Math.max(0, Math.floor((x + L) / cell))); const iz = Math.min(N - 1, Math.max(0, Math.floor((z + L) / cell)));
    const u = (x + L) / cell - ix; const w = (z + L) / cell - iz; const i = (iz * N + ix) * 6;
    return u + w <= 1 ? at.getY(i) * (1 - u - w) + at.getY(i + 1) * w + at.getY(i + 2) * u : at.getY(i + 4) * (u + w - 1) + at.getY(i + 3) * (1 - u) + at.getY(i + 5) * (1 - w);
  };
  const acc = {}; const v = P.position.clone();
  const add = (name, d, x, z) => { const s = acc[name] ??= { n: 0, lo: 9, hi: -9, ground: 0 }; s.n++; if (d < s.lo) { s.lo = d; s.at = [G.tick, x, z]; } s.hi = Math.max(s.hi, d); s.ground = Math.max(s.ground, face(x, z)); };
  const low = (m) => { m.updateWorldMatrix(true, false); const g = m.geometry.getAttribute('position'); let d = 9; for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i).applyMatrix4(m.matrixWorld); d = Math.min(d, v.y - face(v.x, v.z)); } return d; };
  const sets = { 当たり: [window.__hitSparks ?? { pool: [], emit() {} }, N0.hit], 受け: [window.__guardFx.sparks, N0.guard], 爆発: [window.__blastFx.sparks, N0.blast], 魔法: [window.__magicFx.sparks, N0.magic], レーザー: [window.__laserFx.sparks, N0.laser], 弓: [window.__bowFx.sparks, N0.bow] };
  const up = () => E.some((e) => window.__spearCharge.isAirborne(e) || window.__greatswordCharge.isAirborne(e));
  for (const [name, [s, y]] of Object.entries(sets)) {
    const emit = s.emit.bind(s);
    s.emit = (p, ...a) => { if (name !== '当たり' || !up()) add(`火花の出る高さ ${name}`, p.y + N0.offset - face(p.x, p.z) - y, p.x, p.z); return emit(p, ...a); };
  }
  const base = (o, name) => { o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; add(name, e[13] - face(e[12], e[14]), e[12], e[14]); };
  const props = () => {
    for (const b of R.barrels) {
      if (b.obj?.visible) add(b.kind ? '木箱の底' : '樽の底', low(b.obj), b.x, b.z);
      for (const d of b.debris ?? []) {
        if (d.alive) { const y = low(d.mesh); add('木箱の破片の下端', y, d.x, d.z); d.near = Math.min(d.age < (d.seen ?? 0) ? 9 : d.near ?? 9, y); d.seen = d.age; } else if (d.near < 9) { add('破片が地面に着いた時（一番近づいた所）', d.near, d.x, d.z); d.near = 9; d.seen = 0; }
      }
    }
  };
  const look = () => {
    for (const [name, [s]] of Object.entries(sets)) for (const p of s.pool) if (p.life > 0) add(`飛ぶ火花の下端 ${name}`, low(p.mesh), p.mesh.position.x, p.mesh.position.z);
    for (const c of window.__blastFx.cores) if (c.visible) add('爆発の玉の高さ', c.position.y - face(c.position.x, c.position.z) - N0.blast, c.position.x, c.position.z);
    const f = window.__guardFx.flashMesh; if (f.visible) add('返し技の閃光の高さ', f.position.y - face(f.position.x, f.position.z) - N0.flash, f.position.x, f.position.z);
    props();
    if (!J.airborne && Math.abs(J.groundBelow() - H(P.position.x, P.position.z)) < 1e-9) add('足元 プレイヤー', P.position.y - face(P.position.x, P.position.z), P.position.x, P.position.z);
    for (const e of E) if (!window.__stage.feet?.falling(e) && !window.__spearCharge.isAirborne(e) && !window.__greatswordCharge.isAirborne(e)) add('足元 敵', e.root.position.y - face(e.root.position.x, e.root.position.z), e.root.position.x, e.root.position.z);
  };
  const place = (x, z) => { P.position.set(x, H(x, z), z); E.forEach((e, i) => { const a = i * 1.05 + 0.3; const r = 2 + (i % 3) * 0.7; e.root.position.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); }); window.__stage.settleEnemies(); };
  for (const t of window.__propSway.sceneTufts) base(t.obj, '草の根元');
  for (const m of window.__propHang.group.children) if (m.geometry?.type === 'CylinderGeometry') base(m, 'ランタンの柱の根元');
  Object.assign(window, { __sx: { acc, look, place, props, P, E, G, R, H } });
};
const open = async (file, query, viewport = { width: 960, height: 540 }) => {
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { let r = 7; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1&${query}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  await page.evaluate(setup, NOMINAL);
  return page;
};
const SPOTS = [[0, 0], [6, 3], [-6, 3], [3, 5]];
const run = async (file, weapon) => {
  const page = await open(file, `weapon=${weapon}`);
  await page.evaluate(() => window.__smokeEach(() => window.__sx.look()));
  for (const [i, spot] of SPOTS.entries()) {
    if (i) await page.evaluate((s) => window.__sx.place(...s), spot);
    await page.evaluate(() => window.__guardFx.trigger('chargeCounter', window.__sx.E[0].root.position)); // 返し技の閃光（台本ではほとんど出ない）
    await page.evaluate(play, { seed: 5 + i, ticks: Math.ceil(ticks / SPOTS.length) });
  }
  const acc = await page.evaluate(() => window.__sx.acc);
  await page.close();
  return acc;
};
/** 樽・木箱・破片を格子点へ置く（足元に人がいない所。押し合いは切る） */
const grid = async (file) => {
  const page = await open(file, 'weapon=sword');
  const acc = await page.evaluate(async (life) => {
    const { R, P, E, acc, props } = window.__sx; for (const k of Object.keys(acc)) delete acc[k];
    if (window.__ai.enabled) window.__ai.toggle(); R.noCollide = true; P.position.set(-13, 0, -13); E.forEach((e, i) => e.root.position.set(-13 + i * 2, 0, 13));
    const [barrel, crate] = [0, 1].map((k) => R.barrels.find((b) => b.kind === k));
    for (let x = -9; x <= 9; x += 1.5) for (let z = -4; z <= 9; z += 1.3) {
      if (z < -2 && Math.abs(x) < 3) continue; // 段差
      for (const b of R.barrels) { b.x = 12; b.z = -12; }
      barrel.x = crate.x = x; barrel.z = crate.z = z; crate.broken = false; crate.obj.visible = true; barrel.heading = x + z; barrel.roll = x; for (const b of R.barrels) R.pose(b);
      props(); crate.dirX = 1; crate.dirZ = 0; R.shatter(crate);
      for (let i = 0; i <= life * 60; i++) { R.updateDebris(1 / 60); props(); }
    }
    return Object.fromEntries(Object.entries(acc).map(([k, s]) => [`格子点の${k}`, s]));
  }, NOMINAL.life);
  await page.close();
  return acc;
};
const all = async (file) => {
  const out = {};
  for (const acc of [...await WEAPONS.reduce(async (l, w) => [...await l, await run(file, w)], []), await grid(file)]) for (const [k, s] of Object.entries(acc)) {
    const o = out[k] ??= { n: 0, lo: 9, hi: -9, ground: 0 }; if (s.lo < o.lo) { o.lo = s.lo; o.at = s.at; } o.n += s.n; o.hi = Math.max(o.hi, s.hi); o.ground = Math.max(o.ground, s.ground);
  }
  return out;
};
if (!process.argv.includes('--only-shots')) {
  const old = before ? await all(resolve(before)) : null; const cur = await all(now);
  const f = (s) => (s ? `${s.lo.toFixed(3)}〜${s.hi.toFixed(3)}m` : '—');
  for (const [k, s] of Object.entries(cur).sort((a, b) => a[0].localeCompare(b[0], 'ja'))) {
    const flying = /下端/.test(k); // 飛んでいる間は高くてよいので、埋まる側だけを見る
    const shot = /出る高さ (魔法|弓|レーザー)/.test(k); // PBI-75b2a: 弾道はまっすぐなので、当たった所の地面からの高さは決まらない。面より上かだけを見る（弾道の表は stage-shot.mjs）
    const bad = shot ? s.lo <= -MAGIC_RAPID.height : s.lo < -LIMIT || (!flying && s.hi > LIMIT);
    if (bad) errors.push(`${k}: ${f(s)}`);
    console.log(`${bad ? '✗' : '○'} ${k}: ${f(s)}（${s.n} 点・地面の高さ 最大 ${s.ground.toFixed(2)}m${old ? `・前の版 ${f(old[k])}` : ''}）最小の所 ${s.at.map((n) => n.toFixed(1))}`);
  }
}
const shots = arg('shots');
if (shots) for (const [tag, file] of [...(before ? [['before', resolve(before)]] : []), ['after', now]]) for (const [size, viewport] of [['960', undefined], ['390', { width: 390, height: 844 }]]) {
  for (const [name, weapon, spot, keys] of [['start', 'sword', null, [[null, 30]]], ['hit', 'sword', [4, 3], [[null, 100], ['Space', 3], [null, 5]]], ['blast', 'magic', [4, 3], [[null, 100], ['Space', 60], [null, 24]]]]) {
    const page = await open(file, `weapon=${weapon}`, viewport);
    await page.evaluate(async ([spot, keys]) => {
      const S = window.__sx; if (window.__ai.enabled) window.__ai.toggle(); if (spot) { S.place(...spot); S.P.facing = -0.3; }
      for (const [code, n] of keys) { const ev = (t) => code && window.dispatchEvent(new KeyboardEvent(t, { code, bubbles: true })); ev('keydown'); for (let i = 0; i < n; i++) await new Promise((r) => window.__smokeRaf(r)); ev('keyup'); }
    }, [spot, keys]);
    await page.screenshot({ path: `${shots}-${name}-${size}-${tag}.png` });
    await page.close();
  }
}
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.slice(0, 8).join(' / ')}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
