// 岩で止まる弾・矢・レーザー（PBI-75c2b）を測る: npm run build && node scripts/stage-rockshot.mjs [dist/index.html] [--only=grid,reach,near,play]（PBI-75d1a: --stage=desert で砂漠を測る。PBI-75e2a2: --stage=forest は岩と一緒に木の幹も。near は描いた岩の面と比べるので森林は対象外）
//   格子: 岩 × プレイヤー（8 方向・岩の面から 0.4 / 1.5 / 3m）× 敵（岩のまわり 16 方向・面から 0.45 / 1.2 / 2.5m）× 狙い（敵の中心・左右 0.5m）× 飛び道具 4 種。岩を空にした時（= 前の版）と比べる
//     陰 = プレイヤーの中心から敵の体の幅のどの点へも、岩の円柱を通る線でしか届かない → 当たり 0。陰でない = どの点も見え、弾の通り道（太さ込み）も岩にかからない → 岩なしと同じ点に同じだけ当たる。残り（体の一部だけ見える・弾が岩をかする）は数だけ出す
//   届く距離: 岩の高さを 0.3〜2.4m に変え、線を 0.5mm ずつ（5mm では上端をかすめる件を見落とす。PBI-75d2b2）たどって数えた「岩に当たる所」と、実際に届く距離の差（越える弾道を含む）
//   密着: 岩に触れて撃った時、岩の向こうへ出た弾・当たり。止まった先端・ビームの端と、描いた岩の面の差
//   台本: 操作の台本を岩のそばから回し、撃った所から当たった体の点までの間に岩がある当たり・岩で止まった弾の割合
// 岩の中かどうかは岩の定義だけから見る（ゲームの当たりの式は使わない）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play } from './play-input.mjs';
import { LASER_FX, LASER_SWEEP } from '../src/tuning.ts';

const STAGE = process.argv.filter((a) => a.startsWith('--stage=')).map((a) => `&stage=${a.slice(8)}`).join(''); // PBI-75d1a: ステージの種類（--stage=desert。省略 = 草原）
const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const want = (name) => !only || only.includes(name);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const BEAM_R = (LASER_SWEEP.width / 2) * (1 + LASER_FX.pulse.amount); // ビームの一番太い時の半分
const setup = (BEAM_R) => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const H = S.height; const L = window.__layers; const rocks = [...S.solids]; const live = [S.rocks, S.trees]; const kept = live.map((a) => [...a]); S.bare = (off) => live.forEach((a, i) => a.splice(0, a.length, ...(off ? [] : kept[i]))); /* 岩と木の幹（PBI-75e2a2）を消す・戻す */
  const bodyR = (e) => (e.size === 'large' ? 0.6 : e.size === 'small' ? 0.3 : 0.4);
  // 線 (x0,z0,y0)→(x1,z1,y1) が岩の円柱（半径 - slack）を、上端より下で通るか
  const crosses = (k, x0, y0, z0, x1, y1, z1, slack = 0) => {
    const [dx, dz] = [x1 - x0, z1 - z0]; const l = dx * dx + dz * dz; const n = Math.max(2, Math.ceil(Math.sqrt(l) / 0.01)); const top = H(k.x, k.z) + k.height;
    const t0 = l ? Math.min(1, Math.max(0, ((k.x - x0) * dx + (k.z - z0) * dz) / l)) : 0; if (Math.hypot(x0 + dx * t0 - k.x, z0 + dz * t0 - k.z) >= k.radius - slack) return false;
    for (let i = 0; i <= n; i++) { const t = i / n; if (Math.hypot(x0 + dx * t - k.x, z0 + dz * t - k.z) < k.radius - slack && y0 + (y1 - y0) * t < top) return true; } return Math.min(y0, y1) < top;
  };
  const GUNS = { 魔法: { g: window.__magic, r: 0.12, nose: 0, range: 9 }, 弓: { g: window.__bow, r: 0.02, nose: 0.3, range: 14 }, レーザー: { g: window.__laser, r: BEAM_R, nose: 0, range: 9 }, 'レーザー弾(層OFF)': { g: window.__laser, r: 0.15, nose: 0, range: 9, off: true } };
  for (const g of [window.__magic, window.__bow, window.__laser]) for (const k of ['onBoltHit', 'onArrowHit', 'onBeamHit', 'onFire']) if (g[k]) g[`_${k}`] = g[k];
  const mute = () => { for (const g of [window.__magic, window.__bow, window.__laser]) for (const k of ['onBoltHit', 'onArrowHit', 'onBeamHit', 'onFire', 'onImpact']) if (g[k]) g[k] = () => {}; };
  // 1 回撃つ。当たった点（なければ null）・一番遠くへ進んだ距離・見えた弾の位置
  const fire = (name, x, z, a, ticks = 45) => {
    const { g, off } = GUNS[name]; P.position.set(x, H(x, z), z); P.facing = a; let hit = null; let far = 0; let ends = [];
    g.onImpact = (...q) => { const o = typeof q[0] === 'number' ? { x: q[0], y: q[1], z: q[2] } : q[0]; hit ??= [o.x, o.y, o.z]; };
    g.cancel(); while (g.activeBolts) g.update(1, false);
    if (off) L.set('swWeapon', false);
    if (name === '弓') g.release(1); else if (name === '魔法') { g.press(); g.update(1 / 60, false); g.firing = false; } else g.press();
    if (name === 'レーザー') { g.elapsed = 0; g.nextHit.clear(); g.sweep(1 / 60); g.drawBeam(); far = g.length; ends.push(g.length); }
    else { const b = (g.arrows ?? g.bolts)[0]; const reach = b.path.reach; while ((g.arrows ?? g.bolts).length > 1) g.remove(1); for (let i = 0; i < ticks && g.activeBolts; i++) { far = Math.max(far, b.traveled); g.update(1 / 60, false); } far = Math.max(far, b.traveled); ends.push(reach); }
    g.cancel(); if (off) L.set('swWeapon', true); return { hit, far, reach: ends[0] };
  };
  Object.assign(window, { __rs: { P, E, S, H, L, rocks, bodyR, crosses, GUNS, mute, fire } });
};
const on = async (q, fn, arg) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1${STAGE}&enemyBattle=0&${q}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf); await page.evaluate(setup, BEAM_R);
  const r = await page.evaluate(fn, arg); return [r, page];
};
const NAMES = ['魔法', '弓', 'レーザー', 'レーザー弾(層OFF)'];

