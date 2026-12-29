// 坂の近接の当たり（高低差で届くか）を測る（PBI-75b2b）: npm run build && node scripts/stage-melee.mjs [前の版の dist/index.html] [--ticks=3600] [--table]
// 1) 表: 地形の波を、振る側が谷底・的が頂上（または逆）で高低差がちょうど dh になる 1 本に差し替え、2 体を毎 tick 同じ所に戻しながら本物の操作・敵 AI で攻撃させて当たりを数える。
//    しきい値以下は当たり、上は 0 が正しい。ゲームの判定の関数は使わない
// 2) 丘（いつもの地形）: 操作の台本（play-input.mjs。敵 AI ON）と敵同士の戦闘を回し、命中数と、当たった時の足元の高低差の分布を出す（前の版を渡すと比べる）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play } from './play-input.mjs';
import { GREATSWORD_CHARGE, LOOP, SPEAR_CHARGE, STAGE } from '../src/tuning.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const before = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ticks = Number(process.argv.find((a) => a.startsWith('--ticks='))?.slice(8) ?? 3600);
const now = resolve(import.meta.dirname, '../dist/index.html');
const MAX = STAGE.melee.maxRise;
const LEVELS = [0, 0.6, 1, MAX - 0.01, MAX + 0.01, 1.6, 2].flatMap((h) => (h ? [h, -h] : [0]));
const MELEE = ['sword', 'greatsword', 'hammer', 'spear', 'twin', 'whip'];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (file, q) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { let r = 7; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&${q}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  return page;
};
const setup = () => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const step = window.__battle.deps.step; const K = Math.PI;
  const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
  if (S.cliffs) S.cliffs.length = 0; // PBI-75c1: 表は波だけの地形で測る
  const X = 9; const Z = 9; // どの平らな場所からも離れた所（起伏の割合 1）
  // 振る側 (X, Z) と、そこから +x へ d の的の高低差が dh になる波。3 倍の波を足して底と頂上を平らにする（踏み込みで 1 tick に少しずれても高さが変わらない）
  const hill = (dh, d) => {
    const w = (n) => ({ height: (Math.abs(dh) * 9) / 8 / (n * n), kx: (n * K) / d, kz: 0, phase: n * ((dh >= 0 ? -K / 2 : K / 2) - (K / d) * X) });
    S.waves.splice(0, S.waves.length, w(1), w(3));
    const got = S.height(X + d, Z) - S.height(X, Z); if (Math.abs(got - dh) > 1e-6) throw new Error(`高低差 ${got} ≠ ${dh}`);
  };
  const park = (keep) => E.forEach((e, i) => { if (!keep.includes(e)) e.root.position.set(-12 + i, 0, -13); });
  window.__m = { P, E, S, step, key, X, Z, hill, park };
};
const table = async (query, body, arg) => {
  const page = await open(now, `swStage=1&${query}`);
  await page.evaluate(setup);
  const out = await page.evaluate(body, arg);
  await page.close();
  return out;
};
// プレイヤーの 1 攻撃: act = tap / hold / slam / charge / must（パリィ・返し技の必中の扱い）。back = 突撃で 1 tick に進む分
const playerRow = ([levels, act, back, d]) => {
  const { P, E, step, key, X, Z, hill, park } = window.__m; const C = window.__combat; const e = E[0]; if (window.__ai.enabled) window.__ai.toggle();
  const force = C.forceHit; if (act === 'must') C.forceHit = (id) => id === e.id;
  const out = levels.map((dh) => {
    hill(dh, d); const place = () => { park([e]); e.root.position.x = X + d; e.root.position.z = Z; P.position.x = X - back; P.position.z = Z; };
    const run = (n) => { for (let i = 0; i < n; i++) { place(); step(); } };
    run(150); P.facing = 0; const h0 = C.hits;
    if (act === 'tap' || act === 'must') { for (let i = 0; i < 4; i++) { key('Space', true); run(3); key('Space', false); run(22); } }
    if (act === 'hold') { key('Space', true); run(100); key('Space', false); run(60); }
    if (act === 'slam') { key('KeyF', true); run(16); key('Space', true); run(3); key('Space', false); key('KeyF', false); run(60); }
    if (act === 'charge') { key('KeyK', true); run(120); key('KeyK', false); run(60); }
    run(60); return C.hits - h0;
  });
  C.forceHit = force; return out;
};
const foeRow = ([levels, size, versus, d]) => {
  const { P, E, step, X, Z, hill, park } = window.__m; const A = window.__ai; const B = window.__battle; if (!A.enabled) A.toggle();
  const e = E[0]; const o = E[1]; if (!versus) e.setSize(size);
  return levels.map((dh) => {
    if (versus) B.configure({ seed: 1, lineup: [{ size, team: 0 }, { size: 'large', team: 1 }] });
    hill(dh, d); let n = 0;
    const place = () => { park(versus ? [e, o] : [e]); e.root.position.x = X; e.root.position.z = Z; const t = versus ? o.root.position : P.position; t.x = X + d; t.z = Z; if (versus) { P.position.x = 0; P.position.z = 13; } };
    for (let i = 0; i < 60; i++) { place(); step(); }
    const at = () => (versus ? B.hits.filter((h) => h.attacker === e.id).length : A.playerHits); const h0 = at(); const s0 = A.attacksOf(e.id);
    for (let i = 0; i < 600; i++) { place(); step(); }
    n = at() - h0; if (A.attacksOf(e.id) - s0 < 1) throw new Error(`振っていない ${size} ${dh}`);
    return n;
  });
};
const show = (name, got, off = false) => {
  const bad = LEVELS.filter((dh, i) => (off || Math.abs(dh) <= MAX) !== got[i] > 0);
  if (bad.length) errors.push(`${name}: 高低差 ${bad.join()} が違う`);
  console.log(`| ${name} | ${got.join(' | ')} |${bad.length ? ' ×' : ''}`);
};
console.log(`当たった回数（しきい値 ${MAX}m）\n| 攻撃 ＼ 高低差 m | ${LEVELS.join(' | ')} |\n|${'---|'.repeat(LEVELS.length + 1)}`);
for (const w of MELEE) {
  for (const [act, sw] of [['tap', 1], ['tap', 0], ['hold', 1], ...(w === 'sword' ? [['slam', 1], ['must', 1]] : []), ...(w === 'spear' || w === 'greatsword' ? [['charge', 1]] : [])]) {
    const back = act === 'charge' ? (w === 'spear' ? SPEAR_CHARGE : GREATSWORD_CHARGE).speed * LOOP.fixedDt : 0;
    const name = { tap: '連打', hold: '長押し', slam: '叩きつけ', must: '必中（反撃）', charge: '突撃' }[act];
    show(`自 ${w} ${name}${sw ? '' : '（swWeapon=0）'}`, await table(`weapon=${w}&swWeapon=${sw}&enemyBattle=0`, playerRow, [LEVELS, act, back, act === 'charge' ? 0.7 : 1.3]));
  }
}
for (const size of ['small', 'medium', 'large']) {
  show(`敵 ${size} → 自`, await table('enemyBattle=0&enemyBody=1&enemyWeapon=1&enemyChain=1', foeRow, [LEVELS, size, false, 1.4]));
  show(`敵 ${size} → 敵`, await table('enemyBattle=1&enemyBody=1&enemyWeapon=1&enemyChain=1', foeRow, [LEVELS, size, true, 1.4]));
}
show('敵 円の攻撃 → 自', await table('enemyBattle=0&enemyWeapon=0', foeRow, [LEVELS, 'medium', false, 1.4]));
show('敵 円の攻撃 → 敵', await table('enemyBattle=1&enemyWeapon=0', foeRow, [LEVELS, 'medium', true, 1.4]));

