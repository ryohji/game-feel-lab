// 崖（PBI-75c1）を測る: npm run build && node scripts/stage-cliff.mjs [dist/index.html]（PBI-75d1a: --stage=desert で砂漠を測る）
//   登り: 面に押し付けて / 走り込んで跳び、押す長さ (tick) ごとに乗れるか。短押し・層ごと・武器ごと。降り: 歩いて縁から出てから着地まで
//   当たり: 移動・回避・突撃（槍・大剣）・ノックバック（プレイヤー・敵）× 面の 5 か所 × 12 の角度 × 上下。毎 tick、全員の足元 − 地面と、体と面の重なりを見る
//   敵: 崖を挟んで立つプレイヤーへ 600 tick。60 tick で 0.1m も進まない接近（押し続け）の一番長い連続と、近づけたか
//   物: 樽・木箱を面へ転がす。弾: 崖の下から上・上から下へ撃った線が面で止まる位置
// 重なりは体を「足元に底が付く球」として、面までの距離だけから出す（ゲームの当たりの式は使わない）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { landings } from './cliff-landing.mjs';
import { JUMP_CORNER, PLAYER } from '../src/tuning.ts';

const STAGE = process.argv.filter((a) => a.startsWith('--stage=')).map((a) => `&stage=${a.slice(8)}`).join(''); // PBI-75d1a: ステージの種類（--stage=desert。省略 = 草原）
const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const setup = () => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const step = window.__battle.deps.step; const H = S.height;
  const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
  // u = 面に沿う位置、n = 面から低い側への距離（ゲームの式を使わず、面の定義から）
  const at = (c, u, n) => [c.x - u * c.nz + n * c.nx, c.z + u * c.nx + n * c.nz];
  const un = (c, p) => { const x = p.x - c.x; const z = p.z - c.z; return [z * c.nx - x * c.nz, x * c.nx + z * c.nz]; };
  const rise = (c, u) => c.height * Math.min(1, Math.max(0, (c.half + c.taper - Math.abs(u)) / c.taper));
  const bodies = () => [[P.position, 0.4], ...E.map((e) => [e.root.position, e.size === 'large' ? 0.6 : e.size === 'small' ? 0.3 : 0.4])];
  const m = { sunk: 0, wall: 0, ticks: 0, low: 0 };
  /** 全員を見る: sunk = 足元が地面より下 (m)、wall = 球が面に食い込む深さ (m) */
  const look = () => {
    m.ticks++;
    for (const [p, r] of bodies()) {
      m.sunk = Math.max(m.sunk, H(p.x, p.z) - p.y);
      for (const c of S.cliffs) {
        const [u, n] = un(c, p); const step = rise(c, u); if (n <= 0 || n >= r || step <= 0) continue;
        const [x, z] = at(c, u, 0); const deep = Math.min(H(x, z) - p.y, step, r); if (deep <= 0) continue;
        const w = Math.sqrt(deep * (2 * r - deep)) - n; if (step > 0.3) m.wall = Math.max(m.wall, w); else m.low = Math.max(m.low, w);
      }
    }
  };
  const run = (n, each) => { for (let i = 0; i < n; i++) { step(); look(); each?.(i); } };
  const put = (p, x, z) => { p.x = x; p.z = z; p.y = H(x, z); };
  const park = (skip = 0) => E.forEach((e, i) => { if (i >= skip) put(e.root.position, -14 + i, -13); });
  const ai = (on) => { if (A.enabled !== on) A.toggle(); };
  // 世界の向き (dx, dz) へ歩くキー（8 方向に丸める）
  const walk = (dx, dz) => { key('KeyD', dx > 0.38); key('KeyA', dx < -0.38); key('KeyS', dz > 0.38); key('KeyW', dz < -0.38); if (dx <= 0.38) key('KeyD', false); if (dx >= -0.38) key('KeyA', false); if (dz <= 0.38) key('KeyS', false); if (dz >= -0.38) key('KeyW', false); };
  const halt = () => { for (const k of ['KeyD', 'KeyA', 'KeyS', 'KeyW']) key(k, false); };
  window.__m = { P, E, S, J, A, H, key, at, un, rise, look, run, put, park, ai, walk, halt, m };
};
const open = async (q) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (x) => { if (x.type() === 'error') errors.push(x.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1${STAGE}&enemyBattle=0&${q}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  await page.evaluate(setup);
  return page;
};
const on = async (q, fn, arg) => { const p = await open(q); const r = await p.evaluate(fn, arg); await p.close(); return r; };
const want = (name) => !only || only.split(',').includes(name);

if (want('jump')) {
  const climb = ({ hold, runUp }) => {
    const { P, S, J, key, at, un, run, put, park, ai, walk, halt } = window.__m; ai(false); park();
    return S.cliffs.map((c) => { const got = [];
      for (const u of [0, 1.5]) { halt(); put(P.position, ...at(c, u, runUp ? 3 : 0.4)); run(20); walk(-c.nx, -c.nz); if (runUp) { let g = 200; while (un(c, P.position)[1] > runUp && g--) run(1); } else run(20);
        key('KeyF', true); run(hold); key('KeyF', false); let up = false; run(70, () => { up ||= !J.airborne && un(c, P.position)[1] <= 0; }); got.push(up); }
      halt(); run(30); return got.map((b) => (b ? '○' : '×')).join(''); }).join(' ');
  };
  for (const [name, runUp] of [['面に押し付けて', 0], ['0.8m 手前で踏み切り', 0.8], ['1.2m 手前で踏み切り', 1.2]]) {
    const out = []; for (const hold of [1, 4, 6, 8, 9, 10, 11, 12, 14, 18, 30]) out.push(`${hold}t ${await on('weapon=sword', climb, { hold, runUp })}`);
    console.log(`登り ${name}（崖 2 つ × 中央・端寄り）: ${out.join(' / ')}`);
  }
  const w = []; for (const id of ['sword', 'greatsword', 'hammer', 'spear', 'twin', 'whip', 'magic', 'bow', 'laser']) w.push(`${id} ${await on(`weapon=${id}`, climb, { hold: 30, runUp: 0 })}`);
  console.log(`登り 武器ごと（長押し）: ${w.join(' / ')}`);
  for (const q of ['jumpHang=0', 'jumpFall=0', 'jumpCorner=0', 'jumpHang=0&jumpFall=0&jumpCorner=0&jumpBuffer=0&coyote=0&moveAccel=0']) console.log(`登り ${q}: 長押し ${await on(`weapon=sword&${q}`, climb, { hold: 30, runUp: 0 })}`);
  console.log(`降り: ${JSON.stringify(await on('weapon=sword', () => { const { P, S, J, at, un, run, put, park, ai, walk, halt } = window.__m; ai(false); park();
    return S.cliffs.map((c) => { put(P.position, ...at(c, 0, -1.5)); run(20); const f0 = J.falls; walk(c.nx, c.nz); let air = 0; let most = 0; let y = P.position.y; run(60, () => { air += J.airborne ? 1 : 0; most = Math.max(most, y - P.position.y); y = P.position.y; }); halt(); run(30); return { falls: J.falls - f0, airTicks: air, mostDrop: +most.toFixed(3), n: +un(c, P.position)[1].toFixed(2) }; }); }))}`);
}
// 縁の近くへの着地（PBI-75c1f）: 通常 / 急降下 × 押す長さ 1〜30 tick × 頂点での縁からの距離（着地は縁の手前〜奥 0.6m）× 面の中央・端寄り・両端の斜面 × 進む向き
if (want('land') || want('land-normal') || want('land-slam')) { // 全部で 15 分ほど。--only=land-normal / land-slam で半分ずつ
  const range = (a, b, s) => Array.from({ length: Math.round((b - a) / s) + 1 }, (_, i) => +(a + i * s).toFixed(3));
  const near = Math.sqrt(JUMP_CORNER.reach * (2 * PLAYER.radius - JUMP_CORNER.reach)); const D = Math.SQRT1_2;
  const base = { corner: JUMP_CORNER.reach, r: PLAYER.radius, holds: range(1, 30, 1), us: [-2.8, -1, 0, 1, 2.8] };
  for (const [name, id, slams] of [['通常', 'land-normal', [99]], ['急降下', 'land-slam', [0, 3, 6]]]) if (want('land') || want(id)) for (const [way, dirs, starts] of [['面へまっすぐ', [[0, -1]], range(-0.4, 1.6, 0.08)], ['斜め', [[D, -D], [-D, -D]], range(-0.4, 1.2, 0.1)], ['面に沿う・その場', [[1, 0], [-1, 0], [0, 0]], range(-0.6, 0.24, 0.06)], ['縁の外へ', [[0, 1]], range(-1.6, 0, 0.1)]]) {
    const t0 = Date.now(); const g = await on('weapon=sword', landings, { ...base, slams, dirs, starts });
    if (g.dropped || g.short || g.inside || !g.edge) errors.push(`縁への着地 ${name} ${way}: 落とされた ${g.dropped}・乗り損ね ${g.short}・面の中 ${g.inside}`);
    console.log(`縁への着地 ${name} ${way}: ${g.trials} 通り（急降下 ${g.slams}・縁の高さを通った ${g.edge}）落とされた ${g.dropped}・手前 ${near.toFixed(2)}m 以内で乗れない ${g.short}・面の中の tick ${g.inside}（地面の下 ${(g.worst ?? 0).toFixed(3)}m・体の重なり ${g.wall.toFixed(3)}m）${((Date.now() - t0) / 1000).toFixed(0)}s${g.bad.map((b) => `\n    ${b}`).join('')}`);
  }
}
if (want('body')) {
  const moves = ({ act }) => {
    const { P, E, S, A, key, at, un, run, put, park, ai, walk, halt, m } = window.__m; ai(false); let cases = 0; let crossed = 0; let off = 0;
    for (const c of S.cliffs) for (const u of [-3.2, -1.5, 0, 1.5, 3.2]) for (let k = 0; k < 12; k++) for (const side of [1, -1]) {
      const a = (k * Math.PI) / 6 + 0.1; const [dx, dz] = [Math.cos(a), -Math.sin(a)];
      halt(); park(act === 'foe' ? 3 : 1); run(2); const start = at(c, u, 1.2 * side); put(P.position, ...start); P.facing = a; cases++;
      if (act === 'foe') { put(P.position, -10, 12); E.slice(0, 3).forEach((e, i) => { put(e.root.position, start[0] + dx * i * 0.2, start[1] + dz * i * 0.2); }); }
      if (act === 'charge') put(E[0].root.position, start[0] + dx * 0.9, start[1] + dz * 0.9);
      window.__stage.settleEnemies(); run(2);
      const before = un(c, act === 'foe' ? E[0].root.position : P.position)[1];
      if (act === 'walk') { walk(dx, dz); run(50); }
      if (act === 'evade') { walk(dx, dz); for (let i = 0; i < 4; i++) { key('Space', true, true); run(2); key('Space', false, true); run(16); } }
      if (act === 'charge') { P.facing = a; key('KeyK', true); run(35); key('KeyK', false); run(40); }
      if (act === 'hurt') { for (let i = 0; i < 3; i++) { P.position.y += 0; window.__hurt.hit({ x: P.position.x - dx, y: 0, z: P.position.z - dz }, 1e6 + cases * 1000 + i * 300); run(25); } }
      if (act === 'foe') { E.slice(0, 3).forEach((e, i) => window.__reaction.push(e.id, dx, dz, 14 + i * 4, 6)); run(60); }
      if (act === 'jump') { walk(dx, dz); for (const h of [2, 8, 20]) { key('KeyF', true); run(h); key('KeyF', false); run(45 - h); } }
      const q = act === 'foe' ? E[0].root.position : P.position; const [uu, n] = un(c, q); const inside = Math.abs(uu) < 2.5;
      if (inside && before > 0 && n <= 0) crossed++; if (inside && before < 0 && n > 0) off++;
      halt();
    }
    return `${cases} 通り ${m.ticks} tick: 地面より下 最大 ${m.sunk.toFixed(4)}m・面への食い込み 最大 ${m.wall.toFixed(3)}m（段 0.3m 以下の端 ${m.low.toFixed(3)}m）・下から上へ抜けた ${crossed}・上から落ちた ${off}`;
  };
  for (const [name, act, q] of [['移動', 'walk', ''], ['回避', 'evade', ''], ['突撃 槍', 'charge', 'weapon=spear'], ['突撃 大剣', 'charge', 'weapon=greatsword'], ['被弾の押し', 'hurt', ''], ['敵のノックバック', 'foe', ''], ['ジャンプ', 'jump', '']]) console.log(`当たり ${name}: ${await on(q, moves, { act })}`);
}
if (want('foe')) {
  const chase = () => {
    const { P, E, S, A, at, un, run, put, ai, m } = window.__m; const out = []; ai(false);
    S.cliffs.forEach((c, ci) => { for (const side of [-1, 1]) for (const [u, n] of [[0, 0.5], [0, 1], [0, 2], [1.5, 1.2], [-2.5, 1]]) {
      ai(false); const spot = at(c, u, n * side); put(P.position, ...spot); ai(true);
      E.forEach((e, i) => put(e.root.position, ...at(c, (i - 2.5) * 0.9, -side * (1 + (i % 3))))); S.settleEnemies();
      const log = E.map((e) => ({ x: e.root.position.x, z: e.root.position.z, still: 0, worst: 0, a0: A.attacksOf(e.id) })); const h0 = A.playerHits;
      run(600, () => { P.position.x = spot[0]; P.position.z = spot[1]; E.forEach((e, i) => { const l = log[i]; const p = e.root.position; if (A.stateOf(e.id) !== 'approach' || Math.hypot(p.x - l.x, p.z - l.z) > 0.1) { l.x = p.x; l.z = p.z; l.still = 0; } else l.worst = Math.max(l.worst, ++l.still); }); });
      out.push({ cliff: ci, P: side < 0 ? '上' : '下', u, n, stuck: Math.max(...log.map((l) => l.worst)), attacks: E.map((e, i) => A.attacksOf(e.id) - log[i].a0).join('/'), hits: A.playerHits - h0, far: +Math.max(...E.map((e) => Math.hypot(e.root.position.x - P.position.x, e.root.position.z - P.position.z))).toFixed(1) });
    } });
    return [out, m];
  };
  const [rows, m] = await on('swDefense=0', chase);
  for (const r of rows) console.log(`敵 崖${r.cliff} プレイヤー${r.P}(u ${r.u}, ${r.n}m): 動かない接近の最長 ${r.stuck} tick・攻撃 ${r.attacks}・命中 ${r.hits}・一番遠い敵 ${r.far}m`);
  console.log(`敵 全体: 地面より下 ${m.sunk.toFixed(4)}m・食い込み ${m.wall.toFixed(3)}m`);
}
if (want('prop')) console.log(`物: ${JSON.stringify(await on('weapon=sword', () => {
  const { P, E, S, at, un, run, put, park, ai } = window.__m; ai(false); park(); const R = window.__propRoll; const out = [];
  for (const c of S.cliffs) for (const side of [1, -1]) { let gap = 9; let jump = 0; put(P.position, 0, 12); let ends = [];
    R.barrels.forEach((b, i) => { if (b.broken) return; [b.x, b.z] = at(c, (i - 2.5) * 0.9, side * 1.5); b.px = b.x; b.pz = b.z; b.vx = -side * c.nx * 6; b.vz = -side * c.nz * 6; b.moving = true; });
    const ys = R.barrels.map((b) => b.obj.position.y); run(1); R.barrels.forEach((b, i) => { ys[i] = b.obj.position.y; });
    run(150, () => R.barrels.forEach((b, i) => { const [u, n] = un(c, b); if (side > 0 && Math.abs(u) < 2.6) gap = Math.min(gap, n - 0.3); jump = Math.max(jump, Math.abs(b.obj.position.y - ys[i])); ys[i] = b.obj.position.y; }));
    ends = R.barrels.map((b) => +un(c, b)[1].toFixed(1)); out.push({ from: side > 0 ? '下' : '上', gap: side > 0 ? +gap.toFixed(3) : undefined, mostY: +jump.toFixed(3), ends: ends.join() }); }
  return out; }))}`);
if (want('place')) console.log(`置いた物と崖の面の一番近い距離: ${JSON.stringify(await on('', () => { const { S, E, P } = window.__m; const d = (x, z) => Math.min(...S.cliffs.map((c) => { const [u, n] = window.__m.un(c, { x, z }); return Math.hypot(Math.max(0, Math.abs(u) - c.half - c.taper), n); }));
  const near = (l) => +Math.min(...l.map(([x, z]) => d(x, z))).toFixed(2); const R = window.__propRoll; const W = window.__propSway; const root = (() => { let o = P.root; while (o.parent) o = o.parent; return o; })(); let slope = 0; for (let x = -14; x <= 14; x += 0.25) for (let z = -14; z <= 14; z += 0.25) { const e = 0.05; if (S.cliffs.some((c) => Math.abs(window.__m.un(c, { x, z })[1]) < 0.1)) continue; slope = Math.max(slope, Math.hypot(S.height(x + e, z) - S.height(x - e, z), S.height(x, z + e) - S.height(x, z - e)) / (2 * e)); }
  return { player: near([[P.position.x, P.position.z]]), enemies: near(E.map((e) => [e.root.position.x, e.root.position.z])), barrels: near(R.barrels.map((b) => [b.x, b.z])), grass: W?.tufts ? near(W.tufts.map((t) => [t.x, t.z])) : null, slopeDeg: +((Math.atan(slope) * 180) / Math.PI).toFixed(1), objects: root.children.length }; }))}`);
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.slice(0, 5).join(' / ').slice(0, 900)}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