if (want('grid')) {
  const [rows, page] = await on('weapon=laser', (NAMES) => {
    const { P, E, S, H, rocks, bodyR, crosses, GUNS, mute, fire } = window.__rs; if (window.__ai.enabled) window.__ai.toggle(); mute(); const out = {};
    for (const n of NAMES) out[n] = { n: 0, hid: 0, hidHit: 0, hidWas: 0, open: 0, openHit: 0, openWas: 0, diff: 0, part: 0, partHit: 0, partWas: 0, aimed: 0, bad: [] };
    E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20)); const bySize = ['small', 'medium', 'large'].map((s) => E.find((e) => e.size === s)).filter(Boolean);
    let c = 0;
    for (const k of rocks) for (let i = 0; i < 8; i++) for (const g of [0.4, 1.5, 3]) {
      const pa = (i * Math.PI) / 4 + 0.13; const [x, z] = [k.x + Math.cos(pa) * (k.radius + g), k.z + Math.sin(pa) * (k.radius + g)];
      for (let j = 0; j < 16; j++) for (const f of [0.05, 0.8, 2.1]) {
        const e = bySize[c++ % bySize.length]; const r = bodyR(e); const ea = (j * Math.PI) / 8 + 0.05; const [ex, ez] = [k.x + Math.cos(ea) * (k.radius + r + f), k.z + Math.sin(ea) * (k.radius + r + f)];
        const d = Math.hypot(ex - x, ez - z); if (d < 1.2 || rocks.some((q) => Math.hypot(ex - q.x, ez - q.z) < q.radius + r - 1e-9 || Math.hypot(x - q.x, z - q.z) < q.radius + 0.4 - 1e-9)) continue;
        e.root.position.set(ex, H(ex, ez), ez); const [y0, y1] = [H(x, z) + 0.9, H(ex, ez) + 0.9]; const [ux, uz] = [(ex - x) / d, (ez - z) / d];
        let seen = 0; const W = 20; /* 体の左右の端（接線）までを角度で等分 */ for (let w = -W; w <= W; w++) { const t = (w / W) * Math.asin(r / d); const b = d * Math.cos(t) - Math.sqrt(Math.max(0, r * r - (d * Math.sin(t)) ** 2)); if (!rocks.some((q) => crosses(q, x, y0, z, x + (ux * Math.cos(t) - uz * Math.sin(t)) * b, y1, z + (uz * Math.cos(t) + ux * Math.sin(t)) * b))) seen++; }
        for (const off of [0, 0.5, -0.5]) for (const n of NAMES) {
          const a = Math.atan2(-(uz * d + ux * off), ux * d - uz * off); const G = GUNS[n]; const o = out[n];
          const now = fire(n, x, z, a); S.bare(true); const was = fire(n, x, z, a); S.bare(false);
          const [dx, dz] = [Math.cos(a), -Math.sin(a)]; const end = Math.max(0.6, d) + G.nose; const way = [-1, 0, 1].some((s) => rocks.some((q) => crosses(q, x - dz * s * G.r, y0, z + dx * s * G.r, x - dz * s * G.r + dx * end, y1, z + dx * s * G.r + dz * end)));
          o.n++; const [h, w] = [!!now.hit, !!was.hit];
          if (seen === 0) { o.hid++; o.hidHit += h; o.hidWas += w; if (h && o.bad.length < 2) o.bad.push(['陰', x, z, ex, ez, off]); }
          else if (seen === W * 2 + 1 && !way) { o.open++; o.openHit += h; o.openWas += w; const same = JSON.stringify(now.hit) === JSON.stringify(was.hit); o.diff += !same; if (!same && o.bad.length < 2) o.bad.push(['陰でない', x, z, ex, ez, off, now.hit, was.hit]); }
          else { o.part++; o.partHit += h; o.partWas += w; }
          if (off === 0 && !G.off) { P.position.set(x, H(x, z), z); if (G.g.canReach(e) !== h) o.aimed++; }
        }
        e.root.position.set(-20, 0, 20);
      }
    }
    return out;
  }, NAMES);
  await page.close();
  for (const [n, o] of Object.entries(rows)) {
    console.log(`格子 ${n}: ${o.n} 組 陰 当たり ${o.hidHit}/${o.hid}（岩なし ${o.hidWas}）・陰でない 当たり ${o.openHit}/${o.open}（岩なし ${o.openWas}、当たりか点が違う ${o.diff}）・一部だけ見える ${o.partHit}/${o.part}（岩なし ${o.partWas}）・狙える判定と結果の食い違い ${o.aimed}`);
    if (o.hidHit || o.diff || !o.hidWas || !o.openHit) errors.push(`格子 ${n} ${JSON.stringify(o)}`);
  }
}
if (want('reach')) {
  const [rows, page] = await on('weapon=laser', (NAMES) => {
    const { E, S, H, rocks, GUNS, mute, fire } = window.__rs; if (window.__ai.enabled) window.__ai.toggle(); mute(); E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20));
    const keep = rocks.map((k) => k.height); const out = {}; let s = 5; const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296; };
    for (const n of NAMES) { const G = GUNS[n]; const o = out[n] = { n: 0, stop: 0, over: 0, land: 0, worst: 0, beyond: 0, bad: null };
      for (let i = 0; i < 1500; i++) {
        const k = rocks[i % rocks.length]; rocks.forEach((q) => { q.height = 0.3 + rnd() * 2.1; }); const pa = rnd() * 7; const g = k.radius + 0.4 + rnd() * 6; const [x, z] = [k.x + Math.cos(pa) * g, k.z + Math.sin(pa) * g]; if (rocks.some((q) => Math.hypot(x - q.x, z - q.z) < q.radius + 0.4 - 1e-9)) continue;
        const aim = Math.atan2(z - k.z, k.x - x) + (rnd() - 0.5) * 2.2 * Math.asin(Math.min(1, k.radius / g)); const now = fire(n, x, z, aim); const at = fire.call(null, n, x, z, aim).far;
        S.bare(true); const free = fire(n, x, z, aim);
        S.bare(false);
        // 傾きは敵なし: 届く距離の先の地面へ向く線
        const [dx, dz] = [Math.cos(aim), -Math.sin(aim)]; const T = 0.6 + G.range; const slope = (H(x + dx * T, z + dz * T) - H(x, z)) / T; const y0 = H(x, z) + 0.9 - G.r; let hit = null; let above = false; let first = false;
        for (let t = 0; t <= T + G.nose && hit === null; t += 0.0005) for (const q of rocks) for (const w of [-1, -0.5, 0, 0.5, 1, /* 岩の中心に一番近い所（細い幹の上端の出口は、5 点だけでは見落とす。PBI-75e2a2） */ Math.max(-1, Math.min(1, ((q.z - z) * dx - (q.x - x) * dz) / G.r))]) if (Math.hypot(x + dx * t - dz * w * G.r - q.x, z + dz * t + dx * w * G.r - q.z) < q.radius) { if (y0 + slope * t < H(q.x, q.z) + q.height) { hit ??= t; if (above) first = true; } else above = true; }
        const expect = Math.min(free.reach, hit === null ? 99 : Math.max(0, hit - 0.6 - G.nose)); const e = Math.abs(now.reach - expect); o.n++; if (expect < free.reach) o.stop++; else if (above && hit === null) o.over++; if (first) o.land++; if (e > o.worst) { o.worst = e; o.bad = [x, z, aim, expect, now.reach]; } o.beyond = Math.max(o.beyond, at - now.reach);
      } }
    rocks.forEach((q, i) => { q.height = keep[i]; }); return out;
  }, NAMES);
  await page.close();
  for (const [n, o] of Object.entries(rows)) { console.log(`届く距離 ${n}: ${o.n} 組 岩で止まる ${o.stop}（うち上から落ちて当たる ${o.land}）・上を越える ${o.over}・数えた距離との差 最大 ${o.worst.toFixed(3)}m・届く距離より先へ進んだ量 ${o.beyond.toFixed(4)}m`); if (o.worst > 0.03 || o.beyond > 1e-6 || !o.stop || !o.over) errors.push(`届く距離 ${n} ${JSON.stringify(o)}`); }
}
if (want('near')) {
  const [rows, page] = await on('weapon=laser', (NAMES) => {
    const { P, E, S, H, rocks, bodyR, GUNS, mute, fire } = window.__rs; if (window.__ai.enabled) window.__ai.toggle(); mute(); const out = {}; const terrain = S.rocks && (() => { let s = P.root; while (s.parent) s = s.parent; return s.getObjectByName('terrain'); })(); const meshes = terrain.children.filter((m) => m.name === 'rock');
    // 描いた岩の面: 岩の中心の高さ y を通る水平の線と三角形の交わりを自分で解く
    const face = (m, x, y, z, dx, dz) => { const g = m.geometry.getAttribute('position'); let best = Infinity; for (let i = 0; i < g.count; i += 3) { const v = [0, 1, 2].map((j) => [g.getX(i + j), g.getY(i + j), g.getZ(i + j)]); const [a, b, c] = v; const e1 = b.map((q, j) => q - a[j]); const e2 = c.map((q, j) => q - a[j]); const D = [dx, 0, dz]; const cr = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]; const dt = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2]; const h = cr(D, e2); const det = dt(e1, h); if (Math.abs(det) < 1e-9) continue; const s = [x - a[0], y - a[1], z - a[2]]; const u = dt(s, h) / det; const q = cr(s, e1); const w = dt(D, q) / det; const t = dt(e2, q) / det; if (u >= 0 && w >= 0 && u + w <= 1 && t > 0) best = Math.min(best, t); } return best; };
    for (const n of NAMES) { const G = GUNS[n]; const o = out[n] = { n: 0, past: 0, hits: 0, spawnIn: 0, len: 0, gapMin: 9, gapMax: -9 };
      rocks.forEach((k, ri) => { for (let i = 0; i < 16; i++) for (const t of [-0.4, -0.2, 0, 0.2, 0.4]) for (const g of [0.4, 2.5]) { const pa = (i * Math.PI) / 8; const [x, z] = [k.x + Math.cos(pa) * (k.radius + g), k.z + Math.sin(pa) * (k.radius + g)]; if (rocks.some((q) => Math.hypot(x - q.x, z - q.z) < q.radius + 0.4 - 1e-9)) continue; const a = Math.atan2(z - k.z, k.x - x) + (g > 1 ? t / 4 : t);
        const [dx, dz] = [Math.cos(a), -Math.sin(a)]; E.forEach((e, j) => { const b = pa + Math.PI + (j - 2.5) * 0.12; const f = k.radius + bodyR(e) + 0.02 + (j % 2) * 0.5; e.root.position.set(k.x + Math.cos(b) * f, 0, k.z + Math.sin(b) * f); e.root.position.y = H(e.root.position.x, e.root.position.z); });
        const r = fire(n, x, z, a); o.n++; if (r.hit) o.hits++; const tip = 0.6 + r.far + G.nose; const mid = (k.x - x) * dx + (k.z - z) * dz; if (tip > mid) o.past++;
        if (g < 1) { const s = Math.hypot(x + dx * 0.6 - k.x, z + dz * 0.6 - k.z); if (s < k.radius) o.spawnIn++; o.len = Math.max(o.len, r.far); } else if (r.far < 4) { const y = H(x, z) + 0.9; const m = face(meshes[ri], x, y, z, dx, dz); if (m < 9) { o.gapMin = Math.min(o.gapMin, m - tip); o.gapMax = Math.max(o.gapMax, m - tip); } } } }); }
    E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20)); return out;
  }, NAMES);
  await page.close();
  for (const [n, o] of Object.entries(rows)) { console.log(`密着・至近 ${n}: ${o.n} 組 岩の中心を越えた ${o.past}・裏の敵 6 体への当たり ${o.hits}・出る所が岩の中 ${o.spawnIn}（進んだ距離 最大 ${o.len.toFixed(3)}m）・先端から描いた面まで ${o.gapMin.toFixed(2)}〜${o.gapMax.toFixed(2)}m（負 = 面の中）`); if (o.past || o.hits || !o.spawnIn) errors.push(`密着 ${n} ${JSON.stringify(o)}`); }
}
if (want('play')) for (const w of ['magic', 'bow', 'laser']) {
  const [, page] = await on(`weapon=${w}`, (w) => {
    const { P, S, H, bodyR, crosses } = window.__rs; const g = window[`__${w}`]; let from = null; if (g.remove) { const rm = g.remove; g.remove = function (i) { from = (this.arrows ?? this.bolts)[i].path.from; rm.call(this, i); }; } const s = window.__t = { n: 0, hits: 0, thru: 0, shots: 0, stopped: 0 };
    const now = (e, x, y, z) => { s.hits++; const p = e.root.position; const d = Math.hypot(p.x - x, p.z - z); const f = d > 0 ? Math.max(0, 1 - bodyR(e) / d) : 0; const o = from ?? P.position; if (S.solids.some((k) => crosses(k, o.x, H(o.x, o.z) + 0.9, o.z, x + (p.x - x) * f, y, z + (p.z - z) * f, 0.03))) s.thru++; };
    if (w === 'magic') { const h = g.onBoltHit; g.onBoltHit = (e, x, z) => { now(e, x, H(x, z) + 0.9, z); h(e, x, z); }; } else { const h = g.onImpact; g.onImpact = (o) => { now(o.enemy, o.x, o.y, o.z); h(o); }; }
    const seen = new WeakSet(); const near = (x, z) => S.solids.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + 0.35);
    window.__smokeEach(() => { s.n++; if (w === 'laser') { if (g.beam.visible) { s.shots++; const d = 0.6 + g.length; if (g.length < 9 && near(P.position.x + Math.cos(g.angle) * d, P.position.z - Math.sin(g.angle) * d)) s.stopped++; } return; }
      for (const b of g.arrows ?? g.bolts) if (!seen.has(b)) { seen.add(b); s.shots++; const d = b.path.reach - b.traveled + (w === 'bow' ? 0.3 : 0); if (near(b.x + b.dx * d, b.z + b.dz * d)) s.stopped++; } });
  }, w);
  for (let i = 0; i < 5; i++) {
    await page.evaluate((i) => { const { P, E, S, H } = window.__rs; const k = S.solids[i]; const x = k.x; const z = k.z + k.radius + 0.6; P.position.set(x, H(x, z), z); E.forEach((e, j) => { const a = -Math.PI / 2 + (j - 2.5) * 0.35; const f = k.radius + 0.8 + (j % 2) * 1.4; e.root.position.set(k.x + Math.cos(a) * f, 0, k.z + Math.sin(a) * f); }); S.settleEnemies(); }, i);
    await page.evaluate(play, { seed: 21 + i, ticks: 600 });
  }
  const s = await page.evaluate(() => window.__t); await page.close();
  console.log(`台本 ${w}（岩の陰に敵 6 体から 600 tick × 5）: ${s.n} tick 撃った ${s.shots}${w === 'laser' ? ' tick' : ' 発'}・岩で止まった ${s.stopped}（${((s.stopped / s.shots) * 100).toFixed(0)}%）・当たり ${s.hits}・岩越しの当たり ${s.thru}`);
  if (!s.shots || !s.hits || !s.stopped || s.thru) errors.push(`台本 ${w} ${JSON.stringify(s)}`);
}
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.slice(0, 6).join(' / ').slice(0, 1500)}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