// 1b) 崖を挟んで（PBI-75c1f）: いつもの地形の崖の面を挟んで 1.3m に立ち、足元の高低差がちょうど dh になる場所（両端の斜面。面に沿って探す）で、低い側から・高い側からの両方を振る
const cliffRow = ([levels, who, size, d]) => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const A = window.__ai; const B = window.__battle; const C = window.__combat; const step = B.deps.step; const H = S.height;
  const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
  const at = (c, u, n) => [c.x - u * c.nz + n * c.nx, c.z + u * c.nx + n * c.nz];
  if (A.enabled !== (who !== 'own' && who !== 'slam')) A.toggle(); if (who !== 'foes') E[0].setSize(size);
  return S.cliffs.map((c) => levels.map((dh) => {
    const lift = (u) => H(...at(c, u, -d / 2)) - H(...at(c, u, d / 2)); let u = null; // 高い側 − 低い側
    for (let a = -c.half - c.taper; a < c.half + c.taper && u === null; a += 0.05) if ((lift(a) - Math.abs(dh)) * (lift(a + 0.05) - Math.abs(dh)) <= 0) { let [l, h] = [a, a + 0.05]; for (let i = 0; i < 40; i++) { const m = (l + h) / 2; if ((lift(l) - Math.abs(dh)) * (lift(m) - Math.abs(dh)) <= 0) h = m; else l = m; } u = l; }
    if (u === null) return '-';
    const [from, to] = [at(c, u, (dh > 0 ? 1 : -1) * d / 2), at(c, u, (dh > 0 ? -1 : 1) * d / 2)]; // dh > 0 = 低い側から高い側へ
    if (who === 'foes') B.configure({ seed: 1, lineup: [{ size, team: 0 }, { size: 'large', team: 1 }] });
    const [a, b] = who === 'foe' ? [E[0].root, P] : who === 'foes' ? [E[0].root, E[1].root] : [P, E[0].root];
    const run = (n) => { for (let i = 0; i < n; i++) { E.forEach((e, k) => { if (e.root !== a && e.root !== b) e.root.position.set(-12 + k, 0, -13); }); if (a !== P && b !== P) { P.position.x = 0; P.position.z = 13; } a.position.x = from[0]; a.position.z = from[1]; b.position.x = to[0]; b.position.z = to[1]; step(); } };
    for (const [q, s] of [[a, from], [b, to]]) { q.position.set(s[0], H(...s), s[1]); } S.settleEnemies(); run(90);
    const hits = () => (who === 'foe' ? A.playerHits : who === 'foes' ? B.hits.filter((h) => h.attacker === E[0].id).length : C.hits); const h0 = hits(); const s0 = A.attacksOf(E[0].id);
    if (who === 'own') { P.facing = Math.atan2(from[1] - to[1], to[0] - from[0]); for (let i = 0; i < 4; i++) { key('Space', true); run(3); key('Space', false); run(27); } }
    else if (who === 'slam') { key('KeyF', true); run(16); key('Space', true); run(3); key('Space', false); key('KeyF', false); run(60); }
    else { run(600); if (A.attacksOf(E[0].id) === s0) return '振らない'; }
    run(40); return hits() - h0;
  }));
};
{
  const L = [0.4, 0.7, 0.79, 0.81, 0.85].flatMap((h) => [h, -h]);
  console.log(`崖を挟んで 1.3m（正 = 低い側から。崖の順に）\n| 攻撃 ＼ 高低差 m | ${L.join(' | ')} |\n|${'---|'.repeat(L.length + 1)}`);
  const rows = [...MELEE.map((w) => [`自 ${w} 連打`, `weapon=${w}&enemyBattle=0`, 'own', 'medium']), ['自 sword 叩きつけ', 'weapon=sword&enemyBattle=0', 'slam', 'medium'], ...['small', 'medium', 'large'].flatMap((z) => [[`敵 ${z} → 自`, 'enemyBattle=0', 'foe', z], [`敵 ${z} → 敵`, 'enemyBattle=1', 'foes', z]])];
  for (const [name, q, who, size] of rows) {
    const page = await open(now, `swStage=1&${q}`); const got = await page.evaluate(cliffRow, [L, who, size, 1.3]); await page.close();
    // 高低差が超える相手には、敵は崖を回り込もうとして振らないことがある（外れと同じ）
    const bad = L.filter((dh, i) => got.some((g) => g[i] !== '-' && (Math.abs(dh) <= MAX) !== g[i] > 0)); if (bad.length || L.some((_, i) => got.every((g) => g[i] === '-'))) errors.push(`崖 ${name}: 高低差 ${bad.join()} が違う`);
    console.log(`| ${name} | ${L.map((_, i) => got.map((g) => g[i]).join('・')).join(' | ')} |${bad.length ? ' ×' : ''}`);
  }
}
if (process.argv.includes('--table')) { await browser.close(); console.log(errors.length ? `エラー ${errors.length}: ${errors.join(' / ').slice(0, 1500)}` : 'エラー 0'); process.exit(errors.length ? 1 : 0); }

