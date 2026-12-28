// 坂で武器が地面に埋まる深さと、連続する tick の武器の飛びを測る（PBI-75b3）: node scripts/stage-weapon.mjs [前の版の dist/index.html] [--ticks=2400] [--only=<武器 id>] [--jumps]（飛びの差が大きい tick を出す）
// 操作の台本（play-input.mjs）を全武器 × swStage=1 で、斜面の SPOTS から順に回し、描画の後に毎 tick 測る。
// 続けて、敵を遠ざけ、SPOTS で 8 方向へ 短押し 3 回・長押し・突撃（K）・跳び斬りを順に出す（台本で向かない斜面の側も見る）
//   深さ: 見えている武器のメッシュ（柄・頭・2 本目の刃・突撃の構え・弓の形・鞭の節）の頂点が、描いた地面の面より下にある量 (m)。プレイヤーは武器ごと、敵は体格と武器ごと
//   飛び: 続けて見えている tick の間に、武器の向きが変わった角度 (°) と、root から見た先端が動いた距離 (m) の最大。前の版があれば、同じ tick どうしの「今 − 前」の最大も出す
//   PBI-75b4: 前の版に持ち上げなしの版（1d236ff。操作の動きが今と違うなら、weaponLift.ts の apply と liftOver だけ無効にした今の版）を渡すと、先端の移動が「なし + JUMP」を超える tick を不合格にする
//   一致: プレイヤーと敵の位置・HP・当たりの数・敵の状態が、前の版と毎 tick 同じか
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS } from './play-input.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (name) => process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const before = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ticks = Number(arg('ticks') ?? 2400);
const now = resolve(import.meta.dirname, '../dist/index.html');
const LIMIT = 0.15;
/** 前の版（持ち上げなし）の同じ tick の先端の移動に足してよい量 (m。PBI-75b4 の仮値) */
const JUMP = 0.1;
/** 斜面（3m 先との高低差が 0.8〜1.2m の所） */
const SPOTS = [[2.5, -4], [2, -0.5], [-1, 2], [2.5, 2], [-2, -0.5], [3, -7.5], [-11.5, 9], [5.5, 8.5]];
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

