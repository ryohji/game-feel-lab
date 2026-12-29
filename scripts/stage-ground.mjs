// 地面に貼る見た目（輪・予兆円・焦げ跡・印・軌跡・線）が起伏の面に沿っているかを測る（PBI-75b1a）: node scripts/stage-ground.mjs [前の版の dist/index.html] [--ticks=1800] [--shots=<前置き>]（PBI-75d1a: --stage=desert で砂漠を測る）
// 丘の上に全員を置き、操作の台本（play-input.mjs）を全武器 × swStage=1 で回す。毎 tick、見えている板（起伏に沿わせた写しがあればそれ）の三角形の中まで点を取り、描いている地形の面との差（負 = 埋まる）を種類ごとに集める。
// 前の版を渡すと、同じ台本で前の版も測り、位置・当たり・HP・敵の状態が毎 tick 同じか（swStage=1）も比べる。平らな床の一致は tick-compare.mjs が見る。
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS } from './play-input.mjs';

const STAGE = process.argv.filter((a) => a.startsWith('--stage=')).map((a) => `&stage=${a.slice(8)}`).join(''); // PBI-75d1a: ステージの種類（--stage=desert。省略 = 草原）
const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const before = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ticks = Number(arg('ticks') ?? 1800);
const now = resolve(import.meta.dirname, '../dist/index.html');
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

const setup = () => {
  const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const G = window.__gfl;
  let scene = P.root; while (scene.parent) scene = scene.parent;
  const at = scene.getObjectByName('terrain').geometry.getAttribute('position'); const N = Math.sqrt(at.count / 6); const L = -at.getX(0); const cell = (2 * L) / N;
  const face = (x, z) => { // 描いた面の高さ（stage-aim.mjs と同じ）
    const ix = Math.min(N - 1, Math.max(0, Math.floor((x + L) / cell))); const iz = Math.min(N - 1, Math.max(0, Math.floor((z + L) / cell)));
    const u = (x + L) / cell - ix; const w = (z + L) / cell - iz; const i = (iz * N + ix) * 6;
    return u + w <= 1 ? at.getY(i) * (1 - u - w) + at.getY(i + 1) * w + at.getY(i + 2) * u : at.getY(i + 4) * (u + w - 1) + at.getY(i + 3) * (1 - u) + at.getY(i + 5) * (1 - w);
  };
  const kinds = () => ({
    衝撃波の輪: window.__shockwave.waves.map((w) => w.mesh),
    爆風の輪: window.__blastFx.rings.map((r) => r.mesh),
    '爆発の予兆円': window.__blastFx.marks.flatMap((m) => [m.edge.mesh, m.closing.mesh]),
    急降下の着地の輪: [window.__slamRing.mesh],
    急降下の予兆円: [window.__slamTelegraph.edge, window.__slamTelegraph.fill],
    縦叩きつけの予兆円: [window.__slamFx.ring, window.__slamFx.fill],
    狙った敵の印: [window.__tapAttack.marker],
    鞭の拘束の印: [window.__whipHoldMark.mesh],
    突撃の到達点の印: [window.__spearCharge.marker, window.__greatswordCharge.marker],
    突撃の軌跡: [window.__spearChargeFx.streak, window.__spearChargeFx.streakGrad],
    '突撃の土煙（上へ昇る）': window.__spearChargeFx.puffs.map((p) => p.mesh),
    焦げ跡: [window.__laserFx.scorch.mesh],
    弓の照準線: window.__bowFx.aims,
    パリィの輪: [window.__parry.ring],
    ガードの扇: [window.__guardBounce.mesh],
    陣営の輪: [...window.__battle.fighters.values()].map((f) => f.ring),
  });
  const acc = {}; const v = P.position.clone(); const q = [v.clone(), v.clone(), v.clone()];
  const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
  const K = 4;
  const look = () => {
    for (const [name, meshes] of Object.entries(kinds())) for (const src of meshes) {
      if (!src || !shown(src) || !(src.material.opacity > 0)) continue;
      const m = src.children.find((c) => c.name === 'drape' && c.visible) ?? src;
      const g = m.geometry; const pos = g.getAttribute('position'); const idx = g.index; const n = Math.min(idx.count, g.drawRange.count);
      m.updateWorldMatrix(true, false); const s = acc[name] ??= { ticks: 0, lo: 9, hi: -9, ground: 0, at: null }; s.ticks++;
      for (let i = 0; i < n; i += 3) {
        q.forEach((p, k) => p.fromBufferAttribute(pos, idx.getX(i + k)).applyMatrix4(m.matrixWorld));
        const part = q[0].distanceTo(q[1]) + q[1].distanceTo(q[2]) > 0.3 ? K : 1; // 細かい三角形は頂点だけ
        for (let a = 0; a <= part; a++) for (let b = 0; b <= part - a; b++) {
          v.set(0, 0, 0).addScaledVector(q[0], a / part).addScaledVector(q[1], b / part).addScaledVector(q[2], (part - a - b) / part);
          const f = face(v.x, v.z); const d = v.y - f; if (d < s.lo) { s.lo = d; s.at = [G.tick, v.x, v.z]; } s.hi = Math.max(s.hi, d); s.ground = Math.max(s.ground, f);
        }
      }
    }
  };
  let h = 0; const marks = []; const eat = (s) => { for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; };
  const state = () => {
    eat([G.hits, G.swings, G.playerHits, document.querySelector('[data-ui="hp"]')?.textContent, ...P.position.toArray(), P.facing, ...E.flatMap((e) => [...e.root.position.toArray(), window.__ai.stateOf(e.id), window.__ai.facingOf(e.id)])].join());
    if (G.tick % 300 === 0) marks.push(h);
  };
  const place = (x, z) => { P.position.set(x, H(x, z), z); E.forEach((e, i) => { const a = i * 1.05 + 0.3; const r = 2 + (i % 3) * 0.7; e.root.position.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); }); window.__stage.settleEnemies(); };
  Object.assign(window, { __sg: { acc, marks, look, state, place, h: () => h, P, E, G } });
};