// 2) いつもの丘
const watch = () => {
  const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const A = window.__ai; const C = window.__combat; const at = (p) => H(p.x, p.z);
  const seen = window.__seen = { own: [], foe: [] };
  const f0 = A.hooks.onAttackHit; A.hooks.onAttackHit = (e, t, s) => { seen.foe.push(Math.abs(at(t.position) - at(e.root.position))); f0(e, t, s); };
  for (const k of ['applyHit', 'registerExternalHit']) { const f = C[k]; C[k] = function (e, ...a) { seen.own.push(Math.abs(at(e.root.position) - at(P.position))); return f.call(this, e, ...a); }; }
};
// 届く距離ごとに、丘の全部の場所 × 向きのうち高低差がしきい値を超える割合（位置だけ。攻撃はしない）
{
  const page = await open(now, 'swStage=1');
  console.log(`丘の場所 × 向き: ${await page.evaluate((max) => [1.4, 2, 2.5, 3, 3.5].map((d) => { const H = window.__stage.height; let n = 0; let over = 0; let top = 0;
    for (let x = -14; x <= 14; x += 0.5) for (let z = -14; z <= 14; z += 0.5) for (let k = 0; k < 16; k++) { const a = (k * Math.PI) / 8; const h = Math.abs(H(x + Math.cos(a) * d, z + Math.sin(a) * d) - H(x, z)); n++; over += h > max; top = Math.max(top, h); }
    return `距離 ${d}m 最大 ${top.toFixed(2)}m・${max}m 超 ${((over / n) * 100).toFixed(1)}%`; }).join('、'), MAX)}`);
  await page.close();
}
const spread = (v) => `命中 ${v.length}・高低差 平均 ${(v.reduce((a, b) => a + b, 0) / Math.max(1, v.length)).toFixed(2)}m 最大 ${Math.max(0, ...v).toFixed(2)}m・0.6m 超 ${v.filter((x) => x > 0.6).length}・${MAX}m 超 ${v.filter((x) => x > MAX + 1e-9).length}`;
for (const [tag, file] of [...(before ? [['前の版', resolve(before)]] : []), ['今', now]]) {
  const sum = { own: [], foe: [] };
  for (const w of MELEE) {
    const got = { own: [], foe: [] };
    for (const [i, [x, z]] of [[0, 0], [7, 5], [-7, 5], [9, -3]].entries()) {
      const page = await open(file, `weapon=${w}&swStage=1&enemyBattle=0`);
      await page.evaluate(watch);
      await page.evaluate(([x, z]) => { window.__player.position.set(x, 0, z); window.__enemies.forEach((e, k) => { const a = k * 1.05 + 0.3; const r = 3 + (k % 3) * 1.5; e.root.position.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); }); window.__stage.settleEnemies(); }, [x, z]);
      await page.evaluate(play, { seed: 5 + i, ticks });
      const s = await page.evaluate(() => window.__seen);
      got.own.push(...s.own); got.foe.push(...s.foe);
      await page.close();
    }
    sum.own.push(...got.own); sum.foe.push(...got.foe);
    console.log(`${tag} 丘 ${w}: 自→敵 ${spread(got.own)} ／ 敵→自 ${spread(got.foe)}`);
  }
  console.log(`${tag} 丘 合計: 自→敵 ${spread(sum.own)} ／ 敵→自 ${spread(sum.foe)}`);
  const page = await open(file, 'swStage=1&enemyBattle=1');
  await page.evaluate(watch);
  const duel = await page.evaluate((ticks) => { const B = window.__battle; for (const m of B.reportDefaults.matchups) for (const seed of [1, 2, 3]) B.run(seed, ticks, m); return window.__seen.foe; }, ticks);
  await page.close();
  console.log(`${tag} 丘 敵同士（6 組 × seed 3）: ${spread(duel)}`);
  if (tag === '今' && [...sum.own, ...sum.foe, ...duel].some((x) => x > MAX + 1e-9)) errors.push('しきい値を超える高低差で当たった');
}
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.join(' / ').slice(0, 1500)}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
