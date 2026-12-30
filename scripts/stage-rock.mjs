// 岩（PBI-75c2a）を測る: npm run build && node scripts/stage-rock.mjs [dist/index.html] [--only=body,carry,write,land,foe,prop,toggle,place]（PBI-75d1a: --stage=desert で砂漠を測る）
// PBI-75e2a1: 木のあるステージ（--stage=forest）では、岩と一緒に木の幹も測る
//   当たり: 移動・回避・突撃（槍・大剣）・ノックバック（プレイヤー・敵 6 体）× 岩 × 岩のまわりの 12 の角度 × 向き 5 つ
//   運び（PBI-75c2f）: 敵を運ぶ突撃（大剣）10,080 通り = 岩 × 岩のまわりの敵の角度 12 × 向き 14 × 進路からの横ずれ × 体格。1 tick に動いた距離に関わらず、前後の tick の位置を結ぶ線が岩に入った深さを見る
//   位置を書く他の経路（PBI-75c2f）: 全武器の連打・溜め・突撃と、敵の押し（弾き・パリィの最大の速さ）を、岩のまわりの敵 6 体に当てる。1 tick の最大の移動も出す
//   着地: 通常 / 急降下 × 押す長さ × 岩からの距離 × 向き（岩の上に来る踏み切りを含む）。最後に岩の外の地面に立ち、歩いて離れられるか（練習用の段差は消す: 岩から 1.5m の所にあり、乗ったり側面で止まったりする）
//   敵: 岩を挟んで立つプレイヤーへ 6 体が 600 tick。60 tick で 0.1m も進まない接近の一番長い連続と、近づけたか
// 毎 tick、全員の「岩の半径 + 体の半径 − 中心の距離」（食い込み m）と、前の tick からの線が岩を通り抜けていないかを、岩の定義だけから見る（ゲームの当たりの式は使わない）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const STAGE = process.argv.filter((a) => a.startsWith('--stage=')).map((a) => `&stage=${a.slice(8)}`).join(''); // PBI-75d1a: ステージの種類（--stage=desert。省略 = 草原）
const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7).split(',');
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const setup = () => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const step = window.__battle.deps.step; const H = S.height;
  const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
  const bodies = () => [[P.position, 0.4], ...E.map((e) => [e.root.position, e.size === 'large' ? 0.6 : e.size === 'small' ? 0.3 : 0.4])];
  const m = { ticks: 0, deep: -9, inTicks: 0, cut: 0, sunk: 0, touch: 0, above: -9, chord: -9, step: 0, cutFrom: 99 }; let last = null;
  const look = () => {
    m.ticks++; const now = bodies().map(([p, r]) => [p.x, p.z, r, p.y]);
    now.forEach(([x, z, r, y], i) => { m.sunk = Math.max(m.sunk, H(x, z) - y);
      for (const k of (S.solids ?? S.rocks)) {
        const deep = k.radius + r - Math.hypot(x - k.x, z - k.z); m.deep = Math.max(m.deep, deep); if (deep > 1e-6) m.inTicks++; if (deep > -0.01) { m.touch++; if (i === 0) m.above = Math.max(m.above, y - H(k.x, k.z) - k.height); }
        const a = last?.[i]; if (!a) continue; const [dx, dz] = [x - a[0], z - a[1]]; const l = dx * dx + dz * dz; if (l === 0) continue; m.step = Math.max(m.step, Math.sqrt(l));
        const t = Math.min(1, Math.max(0, ((k.x - a[0]) * dx + (k.z - a[1]) * dz) / l)); const chord = k.radius + r - Math.hypot(a[0] + dx * t - k.x, a[1] + dz * t - k.z); m.chord = Math.max(m.chord, chord); if (chord > 0.05) { m.cut++; m.cutFrom = Math.min(m.cutFrom, Math.sqrt(l)); }
      } }); last = now;
  };
  const run = (n, each) => { for (let i = 0; i < n; i++) { step(); look(); each?.(i); } };
  const put = (p, x, z) => { p.x = x; p.z = z; p.y = H(x, z); last = null; };
  const park = (skip = 0) => E.forEach((e, i) => { if (i >= skip) put(e.root.position, -14 + i * 1.3, -13); });
  const ai = (on) => { if (A.enabled !== on) A.toggle(); };
  const halt = () => { for (const k of ['KeyD', 'KeyA', 'KeyS', 'KeyW']) key(k, false); };
  const walk = (dx, dz) => { halt(); if (dx > 0.38) key('KeyD', true); if (dx < -0.38) key('KeyA', true); if (dz > 0.38) key('KeyS', true); if (dz < -0.38) key('KeyW', true); };
  window.__m = { P, E, S, J, A, H, key, run, put, park, ai, walk, halt, m };
};
const on = async (q, fn, arg) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (x) => { if (x.type() === 'error') errors.push(x.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1${STAGE}&enemyBattle=0&${q}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf); await page.evaluate(setup); if (STAGE && await page.evaluate(() => window.__stage.kind()) !== STAGE.slice(7)) throw new Error(`${STAGE} が開かない`);
  const r = await page.evaluate(fn, arg); await page.close(); return r;
};
const want = (name) => !only || only.includes(name);
const check = (name, m) => { if (m.inTicks || m.cut || m.sunk > 1e-6 || !m.touch) errors.push(`${name}: 岩の中 ${m.inTicks}・通り抜け ${m.cut}・地面の下 ${m.sunk}・触れた ${m.touch}`); return `${m.ticks} tick: 岩の中 ${m.inTicks}（最大 ${m.deep.toFixed(6)}m）・通り抜け ${m.cut}${m.cut ? `（1 tick に ${m.cutFrom.toFixed(2)}m 以上動いた時）` : ''}・線の深さ 最大 ${m.chord.toFixed(4)}m・1 tick の移動 最大 ${m.step.toFixed(2)}m・触れた ${m.touch}・地面の下 ${m.sunk.toFixed(4)}m`; };