const setup = () => {
  const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const A = window.__ai; const G = window.__gfl;
  let scene = P.root; while (scene.parent) scene = scene.parent;
  const at = scene.getObjectByName('terrain').geometry.getAttribute('position'); const N = Math.sqrt(at.count / 6); const L = -at.getX(0); const cell = (2 * L) / N;
  const face = (x, z) => { // 描いた面の高さ（stage-aim.mjs と同じ）
    const ix = Math.min(N - 1, Math.max(0, Math.floor((x + L) / cell))); const iz = Math.min(N - 1, Math.max(0, Math.floor((z + L) / cell)));
    const u = (x + L) / cell - ix; const w = (z + L) / cell - iz; const i = (iz * N + ix) * 6;
    return u + w <= 1 ? at.getY(i) * (1 - u - w) + at.getY(i + 1) * w + at.getY(i + 2) * u : at.getY(i + 4) * (u + w - 1) + at.getY(i + 3) * (1 - u) + at.getY(i + 5) * (1 - w);
  };
  const v = P.position.clone(); const o = v.clone(); const out = {}; const sim = [];
  /** 今の武器 obj の深さと、回転軸 axis の向き・先端（root から見た値） */
  const put = (name, obj, axis, root, len, state) => {
    let deep = -9; let head = null;
    obj.updateWorldMatrix(true, true);
    obj.traverseVisible((m) => { if (!m.isMesh) return; const g = m.geometry.getAttribute('position'); for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i).applyMatrix4(m.matrixWorld); const d = face(v.x, v.z) - v.y; if (d > deep) { deep = d; head = [v.x, v.z]; } } });
    if (deep === -9) return;
    axis.updateWorldMatrix(true, false); root.getWorldPosition(o);
    v.set(len, 0, 0).applyMatrix4(axis.matrixWorld).sub(o); const tip = v.toArray();
    v.set(1, 0, 0).transformDirection(axis.matrixWorld); const dir = v.toArray();
    v.set(-len, 0, 0).applyMatrix4(axis.matrixWorld).sub(o); const back = v.toArray(); // 二刀の後ろの刃の先
    v.set(0, 0, 0).applyMatrix4(axis.matrixWorld).sub(o); const grip = v.toArray();
    (out[name] ??= []).push([G.tick, deep, ...dir, ...tip, state, ...head, ...back, ...grip]);
  };
  const look = () => {
    const c = window.__combat; const stance = window.__spearChargeFx.stance; const mode = c.isCharging ? '溜め' : '振り';
    if (stance.visible) put('自 突撃の構え', stance, stance, P.root, 4, '突撃');
    else if (P.swordPivot.visible) put(`自 ${window.__whipFx.active ? '鞭の節' : c.weaponId ?? G.weapon}`, window.__whipFx.active ? window.__whipFx.group : P.swordPivot, P.swordPivot, P.root, P.weaponModel.handleOffset + P.weaponModel.length, mode);
    E.forEach((e, i) => { const s = A.states.get(e.id); const w = s?.view; if (w?.visible) put(`敵 ${window.__enemyBody(i).size} ${w.held.id} #${i}`, w.pivot, w.pivot, e.root, w.model.handleOffset + w.model.length, s.state); });
    sim.push([G.tick, ...P.position.toArray(), G.hp, G.hits, G.swings, G.playerHits, ...E.flatMap((e) => [...e.root.position.toArray(), A.states.get(e.id).state])].join());
  };
  const place = (x, z) => { P.position.set(x, H(x, z), z); E.forEach((e, i) => { const a = i * 1.05 + 0.3; const r = 2 + (i % 3) * 0.7; e.root.position.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); }); window.__stage.settleEnemies(); };
  window.__sw = { out, sim, look, place };
};
const run = async (file, weapon) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { let r = 7; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1&weapon=${weapon}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  await page.evaluate(setup);
  await page.evaluate(() => window.__smokeEach(() => window.__sw.look()));
  for (const [i, spot] of SPOTS.entries()) { await page.evaluate((s) => window.__sw.place(...s), spot); await page.evaluate(play, { seed: 5 + i, ticks: Math.ceil(ticks / SPOTS.length) }); }
  await page.evaluate((spots) => {
    const S = window.__sw; const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true })); const step = (n) => { while (n-- > 0) window.__smokeRaf(() => {}); };
    if (window.__ai.enabled) window.__ai.toggle();
    const DIRS = [['KeyD'], ['KeyD', 'KeyW'], ['KeyW'], ['KeyW', 'KeyA'], ['KeyA'], ['KeyA', 'KeyS'], ['KeyS'], ['KeyS', 'KeyD']];
    for (const spot of spots) for (const dir of DIRS) {
      const go = (n) => { S.place(...spot); window.__enemies.forEach((e, i) => e.root.position.set(-20 + i * 3, 0, 20)); window.__jump.snap?.(); for (const k of dir) key(k, true); step(3); for (const k of dir) key(k, false); step(n); };
      go(20); for (let i = 0; i < 3; i++) { key('Space', true); step(3); key('Space', false); step(14); } step(40);
      go(20); key('Space', true); step(75); key('Space', false); step(60);
      go(20); key('KeyK', true); step(60); key('KeyK', false); step(70);
      go(5); key('KeyF', true); step(4); key('KeyF', false); step(6); key('Space', true); step(3); key('Space', false); step(60);
    }
  }, SPOTS);
  const r = await page.evaluate(() => ({ out: window.__sw.out, sim: window.__sw.sim }));
  await page.close();
  return r;
};
/** 続けて見えている tick ごとの [角度 (°), 先端の移動 (m), 反対側の先, 回転軸（手元）] */
const steps = (rows) => new Map(rows.flatMap((b, i) => { const a = rows[i - 1]; if (!a || b[0] - a[0] > 1) return []; const dot = Math.min(1, a[2] * b[2] + a[3] * b[3] + a[4] * b[4]); return [[i, [Math.acos(dot) * 180 / Math.PI, ...[5, 11, 14].map((k) => Math.hypot(b[k] - a[k], b[k + 1] - a[k + 1], b[k + 2] - a[k + 2]))]]]; }));
const table = {};
let simDiff = 0; let simN = 0;
const biggest = (l) => l.reduce((m, x) => Math.max(m, x), -Infinity);
try {
  for (const w of arg('only') ? [arg('only')] : WEAPONS) {
    const [b, a] = [before && await run(resolve(before), w), await run(now, w)];
    if (b) { simN += a.sim.length; simDiff += a.sim.filter((x, i) => x !== b.sim[i]).length + Math.abs(a.sim.length - b.sim.length); }
    for (const [key, rows] of Object.entries(a.out)) {
      const t = table[key.replace(/ #\d+$/, '')] ??= { n: 0, old: [], now: [], over: 0, turn: [], oldTurn: [], move: [], oldMove: [], dTurn: [], dMove: [], dBack: [], dGrip: [], jumps: [], at: null };
      const old = b?.out[key]; t.n += rows.length;
      for (const r of rows) { if (r[1] > LIMIT) t.over++; if (!t.at || r[1] > t.at[1]) t.at = [w, r[1], r[0], r[8]]; }
      t.now.push(biggest(rows.map((r) => r[1]))); if (old) t.old.push(biggest(old.map((r) => r[1])));
      const [sa, sb] = [steps(rows), old && steps(old)];
      for (const [i, [d, m, back, grip]] of sa) { t.turn.push(d); t.move.push(m); const o = sb?.get(i); if (o) { t.oldTurn.push(o[0]); t.oldMove.push(o[1]); t.dTurn.push(d - o[0]); t.dMove.push(m - o[1]); t.dGrip.push(grip - o[3]); if (key.includes('twin')) t.dBack.push(back - o[2]); t.jumps.push({ w, tick: rows[i][0], key, state: `${rows[i - 1][8]}→${rows[i][8]}`, turn: [o[0], d].map((x) => +x.toFixed(1)), move: [o[1], m].map((x) => +x.toFixed(3)) }); } }
    }
  }
} finally { await browser.close(); }
const f = (l, n = 2) => { const x = biggest(l); return Number.isFinite(x) ? x.toFixed(n) : '-'; };
console.log(`| 武器 | tick | 深さ 前 → 今 (m) | ${LIMIT}m 超の tick | 最大の時 | 1 tick の角度 前 → 今（差の最大）° | 先端の移動 前 → 今（差の最大）m | 差 ${JUMP}m 超の tick | 差の最大 二刀の反対側の先・手元 m |\n|---|---|---|---|---|---|---|---|---|`);
for (const [k, t] of Object.entries(table).sort()) console.log(`| ${k} | ${t.n} | ${f(t.old, 3)} → ${f(t.now, 3)} | ${t.over} | ${t.at[0]} t${t.at[2]} ${t.at[3]} | ${f(t.oldTurn, 1)} → ${f(t.turn, 1)}（${f(t.dTurn, 1)}） | ${f(t.oldMove)} → ${f(t.move)}（${f(t.dMove)}） | ${t.dMove.filter((d) => d > JUMP).length + t.dBack.filter((d) => d > JUMP).length} | ${f(t.dBack)}・${f(t.dGrip)} |`);
if (process.argv.includes('--jumps')) for (const [k, t] of Object.entries(table)) console.log(k, JSON.stringify(t.jumps.filter((j) => j.move[1] - j.move[0] > JUMP / 2).sort((a, b) => (b.move[1] - b.move[0]) - (a.move[1] - a.move[0])).slice(0, 6)));
if (before) { console.log(`位置・HP・当たり・状態: 違う tick ${simDiff} / ${simN}`); if (simDiff) errors.push('シミュレーションが前の版と違う'); }
const bad = Object.entries(table).filter(([, t]) => t.over > 0).map(([k]) => k);
const jumpy = Object.entries(table).filter(([, t]) => [...t.dMove, ...t.dBack].some((d) => d > JUMP)).map(([k]) => k);
if (jumpy.length) errors.push(`先端の移動が前の版 + ${JUMP}m を超える: ${jumpy.join('、')}`);
if (bad.length) errors.push(`${LIMIT}m を超えて埋まる: ${bad.join('、')}`);
if (errors.length) { console.error(`FAIL\n${errors.slice(0, 5).join('\n')}`); process.exit(1); }