const open = async (file, query) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { let r = 7; window.__reseed = () => { r = 7; }; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1${STAGE}&${query}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  await page.evaluate(setup);
  return page;
};

/** 丘の斜面の 4 か所で台本を回す */
const SPOTS = [[7, 4], [-7, 3], [5, 6], [-8, -3]];
const run = async (file, weapon) => {
  const page = await open(file, `weapon=${weapon}`);
  await page.evaluate(() => {
    window.__reseed(); const S = window.__sg; let last = -1;
    window.__smokeEach(() => { S.look(); if (S.G.tick !== last) { last = S.G.tick; S.state(); if (last % 120 === 0) window.__tapAttack.showMarker(S.E[(last / 120) % S.E.length]); } });
  });
  for (const [i, spot] of SPOTS.entries()) {
    await page.evaluate((s) => window.__sg.place(...s), spot);
    await page.evaluate(play, { seed: 5 + i, ticks: Math.ceil(ticks / SPOTS.length) });
    if (weapon !== 'spear' && weapon !== 'greatsword') continue;
    for (const facing of [0, 1.6, 3.1, 4.7]) await page.evaluate(async ([s, facing]) => { // 突撃（K 長押し）を 4 方向へ
      const S = window.__sg; const step = async (n) => { while (n-- > 0) await new Promise((r) => window.__smokeRaf(r)); };
      const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyK', bubbles: true }));
      await step(60); S.place(...s); S.P.facing = facing; key('keydown'); await step(60); key('keyup'); await step(60);
    }, [spot, facing]);
  }
  const r = await page.evaluate(() => ({ acc: window.__sg.acc, marks: [...window.__sg.marks, window.__sg.h()], hits: window.__gfl.hits, hurt: window.__gfl.playerHits }));
  await page.close();
  return r;
};
const battle = async (file) => {
  const page = await open(file, 'enemyBattle=1');
  const r = await page.evaluate(async () => {
    const S = window.__sg; window.__reseed(); S.place(7, 4); let n = 600;
    await new Promise((res) => { const f = () => { S.look(); S.state(); if (n-- > 0) window.__smokeRaf(f); else res(); }; f(); });
    return { acc: S.acc, marks: [...S.marks, S.h()], hits: 0, hurt: 0 };
  });
  await page.close();
  return r;
};
const merge = (all) => {
  const out = {};
  for (const { acc } of all) for (const [k, s] of Object.entries(acc)) { const o = out[k] ??= { ticks: 0, lo: 9, hi: -9, ground: 0 }; if (s.lo < o.lo) { o.lo = s.lo; o.at = s.at; } o.ticks += s.ticks; o.hi = Math.max(o.hi, s.hi); o.ground = Math.max(o.ground, s.ground); }
  return out;
};

