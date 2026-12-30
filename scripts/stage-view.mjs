// 俯瞰で自キャラ（足元〜頭の円柱）が画面の内側に収まるかを、原因の切り分けつきで測る（PBI-75b5）: node scripts/stage-view.mjs [dist/index.html] [--shots=<前置き>]（PBI-75d1a: --stage=desert で砂漠を測る）
// PBI-75b6: --rush を付けると、突撃（槍）と回避 5 連続の表だけを出す（11 点 × 4 方向。--diag で斜めも）
// PBI-75d1f: --rush --random=400 --seed=1 で、始点（±14m）と向きを seed 固定の乱数で散らした突撃だけを測る（Q-QA83a の再現点 2 つを先頭に足す。--stage=grass / desert / snow / rocky / river / marsh / forest の全部で回す。敵は遠くへ外す）。--trace=<file> で突撃中の体の位置を書き出す
// PBI-75c3: --rush --wall=400 --seed=1 で、岩と崖の面へ向かう突撃（始点と向きは乱数。草原の (-4, -2.7) から岩への 1 件を先頭に足す）。どちらの表も、岩・崖で止まった件とそれ以外に分けて「注視点が先へ行って戻る量」を出す
//   戻る量 = 突撃の向きに一番進んだ所から終わりの位置までと、始めから一番離れた時の終わりの位置からの距離の、大きい方 (m)。--weapon=greatsword で大剣、--pointer で右クリック（着く点が画面の外なら画面の中へ縮める）
// PBI-75c4: --touch で地面の長押し（スマホ。右半分の攻撃域より上に着く点が映る件だけ。映らなければ縮め、それでも無ければ数えない）。--step=200 で練習用の段差へ向かう突撃（(-0.37, -5.54) 104° の再現 1 件を先頭に足す）
// PBI-75c5: --rush に --q=swJump=0 で URL の指定を足す（ジャンプの層 OFF）
// PBI-75e1a1: --rush --random に --foe を足すと、敵 1 体（6 体を順に）を進路の 1.2〜4.4m 先に置く（敵を巻き込む突撃）
// 余白 = 円柱（半径 PLAYER.radius・高さ = 体の全高）の画面上の外枠と、画面の 4 辺との最小の距離 (px。負 = 切れる)
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { JUMP_STEP, PLAYER, SPEAR_CHARGE } from '../src/tuning.ts';