if (want('body')) {
  const moves = ({ act }) => {
    const { P, E, S, key, run, put, park, ai, walk, halt, m } = window.__m; ai(false); let cases = 0;
    for (const c of (S.solids ?? S.rocks)) for (let k = 0; k < 12; k++) for (const turn of [-0.7, -0.35, 0, 0.35, 0.7]) {
      const a = (k * Math.PI) / 6 + 0.1; const g = c.radius + 0.4 + (act === 'charge' ? [0.05, 1, 2.3][k % 3] : 0.4); const start = [c.x + Math.cos(a) * g, c.z + Math.sin(a) * g]; const [dx, dz] = [-Math.cos(a + turn), -Math.sin(a + turn)];
      halt(); park(act === 'foe' ? 6 : 1); put(P.position, ...start); P.facing = Math.atan2(-dz, dx); cases++;
      if (act === 'foe') { put(P.position, 0, 1); E.forEach((e, i) => put(e.root.position, start[0] + Math.cos(a) * 0.5 + (i % 3 - 1) * 0.7 * -Math.sin(a), start[1] + Math.sin(a) * 0.5 + (i % 3 - 1) * 0.7 * Math.cos(a))); }
      if (act === 'charge') put(E[0].root.position, start[0] - dx * 0.3 + Math.cos(a) * 0.1, start[1] - dz * 0.3);
      S.settleEnemies(); run(2);
      if (act === 'walk') { walk(dx, dz); run(50); }
      if (act === 'evade') { walk(dx, dz); for (let i = 0; i < 4; i++) { key('Space', true, true); run(2); key('Space', false, true); run(16); } }
      if (act === 'charge') { key('KeyK', true); run(35); key('KeyK', false); run(40); }
      if (act === 'hurt') for (let i = 0; i < 3; i++) { window.__hurt.hit({ x: P.position.x - dx, y: 0, z: P.position.z - dz }, 1e6 + cases * 1000 + i * 300); run(25); }
      if (act === 'foe') { E.forEach((e, i) => window.__reaction.push(e.id, dx, dz, 14 + i * 4, 6)); run(60); }
    }
    halt(); return { cases, m };
  };
  for (const [name, act, q] of [['移動', 'walk', ''], ['回避', 'evade', ''], ['突撃 槍', 'charge', 'weapon=spear'], ['突撃 大剣', 'charge', 'weapon=greatsword'], ['被弾の押し', 'hurt', ''], ['敵のノックバック', 'foe', '']]) { const r = await on(q, moves, { act }); console.log(`当たり ${name}: ${r.cases} 通り ${check(name, r.m)}`); }
}
if (want('carry')) {
  // PBI-75c3: 運んだ敵（岩 + 崖の面の低い側）は、岩・崖で止まった突撃でも必ず切り上げが当たる。止まった次の tick に着地点の輪がない
  const r = await on('weapon=greatsword', () => {
    const { P, E, S, H, key, run, put, park, ai, halt, m } = window.__m; const G = window.__greatswordCharge; ai(false); halt(); const pick = ['small', 'medium', 'large'].map((s) => E.find((e) => e.size === s) ?? E[0]); let cases = 0; const got = { rock: { cases: 0, caught: 0, hit: 0, stopped: 0, stopHit: 0, ring: 0, miss: [] }, cliff: { cases: 0, caught: 0, hit: 0, stopped: 0, stopHit: 0, ring: 0, miss: [] } };
    const go = (o, e, at, dx, dz, lat, back) => {
      park(); put(e.root.position, ...at); put(P.position, at[0] - dx * back - dz * lat, at[1] - dz * back + dx * lat); S.settleEnemies(); window.__jump.snap(); run(1); P.facing = Math.atan2(-dz, dx); const n = G.launches; const c0 = G.charges; let caught = false; let off = 0; let stop = false;
      const each = () => { caught ||= G.carries(e); if (G.charges === c0) return; if (G.charging) { off = 0; return; } if (off++ === 0) stop = G.traveled < G.planned - 1e-6; else if (G.marker.visible) o.ring++; };
      key('KeyK', true); run(24, each); for (let i = 0; i < 120 && G.charging; i++) run(1, each); key('KeyK', false); run(12, each);
      cases++; o.cases++; if (!caught) return; const hit = G.launches === n + 1 && G.carriedDist.has(e.id); o.caught++; if (hit) o.hit++; if (stop) { o.stopped++; if (hit) o.stopHit++; } if (!hit && o.miss.length < 3) o.miss.push([e.id, ...at, dx, dz, lat, back]);
    };
    for (const c of (S.solids ?? S.rocks)) for (let k = 0; k < 12; k++) for (let h = 0; h < 14; h++) for (const lat of [-1.3, -0.7, 0.7, 1.3]) for (const e of pick) {
      const a = (k * Math.PI) / 6 + 0.1; const b = (h * Math.PI) / 7 + 0.05; const g = c.radius + 0.65 + (cases % 3) * 0.3;
      go(got.rock, e, [c.x + Math.cos(a) * g, c.z + Math.sin(a) * g], Math.cos(b), Math.sin(b), lat, [0.1, 0.8, 2][cases % 5 % 3]);
    }
    for (const c of S.cliffs) for (const u of [-0.8, -0.4, 0, 0.4, 0.8]) for (const n of [0.7, 1.4, 2.5]) for (const turn of [-1.2, -0.8, -0.4, 0, 0.4, 0.8, 1.2]) for (const lat of [-0.7, 0, 0.7]) for (const e of pick) {
      const b = Math.atan2(-c.nz, -c.nx) + turn; const w = u * c.half; go(got.cliff, e, [c.x - w * c.nz + n * c.nx, c.z + w * c.nx + n * c.nz], Math.cos(b), Math.sin(b), lat, [0.1, 0.8, 2][cases % 5 % 3]);
    }
    return { cases, got, m };
  });
  if (r.cases < 10080 || Object.values(r.got).some((o) => o.hit !== o.caught || !o.stopped || o.ring)) errors.push(`運び ${JSON.stringify(r)}`);
  console.log(`運び 大剣: ${r.cases} 通り（${Object.entries(r.got).map(([k, o]) => `${k === 'rock' ? '岩' : '崖'} ${o.cases}: 運んだ ${o.caught}・切り上げが当たった ${o.hit}・止まった ${o.stopped}（うち当たった ${o.stopHit}）・止まった後の輪 ${o.ring}t`).join('、')}）${check('運び', r.m)}`);
}
if (want('write')) for (const w of ['sword', 'greatsword', 'hammer', 'spear', 'twin', 'whip', 'magic', 'bow', 'laser']) {
  const r = await on(`weapon=${w}`, () => {
    const { P, E, S, key, run, put, ai, halt, m } = window.__m; ai(false); let cases = 0;
    for (const c of (S.solids ?? S.rocks)) for (let k = 0; k < 8; k++) for (const act of ['tap', 'hold', 'charge', 'push']) for (const side of [0, 0.8]) {
      const a = (k * Math.PI) / 4 + 0.1; const g = c.radius + 0.45; const near = (b, d) => [c.x + Math.cos(b) * (g + d), c.z + Math.sin(b) * (g + d)]; halt();
      put(P.position, ...near(a, 0.6)); E.forEach((e, i) => put(e.root.position, ...near(a + side + 0.5 + i * 0.95, 0.2 + (i % 3) * 0.4))); S.settleEnemies(); window.__jump.snap(); run(1); P.facing = Math.atan2(Math.sin(a + side), -Math.cos(a + side)); cases++;
      if (act === 'tap') for (let i = 0; i < 6; i++) { key('KeyJ', true); run(3); key('KeyJ', false); run(12); }
      if (act === 'hold') { key('KeyJ', true); run(80); key('KeyJ', false); run(50); }
      if (act === 'charge') { key('KeyK', true); run(50); key('KeyK', false); run(30); }
      if (act === 'push') { E.forEach((e, i) => window.__reaction.push(e.id, c.x - e.root.position.x, c.z - e.root.position.z + (i % 3 - 1) * 0.5, 34, 6)); run(30); }
      run(30);
    }
    return { cases, m };
  });
  console.log(`書く経路 ${w}: ${r.cases} 通り ${check(`書く経路 ${w}`, r.m)}`);
}
if (want('land')) for (const [name, slams] of [['通常', [99]], ['急降下', [0, 4, 10]]]) {
  const r = await on('weapon=sword', ({ slams }) => {
    const { P, S, J, H, key, run, put, park, ai, walk, halt, m } = window.__m; ai(false); park(); Object.defineProperty(J.step, 'on', { value: false }); /* 練習用の段差を外す */ let cases = 0; let bad = 0; let held = 0; let slammed = 0;
    for (const c of (S.solids ?? S.rocks)) for (let k = 0; k < 8; k++) for (const far of [0.05, 0.6, 1.2]) for (const turn of [0, 0.5]) for (const hold of [2, 10, 30]) for (const slam of slams) {
      const a = (k * Math.PI) / 4; const g = c.radius + 0.4 + far; halt(); put(P.position, c.x + Math.cos(a) * g, c.z + Math.sin(a) * g); run(2); walk(-Math.cos(a + turn), -Math.sin(a + turn)); key('KeyF', true); let s = false;
      run(50, (i) => { if (i === hold) key('KeyF', false); if (i === 8 + slam) key('KeyJ', true); if (i === 10 + slam) key('KeyJ', false); s ||= J.slamming; }); key('KeyF', false); halt(); run(40); cases++; if (s) slammed++;
      if (J.airborne || Math.abs(P.position.y - H(P.position.x, P.position.z)) > 1e-6) bad++;
      const out = Math.atan2(P.position.z - c.z, P.position.x - c.x); const [x, z] = [P.position.x, P.position.z]; if (![0, 1.2, -1.2].some((q) => { put(P.position, x, z); walk(Math.cos(out + q), Math.sin(out + q)); run(15); return Math.hypot(P.position.x - x, P.position.z - z) >= 0.5; })) held++; // まっすぐ離れる先に崖の面か別の岩があれば、斜め（±69°）へ（PBI-75d2b2）
    }
    halt(); return { cases, bad, held, slammed, m };
  }, { slams });
  if (r.bad || r.held || (name === '急降下' && !r.slammed)) errors.push(`着地 ${name} ${JSON.stringify(r)}`);
  console.log(`着地 ${name}: ${r.cases} 通り（急降下 ${r.slammed}）${check(name, r.m)}・地面に立てない ${r.bad}・離れられない ${r.held}・触れた足が岩の上端を越えた高さ ${r.m.above.toFixed(2)}m（負 = 届かない）`);
}
if (want('foe')) {
  const [rows, m] = await on('swDefense=0', () => {
    const { P, E, S, A, H, run, put, ai, m } = window.__m; const out = [];
    const trial = (name, spot, from, move) => {
      ai(false); put(P.position, ...spot(0)); E.forEach((e, i) => put(e.root.position, ...from(i))); S.settleEnemies(); run(1); ai(true);
      const log = E.map((e) => ({ x: e.root.position.x, z: e.root.position.z, still: 0, worst: 0, near: 99, n0: A.attacksOf(e.id) })); const h0 = A.playerHits;
      run(600, (t) => { const [x, z] = spot(move ? t : 0); P.position.x = x; P.position.z = z; P.position.y = H(x, z); E.forEach((e, i) => { const l = log[i]; const p = e.root.position; l.near = Math.min(l.near, Math.hypot(p.x - x, p.z - z)); if (A.stateOf(e.id) !== 'approach' || Math.hypot(p.x - l.x, p.z - l.z) > 0.1) { l.x = p.x; l.z = p.z; l.still = 0; } else l.worst = Math.max(l.worst, ++l.still); }); });
      out.push({ name, stuck: Math.max(...log.map((l) => l.worst)), near: Math.max(...log.map((l) => l.near)), idle: E.filter((e, i) => A.attacksOf(e.id) === log[i].n0).length, hits: A.playerHits - h0 });
    };
    (S.solids ?? S.rocks).forEach((c, ci) => { for (let k = 0; k < 8; k++) for (const d of [0.4, 1.2]) { const a = (k * Math.PI) / 4; const g = c.radius + d;
      trial(`岩${ci} ${k * 45}° ${d}m`, () => [c.x + Math.cos(a) * g, c.z + Math.sin(a) * g], (i) => { const far = c.radius + 0.7 + (i % 2) * 1.3; const b = a + Math.PI + ((i >> 1) - 1) * 0.8; return [c.x + Math.cos(b) * far, c.z + Math.sin(b) * far]; }); }
      trial(`岩${ci} 岩を回って逃げる`, (t) => [c.x + Math.cos(t * 0.02) * (c.radius + 0.6), c.z + Math.sin(t * 0.02) * (c.radius + 0.6)], (i) => [c.x - (c.radius + 0.8 + (i % 2) * 1.3), c.z + ((i >> 1) - 1) * 1.3], true); });
    // 岩どうしの間（岩 1 と 2、ほかに面どうしが 3m 未満の組 = 門。PBI-75d2b2）を通す・崖と岩の両方を回る
    for (const [i1, p] of (S.solids ?? S.rocks).entries()) for (const [i2, q] of (S.solids ?? S.rocks).entries()) { if (i2 <= i1 || !((i1 === 1 && i2 === 2) || Math.hypot(p.x - q.x, p.z - q.z) - p.radius - q.radius < 3)) continue; const [mx, mz] = [(p.x + q.x) / 2, (p.z + q.z) / 2]; const l = Math.hypot(q.x - p.x, q.z - p.z); const [ux, uz] = [-(q.z - p.z) / l, (q.x - p.x) / l];
    for (const s of [1, -1]) for (const d of [0, 1.5, 3]) trial(`岩${i1}と${i2}の間 ${s * d}m`, () => [mx + ux * s * d, mz + uz * s * d], (i) => [mx - ux * s * (2 + (i % 2) * 1.3) + (((i >> 1) - 1) * (q.x - p.x)) / l * 1.3, mz - uz * s * (2 + (i % 2) * 1.3) + (((i >> 1) - 1) * (q.z - p.z)) / l * 1.3]); }
    trial('崖0の上から岩0の向こう', () => [0.3, 6.4], (i) => [6 + (i % 2), (i >> 1) * 1.2]); trial('岩0の向こうから崖0の上', () => [5.8, 1], (i) => [-0.1 - (i % 2) * 1.2, 5.4 + (i >> 1) * 1.2]); trial('崖1の上から岩1の向こう', () => [-3.8, 7.8], (i) => [-10 + (i >> 1) * 1.3, -2 - (i % 2) * 1.3]); trial('岩3の陰から崖1の上', () => [-8, -2], (i) => [-2.4 - (i % 2) * 0.6, -7 + (i >> 1) * 1.2]);
    return [out, m];
  });
  const worst = rows.toSorted((a, b) => b.stuck - a.stuck)[0]; const far = rows.toSorted((a, b) => b.near - a.near)[0];
  for (const r of rows) if (r.stuck >= 60 || !r.hits) errors.push(`敵 ${JSON.stringify(r)}`);
  console.log(`敵 ${rows.length} 通り × 6 体: 動かない接近の最長 ${worst.stuck} tick（${worst.name}）・一番近づけなかった敵 ${far.near.toFixed(2)}m（${far.name}）・1 回も攻撃しない敵 ${rows.reduce((s, r) => s + r.idle, 0)} 体・当たらない通り ${rows.filter((r) => !r.hits).length}。${check('敵', m)}`);
}
if (want('prop')) {
  const r = await on('weapon=sword', () => { const { S, P, run, put, park, ai } = window.__m; ai(false); park(); const R = window.__propRoll; put(P.position, 0, 0); let deep = -9; let back = 0;
    for (const c of (S.solids ?? S.rocks)) for (const v of [2, 6, 12]) { R.barrels.forEach((b, i) => { if (b.broken) return; const a = i * 1.05 + 0.2; b.x = c.x + Math.cos(a) * (c.radius + 1.2); b.z = c.z + Math.sin(a) * (c.radius + 1.2); b.px = b.x; b.pz = b.z; b.vx = -Math.cos(a) * v; b.vz = -Math.sin(a) * v; b.moving = true; });
      run(150, () => R.barrels.forEach((b) => { if (b.broken) return; const d = c.radius + 0.3 - Math.hypot(b.x - c.x, b.z - c.z); deep = Math.max(deep, d); })); back += R.barrels.filter((b) => !b.broken && !b.moving).length; }
    return { deep, stopped: back }; });
  if (r.deep > 0.001) errors.push(`物が岩の中 ${r.deep}`); console.log(`物: 岩への食い込み 最大 ${r.deep.toFixed(4)}m・止まった数 ${r.stopped}`);
}
if (want('toggle')) {
  const r = await on('', () => { const { P, E, S, J, H, key, run, put, park, ai, walk, halt, m } = window.__m; ai(false); const L = window.__layers; const R = window.__propRoll; let at0 = -9; let prop = -9; let cases = 0;
    for (const c of (S.solids ?? S.rocks)) for (const off of [[0, 0], [0.3, 0], [0, -0.5], [-0.6, 0.6]]) for (const air of [false, true]) { L.set('swStage', false); halt(); park(6); put(P.position, c.x + off[0], c.z + off[1]); E.forEach((e, i) => put(e.root.position, c.x + Math.cos(i) * 0.1 * i, c.z + Math.sin(i) * 0.1 * i)); R.barrels[0].x = c.x; R.barrels[0].z = c.z + 0.1;
      window.__battle.deps.step(); if (air) { key('KeyF', true); for (let i = 0; i < 8; i++) window.__battle.deps.step(); key('KeyF', false); }
      L.set('swStage', true); for (const [p, q] of [[P.position, 0.4], ...E.map((e) => [e.root.position, e.size === 'large' ? 0.6 : e.size === 'small' ? 0.3 : 0.4])]) at0 = Math.max(at0, c.radius + q - Math.hypot(p.x - c.x, p.z - c.z)); prop = Math.max(prop, c.radius + 0.3 - Math.hypot(R.barrels[0].x - c.x, R.barrels[0].z - c.z)); run(60); cases++; }
    return { at0, prop, cases, m }; });
  if (r.at0 > 1e-6 || r.prop > 1e-6) errors.push(`途中 ON ${JSON.stringify(r)}`); console.log(`途中 ON: ${r.cases} 通り 直後の食い込み 体 ${r.at0.toFixed(6)}m・樽 ${r.prop.toFixed(6)}m。${check('途中 ON', r.m)}`);
}
if (want('place')) {
  const r = await on('', () => { const { S, E, P } = window.__m; const gap = (x, z) => Math.min(...(S.solids ?? S.rocks).map((c) => Math.hypot(x - c.x, z - c.z) - c.radius)); const near = (l) => +Math.min(...l.map(([x, z]) => gap(x, z))).toFixed(2); const R = window.__propRoll; const W = window.__propSway; const N = window.__propHang;
    let rocks = 9; (S.solids ?? S.rocks).forEach((a, i) => (S.solids ?? S.rocks).forEach((b, j) => { if (j > i) rocks = Math.min(rocks, Math.hypot(a.x - b.x, a.z - b.z) - a.radius - b.radius); }));
    const face = []; for (const c of S.cliffs) for (let u = -c.half - c.taper; u <= c.half + c.taper; u += 0.1) face.push([c.x - u * c.nz, c.z + u * c.nx]); const step = []; for (let x = -1.6; x <= 1.6; x += 0.1) for (let z = -7.4; z <= -4.6; z += 0.1) step.push([x, z]);
    const list = (o) => (o ?? []).map((t) => [t.x ?? t.obj?.position.x ?? t.root?.position.x, t.z ?? t.obj?.position.z ?? t.root?.position.z]).filter((t) => t[0] !== undefined);
    return { player: near([[P.position.x, P.position.z]]), enemies: near(E.map((e) => [e.root.position.x, e.root.position.z])), barrels: near(R.barrels.map((b) => [b.x, b.z])), grass: near(list(W?.tufts)), hang: near(list(N?.items ?? N?.lanterns ?? N?.hangs)), cliff: near(face), step: near(step), rocks: +rocks.toFixed(2) }; });
  for (const [k, v] of Object.entries(r)) if (v < 1) errors.push(`置き場所 ${k} ${v}`); console.log(`岩の面からの一番近い距離 (m): ${JSON.stringify(r)}`);
}
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.slice(0, 6).join(' / ').slice(0, 1200)}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
