// 崖の縁から出た体が、ジャンプの層 OFF でも地面まで落ちるか（PBI-75c5）: node scripts/cliff-fall.mjs [dist/index.html] [--random=200] [--seed=1] [--stage=rocky] [--weapon=spear]
// 突撃（槍・大剣。半分は進路に敵 1 体）・回避・歩き・被弾の押し出しを、乱数の始点（半分は崖の上から縁の外へ）で出し、終わってから 60 tick を超えて浮いたままの件（浮き）と、続けて同じ場所から出す突撃の不発を数える。
// 構成は「今の既定 + swJump=0」「base=off + ステージ + カメラ」「今の既定（ジャンプ ON。練習用の段差は下で外す = OFF 側に段差がないので）」。OFF と ON で毎 tick の位置（畳んだ値）が違う件も数える
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const arg = (k, or) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? or;
const [random, seed] = [Number(arg('random', 200)), Number(arg('seed', 1))];
const MODES = [['ジャンプ OFF', 'swJump=0'], ['base=off', 'base=off&swStage=1&swCamera=1&swDefense=1&swWeapon=1'], ['ジャンプ ON', '']];
const errors = []; let bad = 0;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const run = async ({ random, seed, great }) => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const H = S.height; const D = window.__defense; const tick = window.__battle.deps.step;
  // 毎 tick の位置を畳み、前後の tick を結ぶ線が岩を横切る件・地面の下に入る件を数える
  let path = 0; let rock = 0; let under = 0;
  const step = () => { const p = P.position; const [ax, az] = [p.x, p.z]; tick(); const [dx, dz] = [p.x - ax, p.z - az]; const l = dx * dx + dz * dz; for (const v of [p.x, p.y, p.z]) path = (path * 31 + v) % 1e6;
    for (const k of (S.solids ?? S.rocks)) { const t = l ? Math.max(0, Math.min(1, ((k.x - ax) * dx + (k.z - az) * dz) / l)) : 0; if (Math.hypot(ax + dx * t - k.x, az + dz * t - k.z) < k.radius) rock++; } if (p.y < H(p.x, p.z) - 1e-6) under++; };
  Object.defineProperty(J.step, 'on', { value: false }); // 練習用の段差を外す
  const G = great ? window.__greatswordCharge : window.__spearCharge; if (window.__ai.enabled) window.__ai.toggle();
  let s = seed >>> 0; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey: on && code === 'Space', bubbles: true }));
  const acts = ['突撃', '回避', '歩き', '被弾']; const out = {}; const ends = [];
  for (const act of acts) out[act] = { n: 0, falls: 0, stuck: 0, air: 0, miss: 0, again: 0, bad: [] };
  const cases = [['突撃', 4.63, -13.09, 324], ['突撃', 7, 1, 180]];
  for (let i = 0; i < random; i++) for (const act of acts) {
    let x = rnd() * 28 - 14; let z = rnd() * 28 - 14; let deg = rnd() * 360;
    if (i % 2) { const c = S.cliffs[Math.floor(rnd() * S.cliffs.length)]; const u = (rnd() * 2 - 1) * c.half; const n = -0.2 - rnd() * (act === '突撃' ? 4 : 0.8); x = c.x - u * c.nz + n * c.nx; z = c.z + u * c.nx + n * c.nz; deg = Math.atan2(-c.nz, c.nx) * 180 / Math.PI + (rnd() - 0.5) * 120; }
    cases.push([act, x, z, deg]);
  }
  for (const [act, x, z, deg] of cases) {
    const r = out[act]; const a = deg * Math.PI / 180; const p = P.position; const e = E[0];
    E.forEach((q, i) => { q.root.position.x = 30 + i * 3; q.root.position.z = 0; });
    J.reset(); p.x = x; p.z = z; p.y = H(x, z); J.lastX = x; J.lastZ = z; J.lastY = p.y; J.onStep = false; P.facing = a; const foe = act === '突撃' && r.n % 4 > 1; if (foe) { e.root.position.x = x + Math.cos(a) * 2.5; e.root.position.z = z - Math.sin(a) * 2.5; r.foes = (r.foes ?? 0) + 1; } S.settleEnemies(); J.snap(); for (let i = 0; i < 40; i++) tick();
    path = 0; P.facing = a; const falls = J.falls; let air = 0; r.n++;
    const charge = () => { const n = G.charges; key('KeyK', true); for (let i = 0; i < 40; i++) step(); key('KeyK', false); for (let i = 0; i < 90 && G.charging; i++) step(); return G.charges === n + 1; };
    const codes = [Math.cos(a) > 0.38 && 'KeyD', Math.cos(a) < -0.38 && 'KeyA', Math.sin(a) > 0.38 && 'KeyW', Math.sin(a) < -0.38 && 'KeyS'].filter(Boolean);
    let ok = true; const from = `(${x.toFixed(2)}, ${z.toFixed(2)}) ${deg.toFixed(1)}°`;
    if (act === '突撃') ok = charge();
    else if (act === '被弾') { const n = window.__hurt.count; const q = p.clone(); q.x -= Math.cos(a); q.z += Math.sin(a); window.__hurt.hit(q, 0); for (let i = 0; i < 30; i++) step(); ok = window.__hurt.count === n + 1; }
    else { const n = D.evades; codes.forEach((c) => key(c, true)); if (act === '回避') { step(); key('Space', true); step(); step(); key('Space', false); /* Shift + Space の短押し */ } for (let i = 0; i < 30; i++) step(); codes.forEach((c) => key(c, false)); if (act === '回避') ok = D.evades === n + 1; }
    const why = () => `${from} 空中 ${J.airborne} 操作不能 ${window.__hurt.stunned} 防御 ${D.state} 止め ${G.charging} 位置 (${p.x.toFixed(2)}, ${p.z.toFixed(2)}) 高さ ${(p.y - H(p.x, p.z)).toFixed(2)}m`;
    if (!ok) { r.miss++; if (r.bad.length < 4) r.bad.push(`不発 ${why()}`); }
    const up = () => J.airborne || p.y - J.groundUnder(p) > 1e-6; for (let i = 0; i < 240; i++) { if (up()) air = i + 1; step(); }
    r.air = Math.max(r.air, air); r.falls += J.falls > falls ? 1 : 0; if (air > 60) { r.stuck++; if (r.bad.length < 4) r.bad.push(`浮き ${why()}`); }
    ends.push([p.x, p.y, p.z, path]);
    if (!charge()) { r.again++; if (r.bad.length < 4) r.bad.push(`次の不発 ${why()}`); }
  }
  return { out, ends, rock, under };
};
for (const stage of arg('stage') ? [arg('stage')] : ['grass', 'desert', 'snow', 'rocky', 'river', 'marsh', 'forest']) for (const weapon of arg('weapon') ? [arg('weapon')] : ['spear', 'greatsword']) {
  const ends = {};
  for (const [name, q] of MODES) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&stage=${stage}&weapon=${weapon}&enemyBattle=0&${q}`); await page.waitForFunction(() => window.__stage && window.__jump);
    const got = await page.evaluate(run, { random, seed, great: weapon === 'greatsword' }); ends[name] = got.ends; await page.close();
    console.log(`${stage} ${weapon} ${name}: ${Object.entries(got.out).map(([k, r]) => `${k} ${r.n}（縁から落ちた ${r.falls}・浮き ${r.stuck}・終了後に空中 最大 ${r.air}t・不発 ${r.miss}・次の不発 ${r.again}）`).join(' ')} 岩を横切る ${got.rock}・地面の下 ${got.under} tick`); bad += got.rock + got.under;
    for (const r of Object.values(got.out)) { bad += r.stuck + r.miss + r.again; r.bad.forEach((b) => console.log(`    ${b}`)); }
  }
  const [a, b] = [ends['ジャンプ OFF'], ends['ジャンプ ON']]; const both = a.map((p, i) => [p, b[i]]); const far = both.filter(([p, q]) => Math.hypot(...p.map((v, k) => v - q[k])) > 1e-9).length;
  console.log(`  OFF と ON の毎 tick の位置: ${both.length} 件中 違い ${far}`);
}
console.log(`浮き・不発・横切りの計 ${bad}、エラー ${errors.length}`, errors.slice(0, 3)); await browser.close();