const STAGE = process.argv.filter((a) => a.startsWith('--stage=')).map((a) => `&stage=${a.slice(8)}`).join(''); // PBI-75d1a: ステージの種類（--stage=desert。省略 = 草原）
const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const arg = (k, or) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? or;
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const setup = ({ radius: R, length: L }) => {
  const P = window.__player; const E = window.__enemies; const C = window.__camera; const H = window.__stage.height; const V = window.__cameraView;
  const step = (n, each) => new Promise((res) => { const g = () => { each?.(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
  if (window.__ai.enabled) window.__ai.toggle();
  E.forEach((e, i) => { e.root.position.set(-20 + i * 2, 0, -20); e.root.position.y = H(e.root.position.x, -20); });
  const v = P.position.clone();
  /** 余白 [左, 右, 上, 下] (px)。lift = 高さを変えた時 */
  const margin = (y = P.position.y) => {
    C.updateMatrixWorld(); const m = [1e9, 1e9, 1e9, 1e9]; const { clientWidth: w, clientHeight: h } = document.querySelector('canvas');
    for (let i = 0; i < 16; i++) for (const up of [0, 2 * R + L]) {
      v.set(P.position.x + Math.cos(i * Math.PI / 8) * R, y + up, P.position.z + Math.sin(i * Math.PI / 8) * R).project(C);
      const x = (v.x + 1) / 2 * w; const q = (1 - v.y) / 2 * h; m[0] = Math.min(m[0], x); m[1] = Math.min(m[1], w - x); m[2] = Math.min(m[2], q); m[3] = Math.min(m[3], h - q);
    }
    return m;
  };
  window.__sv = { P, H, V, step, margin };
};
const POINTS = [[0, 0], [3, 0], [4, 0], [5, 0], [5, 2], [6, 2], [6, -1], [8, 5], [10, 0], [-4, 0], [-5, 3], [-7, -2], [-10, 0], [3, 6], [0, 5], [0, 8], [0, -6], [0, -9], [15, 15], [-15, -15], [22, 0]];
const f = (x, n = 2) => x.toFixed(n).padStart(7);
const SIZES = [{ width: 390, height: 844 }, { width: 960, height: 540 }];
if (process.argv.includes('--rush')) {
  const from = [[0, 0], [3, 0], [-3, 2], [6, 2], [8, 5], [10, 0], [-7, -2], [-10, 0], [0, 6], [0, -7], [15, 15], [-15, -15]];
  const dirs = [['右', 0, ['KeyD']], ['奥', 90, ['KeyW']], ['左', 180, ['KeyA']], ['手前', 270, ['KeyS']]];
  if (process.argv.includes('--diag')) dirs.push(['右奥', 45, ['KeyD', 'KeyW']], ['左奥', 135, ['KeyA', 'KeyW']], ['左手前', 225, ['KeyA', 'KeyS']], ['右手前', 315, ['KeyD', 'KeyS']]);
  const wall = Number(arg('wall', 0)); const near = Number(arg('step', 0)); const random = Number(arg('random', 0)) || wall || near; let seed = Number(arg('seed', 1)) >>> 0;
  const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const cases = random ? [['突撃', '乱数', 113, [], -9.4, -5.8], ['突撃', '乱数', 196, [], -9.1, -9.1]] : ['突撃', '回避'].flatMap((act) => dirs.flatMap(([name, deg, codes]) => from.map(([x, z]) => [act, name, deg, codes, x, z])));
  if (near) {
    cases.length = 0; cases.push(['突撃', '再現', 104, [], -0.37, -5.54]); const J = JUMP_STEP;
    while (cases.length < near + 1) {
      const a = rnd() * 2 * Math.PI; const d = 1.6 + rnd() * 5.4; const [tx, tz] = [J.x + (rnd() - 0.5) * (J.width + 0.8), J.z + (rnd() - 0.5) * (J.depth + 0.8)]; const [x, z] = [tx + Math.cos(a) * d, tz + Math.sin(a) * d];
      if (Math.abs(x - J.x) < J.width / 2 + PLAYER.radius && Math.abs(z - J.z) < J.depth / 2 + PLAYER.radius) continue;
      cases.push(['突撃', '段差', +(Math.atan2(z - tz, tx - x) * 180 / Math.PI).toFixed(1), [], +x.toFixed(2), +z.toFixed(2)]);
    }
  }
  if (!wall && !near) for (let i = 0; i < random; i++) cases.push(['突撃', '乱数', +(rnd() * 360).toFixed(1), [], +(rnd() * 28 - 14).toFixed(2), +(rnd() * 28 - 14).toFixed(2)]);
  const traces = {};
  for (const size of SIZES) {
    const page = await browser.newPage({ viewport: size });
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1${STAGE}&weapon=${arg('weapon', 'spear')}&cameraView=overhead&${arg('q', '')}`);
    await page.waitForFunction(() => window.__stage && window.__smokeRaf); await page.evaluate(setup, PLAYER);
    if (wall && cases.length !== wall + 1) {
      const { rocks, cliffs } = await page.evaluate(() => JSON.parse(JSON.stringify({ rocks: window.__stage.solids ?? window.__stage.rocks, cliffs: window.__stage.cliffs })));
      cases.length = 0; cases.push(['突撃', '再現', 90, [], -4, -2.7]);
      while (cases.length < wall + 1) {
        const far = rnd() * 6 + 0.1; const turn = (rnd() - 0.5) * 1.8; let x; let z; let dir;
        if (cases.length % 2) { const k = rocks[Math.floor(rnd() * rocks.length)]; const a = rnd() * 2 * Math.PI; const d = k.radius + PLAYER.radius + far; x = k.x + Math.cos(a) * d; z = k.z + Math.sin(a) * d; dir = a + Math.PI + Math.asin((k.radius + PLAYER.radius) / d) * turn; }
        else { const c = cliffs[Math.floor(rnd() * cliffs.length)]; const u = (rnd() * 2 - 1) * (c.half + c.taper * 0.7); const n = PLAYER.radius + far; x = c.x - u * c.nz + n * c.nx; z = c.z + u * c.nx + n * c.nz; dir = Math.atan2(-c.nz, -c.nx) + turn; }
        if (rocks.some((k) => Math.hypot(x - k.x, z - k.z) < k.radius + PLAYER.radius + 0.05)) continue;
        cases.push(['突撃', '壁', +(-dir * 180 / Math.PI).toFixed(1), [], +x.toFixed(2), +z.toFixed(2)]);
      }
    }
    const rows = await page.evaluate(async ([cases, random, great, pointer, zone, foe]) => {
      const { P, H, V, step, margin } = window.__sv; const S = great ? window.__greatswordCharge : window.__spearCharge; const out = [];
      const key = (code, down, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, shiftKey, bubbles: true }));
      if (random) window.__enemies.forEach((e, i) => { e.root.position.x = 30 + i * 3; e.root.position.y = H(e.root.position.x, e.root.position.z); });
      let turn = 0;
      for (const [act, name, deg, codes, x, z] of cases) {
        if (foe) { const i = turn++ % 6; const a = deg * Math.PI / 180; const d = 1.2 + (turn % 5) * 0.8; window.__enemies.forEach((e, k) => { const q = e.root.position; if (k === i) { q.x = x + Math.cos(a) * d; q.z = z - Math.sin(a) * d; } else { q.x = 30 + k * 3; q.z = -20; } q.y = H(q.x, q.z); }); }
        P.position.set(x, H(x, z), z); P.facing = deg * Math.PI / 180; await step(600); // 遠くへ置き直した後、注視点が落ち着くまで（40m で約 450 tick）
        const r = { act, name, at: `${x},${z}`, deg, path: [], min: 1e9, run: 0, move: 0, diff: 0, over: 0 }; let streak = 0; let last = V.focusPoint; let v = [0, 0]; const n0 = S.charges; const track = [last]; const mark = S.marker;
        const each = () => {
          if (random) r.path.push([P.position.x, P.position.y, P.position.z]);
          const m = Math.min(...margin()); r.min = Math.min(r.min, m); streak = m < 24 ? streak + 1 : 0; r.run = Math.max(r.run, streak);
          const q = V.focusPoint; const u = [q[0] - last[0], q[2] - last[2]]; last = q; track.push(q); if (S.charges > n0 && !S.charging) { if (r.done && mark.visible) r.ring = (r.ring ?? 0) + 1; r.done = true; } r.move = Math.max(r.move, Math.hypot(...u)); r.diff = Math.max(r.diff, Math.hypot(u[0] - v[0], u[1] - v[1]));
          if (u[0] * v[0] + u[1] * v[1] < 0) r.over++; v = u;
        };
        const s = (n) => { let first = true; return step(n, () => { if (!first) each(); first = false; }); }; // step は進む前にも 1 回呼ぶので数えない
        if (act === '突撃' && pointer) { const touch = zone !== null;
          const c = document.querySelector('canvas'); const b = c.getBoundingClientRect(); const a = deg * Math.PI / 180; const v = P.position.clone(); let len = 6; let at = null;
          for (; len > 1; len -= 0.25) { const [tx, tz] = [x + Math.cos(a) * len, z - Math.sin(a) * len]; v.set(tx, H(tx, tz), tz).project(window.__camera); if (Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.96 && (!touch || (v.x >= 0.01 && (1 - v.y) / 2 < 1 - zone - 0.01))) { at = [b.left + (v.x + 1) / 2 * b.width, b.top + (1 - v.y) / 2 * b.height]; break; } }
          const send = (el, type) => el.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: touch ? 'touch' : 'mouse', isPrimary: true, button: touch ? 0 : 2, buttons: type === 'pointerup' ? 0 : touch ? 1 : 2, clientX: at[0], clientY: at[1], bubbles: true, cancelable: true }));
          if (at) { send(c, 'pointerdown'); await s(60); send(window, 'pointerup'); } else if (touch) continue;
        } else if (act === '突撃') { key('KeyK', true); await s(60); key('KeyK', false); } else {
          codes.forEach((c) => key(c, true)); for (let i = 0; i < 5; i++) { key('ShiftLeft', true, true); await s(6); key('ShiftLeft', false); key('Space', true, true); await s(3); key('Space', false, true); await s(25); } codes.forEach((c) => key(c, false));
        }
        await s(100); r.end = Math.min(...margin()); r.ok = act === '回避' || S.charges === n0 + 1; r.dist = Math.hypot(P.position.x - x, P.position.z - z);
        r.stop = r.ok && act === '突撃' && S.traveled < S.planned - 1e-6; { const end = track.at(-1); const [dx, dz] = [Math.cos(S.angle), -Math.sin(S.angle)]; const go = (q) => (q[0] - end[0]) * dx + (q[2] - end[2]) * dz; const off = (q, o) => Math.hypot(q[0] - o[0], q[2] - o[2]); const top = track.reduce((a, q) => (off(q, track[0]) > off(a, track[0]) ? q : a)); r.back = Math.max(...track.map(go), off(top, end)); }
        if (random) r.focus = track; out.push(r);
      }
      return out;
    }, [cases, random, arg('weapon') === 'greatsword', process.argv.includes('--pointer') || process.argv.includes('--touch'), process.argv.includes('--touch') ? SPEAR_CHARGE.touchAttackZoneFrac : null, process.argv.includes('--foe')]);
    if (random) traces[size.width] = rows.map((r) => ({ at: r.at, deg: r.deg, min: r.min, stop: r.stop, path: r.path, focus: r.focus }));
    console.log(`\n${size.width}x${size.height}  向き: 始点ごとの 余白の最小 px / 24px 未満が続いた tick`);
    if (random) for (const r of [...rows].sort((a, b) => a.min - b.min).slice(0, 8)) console.log(`  (${r.at}) ${r.deg}°: ${r.min.toFixed(1)}px / ${r.run}`);
    else for (const act of ['突撃', '回避']) for (const [name] of dirs) console.log(`  ${act} ${name}: ${rows.filter((r) => r.act === act && r.name === name).map((r) => `(${r.at}) ${r.min.toFixed(0)}/${r.run}`).join('  ')}`);
    for (const act of random ? ['突撃'] : ['突撃', '回避']) { const a = rows.filter((r) => r.act === act); const max = (k) => Math.max(...a.map((r) => r[k])); console.log(`  ${act} 計 ${a.length}: 余白の最小 ${Math.min(...a.map((r) => r.min)).toFixed(1)}px、0px 未満 ${a.filter((r) => r.min < 0).length}、続いた tick の最大 ${max('run')}、注視点 ${max('move').toFixed(4)}m/tick、前の tick との差 ${max('diff').toFixed(4)}m、向きの反転 ${max('over')} 回、終わりの余白 ${Math.min(...a.map((r) => r.end)).toFixed(0)}px、移動 ${Math.min(...a.map((r) => r.dist)).toFixed(1)}〜${max('dist').toFixed(1)}m、不発 ${a.filter((r) => !r.ok).length}`); }
    if (random) for (const [name, a] of [['岩・崖・段差で止まった', rows.filter((r) => r.stop)], ['止まらなかった', rows.filter((r) => r.ok && !r.stop)]]) {
      const top = [...a].sort((p, q) => q.back - p.back); console.log(`  ${name} ${a.length}: 注視点が先へ行って戻る量 最大 ${top[0]?.back.toFixed(3)}m（0.63m 超 ${a.filter((r) => r.back > 0.63).length} 件）、余白の最小 ${Math.min(...a.map((r) => r.min)).toFixed(1)}px、24px 未満 ${Math.max(...a.map((r) => r.run))}t、注視点 ${Math.max(...a.map((r) => r.move)).toFixed(4)}m/tick・差 ${Math.max(...a.map((r) => r.diff)).toFixed(4)}m、止まった後の輪 ${a.reduce((n, r) => n + (r.ring ?? 0), 0)}t  上位 ${top.slice(0, 4).map((r) => `(${r.at}) ${r.deg}° ${r.back.toFixed(2)}`).join(' ')}`);
    }
    await page.close();
  }
  if (arg('trace')) writeFileSync(arg('trace'), JSON.stringify(traces));
} else for (const size of SIZES) {
  const got = {};
  for (const on of [0, 1]) {
    const page = await browser.newPage({ viewport: size });
    page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=${on}${STAGE}&weapon=sword&cameraView=overhead`);
    await page.waitForFunction(() => window.__stage && window.__smokeRaf); await page.evaluate(setup, PLAYER);
    got[on] = await page.evaluate(async (pts) => {
      const { P, H, V, step, margin } = window.__sv; const out = [];
      for (const [x, z] of pts) { P.position.set(x, H(x, z), z); P.facing = 0; await step(400); const m = margin(); out.push({ x, z, h: H(x, z), m, low: Math.min(...margin(0)), min: Math.min(...m), focus: V.focusPoint }); }
      return out;
    }, POINTS);
    // 動いている間: 毎 tick の余白の最小と注視点の移動の最大。最後に視点を切り替えた時の移動（参考）
    got[`w${on}`] = await page.evaluate(async () => {
      const { P, H, V, step, margin } = window.__sv; const out = {};
      const key = (code, down, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, shiftKey, bubbles: true }));
      const run = async (name, x, z, act) => {
        P.position.set(x, H(x, z), z); await step(200); const r = { min: 1e9, move: 0, off: 0, end: 0 }; let last = V.focusPoint;
        await act((n) => step(n, () => { const m = Math.min(...margin()); r.min = Math.min(r.min, m); if (m < 24) r.off++; const q = V.focusPoint; r.move = Math.max(r.move, Math.hypot(q[0] - last[0], q[2] - last[2])); last = q; }));
        r.end = Math.min(...margin()); out[name] = r;
      };
      const walk = (codes, n) => async (s) => { codes.forEach((c) => key(c, true)); await s(n); codes.forEach((c) => key(c, false)); await s(60); };
      for (const [name, codes] of [['右', ['KeyD']], ['左', ['KeyA']], ['奥', ['KeyW']], ['手前', ['KeyS']], ['右手前', ['KeyD', 'KeyS']], ['左奥', ['KeyA', 'KeyW']]]) await run(`歩き ${name}`, 0, 0, walk(codes, 240));
      await run('歩き 右→左', 0, 0, async (s) => { await walk(['KeyD'], 120)(s); await walk(['KeyA'], 240)(s); });
      await run('ジャンプ 右端', 6, 2, async (s) => { key('KeyF', true); await s(8); key('KeyF', false); await s(80); });
      await run('回避 5 回 右', 3, 0, async (s) => { key('KeyD', true); for (let i = 0; i < 5; i++) { key('ShiftLeft', true, true); await s(6); key('ShiftLeft', false); key('Space', true, true); await s(3); key('Space', false, true); await s(25); } key('KeyD', false); await s(120); });
      await run('視点の切替 (6,2)', 6, 2, async (s) => { V.toggle(); await s(120); V.toggle(); await s(120); });
      // 寄せた所で揺れと急降下の沈みを出す: 注視点は動かず、カメラのずれは原点での同じ演出と同じ量で、終わると基準へ戻る
      const fx = async (x, z) => {
        P.position.set(x, H(x, z), z); await step(400); const C = window.__camera; const K = window.__shake; const c0 = C.position.clone(); const f0 = V.focusPoint; const r = { cam: 0, focus: 0 };
        K.time = 0; K.trauma = 1; window.__slamSink.land(3);
        await step(90, () => { r.cam = Math.max(r.cam, C.position.distanceTo(c0)); r.focus = Math.max(r.focus, ...V.focusPoint.map((q, i) => Math.abs(q - f0[i]))); });
        await step(120); r.back = C.position.distanceTo(c0); return r;
      };
      out.fx = [await fx(0, 0), await fx(8, 5)];
      return out;
    });
    if (shots) for (const [x, z] of [[6, 2], [8, 5], [-7, -2], [15, 15]]) {
      await page.evaluate(async ([a, b]) => { const { P, H, step } = window.__sv; P.position.set(a, H(a, b), b); await step(400); }, [x, z]);
      await page.screenshot({ path: `${shots}-${size.width}-stage${on}_${x}_${z}.png` });
    }
    await page.close();
  }
  console.log(`\n${size.width}x${size.height}  (x, z)  地面の高さ | OFF の余白 | ON の余白  同じ視点で高さ 0 なら | ON の左 右 上 下 | 注視点 ON`);
  POINTS.forEach((p, i) => { const a = got[0][i]; const b = got[1][i]; console.log(`${String(p).padStart(8)} ${f(b.h)} |${f(a.min, 0)} |${f(b.min, 0)} ${f(b.low, 0)} |${b.m.map((q) => f(q, 0)).join('')} | ${b.focus.map((q) => f(q)).join('')}`); });
  console.log('動き: 余白の最小 (px) OFF → ON、24px 未満の tick、終わりの余白 | 注視点の移動の最大 (m/tick)');
  const fx = got.w1.fx; delete got.w1.fx;
  console.log(`  揺れ + 急降下の沈み（原点 / (8,5)）: カメラのずれ ${fx.map((r) => f(r.cam, 4))}m、注視点の動き ${fx.map((r) => r.focus.toExponential(1))}、終わった後のずれ ${fx.map((r) => r.back.toExponential(1))}`);
  for (const n of Object.keys(got.w1)) { const a = got.w0[n]; const b = got.w1[n]; console.log(`  ${n}: ${f(a.min, 0)} → ${f(b.min, 0)}、${b.off}t、${f(b.end, 0)} | ${f(b.move, 4)}（OFF ${f(a.move, 4)}）`); }
}
console.log(`エラー ${errors.length}`, errors.slice(0, 3)); await browser.close();