const [a, b] = [[], []];
for (const w of [...WEAPONS, '敵同士']) {
  const go = (file) => (w === '敵同士' ? battle(file) : run(file, w));
  b.push(await go(now));
  if (!before) continue;
  a.push(await go(resolve(before)));
  const [x, y] = [a.at(-1), b.at(-1)]; const same = x.marks.join() === y.marks.join();
  if (!same) errors.push(`${w}: 前の版と動きが違う`);
  console.log(`${same ? '一致' : '不一致'}: swStage=1 ${w}${w === '敵同士' ? '' : ` 当たり ${y.hits} 被弾 ${y.hurt}`}`);
}
const [old, cur] = [merge(a), merge(b)];
const f = (s) => (s ? `${s.lo.toFixed(3)}〜${s.hi.toFixed(3)}m` : '—');
for (const [k, s] of Object.entries(cur)) console.log(`${k}: ${f(s)}（${s.ticks} 枚・地面の高さ 最大 ${s.ground.toFixed(2)}m${before ? `・前の版 ${f(old[k])}` : ''}）最小の所 ${s.at.map((n) => n.toFixed(1))}`);
const shots = arg('shots');
if (shots) {
  for (const [name, weapon, act] of [
    ['hammer', 'hammer', () => { window.__sg.keys(['Space', 50], [null, 14]); }],
    ['slam', 'sword', () => { window.__sg.keys(['KeyF', 12], ['Space', 3]); }],
    ['ring', 'sword', () => { window.__sg.keys(['KeyF', 12], ['Space', 3], [null, 16]); }],
    ['spear', 'spear', () => { window.__sg.keys(['KeyK', 45]); }],
    ['laser', 'laser', () => { window.__sg.keys(['Space', 100]); }],
    ['magic', 'magic', () => { window.__sg.keys(['Space', 60], [null, 12]); }],
    ['bow', 'bow', () => { window.__sg.keys(['Space', 25]); }],
    ['whip', 'whip', () => { window.__sg.keys(['Space', 60]); }],
  ]) for (const [tag, file] of [...(before ? [['before', resolve(before)]] : []), ['after', now]]) {
    const page = await open(file, `weapon=${weapon}`);
    await page.evaluate(() => {
      const S = window.__sg; if (window.__ai.enabled) window.__ai.toggle(); S.place(4.5, 3.5); S.P.facing = 2.6;
      S.keys = (...list) => { S.run = (async () => { for (const [code, n] of [[null, 100], ...list]) { const ev = (t) => code && window.dispatchEvent(new KeyboardEvent(t, { code, bubbles: true })); ev('keydown'); for (let i = 0; i < n; i++) await new Promise((r) => window.__smokeRaf(r)); if (code !== list.at(-1)[0]) ev('keyup'); } })(); };
    });
    await page.evaluate(act);
    await page.evaluate(() => window.__sg.run);
    await page.screenshot({ path: `${shots}-${name}-${tag}.png` });
    await page.close();
  }
}
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.slice(0, 5).join(' / ')}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
