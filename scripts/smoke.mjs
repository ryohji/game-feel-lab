// スモークテスト: dist/index.html を file:// で開き、Space で斬撃 → swings/hits を確認、斬撃中にスクショ保存。
import { play } from './play-input.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('smoke: playwright を解決できません（NODE_PATH を確認）');
  process.exit(1);
}

const root = resolve(import.meta.dirname, '..');
const html = resolve(root, 'dist/index.html');
if (!existsSync(html)) {
  console.error('smoke: dist/index.html がありません。先に npm run build');
  process.exit(1);
}

const TOTAL_ENEMIES = 6; // src/tuning.ts ENEMIES.distances の長さ
/** ハンマー溜め切りの押し時間 (ms)。溜め上限 HAMMER_SWING.windup 0.45s より長く */
const HAMMER_FEEL_HOLD_MS = 700;
/** PBI-65: lightDraw のページで、描画フレームを何回に 1 回だけ流すか */
const LIGHT_DRAW_EVERY = 8;
const errors = [];
const smokeStart = Date.now();
/** PBI-50: 画面上の見えている UI（ボタン・data-ui・data-option）のうち target と重なるもの。画面の半分以上を覆う層は除く */
const uiOverlaps = (page, sel) => page.evaluate((sel) => {
  const target = document.querySelector(sel);
  const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, r: r.right, b: r.bottom }; };
  const vis = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 && r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight; };
  const hit = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
  // PBI-19a1: 層の列の中のボタンは、列のスクロールで切れて見えない分を除く
  const clip = (el) => { const a = rect(el); const c = el.closest('[data-panel]'); if (!c || c === el) return a; const q = rect(c); return { x: Math.max(a.x, q.x), y: Math.max(a.y, q.y), r: Math.min(a.r, q.r), b: Math.min(a.b, q.b) }; };
  const shown = (q) => q.r > q.x && q.b > q.y;
  const others = [...document.querySelectorAll('button, [data-ui], [data-option]')].filter((el) => { const r = el.getBoundingClientRect(); return vis(el) && el.tagName !== 'CANVAS' && r.width * r.height < innerWidth * innerHeight * 0.5; });
  const t = rect(target);
  return { box: t, visible: vis(target), inView: t.x >= 0 && t.y >= 0 && t.r <= innerWidth && t.b <= innerHeight, over: others.filter((el) => el !== target && !el.contains(target) && !target.contains(el) && shown(clip(el)) && hit(t, clip(el))).map((el) => el.dataset.ui || el.dataset.option || el.textContent.slice(0, 12)) };
}, sel);
/** PBI-50: スクショに数値ラベルを重ねる（smoke の撮影用。ゲームには足さない） */
const shotLabel = (page, text) => page.evaluate((text) => {
  let el = document.getElementById('smoke-label');
  if (!el) { el = document.createElement('div'); el.id = 'smoke-label'; Object.assign(el.style, { position: 'fixed', left: '50%', top: '40px', transform: 'translateX(-50%)', font: 'bold 15px sans-serif', color: '#fff', background: 'rgba(0,0,0,0.7)', padding: '6px 10px', borderRadius: '6px', zIndex: '99', whiteSpace: 'pre-wrap', pointerEvents: 'none', maxWidth: 'calc(100vw - 16px)', boxSizing: 'border-box' }); document.body.appendChild(el); }
  el.textContent = text;
  el.style.fontSize = innerWidth < 600 ? '12px' : '15px'; // 狭い画面で左右が切れない
  // PBI-53c（S025 QA 指摘）: 右上「調整値」などのボタンに重なるなら、重なるボタンの下端の下へずらす
  el.style.top = '40px';
  const hit = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  for (let i = 0; i < 4; i++) {
    const r = el.getBoundingClientRect();
    const over = [...document.querySelectorAll('button, [data-ui], [data-option]')].map((b) => b.getBoundingClientRect()).filter((b) => b.width > 0 && b.height > 0 && b.width * b.height < innerWidth * innerHeight * 0.5 && hit(r, b));
    if (!over.length) break;
    el.style.top = `${Math.ceil(Math.max(...over.map((b) => b.bottom))) + 4}px`;
  }
}, text);
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
// PBI-55b: 独立した節（ページを開く単位）を T() で登録し、SMOKE_RUN.lanes 本ずつ並行に流す。console.log は節ごとに溜めて登録順に出す（出力の順は従来どおり）
const logStore = new AsyncLocalStorage();
const rawLog = console.log;
console.log = (...a) => { const buf = logStore.getStore(); if (buf) buf.push(a); else rawLog(...a); };
const tasks = [];
/** heavy = 長い節。先に流して並行の偏りを減らす */
const T = (fn, heavy = false) => { tasks.push({ fn, heavy, line: /smoke[^/]*\.mjs:(\d+)/.exec(new Error().stack.split('\n')[2])?.[1], ms: 0 }); };
/**
 * PBI-65: 末尾に出す合計。loads = goto/reload、shots = screenshot、ticks = tick 送り（fixedClock=1&smokeHold=1）の読み込みで進んだ __gfl.tick。
 * 実時間で進むページの tick は回ごとに揺れるので数えない。tick は次の読み込み・閉じる直前に読む
 */
const totals = { loads: 0, shots: 0, ticks: 0 };
const countPage = (p) => {
  let held = false;
  const flush = async () => { if (!held) return; held = false; const n = await p.evaluate(() => window.__gfl?.tick ?? 0).catch(() => 0); totals.ticks += n; }; // 2 本の並行で足し忘れないよう await の後に足す
  const load = (f) => async (...a) => { await flush(); totals.loads++; const r = await f(...a); held = /[?&]fixedClock=1/.test(p.url()) && /[?&]smokeHold=1/.test(p.url()); return r; };
  // PBI-73a: 既存の節は以前の既定（base=off）の上で見る。今の既定（全部 ON）で開く時は gotoNow
  const goto0 = p.goto.bind(p);
  const withBase = (url) => (/[?&]base=/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}base=off`);
  p.gotoNow = load(goto0);
  p.goto = load((url, ...a) => goto0(withBase(url), ...a));
  p.reload = load(p.reload.bind(p));
  const { screenshot, close } = p;
  p.screenshot = (...a) => { totals.shots++; return screenshot.apply(p, a); };
  p.close = async (...a) => { await flush(); return close.apply(p, a); };
  return { p, flush };
};
// browser.newPage も内部で newContext → newPage を通るので、ここだけで全ページを数える
const newContext0 = browser.newContext.bind(browser);
browser.newContext = async (...o) => {
  const c = await newContext0(...o);
  const pages = [];
  const { newPage, close } = c;
  c.newPage = async (...a) => { const e = countPage(await newPage.apply(c, a)); pages.push(e); return e.p; };
  c.close = async (...a) => { for (const e of pages) await e.flush(); return close.apply(c, a); };
  return c;
};
let smokeRun = {};
let smokeTicks = {};
/**
 * PBI-55c: 壁時計で待っていた節の page を tick 送りにする。goto に ?fixedClock=1&smokeHold=1 を足し（既に fixedClock を指定した URL はそのまま）、
 * 通常の描画フレームでは時間を進めない。waitForTimeout(ms) は ms 相当の tick（SMOKE_TICKS.ticksPerMs）を __smokeRaf で同期に進め、
 * waitForFunction は 1 フレームずつ進めながら条件を見る（上限 = timeout 相当の tick。超えたら reject）。並列の負荷で待ちの tick 数がぶれない
 */
const tickify = (p) => {
  const goto0 = p.goto.bind(p);
  const ticks = (ms) => Math.round(ms * smokeTicks.ticksPerMs);
  p.goto = (url, o) => goto0(/[?&]fixedClock=1/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}fixedClock=1&smokeHold=1`, o);
  p.waitTicks = (n) => p.evaluate((n) => new Promise((res) => { let k = 0; const f = () => (k++ < n ? (window.__smokeRaf || requestAnimationFrame)(f) : res()); f(); }), n);
  p.waitForTimeout = (ms) => p.waitTicks(ticks(ms));
  p.waitForFunction = (pred, arg, o = {}) => p.evaluate(([src, a, n]) => new Promise((res) => {
    const fn = (0, eval)(`(${src})`);
    let k = 0;
    const f = () => { let ok = false; try { ok = fn(a); } catch { ok = false; } if (ok) res(true); else if (k++ < n) (window.__smokeRaf || requestAnimationFrame)(f); else res(false); };
    f();
  }), [pred.toString(), arg ?? null, o.timeout ? ticks(o.timeout) : smokeTicks.untilDefaultTicks]).then((ok) => (ok ? true : Promise.reject(new Error(`tick timeout: ${pred}`))));
  return p;
};
/**
 * PBI-60: tickify していない（実時間で進む）ページで、押し続けの長さを ms 相当の __gfl.tick 数（SMOKE_TICKS.ticksPerMs）で待つ。
 * 実時間の待ちは負荷で描画フレームが詰まると 1 フレームの step 上限（LOOP.maxStepsPerFrame）で tick が足りず溜めが届かないことがあった
 */
const holdFor = (p, ms) => p.evaluate((n) => new Promise((res) => {
  const t0 = window.__gfl.tick;
  const f = () => (window.__gfl.tick - t0 >= n ? res() : (window.__smokeRaf || requestAnimationFrame)(f));
  f();
}), Math.round(ms * smokeTicks.ticksPerMs));
/**
 * PBI-61: holdFor と同じく __gfl.tick で数える待ち。1 tick ずつ進めて pred を見る（上限 ms 相当の tick。満たしたら true）。
 * ?fixedClock=1&smokeHold=1 のページなら __smokeRaf の同期送りで、条件を満たした最初の tick で止まる
 */
const tickUntil = (p, pred, ms) => p.evaluate(([src, n]) => new Promise((res) => {
  const fn = (0, eval)(`(${src})`);
  const t0 = window.__gfl.tick;
  const f = () => { let ok = false; try { ok = fn(); } catch { ok = false; } if (ok) res(true); else if (window.__gfl.tick - t0 >= n) res(false); else (window.__smokeRaf || requestAnimationFrame)(f); };
  f();
}), [pred.toString(), Math.round(ms * smokeTicks.ticksPerMs)]);
/**
 * PBI-65: tick 送り（fixedClock=1&smokeHold=1）のページだけ、通常の描画フレームを LIGHT_DRAW_EVERY 回に 1 回へ減らす。
 * このモードの通常フレームは描画だけで時間を進めないので、tick・判定・DOM は変わらない（ソフトウェア描画が CPU を占めて evaluate や操作の応答が遅れていた）。
 * スクショの直前は毎フレームに戻し、最新の状態を描いたフレームを待ってから撮る。smokeHold のない読み込みには何もしない
 */
const lightDraw = async (p) => {
  await p.addInitScript((every) => {
    const q = new URLSearchParams(location.search);
    if (q.get('fixedClock') !== '1' || q.get('smokeHold') !== '1') return;
    const raf = window.requestAnimationFrame.bind(window);
    let n = every;
    let first = true; // 読み込み後の最初の描画（カメラの行列が決まる）は遅らせない
    window.requestAnimationFrame = (f) => { if (first) { first = false; return raf(f); } let i = 0; const g = (t) => (++i >= n ? f(t) : raf(g)); return raf(g); };
    // 描画を登録し直す分と描いた後の 1 フレームで、合わせて 3 フレーム待つ
    window.__smokeFullDraw = (on) => { n = on ? 1 : every; return on ? new Promise((res) => raf(() => raf(() => raf(res)))) : undefined; };
  }, LIGHT_DRAW_EVERY);
  const shot = p.screenshot;
  p.screenshot = async (...a) => {
    await p.evaluate(() => window.__smokeFullDraw?.(true));
    try { return await shot.apply(p, a); } finally { await p.evaluate(() => window.__smokeFullDraw?.(false)); }
  };
  return p;
};
const runTasks = async () => {
  const lanes = Number(process.env.SMOKE_LANES) || smokeRun.lanes || 1;
  const bufs = tasks.map(() => []);
  // 並行時だけ長い節を先に流す（1 本なら従来の順）
  // PBI-65c: SMOKE_ONLY=18 や SMOKE_ONLY=18,19 で指定の節だけ流す（計測・調べ用。指定がなければ全節）
  const only = process.env.SMOKE_ONLY ? new Set(process.env.SMOKE_ONLY.split(',').map(Number)) : null;
  const order = [...tasks.keys()].filter((i) => !only || only.has(i)).sort((a, b) => (lanes > 1 ? Number(tasks[b].heavy) - Number(tasks[a].heavy) : 0) || a - b);
  let next = 0;
  await Promise.all([...Array(lanes)].map(async () => {
    while (next < order.length) {
      const i = order[next++];
      const t0 = Date.now();
      await logStore.run(bufs[i], () => tasks[i].fn()).catch((e) => errors.push(`節 ${i} で例外: ${e?.stack || e}`));
      tasks[i].ms = Date.now() - t0;
    }
  }));
  bufs.forEach((b) => b.forEach((a) => rawLog(...a)));
};
try {
  {
    const p = await browser.newPage();
    await p.goto(pathToFileURL(html).href);
    smokeRun = (await p.evaluate(() => window.__smokeRun)) || {};
    smokeTicks = (await p.evaluate(() => window.__smokeTicks)) || {};
    await p.close();
  }
  T(async () => {
  // PBI-55d: 層4 ズーム・ダメージ数字・コンボ表示の壁時計の待ち/採取を tick 送りに（並列でも同じ tick で採る）
  const page = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } }));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(pathToFileURL(html).href);
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await page.waitForTimeout(120); // 斬撃の途中
  mkdirSync(resolve(root, 'screenshots'), { recursive: true });
  await page.screenshot({ path: resolve(root, 'screenshots/smoke.png') });
  await page.waitForTimeout(800); // 斬撃完了を待つ
  const gfl = await page.evaluate(() => window.__gfl);
  if (!gfl) errors.push('window.__gfl がない');
  else {
    if (gfl.weapon !== 'sword') errors.push(`weapon=${gfl.weapon} (sword を期待)`);
    if (!(gfl.swings >= 1)) errors.push(`swings=${gfl.swings} (>=1 を期待)`);
    // 配置は剣の半径の内外が混在: 1 振りで一部だけ当たる（全員同時ヒットしない）
    if (gfl.stoppedSteps !== 0 || gfl.sparks !== 0 || gfl.trail !== 0 || gfl.flashing !== 0 || gfl.displaced !== 0 || gfl.deformed !== 0 || gfl.damageNumbers !== 0 || gfl.combo !== 0) errors.push(`層OFF なのにフィードバックが動いた ${JSON.stringify(gfl)}`);
    if (!(gfl.hits >= 1 && gfl.hits < TOTAL_ENEMIES)) errors.push(`hits=${gfl.hits} (1..${TOTAL_ENEMIES - 1} を期待)`);
    if (gfl.hits !== 3) errors.push(`既定（剣・全層 OFF）の当たり数が従来と違う hits=${gfl.hits} (3 を期待)`);
    console.log(`smoke: weapon=${gfl.weapon} swings=${gfl.swings} hits=${gfl.hits}`);
  }
  // 効果音は層1 から独立: 層1 ON・効果音 OFF では鳴らさず、層1 OFF・効果音 ON では鳴らす
  {
    const req = () => page.evaluate(() => window.__sfx.requested.swing);
    const r0 = await req();
    if (r0 !== 0) errors.push(`既定（全層 OFF）で効果音を鳴らそうとした requested=${r0}`);
    await page.evaluate(() => { window.__layers.set('hitFeedback', true); window.__layers.set('sfx', false); });
    await page.keyboard.press('Space');
    await page.waitForTimeout(800);
    const r1 = await req();
    if (r1 !== r0) errors.push(`層1 ON・効果音 OFF なのに効果音を鳴らそうとした requested=${r1}`);
    await page.evaluate(() => { window.__layers.set('hitFeedback', false); window.__layers.set('sfx', true); });
    await page.keyboard.press('Space');
    await page.waitForTimeout(800);
    const r2 = await req();
    if (r2 !== r1 + 1) errors.push(`層1 OFF・効果音 ON で効果音が鳴らない requested=${r2} (期待 ${r1 + 1})`);
    await page.evaluate(() => { window.__layers.set('sfx', false); });
    console.log(`smoke: sfx independent of layer1 (requested ${r0}->${r1}->${r2})`);
  }
  // 層トグル: 既定 OFF → ボタンクリックで ON → スクショ（層 ON）→ API で OFF に戻す
  const L = () => page.evaluate(() => window.__layers && Object.fromEntries(window.__layers.ids().map((id) => [id, window.__layers.isOn(id)])));
  const before = await L();
  if (!before) errors.push('window.__layers がない');
  else {
    // 既定 ON はベースラインの修正として入れた層だけ（PBI-36 attackFacingLock, PBI-39b tapAttack, PBI-39c lunge）
    const defaultOnIds = ['attackFacingLock', 'tapAttack', 'lunge'];
    if (Object.entries(before).some(([id, on]) => on !== defaultOnIds.includes(id))) errors.push(`既定の ON/OFF が想定と違う: ${JSON.stringify(before)}`);
    await page.click('button[data-layer="hitFeedback"]');
    const after = await L();
    if (!after.hitFeedback) errors.push('トグルクリックで hitFeedback が ON にならない');
    await page.click('button[data-layer="hitReaction"]');
    after.hitReaction = (await L()).hitReaction;
    if (!after.hitReaction) errors.push('トグルクリックで hitReaction が ON にならない');
    await page.evaluate(() => { window.__gfl.freezeFx = true; }); // 撮影遅延で火花が消えないよう凍結
    await page.keyboard.press('Space');
    // ヒット直後の火花を写す: 火花が出た瞬間にスクショ
    const sparked = await page.waitForFunction(() => window.__gfl.sparks > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    const trailed = await page.evaluate(() => window.__gfl.trail > 1);
    const flashed = await page.evaluate(() => window.__gfl.flashing > 0);
    const deformedSeen = page.waitForFunction(() => window.__gfl.deformed > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.screenshot({ path: resolve(root, 'screenshots/smoke-layers-on.png') });
    if (!sparked) errors.push('層ON でヒットしても火花が出ない');
    if (!trailed) errors.push('層ON で斬撃の軌跡が出ない');
    if (!flashed) errors.push('層2 ON でヒットしても白フラッシュしない');
    await page.evaluate(() => { window.__gfl.freezeFx = false; });
    if (!(await deformedSeen)) errors.push('層2 ON でヒットしてもスクワッシュ/よろめきしない');
    await page.waitForTimeout(800);
    const g2 = await page.evaluate(() => window.__gfl);
    if (!(g2.swings >= 2)) errors.push(`層ON後の斬撃が走らない swings=${g2.swings}`);
    if (!(g2.stoppedSteps > 0)) errors.push('層ON でヒットストップが働かない');
    if (g2.sparks !== 0) errors.push(`火花が寿命で消えない sparks=${g2.sparks}`);
    if (g2.trail !== 0) errors.push(`軌跡が寿命で消えない trail=${g2.trail}`);
    if (!(g2.displaced > 0)) errors.push('層2 ON でノックバックしない');
    if (g2.flashing !== 0) errors.push(`白フラッシュが消えない flashing=${g2.flashing}`);
    if (g2.deformed !== 0) errors.push(`スクワッシュ/よろめきが戻らない deformed=${g2.deformed}`);
    // 部品 OFF: 変形中に スクワッシュ・よろめき を個別 OFF → 初期スケール・回転へ戻る → ON に戻す
    await page.keyboard.press('Space');
    const midDeform = await page.waitForFunction(() => window.__gfl.deformed > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.click('button[data-option="squash"]');
    await page.click('button[data-option="stagger"]');
    await page.waitForTimeout(100);
    const gp = await page.evaluate(() => window.__gfl);
    if (midDeform && gp.deformed !== 0) errors.push(`部品 OFF でスケール・回転が戻らない deformed=${gp.deformed}`);
    if (!midDeform) errors.push('部品 OFF 確認用のヒットで変形しない');
    await page.click('button[data-option="squash"]');
    await page.click('button[data-option="stagger"]');
    await page.waitForTimeout(600);
    console.log(`smoke: layer ON stoppedSteps=${g2.stoppedSteps} sparks(peak seen)=${sparked} trail(seen)=${trailed}`);
    await page.evaluate(() => window.__layers.set('hitFeedback', false));
    await page.evaluate(() => window.__layers.set('hitReaction', false));
    await page.waitForTimeout(100);
    const g3 = await page.evaluate(() => window.__gfl);
    if (g3.displaced !== 0 || g3.flashing !== 0 || g3.deformed !== 0) errors.push(`層2 OFF で元に戻らない ${JSON.stringify(g3)}`);
    // 層3a カメラシェイク: ON → ヒットで揺れる → 減衰して 0 → 揺れ中に OFF で即オフセット 0
    if (g3.shake !== 0) errors.push(`層3a OFF なのにカメラが揺れた shake=${g3.shake}`);
    await page.click('button[data-layer="cameraShake"]');
    if (!(await L()).cameraShake) errors.push('トグルクリックで cameraShake が ON にならない');
    await page.keyboard.press('Space');
    const shook = await page.waitForFunction(() => window.__gfl.shake > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!shook) errors.push('層3a ON でヒットしてもカメラが揺れない');
    else await page.screenshot({ path: resolve(root, 'screenshots/smoke-shake.png') });
    const settled = await page.waitForFunction(() => window.__shake.trauma === 0 && window.__gfl.shake === 0 && window.__shake.deviation() < 1e-6, null, { timeout: 2000, polling: 'raf' }).then(() => true, () => false);
    if (!settled) errors.push(`カメラシェイクが減衰して基準に戻らない trauma=${await page.evaluate(() => window.__shake.trauma)}`);
    await page.waitForTimeout(300); // 斬撃完了を待つ
    await page.keyboard.press('Space');
    const shook2 = await page.waitForFunction(() => window.__gfl.shake > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => window.__layers.set('cameraShake', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const off = await page.evaluate(() => ({ shake: window.__gfl.shake, trauma: window.__shake.trauma, dev: window.__shake.deviation() }));
    if (!shook2) errors.push('OFF 確認用のヒットでカメラが揺れない');
    if (off.shake !== 0 || off.trauma !== 0 || off.dev > 1e-6) errors.push(`層3a OFF でカメラが基準に戻らない ${JSON.stringify(off)}`);
    console.log(`smoke: cameraShake shook=${shook} settled=${settled} offDev=${off.dev}`);
    // 層4 カメラアングル（微ズーム）: OFF ならヒットしても zoom 1 のまま → ON で剣の一回転斬りのヒットで 0 から立ち上がり → 戻って 0 → 寄り中に OFF で即 0
    await page.waitForTimeout(300);
    // PBI-55d: 押した直後（未 step）から n tick 分、1 tick ごとに zoom を採る（旧: 壁時計 900/1000ms の rAF。並列で 1 本目が既に寄っていて落ちた）
    const zoomSample = (n) => page.evaluate((n) => new Promise((done) => {
      const vals = []; let k = 0;
      const tick = () => { vals.push(window.__gfl.zoom); if (k++ < n) window.__smokeRaf(tick); else done(vals); };
      tick();
    }), n);
    await page.keyboard.press('Space');
    const zOffVals = await zoomSample(smokeTicks.zoomOffSample);
    if (zOffVals.some((v) => v !== 0)) errors.push(`層4 OFF なのにズームした max=${Math.max(...zOffVals)}`);
    await page.click('button[data-layer="cameraAngle"]');
    if (!(await L()).cameraAngle) errors.push('トグルクリックで cameraAngle が ON にならない');
    const z0 = await page.evaluate(() => ({ zoom: window.__gfl.zoom }));
    await page.keyboard.press('Space');
    const zv = await zoomSample(smokeTicks.zoomOnSample);
    const zPeak = Math.max(...zv);
    const zPeakIdx = zv.indexOf(zPeak);
    const zEnd = zv[zv.length - 1];
    if (z0.zoom !== 0) errors.push(`層4 ON 直後（ヒット前）のズームが 0 でない ${z0.zoom}`);
    if (!(zPeak > 0.02)) errors.push(`層4 ON でヒットしてもズームが立ち上がらない peak=${zPeak}`);
    if (zEnd !== 0) errors.push(`層4 ズームが戻らない end=${zEnd}`);
    if (!(zPeakIdx > 0 && zv[0] < zPeak)) errors.push(`層4 ズームが 0 から立ち上がっていない first=${zv[0]} peak=${zPeak}`);
    // 寄りの頂点で撮る（凍結して保持）
    await page.waitForTimeout(300);
    await page.keyboard.press('Space');
    const zoomed = await page.waitForFunction(() => window.__gfl.zoom > 0.03, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => { window.__gfl.freezeFx = true; });
    if (zoomed) await page.screenshot({ path: resolve(root, 'screenshots/smoke-camera-zoom.png') });
    await page.evaluate(() => { window.__gfl.freezeFx = false; });
    await page.evaluate(() => window.__layers.set('cameraAngle', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const zOff = await page.evaluate(() => window.__gfl.zoom);
    if (zOff !== 0) errors.push(`層4 OFF でズームが即 0 に戻らない ${zOff}`);
    console.log(`smoke: cameraAngle zoom peak=${zPeak.toFixed(3)} at frame ${zPeakIdx}/${zv.length} end=${zEnd} off=${zOff} shot=${zoomed}`);
    // 層3b UI（ダメージ数字）: ON → ヒットで数字が出る（撮影）→ 寿命で消える → 表示中に OFF で即消える
    await page.waitForTimeout(300);
    await page.click('button[data-layer="uiFeedback"]');
    if (!(await L()).uiFeedback) errors.push('トグルクリックで uiFeedback が ON にならない');
    await page.evaluate(() => { window.__gfl.freezeFx = true; });
    await page.keyboard.press('Space');
    const popped = await page.waitForFunction(() => window.__gfl.damageNumbers >= 2, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!popped) errors.push('層3b ON でヒットしてもダメージ数字が出ない');
    else await page.screenshot({ path: resolve(root, 'screenshots/smoke-damage-numbers.png') });
    const dnText = await page.evaluate(() => [...document.querySelectorAll('[data-ui="damageNumbers"] > div')].filter((d) => d.style.display !== 'none').map((d) => d.textContent));
    if (popped && !dnText.every((t) => /^\d+$/.test(t))) errors.push(`ダメージ数字の表示が数字でない ${JSON.stringify(dnText)}`);
    await page.evaluate(() => { window.__gfl.freezeFx = false; });
    const faded = await page.waitForFunction(() => window.__gfl.damageNumbers === 0, null, { timeout: 3000, polling: 'raf' }).then(() => true, () => false);
    if (!faded) errors.push('ダメージ数字が寿命で消えない');
    await page.keyboard.press('Space');
    const popped2 = await page.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => window.__layers.set('uiFeedback', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const dnOff = await page.evaluate(() => window.__gfl.damageNumbers);
    if (!popped2) errors.push('OFF 確認用のヒットでダメージ数字が出ない');
    if (dnOff !== 0) errors.push(`層3b OFF でダメージ数字が消えない n=${dnOff}`);
    await page.waitForTimeout(500);
    console.log(`smoke: damageNumbers popped=${popped} texts=${JSON.stringify(dnText)} faded=${faded} off=${dnOff}`);
    // 層3b コンボ表示: ON → ヒットで連続数が出る（撮影）→ 猶予切れで消える → 表示中に OFF で即消える
    await page.click('button[data-layer="uiCombo"]');
    if (!(await L()).uiCombo) errors.push('トグルクリックで uiCombo が ON にならない');
    await page.evaluate(() => { window.__gfl.freezeFx = true; });
    await page.keyboard.press('Space');
    const comboShown = await page.waitForFunction(() => window.__gfl.combo >= 2, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!comboShown) errors.push('層3b コンボ ON でヒットしてもコンボ数が出ない');
    else await page.screenshot({ path: resolve(root, 'screenshots/smoke-combo.png') });
    const comboText = await page.evaluate(() => document.querySelector('[data-ui="combo"]').textContent);
    await page.evaluate(() => { window.__gfl.freezeFx = false; });
    const comboBroke = await page.waitForFunction(() => window.__gfl.combo === 0, null, { timeout: 4000, polling: 'raf' }).then(() => true, () => false);
    if (!comboBroke) errors.push('コンボが猶予切れで消えない');
    await page.keyboard.press('Space');
    const comboShown2 = await page.waitForFunction(() => window.__gfl.combo > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => window.__layers.set('uiCombo', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const comboOff = await page.evaluate(() => ({ n: window.__gfl.combo, disp: document.querySelector('[data-ui="combo"]').style.display }));
    if (!comboShown2) errors.push('OFF 確認用のヒットでコンボが出ない');
    if (comboOff.n !== 0 || comboOff.disp !== 'none') errors.push(`層3b コンボ OFF で消えない ${JSON.stringify(comboOff)}`);
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    if ((await page.evaluate(() => document.querySelector('[data-ui="combo"]').style.display)) !== 'none') errors.push('コンボ OFF 中のヒットで表示が出た');
    console.log(`smoke: combo shown=${comboShown} text=${JSON.stringify(comboText)} broke=${comboBroke} off=${JSON.stringify(comboOff)}`);
    // 調整値スライダー: 既定は閉じる → 開いて動かすと tuning 値が変わる → 初期値リセットで戻る
    const tv = () => page.evaluate(() => window.__tuning && window.__tuning.get('knockbackSpeed'));
    const tv0 = await tv();
    if (tv0 === undefined) errors.push('window.__tuning がない');
    if (await page.isVisible('[data-tuning="body"]')) errors.push('スライダー群が既定で開いている');
    if (await page.isVisible('button[data-option="layersToggle"]')) errors.push('PC 幅で層の折りたたみボタンが出ている');
    await page.click('button[data-option="tuningToggle"]');
    await page.locator('input[data-tuning="knockbackSpeed"]').fill('12');
    const tv1 = await tv();
    if (tv1 !== 12) errors.push(`スライダーで KNOCKBACK.speed が変わらない ${tv0} -> ${tv1}`);
    await page.click('button[data-option="tuningReset"]');
    const tv2 = await tv();
    if (tv2 !== tv0) errors.push(`初期値リセットで戻らない ${tv2} (期待 ${tv0})`);
    console.log(`smoke: tuning knockbackSpeed ${tv0} -> ${tv1} -> reset ${tv2}`);
    console.log(`smoke: layers ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  }
  await page.close(); // PBI-55c: 開いたままだと描画が残りの節の CPU を食う
  });
  // 敵 AI（PBI-13b）: 新しいページで AI ON → 予兆→攻撃でプレイヤーに被弾表示 → 層2 ON で予兆中に斬ると攻撃が潰れる
  T(async () => {
    // PBI-62: 待ちを tick 送りに（旧: 実時間の待ちで、斬る瞬間に予兆中の敵が回ごとに変わった）
    const ap = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    ap.on('console', (m) => { if (m.type() === 'error') errors.push(`console(ai): ${m.text()}`); });
    ap.on('pageerror', (e) => errors.push(`pageerror(ai): ${e.message}`));
    await ap.goto(pathToFileURL(html).href);
    await ap.waitForTimeout(500);
    await ap.click('button[data-option="enemyAI"]');
    const attacked = await ap.waitForFunction(() => window.__gfl.playerHits > 0, null, { timeout: 6000, polling: 'raf' }).then(() => true, () => false);
    const pflash = await ap.evaluate(() => window.__gfl.playerFlashing > 0);
    if (!attacked) errors.push('敵 AI ON で予兆→攻撃がプレイヤーに当たらない');
    else if (!pflash) errors.push('敵の攻撃が当たってもプレイヤーに被弾表示が出ない');
    else await ap.screenshot({ path: resolve(root, 'screenshots/smoke-ai-attack.png') });
    // 中断: 予兆を長くして、予兆中の敵を斬ってノックバック → その敵の攻撃回数が増えない
    await ap.click('button[data-option="tuningToggle"]');
    await ap.locator('input[data-tuning="aiTelegraphTime"]').fill('3');
    await ap.click('button[data-option="tuningToggle"]');
    await ap.click('button[data-layer="hitReaction"]');
    await ap.waitForFunction(() => window.__gfl.aiAttack === 0 && window.__gfl.aiTelegraph > 0, null, { timeout: 6000, polling: 'raf' }).catch(() => {});
    const ids = ['enemy-0', 'enemy-1', 'enemy-2', 'enemy-3', 'enemy-4', 'enemy-5'];
    const snap = () => ap.evaluate((ids) => ids.map((id) => ({ id, st: window.__ai.stateOf(id), n: window.__ai.attacksOf(id), kb: window.__reaction.isKnockedBack(id) })), ids);
    const pre = await snap();
    await ap.keyboard.press('Space');
    await ap.waitForTimeout(400);
    const post = await snap();
    const known = pre.some((e) => e.st !== undefined);
    const interrupted = pre.filter((e, i) => e.st === 'telegraph' && post[i].st !== 'telegraph' && post[i].st !== 'attack' && post[i].n === e.n);
    if (!known) errors.push('敵 ID が想定と違う（smoke の ids を更新）');
    else if (interrupted.length === 0) errors.push(`予兆中に斬っても攻撃が中断されない pre=${JSON.stringify(pre)} post=${JSON.stringify(post)}`);
    console.log(`smoke: enemyAI attacked=${attacked} playerFlash=${pflash} interrupted=${interrupted.map((e) => e.id)}`);
    await ap.close();
  });
  // PBI-41a: 層 playerHurt。?enemyAI=1 だけ（OFF）は S016 と同じ（発光だけ・動かない）。ON で被弾 tick・のけぞり・操作不能・無敵・HP を出力
  T(async () => {
    const hp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り（被弾ページの読む tick が実時間のフレームで動いていた）
    hp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(hurt): ${m.text()}`); });
    hp.on('pageerror', (e) => errors.push(`pageerror(hurt): ${e.message}`));
    const pos = () => hp.evaluate(() => ({ x: window.__player.position.x, z: window.__player.position.z }));
    // OFF: 当たっても位置・傾き・入力はそのまま、HP 非表示。予兆中は threats() に判定の予定が出る
    // PBI-61: OFF 側も tick 送り（?fixedClock=1&smokeHold=1）。予兆が始まった最初の tick で threats() を読む（旧: 実時間の rAF 待ちで startsIn が 1 tick ぶれた）
    await hp.goto(`${pathToFileURL(html).href}?enemyAI=1&fixedClock=1&smokeHold=1`);
    const p0 = await pos();
    await tickUntil(hp, () => window.__gfl.aiTelegraph > 0, 6000);
    const th = await hp.evaluate(() => window.__ai.threats()[0] ?? null);
    if (!th || th.phase !== 'telegraph' || !(th.startsIn > 0) || !(th.endsIn > th.startsIn) || !(th.reach > 0)) errors.push(`PBI-41a threats() が予兆の予定を返さない ${JSON.stringify(th)}`);
    const offHit = await tickUntil(hp, () => window.__gfl.playerHits > 0, 6000);
    await holdFor(hp, 300);
    const off = await hp.evaluate(() => ({ ...window.__gfl, hpShown: document.querySelector('[data-ui="hp"]').style.display !== 'none' }));
    const p1 = await pos();
    if (!offHit) errors.push('PBI-41a playerHurt OFF で敵の攻撃が届かない（S016 と違う）');
    if (off.hurtCount !== 0 || off.hurtPushed !== 0 || off.hurtLean !== 0 || off.hpShown || Math.hypot(p1.x - p0.x, p1.z - p0.z) > 1e-9) errors.push(`PBI-41a playerHurt OFF なのに被弾リアクションが出た ${JSON.stringify({ off: { c: off.hurtCount, p: off.hurtPushed, l: off.hurtLean, hp: off.hpShown }, p0, p1 })}`);
    // ON: 被弾 tick を記録し、のけぞり（押し出し + 傾き）・操作不能（Space で振れない）・HP 減少
    await hp.goto(`${pathToFileURL(html).href}?enemyAI=1&playerHurt=1&fixedClock=1&smokeHold=1`); // PBI-52: 固定クロック（1 フレーム = 1 tick）で tick ごとの値を決定的に
    await hp.waitForFunction(() => window.__gfl.hurtCount > 0, null, { timeout: 6000, polling: 'raf' }).catch(() => {});
    const h1 = await hp.evaluate(() => ({ ...window.__gfl, threat: window.__ai.threats().find((t) => t.phase === 'attack') ?? null, hpText: document.querySelector('[data-ui="hp"]').textContent }));
    const q0 = await pos();
    const sw0 = h1.swings;
    // 傾きの最大値はゲーム側が被弾ごとに描画で拾う（hurtLeanPeak。PBI-52: 固定クロックなので読む時刻によらず同じ値）
    await hp.keyboard.press('Space');
    await hp.waitForFunction((t) => window.__gfl.tick >= t, h1.hurtTick + 5, { timeout: 2000, polling: 'raf' }).catch(() => {});
    const lean = await hp.evaluate(() => window.__gfl.hurtLeanPeak);
    await hp.screenshot({ path: resolve(root, 'screenshots/smoke-player-hurt.png') });
    const stunSw = await hp.evaluate(() => window.__gfl.swings);
    // 操作不能と傾きが戻るのを待つ（別の敵の 2 回目が先に来たら打ち切り）
    await hp.waitForFunction(() => (window.__gfl.hurtStunned === 0 && window.__gfl.hurtLean === 0) || window.__gfl.hurtCount > 1, null, { timeout: 2000, polling: 'raf' }).catch(() => {});
    const q1 = await pos();
    const h2 = await hp.evaluate(() => window.__gfl);
    const moved = Math.hypot(q1.x - q0.x, q1.z - q0.z);
    if (!(h1.hurtCount >= 1)) errors.push('PBI-41a playerHurt ON で敵の攻撃が当たってものけぞらない');
    else {
      if (!(h1.hurtTick > 0) || h1.hurtStunned !== 1 || h1.hurtInvuln !== 1) errors.push(`PBI-41a 被弾直後に操作不能/無敵になっていない ${JSON.stringify({ t: h1.hurtTick, s: h1.hurtStunned, i: h1.hurtInvuln })}`);
      if (stunSw !== sw0) errors.push(`PBI-41a 操作不能中に攻撃が出た swings ${sw0} -> ${stunSw}`);
      if (!(h2.hurtPushed > 0) || !(moved > 0)) errors.push(`PBI-41a のけぞりで押し出されない pushed=${h2.hurtPushed} moved=${moved}`);
      if (!(lean > 0)) errors.push(`PBI-41a のけぞりの傾きが出ない lean=${lean}`);
      if (!h1.hpText.includes('90/')) errors.push(`PBI-41a HP 表示が減らない ${h1.hpText}`);
      if (h2.hurtCount === 1 && (h2.hurtStunned !== 0 || h2.hurtLean !== 0)) errors.push(`PBI-41a 操作不能/傾きが戻らない ${JSON.stringify({ s: h2.hurtStunned, l: h2.hurtLean })}`);
    }
    // 無敵の間は当たらない: 2 回目の被弾 tick は 1 回目から invulnTime 以上あと
    await hp.waitForFunction(() => window.__gfl.hurtCount > 1, null, { timeout: 8000, polling: 'raf' }).catch(() => {});
    const h3 = await hp.evaluate(() => ({ c: window.__gfl.hurtCount, t: window.__gfl.hurtTick }));
    const invTicks = 0.9 * 60;
    if (h3.c > 1 && h3.t - h1.hurtTick < invTicks - 1) errors.push(`PBI-41a 無敵中に再被弾した ticks ${h1.hurtTick} -> ${h3.t}`);
    console.log(`smoke: playerHurt OFF hits=${off.playerHits} moved=0 | ON hurtTick=${h1.hurtTick} attack@tick threat=${h1.threat ? `${h1.threat.enemyId} reach=${h1.threat.reach} endsIn=${h1.threat.endsIn.toFixed(3)}` : 'none'} pushed=${h2.hurtPushed.toFixed(3)} moved=${moved.toFixed(3)} lean=${lean.toFixed(3)} stunSwings=${stunSw - sw0} hp="${h1.hpText}" 2nd hurtTick=${h3.t} (count=${h3.c}) | threat telegraph startsIn=${th ? th.startsIn.toFixed(3) : '-'}`);
    await hp.close();
  });
  // PBI-49 (1): 振り途中に被弾したら振りを止める（層 playerHurt ON）。被弾 tick と振り終了 tick が一致。OFF（S017）は振りが続く
  T(async () => {
    const ip = await browser.newPage({ viewport: { width: 960, height: 540 } });
    ip.on('console', (m) => { if (m.type() === 'error') errors.push(`console(hurtSwing): ${m.text()}`); });
    ip.on('pageerror', (e) => errors.push(`pageerror(hurtSwing): ${e.message}`));
    // 予兆の終わり際（攻撃の開始 lead 秒前）に敵と逆向きで振り始め、被弾と振りの終わりの tick を返す
    const run = (lead) => ip.evaluate((lead) => new Promise((res) => {
      let fired = false; let hitTick = -1; const h0 = window.__gfl.playerHits; const t0 = performance.now();
      const f = () => {
        const g = window.__gfl;
        if (!fired && !window.__combat.isSwinging) {
          const t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= lead);
          if (t) {
            const p = window.__player.position;
            window.__player.facing = Math.atan2(-(p.z - t.z), p.x - t.x); // 敵と逆向き（当てて相手の攻撃を止めないように）
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' }));
            window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
            fired = true;
          }
        }
        if (hitTick < 0 && g.playerHits > h0) hitTick = g.tick;
        const done = hitTick >= 0 && !window.__combat.isSwinging;
        if (done || performance.now() - t0 > 8000) return res({ hitTick, hurtTick: g.hurtTick, start: g.swingStartTick, end: g.swingEndTick, cancels: g.hurtCancels, fired, timeout: !done });
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), lead);
    const tryRun = async (q) => {
      let r = null;
      for (let i = 0; i < 3; i++) {
        await ip.goto(`${pathToFileURL(html).href}?enemyAI=1&fixedClock=1&${q}`);
        r = await run(0.05);
        // 被弾が振り始めと同じ tick（振りの前に被弾）だった回はやり直す（PBI-50 で見つけた揺れ。ON は hurtTick で厳密に比べる）
        if (r.fired && !r.timeout && r.start >= 0 && (r.hurtTick >= 0 ? r.start < r.hurtTick : r.start <= r.hitTick)) return r;
      }
      return r;
    };
    const on = await tryRun('playerHurt=1');
    if (!on || on.cancels !== 1 || on.hurtTick !== on.end || !(on.start < on.hurtTick)) errors.push(`PBI-49 振り途中の被弾で振りが止まらない ${JSON.stringify(on)}`);
    const off = await tryRun('playerHurt=0');
    if (!off || off.cancels !== 0 || !(off.end > off.hitTick)) errors.push(`PBI-49 playerHurt OFF で振りが止まった（S017 と違う） ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-49 hurt interrupts swing ON start=${on?.start} hurtTick=${on?.hurtTick} swingEnd=${on?.end} cancels=${on?.cancels} | OFF start=${off?.start} hitTick~${off?.hitTick} swingEnd=${off?.end} (+${off ? off.end - off.hitTick : '-'} ticks)`);
    await ip.close();
  });
  // PBI-41b: 層 defense。OFF = 41a のみ（Shift+攻撃も通常の攻撃、ボタン非表示）。ON で回避/ガード・攻撃との排他（キャンセル可能時刻・攻撃バッファ）を状態遷移で出力
  T(async () => {
    const DEF = { hold: 0.18, cancel: 0.15, buffer: 0.25, evade: 0.28 }; // URL で明示（src/tuning.ts DEFENSE の既定と同じ考え方）
    const q = `defHold=${DEF.hold}&defCancel=${DEF.cancel}&defBuffer=${DEF.buffer}`;
    const dp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-55c: tick 送り
    dp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(defense): ${m.text()}`); });
    dp.on('pageerror', (e) => errors.push(`pageerror(defense): ${e.message}`));
    const g = () => dp.evaluate(() => ({ st: window.__gfl.defState, sw: window.__gfl.swings, ev: window.__gfl.evades, gd: window.__gfl.guards, cx: window.__gfl.defCancels, bf: window.__gfl.defBuffered, tick: window.__gfl.tick, x: window.__player.position.x, z: window.__player.position.z, swinging: window.__combat.isSwinging, log: window.__defense.log.slice() }));
    const shiftTap = async (ms = 0) => { await dp.keyboard.down('Shift'); await dp.keyboard.down('Space'); if (ms) await dp.waitForTimeout(ms); await dp.keyboard.up('Space'); await dp.keyboard.up('Shift'); };
    const idle = () => dp.waitForFunction(() => window.__gfl.defState === 'idle' && !window.__combat.isSwinging, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
    // OFF: Shift+Space は通常の攻撃、状態は idle/attack だけ、ボタン非表示
    await dp.goto(`${pathToFileURL(html).href}?${q}`);
    const o0 = await g();
    await shiftTap();
    await dp.waitForTimeout(500);
    const o1 = await g();
    const btnOff = await dp.evaluate(() => document.querySelector('button[data-option="defense"]').style.display);
    if (o1.sw !== o0.sw + 1 || o1.ev !== 0 || o1.gd !== 0 || o1.log.some((e) => e.to === 'evade' || e.to === 'guard') || btnOff !== 'none') errors.push(`PBI-41b defense OFF で 41a と違う ${JSON.stringify({ sw: [o0.sw, o1.sw], ev: o1.ev, gd: o1.gd, btnOff })}`);
    // ON: タップ = 回避（動く、攻撃は出ない）、押し続け = ガード（離すまで）
    await dp.goto(`${pathToFileURL(html).href}?defense=1&${q}`);
    await dp.waitForTimeout(200);
    const a0 = await g();
    await shiftTap();
    await dp.waitForFunction(() => window.__gfl.defState === 'evade', null, { timeout: 1000, polling: 'raf' }).catch(() => {});
    await idle();
    const a1 = await g();
    const evMoved = Math.hypot(a1.x - a0.x, a1.z - a0.z);
    const evLog = a1.log.filter((e) => e.tick > a0.tick);
    const evIn = evLog.find((e) => e.to === 'evade');
    const evOut = evLog.find((e) => e.from === 'evade');
    if (a1.ev !== 1 || a1.sw !== a0.sw || !(evMoved > 1) || !evIn || !evOut) errors.push(`PBI-41b タップで回避が出ない ${JSON.stringify({ ev: a1.ev, sw: [a0.sw, a1.sw], evMoved, evLog })}`);
    else if (Math.abs(evOut.tick - evIn.tick - DEF.evade * 60) > 2) errors.push(`PBI-41b 回避の時間が evadeTime と違う ${evOut.tick - evIn.tick} ticks`);
    const b0 = await g();
    await dp.keyboard.down('Shift'); await dp.keyboard.down('Space');
    await dp.waitForTimeout(400);
    const bMid = await g();
    await dp.keyboard.up('Space'); await dp.keyboard.up('Shift');
    await idle();
    const b1 = await g();
    const gLog = b1.log.filter((e) => e.tick > b0.tick);
    const gIn = gLog.find((e) => e.to === 'guard');
    if (bMid.st !== 'guard' || b1.gd !== 1 || b1.ev !== a1.ev || b1.sw !== b0.sw || !gIn) errors.push(`PBI-41b 押し続けでガードにならない ${JSON.stringify({ mid: bMid.st, gd: b1.gd, ev: b1.ev, gLog })}`);
    const holdTicks = gIn ? gIn.tick - b0.tick : -1;
    // 攻撃中の防御入力: 段の開始から defCancel 秒より前は保留し、その時刻に攻撃をキャンセルして回避へ（同時に出ない）
    const c0 = await g();
    await dp.keyboard.press('Space');
    await dp.waitForFunction((s) => window.__gfl.swings > s, c0.sw, { timeout: 1000 }).catch(() => {}); // PBI-55c: tick 送りでは振り始めを待ってから防御入力（同じ tick に入れない）
    await shiftTap();
    await dp.waitForFunction(() => window.__gfl.defState === 'evade', null, { timeout: 1500, polling: 'raf' }).catch(() => {});
    const cMid = await g();
    await idle();
    const c1 = await g();
    const cLog = c1.log.filter((e) => e.tick > c0.tick);
    const atk = cLog.find((e) => e.to === 'attack');
    const ev2 = cLog.find((e) => e.to === 'evade');
    // 状態 attack は振り始めの次の step で記録されるので +1 で「振り始めからの step 数」
    const cancelTicks = atk && ev2 ? ev2.tick - atk.tick + 1 : -1;
    if (!atk || !ev2 || c1.sw !== c0.sw + 1 || c1.cx !== 1 || cMid.swinging) errors.push(`PBI-41b 攻撃中の防御入力でキャンセルされない ${JSON.stringify({ sw: [c0.sw, c1.sw], cx: c1.cx, swinging: cMid.swinging, cLog })}`);
    else if (cancelTicks < Math.round(DEF.cancel * 60) - 1) errors.push(`PBI-41b キャンセル可能時刻より前に防御へ移った ${cancelTicks} ticks < ${DEF.cancel * 60}`);
    // PBI-49 (2): キャンセル tick を整数で比べる。振り始めの直後に防御（タップ）を入れ、10 回ともキャンセルが ceil(defCancel/fixedDt) tick 目
    const wantTicks = Math.ceil(DEF.cancel * 60 - 1e-6);
    const c10 = [];
    for (let i = 0; i < 10; i++) {
      await idle();
      await dp.evaluate(() => new Promise((res) => {
        const key = (type, shiftKey) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', shiftKey }));
        const s0 = window.__gfl.swings;
        key('keydown', false); key('keyup', false);
        const f = () => { if (window.__gfl.swings !== s0) { key('keydown', true); key('keyup', true); res(); } else (window.__smokeRaf || requestAnimationFrame)(f); };
        f();
      }));
      await dp.waitForFunction(() => window.__gfl.defState === 'evade', null, { timeout: 1500, polling: 'raf' }).catch(() => {});
      c10.push(await dp.evaluate(() => window.__gfl.defCancelTicks));
    }
    if (c10.some((t) => t !== wantTicks)) errors.push(`PBI-49 攻撃→防御のキャンセル tick がぶれる/調整値と違う ${JSON.stringify(c10)} want=${wantTicks}`);
    console.log(`smoke: PBI-49 attack->evade cancel ticks x10 = ${c10.join(',')} (want ${wantTicks} = ceil(${DEF.cancel}s*60))`);
    await idle();
    // 防御中の攻撃入力: ガード中に Space → 出さずにバッファ、離した直後に出す。バッファ寿命を過ぎたら出さない
    const d0 = await g();
    await dp.keyboard.down('Shift'); await dp.keyboard.down('Space');
    await dp.waitForFunction(() => window.__gfl.defState === 'guard', null, { timeout: 1000, polling: 'raf' }).catch(() => {});
    await dp.keyboard.up('Shift'); // Space は防御として押したまま（Shift を離してもガード継続。Shift+J だと防御入力になる）
    await dp.keyboard.press('KeyJ'); // ガード中の攻撃
    await dp.waitForTimeout(60);
    const dMid = await g();
    await dp.keyboard.up('Space');
    await dp.waitForTimeout(150);
    const d1 = await g();
    if (dMid.st !== 'guard' || dMid.sw !== d0.sw || d1.sw !== d0.sw + 1 || d1.bf !== 1) errors.push(`PBI-41b ガード中の攻撃がバッファされない/同時に出た ${JSON.stringify({ mid: dMid.st, sw: [d0.sw, dMid.sw, d1.sw], bf: d1.bf })}`);
    await idle();
    const e0 = await g();
    await dp.keyboard.down('Shift'); await dp.keyboard.down('Space');
    await dp.waitForFunction(() => window.__gfl.defState === 'guard', null, { timeout: 1000, polling: 'raf' }).catch(() => {});
    await dp.keyboard.up('Shift');
    await dp.keyboard.press('KeyJ');
    await dp.waitForTimeout((DEF.buffer + 0.25) * 1000);
    await dp.keyboard.up('Space');
    await dp.waitForTimeout(150);
    const e1 = await g();
    if (e1.sw !== e0.sw || e1.bf !== d1.bf) errors.push(`PBI-41b バッファ寿命を過ぎた攻撃が出た ${JSON.stringify({ sw: [e0.sw, e1.sw], bf: e1.bf })}`);
    const trans = (l) => l.map((e) => `${e.tick}:${e.from}>${e.to}`).join(' ');
    console.log(`smoke: defense OFF shift+attack swings+${o1.sw - o0.sw} | ON evade moved=${evMoved.toFixed(2)} ticks=${evIn && evOut ? evOut.tick - evIn.tick : '-'} | guard after ${holdTicks} ticks | attack->evade cancel ${cancelTicks} ticks after swing start (defCancel=${DEF.cancel}s) | guard+attack buffered=${d1.sw - d0.sw} expired=${e1.sw - e0.sw}`);
    // PBI-52 (2): 防御遷移の tick を壁時計に頼らず固定する。固定クロック + 1 step ずつ（stepBudget）で
    // タップ（回避）→ 押し続け（ガード）→ 攻撃直後の防御（キャンセルして回避）を決まった step で入れ、遷移を開始からの tick で出す
    {
      await dp.goto(`${pathToFileURL(html).href}?defense=1&${q}&fixedClock=1`);
      await dp.waitForFunction(() => window.__gfl.tick > 2, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
      const seq = await dp.evaluate(async () => {
        const g = window.__gfl;
        const key = (type, shiftKey) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', shiftKey }));
        const steps = (n) => new Promise((res) => { g.stepBudget = n; const f = () => (g.stepBudget === 0 ? res() : (window.__smokeRaf || requestAnimationFrame)(f)); f(); });
        await steps(0);
        const s0 = g.tick;
        key('keydown', true); await steps(1); key('keyup', true); await steps(40); // タップ → 回避
        key('keydown', true); await steps(30); key('keyup', true); await steps(20); // 押し続け → ガード → 離す
        key('keydown', false); key('keyup', false); await steps(1); key('keydown', true); await steps(1); key('keyup', true); await steps(40); // 攻撃 → 防御（キャンセル）
        g.stepBudget = -1;
        return { s0, log: window.__defense.log.filter((e) => e.tick > s0).map((e) => ({ t: e.tick - s0, from: e.from, to: e.to })) };
      });
      const tr = seq.log.map((e) => `${e.t}:${e.from}>${e.to}`).join(' ');
      if (!seq.log.some((e) => e.to === 'evade') || !seq.log.some((e) => e.to === 'guard') || !seq.log.some((e) => e.from === 'attack' && e.to === 'evade')) errors.push(`PBI-52 防御遷移の固定シナリオで回避/ガード/キャンセルが揃わない ${tr}`);
      console.log(`smoke: defense transitions (fixed, ticks from start) ${tr}`);
    }
    // PBI-50 (3): holdThreshold を tick 整数で比べる。0.2s（60Hz で 12 tick ちょうど = 浮動小数の積み上げで 13 にぶれやすい値）で
    // 1 step ずつ進め（__gfl.stepBudget）、長押し = holdTicks step 押し続けでガード、短押し = holdTicks-1 step で離して回避。10 回とも判定 tick が同じ
    {
      const HOLD = 0.2;
      await dp.goto(`${pathToFileURL(html).href}?defense=1&defHold=${HOLD}&defCancel=${DEF.cancel}&defBuffer=${DEF.buffer}`);
      await dp.waitForTimeout(200);
      const H = await dp.evaluate(() => window.__defense.holdTicks);
      const wantH = Math.ceil(HOLD * 60 - 1e-6);
      const press = (holdSteps) => dp.evaluate(async (holdSteps) => {
        const g = window.__gfl;
        const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', shiftKey: true }));
        const steps = (n) => new Promise((res) => { g.stepBudget = n; const f = () => (g.stepBudget === 0 ? res() : (window.__smokeRaf || requestAnimationFrame)(f)); f(); });
        await steps(0);
        const j0 = window.__defense.evades + window.__defense.guards;
        key('keydown');
        await steps(holdSteps);
        const mid = g.defState;
        key('keyup');
        await steps(1);
        const out = { mid, judge: window.__defense.lastJudge, ticks: window.__defense.lastJudgeTicks, n: window.__defense.evades + window.__defense.guards - j0 };
        g.stepBudget = -1;
        return out;
      }, holdSteps);
      const longs = []; const shorts = [];
      for (let i = 0; i < 10; i++) {
        await idle();
        longs.push(await press(H));
        await idle();
        shorts.push(await press(H - 1));
      }
      const lt = [...new Set(longs.map((x) => `${x.mid}@${x.ticks}`))];
      const st = [...new Set(shorts.map((x) => `${x.judge}@${x.ticks}`))];
      if (H !== wantH || longs.some((x) => x.mid !== 'guard' || x.ticks !== H || x.n !== 1) || shorts.some((x) => x.judge !== 'evade' || x.ticks !== H || x.n !== 1)) errors.push(`PBI-50 短押し/長押しの判定 tick がぶれる ${JSON.stringify({ H, wantH, longs, shorts })}`);
      console.log(`smoke: PBI-50 holdThreshold=${HOLD}s holdTicks=${H} (want ${wantH}) | long x10 (hold ${H} steps) = [${lt}] | short x10 (release at ${H - 1} steps) = [${st}]`);
    }
    // PBI-50 (1) / QA-18a: PC 960x540 で防御ボタン・操作説明が層列トグルと重ならない（PC は左下へ）
    {
      await dp.goto(`${pathToFileURL(html).href}?defense=1&enemyAI=1&playerHurt=1&${q}`);
      await dp.waitForTimeout(600);
      const btn = await uiOverlaps(dp, 'button[data-option="defense"]');
      const hint = await uiOverlaps(dp, '[data-ui="defense-hint"]');
      const hintText = await dp.evaluate(() => document.querySelector('[data-ui="defense-hint"]').textContent);
      if (!btn.visible || !btn.inView || btn.over.length || !hint.visible || !hint.inView || hint.over.length || !hintText.includes('Shift')) errors.push(`PBI-50 960x540 で防御ボタン/操作説明が見えない/重なる ${JSON.stringify({ btn, hint, hintText })}`);
      await dp.screenshot({ path: resolve(root, 'screenshots/smoke-defense-pc-540.png') });
      console.log(`smoke: PBI-50 960x540 defense btn=${JSON.stringify(btn.box)} over=[${btn.over}] | hint=${JSON.stringify(hint.box)} "${hintText.replace(/\n/g, ' / ')}" over=[${hint.over}] -> screenshots/smoke-defense-pc-540.png`);
    }
    await dp.close();
    // 390px（スマホ）: 右下の防御ボタンが親指で届く位置。タップ = 回避、押し続け = ガード
    const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    const mp = tickify(await mctx.newPage()); // PBI-63: tick 送り
    mp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(defense390): ${m.text()}`); });
    mp.on('pageerror', (e) => errors.push(`pageerror(defense390): ${e.message}`));
    await mp.goto(`${pathToFileURL(html).href}?defense=1&${q}`);
    await mp.waitForTimeout(200);
    const sel = 'button[data-option="defense"]';
    const box = await mp.locator(sel).boundingBox();
    // 親指の届く範囲: 右端から 80px 以内・下から 30% 以内、画面内、44px 以上
    if (!box || box.x + box.width > 390 || box.x + box.width < 390 - 80 || box.y + box.height > 844 || box.y < 844 * 0.7 || box.width < 44 || box.height < 44) errors.push(`PBI-41b 防御ボタンが親指で届く位置にない ${JSON.stringify(box)}`);
    const m0 = await mp.evaluate(() => ({ sw: window.__gfl.swings, ev: window.__gfl.evades, gd: window.__gfl.guards }));
    await mp.tap(sel);
    await mp.waitForFunction(() => window.__gfl.defState === 'evade', null, { timeout: 1000, polling: 'raf' }).catch(() => {});
    await mp.screenshot({ path: resolve(root, 'screenshots/smoke-defense-390.png') });
    await mp.waitForTimeout(400);
    const cx = box ? box.x + box.width / 2 : 0;
    const cy = box ? box.y + box.height / 2 : 0;
    await mp.mouse.move(cx, cy); await mp.mouse.down();
    await holdFor(mp, 350); // PBI-60: 押し続けは tick で数える
    const mMid = await mp.evaluate(() => window.__gfl.defState);
    await mp.mouse.up();
    await mp.waitForTimeout(100);
    const m1 = await mp.evaluate(() => ({ sw: window.__gfl.swings, ev: window.__gfl.evades, gd: window.__gfl.guards, st: window.__gfl.defState }));
    if (m1.ev !== m0.ev + 1 || m1.gd !== m0.gd + 1 || mMid !== 'guard' || m1.sw !== m0.sw || m1.st !== 'idle') errors.push(`PBI-41b スマホの防御ボタンで回避/ガードが出ない ${JSON.stringify({ m0, m1, mMid })}`);
    // PBI-49 (3)(4): 防御ボタンの操作説明・押し続けの満ち表示、enemyAI ON で HP 表示が他の UI と重ならない
    // PBI-55a: ?fixedClock=1 で最初の被弾 tick に止めてから読む（並列実行でも HP 表示が同じ tick の値になる）
    // PBI-55c: ここから tick 送り（smokeHold）。並列の負荷で満ち表示の数 tick を取りこぼしたため、時間は同期フレームでだけ進める
    await mp.goto(`${pathToFileURL(html).href}?defense=1&enemyAI=1&playerHurt=1&fixedClock=1&smokeHold=1&${q}`);
    await mp.waitForFunction(() => !!window.__smokeTicks && !!window.__gfl, null, { timeout: 5000 });
    const hurtAt = await mp.evaluate(() => new Promise((res) => {
      const g = window.__gfl;
      const f = () => { if (g.hurtCount > 0 || g.tick >= window.__smokeTicks.hurtWaitMax) { g.simPaused = true; res({ tick: g.tick, hurt: g.hurtCount }); } else (window.__smokeRaf || requestAnimationFrame)(f); };
      f();
    }));
    const ui = await mp.evaluate(() => {
      const rect = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, r: r.right, b: r.bottom }; };
      const hpEl = document.querySelector('[data-ui="hp"]');
      const hintEl = document.querySelector('[data-ui="defense-hint"]');
      const vis = (el) => { const cs = getComputedStyle(el); const r = el.getBoundingClientRect(); return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0 && r.width > 0 && r.height > 0; };
      const hit = (a, b) => a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
      // 画面上の UI（ボタン・data-ui・data-option の見えている要素）と重なるか。画面全体を覆う層（canvas・空の入れ物）は除く
      const others = [...document.querySelectorAll('button, [data-ui], [data-option]')].filter((el) => { const r = el.getBoundingClientRect(); return vis(el) && el.tagName !== 'CANVAS' && r.width * r.height < innerWidth * innerHeight * 0.5; });
      const over = (target) => others.filter((el) => el !== target && !el.contains(target) && !target.contains(el) && hit(rect(target), rect(el))).map((el) => el.dataset.ui || el.dataset.option || el.textContent.slice(0, 12));
      return { hp: rect(hpEl), hpText: hpEl.textContent, hpVisible: vis(hpEl), hint: rect(hintEl), hintText: hintEl.textContent, hintVisible: vis(hintEl), hpOver: over(hpEl), hintOver: over(hintEl) };
    });
    const btn390 = await uiOverlaps(mp, sel);
    if (!btn390.visible || !btn390.inView || btn390.over.length) errors.push(`PBI-50 390px で防御ボタンが見えない/重なる ${JSON.stringify(btn390)}`);
    console.log(`smoke: PBI-50 390 defense btn=${JSON.stringify(btn390.box)} over=[${btn390.over}]`);
    if (!ui.hpVisible || ui.hpOver.length || ui.hp.x < 0 || ui.hp.r > 390) errors.push(`PBI-49 390px・enemyAI ON で HP 表示が見えない/重なる ${JSON.stringify({ hp: ui.hp, over: ui.hpOver })}`);
    if (!ui.hintVisible || ui.hintOver.length || !ui.hintText.includes('回避') || !ui.hintText.includes('ガード') || ui.hint.r > 390) errors.push(`PBI-49 防御ボタンの操作説明が見えない/重なる ${JSON.stringify({ hint: ui.hint, over: ui.hintOver, text: ui.hintText })}`);
    await mp.screenshot({ path: resolve(root, 'screenshots/smoke-hp-defense-390.png') });
    const box2 = await mp.locator(sel).boundingBox();
    // 揺れ止め（S020 QA）: 押している間は毎フレーム背景を見て満ち表示を 1 度でも出したかで判定する。
    // PBI-55a: 待ちを tick で数え（fixedClock）、押下中の被弾で途切れないよう敵 AI を止め、押してから満ちるまでの tick と % を出す
    await mp.evaluate(() => { window.__gfl.simPaused = false; if (window.__ai.enabled) window.__ai.toggle(); });
    // S024 QA: tick 送り後は被弾直後（操作不能中）に押してしまい、押下が捨てられて満ちない。操作不能が明けるまで tick を進めてから押す
    await mp.evaluate(() => new Promise((res) => { const g = window.__gfl; const t0 = g.tick; const f = () => ((g.defState === 'idle' && !g.hurtStunned) || g.tick >= t0 + window.__smokeTicks.holdFillWaitMax ? res() : (window.__smokeRaf || requestAnimationFrame)(f)); f(); }));
    await mp.evaluate((s) => {
      const g = window.__gfl;
      window.__holdFillSeen = '';
      window.__holdFill = { down: -1, first: -1 };
      const el = document.querySelector(s);
      el.addEventListener('pointerdown', () => { window.__holdFill.down = g.tick; }, { capture: true, once: true });
      // PBI-55c: 毎フレーム（同期フレーム含む）の監視 __smokeEach で見る
      window.__smokeEach(() => {
        const bg = el.style.background;
        if (bg.includes('conic-gradient')) { window.__holdFillSeen = bg; window.__holdFill.first = g.tick; }
        else if (window.__holdFill.down >= 0 && g.tick >= window.__holdFill.down + window.__smokeTicks.holdFillWaitMax) return false;
        return !window.__holdFillSeen;
      });
    }, sel);
    await mp.mouse.move(box2.x + box2.width / 2, box2.y + box2.height / 2); await mp.mouse.down();
    await mp.waitForFunction(() => !!window.__holdFillSeen || (window.__holdFill.down >= 0 && window.__gfl.tick >= window.__holdFill.down + window.__smokeTicks.holdFillWaitMax), null, { timeout: 30000, polling: 'raf' }).catch(() => {});
    const fillMid = await mp.evaluate(() => window.__holdFillSeen);
    const fillAt = await mp.evaluate(() => ({ ticks: window.__holdFill.first - window.__holdFill.down, pct: (window.__holdFillSeen.match(/ (\d+)%/) || [])[1] ?? '-' }));
    await mp.screenshot({ path: resolve(root, 'screenshots/smoke-defense-hold-390.png') });
    await mp.mouse.up();
    if (!fillMid.includes('conic-gradient')) errors.push(`PBI-49 押し続け中の満ち表示が出ない ${fillMid}`);
    console.log(`smoke: PBI-49 390 hp=${JSON.stringify(ui.hp)} "${ui.hpText}" over=[${ui.hpOver}] | hint=${JSON.stringify(ui.hint)} "${ui.hintText.replace('\n', ' / ')}" over=[${ui.hintOver}] | hurtTick=${hurtAt.tick} holdFill=${fillMid.includes('conic-gradient')} (+${fillAt.ticks}t ${fillAt.pct}%) -> screenshots/smoke-hp-defense-390.png smoke-defense-hold-390.png`);
    console.log(`smoke: defense 390 btn=${JSON.stringify(box)} tap->evade=${m1.ev - m0.ev} hold->guard=${m1.gd - m0.gd} (${mMid}) swings+${m1.sw - m0.sw} -> screenshots/smoke-defense-390.png`);
    await mctx.close();
  });
  // PBI-42: 層 justEvade。予兆の終わり際に敵へ向かって回避（すり抜け）→ ON は被弾せずジャスト + スロー + 残像、OFF（41b のみ）は被弾
  T(async () => {
    const jp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    jp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(justEvade): ${m.text()}`); });
    jp.on('pageerror', (e) => errors.push(`pageerror(justEvade): ${e.message}`));
    const run = (lead) => jp.evaluate((lead) => new Promise((res) => {
      let fired = false; let evTick = -1; let h0 = 0; let hEnd = 0; let minTs = 1; let maxGhosts = 0; let side1 = 0; let id = '';
      const t0 = performance.now();
      const f = () => {
        const g = window.__gfl; const p = window.__player.position;
        if (!fired) {
          const t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= lead && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach);
          if (t) {
            id = t.enemyId;
            window.__player.facing = Math.atan2(-(p.z - t.z), p.x - t.x); // 敵と逆向き → 入力なしの回避（後ろへ）は敵を通り抜ける
            h0 = g.playerHits; fired = true;
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', shiftKey: true }));
            window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', shiftKey: true }));
            window.__jeStart = { x: p.x, z: p.z, ex: t.x, ez: t.z };
          }
        } else {
          if (evTick < 0 && g.evades > 0) evTick = g.tick;
          minTs = Math.min(minTs, g.timeScale); maxGhosts = Math.max(maxGhosts, g.ghosts);
          const inv = window.__justEvade.invulnTicks;
          if (evTick >= 0 && g.tick <= evTick + inv) hEnd = g.playerHits;
          if (evTick >= 0 && g.tick > evTick + inv + 2) {
            const s = window.__jeStart; const dirx = s.ex - s.x; const dirz = s.ez - s.z;
            side1 = Math.sign((p.x - s.ex) * dirx + (p.z - s.ez) * dirz); // 敵の向こう側（+）へ抜けたか
            return res({ fired, id, evTick, hits: hEnd - h0, justs: g.justEvades, justTick: g.justTick, lead: g.justLead, invTicks: g.evadeInvulnTicks, inv, dodged: g.evadeDodged, slowSteps: g.slowSteps, minTs, maxGhosts, through: side1 > 0 });
          }
        }
        if (performance.now() - t0 > 10000) return res({ fired, timeout: true });
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), lead);
    const tryRun = async (q) => {
      let r = null;
      for (let i = 0; i < 3; i++) {
        await jp.goto(`${pathToFileURL(html).href}?enemyAI=1&defense=1&fixedClock=1&${q}`);
        r = await run(0.12);
        if (r.fired && !r.timeout) return r;
      }
      return r;
    };
    const on = await tryRun('justEvade=1');
    await jp.screenshot({ path: resolve(root, 'screenshots/smoke-just-evade.png') });
    const wantInv = Math.ceil((0.28 + 0.1) * 60 - 1e-6);
    if (!on || on.timeout || on.hits !== 0 || on.justs !== 1 || !(on.lead >= 0 && on.lead <= 0.3) || on.invTicks !== wantInv || !(on.dodged > 0) || !(on.minTs < 1) || !(on.slowSteps > 0) || !(on.maxGhosts > 0)) errors.push(`PBI-42 予兆中の回避でジャスト/無敵/スローにならない ${JSON.stringify(on)} wantInv=${wantInv}`);
    const off = await tryRun('justEvade=0');
    if (!off || off.timeout || !(off.hits >= 1) || off.justs !== 0 || off.invTicks !== 0 || off.minTs !== 1 || off.maxGhosts !== 0) errors.push(`PBI-42 justEvade OFF で 41b の回避と違う（被弾しない/スローが出た） ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-42 justEvade ON evadeTick=${on?.evTick} justTick=${on?.justTick} lead=${on?.lead?.toFixed(3)}s invulnTicks=${on?.invTicks} (want ${wantInv}) dodgedTicks=${on?.dodged} hits=${on?.hits} through=${on?.through} slowSteps=${on?.slowSteps} timeScale=${on?.minTs} ghosts=${on?.maxGhosts} | OFF hits=${off?.hits} justs=${off?.justs} invulnTicks=${off?.invTicks} timeScale=${off?.minTs} -> screenshots/smoke-just-evade.png`);
    // PBI-50 (2)(4): 予兆の終わり際に回避するまでを共通に。opt.shotAt > 0: 回避から shotAt tick で止める（同 tick の ON/OFF スクショ）。
    // opt.inject > 0: ジャストの直後（スロー中）にヒットストップ inject step を足し、スローとヒットストップの重なりの step 数を測る
    const jeRun = (opt) => jp.evaluate((opt) => new Promise((res) => {
      let fired = false; let injected = false; let tInj = 0; let hsMs = -1; let s0 = 0; let stop0 = 0; let slowStart = -1; let slowMs = -1; let maxGhosts = 0;
      // PBI-55d: 時刻はフレーム数（?fixedClock=1 の __smokeRaf 1 回 = 1 フレーム = LOOP.fixedDt 秒）から ms に換算（旧: performance.now の壁時計）
      let frames = -1;
      const now = () => frames / window.__smokeTicks.ticksPerMs;
      const t0 = now();
      const f = () => {
        frames++;
        const g = window.__gfl; const p = window.__player.position;
        if (!fired) {
          const t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= 0.12 && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach);
          if (t) {
            window.__player.facing = Math.atan2(-(p.z - t.z), p.x - t.x);
            fired = true; s0 = g.slowSteps; stop0 = g.stoppedSteps;
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', shiftKey: true }));
            window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', shiftKey: true }));
          }
        } else if (g.evadeTick >= 0) {
          if (opt.shotAt > 0) {
            if (g.pauseAtTick < 0) g.pauseAtTick = g.evadeTick + opt.shotAt;
            if (g.simPaused) return res({ fired, evadeTick: g.evadeTick, tick: g.tick, ghosts: g.ghosts, ts: window.__justEvade.timeScale(), justs: g.justEvades, slowing: window.__justEvade.slowing, hits: g.playerHits });
          } else {
            const slowing = window.__justEvade.slowing;
            maxGhosts = Math.max(maxGhosts, g.ghosts);
            if (slowing && slowStart < 0) slowStart = now();
            if (opt.inject > 0 && slowing && !injected) { injected = true; window.__hitStop.add(opt.inject); tInj = now(); }
            if (injected && hsMs < 0 && !window.__hitStop.active) hsMs = now() - tInj;
            if (slowStart >= 0 && !slowing && slowMs < 0) slowMs = now() - slowStart;
            if (g.justEvades > 0 && slowMs >= 0 && (opt.inject === 0 || hsMs >= 0)) return res({ fired, justs: g.justEvades, slowSteps: g.slowSteps - s0, slowHitStop: g.slowHitStopSteps, stopped: g.stoppedSteps - stop0, hsMs, slowMs, maxGhosts });
          }
        }
        if (now() - t0 > 10000) return res({ fired, timeout: true });
        window.__smokeRaf(f);
      };
      f();
    }), opt);
    const jeTry = async (q, opt, ok) => {
      let r = null;
      for (let i = 0; i < 4; i++) {
        await jp.goto(`${pathToFileURL(html).href}?enemyAI=1&defense=1&${q}`);
        r = await jeRun(opt);
        if (r.fired && !r.timeout && ok(r)) return r;
      }
      return r;
    };
    // (2) QA-18b: 回避から同じ tick（SHOT）で ON/OFF を撮り、残像数・スロー倍率をラベルに
    const SHOT = 5;
    // QA-21: 撮影 tick の残像数が壁時計で 3〜5 に揺れたので固定クロックで撮る
    const sOn = await jeTry('justEvade=1&fixedClock=1', { shotAt: SHOT, inject: 0 }, (r) => r.justs === 1);
    await shotLabel(jp, `justEvade ON  回避+${sOn?.tick - sOn?.evadeTick} tick\n残像 ${sOn?.ghosts}  スロー ×${sOn?.ts}`);
    await jp.screenshot({ path: resolve(root, 'screenshots/smoke-just-evade-on.png') });
    const sOff = await jeTry('justEvade=0&fixedClock=1', { shotAt: SHOT, inject: 0 }, () => true);
    await shotLabel(jp, `justEvade OFF  回避+${sOff?.tick - sOff?.evadeTick} tick\n残像 ${sOff?.ghosts}  スロー ×${sOff?.ts}`);
    await jp.screenshot({ path: resolve(root, 'screenshots/smoke-just-evade-off.png') });
    if (!sOn || sOn.timeout || sOn.tick - sOn.evadeTick !== SHOT || !(sOn.ghosts > 0) || !(sOn.ts < 1) || !sOff || sOff.timeout || sOff.tick - sOff.evadeTick !== SHOT || sOff.ghosts !== 0 || sOff.ts !== 1) errors.push(`PBI-50 justEvade の同 tick ON/OFF スクショで差が出ない ${JSON.stringify({ sOn, sOff })}`);
    console.log(`smoke: PBI-50 justEvade shot @evade+${SHOT} ON ghosts=${sOn?.ghosts} timeScale=${sOn?.ts} | OFF ghosts=${sOff?.ghosts} timeScale=${sOff?.ts} -> screenshots/smoke-just-evade-on.png smoke-just-evade-off.png`);
    // (4) スロー中にヒットストップ INJ step（被弾/ヒットのヒットストップ相当）を重ねる。規則: 止まる step は通常速度、その間スロー時計は止まる
    //     = スローの step 数は重ならない時と同じ（±1）、止めた step はすべてスロー中に数えられ、止まっていた実時間は INJ/60 s 前後（スロー倍率で伸びない）
    const INJ = 6;
    const base = await jeTry('justEvade=1&fixedClock=1', { shotAt: 0, inject: 0 }, (r) => r.justs === 1);
    const ovl = await jeTry('justEvade=1&fixedClock=1', { shotAt: 0, inject: INJ }, (r) => r.justs === 1);
    const slowedMs = (INJ / 60 / 0.35) * 1000;
    const wantSlow = Math.ceil((0.35 * 0.35) / (1 / 60) - 1e-6); // JUST_EVADE.slowTime * slowScale を step に切り上げ = 8
    if (!base || base.timeout || !ovl || ovl.timeout || base.slowSteps !== wantSlow || ovl.slowSteps !== wantSlow || ovl.stopped !== INJ || ovl.slowHitStop !== INJ || !(ovl.hsMs < slowedMs * 0.8)) errors.push(`PBI-50 スローとヒットストップの重なりが規則どおりでない ${JSON.stringify({ base, ovl, wantSlow, slowedMs })}`);
    console.log(`smoke: PBI-50 slow+hitstop overlap inject=${INJ} steps | want slowSteps=${wantSlow} | base slowSteps=${base?.slowSteps} slowMs=${base?.slowMs?.toFixed(0)} | overlap slowSteps=${ovl?.slowSteps} stoppedInSlow=${ovl?.slowHitStop} stopped=${ovl?.stopped} hitStopMs=${ovl?.hsMs?.toFixed(0)} (slowed would be ${slowedMs.toFixed(0)}) slowMs=${ovl?.slowMs?.toFixed(0)}`);
    await jp.close();
  });
  // PBI-44: 層 guardBounce。予兆中の敵へ向きを off 度ずらしてガード → ON（有効角内）は被弾せず敵が大きく押される、OFF（41b のみ）は被弾
  T(async () => {
    const gp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り（旧: 実時間で、弾き・被弾の tick と押しの距離が揺れ得た）
    gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(guardBounce): ${m.text()}`); });
    gp.on('pageerror', (e) => errors.push(`pageerror(guardBounce): ${e.message}`));
    const run = (off) => gp.evaluate((off) => new Promise((res) => {
      let t = null; let h0 = 0; let st = null; let maxD = 0; let guarded = false; let endAt = -1;
      const t0 = performance.now(); const pl = window.__player;
      const f = () => {
        const g = window.__gfl; const p = pl.position;
        if (!t) {
          t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= 0.45 && x.startsIn >= 0.3 && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach) || null;
          if (t) {
            h0 = g.playerHits; st = { x: t.x, z: t.z };
            // 狙った敵だけを残す（他の敵は遠くへ。複数の攻撃が混ざらないように）
            window.__enemies.forEach((x, i) => { if (x.id !== t.enemyId) x.root.position.set(p.x + 40 + i * 5, x.root.position.y, p.z + 40); });
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', shiftKey: true }));
          }
        } else {
          const e = window.__enemies.find((x) => x.id === t.enemyId).root.position;
          if (g.bounces === 0) pl.facing = Math.atan2(-(e.z - p.z), e.x - p.x) + off * Math.PI / 180; // 敵から off 度ずらして構える
          if (g.defState === 'guard') guarded = true;
          maxD = Math.max(maxD, Math.hypot(e.x - st.x, e.z - st.z));
          if (endAt < 0 && (g.bounces > 0 || g.playerHits > h0)) endAt = g.tick + 50;
          if (endAt >= 0 && g.tick >= endAt) {
            window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', shiftKey: true }));
            return res({ id: t.enemyId, guarded, hits: g.playerHits - h0, bounces: g.bounces, ang: g.bounceAngle, blocked: g.guardBlocked, knock: maxD, eff: window.__guardBounce.effectiveHalfDeg, vis: window.__guardBounce.visualHalfDeg, stopped: g.stoppedSteps });
          }
        }
        if (performance.now() - t0 > 10000) { window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', shiftKey: true })); return res({ fired: !!t, timeout: true }); }
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), off);
    const tryRun = async (q, off) => {
      let r = null;
      for (let i = 0; i < 3; i++) {
        await gp.goto(`${pathToFileURL(html).href}?enemyAI=1&defense=1&${q}`);
        r = await run(off);
        if (!r.timeout && r.guarded) return r;
      }
      return r;
    };
    // 見た目の扇（55 度）の外・有効角（90 度）の内 = 70 度ずらしても弾ける
    const on = await tryRun('guardBounce=1', 70);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-bounce.png') });
    if (!on || on.timeout || !on.guarded || on.hits !== 0 || on.bounces !== 1 || !(on.ang > on.vis && on.ang <= on.eff) || !(on.knock >= 1.5) || !(on.blocked > 0)) errors.push(`PBI-44 ガードで受けても弾かない/被弾した ${JSON.stringify(on)}`);
    const side = await tryRun('guardBounce=1', 130);
    if (!side || side.timeout || !(side.hits >= 1) || side.bounces !== 0) errors.push(`PBI-44 有効角の外（130 度）でも弾いた ${JSON.stringify(side)}`);
    const off = await tryRun('guardBounce=0', 0);
    if (!off || off.timeout || !off.guarded || !(off.hits >= 1) || off.bounces !== 0) errors.push(`PBI-44 guardBounce OFF で 41b のガードと違う（被弾しない/弾いた） ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-44 guardBounce ON off=70deg angle=${on?.ang?.toFixed(1)}deg (visual ${on?.vis} / effective ${on?.eff}) hits=${on?.hits} bounces=${on?.bounces} blockedTicks=${on?.blocked} enemyKnock=${on?.knock?.toFixed(2)}m stoppedSteps=${on?.stopped} | side130 hits=${side?.hits} bounces=${side?.bounces} | OFF hits=${off?.hits} bounces=${off?.bounces} knock=${off?.knock?.toFixed(2)}m -> screenshots/smoke-guard-bounce.png`);
    // PBI-50 (2) QA-18b: 受けた tick（ON = 弾いた tick、OFF = 被弾 tick）から同じ GSHOT tick で止めて撮る。弾き数・敵 KB をラベルに
    const GSHOT = 14;
    const gShot = (off) => gp.evaluate(({ off, GSHOT }) => new Promise((res) => {
      let t = null; let st = null;
      const t0 = performance.now(); const pl = window.__player;
      const f = () => {
        const g = window.__gfl; const p = pl.position;
        if (!t) {
          t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= 0.45 && x.startsIn >= 0.3 && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach) || null;
          if (t) {
            st = { x: t.x, z: t.z };
            window.__enemies.forEach((x, i) => { if (x.id !== t.enemyId) x.root.position.set(p.x + 40 + i * 5, x.root.position.y, p.z + 40); });
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', shiftKey: true }));
          }
        } else {
          const e = window.__enemies.find((x) => x.id === t.enemyId).root.position;
          if (g.bounces === 0 && !g.simPaused) pl.facing = Math.atan2(-(e.z - p.z), e.x - p.x) + off * Math.PI / 180;
          const at = g.bounceTick >= 0 ? g.bounceTick : g.playerHitTick;
          if (at >= 0 && g.pauseAtTick < 0) g.pauseAtTick = at + GSHOT;
          if (g.simPaused) return res({ at, tick: g.tick, bounces: g.bounces, hits: g.playerHits, knock: Math.hypot(e.x - st.x, e.z - st.z), state: g.defState });
        }
        if (performance.now() - t0 > 10000) return res({ fired: !!t, timeout: true });
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), { off, GSHOT });
    const gTry = async (q, off, ok) => {
      let r = null;
      for (let i = 0; i < 4; i++) {
        await gp.goto(`${pathToFileURL(html).href}?enemyAI=1&defense=1&${q}`);
        r = await gShot(off);
        if (!r.timeout && ok(r)) return r;
      }
      return r;
    };
    const gOn = await gTry('guardBounce=1', 0, (r) => r.bounces === 1);
    await shotLabel(gp, `guardBounce ON  受け+${gOn?.tick - gOn?.at} tick\n弾き ${gOn?.bounces}  被弾 ${gOn?.hits}  敵 KB ${gOn?.knock?.toFixed(2)}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-bounce-on.png') });
    const gOff = await gTry('guardBounce=0', 0, (r) => r.hits >= 1);
    await shotLabel(gp, `guardBounce OFF  受け+${gOff?.tick - gOff?.at} tick\n弾き ${gOff?.bounces}  被弾 ${gOff?.hits}  敵 KB ${gOff?.knock?.toFixed(2)}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-bounce-off.png') });
    if (!gOn || gOn.timeout || gOn.tick - gOn.at !== GSHOT || gOn.bounces !== 1 || gOn.hits !== 0 || !(gOn.knock >= 1.5) || !gOff || gOff.timeout || gOff.tick - gOff.at !== GSHOT || gOff.bounces !== 0 || !(gOff.knock < 0.5)) errors.push(`PBI-50 guardBounce の同 tick ON/OFF スクショで差が出ない ${JSON.stringify({ gOn, gOff })}`);
    console.log(`smoke: PBI-50 guardBounce shot @recv+${GSHOT} ON bounces=${gOn?.bounces} hits=${gOn?.hits} enemyKB=${gOn?.knock?.toFixed(2)}m | OFF bounces=${gOff?.bounces} hits=${gOff?.hits} enemyKB=${gOff?.knock?.toFixed(2)}m -> screenshots/smoke-guard-bounce-on.png smoke-guard-bounce-off.png`);
    await gp.close();
  });
  // PBI-43: 層 parry。予兆中の敵へ向いて防御入力（押し続け）。押した時刻で分ける:
  // 窓内（当たる 0.03〜0.12s 前）= パリィ（被弾なし・弾きなし）、窓外（0.3〜0.45s 前 = ガードが成立）= 弾き。parry/guardBounce OFF の窓内 = 41b（被弾）。
  // 反撃: パリィ後にガードを離して攻撃 → 反撃の振りが当たり、ダメージ = 倍率なし × damageMul
  T(async () => {
    const pp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    pp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(parry): ${m.text()}`); });
    pp.on('pageerror', (e) => errors.push(`pageerror(parry): ${e.message}`));
    const run = (arg) => pp.evaluate(({ lo, hi, mode }) => new Promise((res) => {
      let t = null; let h0 = 0; let endAt = -1; let res0 = null; let atkAt = -1; let released = false;
      const t0 = performance.now(); const pl = window.__player;
      const key = (type, shiftKey) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', shiftKey }));
      const f = () => {
        const g = window.__gfl; const p = pl.position;
        if (!t) {
          t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= hi && x.startsIn >= lo && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach) || null;
          if (t) {
            h0 = g.playerHits;
            window.__enemies.forEach((x, i) => { if (x.id !== t.enemyId) x.root.position.set(p.x + 40 + i * 5, x.root.position.y, p.z + 40); });
            key('keydown', true);
          }
        } else {
          const e = window.__enemies.find((x) => x.id === t.enemyId).root.position;
          if (!res0) pl.facing = Math.atan2(-(e.z - p.z), e.x - p.x);
          if (!res0 && (g.parries > 0 || g.bounces > 0 || g.playerHits > h0)) {
            res0 = { id: t.enemyId, parries: g.parries, bounces: g.bounces, hits: g.playerHits - h0, lead: g.parryLead, win: g.parryWindow, tick: g.tick };
            if (mode === 'shot') { g.simPaused = true; g.freezeFx = true; key('keyup', true); return res(res0); }
            endAt = g.tick + 40;
          }
          if (res0 && mode === 'counter' && res0.parries > 0) {
            // ガードが成立してから離す（判定待ちで離すと回避で離れてしまう）→ 攻撃
            if (!released && g.defState === 'guard') { key('keyup', true); released = true; }
            if (released && atkAt < 0 && g.defState === 'idle') { key('keydown', false); key('keyup', false); atkAt = g.tick; }
            if (atkAt >= 0 && (g.counterHits > 0 || g.tick > atkAt + 60)) {
              return res({ ...res0, counterSwings: g.counterSwings, counterHits: g.counterHits, dmg: g.lastHitDamage, base: g.lastHitBase, slow: g.parrySlowSteps, stopped: g.stoppedSteps, atkDelay: g.tick - res0.tick });
            }
          } else if (endAt >= 0 && g.tick >= endAt) { key('keyup', true); return res(res0); }
        }
        if (performance.now() - t0 > 12000) { key('keyup', true); return res({ fired: !!t, res0, timeout: true }); }
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), arg);
    const tryRun = async (q, arg, ok) => {
      let r = null;
      for (let i = 0; i < 3; i++) {
        await pp.goto(`${pathToFileURL(html).href}?enemyAI=1&defense=1&fixedClock=1&${q}`);
        r = await run(arg);
        if (!r.timeout && ok(r)) return r;
      }
      return r;
    };
    const IN = { lo: 0.03, hi: 0.12 };
    const OUT = { lo: 0.3, hi: 0.45 };
    const shot = await tryRun('parry=1&guardBounce=1', { ...IN, mode: 'shot' }, (r) => r.parries === 1);
    await shotLabel(pp, `parry ON  窓 ${shot?.win} tick  押して ${shot?.lead} tick で当たる\nパリィ ${shot?.parries}  弾き ${shot?.bounces}  被弾 ${shot?.hits}`);
    await pp.screenshot({ path: resolve(root, 'screenshots/smoke-parry.png') });
    if (!shot || shot.timeout || shot.parries !== 1 || shot.bounces !== 0 || shot.hits !== 0 || !(shot.lead >= 0 && shot.lead <= shot.win)) errors.push(`PBI-43 窓内でパリィにならない ${JSON.stringify(shot)}`);
    const ctr = await tryRun('parry=1&guardBounce=1', { ...IN, mode: 'counter' }, (r) => r.counterHits > 0);
    const mul = await pp.evaluate(() => window.__tuning.get('pyDamageMul'));
    if (!ctr || ctr.timeout || ctr.parries !== 1 || ctr.hits !== 0 || !(ctr.counterSwings >= 1) || !(ctr.counterHits >= 1) || ctr.dmg !== Math.max(1, Math.round(ctr.base * mul)) || !(ctr.dmg > ctr.base) || !(ctr.slow > 0)) errors.push(`PBI-43 パリィ後の反撃が当たらない/倍率が違う ${JSON.stringify(ctr)}`);
    const out = await tryRun('parry=1&guardBounce=1', { ...OUT, mode: 'plain' }, (r) => r.bounces === 1);
    if (!out || out.timeout || out.parries !== 0 || out.bounces !== 1 || out.hits !== 0) errors.push(`PBI-43 窓外（ガード成立後）で弾きにならない ${JSON.stringify(out)}`);
    const off = await tryRun('parry=0&guardBounce=0', { ...IN, mode: 'plain' }, (r) => r.hits >= 1);
    if (!off || off.timeout || off.parries !== 0 || off.bounces !== 0 || !(off.hits >= 1)) errors.push(`PBI-43 parry OFF の窓内で 41b と違う（被弾しない） ${JSON.stringify(off)}`);
    const offG = await tryRun('parry=0&guardBounce=1', { ...OUT, mode: 'plain' }, (r) => r.bounces === 1);
    if (!offG || offG.timeout || offG.parries !== 0 || offG.bounces !== 1) errors.push(`PBI-43 parry OFF で弾きが変わった ${JSON.stringify(offG)}`);
    console.log(`smoke: PBI-43 parry window=${shot?.win} ticks | in-window lead=${shot?.lead} -> parry=${shot?.parries} bounce=${shot?.bounces} hits=${shot?.hits} | out-window -> parry=${out?.parries} bounce=${out?.bounces} hits=${out?.hits} | counter swings=${ctr?.counterSwings} hits=${ctr?.counterHits} dmg=${ctr?.dmg} (base ${ctr?.base} x${mul}) slowSteps=${ctr?.slow} | parry OFF in-window hits=${off?.hits} bounce=${off?.bounces} | parry OFF out-window bounce=${offG?.bounces} -> screenshots/smoke-parry.png`);
    await pp.close();
  });
  // PBI-45: 層 chargeCounter。ハンマーの押し続け溜め中（敵の予兆中に攻撃を押し続ける）に敵の攻撃を受ける:
  // ON = 吸収（被弾 0）して溜め段階が進み、離すと返し技（範囲 rangeMul 倍・ダメージ damageMul 倍・受けた敵へ必中）。OFF = 41a どおり被弾して溜めが切れる
  T(async () => {
    const cp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    cp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(chargeCounter): ${m.text()}`); });
    cp.on('pageerror', (e) => errors.push(`pageerror(chargeCounter): ${e.message}`));
    const run = (mode) => cp.evaluate((mode) => new Promise((res) => {
      let t = null; let h0 = 0; let res0 = null; let relAt = -1; let reach = 0;
      const t0 = performance.now(); const pl = window.__player; const cc = window.__chargeCounter; const cb = window.__combat;
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
      const f = () => {
        const g = window.__gfl; const p = pl.position;
        if (!t) {
          t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= 0.15 && x.startsIn >= 0.05 && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach) || null;
          if (t) {
            h0 = g.playerHits;
            window.__enemies.forEach((x, i) => { if (x.id !== t.enemyId) x.root.position.set(p.x + 40 + i * 5, x.root.position.y, p.z + 40); });
            key('keydown');
          }
        } else if (!res0) {
          if (cc.absorbs > 0 || g.playerHits > h0) {
            res0 = { absorbs: cc.absorbs, hits: g.playerHits - h0, before: cc.stageBefore, after: cc.stageAfter, ratio: +cb.chargeRatio.toFixed(2), charging: cb.isCharging, baseReach: cb.reach, tick: g.tick };
            if (mode === 'shot') { g.simPaused = true; g.freezeFx = true; key('keyup'); return res(res0); }
            if (mode === 'plain') { key('keyup'); return res(res0); }
            key('keyup'); relAt = g.tick;
          }
        } else {
          if (cc.counterSwings > 0 && !reach) reach = cb.reach;
          if (cc.counterHits > 0 || g.tick > relAt + 90) {
            return res({ ...res0, counterSwings: cc.counterSwings, counterHits: cc.counterHits, reach, dmg: g.lastHitDamage, base: g.lastHitBase });
          }
        }
        if (performance.now() - t0 > 12000) { key('keyup'); return res({ fired: !!t, res0, timeout: true }); }
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }, mode), mode);
    const tryRun = async (q, mode, ok) => {
      let r = null;
      for (let i = 0; i < 3; i++) {
        await cp.goto(`${pathToFileURL(html).href}?weapon=hammer&enemyAI=1&playerHurt=1&hammerCharge=1&fixedClock=1&${q}`);
        r = await run(mode);
        if (!r.timeout && ok(r)) return r;
      }
      return r;
    };
    const shot = await tryRun('chargeCounter=1', 'shot', (r) => r.absorbs === 1);
    await shotLabel(cp, `chargeCounter ON  溜め中に受けた\n吸収 ${shot?.absorbs}  被弾 ${shot?.hits}  溜め段階 ${shot?.before} → ${shot?.after}`);
    await cp.screenshot({ path: resolve(root, 'screenshots/smoke-charge-counter.png') });
    if (!shot || shot.timeout || shot.absorbs !== 1 || shot.hits !== 0 || !(shot.after > shot.before) || !shot.charging) errors.push(`PBI-45 溜め中の被弾が吸収されない/段階が進まない ${JSON.stringify(shot)}`);
    const ctr = await tryRun('chargeCounter=1', 'counter', (r) => r.counterHits > 0);
    if (!ctr || ctr.timeout || ctr.absorbs !== 1 || ctr.hits !== 0 || !(ctr.counterSwings >= 1) || !(ctr.counterHits >= 1) || !(ctr.dmg > ctr.base) || !(ctr.reach > ctr.baseReach)) errors.push(`PBI-45 離しても返し技が当たらない/威力が増えない ${JSON.stringify(ctr)}`);
    const off = await tryRun('chargeCounter=0', 'plain', (r) => r.hits >= 1);
    if (!off || off.timeout || off.absorbs !== 0 || !(off.hits >= 1) || off.charging) errors.push(`PBI-45 chargeCounter OFF で 37 の溜め（被弾で溜めが切れる）と違う ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-45 chargeCounter ON absorb=${shot?.absorbs} hits=${shot?.hits} stage ${shot?.before}->${shot?.after} (ratio ${shot?.ratio}) | counter swings=${ctr?.counterSwings} hits=${ctr?.counterHits} reach=${ctr?.reach?.toFixed(2)}m (base ${ctr?.baseReach?.toFixed(2)}m) dmg=${ctr?.dmg} (base ${ctr?.base}) | OFF absorb=${off?.absorbs} hits=${off?.hits} charging=${off?.charging} -> screenshots/smoke-charge-counter.png`);
    // PBI-52 (4): スライダー ccBoost（段階の進み）・ccRangeMul（返し技の範囲倍率）を URL で変えると、吸収の段階差・返し技の範囲が変わる
    const ccs = await tryRun('chargeCounter=1&ccBoost=1&ccRangeMul=2.5', 'counter', (r) => r.counterHits > 0);
    const dStage = (r) => (r ? r.after - r.before : -1);
    const rMul = (r) => (r && r.baseReach ? +(r.reach / r.baseReach).toFixed(2) : -1);
    if (!ccs || ccs.timeout || dStage(ccs) !== 1 || dStage(ctr) !== 2 || rMul(ccs) !== 2.5 || rMul(ctr) !== 1.5) errors.push(`PBI-52 ccBoost/ccRangeMul で段階の進み・返し技の範囲が変わらない ${JSON.stringify({ def: { d: dStage(ctr), m: rMul(ctr) }, set: { d: dStage(ccs), m: rMul(ccs) }, ccs })}`);
    console.log(`smoke: PBI-52 chargeCounter sliders default boost=2 -> stage +${dStage(ctr)} rangeMul x${rMul(ctr)} | ccBoost=1 ccRangeMul=2.5 -> stage ${ccs?.before}->${ccs?.after} (+${dStage(ccs)}) reach=${ccs?.reach?.toFixed(2)}m (x${rMul(ccs)})`);
    await cp.close();
  });
  // PBI-40b: 層 hitStreak（fixedClock の tick 固定）。攻撃を連打して猶予内のヒットを重ねる → 振り始めの段階が 0 → 1（boostHits）→ 2（締め技, finisherHits）と上がり、
  // 倍率（軌跡の太さ・ノックバック・ダメージ・範囲）が乗る。締め技の振りの途中で撮影。連打をやめると猶予切れで段階 0 に戻る。OFF = 段階 0・倍率 1・帯の幅も同じ
  T(async () => {
    const sp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    sp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(hitStreak): ${m.text()}`); });
    sp.on('pageerror', (e) => errors.push(`pageerror(hitStreak): ${e.message}`));
    // PBI-40c: KB_TICKS = ノックバック実距離を読む tick（振りの最初のヒットから。段階ごとに同じ tick で比べる）
    const PRESS_EVERY = 20; const MAX_TICKS = 1500; const SHOT_AFTER = 12; const KB_TICKS = 18;
    // mode 'on': 締め技の振りの SHOT_AFTER tick 後で止めて返す / 'off': 締め技の振り数と同じだけ振って返す / 'offShot': tick stopTick で止めて返す（ON と同 tick の撮影）
    const press = (mode, maxSwings, stopTick = -1) => sp.evaluate(({ mode, maxSwings, stopTick, PRESS_EVERY, MAX_TICKS, SHOT_AFTER, KB_TICKS }) => new Promise((res) => {
      const g = window.__gfl; const hs = window.__hitStreak; const cb = window.__combat; const tr = window.__trail;
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
      const swings = []; let lastSw = cb.swings; let cur = null; let lastTick = -1; let finAt = -1;
      const f = () => {
        if (g.tick !== lastTick) {
          lastTick = g.tick;
          if (g.tick % PRESS_EVERY === 0) key('keydown'); else if (g.tick % PRESS_EVERY === 1) key('keyup');
          if (cb.swings !== lastSw) {
            lastSw = cb.swings;
            cur = { stage: hs.swingStage, count: hs.swingCount, trail: hs.trailWidthMul, kb: hs.knockbackMul, dmg: hs.damageMul, range: hs.rangeMul, band: 0, hits: 0, dmgSeen: 0, base: g.lastHitBase, h0: g.hits,
              arc: Math.round((Math.abs(cb.stepArc) * 180) / Math.PI), dur: cb.motionOverridden };
            swings.push(cur);
            if (mode === 'on' && cur.stage === 2 && finAt < 0) finAt = g.tick;
          }
          if (cur) { cur.band = Math.max(cur.band, +tr.bandWidth.toFixed(3)); cur.hits = g.hits - cur.h0; if (cur.hits > 0) { cur.dmgSeen = g.lastHitDamage; cur.base = g.lastHitBase; } }
          if (mode === 'offShot' && g.tick >= stopTick) { key('keyup'); g.simPaused = true; g.freezeFx = true; return res({ swings, tick: g.tick }); }
          if (mode === 'on' && finAt >= 0 && g.tick >= finAt + SHOT_AFTER) { key('keyup'); g.simPaused = true; g.freezeFx = true; return res({ swings, finishers: hs.finishers, tick: g.tick }); }
          if (mode === 'off' && swings.length >= maxSwings && !cb.isSwinging) { key('keyup'); return res({ swings, finishers: hs.finishers, tick: g.tick }); }
          if (g.tick > MAX_TICKS) { key('keyup'); return res({ swings, timeout: true, tick: g.tick }); }
        }
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), { mode, maxSwings, stopTick, PRESS_EVERY, MAX_TICKS, SHOT_AFTER });
    // PBI-40c: ノックバック実距離（層 hitReaction ON）。連打の本走では敵が押し出され続けて届かなくなるので、段階ごとに読み込み直し、
    // count を段階のしきい値に置いて 1 回振る。最初のヒットの相手が、そのヒットから KB_TICKS tick 後（段階どうし同じ tick）に押された距離 = HitReaction.traveledOf
    const kbProbe = async (on, count) => {
      await sp.goto(`${pathToFileURL(html).href}?hitStreak=${on ? 1 : 0}&hitReaction=1&hitFeedback=1&fixedClock=1`);
      return sp.evaluate(({ count, KB_TICKS }) => new Promise((res) => {
        const g = window.__gfl; const hs = window.__hitStreak; const cb = window.__combat; const rx = window.__reaction;
        const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
        if (count > 0) hs.count = count;
        const t0 = g.tick; const h0 = g.hits; let target = ''; let hitTick = -1; let lastTick = -1;
        key('keydown');
        const f = () => {
          if (g.tick !== lastTick) {
            lastTick = g.tick;
            if (g.tick === t0 + 1) key('keyup');
            if (hitTick < 0 && g.hits !== h0) { target = g.lastHitTarget; hitTick = g.tick; }
            if (hitTick >= 0 && g.tick >= hitTick + KB_TICKS) return res({ stage: hs.swingStage, kbMul: hs.knockbackMul, arc: Math.round((Math.abs(cb.stepArc) * 180) / Math.PI), dist: +rx.traveledOf(target).toFixed(3), hitTick: hitTick - t0, readTick: g.tick - t0 });
            if (g.tick > t0 + 300) return res({ timeout: true, stage: hs.swingStage });
          }
          (window.__smokeRaf || requestAnimationFrame)(f);
        };
        f();
      }), { count, KB_TICKS });
    };
    const kb = [await kbProbe(true, 0), await kbProbe(true, 5), await kbProbe(true, 10), await kbProbe(false, 10)];
    // PBI-57 (1): 締め技の回転角・長さ（スライダー hsFinisherArc / hsFinisherDur）を URL で変え、count を締め技のしきい値に置いて 1 回振る。
    // 振り始めから FA_TICKS tick 後の掃いた角度（swordPivot のワールド向きを tick ごとに積算）と、振りの長さ（tick）を比べる
    const FA_TICKS = 12;
    const finProbe = (q) => sp.goto(`${pathToFileURL(html).href}?hitFeedback=0&hitStopFirst=0&hitStopMax=0&fixedClock=1&${q}`).then(() => sp.evaluate(({ FA_TICKS }) => new Promise((res) => {
      const g = window.__gfl; const hs = window.__hitStreak; const cb = window.__combat; const pv = window.__player.swordPivot;
      if (window.__ai?.enabled) window.__ai.toggle();
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
      const yaw = () => { pv.updateWorldMatrix(true, false); const e = pv.matrixWorld.elements; return Math.atan2(e[2], e[0]); };
      hs.count = window.__tuning.get('hsFinisher');
      const s0 = cb.swings; let t0 = -1; let lastTick = g.tick; let prev = 0; let sweep = 0; let at = null;
      key('keydown');
      const f = () => {
        if (g.tick !== lastTick) {
          lastTick = g.tick;
          if (t0 < 0 && cb.swings !== s0) { key('keyup'); t0 = g.tick; prev = yaw(); }
          else if (t0 >= 0) {
            let dy = yaw() - prev; dy -= Math.round(dy / (2 * Math.PI)) * 2 * Math.PI; prev += dy; sweep += Math.abs(dy);
            if (g.tick === t0 + FA_TICKS) at = Math.round((sweep * 180) / Math.PI);
            if (!cb.isSwinging) return res({ stage: hs.swingStage, arc: Math.round((Math.abs(cb.stepArc) * 180) / Math.PI), at, total: Math.round((sweep * 180) / Math.PI), ticks: g.tick - t0 });
          }
          if (g.tick > 400 + (t0 < 0 ? 0 : t0)) { key('keyup'); return res({ timeout: true, stage: hs.swingStage }); }
        }
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), { FA_TICKS }));
    const faDef = await finProbe('hitStreak=1'); const faArc = await finProbe('hitStreak=1&hsFinisherArc=720'); const faDur = await finProbe('hitStreak=1&hsFinisherDur=2'); const faOff = await finProbe('hitStreak=0&hsFinisherArc=720');
    const faStr = (r) => `stage ${r.stage} arc ${r.arc}deg swept@+${FA_TICKS}t ${r.at}deg total ${r.total}deg ${r.ticks}t`;
    console.log(`smoke: PBI-57 finisher default ${faStr(faDef)} | hsFinisherArc=720 ${faStr(faArc)} | hsFinisherDur=2 ${faStr(faDur)} | hitStreak OFF ${faStr(faOff)}`);
    if ([faDef, faArc, faDur, faOff].some((r) => r.timeout) || faDef.stage !== 2 || faDef.arc !== 540 || faArc.arc !== 720 || !(faArc.at > faDef.at) || faArc.ticks !== faDef.ticks) errors.push(`PBI-57 締め技の回転角スライダーで同 tick の軌跡が変わらない def=${JSON.stringify(faDef)} arc=${JSON.stringify(faArc)}`);
    if (!(faDur.ticks > faDef.ticks) || !(faDur.at < faDef.at) || faDur.arc !== 540) errors.push(`PBI-57 締め技の長さスライダーで振りの長さが変わらない def=${JSON.stringify(faDef)} dur=${JSON.stringify(faDur)}`);
    if (faOff.stage !== 0 || faOff.arc !== 360) errors.push(`PBI-57 hitStreak OFF で締め技の回転角スライダーが効く ${JSON.stringify(faOff)}`);
    await sp.goto(`${pathToFileURL(html).href}?hitStreak=1&hitFeedback=1&uiCombo=1&fixedClock=1`);
    const lay = await sp.evaluate(() => ({ on: window.__layers.isOn('hitStreak'), inGroup: !!document.querySelector('[data-panel="layersWeapon"] [data-layer="hitStreak"]') }));
    const on = await press('on', 0);
    const firstOn = (st) => on.swings.find((s) => s.stage === st);
    const fin = on.swings.at(-1);
    await shotLabel(sp, `hitStreak ON 締め技の振り（段階 2・tick ${on.tick}）\n回転 ${fin?.arc}°（通常 ${firstOn(0)?.arc}°）  軌跡 x${fin?.trail} 色付き  ノックバック x${fin?.kb}  ダメージ x${fin?.dmg}\nノックバック実距離（ヒット+${KB_TICKS}t） 段0 ${kb[0].dist}m / 段1 ${kb[1].dist}m / 段2 ${kb[2].dist}m`);
    await sp.screenshot({ path: resolve(root, 'screenshots/smoke-hit-streak.png') });
    // 再開して連打をやめる → 猶予切れで途切れて段階 0
    const brk = await sp.evaluate(() => new Promise((res) => {
      const g = window.__gfl; const hs = window.__hitStreak; const b0 = hs.breaks; let lastHitTick = g.tick; let h = g.hits; const t0 = g.tick;
      document.getElementById('smoke-label')?.remove();
      g.simPaused = false; g.freezeFx = false;
      const f = () => {
        if (g.hits !== h) { h = g.hits; lastHitTick = g.tick; }
        if (hs.breaks > b0) return res({ breaks: hs.breaks - b0, ticksAfterLastHit: g.tick - lastHitTick, stage: hs.stage, count: hs.count });
        if (hs.breaks > b0) return res({ breaks: hs.breaks - b0, ticksAfterLastHit: g.tick - lastHitTick, stage: hs.stage, count: hs.count });
        if (g.tick > t0 + 600) return res({ timeout: true, count: hs.count, stage: hs.stage });
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }));
    const stages = on.swings.map((s) => s.stage);
    const first = (st) => on.swings.find((s) => s.stage === st);
    const s0 = first(0), s1 = first(1), s2 = first(2);
    const HS = { boost: 5, fin: 10, trail: [1, 1.6, 2.2], kb: [1, 1.5, 2.2], dmg: [1, 1, 1.5] };
    if (!lay.on || !lay.inGroup) errors.push(`PBI-40b hitStreak が URL で ON にならないか武器系グループにない ${JSON.stringify(lay)}`);
    if (on.timeout || !s0 || !s1 || !s2 || on.finishers !== 1) errors.push(`PBI-40b hitStreak ON で段階 0→1→2 に上がらない ${JSON.stringify(stages)} ${JSON.stringify(on.timeout)}`);
    else {
      if (s1.count < HS.boost || s1.count >= HS.fin || s2.count < HS.fin) errors.push(`PBI-40b 段階としきい値が合わない s1.count=${s1.count} s2.count=${s2.count}`);
      if (s0.trail !== HS.trail[0] || s1.trail !== HS.trail[1] || s2.trail !== HS.trail[2] || s1.kb !== HS.kb[1] || s2.kb !== HS.kb[2] || s2.dmg !== HS.dmg[2]) errors.push(`PBI-40b 倍率が HIT_STREAK と違う ${JSON.stringify({ s0, s1, s2 })}`);
      if (!(s1.band > s0.band && s2.band > s1.band)) errors.push(`PBI-40b 段階で軌跡の帯が太くならない ${s0.band} ${s1.band} ${s2.band}`);
      for (let i = 1; i < stages.length; i++) if (stages[i] < stages[i - 1] && stages[i - 1] !== 2) errors.push(`PBI-40b 連打中に段階が下がった ${JSON.stringify(stages)}`);
    }
    if (brk.timeout || brk.breaks !== 1 || brk.stage !== 0 || brk.count !== 0) errors.push(`PBI-40b 連打をやめても途切れて段階 0 に戻らない ${JSON.stringify(brk)}`);
    // PBI-40c: 段階ごとのノックバック実距離（同じ KB_TICKS で比べる）が段階とともに伸び、締め技は剣の大振り回転（HIT_STREAK.finisherMotion.sword）
    const [k0, k1, k2, kOff] = kb.map((r) => r.dist);
    if (kb.some((r) => r.timeout) || kb.map((r) => r.stage).join('') !== '0120' || [kb[1], kb[3]].some((r) => r.hitTick !== kb[0].hitTick)) errors.push(`PBI-40c ノックバック計測の段階か最初のヒットの tick が揃わない ${JSON.stringify(kb)}`);
    if (Math.abs(kOff - k0) > 0.001) errors.push(`PBI-40c hitStreak OFF のノックバック実距離が段階 0 と違う OFF ${kOff} 段0 ${k0}`);
    const FM = { arc: 540, normal: 360 };
    if (!(k0 > 0 && k1 > k0 * 1.2 && k2 > k1 * 1.2)) errors.push(`PBI-40c 段階でノックバックの実距離が伸びない 段0 ${k0} 段1 ${k1} 段2 ${k2}`);
    if (fin?.arc !== FM.arc || !fin?.dur || on.swings.some((s) => s.stage < 2 && (s.arc !== FM.normal || s.dur))) errors.push(`PBI-40c 締め技だけが大振り回転になっていない ${JSON.stringify(on.swings.map((s) => [s.stage, s.arc, s.dur]))}`);
    // OFF の同 tick 撮影: 同じ連打で ON の撮影と同じ tick に止める（OFF は通常の振り・倍率 1）
    await sp.goto(`${pathToFileURL(html).href}?hitStreak=0&hitFeedback=1&uiCombo=1&fixedClock=1`);
    const offShot = await press('offShot', 0, on.tick);
    const oc = offShot.swings.at(-1);
    await shotLabel(sp, `hitStreak OFF 同 tick（tick ${offShot.tick}）通常の振り\n回転 ${oc?.arc}°  軌跡 x${oc?.trail}  ノックバック x${oc?.kb}  ダメージ x${oc?.dmg}\nノックバック実距離（ヒット+${KB_TICKS}t） ${kOff}m`);
    await sp.screenshot({ path: resolve(root, 'screenshots/smoke-hit-streak-off.png') });
    if (offShot.tick !== on.tick || offShot.swings.some((s) => s.arc !== FM.normal || s.dur)) errors.push(`PBI-40c OFF の同 tick 撮影がずれたか振りが通常でない ${offShot.tick}/${on.tick} ${JSON.stringify(offShot.swings.map((s) => s.arc))}`);
    // OFF: 同じ連打で段階 0・倍率 1・帯の幅は ON の段階 0 と同じ・ダメージは素のまま
    await sp.goto(`${pathToFileURL(html).href}?hitStreak=0&hitFeedback=1&uiCombo=1&fixedClock=1`);
    const off = await press('off', on.swings.length);
    const offBad = off.swings.filter((s) => s.arc !== FM.normal || s.dur || s.stage !== 0 || s.trail !== 1 || s.kb !== 1 || s.dmg !== 1 || s.range !== 1 || (s.band > 0 && s.band !== s0?.band) || (s.hits > 0 && s.dmgSeen !== s.base));
    if (off.timeout || off.finishers !== 0 || offBad.length) errors.push(`PBI-40b hitStreak OFF で以前と違う ${JSON.stringify({ timeout: off.timeout, finishers: off.finishers, bad: offBad.slice(0, 2) })}`);
    const fmt = (s) => (s ? `count=${s.count} trail x${s.trail} band=${s.band}m kb x${s.kb} dmg x${s.dmg} (${s.dmgSeen}/${s.base}) range x${s.range}` : 'none');
    console.log(`smoke: PBI-40b hitStreak ON stages ${stages.join('')} | stage0 ${fmt(s0)} | stage1 ${fmt(s1)} | stage2(finisher) ${fmt(s2)} | break after ${brk.ticksAfterLastHit} ticks -> stage ${brk.stage} | OFF ${off.swings.length} swings stage max ${Math.max(...off.swings.map((s) => s.stage))} band ${off.swings.map((s) => s.band).filter((b) => b > 0)[0]}m -> screenshots/smoke-hit-streak.png`);
    console.log(`smoke: PBI-40c hitStreak knockback distance (+${KB_TICKS} ticks after hit) stage0 ${k0}m stage1 ${k1}m (x${(k1 / k0).toFixed(2)}) stage2 ${k2}m (x${(k2 / k0).toFixed(2)}) | finisher arc ${fin?.arc}deg (normal ${firstOn(0)?.arc}deg) override=${fin?.dur} | OFF same tick ${offShot.tick}: arc ${oc?.arc}deg kb ${kOff}m (hit tick ${kb.map((r) => r.hitTick).join('/')} +${KB_TICKS}) -> screenshots/smoke-hit-streak.png, smoke-hit-streak-off.png`);
    await sp.close();
  });
  // PBI-46: 層 spearCharge（tick 送り。smokeHold で押下の tick を固定）。槍で地面（右半分の攻撃域より上）を長押し → その点へ突進し、進路の敵 2 体を左右へ弾く。
  // 進路の外の敵 1 体は弾かない。OFF は同じ押下が従来どおり攻撃になり突進しない（同 tick スクショ）。PC の右クリック長押し + scDist/scKnock の URL、キー K の長押し（向き x 最大距離）、地面の短いタップ = 通常攻撃
  T(async () => {
    const sp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    sp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(spearCharge): ${m.text()}`); });
    sp.on('pageerror', (e) => errors.push(`pageerror(spearCharge): ${e.message}`));
    const START = 10; const KB_TICKS = 12; const MAX_TICKS = 400;
    // kind: touch / mouse（右ボタン）/ key（K）。holdTicks = 押してから離すまで（-1 = 突撃が出たら離す）。stopTick = その tick で止める（-1 = 突撃の終わり + KB_TICKS）
    const run = (q, kind, holdTicks, stopTick = -1) => sp.goto(`${pathToFileURL(html).href}?weapon=spear&hitFeedback=1&hitReaction=1&fixedClock=1&smokeHold=1&${q}`).then(() => sp.evaluate(({ kind, holdTicks, stopTick, START, KB_TICKS, MAX_TICKS }) => new Promise((res) => {
      const g = window.__gfl; const sc = window.__spearCharge; const P = window.__player.position; const E = window.__enemies; const cam = window.__camera;
      const cv = document.querySelector('canvas');
      // 狙う地面の点（画面右上の地面）と進路の敵の配置: 進路の左 0.4m・右 0.4m に 1 体ずつ、進路から 2m 横に 1 体（弾かない）、残りは遠く
      const tx = P.x + 5; const tz = P.z - 1; const len = Math.hypot(tx - P.x, tz - P.z);
      const dx = (tx - P.x) / len; const dz = (tz - P.z) / len; const nx = dz; const nz = -dx;
      const at = (a, l) => [P.x + dx * a + nx * l, P.z + dz * a + nz * l];
      const place = [at(2, 0.4), at(3.5, -0.4), at(2.5, 2)];
      E.forEach((e, i) => { const q = place[i] ?? [P.x + 40 + i * 5, P.z + 40]; e.root.position.set(q[0], e.root.position.y, q[1]); });
      const lat0 = E.slice(0, 3).map((e) => (e.root.position.x - P.x) * nx + (e.root.position.z - P.z) * nz);
      cam.updateMatrixWorld(); // PBI-65: 読み込み後の最初の描画より先に来ると行列が未更新で、押す点がずれる
      const v = new window.__player.position.constructor(tx, 0, tz).project(cam); const r = cv.getBoundingClientRect();
      const cx = r.left + ((v.x + 1) / 2) * r.width; const cy = r.top + ((1 - v.y) / 2) * r.height;
      const ptr = (type) => (type === 'pointerdown' ? cv : window).dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: kind === 'mouse' ? 'mouse' : 'touch', button: kind === 'mouse' ? 2 : 0, clientX: cx, clientY: cy, bubbles: true }));
      const down = () => (kind === 'key' ? window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyK' })) : ptr('pointerdown'));
      const up = () => (kind === 'key' ? window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyK' })) : ptr('pointerup'));
      const p0 = { x: P.x, z: P.z }; const sw0 = g.swings; const h0 = g.hits; const hs0 = window.__hitStreak.count; let pressed = false; let released = false; let firedTick = -1; let endTick = -1; let lastTick = -1;
      const out = (extra) => {
        const lat = E.slice(0, 3).map((e, i) => +(((e.root.position.x - p0.x) * nx + (e.root.position.z - p0.z) * nz) - lat0[i]).toFixed(3));
        return { tick: g.tick, firedTick, endTick, screen: [Math.round(cx), Math.round(cy)], charges: sc.charges, traveled: +sc.traveled.toFixed(3), planned: +sc.planned.toFixed(3), knocked: sc.knocked, aimed: sc.aimedAtPoint,
          sides: [...sc.sides.entries()].map(([id, s]) => [E.findIndex((e) => e.id === id), s]), lat, moved: +Math.hypot(P.x - p0.x, P.z - p0.z).toFixed(3), swings: g.swings - sw0,
          hits: g.hits - h0, hs: window.__hitStreak.count - hs0, hsOn: window.__layers.isOn('hitStreak'), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', dmg: g.lastHitDamage, ...extra };
      };
      const f = () => {
        if (g.tick !== lastTick) {
          lastTick = g.tick;
          if (!pressed && g.tick >= START) { pressed = true; down(); }
          if (pressed && firedTick < 0 && sc.charges > 0) firedTick = g.tick;
          if (pressed && !released && ((holdTicks >= 0 && g.tick >= START + holdTicks) || (holdTicks < 0 && firedTick >= 0))) { released = true; up(); }
          if (firedTick >= 0 && endTick < 0 && !sc.charging) endTick = g.tick;
          if ((stopTick >= 0 && g.tick >= stopTick) || (stopTick < 0 && endTick >= 0 && g.tick >= endTick + KB_TICKS)) { g.simPaused = true; g.freezeFx = true; return res(out({})); }
          if (g.tick > MAX_TICKS) { if (!released) up(); return res(out({ timeout: true })); }
        }
        window.__smokeRaf(f);
      };
      f();
    }), { kind, holdTicks, stopTick, START, KB_TICKS, MAX_TICKS }));
    const on = await run('spearCharge=1&hitStreak=1', 'touch', -1);
    const lay = await sp.evaluate(() => ({ on: window.__layers.isOn('spearCharge'), inGroup: !!document.querySelector('[data-panel="layersWeapon"] [data-layer="spearCharge"]') }));
    await shotLabel(sp, `spearCharge ON 地面長押し → 突撃（tick ${on.tick}）\n到達 ${on.traveled}m / 予定 ${on.planned}m  弾いた敵 ${on.knocked} 体（左右 ${on.sides.map((s) => (s[1] > 0 ? '左' : '右')).join('・')}）\n横ずれ 左の敵 ${on.lat[0]}m  右の敵 ${on.lat[1]}m  進路外 ${on.lat[2]}m`);
    await sp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge.png') });
    const off = await run('spearCharge=0', 'touch', on.firedTick - START, on.tick);
    await shotLabel(sp, `spearCharge OFF 同じ押下・同 tick（tick ${off.tick}）\n突撃 ${off.charges}  移動 ${off.moved}m  振り ${off.swings}（従来の攻撃）\n横ずれ ${off.lat.join(' / ')}m`);
    await sp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-off.png') });
    const ms = await run('spearCharge=1&scDist=2&scKnock=12', 'mouse', -1);
    const ky = await run('spearCharge=1', 'key', -1);
    const tap = await run('spearCharge=1', 'touch', 3, START + 40);
    const SC = { maxDist: 6, side: [1, -1] };
    const want = +Math.min(Math.hypot(5, 1), SC.maxDist).toFixed(3);
    if (!lay.on || !lay.inGroup) errors.push(`PBI-46 spearCharge が URL で ON にならないか武器系グループにない ${JSON.stringify(lay)}`);
    if (on.timeout || on.charges !== 1 || !on.aimed || Math.abs(on.traveled - want) > 0.01 || Math.abs(on.moved - want) > 0.05) errors.push(`PBI-46 長押しした点まで突進しない（予定 ${want}m） ${JSON.stringify(on)}`);
    if (on.knocked !== 2 || JSON.stringify(on.sides.sort()) !== JSON.stringify([[0, SC.side[0]], [1, SC.side[1]]]) || !(on.lat[0] > 0.5 && on.lat[1] < -0.5) || Math.abs(on.lat[2]) > 0.001) errors.push(`PBI-46 進路の敵が左右へ弾かれない/進路外を弾いた ${JSON.stringify(on)}`);
    if (off.charges !== 0 || !(off.moved < want / 2) || off.swings < 1 || off.tick !== on.tick) errors.push(`PBI-46 spearCharge OFF で従来（押下 = 攻撃・突進なし）と違う ${JSON.stringify(off)}`);
    if (ms.timeout || ms.charges !== 1 || !ms.aimed || Math.abs(ms.traveled - 2) > 0.01 || ms.knocked !== 1) errors.push(`PBI-46 右クリック長押し + scDist=2 で 2m 突進しない ${JSON.stringify(ms)}`);
    if (ky.timeout || ky.charges !== 1 || ky.aimed || Math.abs(ky.traveled - SC.maxDist) > 0.01) errors.push(`PBI-46 K 長押しで向き x 最大距離に突進しない ${JSON.stringify(ky)}`);
    if (tap.charges !== 0 || tap.swings < 1) errors.push(`PBI-46 地面の短いタップが通常の攻撃にならない ${JSON.stringify(tap)}`);
    // PBI-58: 弾いた敵 1 体につき 1 ヒット（ヒット数・HUD・hitStreak・ダメージ）
    if (!on.hsOn || on.hits !== on.knocked || on.hs !== on.knocked || on.hud !== `hits: ${on.hits}` || !(on.dmg > 0)) errors.push(`PBI-58 槍の突撃の hits が弾いた敵数と違う ${JSON.stringify(on)}`);
    console.log(`smoke: PBI-58 spearCharge hits ${on.hits} (knocked ${on.knocked}) hitStreak +${on.hs} (layer ${on.hsOn}) HUD "${on.hud}" dmg ${on.dmg} | OFF hits ${off.hits}`);
    console.log(`smoke: PBI-46 spearCharge ON touch hold ${on.firedTick - START}t -> reach ${on.traveled}m (planned ${on.planned}m, moved ${on.moved}m) knocked ${on.knocked} sides ${JSON.stringify(on.sides)} lateral ${on.lat.join('/')}m | OFF same tick ${off.tick}: charges ${off.charges} moved ${off.moved}m swings ${off.swings} | mouse-right scDist=2 scKnock=12 reach ${ms.traveled}m knocked ${ms.knocked} lat ${ms.lat[0]}m | key K reach ${ky.traveled}m aimed=${ky.aimed} | ground tap swings ${tap.swings} charges ${tap.charges} -> screenshots/smoke-spear-charge.png, smoke-spear-charge-off.png`);
    await sp.close();
  });
  // PBI-46b: 槍の突撃の見せ方（部品 chargeStance / chargeDust）。390px・tick 送りで、地面長押し → 突撃が出てから FX_TICKS 後の同 tick に止めて撮る。
  // ON: 構え（穂先が下がり握りより低い・体の前）・足元の土煙・通り道の軌跡が見える。部品 OFF: 何も出ない（S026 と同じ見た目）で突撃は同じ。
  // scFxStrength / scFxPitch の URL で強さ・角度が変わる。大剣の突撃（skewer）には出ない
  T(async () => {
    const fp = await browser.newPage({ viewport: { width: 390, height: 844 } });
    fp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(spearChargeFx): ${m.text()}`); });
    fp.on('pageerror', (e) => errors.push(`pageerror(spearChargeFx): ${e.message}`));
    const START = 10; const FX_TICKS = 8; const MAX_TICKS = 300;
    const run = (q, gs = false) => fp.goto(`${pathToFileURL(html).href}?hitFeedback=1&hitReaction=1&fixedClock=1&smokeHold=1&${q}`).then(() => fp.evaluate(({ gs, START, FX_TICKS, MAX_TICKS }) => new Promise((res) => {
      const g = window.__gfl; const sc = gs ? window.__greatswordCharge : window.__spearCharge; const fx = window.__spearChargeFx; const P = window.__player.position; const cam = window.__camera;
      window.__enemies.forEach((e, i) => e.root.position.set(P.x - 30 - i * 4, e.root.position.y, P.z + 30));
      const cv = document.querySelector('canvas'); const r = cv.getBoundingClientRect();
      const cx = r.left + r.width * 0.78; const cy = r.top + r.height * 0.3;
      const ptr = (type) => (type === 'pointerdown' ? cv : window).dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', button: 0, clientX: cx, clientY: cy, bubbles: true }));
      cam.updateMatrixWorld(); // PBI-65: 同上
      const scr = (p) => { const v = p.clone().project(cam); return [Math.round(r.left + (v.x + 1) / 2 * r.width), Math.round(r.top + (1 - v.y) / 2 * r.height)]; };
      let pressed = false; let released = false; let firedTick = -1; let lastTick = -1;
      const f = () => {
        if (g.tick !== lastTick) {
          lastTick = g.tick;
          if (!pressed && g.tick >= START) { pressed = true; ptr('pointerdown'); }
          if (pressed && firedTick < 0 && sc.charges > 0) firedTick = g.tick;
          if (firedTick >= 0 && !released) { released = true; ptr('pointerup'); }
          if (firedTick >= 0 && g.tick >= firedTick + FX_TICKS) {
            g.simPaused = true; g.freezeFx = true;
            const a = sc.angle; const t = fx.tipPos;
            const fwd = (t.x - P.x) * Math.cos(a) - (t.z - P.z) * Math.sin(a);
            return res({ tick: g.tick, firedTick, charging: sc.charging, traveled: +sc.traveled.toFixed(3), pos: [+P.x.toFixed(3), +P.z.toFixed(3)],
              pitch: fx.stancePitch, tipY: +t.y.toFixed(3), tipFwd: +fwd.toFixed(3), tipScr: fx.stancePitch ? scr(t) : null, bodyScr: scr(P),
              dust: fx.dustCount, dustA: +fx.dustMaxAlpha.toFixed(3), streak: +fx.streakLength.toFixed(3), streakA: +fx.streakAlpha.toFixed(3), any: fx.anyVisible,
              rearA: +fx.streakRearAlpha.toFixed(3), frontA: +fx.streakFrontAlpha.toFixed(3) });
          }
          if (g.tick > MAX_TICKS) return res({ timeout: true, charges: sc.charges });
        }
        window.__smokeRaf(f);
      };
      f();
    }), { gs, START, FX_TICKS, MAX_TICKS }));
    const str = (o) => `tick ${o.tick} 突撃 ${o.charging ? '中' : '外'} ${o.traveled}m | 構え 穂先の下げ ${o.pitch}° 穂先の高さ ${o.tipY}m 前 ${o.tipFwd}m | 土煙 ${o.dust} 個 (不透明度 ${o.dustA}) 軌跡 ${o.streak}m (${o.streakA} 後ろ ${o.rearA} 前 ${o.frontA})`;
    const label = (title, o) => shotLabel(fp, `${title}\ntick ${o.tick}（突撃 +${o.tick - o.firedTick}t） 到達 ${o.traveled}m\n構え: 穂先の下げ ${o.pitch}° 穂先の高さ ${o.tipY}m 体の前 ${o.tipFwd}m\n土煙 ${o.dust} 個 不透明度 ${o.dustA}  軌跡 ${o.streak}m 不透明度 ${o.streakA}\n軌跡の不透明度 後ろ ${o.rearA} → 前 ${o.frontA}（PBI-47b streakFade）`);
    const on = await run('weapon=spear&spearCharge=1');
    if (!on.timeout) { await label('PBI-46b 槍突撃の見せ方 ON', on); await fp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-fx-on-390.png') }); }
    const shotOn = on.timeout ? null : await fp.screenshot();
    const off = await run('weapon=spear&spearCharge=1&chargeStance=0&chargeDust=0');
    if (!off.timeout) { await label('PBI-46b 部品 OFF（chargeStance=0 chargeDust=0）同 tick', off); await fp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-fx-off-390.png') }); }
    const shotOff = off.timeout ? null : await fp.screenshot();
    const sl = await run('weapon=spear&spearCharge=1&scFxStrength=2&scFxPitch=20');
    // PBI-47b: 部品 streakFade OFF = S027 の一様な帯（後ろ = 前）。scStreakFade で後ろの濃さが上がる
    const nf = await run('weapon=spear&spearCharge=1&streakFade=0');
    if (!nf.timeout) { await label('PBI-47b 部品 streakFade OFF（S027 の一様な帯）同 tick', nf); await fp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-fade-off-390.png') }); }
    const sf = await run('weapon=spear&spearCharge=1&scStreakFade=0.5');
    console.log(`smoke: PBI-47b spear streak fade ON rear ${on.rearA} -> front ${on.frontA} | streakFade=0 rear ${nf.rearA} front ${nf.frontA} | scStreakFade=0.5 rear ${sf.rearA} front ${sf.frontA}`);
    if (on.timeout || !(on.rearA < on.frontA * 0.2) || Math.abs(on.frontA - on.streakA) > 0.001) errors.push(`PBI-47b 槍の軌跡が後ろほど薄くない ${JSON.stringify(on)}`);
    if (nf.timeout || nf.rearA !== nf.frontA || nf.streakA !== on.streakA || nf.tick !== on.tick || !nf.any) errors.push(`PBI-47b streakFade OFF で S027 の一様な帯にならない ${JSON.stringify(nf)}`);
    if (sf.timeout || !(sf.rearA > on.rearA && sf.rearA < sf.frontA)) errors.push(`PBI-47b スライダー scStreakFade が効かない ${JSON.stringify(sf)}`);
    const gsr = await run('weapon=greatsword&greatswordCharge=1', true);
    console.log(`smoke: PBI-46b 390px ON ${str(on)} / 部品 OFF ${str(off)} / scFxStrength=2 scFxPitch=20 ${str(sl)} / 大剣突撃 fx=${gsr.any} -> screenshots/smoke-spear-charge-fx-{on,off}-390.png`);
    if (on.timeout || !on.charging || on.pitch !== 10 || !(on.tipY < 0.6 && on.tipY > 0) || !(on.tipFwd > 2) || !(on.dust >= 2) || !(on.dustA > 0) || !(Math.abs(on.streak - on.traveled) < 0.05) || !(on.streakA > 0)) errors.push(`PBI-46b 突撃中に構え・土煙・軌跡が見えない ${JSON.stringify(on)}`);
    if (off.timeout || off.any || off.pitch !== 0 || off.dust !== 0 || off.streak !== 0 || off.tick !== on.tick || off.traveled !== on.traveled || String(off.pos) !== String(on.pos)) errors.push(`PBI-46b 部品 OFF で見せ方が残る/突撃が ON と違う on=${JSON.stringify(on)} off=${JSON.stringify(off)}`);
    if (shotOn && shotOff && Buffer.compare(shotOn, shotOff) === 0) errors.push('PBI-46b ON と部品 OFF のスクショが同じ');
    if (sl.timeout || !(sl.pitch > on.pitch) || !(sl.tipY < on.tipY && sl.tipY >= 0.049) || !(sl.dustA > on.dustA) || !(sl.streakA > on.streakA) || sl.traveled !== on.traveled) errors.push(`PBI-46b スライダー scFxStrength/scFxPitch が効かない on=${JSON.stringify(on)} sl=${JSON.stringify(sl)}`);
    if (gsr.timeout || gsr.any) errors.push(`PBI-46b 大剣の突撃に槍の見せ方が出る ${JSON.stringify(gsr)}`);
    await fp.close();
  });
  // PBI-47: 層 greatswordCharge（tick 送り）。大剣で地面を長押し → その点へ突進し、進路の敵 2 体（横 0.4m と、槍の吸着幅 0.9m を超える 1.2m。押す点の近くは敵の拾い上げに取られるので 3m まで）を串刺しにして
  // 到達点まで運び、切り上げで打ち上げる。進路外（2.5m）の敵は動かない。OFF は同じ押下が従来どおり攻撃（同 tick）。空中で層 OFF → 重力で落ちて 2 tick 以上かけて着地（PBI-58）
  T(async () => {
    const gp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(greatswordCharge): ${m.text()}`); });
    gp.on('pageerror', (e) => errors.push(`pageerror(greatswordCharge): ${e.message}`));
    const START = 10; const AIR_TICKS = 20; const MAX_TICKS = 500;
    const run = (q, holdTicks, stopTick = -1) => gp.goto(`${pathToFileURL(html).href}?weapon=greatsword&hitFeedback=1&hitReaction=1&fixedClock=1&smokeHold=1&${q}`).then(() => gp.evaluate(({ holdTicks, stopTick, START, AIR_TICKS, MAX_TICKS }) => new Promise((res) => {
      const g = window.__gfl; const gc = window.__greatswordCharge; const P = window.__player.position; const E = window.__enemies; const cam = window.__camera;
      const cv = document.querySelector('canvas');
      const tx = P.x + 5; const tz = P.z - 1; const len = Math.hypot(tx - P.x, tz - P.z);
      const dx = (tx - P.x) / len; const dz = (tz - P.z) / len; const nx = dz; const nz = -dx;
      const at = (a, l) => [P.x + dx * a + nx * l, P.z + dz * a + nz * l];
      const place = [at(2, 0.4), at(3, -1.2), at(2.5, 2.5)];
      E.forEach((e, i) => { const q = place[i] ?? [P.x + 40 + i * 5, P.z + 40]; e.root.position.set(q[0], 0, q[1]); });
      const e0 = E.slice(0, 3).map((e) => ({ x: e.root.position.x, z: e.root.position.z }));
      cam.updateMatrixWorld(); // PBI-65: 読み込み後の最初の描画より先に来ると行列が未更新で、押す点がずれる
      const v = new window.__player.position.constructor(tx, 0, tz).project(cam); const r = cv.getBoundingClientRect();
      const cx = r.left + ((v.x + 1) / 2) * r.width; const cy = r.top + ((1 - v.y) / 2) * r.height;
      const ptr = (type) => (type === 'pointerdown' ? cv : window).dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', button: 0, clientX: cx, clientY: cy, bubbles: true }));
      const p0 = { x: P.x, z: P.z }; const sw0 = g.swings; const h0 = g.hits; const hs0 = window.__hitStreak.count; let pressed = false; let released = false; let firedTick = -1; let endTick = -1; let lastTick = -1;
      const out = (extra) => ({ tick: g.tick, firedTick, endTick, charges: gc.charges,
        hits: g.hits - h0, hs: window.__hitStreak.count - hs0, hsOn: window.__layers.isOn('hitStreak'), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', dmg: g.lastHitDamage, traveled: +gc.traveled.toFixed(3), carried: gc.carriedCount, launches: gc.launches,
        dist: [...gc.carriedDist.entries()].map(([id, d]) => [E.findIndex((e) => e.id === id), +d.toFixed(3)]).sort((a, b) => a[0] - b[0]),
        maxY: +gc.maxLaunchY.toFixed(3), y: E.slice(0, 3).map((e) => +e.root.position.y.toFixed(3)),
        moved: E.slice(0, 3).map((e, i) => +Math.hypot(e.root.position.x - e0[i].x, e.root.position.z - e0[i].z).toFixed(3)),
        pMoved: +Math.hypot(P.x - p0.x, P.z - p0.z).toFixed(3), swings: g.swings - sw0, ...extra });
      const f = () => {
        if (g.tick !== lastTick) {
          lastTick = g.tick;
          if (!pressed && g.tick >= START) { pressed = true; ptr('pointerdown'); }
          if (pressed && firedTick < 0 && gc.charges > 0) firedTick = g.tick;
          if (pressed && !released && ((holdTicks >= 0 && g.tick >= START + holdTicks) || (holdTicks < 0 && firedTick >= 0))) { released = true; ptr('pointerup'); }
          if (firedTick >= 0 && endTick < 0 && !gc.charging) endTick = g.tick;
          if ((stopTick >= 0 && g.tick >= stopTick) || (stopTick < 0 && endTick >= 0 && g.tick >= endTick + AIR_TICKS)) { g.simPaused = true; g.freezeFx = true; return res(out({})); }
          if (g.tick > MAX_TICKS) { if (!released) ptr('pointerup'); return res(out({ timeout: true })); }
        }
        window.__smokeRaf(f);
      };
      f();
    }), { holdTicks, stopTick, START, AIR_TICKS, MAX_TICKS }));
    const on = await run('greatswordCharge=1&hitStreak=1', -1);
    const lay = await gp.evaluate(() => ({ on: window.__layers.isOn('greatswordCharge'), inGroup: !!document.querySelector('[data-panel="layersWeapon"] [data-layer="greatswordCharge"]') }));
    await shotLabel(gp, `greatswordCharge ON 地面長押し → 突撃・串刺し・切り上げ（tick ${on.tick}）\n突進 ${on.traveled}m  運んだ敵 ${on.carried} 体  運んだ距離 ${on.dist.map((d) => d[1]).join(' / ')}m\n切り上げ最高点 ${on.maxY}m  今の高さ ${on.y.join(' / ')}m  進路外の移動 ${on.moved[2]}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-greatsword-charge.png') });
    // PBI-58: 空中で層 OFF → 1 tick ごとに読み、2 体とも着地（y = 0）するまでの tick 数を数える（S027 は 1 tick で y = 0）
    // PBI-59: OFF の直前に上向きの速さを持つ敵の数（rise0）、OFF + 1 tick 後の数（rise1 = 0）、OFF 後に y が OFF 時より上がった最大量（up <= 0）も読む
    const offMid = () => gp.evaluate(() => new Promise((res) => {
      const g = window.__gfl; const gc = window.__greatswordCharge; const E = window.__enemies; const t0 = g.tick; let last = t0; let y1 = null; let rise1 = -1; let up = -Infinity; const MAX = 200;
      const ys = () => E.slice(0, 2).map((e) => +e.root.position.y.toFixed(3));
      const yBefore = ys(); const rise0 = gc.rising; const carried0 = gc.carriedCount;
      window.__layers.set('greatswordCharge', false); g.freezeFx = false; g.simPaused = false;
      const f = () => {
        if (g.tick !== last) {
          last = g.tick;
          const y = ys();
          if (y1 === null) { y1 = y; rise1 = gc.rising; }
          up = Math.max(up, ...y.map((v, i) => +(v - yBefore[i]).toFixed(3)));
          if (y.every((v) => v === 0) || g.tick - t0 > MAX) { g.simPaused = true; g.freezeFx = true; return res({ yBefore, y1, y, fallTicks: g.tick - t0, rise0, rise1, up, carried0, on: window.__layers.isOn('greatswordCharge') }); }
        }
        window.__smokeRaf(f);
      };
      f();
    }));
    const offAir = await offMid();
    // PBI-59: 打ち上げ直後（上昇中）に OFF → 次 tick で上向きの速さ 0、その高さから落ちて着地。運び中（到達の 1 tick 前）に OFF → 宙に浮かず y = 0 のまま
    const riseRun = await run('greatswordCharge=1&hitStreak=1', -1, on.endTick + 12);
    const offRise = await offMid();
    const carryRun = await run('greatswordCharge=1&hitStreak=1', -1, on.endTick - 1);
    const offCarry = await offMid();
    const off = await run('greatswordCharge=0', on.firedTick - START, on.tick);
    await shotLabel(gp, `greatswordCharge OFF 同じ押下・同 tick（tick ${off.tick}）\n突撃 ${off.charges}  移動 ${off.pMoved}m  振り ${off.swings}（従来の攻撃）  敵の高さ ${off.y.join(' / ')}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-greatsword-charge-off.png') });
    const want = +Math.min(Math.hypot(5, 1), 6).toFixed(3);
    if (!lay.on || !lay.inGroup) errors.push(`PBI-47 greatswordCharge が URL で ON にならないか武器系グループにない ${JSON.stringify(lay)}`);
    if (on.timeout || on.charges !== 1 || Math.abs(on.traveled - want) > 0.01 || Math.abs(on.pMoved - want) > 0.05) errors.push(`PBI-47 長押しした点まで突進しない（予定 ${want}m） ${JSON.stringify(on)}`);
    if (on.carried !== 2 || on.dist.length !== 2 || !(on.dist[0][1] > 3 && on.dist[1][1] > 1.5) || on.launches !== 1 || !(on.maxY > 0.5) || !(on.y[0] > 0 && on.y[1] > 0) || on.moved[2] > 0.001 || on.y[2] !== 0) errors.push(`PBI-47 進路の敵 2 体が運ばれ切り上げで飛ばない/進路外が動いた ${JSON.stringify(on)}`);
    if (offRise.on || riseRun.launches !== 1 || !(offRise.rise0 > 0) || offRise.rise1 !== 0 || offRise.up > 0 || !(offRise.y1[0] < offRise.yBefore[0]) || offRise.y.some((y) => y !== 0) || !(offRise.fallTicks >= 2)) errors.push(`PBI-59 上昇中に層 OFF した敵が上がり続ける/落ちて着地しない ${JSON.stringify({ riseRun: { tick: riseRun.tick, launches: riseRun.launches }, offRise })}`);
    if (offCarry.on || carryRun.launches !== 0 || !(offCarry.carried0 > 0) || offCarry.up > 0 || offCarry.y1.some((y) => y !== 0) || offCarry.rise1 !== 0) errors.push(`PBI-59 運び中に層 OFF した敵が浮く/打ち上がる ${JSON.stringify({ carryRun: { tick: carryRun.tick, launches: carryRun.launches, carried: carryRun.carried }, offCarry })}`);
    console.log(`smoke: PBI-59 layer OFF while rising (launch +12t, tick ${riseRun.tick}) rising ${offRise.rise0} -> +1t ${offRise.rise1}, y ${offRise.yBefore.join('/')} -> +1t ${offRise.y1.join('/')} (max rise after OFF ${offRise.up}m) -> landed after ${offRise.fallTicks}t | OFF while carrying (tick ${carryRun.tick}, carried ${offCarry.carried0}) y ${offCarry.yBefore.join('/')} -> +1t ${offCarry.y1.join('/')} landed after ${offCarry.fallTicks}t`);
    if (offAir.on || !(offAir.yBefore[0] > 0) || offAir.y.some((y) => y !== 0) || !(offAir.fallTicks >= 2) || !(offAir.y1[0] > 0)) errors.push(`PBI-58 空中で層 OFF した敵が重力で落ちて着地しない（2 tick 以上） ${JSON.stringify(offAir)}`);
    if (!on.hsOn || on.hits !== on.carried * 2 || on.hs !== on.carried * 2 || on.hud !== `hits: ${on.hits}` || !(on.dmg > 0)) errors.push(`PBI-58 大剣の突撃の hits が敵数 x 2 と違う ${JSON.stringify(on)}`);
    if (off.charges !== 0 || !(off.pMoved < want / 2) || off.swings < 1 || off.tick !== on.tick || off.y.some((y) => y !== 0)) errors.push(`PBI-47 greatswordCharge OFF で従来（押下 = 攻撃・突進なし）と違う ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-47 greatswordCharge ON hold ${on.firedTick - START}t -> reach ${on.traveled}m (player moved ${on.pMoved}m) carried ${on.carried} enemies, carried dist ${JSON.stringify(on.dist)}m, launch maxY ${on.maxY}m (y@+${AIR_TICKS}t ${on.y.join('/')}), off-path moved ${on.moved[2]}m | PBI-58 hits ${on.hits} (carried ${on.carried} x2) hitStreak +${on.hs} (layer ${on.hsOn}) HUD "${on.hud}" dmg ${on.dmg} | layer OFF mid-air y ${offAir.yBefore.join('/')} -> +1t ${offAir.y1.join('/')} -> landed after ${offAir.fallTicks}t | OFF hits ${off.hits} | OFF same tick ${off.tick}: charges ${off.charges} moved ${off.pMoved}m swings ${off.swings} -> screenshots/smoke-greatsword-charge.png, smoke-greatsword-charge-off.png`);
    await gp.close();
  });
  // PBI-47b: 大剣の突撃の見せ方（部品 gcUpperArc / gcAirMark / gcLaunchLift）。390px・tick 送りで、切り上げ（突撃の終わり）から SHOT_TICKS 後の同 tick に止めて撮る。
  // ON: 縦の弧・影と高さ線が見え、打ち上げの最高点 = launchHeight。部品 OFF: 何も出ず、打ち上げは S027（初速 launchUp）。gcLaunchH / gcLaunchStop で高さ・切り上げのヒットストップが変わる。
  // ヒット数は PBI-58 のまま（2 体 x 2 = 4）。撮った後に再開して着地まで進め、最高点と切り上げのヒットストップ step（stoppedSteps の増分）を読む
  T(async () => {
    const gp = await browser.newPage({ viewport: { width: 390, height: 844 } });
    gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(greatswordChargeFx): ${m.text()}`); });
    gp.on('pageerror', (e) => errors.push(`pageerror(greatswordChargeFx): ${e.message}`));
    const START = 10; const SHOT_TICKS = 18; const MAX_TICKS = 500;
    const run = (q, deep = false) => gp.goto(`${pathToFileURL(html).href}?weapon=greatsword&greatswordCharge=1&hitStreak=1&hitFeedback=1&hitReaction=1&fixedClock=1&smokeHold=1&${q}`).then(() => gp.evaluate(({ START, SHOT_TICKS, MAX_TICKS, deep }) => new Promise((res) => {
      const g = window.__gfl; const gc = window.__greatswordCharge; const fx = window.__greatswordChargeFx; const P = window.__player.position; const E = window.__enemies; const cam = window.__camera;
      const cv = document.querySelector('canvas'); const r = cv.getBoundingClientRect();
      // 横向きの突撃なら縦の弧が正面から見える。390px は横が狭いので、プレイヤーを左へ寄せてから右やや奥の地面（画面の右半分・攻撃域より上）を押す
      // PBI-59 deep: 奥向き（画面の上へ）。押す点が画面の右半分に来るようプレイヤーを右へ、軌跡がラベルに隠れないよう手前へ寄せ、同じ距離だけ奥（-Z）を押す
      if (deep) { P.x += 0.8; P.z += 2; } else P.x -= 2;
      const tx = deep ? P.x : P.x + 2.8; const tz = deep ? P.z - Math.hypot(2.8, 0.6) : P.z - 0.6;
      cam.updateMatrixWorld(); // PBI-65: 読み込み後の最初の描画より先に来ると行列が未更新で、押す点がずれる
      const v = new P.constructor(tx, 0, tz).project(cam); const cx = r.left + ((v.x + 1) / 2) * r.width; const cy = r.top + ((1 - v.y) / 2) * r.height;
      const len = Math.hypot(tx - P.x, tz - P.z);
      const dx = (tx - P.x) / len; const dz = (tz - P.z) / len; const nx = dz; const nz = -dx;
      const at = (a, l) => [P.x + dx * a + nx * l, P.z + dz * a + nz * l];
      // 押す瞬間は敵を遠ざけておく（押した点の近くの敵は拾い上げ = 通常攻撃に取られる）。押した後に進路の 2 体を置く
      const place = [at(1.6, 0.3), at(2.4, -0.6)];
      E.forEach((e, i) => e.root.position.set(P.x - 30 - i * 4, 0, P.z + 30));
      const placeOnPath = () => E.forEach((e, i) => { if (place[i]) e.root.position.set(place[i][0], 0, place[i][1]); });
      const ptr = (type) => (type === 'pointerdown' ? cv : window).dispatchEvent(new PointerEvent(type, { pointerId: 9, pointerType: 'touch', button: 0, clientX: cx, clientY: cy, bubbles: true }));
      const h0 = g.hits; let pressed = false; let released = false; let firedTick = -1; let endTick = -1; let lastTick = -1; let stop0 = 0;
      const f = () => {
        if (g.tick !== lastTick) {
          lastTick = g.tick;
          if (!pressed && g.tick >= START) { pressed = true; ptr('pointerdown'); placeOnPath(); }
          if (pressed && firedTick < 0 && gc.charges > 0) firedTick = g.tick;
          if (firedTick >= 0 && !released) { released = true; ptr('pointerup'); }
          if (firedTick >= 0 && endTick < 0 && !gc.charging) { endTick = g.tick; stop0 = g.stoppedSteps; }
          if (endTick >= 0 && g.tick >= endTick + SHOT_TICKS) {
            g.simPaused = true; g.freezeFx = true;
            // PBI-59: 縦の軌跡（弧）の頂点を画面へ投影し、見かけの幅・高さ (CSS px) を測る
            const am = fx.arcMesh; am.updateWorldMatrix(true, false); const ap = am.geometry.attributes.position; const w = new P.constructor();
            let x0 = Infinity; let x1 = -Infinity; let y0 = Infinity; let y1 = -Infinity;
            for (let i = 0; i < ap.count; i++) { w.fromBufferAttribute(ap, i).applyMatrix4(am.matrixWorld).project(cam); const sx = ((w.x + 1) / 2) * r.width; const sy = ((1 - w.y) / 2) * r.height; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); }
            return res({ tick: g.tick, endTick, stop0, arcW: +(x1 - x0).toFixed(1), arcH: +(y1 - y0).toFixed(1), dir: [+dx.toFixed(3), +dz.toFixed(3)], press: [Math.round(cx), Math.round(cy)], launches: gc.launches, carried: gc.carriedCount, hits: g.hits - h0, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '',
              y: E.slice(0, 2).map((e) => +e.root.position.y.toFixed(3)), vy: +gc.lastLaunchVy.toFixed(3),
              arcA: +fx.arcAlpha.toFixed(3), arcTop: +fx.arcTopY.toFixed(3), marks: fx.markCount, markTop: +fx.markTopY.toFixed(3), shadowR: +fx.shadowMinR.toFixed(3), any: fx.anyVisible });
          }
          if (g.tick > MAX_TICKS) return res({ timeout: true, charges: gc.charges, endTick });
        }
        window.__smokeRaf(f);
      };
      f();
    }), { START, SHOT_TICKS, MAX_TICKS, deep }));
    // 撮った後: 再開して 2 体とも着地するまで進め、最高点と切り上げ後に止めた step 数を読む
    const land = (o) => gp.evaluate((stop0) => new Promise((res) => {
      const g = window.__gfl; const gc = window.__greatswordCharge; const E = window.__enemies; const t0 = g.tick; let last = t0;
      g.simPaused = false; g.freezeFx = false;
      const f = () => {
        if (g.tick !== last) {
          last = g.tick;
          if (E.slice(0, 2).every((e) => e.root.position.y === 0) || g.tick - t0 > 300) { g.simPaused = true; g.freezeFx = true; return res({ peak: +gc.maxLaunchY.toFixed(3), stop: g.stoppedSteps - stop0, lastStop: gc.lastLaunchStop }); }
        }
        window.__smokeRaf(f);
      };
      f();
    }), o.stop0);
    const shot = async (q, title, file, deep = false) => {
      const o = await run(q, deep);
      if (!o.timeout) {
        await shotLabel(gp, `${title}\ntick ${o.tick}（切り上げ +${o.tick - o.endTick}t）初速 ${o.vy}m/s\n敵の高さ ${o.y.join(' / ')}m  影/高さ線 ${o.marks} 本 (最高 ${o.markTop}m 影 r ${o.shadowR}m)\n縦の軌跡 上端 ${o.arcTop}m 不透明度 ${o.arcA}  hits ${o.hits}\n縦の軌跡の見かけ 幅 ${o.arcW}px 高さ ${o.arcH}px（向き ${o.dir.join(', ')}）`);
        await gp.screenshot({ path: resolve(root, `screenshots/${file}`) });
        Object.assign(o, await land(o));
      }
      return o;
    };
    const on = await shot('', 'PBI-47b 大剣突撃 切り上げの見せ方 ON', 'smoke-greatsword-charge-fx-on-390.png');
    const off = await shot('gcUpperArc=0&gcAirMark=0&gcLaunchLift=0', 'PBI-47b 部品 OFF（S027）同 tick', 'smoke-greatsword-charge-fx-off-390.png');
    const sl = await shot('gcLaunchH=3.5&gcLaunchStop=16', 'PBI-47b gcLaunchH=3.5 gcLaunchStop=16', 'smoke-greatsword-charge-fx-slider-390.png');
    // PBI-59: 奥向きの突撃（同 tick・390px）。既定は幅が横向きの半分以上。gcArcFacing=0 は S028（突撃の向きのまま = 細い）
    const deep = await shot('', 'PBI-59 奥向きの突撃 縦の軌跡（向き補正 ON）', 'smoke-greatsword-charge-fx-deep-390.png', true);
    const deep0 = await shot('gcArcFacing=0', 'PBI-59 奥向き gcArcFacing=0（S028 の向き）', 'smoke-greatsword-charge-fx-deep-s028-390.png', true);
    const str = (o) => `tick ${o.tick} vy ${o.vy} y ${o.y?.join('/')} peak ${o.peak}m launchStop ${o.stop} (req ${o.lastStop}) hits ${o.hits} "${o.hud}" | arc top ${o.arcTop}m a ${o.arcA} | marks ${o.marks} top ${o.markTop}m shadow r ${o.shadowR}`;
    console.log(`smoke: PBI-47b 390px ON ${str(on)} / 部品 OFF ${str(off)} / gcLaunchH=3.5 gcLaunchStop=16 ${str(sl)} -> screenshots/smoke-greatsword-charge-fx-{on,off,slider}-390.png`);
    if (on.timeout || on.launches !== 1 || on.carried !== 2 || on.hits !== 4 || on.hud !== 'hits: 4' || !(on.arcA > 0.2) || !(on.arcTop > 2) || on.marks !== 2 || !(on.markTop > 0.5) || !(Math.abs(on.peak - 2.2) < 0.01) || on.stop !== 8) errors.push(`PBI-47b 切り上げの軌跡・影/高さ線・打ち上げ高さ 2.2m・ヒットストップ 8 が出ない ${JSON.stringify(on)}`);
    if (off.timeout || off.any || off.arcA !== 0 || off.marks !== 0 || off.vy !== 7 || off.tick !== on.tick || off.hits !== 4 || off.stop !== 8 || !(off.peak < 1.3)) errors.push(`PBI-47b 部品 OFF で S027 の見た目・高さ（初速 7）にならない ${JSON.stringify(off)}`);
    if (sl.timeout || !(Math.abs(sl.peak - 3.5) < 0.01) || sl.stop !== 16 || sl.lastStop !== 16 || sl.hits !== 4 || !(sl.vy > on.vy)) errors.push(`PBI-47b スライダー gcLaunchH/gcLaunchStop が効かない ${JSON.stringify(sl)}`);
    console.log(`smoke: PBI-59 390px arc apparent width side ${on.arcW}px (h ${on.arcH}) / deep ${deep.arcW}px (h ${deep.arcH}, ratio ${(deep.arcW / on.arcW).toFixed(2)}) / deep gcArcFacing=0 (S028) ${deep0.arcW}px | tick side ${on.tick} deep ${deep.tick} hits ${deep.hits} "${deep.hud}" -> screenshots/smoke-greatsword-charge-fx-deep{,-s028}-390.png`);
    if (deep.timeout || deep0.timeout || deep.launches !== 1 || deep.carried !== 2 || deep.hits !== 4 || deep.hud !== 'hits: 4' || !(deep.arcA > 0.2) || deep.tick !== on.tick || !(deep.arcW >= on.arcW / 2) || !(deep0.arcW < deep.arcW)) errors.push(`PBI-59 奥向きの突撃で縦の軌跡の幅が横向きの半分未満 ${JSON.stringify({ side: on.arcW, deep, deep0: deep0.arcW })}`);
    await gp.close();
  });
  // PBI-52 (4)(5): パリィの窓（正直な窓 + 嘘の手前上乗せ）を URL とスライダーで変えると窓の tick 数が変わる。
  // 実被弾のヒットストップ step 数（gfHurtHitStop。層 guardFx）を URL で変えると、敵の攻撃が当たった時の停止 step 数が変わる（固定クロック・tick 固定）
  T(async () => {
    const sp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    sp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(sliders52): ${m.text()}`); });
    sp.on('pageerror', (e) => errors.push(`pageerror(sliders52): ${e.message}`));
    const win = async (q) => {
      await sp.goto(`${pathToFileURL(html).href}?defense=1&parry=1&fixedClock=1${q}`);
      await sp.waitForFunction(() => window.__gfl.tick > 2, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
      return sp.evaluate(() => window.__gfl.parryWindow);
    };
    const wDef = await win('');
    const wUrl = await win('&pyWindow=0.2&pyEarly=0.1');
    const wSl = await sp.evaluate(async () => {
      const i = document.querySelector('input[data-tuning="pyEarly"]'); i.value = '0.3'; i.dispatchEvent(new Event('input'));
      const t = window.__gfl.tick;
      await new Promise((res) => { const f = () => (window.__gfl.tick > t + 1 ? res() : (window.__smokeRaf || requestAnimationFrame)(f)); f(); });
      return { w: window.__gfl.parryWindow, q: window.__urlState.query() };
    });
    const wantT = (sec) => Math.ceil(sec * 60 - 1e-6);
    if (wDef !== wantT(0.2) || wUrl !== wantT(0.3) || wSl.w !== wantT(0.5) || !wSl.q.includes('pyEarly=0.3')) errors.push(`PBI-52 パリィの窓がスライダー/URL で変わらない ${JSON.stringify({ wDef, wUrl, wSl })}`);
    const hs = async (q) => {
      await sp.goto(`${pathToFileURL(html).href}?enemyAI=1&playerHurt=1&guardFx=1&fixedClock=1${q}`);
      return sp.evaluate(() => new Promise((res) => {
        const t0 = performance.now(); let at = -1; let s0 = 0;
        const f = () => {
          const g = window.__gfl;
          if (at < 0 && g.hurtCount > 0) { at = g.hurtTick; s0 = g.stoppedSteps; }
          if (at >= 0 && g.tick >= at + 20) return res({ hurtTick: at, stopped: g.stoppedSteps, first: s0 });
          if (performance.now() - t0 > 10000) return res({ timeout: true });
          (window.__smokeRaf || requestAnimationFrame)(f);
        };
        f();
      }));
    };
    const hDef = await hs('');
    const h8 = await hs('&gfHurtHitStop=8');
    const h0 = await hs('&gfHurtHitStop=0');
    if (hDef.timeout || h8.timeout || h0.timeout || hDef.stopped !== 4 || h8.stopped !== 8 || h0.stopped !== 0) errors.push(`PBI-52 実被弾のヒットストップがスライダー gfHurtHitStop で変わらない ${JSON.stringify({ hDef, h8, h0 })}`);
    console.log(`smoke: PBI-52 parry window ticks default=${wDef} | URL pyWindow=0.2 pyEarly=0.1 -> ${wUrl} | slider pyEarly=0.3 -> ${wSl.w} (query ${wSl.q}) | hurt hitStop steps default=${hDef.stopped} gfHurtHitStop=8 -> ${h8.stopped} =0 -> ${h0.stopped} (hurtTick ${hDef.hurtTick}/${h8.hurtTick}/${h0.hurtTick})`);
    await sp.close();
  });
  // PBI-51: 層 guardFx（受けの手応え）。4 種（弾き・ジャスト回避・パリィ・吸収）を実戦で起こし、受けた tick + FXT で止めて
  // 発音要求数・火花数・表示中の火花・閃光を測る（tick 固定）。ON = 各 1 回・火花 = GUARD_FX の数、OFF = 0（受けの結果は同じ）。
  // 弾きは同 tick の ON/OFF スクショ 2 枚。実被弾: ジャスト回避のスロー中に敵の攻撃が実際に当たる → ヒットストップ中はスロー時計停止
  T(async () => {
    const fp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り（旧: 実時間で、予兆を拾う tick が揺れ得た）
    fp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(guardFx): ${m.text()}`); });
    fp.on('pageerror', (e) => errors.push(`pageerror(guardFx): ${e.message}`));
    const FXT = 2;
    const BASE = { guardBounce: 'enemyAI=1&defense=1&guardBounce=1', justEvade: 'enemyAI=1&defense=1&justEvade=1', parry: 'enemyAI=1&defense=1&parry=1&guardBounce=1', chargeCounter: 'weapon=hammer&enemyAI=1&playerHurt=1&hammerCharge=1&chargeCounter=1' };
    const fxRun = (kind) => fp.evaluate(({ kind, FXT }) => new Promise((res) => {
      const W = { guardBounce: [0.3, 0.45, true, true], justEvade: [0, 0.12, true, false], parry: [0.03, 0.12, true, true], chargeCounter: [0.05, 0.15, false, true] }[kind];
      const [lo, hi, shift, hold] = W;
      let t = null; let h0 = 0; let at = -1;
      const t0 = performance.now(); const pl = window.__player;
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', shiftKey: shift }));
      const count = (g) => ({ guardBounce: g.bounces, justEvade: g.justEvades, parry: g.parries, chargeCounter: window.__chargeCounter.absorbs }[kind]);
      const f = () => {
        const g = window.__gfl; const p = pl.position;
        if (!t) {
          t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= hi && x.startsIn >= lo && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach) || null;
          if (t) {
            h0 = g.playerHits;
            window.__enemies.forEach((x, i) => { if (x.id !== t.enemyId) x.root.position.set(p.x + 40 + i * 5, x.root.position.y, p.z + 40); });
            const e = window.__enemies.find((x) => x.id === t.enemyId).root.position;
            pl.facing = Math.atan2(-(e.z - p.z), e.x - p.x);
            key('keydown'); if (!hold) key('keyup');
            g.stepBudget = 1; // ここから 1 frame 1 step（受けた tick を取りこぼさない = tick 固定）
          }
        } else if (g.stepBudget === 0 || g.simPaused) {
          if (!g.simPaused) g.stepBudget = 1;
          const e = window.__enemies.find((x) => x.id === t.enemyId).root.position;
          if (at < 0 && kind !== 'justEvade') pl.facing = Math.atan2(-(e.z - p.z), e.x - p.x);
          if (at < 0 && (count(g) > 0 || g.playerHits > h0)) {
            at = { guardBounce: g.bounceTick, justEvade: g.justTick, parry: g.parryTick, chargeCounter: g.tick }[kind];
            if (!(at >= 0)) at = g.tick;
            g.pauseAtTick = at + FXT;
            g.freezeFx = true; // 火花・閃光は実時間で消えるので、受けた step の直後の描画で止める（1 frame 1 step の実時間の揺れを数に出さない）
          }
          if (g.simPaused) {
            if (hold) key('keyup');
            return res({ at, tick: g.tick, n: count(g), hits: g.playerHits - h0, fx: window.__guardFx.stats(), played: window.__sfx.guardPlayed[kind] });
          }
        }
        if (performance.now() - t0 > 12000) { key('keyup'); return res({ fired: !!t, timeout: true }); }
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }), { kind, FXT });
    const fxTry = async (kind, q) => {
      let r = null;
      for (let i = 0; i < 4; i++) {
        await fp.goto(`${pathToFileURL(html).href}?${BASE[kind]}&${q}`);
        r = await fxRun(kind);
        if (!r.timeout && r.n === 1 && r.hits === 0) return r;
      }
      return r;
    };
    const want = { guardBounce: 12, justEvade: 6, parry: 16, chargeCounter: 10 }; // GUARD_FX.sparks[].count
    const parts = [];
    for (const kind of ['guardBounce', 'justEvade', 'parry', 'chargeCounter']) {
      const on = await fxTry(kind, 'guardFx=1&sfx=1');
      if (kind === 'guardBounce') {
        await shotLabel(fp, `guardFx ON  弾き+${on?.tick - on?.at} tick\n音 ${on?.fx?.[kind]?.soundReq}  火花 ${on?.fx?.[kind]?.sparks}（表示中 ${on?.fx?.activeSparks}）`);
        await fp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-fx-on.png') });
      }
      if (kind === 'chargeCounter') await fp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-fx-absorb.png') });
      const off = await fxTry(kind, 'guardFx=0&sfx=1');
      if (kind === 'guardBounce') {
        await shotLabel(fp, `guardFx OFF  弾き+${off?.tick - off?.at} tick\n音 ${off?.fx?.[kind]?.soundReq}  火花 ${off?.fx?.[kind]?.sparks}（表示中 ${off?.fx?.activeSparks}）`);
        await fp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-fx-off.png') });
      }
      const o = on?.fx?.[kind]; const x = off?.fx?.[kind];
      if (!on || on.timeout || on.n !== 1 || on.hits !== 0 || on.tick - on.at !== FXT || o.events !== 1 || o.soundReq !== 1 || o.sparks !== want[kind] || !(on.fx.activeSparks > 0) || (kind === 'chargeCounter') !== (on.fx.flashes === 1) || (kind === 'chargeCounter' && !on.fx.flashing)) errors.push(`PBI-51 guardFx ON で ${kind} の音/火花が出ない ${JSON.stringify(on)}`);
      if (!off || off.timeout || off.n !== 1 || off.hits !== 0 || off.tick - off.at !== FXT || x.events !== 0 || x.soundReq !== 0 || x.sparks !== 0 || off.fx.activeSparks !== 0 || off.fx.flashes !== 0) errors.push(`PBI-51 guardFx OFF で ${kind} が S019 と違う ${JSON.stringify(off)}`);
      parts.push(`${kind} ON sound=${o?.soundReq} (played ${on?.played}) sparks=${o?.sparks} (want ${want[kind]}) visible=${on?.fx?.activeSparks}${kind === 'chargeCounter' ? ` flash=${on?.fx?.flashes}` : ''} @+${on?.tick - on?.at} | OFF sound=${x?.soundReq} sparks=${x?.sparks} visible=${off?.fx?.activeSparks}`);
    }
    // sfx 層 OFF なら火花だけ（音は鳴らさない）
    const noSfx = await fxTry('guardBounce', 'guardFx=1&sfx=0');
    if (!noSfx || noSfx.timeout || noSfx.fx.guardBounce.soundReq !== 0 || noSfx.fx.guardBounce.sparks !== want.guardBounce) errors.push(`PBI-51 sfx OFF で受けの音が鳴った/火花が出ない ${JSON.stringify(noSfx)}`);
    console.log(`smoke: PBI-51 guardFx ${parts.join(' || ')} | sfx OFF sound=${noSfx?.fx?.guardBounce?.soundReq} sparks=${noSfx?.fx?.guardBounce?.sparks} -> screenshots/smoke-guard-fx-on.png smoke-guard-fx-off.png smoke-guard-fx-absorb.png`);
    // (2) 実被弾 × スロー: 無敵の延長 0・スローを長く（0.5 × 1s = 30 step > 無敵 17 tick）・敵の攻撃の持続 0.6s にして、ジャスト回避で
    //     躱した敵の攻撃が無敵明け（スロー中）に実際に当たる。規則: 実被弾のヒットストップ step はすべてスロー中に数えられ、スローの step 数は減らない
    const hsRun = () => fp.evaluate(() => new Promise((res) => {
      let t = null; let ev = -1; let s0 = 0; let hs0 = 0; let st0 = 0; let h0 = 0; let hitTick = -1; let slowSeen = false; let hitSlowing = false;
      const t0 = performance.now(); const pl = window.__player; const je = window.__justEvade;
      const f = () => {
        const g = window.__gfl; const p = pl.position;
        if (!t) {
          t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= 0.12 && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach) || null;
          if (t) {
            h0 = g.playerHits; s0 = g.slowSteps; hs0 = g.slowHitStopSteps; st0 = g.stoppedSteps;
            window.__enemies.forEach((x, i) => { if (x.id !== t.enemyId) x.root.position.set(p.x + 40 + i * 5, x.root.position.y, p.z + 40); });
            const e = window.__enemies.find((x) => x.id === t.enemyId).root.position;
            // 回避は向きの逆へ下がる → 敵に背を向けて回避すると敵をすり抜けて届く距離に残る（無敵明けに当たる）
            pl.facing = Math.atan2(-(e.z - p.z), e.x - p.x) + Math.PI;
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', shiftKey: true }));
            window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', shiftKey: true }));
          }
        } else {
          if (ev < 0 && g.evadeTick >= 0) ev = g.evadeTick;
          if (je.slowing) slowSeen = true;
          if (hitTick < 0 && g.playerHits > h0) { hitTick = g.playerHitTick; hitSlowing = je.slowing; }
          if (slowSeen && !je.slowing && !window.__hitStop.active) {
            return res({ justs: g.justEvades, evadeTick: ev, hitAfter: hitTick < 0 ? -1 : hitTick - ev, hitSlowing, hits: g.playerHits - h0, invuln: g.evadeInvulnTicks, slowSteps: g.slowSteps - s0, want: je.slowStepsTotal, stoppedInSlow: g.slowHitStopSteps - hs0, stopped: g.stoppedSteps - st0 });
          }
        }
        if (performance.now() - t0 > 12000) return res({ fired: !!t, timeout: true });
        (window.__smokeRaf || requestAnimationFrame)(f);
      };
      f();
    }));
    const hsTry = async (q) => {
      let r = null;
      for (let i = 0; i < 4; i++) {
        await fp.goto(`${pathToFileURL(html).href}?enemyAI=1&defense=1&justEvade=1&jeInvulnExtra=0&jeSlowScale=0.5&jeSlowTime=1&aiAttackDuration=0.6&${q}`);
        r = await hsRun();
        if (!r.timeout && r.justs === 1 && r.hits === 1) return r;
      }
      return r;
    };
    const HS = 4; // GUARD_FX.hurtHitStopSteps
    const hOn = await hsTry('guardFx=1');
    const hOff = await hsTry('guardFx=0');
    if (!hOn || hOn.timeout || hOn.justs !== 1 || hOn.hits !== 1 || !hOn.hitSlowing || hOn.slowSteps !== hOn.want || hOn.stoppedInSlow !== HS || hOn.stopped !== HS) errors.push(`PBI-51 実被弾のヒットストップがスロー中に規則どおりにならない ${JSON.stringify(hOn)}`);
    if (!hOff || hOff.timeout || hOff.justs !== 1 || hOff.hits !== 1 || hOff.slowSteps !== hOff.want || hOff.stoppedInSlow !== 0 || hOff.stopped !== 0) errors.push(`PBI-51 guardFx OFF で実被弾にヒットストップが出た/スローが変わった ${JSON.stringify(hOff)}`);
    console.log(`smoke: PBI-51 real hit during just-evade slow: ON hit@evade+${hOn?.hitAfter} (invuln ${hOn?.invuln}) slowing=${hOn?.hitSlowing} hitStop=${hOn?.stopped} stoppedInSlow=${hOn?.stoppedInSlow} slowSteps=${hOn?.slowSteps} (want ${hOn?.want}) | OFF hit@evade+${hOff?.hitAfter} hitStop=${hOff?.stopped} slowSteps=${hOff?.slowSteps} (want ${hOff?.want})`);
    await fp.close();
  });
  // PBI-33c: URL のスライダー差分は今の武器の既定（layerDefaults）基準。何も触らなければ weapon だけ、1 本変えればその 1 本だけ。開き直すと同値で復元
  T(async () => {
    const up = await browser.newPage({ viewport: { width: 960, height: 540 } });
    up.on('console', (m) => { if (m.type() === 'error') errors.push(`console(url33c): ${m.text()}`); });
    up.on('pageerror', (e) => errors.push(`pageerror(url33c): ${e.message}`));
    const S = () => up.evaluate(() => ({ w: window.__gfl.weapon, q: window.__urlState.query(), v: Object.fromEntries([...document.querySelectorAll('input[data-tuning]')].map((el) => [el.dataset.tuning, window.__tuning.get(el.dataset.tuning)])) }));
    await up.goto(pathToFileURL(html).href);
    await up.waitForTimeout(300);
    const s0 = await S();
    if (s0.w !== 'sword' || s0.q !== '') errors.push(`剣の既定 URL が空でない q=${s0.q}`);
    console.log(`smoke: url sword default query length=${s0.q.length} params=${[...new URLSearchParams(s0.q).keys()].length}`);
    // PBI-48（33c の残）: 武器既定と同じ値に戻したスライダーは、武器を一周しても各武器の既定値に追従する
    {
      const nudge = (delta) => up.evaluate((delta) => {
        const el = document.querySelector('input[data-tuning="hitStopFirst"]');
        el.value = String(Number(el.value) + delta * (Number(el.step) || 1));
        el.dispatchEvent(new Event('input'));
        return Number(el.value);
      }, delta);
      const v0 = (await S()).v.hitStopFirst;
      await nudge(1);
      const moved = await S();
      await nudge(-1);
      const back = await S();
      const lap = [];
      for (let i = 0; i < 9; i++) { // PBI-17a1: 鞭を足して 6 武器、PBI-18a: 魔法を足して 7 武器、PBI-26a: 弓を足して 8 武器、PBI-27a: レーザーを足して 9 武器で一周
        const prevW = (await S()).w;
        await up.keyboard.press('KeyQ');
        await up.waitForFunction((x) => window.__gfl?.weapon !== x, prevW, { timeout: 3000 }).catch(() => {});
        const s = await S();
        lap.push(`${s.w}:${s.v.hitStopFirst}`);
        const want = s.w === 'sword' ? '' : `weapon=${s.w}`;
        if (s.q !== want) errors.push(`PBI-48 既定値に戻したスライダーが武器切替で既定に追従しない ${s.w} q=${s.q}`);
        if (s.w === 'sword' && s.v.hitStopFirst !== v0) errors.push(`PBI-48 一周して剣に戻ると hitStopFirst が既定でない ${s.v.hitStopFirst} != ${v0}`);
      }
      if (!moved.q.includes('hitStopFirst=') || back.q !== '') errors.push(`PBI-48 スライダーを戻しても URL が空に戻らない moved=${moved.q} back=${back.q}`);
      console.log(`smoke: slider reset-to-default lap hitStopFirst sword:${v0} -> ${moved.v.hitStopFirst} -> ${back.v.hitStopFirst} (q="${back.q}") | ${lap.join(' ')}`);
      await up.goto(pathToFileURL(html).href);
      await up.waitForTimeout(300);
    }
    const out = [];
    for (let i = 0; i < 4; i++) {
      const prevW = (await S()).w;
      await up.keyboard.press('KeyQ');
      await up.waitForFunction((x) => window.__gfl?.weapon !== x, prevW, { timeout: 3000 }).catch(() => {});
      const s = await S();
      out.push(`${s.w}:?${s.q}`);
      if (s.q !== `weapon=${s.w}`) errors.push(`武器既定のままなのに URL にスライダー値が出る ${s.w} q=${s.q}`);
    }
    console.log(`smoke: url33c untouched ${out.join(' ')}`);
    const changed = [];
    for (const w of ['greatsword', 'spear', 'hammer', 'twin']) {
      await up.goto(`${pathToFileURL(html).href}?weapon=${w}`);
      await up.waitForFunction((x) => window.__gfl?.weapon === x, w, { timeout: 3000 }).catch(() => {});
      const a = await S();
      if (a.w !== w || a.q !== `weapon=${w}`) errors.push(`?weapon=${w} を開いて URL がそのまま戻らない ${JSON.stringify({ w: a.w, q: a.q })}`);
      // 1 本だけ 1 刻み動かす（武器の layerDefaults を持つ値を優先: hitStopFirst）
      const id = await up.evaluate(() => {
        const el = document.querySelector('input[data-tuning="hitStopFirst"]') ?? document.querySelector('input[data-tuning]');
        const step = Number(el.step) || 1;
        const v = Number(el.value);
        el.value = String(v + step <= Number(el.max) ? v + step : v - step);
        el.dispatchEvent(new Event('input'));
        return el.dataset.tuning;
      });
      const b = await S();
      const keys = [...new URLSearchParams(b.q).keys()].sort().join(',');
      if (keys !== ['weapon', id].sort().join(',')) errors.push(`${w} で 1 本変えたのに URL がその 1 本だけでない q=${b.q}`);
      await up.goto(`${pathToFileURL(html).href}?${b.q}`);
      await up.waitForFunction((x) => window.__gfl?.weapon === x, w, { timeout: 3000 }).catch(() => {});
      const c = await S();
      const diff = Object.keys(b.v).filter((k) => b.v[k] !== c.v[k]);
      if (c.w !== w || c.q !== b.q || diff.length) errors.push(`${w} の URL を開き直すと復元されない q=${c.q} diff=${diff.map((k) => `${k}:${b.v[k]}->${c.v[k]}`)}`);
      changed.push(`${w}:?${b.q}${diff.length ? ' NG' : ' ok'}`);
    }
    console.log(`smoke: url33c one-change ${changed.join(' ')}`);
    await up.close();
  });
  // 武器切替（PBI-12b）PC: Q キーで大剣 → メッシュ作り直し・layerDefaults 適用・URL に載る。もう一度 Q で剣に戻り値も戻る
  // PBI-55c: 武器の節を 5 つに分けて並行に流す（Q 切替・大剣の重さ・槍・ハンマー・二刀/連続コンボ）。Q 切替の値は qRes で後の節へ渡す
  // （Q 切替の節を heavy で最初に流すので、待つ側が先に走って詰まることはない）
  let qResolve;
  const qRes = new Promise((r) => { qResolve = r; });
  const weaponPage = async (tick) => {
    const wp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    wp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(weapon): ${m.text()}`); });
    wp.on('pageerror', (e) => errors.push(`pageerror(weapon): ${e.message}`));
    if (tick) tickify(wp);
    const W = () => wp.evaluate(() => ({ id: window.__gfl.weapon, len: window.__gfl.weaponLength, hs: window.__tuning.get('hitStopFirst'), kb: window.__tuning.get('knockbackSpeed'), q: window.__urlState.query(), label: document.querySelector('button[data-option="weaponSwitch"]').textContent }));
    return { wp, W };
  };
  T(async () => {
    const { wp, W } = await weaponPage(true);
    try {
      await wp.goto(pathToFileURL(html).href);
      await wp.waitForTimeout(500);
      const w0 = await W();
      if (w0.id !== 'sword' || w0.q !== '') errors.push(`既定の武器が剣でない/URL が空でない ${JSON.stringify(w0)}`);
      await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const w1 = await W();
      if (w1.id !== 'greatsword') errors.push(`Q キーで武器が切り替わらない ${JSON.stringify(w1)}`);
      if (!(w1.len > w0.len)) errors.push(`切替で武器メッシュが作り直されない len ${w0.len} -> ${w1.len}`);
      if (w1.hs !== 6 || w1.kb !== 10) errors.push(`切替で layerDefaults が適用されない ${JSON.stringify(w1)}`);
      if (!w1.label.includes('大剣')) errors.push(`切替ボタンの表示が更新されない ${w1.label}`);
      if (new URLSearchParams(w1.q).get('weapon') !== 'greatsword') errors.push(`URL に武器が載らない q=${w1.q}`);
      const h0 = await wp.evaluate(() => window.__gfl.hits);
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(150);
      // 振り途中で剣に戻す（大剣 → 槍 → ハンマー → 二刀 → 剣）: 見た目は振り終わるまで大剣のまま、次の振りで剣になる
      // （撮影は遅い環境で 0.5s 近くかかり大剣の振りが終わることがあるので、切替と計測を先に済ませてから撮る）
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ'); // PBI-17a1: 二刀 → 鞭
      await wp.keyboard.press('KeyQ'); // PBI-18a: 鞭 → 魔法
      await wp.keyboard.press('KeyQ'); // PBI-26a: 魔法 → 弓
      await wp.keyboard.press('KeyQ'); // PBI-27a: 弓 → レーザー → 剣
      const midLen = await wp.evaluate(() => window.__gfl.weaponLength);
      await wp.screenshot({ path: resolve(root, 'screenshots/smoke-weapon-pc.png') });
      await wp.waitForTimeout(700);
      const w2 = await W();
      const h1 = await wp.evaluate(() => window.__gfl.hits);
      if (!(h1 - h0 >= 1)) errors.push(`大剣で振っても当たらない hits ${h0} -> ${h1}`);
      if (midLen !== w1.len) errors.push(`振りの途中で武器メッシュが変わった ${w1.len} -> ${midLen}`);
      if (w2.id !== 'sword' || w2.hs !== w0.hs || w2.kb !== w0.kb || w2.q !== '') errors.push(`剣に戻すと値・URL が戻らない ${JSON.stringify(w2)}`);
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(100);
      const w3 = await W();
      if (w3.len !== w0.len) errors.push(`剣に戻した後の振りで剣のメッシュにならない len=${w3.len}`);
      // PBI-12c: スライダーで変えた値は武器を往復しても残り、触っていない値だけ武器の既定値になる
      const kbUser = 15;
      await wp.evaluate((v) => { const el = document.querySelector('input[data-tuning="knockbackSpeed"]'); el.value = String(v); el.dispatchEvent(new Event('input')); }, kbUser);
      await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const w5 = await W();
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ'); // 大剣 → 槍 → ハンマー → 二刀 → 鞭（PBI-17a1）
      await wp.keyboard.press('KeyQ'); // 鞭 → 魔法（PBI-18a）
      await wp.keyboard.press('KeyQ'); // 魔法 → 弓（PBI-26a）
      await wp.keyboard.press('KeyQ'); // PBI-27a: 弓 → レーザー → 剣
      await wp.waitForTimeout(100);
      const w6 = await W();
      if (w5.id !== 'greatsword' || w5.kb !== kbUser || w5.hs !== 6) errors.push(`大剣へ切替でユーザー値が上書きされた/未変更値に既定が当たらない ${JSON.stringify(w5)}`);
      if (w6.id !== 'sword' || w6.kb !== kbUser || w6.hs !== w0.hs) errors.push(`剣へ戻すとユーザー値が上書きされた ${JSON.stringify(w6)}`);
      // URL 共有: ?weapon=greatsword&hitStopFirst=2 → 大剣 + URL のスライダー値が layerDefaults より優先
      await wp.goto(`${pathToFileURL(html).href}?weapon=greatsword&hitStopFirst=2`);
      await wp.waitForFunction(() => window.__gfl?.weaponLength > 0, null, { timeout: 3000 }).catch(() => {});
      const w4 = await W();
      if (w4.id !== 'greatsword' || w4.hs !== 2 || w4.kb !== 10 || !(w4.len > w0.len)) errors.push(`URL から武器が復元されない ${JSON.stringify(w4)}`);
      // PBI-33 → PBI-48 で変更: 今の武器（大剣）の既定値と同じ値にしたスライダーは「既定に戻した」扱い（未変更）になり、武器切替で次の武器の既定に追従する
      // （URL は既定と同じ値を書き出さないので、開き直した時と同じ結果になる。33c の残）
      await wp.evaluate((v) => { const el = document.querySelector('input[data-tuning="knockbackSpeed"]'); el.value = String(v); el.dispatchEvent(new Event('input')); }, w4.kb);
      await wp.keyboard.press('KeyQ'); // 大剣 → 槍（槍は knockbackSpeed の既定を持たない＝剣の初期値に戻る対象）
      await wp.waitForTimeout(100);
      const w7 = await W();
      if (w7.id !== 'spear' || w7.kb !== w0.kb || w7.hs !== 2) errors.push(`既定と同値にした値が武器切替で次の武器の既定に追従しない ${JSON.stringify({ w7, want: w0.kb })}`);
      // PBI-12c: 大剣の斬撃軌跡が大剣の先端（handleOffset + length）に沿う。剣より外へ出る
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=1`);
      await wp.waitForTimeout(300);
      const trSword = await wp.evaluate(() => window.__gfl.trailOuter);
      // PBI-52 (2): 壁時計の待ち（450ms）ではなく、振り始め（予備動作 greatswordWindup の後）から TRAIL_TICKS tick で止めて測る（固定クロック）
      await wp.goto(`${pathToFileURL(html).href}?weapon=greatsword&hitFeedback=1&fixedClock=1&smokeHold=1`);
      const TRAIL_TICKS = 24;
      const tr = await wp.evaluate((n) => new Promise((res) => {
        const g = window.__gfl; const t0 = performance.now();
        g.pauseSwingTicks = n;
        window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
        const f = () => {
          if (g.simPaused) { g.freezeFx = true; return res({ outer: g.trailOuter, n: g.trail, start: g.swingStartTick, tick: g.tick }); }
          if (performance.now() - t0 > 5000) return res({ outer: 0, n: 0, timeout: true });
          (window.__smokeRaf || requestAnimationFrame)(f);
        };
        f();
      }), TRAIL_TICKS);
      console.log(`smoke: PBI-52 greatsword trail @swing+${tr.tick - tr.start} tick (start ${tr.start}) outer=${tr.outer?.toFixed(3)} segments=${tr.n}`);
      await wp.screenshot({ path: resolve(root, 'screenshots/smoke-weapon-trail.png') });
      if (!(tr.outer > trSword) || !(tr.n > 0)) errors.push(`大剣の軌跡が大剣の寸法にならない sword=${trSword} greatsword=${JSON.stringify(tr)}`);
      qResolve({ w0, w1, w2, w4, w5, w6, h0, h1, trSword, tr });
    } catch (e) {
      qResolve(null);
      throw e;
    } finally {
      await wp.close();
    }
  }, true);
  T(async () => {
    const { wp, W } = await weaponPage(false);
    await lightDraw(wp); // PBI-65c: 下の読み込みは全て ?fixedClock=1&smokeHold=1（計測は evaluate 内で combat.update を直接回すので、ページの時間を止めても値は同じ）
    const HOLD_Q = '&fixedClock=1&smokeHold=1';
    try {
      // PBI-38a: 大剣の振り始めの重さ。tick 固定（1/60 s）で combat.update を直接回して決定的に測る:
      // 判定開始の遅れ（入力 → swing の tick 数）と、軌跡の角速度（振りの前半/後半の平均、度/s）
      {
        const measure = async (query) => {
          // PBI-54: 大剣は comboChain 既定 ON。振り始めの重さは 1 入力 1 回転（comboChain OFF）で測る
          await wp.goto(`${pathToFileURL(html).href}?weapon=greatsword&comboChain=0${HOLD_Q}${query}`);
          await tickUntil(wp, () => window.__gfl?.weaponLength > 0, 3000); // PBI-65c: smokeHold では武器の反映に 1 tick 要る（実時間の待ちだと 3s 待ち切る）
          return wp.evaluate(() => {
            const dt = 1 / 60;
            const c = window.__combat;
            const pivot = window.__player.swordPivot;
            if (window.__ai?.enabled) window.__ai.toggle();
            c.cancel();
            const s0 = c.swings;
            c.tryStart(null);
            let startTick = s0 !== c.swings ? 0 : -1;
            const angles = [];
            let a0 = pivot.rotation.y;
            for (let t = 1; t <= 240 && c.isSwinging; t++) {
              c.update(dt);
              if (startTick < 0 && c.swings !== s0) { startTick = t; a0 = pivot.rotation.y; }
              else if (startTick >= 0 && pivot.visible) angles.push(pivot.rotation.y - a0);
            }
            const n = angles.length;
            const half = Math.floor(n / 2);
            const deg = 180 / Math.PI;
            const w1 = (angles[half - 1] / half / dt) * deg;
            const w2 = ((angles[n - 1] - angles[half - 1]) / (n - half) / dt) * deg;
            return { startTick, n, w1: Math.round(w1), w2: Math.round(w2), angles: angles.map((a) => Math.round(a * 1e4) / 1e4).join() };
          });
        };
        const heavy = await measure('');
        const off = await measure('&greatswordWeight=0');
        const zero = await measure('&greatswordWindup=0&greatswordEaseIn=1');
        console.log(`smoke: PBI-38a 大剣 判定開始 ${heavy.startTick} tick（OFF ${off.startTick} / windup0 ${zero.startTick}）角速度 前半 ${heavy.w1}°/s 後半 ${heavy.w2}°/s（OFF ${off.w1}/${off.w2}）`);
        if (!(heavy.startTick > off.startTick)) errors.push(`PBI-38a 大剣の判定開始が予備動作ぶん遅れない ${JSON.stringify({ heavy: heavy.startTick, off: off.startTick })}`);
        if (!(heavy.w1 < heavy.w2)) errors.push(`PBI-38a 大剣の角速度が前半遅く後半速くない ${JSON.stringify(heavy)}`);
        if (zero.startTick !== off.startTick || zero.angles !== off.angles) errors.push(`PBI-38a windup 0・easeIn 1 で層 OFF（S013）と挙動が違う ${JSON.stringify({ zero, off })}`);
      }
      // PBI-56: 大剣既定（comboChain ON）の 1・2 段目にも振り始めの重さ。段ごとに 判定開始の遅れ（入力 → swing の tick）と角速度 前半/後半（度/s）を tick 固定で測る
      {
        const chainRun = async (query) => {
          await wp.goto(`${pathToFileURL(html).href}?weapon=greatsword${HOLD_Q}${query}`);
          await tickUntil(wp, () => window.__gfl?.weaponLength > 0, 3000);
          return wp.evaluate(() => {
            const dt = 1 / 60; const deg = 180 / Math.PI;
            const c = window.__combat; const pivot = window.__player.swordPivot;
            if (window.__ai?.enabled) window.__ai.toggle();
            c.cancel();
            const out = [];
            for (let k = 0; k < 2; k++) {
              const s0 = c.swings;
              c.tryStart(null);
              const idx = c.stepIndex;
              let startTick = s0 !== c.swings ? 0 : -1; let a0 = pivot.rotation.y; const angles = [];
              for (let t = 1; t <= 300 && c.isSwinging; t++) {
                c.update(dt);
                if (startTick < 0 && c.swings !== s0) { startTick = t; a0 = pivot.rotation.y; }
                else if (startTick >= 0 && pivot.visible && c.stepIndex === idx) angles.push(pivot.rotation.y - a0);
              }
              const n = angles.length; const half = Math.floor(n / 2);
              const w1 = Math.abs((angles[half - 1] / half / dt) * deg); const w2 = Math.abs(((angles[n - 1] - angles[half - 1]) / (n - half) / dt) * deg);
              out.push({ idx, startTick, n, w1: Math.round(w1), w2: Math.round(w2), angles: angles.map((a) => Math.round(a * 1e4) / 1e4).join() });
            }
            return { chain: !!window.__layers.isOn('comboChain'), steps: out };
          });
        };
        const on = await chainRun('');
        const off = await chainRun('&greatswordWeight=0');
        const zero = await chainRun('&greatswordWindup=0&greatswordEaseIn=1&greatswordWindupBack=0');
        const f = (r) => r.steps.map((x) => `段${x.idx + 1} 判定開始 ${x.startTick} tick 角速度 ${x.w1}/${x.w2}°/s`).join(' / ');
        console.log(`smoke: PBI-56 大剣コンボ ON: ${f(on)} | greatswordWeight OFF: ${f(off)}`);
        const [a1, a2] = on.steps; const [b1, b2] = off.steps;
        if (!on.chain || a1.idx !== 0 || a2.idx !== 1 || b2.idx !== 1) errors.push(`PBI-56 大剣既定でコンボ 1→2 段に進まない ${JSON.stringify({ on: on.steps.map((x) => x.idx), off: off.steps.map((x) => x.idx) })}`);
        if (!(a1.startTick > b1.startTick && a2.startTick > b2.startTick)) errors.push(`PBI-56 コンボ段の判定開始が greatswordWeight で遅れない ${JSON.stringify({ on: [a1.startTick, a2.startTick], off: [b1.startTick, b2.startTick] })}`);
        if (!(a2.startTick - b2.startTick > a1.startTick - b1.startTick)) errors.push(`PBI-56 2 段目の溜めの増分が 1 段目より重くない ${JSON.stringify({ on: [a1.startTick, a2.startTick], off: [b1.startTick, b2.startTick] })}`);
        if (!(a1.w1 / a1.w2 < b1.w1 / b1.w2 && a2.w1 / a2.w2 < b2.w1 / b2.w2)) errors.push(`PBI-56 コンボ段の加速（前半/後半）が greatswordWeight で強まらない ${JSON.stringify({ on: on.steps.map((x) => [x.w1, x.w2]), off: off.steps.map((x) => [x.w1, x.w2]) })}`);
        // 層 OFF・windup0/easeIn1 は S022 の段の値（1 段目 溜めなし・等速、2 段目 COMBO_CHAIN の溜め・加速）のまま
        if (b1.startTick !== zero.steps[0].startTick || b1.angles !== zero.steps[0].angles || b2.startTick !== zero.steps[1].startTick || b2.angles !== zero.steps[1].angles) errors.push(`PBI-56 greatswordWeight の値 0 で層 OFF（S022）と挙動が違う ${JSON.stringify({ off: off.steps.map((x) => x.startTick), zero: zero.steps.map((x) => x.startTick) })}`);
        // PBI-56b: 段ごとの倍率スライダー（URL）。段 1 を重く・段 2 を 0/0 にすると、段 1 だけ遅れ・加速が増し、段 2 は層 OFF の段 2 と同じ。層 OFF なら倍率を変えても S022 のまま
        const scaled = await chainRun('&greatswordStep1WindupScale=1.2&greatswordStep1EaseInScale=1.5&greatswordStep2WindupScale=0&greatswordStep2EaseInScale=0');
        const scaledOff = await chainRun('&greatswordWeight=0&greatswordStep1WindupScale=1.2&greatswordStep1EaseInScale=1.5&greatswordStep2WindupScale=2&greatswordStep2EaseInScale=2');
        console.log(`smoke: PBI-56b 段倍率 1段 1.2/1.5・2段 0/0: ${f(scaled)} | 層 OFF+倍率変更: ${f(scaledOff)}`);
        const [c1, c2] = scaled.steps;
        if (!(c1.startTick > a1.startTick && c1.w1 / c1.w2 < a1.w1 / a1.w2)) errors.push(`PBI-56b 1 段の倍率を上げても判定開始の遅れ・加速が増えない ${JSON.stringify({ def: [a1.startTick, a1.w1, a1.w2], scaled: [c1.startTick, c1.w1, c1.w2] })}`);
        if (c2.startTick !== b2.startTick || c2.angles !== b2.angles) errors.push(`PBI-56b 2 段の倍率 0/0 で層 OFF の 2 段と違う ${JSON.stringify({ off: [b2.startTick, b2.w1, b2.w2], scaled: [c2.startTick, c2.w1, c2.w2] })}`);
        if (scaledOff.steps.some((x, i) => x.startTick !== off.steps[i].startTick || x.angles !== off.steps[i].angles)) errors.push(`PBI-56b 層 OFF で段倍率が効いてしまう ${JSON.stringify({ off: off.steps.map((x) => x.startTick), scaledOff: scaledOff.steps.map((x) => x.startTick) })}`);
      }
      // PBI-38b: ハンマーの縦の叩きつけ。tick 固定（1/60 s）で combat.update を直接回して決定的に測る:
      // 前方の着弾点（プレイヤー相対）と当たった敵。敵 0 = 着弾点の上、敵 1 = 足元近く（前 0.8m）、敵 2 = 横（70°・2m）。他は遠く
      {
        const slamRun = async (query) => {
          await wp.goto(`${pathToFileURL(html).href}?weapon=hammer&softAim=0${HOLD_Q}${query}`);
          await tickUntil(wp, () => window.__gfl?.weapon === 'hammer', 3000);
          return wp.evaluate(() => {
            const dt = 1 / 60;
            const c = window.__combat;
            const pl = window.__player;
            if (window.__ai?.enabled) window.__ai.toggle();
            c.cancel();
            pl.facing = 0;
            const p = pl.position;
            const fw = window.__tuning.get('hammerSlamForward');
            const spots = [[fw, 0], [0.8, 0], [2 * Math.cos(70 * Math.PI / 180), 2 * Math.sin(70 * Math.PI / 180)]];
            // 数学平面 (x, y) → ワールド (x, -z)
            window.__enemies.forEach((e, i) => { const s = spots[i] ?? [-20, 20 + i * 3]; e.root.position.set(p.x + s[0], 0, p.z - s[1]); });
            c.lastImpact = null;
            c.tryStart(null);
            let maxPitch = 0;
            for (let t = 1; t <= 240 && c.isSwinging; t++) { c.update(dt); maxPitch = Math.max(maxPitch, pl.swordPivot.rotation.z); }
            const hit = window.__enemies.map((e, i) => (c.hitThisSwing.has(e.id) ? i : -1)).filter((i) => i >= 0 && i < 3);
            const im = c.lastImpact;
            return { hit: hit.join(','), kind: c.hitShapeKind, pitch: Math.round(maxPitch * 180 / Math.PI), impact: im ? [Math.round((im.x - p.x) * 100) / 100, Math.round(-(im.z - p.z) * 100) / 100].join(',') : '' };
          });
        };
        const slamOn = await slamRun('');
        const slamOff = await slamRun('&hammerSlam=0');
        console.log(`smoke: PBI-38b slam ON kind=${slamOn.kind} 着弾点=(${slamOn.impact}) 当たり=[${slamOn.hit}]（着弾点/足元/横）最大仰角 ${slamOn.pitch}° / OFF kind=${slamOff.kind} 着弾点=(${slamOff.impact}) 当たり=[${slamOff.hit}] 仰角 ${slamOff.pitch}°`);
        if (slamOn.kind !== 'circle' || slamOn.hit !== '0' || slamOn.impact !== `${await wp.evaluate(() => window.__tuning.get('hammerSlamForward'))},0` || !(slamOn.pitch >= 90)) errors.push(`PBI-38b 叩きつけが前方の着弾点の敵だけに当たらない ${JSON.stringify(slamOn)}`);
        if (slamOff.kind !== 'arc' || slamOff.hit !== '0,1,2' || slamOff.pitch !== 0) errors.push(`PBI-38b hammerSlam OFF で S013 の横扇と違う ${JSON.stringify(slamOff)}`);
        // S015 の端: ハンマーで lunge を有効にしても長押しの溜めが数えられる。遠い敵をタップして押し続け（詰めの間も）→ 離した時の強さが、詰めなし（敵が間合い内）と同じ
        const lungeCharge = async (far) => {
          await wp.goto(`${pathToFileURL(html).href}?weapon=hammer&softAim=0&hammerCharge=1&holdMoves=1&lungeHammerDist=4&lungeHammerMax=8${HOLD_Q}`);
          await tickUntil(wp, () => window.__gfl?.weapon === 'hammer', 3000);
          return wp.evaluate((far) => {
            const dt = 1 / 60;
            const c = window.__combat;
            const pl = window.__player;
            if (window.__ai?.enabled) window.__ai.toggle();
            c.cancel();
            pl.facing = 0;
            const p = pl.position;
            window.__enemies.forEach((e, i) => e.root.position.set(p.x + (i === 0 ? (far ? 5 : 2) : -20), 0, p.z + (i === 0 ? 0 : 20 + i * 3)));
            const target = window.__enemies[0];
            const holdTicks = 20; // 0.33s: しきい値 chargeMin より長く、溜め上限 windup より短い
            c.tryStart(target);
            for (let t = 1; t <= holdTicks; t++) c.update(dt, true);
            const lunged = c.lunges;
            for (let t = 1; t <= 240 && c.isSwinging; t++) c.update(dt, false);
            return { power: Math.round(c.power * 1000) / 1000, lunges: lunged, moved: Math.round(c.lastLungeDistance * 100) / 100 };
          }, far);
        };
        const lcFar = await lungeCharge(true);
        const lcNear = await lungeCharge(false);
        console.log(`smoke: PBI-38b lunge+長押し溜め 詰めあり power=${lcFar.power}（詰め ${lcFar.moved}m）/ 詰めなし power=${lcNear.power}`);
        if (!(lcFar.lunges > 0 && lcFar.moved > 0) || lcFar.power !== lcNear.power || !(lcFar.power > (await wp.evaluate(() => window.__tuning.get('hammerMinPower'))))) errors.push(`PBI-38b ハンマーで lunge 有効時に長押しの溜めが数えられない far=${JSON.stringify(lcFar)} near=${JSON.stringify(lcNear)}`);
        // 390px: 縦の振り下ろしの途中を保存
        const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        const sp = await lightDraw(await sctx.newPage());
        sp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slam390): ${m.text()}`); });
        sp.on('pageerror', (e) => errors.push(`pageerror(slam390): ${e.message}`));
        await sp.goto(`${pathToFileURL(html).href}?weapon=hammer&softAim=0&hammerDuration=1.5${HOLD_Q}`);
        await tickUntil(sp, () => window.__gfl?.weapon === 'hammer', 3000);
        const mid = await sp.evaluate(() => {
          const c = window.__combat;
          if (window.__ai?.enabled) window.__ai.toggle();
          c.cancel();
          window.__player.facing = 0; // 画面の右向き: 柄が縦に回るのを横から見る
          c.tryStart(null);
          const s0 = c.swings;
          for (let t = 1; t <= 240 && (c.swings === s0 || c.elapsed < 0.35); t++) c.update(1 / 60);
          return Math.round(window.__player.swordPivot.rotation.z * 180 / Math.PI);
        });
        await sp.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-slam-390.png') });
        console.log(`smoke: PBI-38b 390px 振り下ろし途中の仰角 ${mid}° -> screenshots/smoke-hammer-slam-390.png`);
        await sctx.close();
        // PBI-53: 縦叩きつけの見せ方（層 hammerSlam の部品 slamTrail / slamShadow）。390px 俯瞰（cameraAngle=1）・固定クロックで
        // 振り始めから同じ tick（振り下ろし途中）で止め、ON / 部品 OFF の 2 枚を保存。層 hammerSlam OFF も同 tick で見た目 0 を確かめる
        const fxShot = async (q, file) => {
          const fctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
          const fp = tickify(await lightDraw(await fctx.newPage())); // PBI-55c: smokeHold で開いてから止める tick までを決定的に（並列で ON/部品 OFF の tick がずれない）
          fp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamFx${q}): ${m.text()}`); });
          fp.on('pageerror', (e) => errors.push(`pageerror(slamFx${q}): ${e.message}`));
          await fp.goto(`${pathToFileURL(html).href}?weapon=hammer&softAim=0&hammerDuration=1.5&cameraAngle=1&fixedClock=1&smokeHold=1${q}`);
          await fp.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
          const r = await fp.evaluate(() => new Promise((res) => {
            const g = window.__gfl;
            const c = window.__combat;
            if (window.__ai?.enabled) window.__ai.toggle();
            c.cancel();
            window.__player.facing = 0;
            c.tryStart(null);
            // 溜め（hammerWindup）+ 振り下ろしの 55%（hammerDuration）。1 frame = 1 tick なので決定的
            const k = Math.round(window.__tuning.get('hammerWindup') * 60) + Math.round(window.__tuning.get('hammerDuration') * 60 * 0.55);
            g.pauseAtTick = g.tick + k;
            const t0 = performance.now();
            const f = () => {
              if (g.simPaused) {
                // 止めた tick の描画が終わってから読む
                (window.__smokeRaf || requestAnimationFrame)(() => (window.__smokeRaf || requestAnimationFrame)(() => {
                  const fx = window.__slamFx;
                  const pv = c.slamPreview;
                  res({ tick: g.tick, k, pitch: Math.round(window.__player.swordPivot.rotation.z * 180 / Math.PI), progress: pv ? Math.round(pv.progress * 100) / 100 : -1,
                    samples: fx.trailSamples, shadow: fx.shadowVisible, shadowR: Math.round(fx.shadowRadius * 100) / 100, fill: Math.round(fx.fillRatio * 100) / 100,
                    dims: (() => { const s = fx.samples.at(-1); const dd = (a, b) => Math.round(a.distanceTo(b) * 100) / 100; return s ? { trailW: dd(s.pts[0], s.pts[1]), sideW: dd(s.pts[2], s.pts[3]), ringW: fx.ringWidth } : { ringW: fx.ringWidth }; })(),
                    px: Math.round(window.__player.position.x * 1000) / 1000, pz: Math.round(window.__player.position.z * 1000) / 1000,
                    // PBI-53b: 頭・軌跡（横の帯の中心）・影・予兆円の中心を画面 px に投影。カメラ位置と横寄り量も
                    scr: (() => {
                      const cam = window.__camera;
                      const out = {};
                      for (const [key, p] of Object.entries(fx.debugPoints())) {
                        if (!p) { out[key] = null; continue; }
                        const v = cam.position.clone().set(p[0], p[1], p[2]).project(cam);
                        out[key] = [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)];
                      }
                      return out;
                    })(),
                    cam: window.__camera.position.toArray().map((v) => Math.round(v * 1000) / 1000), side: Math.round(fx.sideCamAmount * 1000) / 1000 });
                }));
                return;
              }
              if (performance.now() - t0 > 15000) return res({ timeout: true });
              (window.__smokeRaf || requestAnimationFrame)(f);
            };
            f();
          }));
          const d = (a, b) => (a && b ? Math.round(Math.hypot(a[0] - b[0], a[1] - b[1])) : -1);
          if (!r.timeout) Object.assign(r, { dTrailHead: d(r.scr.trailSide, r.scr.head), dTipHead: d(r.scr.trailTip, r.scr.head), dShadowRing: d(r.scr.shadow, r.scr.ring) });
          const pt = (a) => (a ? `(${a[0]},${a[1]})` : '-');
          if (file && !r.timeout) await shotLabel(fp, `PBI-53b ${q.replace(/&(\w+)=\d/g, '$1 ').trim() || 'ON'}  tick+${r.k}  仰角 ${r.pitch}°\n横寄り ${r.side}m  頭 ${pt(r.scr.head)} 軌跡 ${pt(r.scr.trailSide)} 外端 ${pt(r.scr.trailTip)}\n影 ${pt(r.scr.shadow)} 予兆円 ${pt(r.scr.ring)}\n軌跡-頭 ${r.dTrailHead}px 外端-頭 ${r.dTipHead}px 影-予兆円 ${r.dShadowRing}px`);
          const over = file && !r.timeout ? (await uiOverlaps(fp, '#smoke-label')).over : [];
          const shot = file ? await fp.screenshot({ path: resolve(root, file) }) : null;
          await fctx.close();
          return { ...r, shot, over };
        };
        const fxOn = await fxShot('', 'screenshots/smoke-hammer-slamfx-on-390.png');
        const fxParts = await fxShot('&slamTrail=0&slamShadow=0', 'screenshots/smoke-hammer-slamfx-off-390.png');
        const fxLayer = await fxShot('&hammerSlam=0', null);
        const fxSide = await fxShot('&slamSideCam=1', 'screenshots/smoke-hammer-slamfx-sidecam-390.png');
        const fxStr = (r) => `tick+${r.k} 仰角 ${r.pitch}° 進み ${r.progress} 軌跡 ${r.samples} 影 ${r.shadow}(r ${r.shadowR}) 予兆の満ち ${r.fill}`;
        console.log(`smoke: PBI-53 ON ${fxStr(fxOn)} / 部品 OFF ${fxStr(fxParts)} / 層 OFF ${fxStr(fxLayer)} -> screenshots/smoke-hammer-slamfx-{on,off}-390.png`);
        if (fxOn.timeout || !(fxOn.samples >= 3) || !fxOn.shadow || !(fxOn.shadowR > 0) || !(fxOn.fill > 0 && fxOn.fill < 1)) errors.push(`PBI-53 振り下ろし途中に軌跡・影・予兆円が見えない ${JSON.stringify({ ...fxOn, shot: undefined })}`);
        if (fxParts.samples !== 0 || fxParts.shadow || fxParts.shadowR !== 0) errors.push(`PBI-53 部品 OFF で軌跡・影が残る ${JSON.stringify({ ...fxParts, shot: undefined })}`);
        if (fxParts.tick !== fxOn.tick || fxParts.pitch !== fxOn.pitch || fxParts.progress !== fxOn.progress || fxParts.px !== fxOn.px || fxParts.pz !== fxOn.pz) errors.push(`PBI-53 部品 OFF で同 tick の振りが ON と違う on=${fxStr(fxOn)} off=${fxStr(fxParts)}`);
        if (fxLayer.samples !== 0 || fxLayer.shadow || fxLayer.progress !== -1 || fxLayer.pitch !== 0) errors.push(`PBI-53 層 hammerSlam OFF で見せ方が出る/横扇でない ${JSON.stringify({ ...fxLayer, shot: undefined })}`);
        if (fxOn.shot && fxParts.shot && Buffer.compare(fxOn.shot, fxParts.shot) === 0) errors.push('PBI-53 ON と部品 OFF のスクショが同じ');
        // PBI-53b: 俯瞰の同 tick で軌跡が頭から、影が予兆円から画面上で離れている（見分けられる）。横寄りカメラは既定 OFF で S021 と同じカメラ、ON で同 tick の振りのままカメラだけ寄る
        const SEP_PX = 10;
        console.log(`smoke: PBI-53b 俯瞰 390px 軌跡-頭 ${fxOn.dTrailHead}px 外端-頭 ${fxOn.dTipHead}px 影-予兆円 ${fxOn.dShadowRing}px / 横寄り OFF ${fxOn.side}m cam ${fxOn.cam} ・ON ${fxSide.side}m cam ${fxSide.cam} -> screenshots/smoke-hammer-slamfx-{on,sidecam}-390.png`);
        if (fxOn.over?.length || fxParts.over?.length || fxSide.over?.length) errors.push(`PBI-53b スクショの数値ラベルがボタンに重なる ${fxOn.over} ${fxParts.over} ${fxSide.over}`);
        if (!(fxOn.dTrailHead >= SEP_PX) || !(fxOn.dTipHead >= SEP_PX) || !(fxOn.dShadowRing >= SEP_PX)) errors.push(`PBI-53b 俯瞰で軌跡・影・予兆円が頭/互いに重なる ${JSON.stringify(fxOn.scr)}`);
        if (fxOn.side !== 0 || fxParts.side !== 0 || fxLayer.side !== 0 || String(fxOn.cam) !== String(fxParts.cam)) errors.push(`PBI-53b 横寄り OFF/層 OFF でカメラが違う on=${fxOn.cam}(${fxOn.side}) parts=${fxParts.cam} layer=${fxLayer.cam}(${fxLayer.side})`);
        if (fxSide.timeout || !(fxSide.side > 0) || String(fxSide.cam) === String(fxOn.cam) || fxSide.tick !== fxOn.tick || fxSide.pitch !== fxOn.pitch || fxSide.progress !== fxOn.progress) errors.push(`PBI-53b 横寄り ON でカメラが寄らない/振りが変わる ${JSON.stringify({ ...fxSide, shot: undefined })}`);
        // PBI-53c: 大剣の短押し=縦斬り（層 holdMoves の slam）に同じ軌跡・影・予兆円。390px 俯瞰・固定クロックで振り下ろしの 55% の tick に止めて撮る。
        // 層 holdMoves OFF（URL）は同じ手順で見せ方 0。ON のページで止めたまま層を OFF → 1 tick 進めて消えるのも確かめる。数値ラベルは調整値ボタンに重ならない
        const gsShot = async (q, file, toggle = false) => {
          const gctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
          const gp = tickify(await lightDraw(await gctx.newPage()));
          gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(gsSlamFx${q}): ${m.text()}`); });
          gp.on('pageerror', (e) => errors.push(`pageerror(gsSlamFx${q}): ${e.message}`));
          await gp.goto(`${pathToFileURL(html).href}?weapon=greatsword&softAim=0&lunge=0&cameraAngle=1&fixedClock=1&smokeHold=1${q}`);
          await gp.waitForFunction(() => window.__gfl?.weapon === 'greatsword', null, { timeout: 3000 }).catch(() => {});
          const r = await gp.evaluate(() => new Promise((res) => {
            const g = window.__gfl;
            const c = window.__combat;
            const raf = window.__smokeRaf || requestAnimationFrame;
            if (window.__ai?.enabled) window.__ai.toggle();
            c.cancel();
            window.__player.facing = 0;
            c.tryStart(null);
            // 1 段目: 押下の判定（離している = 短押し）が済む tick で止め、その段の溜め + 振り下ろしの 55% 先で止め直す
            let phase = 1;
            let k = 2;
            g.pauseAtTick = g.tick + k;
            const t0 = performance.now();
            const f = () => {
              if (g.simPaused) {
                if (phase === 1) {
                  phase = 2;
                  const m = c.step?.motion;
                  const k2 = Math.round(c.windupLeft * 60) + Math.round((m?.duration ?? 0) * 60 * 0.55);
                  k += k2;
                  g.pauseAtTick = g.tick + k2;
                  g.simPaused = false;
                  g.freezeFx = false;
                  raf(f);
                  return;
                }
                raf(() => raf(() => {
                  const fx = window.__slamFx;
                  const pv = c.slamPreview;
                  const cam = window.__camera;
                  const scr = {};
                  for (const [key, p] of Object.entries(fx.debugPoints())) {
                    if (!p) { scr[key] = null; continue; }
                    const v = cam.position.clone().set(p[0], p[1], p[2]).project(cam);
                    scr[key] = [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight)];
                  }
                  res({ tick: g.tick, k, kind: c.step?.motion.kind ?? 'sweep', pitch: Math.round(window.__player.swordPivot.rotation.z * 180 / Math.PI), progress: pv ? Math.round(pv.progress * 100) / 100 : -1,
                    samples: fx.trailSamples, shadow: fx.shadowVisible, shadowR: Math.round(fx.shadowRadius * 100) / 100, fill: Math.round(fx.fillRatio * 100) / 100, scr, side: fx.sideCamAmount, dims: (() => { const s = fx.samples.at(-1); const dd = (a, b) => Math.round(a.distanceTo(b) * 100) / 100; return s ? { trailW: dd(s.pts[0], s.pts[1]), sideW: dd(s.pts[2], s.pts[3]), ringW: fx.ringWidth } : { ringW: fx.ringWidth }; })(), });
                }));
                return;
              }
              if (performance.now() - t0 > 15000) return res({ timeout: true });
              raf(f);
            };
            f();
          }));
          const d = (a, b) => (a && b ? Math.round(Math.hypot(a[0] - b[0], a[1] - b[1])) : -1);
          if (!r.timeout) Object.assign(r, { dTrailHead: d(r.scr.trailSide, r.scr.head), dTipHead: d(r.scr.trailTip, r.scr.head), dShadowRing: d(r.scr.shadow, r.scr.ring) });
          const pt = (a) => (a ? `(${a[0]},${a[1]})` : '-');
          let over = [];
          if (file && !r.timeout) {
            await shotLabel(gp, `PBI-53c 大剣 縦斬り ${q.replace(/&(\w+)=\d/g, '$1 ').trim() || 'ON'}  tick+${r.k}  仰角 ${r.pitch}°  進み ${r.progress}\n軌跡 ${r.samples}  影 r ${r.shadowR}m  予兆の満ち ${r.fill}\n先端 ${pt(r.scr.head)} 軌跡 ${pt(r.scr.trailSide)} 影 ${pt(r.scr.shadow)} 予兆円 ${pt(r.scr.ring)}\n軌跡-先端 ${r.dTrailHead}px 影-予兆円 ${r.dShadowRing}px`);
            const u = await uiOverlaps(gp, '#smoke-label');
            over = u.inView ? u.over : [...u.over, '画面外にはみ出す'];
          }
          const shot = file ? await gp.screenshot({ path: resolve(root, file) }) : null;
          // ON のページ: 止めたまま層 holdMoves を OFF → 1 tick 進めてから読む（OFF 直後の値は 1 tick 古い）
          let toggled = null;
          if (toggle && !r.timeout) {
            toggled = await gp.evaluate(() => new Promise((res) => {
              const g = window.__gfl;
              const raf = window.__smokeRaf || requestAnimationFrame;
              window.__layers.toggle('holdMoves');
              g.pauseAtTick = g.tick + 1;
              g.simPaused = false;
              g.freezeFx = false;
              const f = () => (g.simPaused ? raf(() => res({ samples: window.__slamFx.trailSamples, shadow: window.__slamFx.shadowVisible })) : raf(f));
              raf(f);
            }));
          }
          await gctx.close();
          return { ...r, shot, over, toggled };
        };
        const gsOn = await gsShot('&holdMoves=1', 'screenshots/smoke-greatsword-slamfx-on-390.png', true);
        const gsParts = await gsShot('&holdMoves=1&slamTrail=0&slamShadow=0', 'screenshots/smoke-greatsword-slamfx-off-390.png');
        const gsLayer = await gsShot('&holdMoves=0', null);
        const gsStr = (r) => `${r.kind} tick+${r.k} 仰角 ${r.pitch}° 進み ${r.progress} 軌跡 ${r.samples} 影 ${r.shadow}(r ${r.shadowR}) 予兆の満ち ${r.fill}`;
        console.log(`smoke: PBI-53c 大剣 ON ${gsStr(gsOn)} 軌跡-先端 ${gsOn.dTrailHead}px 影-予兆円 ${gsOn.dShadowRing}px ラベル重なり [${gsOn.over}] / 部品 OFF ${gsStr(gsParts)} / 層 holdMoves OFF ${gsStr(gsLayer)} / 振り中に層 OFF+1tick ${JSON.stringify(gsOn.toggled)} -> screenshots/smoke-greatsword-slamfx-{on,off}-390.png`);
        if (gsOn.timeout || gsOn.kind !== 'slam' || !(gsOn.samples >= 3) || !gsOn.shadow || !(gsOn.shadowR > 0) || !(gsOn.fill > 0 && gsOn.fill < 1)) errors.push(`PBI-53c 大剣の縦斬りで軌跡・影・予兆円が見えない ${JSON.stringify({ ...gsOn, shot: undefined })}`);
        if (!(gsOn.dTrailHead >= SEP_PX) || !(gsOn.dShadowRing >= SEP_PX)) errors.push(`PBI-53c 俯瞰で軌跡・影・予兆円が先端/互いに重なる ${JSON.stringify(gsOn.scr)}`);
        if (gsOn.side !== 0) errors.push(`PBI-53c 大剣で横寄りカメラが掛かる ${gsOn.side}`);
        if (gsParts.samples !== 0 || gsParts.shadow || gsParts.tick !== gsOn.tick || gsParts.pitch !== gsOn.pitch || gsParts.progress !== gsOn.progress) errors.push(`PBI-53c 部品 OFF で見せ方が残る/同 tick の振りが違う on=${gsStr(gsOn)} off=${gsStr(gsParts)}`);
        if (gsOn.shot && gsParts.shot && Buffer.compare(gsOn.shot, gsParts.shot) === 0) errors.push('PBI-53c ON と部品 OFF のスクショが同じ');
        if (gsLayer.timeout || gsLayer.kind === 'slam' || gsLayer.samples !== 0 || gsLayer.shadow || gsLayer.progress !== -1) errors.push(`PBI-53c 層 holdMoves OFF で縦斬り/見せ方が出る ${JSON.stringify({ ...gsLayer, shot: undefined })}`);
        if (!gsOn.toggled || gsOn.toggled.samples !== 0 || gsOn.toggled.shadow) errors.push(`PBI-53c 振り中に層 holdMoves OFF で見せ方が消えない ${JSON.stringify(gsOn.toggled)}`);
        if (gsOn.over.length || gsParts.over.length) errors.push(`PBI-53c スクショの数値ラベルがボタンに重なる ${gsOn.over} ${gsParts.over}`);
        // PBI-57 (3): 大剣の寸法スライダー（gsSlam*）を URL で変えると大剣の軌跡・影・予兆円の寸法が変わり、同じ URL でもハンマーの寸法は不変
        const GSQ = '&gsSlamTrailWidth=2&gsSlamTrailSide=0.8&gsSlamShadowRadius=0.6&gsSlamRingWidth=0.3';
        const gsDim = await gsShot(`&holdMoves=1${GSQ}`, null);
        const fxDim = await fxShot(GSQ, null);
        const dimStr = (r) => `軌跡幅 ${r.dims?.trailW}m 横帯 ${r.dims?.sideW}m 影 r ${r.shadowR}m 予兆円の縁 ${r.dims?.ringW}m`;
        console.log(`smoke: PBI-57 大剣寸法 既定 ${dimStr(gsOn)} -> URL ${dimStr(gsDim)} (同 tick ${gsOn.tick}/${gsDim.tick}) | ハンマー 既定 ${dimStr(fxOn)} / 大剣 URL 付き ${dimStr(fxDim)}`);
        if (gsDim.timeout || gsDim.tick !== gsOn.tick || gsDim.pitch !== gsOn.pitch || !(gsDim.dims?.trailW > gsOn.dims?.trailW) || !(gsDim.dims?.sideW > gsOn.dims?.sideW) || !(gsDim.shadowR > gsOn.shadowR) || gsDim.dims?.ringW !== 0.3 || gsOn.dims?.ringW !== 0.12) errors.push(`PBI-57 大剣の寸法スライダーで寸法が変わらない 既定 ${dimStr(gsOn)} URL ${dimStr(gsDim)}`);
        if (fxDim.timeout || JSON.stringify(fxDim.dims) !== JSON.stringify(fxOn.dims) || fxDim.shadowR !== fxOn.shadowR || JSON.stringify(fxDim.scr) !== JSON.stringify(fxOn.scr)) errors.push(`PBI-57 大剣の寸法スライダーでハンマーが変わる 既定 ${dimStr(fxOn)} 大剣URL ${dimStr(fxDim)}`);
      }
    } finally {
      await wp.close();
    }
  });
  T(async () => {
    const { wp, W } = await weaponPage(true);
    await lightDraw(wp); // PBI-65b: tick 送りの節なので描画だけ間引く（節 19・21 で各約 5s 短縮、数値行は不変）
    try {
      // PBI-14a: 槍は Q のサイクルに入る（剣 → 大剣 → 槍 → ハンマー）。突きは剣・大剣の半径の外の敵に届き、続けて入力で払いが出る
      await wp.goto(pathToFileURL(html).href);
      await wp.waitForTimeout(300);
      await wp.keyboard.press('KeyQ');
      await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const sp0 = await W();
      if (sp0.id !== 'spear' || !sp0.label.includes('槍')) errors.push(`Q 2 回で槍にならない ${JSON.stringify(sp0)}`);
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&holdMoves=0&hitFeedback=1`);
      await wp.waitForTimeout(300);
      // 最も遠い敵（剣 2.4・大剣 3.0 の外）へ向け、AI は止める
      const far = await wp.evaluate(() => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        const es = window.__enemies.map((e) => ({ id: e.id, dx: e.root.position.x - p.x, dz: e.root.position.z - p.z }));
        const f = es.reduce((a, b) => (Math.hypot(b.dx, b.dz) > Math.hypot(a.dx, a.dz) ? b : a));
        window.__player.facing = Math.atan2(-f.dz, f.dx);
        return { id: f.id, d: Math.hypot(f.dx, f.dz) };
      });
      if (!(far.d > 3.0)) errors.push(`遠い敵が剣(2.4)・大剣(3.0)の半径の内側にいる ${JSON.stringify(far)}`);
      const sp1 = await wp.evaluate(() => ({ hits: window.__gfl.hits, swings: window.__gfl.swings }));
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(60);
      await wp.keyboard.press('Space'); // 突きの途中の入力 → 硬直明けに払い
      const thrustHit = await wp.waitForFunction((h) => window.__gfl.hits > h, sp1.hits, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
      const swept = await wp.waitForFunction((s) => window.__gfl.swings >= s + 2 && window.__gfl.attackStep === 1, sp1.swings, { timeout: 1500, polling: 'raf' }).then(() => true, () => false);
      if (!thrustHit) errors.push(`槍の突きが遠い敵（${far.id} 距離 ${far.d.toFixed(2)}）に当たらない`);
      if (!swept) errors.push(`突きの後に続けて入力しても払いが出ない ${JSON.stringify(await wp.evaluate(() => ({ s: window.__gfl.swings, step: window.__gfl.attackStep })))}`);
      console.log(`smoke: spear thrust -> ${far.id} d=${far.d.toFixed(2)} hit=${thrustHit} chain=${swept}`);
      // PBI-36: 槍で右へ突き → 上を押し続けながら払いへ連携。層 attackFacingLock ON なら開始時と終了時の攻撃の向きの差 0、OFF（S013）は払いが上を向く
      const facingRun = async (lock) => {
        await wp.goto(`${pathToFileURL(html).href}?weapon=spear&holdMoves=0&softAim=0&attackFacingLock=${lock ? 1 : 0}`);
        await wp.waitForTimeout(300);
        await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); window.__player.facing = 0; });
        const s0 = await wp.evaluate(() => window.__gfl.swings);
        await wp.keyboard.press('Space');
        await wp.waitForFunction((s) => window.__gfl.swings > s, s0, { timeout: 1000, polling: 'raf' }).catch(() => {});
        const start = await wp.evaluate(() => window.__gfl.attackFacing);
        await wp.keyboard.down('ArrowUp');
        await wp.waitForTimeout(60);
        await wp.keyboard.press('Space');
        const chained = await wp.waitForFunction(() => window.__gfl.attackStep === 1, null, { timeout: 1500, polling: 'raf' }).then(() => true, () => false);
        await wp.waitForTimeout(500);
        await wp.keyboard.up('ArrowUp');
        const end = await wp.evaluate(() => ({ a: window.__gfl.attackFacing, body: window.__player.facing }));
        return { chained, start, end: end.a, body: end.body, diff: Math.abs(end.a - start) };
      };
      const lockOn = await facingRun(true);
      const lockOff = await facingRun(false);
      if (!lockOn.chained || !lockOff.chained) errors.push(`PBI-36 槍の払いへ連携しない ${JSON.stringify({ lockOn, lockOff })}`);
      if (!(Math.abs(lockOn.body - Math.PI / 2) < 1e-6)) errors.push(`PBI-36 上移動で体の向きが上にならない body=${lockOn.body}`);
      if (lockOn.diff !== 0) errors.push(`PBI-36 層 ON で攻撃の向きが変わった start=${lockOn.start} end=${lockOn.end}`);
      if (!(Math.abs(lockOff.end - Math.PI / 2) < 1e-6)) errors.push(`PBI-36 層 OFF で S013 と同じ（払いが上向き）にならない ${JSON.stringify(lockOff)}`);
      // QA S014: 剣（連携なし）は attackFacingLock の既定 ON でも S013 と同挙動。振りの途中で上へ動いても攻撃の向きは ON/OFF で同じ
      const swordFacing = async (lock) => {
        await wp.goto(`${pathToFileURL(html).href}?attackFacingLock=${lock ? 1 : 0}`);
        await wp.waitForTimeout(300);
        await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); window.__player.facing = 0; });
        await wp.keyboard.press('Space');
        await wp.waitTicks(smokeTicks.inputLead); // PBI-55c: 振り始めを先に進めてから上を押す（同じ tick に入れない）
        await wp.keyboard.down('ArrowUp');
        await wp.waitForTimeout(150);
        const mid = await wp.evaluate(() => window.__gfl.attackFacing);
        await wp.keyboard.up('ArrowUp');
        return mid;
      };
      const swOn = await swordFacing(true);
      const swOff = await swordFacing(false);
      if (swOn !== swOff) errors.push(`剣の攻撃の向きが attackFacingLock ON/OFF で違う on=${swOn} off=${swOff}`);
      console.log(`smoke: sword attackFacing lock on=${swOn} off=${swOff}`);
      console.log(`smoke: attackFacingLock ON start=${lockOn.start.toFixed(4)} end=${lockOn.end.toFixed(4)} diff=${lockOn.diff.toFixed(4)} body=${lockOn.body.toFixed(4)} | OFF start=${lockOff.start.toFixed(4)} end=${lockOff.end.toFixed(4)} diff=${lockOff.diff.toFixed(4)}`);
      // PBI-36b: 層 momentumLink。右へ動きながら右へ振ると踏み込みが上乗せされる（静止時 0）。槍の連携で上移動中に右の払いへ移ると体が数 tick で右へ向き直る
      {
        const surge = async (link, moving) => {
          await wp.goto(`${pathToFileURL(html).href}?hitReaction=1&momentumLink=${link ? 1 : 0}`); // hitReaction: ノックバックを測るため
          await wp.waitForTimeout(300);
          // PBI-48: 敵 0 を右 2.2m（移動 100ms の後に剣が届く距離）に置き、他は左へ寄せる。実際の踏み込み距離とノックバック量を測る
          await wp.evaluate(() => {
            if (window.__ai.enabled) window.__ai.toggle();
            window.__player.facing = 0;
            const p = window.__player.position;
            window.__enemies.forEach((e, i) => { e.root.position.set(p.x + (i === 0 ? 2.2 : -6), 0, p.z + (i === 0 ? 0 : (i - 3) * 1.2)); });
          });
          await wp.waitForTimeout(400);
          if (moving) { await wp.keyboard.down('ArrowRight'); await wp.waitForTimeout(100); }
          const s0 = await wp.evaluate(() => ({ s: window.__gfl.swings, h: window.__gfl.hits }));
          await wp.keyboard.press('Space');
          await wp.waitForFunction((s) => window.__gfl.swings > s, s0.s, { timeout: 1000, polling: 'raf' }).catch(() => {});
          await wp.waitForTimeout(50);
          if (moving) await wp.keyboard.up('ArrowRight');
          await wp.waitForTimeout(500);
          return wp.evaluate((h0) => ({ step: window.__gfl.momentumStep, v: window.__gfl.momentumSpeed, moved: window.__combat.lastSurgeMoved, pushed: window.__gfl.pushed, hits: window.__gfl.hits - h0 }), s0.h);
        };
        const still = await surge(true, false);
        const run = await surge(true, true);
        const runOff = await surge(false, true);
        if (!(still.step === 0 && run.step > still.step)) errors.push(`PBI-36b 移動中の振りで踏み込みが伸びない ${JSON.stringify({ still, run })}`);
        if (runOff.step !== 0) errors.push(`PBI-36b 層 OFF で踏み込みが上乗せされた ${JSON.stringify(runOff)}`);
        // PBI-48: 実踏み込み距離（予定どおり動いたか）とノックバックの上乗せ（移動中 > 静止 ≒ 層 OFF）
        if (Math.abs(run.moved - run.step) > 1e-3 || still.moved !== 0 || runOff.moved !== 0) errors.push(`PBI-48 実踏み込み距離が予定と違う ${JSON.stringify({ still, run, runOff })}`);
        if (!(still.hits > 0 && run.hits > 0 && runOff.hits > 0)) errors.push(`PBI-48 momentumLink のノックバック計測で当たらない ${JSON.stringify({ still, run, runOff })}`);
        else if (!(run.pushed > still.pushed + 1e-3) || !(run.pushed > runOff.pushed + 1e-3)) errors.push(`PBI-48 移動中の振りでノックバックが伸びない ${JSON.stringify({ still, run, runOff })}`);
        console.log(`smoke: momentumLink actual step still=${still.moved.toFixed(3)} moving=${run.moved.toFixed(3)} (plan ${run.step.toFixed(3)}) off=${runOff.moved.toFixed(3)} | knockback still=${still.pushed.toFixed(3)} moving=${run.pushed.toFixed(3)} (+${(run.pushed - still.pushed).toFixed(3)}m, x${(run.pushed / Math.max(still.pushed, 1e-9)).toFixed(3)}) off moving=${runOff.pushed.toFixed(3)}`);
        // PBI-55a: 並列実行で壁時計の待ちがぶれて落ちたため、?fixedClock=1 + __gfl.tick で数える待ち（tuning SMOKE_TICKS）に置き換え
        const turnRun = async (link) => {
          await wp.goto(`${pathToFileURL(html).href}?weapon=spear&holdMoves=0&softAim=0&momentumLink=${link ? 1 : 0}&fixedClock=1`);
          await wp.waitForFunction(() => !!window.__smokeTicks && !!window.__gfl, null, { timeout: 5000 });
          return wp.evaluate((on) => new Promise((res) => {
            const g = window.__gfl;
            const T = window.__smokeTicks;
            const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
            const until = (pred) => new Promise((ok) => { const f = () => (pred() ? ok() : (window.__smokeRaf || requestAnimationFrame)(f)); f(); });
            (async () => {
              await until(() => g.tick >= T.turnSettle);
              if (window.__ai.enabled) window.__ai.toggle();
              window.__player.facing = 0;
              const s0 = g.swings;
              const t1 = g.tick;
              key('keydown', 'Space'); key('keyup', 'Space');
              await until(() => g.swings > s0 || g.tick >= t1 + T.turnWaitMax);
              const t2 = g.tick;
              key('keydown', 'ArrowUp');
              await until(() => g.tick >= t2 + T.turnMoveLead);
              const t3 = g.tick;
              key('keydown', 'Space'); key('keyup', 'Space');
              await until(() => g.attackStep === 1 || g.tick >= t3 + T.turnWaitMax);
              const chained = g.attackStep === 1;
              const t4 = g.tick;
              if (on) await until(() => g.turnTicks >= 0 || g.tick >= t4 + T.turnWaitMax);
              else await until(() => g.tick >= t4 + T.turnOffRead);
              const r = { chained, ticks: g.turnTicks, body: g.bodyFacing, attack: g.attackFacing, facing: window.__player.facing };
              key('keyup', 'ArrowUp');
              res(r);
            })();
          }), link);
        };
        const tOn = await turnRun(true);
        const tOff = await turnRun(false);
        if (!tOn.chained || !(tOn.ticks >= 1 && tOn.ticks <= 10) || Math.abs(tOn.body - tOn.attack) > 1e-3) errors.push(`PBI-36b 体の向きが数 tick で攻撃方向へ揃わない ${JSON.stringify(tOn)}`);
        if (Math.abs(tOff.body - Math.PI / 2) > 1e-6 || tOff.attack !== 0) errors.push(`PBI-36b 層 OFF で 36 と同挙動にならない（体=移動の向き・攻撃=右） ${JSON.stringify(tOff)}`);
        console.log(`smoke: momentumLink step still=${still.step.toFixed(3)} moving=${run.step.toFixed(3)} (v=${run.v.toFixed(2)}) off=${runOff.step.toFixed(3)} | turn ON ticks=${tOn.ticks} body=${tOn.body.toFixed(4)} attack=${tOn.attack.toFixed(4)} | OFF body=${tOff.body.toFixed(4)} attack=${tOff.attack.toFixed(4)}`);
      }
      // PBI-37: 層 holdMoves ON で槍の短押し=突き（line）だけ、長押し=払い（arc）だけ。しきい値 holdThreshold は URL で復元
      {
        await wp.goto(`${pathToFileURL(html).href}?weapon=spear&holdThreshold=0.25`);
        await wp.waitForTimeout(300);
        const th = await wp.evaluate(() => {
          if (window.__ai.enabled) window.__ai.toggle();
          const log = [];
          window.__holdLog = log;
          let s = window.__gfl.swings;
          // PBI-55c: tick 送り（同期フレーム）でも振りの切り替わりを取りこぼさないよう、毎フレームの監視 __smokeEach で見る
          window.__smokeEach(() => { if (window.__holdLog !== log) return false; if (window.__gfl.swings !== s) { s = window.__gfl.swings; log.push(window.__gfl.hitShape); } return true; });
          return window.__tuning.get('holdThreshold');
        });
        if (th !== 0.25) errors.push(`URL から holdThreshold が復元されない ${th}`);
        await wp.keyboard.press('Space');
        await wp.waitForTimeout(80);
        await wp.keyboard.press('Space'); // 突きの途中の短押し → 次も突き（自動の払いは出ない）
        await wp.waitForTimeout(800);
        const tapLog = await wp.evaluate(() => window.__holdLog.slice());
        await wp.keyboard.down('Space');
        await holdFor(wp, th * 1000 + 200); // PBI-60
        await wp.keyboard.up('Space');
        await wp.waitForTimeout(800);
        const holdLog = (await wp.evaluate(() => { const l = window.__holdLog.slice(); window.__holdLog = null; return l; })).slice(tapLog.length);
        if (tapLog.join() !== 'line,line') errors.push(`PBI-37 槍の短押しが突きだけにならない ${tapLog}`);
        if (holdLog.join() !== 'arc') errors.push(`PBI-37 槍の長押しが払いだけにならない ${holdLog}`);
        console.log(`smoke: holdMoves spear tap hitShape=${tapLog.join('+')} hold hitShape=${holdLog.join('+')} threshold=${th}`);
        // PBI-37c: 槍は holdMoves 既定 ON（上は URL に holdMoves なし）。URL は槍既定との差分のみ、OFF は holdMoves=0 で載る
        const hq = await wp.evaluate(() => ({ on: window.__layers.isOn('holdMoves'), q: window.__urlState.query() }));
        if (!hq.on || new URLSearchParams(hq.q).get('holdMoves') !== null) errors.push(`PBI-37c 槍の holdMoves 既定 ON が URL 差分にならない ${JSON.stringify(hq)}`);
        await wp.evaluate(() => document.querySelector('button[data-layer="holdMoves"]').click());
        const hqOff = await wp.evaluate(() => ({ on: window.__layers.isOn('holdMoves'), q: window.__urlState.query() }));
        if (hqOff.on || new URLSearchParams(hqOff.q).get('holdMoves') !== '0') errors.push(`PBI-37c 槍で holdMoves をトグル OFF にして URL に載らない ${JSON.stringify(hqOff)}`);
        // 剣から Q で槍へ → ON で始まる。ハンマー・二刀へ切り替えると OFF に戻る
        await wp.goto(pathToFileURL(html).href);
        await wp.waitForTimeout(300);
        const seq = [];
        for (let i = 0; i < 5; i++) {
          seq.push(await wp.evaluate(() => `${window.__gfl.weapon}:${window.__layers.isOn('holdMoves') ? 1 : 0}`));
          await wp.keyboard.press('KeyQ');
          await wp.waitForTimeout(80);
        }
        if (seq.join() !== 'sword:0,greatsword:0,spear:1,hammer:0,twin:0') errors.push(`PBI-37c 武器ごとの holdMoves 既定が違う ${seq}`);
        console.log(`smoke: holdMoves 37c default spear on=${hq.on} url=${hq.q || '(empty)'} | toggle off url=${hqOff.q} | switch ${seq.join(' ')}`);
        await wp.goto(`${pathToFileURL(html).href}?weapon=spear`); // 以下の 14c の確認は槍の既定で
        await wp.waitForTimeout(300);
      }
      // PBI-14c: 槍の layerDefaults（仮値）が効き、判定スライダーが URL で復元され、短くすると遠い敵に届かない
      const spDef = await wp.evaluate(() => ({ hs: window.__tuning.get('hitStopFirst'), kf: window.__tuning.get('knockbackForward') }));
      if (spDef.hs !== 2 || spDef.kf !== 0.7) errors.push(`槍の layerDefaults が適用されない ${JSON.stringify(spDef)}`);
      // 突きの軌跡は判定の長さ（spearLength）まで伸びた直線の帯。伸び切ったら撮影用に軌跡を止めて撮る（突き 1 回だけ）
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&hitFeedback=1`);
      await wp.waitForTimeout(300);
      const wantLen = await wp.evaluate((fid) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        const e = window.__enemies.find((x) => x.id === fid);
        window.__player.facing = Math.atan2(-(e.root.position.z - p.z), e.root.position.x - p.x);
        const L = window.__tuning.get('spearLength');
        const f = () => { if (window.__gfl.trailReach > L * 0.9) { window.__gfl.freezeFx = true; return false; } return true; };
        if (f()) window.__smokeEach(f); // PBI-55c: 同期フレームでも伸び切った tick で止める
        return L;
      }, far.id);
      await wp.keyboard.press('Space');
      const trailLine = await wp.waitForFunction(() => window.__gfl.freezeFx, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
      if (!trailLine) errors.push(`突きの軌跡が判定の長さ ${wantLen} まで出ない（trailReach=${await wp.evaluate(() => window.__gfl.trailReach)}）`);
      await wp.waitForTimeout(100);
      await wp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-thrust.png') });
      await wp.evaluate(() => { window.__gfl.freezeFx = false; });
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&softAim=0&spearLength=2&spearSweepDeg=60&spearThrustRecovery=0.3&spearBackDur=0.3&spearTrailLife=0.4&spearTrailWidth=1.2`);
      await wp.waitForTimeout(300);
      const spUrl = await wp.evaluate(() => ['spearLength', 'spearSweepDeg', 'spearThrustRecovery', 'spearBackDur', 'spearTrailLife', 'spearTrailWidth'].map((id) => window.__tuning.get(id)));
      if (JSON.stringify(spUrl) !== JSON.stringify([2, 60, 0.3, 0.3, 0.4, 1.2])) errors.push(`槍のスライダーが URL で復元されない ${JSON.stringify(spUrl)}`);
      await wp.evaluate((fid) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        const e = window.__enemies.find((x) => x.id === fid);
        window.__player.facing = Math.atan2(-(e.root.position.z - p.z), e.root.position.x - p.x);
      }, far.id);
      const shortH = await wp.evaluate(() => window.__gfl.hits);
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(400);
      const shortHits = (await wp.evaluate(() => window.__gfl.hits)) - shortH;
      if (shortHits !== 0) errors.push(`spearLength=2 でも遠い敵（距離 ${far.d.toFixed(2)}）に当たった`);
      console.log(`smoke: spear 14c defaults=${JSON.stringify(spDef)} url=${JSON.stringify(spUrl)} trailLine=${trailLine} shortHits=${shortHits}`);
      // PBI-14b: 層 spearStep OFF では退かない（14a と同じ）。ON で突きの後に後方へ退き、突きの途中の入力で払いが出る
      const pos = () => wp.evaluate(() => ({ x: window.__player.position.x, z: window.__player.position.z, f: window.__player.facing }));
      const back = (a, b) => -((b.x - a.x) * Math.cos(a.f) - (b.z - a.z) * Math.sin(a.f)); // 向きと逆向きへの移動量
      await wp.waitForTimeout(500);
      const off0 = await pos();
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(500);
      const offBack = back(off0, await pos());
      if (Math.abs(offBack) > 1e-6) errors.push(`spearStep OFF で突きの後に動いた ${offBack}`);
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&holdMoves=0&softAim=0&spearStep=1`);
      await wp.waitForTimeout(300);
      await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
      const on0 = await pos();
      const on0s = await wp.evaluate(() => window.__gfl.swings);
      const wantBack = await wp.evaluate(() => window.__tuning.get('spearBackDist'));
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(60);
      await wp.keyboard.press('Space');
      const onSwept = await wp.waitForFunction((s) => window.__gfl.swings >= s + 2 && window.__gfl.attackStep === 1, on0s, { timeout: 1500, polling: 'raf' }).then(() => true, () => false);
      await wp.waitForTimeout(400);
      const onBack = back(on0, await pos());
      if (!(Math.abs(onBack - wantBack) < 0.05)) errors.push(`spearStep ON で突きの後に ${wantBack} 退かない（${onBack.toFixed(3)}）`);
      if (!onSwept) errors.push('spearStep ON で突きの途中の入力から払いが出ない');
      console.log(`smoke: spearStep off back=${offBack.toFixed(3)} on back=${onBack.toFixed(3)}/${wantBack} chain=${onSwept}`);
      // PBI-14d: 入力バッファの失効。バッファ（spearBuffer）を硬直明けより十分短くし、突きの直後に押した入力は捨てられて払いが出ない
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&holdMoves=0&spearStep=1&spearBuffer=0.03&spearCancel=0`);
      await wp.waitForTimeout(300);
      const bx0 = await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); return window.__gfl.swings; });
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(20);
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(700);
      const bx = await wp.evaluate(() => ({ swings: window.__gfl.swings, step: window.__gfl.attackStep }));
      if (bx.swings !== bx0 + 1) errors.push(`入力バッファを過ぎた入力が捨てられない（払いが出た）${JSON.stringify({ bx0, bx })}`);
      console.log(`smoke: spear buffer expiry swings +${bx.swings - bx0} (期待 +1)`);
    } finally {
      await wp.close();
    }
  }, true);
  // PBI-37b: 層 holdMoves ON で剣・大剣・二刀の短押しと長押しが別の motion（tick 送り）。OFF は押した長さで技が変わらない（S013）
  T(async () => {
    const { wp } = await weaponPage(true);
    try {
      const sig = () => {
        const c = window.__combat; const st = c.step; const m = st.motion; const D = 180 / Math.PI;
        return `#${c.stepIndex}:${st.hitShape.kind}/${m.kind ?? 'sweep'}/arc${Math.round(m.arc * D)}/wu${+(m.windup ?? 0).toFixed(3)}${st.dash ? `/dash${st.dash.distance}` : ''}`;
      };
      const run = async (weapon, hm) => {
        await wp.goto(`${pathToFileURL(html).href}?weapon=${weapon}&holdMoves=${hm}&holdThreshold=0.25&softAim=0&lunge=0`);
        await wp.waitForTimeout(300);
        await wp.evaluate((src) => {
          if (window.__ai.enabled) window.__ai.toggle();
          const sigOf = (0, eval)(`(${src})`);
          const log = [];
          window.__hm37b = log;
          let s = window.__gfl.swings;
          window.__smokeEach(() => { if (window.__hm37b !== log) return false; if (window.__gfl.swings !== s) { s = window.__gfl.swings; log.push(sigOf()); } return true; });
        }, sig.toString());
        const p0 = await wp.evaluate(() => ({ x: window.__player.position.x, z: window.__player.position.z }));
        await wp.keyboard.press('Space');
        await wp.waitForTimeout(80);
        if (weapon === 'twin') await wp.keyboard.press('Space'); // 剣舞の途中の短押し → 次の段（自動の突進斬りは出ない）
        await wp.waitForTimeout(1500);
        const tap = await wp.evaluate(() => window.__hm37b.slice());
        const p1 = await wp.evaluate(() => ({ x: window.__player.position.x, z: window.__player.position.z, idx: window.__combat.stepIndex }));
        await wp.keyboard.down('Space');
        await holdFor(wp, 450); // PBI-60
        await wp.keyboard.up('Space');
        await wp.waitForTimeout(1500);
        const hold = (await wp.evaluate(() => { const l = window.__hm37b.slice(); window.__hm37b = null; return l; })).slice(tap.length);
        const p2 = await wp.evaluate(() => ({ x: window.__player.position.x, z: window.__player.position.z }));
        const moved = (a, b) => Math.hypot(b.x - a.x, b.z - a.z);
        return { tap, hold, tapMove: moved(p0, p1), holdMove: moved(p1, p2) };
      };
      const out = [];
      for (const weapon of ['sword', 'greatsword', 'twin']) {
        const on = await run(weapon, 1);
        const off = await run(weapon, 0);
        const nTap = weapon === 'twin' ? 2 : 1;
        if (on.tap.length !== nTap || on.hold.length !== 1 || on.tap.includes(on.hold[0])) errors.push(`PBI-37b ${weapon} 短押しと長押しが別の motion にならない ${JSON.stringify(on)}`);
        if (weapon === 'twin' && (on.tap[0] === on.tap[1] || !/dash/.test(on.hold[0]) || !(on.holdMove > 1))) errors.push(`PBI-37b 二刀の剣舞が進まない/突進斬りで進まない ${JSON.stringify(on)}`);
        if (weapon === 'greatsword' && !/:circle\/slam/.test(on.tap[0] ?? '')) errors.push(`PBI-37b 大剣の短押しが縦斬りでない ${on.tap}`);
        if (off.hold.length !== 1 || off.hold[0] !== off.tap[0] || off.hold.some((x) => /dash/.test(x))) errors.push(`PBI-37b ${weapon} 層 holdMoves OFF で押した長さで技が変わる ${JSON.stringify(off)}`);
        out.push(`${weapon} ON tap=${on.tap.join('+')} hold=${on.hold.join('+')} holdMove=${on.holdMove.toFixed(2)} | OFF tap=${off.tap.join('+')} hold=${off.hold.join('+')}`);
      }
      for (const l of out) console.log(`smoke: holdMoves 37b ${l}`);
    } finally {
      await wp.close();
    }
  });
  T(async () => {
    const { wp, W } = await weaponPage(true);
    await lightDraw(wp); // PBI-65b: tick 送りの節なので描画だけ間引く（節 19・21 で各約 5s 短縮、数値行は不変）
    const q = await qRes;
    if (!q) return;
    const { w0, w1 } = q;
    try {
      // PBI-15a: ハンマーは Q 3 回（剣 → 大剣 → 槍 → ハンマー）。layerDefaults で重いヒットストップ。溜めの間は振らず、溜め明けに 1 振りで当たる
      {
        await wp.goto(pathToFileURL(html).href);
        await wp.waitForTimeout(300);
        for (let i = 0; i < 3; i++) await wp.keyboard.press('KeyQ');
        await wp.waitForTimeout(100);
        const hm = await W();
        if (hm.id !== 'hammer' || !hm.label.includes('ハンマー')) errors.push(`Q 3 回でハンマーにならない ${JSON.stringify(hm)}`);
        if (!(hm.hs > w1.hs)) errors.push(`ハンマーのヒットストップが大剣（${w1.hs}）より重くない ${hm.hs}`);
        const hd = await wp.evaluate(() => {
          if (window.__ai.enabled) window.__ai.toggle();
          const p = window.__player.position;
          const es = window.__enemies.map((e) => ({ dx: e.root.position.x - p.x, dz: e.root.position.z - p.z }));
          const n = es.reduce((a, b) => (Math.hypot(b.dx, b.dz) < Math.hypot(a.dx, a.dz) ? b : a));
          window.__player.facing = Math.atan2(-n.dz, n.dx);
          window.__layers.set('hammerCharge', true);
          return { d: Math.hypot(n.dx, n.dz), windup: window.__tuning.get('hammerWindup'), swings: window.__gfl.swings, hits: window.__gfl.hits };
        });
        if (!(hd.d < 2.6)) errors.push(`ハンマーの半径内に敵がいない d=${hd.d}`);
        // PBI-15c: 押し続けで溜め、離して振る。溜め上限を過ぎても押している間は振らない。溜め切り = power 1
        await wp.keyboard.down('Space');
        await holdFor(wp, hd.windup * 1000 + 250); // PBI-60: 実時間だと負荷で溜め切りに届かないことがあった
        const mid = await wp.evaluate(() => ({ swings: window.__gfl.swings, hits: window.__gfl.hits, charge: window.__gfl.charge }));
        if (mid.swings !== hd.swings || mid.hits !== hd.hits) errors.push(`ハンマーの溜め（押している間）に振り/ヒットが出た ${JSON.stringify(mid)}`);
        if (mid.charge !== 1) errors.push(`ハンマーが溜め切りにならない charge=${mid.charge}`);
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-charge.png') });
        await wp.keyboard.up('Space');
        const hHit = await wp.waitForFunction((h) => window.__gfl.hits > h, hd.hits, { timeout: 2500, polling: 'raf' }).then(() => true, () => false);
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-hammer.png') });
        const hFull = await wp.evaluate(() => ({ swings: window.__gfl.swings, power: window.__gfl.power }));
        if (!hHit || hFull.swings !== hd.swings + 1) errors.push(`ハンマーの 1 振りが当たらない hit=${hHit} swings ${hd.swings} -> ${hFull.swings}`);
        if (hFull.power !== 1) errors.push(`溜め切りの振りが最大の強さでない power=${hFull.power}`);
        // 短押し: 最小溜めで振り、強さが minPower（溜め切りより弱い）
        await wp.waitForFunction(() => window.__gfl.charge === 0, null, { timeout: 3000 }).catch(() => {});
        await wp.waitForTimeout(500);
        const sh0 = await wp.evaluate(() => ({ swings: window.__gfl.swings, min: window.__tuning.get('hammerMinPower') }));
        await wp.keyboard.press('Space');
        const shortSwung = await wp.waitForFunction((s) => window.__gfl.swings > s, sh0.swings, { timeout: 1500, polling: 'raf' }).then(() => true, () => false);
        const shortPow = await wp.evaluate(() => window.__gfl.power);
        if (!shortSwung || !(Math.abs(shortPow - sh0.min) < 1e-6 && shortPow < hFull.power)) errors.push(`短押しで弱い振りにならない swung=${shortSwung} power=${shortPow} min=${sh0.min}`);
        console.log(`smoke: hammer charge full power=${hFull.power} short power=${shortPow}`);
        // URL 共有: 溜め・振りの時間・ヒットストップが復元される
        await wp.goto(`${pathToFileURL(html).href}?weapon=hammer&hammerWindup=0.2&hammerDuration=0.5&hitStopFirst=11`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
        const hu = await wp.evaluate(() => ({ id: window.__gfl.weapon, v: ['hammerWindup', 'hammerDuration', 'hitStopFirst'].map((id) => window.__tuning.get(id)) }));
        if (hu.id !== 'hammer' || hu.v.join() !== '0.2,0.5,11') errors.push(`URL からハンマーの調整値が復元されない ${JSON.stringify(hu)}`);
        console.log(`smoke: hammer hs=${hm.hs} windup=${hd.windup} hit=${hHit} url=${JSON.stringify(hu)}`);
        // PBI-15b: 層 hammerShockwave OFF（既定）では輪も押しも出ない（上の 2 振りで確認）。ON で着弾点から輪が広がり、遠い敵ほど遅れて押される
        const swOff = await wp.evaluate(() => ({ pushes: window.__shockwave.pushes, active: window.__shockwave.active }));
        if (swOff.pushes !== 0 || swOff.active !== 0) errors.push(`hammerShockwave OFF なのに衝撃波が出た ${JSON.stringify(swOff)}`);
        // PBI-15e: 押し上限は KNOCKBACK.maxDistance（1m）と別（shockwaveMaxPush）。強さを上げると 1m を超えて押せる
        await wp.goto(`${pathToFileURL(html).href}?weapon=hammer&hammerShockwave=1&shockwaveSpeed=4&shockwaveStrength=20`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
        await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
        await wp.keyboard.down('Space');
        await holdFor(wp, 200); // PBI-60
        await wp.keyboard.up('Space');
        const ringSeen = await wp.waitForFunction(() => window.__shockwave.ringRadius > 1, null, { timeout: 3000, polling: 'raf' }).then(() => true, () => false);
        await wp.evaluate(() => { window.__gfl.freezeFx = true; });
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-shockwave.png') });
        await wp.evaluate(() => { window.__gfl.freezeFx = false; });
        await wp.waitForFunction(() => window.__shockwave.active === 0, null, { timeout: 4000 }).catch(() => {});
        const swLog = await wp.evaluate(() => window.__shockwave.log.slice());
        const swPush = await wp.evaluate(() => ({ pushed: window.__gfl.pushed, kbMax: window.__tuning.get('knockbackMaxDist'), cap: window.__tuning.get('shockwaveMaxPush') }));
        if (!(swPush.pushed > swPush.kbMax && swPush.pushed <= swPush.cap + 1e-6)) errors.push(`衝撃波が KNOCKBACK.maxDistance を超えて押せない ${JSON.stringify(swPush)}`);
        console.log(`smoke: shockwave push ${swPush.pushed.toFixed(2)}m (kb cap ${swPush.kbMax}, shockwave cap ${swPush.cap})`);
        const near = swLog.reduce((a, b) => (b.dist < a.dist ? b : a), swLog[0]);
        const far = swLog.reduce((a, b) => (b.dist > a.dist ? b : a), swLog[0]);
        if (!ringSeen) errors.push('hammerShockwave ON で衝撃波の輪が出ない');
        if (swLog.length < 2 || !(far.dist > near.dist && far.t > near.t)) errors.push(`衝撃波で遠い敵が近い敵より遅れて押されない ${JSON.stringify(swLog)}`);
        console.log(`smoke: hammer shockwave ring=${ringSeen} pushes=${swLog.length} near ${near?.dist.toFixed(2)}@${near?.t.toFixed(3)}s far ${far?.dist.toFixed(2)}@${far?.t.toFixed(3)}s`);
        // PBI-15d: 溜めの強さがヒットストップ・押し距離に効く（早離し < 溜め切り）。hammerCharge OFF は自動 windup（押したままでも振る・強さ 1・溜め切りと同じ手応え）
        const feelRun = async (q, holdMs) => {
          await wp.goto(`${pathToFileURL(html).href}?weapon=hammer&hitFeedback=1&hitReaction=1${q}`);
          await wp.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
          const b = await wp.evaluate(() => {
            if (window.__ai.enabled) window.__ai.toggle();
            const p = window.__player.position;
            const n = window.__enemies.map((e) => ({ dx: e.root.position.x - p.x, dz: e.root.position.z - p.z })).reduce((a, c) => (Math.hypot(c.dx, c.dz) < Math.hypot(a.dx, a.dz) ? c : a));
            window.__player.facing = Math.atan2(-n.dz, n.dx);
            return window.__gfl.hits;
          });
          await wp.keyboard.down('Space');
          await holdFor(wp, holdMs); // PBI-60
          await wp.keyboard.up('Space');
          const hit = await wp.waitForFunction((h) => window.__gfl.hits > h, b, { timeout: 2500, polling: 'raf' }).then(() => true, () => false);
          await wp.waitForTimeout(600);
          return { hit, ...(await wp.evaluate(() => ({ hs: window.__gfl.hitStopSwing, push: window.__gfl.pushed, power: window.__gfl.power }))) };
        };
        const wu = HAMMER_FEEL_HOLD_MS;
        const fShort = await feelRun('&hammerCharge=1', 0);
        const fFull = await feelRun('&hammerCharge=1', wu);
        const fAuto = await feelRun('', wu);
        if (!fShort.hit || !fFull.hit || !(fShort.hs < fFull.hs && fShort.push < fFull.push)) errors.push(`早離しと溜め切りでヒットストップ/押し距離の差が出ない short=${JSON.stringify(fShort)} full=${JSON.stringify(fFull)}`);
        if (!fAuto.hit || fAuto.power !== 1 || fAuto.hs !== fFull.hs || Math.abs(fAuto.push - fFull.push) > 1e-6) errors.push(`hammerCharge OFF（自動 windup）の手応えが倍率 1 でない auto=${JSON.stringify(fAuto)} full=${JSON.stringify(fFull)}`);
        // PBI-37: 層 holdMoves ON のハンマー。短押し（早離し）=溜めなしの速い一撃、長押し=溜め振り。手応えの数値は S013 の早離し/溜め切りと同じ
        const hTap = await feelRun('&hammerCharge=1&holdMoves=1', 0);
        const hHold = await feelRun('&hammerCharge=1&holdMoves=1', wu);
        if (!hTap.hit || !hHold.hit || hTap.hs !== fShort.hs || hHold.hs !== fFull.hs || Math.abs(hTap.push - fShort.push) > 1e-6 || Math.abs(hHold.push - fFull.push) > 1e-6 || hTap.power !== fShort.power || hHold.power !== fFull.power) errors.push(`PBI-37 ハンマーの短押し/長押しが S013 の早離し/溜め切りと違う tap=${JSON.stringify(hTap)} hold=${JSON.stringify(hHold)}`);
        console.log(`smoke: holdMoves hammer tap hs=${hTap.hs} push=${hTap.push.toFixed(2)} power=${hTap.power} / hold hs=${hHold.hs} push=${hHold.push.toFixed(2)} power=${hHold.power}`);
        // QA S014: holdMoves ON・hammerCharge OFF の組み合わせ。短押し=速い一撃（minPower）、長押し=自動 windup の振り（強さ 1、S013 の hammerCharge OFF と同じ手応え）
        const xTap = await feelRun('&holdMoves=1', 0);
        const xHold = await feelRun('&holdMoves=1', wu);
        if (!xTap.hit || xTap.power !== fShort.power || xTap.hs !== fShort.hs) errors.push(`holdMoves ON・hammerCharge OFF の短押しが速い一撃にならない tap=${JSON.stringify(xTap)}`);
        if (!xHold.hit || xHold.power !== 1 || xHold.hs !== fAuto.hs || Math.abs(xHold.push - fAuto.push) > 1e-6) errors.push(`holdMoves ON・hammerCharge OFF の長押しが自動 windup（強さ 1）と違う hold=${JSON.stringify(xHold)} auto=${JSON.stringify(fAuto)}`);
        console.log(`smoke: holdMoves+hammerCharge OFF tap hs=${xTap.hs} power=${xTap.power} / hold hs=${xHold.hs} power=${xHold.power} push=${xHold.push.toFixed(2)}`);
        // PBI-15e: CHARGE_FEEL の min を max と同じにすると早離しと溜め切りの差がなくなる（URL から復元）
        const fFlat = await feelRun('&hammerCharge=1&chargeHitStopMin=1&chargeKnockbackMin=1&chargeShakeMin=1', 0);
        const cf = await wp.evaluate(() => ['chargeHitStopMin', 'chargeKnockbackMin', 'chargeShakeMin'].map((k) => window.__tuning.get(k)));
        if (cf.join() !== '1,1,1') errors.push(`URL から CHARGE_FEEL が復元されない ${cf}`);
        if (!fFlat.hit || fFlat.hs !== fFull.hs || Math.abs(fFlat.push - fFull.push) > 1e-6) errors.push(`CHARGE_FEEL min=1 で早離しが溜め切りと同じ手応えにならない flat=${JSON.stringify(fFlat)} full=${JSON.stringify(fFull)}`);
        console.log(`smoke: charge feel min=1 short hs=${fFlat.hs} push=${fFlat.push.toFixed(2)}`);
        console.log(`smoke: hammer charge feel short hs=${fShort.hs} push=${fShort.push.toFixed(2)} / full hs=${fFull.hs} push=${fFull.push.toFixed(2)} / auto hs=${fAuto.hs} push=${fAuto.push.toFixed(2)}`);
      }
    } finally {
      await wp.close();
    }
  });
  T(async () => {
    const { wp, W } = await weaponPage(true); // PBI-55d: 二刀の span/trails・剣舞の間を tick 送りに（旧: 壁時計）
    await lightDraw(wp);
    const q = await qRes;
    if (!q) return;
    const { w0, w1 } = q;
    try {
      // PBI-16a: 二刀は Q 4 回（剣 → 大剣 → 槍 → ハンマー → 二刀）。1 入力で多段（twinHitCount 拍 × 半径内の敵）。間隔・数をスライダー/URL で変えると拍が変わる
      {
        await wp.goto(`${pathToFileURL(html).href}?hitFeedback=1`);
        await wp.waitForTimeout(300);
        for (let i = 0; i < 4; i++) await wp.keyboard.press('KeyQ');
        await wp.waitForTimeout(100);
        const tw = await W();
        if (tw.id !== 'twin' || !tw.label.includes('二刀')) errors.push(`Q 4 回で二刀にならない ${JSON.stringify(tw)}`);
        if (!(tw.len < w0.len)) errors.push(`二刀の刃が剣より短くない len=${tw.len}`);
        // PBI-16c: 二刀に切り替えると twinCombo が ON で始まる。トグルで OFF にでき、以下の 16a の計測は OFF（1 段）で行う
        const tcOn = await wp.evaluate(() => window.__layers.isOn('twinCombo'));
        if (!tcOn) errors.push('二刀に切り替えても twinCombo が ON にならない');
        await wp.evaluate(() => document.querySelector('button[data-layer="twinCombo"]').click());
        const tcOff = await wp.evaluate(() => window.__layers.isOn('twinCombo'));
        if (tcOff) errors.push('twinCombo をトグルで OFF にできない');
        // 敵 1 体の隣に立つ（他の敵は半径の外）。1 入力 → hits が拍の数だけ増える。拍の時刻を記録して間隔を測る
        const twinRun = async (shot) => {
          const st = await wp.evaluate(() => {
            if (window.__ai.enabled) window.__ai.toggle();
            const e = window.__enemies[0].root.position;
            const p = window.__player.position;
            p.x = e.x - 1; p.z = e.z;
            window.__player.facing = 0;
            const r = window.__tuning.get('twinRadius');
            const inR = window.__enemies.filter((o) => Math.hypot(o.root.position.x - p.x, o.root.position.z - p.z) <= r).length;
            const log = [];
            window.__twinLog = log; // 前の計測の tick は自分の log にだけ書く（混ざらない）
            const h0 = window.__gfl.hits;
            // PBI-55d: 拍の時刻は __gfl.tick を ms に換算（1 tick = LOOP.fixedDt 秒）。同期フレームでも取りこぼさないよう __smokeEach で毎フレーム見る
            const t0 = window.__gfl.tick;
            const ms = () => (window.__gfl.tick - t0) / window.__smokeTicks.ticksPerMs;
            window.__smokeEach(() => { if (window.__twinLog !== log) return false; if (window.__gfl.hits !== h0 + log.length) log.push(ms()); return ms() < 3000; });
            return { h0, s0: window.__gfl.swings, inR, n: window.__tuning.get('twinHitCount'), dt: window.__tuning.get('twinHitInterval') };
          });
          await wp.keyboard.press('Space');
          await wp.waitForTimeout(st.n * st.dt * 1000 * 0.5);
          const mid = await wp.evaluate(() => ({ trail: window.__gfl.trail, twin: window.__gfl.trailTwin, beat: window.__gfl.beat }));
          if (shot) await wp.screenshot({ path: resolve(root, shot) }); // 振りの途中: 2 本の刃と軌跡・途中の hits
          await wp.waitForFunction((s) => window.__gfl.hits - s.h0 >= s.n * s.inR, st, { timeout: 4000, polling: 'raf' }).catch(() => {});
          await wp.waitForTimeout(300);
          const end = await wp.evaluate(() => ({ hits: window.__gfl.hits, swings: window.__gfl.swings, log: window.__twinLog }));
          return { ...st, mid, hits: end.hits - st.h0, swings: end.swings - st.s0, span: end.log.length > 1 ? end.log[end.log.length - 1] - end.log[0] : 0 };
        };
        const t1 = await twinRun('screenshots/smoke-twin.png');
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-twin-hits.png') });
        if (t1.inR !== 1) errors.push(`二刀テストの配置で半径内の敵が 1 体でない ${t1.inR}`);
        if (t1.swings !== 1 || t1.hits !== t1.n * t1.inR || !(t1.n > 1)) errors.push(`二刀の 1 入力で多段にならない ${JSON.stringify(t1)}`);
        if (!(t1.mid.trail > 1 && t1.mid.twin > 1)) errors.push(`二刀の 2 本の軌跡が出ない ${JSON.stringify(t1.mid)}`);
        // スライダーで数を増やし間隔を延ばすと、hits が増え多段の拍の幅（最初〜最後のヒット）が伸びる
        await wp.evaluate(() => { for (const [id, v] of [['twinHitCount', 9], ['twinHitInterval', 0.12]]) { const el = document.querySelector(`input[data-tuning="${id}"]`); el.value = String(v); el.dispatchEvent(new Event('input')); } });
        const t2 = await twinRun();
        if (t2.n !== 9 || t2.hits !== 9 * t2.inR) errors.push(`二刀の多段の数がスライダーで変わらない ${JSON.stringify(t2)}`);
        if (!(t2.span > t1.span * 1.5)) errors.push(`二刀の多段の間隔がスライダーで伸びない span ${t1.span.toFixed(0)} -> ${t2.span.toFixed(0)}ms`);
        const tq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
        if (tq.get('weapon') !== 'twin' || tq.get('twinHitCount') !== '9' || tq.get('twinHitInterval') !== '0.12' || tq.get('twinCombo') !== '0') errors.push(`二刀の設定が URL に載らない ${tq}`);
        await wp.goto(`${pathToFileURL(html).href}?weapon=twin&twinCombo=0&twinHitCount=3&twinHitInterval=0.05&twinRadius=2.2`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'twin', null, { timeout: 3000 }).catch(() => {});
        const tu = await wp.evaluate(() => ({ id: window.__gfl.weapon, v: ['twinHitCount', 'twinHitInterval', 'twinRadius'].map((id) => window.__tuning.get(id)) }));
        if (tu.id !== 'twin' || tu.v.join() !== '3,0.05,2.2') errors.push(`URL から二刀の調整値が復元されない ${JSON.stringify(tu)}`);
        const t3 = await twinRun();
        if (t3.hits !== 3 * t3.inR) errors.push(`URL 復元後の二刀の多段の数が違う ${JSON.stringify(t3)}`);
        console.log(`smoke: twin hits ${t1.hits}(n=${t1.n}, ${t1.dt}s, span ${t1.span.toFixed(0)}ms) -> ${t2.hits}(n=9, 0.12s, span ${t2.span.toFixed(0)}ms) url ${t3.hits}; trails ${t1.mid.trail}/${t1.mid.twin}`);
      }
      // PBI-16b: 層 twinCombo ON で連打が 3 段の剣舞につながり、間が空く（猶予 twinLink を過ぎる）と 1 段目へ戻る。猶予は URL で復元。剣と手応えの量を比べる
      {
        const comboRun = async (q, gaps, shot) => {
          await wp.goto(`${pathToFileURL(html).href}?${q}`);
          await wp.waitForFunction(() => !!window.__gfl && !!window.__enemies, null, { timeout: 3000 }).catch(() => {});
          await wp.waitForTimeout(200);
          const st = await wp.evaluate(() => {
            if (window.__ai.enabled) window.__ai.toggle();
            const e = window.__enemies[0].root.position;
            const p = window.__player.position;
            p.x = e.x - 1; p.z = e.z;
            window.__player.facing = 0;
            const log = [];
            window.__comboLog = log;
            let s0 = window.__gfl.swings;
            // PBI-55d: tick 送りでも振りの切り替わりを取りこぼさないよう __smokeEach で毎フレーム見る（上限は tick を ms に換算）
            const t0 = window.__gfl.tick;
            window.__smokeEach(() => { if (window.__comboLog !== log) return false; if (window.__gfl.swings !== s0) { s0 = window.__gfl.swings; log.push(window.__gfl.attackStep); } return (window.__gfl.tick - t0) / window.__smokeTicks.ticksPerMs < 6000; });
            return { h0: window.__gfl.hits, stop0: window.__gfl.stoppedSteps, t0 };
          });
          await wp.keyboard.press('Space');
          for (const g of gaps) { await wp.waitForTimeout(g); await wp.keyboard.press('Space'); }
          if (shot) { await wp.waitForTimeout(150); await wp.screenshot({ path: resolve(root, `screenshots/${shot}.png`) }); }
          await wp.waitForTimeout(1200);
          const end = await wp.evaluate(() => ({ hits: window.__gfl.hits, stop: window.__gfl.stoppedSteps, log: window.__comboLog, weapon: window.__gfl.weapon }));
          return { steps: end.log, hits: end.hits - st.h0, stop: end.stop - st.stop0, weapon: end.weapon };
        };
        const mash = [120, 200];
        // PBI-16c: weapon=twin だけで twinCombo は既定 ON（URL に twinCombo を書かない）
        const cOn = await comboRun('weapon=twin&hitFeedback=1', mash, 'smoke-twin-combo-on');
        if (cOn.steps.join() !== '0,1,2') errors.push(`二刀の連打で 3 段がつながらない（既定 ON） steps=${cOn.steps}`);
        const dq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
        if (dq.get('twinCombo') !== null) errors.push(`二刀の既定 ON の twinCombo が URL に載る ${dq}`);
        const cOff = await comboRun('weapon=twin&twinCombo=0&hitFeedback=1', mash, 'smoke-twin-combo-off');
        if (!(cOff.steps.length > 0 && cOff.steps.every((x) => x === 0))) errors.push(`twinCombo OFF で 1 段目以外が出た steps=${cOff.steps}`);
        const cGap = await comboRun('weapon=twin&twinCombo=1', [650]);
        if (cGap.steps.join() !== '0,0') errors.push(`二刀で間が空いても 1 段目に戻らない steps=${cGap.steps}`);
        const cLong = await comboRun('weapon=twin&twinCombo=1&twinLink=0.6', [650]);
        const lv = await wp.evaluate(() => window.__tuning.get('twinLink'));
        if (lv !== 0.6) errors.push(`URL から twinLink が復元されない ${lv}`);
        if (cLong.steps.join() !== '0,1') errors.push(`twinLink=0.6 で同じ間でも 2 段目につながらない steps=${cLong.steps}`);
        const cq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
        if (cq.get('twinCombo') !== null || cq.get('twinLink') !== '0.6') errors.push(`二刀コンボの設定が URL に載らない ${cq}`);
        // PBI-16c: 3 段の拍数（既定 3/3/6）と締めの倍率をスライダー/URL で変えると hits が変わり、URL で復元される
        const bq = 'twinBeats1=2&twinBeats2=4&twinBeats3=9&twinFinishSpeed=0.6&twinFinishRadius=1.5';
        const cBeat = await comboRun(`weapon=twin&hitFeedback=1&${bq}`, mash);
        const bv = await wp.evaluate(() => ['twinBeats1', 'twinBeats2', 'twinBeats3', 'twinFinishSpeed', 'twinFinishRadius'].map((k) => window.__tuning.get(k)));
        if (bv.join() !== '2,4,9,0.6,1.5') errors.push(`URL から拍数・締め倍率が復元されない ${bv}`);
        const bq2 = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
        if (bq2.get('twinBeats3') !== '9' || bq2.get('twinFinishSpeed') !== '0.6') errors.push(`拍数・締め倍率が URL に載らない ${bq2}`);
        // 半径内の敵数は段の半径で変わる（締めは半径 ×radiusScale）ので、拍の合計 15 以上かつ既定と違うことを見る
        if (cBeat.steps.join() !== '0,1,2' || cBeat.hits < 15 || cBeat.hits === cOn.hits) errors.push(`拍数 2/4/9 で hits が変わらない steps=${cBeat.steps} hits=${cBeat.hits}（既定 ${cOn.hits}）`);
        console.log(`smoke: twin combo beats 3/3/6 hits=${cOn.hits} -> 2/4/9 (finish x0.6 interval, x1.5 radius) hits=${cBeat.hits}`);
        // PBI-16c: 刃の見分け（960x540 と 390px で 2 本の刃と軌跡を撮る）。刃の寸法・色を出す
        for (const [w, h, name] of [[960, 540, 'smoke-twin-blades-960'], [390, 844, 'smoke-twin-blades-390']]) {
          await wp.setViewportSize({ width: w, height: h });
          // 撮影の遅れで振り終わらないよう 1 段目を長く・ゆっくりにする（見た目の値は既定のまま）
          await wp.goto(`${pathToFileURL(html).href}?weapon=twin&hitFeedback=1&twinBeats1=12&twinHitInterval=0.2`);
          await wp.waitForFunction(() => !!window.__gfl && !!window.__enemies, null, { timeout: 3000 }).catch(() => {});
          await wp.waitForTimeout(200);
          await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
          await wp.keyboard.press('Space');
          await wp.waitForTimeout(450);
          await wp.screenshot({ path: resolve(root, `screenshots/${name}.png`) });
        }
        await wp.setViewportSize({ width: 960, height: 540 });
        const bl = await wp.evaluate(() => ({ len: window.__gfl.weaponLength, ...['twinBladeLength', 'twinBladeWidth', 'twinBladeHue', 'twinTrailWidth'].reduce((o, k) => ({ ...o, [k]: window.__tuning.get(k) }), {}) }));
        console.log(`smoke: twin blades ${JSON.stringify(bl)}`);
        // 剣など他武器は twinCombo の影響なし: 剣に戻すと twinCombo は全体の既定（OFF）に戻る
        await wp.goto(`${pathToFileURL(html).href}?weapon=twin`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'twin', null, { timeout: 3000 }).catch(() => {});
        await wp.keyboard.press('KeyQ');
        await wp.keyboard.press('KeyQ'); // PBI-17a1: 二刀 → 鞭
        await wp.keyboard.press('KeyQ'); // PBI-18a: 鞭 → 魔法
        await wp.keyboard.press('KeyQ'); // PBI-26a: 魔法 → 弓
        await wp.keyboard.press('KeyQ'); // PBI-27a: 弓 → レーザー → 剣
        await wp.waitForTimeout(100);
        const back = await wp.evaluate(() => ({ w: window.__gfl.weapon, on: window.__layers.isOn('twinCombo'), q: window.__urlState.query() }));
        if (back.w !== 'sword' || back.on || back.q !== '') errors.push(`二刀から剣に戻すと twinCombo/URL が S013 に戻らない ${JSON.stringify(back)}`);
        const sw = await comboRun('hitFeedback=1', []);
        const per = (r) => (r.hits ? r.stop / r.hits : 0);
        if (sw.weapon !== 'sword' || !(sw.hits > 0 && cOn.hits > sw.hits)) errors.push(`剣/二刀の比較が取れない sword=${JSON.stringify(sw)} twin=${JSON.stringify(cOn)}`);
        if (!(per(cOn) < per(sw))) errors.push(`二刀の 1 ヒットあたりのヒットストップが剣より短くない ${per(cOn)} vs ${per(sw)}`);
        console.log(`smoke: twin combo steps on=${cOn.steps} off=${cOff.steps} gap650(link0.25)=${cGap.steps} gap650(link0.6)=${cLong.steps}`);
        console.log(`smoke: feel sword 1 input hits=${sw.hits} hitstop=${sw.stop}step (${per(sw).toFixed(2)}/hit) | twin 3-step combo hits=${cOn.hits} hitstop=${cOn.stop}step (${per(cOn).toFixed(2)}/hit)`);
      }
      // PBI-40a: 剣・大剣の連続コンボ（層 comboChain）。tick 固定で連打（6 tick ごとに Space、n 段出たら止める）/間を空けた 2 回入力を流し、
      // 段番号と掃く角度（度）を振りの開始ごとに記録する。OFF = 1 入力 1 回転（段 0・360 度）、二刀は twinCombo のまま
      {
        const chainRun = async (q, n, gapTicks = 0) => {
          await wp.goto(`${pathToFileURL(html).href}?fixedClock=1&${q}`);
          await wp.waitForFunction(() => !!window.__gfl && !!window.__enemies && window.__gfl.tick > 2, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
          return wp.evaluate(({ n, gapTicks }) => new Promise((res) => {
            if (window.__ai.enabled) window.__ai.toggle();
            const g = window.__gfl;
            const e = window.__enemies[0].root.position;
            const p = window.__player.position;
            p.x = e.x - 1; p.z = e.z;
            window.__player.facing = 0;
            const press = () => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); };
            const t0 = g.tick; const h0 = g.hits; let s0 = g.swings; const log = [];
            let presses = 0; let last = -1;
            const f = () => {
              const t = g.tick - t0;
              if (g.swings !== s0) { s0 = g.swings; log.push({ step: g.attackStep, arc: Math.round((g.attackArc * 180) / Math.PI), t }); }
              if (t !== last) {
                last = t;
                if (gapTicks > 0) { if ((t === 0 || t === gapTicks) && presses < 2) { press(); presses++; } }
                else if (log.length < n && t % 6 === 0) press();
              }
              if (t > Math.max(gapTicks, 60 * n) + 90) return res({ steps: log.map((x) => x.step), arcs: log.map((x) => x.arc), ticks: log.map((x) => x.t), hits: g.hits - h0, weapon: g.weapon });
              (window.__smokeRaf || requestAnimationFrame)(f);
            };
            f();
          }), { n, gapTicks });
        };
        const sOn = await chainRun('comboChain=1&hitFeedback=1', 3);
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-combo-chain-sword.png') });
        if (sOn.steps.join() !== '0,1,2' || sOn.arcs.join() !== '150,-150,360' || !(sOn.hits > 0)) errors.push(`剣の連打で 横→返し→回転 にならない ${JSON.stringify(sOn)}`);
        const sOff = await chainRun('hitFeedback=1', 3);
        if (!(sOff.steps.length > 0 && sOff.steps.every((x) => x === 0) && sOff.arcs.every((x) => x === 360))) errors.push(`comboChain OFF の剣が S013（段 0・1 回転）でない ${JSON.stringify(sOff)}`);
        const gOn = await chainRun('weapon=greatsword&comboChain=1&hitFeedback=1', 2);
        if (gOn.steps.join() !== '0,1' || gOn.arcs.join() !== '180,360' || !(gOn.hits > 0)) errors.push(`大剣の連打で 横→重い回転 にならない ${JSON.stringify(gOn)}`);
        // PBI-54: 大剣は comboChain 既定 ON（layerOn）、剣は OFF のまま。OFF の大剣は URL で明示（comboChain=0）
        const defOn = {};
        for (const q of ['', '?weapon=greatsword']) { await wp.goto(`${pathToFileURL(html).href}${q}`); defOn[q || 'sword'] = await wp.evaluate(() => window.__layers.isOn('comboChain')); }
        if (defOn.sword !== false || defOn['?weapon=greatsword'] !== true) errors.push(`PBI-54 comboChain の既定が 剣 OFF・大剣 ON でない ${JSON.stringify(defOn)}`);
        console.log(`smoke: PBI-54 comboChain default ${JSON.stringify(defOn)}`);
        const gOff = await chainRun('weapon=greatsword&comboChain=0&hitFeedback=1', 2);
        if (!(gOff.steps.length > 0 && gOff.steps.every((x) => x === 0) && gOff.arcs.every((x) => x === 360))) errors.push(`comboChain OFF の大剣が S013 でない ${JSON.stringify(gOff)}`);
        const sGap = await chainRun('comboChain=1', 0, 90);
        if (sGap.steps.join() !== '0,0') errors.push(`剣で間が空いても 1 段目に戻らない ${JSON.stringify(sGap)}`);
        const sLong = await chainRun('comboChain=1&comboLink=1', 0, 40);
        const lv = await wp.evaluate(() => window.__tuning.get('comboLink'));
        if (lv !== 1 || sLong.steps.join() !== '0,1') errors.push(`comboLink=1 で間を空けても 2 段目につながらない（URL 復元 ${lv}） ${JSON.stringify(sLong)}`);
        const cq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
        if (cq.get('comboChain') !== '1' || cq.get('comboLink') !== '1') errors.push(`comboChain の設定が URL に載らない ${cq}`);
        const tOn = await chainRun('weapon=twin&comboChain=1', 3);
        if (tOn.steps.join() !== '0,1,2') errors.push(`comboChain ON で二刀の剣舞が変わった ${JSON.stringify(tOn)}`);
        const tOff = await chainRun('weapon=twin&twinCombo=0&comboChain=1', 3);
        if (!tOff.steps.every((x) => x === 0)) errors.push(`twinCombo OFF の二刀が comboChain でつながった ${JSON.stringify(tOff)}`);
        console.log(`smoke: PBI-40a sword steps=${sOn.steps} arcs=${sOn.arcs} ticks=${sOn.ticks} hits=${sOn.hits} | off steps=${sOff.steps} arcs=${sOff.arcs} hits=${sOff.hits}`);
        console.log(`smoke: PBI-40a greatsword steps=${gOn.steps} arcs=${gOn.arcs} ticks=${gOn.ticks} hits=${gOn.hits} | off steps=${gOff.steps} hits=${gOff.hits}; gap90 ${sGap.steps} link1+gap40 ${sLong.steps}; twin ${tOn.steps} / twinCombo=0 ${tOff.steps}`);
      }
    } finally {
      await wp.close();
    }
  }, true);
  // PBI-17a1: 鞭は Q 5 回（剣 → 大剣 → 槍 → ハンマー → 二刀 → 鞭）。しなって遅れて届く広い払い: 同じ向きの近・中・遠の敵に、遠いほど遅れて当たる。
  // 遅れ（whipLag）をスライダーで 0 にすると同時に当たり、URL で大きくすると差が開く。計測は hitFeedback OFF（ヒットストップで時刻がずれない）
  T(async () => {
    const { wp, W } = await weaponPage(true);
    try {
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0`);
      await wp.waitForTimeout(300);
      for (let i = 0; i < 5; i++) await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const wk = await W();
      if (wk.id !== 'whip' || !wk.label.includes('鞭')) errors.push(`PBI-17a1 Q 5 回で鞭にならない ${JSON.stringify(wk)}`);
      const DISTS = [1.4, 2.8, 4.3]; // 剣の半径 SWING.radius(2.4) の外にも 1 体
      const whipRun = async () => {
        const st = await wp.evaluate((dists) => {
          if (window.__ai.enabled) window.__ai.toggle();
          const p = window.__player.position;
          window.__player.facing = 0;
          const arc = (window.__tuning.get('whipArcDeg') * Math.PI) / 180;
          const a = arc / 2 - (15 * Math.PI) / 180; // 払いの終わり際（向きの左手前）
          const E = window.__enemies;
          E.forEach((e, i) => {
            const d = dists[i];
            if (d === undefined) e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
            else e.root.position.set(p.x + Math.cos(a) * d, e.root.position.y, p.z - Math.sin(a) * d);
          });
          const ids = dists.map((_, i) => E[i].id);
          const log = {};
          window.__whipLog = log;
          window.__combat.hitThisSwing.clear(); // 前の払いの記録で即時に数えない（振っていない間なので判定には影響しない）
          const h0 = window.__gfl.hits;
          const t0 = window.__gfl.tick;
          const ms = () => (window.__gfl.tick - t0) / window.__smokeTicks.ticksPerMs;
          window.__smokeEach(() => {
            if (window.__whipLog !== log) return false;
            for (const id of ids) if (log[id] === undefined && window.__combat.hitThisSwing.has(id)) log[id] = ms();
            return ms() < 3000;
          });
          return { h0, s0: window.__gfl.swings, ids, lag: window.__tuning.get('whipLag'), dur: window.__tuning.get('whipDuration'), r: window.__tuning.get('whipRadius') };
        }, DISTS);
        await wp.keyboard.press('Space');
        await wp.waitForFunction((s) => window.__gfl.hits - s.h0 >= s.ids.length, st, { timeout: 3000 }).catch(() => {});
        await wp.waitForTimeout(400);
        const end = await wp.evaluate(() => ({ hits: window.__gfl.hits, swings: window.__gfl.swings, log: window.__whipLog, shape: window.__gfl.hitShape }));
        const t = st.ids.map((id) => end.log[id]);
        return { lag: st.lag, dur: st.dur, r: st.r, hits: end.hits - st.h0, swings: end.swings - st.s0, shape: end.shape, t, spread: t.every((x) => x !== undefined) ? t[t.length - 1] - t[0] : -1 };
      };
      const fmt = (x) => `lag=${x.lag} dur=${x.dur} r=${x.r} hits=${x.hits} t=${x.t.map((v) => (v === undefined ? '-' : v.toFixed(0))).join('/')}ms spread=${x.spread.toFixed(0)}ms`;
      const r1 = await whipRun();
      await wp.screenshot({ path: resolve(root, 'screenshots/smoke-whip.png') });
      if (r1.swings !== 1 || r1.hits !== DISTS.length || r1.shape !== 'whip') errors.push(`PBI-17a1 鞭の 1 払いで近・中・遠（${DISTS}m）に 1 回ずつ当たらない ${JSON.stringify(r1)}`);
      if (!(r1.t[0] < r1.t[1] && r1.t[1] < r1.t[2])) errors.push(`PBI-17a1 鞭の先端ほど遅れて当たらない ${fmt(r1)}`);
      // スライダーで遅れを 0 → 近・遠が同時（1 フレーム以内）
      await wp.evaluate(() => { const el = document.querySelector('input[data-tuning="whipLag"]'); el.value = '0'; el.dispatchEvent(new Event('input')); });
      const r0 = await whipRun();
      if (r0.hits !== DISTS.length || !(r0.spread >= 0 && r0.spread <= 20)) errors.push(`PBI-17a1 whipLag=0 で同時に当たらない ${fmt(r0)}`);
      const uq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
      if (uq.get('weapon') !== 'whip' || uq.get('whipLag') !== '0') errors.push(`PBI-17a1 鞭の設定が URL に載らない ${uq}`);
      // URL で遅れ・範囲・時間を復元 → 差が開く
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&weapon=whip&whipLag=0.8&whipRadius=6&whipDuration=0.8`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
      const ru = await wp.evaluate(() => ['whipLag', 'whipRadius', 'whipDuration'].map((id) => window.__tuning.get(id)).join());
      if (ru !== '0.8,6,0.8') errors.push(`PBI-17a1 URL から鞭の調整値が復元されない ${ru}`);
      const r2 = await whipRun();
      if (r2.hits !== DISTS.length || !(r2.spread > r1.spread * 1.5)) errors.push(`PBI-17a1 URL で遅れを大きくしてもヒット時刻の差が開かない ${fmt(r1)} -> ${fmt(r2)}`);
      console.log(`smoke: PBI-17a1 whip dists ${DISTS.join('/')}m | ${fmt(r1)} | slider ${fmt(r0)} | url ${fmt(r2)}`);
    } finally {
      await wp.close();
    }
  });
  // PBI-17a2: 鞭のしなりの見た目（層 whipVisual。鞭では既定 ON）。390px・固定クロックで振り始めから同じ tick（払いの 55%）で止め、
  // 根元と先端の角度差（曲がり）・先端の光・残像・hits/HUD を出す。whipLag=0 でまっすぐ、層 OFF で S028 の仮の見た目（中ほどの角度の箱）
  T(async () => {
    const shot = async (q, file) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(whip390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(whip390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&cameraAngle=1${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
        const r = await pg.evaluate(() => new Promise((res) => {
          const g = window.__gfl;
          const c = window.__combat;
          if (window.__ai?.enabled) window.__ai.toggle();
          c.cancel();
          const p = window.__player.position;
          window.__player.facing = Math.PI / 2; // 画面の上向き: 右から上を通って左へ払う（縦長の画面に収まる）
          const start = Math.PI / 2 - (window.__tuning.get('whipArcDeg') * Math.PI) / 360;
          const a = start + Math.PI / 6; // 払い始めから 30°
          const DISTS = [1.4, 4.3]; // 根元寄り・先端寄り（先端は遅れて当たる）
          window.__enemies.forEach((e, i) => {
            const d = DISTS[i];
            if (d === undefined) e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
            else e.root.position.set(p.x + Math.cos(a) * d, e.root.position.y, p.z - Math.sin(a) * d);
          });
          const h0 = g.hits;
          c.tryStart(null);
          const k = Math.round(window.__tuning.get('whipDuration') * 60 * 0.55);
          g.pauseAtTick = g.tick + k;
          const t0 = performance.now();
          const f = () => {
            if (g.simPaused) {
              (window.__smokeRaf || requestAnimationFrame)(() => (window.__smokeRaf || requestAnimationFrame)(() => {
                const fx = window.__whipFx;
                const cam = window.__camera;
                const scr = {};
                for (const [key, v] of Object.entries(fx.debugPoints())) {
                  if (!v) { scr[key] = null; continue; }
                  const w = cam.position.clone().set(v[0], v[1], v[2]).project(cam);
                  scr[key] = [Math.round((w.x + 1) / 2 * innerWidth), Math.round((1 - w.y) / 2 * innerHeight)];
                }
                const r2 = (x) => Math.round(x * 100) / 100;
                const tp = fx.debugPoints().tip;
                const pp = window.__player.position;
                res({ tick: g.tick, k, on: window.__layers.isOn('whipVisual'), active: fx.active, swordVis: window.__player.sword.visible,
                  tipDist: tp ? r2(Math.hypot(tp[0] - pp.x, tp[2] - pp.z)) : -1, radius: window.__tuning.get('whipRadius'), curve: window.__tuning.get('whipCurveVisual'),
                  bend: r2(fx.bendDeg), rootDeg: r2(fx.rootDeg), tipDeg: r2(fx.tipDeg), glow: r2(fx.tipGlow), ghosts: fx.ghostCount, trail: g.trail,
                  pivotDeg: r2(window.__player.swordPivot.rotation.y * 180 / Math.PI), lag: window.__tuning.get('whipLag'),
                  hits: g.hits - h0, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', scr });
              }));
              return;
            }
            if (performance.now() - t0 > 15000) return res({ timeout: true });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }));
        if (file) await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        if (r.active) {
          // 止めたまま層を OFF → 1 フレーム進めてから読む: 仮の見た目（武器メッシュ）に戻り、節・残像が消える
          r.offNow = await pg.evaluate(() => new Promise((res) => {
            window.__layers.set('whipVisual', false);
            (window.__smokeRaf || requestAnimationFrame)(() => res({ active: window.__whipFx.active, swordVis: window.__player.sword.visible, ghosts: window.__whipFx.ghostCount }));
          }));
        }
        return r;
      } finally {
        await ctx.close();
      }
    };
    const on = await shot('', 'smoke-whip-390.png');
    const straight = await shot('&whipLag=0', 'smoke-whip-390-lag0.png');
    const off = await shot('&whipVisual=0', 'smoke-whip-390-off.png');
    const half = await shot('&whipCurveVisual=0.5', 'smoke-whip-390-curve05.png');
    const hudOk = (o) => o.hud === `hits: ${o.hits}`;
    // PBI-17b3: 曲がりの見た目の係数 0.5 で角度差がおよそ半分。判定（tick・hits・判定半径）と先端の届く距離は変わらない
    if (half.timeout || half.curve !== 0.5 || !half.active || !(Math.abs(half.bend - on.bend * 0.5) <= 1) || half.tick !== on.tick || half.hits !== on.hits || half.radius !== on.radius || Math.abs(half.tipDist - on.tipDist) > 0.02 || !hudOk(half))
      errors.push(`PBI-17b3 curveVisualMul 0.5 で角度差が半分にならない/判定が変わる ${JSON.stringify({ on: { bend: on.bend, tick: on.tick, hits: on.hits, tipDist: on.tipDist }, half })}`);
    console.log(`smoke: PBI-17b3 whip curve 1.0 bend ${on.bend}° tip ${on.tipDist}m hits ${on.hits} | 0.5 bend ${half.bend}° (ratio ${Math.round((half.bend / on.bend) * 100) / 100}) tip ${half.tipDist}m radius ${half.radius} hits ${half.hits} HUD "${half.hud}" tick ${half.tick} -> screenshots/smoke-whip-390-curve05.png`);
    if (on.timeout || !on.on || !on.active || on.swordVis || !(on.bend >= 30) || !(on.glow > 0) || !(on.ghosts >= 1) || on.trail !== 0 || !(on.hits >= 1) || !hudOk(on))
      errors.push(`PBI-17a2 鞭の見た目 ON で曲がり・先端の光・残像・hits/HUD が出ない ${JSON.stringify(on)}`);
    if (!on.offNow || on.offNow.active || !on.offNow.swordVis || on.offNow.ghosts !== 0) errors.push(`PBI-17a2 振りの途中で層 OFF にしても仮の見た目に戻らない ${JSON.stringify(on.offNow)}`);
    if (straight.timeout || !straight.active || !(Math.abs(straight.bend) <= 0.5) || !(straight.hits >= 1)) errors.push(`PBI-17a2 whipLag=0 で鞭がまっすぐにならない ${JSON.stringify(straight)}`);
    if (off.timeout || off.on || off.active || !off.swordVis || off.ghosts !== 0 || off.tick !== on.tick || off.hits !== on.hits || !hudOk(off)) errors.push(`PBI-17a2 層 OFF で S028 の仮の見た目に戻らない/判定が変わる ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-17a2 whip 390px tick ${on.tick} (k ${on.k}) lag ${on.lag}: root ${on.rootDeg}° tip ${on.tipDeg}° bend ${on.bend}° glow ${on.glow} ghosts ${on.ghosts} trail ${on.trail} hits ${on.hits} HUD "${on.hud}" scr ${JSON.stringify(on.scr)} | midway OFF+1f ${JSON.stringify(on.offNow)} | lag0 bend ${straight.bend}° hits ${straight.hits} | layer OFF tick ${off.tick} pivot ${off.pivotDeg}° swordVis ${off.swordVis} ghosts ${off.ghosts} hits ${off.hits} -> screenshots/smoke-whip-390.png, smoke-whip-390-lag0.png, smoke-whip-390-off.png`);
  });
  // PBI-17b3: 鞭の絡む線と巻き付きの輪（層 whipVisual）。390px・固定クロックで長押し → 拘束した tick + 6 で止め、同じ tick でスクショと数値:
  // 線の端（敵側）と対象の敵の x/z の差・輪の数・手元側の端と武器の回転軸の差。層 OFF なら線なし・引き寄せ/ヒット数/HUD は同じ
  T(async () => {
    const shot = async (q, file) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(tether390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(tether390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&cameraAngle=1${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
        const h0 = await pg.evaluate(() => {
          if (window.__ai?.enabled) window.__ai.toggle();
          window.__combat.cancel();
          const p = window.__player.position;
          window.__player.facing = Math.PI / 2; // 画面の上向き（縦長の画面に収まる）
          window.__enemies.forEach((e, i) => {
            if (i === 0) e.root.position.set(p.x, e.root.position.y, p.z - 4.4);
            else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
          });
          return { hits: window.__gfl.hits, binds: window.__combat.binds };
        });
        await pg.keyboard.down('Space');
        const r = await pg.evaluate((h0) => new Promise((res) => {
          const g = window.__gfl;
          const c = window.__combat;
          let armed = false;
          let n = 0;
          const f = () => {
            if (!armed && c.binds > h0.binds) { armed = true; g.pauseAtTick = g.tick + 6; }
            if (armed && g.simPaused) {
              (window.__smokeRaf || requestAnimationFrame)(() => (window.__smokeRaf || requestAnimationFrame)(() => {
                const t = window.__whipTether;
                const tgt = c.bindTarget?.root.position ?? window.__enemies[0].root.position;
                const ends = t.debugEnds();
                const piv = window.__player.swordPivot.getWorldPosition(window.__player.position.clone());
                const r2 = (x) => Math.round(x * 1000) / 1000;
                const cam = window.__camera;
                const scr = (v) => { if (!v) return null; const w = cam.position.clone().set(v[0], v[1], v[2]).project(cam); return [Math.round((w.x + 1) / 2 * innerWidth), Math.round((1 - w.y) / 2 * innerHeight)]; };
                res({ tick: g.tick, on: window.__layers.isOn('whipVisual'), active: t.active, rings: t.ringCount, pulling: !!c.bindTarget,
                  endErr: ends ? r2(Math.hypot(ends.to[0] - tgt.x, ends.to[2] - tgt.z)) : -1, handErr: ends ? r2(Math.hypot(ends.from[0] - piv.x, ends.from[1] - piv.y, ends.from[2] - piv.z)) : -1,
                  end: ends ? ends.to.map(r2) : null, enemy: [r2(tgt.x), r2(tgt.z)], scr: ends ? { hand: scr(ends.from), end: scr(ends.to) } : null,
                  dist: r2(Math.hypot(tgt.x - window.__player.position.x, tgt.z - window.__player.position.z)),
                  hits: g.hits - h0.hits, binds: c.binds - h0.binds, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '' });
              }));
              return;
            }
            if (n++ > 600) return res({ timeout: true });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), h0);
        if (file) await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        if (r.active) {
          // 止めたまま層を OFF → 1 フレーム進めてから読む: 線と輪が消える
          r.offNow = await pg.evaluate(() => new Promise((res) => {
            window.__layers.set('whipVisual', false);
            (window.__smokeRaf || requestAnimationFrame)(() => res({ active: window.__whipTether.active, rings: window.__whipTether.ringCount }));
          }));
        }
        await pg.keyboard.up('Space');
        return r;
      } finally {
        await ctx.close();
      }
    };
    const on = await shot('', 'smoke-whip-tether-390.png');
    const off = await shot('&whipVisual=0', 'smoke-whip-tether-390-off.png');
    const hudOk = (o) => o.hud === `hits: ${o.hits}`;
    if (on.timeout || !on.on || !on.active || !on.pulling || on.rings < 1 || !(on.endErr >= 0 && on.endErr <= 0.01) || !(on.handErr >= 0 && on.handErr <= 0.01) || on.binds !== 1 || on.hits !== 1 || !hudOk(on))
      errors.push(`PBI-17b3 引き寄せ中に線と巻き付きが出ない/線の端が敵とずれる ${JSON.stringify(on)}`);
    if (!on.offNow || on.offNow.active || on.offNow.rings !== 0) errors.push(`PBI-17b3 引き寄せ中に層 OFF にしても線が消えない ${JSON.stringify(on.offNow)}`);
    if (off.timeout || off.on || off.active || off.rings !== 0 || off.tick !== on.tick || off.binds !== on.binds || off.hits !== on.hits || off.dist !== on.dist || !hudOk(off))
      errors.push(`PBI-17b3 層 OFF で線が出る/引き寄せ・判定が変わる ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-17b3 whip tether 390px tick ${on.tick}: active ${on.active} rings ${on.rings} end ${JSON.stringify(on.end)} enemy ${JSON.stringify(on.enemy)} endErr ${on.endErr}m handErr ${on.handErr}m dist ${on.dist}m scr ${JSON.stringify(on.scr)} binds ${on.binds} hits ${on.hits} HUD "${on.hud}" | midway OFF+1f ${JSON.stringify(on.offNow)} | layer OFF tick ${off.tick} active ${off.active} dist ${off.dist}m binds ${off.binds} hits ${off.hits} -> screenshots/smoke-whip-tether-390.png, smoke-whip-tether-390-off.png`);
  });
  // PBI-18a: 魔法連射（層 magicCharge。魔法では既定 ON）。Q 6 回で魔法。前方 5m の敵 1 体へ、溜め短（4 tick）/溜め切り（90 tick）で押して離し、
  // 弾数・連射時間（1 発目から最後の発までの tick）・間隔を出す。着弾ごと（毎 tick）に hits・hitStreak の増分が着弾数と一致し、HUD が hits と一致するかを見る。
  // スライダー magicMaxBolts → URL、URL（magicMaxBolts / magicMaxBurst）の復元で溜め切りの弾数・連射時間が変わる。層 OFF = 1 押し 1 発（溜めなし）
  T(async () => {
    const { wp, W } = await weaponPage(true);
    const run = async (holdTicks) => {
      const st = await wp.evaluate(() => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        window.__player.facing = 0;
        window.__enemies.forEach((e, i) => {
          if (i === 0) e.root.position.set(p.x + 5, e.root.position.y, p.z);
          else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
        });
        const g = window.__gfl;
        const m = window.__magic;
        const log = { bad: [], firstFire: -1, lastFire: -1, hitTicks: 0, hsSum: 0 };
        window.__magicLog = log;
        let prev = { f: m.fired, mh: m.hits, h: g.hits, hs: window.__hitStreak.count };
        window.__smokeEach(() => {
          if (window.__magicLog !== log) return false;
          const now = { f: m.fired, mh: m.hits, h: g.hits, hs: window.__hitStreak.count };
          if (now.f > prev.f) { if (log.firstFire < 0) log.firstFire = g.tick; log.lastFire = g.tick; }
          const k = now.mh - prev.mh;
          const hud = document.querySelector('[data-ui="hud"]')?.textContent ?? '';
          if (k > 0) { log.hitTicks++; log.hsSum += now.hs - prev.hs; }
          // hitStreak は猶予切れで 0 に戻る（着弾のない tick）ので、着弾のあった tick の増分だけを比べる
          if (now.h - prev.h !== k || (k > 0 && window.__layers.isOn('hitStreak') && now.hs - prev.hs !== k) || hud !== `hits: ${g.hits}`) log.bad.push({ tick: g.tick, k, dh: now.h - prev.h, dhs: now.hs - prev.hs, hud });
          prev = now;
          return true;
        });
        return { f0: m.fired, mh0: m.hits, h0: g.hits, s0: g.swings };
      });
      await wp.keyboard.down('Space');
      await wp.waitTicks(holdTicks);
      const charge = await wp.evaluate(() => window.__gfl.charge);
      await wp.keyboard.up('Space');
      await wp.waitForFunction(() => !window.__magic.busy && window.__magic.activeBolts === 0, null, { timeout: 6000 }).catch(() => {});
      return wp.evaluate(([st, charge]) => {
        const m = window.__magic;
        const g = window.__gfl;
        const log = window.__magicLog;
        window.__magicLog = null;
        const b = m.lastBurst ?? {};
        return { layer: window.__layers.isOn('magicCharge'), charge: +charge.toFixed(3), ratio: +(b.ratio ?? 0).toFixed(3), count: b.count, burst: +(b.burst ?? 0).toFixed(3), interval: +(b.interval ?? 0).toFixed(3),
          fired: m.fired - st.f0, bolts: m.hits - st.mh0, hits: g.hits - st.h0, hs: log.hsSum, swings: g.swings - st.s0,
          fireTicks: log.lastFire - log.firstFire, hitTicks: log.hitTicks, bad: log.bad.slice(0, 3), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits };
      }, [st, charge]);
    };
    const fmt = (x) => `n=${x.count} fired=${x.fired} burst=${x.burst}s(${x.fireTicks}t) iv=${x.interval}s r=${x.ratio} hits=${x.hits} hs=${x.hs} HUD="${x.hud}"`;
    const okRun = (x) => x.fired === x.count && x.bolts === x.fired && x.hits === x.fired && x.hs === x.fired && x.bad.length === 0 && x.hud === `hits: ${x.gh}` && x.swings === 1;
    try {
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1`);
      await wp.waitForTimeout(300);
      for (let i = 0; i < 6; i++) await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const wk = await W();
      if (wk.id !== 'magic' || !wk.label.includes('魔法') || new URLSearchParams(wk.q).get('weapon') !== 'magic') errors.push(`PBI-18a Q 6 回で魔法にならない ${JSON.stringify(wk)}`);
      const short = await run(4);
      const long = await run(90);
      await wp.screenshot({ path: resolve(root, 'screenshots/smoke-magic.png') });
      if (!short.layer || !okRun(short) || !okRun(long)) errors.push(`PBI-18a 着弾ごとに hits・hitStreak・HUD が弾数と一致しない short ${JSON.stringify(short)} long ${JSON.stringify(long)}`);
      if (!(long.count > short.count && long.fireTicks > short.fireTicks && long.ratio === 1 && long.charge === 1)) errors.push(`PBI-18a 溜め短/長で弾数・連射時間が変わらない short ${fmt(short)} long ${fmt(long)}`);
      // スライダー → URL
      await wp.evaluate(() => { const el = document.querySelector('input[data-tuning="magicMaxBolts"]'); el.value = '20'; el.dispatchEvent(new Event('input')); });
      const slid = await run(90);
      const uq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
      if (slid.count !== 20 || !okRun(slid) || uq.get('magicMaxBolts') !== '20' || uq.get('weapon') !== 'magic') errors.push(`PBI-18a スライダー magicMaxBolts=20 が弾数・URL に載らない ${fmt(slid)} q=${uq}`);
      // URL の復元
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1&weapon=magic&magicMaxBolts=6&magicMaxBurst=0.6`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
      const url = await run(90);
      if (url.count !== 6 || Math.abs(url.burst - 0.6) > 1e-6 || !okRun(url) || !(url.fireTicks < long.fireTicks)) errors.push(`PBI-18a URL の magicMaxBolts/magicMaxBurst で溜め切りが変わらない ${fmt(url)}`);
      // 層 OFF = 1 押し 1 発（溜めなし）。URL でも層トグルでも
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1&weapon=magic&magicCharge=0`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
      const off = await run(90);
      if (off.layer || off.count !== 1 || off.charge !== 0 || !okRun(off)) errors.push(`PBI-18a 層 magicCharge OFF で 1 押し 1 発に戻らない ${fmt(off)} charge=${off.charge}`);
      console.log(`smoke: PBI-18a magic short(4t) ${fmt(short)} | long(90t) ${fmt(long)} | slider maxBolts=20 ${fmt(slid)} q=${uq} | URL maxBolts=6 maxBurst=0.6 ${fmt(url)} | magicCharge=0 ${fmt(off)} -> screenshots/smoke-magic.png`);
    } finally {
      await wp.close();
    }
  });
  // PBI-18c: 魔法連射の狙い（MAGIC_RAPID.aimMode。既定 0 = 毎発プレイヤーの向き）。向き 0 のまま、横 30°・5m の敵 1 体へ溜め切り（90 tick）で連射し、
  // 狙い OFF（既定）/ON（URL magicAimMode=1）/ON+寄せ角の上限 20°（magicAimMax=20。30° の敵は候補外）の着弾数を出す。正面の敵では OFF/ON の着弾数が同じ。
  // 着弾ごとに hits・hitStreak・HUD が一致するか、スライダー magicAimMode → URL、既定 URL が weapon=magic のみかを見る
  T(async () => {
    const { wp } = await weaponPage(true);
    const run = async (deg) => {
      const st = await wp.evaluate((deg) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        window.__player.facing = 0;
        const a = (deg * Math.PI) / 180;
        window.__enemies.forEach((e, i) => {
          if (i === 0) e.root.position.set(p.x + 5 * Math.cos(a), e.root.position.y, p.z - 5 * Math.sin(a));
          else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
        });
        const g = window.__gfl;
        const m = window.__magic;
        const log = { bad: [], hsSum: 0 };
        window.__magicLog18c = log;
        let prev = { mh: m.hits, h: g.hits, hs: window.__hitStreak.count };
        window.__smokeEach(() => {
          if (window.__magicLog18c !== log) return false;
          const now = { mh: m.hits, h: g.hits, hs: window.__hitStreak.count };
          const k = now.mh - prev.mh;
          const hud = document.querySelector('[data-ui="hud"]')?.textContent ?? '';
          if (k > 0) log.hsSum += now.hs - prev.hs;
          if (now.h - prev.h !== k || (k > 0 && now.hs - prev.hs !== k) || hud !== `hits: ${g.hits}`) log.bad.push({ tick: g.tick, k, dh: now.h - prev.h, hud });
          prev = now;
          return true;
        });
        return { f0: m.fired, mh0: m.hits, h0: g.hits, a0: m.aimed };
      }, deg);
      await wp.keyboard.down('Space');
      await wp.waitTicks(90);
      await wp.keyboard.up('Space');
      await wp.waitForFunction(() => !window.__magic.busy && window.__magic.activeBolts === 0, null, { timeout: 6000 }).catch(() => {});
      return wp.evaluate((st) => {
        const m = window.__magic;
        const g = window.__gfl;
        const log = window.__magicLog18c;
        window.__magicLog18c = null;
        return { count: m.lastBurst?.count, fired: m.fired - st.f0, aimed: m.aimed - st.a0, bolts: m.hits - st.mh0, hits: g.hits - st.h0, hs: log.hsSum, bad: log.bad.slice(0, 3), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits, facing: window.__player.facing };
      }, st);
    };
    const fmt = (x) => `n=${x.count} fired=${x.fired} aimed=${x.aimed} hits=${x.hits} HUD="${x.hud}"`;
    const ok = (x) => x.fired === x.count && x.bolts === x.hits && x.hs === x.hits && x.bad.length === 0 && x.hud === `hits: ${x.gh}` && x.facing === 0;
    const open = async (q) => {
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1&weapon=magic${q}`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
    };
    try {
      await open('');
      const off30 = await run(30);
      const off0 = await run(0);
      await open('&magicAimMode=1');
      const on30 = await run(30);
      const on0 = await run(0);
      await open('&magicAimMode=1&magicAimMax=20');
      const cap30 = await run(30);
      // スライダー → URL、既定 URL
      await open('');
      await wp.evaluate(() => { const el = document.querySelector('input[data-tuning="magicAimMode"]'); el.value = '1'; el.dispatchEvent(new Event('input')); });
      const sq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
      const sl30 = await run(30);
      await wp.goto(`${pathToFileURL(html).href}?weapon=magic`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
      const defQ = await wp.evaluate(() => window.__urlState.query());
      const all = [off30, off0, on30, on0, cap30, sl30];
      if (!all.every(ok)) errors.push(`PBI-18c 着弾ごとに hits・hitStreak・HUD が一致しない/体の向きが変わる ${JSON.stringify(all)}`);
      if (!(on30.hits > off30.hits && off30.aimed === 0 && off0.aimed === 0 && on30.aimed === on30.fired)) errors.push(`PBI-18c 狙い ON で横 30° の敵への着弾が増えない off ${fmt(off30)} on ${fmt(on30)}`);
      if (on0.hits !== off0.hits || on0.fired !== off0.fired) errors.push(`PBI-18c 正面の敵で狙い ON/OFF の着弾数が違う off ${fmt(off0)} on ${fmt(on0)}`);
      if (cap30.aimed !== 0 || cap30.hits !== off30.hits) errors.push(`PBI-18c 寄せ角の上限 20° で 30° の敵に寄せる ${fmt(cap30)}`);
      if (sq.get('magicAimMode') !== '1' || sl30.hits !== on30.hits) errors.push(`PBI-18c スライダー magicAimMode が URL・着弾に載らない q=${sq} ${fmt(sl30)}`);
      if (defQ !== 'weapon=magic') errors.push(`PBI-18c 既定 URL に触っていない値が出る q=${defQ}`);
      console.log(`smoke: PBI-18c magic aim 30deg OFF(default) ${fmt(off30)} | ON ${fmt(on30)} | ON aimMax=20 ${fmt(cap30)} | front OFF ${fmt(off0)} ON ${fmt(on0)} | slider q=${sq} ${fmt(sl30)} | default q="${defQ}"`);
    } finally {
      await wp.close();
    }
  });
  // PBI-28a1: 爆発の範囲攻撃（層 blast。既定 OFF）。tick 送り（smokeHold）。前方 4m の直撃 1 体 + 横 1.5m / 2.5m の 2 体 + 半径外（横 3.6m）の 1 体へ魔法 1 発・弓 1 本。
  // 炸裂の中心からの距離と 1 体ごとのダメージを出す: 近い順に大きく、式（中心 power → 端 edgeRatio）どおり、半径外は 0、全員同じ tick。毎 tick の hits と HUD が一致。
  // 層 OFF は直撃 1 体だけ。スライダー 4 本の URL で値が変わる。剣は層 ON/OFF で同じ（毎 tick の hits・全敵の位置）
  // PBI-28a2: 爆風の遅れと外向きの押し（層 blastWave。既定 OFF）。同じ配置で、炸裂からの命中 tick（ヒットストップで止まった step を除く）が ceil(距離 / 速さ) の近い順、
  // 当たった後に動いた向きと「着弾点 → 敵」の内積（out）・「プレイヤー → 敵」の内積（pl）。速さ 0 = 同時で外向き、押し 0 = 遅れだけ、層 OFF = 同時でプレイヤーから離れる向き。待ちの途中の割り込み（mid）も見る
  // PBI-28b: 爆発の見た目（層 blastTelegraph / blastVisual。既定 OFF）。同じ配置で、層 ON/OFF の毎 tick の hits・全敵の位置が同じ。予兆は弾の飛行中だけ出て着弾点と一致し、
  // 輪の半径は毎 tick 爆風の front と同じ（遅れなしは blastRingSpeed）。12 連続の炸裂でも maxBursts 組まで、終われば全部消える。390px で予兆→炸裂→爆風を撮る
  T(async () => {
    const { wp } = await weaponPage(true);
    await lightDraw(wp);
    const run = async (q, holdTicks, mid = '', dist = 4) => {
      await wp.goto(`${pathToFileURL(html).href}?softAim=0&hitReaction=1${q}`);
      await wp.evaluate(([sword, mid, dist]) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        window.__player.facing = 0;
        // 番号順と距離順が重ならないように並べる（enemy-2 = 直撃）
        const at = sword ? { 2: [1.4, 0], 3: [1.4, 1.5] } : { 0: [dist, -2.5], 1: [dist, 3.6], 2: [dist, 0], 3: [dist, 1.5] }; // 剣は届く距離に置く（__gfl.weapon は最初の tick まで剣のままなので URL で決める）
        window.__enemies.forEach((e, i) => { const [x, z] = at[i] ?? [40 + i * 5, 40]; e.root.position.set(p.x + x, e.root.position.y, p.z + z); });
        const g = window.__gfl; const c = window.__combat;
        const fx = window.__blastFx;
        const log = { hits: [], bad: [], sig: [], t0: g.tick, burst: null, fx: [] };
        window.__blastLog = log;
        const reg = c.registerExternalHit.bind(c);
        c.registerExternalHit = (e, damage) => {
          const o = window.__blast.last; const r = e.root.position;
          const d = o ? Math.hypot(r.x - o.x, r.z - o.z) : -1;
          reg(e, damage);
          log.hits.push({ id: e.id, d, dmg: g.lastHitDamage, target: g.lastHitTarget, tick: g.tick, stop: g.stoppedSteps, x: r.x, z: r.z });
        };
        const h0 = g.hits;
        const burst0 = window.__blast.onBurst; // PBI-28b の見た目につながっている
        window.__blast.onBurst = (b) => { burst0(b); log.burst = { tick: g.tick, stop: g.stoppedSteps, x: b.x, z: b.z, radius: b.radius, speed: b.speed, px: p.x, pz: p.z }; };
        log.dirs = () => log.hits.map((h) => {
          const b = log.burst; const e = window.__enemies.find((v) => v.id === h.id); if (!b || !e) return null;
          const unit = (x, z) => { const l = Math.hypot(x, z) || 1; return [x / l, z / l]; };
          const mx = e.root.position.x - h.x; const mz = e.root.position.z - h.z;
          const [ux, uz] = unit(mx, mz); const [ox, oz] = unit(h.x - b.x, h.z - b.z); const [ax, az] = unit(h.x - b.px, h.z - b.pz);
          return { id: h.id, wait: h.tick - b.tick - (h.stop - b.stop), stop: h.stop - b.stop, d: h.d, moved: Math.hypot(mx, mz), out: ux * ox + uz * oz, pl: ux * ax + uz * az };
        });
        // 待ちの途中（炸裂の 2 tick 後）の割り込み
        const acts = {
          stop: () => window.__hitStop.add(10), weapon: () => document.querySelector('button[data-option="weaponSwitch"]').click(),
          waveOff: () => window.__layers.set('blastWave', false), blastOff: () => window.__layers.set('blast', false), gone: () => window.__enemies.splice(0, 1),
        };
        let acted = !mid;
        window.__smokeEach(() => {
          const hud = document.querySelector('[data-ui="hud"]')?.textContent ?? '';
          if (hud !== `hits: ${g.hits}` || (g.weapon !== 'sword' && g.hits - h0 !== log.hits.length)) log.bad.push({ tick: g.tick, h: g.hits - h0, n: log.hits.length, hud });
          const a = fx.active[0]; const m = fx.telegraphs[0];
          if (a || m) log.fx.push({ mark: m ? [m.x, m.z] : null, ...fx.visible, stop: g.stoppedSteps, front: a?.front, wave: a?.burst.front, age: a?.age });
          if (!acted && log.burst && g.tick >= log.burst.tick + 2) { acted = true; acts[mid](); }
          log.sig.push(`${g.hits}:${window.__enemies.map((e) => e.root.position.toArray().map((v) => v.toFixed(4)).join()).join('|')}`);
          return true;
        });
      }, [q.includes('weapon=sword'), mid, dist]);
      await wp.keyboard.down('Space');
      await wp.waitTicks(holdTicks);
      await wp.keyboard.up('Space');
      await wp.waitTicks(90);
      return wp.evaluate(() => {
        const log = window.__blastLog; const g = window.__gfl; const t = (id) => window.__tuning.get(id);
        const hits = [...log.hits].sort((a, b) => a.d - b.d);
        return { on: window.__layers.isOn('blast'), burst: log.burst, left: window.__blast.waves.length, weapon: g.weapon, dirs: log.dirs().filter(Boolean).sort((a, b) => a.d - b.d), hits, ticks: new Set(log.hits.map((h) => h.tick)).size, bad: log.bad.slice(0, 3), sig: log.sig.join(';'), gh: g.hits, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '',
          fx: log.fx, fxShown: window.__blastFx.shown, fxLeft: window.__blastFx.visible, blasts: window.__blast.count, base: g.weapon === 'bow' ? window.__bow.lastShot?.damage : window.__magic.damage, R: t('blastRadius'), P: t('blastPower'), E: t('blastEdge'), C: t('blastCurve'), q: window.__urlState.query() };
      });
    };
    const fmt = (x) => `base=${x.base} blasts=${x.blasts} [${x.hits.map((h) => `${h.id}${h.d < 0 ? '' : ` ${h.d.toFixed(2)}m`} dmg=${h.dmg}`).join(', ')}] hits=${x.gh} HUD="${x.hud}"`;
    const want = (x, d) => Math.max(1, Math.round(x.base * x.P * (x.E + (1 - x.E) * (1 - d / x.R) ** x.C)));
    const okOn = (x, ids) => x.on && x.blasts === 1 && x.ticks === 1 && x.bad.length === 0 && x.hits.map((h) => h.id).join() === ids && x.hits.every((h, i) => h.target === h.id && h.d <= x.R && h.dmg === want(x, h.d) && (i === 0 || h.dmg < x.hits[i - 1].dmg)) && x.gh === x.hits.length && x.hud === `hits: ${x.gh}`;
    const okOff = (x) => !x.on && x.blasts === 0 && x.bad.length === 0 && x.gh === 1 && x.hits.length === 1 && x.hits[0].id === 'enemy-2' && x.hits[0].dmg === x.base && x.hud === 'hits: 1';
    try {
      const mOn = await run('&weapon=magic&magicCharge=0&blast=1', 2);
      const mOff = await run('&weapon=magic&magicCharge=0', 2);
      const bOn = await run('&weapon=bow&blast=1', 80);
      const bOff = await run('&weapon=bow', 80);
      const tuned = await run('&weapon=magic&magicCharge=0&blast=1&blastRadius=2&blastPower=10&blastEdge=0.5&blastCurve=2', 2);
      const sOn = await run('&weapon=sword&blast=1', 2);
      const sOff = await run('&weapon=sword', 2);
      const all3 = 'enemy-2,enemy-3,enemy-0';
      if (!okOn(mOn, all3) || !okOn(bOn, all3)) errors.push(`PBI-28a1 爆発のダメージが近い順でない/式と違う/半径外に当たる/hits・HUD 不一致 magic ${fmt(mOn)} bow ${fmt(bOn)} ${JSON.stringify([mOn.bad, bOn.bad, mOn.ticks, bOn.ticks])}`);
      if (!okOff(mOff) || !okOff(bOff)) errors.push(`PBI-28a1 層 blast OFF で直撃 1 体だけに戻らない magic ${fmt(mOff)} bow ${fmt(bOff)}`);
      const tq = new URLSearchParams(tuned.q);
      if (!okOn(tuned, 'enemy-2,enemy-3') || tq.get('blastRadius') !== '2' || tq.get('blastPower') !== '10' || tq.get('blastEdge') !== '0.5' || tq.get('blastCurve') !== '2') errors.push(`PBI-28a1 スライダー（URL）が爆発に効かない q=${tuned.q} ${fmt(tuned)}`);
      if (!sOn.on || sOff.on || sOn.sig !== sOff.sig || sOn.blasts !== 0 || sOff.gh < 1) errors.push(`PBI-28a1 剣で層 blast の ON/OFF が挙動を変える hits ${sOn.gh}/${sOff.gh}`);
      console.log(`smoke: PBI-28a1 blast magic ON ${fmt(mOn)} | OFF ${fmt(mOff)} | bow(80t) ON ${fmt(bOn)} | OFF ${fmt(bOff)}`);
      console.log(`smoke: PBI-28a1 blast outside(enemy-1) hits magic=${mOn.hits.filter((h) => h.id === 'enemy-1').length} bow=${bOn.hits.filter((h) => h.id === 'enemy-1').length} | radius=2 power=10 edge=0.5 curve=2 ${fmt(tuned)} | sword ON/OFF same=${sOn.sig === sOff.sig} (${sOn.sig.split(';').length} ticks, hits ${sOn.gh}/${sOff.gh})`);
      // PBI-28a2
      const mq = '&weapon=magic&magicCharge=0&blast=1';
      const wv = await run(`${mq}&blastWave=1`, 2);
      const wBow = await run('&weapon=bow&blast=1&blastWave=1', 80);
      const wNoDelay = await run(`${mq}&blastWave=1&blastSpeed=0`, 2);
      const wNoPush = await run(`${mq}&blastWave=1&blastPush=0`, 2);
      const wOnly = await run('&weapon=magic&magicCharge=0&blastWave=1', 2);
      const midRun = {};
      for (const m of ['stop', 'weapon', 'waveOff', 'blastOff', 'gone']) midRun[m] = await run(`${mq}&blastWave=1`, 2, m);
      const fd = (x) => x.dirs.map((v) => `${v.id} ${v.d.toFixed(2)}m +${v.wait}t${v.stop ? `(stop ${v.stop})` : ''} out=${v.out.toFixed(2)} pl=${v.pl.toFixed(2)} moved=${v.moved.toFixed(2)}`).join(', ');
      const due = (x, i) => (i === 0 || !x.burst.speed ? 0 : Math.ceil((x.dirs[i].d / x.burst.speed) * 60));
      const hitsOk = (x, ids = all3) => x.bad.length === 0 && x.left === 0 && x.blasts === 1 && x.dirs.map((v) => v.id).join() === ids && x.gh === x.hits.length && x.hud === `hits: ${x.gh}` && x.hits.every((h) => h.dmg === want(x, h.d));
      const timed = (x) => x.dirs.every((v, i) => v.wait === due(x, i) && (i === 0 || !x.burst.speed || v.wait > x.dirs[i - 1].wait));
      const outward = (x) => x.dirs.slice(1).every((v) => v.out > 0.99 && v.pl < 0.95); // 先頭 = 直撃（中心付近は弾の向き）
      const inward = (x) => x.dirs.every((v) => v.pl > 0.99);
      const forward = (x) => x.dirs[0].pl > 0.99;
      if (!hitsOk(wv) || !timed(wv) || !outward(wv) || !forward(wv) || wv.burst.speed !== 12 || wv.burst.radius !== 3) errors.push(`PBI-28a2 爆風が近い順に遅れて届かない/外向きに押さない/hits・HUD 不一致 ${fd(wv)} ${JSON.stringify([wv.burst, wv.bad, wv.left])}`);
      if (!hitsOk(wBow) || !timed(wBow) || !outward(wBow) || !forward(wBow)) errors.push(`PBI-28a2 弓で爆風が近い順に遅れて届かない/外向きに押さない ${fd(wBow)} ${JSON.stringify([wBow.burst, wBow.bad, wBow.left])}`);
      if (!hitsOk(wNoDelay) || wNoDelay.ticks !== 1 || !timed(wNoDelay) || !outward(wNoDelay)) errors.push(`PBI-28a2 blastSpeed=0 で同時・外向きにならない ${fd(wNoDelay)}`);
      if (!hitsOk(wNoPush) || !timed(wNoPush) || !inward(wNoPush)) errors.push(`PBI-28a2 blastPush=0 で遅れだけ（プレイヤーから離れる向き）にならない ${fd(wNoPush)}`);
      if (!hitsOk(mOn) || mOn.ticks !== 1 || !inward(mOn) || !inward(bOn)) errors.push(`PBI-28a2 層 blastWave OFF で 28a1 の同時・プレイヤーから離れる向きに戻らない magic ${fd(mOn)} bow ${fd(bOn)}`);
      if (!okOff(wOnly) || wOnly.sig !== mOff.sig) errors.push(`PBI-28a2 層 blast OFF で blastWave が挙動を変える ${fmt(wOnly)}`);
      const { stop, weapon, waveOff, blastOff, gone } = midRun;
      if (!hitsOk(stop) || !timed(stop) || stop.dirs.slice(1).some((v, i) => v.stop !== wv.dirs[i + 1].stop + 10)) errors.push(`PBI-28a2 ヒットストップ中に爆風が止まらない ${fd(stop)}`);
      const same = (a, b) => JSON.stringify(a.dirs) === JSON.stringify(b.dirs);
      if (!hitsOk({ ...weapon, base: wv.base }) || !same(weapon, wv) || weapon.weapon === 'magic') errors.push(`PBI-28a2 待ちの間の武器切替で命中が変わる weapon=${weapon.weapon} ${fd(weapon)} ${JSON.stringify(weapon.bad)}`);
      if (!hitsOk(waveOff) || waveOff.dirs.slice(1).some((v) => v.wait + v.stop !== 3 || v.pl < 0.99)) errors.push(`PBI-28a2 待ちの間の層 blastWave OFF で残りが次の tick に届かない ${fd(waveOff)}`);
      if (!hitsOk(blastOff, 'enemy-2') || !hitsOk(gone, 'enemy-2,enemy-3')) errors.push(`PBI-28a2 待ちの間の層 blast OFF/敵の消滅で残りが消えない blastOff ${fd(blastOff)} gone ${fd(gone)}`);
      console.log(`smoke: PBI-28a2 blastWave magic ON ${fd(wv)} hits=${wv.gh} HUD="${wv.hud}" | OFF ${fd(mOn)} | bow(80t) ON ${fd(wBow)} | OFF ${fd(bOn)}`);
      console.log(`smoke: PBI-28a2 blastWave speed=0 ${fd(wNoDelay)} | push=0 ${fd(wNoPush)} | blast OFF same=${wOnly.sig === mOff.sig}`);
      console.log(`smoke: PBI-28a2 blastWave mid(+2t) hitStop10 ${fd(stop)} | weapon->${weapon.weapon} ${fd(weapon)} | waveOff ${fd(waveOff)} | blastOff ${fd(blastOff)} | gone ${fd(gone)}`);
      // PBI-66: 弓の直撃の押しは bowImpact と爆風の遠くへ動く方。近い着弾は周囲の敵以上、遠い着弾は爆風なしと同じ。層 blastWave OFF・blastPush=0 は bowImpact だけ
      const mv = (x, id) => x.dirs.find((v) => v.id === id)?.moved ?? -1;
      const around = (x) => Math.max(...x.dirs.filter((v) => v.id !== 'enemy-2').map((v) => v.moved));
      const bw = '&weapon=bow&blast=1&blastWave=1';
      const bNear0 = await run(`${bw}&blastPush=0`, 80);
      const bFar = await run(bw, 80, '', 9.5);
      const bFar0 = await run(`${bw}&blastPush=0`, 80, '', 9.5);
      const bFarOff = await run('&weapon=bow&blast=1', 80, '', 9.5);
      const bNoImpact = await run(`${bw}&bowImpact=0`, 80);
      const eq = (a, b) => Math.abs(a - b) < 1e-6;
      const d66 = [wBow, bNear0, bOn, bFar, bFar0, bFarOff, bNoImpact].map((x) => [mv(x, 'enemy-2'), around(x)]);
      if (![bNear0, bFar, bFar0, bNoImpact].every((x) => hitsOk(x)) || !hitsOk(bFarOff) || d66[0][0] < d66[0][1] - 1e-6 || !(d66[0][0] > d66[2][0] + 0.1) || !eq(d66[1][0], d66[2][0]) || !(d66[3][0] > d66[0][0]) || !eq(d66[3][0], d66[5][0]) || !eq(d66[4][0], d66[5][0]) || !eq(d66[6][0], d66[0][0]))
        errors.push(`PBI-66 弓の直撃の押しが bowImpact と爆風の大きい方にならない/OFF・push=0 で以前と変わる ${JSON.stringify(d66)} hits ${[wBow, bNear0, bOn, bFar, bFar0, bFarOff, bNoImpact].map((x) => x.gh)}`);
      const f66 = (i) => `${d66[i][0].toFixed(3)}/${d66[i][1].toFixed(3)}m`;
      console.log(`smoke: PBI-66 bow 直撃/周囲の移動 4m ${f66(0)} (push=0 ${f66(1)}, blastWave OFF ${f66(2)}, bowImpact OFF ${f66(6)}) | 9.5m ${f66(3)} (push=0 ${f66(4)}, blastWave OFF ${f66(5)}) | hits ${[wBow, bNear0, bOn, bFar, bFar0, bFarOff, bNoImpact].map((x) => x.gh).join('/')}`);
      // PBI-28b
      const fq = '&blastTelegraph=1&blastVisual=1';
      const fWave = await run(`${mq}&blastWave=1${fq}`, 2);
      const fStill = await run(`${mq}${fq}&blastRingSpeed=30`, 2);
      const fBow = await run(`&weapon=bow&blast=1&blastWave=1${fq}`, 80);
      const fOnly = await run(`&weapon=magic&magicCharge=0${fq}`, 2);
      const fxOk = (x, off, speed) => {
        const marks = x.fx.filter((f) => f.mark); const bursts = x.fx.filter((f) => f.front !== undefined); const spread = bursts.filter((f) => f.front > 0 && f.front < x.burst.radius);
        return x.sig === off.sig && x.fxShown === 1 && !x.fxLeft.cores && !x.fxLeft.rings && !x.fxLeft.marks && marks.length > 3 && marks.every((f) => f.front === undefined && Math.hypot(f.mark[0] - x.burst.x, f.mark[1] - x.burst.z) < 0.01)
          && bursts[0].cores === 1 && bursts[0].rings === 0 && spread.length > 3 && spread.every((f) => Math.abs(f.front - (speed ? speed * f.age : f.wave)) < 1e-6) && Math.max(...bursts.map((f) => f.front)) === x.burst.radius;
      };
      const fxf = (x, off) => `same=${x.sig === off.sig} marks=${x.fx.filter((f) => f.mark).length}t bursts=${x.fx.filter((f) => f.front !== undefined).length}t front=[${x.fx.filter((f) => f.front > 0).slice(0, 4).map((f) => f.front.toFixed(2)).join()}..] left=${Object.values(x.fxLeft).join('/')}`;
      if (!fxOk(fWave, wv) || !fxOk(fStill, mOn, 30) || !fxOk(fBow, wBow)) errors.push(`PBI-28b 見た目の層が挙動を変える/予兆が着弾点とずれる/輪が爆風と合わない/消え残る wave ${fxf(fWave, wv)} still ${fxf(fStill, mOn)} bow ${fxf(fBow, wBow)}`);
      if (fOnly.sig !== mOff.sig || fOnly.fx.length || fOnly.fxShown) errors.push(`PBI-28b 層 blast OFF で見た目が出る/挙動が変わる ${fxf(fOnly, mOff)}`);
      if (wv.fx.length || wv.fxShown) errors.push('PBI-28b 見た目の層 OFF で予兆・炸裂が出る');
      await wp.setViewportSize({ width: 390, height: 844 });
      await wp.goto(`${pathToFileURL(html).href}?softAim=0&hitReaction=1${mq}&blastWave=1${fq}`);
      await wp.evaluate(() => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position; window.__player.facing = Math.PI / 2;
        const at = [[-2.2, -4.5], [3.6, -4], [0, -4], [1.5, -4]];
        window.__enemies.forEach((e, i) => { const [x, z] = at[i] ?? [40 + i * 5, 40]; e.root.position.set(p.x + x, e.root.position.y, p.z + z); });
      });
      await wp.keyboard.down('Space'); await wp.waitTicks(2); await wp.keyboard.up('Space');
      for (const [name, cond] of [['telegraph', () => window.__blastFx.telegraphs[0]?.progress > 0.5], ['burst', () => window.__blastFx.visible.cores > 0], ['ring', () => window.__blastFx.active[0]?.front > 1.9]]) {
        await wp.waitForFunction(cond, null, { timeout: 1500 });
        await wp.screenshot({ path: resolve(root, `screenshots/smoke-blast-${name}-390.png`) });
      }
      const crowd = async (n) => wp.evaluate((n) => { for (let i = 0; i < n; i++) window.__blast.onBurst({ x: 0, z: -4, radius: 3, speed: 0, age: 0, front: 0 }); return window.__blastFx.active.length; }, n);
      const seen = () => wp.evaluate(() => Object.values(window.__blastFx.visible).join('/'));
      const cap = await crowd(12);
      await wp.waitTicks(3); const during = await seen();
      await wp.waitTicks(60); const after = await seen();
      await crowd(3); await wp.waitTicks(3);
      await wp.evaluate(() => window.__layers.set('blastVisual', false)); await wp.waitTicks(1);
      const off = await seen();
      if (cap !== 6 || during !== '6/6/0' || after !== '0/0/0' || off !== '0/0/0') errors.push(`PBI-28b 炸裂の上限・片付けがおかしい cap=${cap} during=${during} after=${after} off=${off}`);
      console.log(`smoke: PBI-28b blastFx magic ${fxf(fWave, wv)} | no delay speed30 ${fxf(fStill, mOn)} | bow ${fxf(fBow, wBow)} | blast OFF ${fxf(fOnly, mOff)} | 12 bursts cap=${cap} during=${during} after=${after} layerOff=${off} -> screenshots/smoke-blast-{telegraph,burst,ring}-390.png`);
    } finally {
      await wp.close();
    }
  });
  // PBI-26a: 弓（層 bowDraw。弓では既定 ON）。Q 7 回で弓。前方 dist m の敵 1 体へ、押し続け holdTicks tick → 離して 1 本放ち、
  // 溜めの割合・届く距離・速さ・ダメージ・着弾数を出す。溜め切りで 10m 先に当たり、早離し（4 tick）は届かない。着弾の tick に hits・hitStreak の増分と HUD が一致するか。
  // 層 OFF（URL bowDraw=0）= 押した瞬間に溜めなしの即射。既定 URL は weapon=bow のみ
  T(async () => {
    const { wp, W } = await weaponPage(true);
    const run = async (dist, holdTicks) => {
      const st = await wp.evaluate((dist) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        window.__player.facing = 0;
        window.__enemies.forEach((e, i) => {
          if (i === 0) e.root.position.set(p.x + dist, e.root.position.y, p.z);
          else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
        });
        const g = window.__gfl;
        const b = window.__bow;
        const log = { bad: [], hsSum: 0 };
        window.__bowLog = log;
        let prev = { bh: b.hits, h: g.hits, hs: window.__hitStreak.count };
        window.__smokeEach(() => {
          if (window.__bowLog !== log) return false;
          const now = { bh: b.hits, h: g.hits, hs: window.__hitStreak.count };
          const k = now.bh - prev.bh;
          const hud = document.querySelector('[data-ui="hud"]')?.textContent ?? '';
          if (k > 0) log.hsSum += now.hs - prev.hs;
          if (now.h - prev.h !== k || (k > 0 && now.hs - prev.hs !== k) || hud !== `hits: ${g.hits}`) log.bad.push({ tick: g.tick, k, dh: now.h - prev.h, hud });
          prev = now;
          return true;
        });
        return { f0: b.fired, bh0: b.hits, h0: g.hits, s0: g.swings };
      }, dist);
      await wp.keyboard.down('Space');
      await wp.waitTicks(holdTicks);
      const charge = await wp.evaluate(() => window.__gfl.charge);
      await wp.keyboard.up('Space');
      // PBI-26b: 着弾のヒットストップ（層 bowImpact）が終わるまで待つ（止まっている間の押下は明けまで届かず、次の 1 本を数え損ねる）
      await wp.waitForFunction(() => !window.__bow.busy && window.__bow.activeBolts === 0 && !window.__hitStop.active, null, { timeout: 6000 }).catch(() => {});
      return wp.evaluate(([st, charge]) => {
        const b = window.__bow;
        const g = window.__gfl;
        const log = window.__bowLog;
        window.__bowLog = null;
        const s = b.lastShot ?? {};
        return { layer: window.__layers.isOn('bowDraw'), charge: +charge.toFixed(3), ratio: +(s.ratio ?? -1).toFixed(3), range: +(s.range ?? 0).toFixed(2), speed: +(s.speed ?? 0).toFixed(1), dmg: s.damage, lastDmg: g.lastHitDamage,
          fired: b.fired - st.f0, arrows: b.hits - st.bh0, hits: g.hits - st.h0, hs: log.hsSum, swings: g.swings - st.s0, bad: log.bad.slice(0, 3), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits };
      }, [st, charge]);
    };
    const fmt = (x) => `r=${x.ratio} range=${x.range}m v=${x.speed} dmg=${x.dmg} fired=${x.fired} hits=${x.hits} HUD="${x.hud}"`;
    const ok = (x) => x.fired === 1 && x.arrows === x.hits && x.hs === x.hits && x.bad.length === 0 && x.hud === `hits: ${x.gh}` && x.swings === 1;
    try {
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1`);
      await wp.waitForTimeout(300);
      for (let i = 0; i < 7; i++) await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const wk = await W();
      if (wk.id !== 'bow' || !wk.label.includes('弓') || new URLSearchParams(wk.q).get('weapon') !== 'bow') errors.push(`PBI-26a Q 7 回で弓にならない ${JSON.stringify(wk)}`);
      const full10 = await run(10, 70);
      const early10 = await run(10, 4);
      const early5 = await run(5, 4);
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1&weapon=bow&bowDraw=0`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'bow', null, { timeout: 3000 }).catch(() => {});
      const off10 = await run(10, 70);
      const off5 = await run(5, 70);
      await wp.goto(`${pathToFileURL(html).href}?weapon=bow`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'bow', null, { timeout: 3000 }).catch(() => {});
      const defQ = await wp.evaluate(() => window.__urlState.query());
      const all = [full10, early10, early5, off10, off5];
      if (!all.every(ok)) errors.push(`PBI-26a 1 押し 1 本・着弾ごとに hits・hitStreak・HUD が一致しない ${JSON.stringify(all)}`);
      if (!(full10.layer && full10.ratio === 1 && full10.charge === 1 && full10.hits === 1 && full10.lastDmg === full10.dmg)) errors.push(`PBI-26a 溜め切りで 10m 先の敵に当たらない ${fmt(full10)} lastDmg=${full10.lastDmg}`);
      if (!(early10.hits === 0 && early10.ratio < 1 && early10.range < full10.range && early10.speed < full10.speed && early10.dmg < full10.dmg && early5.hits === 1)) errors.push(`PBI-26a 早離しが 10m に届く/近くに当たらない/溜めで伸びない early10 ${fmt(early10)} early5 ${fmt(early5)}`);
      if (!(!off10.layer && off10.ratio === 0 && off10.charge === 0 && off10.hits === 0 && off5.hits === 1)) errors.push(`PBI-26a 層 bowDraw OFF で溜めなしの即射にならない off10 ${fmt(off10)} off5 ${fmt(off5)}`);
      if (defQ !== 'weapon=bow') errors.push(`PBI-26a 既定 URL に触っていない値が出る q=${defQ}`);
      console.log(`smoke: PBI-26a bow full(70t)@10m ${fmt(full10)} | early(4t)@10m ${fmt(early10)} | early(4t)@5m ${fmt(early5)} | bowDraw=0 @10m ${fmt(off10)} @5m ${fmt(off5)} | default q="${defQ}"`);
      // PBI-26c: スライダー（URL）。offRatio 0→0.5→1 で層 OFF の即射が 10m 先に届く。溜め時間・射程・矢の速さ・ダメージ倍率は 40 tick・15m と早離しで既定と比べる
      const open = async (q) => {
        await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1&weapon=bow${q}`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'bow', null, { timeout: 3000 }).catch(() => {});
        return new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
      };
      const offs = [];
      for (const v of ['0', '0.5', '1']) {
        const q = await open(`&bowDraw=0&bowOffRatio=${v}`);
        if (q.get('bowOffRatio') !== (v === '0' ? null : v)) errors.push(`PBI-26c bowOffRatio=${v} が URL に往復しない q=${q}`);
        offs.push(await run(10, 4));
      }
      const params = { bowDrawTime: '0.5', bowMinRange: '3', bowMaxRange: '20', bowMinSpeed: '10', bowMaxSpeed: '40', bowDamageMul: '2' };
      await open('');
      const base15 = await run(15, 40);
      const sq = await open(`&${new URLSearchParams(params)}`);
      const sl15 = await run(15, 40);
      const sl5 = await run(5, 1);
      if (![...offs, base15, sl15, sl5].every(ok)) errors.push(`PBI-26c 1 押し 1 本・着弾ごとに hits・hitStreak・HUD が一致しない ${JSON.stringify([...offs, base15, sl15, sl5])}`);
      if (!offs.every((x, i) => !x.layer && x.ratio === i / 2 && x.hits === (i === 0 ? 0 : 1)) || JSON.stringify([offs[2].range, offs[2].speed, offs[2].dmg]) !== JSON.stringify([full10.range, full10.speed, full10.dmg])) errors.push(`PBI-26c offRatio 0→1 で即射が 10m 先に届かない ${offs.map(fmt).join(' | ')}`);
      if (!(base15.hits === 0 && base15.ratio < 1 && sl15.ratio === 1 && sl15.range === 20 && sl15.speed === 40 && sl15.dmg === 6 && sl15.lastDmg === 6 && sl15.hits === 1 && sl5.range < early5.range && sl5.speed < early5.speed && sl5.hits === 0)) errors.push(`PBI-26c 溜め時間・射程・速さ・倍率のスライダーが効かない base ${fmt(base15)} | sl ${fmt(sl15)} | early ${fmt(sl5)}`);
      if (!Object.entries(params).every(([k, v]) => sq.get(k) === v)) errors.push(`PBI-26c スライダーが URL に往復しない q=${sq}`);
      console.log(`smoke: PBI-26c bow bowDraw=0 @10m offRatio=0 ${fmt(offs[0])} | 0.5 ${fmt(offs[1])} | 1 ${fmt(offs[2])} | 40t@15m default ${fmt(base15)} -> sliders ${fmt(sl15)} | 1t@5m sliders ${fmt(sl5)} | q="${sq}"`);
    } finally {
      await wp.close();
    }
  });
  // PBI-27a: レーザー（層 laserSweep。レーザーでは既定 ON）。Q 8 回でレーザー。横並び 3 体（前方 5m、横 ±3.5m = 向き -35°/0°/+35°）を、
  // 向き -60° で照射を始めてから上キーを 2 tick 押して +90° へ 1.5s（90 tick）で薙ぎ、敵ごとの当たり tick・角度を出す（毎 tick で hits・hitStreak の増分と HUD が一致するか）。
  // 向きを変えなければ 1 体にヒット間隔ごと、早離し（24 tick）で照射が止まる、旋回速度 URL で薙げる範囲が変わる、層 OFF = 単発の直線弾（手前の 1 体だけ）。既定 URL は weapon=laser のみ
  T(async () => {
    const { wp, W } = await weaponPage(true);
    const run = async ({ at, from, turn, holdTicks, shot }) => {
      const st = await wp.evaluate(({ at, from }) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        window.__player.facing = from * Math.PI / 180;
        window.__enemies.forEach((e, i) => {
          const q = at[i] ?? [40 + i * 5, 40];
          e.root.position.set(p.x + q[0], e.root.position.y, p.z + q[1]);
        });
        const g = window.__gfl;
        const l = window.__laser;
        const log = { bad: [], hsSum: 0, fire: 0, t0: g.tick, seq: [] };
        window.__laserLog = log;
        l.onImpact = (h) => log.seq.push({ id: h.enemy.id.replace('enemy-', ''), tick: g.tick - log.t0, deg: Math.round(l.angle * 180 / Math.PI) });
        let prev = { lh: l.hits, h: g.hits, hs: window.__hitStreak.count };
        window.__smokeEach(() => {
          if (window.__laserLog !== log) return false;
          const now = { lh: l.hits, h: g.hits, hs: window.__hitStreak.count };
          const k = now.lh - prev.lh;
          const hud = document.querySelector('[data-ui="hud"]')?.textContent ?? '';
          if (l.isFiring) log.fire++;
          if (k > 0) log.hsSum += now.hs - prev.hs;
          if (now.h - prev.h !== k || (k > 0 && now.hs - prev.hs !== k) || hud !== `hits: ${g.hits}`) log.bad.push({ tick: g.tick, k, dh: now.h - prev.h, hud });
          prev = now;
          return true;
        });
        return { f0: l.fired, lh0: l.hits, h0: g.hits, s0: g.swings };
      }, { at, from });
      await wp.keyboard.down('Space');
      await wp.waitTicks(2);
      if (turn) {
        await wp.keyboard.down('KeyW');
        await wp.waitTicks(2);
        await wp.keyboard.up('KeyW');
      }
      if (shot) {
        await wp.waitTicks(shot);
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-laser.png') });
      }
      await wp.waitTicks(holdTicks - 2 - (turn ? 2 : 0) - (shot ?? 0));
      await wp.keyboard.up('Space');
      await wp.waitForFunction(() => !window.__laser.busy && window.__laser.activeBolts === 0 && !window.__hitStop.active, null, { timeout: 6000 }).catch(() => {});
      return wp.evaluate((st) => {
        const l = window.__laser;
        const g = window.__gfl;
        const log = window.__laserLog;
        window.__laserLog = null;
        return { layer: window.__layers.isOn('laserSweep'), fired: l.fired - st.f0, beam: l.hits - st.lh0, hits: g.hits - st.h0, hs: log.hsSum, swings: g.swings - st.s0, fireTicks: log.fire, seq: log.seq, ids: log.seq.map((s) => s.id).join(),
          bad: log.bad.slice(0, 3), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits };
      }, st);
    };
    const fmt = (x) => `[${x.seq.map((s) => `e${s.id}@${s.tick}t/${s.deg}deg`).join(' ')}] fire=${x.fireTicks}t hits=${x.hits} hs=${x.hs} HUD="${x.hud}"`;
    const ok = (x) => x.fired === 1 && x.swings === 1 && x.beam === x.hits && x.hs === x.hits && x.seq.length === x.hits && x.bad.length === 0 && x.hud === `hits: ${x.gh}`;
    const open = async (q) => {
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1&weapon=laser${q}`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 }).catch(() => {});
      return new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
    };
    const row = { at: [[5, 3.5], [5, 0], [5, -3.5]], from: -60, turn: true, holdTicks: 110 };
    const line = { at: [[4, 0], [6, 0]], from: 0, turn: false, holdTicks: 110 };
    try {
      await wp.goto(`${pathToFileURL(html).href}?hitFeedback=0&softAim=0&hitStreak=1`);
      await wp.waitForTimeout(300);
      for (let i = 0; i < 8; i++) await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const wk = await W();
      if (wk.id !== 'laser' || !wk.label.includes('レーザー') || new URLSearchParams(wk.q).get('weapon') !== 'laser') errors.push(`PBI-27a Q 8 回でレーザーにならない ${JSON.stringify(wk)}`);
      const sweep = await run({ ...row, shot: 40 });
      const dwell = await run({ ...line, at: [[4, 0]] });
      const early = await run({ ...line, at: [[4, 0]], holdTicks: 24 });
      const slowQ = await open('&laserTurnSpeed=50');
      const slow = await run(row);
      await open('&laserSweep=0');
      const off = await run(line);
      const offRow = await run(row);
      await wp.goto(`${pathToFileURL(html).href}?weapon=laser`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 }).catch(() => {});
      const defQ = await wp.evaluate(() => window.__urlState.query());
      const all = [sweep, dwell, early, slow, off, offRow];
      if (!all.every(ok)) errors.push(`PBI-27a 当たりごとに hits・hitStreak・HUD が一致しない ${JSON.stringify(all)}`);
      if (!(sweep.layer && sweep.ids === '0,1,2' && sweep.fireTicks === 90)) errors.push(`PBI-27a 1.5s の薙ぎで横並び 3 体に順に当たらない ${fmt(sweep)}`);
      if (!(dwell.hits === 6 && dwell.fireTicks === 90 && early.hits === 2 && early.fireTicks < dwell.fireTicks)) errors.push(`PBI-27a ヒット間隔・早離しの停止が効かない dwell ${fmt(dwell)} early ${fmt(early)}`);
      if (!(slow.ids === '0,1' && slowQ.get('laserTurnSpeed') === '50')) errors.push(`PBI-27a 旋回速度 laserTurnSpeed=50 が薙ぎ・URL に効かない ${fmt(slow)} q=${slowQ}`);
      if (!(!off.layer && off.ids === '0' && off.fireTicks === 0 && offRow.hits === 0)) errors.push(`PBI-27a 層 laserSweep OFF で単発の直線弾にならない line ${fmt(off)} row ${fmt(offRow)}`);
      if (defQ !== 'weapon=laser') errors.push(`PBI-27a 既定 URL に触っていない値が出る q=${defQ}`);
      console.log(`smoke: PBI-27a laser sweep 3 in a row ${fmt(sweep)} | no turn ${fmt(dwell)} | early(24t) ${fmt(early)} | turnSpeed=50 ${fmt(slow)} | laserSweep=0 line(4m,6m) ${fmt(off)} row ${fmt(offRow)} | default q="${defQ}" -> screenshots/smoke-laser.png`);
    } finally {
      await wp.close();
    }
  });
  // PBI-27b: レーザーの当たりの手応え（層 laserImpact。レーザーでは既定 ON）。390px・tick 送り。向き 40° から上（90°）へ薙ぎ、60°・90° の敵 2 体に当たり、130° の敵には当たらない。
  // 当たりごとの止め step（当たった tick から stoppedSteps が増えた分）・1 照射の合計と上限・火花を出し、層 OFF で 0、当たりの順・止めを除いた tick・角度が ON と一致するか。
  // laserSweep=1 を URL で明示して照射中に Q で切り替え → その後 60 tick 押し続けても hits が増えず、照射が止まるか（切り替えない時は増える）
  T(async () => {
    const withPage = async (q, fn) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(laser390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(laser390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=laser&softAim=0&hitFeedback=0&cameraAngle=1&cameraShake=0${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 });
        return await fn(pg);
      } finally {
        await ctx.close();
      }
    };
    /** 敵を [向き(度), 距離(m)] に置き、当たりの記録を始める */
    const setup = (pg, from, at) => pg.evaluate(({ from, at }) => {
      if (window.__ai?.enabled) window.__ai.toggle();
      const p = window.__player.position;
      const rad = Math.PI / 180;
      window.__player.facing = from * rad;
      window.__enemies.forEach((e, i) => {
        const [deg, d] = at[i] ?? [-90, 40 + i * 5];
        e.root.position.set(p.x + Math.cos(deg * rad) * d, e.root.position.y, p.z - Math.sin(deg * rad) * d);
      });
      const g = window.__gfl;
      const l = window.__laser;
      const log = { seq: [], t0: g.tick, s0: g.stoppedSteps, h0: g.hits };
      window.__laser27b = log;
      const fx = l.onImpact; // LaserFx の処理の後ろに記録を足す
      l.onImpact = (h) => {
        fx(h);
        log.seq.push({ id: h.enemy.id.replace('enemy-', ''), tick: g.tick - log.t0, sim: g.tick - log.t0 - (g.stoppedSteps - log.s0), deg: Math.round(l.angle / rad), s0: g.stoppedSteps });
      };
    }, { from, at });
    const run = (q, file) => withPage(q, async (pg) => {
      await setup(pg, 40, [[60, 4], [90, 5], [130, 4]]);
      await pg.keyboard.down('Space');
      await pg.waitTicks(2);
      await pg.keyboard.down('KeyW');
      await pg.waitTicks(2);
      await pg.keyboard.up('KeyW');
      // 最初の当たりの次の tick（層 ON ならヒットストップ中）で止めて撮る
      const impact = await pg.evaluate(() => new Promise((res) => {
        const g = window.__gfl;
        let n = 0;
        const f = () => {
          if (g.pauseAtTick < 0 && window.__laser27b.seq.length > 0) g.pauseAtTick = g.tick + 1;
          if (g.simPaused) return res({ sparks: window.__laserFx.sparkActive, stops: window.__laserFx.beamStops, stopped: g.stoppedSteps - window.__laser27b.s0 });
          if (n++ > 200) return res({ timeout: true });
          (window.__smokeRaf || requestAnimationFrame)(f);
        };
        f();
      }));
      if (file) await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
      await pg.evaluate(() => { const g = window.__gfl; g.pauseAtTick = -1; g.simPaused = false; g.freezeFx = false; });
      await pg.waitTicks(130);
      await pg.keyboard.up('Space');
      await pg.waitTicks(30);
      return pg.evaluate((impact) => {
        const g = window.__gfl;
        const fx = window.__laserFx;
        const log = window.__laser27b;
        const seq = log.seq.map((s, i) => ({ ...s, stop: (log.seq[i + 1]?.s0 ?? g.stoppedSteps) - s.s0 }));
        return { layer: window.__layers.isOn('laserImpact'), impact, seq, total: g.stoppedSteps - log.s0, beamStops: fx.beamStops, sparks: fx.sparksEmitted, hits: g.hits - log.h0, gh: g.hits, busy: window.__laser.busy,
          max: window.__tuning.get('laserImpactMax'), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', q: window.__urlState.query() };
      }, impact);
    });
    const fmt = (x) => `[${x.seq.map((s) => `e${s.id}@${s.tick}t/${s.deg}deg+${s.stop}`).join(' ')}] stops=${x.total}/${x.max} sparks=${x.sparks} hits=${x.hits} HUD="${x.hud}"`;
    const simSeq = (x) => x.seq.map((s) => `${s.id}@${s.sim}/${s.deg}`).join();
    const on = await run('', 'smoke-laser-390-impact.png');
    const off = await run('&laserImpact=0', 'smoke-laser-390-impact-off.png');
    const cap = await run('&laserImpactStep=3&laserImpactMax=4');
    const ids = new Set(on.seq.map((s) => s.id));
    if (!(on.layer && on.seq[0]?.stop > 0 && on.total > 0 && on.total <= on.max && on.total === on.beamStops && on.sparks > 0 && on.impact.sparks > 0)) errors.push(`PBI-27b 当たりで小さな止め・火花が出ない/上限を超える ${JSON.stringify(on.impact)} ${fmt(on)}`);
    if (!(ids.has('0') && ids.has('1') && !ids.has('2'))) errors.push(`PBI-27b 薙ぎでなぞった敵だけに当たらない ${fmt(on)}`);
    if (off.layer || off.total !== 0 || off.sparks !== 0 || off.impact.sparks !== 0) errors.push(`PBI-27b 層 laserImpact OFF で止め・火花が残る ${fmt(off)}`);
    for (const x of [on, cap]) if (simSeq(x) !== simSeq(off) || x.hits !== off.hits || x.hud !== `hits: ${x.gh}` || x.busy) errors.push(`PBI-27b 層 ON で当たりの順・間隔・hits が OFF と変わる ${fmt(x)} | off ${fmt(off)}`);
    const cq = new URLSearchParams(cap.q);
    if (cap.total !== 4 || cq.get('laserImpactStep') !== '3' || cq.get('laserImpactMax') !== '4') errors.push(`PBI-27b 止めのスライダーが効かない/URL に往復しない ${fmt(cap)} q=${cap.q}`);
    const sw = (press) => withPage('&laserSweep=1', async (pg) => {
      await setup(pg, 90, [[90, 4]]);
      await pg.keyboard.down('Space');
      await pg.waitTicks(40);
      const read = () => pg.evaluate(() => ({ weapon: window.__gfl.weapon, sweep: window.__layers.isOn('laserSweep'), firing: window.__laser.isFiring, lh: window.__laser.hits, hits: window.__gfl.hits }));
      const before = await read();
      if (press) await pg.keyboard.press('KeyQ');
      await pg.waitTicks(60);
      const after = await read();
      await pg.keyboard.up('Space');
      return { before, after };
    });
    const swQ = await sw(true);
    const stay = await sw(false);
    if (!(swQ.before.firing && swQ.after.weapon !== 'laser' && swQ.after.sweep && !swQ.after.firing && swQ.before.lh > 0 && swQ.after.lh === swQ.before.lh && swQ.after.hits === swQ.before.hits && stay.after.lh > stay.before.lh))
      errors.push(`PBI-27b laserSweep=1 で武器を切り替えても照射が止まらない switch ${JSON.stringify(swQ)} stay ${JSON.stringify(stay)}`);
    console.log(`smoke: PBI-27b laser impact 390px ON ${fmt(on)} | laserImpact=0 ${fmt(off)} | step=3 max=4 ${fmt(cap)} | laserSweep=1 Q mid-beam hits ${swQ.before.lh}->${swQ.after.lh} (${swQ.after.weapon}, sweep layer ${swQ.after.sweep ? 1 : 0}, firing ${swQ.after.firing ? 1 : 0}) / no switch ${stay.before.lh}->${stay.after.lh} -> screenshots/smoke-laser-390-impact.png, -impact-off.png`);
  });
  // PBI-27c: レーザーの照射の見た目（層 laserPulse = 太さの脈動・laserScorch = 地面の焦げ跡。レーザーでは既定 ON）。390px・tick 送り（smokeHold）。27b と同じ並びで 40° から上（90°）へ薙ぐ。
  // 照射中の見た目の太さの最小/最大・焦げ跡の数（最大と離した時）・消え切るまでの tick・消えた後の数を出し、層ごとに OFF でその値だけが素（太さ = laserWidth・跡 0）に戻り、当たりの tick・角度・hits が全組み合わせで一致するか。
  // 速い旋回で回し続けて跡が上限を超えないか、層を明示したまま照射中に武器を替える / 層を切ると跡がすぐ 0 になるか
  T(async () => {
    const run = async (q, { file = null, act = null } = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(laser27c${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(laser27c${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=laser&softAim=0&hitFeedback=0&cameraAngle=1&cameraShake=0${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 });
        await pg.evaluate(() => {
          if (window.__ai?.enabled) window.__ai.toggle();
          const p = window.__player.position;
          const rad = Math.PI / 180;
          window.__player.facing = 40 * rad;
          [[60, 4], [90, 5], [130, 4]].forEach(([deg, d], i) => {
            const e = window.__enemies[i];
            e.root.position.set(p.x + Math.cos(deg * rad) * d, e.root.position.y, p.z - Math.sin(deg * rad) * d);
          });
          window.__enemies.slice(3).forEach((e, i) => e.root.position.set(p.x, e.root.position.y, p.z + 40 + i * 5));
          const l = window.__laser;
          const log = { seq: [], w: [], n: [], t0: window.__gfl.tick, h0: window.__gfl.hits };
          window.__laser27c = log;
          const fx = l.onImpact;
          l.onImpact = (h) => { fx(h); log.seq.push(`${h.enemy.id.replace('enemy-', 'e')}@${window.__gfl.tick - log.t0}t/${Math.round(l.angle / rad)}deg`); };
        });
        /** n フレーム送りながら太さと跡の数を記録する。spin = 毎フレーム向きを足す（度） */
        const step = (n, spin = 0) => pg.evaluate(({ n, spin }) => new Promise((res) => {
          const log = window.__laser27c;
          let k = 0;
          const f = () => {
            if (window.__laser.isFiring && window.__laser.beamWidth > 0) log.w.push(window.__laser.beamWidth);
            log.n.push(window.__laserFx.scorch.active);
            if (k++ >= n) return res();
            window.__player.facing += (spin * Math.PI) / 180;
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), { n, spin });
        await pg.keyboard.down('Space');
        await step(2);
        await pg.keyboard.down('KeyW');
        await step(2);
        await pg.keyboard.up('KeyW');
        await step(36, act === 'spin' ? 20 : 0);
        if (file) await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        const mid = await pg.evaluate(() => window.__laserFx.scorch.active);
        let cleared = null;
        if (act === 'weapon') await pg.keyboard.press('KeyQ');
        if (act === 'layer') await pg.evaluate(() => { window.__layers.set('laserPulse', false); window.__layers.set('laserScorch', false); });
        if (act === 'weapon' || act === 'layer') {
          cleared = await pg.evaluate(() => ({ n: window.__laserFx.scorch.active, w: window.__laser.beamWidth }));
          await step(4);
          Object.assign(cleared, await pg.evaluate(() => ({ later: window.__laserFx.scorch.active, weapon: window.__gfl.weapon, on: window.__layers.isOn('laserScorch') })));
        }
        await step(44, act === 'spin' ? 20 : 0);
        await pg.keyboard.up('Space');
        await step(2);
        const atUp = await pg.evaluate(() => ({ n: window.__laserFx.scorch.active, i: window.__laser27c.n.length }));
        await step(140);
        return await pg.evaluate(({ mid, cleared, atUp }) => {
          const log = window.__laser27c;
          const gone = log.n.findIndex((n, i) => i >= atUp.i && n === 0);
          return { pulse: window.__layers.isOn('laserPulse'), scorch: window.__layers.isOn('laserScorch'), wMin: Math.min(...log.w), wMax: Math.max(...log.w), base: window.__tuning.get('laserWidth'),
            mid, cleared, max: Math.max(...log.n), up: atUp.n, gone: gone < 0 ? null : gone - atUp.i, end: log.n[log.n.length - 1], stamped: window.__laserFx.scorch.stamped, seq: log.seq, hits: window.__gfl.hits - log.h0, q: window.__urlState.query() };
        }, { mid, cleared, atUp });
      } finally {
        await ctx.close();
      }
    };
    const fmt = (x) => `width=${x.wMin.toFixed(3)}..${x.wMax.toFixed(3)}m (base ${x.base}) scorch mid=${x.mid} max=${x.max} up=${x.up} gone@+${x.gone}t end=${x.end} hits=${x.hits}`;
    const on = await run('', { file: 'smoke-laser-390-look.png' });
    const noPulse = await run('&laserPulse=0');
    const noScorch = await run('&laserScorch=0');
    const off = await run('&laserPulse=0&laserScorch=0', { file: 'smoke-laser-390-look-off.png' });
    const tuned = await run('&laserPulseAmount=0.2&laserPulseFreq=3&laserScorchLife=1&laserScorchOpacity=0.5');
    const spin = await run('&laserTurnSpeed=720&laserScorchLife=8', { act: 'spin' });
    const swap = await run('&laserSweep=1&laserPulse=1&laserScorch=1', { act: 'weapon' });
    const cut = await run('', { act: 'layer' });
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    const plain = (x) => near(x.wMin, x.base) && near(x.wMax, x.base);
    if (!(on.pulse && on.scorch && on.wMin < on.base * 0.8 && on.wMax > on.base * 1.2 && on.max > 5 && on.up > 0 && on.gone > 0 && on.end === 0)) errors.push(`PBI-27c 太さの脈動・焦げ跡が出ない/消えない ${fmt(on)}`);
    if (noPulse.pulse || !plain(noPulse) || noPulse.max !== on.max || noPulse.end !== 0) errors.push(`PBI-27c laserPulse だけ OFF で太さが素に戻らない/焦げ跡が変わる ${fmt(noPulse)}`);
    if (noScorch.scorch || noScorch.max !== 0 || noScorch.stamped !== 0 || !near(noScorch.wMin, on.wMin) || !near(noScorch.wMax, on.wMax)) errors.push(`PBI-27c laserScorch だけ OFF で焦げ跡が残る/脈動が変わる ${fmt(noScorch)}`);
    if (off.pulse || off.scorch || !plain(off) || off.stamped !== 0) errors.push(`PBI-27c 両層 OFF で素の見た目に戻らない ${fmt(off)}`);
    for (const x of [on, noPulse, noScorch, tuned]) if (x.hits !== off.hits || off.hits === 0 || x.seq.join() !== off.seq.join()) errors.push(`PBI-27c 見た目の層で当たりが変わる [${x.seq}] ${x.hits} | off [${off.seq}] ${off.hits}`);
    const tq = new URLSearchParams(tuned.q);
    if (!(tuned.wMax <= tuned.base * 1.2 + 1e-6 && tuned.wMax > tuned.base * 1.1 && tuned.gone < on.gone && ['laserPulseAmount=0.2', 'laserPulseFreq=3', 'laserScorchLife=1', 'laserScorchOpacity=0.5'].every((s) => tq.get(s.split('=')[0]) === s.split('=')[1]))) errors.push(`PBI-27c スライダーが効かない/URL に往復しない ${fmt(tuned)} q=${tuned.q}`);
    if (!(spin.stamped > spin.max && spin.max === 64)) errors.push(`PBI-27c 焦げ跡が上限（64）で止まらない stamped=${spin.stamped} ${fmt(spin)}`);
    if (!(swap.mid > 0 && swap.cleared.n === 0 && swap.cleared.later === 0 && swap.cleared.on && swap.cleared.weapon !== 'laser')) errors.push(`PBI-27c 武器切替で焦げ跡が残る ${swap.mid} ${JSON.stringify(swap.cleared)}`);
    if (!(cut.mid > 0 && cut.cleared.n === 0 && cut.cleared.later === 0 && near(cut.cleared.w, cut.base))) errors.push(`PBI-27c 照射中に層を切っても見た目が残る ${cut.mid} ${JSON.stringify(cut.cleared)}`);
    console.log(`smoke: PBI-27c laser look 390px ON ${fmt(on)} [${on.seq.join(' ')}] | laserPulse=0 ${fmt(noPulse)} | laserScorch=0 ${fmt(noScorch)} | both=0 ${fmt(off)} | amount=0.2 freq=3 life=1 ${fmt(tuned)} | spin stamped=${spin.stamped} max=${spin.max} | Q mid-beam scorch ${swap.mid}->${swap.cleared.n} (${swap.cleared.weapon}) | layers off mid-beam scorch ${cut.mid}->${cut.cleared.n} width ${cut.cleared.w.toFixed(3)} -> screenshots/smoke-laser-390-look.png, -look-off.png`);
  });
  // PBI-26b: 弓の見た目と手応え（層 bowStage / bowRecoil / bowImpact。弓では既定 ON）。390px・固定クロック。上向きの敵 1 体へ
  // 溜め 2・30・50・70 tick でスクショ（弦・照準・段の色）→ 離して反動のスクショ → 着弾の 4 tick 後で止めてスクショ。遠く（溜め切り 9.5m）と近く（早離し 3m）で着弾の差を出す。
  // 層ごとに OFF でその層の数値だけが 0 になり、全層 OFF で矢・hits・HUD・敵の押され方が汎用の値（26a の素）に戻る
  T(async () => {
    const run = async (q, { dist = 9.5, hold = 70, tag = null } = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(bow390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(bow390${q}): ${e.message}`));
      const shot = (name) => (tag ? pg.screenshot({ path: resolve(root, `screenshots/smoke-bow-390-${name}${tag}.png`) }) : null);
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=bow&softAim=0&cameraAngle=1&cameraShake=0${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'bow', null, { timeout: 3000 }).catch(() => {});
        const st = await pg.evaluate((dist) => {
          if (window.__ai?.enabled) window.__ai.toggle();
          const p = window.__player.position;
          window.__player.facing = Math.PI / 2; // 画面の上向き（縦長の画面に収まる）
          window.__enemies.forEach((e, i) => {
            if (i === 0) e.root.position.set(p.x, e.root.position.y, p.z - dist);
            else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
          });
          const g = window.__gfl;
          const fx = window.__bowFx;
          const b = window.__bow;
          const log = { maxShake: 0, maxRecoil: 0 };
          window.__bow26b = log;
          window.__smokeEach(() => {
            if (window.__bow26b !== log) return false;
            log.maxShake = Math.max(log.maxShake, window.__shake.amount);
            log.maxRecoil = Math.max(log.maxRecoil, fx.recoil);
            return true;
          });
          return { f0: b.fired, bh0: b.hits, h0: g.hits, ss0: g.stoppedSteps, k0: fx.kicks, is0: fx.impactStops, sp0: fx.sparksEmitted, z0: window.__enemies[0].root.position.z };
        }, dist);
        await pg.waitTicks(60); // 視点の寄せが終わってから（スクショの縮尺をそろえる）
        const look = () => pg.evaluate(() => { const fx = window.__bowFx; return { s: fx.stage, pull: +fx.pull.toFixed(3), aim: +fx.aimDeg.toFixed(1), shape: fx.shapeVisible }; });
        const draw = [];
        await pg.keyboard.down('Space');
        let held = 0;
        for (const [t, name] of [[2, 'draw-start'], [30, 'draw-mid'], [50, 'draw-mid2'], [70, 'draw-full']]) {
          if (t > hold) break;
          await pg.waitTicks(t - held);
          held = t;
          draw.push({ t, ...(await look()) });
          await shot(name);
        }
        await pg.waitTicks(hold - held);
        await pg.keyboard.up('Space'); // 離す入力を先に届けてから tick を送る
        await pg.waitTicks(3);
        const rel = await pg.evaluate(() => ({ recoil: +window.__bowFx.recoil.toFixed(3), fired: window.__bow.fired }));
        await shot('release');
        const impact = await pg.evaluate((bh0) => new Promise((res) => {
          const g = window.__gfl;
          let n = 0;
          const f = () => {
            if (g.pauseAtTick < 0 && window.__bow.hits > bh0) g.pauseAtTick = g.tick + 4;
            if (g.simPaused) return res({ sparks: window.__bowFx.sparkActive, ring: window.__bowFx.ringVisible });
            if (n++ > 300) return res({ timeout: true });
            window.__smokeRaf(f);
          };
          f();
        }), st.bh0);
        if (!impact.timeout) await shot(`impact-${dist > 5 ? 'far' : 'near'}`);
        await pg.evaluate(() => { const g = window.__gfl; g.pauseAtTick = -1; g.simPaused = false; g.freezeFx = false; });
        await pg.waitTicks(90); // 押し出し・反動・揺れが終わるまで
        return await pg.evaluate(([st, draw, rel, impact]) => {
          const b = window.__bow;
          const g = window.__gfl;
          const fx = window.__bowFx;
          const log = window.__bow26b;
          window.__bow26b = null;
          const r3 = (x) => Math.round(x * 1000) / 1000;
          return { layers: ['bowStage', 'bowRecoil', 'bowImpact'].map((id) => (window.__layers.isOn(id) ? 1 : 0)).join(''), draw, rel: rel.recoil, impact, shot: b.lastShot,
            fired: b.fired - st.f0, arrows: b.hits - st.bh0, hits: g.hits - st.h0, gh: g.hits, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '',
            stops: fx.impactStops - st.is0, stopped: g.stoppedSteps - st.ss0, flew: r3(fx.lastImpact?.dist ?? 0), pushed: r3(st.z0 - window.__enemies[0].root.position.z), sparks: fx.sparksEmitted - st.sp0,
            kicks: fx.kicks - st.k0, recoilPeak: r3(log.maxRecoil), shake: r3(log.maxShake), endRecoil: fx.recoil, endKick: window.__shake.kickTrauma, ring: fx.ringVisible, shape: fx.shapeVisible, q: window.__urlState.query() };
        }, [st, draw, rel, impact]);
      } finally {
        await ctx.close();
      }
    };
    const near = { dist: 3, hold: 2 };
    const off3 = '&bowStage=0&bowRecoil=0&bowImpact=0';
    const on = await run('', { tag: '-on' });
    const onNear = await run('', { ...near, tag: '-on-near' });
    const off = await run(off3, { tag: '-off' });
    const offNear = await run(off3, near);
    const offS = await run('&bowStage=0');
    const offR = await run('&bowRecoil=0');
    const offI = await run('&bowImpact=0');
    const same = (a, b) => JSON.stringify([a.shot, a.fired, a.arrows, a.hits, a.hud]) === JSON.stringify([b.shot, b.fired, b.arrows, b.hits, b.hud]) && a.hits === 1 && a.hud === `hits: ${a.gh}`;
    const fmt = (x) => `[${x.layers}] hits=${x.hits} HUD="${x.hud}" draw ${x.draw.map((d) => `${d.t}t:s${d.s}/pull${d.pull}/aim${d.aim}`).join(' ')} recoil=${x.recoilPeak}m kicks=${x.kicks} shake=${x.shake} stops=${x.stops}(sim ${x.stopped}) pushed=${x.pushed}m sparks=${x.sparks}`;
    if (on.layers !== '111' || off.layers !== '000') errors.push(`PBI-26b 弓で見た目の 3 層が既定 ON にならない/URL で OFF にならない on=${on.layers} off=${off.layers}`);
    if (on.draw.length !== 4 || !on.draw.every((d, i) => d.shape && (i === 0 || (d.s > on.draw[i - 1].s && d.pull > on.draw[i - 1].pull && d.aim < on.draw[i - 1].aim))) || on.draw[3].aim !== 0 || on.draw[3].s !== 3)
      errors.push(`PBI-26b 溜め段階で弦が引かれない/照準が収束しない ${JSON.stringify(on.draw)}`);
    if (!(on.kicks === 1 && on.rel > 0 && on.recoilPeak > onNear.recoilPeak && onNear.recoilPeak > 0 && on.endRecoil === 0 && on.endKick === 0)) errors.push(`PBI-26b 反動が出ない/溜めで大きくならない/戻らない far ${fmt(on)} near ${fmt(onNear)} end ${on.endRecoil}/${on.endKick}`);
    if (on.impact.timeout || !on.impact.ring || !(on.impact.sparks > 0) || on.stopped !== on.stops || !(on.stops > onNear.stops && onNear.stops > 0 && on.pushed > onNear.pushed && on.pushed > off.pushed && on.sparks > onNear.sparks) || on.ring)
      errors.push(`PBI-26b 遠くの着弾が近くより重くならない far ${fmt(on)} | near ${fmt(onNear)} | ${JSON.stringify(on.impact)}`);
    if (![off, offS, offR, offI].every((x) => same(on, x)) || !same(onNear, offNear)) errors.push(`PBI-26b 層 OFF で矢・hits・HUD が変わる on ${fmt(on)} | off ${fmt(off)} | S ${fmt(offS)} | R ${fmt(offR)} | I ${fmt(offI)}`);
    const noStage = (x) => !x.shape && x.draw.every((d) => !d.shape && d.s === 0 && d.pull === 0 && d.aim === -1);
    const noRecoil = (x) => x.kicks === 0 && x.recoilPeak === 0;
    const noImpact = (x) => x.stops === 0 && x.stopped === 0 && x.sparks === 0 && x.pushed === off.pushed;
    if (!(noStage(off) && noRecoil(off) && noImpact(off) && off.shake === 0 && noStage(offS) && noRecoil(offR) && noImpact(offI))) errors.push(`PBI-26b OFF の層の見た目・止まりが残る off ${fmt(off)} | S ${fmt(offS)} | R ${fmt(offR)} | I ${fmt(offI)}`);
    if (noStage(offR) || noImpact(offS) || noRecoil(offI)) errors.push(`PBI-26b 1 層だけ OFF で他の層も消える S ${fmt(offS)} | R ${fmt(offR)} | I ${fmt(offI)}`);
    console.log(`smoke: PBI-26b bow 390px far(70t@9.5m) ${fmt(on)} flew=${on.flew}m | near(2t@3m) ${fmt(onNear)} flew=${onNear.flew}m | all OFF far ${fmt(off)} near ${fmt(offNear)} | bowStage=0 ${fmt(offS)} | bowRecoil=0 ${fmt(offR)} | bowImpact=0 ${fmt(offI)} -> screenshots/smoke-bow-390-draw-{start,mid,mid2,full}-on.png, -release-on.png, -impact-far-on.png, -impact-near-on-near.png, -draw-*-off.png, -impact-far-off.png`);
    // PBI-26c: 遠い着弾・反動のスライダー（URL）。矢・hits・HUD は既定と一致。3 層 OFF ならスライダーを変えても OFF と一致
    const fxSl = { bowImpactStop: '16', bowImpactPush: '1.5', bowRecoilDist: '0.8', bowRecoilKick: '0' };
    const fxQ = `&${new URLSearchParams(fxSl)}`;
    const sl = await run(fxQ);
    const slNear = await run(fxQ, near);
    const slOff = await run(fxQ + off3);
    const slq = new URLSearchParams(sl.q);
    if (!same(on, sl) || !same(onNear, slNear) || !(sl.stops > on.stops && sl.stopped === sl.stops && sl.pushed > on.pushed && sl.recoilPeak > on.recoilPeak)) errors.push(`PBI-26c 着弾・反動のスライダーが効かない/矢・hits・HUD が変わる sl ${fmt(sl)} | on ${fmt(on)}`);
    if (slNear.stops !== onNear.stops || slNear.pushed !== onNear.pushed) errors.push(`PBI-26c 遠い着弾のスライダーで近い着弾が変わる sl ${fmt(slNear)} | on ${fmt(onNear)}`);
    if (!same(slOff, off) || fmt(slOff) !== fmt(off)) errors.push(`PBI-26c スライダーを変えて 3 層 OFF で素と一致しない sl ${fmt(slOff)} | off ${fmt(off)}`);
    if (!Object.entries(fxSl).every(([k, v]) => slq.get(k) === v)) errors.push(`PBI-26c 着弾・反動のスライダーが URL に往復しない q=${slq}`);
    console.log(`smoke: PBI-26c bow fx sliders far stops ${on.stops}->${sl.stops} pushed ${on.pushed}->${sl.pushed}m recoil ${on.recoilPeak}->${sl.recoilPeak}m shake ${on.shake}->${sl.shake} | near stops ${onNear.stops}->${slNear.stops} pushed ${onNear.pushed}->${slNear.pushed}m | sliders+all OFF ${fmt(slOff)}`);
  });
  // PBI-18b: 魔法連射の見た目（層 magicMotes / magicRecoil / magicImpact。魔法では既定 ON）。390px・固定クロック。上向き 5m の敵 1 体へ
  // 溜め 40 tick（途中の段）と 90 tick（溜め切り）でスクショ、離して最初の着弾の次の tick で止めてスクショ（火花・小ヒットストップ）。
  // 溜め段階ごとの粒の数・着弾のヒットストップ step・反動の押し戻し/揺れを出す。層ごとに OFF で着弾数・hits・HUD が全層 OFF（18a の素）と一致し、その層の数値が 0
  T(async () => {
    const run = async (q, shots) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(magic390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(magic390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=magic&softAim=0&cameraAngle=1&cameraShake=0${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
        const st = await pg.evaluate(() => {
          if (window.__ai?.enabled) window.__ai.toggle();
          const p = window.__player.position;
          window.__player.facing = Math.PI / 2; // 画面の上向き（縦長の画面に収まる）
          window.__enemies.forEach((e, i) => {
            if (i === 0) e.root.position.set(p.x, e.root.position.y, p.z - 5);
            else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
          });
          const g = window.__gfl;
          const fx = window.__magicFx;
          const m = window.__magic;
          const log = { stages: {}, maxDev: 0, maxRecoil: 0, firstFire: -1, lastFire: -1, firstHit: -1 };
          window.__magic18b = log;
          let fired = m.fired;
          window.__smokeEach(() => {
            if (window.__magic18b !== log) return false;
            if (m.isCharging && log.stages[fx.stage] === undefined) log.stages[fx.stage] = fx.motes;
            log.maxDev = Math.max(log.maxDev, window.__shake.amount);
            log.maxRecoil = Math.max(log.maxRecoil, fx.recoil);
            if (m.fired > fired) { if (log.firstFire < 0) log.firstFire = g.tick; log.lastFire = g.tick; fired = m.fired; }
            return true;
          });
          return { f0: m.fired, mh0: m.hits, h0: g.hits, ss0: g.stoppedSteps, k0: fx.kicks, is0: fx.impactStops, sp0: fx.sparksEmitted };
        });
        await pg.keyboard.down('Space');
        await pg.waitTicks(40);
        const mid = await pg.evaluate(() => ({ stage: window.__magicFx.stage, motes: window.__magicFx.motes }));
        if (shots) await pg.screenshot({ path: resolve(root, 'screenshots/smoke-magic-390-charge-mid.png') });
        await pg.waitTicks(50);
        const full = await pg.evaluate(() => ({ stage: window.__magicFx.stage, motes: window.__magicFx.motes, charge: +window.__gfl.charge.toFixed(3) }));
        if (shots) await pg.screenshot({ path: resolve(root, `screenshots/smoke-magic-390-charge-full${shots === 'off' ? '-off' : ''}.png`) });
        // 最初の着弾で止める（着弾の step の次の tick = ヒットストップ中）。PBI-61: 離す入力を先に届けてから tick を送る
        // （旧: hitShot の 600 tick 同期送りが keyup より先に回り、押したまま上限に達して timeout になることがあった）
        await pg.keyboard.up('Space');
        const hitShot = pg.evaluate((mh0) => new Promise((res) => {
          const g = window.__gfl;
          let n = 0;
          const f = () => {
            if (g.pauseAtTick < 0 && window.__magic.hits > mh0) g.pauseAtTick = g.tick + 1;
            if (g.simPaused) return res({ tick: g.tick, sparks: window.__magicFx.sparkActive, stops: window.__magicFx.burstStops });
            if (n++ > 600) return res({ timeout: true });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), st.mh0);
        const impact = await hitShot;
        if (shots && !impact.timeout) await pg.screenshot({ path: resolve(root, `screenshots/smoke-magic-390-impact${shots === 'off' ? '-off' : ''}.png`) });
        await pg.evaluate(() => { const g = window.__gfl; g.pauseAtTick = -1; g.simPaused = false; g.freezeFx = false; });
        await pg.waitForFunction(() => !window.__magic.busy && window.__magic.activeBolts === 0, null, { timeout: 6000 }).catch(() => {});
        await pg.waitTicks(30); // 押し戻し・揺れが戻るまで
        return await pg.evaluate(([st, mid, full, impact]) => {
          const m = window.__magic;
          const g = window.__gfl;
          const fx = window.__magicFx;
          const log = window.__magic18b;
          window.__magic18b = null;
          const r3 = (x) => Math.round(x * 1000) / 1000;
          return { layers: ['magicMotes', 'magicRecoil', 'magicImpact'].map((id) => (window.__layers.isOn(id) ? 1 : 0)).join(''), mid, full, impact, stages: log.stages,
            count: m.lastBurst?.count, fired: m.fired - st.f0, bolts: m.hits - st.mh0, hits: g.hits - st.h0, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits,
            stopped: g.stoppedSteps - st.ss0, impactStops: fx.impactStops - st.is0, burstStops: fx.burstStops, sparks: fx.sparksEmitted - st.sp0,
            kicks: fx.kicks - st.k0, recoilPeak: r3(log.maxRecoil), shakeDev: r3(log.maxDev), fireTicks: log.lastFire - log.firstFire, endRecoil: fx.recoil, endKick: window.__shake.kickTrauma,
            q: window.__urlState.query() };
        }, [st, mid, full, impact]);
      } finally {
        await ctx.close();
      }
    };
    const on = await run('', 'on');
    const allOff = await run('&magicMotes=0&magicRecoil=0&magicImpact=0', 'off');
    const offM = await run('&magicMotes=0', null);
    const offR = await run('&magicRecoil=0', null);
    const offI = await run('&magicImpact=0', null);
    const same = (a, b) => a.count === b.count && a.fired === b.fired && a.bolts === b.bolts && a.hits === b.hits && a.hud === `hits: ${a.gh}` && b.hud === `hits: ${b.gh}` && a.gh === b.gh;
    const fmt = (x) => `[${x.layers}] n=${x.count} bolts=${x.bolts} hits=${x.hits} HUD="${x.hud}" motes(mid s${x.mid.stage}=${x.mid.motes}, full s${x.full.stage}=${x.full.motes}) stops=${x.impactStops}(sim ${x.stopped}) sparks=${x.sparks} kicks=${x.kicks} recoil=${x.recoilPeak}m shake=${x.shakeDev} fireTicks=${x.fireTicks}`;
    const stageList = Object.entries(on.stages).map(([s, n]) => `s${s}=${n}`).join(' ');
    if (on.layers !== '111' || allOff.layers !== '000') errors.push(`PBI-18b 魔法で見た目の 3 層が既定 ON にならない/URL で OFF にならない on=${on.layers} off=${allOff.layers}`);
    const st = Object.keys(on.stages).map(Number);
    const motesUp = st.every((s, i) => i === 0 || on.stages[s] > on.stages[st[i - 1]]);
    if (st.length < 3 || !motesUp || !(on.full.motes > on.mid.motes && on.mid.motes > 0) || on.full.charge !== 1) errors.push(`PBI-18b 溜め段階で粒の数が増えない ${stageList} mid ${JSON.stringify(on.mid)} full ${JSON.stringify(on.full)}`);
    if (on.impact.timeout || !(on.impact.sparks > 0) || !(on.impactStops > 0) || on.stopped !== on.impactStops || !(on.sparks > 0)) errors.push(`PBI-18b 着弾で小ヒットストップ・火花が出ない ${JSON.stringify(on.impact)} ${fmt(on)}`);
    if (!(on.kicks === on.fired && on.recoilPeak > 0 && on.shakeDev > 0 && on.endRecoil === 0 && on.endKick === 0)) errors.push(`PBI-18b 発射反動（押し戻し・揺れ）が出ない/戻らない ${fmt(on)} end ${on.endRecoil}/${on.endKick}`);
    if (!same(on, allOff) || !same(offM, allOff) || !same(offR, allOff) || !same(offI, allOff)) errors.push(`PBI-18b 層 OFF で着弾数・hits・HUD が 18a の素と一致しない on ${fmt(on)} | off ${fmt(allOff)} | M ${fmt(offM)} | R ${fmt(offR)} | I ${fmt(offI)}`);
    if (allOff.full.motes !== 0 || allOff.impactStops !== 0 || allOff.stopped !== 0 || allOff.sparks !== 0 || allOff.kicks !== 0 || allOff.recoilPeak !== 0 || allOff.shakeDev !== 0 || (allOff.impact.sparks ?? 0) !== 0)
      errors.push(`PBI-18b 全層 OFF で見た目が残る ${fmt(allOff)}`);
    if (offM.full.motes !== 0 || offM.mid.motes !== 0 || offR.kicks !== 0 || offR.recoilPeak !== 0 || offR.shakeDev !== 0 || offI.impactStops !== 0 || offI.stopped !== 0 || offI.sparks !== 0 || offI.fireTicks !== allOff.fireTicks)
      errors.push(`PBI-18b 層ごとの OFF でその層の見た目・止まりが残る M ${fmt(offM)} | R ${fmt(offR)} | I ${fmt(offI)} | off ${fmt(allOff)}`);
    console.log(`smoke: PBI-18b magic 390px motes by stage ${stageList} | ON ${fmt(on)} impact@tick ${on.impact.tick} sparks ${on.impact.sparks} | all OFF ${fmt(allOff)} | magicMotes=0 ${fmt(offM)} | magicRecoil=0 ${fmt(offR)} | magicImpact=0 ${fmt(offI)} -> screenshots/smoke-magic-390-charge-mid.png, -charge-full.png, -impact.png, -charge-full-off.png, -impact-off.png`);
    // PBI-18d: 見た目スライダー（URL）。止め上限 10→4 で 12 発の着弾ヒットストップ合計 tick が減る。hits/HUD は既定と一致。全層 OFF ならスライダーを変えても 18a の素と一致
    const sl = '&magicImpactMax=4&magicMoteStages=6&magicRecoilDist=0.2&magicRecoilKick=0.5';
    const cap = await run(sl, null);
    const capOff = await run(`${sl}&magicImpactStep=3&magicMotes=0&magicRecoil=0&magicImpact=0`, null);
    const defQ = await (async () => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const pg = await ctx.newPage();
      pg.on('pageerror', (e) => errors.push(`pageerror(magic18d): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=magic`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
        return await pg.evaluate(() => window.__urlState.query());
      } finally { await ctx.close(); }
    })();
    const cq = new URLSearchParams(cap.q);
    if (!(cap.count === on.count && cap.impactStops === 4 && cap.stopped === 4 && on.stopped > cap.stopped) || !same(cap, on)) errors.push(`PBI-18d 止め上限 4 で着弾ヒットストップ合計が減らない/hits・HUD が変わる cap ${fmt(cap)} | on ${fmt(on)}`);
    if (!(cap.full.stage === 6 && cap.full.motes > on.full.motes && cap.recoilPeak > on.recoilPeak)) errors.push(`PBI-18d 段数・反動距離のスライダーが効かない cap ${fmt(cap)} | on ${fmt(on)}`);
    if (cq.get('magicImpactMax') !== '4' || cq.get('magicMoteStages') !== '6' || cq.get('magicRecoilDist') !== '0.2' || cq.get('magicRecoilKick') !== '0.5' || cq.has('magicImpactStep')) errors.push(`PBI-18d スライダーが URL に往復しない q=${cap.q}`);
    if (defQ !== 'weapon=magic') errors.push(`PBI-18d 既定 URL に触っていない値が出る q=${defQ}`);
    if (!same(capOff, allOff) || capOff.impactStops !== 0 || capOff.stopped !== 0 || capOff.sparks !== 0 || capOff.kicks !== 0 || capOff.recoilPeak !== 0 || capOff.full.motes !== 0 || capOff.fireTicks !== allOff.fireTicks)
      errors.push(`PBI-18d スライダーを変えて全層 OFF で 18a の素と一致しない capOff ${fmt(capOff)} | off ${fmt(allOff)}`);
    console.log(`smoke: PBI-18d magic sliders impactMax 10->4 stopTicks ${on.stopped}->${cap.stopped} (n=${cap.count} hits=${cap.hits} HUD="${cap.hud}") | stages 6 full s${cap.full.stage}=${cap.full.motes} recoil ${on.recoilPeak}->${cap.recoilPeak}m | default q="${defQ}" | sliders+all OFF ${fmt(capOff)} = off ${fmt(allOff)}`);
  });
  // PBI-17b2: 鞭の拘束・固定（層 whipHold。鞭では既定 ON）。敵 AI ON・引き寄せ 0m（whipPullDistance=0）で前方 4.4m の敵を長押しで拘束し、
  // 拘束した tick から敵の位置が初めて変わる tick までを数える（固定 tick）。拘束時間 1.5s/0.6s（URL whipHoldTime）で固定 tick が変わり、層 OFF ではすぐ動く。
  // 固定中は AI が攻撃しない・輪が脈打つ、解放で輪がほどける。途中で層 OFF → 1 tick 後に解放。ヒット数・HUD も一致を見る
  T(async () => {
    const run = async (q, { file, midOff = false, slider = false } = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(hold390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(hold390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&hitFeedback=0&cameraAngle=1&whipPullDistance=0${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
        const h0 = await pg.evaluate(() => {
          if (!window.__ai.enabled) window.__ai.toggle();
          window.__combat.cancel();
          const p = window.__player.position;
          window.__player.facing = Math.PI / 2;
          window.__enemies.forEach((e, i) => {
            if (i === 0) e.root.position.set(p.x, e.root.position.y, p.z - 4.4);
            else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
          });
          return { hits: window.__gfl.hits, binds: window.__combat.binds, rel: window.__combat.releases, atk: window.__ai.attacksOf(window.__enemies[0].id) };
        });
        await pg.keyboard.down('Space');
        const bind = await pg.evaluate((h0) => new Promise((res) => {
          let n = 0;
          const f = () => {
            if (window.__combat.binds > h0.binds) { const e = window.__enemies[0].root.position; return res({ tick: window.__gfl.tick, x: e.x, z: e.z }); }
            if (n++ > 300) return res({ timeout: true });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), h0);
        await pg.keyboard.up('Space');
        if (bind.timeout) return { timeout: true };
        const r = await pg.evaluate(([h0, bind, midOff]) => new Promise((res) => {
          const g = window.__gfl;
          const c = window.__combat;
          const t = window.__whipTether;
          const id = window.__enemies[0].id;
          const pos = window.__enemies[0].root.position;
          let px = bind.x;
          let pz = bind.z;
          let minPulse = 1;
          let midState = '';
          let maxLeft = 0;
          let offNow = null;
          let releasing = false;
          let n = 0;
          const f = () => {
            const k = g.tick - bind.tick;
            if (t.active) minPulse = Math.min(minPulse, t.pulse);
            if (t.releasing) releasing = true;
            if (c.holdState) maxLeft = Math.max(maxLeft, c.holdState.left);
            if (k === 20) midState = window.__ai.stateOf(id);
            if (midOff && k === 20 && !offNow) {
              window.__layers.set('whipHold', false);
              (window.__smokeRaf || requestAnimationFrame)(() => {
                offNow = { held: !!c.heldTarget, pinned: c.isPinned(id), released: c.releases - h0.rel, last: c.lastHold };
                (window.__smokeRaf || requestAnimationFrame)(f);
              });
              return;
            }
            const moved = Math.hypot(pos.x - px, pos.z - pz) > 1e-4;
            if (moved || n++ > 400) {
              (window.__smokeRaf || requestAnimationFrame)(() => res({ frozenTicks: moved ? k : -1, midState, minPulse: Math.round(minPulse * 1000) / 1000, maxLeft: Math.round(maxLeft * 100) / 100, releasing: releasing || t.releasing, offNow,
                holds: c.holds, released: c.releases - h0.rel, lastHold: c.lastHold, atkDuring: window.__ai.attacksOf(id) - h0.atk, aiOn: window.__ai.enabled, layer: window.__layers.isOn('whipHold'),
                hold: window.__tuning.get('whipHoldTime'), hits: g.hits - h0.hits, binds: c.binds - h0.binds, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', hudHits: g.hits }));
              return;
            }
            px = pos.x;
            pz = pos.z;
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), [h0, bind, midOff]);
        if (file) {
          // 固定中の見た目: もう一度拘束して 30 tick 後に止めてスクショ
          await pg.evaluate(() => { const p = window.__player.position; window.__enemies[0].root.position.set(p.x, window.__enemies[0].root.position.y, p.z - 4.4); window.__combat.cancel(); });
          await pg.keyboard.down('Space');
          await pg.waitForFunction((b) => window.__combat.binds > b, h0.binds + 1, { timeout: 3000 }).catch(() => {});
          await pg.keyboard.up('Space');
          await pg.waitTicks(30);
          r.shotHeld = await pg.evaluate(() => ({ held: !!window.__combat.heldTarget, active: window.__whipTether.active, rings: window.__whipTether.ringCount, pulse: Math.round(window.__whipTether.pulse * 1000) / 1000 }));
          await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        }
        if (slider) {
          await pg.evaluate(() => { const el = document.querySelector('input[data-tuning="whipHoldTime"]'); el.value = '2.5'; el.dispatchEvent(new Event('input')); });
          r.uq = new URLSearchParams(await pg.evaluate(() => window.__urlState.query())).get('whipHoldTime');
        }
        return r;
      } finally {
        await ctx.close();
      }
    };
    const on = await run('', { file: 'smoke-whip-hold-390.png', slider: true });
    const short = await run('&whipHoldTime=0.6');
    const off = await run('&whipHold=0');
    const mid = await run('', { midOff: true });
    const hudOk = (o) => o.hud === `hits: ${o.hudHits}`;
    const fps = 60;
    const near = (a, b) => Math.abs(a - b) <= 6;
    if (on.timeout || !on.aiOn || !on.layer || !near(on.frozenTicks, on.hold * fps) || on.atkDuring !== 0 || on.midState !== 'idle' || !(on.minPulse < 1) || !on.releasing || on.released !== 1 || on.binds !== 1 || on.hits !== 1 || !hudOk(on) || !on.shotHeld?.held || !on.shotHeld?.active)
      errors.push(`PBI-17b2 敵 AI ON で拘束中に敵が固定されない/拘束時間どおりに解放されない ${JSON.stringify(on)}`);
    if (short.timeout || short.hold !== 0.6 || !near(short.frozenTicks, short.hold * fps) || !(short.frozenTicks < on.frozenTicks) || short.hits !== 1 || !hudOk(short))
      errors.push(`PBI-17b2 拘束時間（URL whipHoldTime=0.6）で固定時間が変わらない ${JSON.stringify(short)}`);
    if (on.uq !== '2.5') errors.push(`PBI-17b2 拘束時間のスライダーが URL に載らない ${on.uq}`);
    if (off.timeout || off.layer || off.holds !== 0 || off.released !== 0 || !(off.frozenTicks >= 0 && off.frozenTicks < 10) || off.minPulse !== 1 || off.releasing || off.hits !== 1 || off.binds !== 1 || !hudOk(off))
      errors.push(`PBI-17b2 層 OFF で S029/17b3 の挙動（引き寄せのみ・すぐ動く）に戻らない ${JSON.stringify(off)}`);
    if (mid.timeout || !mid.offNow || mid.offNow.held || mid.offNow.pinned || mid.offNow.released !== 1 || !(mid.frozenTicks >= 0 && mid.frozenTicks < 30)) errors.push(`PBI-17b2 拘束中に層 OFF にしても解放されない ${JSON.stringify(mid)}`);
    const fmt = (x) => `frozen ${x.frozenTicks}t (hold ${x.hold}s) ai ${x.aiOn} mid ${x.midState} atk ${x.atkDuring} pulse ${x.minPulse} release ${x.releasing} binds ${x.binds} hits ${x.hits} HUD "${x.hud}"`;
    console.log(`smoke: PBI-17b2 whip hold 390px on ${fmt(on)} held-shot ${JSON.stringify(on.shotHeld)} slider->url ${on.uq} | short ${fmt(short)} | layer OFF ${fmt(off)} | midway OFF+1t ${JSON.stringify(mid.offNow)} frozen ${mid.frozenTicks}t -> screenshots/smoke-whip-hold-390.png`);
  });
  // PBI-17b4: 鞭の絡む線と拘束の仕上げ。390px・固定クロック・敵 AI OFF で前方 4.4m の敵を長押しで拘束し、拘束した tick + 60（1.0s）で止めて同じ tick でスクショと数値:
  // 線（拘束が終わるまで張ったまま）・輪・線の太さ(m/px)・鞭本体（直線メッシュ・節）が隠れているか・拘束の印（層 whipHold の部品）。
  // whipVisual OFF でも印で拘束が見分けられる、whipHoldMark=0 で印だけ消える、whipHold OFF は S030（線は引き寄せの間だけ・本体は出たまま）。ヒット数・HUD は全部同じ
  T(async () => {
    const shot = async (q, file, slider = false) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(tetherHold390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(tetherHold390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&cameraAngle=1${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
        const h0 = await pg.evaluate(() => {
          if (window.__ai?.enabled) window.__ai.toggle();
          window.__combat.cancel();
          const p = window.__player.position;
          window.__player.facing = Math.PI / 2;
          window.__enemies.forEach((e, i) => {
            if (i === 0) e.root.position.set(p.x, e.root.position.y, p.z - 4.4);
            else e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
          });
          return { hits: window.__gfl.hits, binds: window.__combat.binds };
        });
        await pg.keyboard.down('Space');
        const bind = await pg.evaluate((h0) => new Promise((res) => {
          const g = window.__gfl;
          let n = 0;
          const f = () => {
            if (window.__combat.binds > h0.binds) { g.pauseAtTick = g.tick + 60; return res({ tick: g.tick }); }
            if (n++ > 600) return res({ timeout: true });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), h0);
        await pg.keyboard.up('Space');
        if (bind.timeout) return { timeout: true };
        const r = await pg.evaluate(([h0, bind]) => new Promise((res) => {
          const g = window.__gfl;
          const c = window.__combat;
          let n = 0;
          const f = () => {
            if (g.simPaused) {
              (window.__smokeRaf || requestAnimationFrame)(() => (window.__smokeRaf || requestAnimationFrame)(() => {
                const t = window.__whipTether;
                const mk = window.__whipHoldMark;
                const cam = window.__camera;
                const r2 = (x) => Math.round(x * 1000) / 1000;
                const ln = t.debugLine();
                let px = 0;
                if (ln) {
                  const a = cam.position.clone().set(...ln.mid);
                  const right = cam.position.clone().setFromMatrixColumn(cam.matrixWorld, 0).normalize().multiplyScalar(ln.thickness);
                  const b = a.clone().add(right);
                  a.project(cam);
                  b.project(cam);
                  px = Math.round(Math.hypot((b.x - a.x) / 2 * innerWidth, (b.y - a.y) / 2 * innerHeight) * 10) / 10;
                }
                res({ dk: g.tick - bind.tick, vis: window.__layers.isOn('whipVisual'), hold: window.__layers.isOn('whipHold'), held: !!c.heldTarget, pulling: !!c.bindTarget,
                  active: t.active, rings: t.ringCount, thick: ln ? r2(ln.thickness) : 0, px, swordVis: window.__player.sword.visible, bodyHidden: window.__whipFx.bodyHidden,
                  mark: mk.active, markPulse: r2(mk.pulse), hits: g.hits - h0.hits, hudHits: g.hits, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '' });
              }));
              return;
            }
            if (n++ > 600) return res({ timeout: true });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), [h0, bind]);
        if (file) await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        if (slider) {
          await pg.evaluate(() => { const el = document.querySelector('input[data-tuning="whipTetherThickness"]'); el.value = '0.2'; el.dispatchEvent(new Event('input')); });
          r.uq = new URLSearchParams(await pg.evaluate(() => window.__urlState.query())).get('whipTetherThickness');
        }
        return r;
      } finally {
        await ctx.close();
      }
    };
    const on = await shot('', 'smoke-whip-tether-hold-390.png', true);
    const visOff = await shot('&whipVisual=0', 'smoke-whip-tether-hold-390-visoff.png');
    const markOff = await shot('&whipHoldMark=0');
    const holdOff = await shot('&whipHold=0');
    const hudOk = (o) => o.hud === `hits: ${o.hudHits}`;
    const same = (o) => !o.timeout && o.dk === on.dk && o.hits === on.hits && hudOk(o);
    if (on.timeout || on.dk !== 60 || !on.vis || !on.hold || !on.held || !on.active || on.rings < 1 || !(on.px >= 3) || on.swordVis || !on.bodyHidden || !on.mark || on.hits !== 1 || !hudOk(on))
      errors.push(`PBI-17b4 拘束中（1.0s）に線・輪が張ったまま/本体が隠れる/印が出る、にならない ${JSON.stringify(on)}`);
    if (on.uq !== '0.2') errors.push(`PBI-17b4 線の太さのスライダーが URL に載らない ${on.uq}`);
    if (!same(visOff) || visOff.vis || visOff.active || visOff.rings !== 0 || !visOff.swordVis || visOff.bodyHidden || !visOff.held || !visOff.mark)
      errors.push(`PBI-17b4 whipVisual OFF・whipHold ON で拘束が見分けられない/本体が隠れる ${JSON.stringify(visOff)}`);
    if (!same(markOff) || markOff.mark || !markOff.active || !markOff.held) errors.push(`PBI-17b4 whipHoldMark=0 で印だけ消えない ${JSON.stringify(markOff)}`);
    if (!same(holdOff) || holdOff.hold || holdOff.held || holdOff.active || holdOff.rings !== 0 || holdOff.mark || !holdOff.swordVis || holdOff.bodyHidden)
      errors.push(`PBI-17b4 whipHold OFF で S030（拘束なし・1.0s で線なし・本体あり）に戻らない ${JSON.stringify(holdOff)}`);
    const fmt = (x) => `held ${x.held} line ${x.active} rings ${x.rings} thick ${x.thick}m ${x.px}px swordVis ${x.swordVis} bodyHidden ${x.bodyHidden} mark ${x.mark} hits ${x.hits} HUD "${x.hud}"`;
    console.log(`smoke: PBI-17b4 whip tether+hold 390px @bind+${on.dk}t ON ${fmt(on)} markPulse ${on.markPulse} slider->url ${on.uq} | whipVisual=0 ${fmt(visOff)} | whipHoldMark=0 ${fmt(markOff)} | whipHold=0 ${fmt(holdOff)} -> screenshots/smoke-whip-tether-hold-390.png, -visoff.png`);
  });
  // PBI-17b1: 鞭の拘束・引き寄せ（層 holdMoves。鞭では既定 ON）。長押し = 向きへ打ち出す線で一番近い 1 体だけを引き寄せる、短押し = 払い（引き寄せない）。
  // 向きの線上に近・遠の 2 体と、払いの扇に入る横の 1 体を置き、プレイヤーからの距離を前後で出す。引き寄せ距離はスライダー whipPullDistance。holdMoves=0 は S028 の払いだけ
  T(async () => {
    const { wp } = await weaponPage(true);
    try {
      const setup = () => wp.evaluate(() => {
        if (window.__ai.enabled) window.__ai.toggle();
        window.__combat.cancel();
        const p = window.__player.position;
        window.__player.facing = 0;
        const P = [[4.4, 0], [4.9, 0], [3.0, 60]]; // [距離 m, 向きからの角度 度]: 線上の近・遠、払いの扇の中の横
        window.__enemies.forEach((e, i) => {
          const q = P[i];
          if (!q) e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
          else { const a = (q[1] * Math.PI) / 180; e.root.position.set(p.x + Math.cos(a) * q[0], e.root.position.y, p.z - Math.sin(a) * q[0]); }
        });
        window.__whipBindIds = [0, 1, 2].map((i) => window.__enemies[i].id);
        return { h0: window.__gfl.hits, b0: window.__combat.binds, s0: window.__gfl.swings };
      });
      const dists = () => wp.evaluate(() => {
        const p = window.__player.position;
        return window.__whipBindIds.map((id) => { const e = window.__enemies.find((x) => x.id === id).root.position; return Math.round(Math.hypot(e.x - p.x, e.z - p.z) * 100) / 100; });
      });
      const run = async (hold) => {
        const st = await setup();
        const before = await dists();
        if (hold) { await wp.keyboard.down('Space'); await holdFor(wp, 400); await wp.keyboard.up('Space'); } else await wp.keyboard.press('Space'); // PBI-60: 長押しは tick で数える
        await wp.waitForTimeout(1000);
        const after = await dists();
        const end = await wp.evaluate(() => ({ hits: window.__gfl.hits, binds: window.__combat.binds, swings: window.__gfl.swings, shape: window.__gfl.hitShape, bind: window.__combat.lastBind, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', holdMoves: window.__layers.isOn('holdMoves'), pull: window.__tuning.get('whipPullDistance') }));
        const r2 = (x) => Math.round(x * 100) / 100;
        return { before, after, hits: end.hits - st.h0, binds: end.binds - st.b0, swings: end.swings - st.s0, shape: end.shape, pulled: end.bind && end.binds > st.b0 ? r2(end.bind.pulled) : -1, hudOk: end.hud === `hits: ${end.hits}`, holdMoves: end.holdMoves, pull: end.pull };
      };
      const fmt = (x) => `${x.shape} binds ${x.binds} hits ${x.hits} pulled ${x.pulled}m dist ${x.before.join('/')} -> ${x.after.join('/')}m`;
      await wp.goto(`${pathToFileURL(html).href}?weapon=whip&hitFeedback=0&softAim=0`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
      const hold = await run(true);
      await wp.screenshot({ path: resolve(root, 'screenshots/smoke-whip-bind.png') });
      const tap = await run(false);
      await wp.evaluate(() => { const el = document.querySelector('input[data-tuning="whipPullDistance"]'); el.value = '1.5'; el.dispatchEvent(new Event('input')); });
      const slider = await run(true);
      const uq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
      await wp.goto(`${pathToFileURL(html).href}?weapon=whip&hitFeedback=0&softAim=0&holdMoves=0`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
      const off = await run(true);
      const near = (a, b) => Math.abs(a - b) <= 0.05;
      if (!hold.holdMoves || hold.binds !== 1 || hold.hits !== 1 || hold.shape !== 'line' || !near(hold.pulled, hold.pull) || !near(hold.before[0] - hold.after[0], hold.pull) || !near(hold.after[1], hold.before[1]) || !near(hold.after[2], hold.before[2]) || !hold.hudOk)
        errors.push(`PBI-17b1 鞭の長押しで一番近い 1 体だけが引き寄せられない ${JSON.stringify(hold)}`);
      if (tap.binds !== 0 || tap.shape !== 'whip' || tap.swings !== 1 || !(tap.hits >= 1) || tap.after.some((d, i) => d < tap.before[i] - 0.01) || !tap.hudOk) errors.push(`PBI-17b1 鞭の短押しで払いにならない/引き寄せが起きる ${JSON.stringify(tap)}`);
      if (slider.pull !== 1.5 || slider.binds !== 1 || !near(slider.pulled, 1.5) || !near(slider.before[0] - slider.after[0], 1.5)) errors.push(`PBI-17b1 スライダーで引き寄せ距離が変わらない ${JSON.stringify(slider)}`);
      if (uq.get('whipPullDistance') !== '1.5') errors.push(`PBI-17b1 引き寄せ距離が URL に載らない ${uq}`);
      if (off.holdMoves || off.binds !== 0 || off.shape !== 'whip' || off.swings !== 1 || off.after.some((d, i) => d < off.before[i] - 0.01)) errors.push(`PBI-17b1 holdMoves=0 で S028 の払いに戻らない ${JSON.stringify(off)}`);
      console.log(`smoke: PBI-17b1 whip bind hold ${fmt(hold)} | tap ${fmt(tap)} | slider pull=${slider.pull} ${fmt(slider)} | holdMoves=0 ${fmt(off)} -> screenshots/smoke-whip-bind.png`);
    } finally {
      await wp.close();
    }
  });
  T(async () => {
    const q = await qRes;
    if (!q) return;
    const { w0, w1, w2, w4, w5, w6, h0, h1, trSword, tr } = q;
    console.log(`smoke: weapon pc ${w0.id}(len ${w0.len}) -> ${w1.id}(len ${w1.len}, hs ${w1.hs}) hits+${h1 - h0} -> ${w2.id}; keep kb ${w5.kb}/${w6.kb}; trail ${trSword} -> ${tr.outer}; url ${w4.q}`);
  });
  // PBI-33b: 「既定に戻す」は今の武器の既定値（layerDefaults）へ戻し touched を消す（剣は上の調整値テストで従来どおり）
  T(async () => {
    const rp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    rp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(reset): ${m.text()}`); });
    rp.on('pageerror', (e) => errors.push(`pageerror(reset): ${e.message}`));
    const ids = ['hitStopFirst', 'hitStopMax', 'knockbackSpeed', 'knockbackForward', 'shakeTrauma'];
    const V = () => rp.evaluate((xs) => ({ id: window.__gfl.weapon, v: xs.map((x) => window.__tuning.get(x)).join() }), ids);
    const fresh = async (w) => { await rp.goto(`${pathToFileURL(html).href}?weapon=${w}`); await rp.waitForFunction((x) => window.__gfl?.weapon === x, w, { timeout: 3000 }).catch(() => {}); return V(); };
    const hamDef = await fresh('hammer');
    const spDef = await fresh('spear');
    await rp.click('button[data-option="tuningToggle"]');
    const bump = async (id) => { const sl = rp.locator(`input[data-tuning="${id}"]`); await sl.fill(await sl.getAttribute('max')); };
    await bump('hitStopFirst');
    await bump('knockbackForward');
    const spMoved = await V();
    if (spMoved.v === spDef.v) errors.push(`槍でスライダーを動かしても値が変わらない ${spMoved.v}`);
    await rp.click('button[data-option="tuningReset"]');
    const spReset = await V();
    if (spReset.id !== 'spear' || spReset.v !== spDef.v) errors.push(`槍で「既定に戻す」が槍の既定に戻らない ${spReset.v} (期待 ${spDef.v})`);
    await rp.keyboard.press('KeyQ'); // 槍 → ハンマー: touched が消えていればハンマーの layerDefaults が全部効く
    await rp.waitForFunction(() => window.__gfl.weapon === 'hammer', null, { timeout: 1000 }).catch(() => {});
    const hamSw = await V();
    if (hamSw.id !== 'hammer' || hamSw.v !== hamDef.v) errors.push(`リセット後の切替でハンマーの既定にならない（touched が残る？） ${hamSw.v} (期待 ${hamDef.v})`);
    await bump('knockbackSpeed');
    await bump('shakeTrauma');
    await rp.click('button[data-option="tuningReset"]');
    const hamReset = await V();
    if (hamReset.v !== hamDef.v) errors.push(`ハンマーで「既定に戻す」がハンマーの既定に戻らない ${hamReset.v} (期待 ${hamDef.v})`);
    console.log(`smoke: reset spear ${spMoved.v} -> ${spReset.v}; hammer switch ${hamSw.v}, reset ${hamReset.v}`);
    await rp.close();
  });
  // PBI-32: コンボ猶予はゲーム時間（ヒットストップ中は減らさない）。実時間に切り替えると同じ条件で途切れる（OFF で S007 の挙動）。
  // PC 960x540 で層列を展開しても下端がはみ出さない（列だけスクロール、調整値ボタンは画面内）
  T(async () => {
    const hp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り（旧: 実時間の rAF でコンボの最大を拾っていた）
    hp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(hitstop-combo): ${m.text()}`); });
    hp.on('pageerror', (e) => errors.push(`pageerror(hitstop-combo): ${e.message}`));
    await hp.goto(pathToFileURL(html).href);
    await hp.waitForTimeout(1000);
    const lay = await hp.evaluate(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; };
      const list = document.querySelector('[data-panel="layers"]');
      return { list: r(list), scroll: list.scrollHeight > list.clientHeight, fade: list.dataset.fade, toggle: r(document.querySelector('button[data-option="tuningToggle"]')), vh: window.innerHeight };
    });
    if (lay.list.bottom > lay.vh || lay.toggle.bottom > lay.vh) errors.push(`960x540 で層列・調整値ボタンが下端からはみ出す ${JSON.stringify(lay)}`);
    // PBI-33: はみ出す時は下端にフェード（スクロールの目印）。下端まで送るとフェードが上端に移る
    if (lay.scroll && lay.fade !== 'bottom') errors.push(`960x540 で層列がはみ出すのにスクロールの目印がない fade=${lay.fade}`);
    // PBI-52 (3) / PBI-54: 960x540 で武器系・防御系グループ（既定は閉じる）のどちらを開いても、開いたグループの層と右の層列の層が列のスクロールなしで全部見える
    const grp0 = await hp.evaluate(() => ({ parryShown: document.querySelector('button[data-layer="parry"]').style.display !== 'none', comboShown: document.querySelector('button[data-layer="comboChain"]').style.display !== 'none' }));
    // PBI-56: 層リストは tuning の LAYER_PANEL.layerGroups（window.__layerGroups）から取る（武器系は hitStreak・spearCharge・greatswordCharge を含め 10 件。PBI-46/47。PBI-18a: 960x540 の列に収めるため鞭・魔法の固有層 whipVisual・whipHold・magicCharge は武器固有グループへ）
    const groupDefs = await hp.evaluate(() => (window.__layerGroups ?? []).map((g) => [g.option, g.panel, [...g.layers]]));
    const wg = groupDefs.find(([o]) => o === 'weaponGroup');
    const xg = groupDefs.find(([o]) => o === 'weaponExtraGroup');
    if (!wg || wg[2].length !== 10 || !wg[2].includes('hitStreak') || !wg[2].includes('spearCharge') || !wg[2].includes('greatswordCharge')) errors.push(`PBI-56 武器系グループの層リストが tuning から 10 件（hitStreak・spearCharge・greatswordCharge 含む）取れない ${JSON.stringify(groupDefs)}`);
    if (!xg || xg[2].join() !== 'whipVisual,whipHold,magicCharge,magicMotes,magicRecoil,magicImpact,bowDraw,bowStage,bowRecoil,bowImpact') errors.push(`PBI-18a/18b/26a/26b 武器固有グループ（whipVisual・whipHold・magicCharge・magicMotes・magicRecoil・magicImpact・bowDraw・bowStage・bowRecoil・bowImpact）が tuning から取れない ${JSON.stringify(groupDefs)}`);
    const lg = groupDefs.find(([o]) => o === 'laserGroup');
    if (!lg || lg[2].join() !== 'blast,blastWave,blastTelegraph,blastVisual,laserSweep,laserImpact,laserPulse,laserScorch') errors.push(`PBI-27c/66 レーザー・爆発のグループ（blast・blastWave・blastTelegraph・blastVisual・laserSweep・laserImpact・laserPulse・laserScorch）が tuning から取れない ${JSON.stringify(groupDefs)}`);
    for (const [opt, panel, ids] of groupDefs) {
      await hp.click(`button[data-option="${opt}"]`);
      const cols = await hp.evaluate(() => [...document.querySelectorAll('button[data-layer]')].map((b) => {
        const r = b.getBoundingClientRect(); const pr = b.parentElement.getBoundingClientRect();
        return { id: b.dataset.layer, col: b.parentElement.dataset.panel, shown: b.style.display !== 'none', ok: r.height > 0 && r.top >= pr.top - 1 && r.bottom <= pr.bottom + 1 && r.bottom <= innerHeight && r.left >= 0 };
      }));
      const want = cols.filter((v) => ids.includes(v.id) || v.col === 'layers');
      const bad = want.filter((v) => !v.ok || (ids.includes(v.id) && v.col !== panel)).map((v) => v.id);
      if (bad.length || grp0.parryShown || grp0.comboShown) errors.push(`PBI-54 960x540 で ${opt} を開いても層が全部映らない/閉じていても出ている ${JSON.stringify({ grp0, bad })}`);
      console.log(`smoke: PBI-54 960x540 ${opt} opened: group visible ${want.filter((v) => ids.includes(v.id) && v.ok).length}/${ids.length}, right column visible ${want.filter((v) => v.col === 'layers' && v.ok).length}/${want.filter((v) => v.col === 'layers').length} (hidden: ${bad.join(',') || 'none'})`);
      if (opt === 'defenseGroup') await hp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-pc-540.png') });
      else if (opt === 'weaponExtraGroup') await hp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-weapon-extra-pc-540.png') });
      else if (opt === 'laserGroup') await hp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-laser-pc-540.png') });
      else if (opt === 'jumpGroup') await hp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-jump-pc-540.png') });
      else if (opt === 'jumpSlamGroup') await hp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-jump-slam-pc-540.png') });
      else if (opt === 'propGroup') await hp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-prop-pc-540.png') });
      else await hp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-weapon-pc-540.png') });
      await hp.click(`button[data-option="${opt}"]`); // 閉じて元の配置に戻す（以降の計測は従来どおり）
    }
    if (lay.scroll) {
      const endFade = await hp.evaluate(async () => {
        const l = document.querySelector('[data-panel="layers"]'); l.scrollTop = l.scrollHeight;
        await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        return l.dataset.fade;
      });
      if (endFade !== 'top') errors.push(`層列を下端まで送ってもフェードが top にならない fade=${endFade}`);
      await hp.evaluate(() => { document.querySelector('[data-panel="layers"]').scrollTop = 0; });
    }
    // 長いヒットストップ（12 step ≈ 0.2s）と短い猶予（0.2s）で多段ヒット
    await hp.evaluate(() => {
      const set = (id, v) => { const i = document.querySelector(`input[data-tuning="${id}"]`); i.value = String(v); i.dispatchEvent(new Event('input')); };
      set('hitStopFirst', 12); set('hitStopMax', 20); set('comboGrace', 0.2);
      window.__layers.set('hitFeedback', true); window.__layers.set('uiCombo', true);
      window.__peak = 0; window.__smokeEach(() => { window.__peak = Math.max(window.__peak, window.__gfl.combo); });
    });
    const swingPeak = async () => {
      await hp.evaluate(() => { window.__peak = 0; });
      const h0 = await hp.evaluate(() => window.__gfl.hits);
      await hp.keyboard.press('Space');
      await hp.waitForTimeout(1200);
      return hp.evaluate((h) => ({ peak: window.__peak, hits: window.__gfl.hits - h, stopped: window.__gfl.stoppedSteps }), h0);
    };
    const g = await swingPeak();
    if (!(g.hits >= 2 && g.stopped > 0)) errors.push(`多段ヒット・ヒットストップが起きない ${JSON.stringify(g)}`);
    else if (g.peak !== g.hits) errors.push(`ヒットストップ中にコンボが途切れた（ゲーム時間） ${JSON.stringify(g)}`);
    await hp.click('button[data-option="comboClock"]');
    const rl = await swingPeak();
    if (!(rl.peak < rl.hits)) errors.push(`コンボ猶予を実時間に切り替えても挙動が変わらない ${JSON.stringify(rl)}`);
    console.log(`smoke: combo under hitstop game=${JSON.stringify(g)} real=${JSON.stringify(rl)}; pc540 layers=${JSON.stringify(lay)}`);
    await hp.close();
  });
  // PBI-64: 960x540 で全グループを開いても、どの武器でも左の武器ボタンに列が重ならない。全部の層ボタンはスクロールすれば画面内に来て押せる
  T(async () => {
    const gp = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(panel overlap): ${m.text()}`); });
    gp.on('pageerror', (e) => errors.push(`pageerror(panel overlap): ${e.message}`));
    const out = [];
    let reach = '';
    for (const weapon of ['laser', 'sword', 'greatsword', 'twin', 'hammer', 'spear', 'whip', 'magic', 'bow']) {
      await gp.goto(`${pathToFileURL(html).href}?weapon=${weapon}&fixedClock=1&smokeHold=1`);
      await gp.evaluate(() => new Promise((res) => window.__smokeRaf(res))); // __gfl.weapon はフレームで更新される
      const groups = await gp.evaluate(() => window.__layerGroups.map((g) => g.option));
      for (const opt of groups) await gp.click(`button[data-option="${opt}"]`);
      // 重なり率 = 武器ボタンの矩形のうち、見えている列のボタン（列のスクロールで切れた分は除く）に覆われた割合。1px 格子の中心で数える
      const r = await gp.evaluate(() => {
        const btn = document.querySelector('button[data-option="weaponSwitch"]');
        const w = btn.getBoundingClientRect();
        const rects = [...document.querySelectorAll('[data-panel] button')].map((b) => {
          const a = b.getBoundingClientRect(); const c = b.parentElement.getBoundingClientRect();
          return { l: Math.max(a.left, c.left), r: Math.min(a.right, c.right), t: Math.max(a.top, c.top), b: Math.min(a.bottom, c.bottom) };
        });
        let n = 0; let hit = 0;
        for (let x = w.left + 0.5; x < w.right; x++) for (let y = w.top + 0.5; y < w.bottom; y++) { n++; if (rects.some((q) => x > q.l && x < q.r && y > q.t && y < q.b)) hit++; }
        return { weapon: window.__gfl.weapon, open: [...document.querySelectorAll('[data-panel] button[aria-expanded="true"]')].length, pct: Number(((hit / n) * 100).toFixed(1)) };
      });
      if (r.weapon !== weapon || r.open !== groups.length || r.pct !== 0) errors.push(`PBI-64 960x540 全グループ全開で武器ボタンが隠れる ${JSON.stringify({ want: weapon, groups: groups.length, ...r })}`);
      out.push(`${weapon} ${r.pct}%`);
      if (weapon !== 'laser') continue;
      // 届くか（列の並びは武器によらないのでレーザーだけ）: 列をホイールで送り、ボタンの中心が画面内で最前面に来る → 実クリックで層が切り替わる（元の値に戻す）
      const ids = await gp.evaluate(() => [...document.querySelectorAll('button[data-layer]')].map((b) => b.dataset.layer));
      const missed = [];
      for (const id of ids) {
        const at = (dir) => gp.evaluate(({ id, dir }) => {
          const b = document.querySelector(`button[data-layer="${id}"]`); const a = b.getBoundingClientRect(); const c = b.parentElement.getBoundingClientRect();
          const x = (a.left + a.right) / 2; const y = (a.top + a.bottom) / 2;
          if (!dir) return { x, y, ok: a.left >= 0 && a.right <= innerWidth && a.top >= c.top - 1 && a.bottom <= c.bottom + 1 && a.bottom <= innerHeight && document.elementFromPoint(x, y) === b };
          const t = [...b.parentElement.children].find((e) => { const q = e.getBoundingClientRect(); return q.top >= c.top - 1 && q.bottom <= c.bottom + 1; }).getBoundingClientRect();
          return { x: (t.left + t.right) / 2, y: (t.top + t.bottom) / 2, dy: a.top < c.top ? a.top - c.top : a.bottom - c.bottom };
        }, { id, dir });
        let p = await at(false);
        if (!p.ok) {
          const s = await at(true);
          await gp.mouse.move(s.x, s.y);
          await gp.mouse.wheel(0, s.dy);
          // ホイールのスクロールは描画側で進む（ゲームの tick とは無関係）ので、届くまで待つ
          p = await gp.waitForFunction((id) => { const b = document.querySelector(`button[data-layer="${id}"]`); const a = b.getBoundingClientRect(); const c = b.parentElement.getBoundingClientRect(); return a.top >= c.top - 1 && a.bottom <= c.bottom + 1; }, id, { timeout: 3000 }).then(() => at(false), () => at(false));
        }
        const on0 = await gp.evaluate((id) => window.__layers.isOn(id), id);
        await gp.mouse.click(p.x, p.y);
        const on1 = await gp.evaluate((id) => window.__layers.isOn(id), id);
        if (p.ok && on1 !== on0) await gp.evaluate(({ id, on0 }) => window.__layers.set(id, on0), { id, on0 });
        if (!p.ok || on1 === on0) missed.push(id);
      }
      if (missed.length) errors.push(`PBI-64 960x540 全グループ全開で届かない層ボタンがある ${missed.join(',')}`);
      reach = `${ids.length - missed.length}/${ids.length}`;
      // PBI-28b: 列ごとに、続きがある側の端だけフェードする（上端・中ほど・下端へ送って見る。はみ出さない列は none・mask なし）
      const fades = await gp.evaluate(async () => {
        const cols = [...document.querySelectorAll('[data-panel]')].filter((c) => c.dataset.fade); const out = Object.fromEntries(cols.map((c) => [c.dataset.panel, [c.scrollHeight - c.clientHeight]]));
        for (const k of [0.5, 1, 0]) {
          for (const c of cols) c.scrollTop = k * (c.scrollHeight - c.clientHeight);
          await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
          for (const c of cols) out[c.dataset.panel].push(c.dataset.fade + (c.style.maskImage ? '' : '-'));
        }
        return out;
      });
      // PBI-08a1: はみ出しが数 px（≤ 8）の列は、中ほどへ送ると片側の残りが端の遊び（scrollEndSlackPx）以下になり得るので、中ほどは top/bottom/both のどれでもよい
      const fadeBad = Object.entries(fades).filter(([, [more, ...f]]) => (more > 8 ? f.join() !== 'both,top,bottom' : more > 4 ? !['both', 'top', 'bottom'].includes(f[0]) || f.slice(1).join() !== 'top,bottom' : f.join() !== 'none-,none-,none-'));
      if (fadeBad.length || Object.keys(fades).length !== groups.length + 1 || !Object.values(fades).some(([more]) => more > 4)) errors.push(`PBI-28b 960x540 全開で列の端のフェードが続きと合わない ${JSON.stringify(fades)}`);
      console.log(`smoke: PBI-28b 960x540 laser 全開の列のフェード（はみ出し px, 中ほど, 下端, 上端） ${JSON.stringify(fades)}`);
      await gp.screenshot({ path: resolve(root, 'screenshots/smoke-panel-overlap-pc-540.png') });
    }
    console.log(`smoke: PBI-64 960x540 全グループ全開の武器ボタンの重なり率 ${out.join(' / ')}、スクロールして押せた層ボタン ${reach} -> screenshots/smoke-panel-overlap-pc-540.png`);
    await gp.close();
  });
  // PBI-66: 爆発の 4 層が「レーザー・爆発」の 1 列にまとまり、960x540・844x390・390px でその列を開いても武器ボタン・別の列のボタンと重ならない。4 層とも列を送れば画面内に入り最前面に来る
  T(async () => {
    const rows = [];
    for (const [width, height] of [[960, 540], [844, 390], [390, 844]]) {
      const bp = await browser.newPage({ viewport: { width, height } });
      bp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(blast group): ${m.text()}`); });
      bp.on('pageerror', (e) => errors.push(`pageerror(blast group): ${e.message}`));
      await bp.goto(`${pathToFileURL(html).href}?weapon=laser&fixedClock=1&smokeHold=1`);
      await bp.evaluate(() => new Promise((res) => window.__smokeRaf(res)));
      if (!(await bp.locator('button[data-option="laserGroup"]').isVisible())) await bp.click('button[data-option="layersToggle"]');
      const closed = await bp.evaluate(() => document.querySelector('button[data-option="laserGroup"]').textContent);
      await bp.click('button[data-option="laserGroup"]');
      const r = await bp.evaluate(() => {
        const ids = ['blast', 'blastWave', 'blastTelegraph', 'blastVisual'];
        const els = ids.map((id) => document.querySelector(`button[data-layer="${id}"]`));
        const clip = (b) => { const a = b.getBoundingClientRect(); const c = (b.closest('[data-panel]') ?? b).getBoundingClientRect(); return { l: Math.max(a.left, c.left), r: Math.min(a.right, c.right), t: Math.max(a.top, c.top), b: Math.min(a.bottom, c.bottom) }; };
        const area = (q) => Math.max(0, q.r - q.l) * Math.max(0, q.b - q.t);
        let worst = 0; let hits = 0;
        for (const b of els) {
          b.scrollIntoView({ block: 'nearest' });
          const q = clip(b); const full = b.getBoundingClientRect();
          if (full.left >= 0 && full.right <= innerWidth && full.top >= 0 && full.bottom <= innerHeight && document.elementFromPoint((full.left + full.right) / 2, (full.top + full.bottom) / 2) === b) hits++;
          for (const o of document.querySelectorAll('button')) {
            if (o === b || getComputedStyle(o).display === 'none') continue;
            const p = clip(o);
            worst = Math.max(worst, area({ l: Math.max(p.l, q.l), r: Math.min(p.r, q.r), t: Math.max(p.t, q.t), b: Math.min(p.b, q.b) }) / area(q));
          }
        }
        els[0].scrollIntoView({ block: 'center' });
        return { cols: [...new Set(els.map((b) => b.parentElement.dataset.panel))], adjacent: els.every((b, i) => i === 0 || els[i - 1].nextElementSibling === b), hits, overlap: Number((worst * 100).toFixed(1)) };
      });
      if (closed !== 'レーザー・爆発 ▼' || r.cols.length !== 1 || !r.adjacent || r.hits !== 4 || r.overlap !== 0) errors.push(`PBI-66 ${width}x${height} で爆発の 4 層が 1 列に並ばない/重なる/押せない ${JSON.stringify({ closed, ...r })}`);
      rows.push(`${width}x${height} 列=${r.cols.join()} 連続=${r.adjacent} 押せる ${r.hits}/4 重なり ${r.overlap}%`);
      await bp.screenshot({ path: resolve(root, `screenshots/smoke-layers-blast-${width}.png`) });
      await bp.close();
    }
    console.log(`smoke: PBI-66 レーザー・爆発のグループ ${rows.join(' | ')}`);
  });
  // PBI-10b1: 層 jumpHang。頂点の重力倍率 5 点で最高点・着地 tick が計算（帯 ±r·v0 の中だけ重力 k 倍: 最高点 H + h_b(1/k−1)、滞空 T + 2(v_b/g)(1/k−1)）と合う。倍率 1 と層 OFF は 1.20m/36t
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(jumpHang): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(jumpHang): ${e.message}`));
    const H = 1.2, A = 0.6, r = 0.25; const g = (8 * H) / (A * A); const vb = ((4 * H) / A) * r;
    const out = [];
    for (const [name, q, k] of [['OFF', 'jumpHang=0', 1], ...[1, 0.75, 0.5, 0.3, 0.1].map((k) => [`×${k}`, `jumpHang=1&jumpHangScale=${k}`, k])]) {
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&jump=1&${q}`);
      const res = await p.evaluate(() => new Promise((done) => {
        const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyF' }));
        const j = window.__jump; const pl = window.__player; let n = 0; let peak = 0;
        key('keydown', 'KeyF');
        const f = () => { n++; peak = Math.max(peak, pl.position.y); if (j.airborne && n < 400) { window.__smokeRaf(f); return; } key('keyup'); done({ peak, ticks: n }); };
        window.__smokeRaf(f);
      }));
      const peak = H + ((vb * vb) / (2 * g)) * (1 / k - 1); const ticks = Math.ceil((A + ((2 * vb) / g) * (1 / k - 1)) * 60 - 1e-6);
      if (Math.abs(res.peak - peak) > 0.005 || res.ticks !== ticks) errors.push(`PBI-10b1 ${name} の最高点/着地 tick が計算と違う ${JSON.stringify({ res, peak, ticks })}`);
      out.push(`${name} ${res.peak.toFixed(3)}m/${res.ticks}t`);
    }
    console.log(`smoke: PBI-10b1 頂点の滞空 最高点/着地 tick ${out.join(' ')}`);
    await p.close();
  });
  // PBI-10b2: 層 jumpFall。落下の重力倍率 5 点で最高点 1.20m・着地 tick が計算（頂点まで T/2、落下 √(2H/(g·k))）と合う。層 OFF は 36t。
  // jumpHang と同時 ON: 帯（0.5 倍）を抜けた tick の vy・高さが計算（−v_b から重力 g·k）と合い、着地 tick も計算どおり（倍率 1 は jumpHang 単独の 45t）
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(jumpFall): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(jumpFall): ${e.message}`));
    const H = 1.2, A = 0.6, r = 0.25, kh = 0.5; const g = (8 * H) / (A * A); const vb = ((4 * H) / A) * r;
    const jumpOnce = async (q) => {
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&jump=1&${q}`);
      return p.evaluate(() => new Promise((done) => {
        const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyF' }));
        const j = window.__jump; const pl = window.__player; let n = 0; const ys = []; const vs = [];
        key('keydown');
        const f = () => { n++; ys.push(pl.position.y); vs.push(j.vy); if (j.airborne && n < 400) { window.__smokeRaf(f); return; } key('keyup'); done({ ys, vs, ticks: n }); };
        window.__smokeRaf(f);
      }));
    };
    const out = [];
    for (const [name, q, k] of [['OFF', 'jumpFall=0', 1], ...[1, 1.25, 1.5, 2, 3].map((k) => [`×${k}`, `jumpFall=1&jumpFallScale=${k}`, k])]) {
      const res = await jumpOnce(q); const peak = Math.max(...res.ys);
      const ticks = Math.ceil((A / 2 + Math.sqrt((2 * H) / (g * k))) * 60 - 1e-6);
      if (Math.abs(peak - H) > 0.005 || res.ticks !== ticks) errors.push(`PBI-10b2 ${name} の最高点/着地 tick が計算と違う ${JSON.stringify({ peak, ticks: res.ticks, want: ticks })}`);
      out.push(`${name} ${peak.toFixed(3)}m/${res.ticks}t(落下 ${res.ticks - res.ys.indexOf(peak) - 1}t)`);
    }
    for (const k of [1, 1.5, 3]) {
      const res = await jumpOnce(`jumpHang=1&jumpFall=1&jumpFallScale=${k}`);
      const top = H + ((vb * vb) / (2 * g)) * (1 / kh - 1); const tc = A / 2 - vb / g + (2 * vb) / (g * kh); const yc = top - (vb * vb) / (2 * g * kh);
      const t2 = (-vb + Math.sqrt(vb * vb + 2 * g * k * yc)) / (g * k); const ticks = Math.ceil((tc + t2) * 60 - 1e-6);
      const i = res.vs.findIndex((v, i) => i > 0 && res.vs[i - 1] > -vb && v <= -vb); const d = (i + 1) / 60 - tc;
      const vy = -vb - g * k * d; const y = yc - vb * d - (g * k * d * d) / 2;
      if (i < 1 || Math.abs(res.vs[i] - vy) > 1e-6 || Math.abs(res.ys[i] - y) > 1e-4 || res.ticks !== ticks) errors.push(`PBI-10b2 滞空と同時 ×${k} の境目/着地 tick が計算と違う ${JSON.stringify({ i, v: res.vs[i], vy, y: res.ys[i], yc: y, ticks: res.ticks, want: ticks })}`);
      out.push(`滞空+×${k} ${res.ticks}t(境目 t${i + 1} vy ${res.vs[i].toFixed(3)} y ${res.ys[i].toFixed(4)})`);
    }
    console.log(`smoke: PBI-10b2 落下の重力増 最高点/着地 tick ${out.join(' ')}`);
    await p.close();
  });
  // PBI-10b3: 層 jumpCorner（角の補正）。段差（0.9m）の手前の壁ぎわで W を押したまま、最高点が天面より「不足」m 低いジャンプ（長押し）をする。
  // 補正幅 5 点（0 を含む）× 不足 5 点で、不足 ≤ 補正幅の時だけ天面（0.9m）に乗り、それ以外は床へ落ちる。乗った後は天面に立ったまま。補正幅 0.2 でも縁から歩いて降りられる
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(jumpCorner): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(jumpCorner): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&jump=1&jumpVariable=1&jumpStep=1&jumpCorner=1`);
    // at に置いて n tick。keys = [tick, 押す(1)/離す(0), code]（その tick の step より前）。stopZ = ここより奥へ来たら W を離す。tune はスライダーの刻みを外して入れる
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const fire = (n) => o.keys.forEach((k) => { if (k[0] === n) key(k[1], k[2]); });
      for (const [k, v] of Object.entries(o.tune)) { const i = document.querySelector(`input[data-tuning="${k}"]`); i.step = 'any'; i.value = v; i.dispatchEvent(new Event('input')); }
      P.set(...o.at); j.lastX = P.x; j.lastZ = P.z;
      let n = 0; let lands = j.lands; const land = []; let bad = 0;
      const f = () => {
        n++;
        if (j.lands > lands) land.push(n, P.y); lands = j.lands;
        const d = Math.hypot(Math.max(0, Math.abs(P.x) - 1.6), Math.max(0, Math.abs(P.z + 6) - 1.4));
        if (P.y < 0 || (P.y < 0.9 - 1e-6 && d <= 0) || (!j.airborne && P.y !== 0 && P.y !== 0.9)) bad++;
        if (o.stopZ !== undefined && P.z < o.stopZ) key(0, 'KeyW');
        if (n === o.n) { ['KeyW', 'KeyS', 'KeyF'].forEach((k) => key(0, k)); res({ land, bad, end: [P.y, P.z], air: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const rows = [];
    for (const short of [0.02, 0.05, 0.08, 0.12, 0.18, 0.25]) {
      const cells = [];
      for (const reach of [0, 0.05, 0.1, 0.15, 0.2]) {
        const r = await run({ at: [0, 0, -4.2], n: 60, stopZ: -5, tune: { jumpHeight: 0.9 - short, jumpCornerReach: reach }, keys: [[1, 1, 'KeyW'], [1, 1, 'KeyF'], [50, 0, 'KeyF']] });
        const want = short <= reach + 1e-9 ? 0.9 : 0;
        if (r.bad || r.air || r.land.length !== 2 || r.land[1] !== want || r.end[0] !== want) errors.push(`PBI-10b3 不足 ${short}m 補正幅 ${reach}m で乗れた/落ちたが違う ${JSON.stringify({ want, ...r })}`);
        cells.push(`${r.land[1] === 0.9 ? '乗' : '落'}${r.land[0]}t`);
      }
      rows.push(`不足${short}: ${cells.join(' ')}`);
    }
    const off = await run({ at: [0, 0.9, -4.9], n: 60, tune: { jumpCornerReach: 0.2 }, keys: [[1, 1, 'KeyS']] });
    if (off.bad || off.air || off.land[1] !== 0 || off.end[0] !== 0) errors.push(`PBI-10b3 補正幅 0.2 で縁から歩いて降りられない ${JSON.stringify(off)}`);
    // PBI-70: ジャンプの列の最後（並びは層の定義順。960x540 で列を開くと画面内）
    const btn = await p.evaluate(() => { document.querySelector('button[data-option="jumpGroup"]').click(); const b = document.querySelector('button[data-layer="jumpCorner"]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { col: b.parentElement.dataset.panel, order: [...b.parentElement.querySelectorAll('button[data-layer]')].map((x) => x.dataset.layer).join(), inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === b, t: b.textContent }; });
    if (btn.col !== 'layersJump' || btn.order !== 'jump,jumpVariable,jumpBuffer,jumpStep,coyote,jumpHang,jumpFall,jumpCorner,moveAccel' || !btn.inView || !btn.t.includes('角の補正')) errors.push(`PBI-10b3 960x540 角の補正のボタンの位置が違う/映らない ${JSON.stringify(btn)}`);
    console.log(`smoke: PBI-10b3 角の補正 乗れた/落ちた（補正幅 0/0.05/0.1/0.15/0.2m）${rows.join(' | ')} | 縁から歩いて降りる 補正幅 0.2: 床 ${off.land[0]}t | ボタン ${btn.col}（${btn.order}）画面内 ${btn.inView}`);
    await p.close();
  });
  // PBI-20a1: 層 moveAccel（移動の加速・減速カーブ）。D を押して最高速（PLAYER.speed）に届く tick、離して止まる tick が 加速/減速時間 × 60 の切り上げ（0 は 1 tick 目）。
  // OFF は毎 tick 速度 = 入力 × speed（以前の挙動）。URL のスライダー値・層が読み込まれる。比較モード（cmp=moveAccel）の B 側だけ立ち上がる。ボタンはジャンプの列の最後（960x540 / 390x844 で画面内）
  T(async () => {
    const watch = (p, tag) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(moveAccel ${tag}): ${m.text()}`); }); p.on('pageerror', (e) => errors.push(`pageerror(moveAccel ${tag}): ${e.message}`)); };
    const open = async (q, vp = { width: 960, height: 540 }) => { const p = await lightDraw(await browser.newPage({ viewport: vp })); watch(p, q); await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&${q}`); await p.evaluate(() => new Promise((r) => window.__smokeRaf(r))); return p; };
    // keys = [tick, 押す(1)/離す(0), code]（その tick の step より前。離すのを先に）。tune はスライダーの刻みを外して入れる。戻り値 = 毎 tick の [vx, vz]
    const run = (p, o) => p.evaluate((o) => new Promise((res) => {
      const pl = window.__player;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const fire = (n) => o.keys.filter((k) => k[0] === n).sort((a, b) => a[1] - b[1]).forEach((k) => key(k[1], k[2]));
      for (const [k, v] of Object.entries(o.tune || {})) { const i = document.querySelector(`input[data-tuning="${k}"]`); i.step = 'any'; i.value = v; i.dispatchEvent(new Event('input')); }
      pl.position.set(0, 0, 0);
      let n = 0; const tr = [];
      const f = () => { n++; tr.push([pl.vx, pl.vz]); if (n === o.n) { ['KeyW', 'KeyA', 'KeyS', 'KeyD'].forEach((k) => key(0, k)); res(tr); return; } fire(n + 1); window.__smokeRaf(f); };
      fire(1); window.__smokeRaf(f);
    }), o);
    // PLAYER.speed は OFF で D を押した 1 tick 目の速度から読む
    const ps = await open('');
    const sp = (await run(ps, { n: 1, keys: [[1, 1, 'KeyD']] }))[0][0];
    await ps.close();
    const p = await open('moveAccel=1');
    const want = (t) => Math.max(1, Math.ceil(t * 60 - 1e-9));
    const acc = []; const dec = [];
    for (const t of [0, 0.05, 0.1, 0.2, 0.4]) {
      const a = await run(p, { n: 40, tune: { moveAccelTime: t, moveDecelTime: 0.1 }, keys: [[1, 1, 'KeyD']] });
      const ai = a.findIndex((r) => Math.abs(r[0] - sp) < 1e-9) + 1;
      const mono = a.every((r, i) => i === 0 || r[0] >= a[i - 1][0]);
      if (ai !== want(t) || !mono) errors.push(`PBI-20a1 加速 ${t}s で最高速の tick が違う/単調でない ${JSON.stringify({ ai, want: want(t), mono })}`);
      acc.push(`${t}s ${ai}t`);
      const d = await run(p, { n: 40, tune: { moveAccelTime: 0, moveDecelTime: t }, keys: [[1, 1, 'KeyD'], [10, 0, 'KeyD']] });
      const di = d.findIndex((r, i) => i >= 9 && r[0] === 0) - 8;
      const slide = d.slice(9, 9 + want(t) - 1).every((r) => r[0] > 0 && r[0] < sp);
      if (di !== want(t) || !slide) errors.push(`PBI-20a1 減速 ${t}s で止まる tick が違う/途中で止まった ${JSON.stringify({ di, want: want(t), slide })}`);
      dec.push(`${t}s ${di}t`);
    }
    await p.close();
    // OFF: 毎 tick 速度 = 入力 × speed
    const keys = [[1, 1, 'KeyD'], [20, 1, 'KeyW'], [40, 0, 'KeyD'], [55, 0, 'KeyW'], [70, 1, 'KeyA'], [90, 0, 'KeyA'], [91, 1, 'KeyD'], [92, 0, 'KeyD']];
    const po = await open('moveAccelTime=0.4');
    const off = await run(po, { n: 100, keys });
    const exp = (n) => { const h = (c) => { let on = false; keys.forEach((k) => { if (k[2] === c && k[0] <= n) on = !!k[1]; }); return on; }; const x = Number(h('KeyD')) - Number(h('KeyA')); const y = Number(h('KeyW')); const l = Math.hypot(x, y) || 1; return [x / l * sp, -y / l * sp]; };
    const offBad = off.filter((r, i) => { const e = exp(i + 1); return Math.abs(r[0] - e[0]) > 1e-9 || Math.abs(r[1] - e[1]) > 1e-9; }).length;
    if (offBad) errors.push(`PBI-20a1 OFF で速度が入力 × speed と違う tick が ${offBad}`);
    await po.close();
    // URL: 層とスライダーが読み込まれる
    const pu = await open('moveAccel=1&moveAccelTime=0.3&moveDecelCurve=3');
    const url = await pu.evaluate(() => [window.__layers.isOn('moveAccel'), document.querySelector('input[data-tuning="moveAccelTime"]').value, document.querySelector('input[data-tuning="moveDecelCurve"]').value].join());
    const ua = await run(pu, { n: 30, keys: [[1, 1, 'KeyD']] });
    const ut = ua.findIndex((r) => Math.abs(r[0] - sp) < 1e-9) + 1;
    if (url !== 'true,0.3,3' || ut !== 18) errors.push(`PBI-20a1 URL の層/スライダーが効かない ${JSON.stringify({ url, ut })}`);
    // 960x540: ジャンプの列の最後
    const btn = await pu.evaluate(() => { document.querySelector('button[data-option="jumpGroup"]').click(); const b = document.querySelector('button[data-layer="moveAccel"]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return { col: b.parentElement.dataset.panel, last: [...b.parentElement.querySelectorAll('button[data-layer]')].at(-1).dataset.layer, inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === b }; });
    if (btn.col !== 'layersJump' || btn.last !== 'moveAccel' || !btn.inView) errors.push(`PBI-20a1 960x540 加速・減速のボタンの位置が違う/映らない ${JSON.stringify(btn)}`);
    await pu.close();
    // 390x844: 列を開いてスクロールすれば押せる。押すと ON
    const pm = await open('', { width: 390, height: 844 });
    const mob = await pm.evaluate(async () => {
      const g = document.querySelector('button[data-option="jumpGroup"]');
      if (!g.getClientRects().length || getComputedStyle(g).visibility === 'hidden') document.querySelector('[data-option="layersToggle"]').click();
      g.click();
      const b = document.querySelector('button[data-layer="moveAccel"]'); b.scrollIntoView({ block: 'nearest' });
      await new Promise((r) => requestAnimationFrame(() => r()));
      const r = b.getBoundingClientRect(); const hit = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === b;
      if (hit) b.click();
      return { hit, on: window.__layers.isOn('moveAccel') };
    });
    if (!mob.hit || !mob.on) errors.push(`PBI-20a1 390x844 加速・減速のボタンが押せない ${JSON.stringify(mob)}`);
    await pm.close();
    // 比較: B = moveAccel だけ ON。A は即最高速、B は加速時間（既定 0.1s）で立ち上がる
    const pc = await open('cmp=moveAccel');
    await pc.evaluate(() => new Promise((r) => { let k = 0; const f = () => (k++ < 30 ? window.__smokeRaf(f) : r()); f(); }));
    const cmp = await pc.evaluate(() => new Promise((res) => {
      const B = document.querySelector('iframe')?.contentWindow;
      if (!B?.__player) { res({ noB: true }); return; }
      const key = (on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'KeyD' }));
      key(true); let n = 0; const a = []; const b = [];
      const f = () => { n++; a.push(window.__player.vx); b.push(B.__player.vx); if (n === 8) { key(false); res({ a, b, onA: window.__layers.isOn('moveAccel'), onB: B.__layers.isOn('moveAccel') }); return; } window.__smokeRaf(f); };
      window.__smokeRaf(f);
    }));
    const bTick = cmp.b ? cmp.b.findIndex((v) => Math.abs(v - sp) < 1e-9) + 1 : 0;
    if (cmp.noB || cmp.onA || !cmp.onB || cmp.a.some((v) => v !== sp) || bTick !== 6) errors.push(`PBI-20a1 比較 B 側の加速・減速が違う ${JSON.stringify({ ...cmp, bTick })}`);
    await pc.close();
    console.log(`smoke: PBI-20a1 移動の加速・減速 最高速の tick（加速 ${acc.join(' ')}）停止の tick（離してから。減速 ${dec.join(' ')}）| OFF 入力×速さと違う tick ${offBad}/100 | URL ${url} 0.3s→${ut}t | ボタン ${btn.col} 最後 ${btn.last} 画面内 ${btn.inView} 390 押せる ${mob.hit} | 比較 B 最高速 ${bTick}t A ${cmp.a?.[0]}`);
  });
  // PBI-20a2: 層 moveAccel の倍率は自分の入力の移動だけに掛ける。のけぞり・槍/大剣の突撃（入力 0）で強制移動の距離・動いた tick が OFF と一致。
  // 突撃が明けたら倍率 0 から立ち上げる（D を押したまま: 明けてから最高速まで加速時間の tick）。列名「移動・ジャンプ」が 960x540 / 390x844 で見切れない
  T(async () => {
    const watch = (p, tag) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(moveAccel2 ${tag}): ${m.text()}`); }); p.on('pageerror', (e) => errors.push(`pageerror(moveAccel2 ${tag}): ${e.message}`)); };
    const open = async (q, vp = { width: 960, height: 540 }) => { const p = await lightDraw(await browser.newPage({ viewport: vp })); watch(p, q); await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&${q}`); await p.evaluate(() => new Promise((r) => window.__smokeRaf(r))); return p; };
    // kind: hurt = 20 tick 目に D を離して後ろから被弾 / charge = D と K を押し、突撃が始まった tick に離す / ramp = 突撃中も D を押したまま（明けてからの立ち上げ）
    const scene = async (q, kind) => {
      const p = await open(q);
      const r = await p.evaluate((kind) => new Promise((res) => {
        const pl = window.__player; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const ch = () => window.__spearCharge.charging || window.__greatswordCharge.charging;
        pl.position.set(0, 0, 0);
        let n = 0; let t0 = -1; let x0 = 0; let tEnd = -1; const xs = []; const vs = [];
        key(1, 'KeyD'); if (kind !== 'hurt') key(1, 'KeyK');
        const f = () => {
          n++;
          if (t0 < 0 && ((kind === 'hurt' && n === 20) || (kind !== 'hurt' && ch()))) {
            t0 = n; x0 = pl.position.x; key(0, 'KeyK');
            if (kind !== 'ramp') key(0, 'KeyD');
            if (kind === 'hurt') { const P = pl.position; window.__hurt.hit({ x: P.x - 1, y: 0, z: P.z }, window.__gfl.tick); }
          } else if (t0 >= 0) { xs.push(pl.position.x); if (tEnd >= 0) vs.push(pl.vx); else if (!ch()) tEnd = n; }
          if (t0 >= 0 && n - t0 >= 60) { key(0, 'KeyD'); let last = x0; let mv = 0; xs.forEach((x) => { if (Math.abs(x - last) > 1e-9) mv++; last = x; }); res({ dist: xs.at(-1) - x0, ticks: mv, vs }); return; }
          if (n > 200) { key(0, 'KeyD'); key(0, 'KeyK'); res({ fail: true }); return; }
          window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      }), kind);
      await p.close(); return r;
    };
    const rows = [];
    for (const [name, q, kind] of [['のけぞり', 'playerHurt=1', 'hurt'], ['槍突撃', 'weapon=spear&spearCharge=1', 'charge'], ['大剣突撃', 'weapon=greatsword&greatswordCharge=1', 'charge']]) {
      const off = await scene(q, kind); const on = await scene(`${q}&moveAccel=1`, kind);
      if (off.fail || on.fail || Math.abs(off.dist - on.dist) > 1e-9 || off.ticks !== on.ticks || !(off.ticks > 0)) errors.push(`PBI-20a2 ${name} 強制移動の距離/tick が OFF と違う ${JSON.stringify({ off, on })}`);
      rows.push(`${name} ${off.dist?.toFixed(3)}m/${off.ticks}t=${on.dist?.toFixed(3)}m/${on.ticks}t`);
    }
    // 突撃明けの立ち上げ: OFF は明けた tick から最高速、ON は倍率 0 から加速時間（既定 0.1s = 6 tick）
    const ro = await scene('weapon=spear&spearCharge=1', 'ramp'); const rn = await scene('weapon=spear&spearCharge=1&moveAccel=1', 'ramp');
    const sp = ro.vs?.[0] ?? 0;
    const rampT = rn.vs ? rn.vs.findIndex((v) => Math.abs(v - sp) < 1e-9) + 1 : 0;
    const rampMono = !!rn.vs && rn.vs[0] > 0 && rn.vs[0] < sp && rn.vs.slice(0, rampT).every((v, i) => i === 0 || v >= rn.vs[i - 1]);
    if (!(sp > 0) || rampT !== 6 || !rampMono) errors.push(`PBI-20a2 突撃明けの立ち上げが違う ${JSON.stringify({ sp, rampT, rampMono, vs: rn.vs?.slice(0, 8) })}`);
    // 列名: 開閉の両方で見切れない（ボタンの中に収まり画面内）
    const label = async (p) => p.evaluate(async () => {
      const g = document.querySelector('button[data-option="jumpGroup"]');
      if (!g.getClientRects().length || getComputedStyle(g).visibility === 'hidden') document.querySelector('[data-option="layersToggle"]').click();
      const one = () => { g.scrollIntoView({ block: 'nearest' }); const r = g.getBoundingClientRect(); return { t: g.textContent, w: Math.round(r.width), fit: g.scrollWidth <= g.clientWidth && g.scrollHeight <= g.clientHeight && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight }; };
      const a = one(); g.click(); await new Promise((r) => requestAnimationFrame(() => r())); const b = one(); g.click();
      return { t: [a.t, b.t], w: a.w, fit: a.fit && b.fit };
    });
    const lp = await open(''); const lpc = await label(lp); await lp.close();
    const lm = await open('', { width: 390, height: 844 }); const lmo = await label(lm); await lm.close();
    for (const [vp, l] of [['960x540', lpc], ['390x844', lmo]]) if (!l.fit || !l.t.every((t) => t.replace('\n', '').startsWith('移動・ジャンプ'))) errors.push(`PBI-20a2 ${vp} 列名が違う/見切れる ${JSON.stringify(l)}`);
    console.log(`smoke: PBI-20a2 強制移動 OFF=ON（入力 0）${rows.join(' ')} | 突撃明け 立ち上げ ${rampT}t | 列名 ${lpc.t.join('/').replaceAll('\n', '')} 960 ${lpc.fit} ${lpc.w}px 390 ${lmo.fit} ${lmo.w}px`);
  });
  // PBI-10a1: 層 jump / jumpVariable。最高点 (m)・着地 tick が設定値から計算した値と合う。攻撃中・被弾中・防御中は跳べず、空中は横移動だけ。層 OFF / ON で跳ばない時は同じ
  T(async () => {
    const url = (q) => `${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&${q}`;
    const watch = (p, name) => {
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(jump ${name}): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(jump ${name}): ${e.message}`));
    };
    const jp = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    watch(jp, 'pc');
    // 1 回跳ぶ: F を押して hold step 進め、離す（離すのは次の step より先）。opt.keys = 空中で押すキー（最初の step の後）
    const jumpOnce = (p, hold, opt = {}) => p.evaluate(({ hold, opt }) => new Promise((res) => {
      const key = (type, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(type, { code, shiftKey }));
      const j = window.__jump; const g = window.__gfl; const pl = window.__player;
      const s0 = { lands: j.lands, jumps: j.jumps, sw: g.swings, x: pl.position.x, ev: g.evades, gd: g.guards };
      if (opt.move) key('keydown', opt.move);
      key('keydown', 'KeyF');
      let n = 0; let peak = 0; let state = new Set(); let vy = 0; let loss = 0;
      const f = () => {
        n++;
        // PBI-67: 離した後の 1 tick で消えた上昇の速さの最大 (m/s)
        if (n > hold && vy > 0) loss = Math.max(loss, vy - Math.max(0, j.vy));
        vy = j.vy;
        peak = Math.max(peak, pl.position.y); state.add(g.defState);
        if (n === hold) key('keyup', 'KeyF');
        if (opt.act && n === 5) { key('keydown', 'Space'); key('keyup', 'Space'); key('keydown', 'Space', true); }
        if (opt.act && n === 25) key('keyup', 'Space');
        if (j.airborne && n < 400) { window.__smokeRaf(f); return; }
        key('keyup', 'KeyF'); if (opt.move) key('keyup', opt.move);
        res({ peak, loss, ticks: n, air: j.airborne, y: pl.position.y, jumps: j.jumps - s0.jumps, lands: j.lands - s0.lands, sw: g.swings - s0.sw, def: g.evades + g.guards - s0.ev - s0.gd, dx: pl.position.x - s0.x, states: [...state].join() });
      };
      window.__smokeRaf(f);
    }), { hold, opt });
    // 設定値からの計算: g = 8H/T², v0 = 4H/T。離した後は頂点まで重力 gr（1 tick で離すと最高点が短押しの高さになる強さ。PBI-67）、頂点の後は g
    const expect = ({ H, A, S }, hold, variable) => {
      const g = (8 * H) / (A * A); const v0 = (4 * H) / A; const t = hold / 60;
      if (!variable || t >= A / 2) return { peak: H, ticks: Math.ceil(A * 60 - 1e-6) };
      const y = v0 * t - (g * t * t) / 2;
      const v = v0 - g * t;
      const v1 = v0 - g / 60; const y1 = v0 / 60 - g / 7200;
      const gr = Math.max(g, (v1 * v1) / (2 * (S - y1)));
      const peak = y + (v * v) / (2 * gr);
      return { peak, gr, ticks: Math.ceil((t + v / gr + Math.sqrt((2 * peak) / g)) * 60 - 1e-6) };
    };
    const rows = [];
    // PBI-67: 押し長さ 1〜20t の全部で、最高点も着地 tick も減らない。既定は 1t = 0.50m、18t〜 = 1.20m/36t、離した後 1 tick で消える速さ ≤ 1.5m/s。短押しのスライダーの端でも単調。可変 OFF は一定
    const sweeps = {};
    /** 開いているページ（地上・キーを離した状態）で押し長さを 1〜20t 流す */
    const sweep = async (name) => {
      const r = [];
      for (let hold = 1; hold <= 20; hold++) r.push(await jumpOnce(jp, hold));
      const back = r.findIndex((v, i) => i > 0 && (v.peak < r[i - 1].peak - 1e-9 || v.ticks < r[i - 1].ticks));
      const loss = Math.max(...r.map((v) => v.loss));
      const full = (v) => Math.abs(v.peak - 1.2) <= 0.03 && v.ticks === 36;
      if (back >= 0 || !r.slice(17).every(full) || r.some((v) => v.jumps !== 1 || v.lands !== 1)) errors.push(`PBI-67 ${name} 押し長さに対して最高点/着地 tick が単調でない、または 18t 以上が 1.20m/36t でない（${back + 1}t） ${JSON.stringify(r.map((v) => [v.peak, v.ticks]))}`);
      if (name === '既定' && (Math.abs(r[0].peak - 0.5) > 0.03 || loss > 1.5)) errors.push(`PBI-67 既定の 1t の高さ/離した後に 1 tick で消える速さが違う ${JSON.stringify({ peak: r[0].peak, loss })}`);
      if (name === '可変 OFF' && !r.every(full)) errors.push(`PBI-67 可変 OFF で押す長さによって変わる ${JSON.stringify(r.map((v) => [v.peak, v.ticks]))}`);
      sweeps[name] = `${name} ${back < 0 ? '単調' : '単調でない'} 1tick の減速 最大 ${loss.toFixed(2)}m/s ${r.map((v, i) => `${i + 1}t:${v.peak.toFixed(3)}m/${v.ticks}t`).join(' ')}`;
    };
    for (const [name, set, q] of [['既定', { H: 1.2, A: 0.6, S: 0.5 }, ''], ['URL 2.0m/0.8s/短 0.8m', { H: 2, A: 0.8, S: 0.8 }, '&jumpHeight=2&jumpAirTime=0.8&jumpShort=0.8']]) {
      for (const variable of [true, false]) {
        await jp.goto(url(`jump=1&jumpVariable=${variable ? 1 : 0}${q}`));
        const tune = await jp.evaluate(() => ['jumpHeight', 'jumpAirTime', 'jumpShort'].map((id) => window.__tuning.get(id)));
        if (tune.join() !== [set.H, set.A, set.S].join()) errors.push(`PBI-10a1 ジャンプの調整値が URL/既定と違う ${JSON.stringify({ name, tune })}`);
        const out = [];
        let last = -1;
        for (const hold of variable ? [1, 6, 10, 60] : [1, 60]) {
          const r = await jumpOnce(jp, hold);
          const w = expect(set, hold, variable);
          // 高さの許容 = 最高点が step の間に来る分（上り gr・下り g で前後の step から最も遠い時。gr = g なら g·(dt/2)²/2 ≒ 1mm）。着地 tick はぴったり
          const g = (8 * set.H) / (set.A * set.A); const gr = w.gr ?? g;
          const tol = (g * gr) / (Math.sqrt(g) + Math.sqrt(gr)) ** 2 / 3600 / 2 + 1e-6;
          if (Math.abs(r.peak - w.peak) > tol || r.ticks !== w.ticks || r.jumps !== 1 || r.lands !== 1 || r.y !== 0 || r.peak < last) errors.push(`PBI-10a1 ${name} 可変=${variable} hold ${hold} の最高点/着地 tick が設定値と違う ${JSON.stringify({ r, w })}`);
          last = variable ? r.peak : -1;
          out.push(`hold ${hold}t: ${r.peak.toFixed(4)}m/${r.ticks}t（計算 ${w.peak.toFixed(4)}/${w.ticks}）`);
        }
        rows.push(`${name} 可変${variable ? 'ON' : 'OFF'} ${out.join(' ')}`);
        if (!q) await sweep(variable ? '既定' : '可変 OFF');
      }
    }
    console.log(`smoke: PBI-10a1 ジャンプの最高点/着地 tick ${rows.join(' | ')}`);
    // 既定・可変 OFF は上の計算との比較と同じ設定なので、そのページで続けて流した（PBI-65）
    for (const [name, q] of [['短 0.2m', '&jumpShort=0.2'], ['短 4m', '&jumpShort=4']]) {
      await jp.goto(url(`jump=1&jumpVariable=1${q}`));
      await sweep(name);
    }
    console.log(`smoke: PBI-67 押し長さ 1〜20t の最高点/着地 ${['既定', '短 0.2m', '短 4m', '可変 OFF'].map((v) => sweeps[v]).join(' | ')}`);
    // 空中: 横移動はできる（速さは地上と同じ）。攻撃・防御は出ない。着地後は攻撃できる
    await jp.goto(url('jump=1&defense=1'));
    const air = await jumpOnce(jp, 60, { move: 'KeyD', act: true });
    const after = await jp.evaluate(() => new Promise((res) => { const s = window.__gfl.swings; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); window.__smokeRaf(() => res(window.__gfl.swings - s)); }));
    if (Math.abs(air.dx - 5 * (air.ticks / 60)) > 1e-6 || air.sw !== 0 || air.def !== 0 || air.states !== 'idle' || after !== 1) errors.push(`PBI-10a1 空中の横移動・攻撃/防御の禁止が違う ${JSON.stringify({ air, after })}`);
    // 跳べない: 攻撃中・ガード中・回避中・被弾中（同じ押し方で地上の idle なら跳べる）
    const tryJump = (q, state) => jp.goto(url(q)).then(() => jp.evaluate((state) => new Promise((res) => {
      const key = (type, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(type, { code, shiftKey }));
      const P = window.__player.position;
      window.__smokeRaf(() => {
        if (state === 'attack') { key('keydown', 'Space'); key('keyup', 'Space'); }
        if (state === 'guard' || state === 'evade') key('keydown', 'Space', true);
        if (state === 'evade') key('keyup', 'Space');
        if (state === 'hurt') window.__hurt.hit({ x: P.x + 1, y: 0, z: P.z }, window.__gfl.tick);
        let n = 0;
        const at = state === 'guard' ? 20 : 3;
        const f = () => {
          n++;
          if (n === at) key('keydown', 'KeyF');
          if (n < at + 2) { window.__smokeRaf(f); return; }
          const st = window.__gfl.hurtStunned ? 'hurt' : window.__combat.isSwinging ? 'attack' : window.__gfl.defState;
          key('keyup', 'KeyF'); key('keyup', 'Space');
          res({ st, jumps: window.__jump.jumps, y: P.y });
        };
        window.__smokeRaf(f);
      });
    }), state));
    const no = [];
    for (const state of ['attack', 'guard', 'evade', 'hurt', 'idle']) {
      const r = await tryJump('jump=1&defense=1&playerHurt=1', state);
      const want = state === 'idle' ? 1 : 0;
      if (r.st !== state || r.jumps !== want || (r.y > 0) !== (want === 1)) errors.push(`PBI-10a1 ${state} 中のジャンプ可否が違う ${JSON.stringify(r)}`);
      no.push(`${state} ${r.jumps}`);
    }
    // 敵の当たりは高さを見ない: 跳び続けて空中で被弾する。空中で層を OFF にしたらその場で足元へ戻る
    await jp.goto(url('jump=1&enemyAI=1&playerHurt=1'));
    const hit = await jp.evaluate(() => new Promise((res) => {
      const j = window.__jump; let n = 0; let c = 0;
      const f = () => {
        n++;
        const g = window.__gfl;
        if (g.hurtCount > c) { c = g.hurtCount; if (j.airborne) { res({ y: window.__player.position.y, tick: g.tick }); return; } }
        if (n > 3000) { res(null); return; }
        if (!j.airborne) { window.dispatchEvent(new KeyboardEvent('keyup', { code: 'KeyF' })); window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })); }
        window.__smokeRaf(f);
      };
      window.__smokeRaf(f);
    }));
    if (!hit || !(hit.y > 0)) errors.push(`PBI-10a1 空中で敵の攻撃が当たらない（高さを見ないはず） ${JSON.stringify(hit)}`);
    const offY = await jp.evaluate(() => { window.__layers.set('jump', false); return { y: window.__player.position.y, air: window.__jump.airborne }; });
    if (offY.y !== 0 || offY.air) errors.push(`PBI-10a1 空中で層を OFF にしても足元へ戻らない ${JSON.stringify(offY)}`);
    // 以前と同じ: 移動・攻撃・防御・敵 AI の同じ操作を 400 tick 流し、層 OFF（F も押す）/ ON（跳ばない）の tick ごとの状態が一致
    const trace = (q, pressF) => jp.goto(url(`defense=1&enemyAI=1&playerHurt=1&hitFeedback=1${q}`)).then(() => jp.evaluate((pressF) => new Promise((res) => {
      const key = (type, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(type, { code, shiftKey }));
      let n = 0; const out = [];
      const f = () => {
        n++;
        const g = window.__gfl; const P = window.__player;
        out.push([P.position.x, P.position.y, P.position.z, P.facing, g.swings, g.hits, g.defState, g.hurtCount, g.stoppedSteps, ...window.__enemies.flatMap((e) => [e.root.position.x, e.root.position.z])].join());
        if (n % 90 === 10) key('keydown', 'KeyD');
        if (n % 90 === 40) { key('keyup', 'KeyD'); key('keydown', 'Space'); }
        if (n % 90 === 42) key('keyup', 'Space');
        if (n % 90 === 70) key('keydown', 'Space', true);
        if (n % 90 === 88) key('keyup', 'Space');
        if (pressF && n % 30 === 5) { key('keydown', 'KeyF'); key('keyup', 'KeyF'); }
        if (n < 400) window.__smokeRaf(f); else res({ out, btn: getComputedStyle(document.querySelector('[data-option="jumpButton"]')).display, hits: g.hits, hurt: g.hurtCount, jumps: window.__jump.jumps });
      };
      window.__smokeRaf(f);
    }), pressF));
    const tOff = await trace('', true);
    const tOn = await trace('&jump=1&jumpVariable=1&jumpBuffer=1&coyote=1', false);
    const diff = tOff.out.findIndex((v, i) => v !== tOn.out[i]);
    if (diff >= 0 || tOff.btn !== 'none' || tOn.btn === 'none' || tOff.jumps || tOn.jumps || !tOff.hits || !tOff.hurt) errors.push(`PBI-10a1 層 OFF（F 押下）/ ON（跳ばない）で挙動が変わる ${JSON.stringify({ diff, btn: [tOff.btn, tOn.btn], jumps: [tOff.jumps, tOn.jumps], hits: tOff.hits, hurt: tOff.hurt })}`);
    console.log(`smoke: PBI-10a1 空中 dx=${air.dx.toFixed(3)}m/${air.ticks}t 攻撃 ${air.sw} 防御 ${air.def} 着地後の攻撃 ${after} | 跳べた回数 ${no.join(' ')} | 空中で被弾 y=${hit?.y.toFixed(3)}m | OFF=ON(跳ばない) ${diff < 0 ? '一致' : `差 ${diff}`} 400t（hits ${tOff.hits} 被弾 ${tOff.hurt}）`);
    // PBI-10a2: 層 jumpBuffer。1 回目のジャンプの着地の N tick 前に 2 回目を押す。猶予の内側（N ≤ 猶予）は着地と同じ tick に跳び、外側は跳ばない。離していたら短押しの高さ。押したまま着地しても 3 回目は跳ばない
    // rel = 押してから離すまでの tick（null = 押したまま）。ev = 押した後、着地の 1 tick 前に起こすこと
    const bufferedJump = (N, rel, ev = null, act = null) => jp.evaluate(({ N, rel, ev, act }) => new Promise((res) => {
      const key = (type, code = 'KeyF', shiftKey = false) => window.dispatchEvent(new KeyboardEvent(type, { code, shiftKey }));
      const click = (id) => document.querySelector(`[data-option="${id}"]`).click();
      const toggle = (id) => { window.__layers.set(id, false); window.__layers.set(id, true); };
      const hurt = () => { const P = window.__player.position; window.__hurt.hit({ x: P.x + 1, y: 0, z: P.z }, window.__gfl.tick); };
      const does = { blur: () => window.dispatchEvent(new Event('blur')), 武器切替: () => key('keydown', 'KeyQ'), '層 OFF': () => toggle('jumpBuffer'), 'jump OFF': () => toggle('jump'), リセット: () => click('tuningReset'), 'AI OFF': () => { click('enemyAI'); click('enemyAI'); }, 被弾: hurt };
      const j = window.__jump; const P = window.__player.position; const s = { jumps: j.jumps, lands: j.lands };
      const LAND = 36; // 既定のジャンプの着地 tick
      let n = 0; let land = 0; let land2 = 0; let jumpAt = 0; let peak = 0; const ys = [];
      key('keydown');
      const f = () => {
        n++; ys.push(P.y);
        if (!land && j.lands > s.lands) land = n;
        if (!land2 && j.lands > s.lands + 1) land2 = n;
        if (!jumpAt && j.jumps > s.jumps + 1) jumpAt = n;
        if (land) peak = Math.max(peak, P.y);
        if (n === 20) key('keyup'); // 頂点の後に離す（1 回目は可変でも最高点まで）
        if (act === '被弾中' && n === LAND - 1 - N) hurt();
        if (n === LAND - 1 - N) key('keydown');
        if (rel !== null && n === LAND - 1 - N + rel) key('keyup');
        if (ev && n === LAND - 2) does[ev]();
        if (n < 200 && (j.airborne || n < (land2 || LAND) + 8)) { window.__smokeRaf(f); return; }
        key('keyup'); key('keyup', 'KeyQ');
        window.__smokeRaf(() => res({ land, jumpAt, land2, peak, jumps: j.jumps - s.jumps, ys: ys.join() }));
      };
      window.__smokeRaf(f);
    }), { N, rel, ev, act });
    const buf = [];
    for (const [name, q, W] of [['既定 0.1s', '', 6], ['URL 0.05s', '&jumpBufferTime=0.05', 3]]) {
      await jp.goto(url(`jump=1&jumpVariable=1&jumpBuffer=1${q}`));
      for (const [how, rel, top] of [['押したまま', null, 1.2], ['着地前に離す', 0, 0.5]]) {
        const out = [];
        for (let N = 0; N <= W + 2; N++) {
          const r = await bufferedJump(N, rel);
          const inside = N <= W;
          if (r.land !== 36 || r.jumpAt !== (inside ? 36 : 0) || r.jumps !== (inside ? 2 : 1) || Math.abs(r.peak - (inside ? top : 0)) > 2e-3) errors.push(`PBI-10a2 ${name} ${how} 着地の ${N}t 前の押しの結果が違う ${JSON.stringify({ ...r, ys: undefined })}`);
          out.push(`${N}t前:${r.jumpAt ? `${r.jumpAt}t に跳ぶ ${r.peak.toFixed(3)}m` : '跳ばない'}`);
        }
        buf.push(`${name} ${how} ${out.join(' ')}`);
      }
    }
    console.log(`smoke: PBI-10a2 着地(36t)の N tick 前の押し ${buf.join(' | ')}`);
    // 層 OFF = 猶予 0（高さの列が tick ごとに同じ・2 回目は跳ばない）。覚えた押しは消える・攻撃/被弾/防御中の押しは覚えない
    const runs = {};
    for (const [name, q] of [['OFF', ''], ['猶予 0', '&jumpBuffer=1&jumpBufferTime=0']]) {
      await jp.goto(url(`jump=1&jumpVariable=1${q}`));
      runs[name] = [];
      for (const N of [0, 1, 6]) runs[name].push(await bufferedJump(N, null));
    }
    const sameOff = JSON.stringify(runs.OFF) === JSON.stringify(runs['猶予 0']);
    if (!sameOff || runs.OFF.some((r) => r.jumps !== 1)) errors.push(`PBI-10a2 層 OFF と猶予 0 が違う、または跳ぶ ${JSON.stringify({ sameOff, jumps: runs.OFF.map((r) => r.jumps) })}`);
    const gone = [];
    for (const ev of [null, 'blur', '武器切替', '層 OFF', 'jump OFF', 'リセット', 'AI OFF', '被弾', '被弾中']) {
      await jp.goto(url('jump=1&jumpBuffer=1&defense=1&playerHurt=1&enemyAI=0'));
      const r = await bufferedJump(3, null, ev === '被弾中' ? null : ev, ev === '被弾中' ? ev : null);
      if (r.jumps !== (ev ? 1 : 2)) errors.push(`PBI-10a2 ${ev ?? '何もしない'} で覚えた押しの扱いが違う ${JSON.stringify({ ...r, ys: undefined })}`);
      gone.push(`${ev ?? '何もしない'} ${r.jumps - 1}`);
    }
    // 攻撃・防御の終わる 2 tick 前の押し（1 回目は終わる tick を測るだけ）。猶予を最大にしても、終わった後に跳ばない
    const busyPress = (state, at) => jp.evaluate(({ state, at }) => new Promise((res) => {
      const key = (type, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(type, { code, shiftKey }));
      const j0 = window.__jump.jumps;
      let n = 0; let end = 0; let was = false;
      key('keydown', 'Space', state !== 'attack');
      if (state !== 'guard') key('keyup', 'Space');
      const f = () => {
        n++;
        const busy = window.__combat.isSwinging || window.__defense.busy;
        if (was && !busy && !end) end = n;
        was ||= busy;
        if (n === 20) key('keyup', 'Space');
        if (n === at) key('keydown', 'KeyF');
        if (n < 300 && (!end || n < end + 25)) { window.__smokeRaf(f); return; }
        key('keyup', 'KeyF');
        window.__smokeRaf(() => res({ end, jumps: window.__jump.jumps - j0 }));
      };
      window.__smokeRaf(f);
    }), { state, at });
    await jp.goto(url('jump=1&jumpBuffer=1&jumpBufferTime=0.3&defense=1&enemyAI=0'));
    for (const state of ['attack', 'guard', 'evade']) {
      const { end } = await busyPress(state, 0);
      const r = await busyPress(state, end - 3);
      if (!end || r.end !== end || r.jumps) errors.push(`PBI-10a2 ${state} 中の押しを覚えている ${JSON.stringify({ end, r })}`);
      gone.push(`${state}(${end}t で終わる) ${r.jumps}`);
    }
    console.log(`smoke: PBI-10a2 OFF=猶予 0 ${sameOff ? '一致' : '差'} | 2 回目のジャンプ ${gone.join(' ')}`);
    await jp.close();
    // ボタン: 防御ボタン・説明・HP・ボトムシートなど他の UI と重ならない。390px はタップの長さで高さが変わる
    const ui = [];
    for (const [width, height] of [[960, 540], [844, 390], [390, 844], [390, 700]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 960, isMobile: width < 960 });
      const bp = await lightDraw(await ctx.newPage());
      watch(bp, `${width}x${height}`);
      await bp.goto(url('jump=1&jumpVariable=1&defense=1&enemyAI=1&playerHurt=1&cameraAngle=1&weapon=greatsword'));
      await bp.evaluate(() => new Promise((res) => window.__smokeRaf(res)));
      const sel = 'button[data-option="jumpButton"]';
      const o = [];
      const check = async (label) => {
        const b = await uiOverlaps(bp, sel);
        if (!b.visible || !b.inView || b.over.length || b.box.r - b.box.x < 44) errors.push(`PBI-10a1 ${width}x${height} ${label} でジャンプボタンが見えない/重なる ${JSON.stringify(b)}`);
        o.push(`${label} x${b.box.x.toFixed(0)}-${b.box.r.toFixed(0)} y${b.box.y.toFixed(0)}-${b.box.b.toFixed(0)} 重なり[${b.over}]`);
      };
      await check('通常');
      // PBI-67: HP 表示が層列の見出しボタンなどに重ならない（PC 幅は層グループを全部開いても）
      const checkHp = async (label) => {
        const h = await uiOverlaps(bp, '[data-ui="hp"]');
        if (!h.visible || !h.inView || h.over.length) errors.push(`PBI-67 ${width}x${height} ${label} で HP 表示が見えない/重なる ${JSON.stringify(h)}`);
        o.push(`HP ${label} x${h.box.x.toFixed(0)}-${h.box.r.toFixed(0)} y${h.box.y.toFixed(0)}-${h.box.b.toFixed(0)} 重なり[${h.over}]`);
      };
      await checkHp('通常');
      if (width > 600) {
        const toggles = ['weaponGroup', 'weaponExtraGroup', 'defenseGroup', 'laserGroup', 'jumpGroup', 'jumpSlamGroup', 'propGroup']; // PBI-08a1: プロップ
        for (const id of toggles) await bp.click(`button[data-option="${id}"]`);
        await checkHp('グループ全開');
        for (const id of toggles) await bp.click(`button[data-option="${id}"]`);
      } else {
        // PBI-67: 層の列を開いている間は、行を覆うジャンプ・防御ボタンと説明を隠す。列のどこまでスクロールしても重なり 0%。閉じたら戻す
        const cover = () => bp.evaluate(() => {
          const shown = (el) => { const cs = getComputedStyle(el); return cs.display !== 'none' && cs.visibility !== 'hidden'; };
          const pads = ['[data-option="jumpButton"]', '[data-option="defense"]', '[data-ui="defense-hint"]'].map((s) => document.querySelector(s)).filter(shown).map((el) => el.getBoundingClientRect());
          const list = document.querySelector('[data-panel="layers"]');
          let max = 0; let rows = 0;
          for (let top = 0; ; top += list.clientHeight / 2) {
            list.scrollTop = top;
            const v = list.getBoundingClientRect();
            for (const b of list.querySelectorAll('button')) {
              const r = b.getBoundingClientRect();
              if (!r.width || r.bottom <= v.top || r.top >= v.bottom) continue;
              rows++;
              for (const p of pads) max = Math.max(max, (Math.max(0, Math.min(r.right, p.right) - Math.max(r.left, p.left)) * Math.max(0, Math.min(r.bottom, p.bottom) - Math.max(r.top, p.top))) / (r.width * r.height));
            }
            if (!list.clientHeight || top + list.clientHeight >= list.scrollHeight) break;
          }
          list.scrollTop = 0;
          return { pads: pads.length, rows, max };
        });
        await bp.click('button[data-option="layersToggle"]');
        const open = await cover();
        await checkHp('列を開く');
        await bp.click('button[data-option="layersToggle"]');
        const closed = await cover();
        if (open.pads !== 0 || open.max !== 0 || !open.rows || closed.pads !== 3 || closed.rows) errors.push(`PBI-67 ${width}x${height} 層の列を開いた時にジャンプ/防御ボタンが行を覆う、または閉じても戻らない ${JSON.stringify({ open, closed })}`);
        o.push(`列を開く 操作ボタン ${open.pads} 個 行の重なり ${(open.max * 100).toFixed(0)}%（${open.rows} 行） 閉じる ${closed.pads} 個`);
      }
      if (width === 390) {
        await bp.click('button[data-option="tuningToggle"]');
        const sheet = await bp.evaluate((sel) => { const a = document.querySelector(sel).getBoundingClientRect(); const s = document.querySelector('[data-tuning="body"]').getBoundingClientRect(); return { hit: a.left < s.right && s.left < a.right && a.top < s.bottom && s.top < a.bottom, h: s.height }; }, sel);
        if (sheet.hit || !sheet.h) errors.push(`PBI-10a1 ${width}x${height} でジャンプボタンが調整値シートに重なる ${JSON.stringify(sheet)}`);
        await check('調整値');
        await bp.click('button[data-option="tuningToggle"]');
        const tap = (hold) => bp.evaluate(({ sel, hold }) => new Promise((res) => {
          const el = document.querySelector(sel); const sw = window.__gfl.swings; const j0 = window.__jump.jumps;
          const ev = (type, t) => t.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', bubbles: true, cancelable: true }));
          ev('pointerdown', el);
          let n = 0;
          const f = () => { n++; if (n === hold) ev('pointerup', el); if (window.__jump.airborne) window.__smokeRaf(f); else res({ peak: window.__jump.peak, sw: window.__gfl.swings - sw, jumps: window.__jump.jumps - j0 }); };
          window.__smokeRaf(f);
        }), { sel, hold });
        const short = await tap(1); const long = await tap(60);
        if (short.sw || long.sw || short.jumps !== 1 || long.jumps !== 1 || Math.abs(short.peak - 0.5) > 2e-3 || Math.abs(long.peak - 1.2) > 2e-3) errors.push(`PBI-10a1 ジャンプボタンの短押し/長押しが違う ${JSON.stringify({ short, long })}`);
        o.push(`ボタン 短 ${short.peak.toFixed(4)}m 長 ${long.peak.toFixed(4)}m`);
      }
      // 最高点の近くで撮る（影・体の高さ）。PBI-67: 被弾で跳べないことがあるので AI OFF で開き直し、撮影の前後とも空中なのを確かめる
      await bp.goto(url('jump=1&jumpVariable=1&defense=1&enemyAI=0&playerHurt=1&cameraAngle=1&weapon=greatsword'));
      await bp.evaluate(() => new Promise((res) => window.__smokeRaf(res)));
      const y = () => bp.evaluate(() => (window.__jump.airborne ? window.__player.position.y : 0));
      await bp.evaluate(() => new Promise((res) => { window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyF' })); let n = 0; const f = () => (++n < 18 ? window.__smokeRaf(f) : res()); window.__smokeRaf(f); }));
      const y0 = await y();
      await bp.screenshot({ path: resolve(root, `screenshots/smoke-jump-${width}x${height}.png`) });
      const y1 = await y();
      if (!(y0 > 0) || y1 !== y0) errors.push(`PBI-67 ${width}x${height} のスクショ撮影時に空中でない ${JSON.stringify({ y0, y1 })}`);
      o.push(`撮影時の高さ ${y0.toFixed(3)}m`);
      ui.push(`${width}x${height} ${o.join(' / ')}`);
      await ctx.close();
    }
    console.log(`smoke: PBI-10a1 ジャンプボタン ${ui.join(' | ')} -> screenshots/smoke-jump-{960x540,844x390,390x844,390x700}.png`);
  });
  // PBI-10a3: 層 jumpStep（高さ 0.9m の台。PBI-19a3 で 0.6 から。上からは乗れ、横は壁）と coyote（跳ばずに縁を離れた後も猶予の間は跳べる）
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(jumpStep): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(jumpStep): ${e.message}`));
    const open = (q = '') => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&jump=1&jumpVariable=1&jumpStep=1${q}`);
    // at = [x, y, z] に置いて n tick 進める。keys = [tick, 押す(1)/離す(0), code, shift]（その tick の step より前に出す。1 始まり）。stopZ = ここまで来たら W を離す。tune = 調整値、on = 層
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump;
      const key = (on, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey }));
      const fire = (n) => o.keys.forEach((k) => { if (k[0] === n) key(k[1], k[2], k[3]); });
      for (const [k, v] of Object.entries(o.tune || {})) { const i = document.querySelector(`input[data-tuning="${k}"]`); i.value = v; i.dispatchEvent(new Event('input')); }
      for (const [k, v] of Object.entries(o.on || {})) window.__layers.set(k, v);
      P.set(...o.at); j.lastX = P.x; j.lastZ = P.z;
      const r = { jump: [], land: [], fall: [], peak: 0, bad: 0 };
      let n = 0; let c = [j.jumps, j.lands, j.falls];
      const f = () => {
        n++;
        if (j.jumps > c[0]) r.jump.push(n);
        if (j.lands > c[1]) r.land.push(n, P.y);
        if (j.falls > c[2]) r.fall.push(n);
        c = [j.jumps, j.lands, j.falls];
        r.peak = Math.max(r.peak, P.y);
        // すり抜け: 床より下、天面より低いのに中心が箱の中、足が床の高さなのに体（半径 0.4）が箱に食い込む、地上なのに 0 / 0.9 以外
        const d = Math.hypot(Math.max(0, Math.abs(P.x) - 1.6), Math.max(0, Math.abs(P.z + 6) - 1.4));
        if (P.y < 0 || (P.y < 0.9 - 1e-6 && d <= 0) || (P.y < 0.2 && d < 0.4 - 1e-6) || (!j.airborne && P.y !== 0 && P.y !== 0.9)) r.bad++;
        if (o.stopZ !== undefined && P.z < o.stopZ) key(0, 'KeyW');
        if (n === o.n) { if (!o.keep) ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyF', 'Space'].forEach((k) => key(0, k)); res({ ...r, end: [P.x, P.y, P.z], air: j.airborne, evades: window.__gfl.evades }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    await open('&defense=1');
    // 高さ x 滞空の代表点: 最高点が 0.9m を超える時だけ乗る。既定は長押しで 0.90m に着地、短押しは床
    const climb = [];
    let landTick = 0;
    for (const [H, A, hold, want] of [[1.2, 0.6, 60, 0.9], [1.2, 0.6, 1, 0], [0.5, 1.5, 100, 0], [1.2, 0.2, 60, 0.9], [4, 0.2, 60, 0.9], [4, 1.5, 100, 0.9]]) {
      const r = await run({ at: [0, 0, -4.2], n: 110, stopZ: -5.6, tune: { jumpHeight: H, jumpAirTime: A }, keys: [[1, 1, 'KeyW'], [1, 1, 'KeyF'], [1 + hold, 0, 'KeyF']] });
      if (r.bad || r.air || r.jump.length !== 1 || r.land.length !== 2 || Math.abs(r.land[1] - want) > 1e-6 || r.end[1] !== r.land[1]) errors.push(`PBI-10a3 高さ ${H}m 滞空 ${A}s ${hold}t 押しで段差に乗る/乗らないが違う ${JSON.stringify(r)}`);
      landTick ||= r.land[0];
      climb.push(`${H}m/${A}s ${hold}t: ${r.land[1].toFixed(2)}m(${r.land[0]}t)`);
    }
    const def = { jumpHeight: 1.2, jumpAirTime: 0.6 };
    // 横から: 歩き・回避でぶつかっても外（中心が壁から 0.4m）に残る
    const side = [];
    for (const [k, x, z, ax, want] of [['KeyW', 0, -3.7, 2, -4.2], ['KeyS', 0, -8.4, 2, -7.8], ['KeyA', 2.6, -6, 0, 2], ['KeyD', -2.6, -6, 0, -2]]) {
      for (const evade of [false, true]) {
        const r = await run({ at: [x, 0, z], n: 40, tune: def, keys: [[1, 1, k], ...(evade ? [[2, 1, 'Space', true], [4, 0, 'Space']] : [])] });
        if (r.bad || Math.abs(r.end[ax] - want) > 1e-6 || (evade && r.evades !== side.filter((v) => v.endsWith('回避')).length + 1)) errors.push(`PBI-10a3 ${k} ${evade ? '回避' : '歩き'} で段差の中に入る ${JSON.stringify(r)}`);
        side.push(`${k}${evade ? ' 回避' : ''}`);
      }
    }
    // 縁から歩いて落ちる: 着地 tick = √(2h/g)（g = 8H/T²）を切り上げ ±1
    const off = await run({ at: [0, 0.9, -4.9], n: 60, keys: [[1, 1, 'KeyS']] });
    const calc = Math.sqrt((2 * 0.9) / ((8 * 1.2) / 0.36)) * 60;
    const fell = off.land[0] - off.fall[0];
    if (off.bad || off.jump.length || off.fall.length !== 1 || off.land[1] !== 0 || Math.abs(fell - Math.ceil(calc)) > 1) errors.push(`PBI-10a3 縁から落ちた着地 tick が計算と違う ${JSON.stringify({ off, calc })}`);
    console.log(`smoke: PBI-10a3 段差 着地の高さ ${climb.join(' ')} | 横から入らない ${side.length} 通り | 縁から落ちて着地 ${fell}t（計算 ${calc.toFixed(2)}）`);
    // コヨーテ: 縁を離れて N tick 後に押す。猶予の内側はその tick に跳び、外側は跳ばない。床に着いた後（16t〜）は普通のジャンプ
    const table = [];
    const edge = async (N, on, tune = {}) => { const r = await run({ at: [0, 0.9, -4.9], n: 100, on, tune, keys: [[1, 1, 'KeyS'], [off.fall[0] + N, 1, 'KeyF'], [off.fall[0] + N + 2, 0, 'KeyF']] }); return { ...r, at: off.fall[0] + N }; };
    for (const [name, coyote, time, W] of [['OFF', false, 0.1, 0], ['0', true, 0, 0], ['既定 0.1s', true, 0.1, 6], ['0.2s', true, 0.2, 12]]) {
      const out = [];
      for (const N of [...new Set([0, 1, W, W + 1, 17])]) {
        const r = await edge(N, { coyote }, { coyoteTime: time });
        const want = N <= W || N === 17;
        if (r.bad || r.air || r.jump.join() !== (want ? `${r.at}` : '')) errors.push(`PBI-10a3 コヨーテ ${name} 縁を離れて ${N}t 後の押しの結果が違う ${JSON.stringify(r)}`);
        out.push(`${N}t:${r.jump.length ? (N === 17 ? '床から' : '跳ぶ') : '×'}`);
      }
      table.push(`${name} ${out.join(' ')}`);
    }
    // 2 段ジャンプにならない: 跳んで縁を離れた後の押し・コヨーテで跳んだ後の押し。先行入力 ON でも 1 回の押しで 2 回跳ばない。段差の上への着地でも先行入力が効く
    const on = { coyote: true }; const tune = { coyoteTime: 0.3 };
    const hop = await run({ at: [0, 0.9, -4.7], n: 80, on, tune, keys: [[1, 1, 'KeyS'], [1, 1, 'KeyF'], [4, 0, 'KeyF'], [5, 1, 'KeyF'], [7, 0, 'KeyF'], [9, 1, 'KeyF'], [11, 0, 'KeyF']] });
    const twice = await run({ at: [0, 0.9, -4.9], n: 80, on, tune, keys: [[1, 1, 'KeyS'], [6, 1, 'KeyF'], [8, 0, 'KeyF'], [9, 1, 'KeyF'], [11, 0, 'KeyF']] });
    const once = await edge(3, { ...on, jumpBuffer: true }, { coyoteTime: 0.1 });
    const late = await edge(11, { ...on, jumpBuffer: true });
    const top = await run({ at: [0, 0, -4.2], n: 90, stopZ: -5.4, keys: [[1, 1, 'KeyW'], [1, 1, 'KeyF'], [20, 0, 'KeyF'], [24, 1, 'KeyF'], [60, 0, 'KeyF']] });
    const got = [hop, twice, once, late, top].map((r) => r.jump.join('/'));
    if ([hop, twice, once, late, top].some((r) => r.bad || r.air) || got.join() !== `1,6,${once.at},${off.land[0]},1/${top.land[0]}` || Math.abs(top.land[1] - 0.9) > 1e-6 || Math.abs(top.peak - 2.1) > 2e-3) errors.push(`PBI-10a3 2 段ジャンプになる、または先行入力との組み合わせが違う ${JSON.stringify({ hop, twice, once, late, top })}`);
    console.log(`smoke: PBI-10a3 コヨーテ（縁を離れて N tick 後の押し）${table.join(' | ')} | 跳んだ tick: 跳んで離れて連打 ${got[0]} コヨーテ後に連打 ${got[1]} 先行 ON で猶予内 ${got[2]} 猶予外 ${got[3]}（着地） 段差の上の着地で先行 ${got[4]}`);
    // スクショ: 段差に乗った瞬間（着地の tick）と縁を離れた瞬間
    const shots = [];
    await open();
    for (const [name, o, y] of [['land', { at: [0, 0, -4.2], n: landTick, stopZ: -5.6, keys: [[1, 1, 'KeyW'], [1, 1, 'KeyF']] }, 0.9], ['edge', { at: [0, 0.9, -4.9], n: off.fall[0], keys: [[1, 1, 'KeyS']] }, 0.9]]) {
      const r = await run({ ...o, keep: true });
      if (r.end[1] !== y || r.air !== (name === 'edge')) errors.push(`PBI-10a3 スクショ ${name} の瞬間でない ${JSON.stringify(r)}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-step-${name}.png`) });
      await run({ at: [0, 0, 0], n: 60, keys: [] });
      shots.push(`${name} y=${r.end[1]} z=${r.end[2].toFixed(2)}`);
    }
    console.log(`smoke: PBI-10a3 ${shots.join(' / ')} -> screenshots/smoke-jump-step-{land,edge}.png`);
    await p.close();
  });
  // PBI-19a1: 層の列「ジャンプ」グループと、層 jumpSlam（空中で攻撃を押すと急降下。当たりは PBI-19a2 の節）
  T(async () => {
    const errorsOn = (p, tag) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(${tag}): ${m.text()}`); }); p.on('pageerror', (e) => errors.push(`pageerror(${tag}): ${e.message}`)); };
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    errorsOn(p, 'jumpSlam');
    const url = `${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpStep=1&defense=1&playerHurt=1`;
    await p.goto(url);
    await p.waitTicks(1);
    // 960x540 で「ジャンプ」「叩きつけ」（PBI-70 で分割）を 1 列ずつ開く: 列のボタンが段差・中央のプレイヤー・武器ボタン・ジャンプボタンに重ならない（両方を開いた時は PBI-64 の全開と同じく武器ボタンの上で止めて列内スクロール）
    const measure = (panel) => p.evaluate((panel) => {
      const cam = window.__cameraView.camera; cam.updateMatrixWorld();
      const v = window.__player.position.clone(); const { x: px, z: pz } = v;
      const area = (x0, x1, y1, z0, z1) => {
        const q = [x0, x1].flatMap((x) => [0, y1].flatMap((y) => [z0, z1].map((z) => { v.set(x, y, z).project(cam); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; })));
        return { l: Math.min(...q.map((a) => a[0])), r: Math.max(...q.map((a) => a[0])), t: Math.min(...q.map((a) => a[1])), b: Math.max(...q.map((a) => a[1])) };
      };
      const rect = (el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; };
      const btns = [...document.querySelectorAll(`[data-panel="${panel}"] button`)].map(rect);
      const avoid = { 段差: area(-1.6, 1.6, 0.9, -7.4, -4.6), プレイヤー: area(px - 0.4, px + 0.4, 1.8, pz - 0.4, pz + 0.4), 武器: rect(document.querySelector('[data-option="weaponSwitch"]')), ジャンプ: rect(document.querySelector('[data-option="jumpButton"]')) };
      const g = window.__layerGroups;
      return {
        ids: g.find((d) => d.option === 'jumpGroup').layers.join(), slam: g.find((d) => d.option === 'jumpSlamGroup').layers.join(), prop: g.find((d) => d.option === 'propGroup').layers.join(), defense: g.find((d) => d.option === 'defenseGroup').layers.length, col: [Math.min(...btns.map((r) => r.l)), Math.max(...btns.map((r) => r.r)), Math.max(...btns.map((r) => r.b))].map(Math.round), stepLeft: Math.round(avoid.段差.l),
        over: Object.entries(avoid).filter(([, a]) => btns.some((r) => r.l < a.r && a.l < r.r && r.t < a.b && a.t < r.b)).map(([k]) => k), out: btns.some((r) => r.l < 0 || r.b > innerHeight),
      };
    }, panel);
    await p.click('button[data-option="jumpSlamGroup"]');
    const laySlam = await measure('layersJumpSlam');
    await p.click('button[data-option="jumpSlamGroup"]');
    await p.click('button[data-option="jumpGroup"]');
    const lay = await measure('layersJump');
    lay.slamCol = laySlam.col; lay.over = [...new Set([...lay.over, ...laySlam.over])]; lay.out ||= laySlam.out;
    if (lay.ids !== 'jump,jumpVariable,jumpBuffer,jumpStep,coyote,jumpHang,jumpFall,jumpCorner,moveAccel' || lay.slam !== 'jumpSlam,jumpSlamStop,jumpSlamSink,jumpSlamRing,jumpSlamTelegraph,padRumble' || lay.prop !== 'propSway,propHang,propRoll,propBreak,enemyBody,enemyWeapon,enemyChain,enemyBattle,enemyTarget,enemyTiming,enemyTuned' || lay.defense !== 7 || lay.over.length || lay.out) errors.push(`PBI-19a1/70 960x540「ジャンプ」「叩きつけ」の列の中身・位置が違う ${JSON.stringify(lay)}`);
    await p.screenshot({ path: resolve(root, 'screenshots/smoke-layers-jump-slam-960.png') });
    await p.click('button[data-option="jumpGroup"]');
    // keys = [tick, 押す(1)/離す(0), code, shift]、js = [tick, 式]。どちらもその tick の step より前。離すのを押すより先に出す
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl;
      const key = (on, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey }));
      for (const [k, v] of Object.entries(o.tune || {})) { const i = document.querySelector(`input[data-tuning="${k}"]`); i.value = v; i.dispatchEvent(new Event('input')); }
      for (const [k, v] of Object.entries(o.on || {})) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      const count = () => ({ jump: j.jumps, land: j.lands, fall: j.falls, slam: j.slams });
      const r = { jump: [], land: [], fall: [], slam: [], y: 0, bad: 0 }; let c = count(); const g0 = { sw: G.swings, ev: G.evades, gu: G.guards }; let n = 0;
      const fire = (m) => {
        for (const on of [0, 1]) for (const k of o.keys) if (k[0] === m && k[1] === on) key(on, k[2], k[3]);
        for (const [t, src] of o.js || []) if (t === m) (0, eval)(src);
      };
      const f = () => {
        n++;
        const d = count();
        for (const k of Object.keys(d)) if (d[k] > c[k]) r[k].push(n);
        if (d.land > c.land) r.y = P.y;
        c = d;
        const gap = Math.hypot(Math.max(0, Math.abs(P.x) - 1.6), Math.max(0, Math.abs(P.z + 6) - 1.4));
        if (P.y < 0 || (P.y < 0.9 - 1e-6 && gap <= 0) || (P.y < 0.2 && gap < 0.4 - 1e-6) || (!j.airborne && P.y !== 0 && P.y !== 0.9)) r.bad++;
        if (n === o.n) { if (!o.keep) ['KeyW', 'KeyS', 'KeyF', 'Space'].forEach((k) => key(0, k)); res({ ...r, left: j.airborne || j.slamming || j.slamQueued, sw: G.swings - g0.sw, df: G.evades - g0.ev + G.guards - g0.gu, h: P.y }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const J = [[1, 1, 'KeyF'], [50, 0, 'KeyF']];
    const atk = (t) => [[t, 1, 'Space'], [t + 2, 0, 'Space']];
    // 踏み切り後 1〜35t の押し: 押さない時より遅く着地しない（同時押しの猶予 0 = 19a1 の挙動。猶予は PBI-19a3 の節）
    const none = await run({ n: 40, tune: { slamGrace: 0 }, keys: J });
    const table = [];
    for (let t = 1; t <= 35; t++) {
      const r = await run({ n: 40, keys: [...J, ...atk(1 + t)] });
      if (r.bad || r.left || r.sw || r.jump.join() !== '1' || r.slam.join() !== `${1 + t}` || r.land.length !== 1 || r.land[0] > none.land[0]) errors.push(`PBI-19a1 踏み切り後 ${t}t の攻撃で急降下しない/着地が遅い ${JSON.stringify(r)}`);
      table.push(r.land[0] - 1);
    }
    // 降りる速さ 5 点: 速いほど着地が遅くならない。床は 0m、段差の上は 0.9m に着く（4m から）
    const speeds = [];
    const high = { jumpHeight: 4, jumpAirTime: 0.6 }; const def = { jumpHeight: 1.2, jumpAirTime: 0.6, slamSpeed: 20, slamGrace: 0.08 };
    for (const [name, at] of [['床', [0, 0, 3]], ['段差', [0, 0.9, -6]]]) {
      const lands = [];
      for (const v of [10, 18, 25, 33, 40]) {
        const r = await run({ at, n: 45, tune: { ...high, jumpAirTime: 1, slamSpeed: v }, keys: [...J, ...atk(20)] });
        if (r.bad || r.left || r.land.length !== 1 || r.y !== at[1] || r.land[0] > (lands[lands.length - 1] ?? 60)) errors.push(`PBI-19a1 ${name} 降りる速さ ${v} の着地が違う ${JSON.stringify({ r, lands })}`);
        lands.push(r.land[0]);
      }
      speeds.push(`${name} ${lands.join('/')}t`);
    }
    // 縁から落ちている間・同時押し・急降下中の連打（コヨーテ ON）・先行入力は着地の tick に 1 回だけ跳ぶ
    const edge0 = await run({ at: [0, 0.9, -4.9], n: 40, tune: def, keys: [[1, 1, 'KeyS']] });
    const edge = await run({ at: [0, 0.9, -4.9], n: 40, keys: [[1, 1, 'KeyS'], ...atk(edge0.fall[0] + 3)] });
    const both = await run({ n: 50, keys: [...J, ...atk(1)] });
    const mashKeys = [...J.slice(0, 1), [10, 0, 'KeyF'], ...atk(12), ...[14, 16].flatMap((t) => [[t, 1, 'Space', t === 16], [t + 1, 0, 'Space'], [t, 1, 'KeyF'], [t + 1, 0, 'KeyF']])];
    const mash = await run({ n: 60, on: { coyote: true }, tune: { slamSpeed: 10 }, keys: mashKeys });
    const buf = await run({ n: 60, on: { jumpBuffer: true }, keys: mashKeys });
    await run({ n: 1, on: { coyote: false, jumpBuffer: false }, keys: [] });
    const brief = (r) => `跳${r.jump.join('/')} 降${r.slam.join('/')} 着${r.land.join('/')}`;
    if (edge.bad || edge.left || edge.slam.length !== 1 || edge.land[0] >= edge0.land[0]) errors.push(`PBI-19a1 縁から落ちる間の攻撃で急降下しない ${JSON.stringify({ edge0, edge })}`);
    if (both.jump.length !== 1 || both.slam.join() !== '19' || both.land.length !== 1 || both.sw || both.left) errors.push(`PBI-19a1 同時押しが 1 回跳んで頂点から 1 回降りるにならない ${JSON.stringify(both)}`);
    if (mash.jump.length !== 1 || mash.slam.length !== 1 || mash.land.length !== 1 || mash.sw || mash.df || mash.left) errors.push(`PBI-19a1 急降下中の連打で 2 回目が出る ${JSON.stringify(mash)}`);
    if (buf.jump.length !== 2 || buf.jump[1] !== buf.land[0] || buf.slam.length !== 1 || buf.land.length !== 2 || buf.sw || buf.left) errors.push(`PBI-19a1 先行入力 ON の連打が違う ${JSON.stringify(buf)}`);
    // 被弾・武器切替・層 OFF で普通の落下に戻り、その後は攻撃もジャンプもできる
    const stops = [];
    for (const [name, src] of [['被弾', 'window.__hurt.hit({ x: 2, y: 0, z: 0 }, window.__gfl.tick)'], ['武器切替', 'document.querySelector(\'[data-option="weaponSwitch"]\').click()'], ['層 OFF', 'window.__layers.set("jumpSlam", false)']]) {
      const o = { n: 90, tune: { ...high, jumpAirTime: 1, slamSpeed: 10 } };
      const mid = await run({ ...o, keys: [...J, ...atk(31)], js: [[33, src]] });
      const wait = await run({ ...o, on: { jumpSlam: true }, keys: [...J, ...atk(1)], js: [[10, src]] });
      await run({ n: 1, on: { jumpSlam: true }, tune: def, keys: [] });
      const next = await run({ n: 260, keys: [...atk(1), [200, 1, 'KeyF'], [240, 0, 'KeyF']] });
      if (mid.left || wait.left || mid.slam.length !== 1 || wait.slam.length || mid.land[0] < 55 || wait.land[0] < 59 || next.sw !== 1 || next.jump.length !== 1 || next.land.length !== 1 || next.slam.length) errors.push(`PBI-19a1 ${name} で急降下が残る ${JSON.stringify({ mid, wait, next })}`);
      stops.push(`${name} ${mid.land[0]}/${wait.land[0]}t`);
    }
    const off = await run({ n: 40, on: { jumpSlam: false }, tune: def, keys: [...J, ...atk(10)] });
    if (off.slam.length || off.sw || off.land.join() !== none.land.join()) errors.push(`PBI-19a1 層 OFF で空中の攻撃が捨てられない ${JSON.stringify(off)}`);
    const shot = await run({ n: 21, on: { jumpSlam: true }, keep: true, keys: [...J, ...atk(1)] });
    if (!(shot.h > 0 && shot.h < 1.2)) errors.push(`PBI-19a1 急降下のスクショの高さが違う ${JSON.stringify(shot)}`);
    await p.screenshot({ path: resolve(root, 'screenshots/smoke-jump-slam.png') });
    await p.close();
    // 390x844: 全グループを開いて、全部の層が押せる
    const mp = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    errorsOn(mp, 'jumpSlam 390');
    await mp.goto(url);
    await mp.waitTicks(1);
    await mp.click('button[data-option="layersToggle"]');
    const press = await mp.evaluate(() => {
      for (const g of window.__layerGroups) document.querySelector(`button[data-option="${g.option}"]`).click();
      const btns = [...document.querySelectorAll('button[data-layer]')];
      const missed = btns.filter((b) => {
        b.scrollIntoView({ block: 'center' });
        const r = b.getBoundingClientRect(); const id = b.dataset.layer; const on = window.__layers.isOn(id);
        const el = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
        el?.click();
        const ok = el === b && r.left >= 0 && r.right <= innerWidth && window.__layers.isOn(id) !== on;
        window.__layers.set(id, on);
        return !ok;
      }).map((b) => b.dataset.layer);
      document.querySelector('button[data-layer="jumpStep"]').scrollIntoView({ block: 'center' });
      return { n: btns.length, missed };
    });
    if (press.missed.length) errors.push(`PBI-19a1 390x844 で押せない層がある ${press.missed.join()}`);
    await mp.screenshot({ path: resolve(root, 'screenshots/smoke-layers-jump-slam-390.png') });
    await mp.close();
    console.log(`smoke: PBI-19a1「ジャンプ」の列 960x540 x${lay.col[0]}-${lay.col[1]} 下端 ${lay.col[2]}・「叩きつけ」x${lay.slamCol[0]}-${lay.slamCol[1]} 下端 ${lay.slamCol[2]}（段差の左端 ${lay.stepLeft}）重なり[${lay.over}] | 390x844 押せた層 ${press.n - press.missed.length}/${press.n}`);
    console.log(`smoke: PBI-19a1 急降下 押さない着地 ${none.land[0] - 1}t、踏み切り後 1〜35t の攻撃 → 着地 ${table.join(',')} | 速さ 10/18/25/33/40 → ${speeds.join(' ')} | 縁 ${edge0.land[0]}→${edge.land[0]}t | 同時 ${brief(both)} | 連打 ${brief(mash)} 先行 ON ${brief(buf)} | やめる（急降下中/待ち中）${stops.join(' ')}`);
  });
  // PBI-19a3: 同時押しの猶予（slamGrace）と、段差 0.9m（0.1 秒以下のタップでは乗れない）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamGrace): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamGrace): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpStep=1&playerHurt=1&slamGrace=0.15`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => [Number(document.querySelector('input[data-tuning="slamGrace"]').value), new URLSearchParams(window.__urlState.query()).get('slamGrace')].join());
    // 踏み切りの tick = 1。hold = ジャンプを押す tick 数、atk = 踏み切りから何 tick 後に攻撃を押すか（2 tick で離す）、js = [tick, 式]、climb = 段差へ前進
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      if (o.grace !== undefined) { const i = document.querySelector('input[data-tuning="slamGrace"]'); i.value = o.grace; i.dispatchEvent(new Event('input')); }
      window.__layers.set('jumpSlam', true);
      P.set(0, 0, o.climb ? -4.2 : 0); j.lastX = P.x; j.lastZ = P.z;
      const c = [j.jumps, j.lands, j.slams, G.swings]; let n = 0; let land = 0;
      const fire = (m) => {
        if (m === 1 + o.hold) key(0, 'KeyF');
        for (const t of o.atk || []) if (m === 3 + t) key(0, 'Space');
        if (m === 1) { key(1, 'KeyF'); if (o.climb) key(1, 'KeyW'); }
        for (const t of o.atk || []) if (m === 1 + t) key(1, 'Space');
        if (o.js && o.js[0] === m) (0, eval)(o.js[1]);
      };
      const f = () => {
        n++;
        if (P.z < -5.6) key(0, 'KeyW');
        if (!land && j.lands > c[1]) land = n - 1;
        if (n === 70) { ['KeyF', 'Space', 'KeyW'].forEach((k) => key(0, k)); res({ peak: Number(j.peak.toFixed(3)), land, y: P.y, n: [j.jumps - c[0], j.lands - c[1], j.slams - c[2], G.swings - c[3]].join(), left: j.airborne || j.slamming || j.slamQueued }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const brief = (r) => `${r.peak.toFixed(2)}m/${r.land}t`;
    // 猶予（切り上げで G tick）の内側は 0t と同じ結果、外側はその場で降りるので 0t より低い（短押しは頂点まで 5t 以内なので 1〜5t で見る）
    const table = [];
    for (const [hold, name, want] of [[50, '長押し', '1.20m/21t'], [1, '1t 押し', '0.50m/8t']]) {
      for (const [grace, G] of [[0, 0], [0.08, 5], [0.15, 9]]) {
        const row = [];
        for (const t of [0, 1, 3, 5, 6, 9, 10]) {
          if (hold === 1 && t > 5) continue;
          const r = await run({ hold, grace, atk: [t] });
          if (r.left || r.n !== '1,1,1,0' || (brief(r) === want) !== (t <= G)) errors.push(`PBI-19a3 ${name} 猶予 ${grace} 踏み切り後 ${t}t の攻撃の結果が違う ${JSON.stringify(r)}`);
          row.push(`${t}t ${brief(r)}`);
        }
        table.push(`${name} 猶予 ${grace}: ${row.join(' ')}`);
      }
    }
    // 待つ間の連打・ヒットストップ中の同時押し（2 つの止め方）は 1 回だけ頂点から降りる。待つ間の被弾・武器切替・層 OFF で残らない
    const mash = await run({ hold: 50, grace: 0.08, atk: [1, 4] });
    if (mash.n !== '1,1,1,0' || brief(mash) !== '1.20m/21t') errors.push(`PBI-19a3 待つ間の連打の結果が違う ${JSON.stringify(mash)}`);
    // PBI-19a4: 猶予内の押しで頂点を待つ間は、猶予の外の再押しでも降りず頂点まで待つ（1 回目 0〜4t × 2 回目 +1〜12t、長押し）。猶予 0 は 19a1 どおり再押しで降りる
    const re = { bad: [], g0: [] };
    for (let a = 0; a <= 4; a++) for (let d = 1; d <= 12; d++) {
      const r = await run({ hold: 50, grace: 0.08, atk: [a, a + d] });
      if (r.left || r.n !== '1,1,1,0' || brief(r) !== '1.20m/21t') re.bad.push(`${a}+${d} ${brief(r)}`);
    }
    const mash4 = await run({ hold: 50, grace: 0.08, atk: [0, 2, 4, 6] });
    for (const d of [1, 6, 12]) re.g0.push(brief(await run({ hold: 50, grace: 0, atk: [0, d] })));
    await p.evaluate(() => { const i = document.querySelector('input[data-tuning="slamGrace"]'); i.value = 0.08; i.dispatchEvent(new Event('input')); });
    if (re.bad.length || mash4.n !== '1,1,1,0' || brief(mash4) !== '1.20m/21t') errors.push(`PBI-19a4 待つ間の再押しで降りる ${JSON.stringify({ bad: re.bad, mash4 })}`);
    if (re.g0.some((b) => b === '1.20m/21t')) errors.push(`PBI-19a4 猶予 0 の再押しが 19a1 と違う ${re.g0.join(' ')}`);
    const stops = [];
    for (const mode of ['keepMove', 'all']) {
      const r = await run({ hold: 60, atk: [3], js: [3, `window.__hitStop.mode = '${mode}'; window.__hitStop.add(8)`] });
      if (r.left || r.n !== '1,1,1,0' || r.peak !== 1.2) errors.push(`PBI-19a3 ヒットストップ（${mode}）中の同時押しが違う ${JSON.stringify(r)}`);
      stops.push(`${mode} ${brief(r)}`);
    }
    for (const [name, src] of [['被弾', 'window.__hurt.hit({ x: 2, y: 0, z: 0 }, window.__gfl.tick)'], ['武器切替', 'document.querySelector(\'[data-option="weaponSwitch"]\').click()'], ['層 OFF', 'window.__layers.set("jumpSlam", false)']]) {
      const r = await run({ hold: 50, atk: [3], js: [10, src] });
      if (r.left || r.n !== '1,1,0,0' || r.land !== 35) errors.push(`PBI-19a3 待つ間の${name}で急降下が残る ${JSON.stringify(r)}`);
    }
    // 段差: 6t（0.1s）以下の押しは最高点が 0.9m に届かず床へ、7t 以上は乗る
    const step = [];
    for (const hold of [1, 3, 6, 7, 20]) {
      const r = await run({ hold, climb: true });
      if (r.left || r.n !== '1,1,0,0' || r.y !== (hold <= 6 ? 0 : 0.9) || r.peak > 0.9 !== hold > 6) errors.push(`PBI-19a3 ${hold}t 押しで段差に乗る/乗らないが違う ${JSON.stringify(r)}`);
      step.push(`${hold}t ${r.peak.toFixed(2)}m→${r.y}m`);
    }
    if (fromUrl !== '0.15,0.15') errors.push(`PBI-19a3 URL の slamGrace が往復しない ${fromUrl}`);
    await p.close();
    console.log(`smoke: PBI-19a3 同時押しの猶予（最高点/着地）${table.join(' | ')} | 連打 ${brief(mash)} | 19a4 再押し 0〜4t×+1〜12t ${60 - re.bad.length}/60 が 1.20m/21t 連打 0,2,4,6t ${brief(mash4)} 猶予 0 再押し +1/+6/+12t ${re.g0.join(' ')} | ヒットストップ中 ${stops.join(' ')} | 段差 0.9m ${step.join(' ')}`);
  });
  // PBI-19a2: 急降下で着地した tick に、足元の半径 slamRadius 内の敵へ 1 回ずつ当たる（高さの差は見ない）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamRadius): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamRadius): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpStep=1&slamRadius=2.5`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => [Number(document.querySelector('input[data-tuning="slamRadius"]').value), new URLSearchParams(window.__urlState.query()).get('slamRadius')].join());
    // atk = 踏み切りから何 tick 後に攻撃を押すか（2 tick で離す。null = 押さない）。around = 足元からの距離の列（敵を等角度に置く。なければ初期配置、残りの敵は遠くへ）
    // hits = [tick, 当たった数] の列、stop = ヒットストップで止まった step、move = 敵の最大の移動 (m)
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__slamHome ??= E.map((e) => e.clone());
      if (o.radius) { const i = document.querySelector('input[data-tuning="slamRadius"]'); i.value = o.radius; i.dispatchEvent(new Event('input')); }
      for (const [k, v] of Object.entries(o.on || {})) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { const d = o.around?.[i]; const a = 0.3 + (i * Math.PI) / 3; if (!o.around) e.copy(window.__slamHome[i]); else if (d === undefined) e.set(50 + i, 0, 50); else e.set(P.x + Math.cos(a) * d, 0, P.z + Math.sin(a) * d); });
      const e0 = E.map((e) => e.clone()); const c = [j.lands, j.slams, G.stoppedSteps, window.__sfx?.requested?.hit ?? 0]; let last = G.hits; let n = 0; const r = { land: 0, y: 0, hits: [], move: 0 };
      const fire = (m) => { if (m === 1) key(1, 'KeyF'); if (m === 3 + o.atk && o.atk !== null) key(0, 'Space'); if (m === 1 + o.atk && o.atk !== null) key(1, 'Space'); };
      const f = () => {
        n++;
        if (!r.land && j.lands > c[0]) { r.land = n; r.y = P.y; }
        if (G.hits !== last) { r.hits.push([n, G.hits - last]); last = G.hits; }
        E.forEach((e, i) => { r.move = Math.max(r.move, e.distanceTo(e0[i])); });
        if (n === 50) { key(0, 'KeyF'); key(0, 'Space'); res({ ...r, slams: j.slams - c[1], stop: G.stoppedSteps - c[2], sfx: (window.__sfx?.requested?.hit ?? 0) - c[3], left: j.airborne || j.slamming }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    /** 着地の tick にだけ want 体へ当たったか（want = 0 なら 1 度も当たらない） */
    const ok = (r, want, y = 0) => !r.left && r.y === y && r.land > 0 && JSON.stringify(r.hits) === (want ? JSON.stringify([[r.land, want]]) : '[]');
    // 踏み切り後 1〜35t の 1 tick 刻み（初期配置で半径 2.1m 以内は 2 体）。押さない着地と層 OFF は 0
    const table = [];
    for (let t = 1; t <= 35; t++) {
      const r = await run({ atk: t, radius: 2.1 });
      if (r.slams !== 1 || !ok(r, 2)) errors.push(`PBI-19a2 踏み切り後 ${t}t の急降下の当たりが違う ${JSON.stringify(r)}`);
      table.push(r.hits.reduce((s, h) => s + h[1], 0));
    }
    const plain = await run({ atk: null });
    const off = await run({ atk: 12, on: { jumpSlam: false } });
    if (!ok(plain, 0) || !ok(off, 0)) errors.push(`PBI-19a2 普通の着地・層 OFF で当たる ${JSON.stringify([plain, off])}`);
    // 半径 5 点: 初期配置と、境目の ±0.05m に 3 体ずつ（床・段差 0.9m の上）
    const radii = [];
    for (const [radius, want] of [[0.5, 0], [1.8, 1], [2.1, 2], [3.1, 4], [4, 6]]) {
      const around = [0, 1, 2, 3, 4, 5].map((i) => radius + (i % 2 ? 0.05 : -0.05));
      const r = await run({ atk: 12, radius, on: { jumpSlam: true } });
      const floor = await run({ atk: 12, at: [2.5, 0, 1], around });
      const step = await run({ atk: 12, at: [0, 0.9, -6], around });
      if (!ok(r, want) || !ok(floor, 3) || !ok(step, 3, 0.9)) errors.push(`PBI-19a2 半径 ${radius}m の当たりが違う ${JSON.stringify([r, floor, step])}`);
      radii.push(`${radius}m ${[r, floor, step].map((q) => q.hits[0]?.[1] ?? 0).join('/')}`);
    }
    // 既存のヒットの層: 敵 1 体で、止め（1 ヒット = 3 step。続けて 2 回目も同じ）・のけぞり・音がそれぞれの層だけで動く
    const layersOn = [];
    const one = async (on) => { const r = await run({ atk: 12, radius: 2.1, around: [1.5], on: { hitFeedback: false, hitReaction: false, sfx: false, ...on } }); if (!ok(r, 1)) errors.push(`PBI-19a2 敵 1 体への当たりが 1 回でない ${JSON.stringify(r)}`); return [r.stop, r.move > 0.1 ? 1 : 0, r.sfx].join(); };
    for (const [name, on, want] of [['OFF', {}, '0,0,0'], ['止め', { hitFeedback: true }, '3,0,0'], ['止め 2 回目', { hitFeedback: true }, '3,0,0'], ['のけぞり', { hitReaction: true }, '0,1,0'], ['音', { sfx: true }, '0,0,1']]) {
      const got = await one(on);
      if (got !== want) errors.push(`PBI-19a2 ヒットの層「${name}」の動きが違う ${got}（期待 ${want}）`);
      layersOn.push(`${name} ${got}`);
    }
    if (fromUrl !== '2.5,2.5') errors.push(`PBI-19a2 URL の slamRadius が往復しない ${fromUrl}`);
    await p.close();
    console.log(`smoke: PBI-19a2 叩きつけの当たり 1〜35t の攻撃 → ${table.join('')} 体 | 押さない/層 OFF ${[plain, off].map((r) => r.hits.length).join('/')} | 半径（初期配置/床の境目/段差の境目）${radii.join(' ')} | 止め,のけぞり,音 ${layersOn.join(' / ')}`);
  });
  // PBI-19b1: 叩きつけの止め（層 jumpSlamStop）。同時押しで頂点から降り、叩き始めの高さ（jumpHeight）5 点で足した止めの step を表に出す。
  // 高いほど減らない・当たらない着地では足さない・ON/OFF で当たり（tick・数・ダメージ）と着地点が同じ・ハンマーの振りは毎 tick 同じ。ON/OFF のスクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamStop): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamStop): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpSlamStop=1&jumpStep=1&slamStopPerMeter=5`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => [Number(document.querySelector('input[data-tuning="slamStopPerMeter"]').value), new URLSearchParams(window.__urlState.query()).get('slamStopPerMeter')].join());
    // h = jumpHeight（同時押しなので頂点 = 叩き始めの高さ）。far = 敵を遠くへ。shotAt = 着地から何 tick 後に止めて返すか（スクショ用）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamStop; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const tune = (id, v) => { const i = document.querySelector(`input[data-tuning="${id}"]`); i.value = v; i.dispatchEvent(new Event('input')); };
      window.__stopHome ??= E.map((e) => e.clone());
      tune('jumpHeight', o.h); tune('slamStopPerMeter', 4);
      for (const [k, v] of Object.entries({ hitFeedback: false, jumpSlamStop: true, ...o.on })) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.far) e.set(50 + i, 0, 50); else if (o.at) e.set(P.x + (i < 2 ? 1 - 2 * i : 50 + i), 0, P.z + (i < 2 ? 1.2 : 50)); else e.copy(window.__stopHome[i]); });
      const c = [j.lands, G.stoppedSteps, S.count]; let last = G.hits; let n = 0; const r = { land: 0, hits: [], at: '' };
      const fire = (m) => { if (m === 1) { key(1, 'KeyF'); key(1, 'Space'); } if (m === 3) key(0, 'Space'); };
      const f = () => {
        n++;
        if (!r.land && j.lands > c[0]) { r.land = n; r.at = [P.x, P.y, P.z].map((v) => v.toFixed(3)).join(); }
        if (G.hits !== last) { r.hits.push([n, G.hits - last, G.lastHitDamage]); last = G.hits; }
        if (n === (o.shotAt && r.land ? r.land + o.shotAt : 60)) { key(0, 'KeyF'); res({ ...r, stop: G.stoppedSteps - c[1], added: S.count - c[2], drop: S.last.drop, left: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const same = (a, b) => JSON.stringify(a.hits) === JSON.stringify(b.hits) && a.land === b.land && a.at === b.at && !a.left && !b.left;
    const table = []; let prev = 0;
    for (const h of [0.2, 0.4, 0.6, 0.9, 1.2]) {
      const on = await run({ h }); const off = await run({ h, on: { jumpSlamStop: false } }); const far = await run({ h, far: true });
      const fb = await run({ h, on: { hitFeedback: true } }); const fbOff = await run({ h, on: { hitFeedback: true, jumpSlamStop: false } });
      if (!same(on, off) || on.hits.length !== 1 || on.hits[0][1] !== 2 || on.hits[0][2] !== 2 || on.stop < prev || on.stop <= 0 || on.added !== 1 || off.stop || off.added || far.stop || far.added || far.hits.length || fb.stop !== fbOff.stop + on.stop) errors.push(`PBI-19b1 高さ ${h}m の止めが違う ${JSON.stringify({ on, off, far, fb: fb.stop, fbOff: fbOff.stop })}`);
      prev = on.stop;
      table.push(`${h}m(落差 ${on.drop.toFixed(2)}) ${on.stop}/${fb.stop}vs${fbOff.stop}`);
    }
    // 段差 0.9m の上で 1.2m（落差 1.2m）: 床と同じ step
    const st = await run({ h: 1.2, at: [0, 0.9, -6] }); const stOff = await run({ h: 1.2, at: [0, 0.9, -6], on: { jumpSlamStop: false } });
    if (!same(st, stOff) || st.hits[0]?.[1] !== 2 || st.stop !== prev || st.at !== '0.000,0.900,-6.000') errors.push(`PBI-19b1 段差の上の止めが違う ${JSON.stringify({ st, stOff, prev })}`);
    if (fromUrl !== '5,5') errors.push(`PBI-19b1 URL の slamStopPerMeter が往復しない ${fromUrl}`);
    // スクショ: 1.2m・ヒットの層 ON で着地から 5 tick（ON はまだ止まっている、OFF は 3 step で動き出した後）
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [true, false]) {
        const r = await run({ h: 1.2, shotAt: 5, on: { hitFeedback: true, jumpSlamStop: on } });
        await shotLabel(p, `jumpSlamStop ${on ? 'ON' : 'OFF'}  1.2m 着地+5 tick 止め ${r.stop} step`);
        await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-stop-${on ? 'on' : 'off'}-${w}.png`) });
      }
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    // ハンマー: 層 ON/OFF で振りの当たり・止め・位置が毎 tick 同じ
    const hp = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    hp.on('pageerror', (e) => errors.push(`pageerror(slamStop hammer): ${e.message}`));
    const ham = [];
    for (const on of [1, 0]) {
      await hp.goto(`${pathToFileURL(html).href}?enemyAI=0&weapon=hammer&hitFeedback=1&jump=1&jumpSlam=1&jumpSlamStop=${on}`);
      await hp.waitTicks(1);
      ham.push(await hp.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const tr = []; let n = 0;
        const f = () => { n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space'); tr.push([G.hits, G.stoppedSteps, window.__player.position.x.toFixed(4), window.__enemies.map((e) => e.root.position.x.toFixed(3)).join('/')].join()); if (n === 90) res({ hits: G.hits, stop: G.stoppedSteps, tr: tr.join('|') }); else window.__smokeRaf(f); };
        window.__smokeRaf(f);
      })));
    }
    await hp.close();
    if (ham[0].tr !== ham[1].tr || !ham[0].hits) errors.push(`PBI-19b1 ハンマーの振りが層 ON/OFF で違う ${JSON.stringify(ham.map((r) => [r.hits, r.stop]))}`);
    console.log(`smoke: PBI-19b1 叩きつけの止め（step/m 4。高さ: 層だけ/ヒットの層 ON で ON vs OFF）${table.join(' | ')} | 敵なし 0 | 段差の上 1.2m ${st.stop} | ハンマー ON/OFF 毎 tick ${ham[0].tr === ham[1].tr ? '一致' : '差'}（当たり ${ham[0].hits} 止め ${ham[0].stop}）-> screenshots/smoke-jump-slam-stop-{on,off}-{960,390}.png`);
  });
  // PBI-19b3: 叩きつけの沈み（層 jumpSlamSink）。同時押しで頂点から降り、叩き始めの高さ（jumpHeight）5 点で沈みの深さ（目標 dip と、カメラに掛かった最も深い値）を表に出す。
  // 高いほど減らない・当たる敵がいない着地でも沈む・ON/OFF で当たり（tick・数・ダメージ）と着地点が同じ・ハンマー（衝撃波 ON）のカメラと当たりは毎 tick 同じ。ON/OFF のスクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamSink): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamSink): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpSlamSink=1&slamSinkPerMeter=0.3`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => [Number(document.querySelector('input[data-tuning="slamSinkPerMeter"]').value), new URLSearchParams(window.__urlState.query()).get('slamSinkPerMeter')].join());
    // h = jumpHeight（同時押しなので頂点 = 叩き始めの高さ）。far = 敵を遠くへ。shotAt = 着地から何 tick 後に止めて返すか（スクショ用）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamSink; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const tune = (id, v) => { const i = document.querySelector(`input[data-tuning="${id}"]`); i.value = v; i.dispatchEvent(new Event('input')); };
      window.__sinkHome ??= E.map((e) => e.clone());
      tune('jumpHeight', o.h); tune('slamSinkPerMeter', 0.2);
      for (const [k, v] of Object.entries({ hitFeedback: false, jumpSlamSink: true, ...o.on })) window.__layers.set(k, v);
      P.set(0, 0, 0); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.far) e.set(50 + i, 0, 50); else e.copy(window.__sinkHome[i]); });
      const c = [j.lands, S.count]; let last = G.hits; let n = 0; let deep = 0; const r = { land: 0, hits: [], at: '' };
      const fire = (m) => { if (m === 1) { key(1, 'KeyF'); key(1, 'Space'); } if (m === 3) key(0, 'Space'); };
      const f = () => {
        n++;
        if (!r.land && j.lands > c[0]) { r.land = n; r.at = [P.x, P.y, P.z].map((v) => v.toFixed(3)).join(); }
        if (G.hits !== last) { r.hits.push([n, G.hits - last, G.lastHitDamage]); last = G.hits; }
        deep = Math.max(deep, -S.offset);
        if (n === (o.shotAt !== undefined && r.land ? r.land + o.shotAt : 90)) { key(0, 'KeyF'); res({ ...r, deep, dip: S.last.dip, drop: S.last.drop, added: S.count - c[1], rest: S.offset, left: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const same = (a, b) => JSON.stringify(a.hits) === JSON.stringify(b.hits) && a.land === b.land && a.at === b.at && !a.left && !b.left;
    const table = []; let prev = 0;
    for (const h of [0.2, 0.4, 0.6, 0.9, 1.2]) {
      const on = await run({ h }); const off = await run({ h, on: { jumpSlamSink: false } }); const far = await run({ h, far: true });
      if (!same(on, off) || on.hits.length !== 1 || on.hits[0][1] !== 2 || on.hits[0][2] !== 2 || on.deep < prev || on.deep <= 0 || on.added !== 1 || Math.abs(on.dip - on.drop * 0.2) > 1e-9 || on.rest
        || off.deep || off.added || far.hits.length || far.added !== 1 || Math.abs(far.deep - on.deep) > 1e-9) errors.push(`PBI-19b3 高さ ${h}m の沈みが違う ${JSON.stringify({ on, off, far })}`);
      prev = on.deep;
      table.push(`${h}m(落差 ${on.drop.toFixed(2)}) ${on.dip.toFixed(3)}/${on.deep.toFixed(3)}m 敵なし ${far.deep.toFixed(3)}`);
    }
    if (fromUrl !== '0.3,0.3') errors.push(`PBI-19b3 URL の slamSinkPerMeter が往復しない ${fromUrl}`);
    // スクショ: 1.2m で着地した tick（ON は一番深く沈んだところ）
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [true, false]) {
        const r = await run({ h: 1.2, shotAt: 0, on: { jumpSlamSink: on } });
        await shotLabel(p, `jumpSlamSink ${on ? 'ON' : 'OFF'}  1.2m 着地の tick 沈み ${(-r.rest).toFixed(3)}m`);
        await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-sink-${on ? 'on' : 'off'}-${w}.png`) });
      }
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    // ハンマー（衝撃波 ON）: 層 ON/OFF で振りの当たり・カメラの高さが毎 tick 同じ
    const hp = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    hp.on('pageerror', (e) => errors.push(`pageerror(slamSink hammer): ${e.message}`));
    const ham = [];
    for (const on of [1, 0]) {
      await hp.goto(`${pathToFileURL(html).href}?enemyAI=0&weapon=hammer&hammerShockwave=1&jump=1&jumpSlam=1&jumpSlamSink=${on}`);
      await hp.waitTicks(1);
      ham.push(await hp.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const tr = []; let n = 0; let lo = Infinity; const cam = window.__cameraView.camera;
        const f = () => { n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space'); lo = Math.min(lo, cam.position.y); tr.push([G.hits, cam.position.y.toFixed(5), window.__enemies.map((e) => e.root.position.x.toFixed(3)).join('/')].join()); if (n === 90) res({ hits: G.hits, lo, y0: Number(tr[0].split(',')[1]), tr: tr.join('|') }); else window.__smokeRaf(f); };
        window.__smokeRaf(f);
      })));
    }
    await hp.close();
    if (ham[0].tr !== ham[1].tr || !ham[0].hits || !(ham[0].lo < ham[0].y0 - 0.05)) errors.push(`PBI-19b3 ハンマーの振り・衝撃波の沈みが層 ON/OFF で違う ${JSON.stringify(ham.map((r) => [r.hits, r.lo, r.y0]))}`);
    console.log(`smoke: PBI-19b3 叩きつけの沈み（m/m 0.2。高さ: 目標/実測の最深）${table.join(' | ')} | ハンマー ON/OFF 毎 tick ${ham[0].tr === ham[1].tr ? '一致' : '差'}（当たり ${ham[0].hits} 衝撃波の沈み ${(ham[0].y0 - ham[0].lo).toFixed(3)}m）-> screenshots/smoke-jump-slam-sink-{on,off}-{960,390}.png`);
  });
  // PBI-19b2: 叩きつけの輪（層 jumpSlamRing）。同時押しで頂点から降り、当たりの半径（slamRadius）3 点で輪の外径の最大が ±0.05m。段差 0.9m の上では着地面の高さに出る。
  // 当たる敵がいない着地でも出る・ON/OFF で当たり（tick・数・ダメージ）と着地点が同じ・OFF で出ない・ハンマー（衝撃波 ON）の当たりと敵の位置・輪の半径は毎 tick 同じ。
  // 844x390 で全グループ全開の時、列のボタンとジャンプボタンの重なり（横 px）が 1.41px を超えない。ON/OFF のスクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamRing): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamRing): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpStep=1&jumpSlamRing=1`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => [window.__layers.isOn('jumpSlamRing'), new URLSearchParams(window.__urlState.query()).get('jumpSlamRing')].join());
    // at = 足元の位置、far = 敵を遠くへ、radius = slamRadius、shotAt = 着地から何 tick 後に止めて返すか（スクショ用）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamRing; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const tune = (id, v) => { const i = document.querySelector(`input[data-tuning="${id}"]`); i.value = v; i.dispatchEvent(new Event('input')); };
      window.__ringHome ??= E.map((e) => e.clone());
      tune('jumpHeight', 1.2); tune('slamRadius', o.radius ?? 2.1);
      for (const [k, v] of Object.entries({ hitFeedback: false, jumpSlamRing: true, ...o.on })) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.far) e.set(50 + i, 0, 50); else if (o.at) e.set(P.x + (i < 2 ? 1 - 2 * i : 50 + i), 0, P.z + (i < 2 ? 1.2 : 50)); else e.copy(window.__ringHome[i]); });
      const c = [j.lands, S.count]; let last = G.hits; let n = 0; let wide = 0; let seen = 0; const r = { land: 0, hits: [], at: '', ring: '' };
      const fire = (m) => { if (m === 1) { key(1, 'KeyF'); key(1, 'Space'); } if (m === 3) key(0, 'Space'); };
      const f = () => {
        n++;
        if (!r.land && j.lands > c[0]) { r.land = n; r.at = [P.x, P.y, P.z].map((v) => v.toFixed(3)).join(); r.ring = S.visible ? [S.last.x, S.last.y, S.last.z].map((v) => v.toFixed(3)).join() : ''; }
        if (G.hits !== last) { r.hits.push([n, G.hits - last, G.lastHitDamage]); last = G.hits; }
        wide = Math.max(wide, S.radius); if (S.visible) seen++;
        if (n === (o.shotAt !== undefined && r.land ? r.land + o.shotAt : 60)) { key(0, 'KeyF'); res({ ...r, wide, seen, max: S.last.radius, added: S.count - c[1], vis: S.visible, left: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const same = (a, b) => JSON.stringify(a.hits) === JSON.stringify(b.hits) && a.land === b.land && a.at === b.at && !a.left && !b.left;
    const table = [];
    for (const radius of [1, 2.1, 3.5]) {
      const on = await run({ radius }); const off = await run({ radius, on: { jumpSlamRing: false } }); const far = await run({ radius, far: true });
      if (!same(on, off) || !on.land || on.added !== 1 || Math.abs(on.wide - radius) > 0.05 || Math.abs(on.max - radius) > 1e-9 || on.ring !== on.at || on.vis || !on.seen
        || off.added || off.seen || off.wide || far.hits.length || far.added !== 1 || Math.abs(far.wide - radius) > 0.05) errors.push(`PBI-19b2 半径 ${radius}m の輪が違う ${JSON.stringify({ on, off, far })}`);
      table.push(`${radius}m→${on.wide.toFixed(3)}m（${on.seen}t 当たり ${on.hits.map((h) => h[1]).join() || 0} 敵なし ${far.wide.toFixed(3)}m）`);
    }
    // 段差 0.9m の上: 輪は着地面の高さ（0.9m）に出る
    const st = await run({ at: [0, 0.9, -6] }); const stOff = await run({ at: [0, 0.9, -6], on: { jumpSlamRing: false } });
    if (!same(st, stOff) || st.at !== '0.000,0.900,-6.000' || st.ring !== st.at || Math.abs(st.wide - 2.1) > 0.05 || stOff.added) errors.push(`PBI-19b2 段差の上の輪が違う ${JSON.stringify({ st, stOff })}`);
    if (fromUrl !== 'true,1') errors.push(`PBI-19b2 URL の jumpSlamRing が往復しない ${fromUrl}`);
    // スクショ: 半径 2.1m で着地から 8 tick（ON は広がりきった輪）。PBI-69: HUD の hits はページの累計なので、撮る前に読み込み直して 0 から数え、
    // 同じ tick の ON/OFF で HUD の hits = G.hits = この 1 回の当たり数 で、ON/OFF 一致を確かめる（S045 の 20/22 は前の run の累計の差だった）
    const shots = [];
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [true, false]) {
        await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpStep=1&jumpSlamRing=1`);
        await p.waitTicks(1);
        const r = await run({ shotAt: 8, on: { jumpSlamRing: on } });
        const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits }));
        const own = r.hits.reduce((a, x) => a + x[1], 0);
        shots.push({ w, on, land: r.land, hud: hud.text, total: hud.total, own });
        await shotLabel(p, `jumpSlamRing ${on ? 'ON' : 'OFF'}  着地 +8t 輪の外径 ${on ? r.wide.toFixed(2) : 0}m  当たり ${own}`);
        await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-ring-${on ? 'on' : 'off'}-${w}.png`) });
      }
    }
    for (let i = 0; i < shots.length; i += 2) {
      const [a, b] = [shots[i], shots[i + 1]];
      if ([a, b].some((s) => s.hud !== `hits: ${s.total}` || s.total !== s.own) || a.total !== b.total || a.land !== b.land || !a.own) errors.push(`PBI-69 19b2 ${a.w} の同 tick ON/OFF スクショで HUD の hits と当たり数が合わない ${JSON.stringify([a, b])}`);
    }
    const slamShots = shots.map((s) => `${s.w}${s.on ? 'ON' : 'OFF'} HUD ${s.hud.replace('hits: ', '')}/当たり ${s.own}`).join(' ');
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    // ハンマー（衝撃波 ON）: 層 ON/OFF で当たり・敵の位置・衝撃波の輪の半径が毎 tick 同じ
    const hp = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    hp.on('pageerror', (e) => errors.push(`pageerror(slamRing hammer): ${e.message}`));
    const ham = [];
    for (const on of [1, 0]) {
      await hp.goto(`${pathToFileURL(html).href}?enemyAI=0&weapon=hammer&hammerShockwave=1&jump=1&jumpSlam=1&jumpSlamRing=${on}`);
      await hp.waitTicks(1);
      ham.push(await hp.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const W = window.__shockwave; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const tr = []; let n = 0; let wide = 0;
        const f = () => { n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space'); wide = Math.max(wide, W.ringRadius); tr.push([G.hits, W.ringRadius.toFixed(4), W.pushes, window.__enemies.map((e) => e.root.position.x.toFixed(3)).join('/')].join()); if (n === 90) res({ hits: G.hits, wide, pushes: W.pushes, tr: tr.join('|') }); else window.__smokeRaf(f); };
        window.__smokeRaf(f);
      })));
    }
    await hp.close();
    if (ham[0].tr !== ham[1].tr || !ham[0].hits || !(ham[0].wide > 1)) errors.push(`PBI-19b2 ハンマーの振り・衝撃波が層 ON/OFF で違う ${JSON.stringify(ham.map((r) => [r.hits, r.wide, r.pushes]))}`);
    // 844x390 で全グループ全開: 列のボタンとジャンプボタンの重なり（横 px。縦も重なるものだけ）
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    const lp = await lightDraw(await ctx.newPage());
    lp.on('pageerror', (e) => errors.push(`pageerror(slamRing 844): ${e.message}`));
    await lp.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&jump=1&jumpVariable=1&defense=1&enemyAI=0&weapon=greatsword`);
    await lp.evaluate(() => new Promise((res) => window.__smokeRaf(res)));
    for (const id of ['weaponGroup', 'weaponExtraGroup', 'defenseGroup', 'laserGroup', 'jumpGroup', 'jumpSlamGroup', 'propGroup']) await lp.click(`button[data-option="${id}"]`);
    const ov = await lp.evaluate(() => {
      const j = document.querySelector('[data-option="jumpButton"]').getBoundingClientRect(); let mx = 0;
      for (const col of document.querySelectorAll('[data-panel^="layers"]')) {
        const c = col.getBoundingClientRect();
        for (const b of col.querySelectorAll('button')) { const r = b.getBoundingClientRect(); if (!r.width) continue; const ox = Math.min(r.right, j.right) - Math.max(r.left, j.left); const oy = Math.min(r.bottom, c.bottom, j.bottom) - Math.max(r.top, c.top, j.top); if (ox > 0 && oy > 0) mx = Math.max(mx, ox); }
      }
      const ring = document.querySelector('button[data-layer="jumpSlamRing"]');
      return { mx, ring: ring?.parentElement.dataset.panel, next: ring?.nextElementSibling?.dataset.layer, prev: ring?.previousElementSibling?.dataset.layer };
    });
    await ctx.close();
    if (ov.mx > 1.41 || ov.ring !== 'layersJumpSlam' || ov.prev !== 'jumpSlamSink' || ov.next !== 'jumpSlamTelegraph') errors.push(`PBI-19b2 844x390 の列とジャンプボタンの重なり・輪のボタンの位置が違う ${JSON.stringify(ov)}`);
    console.log(`smoke: PBI-19b2 叩きつけの輪（半径→外径の最大）${table.join(' | ')} | 段差の上 高さ ${st.ring.split(',')[1]}m 外径 ${st.wide.toFixed(3)}m | ハンマー ON/OFF 毎 tick ${ham[0].tr === ham[1].tr ? '一致' : '差'}（当たり ${ham[0].hits} 衝撃波 ${ham[0].wide.toFixed(2)}m） | 844x390 全開の重なり 横 ${ov.mx.toFixed(2)}px | 同 tick スクショ ${slamShots} -> screenshots/smoke-jump-slam-ring-{on,off}-{960,390}.png`);
  });
  // PBI-19b4: 叩きつけの予兆円（層 jumpSlamTelegraph）。同時押しで頂点から降りる間、円の半径が当たりの半径（slamRadius）3 点で ±0.05m、
  // 着地の直前の円の中心 = 実際の着地点（段差 0.9m の上でも着地面の高さ）。着地・被弾・武器切替・層 OFF の後は残らない。
  // ON/OFF で当たり（tick・数・ダメージ）と着地点が同じ・OFF で出ない。844x390 で全グループ全開の時、列のボタンとジャンプボタンの重なりが 1.41px を超えない。ON/OFF のスクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamTele): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamTele): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&jumpStep=1&jumpSlamTelegraph=1`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => [window.__layers.isOn('jumpSlamTelegraph'), new URLSearchParams(window.__urlState.query()).get('jumpSlamTelegraph')].join());
    // at = 足元の位置、radius = slamRadius、cut = 円が出て 2 tick 後に実行する式（被弾・武器切替・層 OFF）、shotAt = 円が出て何 tick 後に止めて返すか（スクショ用）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamTelegraph; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const tune = (id, v) => { const i = document.querySelector(`input[data-tuning="${id}"]`); i.value = v; i.dispatchEvent(new Event('input')); };
      window.__teleHome ??= E.map((e) => e.clone());
      j.reset(); // 前の run の落下（武器切替・被弾の後）を残さない
      tune('jumpHeight', 1.2); tune('slamRadius', o.radius ?? 2.1);
      for (const [k, v] of Object.entries({ hitFeedback: false, jumpSlamTelegraph: true, ...o.on })) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.at) e.set(P.x + (i < 2 ? 1 - 2 * i : 50 + i), 0, P.z + (i < 2 ? 1.2 : 50)); else e.copy(window.__teleHome[i]); });
      const c0 = j.lands; let last = G.hits; let n = 0; let first = 0; let lo = Infinity; let hi = 0; let seen = 0; let after = 0; let center = '';
      const r = { land: 0, hits: [], at: '', cut: -1 };
      const fire = (m) => { if (m === 1) { key(1, 'KeyF'); key(1, 'Space'); } if (m === 3) key(0, 'Space'); };
      const f = () => {
        n++;
        if (!r.land && j.lands > c0) { r.land = n; r.at = [P.x, P.y, P.z].map((v) => v.toFixed(3)).join(); }
        if (G.hits !== last) { r.hits.push([n, G.hits - last, G.lastHitDamage]); last = G.hits; }
        if (S.visible) { seen++; first ||= n; lo = Math.min(lo, S.radius); hi = Math.max(hi, S.radius); center = [S.last.x, S.last.y, S.last.z].map((v) => v.toFixed(3)).join(); }
        if (S.visible && (r.land || r.cut >= 0)) after++;
        if (o.cut && first && n === first + 2 && r.cut < 0) { r.cut = n; new Function(o.cut)(); }
        const end = o.shotAt !== undefined ? (first ? first + o.shotAt : 0) : r.land ? r.land + 3 : r.cut >= 0 ? r.cut + 3 : 0;
        if (n === end || n === 90) { key(0, 'KeyF'); res({ ...r, seen, lo: seen ? lo : 0, hi, center, after, vis: S.visible, slamming: j.slamming, left: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const same = (a, b) => JSON.stringify(a.hits) === JSON.stringify(b.hits) && a.land === b.land && a.at === b.at && !a.left && !b.left;
    const table = [];
    for (const radius of [1, 2.1, 3.5]) {
      const on = await run({ radius }); const off = await run({ radius, on: { jumpSlamTelegraph: false } });
      if (!same(on, off) || !on.land || !on.seen || Math.abs(on.lo - radius) > 0.05 || Math.abs(on.hi - radius) > 0.05 || on.center !== on.at || on.after || on.vis || off.seen) errors.push(`PBI-19b4 半径 ${radius}m の予兆円が違う ${JSON.stringify({ on, off })}`);
      table.push(`${radius}m→${on.lo.toFixed(3)}〜${on.hi.toFixed(3)}m（${on.seen}t 当たり ${on.hits.map((h) => h[1]).join() || 0}）`);
    }
    // 段差 0.9m の上: 円は着地面の高さ（0.9m）に出て、中心は着地点
    const st = await run({ at: [0, 0.9, -6] }); const stOff = await run({ at: [0, 0.9, -6], on: { jumpSlamTelegraph: false } });
    if (!same(st, stOff) || st.at !== '0.000,0.900,-6.000' || st.center !== st.at || Math.abs(st.hi - 2.1) > 0.05 || st.after || stOff.seen) errors.push(`PBI-19b4 段差の上の予兆円が違う ${JSON.stringify({ st, stOff })}`);
    // スクショ: 半径 2.1m で円が出て 1 tick（急降下の途中）
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [true, false]) {
        const r = await run({ shotAt: on ? 1 : undefined, on: { jumpSlamTelegraph: on } });
        if (on && !r.vis) errors.push(`PBI-19b4 スクショ ${w} で予兆円が見えない ${JSON.stringify(r)}`);
        await shotLabel(p, `jumpSlamTelegraph ${on ? 'ON  急降下中 円の半径 ' + r.hi.toFixed(2) + 'm' : 'OFF  着地 +3t'}`);
        await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-telegraph-${on ? 'on' : 'off'}-${w}.png`) });
      }
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.setViewportSize({ width: 960, height: 540 });
    // 急降下の途中の被弾・武器切替・層 OFF: その後 3 tick 円が出ない
    const cuts = [];
    for (const [name, src] of [['被弾', 'window.__hurt.hit({ x: 2, y: 0, z: 0 }, window.__gfl.tick)'], ['武器切替', 'document.querySelector(\'[data-option="weaponSwitch"]\').click()'], ['層 OFF', 'window.__layers.set("jumpSlamTelegraph", false)']]) {
      const r = await run({ cut: src });
      if (r.cut < 0 || r.after > 1 || r.vis) errors.push(`PBI-19b4 ${name}の後に予兆円が残る ${JSON.stringify(r)}`);
      cuts.push(`${name} ${r.vis || r.after > 1 ? '残る' : '消える'}`);
    }
    if (fromUrl !== 'true,1') errors.push(`PBI-19b4 URL の jumpSlamTelegraph が往復しない ${fromUrl}`);
    await p.close();
    // 844x390 で全グループ全開: 列のボタンとジャンプボタンの重なり（横 px。縦も重なるものだけ）
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    const lp = await lightDraw(await ctx.newPage());
    lp.on('pageerror', (e) => errors.push(`pageerror(slamTele 844): ${e.message}`));
    await lp.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&jump=1&jumpVariable=1&defense=1&enemyAI=0&weapon=greatsword`);
    await lp.evaluate(() => new Promise((res) => window.__smokeRaf(res)));
    for (const id of ['weaponGroup', 'weaponExtraGroup', 'defenseGroup', 'laserGroup', 'jumpGroup', 'jumpSlamGroup', 'propGroup']) await lp.click(`button[data-option="${id}"]`);
    const ov = await lp.evaluate(() => {
      const j = document.querySelector('[data-option="jumpButton"]').getBoundingClientRect(); let mx = 0; let laser = 0;
      for (const col of document.querySelectorAll('[data-panel^="layers"]')) {
        const c = col.getBoundingClientRect();
        for (const b of col.querySelectorAll('button')) { const r = b.getBoundingClientRect(); if (!r.width) continue; const ox = Math.min(r.right, j.right) - Math.max(r.left, j.left); const oy = Math.min(r.bottom, c.bottom, j.bottom) - Math.max(r.top, c.top, j.top); if (ox > 0 && oy > 0) { mx = Math.max(mx, ox); if (/laser/i.test(col.dataset.panel)) laser = Math.max(laser, ox); } }
      }
      const t = document.querySelector('button[data-layer="jumpSlamTelegraph"]');
      return { mx, laser, col: t?.parentElement.dataset.panel, next: t?.nextElementSibling?.dataset.layer, prev: t?.previousElementSibling?.dataset.layer };
    });
    await ctx.close();
    if (ov.mx > 1.41 || ov.col !== 'layersJumpSlam' || ov.prev !== 'jumpSlamRing' || ov.next !== 'padRumble') errors.push(`PBI-19b4 844x390 の列とジャンプボタンの重なり・予兆のボタンの位置が違う ${JSON.stringify(ov)}`);
    console.log(`smoke: PBI-19b4 叩きつけの予兆円（半径→円の半径 最小〜最大）${table.join(' | ')} | 段差の上 高さ ${st.center.split(',')[1]}m 中心=着地点 ${st.center === st.at ? '一致' : '差'} | ${cuts.join(' ')} | 844x390 全開の重なり 横 ${ov.mx.toFixed(2)}px（レーザー列 ${ov.laser.toFixed(2)}px） -> screenshots/smoke-jump-slam-telegraph-{on,off}-{960,390}.png`);
  });
  // PBI-08a1: 草の揺れ（層 propSway。既定 OFF。グループ「プロップ」）。tick 送り。剣の 1 振りで、刃の先端の円（外端半径）から 0/0.5/1/1.5/2/2.5m 外の輪（120 点）の最大角を表に出す
  // （遠いほど増えない・届く距離 1.5m 以上は 0。当たった振り/空振りの両方）。9 武器で、振りの範囲の角度の中の草は回転の向き（回らない武器は向いている方）へ倒れる。
  // 層 ON/OFF で当たり・敵の位置が毎 tick 一致（敵 AI ON）、OFF で草なし。URL の往復。ON/OFF のスクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propSway): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propSway): ${e.message}`));
    const DS = [0, 0.5, 1, 1.5, 2, 2.5];
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propSway=1&propSwayAngle=40&propSwayReach=2`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => ['propSwayAngle', 'propSwayReach'].map((k) => [Number(document.querySelector(`input[data-tuning="${k}"]`).value), new URLSearchParams(window.__urlState.query()).get(k)].join()).join('|'));
    if (fromUrl !== '40,40|2,2') errors.push(`PBI-08a1 URL の propSwayAngle/propSwayReach が往復しない ${fromUrl}`);
    // o.ring: 半径 0.25〜3.5m・48 方向の点で向きを見る / o.ds: 外端 + d の輪で最大角。o.far = 敵を遠くへ（空振り）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const S = window.__propSway; const P = window.__player.position; const pv = window.__player.swordPivot; const G = window.__gfl;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const tune = (id, v) => { const i = document.querySelector(`input[data-tuning="${id}"]`); i.value = v; i.dispatchEvent(new Event('input')); };
      tune('propSwayAngle', 50); tune('propSwayReach', 1.5);
      const E = window.__enemies.map((e) => e.root.position);
      window.__propHome ??= E.map((e) => e.clone());
      E.forEach((e, i) => { if (o.far) e.set(50 + i, 0, 50); else e.copy(window.__propHome[i]); });
      P.set(0, 0, 0);
      const m = window.__player.weaponModel; const outer = m.handleOffset + m.length; const pts = [];
      if (o.ring) for (let r = 0.25; r <= 3.51; r += 0.25) for (let k = 0; k < 48; k++) { const a = (k / 48) * Math.PI * 2; pts.push([r * Math.cos(a), -r * Math.sin(a)]); }
      else for (const d of o.ds) for (let k = 0; k < 120; k++) { const a = (k / 120) * Math.PI * 2; pts.push([(outer + d) * Math.cos(a), -(outer + d) * Math.sin(a)]); }
      S.setTest(pts); S.resetPeaks();
      let n = 0; let yaw = null; let y0 = 0; let dyaw = 0; let lo = 0; let hi = 0; const h0 = G.hits;
      const f = () => {
        n++;
        if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space');
        if (pv.visible) { if (yaw !== null) dyaw += Math.atan2(Math.sin(pv.rotation.y - yaw), Math.cos(pv.rotation.y - yaw)); else y0 = pv.rotation.y; yaw = pv.rotation.y; lo = Math.min(lo, dyaw); hi = Math.max(hi, dyaw); }
        if (n < 120) { window.__smokeRaf(f); return; }
        const fx = Math.cos(window.__player.facing); const fz = -Math.sin(window.__player.facing); const rot = Math.abs(dyaw) > 0.17;
        let sw = 0; let ok = 0;
        for (const u of S.tufts) {
          if (!u.pushes || Math.hypot(u.x, u.z) < m.handleOffset) continue;
          if (rot) { const a = Math.atan2(-u.z, u.x) - y0; if (![-2, -1, 0, 1, 2].some((k) => a + k * 2 * Math.PI > lo + 0.17 && a + k * 2 * Math.PI < hi - 0.17)) continue; }
          sw++;
          // 回る武器: 回転の向き（反時計回りなら x·dirZ − z·dirX < 0）。回らない武器: 向いている方と 45° 以内
          if (rot ? Math.sign(u.x * u.dirZ - u.z * u.dirX) === -Math.sign(dyaw) : u.dirX * fx + u.dirZ * fz > 0.7) ok++;
        }
        const peaks = o.ds ? o.ds.map((_, i) => Math.max(...S.tufts.slice(i * 120, i * 120 + 120).map((u) => u.peak))) : null;
        S.setTest(null);
        res({ sw, ok, turn: Math.round((dyaw * 180) / Math.PI), hits: G.hits - h0, peaks });
      };
      window.__smokeRaf(f);
    }), o);
    const hit = await run({ ds: DS }); const miss = await run({ ds: DS, far: true });
    const tab = DS.map((d, i) => `${d}m ${hit.peaks[i].toFixed(1)}/${miss.peaks[i].toFixed(1)}°`);
    const mono = (a) => a.every((v, i) => i === 0 || v <= a[i - 1] + 1e-9);
    if (!hit.hits || miss.hits || !mono(hit.peaks) || !mono(miss.peaks) || !(hit.peaks[0] > 45 && miss.peaks[0] > 45) || hit.peaks.slice(3).some((v) => v) || miss.peaks.slice(3).some((v) => v) || hit.peaks.some((v, i) => Math.abs(v - miss.peaks[i]) > 1e-9)) errors.push(`PBI-08a1 剣の軌跡からの距離と最大角が違う ${JSON.stringify({ hit, miss })}`);
    const dirs = [];
    for (const w of ['sword', 'greatsword', 'hammer', 'spear', 'twin', 'whip', 'magic', 'bow', 'laser']) {
      await p.goto(`${pathToFileURL(html).href}?weapon=${w}&enemyAI=0&propSway=1`);
      await p.waitTicks(1);
      const r = await run({ ring: true });
      if (!r.sw || r.ok !== r.sw) errors.push(`PBI-08a1 ${w} の草の倒れる向きが振りの向きと合わない ${JSON.stringify(r)}`);
      dirs.push(`${w} ${r.ok}/${r.sw}${r.turn ? `(${r.turn}°)` : ''}`);
    }
    // 層 ON/OFF: 敵 AI ON・剣で 2 振り。当たり・敵の位置が毎 tick 一致、OFF で草なし
    const tr = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&hitFeedback=1&hitReaction=1&propSway=${on}`);
      await p.waitTicks(1);
      tr.push(await p.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const S = window.__propSway; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const t = []; let n = 0; let bent = 0;
        const f = () => {
          n++; if (n === 1 || n === 50) key(1, 'Space'); if (n === 3 || n === 52) key(0, 'Space');
          bent = Math.max(bent, S.tufts.filter((u) => Math.abs(S.angleOf(u)) > 1).length);
          t.push([G.hits, window.__enemies.map((e) => `${e.root.position.x.toFixed(4)}/${e.root.position.z.toFixed(4)}`).join(';')].join());
          if (n === 120) res({ hits: G.hits, tr: t.join('|'), shown: S.visibleCount, bent }); else window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      })));
    }
    if (tr[0].tr !== tr[1].tr || !tr[0].hits || tr[0].shown !== 30 || !tr[0].bent || tr[1].shown || tr[1].bent) errors.push(`PBI-08a1 層 ON/OFF で当たり・敵の動きが違う、または OFF で草が出る ${JSON.stringify(tr.map((r) => [r.hits, r.shown, r.bent]))}`);
    // スクショ: 剣の振りの途中（14 tick 目）
    const swayShots = [];
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [1, 0]) {
        await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propSway=${on}`);
        await p.waitTicks(1);
        const b = await p.evaluate(() => new Promise((res) => {
          const S = window.__propSway; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
          let n = 0; const f = () => { n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space'); if (n === 14) res(S.tufts.filter((u) => Math.abs(S.angleOf(u)) > 1).length); else window.__smokeRaf(f); };
          window.__smokeRaf(f);
        }));
        if (on ? !b : b) errors.push(`PBI-08a1 ${w}x${h} 層 ${on ? 'ON で倒れた草がない' : 'OFF で草が倒れている'} ${b}`);
        // PBI-69: 同じ tick（14）の HUD の hits と G.hits（読み込み直後から数える）
        const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits }));
        swayShots.push({ w, on, hud: hud.text, total: hud.total });
        await shotLabel(p, `propSway ${on ? 'ON' : 'OFF'}  剣の振りの途中 倒れている草 ${b}  当たり ${hud.total}`);
        await p.screenshot({ path: resolve(root, `screenshots/smoke-prop-sway-${on ? 'on' : 'off'}-${w}.png`) });
      }
    }
    for (let i = 0; i < swayShots.length; i += 2) {
      const [a, b] = [swayShots[i], swayShots[i + 1]];
      if ([a, b].some((x) => x.hud !== `hits: ${x.total}`) || a.total !== b.total) errors.push(`PBI-69 08a1 ${a.w} の同 tick ON/OFF スクショで HUD の hits が合わない ${JSON.stringify([a, b])}`);
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    console.log(`smoke: PBI-69 08a1 同 tick スクショ ${swayShots.map((x) => `${x.w}${x.on ? 'ON' : 'OFF'} HUD ${x.hud.replace('hits: ', '')}/当たり ${x.total}`).join(' ')}`);
    console.log(`smoke: PBI-08a1 草の揺れ（強さ 50° 届く距離 1.5m。剣の外端からの距離: 当たり/空振りの最大角）${tab.join(' | ')}（当たり ${hit.hits}） | 向き 一致/範囲内 ${dirs.join(' ')} | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} 草 ${tr[0].shown}/${tr[1].shown} 倒れた最大 ${tr[0].bent}） | URL ${fromUrl} -> screenshots/smoke-prop-sway-{on,off}-{960,390}.png`);
  });
  // PBI-08a2: 吊り下げ物の揺れ（層 propHang。既定 OFF。グループ「プロップ」）。tick 送り。敵を遠くへ置いて剣の 1 振り（空振り）。
  // プレイヤーからの距離の輪（各 120 点）で、刃が当たる 5 点（刃の内側）と風圧だけの 5 点（刃の外）の最大振れ角・止まるまでの秒を表に出す
  // （当たり > 風圧、風圧は遠いほど増えない）。減衰 5 点で止まるまでの秒が減る。層 ON/OFF で当たり・敵の位置が毎 tick 一致（敵 AI ON）、OFF でランタンなし。
  // URL の往復。ON/OFF のスクショ 960x540・390x844（読み込み直して同じ tick）。PBI-08a4: 実際のジャンプの急降下・叩きつけ（跳ぶ高さ 5 点）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propHang): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propHang): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propHang=1&propHangAmp=1.5&propHangDamping=2.5`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => ['propHangAmp', 'propHangDamping'].map((k) => [Number(document.querySelector(`input[data-tuning="${k}"]`).value), new URLSearchParams(window.__urlState.query()).get(k)].join()).join('|'));
    if (fromUrl !== '1.5,1.5|2.5,2.5') errors.push(`PBI-08a2 URL の propHangAmp/propHangDamping が往復しない ${fromUrl}`);
    // o.rs: プレイヤーからの半径 (m) の輪 120 点ずつ。剣の 1 振り（敵は遠く）の後、全部止まるまで（上限 o.max tick）進める
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const H = window.__propHang; const G = window.__gfl;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const tune = (id, v) => { const i = document.querySelector(`input[data-tuning="${id}"]`); i.value = v; i.dispatchEvent(new Event('input')); };
      tune('propHangAmp', 1); tune('propHangDamping', o.damping);
      window.__enemies.forEach((e, i) => e.root.position.set(50 + i, 0, 50));
      window.__player.position.set(0, 0, 0);
      const pts = [];
      for (const r of o.rs) for (let k = 0; k < 120; k++) { const a = (k / 120) * Math.PI * 2; pts.push([r * Math.cos(a), -r * Math.sin(a)]); }
      H.setTest(pts); H.resetPeaks();
      let n = 0; const h0 = G.hits;
      const f = () => {
        n++;
        if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space');
        if (n < 10 || (n < o.max && H.lanterns.some((l) => l.moving))) { window.__smokeRaf(f); return; }
        const rows = o.rs.map((_, i) => {
          const ls = H.lanterns.slice(i * 120, i * 120 + 120).filter((l) => l.pushes);
          return { peak: Math.max(0, ...ls.map((l) => l.peak)), stop: Math.max(0, ...ls.map((l) => l.stopSec)), n: ls.length, still: ls.filter((l) => l.moving || l.stopSec < 0).length };
        });
        H.setTest(null);
        res({ rows, ticks: n, hits: G.hits - h0 });
      };
      window.__smokeRaf(f);
    }), o);
    const RH = [0.9, 1.2, 1.5, 1.8, 2.05]; const RW = [2.4, 2.65, 2.9, 3.15, 3.4];
    const t = await run({ rs: [...RH, ...RW], damping: 1.6, max: 900 });
    const hitR = t.rows.slice(0, 5); const windR = t.rows.slice(5);
    const nonInc = (a) => a.every((v, i) => i === 0 || v <= a[i - 1] + 1e-9);
    if (t.hits || t.rows.some((r) => !r.n || r.still) || hitR.some((r) => r.peak < 30) || windR.some((r) => !(r.peak > 0 && r.peak < Math.min(...hitR.map((h) => h.peak)) / 2)) || !nonInc(windR.map((r) => r.peak)) || !nonInc(windR.map((r) => r.stop)) || Math.max(...windR.map((r) => r.stop)) >= Math.min(...hitR.map((r) => r.stop))) errors.push(`PBI-08a2 当たり/風圧の最大振れ角・止まるまでの秒が違う ${JSON.stringify(t)}`);
    const tab = [...RH.map((r, i) => `当たり ${r}m ${hitR[i].peak.toFixed(1)}°/${hitR[i].stop.toFixed(2)}s`), ...RW.map((r, i) => `風圧 ${r}m ${windR[i].peak.toFixed(1)}°/${windR[i].stop.toFixed(2)}s`)];
    const DAMP = [0.8, 1.6, 2.4, 3.2, 4.0]; const dstop = [];
    for (const damping of DAMP) {
      const d = await run({ rs: [1.5], damping, max: 1200 });
      if (d.rows[0].still) errors.push(`PBI-08a2 減衰 ${damping} で止まらない ${JSON.stringify(d)}`);
      dstop.push(d.rows[0].stop);
    }
    if (!dstop.every((v, i) => i === 0 || v < dstop[i - 1])) errors.push(`PBI-08a2 減衰と止まるまでの秒が単調でない ${dstop}`);
    // PBI-08a3: 高さ差。剣の 1 振り（半径 1.5m の輪 = 刃が当たる距離）で、ランタンの高さを刃の高さから dh ずらした輪 5 つの最大振れ角。
    // 地上の振り（ランタンは刃の上）と、ジャンプ中の振り（ジャンプは振りの途中に始められないので、プレイヤーを最高点 JUMP.height に置いたまま振る。ランタンは刃の下）。
    // ジャンプ中は静止したランタンの高さの輪も足す（実際の配置: 刃との差 0.86m）。読み込み直して 1 回ずつ
    const DH = [0, 0.4, 0.8, 1.2, 1.6]; const hgt = {};
    for (const jump of [0, 1]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propHang=1`);
      await p.waitTicks(1);
      hgt[jump] = await p.evaluate(({ DH, jump }) => new Promise((res) => {
        const H = window.__propHang; const P = window.__player;
        const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        window.__enemies.forEach((e, i) => e.root.position.set(50 + i, 0, 50));
        const hy = jump ? Number(document.querySelector('input[data-tuning="jumpHeight"]').value) : 0;
        P.position.set(0, 0, 0); // 高さは毎 tick の頭で置く（読み込み前から浮かせると落下中になり振れない）
        const by = hy + P.swordPivot.position.y; const r = 1.5; const rings = jump ? [...DH.map((d) => by - d), null] : DH.map((d) => by + d);
        const pts = [];
        for (const y of rings) for (let k = 0; k < 120; k++) { const a = (k / 120) * Math.PI * 2; pts.push(y === null ? [r * Math.cos(a), -r * Math.sin(a)] : [r * Math.cos(a), -r * Math.sin(a), y]); }
        H.setTest(pts); H.resetPeaks();
        let n = 0;
        const f = () => {
          n++; P.position.y = hy;
          if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space');
          if (n < 10 || (n < 900 && H.lanterns.some((l) => l.moving))) { window.__smokeRaf(f); return; }
          const peaks = rings.map((_, i) => Math.max(0, ...H.lanterns.slice(i * 120, i * 120 + 120).map((l) => l.peak)));
          const restY = H.lanterns[H.lanterns.length - 1].y;
          H.setTest(null);
          res({ peaks, by, restY });
        };
        window.__smokeRaf(f);
      }), { DH, jump });
    }
    const gH = hgt[0].peaks; const jH = hgt[1].peaks.slice(0, 5); const jRest = hgt[1].peaks[5];
    if (gH[0] !== hitR[2].peak || !nonInc(gH) || !nonInc(jH) || !(gH[4] < gH[0]) || !(jH[4] < jH[0]) || !(jRest < hitR[2].peak)) errors.push(`PBI-08a3 高さ差の最大振れ角が違う（地上 dh0 = 08a2 の 1.5m ${hitR[2].peak}、高さ差に単調減、ジャンプ中の静止ランタン < 地上）${JSON.stringify(hgt)}`);
    const htab = `地上 ${DH.map((d, i) => `${d}m ${gH[i].toFixed(1)}°`).join(' ')} | ジャンプ中 ${DH.map((d, i) => `${d}m ${jH[i].toFixed(1)}°`).join(' ')} 静止ランタン(差 ${(hgt[1].by - hgt[1].restY).toFixed(2)}m) ${jRest.toFixed(1)}°`;
    // PBI-08a4: 実際のジャンプの急降下・叩きつけ（?jump=1&jumpSlam=1&propHang=1。跳ぶ高さを変えるため jumpVariable=1）。ジャンプを 1/3/5/8/40 tick 押し、
    // 踏み切りの次の tick に攻撃（同時押しの猶予で頂点から急降下）。半径 1.5m・静止したランタンの高さの輪（120 点）で、急降下中だけ／着地の叩きつけだけの最大振れ角。
    // 地上の振り（08a3 の地上 dh0 = 08a2 の 1.5m）との差を出す。急降下は高さによらず > 0、叩きつけは落差に単調増・地上以上（PBI-08a5 叩きつけの風圧。S050 は地上より小さかった）
    const HOLD = [1, 3, 5, 8, 40]; const slamT = [];
    for (const hold of HOLD) {
      const row = { hold };
      for (const only of ['descent', 'impact']) {
        await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jump=1&jumpVariable=1&jumpSlam=1&propHang=1`);
        await p.waitTicks(1);
        Object.assign(row, await p.evaluate(({ hold, only }) => new Promise((res) => {
          const H = window.__propHang; const P = window.__player; const j = window.__jump;
          const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
          window.__enemies.forEach((e, i) => e.root.position.set(50 + i, 0, 50));
          P.position.set(0, 0, 0);
          const pts = []; for (let k = 0; k < 120; k++) { const a = (k / 120) * Math.PI * 2; pts.push([1.5 * Math.cos(a), -1.5 * Math.sin(a)]); }
          H.setTest(pts); H.resetPeaks(); H.only = only;
          let n = 0, top = 0; const s0 = j.slams, l0 = j.lands;
          const f = () => {
            n++;
            if (n === 1) key(1, 'KeyF'); if (n === 1 + hold) key(0, 'KeyF'); if (n === 2) key(1, 'Space'); if (n === 4) key(0, 'Space');
            top = Math.max(top, P.position.y);
            if (n < 60 || (n < 900 && H.lanterns.some((l) => l.moving))) { window.__smokeRaf(f); return; }
            const peak = Math.max(0, ...H.lanterns.map((l) => l.peak));
            H.only = ''; H.setTest(null);
            res({ top, [only]: peak, slams: (j.slams - s0) * 10 + (j.lands - l0) });
          };
          window.__smokeRaf(f);
        }), { hold, only }));
      }
      slamT.push(row);
    }
    const g0 = hitR[2].peak;
    if (slamT.some((r) => r.slams !== 11 || !(r.descent > 0) || !(r.impact > 0) || !(r.impact >= g0)) || !slamT.every((r, i) => i === 0 || (r.top > slamT[i - 1].top && r.impact > slamT[i - 1].impact))) errors.push(`PBI-08a4/08a5 急降下・叩きつけの最大振れ角が違う（急降下 1 回・着地 1 回、急降下 > 0、叩きつけは高さに単調増で地上 ${g0} 以上）${JSON.stringify(slamT)}`);
    const stab = `地上 ${g0.toFixed(1)}° | ${slamT.map((r) => `${r.hold}t 高さ ${r.top.toFixed(2)}m 急降下 ${r.descent.toFixed(1)}°(${(r.descent - g0) >= 0 ? '+' : ''}${(r.descent - g0).toFixed(1)}) 着地 ${r.impact.toFixed(1)}°(${(r.impact - g0).toFixed(1)})`).join(' ')}`;
    // 層 ON/OFF: 敵 AI ON・剣で 2 振り。当たり・敵の位置が毎 tick 一致、OFF でランタンなし
    const tr = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&hitFeedback=1&hitReaction=1&propHang=${on}`);
      await p.waitTicks(1);
      tr.push(await p.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const H = window.__propHang; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const t = []; let n = 0; let swung = 0;
        const f = () => {
          n++; if (n === 1 || n === 50) key(1, 'Space'); if (n === 3 || n === 52) key(0, 'Space');
          swung = Math.max(swung, H.lanterns.filter((l) => H.angleOf(l) > 1).length);
          t.push([G.hits, window.__enemies.map((e) => `${e.root.position.x.toFixed(4)}/${e.root.position.z.toFixed(4)}`).join(';')].join());
          if (n === 120) res({ hits: G.hits, tr: t.join('|'), shown: H.visibleCount, swung }); else window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      })));
    }
    if (tr[0].tr !== tr[1].tr || !tr[0].hits || tr[0].shown !== 6 || !tr[0].swung || tr[1].shown || tr[1].swung) errors.push(`PBI-08a2 層 ON/OFF で当たり・敵の動きが違う、または OFF で吊り下げ物が出る ${JSON.stringify(tr.map((r) => [r.hits, r.shown, r.swung]))}`);
    // スクショ: 剣の振りの途中（14 tick 目）。読み込み直して同じ tick
    const shots = [];
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [1, 0]) {
        await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propHang=${on}`);
        await p.waitTicks(1);
        const b = await p.evaluate(() => new Promise((res) => {
          const H = window.__propHang; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
          let n = 0; const f = () => { n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space'); if (n === 14) res(H.lanterns.filter((l) => H.angleOf(l) > 1).length); else window.__smokeRaf(f); };
          window.__smokeRaf(f);
        }));
        if (on ? !b : b) errors.push(`PBI-08a2 ${w}x${h} 層 ${on ? 'ON で揺れているランタンがない' : 'OFF でランタンが揺れている'} ${b}`);
        const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits, tick: window.__gfl.tick }));
        shots.push({ w, on, hud: hud.text, total: hud.total, tick: hud.tick });
        await shotLabel(p, `propHang ${on ? 'ON' : 'OFF'}  剣の振りの途中 揺れているランタン ${b}  当たり ${hud.total}`);
        await p.screenshot({ path: resolve(root, `screenshots/smoke-prop-hang-${on ? 'on' : 'off'}-${w}.png`) });
      }
    }
    for (let i = 0; i < shots.length; i += 2) {
      const [a, b] = [shots[i], shots[i + 1]];
      if ([a, b].some((x) => x.hud !== `hits: ${x.total}`) || a.total !== b.total || a.tick !== b.tick) errors.push(`PBI-08a2 ${a.w} の同 tick ON/OFF スクショで HUD の hits・tick が合わない ${JSON.stringify([a, b])}`);
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    console.log(`smoke: PBI-08a2 吊り下げ物の揺れ（倍率 1・減衰 1.6。プレイヤーからの距離: 最大振れ角/止まるまで）${tab.join(' | ')} | 減衰 ${DAMP.map((d, i) => `${d}→${dstop[i].toFixed(2)}s`).join(' ')} | 08a3 高さ差（1.5m）${htab} | 08a4/08a5 実ジャンプ（1.5m・静止ランタンの高さ）${stab} | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} ランタン ${tr[0].shown}/${tr[1].shown} 揺れた最大 ${tr[0].swung}） | 同 tick スクショ ${shots.map((x) => `${x.w}${x.on ? 'ON' : 'OFF'} t${x.tick} 当たり ${x.total}`).join(' ')} | URL ${fromUrl} -> screenshots/smoke-prop-hang-{on,off}-{960,390}.png`);
  });
  // PBI-08b1: 樽が転がる（層 propRoll。既定 OFF。グループ「プロップ」）。tick 送り。敵を遠くへ置いて 1 振り（空振り）。
  // 剣・大剣・ハンマー × 摩擦 5 点（試験用の点に摩擦を持たせ 1 振りでまとめて測る）で、押された点の移動距離・止まるまでの秒を表に出す
  // （摩擦に対して単調に減り、武器の当たりの強さの順）。動いた向きが押した向き（刃の動く向き）と一致、剣は全点が同じ回り。
  // 層 ON/OFF で当たり・敵とプレイヤーの位置が毎 tick 一致（敵 AI ON）、OFF で樽なし。URL の往復。ON/OFF のスクショ 390x844（読み込み直して同じ tick）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propRoll): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propRoll): ${e.message}`));
    const MU = [0.3, 0.6, 0.9, 1.2, 1.5]; const WEAPONS = ['sword', 'greatsword', 'hammer'];
    let fromUrl = '';
    const tab = {};
    for (const weapon of WEAPONS) {
      const q = weapon === 'sword' ? '&propRollPush=1.5&propRollFriction=0.9' : '';
      await p.goto(`${pathToFileURL(html).href}?weapon=${weapon}&enemyAI=0&propRoll=1${q}`);
      await p.waitTicks(1);
      if (q) fromUrl = await p.evaluate(() => ['propRollPush', 'propRollFriction'].map((k) => [Number(document.querySelector(`input[data-tuning="${k}"]`).value), new URLSearchParams(window.__urlState.query()).get(k)].join()).join('|'));
      tab[weapon] = await p.evaluate((MU) => new Promise((res) => {
        const R = window.__propRoll; const G = window.__gfl;
        const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const i = document.querySelector('input[data-tuning="propRollPush"]'); i.value = 1; i.dispatchEvent(new Event('input'));
        window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
        window.__player.position.set(0, 0, 0);
        const pts = []; const N = 72; const RS = [0.8, 1.2, 1.6];
        for (const mu of MU) for (const r of RS) for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2; pts.push([r * Math.cos(a), -r * Math.sin(a), mu]); }
        R.setTest(pts); R.resetPeaks();
        let n = 0; const h0 = G.hits;
        const f = () => {
          n++;
          if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space');
          if (n < 90 || (n < 600 && R.barrels.some((b) => b.moving))) { window.__smokeRaf(f); return; }
          const per = RS.length * N;
          let dirOk = 0; let dirN = 0; const turn = new Set();
          const rows = MU.map((_, g) => {
            const bs = R.barrels.slice(g * per, g * per + per).filter((b) => b.pushes);
            for (const b of bs) {
              const d = R.movedOf(b); const ux = (b.x - b.x0) / d; const uz = (b.z - b.z0) / d;
              dirN++; if (ux * b.dirX + uz * b.dirZ > 0.999) dirOk++;
              turn.add(Math.sign(b.x0 * uz - b.z0 * ux));
            }
            const ds = bs.map((b) => R.movedOf(b)); const ts = bs.map((b) => b.stopSec);
            return { n: bs.length, d: Math.max(0, ...ds), dMin: Math.min(...ds), t: Math.max(0, ...ts), still: bs.filter((b) => b.moving || b.stopSec < 0).length, multi: bs.filter((b) => b.pushes > 1).length };
          });
          R.setTest(null);
          res({ rows, ticks: n, hits: G.hits - h0, dirOk, dirN, turn: [...turn].join('/') });
        };
        window.__smokeRaf(f);
      }), MU);
    }
    if (fromUrl !== '1.5,1.5|0.9,0.9') errors.push(`PBI-08b1 URL の propRollPush/propRollFriction が往復しない ${fromUrl}`);
    const dec = (a) => a.every((v, i) => i === 0 || v < a[i - 1]);
    for (const w of WEAPONS) {
      const t = tab[w];
      if (t.hits || t.rows.some((r) => !r.n || r.still || r.multi || r.d - r.dMin > 0.02) || !dec(t.rows.map((r) => r.d)) || !dec(t.rows.map((r) => r.t)) || t.dirOk !== t.dirN || (w === 'sword' && t.turn.split('/').length !== 1)) errors.push(`PBI-08b1 ${w} の移動距離・止まるまでの秒・向きが違う ${JSON.stringify(t)}`);
    }
    for (let g = 0; g < MU.length; g++) if (!(tab.sword.rows[g].d < tab.greatsword.rows[g].d && tab.greatsword.rows[g].d < tab.hammer.rows[g].d)) errors.push(`PBI-08b1 摩擦 ${MU[g]} で武器の強さの順に遠くへ行かない`);
    // 層 ON/OFF: 敵 AI ON・剣で 2 振り。当たり・敵とプレイヤーの位置が毎 tick 一致、OFF で樽なし
    const tr = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&hitFeedback=1&hitReaction=1&propRoll=${on}`);
      await p.waitTicks(1);
      tr.push(await p.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const t = []; let n = 0;
        const f = () => {
          n++; if (n === 1 || n === 50) key(1, 'Space'); if (n === 3 || n === 52) key(0, 'Space');
          const pl = window.__player.position;
          t.push([G.hits, `${pl.x.toFixed(4)}/${pl.z.toFixed(4)}`, window.__enemies.map((e) => `${e.root.position.x.toFixed(4)}/${e.root.position.z.toFixed(4)}`).join(';')].join());
          if (n === 120) res({ hits: G.hits, tr: t.join('|'), shown: R.visibleCount, moved: R.barrels.filter((b) => R.movedOf(b) > 0.01).length }); else window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      })));
    }
    if (tr[0].tr !== tr[1].tr || !tr[0].hits || tr[0].shown !== 6 || !tr[0].moved || tr[1].shown || tr[1].moved) errors.push(`PBI-08b1 層 ON/OFF で当たり・敵とプレイヤーの動きが違う、または OFF で樽が出る ${JSON.stringify(tr.map((r) => [r.hits, r.shown, r.moved]))}`);
    // スクショ 390x844: 剣の振りの後（24 tick 目）。読み込み直して同じ tick
    const shots = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=${on}`);
      await p.waitTicks(1);
      const b = await p.evaluate(() => new Promise((res) => {
        const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        let n = 0; const f = () => { n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space'); if (n === 24) res(R.barrels.filter((b) => b.moving).length); else window.__smokeRaf(f); };
        window.__smokeRaf(f);
      }));
      if (on ? !b : b) errors.push(`PBI-08b1 390x844 層 ${on ? 'ON で動いている樽がない' : 'OFF で樽が動いている'} ${b}`);
      const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits, tick: window.__gfl.tick }));
      shots.push({ on, hud: hud.text, total: hud.total, tick: hud.tick });
      await shotLabel(p, `propRoll ${on ? 'ON' : 'OFF'}  剣の振りの後 動いている樽 ${b}  当たり ${hud.total}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-prop-roll-${on ? 'on' : 'off'}-390.png`) });
    }
    if (shots.some((x) => x.hud !== `hits: ${x.total}`) || shots[0].total !== shots[1].total || shots[0].tick !== shots[1].tick) errors.push(`PBI-08b1 390 の同 tick ON/OFF スクショで HUD の hits・tick が合わない ${JSON.stringify(shots)}`);
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    const row = (w) => MU.map((mu, g) => `${mu}→${tab[w].rows[g].d.toFixed(2)}m/${tab[w].rows[g].t.toFixed(2)}s`).join(' ');
    console.log(`smoke: PBI-08b1 樽が転がる（倍率 1。摩擦→移動距離/止まるまで）${WEAPONS.map((w) => `${w} ${row(w)}（押した点 ${tab[w].rows[0].n}）`).join(' | ')} | 向き 一致 ${WEAPONS.map((w) => `${tab[w].dirOk}/${tab[w].dirN}`).join(' ')} 剣の回り ${tab.sword.turn} | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} 樽 ${tr[0].shown}/${tr[1].shown} 動いた ${tr[0].moved}/${tr[1].moved}） | 同 tick スクショ ${shots.map((x) => `390${x.on ? 'ON' : 'OFF'} t${x.tick} 当たり ${x.total}`).join(' ')} | URL ${fromUrl} -> screenshots/smoke-prop-roll-{on,off}-390.png`);
  });
  // PBI-08b3: 樽の押し合いと場の端（層 propRoll）。tick 送り・390x844。
  // (1) 当て試験（敵 AI OFF・段差 ON）: 試験用の点を場の端・角・段差・プレイヤー・敵・他の点へ打ち出し、毎 tick の重なり（めり込み）の最大と場の外の数を測る（端・段差・相手に届いたことも見る）。
  // (2) 3 武器 × 押す強さ 5 点（点ごとの倍率。試験用の点は押し合わない = 転がりだけ）で 1 振りの移動距離が単調に増える。
  // (3) 敵 AI ON・被弾 ON・段差 ON: 樽を敵・プレイヤー・端へ打ち出し、プレイヤーを歩かせて 5 振り。層 ON/OFF で当たり・被弾・HP・ダメージが毎 tick 一致、
  //     敵・プレイヤーの位置のずれの最大を表に出す（一方向の押し合いなので 0）。ON の毎 tick の重なりの最大。ON/OFF のスクショ 390x844（読み込み直して同じ tick）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propPush): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propPush): ${e.message}`));
    const SLACK = 0.0001 + 1e-9; // PROP_ROLL.squeezeSlack（挟まれた物を逃がす前に許す重なり）
    const mm = (v) => (v > 0 ? `${(v * 1000).toFixed(3)}mm` : '0');
    // (1) 当て試験
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jumpStep=1&propRoll=1`);
    await p.waitTicks(1);
    const hit = await p.evaluate(() => new Promise((res) => {
      const R = window.__propRoll;
      window.__enemies.forEach((e, k) => e.root.position.set(k ? 50 + k : 5, 0, k ? 50 : 5));
      window.__player.position.set(0, 0, 0);
      // [x, z, vx, vz]: 端 +x・端 +z・角・段差の正面・段差の横・正面衝突 2・プレイヤーへ・敵へ・玉突き 3
      const P = [[12, 0, 10, 0], [0, 12, 0, 10], [-12, -12, -10, -10], [0, -2.5, 0, -8], [3.5, -6, -8, 0], [-4, 3, 6, 0], [-2, 3, -6, 0], [2.5, 0, -6, 0], [5, 2.5, 0, 6], [-6, -2.6, 0, 8], [-6, -1.4, 0, 0], [-6, -0.8, 0, 0]];
      R.setTest(P.map(([x, z]) => [x, z]), true);
      P.forEach(([, , vx, vz], i) => { const b = R.barrels[i]; b.vx = vx; b.vz = vz; b.moving = !!(vx || vz); });
      const mx = { bb: -9, be: -9, bp: -9, edge: -9, step: -9 }; let out = 0, inStep = 0, n = 0;
      const f = () => {
        n++;
        const o = R.overlaps();
        for (const k of Object.keys(mx)) mx[k] = Math.max(mx[k], o[k]);
        out += o.out; inStep += o.inStep;
        if (n < 240) { window.__smokeRaf(f); return; }
        const moved = R.barrels.filter((b) => R.movedOf(b) > 0.01).length; const still = R.barrels.filter((b) => b.moving).length;
        R.setTest(null);
        res({ mx, out, inStep, moved, still, n: P.length });
      };
      window.__smokeRaf(f);
    }));
    // 届いた（隙間 5mm 以内）こと・重なり ≤ SLACK・場の外 0・段差の中 0・全部動いて止まった
    if (['bb', 'be', 'bp', 'edge', 'step'].some((k) => hit.mx[k] < -0.005 || hit.mx[k] > SLACK) || hit.out || hit.inStep || hit.moved !== hit.n || hit.still) errors.push(`PBI-08b3 当て試験の重なり・場の端・段差が違う ${JSON.stringify(hit)}`);
    // (2) 3 武器 × 押す強さ 5 点
    const PUSH = [0.4, 0.7, 1, 1.3, 1.6]; const WEAPONS = ['sword', 'greatsword', 'hammer'];
    const push = {};
    for (const weapon of WEAPONS) {
      await p.goto(`${pathToFileURL(html).href}?weapon=${weapon}&enemyAI=0&propRoll=1`);
      await p.waitTicks(1);
      push[weapon] = await p.evaluate((PUSH) => new Promise((res) => {
        const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50)); window.__player.position.set(0, 0, 0);
        const pts = []; const N = 72; const RS = [0.8, 1.2, 1.6];
        for (const s of PUSH) for (const r of RS) for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2; pts.push([r * Math.cos(a), -r * Math.sin(a), undefined, 0, s]); }
        R.setTest(pts); R.resetPeaks();
        let n = 0;
        const f = () => {
          n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space');
          if (n < 90 || (n < 900 && R.barrels.some((b) => b.moving))) { window.__smokeRaf(f); return; }
          const per = RS.length * N;
          const rows = PUSH.map((_, g) => { const bs = R.barrels.slice(g * per, g * per + per).filter((b) => b.pushes); return { n: bs.length, d: Math.max(0, ...bs.map((b) => R.movedOf(b))), still: bs.filter((b) => b.moving).length }; });
          R.setTest(null); res(rows);
        };
        window.__smokeRaf(f);
      }), PUSH);
      const r = push[weapon];
      if (r.some((x) => !x.n || x.still) || !r.every((x, i) => i === 0 || x.d > r[i - 1].d)) errors.push(`PBI-08b3 ${weapon} の押す強さ→移動距離が単調でない ${JSON.stringify(r)}`);
    }
    // (3) 敵 AI ON で層 ON/OFF（読み込み直して同じ tick でスクショ）
    const tr = []; const TICKS = 300;
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&hitFeedback=1&hitReaction=1&playerHurt=1&jumpStep=1&propRoll=${on}`);
      await p.waitTicks(1);
      tr.push(await p.evaluate((TICKS) => new Promise((res) => {
        const G = window.__gfl; const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const t = []; const pos = []; let n = 0; const mx = { bb: -9, be: -9, bp: -9 }; let out = 0; let touch = 0;
        const f = () => {
          n++;
          if (n === 1) {
            const bs = R.barrels; const kick = (b, x, z, s) => { const dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz); b.vx = (dx / d) * s; b.vz = (dz / d) * s; b.moving = true; };
            const e5 = window.__enemies[5].root.position;
            kick(bs[0], 20, 0, 12); kick(bs[1], -1.5, -6, 8); kick(bs[2], bs[3].x, bs[3].z, 7); kick(bs[3], bs[2].x, bs[2].z, 7); kick(bs[4], 0, 0, 6); kick(bs[5], e5.x, e5.z, 6);
          }
          for (const s of [1, 60, 170, 230, 290]) { if (n === s) key(1, 'Space'); if (n === s + 2) key(0, 'Space'); }
          if (n === 30) key(1, 'KeyS'); if (n === 90) key(0, 'KeyS'); if (n === 100) key(1, 'KeyD'); if (n === 160) key(0, 'KeyD');
          const o = R.overlaps();
          for (const k of Object.keys(mx)) mx[k] = Math.max(mx[k], o[k]);
          out += o.out; if (o.be > -0.005 || o.bp > -0.005) touch++;
          const pl = window.__player.position;
          t.push([G.hits, G.playerHits, G.hp, G.lastHitDamage, G.hurtCount].join());
          pos.push([pl.x, pl.z, ...window.__enemies.flatMap((e) => [e.root.position.x, e.root.position.z])]);
          if (n === TICKS) res({ tr: t.join('|'), pos, mx, out, touch, hits: G.hits, ph: G.playerHits, shown: R.visibleCount, moved: R.barrels.filter((b) => R.movedOf(b) > 0.01).length }); else window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      }), TICKS));
      const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits, tick: window.__gfl.tick }));
      tr[tr.length - 1].shot = { hud: hud.text, total: hud.total, tick: hud.tick };
      await shotLabel(p, `propRoll ${on ? 'ON' : 'OFF'}  押し合い t${hud.tick}  当たり ${hud.total}  動いた樽 ${tr[tr.length - 1].moved}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-prop-push-${on ? 'on' : 'off'}-390.png`) });
    }
    let dpos = 0; tr[0].pos.forEach((r, i) => r.forEach((v, k) => { dpos = Math.max(dpos, Math.abs(v - tr[1].pos[i][k])); }));
    const [on, off] = tr;
    if (on.tr !== off.tr || dpos > 1e-9 || !on.hits || !on.touch || on.out || Object.values(on.mx).some((v) => v > SLACK) || on.shown !== 6 || !on.moved || off.shown || off.moved) errors.push(`PBI-08b3 層 ON/OFF で当たり・被弾・位置が違う、または押し合いの重なり・場の外 ${JSON.stringify({ same: on.tr === off.tr, dpos, hits: on.hits, touch: on.touch, out: on.out, mx: on.mx, shown: [on.shown, off.shown], moved: [on.moved, off.moved] })}`);
    if (tr.some((x) => x.shot.hud !== `hits: ${x.shot.total}`) || on.shot.total !== off.shot.total || on.shot.tick !== off.shot.tick) errors.push(`PBI-08b3 390 の同 tick ON/OFF スクショで HUD の hits・tick が合わない ${JSON.stringify(tr.map((x) => x.shot))}`);
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    console.log(`smoke: PBI-08b3 樽の押し合いと場の端（めり込み最大 樽どうし/敵/プレイヤー）当て試験 ${mm(hit.mx.bb)}/${mm(hit.mx.be)}/${mm(hit.mx.bp)} 場の端 ${mm(hit.mx.edge)} 段差 ${mm(hit.mx.step)} 場の外 ${hit.out} 段差の中 ${hit.inStep}（${hit.n} 点） | 敵 AI ${mm(on.mx.bb)}/${mm(on.mx.be)}/${mm(on.mx.bp)} 場の外 ${on.out} 接触 ${on.touch} tick | 押す強さ ${PUSH.join('/')}→ ${WEAPONS.map((w) => `${w} ${push[w].map((x) => x.d.toFixed(2)).join('/')}m`).join(' | ')} | ON/OFF 毎 tick ${on.tr === off.tr ? '一致' : '差'}（当たり ${on.hits} 被弾 ${on.ph} 位置のずれ最大 ${dpos.toFixed(4)}m 樽 ${on.shown}/${off.shown} 動いた ${on.moved}/${off.moved}） | 同 tick スクショ ${tr.map((x, i) => `390${i ? 'OFF' : 'ON'} t${x.shot.tick} 当たり ${x.shot.total}`).join(' ')} -> screenshots/smoke-prop-push-{on,off}-390.png`);
  });
  // PBI-08b2: 木箱が壊れる（層 propBreak。層 propRoll の木箱に乗せる。既定 OFF）。tick 送り・390x844。
  // (1) 耐久 1〜5: 木箱の試験用の点（押さない）を 2 重の輪に置き D+1 振り。割れた点は全部 D 回目の当たりで割れ、割れない点は当たり < D
  // (2) 消える秒: 耐久 1 で場の木箱を 1 振りで割り、破片が全部消えるまでのシミュレーション秒を実測（PROP_BREAK.debrisLife）
  // (3) 敵 AI ON で層 ON/OFF の当たり・敵とプレイヤーの位置が毎 tick 一致 (4) 割れる瞬間のスクショ 390x844・960x540（読み込み直して同じ tick）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propBreak): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propBreak): ${e.message}`));
    const DUR = [1, 2, 3, 4, 5]; const GAP = 50;
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=1&propBreak=1&propBreakHits=4`);
    await p.waitTicks(1);
    const fromUrl = await p.evaluate(() => [Number(document.querySelector('input[data-tuning="propBreakHits"]').value), new URLSearchParams(window.__urlState.query()).get('propBreakHits')].join());
    if (fromUrl !== '4,4') errors.push(`PBI-08b2 URL の propBreakHits が往復しない ${fromUrl}`);
    const dur = await p.evaluate(([DUR, GAP]) => new Promise((res) => {
      const R = window.__propRoll; const G = window.__gfl; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
      const rows = []; let di = 0; let n = 0; const h0 = G.hits;
      const start = () => {
        const i = document.querySelector('input[data-tuning="propBreakHits"]'); i.value = DUR[di]; i.dispatchEvent(new Event('input'));
        window.__player.position.set(0, 0, 0);
        const pts = []; const N = 72;
        for (const r of [0.8, 1.2]) for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2; pts.push([r * Math.cos(a), -r * Math.sin(a), undefined, 1, 0]); }
        R.setTest(pts); n = 0;
      };
      start();
      const f = () => {
        n++; const D = DUR[di];
        for (let s = 0; s <= D; s++) { if (n === 1 + s * GAP) key(1, 'Space'); if (n === 3 + s * GAP) key(0, 'Space'); }
        if (n < (D + 1) * GAP + 20) { window.__smokeRaf(f); return; }
        const bs = R.barrels; const br = bs.filter((b) => b.broken);
        rows.push({ D, broken: br.length, at: [...new Set(br.map((b) => b.brokeAt))].join('/'), over: br.filter((b) => b.pushes !== D).length, under: bs.filter((b) => !b.broken && b.hits >= D).length, maxHit: Math.max(...bs.map((b) => b.hits)) });
        di++;
        if (di < DUR.length) { start(); window.__smokeRaf(f); } else { R.setTest(null); res({ rows, hits: G.hits - h0 }); }
      };
      window.__smokeRaf(f);
    }), [DUR, GAP]);
    for (const r of dur.rows) if (!r.broken || r.at !== String(r.D) || r.over || r.under || r.maxHit !== r.D) errors.push(`PBI-08b2 耐久 ${r.D} で割れる当たりの回数が違う ${JSON.stringify(r)}`);
    if (dur.hits) errors.push(`PBI-08b2 耐久の試験で敵に当たった ${dur.hits}`);
    // (2) 消える秒（場の木箱。耐久 1）
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=1&propBreak=1&propBreakHits=1`);
    await p.waitTicks(1);
    const life = await p.evaluate(() => new Promise((res) => {
      const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const crates = R.barrels.filter((b) => b.kind); const gone = crates.map(() => -1); let n = 0; let top = 0; let peak = 0;
      const f = () => {
        n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space');
        crates.forEach((b, i) => {
          const alive = b.debris.filter((d) => d.mesh.visible).length;
          for (const d of b.debris) if (d.mesh.visible) top = Math.max(top, d.y);
          if (b.broken && !alive && gone[i] < 0) gone[i] = R.time - b.brokeTime;
        });
        peak = Math.max(peak, R.debrisAlive);
        if (n < 200) { window.__smokeRaf(f); return; }
        res({ gone, top, peak, alive: R.debrisAlive, broken: R.brokenCount, shownCrates: crates.filter((b) => b.obj.visible).length, meshes: crates.flatMap((b) => b.debris).filter((d) => d.mesh.visible).length });
      };
      window.__smokeRaf(f);
    }));
    const LIFE = 1.2; const DT = 1 / 60; // PROP_BREAK.debrisLife・LOOP.fixedDt
    if (life.broken !== 2 || life.gone.some((g) => g < LIFE - 1e-6 || g > LIFE + DT + 1e-6) || life.alive || life.meshes || life.shownCrates || !(life.top > 0.3) || life.peak !== 16) errors.push(`PBI-08b2 破片が debrisLife 秒で消えない、または残る ${JSON.stringify(life)}`);
    // (3) 敵 AI ON で層 ON/OFF（耐久 1・剣で 3 振り）
    const tr = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&hitFeedback=1&hitReaction=1&playerHurt=1&propRoll=1&propBreakHits=1&propBreak=${on}`);
      await p.waitTicks(1);
      tr.push(await p.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const t = []; let n = 0;
        const f = () => {
          n++; for (const s of [1, 60, 120]) { if (n === s) key(1, 'Space'); if (n === s + 2) key(0, 'Space'); }
          const pl = window.__player.position;
          t.push([G.hits, G.playerHits, G.hp, `${pl.x.toFixed(6)}/${pl.z.toFixed(6)}`, window.__enemies.map((e) => `${e.root.position.x.toFixed(6)}/${e.root.position.z.toFixed(6)}`).join(';')].join());
          if (n === 200) res({ tr: t.join('|'), hits: G.hits, broken: R.brokenCount }); else window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      })));
    }
    if (tr[0].tr !== tr[1].tr || !tr[0].hits || !tr[0].broken || tr[1].broken) errors.push(`PBI-08b2 層 ON/OFF で当たり・敵とプレイヤーの動きが違う、または OFF で割れる ${JSON.stringify(tr.map((r) => [r.hits, r.broken]))}`);
    // (4) 割れる瞬間のスクショ（耐久 1・剣の 1 振り・20 tick 目。読み込み直して同じ tick）
    const shots = [];
    for (const [w, h] of [[390, 844], [960, 540]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [1, 0]) {
        await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=1&propBreakHits=1&propBreak=${on}`);
        await p.waitTicks(1);
        const s = await p.evaluate(() => new Promise((res) => {
          const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
          let n = 0; const f = () => { n++; if (n === 1) key(1, 'Space'); if (n === 3) key(0, 'Space'); if (n === 20) res({ broken: R.brokenCount, debris: R.debrisAlive }); else window.__smokeRaf(f); };
          window.__smokeRaf(f);
        }));
        const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits, tick: window.__gfl.tick }));
        shots.push({ w, on, ...s, hud: hud.text, total: hud.total, tick: hud.tick });
        if (on ? !s.broken || !s.debris : s.broken || s.debris) errors.push(`PBI-08b2 ${w} 層 ${on ? 'ON で割れていない' : 'OFF で割れた'} ${JSON.stringify(s)}`);
        await shotLabel(p, `propBreak ${on ? 'ON' : 'OFF'}  割れた木箱 ${s.broken}  破片 ${s.debris}  当たり ${hud.total}`);
        await p.screenshot({ path: resolve(root, `screenshots/smoke-prop-break-${on ? 'on' : 'off'}-${w}.png`) });
      }
    }
    for (let i = 0; i < shots.length; i += 2) if (shots.slice(i, i + 2).some((x) => x.hud !== `hits: ${x.total}`) || shots[i].total !== shots[i + 1].total || shots[i].tick !== shots[i + 1].tick) errors.push(`PBI-08b2 ${shots[i].w} の同 tick ON/OFF スクショで HUD の hits・tick が合わない ${JSON.stringify(shots)}`);
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    console.log(`smoke: PBI-08b2 木箱が壊れる（耐久→割れた点/割れた当たりの回数）${dur.rows.map((r) => `${r.D}→${r.broken}点/${r.at}回`).join(' ')} | 破片が消える秒 ${life.gone.map((g) => g.toFixed(3)).join('/')}s（debrisLife ${LIFE}。最大 ${life.peak} 個・最高 ${life.top.toFixed(2)}m・200 tick 後 残り ${life.alive}） | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} 割れた ${tr[0].broken}/${tr[1].broken}） | 同 tick スクショ ${shots.map((x) => `${x.w}${x.on ? 'ON' : 'OFF'} t${x.tick} 割れ ${x.broken} 破片 ${x.debris}`).join(' ')} | URL ${fromUrl} -> screenshots/smoke-prop-break-{on,off}-{390,960}.png`);
  });
  // PBI-08b4: プロップ応答（層の依存と段差）。tick 送り・390x844。
  // (1) propRoll OFF・propBreak ON: 木箱の試験用の点（と樽の点）を 2 重の輪に置き D+1 振り。耐久 1〜5 の全点で木箱は D 回目に割れ、動かない。樽の点は数えない。
  //     場の物は木箱 2 個だけが見え（樽は出さない）、propRoll ON の回り方は S048 と毎 tick 一致（使い捨ての比較で確認。ここでは 08b1〜08b3 の節が守る）
  // (2) 敵 AI ON で propBreak だけ ON と全部 OFF: 割れる・木箱が動かない。同じ tick でスクショ 390x844（読み込み直す）。PBI-08b5 から木箱が塞ぐので当たり・位置は分かれてよい
  // (3) jumpStep ON・propRoll ON: 段差の 4 面へ樽・木箱を押す強さ 5 点（ハンマーの 4.5m/s × 倍率）で打ち出し、めり込みの最大・段差の内側の数・跳ね返り・止まる位置（段差までの隙間）を表に
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propDep): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propDep): ${e.message}`));
    const DUR = [1, 2, 3, 4, 5]; const GAP = 50; const SLACK = 0.0001 + 1e-9; // PROP_ROLL.squeezeSlack
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=0&propBreak=1`);
    await p.waitTicks(1);
    const dur = await p.evaluate(([DUR, GAP]) => new Promise((res) => {
      const R = window.__propRoll; const G = window.__gfl; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const scene = { shown: R.visibleCount, barrelsShown: R.barrels.filter((b) => !b.kind && b.obj.visible).length, cratesShown: R.barrels.filter((b) => b.kind && b.obj.visible).length };
      window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
      const rows = []; let di = 0; let n = 0; const h0 = G.hits;
      const start = () => {
        const i = document.querySelector('input[data-tuning="propBreakHits"]'); i.value = DUR[di]; i.dispatchEvent(new Event('input'));
        window.__player.position.set(0, 0, 0);
        const pts = []; const N = 72;
        for (const r of [0.8, 1.2]) for (let k = 0; k < N; k++) { const a = (k / N) * Math.PI * 2; pts.push([r * Math.cos(a), -r * Math.sin(a), undefined, k % 6 ? 1 : 0]); }
        R.setTest(pts); n = 0;
      };
      start();
      const f = () => {
        n++; const D = DUR[di];
        for (let s = 0; s <= D; s++) { if (n === 1 + s * GAP) key(1, 'Space'); if (n === 3 + s * GAP) key(0, 'Space'); }
        if (n < (D + 1) * GAP + 20) { window.__smokeRaf(f); return; }
        const cr = R.barrels.filter((b) => b.kind); const ba = R.barrels.filter((b) => !b.kind); const br = cr.filter((b) => b.broken);
        rows.push({ D, n: cr.length, broken: br.length, at: [...new Set(br.map((b) => b.brokeAt))].join('/'), under: cr.filter((b) => !b.broken && b.hits >= D).length, maxHit: Math.max(...cr.map((b) => b.hits)), moved: Math.max(...R.barrels.map((b) => R.movedOf(b))), barrelHits: ba.filter((b) => b.hits || b.pushes || b.broken).length });
        di++;
        if (di < DUR.length) { start(); window.__smokeRaf(f); } else { R.setTest(null); res({ rows, hits: G.hits - h0, scene }); }
      };
      window.__smokeRaf(f);
    }), [DUR, GAP]);
    for (const r of dur.rows) if (r.broken < r.n / 4 || r.at !== String(r.D) || r.under || r.maxHit !== r.D || r.moved || r.barrelHits) errors.push(`PBI-08b4 propBreak だけ ON の耐久 ${r.D} で割れる回数が違う、または動いた ${JSON.stringify(r)}`);
    if (dur.hits || dur.scene.shown !== 2 || dur.scene.barrelsShown || dur.scene.cratesShown !== 2) errors.push(`PBI-08b4 propBreak だけ ON の場の物が違う ${JSON.stringify(dur)}`);
    // (2) 敵 AI ON で propBreak だけ ON / 全部 OFF（耐久 3・剣で 3 振り・140 tick 目でスクショ）
    const tr = []; const TICKS = 140;
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&hitFeedback=1&hitReaction=1&playerHurt=1&jumpStep=1&propRoll=0&propBreakHits=3&propBreak=${on}`);
      await p.waitTicks(1);
      tr.push(await p.evaluate((TICKS) => new Promise((res) => {
        const G = window.__gfl; const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const t = []; let n = 0;
        const f = () => {
          n++; for (const s of [1, 50, 100]) { if (n === s) key(1, 'Space'); if (n === s + 2) key(0, 'Space'); }
          const pl = window.__player.position;
          t.push([G.hits, G.playerHits, G.hp, G.lastHitDamage, G.hurtCount, pl.x, pl.z, ...window.__enemies.flatMap((e) => [e.root.position.x, e.root.position.z])].join());
          if (n === TICKS) res({ tr: t.join('|'), hits: G.hits, broken: R.brokenCount, debris: R.debrisAlive, shown: R.visibleCount, moved: R.barrels.filter((b) => R.movedOf(b) > 0).length }); else window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      }), TICKS));
      const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits, tick: window.__gfl.tick }));
      const x = tr[tr.length - 1]; x.shot = { hud: hud.text, total: hud.total, tick: hud.tick };
      await shotLabel(p, `propBreak だけ ${on ? 'ON' : 'OFF'}（propRoll OFF） t${hud.tick}  割れた木箱 ${x.broken}  破片 ${x.debris}  当たり ${hud.total}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-prop-break-only-${on ? 'on' : 'off'}-390.png`) });
    }
    const [bon, boff] = tr;
    // PBI-08b5: propBreak だけ ON の木箱は敵・プレイヤーを塞ぐので、ON/OFF の当たり・位置は分かれてよい（最初に分かれた tick を出す。毎 tick 一致は全部 OFF と propRoll ON の側で守る）
    const div = (() => { const a = bon.tr.split('|'), c = boff.tr.split('|'); const k = a.findIndex((x, i) => x !== c[i]); return k < 0 ? 0 : k + 1; })();
    if (!bon.hits || !bon.broken || !bon.debris || bon.shown !== 2 || bon.moved || boff.broken || boff.shown) errors.push(`PBI-08b4 propBreak だけ ON/OFF で割れない、または木箱が動く ${JSON.stringify(tr.map((r) => ({ hits: r.hits, broken: r.broken, debris: r.debris, shown: r.shown, moved: r.moved })))} div=${div}`);
    if (tr.some((x) => x.shot.hud !== `hits: ${x.shot.total}`) || bon.shot.tick !== boff.shot.tick) errors.push(`PBI-08b4 390 の同 tick ON/OFF スクショで HUD の hits・tick が合わない ${JSON.stringify(tr.map((x) => x.shot))}`);
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    // (3) 段差の 4 面（JUMP_STEP 中心 (0,-6)・3.2×2.8。樽・木箱の半径 0.3）
    const PUSH = [0.4, 0.7, 1, 1.3, 1.6]; const V0 = 2.5 * 1.8; // PROP_ROLL.pushSpeed × weaponPush.hammer
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&jumpStep=1&propRoll=1`);
    await p.waitTicks(1);
    const step = await p.evaluate(([PUSH, V0]) => new Promise((res) => {
      const R = window.__propRoll; const S = { x: 0, z: -6, hx: 1.6, hz: 1.4 }; const RAD = 0.3;
      window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50)); window.__player.position.set(8, 0, 8);
      const c30 = Math.cos(Math.PI / 6);
      // [x, z, 種類, 向き x, 向き z]: 手前の面へ樽（正面）・奥の面へ木箱（正面）・右の面へ樽（30°）・左の面へ木箱（30°）
      const P = [[0, -4.1, 0, 0, -1], [0, -7.9, 1, 0, 1], [2.1, -6.6, 0, -c30, 0.5], [-2.1, -5.4, 1, c30, -0.5]];
      const rows = []; let si = 0; let n = 0; let st;
      const start = () => {
        R.setTest(P.map(([x, z, k]) => [x, z, undefined, k]), true);
        P.forEach(([, , , dx, dz], i) => { const b = R.barrels[i]; b.vx = dx * V0 * PUSH[si]; b.vz = dz * V0 * PUSH[si]; b.moving = true; });
        st = P.map(() => ({ pen: -9, vin: 0, vout: null, touches: 0, center: 0, was: false, gap: 0 })); n = 0;
      };
      let inStep = 0, stepPen = -9;
      start();
      const f = () => {
        n++;
        const o = R.overlaps(); inStep += o.inStep; stepPen = Math.max(stepPen, o.step);
        R.barrels.forEach((b, i) => {
          const qx = Math.min(Math.max(b.x, S.x - S.hx), S.x + S.hx), qz = Math.min(Math.max(b.z, S.z - S.hz), S.z + S.hz);
          const d = Math.hypot(b.x - qx, b.z - qz); const g = d - RAD; const s = st[i];
          s.pen = Math.max(s.pen, -g); if (d < 1e-9) s.center++;
          const vn = d > 0 ? (b.vx * (b.x - qx) + b.vz * (b.z - qz)) / d : 0; const touch = g < 1e-4;
          if (touch && !s.was) { s.touches++; if (s.vout === null) s.vout = vn; }
          if (!touch && s.vout === null) s.vin = vn;
          s.was = touch; s.gap = g;
        });
        if (n < 60 || (n < 600 && R.barrels.some((b) => b.moving))) { window.__smokeRaf(f); return; }
        rows.push({ s: PUSH[si], still: R.barrels.filter((b) => b.moving).length, st: st.map(({ pen, vin, vout, touches, center, gap }) => ({ pen, vin, vout, touches, center, gap })) });
        si++;
        if (si < PUSH.length) { start(); window.__smokeRaf(f); } else { R.setTest(null); res({ rows, inStep, stepPen }); }
      };
      window.__smokeRaf(f);
    }), [PUSH, V0]);
    const cells = step.rows.flatMap((r) => r.st);
    const penMax = Math.max(...cells.map((c) => c.pen)); const center = cells.reduce((a, c) => a + c.center, 0);
    const mono = [0, 1, 2, 3].every((i) => step.rows.every((r, k) => k === 0 || r.st[i].gap > step.rows[k - 1].st[i].gap));
    if (penMax > SLACK || step.stepPen > SLACK || center || step.inStep || step.rows.some((r) => r.still) || cells.some((c) => c.touches !== 1 || !(c.vout > 0) || !(c.vin < 0) || c.gap < 0) || !mono) errors.push(`PBI-08b4 段差で樽が縁に止まらない・跳ねない・めり込む ${JSON.stringify({ penMax, stepPen: step.stepPen, center, inStep: step.inStep, mono, rows: step.rows })}`);
    await p.close();
    const mm = (v) => (v > 0 ? `${(v * 1000).toFixed(3)}mm` : '0');
    const e = cells.map((c) => c.vout / -c.vin);
    console.log(`smoke: PBI-08b4 propBreak だけ ON（耐久→割れた点/全点・割れた回数・最大移動）${dur.rows.map((r) => `${r.D}→${r.broken}/${r.n}点 ${r.at}回 ${r.moved}m`).join(' ')}（樽の点 数えず・場の見える物 ${dur.scene.shown}: 木箱 ${dur.scene.cratesShown} 樽 ${dur.scene.barrelsShown}） | 敵 AI ON/OFF ${div ? `t${div} から分かれる（08b5 の木箱が塞ぐ）` : '毎 tick 一致'}（当たり ${bon.hits}/${boff.hits} 割れた ${bon.broken}/${boff.broken} 破片 ${bon.debris}） | 段差 めり込み最大 ${mm(Math.max(penMax, step.stepPen))} 段差の内側 ${step.inStep + center} 跳ね返り ${Math.min(...e).toFixed(2)}〜${Math.max(...e).toFixed(2)}（wallBounce 0.4） | 押す強さ ${PUSH.join('/')}（×${V0}m/s）→ 止まる隙間 手前樽/奥木箱/右樽30°/左木箱30° ${step.rows.map((r) => r.st.map((c) => c.gap.toFixed(2)).join('/')).join(' | ')}m | 同 tick スクショ ${tr.map((x, i) => `390${i ? 'OFF' : 'ON'} t${x.shot.tick} 当たり ${x.shot.total}`).join(' ')} -> screenshots/smoke-prop-break-only-{on,off}-390.png`);
  });
  // PBI-08b5: propRoll OFF・propBreak ON の固定木箱は静的な障害物（足跡 0.5 角）。tick 送り・390x844。
  // (1) プレイヤー: 場の木箱 2 個へ 8 方向 × 横ずれ 3 点から歩いて押し付け、めり込み最大と中心が足跡に入った数（0）、正面（横ずれ 0）で止まった数。
  // (2) 敵: プレイヤーを木箱の奥に置き、敵 1 体を手前から近づける（8 方向 × 横ずれ 3 点）。めり込み最大・内側の数。
  // (3) 割れた後: 耐久 1 で正面 4 方向から 1 振りして割り、同じ向きへ歩くと通り抜ける（中心が足跡を通る）。
  // (4) 390x844 で木箱へ歩くプレイヤーを ON/OFF 同じ tick で撮る（ON は手前で止まり、OFF はすり抜ける）。
  // propRoll ON・全プロップ OFF の毎 tick 一致は S049 との使い捨て比較で確認（ここでは 08b1〜08b4 の節が層の挙動を守る）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propBlock): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propBlock): ${e.message}`));
    const EPS = 1e-9; const H = 0.25; const PR = 0.4; // PROP_ROLL.crateSize / 2・PLAYER.radius
    const DIRS = [[1, 0, 'KeyD'], [-1, 0, 'KeyA'], [0, -1, 'KeyW'], [0, 1, 'KeyS']];
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=0&propBreak=1&propBreakHits=5`);
    await p.waitTicks(1);
    const walk = await p.evaluate(([DIRS, H, PR]) => new Promise((res) => {
      const R = window.__propRoll; const pl = window.__player.position; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
      const crates = R.barrels.filter((b) => b.kind);
      // 8 方向 = 4 方向と、その隣どうしの 2 キー
      const dirs = [...DIRS.map(([x, z, c]) => [x, z, [c]]), ...[[0, 2], [0, 3], [1, 2], [1, 3]].map(([i, j]) => [DIRS[i][0] + DIRS[j][0], DIRS[i][1] + DIRS[j][1], [DIRS[i][2], DIRS[j][2]]])];
      const runs = []; for (const c of crates) for (const d of dirs) for (const off of [-0.2, 0, 0.2]) runs.push([c, d, off]);
      let ri = 0; let n = 0; const TICKS = 40; let pen = -9, inside = 0, stopped = 0, through = 0, cur = null;
      const start = () => {
        const [c, [dx, dz], off] = runs[ri]; const l = Math.hypot(dx, dz); const ux = dx / l, uz = dz / l;
        pl.set(c.x - ux * 1.0 - uz * off, 0, c.z - uz * 1.0 + ux * off); cur = { ux, uz, c, off, wasIn: false }; n = 0;
      };
      start();
      const f = () => {
        n++;
        const [, [, , codes]] = runs[ri];
        if (n === 1) codes.forEach((k) => key(1, k));
        if (n === TICKS) codes.forEach((k) => key(0, k));
        if (n > 1) { const o = R.blockOverlaps(); pen = Math.max(pen, o.player); inside += o.inside; }
        if (n < TICKS + 2) { window.__smokeRaf(f); return; }
        const along = (pl.x - cur.c.x) * cur.ux + (pl.z - cur.c.z) * cur.uz;
        if (along > 0 && Math.abs((pl.x - cur.c.x) * -cur.uz + (pl.z - cur.c.z) * cur.ux) < H) through++;
        if (cur.off === 0 && along < 0) stopped++;
        ri++;
        if (ri < runs.length) { start(); window.__smokeRaf(f); } else res({ n: runs.length, pen, inside, stopped, through, crates: crates.length });
      };
      window.__smokeRaf(f);
    }), [DIRS, H, PR]);
    // (2) 敵（敵 AI ON・敵 1 体だけ近く）
    await p.goto(`${pathToFileURL(html).href}?enemyAI=1&propRoll=0&propBreak=1&propBreakHits=5`);
    await p.waitTicks(1);
    const foe = await p.evaluate(() => new Promise((res) => {
      const R = window.__propRoll; const pl = window.__player.position; const E = window.__enemies;
      const crates = R.barrels.filter((b) => b.kind); const runs = [];
      for (const c of crates) for (let k = 0; k < 8; k++) for (const off of [-0.2, 0, 0.2]) runs.push([c, (k / 8) * Math.PI * 2, off]);
      let ri = 0; let n = 0; const TICKS = 90; let pen = -9, inside = 0, minGap = 9;
      const start = () => {
        const [c, a, off] = runs[ri]; const ux = Math.cos(a), uz = -Math.sin(a);
        pl.set(c.x + ux * 1.0, 0, c.z + uz * 1.0);
        E.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
        E[0].root.position.set(c.x - ux * 1.6 - uz * off, 0, c.z - uz * 1.6 + ux * off); n = 0;
      };
      start();
      const f = () => {
        n++;
        if (n > 1) { const o = R.blockOverlaps(); pen = Math.max(pen, o.enemy); inside += o.inside; }
        if (n < TICKS) { window.__smokeRaf(f); return; }
        minGap = Math.min(minGap, Math.hypot(E[0].root.position.x - pl.x, E[0].root.position.z - pl.z));
        ri++;
        if (ri < runs.length) { start(); window.__smokeRaf(f); } else res({ n: runs.length, pen, inside, minGap });
      };
      window.__smokeRaf(f);
    }));
    // (3) 割れた後は通れる（耐久 1・正面 4 方向。まず 15 tick 押し付けて向きを合わせ、1 振りで割り、40 tick 歩く）
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=0&propBreak=1&propBreakHits=1`);
    await p.waitTicks(1);
    const pass = await p.evaluate(([DIRS, H]) => new Promise((res) => {
      const R = window.__propRoll; const pl = window.__player.position; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
      const runs = []; for (const ci of [0, 1]) for (const d of DIRS) runs.push([ci, d]);
      let ri = 0; let n = 0; const rows = []; let cur = null;
      const start = () => {
        R.reset(); const c = R.barrels.filter((b) => b.kind)[runs[ri][0]]; const [ux, uz] = runs[ri][1];
        pl.set(c.x - ux * 0.9, 0, c.z - uz * 0.9); cur = { c, ux, uz, before: 0, brokeTick: -1, inside: 0, pen: -9 }; n = 0;
      };
      start();
      const f = () => {
        n++; const code = runs[ri][1][2];
        if (n === 1) key(1, code);
        if (n === 15) key(0, code);
        if (n === 17) key(1, 'Space');
        if (n === 19) key(0, 'Space');
        if (n === 70) key(1, code);
        if (n === 110) key(0, code);
        const o = R.blockOverlaps(); if (n < 17) cur.pen = Math.max(cur.pen, o.player);
        if (cur.brokeTick < 0 && cur.c.broken) cur.brokeTick = n;
        if (n > 70 && Math.abs(pl.x - cur.c.x) <= H && Math.abs(pl.z - cur.c.z) <= H) cur.inside++;
        if (n < 112) { window.__smokeRaf(f); return; }
        rows.push({ broken: cur.c.broken, brokeTick: cur.brokeTick, pen: cur.pen, inside: cur.inside, along: (pl.x - cur.c.x) * cur.ux + (pl.z - cur.c.z) * cur.uz });
        ri++;
        if (ri < runs.length) { start(); window.__smokeRaf(f); } else { R.reset(); res(rows); }
      };
      window.__smokeRaf(f);
    }), [DIRS, H]);
    // (4) 390x844 同 tick スクショ: 木箱（95° の 1 個）の左 1.2m から右へ 45 tick 歩く
    const shots = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=0&propBreak=${on}`);
      await p.waitTicks(1);
      shots.push(await p.evaluate(() => new Promise((res) => {
        const pl = window.__player.position; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const c = window.__propRoll.barrels.filter((b) => b.kind)[0]; const x0 = c.x - 1.2; pl.set(x0, 0, c.z); let n = 0;
        const f = () => { n++; if (n === 1) key(1, 'KeyD'); if (n === 45) key(0, 'KeyD'); if (n === 46) res({ tick: window.__gfl.tick, z: pl.x - c.x, walked: pl.x - x0, pen: window.__propRoll.blockOverlaps().player }); else window.__smokeRaf(f); };
        window.__smokeRaf(f);
      })));
      const x = shots[shots.length - 1]; x.on = on;
      await shotLabel(p, `propBreak ${on ? 'ON' : 'OFF'}（propRoll OFF） t${x.tick}  木箱からの位置 ${x.z.toFixed(2)}m  歩いた ${x.walked.toFixed(2)}m`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-prop-block-${on ? 'on' : 'off'}-390.png`) });
    }
    await p.close();
    const mm = (v) => (v > EPS ? `${(v * 1000).toFixed(3)}mm` : '0');
    if (walk.pen > EPS || walk.inside || walk.through || walk.stopped !== walk.crates * 8 || walk.n !== walk.crates * 24) errors.push(`PBI-08b5 プレイヤーが固定の木箱にめり込む・すり抜ける ${JSON.stringify(walk)}`);
    if (foe.pen > EPS || foe.inside || !(foe.minGap > H + PR)) errors.push(`PBI-08b5 敵が固定の木箱にめり込む・すり抜ける ${JSON.stringify(foe)}`);
    if (pass.some((r) => !r.broken || r.brokeTick < 0 || r.pen > EPS || !r.inside || !(r.along > H + PR))) errors.push(`PBI-08b5 割れた木箱を通れない、または割れる前にめり込む ${JSON.stringify(pass)}`);
    const [son, soff] = shots;
    if (son.tick !== soff.tick || son.pen > EPS || !(son.z < -(H + PR) + 1e-6) || !(soff.z > H)) errors.push(`PBI-08b5 390 の同 tick スクショで ON が止まらない/OFF がすり抜けない ${JSON.stringify(shots)}`);
    console.log(`smoke: PBI-08b5 固定の木箱（propRoll OFF・propBreak ON）めり込み最大/内側の数 プレイヤー ${mm(walk.pen)}/${walk.inside}（${walk.n} 本 = 木箱 ${walk.crates} × 8 方向 × 横ずれ 3。正面で止まった ${walk.stopped}・すり抜け ${walk.through}） 敵 ${mm(foe.pen)}/${foe.inside}（${foe.n} 本。敵とプレイヤーの最小距離 ${foe.minGap.toFixed(2)}m） | 割れた後 ${pass.filter((r) => r.inside && r.along > H + PR).length}/${pass.length} 本が通り抜け（割れた tick ${[...new Set(pass.map((r) => r.brokeTick))].join('/')}・割れる前のめり込み ${mm(Math.max(...pass.map((r) => r.pen)))}） | 同 tick スクショ ${shots.map((x) => `390${x.on ? 'ON' : 'OFF'} t${x.tick} 木箱から ${x.z.toFixed(2)}m`).join(' ')} -> screenshots/smoke-prop-block-{on,off}-390.png`);
  });
  // PBI-07b 層4 視点切替: OFF = S011 の姿勢。ON で俯瞰/寄りを切替（PC はキー V、スマホは画面ボタン）。
  // 各視点で落ち着いてから撮影し、プレイヤーと敵 6 体が画面内（NDC |x|,|y| ≤ 1）にあることを数値で確かめる。OFF で S011 の姿勢に完全に戻る。
  const checkViews = async (newPage, tag, touch) => {
    const vp = tickify(await newPage()); // PBI-62: tick 送り（旧: 実時間の rAF ポーリングで、条件を満たしてから読むまでの tick 数がぶれ fov が揺れた）
    vp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(view ${tag}): ${m.text()}`); });
    vp.on('pageerror', (e) => errors.push(`pageerror(view ${tag}): ${e.message}`));
    await vp.goto(pathToFileURL(html).href);
    await vp.waitForTimeout(600);
    const pose = () => vp.evaluate(() => {
      const c = window.__cameraView.camera;
      return [...c.position.toArray(), ...c.quaternion.toArray()];
    });
    const s011 = await pose();
    const fovS011 = await vp.evaluate(() => window.__cameraView.camera.fov);
    if (await vp.isVisible('button[data-option="cameraView"]')) errors.push(`${tag}: 層4 OFF なのに視点ボタンが見えている`);
    await vp.evaluate(() => window.__layers.set('cameraAngle', true));
    const btn = vp.locator('button[data-option="cameraView"]');
    if (!(await btn.isVisible())) errors.push(`${tag}: 層4 ON で視点ボタンが出ない`);
    const box = await btn.boundingBox();
    const vs = vp.viewportSize();
    if (!box || box.x < 0 || box.y < 0 || box.x + box.width > vs.width || box.y + box.height > vs.height) errors.push(`${tag}: 視点ボタンが画面外 ${JSON.stringify(box)}`);
    const out = {};
    for (const want of ['overhead', 'close']) {
      if ((await vp.evaluate(() => window.__cameraView.mode)) !== want) {
        if (touch) await vp.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
        else await vp.keyboard.press('KeyV');
      }
      const mode = await vp.evaluate(() => window.__cameraView.mode);
      if (mode !== want) errors.push(`${tag}: ${touch ? 'ボタン' : 'V キー'}で視点が ${want} にならない (${mode})`);
      // PBI-55c: 目標（target）は描画フレームで計算し直すので、切替直後は古い目標との差が小さいまま。2 フレーム進めてから落ち着きを待つ（並列の負荷で即 true になり寄る前に測っていた）
      await vp.waitTicks(2);
      const settled = await vp.waitForFunction(() => window.__cameraView.settle < 0.005, null, { timeout: 3000, polling: 'raf' }).then(() => true, () => false);
      if (!settled) errors.push(`${tag}: 視点 ${want} が落ち着かない`);
      await vp.waitForTimeout(500); // PBI-62: 差が 0.005 を切った後の残りも詰めて、整定後の値を読む（旧: fov 69.97 / 69.98）
      // PBI-07c: 縦長の寄りは「剣の一回転斬りの円（SWING.radius）+ 内側 3 体」を収める（外側 3 体は画面外でよい）
      const r = await vp.evaluate(({ total }) => {
        const v = window.__cameraView;
        const p = window.__player.position;
        const swing = window.__swingRadius;
        const closePortrait = v.portrait && v.mode === 'close';
        const enemies = window.__enemies.map((e) => e.root.position)
          .filter((e) => !closePortrait || Math.hypot(e.x - p.x, e.z - p.z) <= swing);
        const ring = closePortrait ? Array.from({ length: 16 }, (_, i) => {
          const a = (i / 16) * Math.PI * 2;
          return p.clone().set(p.x + Math.cos(a) * swing, 0, p.z + Math.sin(a) * swing);
        }) : [];
        const pts = [p, ...enemies, ...ring].map((q) => v.project(q));
        const c = v.camera;
        return { pts, n: enemies.length, want: closePortrait ? 3 : total, dist: Number(v.distance.toFixed(2)), fov: Number(c.fov.toFixed(2)) };
      }, { total: TOTAL_ENEMIES });
      const worst = Math.max(...r.pts.flat().map(Math.abs));
      if (r.n !== r.want || !(worst <= 1)) errors.push(`${tag}: 視点 ${want} でプレイヤー/敵/剣の円が画面外 worst=${worst.toFixed(3)} n=${r.n}/${r.want}`);
      out[want] = { worst: Number(worst.toFixed(3)), dist: r.dist, fov: r.fov };
      await vp.screenshot({ path: resolve(root, `screenshots/smoke-view-${want}-${tag}.png`) });
    }
    // 寄りは俯瞰より明らかに近い（縦長でも距離 0.7 倍以下）
    if (!(out.close.dist <= out.overhead.dist * 0.7)) errors.push(`${tag}: 寄りが俯瞰より近くない ${JSON.stringify(out)}`);
    await vp.evaluate(() => window.__layers.set('cameraAngle', false));
    const fovOff = await vp.evaluate(() => window.__cameraView.camera.fov);
    if (fovOff !== fovS011) errors.push(`${tag}: 層4 OFF で画角が S011 に戻らない fov=${fovOff}`);
    const back = await pose();
    if (back.some((v, i) => v !== s011[i])) errors.push(`${tag}: 層4 OFF で S011 の姿勢に戻らない ${JSON.stringify(back)} vs ${JSON.stringify(s011)}`);
    await vp.waitForTimeout(200);
    const still = await pose();
    if (still.some((v, i) => v !== s011[i])) errors.push(`${tag}: 層4 OFF 後にカメラが動く`);
    console.log(`smoke: view ${tag} worstNDC=${JSON.stringify(out)} offExact=${back.every((v, i) => v === s011[i])}`);
    await vp.close();
  };
  T(async () => {
  await checkViews(() => browser.newPage({ viewport: { width: 960, height: 540 } }), 'pc', false);
  });
  // URL 往復: 視点と角度・距離がクエリから復元され、同じクエリに書き戻される
  T(async () => {
    // PBI-07a のズーム調整値も同じページで往復を確認（S012 QA）
    const uq = 'cameraAngle=1&cameraView=close&viewOverheadPitch=75&viewCloseDist=9.5&zoomAmount=0.12&zoomOut=0.6';
    const up2 = await browser.newPage({ viewport: { width: 960, height: 540 } });
    up2.on('pageerror', (e) => errors.push(`pageerror(view url): ${e.message}`));
    await up2.goto(`${pathToFileURL(html).href}?${uq}`);
    await up2.waitForTimeout(400);
    const r = await up2.evaluate(() => ({ mode: window.__cameraView.mode, q: window.__urlState.query(), label: document.querySelector('button[data-option="cameraView"]').textContent, zoom: [window.__tuning.get('zoomAmount'), window.__tuning.get('zoomOut')] }));
    const sorted = (q) => [...new URLSearchParams(q)].map(([k, v]) => `${k}=${v}`).sort().join('&');
    if (r.mode !== 'close' || sorted(r.q) !== sorted(uq) || !r.label.includes('寄り') || r.zoom[0] !== 0.12 || r.zoom[1] !== 0.6) errors.push(`視点の URL 往復が合わない ${JSON.stringify(r)}`);
    console.log(`smoke: view url ${JSON.stringify(r)}`);
    await up2.close();
    // PBI-07c（S013 QA）: 縦長スライダー 3 本（画角・寄りの収める半径・寄りの距離下限）も URL 往復し、390px 縦で効く
    const pq = 'cameraAngle=1&cameraView=close&viewPortraitFov=80&viewPortraitCloseFit=3.2&viewPortraitCloseDist=7';
    const up3 = tickify(await browser.newPage({ viewport: { width: 390, height: 700 } })); // PBI-63: tick 送り（PBI-62 と同じ）
    up3.on('pageerror', (e) => errors.push(`pageerror(view portrait url): ${e.message}`));
    await up3.goto(`${pathToFileURL(html).href}?${pq}`);
    await up3.waitTicks(2); // PBI-55c と同じ: 開いた直後は目標が未計算で差が小さく見える
    await up3.waitForFunction(() => window.__cameraView.settle < 0.005, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
    await up3.waitForTimeout(500); // 差が 0.005 を切った後の残りも詰めて、整定後の値を読む（旧: fov 79.98）
    const pr = await up3.evaluate(() => ({ mode: window.__cameraView.mode, portrait: window.__cameraView.portrait, q: window.__urlState.query(), v: ['viewPortraitFov', 'viewPortraitCloseFit', 'viewPortraitCloseDist'].map((k) => window.__tuning.get(k)), fov: Number(window.__cameraView.camera.fov.toFixed(2)), dist: Number(window.__cameraView.distance.toFixed(2)) }));
    if (pr.mode !== 'close' || !pr.portrait || sorted(pr.q) !== sorted(pq) || pr.v.join() !== '80,3.2,7' || Math.abs(pr.fov - 80) > 0.5 || !(pr.dist >= 7)) errors.push(`縦長スライダーの URL 往復が合わない ${JSON.stringify(pr)}`);
    console.log(`smoke: view portrait url ${JSON.stringify(pr)}`);
    await up3.close();
  });
  // PBI-39b: 敵タップで攻撃（層 tapAttack）。PC は敵をクリック、スマホは敵をタップ → その敵の方向へ攻撃。差 ≤ 吸着誤差。OFF は S013 と同挙動
  T(async () => {
    const AIM_TOL_DEG = 0.5; // src/tuning.ts TAP_ATTACK.aimToleranceDeg
    const tapRun = async (mobile, on, extra = '') => {
      const c = mobile ? await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true }) : null;
      const tp = tickify(c ? await c.newPage() : await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-55c: tick 送り
      tp.on('pageerror', (e) => errors.push(`pageerror(tapAttack): ${e.message}`));
      await tp.goto(`${pathToFileURL(html).href}?tapAttack=${on ? 1 : 0}${extra}`);
      await tp.waitForTimeout(800);
      // 初期の向きから最も角度がずれた、剣の届く敵を狙う
      const t = await tp.evaluate(() => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        const f0 = window.__player.facing;
        const es = window.__enemies.map((e) => {
          const a = Math.atan2(-(e.root.position.z - p.z), e.root.position.x - p.x);
          const d = Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z);
          const off = Math.abs(Math.atan2(Math.sin(a - f0), Math.cos(a - f0)));
          return { id: e.id, a, d, off, ...window.__tapAttack.screenPoint(e) };
        }).filter((e) => e.d < window.__swingRadius && e.x > 0 && e.x < innerWidth && e.y > 0 && e.y < innerHeight);
        const best = es.reduce((x, y) => (y.off > x.off ? y : x));
        return { ...best, f0, swings: window.__gfl.swings, hits: window.__gfl.hits, markers: window.__tapAttack.markersShown };
      });
      if (mobile) await tp.touchscreen.tap(t.x, t.y); else await tp.mouse.click(t.x, t.y);
      const marker = await tp.waitForFunction(() => window.__tapAttack.markerVisible, null, { timeout: 300, polling: 'raf' }).then(() => true, () => false);
      await tp.waitForTimeout(600);
      const r = await tp.evaluate(() => ({ swings: window.__gfl.swings, hits: window.__gfl.hits, facing: window.__gfl.attackFacing, body: window.__player.facing, target: window.__combat.targetEnemy?.id ?? null, markers: window.__tapAttack.markersShown, pickD: window.__tapAttack.lastPickDistance, radius: window.__tuning.get('tapRadius') }));
      // 敵以外（画面上端付近の床）をクリック/タップ: 従来どおり
      const s1 = r.swings;
      const empty = mobile ? [370, 120] : [480, 20];
      if (mobile) await tp.touchscreen.tap(...empty); else await tp.mouse.click(...empty);
      await tp.waitForTimeout(600);
      const emptySw = (await tp.evaluate(() => window.__gfl.swings)) - s1;
      await (c ?? tp).close();
      const diffDeg = (Math.abs(Math.atan2(Math.sin(r.facing - t.a), Math.cos(r.facing - t.a))) * 180) / Math.PI;
      return { t, r, marker, diffDeg, emptySw };
    };
    for (const mobile of [false, true]) {
      const tag = mobile ? 'mobile' : 'pc';
      const on = await tapRun(mobile, true);
      const off = await tapRun(mobile, false);
      if (!(on.r.swings > on.t.swings)) errors.push(`PBI-39b ${tag} 敵をタップしても攻撃が出ない ${JSON.stringify(on)}`);
      if (!(on.diffDeg <= AIM_TOL_DEG)) errors.push(`PBI-39b ${tag} 攻撃の向きが敵の方向とずれる diff=${on.diffDeg}° ${JSON.stringify(on)}`);
      if (on.r.target !== on.t.id) errors.push(`PBI-39b ${tag} targetEnemy が狙った敵でない ${on.r.target} != ${on.t.id}`);
      if (!on.marker || on.r.markers !== on.t.markers + 1) errors.push(`PBI-39b ${tag} 目印が出ない ${JSON.stringify(on)}`);
      if (!(on.r.hits > on.t.hits)) errors.push(`PBI-39b ${tag} 狙った敵に当たらない ${JSON.stringify(on)}`);
      // OFF: S013 と同挙動。PC のクリックは無視、スマホは領域どおり（右半分=今の向きで攻撃、左半分=スティック）
      const offExpectSw = mobile && off.t.x >= 390 / 2 ? 1 : 0;
      if (off.r.swings - off.t.swings !== offExpectSw) errors.push(`PBI-39b ${tag} 層 OFF で S013 と違う攻撃数 ${off.r.swings - off.t.swings} (期待 ${offExpectSw})`);
      if (off.r.target !== null || off.r.markers !== 0 || off.r.body !== off.t.f0) errors.push(`PBI-39b ${tag} 層 OFF なのに狙い/向き直りが動いた ${JSON.stringify(off.r)}`);
      // 敵以外のタップ/クリックは従来どおり（PC は無視、スマホ右上は攻撃）
      const emptyExpect = mobile ? 1 : 0;
      if (on.emptySw !== emptyExpect || off.emptySw !== emptyExpect) errors.push(`PBI-39b ${tag} 敵以外のタップ/クリックが従来と違う on=${on.emptySw} off=${off.emptySw} (期待 ${emptyExpect})`);
      console.log(`smoke: tapAttack ${tag} -> ${on.t.id} enemyDir=${on.t.a.toFixed(4)} attackFacing=${on.r.facing.toFixed(4)} diff=${on.diffDeg.toFixed(4)}° (tol ${AIM_TOL_DEG}°) pickD=${on.r.pickD.toFixed(3)}/${on.r.radius} hits+${on.r.hits - on.t.hits} marker=${on.marker} | OFF swings+${off.r.swings - off.t.swings} facing=${off.r.facing.toFixed(4)} target=${off.r.target} | empty on=${on.emptySw} off=${off.emptySw}`);
    }
    // 吸着半径: URL で復元、半径を広げると敵の横の空き地のタップでも拾う／狭めると拾わない
    const wide = async (radius) => {
      const tp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } }));
      await tp.goto(`${pathToFileURL(html).href}?tapRadius=${radius}`);
      await tp.waitForTimeout(500);
      const r = await tp.evaluate(() => {
        const e = window.__enemies[0];
        const s = window.__tapAttack.screenPoint(e);
        const s2 = window.__tapAttack.screenPoint({ root: { position: { x: e.root.position.x + 0.7, y: 0, z: e.root.position.z } } });
        const picked = window.__tapAttack.pick(s.x + (s2.x - s.x), s.y + (s2.y - s.y));
        return { v: window.__tuning.get('tapRadius'), q: window.__urlState.query(), picked: picked?.id ?? null, id: e.id };
      });
      await tp.close();
      return r;
    };
    const wn = await wide(0.3);
    const ww = await wide(1.2);
    if (wn.v !== 0.3 || !wn.q.includes('tapRadius=0.3') || ww.v !== 1.2) errors.push(`PBI-39b tapRadius の URL 復元が合わない ${JSON.stringify({ wn, ww })}`);
    if (wn.picked !== null || ww.picked !== ww.id) errors.push(`PBI-39b 吸着半径が拾い上げに効かない narrow=${wn.picked} wide=${ww.picked}`);
    console.log(`smoke: tapAttack radius url 0.3 -> picked=${wn.picked} / 1.2 -> picked=${ww.picked} (0.7m 横をタップ)`);
  });
  // PBI-39c: 間合い詰め（層 lunge）。狙った敵が間合いの外なら踏み込んで当てる。槍=踏み込んで当たる、ハンマー=詰めない、OFF=39b と同じ（その場で振る）
  T(async () => {
    const lungeRun = async (weapon, on, dist) => {
      const tp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り
      tp.on('pageerror', (e) => errors.push(`pageerror(lunge): ${e.message}`));
      await tp.goto(`${pathToFileURL(html).href}?weapon=${weapon}&lunge=${on ? 1 : 0}`);
      await tp.waitForTimeout(800);
      // 狙う敵を右（+x）へ dist 離して置き、他の敵は左（-x）の当たらない距離へ寄せる。カメラが敵の配置に合わせて動くので待ってから画面座標を取る
      await tp.evaluate((dist) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        window.__enemies.forEach((e, i) => { e.root.position.set(p.x + (i === 0 ? dist : -6), 0, p.z + (i === 0 ? 0 : (i - 3) * 1.2)); });
      }, dist);
      await tp.waitForTimeout(600);
      const t = await tp.evaluate(() => {
        const p = window.__player.position;
        const e = window.__enemies[0];
        return { id: e.id, x0: p.x, z0: p.z, hits: window.__gfl.hits, lunges: window.__combat.lunges, ...window.__tapAttack.screenPoint(e) };
      });
      if (!(t.x > 0 && t.x < 960 && t.y > 0 && t.y < 540)) errors.push(`PBI-39c ${weapon} 狙う敵が画面外 ${JSON.stringify(t)}`);
      await tp.mouse.click(t.x, t.y);
      await tp.waitForTimeout(1500);
      const r = await tp.evaluate(() => { const p = window.__player.position; const e = window.__enemies[0]; return { hits: window.__gfl.hits, lunges: window.__combat.lunges, lungeD: window.__combat.lastLungeDistance, snap: window.__combat.lastLungeSnap, target: window.__combat.targetEnemy?.id ?? null, x: p.x, z: p.z, gap: Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z) }; });
      await tp.close();
      return { t, r, moved: Math.hypot(r.x - t.x0, r.z - t.z0), hits: r.hits - t.hits, lunges: r.lunges - t.lunges };
    };
    const DIST = 5.6; // 槍の突き判定 4.2 の外、LUNGE.spear.distance 2.6 で届く距離
    const sOn = await lungeRun('spear', true, DIST);
    const sOff = await lungeRun('spear', false, DIST);
    const hOn = await lungeRun('hammer', true, 4.5);
    if (sOn.lunges !== 1 || !(sOn.r.lungeD > 1) || !(sOn.hits > 0) || sOn.r.target !== sOn.t.id) errors.push(`PBI-39c 槍で離れた敵をタップしても踏み込んで当たらない ${JSON.stringify(sOn)}`);
    if (sOff.lunges !== 0 || sOff.moved > 1e-6 || sOff.hits !== 0) errors.push(`PBI-39c 層 lunge OFF で 39b と違う（踏み込んだ/当たった） ${JSON.stringify(sOff)}`);
    if (hOn.lunges !== 0 || hOn.moved > 1e-6 || hOn.hits !== 0) errors.push(`PBI-39c ハンマーが間合いを詰めた ${JSON.stringify(hOn)}`);
    console.log(`smoke: lunge spear ON dist=${DIST} lunge=${sOn.r.lungeD.toFixed(3)} (snap ${sOn.r.snap.toFixed(3)}) moved=${sOn.moved.toFixed(3)} gap=${sOn.r.gap.toFixed(3)} hits+${sOn.hits} | OFF moved=${sOff.moved.toFixed(3)} hits+${sOff.hits} | hammer ON moved=${hOn.moved.toFixed(3)} lunges=${hOn.lunges} hits+${hOn.hits}`);
    // URL 復元: 槍の踏み込み距離を 0.5 に絞ると届かず、吸着 lungeSnap 2 で届く
    const u = async (q) => {
      const tp = await browser.newPage({ viewport: { width: 960, height: 540 } });
      await tp.goto(`${pathToFileURL(html).href}?${q}`);
      await tp.waitForTimeout(300);
      const r = await tp.evaluate(() => ({ d: window.__tuning.get('lungeSpearDist'), s: window.__tuning.get('lungeSnap'), q: window.__urlState.query() }));
      await tp.close();
      return r;
    };
    const ur = await u('weapon=spear&lungeSpearDist=0.5&lungeSnap=1.5');
    if (ur.d !== 0.5 || ur.s !== 1.5 || !ur.q.includes('lungeSpearDist=0.5')) errors.push(`PBI-39c 間合い詰めの URL 復元が合わない ${JSON.stringify(ur)}`);
  });
  // PBI-39: ソフトエイム（層 softAim。槍は既定 ON）。攻撃開始時に ±角度・距離内の敵へ向きを吸着。狙う敵は重み付きスコア（タップ > 直前に当てた敵 > 当てやすさ）
  T(async () => {
    // place: [{deg, dist}] を敵 0.. に置き（数学平面の角度）、残りは後ろ（180°）の遠くへ。shots: [{facingDeg, waitMs}] の順に Space で攻撃
    const aimRun = async (q, place, shots) => {
      const tp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り
      tp.on('pageerror', (e) => errors.push(`pageerror(softAim): ${e.message}`));
      await tp.goto(`${pathToFileURL(html).href}?${q}`);
      await tp.waitForTimeout(600);
      await tp.evaluate((place) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        window.__enemies.forEach((e, i) => {
          const s = place[i] ?? { deg: 180, dist: 9 + i };
          const a = (s.deg * Math.PI) / 180;
          e.root.position.set(p.x + Math.cos(a) * s.dist, 0, p.z - Math.sin(a) * s.dist);
        });
      }, place);
      const out = [];
      for (const s of shots) {
        const h0 = await tp.evaluate((f) => { window.__player.facing = (f * Math.PI) / 180; return window.__gfl.hits; }, s.facingDeg);
        await tp.keyboard.press('Space');
        await tp.waitForTimeout(s.waitMs);
        const r = await tp.evaluate(() => ({ ...window.__combat.lastSoftAim, hits: window.__gfl.hits, facing: (window.__gfl.attackFacing * 180) / Math.PI, layer: window.__layers.isOn('softAim') }));
        out.push({ ...r, dHits: r.hits - h0, ids: await tp.evaluate(() => window.__enemies.slice(0, 2).map((e) => e.id)) });
      }
      await tp.close();
      return out;
    };
    const fmt = (r) => r.scores.map((x) => `${x.id}:${x.score.toFixed(3)}(${x.offsetDeg.toFixed(1)}°,${x.dist.toFixed(2)}m,c${x.crowd}${x.recent ? ',recent' : ''})`).join(' ');
    // 1) 敵から 20° ずれて槍を突く: ON で当たる、OFF（softAim=0）で補正 0・外れる
    const [on20] = await aimRun('weapon=spear', [{ deg: 20, dist: 3 }], [{ facingDeg: 0, waitMs: 700 }]);
    const [off20] = await aimRun('weapon=spear&softAim=0', [{ deg: 20, dist: 3 }], [{ facingDeg: 0, waitMs: 700 }]);
    if (!on20.layer || !on20.aimed || !(on20.dHits > 0) || !(on20.afterDeg > 10)) errors.push(`PBI-39 20° ずれの突きがソフトエイムで当たらない ${JSON.stringify(on20)}`);
    if (off20.layer || off20.aimed || off20.dHits !== 0 || Math.abs(off20.facing) > 1e-6) errors.push(`PBI-39 層 OFF で補正が 0 でない/当たった ${JSON.stringify(off20)}`);
    console.log(`smoke: softAim spear 20° ON before=${on20.beforeDeg.toFixed(2)}° after=${on20.afterDeg.toFixed(2)}° hits+${on20.dHits} | OFF facing=${off20.facing.toFixed(2)}° hits+${off20.dHits}`);
    // 2) 2 体: A = +8° 4.5m、B = -20° 2m。既定の重み（角度重視）は A、角度 0・距離 3 にすると B
    const two = [{ deg: 8, dist: 4.5 }, { deg: -20, dist: 2 }];
    const [wa] = await aimRun('weapon=spear', two, [{ facingDeg: 0, waitMs: 500 }]);
    const [wb] = await aimRun('weapon=spear&softAimAngleW=0&softAimDistW=3', two, [{ facingDeg: 0, waitMs: 500 }]);
    if (wa.target !== wa.ids[0] || wb.target !== wb.ids[1]) errors.push(`PBI-39 重みを変えても狙う敵が入れ替わらない default=${wa.target} dist重視=${wb.target} ${JSON.stringify({ wa: wa.scores, wb: wb.scores })}`);
    console.log(`smoke: softAim weights default -> ${wa.target} [${fmt(wa)}] | angleW=0 distW=3 -> ${wb.target} [${fmt(wb)}]`);
    // 3) 直前に当てた敵: B を突いて当て、猶予内に正面（A 寄り）で突くと B を狙う。猶予 0.2s にして待つと A
    const [rb1, rb2] = await aimRun('weapon=spear', two, [{ facingDeg: -20, waitMs: 500 }, { facingDeg: 0, waitMs: 500 }]);
    const [, rx2] = await aimRun('weapon=spear&softAimRecentGrace=0.2', two, [{ facingDeg: -20, waitMs: 700 }, { facingDeg: 0, waitMs: 500 }]);
    if (!(rb1.dHits > 0) || rb2.target !== rb2.ids[1] || !rb2.scores.some((x) => x.recent)) errors.push(`PBI-39 直前に当てた敵が猶予内で優先されない ${JSON.stringify({ rb1: rb1.target, rb2 })}`);
    if (rx2.target !== rx2.ids[0] || rx2.scores.some((x) => x.recent)) errors.push(`PBI-39 猶予を過ぎても直前の敵を優先した ${JSON.stringify(rx2)}`);
    console.log(`smoke: softAim recent within grace -> ${rb2.target} [${fmt(rb2)}] | after grace -> ${rx2.target} [${fmt(rx2)}]`);
    // 4) 剣（既定で softAim OFF）は従来どおり: 20° ずれた敵へ向きを変えない
    const [sw] = await aimRun('weapon=sword', [{ deg: 20, dist: 1.5 }], [{ facingDeg: 0, waitMs: 500 }]);
    if (sw.layer || sw.aimed || Math.abs(sw.facing) > 1e-6) errors.push(`PBI-39 剣で softAim が効いた ${JSON.stringify(sw)}`);
    console.log(`smoke: softAim sword default layer=${sw.layer} facing=${sw.facing.toFixed(2)}°`);
  });

  // PBI-48: softAim の URL 往復（角度・強さ・重み）、LUNGE.softAimScale の踏み込み距離、390px の softAim / momentumLink ON/OFF スクショ
  T(async () => {
    const IDS = ['softAimAngle', 'softAimRange', 'softAimStrength', 'softAimTapW', 'softAimRecentW', 'softAimRecentGrace', 'softAimAngleW', 'softAimDistW', 'softAimCrowdW', 'lungeSoftAimScale'];
    const VALS = [45, 7.5, 0.6, 50, 3.5, 0.8, 2.2, 1.5, 0.8, 0.25];
    const rt = await browser.newPage({ viewport: { width: 960, height: 540 } });
    rt.on('pageerror', (e) => errors.push(`pageerror(softAimUrl): ${e.message}`));
    const read = () => rt.evaluate((ids) => ({ q: window.__urlState.query(), v: ids.map((id) => window.__tuning.get(id)) }), IDS);
    await rt.goto(`${pathToFileURL(html).href}?weapon=spear&${IDS.map((id, i) => `${id}=${VALS[i]}`).join('&')}`);
    await rt.waitForTimeout(300);
    const a = await read();
    await rt.goto(`${pathToFileURL(html).href}?${a.q}`);
    await rt.waitForTimeout(300);
    const b = await read();
    await rt.close();
    if (a.v.some((v, i) => v !== VALS[i]) || b.q !== a.q || b.v.some((v, i) => v !== a.v[i])) errors.push(`PBI-48 softAim の URL を開き直すと同じ値にならない ${JSON.stringify({ a, b })}`);
    console.log(`smoke: softAim url roundtrip ${IDS.map((id, i) => `${id}=${b.v[i]}`).join(' ')} | same=${b.q === a.q}`);
    // softAimScale: 槍で正面 5.6m の敵（ソフトエイム対象、間合いの外）。Space で振る（タップなし）と scale 倍だけ詰める。scale 0 でもタップなら詰める
    const scaleRun = async (scale, tap) => {
      const tp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-55c: tick 送り
      tp.on('pageerror', (e) => errors.push(`pageerror(softAimScale): ${e.message}`));
      await tp.goto(`${pathToFileURL(html).href}?weapon=spear&lunge=1${scale === 1 ? '' : `&lungeSoftAimScale=${scale}`}`);
      await tp.waitForTimeout(800);
      await tp.evaluate(() => {
        if (window.__ai.enabled) window.__ai.toggle();
        window.__player.facing = 0;
        const p = window.__player.position;
        window.__enemies.forEach((e, i) => { e.root.position.set(p.x + (i === 0 ? 5.6 : -6), 0, p.z + (i === 0 ? 0 : (i - 3) * 1.2)); });
      });
      await tp.waitForTimeout(600);
      const t = await tp.evaluate(() => ({ x0: window.__player.position.x, z0: window.__player.position.z, l: window.__combat.lunges, ...window.__tapAttack.screenPoint(window.__enemies[0]) }));
      if (tap) await tp.mouse.click(t.x, t.y);
      else await tp.keyboard.press('Space');
      await tp.waitForTimeout(1200);
      const r = await tp.evaluate(() => ({ d: window.__combat.lastLungeDistance, soft: window.__combat.targetBySoftAim, scale: window.__combat.lastLungeScale, l: window.__combat.lunges, x: window.__player.position.x, z: window.__player.position.z }));
      await tp.close();
      return { ...r, lunges: r.l - t.l, moved: Math.hypot(r.x - t.x0, r.z - t.z0) };
    };
    const s1 = await scaleRun(1, false);
    const sH = await scaleRun(0.5, false);
    const s0 = await scaleRun(0, false);
    const t0 = await scaleRun(0, true);
    if (!s1.soft || s1.lunges !== 1 || !(s1.d > 1)) errors.push(`PBI-48 softAimScale 1 でソフトエイム対象へ詰めない（S016 と違う） ${JSON.stringify(s1)}`);
    if (s0.lunges !== 0 || s0.moved > 1e-6) errors.push(`PBI-48 softAimScale 0 でソフトエイム対象へ詰めた ${JSON.stringify(s0)}`);
    if (!(sH.d > 0 && sH.d < s1.d - 1e-3)) errors.push(`PBI-48 softAimScale 0.5 で詰める距離が縮まない ${JSON.stringify({ sH, s1 })}`);
    if (t0.soft || t0.lunges !== 1 || !(t0.d > 1)) errors.push(`PBI-48 softAimScale 0 でタップした敵へ詰めない ${JSON.stringify(t0)}`);
    console.log(`smoke: softAimScale lunge (spear 5.6m, softAim target) 1=${s1.d.toFixed(3)} 0.5=${sH.d.toFixed(3)} 0=${s0.d.toFixed(3)} (moved ${s0.moved.toFixed(3)}) | tap with 0=${t0.d.toFixed(3)} soft=${t0.soft}`);
    // 390px の ON/OFF スクショ 4 枚: softAim（槍・20° ずれた敵へ突きの途中）、momentumLink（右へ動きながら剣を振る途中。ON で体の向きの目印が見える）
    const sp = tickify(await browser.newPage({ viewport: { width: 390, height: 844 } })); // PBI-55c: tick 送り
    const MOMENTUM_SHOT_TICKS = 10; // 振り始めからこの tick 数で止めて撮る（ON/OFF で同じ）
    const momShots = [];
    sp.on('pageerror', (e) => errors.push(`pageerror(shots48): ${e.message}`));
    for (const on of [true, false]) {
      await sp.goto(`${pathToFileURL(html).href}?hitFeedback=1&weapon=spear&holdMoves=0&softAim=${on ? 1 : 0}`);
      await sp.waitForTimeout(600);
      await sp.evaluate(() => {
        if (window.__ai.enabled) window.__ai.toggle();
        window.__player.facing = 0;
        const p = window.__player.position;
        const a = (20 * Math.PI) / 180;
        window.__enemies.forEach((e, i) => { e.root.position.set(p.x + (i === 0 ? Math.cos(a) * 3 : -6), 0, p.z + (i === 0 ? -Math.sin(a) * 3 : (i - 3) * 1.2)); });
      });
      await sp.waitForTimeout(500);
      await sp.evaluate(() => { const f = () => { if (window.__gfl.trailReach > 0.5) { window.__gfl.freezeFx = true; return false; } return true; }; if (f()) window.__smokeEach(f); }); // PBI-55c: 同期フレームでも取りこぼさない
      await sp.keyboard.press('Space');
      await sp.waitForFunction(() => window.__gfl.freezeFx, null, { timeout: 1000, polling: 'raf' }).catch(() => {});
      await sp.waitForTimeout(100);
      await sp.screenshot({ path: resolve(root, `screenshots/smoke-softaim-${on ? 'on' : 'off'}-390.png`) });
      // PBI-49 (5): 移動中に振り、振り始めから同じ tick 数でシミュレーションを止めて撮る。踏み込みなしの位置に敵を目印として置き、距離を画面に出す
      await sp.goto(`${pathToFileURL(html).href}?hitFeedback=1&momentumLink=${on ? 1 : 0}`);
      await sp.waitForTimeout(600);
      await sp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); window.__player.facing = 0; window.__enemies.forEach((e, i) => e.root.position.set(-30 - i * 2, 0, -30)); });
      await sp.keyboard.down('ArrowUp');
      await sp.waitForTimeout(150);
      await sp.evaluate((n) => { window.__gfl.pauseSwingTicks = n; }, MOMENTUM_SHOT_TICKS);
      await sp.keyboard.press('Space');
      await sp.waitForFunction(() => window.__gfl.simPaused, null, { timeout: 1500, polling: 'raf' }).catch(() => {});
      await sp.keyboard.up('ArrowUp');
      const mShot = await sp.evaluate((label) => {
        const c = window.__combat; const p = window.__player.position; const f = c.attackFacing; const d = c.lastSurgeMoved;
        // 踏み込みが無かった場合の位置（攻撃の向きの逆へ踏み込み分戻す）に目印
        const side = 1.2; // 目印は横へずらして体と重ねない（奥行きの差 = 踏み込み）
        window.__enemies[0].root.position.set(p.x - Math.cos(f) * d + Math.sin(f) * side, 0, p.z + Math.sin(f) * d + Math.cos(f) * side);
        window.__gfl.freezeFx = true;
        const tag = document.createElement('div');
        tag.textContent = `momentumLink ${label}  振り始め +${window.__gfl.tick - window.__gfl.swingStartTick} tick  踏み込み ${d.toFixed(2)}m（横の敵 = 踏み込みなしの位置）`;
        Object.assign(tag.style, { position: 'absolute', left: '8px', right: '8px', top: '20%', font: 'bold 14px sans-serif', color: '#fde68a', background: 'rgba(0,0,0,0.6)', padding: '4px', zIndex: '9' });
        document.body.appendChild(tag);
        return { tick: window.__gfl.tick - window.__gfl.swingStartTick, moved: d };
      }, on ? 'ON' : 'OFF');
      momShots.push({ on, ...mShot });
      await sp.waitForTimeout(150);
      await sp.screenshot({ path: resolve(root, `screenshots/smoke-momentum-${on ? 'on' : 'off'}-390.png`) });
    }
    await sp.close();
    const [mOn, mOff] = momShots;
    if (!mOn || !mOff || mOn.tick !== mOff.tick || !(mOn.moved > mOff.moved + 0.1)) errors.push(`PBI-49 momentum ON/OFF スクショが同じ tick で撮れていない/踏み込みの差がない ${JSON.stringify(momShots)}`);
    console.log(`smoke: PBI-49 momentum shots same tick=+${mOn?.tick}/+${mOff?.tick} step ON=${mOn?.moved.toFixed(3)}m OFF=${mOff?.moved.toFixed(3)}m`);
    console.log('smoke: PBI-48 screenshots smoke-softaim-{on,off}-390.png smoke-momentum-{on,off}-390.png');
  });
  // スマホ幅・タッチ: 調整値パネルを閉じた状態/開いた状態で、右下タップで攻撃が出る（パネルがタップを吸わない）
  T(async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
  const mp = tickify(await lightDraw(await ctx.newPage())); // PBI-63: tick 送り
  mp.on('pageerror', (e) => errors.push(`pageerror(mobile): ${e.message}`));
  await mp.goto(pathToFileURL(html).href);
  await mp.waitForTimeout(1000);
  const tapAttack = async (state) => {
    const s0 = await mp.evaluate(() => window.__gfl.swings);
    await mp.touchscreen.tap(360, 650);
    await mp.waitForTimeout(500); // 斬撃完了を待つ
    const s1 = await mp.evaluate(() => window.__gfl.swings);
    if (!(s1 > s0)) errors.push(`パネル${state}の状態で右下タップしても攻撃が出ない swings ${s0} -> ${s1}`);
    return s1 - s0;
  };
  const closedSw = await tapAttack('閉じた');
  await mp.touchscreen.tap(...(await (async () => { const b = await mp.locator('button[data-option="tuningToggle"]').boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; })()));
  if (!(await mp.isVisible('[data-tuning="body"]'))) errors.push('タップでスライダー群が開かない');
  const openSw = await tapAttack('開いた');
  console.log(`smoke: mobile tap attack closed=${closedSw} open=${openSw}`);
  await checkViews(async () => lightDraw(await ctx.newPage()), 'mobile', true);
  // URL 共有: クエリなし = 既定値（空クエリ）。クエリ付き URL を開くと設定が復元され、未知/不正な値は無視される
  const q0 = await mp.evaluate(() => window.__urlState && window.__urlState.query());
  if (q0 !== '') errors.push(`クエリなしで既定値になっていない query=${q0}`);
  const query = 'hitFeedback=1&cameraShake=1&enemyAI=1&sparks=0&hitStopMode=keepMove&knockbackSpeed=12&aiTelegraphTime=1.5&bogus=3&hitStopFirst=abc&hitReaction=maybe&stagger=xyz';
  // PBI-14d: スマホ（390px）でも突きの帯が見える（伸び切ったら軌跡を止めて撮る）
  {
    const sp2 = tickify(await lightDraw(await ctx.newPage())); // PBI-63: tick 送り
    sp2.on('pageerror', (e) => errors.push(`pageerror(spear-mobile): ${e.message}`));
    await sp2.goto(`${pathToFileURL(html).href}?weapon=spear&hitFeedback=1`);
    await sp2.waitForFunction(() => window.__gfl?.weapon === 'spear', null, { timeout: 3000 }).catch(() => {});
    await sp2.waitForTimeout(300);
    // PBI-35: 縦長画面では横向きの突きが右端で切れる。届く敵のうち画面の上方向（-z）に最も近い敵へ向けて撮る
    const mt = await sp2.evaluate(() => {
      if (window.__ai.enabled) window.__ai.toggle();
      const L = window.__tuning.get('spearLength');
      const p = window.__player.position;
      const es = window.__enemies.map((e) => ({ id: e.id, dx: e.root.position.x - p.x, dz: e.root.position.z - p.z }))
        .map((e) => ({ ...e, d: Math.hypot(e.dx, e.dz) })).filter((e) => e.d < L * 0.9);
      if (!es.length) return null;
      const t = es.reduce((a, b) => (-b.dz / b.d > -a.dz / a.d ? b : a));
      window.__player.facing = Math.atan2(-t.dz, t.dx);
      window.__smokeEach(() => { if (window.__gfl.trailReach > L * 0.9) { window.__gfl.freezeFx = true; return false; } });
      return { id: t.id, d: t.d, up: -t.dz / t.d, hits: window.__gfl.hits };
    });
    if (!mt) errors.push('スマホの突き: 槍の届く範囲に敵がいない');
    await sp2.keyboard.press('Space');
    const mLine = await sp2.waitForFunction(() => window.__gfl.freezeFx, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!mLine) errors.push('スマホで突きの軌跡が伸び切らない');
    const mHit = mt ? await sp2.waitForFunction((h) => window.__gfl.hits > h, mt.hits, { timeout: 1000, polling: 'raf' }).then(() => true, () => false) : false;
    if (!mHit) errors.push(`スマホの突きが敵に当たらない（ヒット 0） ${JSON.stringify(mt)}`);
    console.log(`smoke: spear mobile thrust -> ${mt?.id} d=${mt?.d.toFixed(2)} up=${mt?.up.toFixed(2)} hits=${await sp2.evaluate(() => window.__gfl.hits)}`);
    await sp2.waitForTimeout(100);
    await sp2.screenshot({ path: resolve(root, 'screenshots/smoke-spear-thrust-mobile.png') });
    await sp2.close();
  }
  // PBI-15c: スマホ（390px）でタップ長押し → 溜め → 離して振る。溜め中のハンマーの形をスクショ
  {
    const hp2 = await ctx.newPage();
    hp2.on('pageerror', (e) => errors.push(`pageerror(hammer-mobile): ${e.message}`));
    await hp2.goto(`${pathToFileURL(html).href}?weapon=hammer&hammerCharge=1`);
    await hp2.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
    await hp2.waitForTimeout(300);
    const cdp = await ctx.newCDPSession(hp2);
    const s0 = await hp2.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); return { swings: window.__gfl.swings, windup: window.__tuning.get('hammerWindup') }; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 360, y: 650 }] });
    await holdFor(hp2, s0.windup * 1000 + 250); // PBI-60: 実時間の待ちだと並列の負荷で charge<1 になることがあった
    const held = await hp2.evaluate(() => ({ swings: window.__gfl.swings, charge: window.__gfl.charge }));
    await hp2.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-mobile.png') });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const swung = await hp2.waitForFunction((s) => window.__gfl.swings > s, s0.swings, { timeout: 1500, polling: 'raf' }).then(() => true, () => false);
    const pw = await hp2.evaluate(() => window.__gfl.power);
    if (held.swings !== s0.swings || held.charge !== 1 || !swung || pw !== 1) errors.push(`スマホの長押しで溜め→離して振るにならない ${JSON.stringify({ held, swung, pw })}`);
    console.log(`smoke: hammer mobile hold charge=${held.charge} swung=${swung} power=${pw}`);
    await hp2.close();
  }
  // PBI-15e: スマホ（390px）で衝撃波の輪が読める（太さ・濃さ・カメラの沈みは URL から復元）
  {
    const sw2 = await ctx.newPage();
    sw2.on('pageerror', (e) => errors.push(`pageerror(shockwave-mobile): ${e.message}`));
    await sw2.goto(`${pathToFileURL(html).href}?weapon=hammer&hammerShockwave=1&shockwaveSpeed=4&shockwaveRingWidth=0.6&shockwaveRingOpacity=0.95&shockwaveCameraDip=0.3`);
    await sw2.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
    const sv = await sw2.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); return ['shockwaveRingWidth', 'shockwaveRingOpacity', 'shockwaveCameraDip'].map((k) => window.__tuning.get(k)); });
    if (sv.join() !== '0.6,0.95,0.3') errors.push(`URL から衝撃波の見た目が復元されない ${sv}`);
    await sw2.keyboard.press('Space');
    const ring = await sw2.waitForFunction(() => window.__shockwave.ringRadius > 1, null, { timeout: 3000, polling: 'raf' }).then(() => true, () => false);
    await sw2.evaluate(() => { window.__gfl.freezeFx = true; });
    await sw2.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-shockwave-mobile.png') });
    if (!ring) errors.push('スマホで衝撃波の輪が出ない');
    console.log(`smoke: shockwave mobile ring=${ring} look=${sv}`);
    await sw2.close();
  }
  const up = await ctx.newPage();
  up.on('pageerror', (e) => errors.push(`pageerror(url): ${e.message}`));
  up.on('console', (m) => { if (m.type() === 'error') errors.push(`console(url): ${m.text()}`); });
  await up.goto(`${pathToFileURL(html).href}?${query}`);
  await up.waitForTimeout(500);
  const restored = await up.evaluate(() => ({
    hitFeedback: window.__layers.isOn('hitFeedback'), hitReaction: window.__layers.isOn('hitReaction'), cameraShake: window.__layers.isOn('cameraShake'),
    ai: window.__ai.enabled, sparks: window.__hitFeedbackParts.partOn('sparks'), sfx: window.__layers.isOn('sfx'),
    mode: window.__hitStop.mode, kb: window.__tuning.get('knockbackSpeed'), tele: window.__tuning.get('aiTelegraphTime'),
    q: window.__urlState.query(),
  }));
  const expect = { hitFeedback: true, hitReaction: false, cameraShake: true, ai: true, sparks: false, sfx: false, mode: 'keepMove', kb: 12, tele: 1.5 };
  for (const [k, v] of Object.entries(expect)) if (restored[k] !== v) errors.push(`URL から ${k} が復元されない ${restored[k]} (期待 ${v})`);
  const want = new URLSearchParams('hitFeedback=1&cameraShake=1&enemyAI=1&sparks=0&hitStopMode=keepMove&knockbackSpeed=12&aiTelegraphTime=1.5');
  const got = new URLSearchParams(restored.q);
  if ([...want].some(([k, v]) => got.get(k) !== v) || [...got].length !== [...want].length) errors.push(`復元後の書き出しが元と一致しない ${restored.q}`);
  if (!(await up.locator('button[data-layer="hitFeedback"]').textContent()).includes('ON')) errors.push('URL 復元後に層ボタン表示が更新されていない');
  // URL をコピー: タップで反応（コピー済み表示 or 選択可能テキストのフォールバック）し、URL を開き直すと同じ設定
  await up.tap('button[data-option="tuningToggle"]');
  await up.tap('button[data-option="shareUrl"]');
  await up.waitForTimeout(200);
  const label = await up.locator('button[data-option="shareUrl"]').textContent();
  const fb = await up.isVisible('[data-share="url"]');
  if (!fb && !label.includes('コピーしました')) errors.push(`URL をコピーが反応しない label=${label}`);
  const shared = await up.evaluate(() => window.__urlState.url());
  await up.goto(shared);
  await up.waitForTimeout(300);
  const q2 = await up.evaluate(() => window.__urlState.query());
  if (q2 !== restored.q) errors.push(`共有 URL を開き直すと設定が変わる ${q2} != ${restored.q}`);
  console.log(`smoke: url share restored q=${restored.q} copy=${fb ? 'fallback' : 'clipboard'}`);
  await up.close();
  // スマホ幅: URL で層3b を ON にしてタップ攻撃 → ダメージ数字を撮影（読める大きさの確認用）
  const dp = tickify(await lightDraw(await ctx.newPage())); // PBI-55c: tick 送り
  dp.on('pageerror', (e) => errors.push(`pageerror(dmg-mobile): ${e.message}`));
  dp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(dmg-mobile): ${m.text()}`); });
  await dp.goto(`${pathToFileURL(html).href}?uiFeedback=1&uiCombo=1&comboMinShow=1`);
  await dp.waitForTimeout(800);
  if (!(await dp.evaluate(() => window.__layers.isOn('uiFeedback')))) errors.push('URL から uiFeedback が復元されない');
  await dp.evaluate(() => { window.__gfl.freezeFx = true; });
  await dp.touchscreen.tap(360, 650);
  const mPopped = await dp.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  if (!mPopped) errors.push('スマホ幅で層3b ON のヒットでダメージ数字が出ない');
  else await dp.screenshot({ path: resolve(root, 'screenshots/smoke-damage-mobile.png') });
  // スマホ幅パネル配置（PBI-03b3）: 層ボタン列は既定で折りたたみ・1 タップで開閉。調整値は下部のボトムシート（40vh 以下）
  if (await dp.isVisible('button[data-layer="hitFeedback"]')) errors.push('スマホ幅で層ボタン列が既定で折りたたまれていない');
  await dp.tap('button[data-option="layersToggle"]');
  if (!(await dp.isVisible('button[data-layer="hitFeedback"]'))) errors.push('層 ▼ のタップで層ボタン列が開かない');
  await dp.tap('button[data-option="layersToggle"]');
  if (await dp.isVisible('button[data-layer="hitFeedback"]')) errors.push('層 ▲ のタップで層ボタン列が閉じない');
  await dp.evaluate(() => { window.__gfl.freezeFx = false; });
  await dp.waitForTimeout(1500);
  await dp.tap('button[data-option="tuningToggle"]');
  const sheet = await dp.locator('[data-tuning="body"]').boundingBox();
  const vh = 700;
  if (!sheet || sheet.height > vh * 0.4 + 1 || sheet.y + sheet.height < vh - 1) errors.push(`調整値がボトムシート（下端・高さ 40vh 以下）になっていない ${JSON.stringify(sheet)}`);
  else if (sheet.x + sheet.width > 360) errors.push(`ボトムシートが右下の攻撃タップ位置を覆う ${JSON.stringify(sheet)}`);
  // PBI-32: シート展開中は左下の hits 表示をシート上端の上へ逃がす（画面内・シートと重ならない）
  {
    const hudBox = await dp.locator('[data-ui="hud"]').boundingBox();
    if (!hudBox || !sheet || hudBox.y + hudBox.height > sheet.y || hudBox.y < 0) errors.push(`シート展開中に hits 表示がシートに重なる/画面外 hud=${JSON.stringify(hudBox)} sheet=${JSON.stringify(sheet)}`);
    await dp.screenshot({ path: resolve(root, 'screenshots/smoke-mobile-sheet-hud.png') });
    console.log(`smoke: mobile sheet hud ${JSON.stringify(hudBox)}`);
  }
  await dp.evaluate(() => { window.__gfl.freezeFx = true; });
  const sw0 = await dp.evaluate(() => window.__gfl.swings);
  await dp.touchscreen.tap(360, 650);
  const mPopped2 = await dp.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  if (!(await dp.evaluate((s) => window.__gfl.swings > s, sw0))) errors.push('ボトムシート表示中に右下タップで攻撃が出ない');
  if (mPopped2) await dp.screenshot({ path: resolve(root, 'screenshots/smoke-mobile-sheet.png') });
  else errors.push('ボトムシート表示中のヒットでダメージ数字が出ない');
  // コンボ表示（スマホ幅）: ボトムシート・層ボタン列と重ならない（左上）
  const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const mCombo = await dp.waitForFunction(() => window.__gfl.combo > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  const comboBox = await dp.locator('[data-ui="combo"]').boundingBox();
  if (!mCombo) errors.push('スマホ幅でコンボが出ない');
  else if (overlap(comboBox, sheet)) errors.push(`コンボがボトムシートに重なる ${JSON.stringify(comboBox)}`);
  await dp.tap('button[data-option="tuningToggle"]');
  await dp.tap('button[data-option="layersToggle"]');
  for (const id of ['hitFeedback', 'uiCombo', 'layersToggle']) {
    const sel = id === 'layersToggle' ? 'button[data-option="layersToggle"]' : `button[data-layer="${id}"]`;
    if (overlap(comboBox, await dp.locator(sel).boundingBox())) errors.push(`コンボが層ボタン ${id} に重なる ${JSON.stringify(comboBox)}`);
  }
  if (mCombo) await dp.screenshot({ path: resolve(root, 'screenshots/smoke-combo-mobile.png') });
  // 武器切替（PBI-12b）スマホ: ボタンのタップで切替。ボタンはコンボ（最大サイズ・ポップ中）・ボトムシート・層ボタン・右端の攻撃タップ領域と重ならない
  {
    const wbtn = 'button[data-option="weaponSwitch"]';
    if (!(await dp.isVisible(wbtn))) errors.push('スマホ幅で武器切替ボタンが出ていない');
    const wBox = await dp.locator(wbtn).boundingBox();
    // コンボの最悪サイズ（数字の最大文字サイズ × ポップ拡大）を作って測る
    const comboMax = await dp.evaluate(() => {
      const box = document.querySelector('[data-ui="combo"]');
      const num = box.firstElementChild;
      const prev = [box.style.display, box.style.transform, num.style.fontSize, num.textContent];
      box.style.display = 'block'; box.style.transform = 'scale(1.4)'; num.style.fontSize = `${34 * 1.5}px`; num.textContent = '99';
      const r = box.getBoundingClientRect();
      [box.style.display, box.style.transform, num.style.fontSize, num.textContent] = prev;
      return { x: r.x, y: r.y, width: r.width, height: r.height };
    });
    if (overlap(wBox, comboMax)) errors.push(`武器ボタンがコンボ表示（最大）に重なる btn=${JSON.stringify(wBox)} combo=${JSON.stringify(comboMax)}`);
    if (overlap(wBox, sheet)) errors.push(`武器ボタンがボトムシートに重なる ${JSON.stringify(wBox)}`);
    if (wBox && wBox.x + wBox.width > 390 - 64) errors.push(`武器ボタンが右端の攻撃タップ領域に掛かる ${JSON.stringify(wBox)}`);
    for (const sel of ['button[data-option="layersToggle"]', 'button[data-option="tuningToggle"]', 'button[data-layer="hitFeedback"]']) {
      if (overlap(wBox, await dp.locator(sel).boundingBox())) errors.push(`武器ボタンが ${sel} に重なる`);
    }
    await dp.tap('button[data-option="layersToggle"]'); // 層ボタン列を閉じる
    await dp.evaluate(() => { window.__gfl.freezeFx = false; });
    const sw = await dp.evaluate(() => window.__gfl.swings);
    await dp.tap(wbtn);
    await dp.waitForTimeout(100);
    const mw = await dp.evaluate(() => ({ id: window.__gfl.weapon, swings: window.__gfl.swings, label: document.querySelector('button[data-option="weaponSwitch"]').textContent }));
    if (mw.id !== 'greatsword') errors.push(`スマホでボタンをタップしても武器が切り替わらない ${JSON.stringify(mw)}`);
    if (mw.swings !== sw) errors.push('武器ボタンのタップで攻撃が出た');
    if (mw.label.includes('[Q]')) errors.push(`スマホ幅でキー表示が出ている ${mw.label}`);
    await dp.tap('button[data-option="tuningToggle"]'); // ボトムシートを開いた状態で撮る
    await dp.touchscreen.tap(360, 650);
    await dp.waitForTimeout(200);
    await dp.screenshot({ path: resolve(root, 'screenshots/smoke-weapon-mobile.png') });
    console.log(`smoke: weapon mobile btn=${JSON.stringify(wBox)} comboMax=${JSON.stringify(comboMax)} -> ${mw.id}`);
  }
  console.log(`smoke: mobile combo ${JSON.stringify(comboBox)}`);
  console.log(`smoke: mobile sheet ${JSON.stringify(sheet)}`);
  await dp.close();
  await ctx.close();
  }, true);
  // PBI-68a: ゲームパッド（tick 送り）。navigator.getGamepads を偽パッドに差し替え、ボタン/スティックの結果がキーボードと同じか、
  // Switch Pro の A/B（刻印）の割当、不感帯 5 点の移動の表、切断で押しが残らないか、接続表示が UI に重ならないかを見る
  T(async () => {
    const t0 = Date.now();
    const shots = [];
    const sizes = [[960, 540], [390, 844]];
    let tableLine = ''; let eqLine = ''; let swLine = ''; let dcLine = '';
    for (const [w, h] of sizes) {
      const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: w, height: h } })));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(gamepad): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(gamepad): ${e.message}`));
      await p.addInitScript(() => { window.__fakePads = []; navigator.getGamepads = () => window.__fakePads; });
      const open = (q = '') => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0${q}`);
      // n tick 進める。ev = [tick, 種類, ...]（その tick の step より前）: ['pad', id|null] 接続/切断、['b', 番号, 0/1]、['ax', x, y]、['k', 0/1, code, shift]
      const run = (o) => p.evaluate((o) => new Promise((res) => {
        const P = window.__player.position; const g = window.__gfl; const j = window.__jump;
        if (o.dz !== undefined) window.__padTuning.deadZone = o.dz;
        const mk = (id) => ({ id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [...Array(17)].map(() => ({ pressed: false, value: 0 })) });
        const fire = (n) => o.ev.forEach((e) => {
          if (e[0] !== n) return;
          const pad = window.__fakePads[0];
          if (e[1] === 'pad') window.__fakePads = e[2] ? [mk(e[2])] : [];
          else if (e[1] === 'b') { pad.buttons[e[2]] = { pressed: !!e[3], value: e[3] }; }
          else if (e[1] === 'ax') { pad.axes[0] = e[2]; pad.axes[1] = e[3]; }
          else if (e[1] === 'k') window.dispatchEvent(new KeyboardEvent(e[2] ? 'keydown' : 'keyup', { code: e[3], shiftKey: !!e[4] }));
        });
        P.set(0, 0, 0); j.lastX = 0; j.lastZ = 0;
        const s0 = [g.swings, g.evades, j.jumps, window.__pad.connects, window.__pad.disconnects];
        const r = { peak: 0, charged: 0 };
        let n = 0;
        const f = () => {
          n++;
          r.peak = Math.max(r.peak, P.y);
          if (window.__spearCharge.charging) r.charged++;
          if (n === o.n) {
            const t = document.querySelector('[data-ui="gamepad"]');
            res({ ...r, x: +P.x.toFixed(4), z: +P.z.toFixed(4), swings: g.swings - s0[0], evades: g.evades - s0[1], jumps: j.jumps - s0[2], conn: window.__pad.connects - s0[3], disc: window.__pad.disconnects - s0[4], weapon: g.weapon, view: window.__cameraView.mode, layout: window.__pad.layout, toast: t && t.style.display !== 'none' ? t.textContent : '' });
            return;
          }
          fire(n + 1);
          window.__smokeRaf(f);
        };
        fire(1);
        window.__smokeRaf(f);
      }), o);
      const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
      const PRO = 'Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)';
      if (w === 960) {
        // 操作ごとに パッド と キーボード を同じ URL・同じ tick で比べる（1 操作 1 読み込み x 2）
        const cases = [
          ['移動', '', [[1, 'ax', 1, 0], [21, 'ax', 0, 0]], [[1, 'k', 1, 'KeyD'], [21, 'k', 0, 'KeyD']], 30],
          ['十字', '', [[1, 'b', 12, 1], [21, 'b', 12, 0]], [[1, 'k', 1, 'KeyW'], [21, 'k', 0, 'KeyW']], 30],
          ['攻撃', '', [[1, 'b', 2, 1], [3, 'b', 2, 0]], [[1, 'k', 1, 'Space'], [3, 'k', 0, 'Space']], 40],
          ['防御', '&defense=1', [[1, 'b', 1, 1], [3, 'b', 1, 0]], [[1, 'k', 1, 'Space', 1], [3, 'k', 0, 'Space']], 40],
          ['ジャンプ', '&jump=1&jumpVariable=1', [[1, 'b', 0, 1], [40, 'b', 0, 0]], [[1, 'k', 1, 'KeyF'], [40, 'k', 0, 'KeyF']], 80],
          ['突撃', '&weapon=spear&spearCharge=1', [[1, 'b', 3, 1], [50, 'b', 3, 0]], [[1, 'k', 1, 'KeyK'], [50, 'k', 0, 'KeyK']], 70],
          ['武器', '', [[1, 'b', 5, 1], [3, 'b', 5, 0]], [[1, 'k', 1, 'KeyQ'], [3, 'k', 0, 'KeyQ']], 5],
          ['視点', '&cameraAngle=1', [[1, 'b', 4, 1], [3, 'b', 4, 0]], [[1, 'k', 1, 'KeyV'], [3, 'k', 0, 'KeyV']], 5],
        ];
        const eq = [];
        const pick = (r) => ({ x: r.x, z: r.z, swings: r.swings, evades: r.evades, jumps: r.jumps, peak: +r.peak.toFixed(3), charged: r.charged, weapon: r.weapon, view: r.view });
        for (const [name, q, padEv, keyEv, n] of cases) {
          await open(q);
          const a = await run({ n, ev: [[1, 'pad', XBOX], ...padEv.map(([t, ...e]) => [t + 1, ...e])] });
          await open(q);
          const b = await run({ n, ev: [[1, 'pad', null], ...keyEv.map(([t, ...e]) => [t + 1, ...e])] });
          const [pa, pb] = [pick(a), pick(b)];
          const did = { 移動: pa.x > 0, 十字: pa.z < 0, 攻撃: pa.swings === 1, 防御: pa.evades === 1, ジャンプ: pa.jumps === 1, 突撃: pa.charged > 0, 武器: pa.weapon !== 'sword', 視点: pa.view !== 'overhead' }[name];
          if (!did) errors.push(`PBI-68a ${name} がパッドで起きない ${JSON.stringify(pa)}`);
          if (JSON.stringify(pa) !== JSON.stringify(pb)) errors.push(`PBI-68a ${name} がパッドとキーボードで違う pad=${JSON.stringify(pa)} key=${JSON.stringify(pb)}`);
          eq.push(`${name} ${name === '移動' || name === '十字' ? `${pa.x || pa.z}m` : name === '攻撃' ? `振り${pa.swings}` : name === '防御' ? `回避${pa.evades}` : name === 'ジャンプ' ? `${pa.peak}m` : name === '突撃' ? `${pa.charged}t` : name === '武器' ? pa.weapon : pa.view}`);
        }
        eqLine = eq.join(' ');
        // Switch Pro: 刻印 A（右 = 1）でジャンプ、刻印 B（下 = 0）で防御。Xbox は逆の位置
        await open('&defense=1&jump=1');
        const sw = [];
        for (const [id, b, want] of [[PRO, 1, 'jumps'], [PRO, 0, 'evades'], [XBOX, 0, 'jumps'], [XBOX, 1, 'evades']]) {
          const r = await run({ n: 60, ev: [[1, 'pad', id], [2, 'b', b, 1], [4, 'b', b, 0], [59, 'pad', null]] });
          const other = want === 'jumps' ? 'evades' : 'jumps';
          if (r[want] !== 1 || r[other] !== 0) errors.push(`PBI-68a ${id.slice(0, 14)} のボタン ${b} が ${want} にならない ${JSON.stringify(r)}`);
          sw.push(`${id.startsWith('Pro') ? 'Pro' : 'Xbox'} b${b}=${want === 'jumps' ? 'ジャンプ' : '防御'}`);
        }
        swLine = sw.join(' ');
        // 切断: 攻撃（溜め）とジャンプを押したまま抜く → 押しが残らない（次の tick で attackHeld / jumpHeld が false）
        await open('&jump=1&weapon=hammer');
        const dc = await run({ n: 12, ev: [[1, 'pad', XBOX], [2, 'b', 2, 1], [2, 'b', 0, 1], [2, 'ax', 1, 0], [6, 'pad', null]] });
        const held = await p.evaluate(() => [...window.__input.keys].join());
        const x1 = dc.x;
        const dc2 = await run({ n: 10, ev: [] });
        if (dc.conn !== 1 || dc.disc !== 1 || !dc.toast.includes('切断') || dc2.x !== 0 || held !== '') errors.push(`PBI-68a 切断で押し/移動が残る ${JSON.stringify({ dc, dc2, held })}`);
        dcLine = `切断 接続${dc.conn} 切断${dc.disc} 抜いた後 10t の移動 ${dc2.x}m（抜く前 ${x1}m）`;
        // 不感帯 0〜0.3 の 5 点 x 傾き: 20 tick 右へ倒した移動距離（m）。傾き <= 不感帯は 0、外は (r - dz)/(1 - dz) に比例、1.0 はキーボードと同じ
        await open();
        const full = (await run({ ev: [[1, 'pad', null], [2, 'k', 1, 'KeyD'], [22, 'k', 0, 'KeyD']], n: 22 })).x;
        const rows = [];
        for (const dz of [0, 0.075, 0.15, 0.225, 0.3]) {
          const cells = [];
          let last = -1;
          for (const r of [0.05, 0.1, 0.2, 0.3, 0.6, 1]) {
            const m = await run({ n: 20, dz, ev: [[1, 'pad', XBOX], [1, 'ax', r, 0]] });
            const want = r <= dz ? 0 : full * Math.min(1, (r - dz) / (1 - dz));
            if (Math.abs(m.x - want) > 1e-3 || m.x < last || m.z !== 0) errors.push(`PBI-68a 不感帯 ${dz} 傾き ${r} の移動 ${m.x}m（計算 ${want.toFixed(4)}）`);
            last = m.x;
            cells.push(`${r}:${m.x.toFixed(2)}`);
          }
          rows.push(`dz${dz} ${cells.join(' ')}`);
          await run({ n: 2, dz: 0.15, ev: [[1, 'pad', null]] });
        }
        tableLine = `不感帯 x 傾き → 20t の移動m（キーボード ${full.toFixed(2)}）${rows.join(' | ')}`;
      }
      // 接続表示のスクショ: 他の UI に重ならない
      await open('&jump=1&defense=1');
      const c = await run({ n: 3, ev: [[1, 'pad', PRO]] });
      const ov = await uiOverlaps(p, '[data-ui="gamepad"]');
      if (!c.toast.includes('接続') || !ov.visible || !ov.inView || ov.over.length) errors.push(`PBI-68a ${w}x${h} 接続表示 ${JSON.stringify({ c, ov })}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-gamepad-${w}x${h}.png`) });
      shots.push(`${w}x${h} ${c.layout}「${c.toast}」重なり ${ov.over.length}`);
      await p.close();
    }
    console.log(`smoke: PBI-68a パッド=キーボード ${eqLine} | 割当 ${swLine} | ${dcLine}`);
    console.log(`smoke: PBI-68a ${tableLine}`);
    console.log(`smoke: PBI-68a 接続表示 ${shots.join(' / ')} -> screenshots/smoke-gamepad-{960x540,390x844}.png (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-68b1: パッド振動（tick 送り）。偽パッドの vibrationActuator.playEffect に渡した値を記録し、強さ・長さの倍率 5 点 x ヒット/止め/着地の表で
  // 倍率に比例するか（強さ = 磁力、長さ = ms。2 つを逆順に動かして取り違えも見る）、倍率 0・非対応・未接続・層 OFF で呼ばないか、層 OFF で毎 tick 同じかを見る
  T(async () => {
    const t0 = Date.now();
    const shots = [];
    let tableLine = ''; let noLine = ''; let eqLine = '';
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: w, height: h } })));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(padRumble): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(padRumble): ${e.message}`));
      await p.addInitScript(() => { window.__fakePads = []; navigator.getGamepads = () => window.__fakePads; window.__rumbleCalls = []; });
      const open = (q) => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0${q}`);
      // pad: 'ok' = 記録する playEffect / 'bad' = playEffect なし / 'none' = vibrationActuator なし / null = 未接続。keys = [tick, 押す1/離す0, code]（その tick の step より前）
      const run = (o) => p.evaluate((o) => new Promise((res) => {
        const P = window.__player.position; const j = window.__jump; const g = window.__gfl;
        for (const [k, v] of Object.entries(o.tune || {})) { const i = document.querySelector(`input[data-tuning="${k}"]`); i.value = v; i.dispatchEvent(new Event('input')); }
        const mk = (a) => ({ id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [...Array(17)].map(() => ({ pressed: false, value: 0 })),
          ...(a === 'none' ? {} : { vibrationActuator: a === 'bad' ? { type: 'dual-rumble' } : { type: 'dual-rumble', playEffect: (t, prm) => { window.__rumbleCalls.push([t, { ...prm }]); return Promise.resolve('complete'); } } }) });
        window.__fakePads = o.pad ? [mk(o.pad)] : [];
        window.__rumbleCalls = [];
        P.set(0, 0, 0); j.lastX = 0; j.lastZ = 0;
        const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const R = window.__padRumble; const c0 = [R.calls, R.skipped, R.failures];
        const trace = []; let n = 0;
        const fire = (t) => (o.keys || []).forEach(([k, on, code]) => { if (k === t) key(on, code); });
        const f = () => {
          n++;
          trace.push([g.tick, P.x.toFixed(4), P.y.toFixed(4), P.z.toFixed(4), g.hits, g.stoppedSteps, j.lands].join());
          if (n === o.n) { res({ calls: window.__rumbleCalls, cnt: [R.calls - c0[0], R.skipped - c0[1], R.failures - c0[2]], trace: trace.join(';'), hits: g.hits }); return; }
          fire(n + 1);
          window.__smokeRaf(f);
        };
        fire(1);
        window.__smokeRaf(f);
      }), o);
      const ATK = [[1, 1, 'Space'], [3, 0, 'Space']];
      const SLAM = [[1, 1, 'KeyF'], [8, 0, 'KeyF'], [10, 1, 'Space'], [12, 0, 'Space']];
      // 止めは振りの止めを 8 step にして、ヒット（60ms）より長くする。着地は当たりの半径を敵に届かない 0.5m に（着地だけ）
      const kinds = [
        ['ヒット', '&padRumble=1', ATK, 30, {}, [0.1, 0.35, 60]],
        ['止め', '&padRumble=1&hitFeedback=1', ATK, 30, { hitStopFirst: 8, hitStopMax: 20 }, [0.3, 0.35, 8000 / 60]],
        ['着地', '&padRumble=1&jump=1&jumpSlam=1', SLAM, 60, { slamRadius: 0.5 }, [0.5, 0.4, 180]],
      ];
      const close = (a, b) => Math.abs(a - b) < 1e-6;
      if (w === 960) {
        // 倍率 5 点: 強さ k、長さは逆順（取り違えを見分ける）
        const pts = [[0.25, 2], [0.5, 1.5], [1, 1], [1.5, 0.5], [2, 0.25]];
        const rows = [];
        for (const [name, q, keys, n, tune, base] of kinds) {
          const cells = [];
          for (const [ks, kl] of pts) {
            await open(q);
            const r = await run({ n, keys, pad: 'ok', tune: { ...tune, rumbleStrength: ks, rumbleLength: kl } });
            const c = r.calls[0];
            const want = [Math.min(1, base[0] * ks), Math.min(1, base[1] * ks), base[2] * kl];
            const got = c ? [c[1].strongMagnitude, c[1].weakMagnitude, c[1].duration] : [];
            if (!c || c[0] !== 'dual-rumble' || c[1].startDelay !== 0 || !want.every((v, i) => close(v, got[i])) || r.cnt[2]) errors.push(`PBI-68b1 ${name} 強さx${ks} 長さx${kl} の値 ${JSON.stringify(got)}（計算 ${JSON.stringify(want)}）${JSON.stringify(r.cnt)}`);
            cells.push(`${ks}/${kl}:${got.map((v, i) => (i < 2 ? v.toFixed(3) : v.toFixed(1))).join('/')}`);
          }
          rows.push(`${name} ${cells.join(' ')}`);
        }
        tableLine = `強さ/長さの倍率 → strong/weak/ms ${rows.join(' | ')}`;
        // 呼ばない: 倍率 0（強さ・長さ）・playEffect なし・vibrationActuator なし・未接続・層 OFF。どれもコンソールエラー 0（errors に積まれる）
        const no = [];
        for (const [label, q, pad, tune] of [['強さ0', '&padRumble=1', 'ok', { rumbleStrength: 0, rumbleLength: 1 }], ['長さ0', '&padRumble=1', 'ok', { rumbleStrength: 1, rumbleLength: 0 }],
          ['playEffectなし', '&padRumble=1', 'bad', {}], ['actuatorなし', '&padRumble=1', 'none', {}], ['未接続', '&padRumble=1', null, {}], ['層OFF', '', 'ok', {}]]) {
          for (const [name, kq, keys, n, tune2] of kinds) {
            await open(q + kq.replace('&padRumble=1', ''));
            const r = await run({ n, keys, pad, tune: { ...tune2, ...tune } });
            if (r.calls.length || r.cnt[0] || r.cnt[2] || (label === '層OFF') !== (r.cnt[1] === 0)) errors.push(`PBI-68b1 ${label} ${name} で呼んだ ${JSON.stringify({ calls: r.calls, cnt: r.cnt })}`);
          }
          no.push(label);
        }
        noLine = `呼ばない ${no.join('・')} x 3 種 = 0 回`;
        // 層 OFF と ON（パッドあり）・未接続で毎 tick 同じ（位置・ヒット数・止めた step・着地数）
        const eq = [];
        for (const [name, q, keys, n, tune] of kinds) {
          const tr = [];
          for (const [lay, pad] of [['', null], ['', 'ok'], ['&padRumble=1', 'ok']]) {
            await open(q.replace('&padRumble=1', '') + lay);
            tr.push((await run({ n, keys, pad, tune })).trace);
          }
          if (tr[0] !== tr[1] || tr[0] !== tr[2]) errors.push(`PBI-68b1 ${name} 層 ON/OFF・パッド有無で tick ごとの値が違う`);
          eq.push(`${name} ${n}t`);
        }
        eqLine = `毎 tick 一致（未接続OFF=接続OFF=接続ON）${eq.join(' ')}`;
      }
      // 各サイズ: 3 種を既定の倍率で 1 回ずつ + 層の列のスクショ（叩きつけの列にパッド振動）
      const one = [];
      for (const [name, q, keys, n, tune, base] of kinds) {
        await open(q);
        const r = await run({ n, keys, pad: 'ok', tune });
        const c = r.calls[0]?.[1];
        if (!c || !close(c.strongMagnitude, base[0]) || !close(c.duration, base[2])) errors.push(`PBI-68b1 ${w}x${h} ${name} ${JSON.stringify(r.calls[0])}`);
        one.push(`${name}${r.calls.length}`);
      }
      await open('&padRumble=1&jump=1');
      // 390x844 は層の列がボトムシートの中なので、パッド振動のボタンがあるかだけ見る。960x540 は列を開いて画面内か見る（PBI-70: 叩きつけの列の最後）
      const btn = await p.evaluate((pc) => { if (pc) document.querySelector('button[data-option="jumpSlamGroup"]').click(); const b = [...document.querySelectorAll(pc ? '[data-panel="layersJumpSlam"] button' : 'button')].find((x) => x.textContent.includes('パッド 振動')); const r = b.getBoundingClientRect(); return { t: b.textContent, out: pc && (r.left < 0 || r.right > innerWidth || r.bottom > innerHeight || r.width === 0) }; }, w === 960);
      if (!btn.t.includes('振動') || btn.out) errors.push(`PBI-68b1 ${w}x${h} 叩きつけの列のパッド振動ボタン ${JSON.stringify(btn)}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-pad-rumble-${w}x${h}.png`) });
      shots.push(`${w}x${h} ${one.join(' ')}「${btn.t}」`);
      await p.close();
    }
    console.log(`smoke: PBI-68b1 ${tableLine}`);
    console.log(`smoke: PBI-68b1 ${noLine} | ${eqLine}`);
    console.log(`smoke: PBI-68b1 ${shots.join(' / ')} -> screenshots/smoke-pad-rumble-{960x540,390x844}.png (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-68b2: パッドで層パネル（tick 送り）。偽パッドで Back を押して開き、十字キー + A だけで全層・全スライダーに届くか、A で層が切り替わるか、
  // 左右でスライダーの値が 1 目盛り動くか、開いている間は移動・攻撃が効かないか、B で閉じても防御にならないか、閉じた後は十字キーの移動がキーボードと毎 tick 同じかを見る
  T(async () => {
    const t0 = Date.now();
    const shots = [];
    const lines = [];
    const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: w, height: h } })));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(padNav): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(padNav): ${e.message}`));
      await p.addInitScript(() => {
        window.__fakePads = []; navigator.getGamepads = () => window.__fakePads;
        const raf = (f) => (window.__smokeRaf || requestAnimationFrame)(f);
        const tick = (n = 1) => new Promise((res) => { let k = 0; const f = () => (k++ < n ? raf(f) : res()); f(); });
        const set = (b, v) => { window.__fakePads[0].buttons[b] = { pressed: !!v, value: v }; };
        window.__nv = {
          tick, set,
          connect: (id) => { window.__fakePads = [{ id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [...Array(17)].map(() => ({ pressed: false, value: 0 })) }]; },
          press: async (b) => { set(b, 1); await tick(1); set(b, 0); await tick(1); },
        };
      });
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&defense=1`);
      await p.evaluate(() => window.__layers && true); // 読み込み待ち
      const r = await p.evaluate(async (id) => {
        const N = window.__nv; const nav = window.__padNav; const g = window.__gfl; const P = window.__player.position;
        const out = { errs: [] };
        N.connect(id); await N.tick(2);
        await N.press(8);
        if (!nav.open || !nav.selected) { out.errs.push('Back で開かない'); return out; }
        out.start = nav.selected.dataset.layer || nav.selected.dataset.option;
        // スマホ幅は層の列が畳まれているので、最初の選択（層 ▼）を A で開いて下で最初の層へ
        if (nav.selected.dataset.option === 'layersToggle') { await N.press(0); for (let i = 0; i < 20 && !nav.selected.dataset.layer; i++) await N.press(13); }
        // A で層を切り替える（もう一度 A で戻す）
        const first = nav.selected;
        const a0 = first.getAttribute('aria-pressed');
        await N.press(0);
        const a1 = first.getAttribute('aria-pressed');
        await N.press(0);
        out.toggle = `${first.dataset.layer || first.dataset.option} ${a0}→${a1}→${first.getAttribute('aria-pressed')}`;
        if (!first.dataset.layer || a0 === a1 || first.getAttribute('aria-pressed') !== a0) out.errs.push(`A で層が切り替わらない ${out.toggle}`);
        // 開いている間は移動・攻撃が効かない（スティック・十字右・攻撃ボタンを 20 tick）
        const x0 = P.x; const z0 = P.z; const s0 = g.swings;
        window.__fakePads[0].axes[0] = 1; N.set(15, 1); N.set(2, 1);
        await N.tick(20);
        window.__fakePads[0].axes[0] = 0; N.set(15, 0); N.set(2, 0);
        await N.tick(2);
        out.blocked = { dx: +(P.x - x0).toFixed(4), dz: +(P.z - z0).toFixed(4), swings: g.swings - s0 };
        if (out.blocked.dx || out.blocked.dz || out.blocked.swings) out.errs.push(`開いている間に動く ${JSON.stringify(out.blocked)}`);
        // 全層に十字キー（下）+ A（閉じたグループ・層の開閉を開く）だけで届く
        const name = (e) => e.dataset.layer || e.dataset.tuning || e.dataset.option || '';
        const allL = [...document.querySelectorAll('[data-layer]')].map((e) => e.dataset.layer);
        const seenL = new Set(); let moves = 0;
        await N.press(14); await N.press(15); // 左右（列移動）もエラーなく動く
        for (; moves < 600 && seenL.size < allL.length; moves++) {
          const e = nav.selected;
          if (e.getAttribute('aria-expanded') === 'false' && e.dataset.option !== 'tuningToggle') await N.press(0);
          if (e.dataset.layer) seenL.add(e.dataset.layer);
          await N.press(13);
        }
        out.layers = `${seenL.size}/${allL.length} ${moves}手`;
        if (seenL.size !== allL.length) out.errs.push(`届かない層 ${allL.filter((l) => !seenL.has(l)).join(',')}`);
        // 調整値を開いて全スライダーへ（上で回る）
        for (let i = 0; i < 300 && name(nav.selected) !== 'tuningToggle'; i++) await N.press(12);
        await N.press(0);
        const allS = [...document.querySelectorAll('input[data-tuning]')].map((e) => e.dataset.tuning);
        const seenS = new Set(); moves = 0;
        for (; moves < 300 && seenS.size < allS.length; moves++) {
          if (nav.selected.dataset.tuning) seenS.add(nav.selected.dataset.tuning);
          await N.press(13);
        }
        out.sliders = `${seenS.size}/${allS.length} ${moves}手`;
        if (seenS.size !== allS.length) out.errs.push(`届かないスライダー ${allS.filter((l) => !seenS.has(l)).join(',')}`);
        // 左右で 1 目盛り
        for (let i = 0; i < 300 && !(nav.selected.dataset.tuning && +nav.selected.value < +nav.selected.max); i++) await N.press(13);
        const sl = nav.selected; const sid = sl.dataset.tuning; const st = +sl.step;
        const v0 = window.__tuning.get(sid); await N.press(15); const v1 = window.__tuning.get(sid); await N.press(14); const v2 = window.__tuning.get(sid);
        out.slider = `${sid} ${v0}→${v1}→${v2}`;
        if (Math.abs(v1 - Math.min(+sl.max, v0 + st)) > 1e-9 || Math.abs(v2 - v0) > 1e-9) out.errs.push(`左右で値が 1 目盛り動かない ${out.slider}`);
        // 選択中の枠が見える（画面内・枠あり・その位置で一番上）
        const b = sl.getBoundingClientRect(); const cs = getComputedStyle(sl);
        const top = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
        out.ring = { style: cs.outlineStyle, inView: b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight, top: !!top && (top === sl || sl.contains(top)) };
        if (out.ring.style !== 'solid' || !out.ring.inView || !out.ring.top) out.errs.push(`選択中の枠が見えない ${JSON.stringify(out.ring)}`);
        return out;
      }, XBOX);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-pad-panel-${w}x${h}.png`) });
      // B で閉じる: 押し続けても防御にならず、枠が消え、閉じた後の十字キーの移動はキーボードと毎 tick 同じ
      const c = await p.evaluate(async () => {
        const N = window.__nv; const nav = window.__padNav; const g = window.__gfl; const P = window.__player.position; const j = window.__jump;
        const out = { errs: [] };
        const sel = nav.selected;
        const e0 = g.evades;
        N.set(1, 1); await N.tick(10); N.set(1, 0); await N.tick(2);
        out.close = { open: nav.open, evades: g.evades - e0, ring: sel.style.outline };
        if (nav.open || out.close.evades || out.close.ring) out.errs.push(`B で閉じない/防御になる/枠が残る ${JSON.stringify(out.close)}`);
        const trace = async (down, up) => { P.set(0, 0, 0); j.lastX = 0; j.lastZ = 0; const t = []; down(); for (let i = 0; i < 20; i++) { await N.tick(1); t.push(`${P.x.toFixed(5)},${P.z.toFixed(5)}`); } up(); await N.tick(10); return t; };
        const tp = await trace(() => N.set(12, 1), () => N.set(12, 0));
        const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyW' }));
        const tk = await trace(() => key('keydown'), () => key('keyup'));
        out.eq = `${tp.filter((v, i) => v === tk[i]).length}/${tk.length}`;
        if (tp.join() !== tk.join() || tp[19] === tp[0]) out.errs.push(`閉じた後の十字キーがキーボードと違う pad=${tp[19]} key=${tk[19]}`);
        return out;
      });
      for (const e of [...r.errs, ...c.errs]) errors.push(`PBI-68b2 ${w}x${h} ${e}`);
      lines.push(`${w}x${h} 開始 ${r.start} A ${r.toggle} | 層 ${r.layers} | スライダー ${r.slider ? r.sliders : '-'} ${r.slider ?? ''} | 開時 ${JSON.stringify(r.blocked)} | B閉 ${JSON.stringify(c.close?.evades)} | 閉後=キー ${c.eq}`);
      shots.push(`${w}x${h} 枠 ${JSON.stringify(r.ring)}`);
      await p.close();
    }
    lines.forEach((l) => console.log(`smoke: PBI-68b2 ${l}`));
    console.log(`smoke: PBI-68b2 ${shots.join(' / ')} -> screenshots/smoke-pad-panel-{960x540,390x844}.png (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-68b3: パッドの層パネルの仕上げ（tick 送り）。未接続では案内なし、接続中だけ「Back/− でパネル」、開いている間は LB/RB でページの先頭へ飛び
  // 一番下のスライダーまでの手数（Back・RB/LB・十字キー・A を 1 手）を数える。開いている間の LB/RB はゲームに渡らず、閉じた後の LB/RB は キーボードの V/Q と毎 tick 同じ
  T(async () => {
    const t0 = Date.now();
    const shots = [];
    const lines = [];
    const XBOX = 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)';
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: w, height: h } })));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(padPage): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(padPage): ${e.message}`));
      await p.addInitScript(() => {
        window.__fakePads = []; navigator.getGamepads = () => window.__fakePads;
        const raf = (f) => (window.__smokeRaf || requestAnimationFrame)(f);
        const tick = (n = 1) => new Promise((res) => { let k = 0; const f = () => (k++ < n ? raf(f) : res()); f(); });
        const set = (b, v) => { window.__fakePads[0].buttons[b] = { pressed: !!v, value: v }; };
        window.__nv = {
          tick, set,
          connect: (id) => { window.__fakePads = [{ id, index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [...Array(17)].map(() => ({ pressed: false, value: 0 })) }]; },
          press: async (b) => { set(b, 1); await tick(1); set(b, 0); await tick(1); },
        };
      });
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&defense=1`);
      await p.evaluate(() => window.__layers && true);
      const r = await p.evaluate(async (id) => {
        const N = window.__nv; const nav = window.__padNav; const T = window.__padTuning;
        const out = { errs: [] };
        const hintEl = () => document.querySelector('[data-ui="padHint"]');
        const hintShown = () => { const e = hintEl(); return !!e && e.style.display !== 'none' && e.getClientRects().length > 0; };
        const name = (e) => e?.dataset.layer || e?.dataset.tuning || e?.dataset.option || '';
        await N.tick(5);
        out.before = hintShown();
        if (out.before) out.errs.push('未接続なのに案内が出る');
        N.connect(id); await N.tick(2);
        out.closedText = hintShown() ? hintEl().textContent : '';
        if (out.closedText !== T.hint.closed.standard) out.errs.push(`接続中の案内 ${JSON.stringify(out.closedText)}`);
        // 案内がボタン・トーストと重ならない
        const hb = hintEl().getBoundingClientRect();
        const over = [...document.querySelectorAll('button, [data-ui="gamepad"]')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').filter((e) => { const b = e.getBoundingClientRect(); return b.left < hb.right && b.right > hb.left && b.top < hb.bottom && b.bottom > hb.top; });
        out.hintInView = hb.left >= 0 && hb.top >= 0 && hb.right <= innerWidth && hb.bottom <= innerHeight;
        if (over.length || !out.hintInView) out.errs.push(`案内が重なる/画面外 ${over.map((e) => e.dataset.option || e.dataset.ui || e.textContent).join(',')} ${JSON.stringify(hb)}`);
        let moves = 0; const mv = async (b) => { moves++; await N.press(b); };
        await mv(8);
        if (!nav.open) { out.errs.push('Back で開かない'); return out; }
        out.openText = hintEl().textContent;
        if (out.openText !== T.hint.open.standard) out.errs.push(`開いている時の案内 ${JSON.stringify(out.openText)}`);
        // スマホ幅: 層 ▼ を開かなくても調整値へ RB で届く。RB で調整値 ▼ へ
        const pg0 = nav.pages; const g = window.__gfl; const wp0 = g.weapon; const vm0 = window.__cameraView.mode;
        for (let i = 0; i < 40 && name(nav.selected) !== 'tuningToggle'; i++) await mv(5);
        out.toTuning = moves;
        if (name(nav.selected) !== 'tuningToggle') { out.errs.push('RB で調整値 ▼ に届かない'); return out; }
        await mv(0);
        const atToggle = moves;
        const all = () => nav.items();
        const sl = () => all().filter((e) => e.dataset.tuning);
        const last = sl()[sl().length - 1];
        out.sliders = sl().length; out.pagesIn = nav.pageStarts().filter((i) => all()[i].dataset.tuning).length;
        // RB で一番下のスライダーのページへ、下で一番下へ
        for (let i = 0; i < 60 && nav.selected !== last; i++) {
          const items = all(); const ci = items.indexOf(nav.selected); const li = items.indexOf(last);
          const next = nav.pageStarts().find((s) => s > ci);
          await mv(next !== undefined && next <= li ? 5 : 13);
        }
        out.rb = moves - atToggle; out.rbTotal = moves;
        if (nav.selected !== last) out.errs.push('RB + 下で一番下のスライダーに届かない');
        // LB: 一番下のスライダー → LB でそのページの先頭 → LB で前のページ
        const pi = (e) => all().indexOf(e);
        const s0 = pi(nav.selected); await N.press(4); const s1 = pi(nav.selected); await N.press(4); const s2 = pi(nav.selected);
        const st = nav.pageStarts(); const k = st.indexOf(s1);
        out.lb = `${s0}→${s1}→${s2}`;
        if (k < 1 || s1 >= s0 || s2 !== st[k - 1]) out.errs.push(`LB でページの先頭/前のページへ行かない ${out.lb} 先頭 ${st.join(',')}`);
        // 調整値 ▼ から LB（回って最後のページ）+ 上で一番下のスライダーへ
        for (let i = 0; i < 300 && name(nav.selected) !== 'tuningToggle'; i++) await N.press(12);
        let m2 = 0;
        for (let i = 0; i < 10 && pi(nav.selected) < pi(last); i++) { await N.press(4); m2++; } // 前のページへ回って一番下のページの次（初期化ボタン）まで
        for (let i = 0; i < 40 && nav.selected !== last; i++) { await N.press(pi(nav.selected) > pi(last) ? 12 : 13); m2++; }
        out.lbRoute = m2; out.lbTotal = atToggle + m2;
        if (out.lbTotal > 20) out.errs.push(`一番下のスライダーまで ${out.lbTotal} 手（20 手以内）`);
        if (nav.selected !== last) out.errs.push('LB + 上で一番下のスライダーに届かない');
        // 開いている間の LB/RB はゲームへ渡らない
        out.openGame = { pages: nav.pages - pg0, weapon: g.weapon === wp0, view: window.__cameraView.mode === vm0 };
        if (!out.openGame.weapon || !out.openGame.view) out.errs.push(`開いている間に LB/RB が武器・視点を変えた ${JSON.stringify(out.openGame)}`);
        return out;
      }, XBOX);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-pad-page-${w}x${h}.png`) });
      const c = await p.evaluate(async () => {
        const N = window.__nv; const nav = window.__padNav; const g = window.__gfl; const V = window.__cameraView;
        const out = { errs: [] };
        await N.press(1); await N.tick(2);
        if (nav.open) out.errs.push('B で閉じない');
        const pg = nav.pages;
        // 閉じた後: パッド LB/RB とキーボード V/Q を 1 回ずつ押し、武器・視点を毎 tick 比べる
        const trace = async (down, up) => { const t = []; down(); for (let i = 0; i < 6; i++) { await N.tick(1); t.push(`${g.weapon}/${V.mode}`); } up(); for (let i = 0; i < 6; i++) { await N.tick(1); t.push(`${g.weapon}/${V.mode}`); } return t; };
        const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code }));
        const res = [];
        for (const [b, code] of [[5, 'KeyQ'], [4, 'KeyV']]) {
          const w0 = `${g.weapon}/${V.mode}`;
          const tp = await trace(() => N.set(b, 1), () => N.set(b, 0));
          const w1 = `${g.weapon}/${V.mode}`;
          // 元に戻す（同じ数だけキーで回す）ではなく、比べるのは「押す前 → 押した後」の変わり方: パッドの後にキーで同じ所から
          const tk = await trace(() => key('keydown', code), () => key('keyup', code));
          const ch = (t, s) => t.map((v) => (v === s ? 0 : 1)).join('');
          const cp = ch(tp, w0); const ck = ch(tk, w1);
          res.push(`${b === 5 ? 'RB' : 'LB'} ${cp === ck ? 'eq' : 'NE'} ${w0}→${w1}`);
          if (cp !== ck || (b === 5 && !cp.includes('1'))) out.errs.push(`閉じた後の ${b === 5 ? 'RB' : 'LB'} がキーボードと違う pad=${tp.join()} key=${tk.join()}`);
        }
        out.closed = `${res.join(' / ')} pages+${nav.pages - pg}`;
        if (nav.pages !== pg) out.errs.push('閉じている間に LB/RB でページが動いた');
        window.__fakePads = []; await N.tick(2);
        const e = document.querySelector('[data-ui="padHint"]');
        if (e && e.style.display !== 'none') out.errs.push('切断後も案内が出る');
        return out;
      });
      for (const e of [...r.errs, ...(c.errs || [])]) errors.push(`PBI-68b3 ${w}x${h} ${e}`);
      lines.push(`${w}x${h} 案内 未接続${r.before ? 'あり' : 'なし'}→「${r.closedText}」→開「${r.openText}」 | スライダー ${r.sliders} 本 ${r.pagesIn} ページ | 一番下まで: Back+RB で調整値▼ ${r.toTuning} 手 + A + RB/下 ${r.rb} 手 = ${r.rbTotal} 手、調整値▼から LB+上 ${r.lbRoute} 手 = ${r.lbTotal} 手 | LB ${r.lb} | 開時 ${JSON.stringify(r.openGame)} | 閉後 ${c.closed}`);
      shots.push(`${w}x${h} 案内 画面内 ${r.hintInView}`);
      await p.close();
    }
    lines.forEach((l) => console.log(`smoke: PBI-68b3 ${l}`));
    console.log(`smoke: PBI-68b3 ${shots.join(' / ')} -> screenshots/smoke-pad-page-{960x540,390x844}.png (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-09a1 比較モード（入力の録画）: 層パネルの「録画/停止」で 10 秒（600 tick）録る。キー・タッチ（キャンバスのスティック/攻撃）・偽パッド（スティック + A）を混ぜ（イベントはキー 8 + ポインタ 5 + パッド A が出すキー）、
  // 記録 tick 数 = 経過 tick 数、書き出し（欄 + URL）→ URL ごと欄に貼って読み込み → 入力列（tick ごとのイベントとパッド移動）が完全一致するかを見る。390x844 は録画ボタンが押せるかだけ
  T(async () => {
    const t0 = Date.now();
    const out = [];
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const p = await lightDraw(await browser.newPage({ viewport: { width: w, height: h } }));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(record ${w}): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(record ${w}): ${e.message}`));
      await p.addInitScript(() => { window.__fakePads = []; navigator.getGamepads = () => window.__fakePads; });
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&defense=1&jump=1&fixedClock=1&smokeHold=1`);
      await p.evaluate(() => new Promise((res) => window.__smokeRaf(res)));
      if (!(await p.locator('button[data-option="record"]').isVisible())) await p.click('button[data-option="layersToggle"]');
      const view = await p.evaluate(() => { const b = document.querySelector('button[data-option="record"]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === b; });
      // PBI-09a2: 録画開始は読み込み直して tick 0 から録る
      await Promise.all([p.waitForEvent('load'), p.click('button[data-option="record"]')]);
      const started = await p.evaluate(() => window.__tape.recording && window.__gfl.tick === 0);
      if (!view || !started) errors.push(`PBI-09a1 ${w}x${h} 録画ボタンが押せない ${JSON.stringify({ view, started })}`);
      if (w !== 960) { out.push(`${w}x${h} ボタン ${view && started ? 'ok' : 'NG'}`); await p.close(); continue; }
      const r = await p.evaluate(async () => {
        const g = window.__gfl; const cv = document.querySelector('canvas');
        const key = (t, code, shift) => window.dispatchEvent(new KeyboardEvent(t, { code, shiftKey: !!shift }));
        const ptr = (t, id, x, y, el) => (el || window).dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true }));
        const pad = () => window.__fakePads[0];
        const mk = () => ({ id: 'fake', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [...Array(17)].map(() => ({ pressed: false, value: 0 })) });
        const ev = { 5: () => key('keydown', 'KeyW'), 40: () => key('keydown', 'Space'), 42: () => key('keyup', 'Space'), 80: () => key('keyup', 'KeyW'),
          120: () => key('keydown', 'Space', true), 135: () => key('keyup', 'Space'),
          200: () => ptr('pointerdown', 7, 100, 400, cv), 205: () => ptr('pointermove', 7, 140.5, 380.25), 260: () => ptr('pointerup', 7, 140.5, 380.25),
          280: () => ptr('pointerdown', 8, 800, 300, cv), 284: () => ptr('pointerup', 8, 800, 300),
          300: () => { window.__fakePads = [mk()]; }, 302: () => { pad().axes[0] = 0.8; pad().axes[1] = -0.5; },
          340: () => { pad().buttons[0] = { pressed: true, value: 1 }; }, 345: () => { pad().buttons[0] = { pressed: false, value: 0 }; },
          380: () => { pad().axes[0] = 0; pad().axes[1] = 0; }, 450: () => key('keydown', 'KeyA'), 520: () => key('keyup', 'KeyA') };
        const tick0 = g.tick;
        for (let i = 0; i < 600; i++) { ev[i]?.(); await new Promise((res) => window.__smokeRaf(res)); }
        document.querySelector('button[data-option="record"]').click();
        const L = window.__tape.last;
        return { ticks: g.tick - tick0, frames: L.frames.length, events: L.frames.reduce((a, f) => a + f.e.length, 0), padTicks: L.frames.filter((f) => f.p[0] !== 0).length, mem: JSON.stringify(L.frames) };
      });
      await p.click('button[data-option="tuningToggle"]');
      await p.click('button[data-option="recordExport"]');
      const code = await p.inputValue('[data-record="text"]');
      const url = p.url();
      await p.fill('[data-record="text"]', url);
      await p.evaluate(() => { window.__tape.last = null; });
      await p.click('button[data-option="recordImport"]');
      const same = await p.evaluate((mem) => JSON.stringify(window.__tape.last?.frames ?? null) === mem, r.mem);
      if (r.frames !== r.ticks || r.ticks !== 600) errors.push(`PBI-09a1 記録 tick 数 ${r.frames} ≠ 経過 tick 数 ${r.ticks}`);
      if (!same || !url.includes('rec=')) errors.push(`PBI-09a1 書き出し→読み込みで入力列が一致しない ${JSON.stringify({ same, url: url.includes('rec=') })}`);
      if (r.events < 13 || r.padTicks === 0) errors.push(`PBI-09a1 録った入力が想定と違う ${JSON.stringify({ events: r.events, padTicks: r.padTicks })}`);
      out.push(`${w}x${h} 経過 ${r.ticks} tick 記録 ${r.frames} tick イベント ${r.events} パッド移動 ${r.padTicks} tick 書き出し ${code.length} 字 読み込み一致 ${same}`);
      await p.close();
    }
    console.log(`smoke: PBI-09a1 録画 ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-09a2 比較モード（決定的な再生）: 剣・ハンマー・ジャンプ叩きつけの 3 場面で、録画（読み込み直して tick 0 から）→ 再生 3 回（読み込み直して同じ初期状態から）。
  // 毎 tick の状態（tick・プレイヤー位置・hits・プレイヤー HP・敵の位置）が録画中と 3 回とも一致するか。層を 1 つ変えて再生すると入力（録画）は同じで状態だけ変わるか。
  // 390x844 は再生ボタンが押せるか（押すと再生が始まるか）だけ
  T(async () => {
    const t0 = Date.now();
    const out = [];
    const N = 150;
    const scenes = [
      { name: '剣', q: 'weapon=sword&enemyAI=1&playerHurt=1&hitFeedback=1&hitReaction=1', flip: 'hitReaction',
        keys: [[5, 1, 'KeyW'], [20, 0, 'KeyW'], [30, 1, 'Space'], [33, 0, 'Space'], [50, 1, 'Space'], [53, 0, 'Space'], [70, 1, 'KeyD'], [72, 1, 'Space'], [75, 0, 'Space'], [95, 0, 'KeyD'], [100, 1, 'Space'], [103, 0, 'Space'], [125, 1, 'Space'], [128, 0, 'Space']] },
      { name: 'ハンマー', q: 'weapon=hammer&enemyAI=0&hitFeedback=1&hitReaction=1&hammerShockwave=1', flip: 'hammerShockwave',
        keys: [[5, 1, 'KeyD'], [5, 1, 'KeyW'], [8, 0, 'KeyD'], [8, 0, 'KeyW'], [20, 1, 'Space'], [24, 0, 'Space'], [110, 1, 'KeyA'], [130, 0, 'KeyA']] },
      { name: '叩きつけ', q: 'weapon=sword&enemyAI=1&playerHurt=1&hitReaction=1&jump=1&jumpSlam=1&jumpSlamStop=1&jumpSlamSink=1', flip: 'jumpSlamStop',
        keys: [[5, 1, 'KeyW'], [20, 0, 'KeyW'], [25, 1, 'KeyF'], [35, 0, 'KeyF'], [40, 1, 'Space'], [43, 0, 'Space'], [90, 1, 'KeyF'], [100, 0, 'KeyF'], [104, 1, 'Space'], [107, 0, 'Space']] },
    ];
    const reload = (p, fn, arg) => Promise.all([p.waitForEvent('load'), p.evaluate(fn, arg)]);
    const playOut = (p) => p.evaluate(async () => {
      for (let i = 0; window.__replay.playing && i < 1000; i++) await new Promise((res) => window.__smokeRaf(res));
      return { playing: window.__replay.playing, trace: JSON.stringify(window.__replayTrace), rec: JSON.stringify(window.__tape.last.frames), weapon: window.__gfl.weapon };
    });
    const replayView = (p) => p.evaluate(() => { const b = document.querySelector('button[data-option="replay"]'); b.scrollIntoView({ block: 'nearest' }); const r = b.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === b; });
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const p = await lightDraw(await browser.newPage({ viewport: { width: w, height: h } }));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(replay ${w}): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(replay ${w}): ${e.message}`));
      for (const sc of w === 960 ? scenes : scenes.slice(0, 1)) {
        await p.goto(`${pathToFileURL(html).href}?${sc.q}&fixedClock=1&smokeHold=1`);
        await reload(p, () => document.querySelector('button[data-option="record"]').click());
        const rec = await p.evaluate(async ({ keys, N }) => {
          const g = window.__gfl;
          for (let i = 0; g.tick < N && i < N * 4; i++) {
            const t = g.tick;
            keys.filter((k) => k[0] === t).forEach(([, on, code]) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code })));
            await new Promise((res) => window.__smokeRaf(res));
          }
          document.querySelector('button[data-option="record"]').click();
          return { trace: JSON.stringify(window.__replayTrace), rec: JSON.stringify(window.__tape.last.frames), hits: g.hits, ticks: g.tick };
        }, { keys: sc.keys, N });
        if (w !== 960) {
          // 再生ボタンが画面内で押せる（要素の中心が自分）→ 押すと読み込み直して再生が始まる
          const view = await replayView(p);
          await Promise.all([p.waitForEvent('load'), p.click('button[data-option="replay"]')]);
          const r = await playOut(p);
          const ok = view && r.trace === rec.trace;
          if (!ok) errors.push(`PBI-09a2 ${w}x${h} 再生ボタンが押せない/再生が一致しない ${JSON.stringify({ view, same: r.trace === rec.trace })}`);
          out.push(`${w}x${h} 再生ボタン ${ok ? 'ok' : 'NG'}`);
          continue;
        }
        const plays = [];
        for (let k = 0; k < 3; k++) {
          if (k === 0 && sc === scenes[0]) {
            // 960x540 でも再生ボタンが画面内で押せる（1 回目はマウスで押す）
            const view = await replayView(p);
            if (!view) errors.push(`PBI-09a2 ${w}x${h} 再生ボタンが押せない`);
            out.push(`${w}x${h} 再生ボタン ${view ? 'ok' : 'NG'}`);
            await Promise.all([p.waitForEvent('load'), p.click('button[data-option="replay"]')]);
          } else await reload(p, () => document.querySelector('button[data-option="replay"]').click());
          plays.push(await playOut(p));
        }
        await reload(p, (id) => { window.__layers.toggle(id); document.querySelector('button[data-option="replay"]').click(); }, sc.flip);
        const flip = await playOut(p);
        const same = plays.filter((r) => !r.playing && r.trace === rec.trace && r.rec === rec.rec).length;
        const firstDiff = JSON.parse(flip.trace).find((row, i) => JSON.stringify(row) !== JSON.stringify(JSON.parse(rec.trace)[i]))?.[0] ?? '-';
        const n = JSON.parse(rec.trace).length;
        if (same !== 3 || n !== N || rec.hits === 0) errors.push(`PBI-09a2 ${sc.name} 再生 3 回が録画と毎 tick 一致しない ${JSON.stringify({ same, n, hits: rec.hits })}`);
        if (flip.rec !== rec.rec || flip.trace === rec.trace) errors.push(`PBI-09a2 ${sc.name} 層 ${sc.flip} を変えた再生で 入力同じ=${flip.rec === rec.rec} 結果が変わる=${flip.trace !== rec.trace}`);
        out.push(`${sc.name} ${n} tick hits ${rec.hits} 再生一致 ${same}/3 ${sc.flip} 反転: 入力同じ ${flip.rec === rec.rec} 結果の差 tick ${firstDiff}〜`);
      }
      await p.close();
    }
    console.log(`smoke: PBI-09a2 再生 ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-09b1 比較モード（2 構成の同時シミュレーション）: 剣・ハンマー・叩きつけで、録画 → 単独再生（層 flip を反転 = B 構成）→ 比較再生（cmp= に B 構成）→ 比較再生（A=B 構成）。
  // 比較再生の A が録画（= A の単独再生。09a2）と、B（iframe）が B の単独再生と毎 tick 一致するか。A=B 構成なら A と B が毎 tick 一致するか。
  // 390x844 は既定（B = 全層 OFF）で始めて B も tick が進み、表示ボタンと B キーで B の iframe が前に出るか（スクショ）
  T(async () => {
    const t0 = Date.now();
    const out = [];
    const N = 150;
    const scenes = [
      { name: '剣', q: 'weapon=sword&enemyAI=1&playerHurt=1&hitFeedback=1&hitReaction=1', flip: 'hitReaction',
        keys: [[5, 1, 'KeyW'], [20, 0, 'KeyW'], [30, 1, 'Space'], [33, 0, 'Space'], [50, 1, 'Space'], [53, 0, 'Space'], [70, 1, 'KeyD'], [72, 1, 'Space'], [75, 0, 'Space'], [95, 0, 'KeyD'], [100, 1, 'Space'], [103, 0, 'Space'], [125, 1, 'Space'], [128, 0, 'Space']] },
      { name: 'ハンマー', q: 'weapon=hammer&enemyAI=0&hitFeedback=1&hitReaction=1&hammerShockwave=1', flip: 'hammerShockwave',
        keys: [[5, 1, 'KeyD'], [5, 1, 'KeyW'], [8, 0, 'KeyD'], [8, 0, 'KeyW'], [20, 1, 'Space'], [24, 0, 'Space'], [110, 1, 'KeyA'], [130, 0, 'KeyA']] },
      { name: '叩きつけ', q: 'weapon=sword&enemyAI=1&playerHurt=1&hitReaction=1&jump=1&jumpSlam=1&jumpSlamStop=1&jumpSlamSink=1', flip: 'jumpSlamStop',
        keys: [[5, 1, 'KeyW'], [20, 0, 'KeyW'], [25, 1, 'KeyF'], [35, 0, 'KeyF'], [40, 1, 'Space'], [43, 0, 'Space'], [90, 1, 'KeyF'], [100, 0, 'KeyF'], [104, 1, 'Space'], [107, 0, 'Space']] },
    ];
    const reload = (p, fn, arg) => Promise.all([p.waitForEvent('load'), p.evaluate(fn, arg)]);
    // 再生が終わるまで（比較中は B の準備待ちも）tick 送り。B の trace は先頭 N tick
    const playOut = (p) => p.evaluate(async (N) => {
      for (let i = 0; (window.__replay.playing || !window.__cmp.ready) && i < 1000; i++) await new Promise((res) => window.__smokeRaf(res));
      const b = window.__cmp.b;
      return { active: window.__cmp.active, a: JSON.stringify(window.__replayTrace), b: b ? JSON.stringify(b.trace.slice(0, N)) : null };
    }, N);
    // URL に cmp=（B の ON の層。flip = A の層 flip だけ反転、それ以外 = A と同じ）を付けて再生ボタン
    const cmpPlay = (p, flip) => reload(p, (flip) => {
      const on = window.__layers.ids().filter((id) => (id === flip ? !window.__layers.isOn(id) : window.__layers.isOn(id)));
      const q = new URLSearchParams(location.search);
      q.set('cmp', on.join(','));
      history.replaceState(null, '', `${location.href.split('?')[0]}?${q}`);
      document.querySelector('button[data-option="replay"]').click();
    }, flip);
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(compare 960): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(compare 960): ${e.message}`));
    for (const sc of scenes) {
      await p.goto(`${pathToFileURL(html).href}?${sc.q}&fixedClock=1&smokeHold=1`);
      await reload(p, () => document.querySelector('button[data-option="record"]').click());
      const rec = await p.evaluate(async ({ keys, N }) => {
        const g = window.__gfl;
        for (let i = 0; g.tick < N && i < N * 4; i++) {
          const t = g.tick;
          keys.filter((k) => k[0] === t).forEach(([, on, code]) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code })));
          await new Promise((res) => window.__smokeRaf(res));
        }
        document.querySelector('button[data-option="record"]').click();
        return { trace: JSON.stringify(window.__replayTrace), hits: g.hits };
      }, { keys: sc.keys, N });
      await reload(p, (id) => { window.__layers.toggle(id); document.querySelector('button[data-option="replay"]').click(); }, sc.flip);
      const soloB = await playOut(p);
      await p.evaluate((id) => window.__layers.toggle(id), sc.flip); // A 構成へ戻す（読み込み直しは次の比較再生で）
      await cmpPlay(p, sc.flip);
      const c = await playOut(p);
      await cmpPlay(p, null);
      const same = await playOut(p);
      const n = JSON.parse(rec.trace).length;
      const ok = n === N && rec.hits > 0 && c.active && soloB.a !== rec.trace && c.a === rec.trace && c.b === soloB.a && same.a === rec.trace && same.b === same.a;
      if (!ok) errors.push(`PBI-09b1 ${sc.name} 比較の並走が単独再生と毎 tick 一致しない ${JSON.stringify({ n, hits: rec.hits, active: c.active, A: c.a === rec.trace, B: c.b === soloB.a, flipDiffers: soloB.a !== rec.trace, sameA: same.a === rec.trace, sameAB: same.b === same.a })}`);
      out.push(`${sc.name} ${n} tick hits ${rec.hits} A=単独 ${c.a === rec.trace} B(${sc.flip} 反転)=単独 ${c.b === soloB.a} A=B 構成で一致 ${same.b === same.a}`);
    }
    await p.close();
    // 390x844: 比較ボタンで始める（既定 B = 全層 OFF）→ B も tick が進む → 表示ボタン・B キーで切替
    const m = await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } }));
    m.on('console', (e) => { if (e.type() === 'error') errors.push(`console(compare 390): ${e.text()}`); });
    m.on('pageerror', (e) => errors.push(`pageerror(compare 390): ${e.message}`));
    await m.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1`);
    await m.evaluate(() => { if (document.querySelector('button[data-option="compare"]').offsetParent === null) document.querySelector('[data-option="layersToggle"]')?.click(); });
    await Promise.all([m.waitForEvent('load'), m.click('button[data-option="compare"]')]);
    const r = await m.evaluate(async () => {
      for (let i = 0; i < 60; i++) await new Promise((res) => window.__smokeRaf(res));
      const c = window.__cmp;
      const bTick = c.b?.trace ? document.querySelector('iframe').contentWindow.__gfl.tick : -1;
      const bOff = document.querySelector('iframe').contentWindow.__layers.ids().every((id) => !document.querySelector('iframe').contentWindow.__layers.isOn(id));
      return { active: c.active, aTick: window.__gfl.tick, bTick, bOff };
    });
    const btn = await m.$('button[data-option="compareView"]');
    if (btn) await btn.scrollIntoViewIfNeeded();
    if (btn) await m.click('button[data-option="compareView"]');
    const viewB = await m.evaluate(() => ({ b: window.__cmp.showingB, vis: document.querySelector('iframe').style.visibility }));
    await m.screenshot({ path: resolve(root, 'screenshots/smoke-compare-b-390.png') });
    // PBI-09b2: B キーで分割（390x844 は上下・960x540 は左右）→ 両側の tick が進み、各側の大きさ・縦横比・ラベル → もう一度で A に戻る
    const split = async () => m.evaluate(async () => {
      const f = document.querySelector('iframe');
      const t0 = [window.__gfl.tick, f.contentWindow.__gfl.tick];
      for (let i = 0; i < 10; i++) await new Promise((res) => window.__smokeRaf(res));
      const a = document.getElementById('app').getBoundingClientRect();
      const b = f.getBoundingClientRect();
      return { split: window.__cmp.split, dA: window.__gfl.tick - t0[0], dB: f.contentWindow.__gfl.tick - t0[1], a: [a.x, a.y, a.width, a.height], b: [b.x, b.y, b.width, b.height],
        asp: Math.abs(window.__camera.aspect - a.width / a.height) < 1e-6 && Math.abs(f.contentWindow.__camera.aspect - b.width / b.height) < 1e-6,
        lab: [...document.querySelectorAll('[data-ui="compareLabel"]')].map((d) => (d.style.display !== 'none' ? d.textContent : '')), btn: document.querySelector('button[data-option="compareView"]').textContent };
    });
    // PBI-09b4: 分割中は層の列が畳まれ、開くと見出し 1〜2 行・層ボタン 1 行で調整値ボタンに重ならない。B 側のボタンの文言（PC/スマホ幅の UI）が A と同じ。確かめたら畳む
    const splitUi = () => m.evaluate(() => {
      const q = (d, o) => d.querySelector(`[data-option="${o}"]`);
      const lt = q(document, 'layersToggle');
      const seen = () => [...document.querySelectorAll('[data-panel] button')].filter((e) => e.offsetParent);
      const folded = !!lt.offsetParent && !seen().length;
      lt.click();
      const lines = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size; };
      const max = (es) => Math.max(...es.map(lines));
      const list = document.querySelector('[data-panel="layers"]').getBoundingClientRect();
      const tune = q(document, 'tuningToggle').getBoundingClientRect();
      const res = { folded, head: max(seen().filter((e) => !e.dataset.layer)), layer: max(seen().filter((e) => e.dataset.layer)), gap: tune.top - list.bottom, inView: list.height > 0 && tune.bottom <= innerHeight && innerWidth - tune.right < 20 };
      lt.click();
      const kind = (d) => ['weaponSwitch', 'jumpButton'].map((o) => q(d, o).textContent).join('/');
      return { ...res, a: kind(document), b: kind(document.querySelector('iframe').contentDocument), refolded: !seen().length };
    });
    const uiOk = (u) => u.folded && u.refolded && u.head <= 2 && u.layer === 1 && u.gap >= 0 && u.inView && u.a === u.b;
    await m.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' })));
    const s390 = await split();
    const u390 = await splitUi();
    await m.screenshot({ path: resolve(root, 'screenshots/smoke-compare-split-390.png') });
    // resize イベント（描画の機会に届く）で分割の向きが変わり、列を詰め直すまで待つ
    const resizeSplit = async (width, height) => {
      await m.setViewportSize({ width, height });
      await m.evaluate(async (half) => { for (let i = 0; i < 100 && (document.getElementById('app').getBoundingClientRect().width !== half || document.querySelector('canvas').clientWidth !== half); i++) await new Promise((res) => setTimeout(res, 20)); }, width / 2);
    };
    await resizeSplit(1280, 720);
    const u1280 = await splitUi();
    await resizeSplit(960, 540);
    const s960 = await split();
    const u960 = await splitUi();
    await m.screenshot({ path: resolve(root, 'screenshots/smoke-compare-split-960.png') });
    await m.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' })));
    const viewA = await m.evaluate(() => ({ b: window.__cmp.showingB, split: window.__cmp.split, w: document.getElementById('app').getBoundingClientRect().width, lab: [...document.querySelectorAll('[data-ui="compareLabel"]')].every((d) => d.style.display === 'none') }));
    const half = (s, a, b) => JSON.stringify([s.a, s.b]) === JSON.stringify([a, b]);
    const sOk = (s) => s.split && s.dA === 10 && s.dB === 10 && s.asp && s.lab.every((t) => t !== '') && s.btn.includes('A|B');
    const ok = r.active && r.aTick > 0 && r.bTick === r.aTick && r.bOff && btn && viewB.b && viewB.vis === 'visible' && !viewA.b && !viewA.split && viewA.w === 960 && viewA.lab;
    if (!ok) errors.push(`PBI-09b1 390x844 比較の開始/表示切替 ${JSON.stringify({ ...r, btn: !!btn, viewB, viewA })}`);
    if (!sOk(s390) || !sOk(s960) || !half(s390, [0, 0, 390, 422], [0, 422, 390, 422]) || !half(s960, [0, 0, 480, 540], [480, 0, 480, 540])) errors.push(`PBI-09b2 分割表示 ${JSON.stringify({ s390, s960 })}`);
    const uis = { 390: u390, 960: u960, 1280: u1280 };
    if (!Object.values(uis).every(uiOk)) errors.push(`PBI-09b4 分割中の層パネル・B 側の UI 種別 ${JSON.stringify(uis)}`);
    out.push(`390x844 開始 tick A ${r.aTick} B ${r.bTick} B 全層 OFF ${r.bOff} 表示切替 ボタン ${viewB.b} B キー 分割 ${s390.split} → A ${!viewA.split}`);
    out.push(`分割 390 上下 ${s390.a[3]}/${s390.b[3]}px 960 左右 ${s960.a[2]}/${s960.b[2]}px 10 tick で A+${s390.dA}/${s960.dA} B+${s390.dB}/${s960.dB} ラベル ${s960.lab.join('・')}`);
    out.push(`分割の層パネル（畳む・開いた時の見出し/層ボタンの行数・調整値ボタンとの間隔・B の UI）${Object.entries(uis).map(([w, u]) => `${w}: ${u.folded} ${u.head}/${u.layer} ${u.gap}px ${u.a === u.b ? 'A と同じ' : 'NG'}`).join(' ')}`);
    await m.close();
    console.log(`smoke: PBI-09b1 比較 ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-09b3 比較の B 側の構成を選ぶ: 編集対象ボタン（960 = クリック、390 = パッド）で B にして層を変えると B だけ、A に戻して変えると A だけ変わる。
  // アドレスバーのまま読み込み直しと、共有 URL の読み込みで A・B の構成が戻る。比較 OFF では編集対象ボタンが出ない
  T(async () => {
    const t0 = Date.now();
    const out = [];
    for (const [w, h, pad] of [[960, 540, false], [390, 844, true]]) {
      const p = await lightDraw(await browser.newPage({ viewport: { width: w, height: h } }));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(compareEdit ${w}): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(compareEdit ${w}): ${e.message}`));
      if (pad) await p.addInitScript(() => { window.__fakePads = []; navigator.getGamepads = () => window.__fakePads; });
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&hitReaction=1`);
      const offNone = await p.evaluate(() => !document.querySelector('[data-option="compareEdit"]') && !__urlState.query().includes('cmp'));
      await Promise.all([p.waitForEvent('load'), p.evaluate(() => document.querySelector('[data-option="compare"]').click())]);
      const state = () => p.evaluate(async () => {
        for (let i = 0; !window.__cmp.ready && i < 200; i++) await new Promise((res) => setTimeout(res, 20));
        for (let i = 0; i < 3; i++) await new Promise((res) => window.__smokeRaf(res));
        const L = document.querySelector('iframe').contentWindow.__layers;
        const on = (l) => l.ids().filter((id) => l.isOn(id)).sort().join();
        return { a: on(window.__layers), b: on(L), edit: window.__cmp.editB, shown: [...document.querySelectorAll('button[data-layer][aria-pressed="true"]')].map((e) => e.dataset.layer).sort().join(), url: window.__urlState.url() };
      });
      // 編集対象・層のボタンを押す（パッドは開いて LB/RB・十字キーで選んで A）
      const press = pad
        ? (sel) => p.evaluate(async (sel) => {
          const tick = (n) => new Promise((res) => { let k = 0; const f = () => (k++ < n ? window.__smokeRaf(f) : res()); f(); });
          if (!window.__fakePads.length) window.__fakePads = [{ id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [...Array(17)].map(() => ({ pressed: false, value: 0 })) }];
          await tick(2);
          const btn = async (b) => { for (const v of [1, 0]) { window.__fakePads[0].buttons[b] = { pressed: !!v, value: v }; await tick(1); } };
          const nav = window.__padNav;
          if (!nav.open) await btn(8);
          for (let i = 0; i < 120 && !nav.selected?.matches(sel); i++) await btn(13);
          if (!nav.selected?.matches(sel)) return false;
          await btn(0);
          return true;
        }, sel)
        : async (sel) => { await p.click(sel, { timeout: 3000 }); return true; };
      const EDIT = '[data-option="compareEdit"]';
      const LAYER = (id) => `button[data-layer="${id}"]`;
      const s0 = await state();
      const okPress = [await press(EDIT), await press(LAYER('hitFeedback')), await press(LAYER('cameraShake'))];
      const s1 = await state(); // B だけ 2 層 ON。ボタンは B の層を示す
      const optOff = await p.evaluate(() => document.querySelector('[data-option="enemyAI"]').disabled);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-compare-edit-${w}.png`) });
      okPress.push(await press(LAYER('cameraShake')), await press(EDIT), await press(LAYER('hitFeedback')), await press(LAYER('hitReaction')));
      const s2 = await state(); // B は hitFeedback だけ、A は hitReaction → hitFeedback
      await p.reload();
      const s3 = await state();
      await p.goto(`${s2.url}&fixedClock=1&smokeHold=1`);
      const s4 = await state();
      const aNext = s0.a.split(',').map((id) => (id === 'hitReaction' ? 'hitFeedback' : id)).sort().join(); // 既定 ON の層はそのまま
      const same = (s) => s.a === s2.a && s.b === s2.b && !s.edit && s.shown === s2.shown;
      const ok = offNone && okPress.every(Boolean) && s0.a.split(',').includes('hitReaction') && s0.b === '' && s0.shown === s0.a
        && s1.edit && s1.a === s0.a && s1.b === 'cameraShake,hitFeedback' && s1.shown === 'cameraShake,hitFeedback' && optOff
        && !s2.edit && s2.a === aNext && s2.b === 'hitFeedback' && s2.shown === aNext && same(s3) && same(s4);
      if (!ok) errors.push(`PBI-09b3 ${w}x${h} B 側の構成の編集・復元 ${JSON.stringify({ offNone, okPress, optOff, s0, s1, s2, s3, s4 })}`);
      out.push(`${w}x${h}${pad ? ' パッド' : ''} B 編集 A[${s1.a}] B[${s1.b}] → A 編集 A[${s2.a}] B[${s2.b}] 読み込み直し ${same(s3)} 共有 URL ${same(s4)}`);
      await p.close();
    }
    console.log(`smoke: PBI-09b3 B 側の構成 ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-71: 層の列（全グループ展開・比較ボタン込み）が「調整値」ボタンを覆わない。展開 0/1/半分/全グループ × 列のスクロール上端/下端で elementFromPoint
  T(async () => {
    const t0 = Date.now();
    const out = [];
    for (const [w, h] of [[390, 844], [960, 540]]) for (const cmp of [false, true]) {
      const p = await lightDraw(await browser.newPage({ viewport: { width: w, height: h } }));
      const tag = `${w}x${h}${cmp ? ' 比較' : ''}`;
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-71 ${tag}): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(PBI-71 ${tag}): ${e.message}`));
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1${cmp ? '&cmp=' : ''}`);
      const rows = await p.evaluate(async (cmp) => {
        const frame = () => new Promise((res) => window.__smokeRaf(res));
        await frame();
        const q = (o) => document.querySelector(`[data-option="${o}"]`);
        const lt = q('layersToggle');
        if (lt?.offsetParent && lt.getAttribute('aria-expanded') === 'false') lt.click();
        const gs = [...document.querySelectorAll('button[aria-expanded]')].map((e) => e.dataset.option).filter((o) => o !== 'tuningToggle' && o !== 'layersToggle');
        const hitOk = (el) => { el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t === el || el.contains(t); };
        const toggleOk = () => { const t = q('tuningToggle'); const r = t.getBoundingClientRect(); return r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === t; };
        const cols = [...document.querySelectorAll('[data-panel]')];
        const res = [];
        for (const k of [...new Set([0, 1, Math.ceil(gs.length / 2), gs.length])]) {
          gs.forEach((o, i) => { const e = q(o); if ((e.getAttribute('aria-expanded') === 'true') !== (i < k)) e.click(); });
          await frame();
          cols.forEach((c) => { c.scrollTop = 0; });
          const top = toggleOk();
          cols.forEach((c) => { c.scrollTop = c.scrollHeight; });
          const bottom = toggleOk();
          const shown = [...document.querySelectorAll('button[data-layer]')].filter((e) => e.offsetParent);
          const bad = shown.filter((e) => !hitOk(e)).map((e) => e.dataset.layer);
          const cb = ['compare', ...(cmp ? ['compareView'] : [])].filter((o) => !q(o) || !hitOk(q(o)));
          const afterScroll = toggleOk();
          res.push({ k, n: gs.length, top, bottom, afterScroll, shown: shown.length, total: document.querySelectorAll('button[data-layer]').length, bad, cb });
        }
        return res;
      }, cmp);
      // 全グループ展開のまま実際にタップ（クリック）して開くこと
      await p.click('button[data-option="tuningToggle"]', { timeout: 3000 }).catch((e) => errors.push(`PBI-71 ${tag} 全展開で tuningToggle をクリックできない: ${e.message.split('\n')[0]}`));
      const opened = await p.evaluate(() => document.querySelector('[data-option="tuningToggle"]').getAttribute('aria-expanded') === 'true');
      for (const r of rows) {
        const ok = r.top && r.bottom && r.afterScroll && !r.bad.length && !r.cb.length && (r.k < r.n || r.shown === r.total);
        if (!ok) errors.push(`PBI-71 ${tag} 展開 ${r.k}/${r.n} で調整値ボタンが覆われる/層・比較ボタンが押せない ${JSON.stringify(r)}`);
      }
      if (!opened) errors.push(`PBI-71 ${tag} 全展開で調整値シートが開かない`);
      out.push(`${tag} ${rows.map((r) => `${r.k}/${r.n}:${r.top && r.bottom && r.afterScroll ? 'OK' : 'NG'}(${r.shown})`).join(' ')} 開く ${opened}`);
      await p.close();
    }
    console.log(`smoke: PBI-71 調整値ボタンの重なり ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69a: 敵の体格 3 種（層 enemyBody）。同じ剣の一撃で ノックバック・ひるみ が 小>中>大、当たる境界（体の表面まで）が 3 種で同じ、見た目の半径 = 当たりの半径、OFF は全員が中、比較の B 側だけでも効く
  T(async () => {
    const t0 = Date.now();
    const out = [];
    const open = async (query, w = 960, h = 540) => {
      const p = await lightDraw(await browser.newPage({ viewport: { width: w, height: h } }));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69a): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(PBI-69a): ${e.message}`));
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1${query}`);
      return p;
    };
    // i 番の敵だけを正面 d m に置いて 1 振り
    const strike = (p, i, d) => p.evaluate(async ([i, d]) => {
      const f = () => new Promise((r) => window.__smokeRaf(r));
      const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'Space', key: ' ', bubbles: true }));
      for (let n = 0; n < 60; n++) await f();
      const P = window.__player;
      window.__enemies.forEach((e, j) => e.root.position.set(30 + j * 3, 0, 30));
      const e = window.__enemies[i];
      e.root.position.set(P.position.x + Math.cos(P.facing) * d, 0, P.position.z - Math.sin(P.facing) * d);
      const from = e.root.position.clone();
      const h0 = window.__gfl.hits;
      key('keydown'); await f(); key('keyup');
      let stagger = 0;
      for (let n = 0; n < 60; n++) { await f(); if (window.__reaction.isStaggered(e.id)) stagger++; }
      const body = window.__enemyBody(i);
      return { size: body.size, radius: body.radius, seen: e.root.children[0].geometry.parameters.radius, hit: window.__gfl.hits - h0, stagger, moved: e.root.position.distanceTo(from) };
    }, [i, d]);
    const p = await open('&hitReaction=1&enemyBody=1');
    const rows = [];
    for (const i of [0, 2, 1]) {
      const r = await strike(p, i, 1.6);
      const edge = 2 + r.radius; // 剣の間合い 2.4m - 中の半径 0.4m = 体の表面が 2.0m
      rows.push({ ...r, inside: (await strike(p, i, edge - 0.02)).hit, outside: (await strike(p, i, edge + 0.02)).hit });
    }
    await p.evaluate(() => window.__layers.set('enemyBody', false));
    const off = await strike(p, 1, 1.6);
    await p.close();
    const [s, m, l] = rows;
    const okRows = rows.map((r) => r.size).join() === 'small,medium,large' && rows.every((r) => r.hit === 1 && r.inside === 1 && r.outside === 0 && r.seen === r.radius);
    if (!okRows || !(s.moved > m.moved && m.moved > l.moved && s.stagger > m.stagger && m.stagger > l.stagger)) errors.push(`PBI-69a 体格の差 ${JSON.stringify(rows)}`);
    if (off.size !== 'medium' || off.seen !== m.seen || off.stagger !== m.stagger || Math.abs(off.moved - m.moved) > 1e-9) errors.push(`PBI-69a OFF が中と違う ${JSON.stringify({ off, m })}`);
    for (const r of rows) out.push(`${r.size} 半径 ${r.radius} 押し ${r.moved.toFixed(3)}m ひるみ ${r.stagger}tick`);
    const c = await open('&cmp=enemyBody');
    const cmp = await c.evaluate(() => { const g = (W) => W.__enemies.map((e) => e.root.children[0].geometry.parameters.radius).join(); return [g(window), g(document.querySelector('iframe').contentWindow)]; });
    if (cmp[0] !== '0.4,0.4,0.4,0.4,0.4,0.4' || cmp[1] !== '0.3,0.6,0.4,0.3,0.6,0.4') errors.push(`PBI-69a 比較の B 側 ${JSON.stringify(cmp)}`);
    await c.close();
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const q = await open('&enemyBody=1', w, h);
      await q.screenshot({ path: resolve(root, `screenshots/smoke-enemy-body-${w}.png`) });
      await q.close();
    }
    console.log(`smoke: PBI-69a 敵の体格 ${out.join(' / ')} / B 側だけ ON OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69b: 敵の武器振り（層 enemyWeapon）。体格ごとの武器の 1 段目で、予兆開始→判定開始・持続の tick が「予兆 + 武器定義の値」、1 振り 1 ヒット、ガード・回避が効く、OFF は武器なしの円の攻撃、比較の B 側だけでも効く
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69b): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-69b): ${e.message}`));
    const open = (q) => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=1${q}`);
    // i 番の敵だけを正面 1.3m に置いて 1 回攻撃させる。mode = hit（棒立ち）/ guard / evade（すり抜け）
    const attack = (i, mode) => p.evaluate(async ([i, mode]) => {
      const f = () => new Promise((r) => window.__smokeRaf(r));
      const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'Space', key: ' ', shiftKey: true, bubbles: true }));
      const P = window.__player; const ai = window.__ai; const g = window.__gfl; const e = window.__enemies[i];
      window.__enemies.forEach((x, j) => { if (j !== i) x.root.position.set(60 + j * 5, 0, 60); });
      e.root.position.set(P.position.x + Math.cos(P.facing) * 1.3, 0, P.position.z - Math.sin(P.facing) * 1.3);
      ai.interrupt(e.id);
      if (mode === 'evade') P.facing += Math.PI; // 敵に背を向ける → 入力なしの回避（後ろへ）は敵をすり抜ける（離れて予兆が中断しない）
      let from = -1; let hitAt = -1; let sent = false; let left = 0; let h = ai.playerHits; const h0 = h; const b0 = g.bounces;
      for (let n = 0; n < 400; n++) {
        await f();
        const st = ai.stateOf(e.id);
        if (from < 0 && st === 'telegraph') from = g.tick;
        if (from < 0) continue;
        const t = ai.threats().find((x) => x.enemyId === e.id);
        if (!sent && mode !== 'hit' && t && t.startsIn <= (mode === 'guard' ? 0.4 : 0.12)) { sent = true; key('keydown'); if (mode === 'evade') { await f(); key('keyup'); } }
        if (ai.playerHits > h) { h = ai.playerHits; if (hitAt < 0) hitAt = g.tick; }
        if (st === 'idle' && ++left > 5) break;
      }
      if (mode === 'guard') key('keyup');
      return { ...ai.swingLog(e.id), hitLead: hitAt - from, hits: ai.playerHits - h0, bounces: g.bounces - b0, dist: +Math.hypot(e.root.position.x - P.position.x, e.root.position.z - P.position.z).toFixed(2) };
    }, [i, mode]);
    // 期待値 (s): 予兆 0.8 + 溜め（ハンマーは 0.45 + 振り下ろし 0.8）、持続 = 振りの時間（叩きつけは着弾の 1 tick）
    const want = [[0, 'twin', 0.8, 3 * 0.07], [2, 'sword', 0.8, 0.35], [1, 'hammer', 0.8 + 0.45 + 0.8, 1 / 60]];
    const out = [];
    await open('&enemyBody=1&enemyWeapon=1');
    for (const [i, id, lead, active] of want) {
      const r = await attack(i, 'hit');
      const w = [lead * 60, active * 60];
      if (r.weapon !== id || !r.armed || r.hits !== 1 || r.hitLead !== r.lead || Math.abs(r.lead - w[0]) > 1.001 || Math.abs(r.active - w[1]) > 1.001) errors.push(`PBI-69b ${id} の振り ${JSON.stringify({ r, w })}`);
      out.push(`${id} ${r.lead}/${r.active}tick（期待 ${w.map((x) => +x.toFixed(1)).join('/')}）`);
    }
    await p.evaluate(() => window.__layers.set('enemyWeapon', false));
    const off = await attack(1, 'hit');
    if (off.armed || off.hits !== 1 || Math.abs(off.hitLead - 48) > 1) errors.push(`PBI-69b OFF ${JSON.stringify(off)}`);
    for (const [mode, q] of [['guard', '&defense=1&guardBounce=1'], ['evade', '&defense=1&justEvade=1']]) {
      await open(`&enemyBody=1&enemyWeapon=1${q}`);
      for (const [i, id] of want) {
        const r = await attack(i, mode);
        if (r.hits !== 0 || !(r.active > 0) || (mode === 'guard' && r.bounces !== 1)) errors.push(`PBI-69b ${id} に ${mode} が効かない ${JSON.stringify(r)}`);
        out.push(`${mode} ${id} 判定${r.active}tick 被弾${r.hits}${mode === 'guard' ? ` 弾き${r.bounces}` : ''}`);
        await p.evaluate(async () => { for (let n = 0; n < 90; n++) await new Promise((r) => window.__smokeRaf(r)); });
      }
    }
    await open('&enemyBody=1&cmp=enemyWeapon');
    const cmp = await p.evaluate(async () => {
      const B = document.querySelector('iframe').contentWindow;
      for (let n = 0; n < 300 && !window.__cmp.ready; n++) await new Promise((r) => setTimeout(r, 10));
      for (let n = 0; n < 30; n++) await new Promise((r) => window.__smokeRaf(r));
      return [window, B].map((W) => W.__enemies.filter((e) => W.__ai.swingLog(e.id).armed).length);
    });
    if (cmp.join() !== '0,6') errors.push(`PBI-69b 比較の B 側 ${JSON.stringify(cmp)}`);
    await open('&enemyBody=1&enemyWeapon=1');
    await p.evaluate(async () => {
      // 3 体格を並べて振らせる: 小・中は振りの途中、大は溜め
      const P = window.__player.position;
      window.__enemies.forEach((e, j) => { const a = [2.6, 1.57, 0.5][j]; if (j > 2) e.root.position.set(60 + j * 5, 0, 60); else e.root.position.set(P.x + Math.cos(a) * 1.35, 0, P.z - Math.sin(a) * 1.35); window.__ai.interrupt(e.id); });
      for (let n = 0; n < 400 && window.__ai.swingLog('enemy-0').active < 5; n++) await new Promise((r) => window.__smokeRaf(r));
    });
    await p.screenshot({ path: resolve(root, 'screenshots/smoke-enemy-weapon.png') });
    await p.close();
    console.log(`smoke: PBI-69b 敵の武器振り ${out.join(' / ')} / B 側だけ ON OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69c: 敵の連撃（層 enemyChain）。間合いの内なら体格ごとの上限の段まで続き（段の間隔 = 振り + 入力の遅れ）、振り終わりに外へ出ると続かず、linkWindow 内に戻れば続く。OFF・enemyWeapon OFF は 1 段だけ、比較の B 側だけでも効く
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69c): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-69c): ${e.message}`));
    const open = (q) => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=1${q}`);
    // 3 体格を同時に正面 1.3m に置いて 1 回ずつ攻撃させる。mode = in（棒立ち）/ out（1 段目の振りが終わったら 5m へ離す）/ back（離して backAfter tick 後に戻す）
    const run = (mode, backAfter = 0) => p.evaluate(async ([mode, backAfter]) => {
      const P = window.__player.position; const ai = window.__ai;
      const put = (e, j, r) => { const a = [2.6, 1.57, 0.5][j]; e.root.position.set(P.x + Math.cos(a) * r, 0, P.z - Math.sin(a) * r); };
      const es = window.__enemies.slice(0, 3);
      window.__enemies.forEach((e, j) => { if (j > 2) e.root.position.set(60 + j * 5, 0, 60); });
      es.forEach((e, j) => { put(e, j, 1.3); ai.interrupt(e.id); });
      const n0 = es.map((e) => ai.attacksOf(e.id)); const seen = es.map(() => null); const left = es.map(() => -1); const was = es.map(() => ''); const log = [];
      for (let n = 0; n < 260 && seen.some((x) => !x); n++) {
        await new Promise((r) => window.__smokeRaf(r));
        es.forEach((e, j) => {
          const st = ai.stateOf(e.id);
          if (left[j] >= 0) left[j]++;
          if (left[j] < 0 && was[j] === 'attack' && st === 'idle' && mode !== 'in') { left[j] = 0; put(e, j, 5); }
          if (mode === 'back' && left[j] === backAfter) put(e, j, 1.3);
          // 次の判断（予兆・接近）へ移ったら 1 回の攻撃が終わり。記録は直前の tick のもの
          if (!seen[j] && was[j] === 'idle' && (st === 'telegraph' || st === 'approach') && ai.attacksOf(e.id) > n0[j]) seen[j] = { ...log[j], n: ai.attacksOf(e.id) - n0[j] };
          was[j] = st; log[j] = ai.swingLog(e.id);
        });
      }
      return seen;
    }, [mode, backAfter]);
    const names = ['小', '大', '中'];
    const row = (r) => r.map((x) => x?.steps.length).join();
    const out = [];
    await open('&enemyBody=1&enemyWeapon=1&enemyChain=1');
    const on = await run('in');
    // 期待値 (tick): 小 = 二刀 3 拍 0.21s + 入力の遅れ 0.05s、中 = 剣の段 0.2s + 0.12s（どちらも tick へ切り上げ）、大 = ハンマーは連携なし
    const gaps = [[16, 16], [], [20]];
    if (row(on) !== '3,1,2' || on.some((x, j) => x.gaps.join() !== gaps[j].join() || x.n !== x.steps.length)) errors.push(`PBI-69c 間合いの内の段・間隔 ${JSON.stringify(on)}`);
    out.push(on.map((x, j) => `${names[j]} ${x?.steps.length}段 間隔 ${x?.gaps.join('/') || '-'}tick`).join('、'));
    const away = await run('out');
    if (row(away) !== '1,1,1') errors.push(`PBI-69c 間合いの外でも続く ${JSON.stringify(away)}`);
    // 受付は 硬直 + linkWindow: 小 0.28s = 16tick、中 0.3s = 18tick。12 tick 後に戻れば続き、24 tick 後では続かない
    const back = await run('back', 12); const late = await run('back', 24);
    if (row(back) !== '3,1,2' || row(late) !== '1,1,1') errors.push(`PBI-69c 受付の間に戻る ${JSON.stringify({ back, late })}`);
    out.push(`外 ${row(away)}段 / 12tick で戻る ${row(back)}段 / 24tick ${row(late)}段`);
    await p.evaluate(() => window.__layers.set('enemyChain', false));
    const off = await run('in');
    if (row(off) !== '1,1,1') errors.push(`PBI-69c OFF ${JSON.stringify(off)}`);
    await p.evaluate(() => { window.__layers.set('enemyChain', true); window.__layers.set('enemyWeapon', false); });
    const bare = await run('in');
    if (bare.some((x) => x?.n !== 1 || x.armed)) errors.push(`PBI-69c enemyWeapon OFF ${JSON.stringify(bare)}`);
    await open('&enemyBody=1&enemyWeapon=1&cmp=enemyBody,enemyWeapon,enemyChain');
    const cmp = await p.evaluate(async () => {
      const B = document.querySelector('iframe').contentWindow;
      for (let n = 0; n < 300 && !window.__cmp.ready; n++) await new Promise((r) => setTimeout(r, 10));
      const max = [0, 0];
      for (let n = 0; n < 200; n++) {
        await new Promise((r) => window.__smokeRaf(r));
        [window, B].forEach((W, k) => W.__enemies.forEach((e) => { max[k] = Math.max(max[k], W.__ai.swingLog(e.id).steps.length); }));
      }
      return max;
    });
    if (cmp[0] !== 1 || !(cmp[1] > 1)) errors.push(`PBI-69c 比較の B 側 ${JSON.stringify(cmp)}`);
    await p.close();
    console.log(`smoke: PBI-69c 敵の連撃 ${out.join(' / ')} / OFF ${row(off)}段 / B 側だけ ON OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69d: 敵同士の戦闘（層 enemyBattle）。同じ seed・構成で 1800 tick 回すと全敵の位置とヒット列が毎 tick 一致し、別 seed では違う。3 体格とも当てて当てられる。プレイヤーには当たらず、OFF でプレイヤーを狙う挙動へ戻る。構成を渡すと足りない敵は参加しない。比較の B 側だけでも効く
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69d): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-69d): ${e.message}`));
    const open = (q) => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1${q}`);
    const run = (seed, ticks, lineup) => p.evaluate(async ([seed, ticks, lineup]) => {
      const B = window.__battle; const E = window.__enemies; const pos = []; let maxPush = 0;
      B.configure({ seed, lineup: lineup ?? undefined });
      for (let n = 0; n < ticks; n++) {
        await new Promise((r) => window.__smokeRaf(r));
        pos.push(E.map((e) => `${e.root.position.x},${e.root.position.z}`).join());
        E.forEach((e) => { if (window.__reaction.isStaggered(e.id)) maxPush = Math.max(maxPush, window.__reaction.traveledOf(e.id)); });
      }
      const by = { small: [0, 0], medium: [0, 0], large: [0, 0] };
      const size = (id) => E.find((e) => e.id === id).size;
      B.hits.forEach((h) => { by[size(h.attacker)][0]++; by[size(h.target)][1]++; });
      return { tick: B.tick, pos: pos.join('|'), hits: JSON.stringify(B.hits), n: B.hits.length, by, maxPush: +maxPush.toFixed(2), friendly: B.hits.filter((h) => B.teamOf(h.attacker) === B.teamOf(h.target)).length, player: window.__ai.playerHits,
        out: E.filter((e) => B.teamOf(e.id) === null).length, sizes: E.map((e) => e.size[0]).join('') };
    }, [seed, ticks, lineup]);
    const brief = (r) => ({ ...r, pos: undefined, hits: undefined });
    await open('&enemyBattle=1');
    const a = await run(1, 1800); const b = await run(1, 1800); const c = await run(2, 1800);
    if (a.tick !== 1800 || a.pos !== b.pos || a.hits !== b.hits) errors.push(`PBI-69d 同じ seed で一致しない ${JSON.stringify([brief(a), brief(b)])}`);
    if (a.pos === c.pos || a.hits === c.hits) errors.push('PBI-69d 別の seed で同じ');
    for (const r of [a, c]) if (Object.values(r.by).some(([x, y]) => !x || !y) || r.friendly || r.player || !(r.maxPush > 0)) errors.push(`PBI-69d 当てた・当てられた ${JSON.stringify(brief(r))}`);
    const duel = await run(1, 600, [{ size: 'medium', team: 0 }, { size: 'small', team: 1 }]);
    if (!duel.n || duel.out !== 4 || !duel.sizes.startsWith('ms') || duel.by.large.join() !== '0,0') errors.push(`PBI-69d 構成の指定 ${JSON.stringify(brief(duel))}`);
    await run(1, 420);
    await p.screenshot({ path: resolve(root, 'screenshots/smoke-enemy-battle.png') });
    const off = await p.evaluate(async () => {
      window.__layers.set('enemyBattle', false);
      const n0 = window.__battle.hits.length;
      for (let n = 0; n < 420; n++) await new Promise((r) => window.__smokeRaf(r));
      return { active: window.__battle.active, added: window.__battle.hits.length - n0, player: window.__ai.playerHits, sizes: window.__enemies.map((e) => e.size[0]).join('') };
    });
    if (off.active || off.added || !off.player || off.sizes !== 'slmslm') errors.push(`PBI-69d OFF ${JSON.stringify(off)}`);
    await open('&cmp=enemyBody,enemyWeapon,enemyChain,enemyBattle');
    const cmp = await p.evaluate(async () => {
      const B = document.querySelector('iframe').contentWindow;
      for (let n = 0; n < 300 && !window.__cmp.ready; n++) await new Promise((r) => setTimeout(r, 10));
      for (let n = 0; n < 300; n++) await new Promise((r) => window.__smokeRaf(r));
      return [window, B].map((W) => W.__battle.hits.length);
    });
    if (cmp[0] !== 0 || !(cmp[1] > 0)) errors.push(`PBI-69d 比較の B 側 ${JSON.stringify(cmp)}`);
    await p.close();
    const row = (r) => `${r.n} 回（当てた/当てられた 小 ${r.by.small.join('/')} 中 ${r.by.medium.join('/')} 大 ${r.by.large.join('/')}）`;
    console.log(`smoke: PBI-69d 敵同士の戦闘 seed1 ${row(a)} / 2 回目一致 / seed2 ${row(c)} / 1 対 1 ${duel.n} 回 / OFF でプレイヤーへ ${off.player} 回 / B 側だけ ON OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69e: 戦闘の一括実行（__battle.report）。6 組 × seed 3 個の表が 1 回で出て、2 回目も同じ値。命中数・段ごとの命中・受けた数がヒット列の数え直しと合う。データのない欄は「なし」。1 tick ずつ送った戦闘とヒット列が同じ。必要な層が OFF なら例外
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69e): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-69e): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1`);
    const r = await p.evaluate(async () => {
      const B = window.__battle;
      const a = B.report(); const b = B.report(); const bad = [];
      a.runs.forEach((run) => run.rows.forEach((row) => {
        const ids = run.fighters.filter((f) => f.size === row.size).map((f) => f.id);
        const by = run.hits.filter((h) => ids.includes(h.attacker));
        const ok = by.length === row.landed && row.steps.every((s, i) => s.hits === by.filter((h) => h.step === i).length && s.hits <= s.swings)
          && row.steps.reduce((n, s) => n + s.swings, 0) === row.swings && row.taken === run.hits.filter((h) => ids.includes(h.target)).length;
        if (!ok || !row.landed) bad.push({ matchup: run.matchup, seed: run.seed, ...row });
      }));
      const one = a.runs[0];
      B.configure({ seed: one.seed, sizes: one.matchup });
      for (let n = 0; n < one.ticks; n++) await new Promise((f) => window.__smokeRaf(f));
      const stepped = JSON.stringify(B.hits) === JSON.stringify(one.hits);
      window.__layers.set('enemyWeapon', false);
      let refused = ''; try { B.run(1, 1, ['small', 'small']); } catch (e) { refused = e.message; }
      return { same: JSON.stringify(a) === JSON.stringify(b), runs: a.runs.length, combos: new Set(a.runs.map((x) => x.matchup.join())).size, bad, stepped, refused, lines: a.table.split('\n'), hits: a.runs.reduce((n, x) => n + x.hits.length, 0) };
    });
    const large = r.lines.filter((l) => l.split(' | ')[2] === '大');
    if (!r.same || r.runs !== 18 || r.combos !== 6 || r.lines.length !== 29 || r.bad.length || !r.stepped || !r.refused.includes('enemyWeapon') || large.length !== 9 || large.some((l) => l.split(' | ')[7] !== 'なし')) errors.push(`PBI-69e 集計 ${JSON.stringify({ ...r, lines: r.lines.length, large })}`);
    await p.close();
    console.log(`smoke: PBI-69e 戦闘の一括実行 ${r.combos} 組 ${r.runs} 戦 ${r.hits} 回 / 2 回目一致 / ヒット列の数え直し一致 OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69f: 敵の狙い選び（層 enemyTarget）。基準の seed で命中率が OFF より上がる組が 3 組以上。狙いを変えてから holdTime の間は変えず、予兆の間の向き直りは turnSpeed 以下（OFF は超える）。ON にして戻すと OFF の戦闘が元と同じ
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69f): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-69f): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1`);
    const r = await p.evaluate(async () => {
      const B = window.__battle; const A = window.__ai; const ids = window.__enemies.map((e) => e.id);
      const set = (on) => window.__layers.set('enemyTarget', on);
      const rates = (rep) => { const by = {}; rep.runs.forEach((x) => { const s = by[x.matchup.join()] ??= [0, 0]; x.rows.forEach((w) => { s[0] += w.landed; s[1] += w.swings; }); }); return Object.values(by).map(([n, of]) => n / of); };
      const off = B.report(); set(true); const on = B.report(); set(false); const again = B.report();
      const [a, b] = [rates(off), rates(on)];
      // 1 tick ずつ: 予兆が続いた tick の向きの変化の最大 (rad) と、狙いを変えた間隔の最小 (tick)
      const watch = async (target) => {
        B.configure({ seed: 1, sizes: ['small', 'medium'], target });
        const last = {}; let turn = 0; let gap = Infinity; let switches = 0;
        for (let n = 0; n < 900; n++) {
          await new Promise((f) => window.__smokeRaf(f));
          for (const id of ids) {
            const now = { state: A.stateOf(id), facing: A.facingOf(id), foe: B.foeOf(id), at: last[id]?.at ?? 0 };
            const was = last[id];
            if (was?.state === 'telegraph' && now.state === 'telegraph') turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(now.facing - was.facing), Math.cos(now.facing - was.facing))));
            if (was?.foe && was.foe !== now.foe) { switches++; if (now.at) gap = Math.min(gap, B.tick - now.at); now.at = B.tick; }
            last[id] = now;
          }
        }
        return { turn, gap, switches };
      };
      const free = await watch(); set(true);
      const held = await watch({ holdTime: 0.5, turnSpeed: 0.5 });
      return { a, b, up: b.filter((x, i) => x > a[i]).length, back: JSON.stringify(off) === JSON.stringify(again), free, held };
    });
    const cap = 0.5 / 60 + 1e-9;
    if (r.up < 3 || !r.back || !(r.free.turn > cap) || Math.abs(r.held.turn - cap) > 1e-6 || r.held.switches < 2 || r.held.gap < 30) errors.push(`PBI-69f 狙い選び ${JSON.stringify(r)}`);
    await p.close();
    const pc = (v) => v.map((x) => (x * 100).toFixed(1)).join('/');
    console.log(`smoke: PBI-69f 狙い選び 命中率 OFF ${pc(r.a)} → ON ${pc(r.b)}%（上がった組 ${r.up}/6）/ 狙いの保持 最短 ${r.held.gap} tick / 予兆の旋回 最大 ${r.held.turn.toFixed(4)} rad/tick（OFF ${r.free.turn.toFixed(4)}）/ OFF に戻すと一致 OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69g: タイミングずれ補正（層 enemyTiming）。1 振りの間に動いた距離（位置から測る）が上限以下で、上限まで踏み込む振りがある。受付が開いている長さの最大は猶予の tick だけ延びる。ON にして戻すと OFF の戦闘が元と同じ
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69g): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-69g): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1&enemyTarget=1`);
    const r = await p.evaluate(async () => {
      const B = window.__battle; const A = window.__ai; const E = window.__enemies;
      const set = (on) => window.__layers.set('enemyTiming', on);
      // 1 tick ずつ: 振りの間に動いた距離の最大 (m) と、受付が続いた tick の最大
      const watch = async (timing) => {
        B.configure({ seed: 1, sizes: ['small', 'small'], timing });
        const last = {}; let moved = 0; let open = 0;
        for (let n = 0; n < 900; n++) {
          await new Promise((f) => window.__smokeRaf(f));
          for (const e of E) {
            const { x, z } = e.root.position; const log = A.swingLog(e.id); const was = last[e.id];
            const same = was?.swinging && A.stateOf(e.id) === 'attack' && was.steps === log.steps.length;
            const now = { x, z, swinging: A.stateOf(e.id) === 'attack', steps: log.steps.length, moved: same ? was.moved + Math.hypot(x - was.x, z - was.z) : 0, open: log.linkOpen ? (was?.open ?? 0) + 1 : 0 };
            moved = Math.max(moved, now.moved); open = Math.max(open, now.open); last[e.id] = now;
          }
        }
        return { moved, open, hits: JSON.stringify(B.hits) };
      };
      const off = await watch(); set(true);
      const zero = await watch({ lungeMax: 0, linkGrace: 0 });
      const lunge = await watch({ lungeMax: 0.3, linkGrace: 0 });
      const grace = await watch({ lungeMax: 0, linkGrace: 8 }); set(false);
      const again = await watch();
      return { same: off.hits === zero.hits, back: off.hits === again.hits, off: [off.moved, off.open], lunge: lunge.moved, grace: grace.open };
    });
    if (!r.same || !r.back || r.off[0] !== 0 || Math.abs(r.lunge - 0.3) > 1e-6 || r.grace !== r.off[1] + 8) errors.push(`PBI-69g ずれ補正 ${JSON.stringify(r)}`);
    await p.close();
    console.log(`smoke: PBI-69g ずれ補正 踏み込み 最大 ${r.lunge.toFixed(3)}m（上限 0.3、OFF ${r.off[0]}）/ 受付の最長 ${r.off[1]} → 猶予 8 で ${r.grace} tick / 値 0 と OFF に戻すと一致 OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-69h: 敵の調整後の値（層 enemyTuned）。ON で振り出し遅れが 小<中<大・隣の差 8 tick 以上。予兆・溜め・入力遅れ・踏ん張りの差し替えがそのまま効く。プレイヤーを狙う時の予定（threats）も調整後の予兆から始まる。ON にして戻すと OFF の戦闘が元と同じ
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-69h): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-69h): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1&enemyTarget=1&enemyTiming=1`);
    const r = await p.evaluate(async () => {
      const B = window.__battle; const SIZES = ['small', 'medium', 'large'];
      const set = (id, on) => window.__layers.set(id, on);
      const fight = (tuned) => {
        const runs = SIZES.map((s) => B.run(1, 1200, [s, s], undefined, undefined, tuned));
        const rows = runs.map((x) => x.rows[0]);
        return { lead: rows.map((x) => x.lead), gap: rows.map((x) => x.hitGap), armored: rows[2].armored, hits: JSON.stringify(runs.map((x) => x.hits)) };
      };
      const off = fight(); set('enemyTuned', true);
      const on = fight();
      const over = fight({ small: { telegraphTime: 1, inputDelay: 0.25 }, large: { telegraphTime: 1, windup: 0.5, armor: false } });
      // プレイヤーを狙う時: 体格ごとに、予兆の最初に見える残り時間 (tick)
      const first = async () => {
        const seen = {};
        for (let n = 0; n < 400 && Object.keys(seen).length < 3; n++) {
          await new Promise((f) => window.__smokeRaf(f));
          for (const t of window.__ai.threats()) seen[window.__enemies.find((e) => e.id === t.enemyId).size] ??= Math.round(t.startsIn * 60);
        }
        return SIZES.map((s) => seen[s]);
      };
      set('enemyBattle', false);
      const player = await first(); set('enemyTuned', false); set('enemyBattle', true);
      const again = fight();
      return { off, on, over, player, back: off.hits === again.hits };
    });
    const far = r.on.lead.slice(1).every((v, i) => v - r.on.lead[i] >= 8);
    if (!far || !r.back || r.off.lead.join() !== '49,49,123' || r.over.lead[0] !== 61 || r.over.lead[2] !== 138 || r.over.armored !== null || !(r.on.armored > 0) || !(r.over.gap[0] > r.on.gap[0]) || r.player.some((v, i) => Math.abs(v - r.on.lead[i]) > 1)) {
      for (const k of ['off', 'on', 'over']) delete r[k].hits;
      errors.push(`PBI-69h 敵の調整 ${JSON.stringify(r)}`);
    }
    await p.close();
    console.log(`smoke: PBI-69h 敵の調整 振り出し遅れ OFF ${r.off.lead.join('/')} → ON ${r.on.lead.join('/')} tick（プレイヤー狙いの予兆 ${r.player.join('/')}）/ 差し替え ${r.over.lead.join('/')} / OFF に戻すと一致 OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-73a: 今の既定（パラメータなし = 例外以外の全層と敵 AI が ON）で起動し、台本どおり操作してエラー 0。個別の指定（jump=0）は既定の上で効く。base=off は以前の既定（3 層だけ ON）
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-73a): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-73a): ${e.message}`));
    const read = () => p.evaluate(() => { const L = window.__layers; const on = L.ids().filter((i) => L.isOn(i)); return { on: on.join(), n: on.length, off: L.ids().filter((i) => !L.isOn(i)).join(), ai: window.__ai.enabled, q: window.__urlState.query(), base: window.__urlState.url().includes('base=off') }; });
    await p.gotoNow(pathToFileURL(html).href);
    const now = await read();
    await p.gotoNow(`${pathToFileURL(html).href}?jump=0`);
    const one = await read();
    await p.gotoNow(`${pathToFileURL(html).href}?base=off`);
    const old = await read();
    const except = 'hammerShockwave,enemyBattle';
    if (now.off !== except || !now.ai || now.q !== '' || now.base) errors.push(`PBI-73a 既定で例外以外が ON になっていない ${JSON.stringify(now)}`);
    if (one.off.split(',').sort().join() !== `${except},jump`.split(',').sort().join() || one.q !== 'jump=0') errors.push(`PBI-73a 個別の指定が既定の上で効かない ${JSON.stringify(one)}`);
    if (old.on !== 'attackFacingLock,tapAttack,lunge' || old.ai || old.q !== '' || !old.base) errors.push(`PBI-73a base=off が以前の既定でない ${JSON.stringify(old)}`);
    const out = [];
    for (const w of ['sword', 'hammer', 'magic']) {
      await p.gotoNow(`${pathToFileURL(html).href}?weapon=${w}&fixedClock=1&smokeHold=1`);
      const { g } = await p.evaluate(play, { seed: 5, ticks: 900 });
      if (g.weapon !== w || !(g.swings > 0) || !(g.hits > 0)) errors.push(`PBI-73a 全 ON の ${w} で操作が通らない ${JSON.stringify({ weapon: g.weapon, swings: g.swings, hits: g.hits })}`);
      out.push(`${w} 振り ${g.swings} 当たり ${g.hits} 被弾 ${g.playerHits}`);
    }
    await p.close();
    console.log(`smoke: PBI-73a 全 ON ${now.n} 層（例外 ${now.off}） ${out.join(' / ')} / base=off ${old.n} 層 (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-73b1: 大スイッチ（層の区分は tuning の LAYER_SWITCH）。漏れ・重複なし、960x540・390x844 で全部押せる、OFF で所属が全部 OFF・ON で例外以外が戻る、URL・cmp= でも切り替わる
  T(async () => {
    const t0 = Date.now();
    const bad = (what, v) => errors.push(`PBI-73b1 ${what} ${JSON.stringify(v)}`);
    const listen = (p) => {
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-73b1): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(PBI-73b1): ${e.message}`));
      return p;
    };
    const url = (q) => `${pathToFileURL(html).href}?fixedClock=1&smokeHold=1${q}`;
    const on = (p) => p.evaluate(() => window.__layers.ids().filter((i) => window.__layers.isOn(i)));
    const same = (a, b) => [...a].sort().join() === [...b].sort().join();
    let info;
    const fits = [];
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const mobile = w < 600;
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: mobile });
      const p = listen(await lightDraw(await ctx.newPage()));
      await p.gotoNow(url(''));
      if (mobile) await p.tap('button[data-option="layersToggle"]');
      const press = (sel) => (mobile ? p.tap(sel, { timeout: 3000 }) : p.click(sel, { timeout: 3000 }));
      info = await p.evaluate(() => ({ list: window.__switches.list, of: window.__switches.of, except: window.__switches.except, ids: window.__layers.ids() }));
      const base = await on(p);
      const all = [...info.list.flatMap((s) => s.layers), ...Object.keys(info.of).filter((i) => info.of[i] === 'fixedOn')];
      if (info.list.length > 10 || !same(all, info.ids) || new Set(all).size !== all.length || info.list.some((s) => !s.layers.length || info.ids.includes(s.id))) bad('区分の漏れ・重複・10 個超', { n: info.list.length, all: all.length, ids: info.ids.length });
      // 閉じた「詳細」: 細かい層・部品は見えず、大スイッチは全部画面内で一番手前
      const seen = await p.evaluate(() => {
        const shown = (e) => e.offsetParent !== null;
        const box = (e) => { const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { id: e.dataset.switch, ok: top === e && r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, bottom: r.bottom }; };
        return { fine: [...document.querySelectorAll('button[data-layer]')].filter(shown).length, sw: [...document.querySelectorAll('button[data-switch]')].filter(shown).map(box) };
      });
      if (seen.fine || seen.sw.length !== info.list.length || seen.sw.some((s) => !s.ok)) bad(`${w}x${h} で大スイッチが押せない`, seen);
      fits.push(`${w}x${h} 下端 ${Math.max(...seen.sw.map((s) => s.bottom))}px`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-big-switch-${w}.png`) });
      for (const s of info.list) {
        const others = (l) => l.filter((i) => !s.layers.includes(i));
        const sel = `button[data-switch="${s.id}"]`;
        const text = () => p.evaluate((sel) => [document.querySelector(sel).textContent, window.__urlState.query()], sel);
        if (!s.on.some((i) => base.includes(i))) { // 既定が OFF のモード切替（敵同士の戦闘）: 先に ON
          await press(sel);
          const [t, q] = await text();
          if (!same(await on(p), [...base, ...s.on]) || !t.endsWith('ON') || q !== `${s.id}=1`) bad(`${s.id} を ON にできない`, { t, q });
        }
        await press(sel);
        const off = await on(p);
        const [t, q] = await text();
        if (off.some((i) => s.layers.includes(i)) || !same(others(off), others(base)) || !t.endsWith('OFF') || q !== (s.on.some((i) => base.includes(i)) ? `${s.id}=0` : '')) bad(`${s.id} OFF`, { t, q, off: off.filter((i) => s.layers.includes(i)) });
        if (!s.on.some((i) => base.includes(i))) continue;
        await press(sel);
        const [t2, q2] = await text();
        if (!same(await on(p), base) || !t2.endsWith('ON') || q2 !== '') bad(`${s.id} を ON に戻しても既定に戻らない`, { t2, q2 });
      }
      if (base.some((i) => info.except.includes(i))) bad('例外の層が既定で ON', base);
      // 「詳細」を開くと細かいチェックに入れ替わり、1 つ OFF にすると大スイッチは「一部」。押すと ON にそろう
      await press('button[data-option="detailToggle"]');
      await press('button[data-layer="cameraShake"]');
      await press('button[data-option="detailToggle"]');
      const part = await p.evaluate(() => [document.querySelector('[data-switch="swCamera"]').textContent, window.__urlState.query()]);
      await press('button[data-switch="swCamera"]');
      if (!part[0].endsWith('一部') || part[1] !== 'cameraShake=0' || !same(await on(p), base)) bad('一部だけ OFF の表示', part);
      await ctx.close();
    }
    // URL: 大スイッチの上に層ごとの指定が重なる。OFF は武器を一周しても保つ。操作の台本でエラーなし
    const p = listen(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    await p.gotoNow(url('&swCamera=0&cameraShake=1&swWeapon=0'));
    const weapon = info.list.find((s) => s.id === 'swWeapon').layers;
    const u = await on(p);
    const u2 = await p.evaluate(() => { const b = document.querySelector('button[data-option="weaponSwitch"]'); for (let i = 0; i < 9; i++) b.click(); return [window.__layers.ids().filter((i) => window.__layers.isOn(i)), window.__urlState.query()]; });
    if (u.includes('cameraAngle') || !u.includes('cameraShake') || u.some((i) => weapon.includes(i)) || !same(u, u2[0]) || new URLSearchParams(u2[1]).get('swWeapon') !== '0') bad('URL の大スイッチ', u2[1]);
    await p.gotoNow(url(info.list.map((s) => `&${s.id}=0`).join('')));
    const none = await on(p);
    const { g } = await p.evaluate(play, { seed: 5, ticks: 300 });
    if (none.length || !(g.swings > 0)) bad('全スイッチ OFF', { none, swings: g.swings });
    // cmp=: 「-」= 既定から引く、なし = その大スイッチだけ ON。B を編集して押すと B だけ変わり、アドレスバーにも載る
    const all = info.ids.filter((i) => !info.except.includes(i));
    const members = (id) => info.list.find((s) => s.id === id).layers;
    const onB = () => p.evaluate(() => { const L = document.querySelector('iframe').contentWindow.__layers; return L.ids().filter((i) => L.isOn(i)); });
    const ready = () => p.waitForFunction(() => window.__cmp.ready, null, { timeout: 10000 });
    await p.gotoNow(url('&cmp=swHit,jump')); await ready();
    const only = await onB();
    if (!same(only, [...members('swHit'), 'jump'])) bad('cmp=swHit,jump', only);
    await p.gotoNow(url('&cmp=-swCamera')); await ready();
    const minus = await onB();
    if (!same(minus, all.filter((i) => !members('swCamera').includes(i))) || !same(await on(p), all)) bad('cmp=-swCamera', minus);
    const ab = await p.evaluate(play, { seed: 5, ticks: 120 });
    await p.click('button[data-option="compareEdit"]');
    await p.click('button[data-switch="swJump"]');
    const label = await p.evaluate(() => ['swCamera', 'swJump', 'swHit'].map((i) => document.querySelector(`[data-switch="${i}"]`).textContent.split(': ')[1]).join());
    const edited = await onB();
    const cmpUrl = await p.evaluate(() => new URLSearchParams(location.search).get('cmp').split(','));
    if (label !== 'OFF,OFF,ON' || !same(edited, minus.filter((i) => !members('swJump').includes(i))) || !same(await on(p), all) || !same(cmpUrl, edited)) bad('B の編集', { label, n: edited.length, url: cmpUrl.length });
    await p.click('button[data-option="compareView"]'); await p.click('button[data-option="compareView"]');
    await p.evaluate(() => new Promise((r) => window.__smokeRaf(r)));
    const labels = await p.evaluate(() => [...document.querySelectorAll('[data-ui="compareLabel"]')].map((e) => e.textContent));
    await p.screenshot({ path: resolve(root, 'screenshots/smoke-big-switch-compare.png') });
    if (labels.length !== 2 || !labels[0].includes(`${all.length}/`) || !labels[1].includes(`${edited.length}/`) || !(ab.g.swings > 0)) bad('A/B が並ばない', labels);
    await p.close();
    console.log(`smoke: PBI-73b1 大スイッチ ${info.list.map((s) => `${s.id} ${s.layers.length}`).join(' / ')} = ${info.ids.length} 層、固定 ON ${Object.values(info.of).filter((v) => v === 'fixedOn').length} / ${fits.join('、')} / 比較 ${labels.join(' | ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  await runTasks();
} finally {
  await browser.close();
}

// PBI-65: SMOKE_PROFILE=1 の時だけ、長い節の上位 10 件（番号・smoke.mjs の行・秒）を出す。数を変える時は SMOKE_PROFILE=20 など
if (process.env.SMOKE_PROFILE) {
  const n = Number(process.env.SMOKE_PROFILE) > 1 ? Number(process.env.SMOKE_PROFILE) : 10;
  console.log(`smoke: profile 節 ${tasks.length} 件、合計 ${(tasks.reduce((a, t) => a + t.ms, 0) / 1000).toFixed(1)}s`);
  tasks.map((t, i) => ({ ...t, i })).sort((a, b) => b.ms - a.ms).slice(0, n).forEach((t) => console.log(`smoke: profile ${(t.ms / 1000).toFixed(1)}s 節 ${t.i} L${t.line}${t.heavy ? ' heavy' : ''}`));
}
const totalsLine = () => `smoke: totals loads=${totals.loads} shots=${totals.shots} ticks=${totals.ticks}`;
const elapsedLine = () => { const sec = (Date.now() - smokeStart) / 1000; return `smoke: elapsed ${sec.toFixed(1)}s (lanes=${Number(process.env.SMOKE_LANES) || smokeRun.lanes || 1}, 目安 ${smokeRun.budgetSec ?? '-'}s${sec > (smokeRun.budgetSec ?? Infinity) ? ' 超過' : ''})`; };
if (errors.length) {
  console.error(`smoke: FAIL (${errors.length} errors)`);
  errors.forEach((e) => console.error('  ' + e));
  console.log(totalsLine());
  console.log(elapsedLine());
  process.exit(1);
}
console.log('smoke: OK (0 errors) -> screenshots/smoke.png, screenshots/smoke-layers-on.png, screenshots/smoke-shake.png, screenshots/smoke-camera-zoom.png, screenshots/smoke-ai-attack.png, screenshots/smoke-player-hurt.png, screenshots/smoke-defense-390.png, screenshots/smoke-just-evade.png, screenshots/smoke-damage-numbers.png, screenshots/smoke-damage-mobile.png, screenshots/smoke-mobile-sheet.png, screenshots/smoke-combo.png, screenshots/smoke-combo-mobile.png, screenshots/smoke-weapon-pc.png, screenshots/smoke-weapon-trail.png, screenshots/smoke-weapon-mobile.png, screenshots/smoke-spear-thrust.png, screenshots/smoke-spear-thrust-mobile.png, screenshots/smoke-hammer.png, screenshots/smoke-hammer-charge.png, screenshots/smoke-hammer-mobile.png, screenshots/smoke-hammer-shockwave.png, screenshots/smoke-hammer-shockwave-mobile.png, screenshots/smoke-hammer-slam-390.png, screenshots/smoke-hammer-slamfx-on-390.png, screenshots/smoke-hammer-slamfx-off-390.png, screenshots/smoke-twin.png, screenshots/smoke-twin-hits.png, screenshots/smoke-layers-pc-540.png, screenshots/smoke-mobile-sheet-hud.png, screenshots/smoke-hit-streak.png, screenshots/smoke-compare-b-390.png, screenshots/smoke-compare-split-390.png');
console.log(totalsLine());
console.log(elapsedLine());
