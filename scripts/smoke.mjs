// スモークテスト: dist/index.html を file:// で開き、Space で斬撃 → swings/hits を確認、斬撃中にスクショ保存。
import { play } from './play-input.mjs';
import { landings } from './cliff-landing.mjs';
import { badSwitch, roundTrips, switching } from './stage-switch.mjs';
import { pacing } from './stage-pace.mjs';
import { MARSH, RIVER, SPLASH_WANT, splashing } from './stage-splash.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
// 弾・矢・レーザー（層 OFF の弾も）が岩・木の幹で止まり、陰の敵に当たらず、横・手前の敵と低い岩の向こうの敵には遮る物がない時と同じに当たるか（PBI-75c2b・75e2a2）。ページの中で動かす
const coverCheck = ([radius, forward]) => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const H = S.height; const L = window.__layers; const rocks = [...S.solids]; const live = [S.rocks, S.trees]; const kept = live.map((q) => [...q]); /* 岩と、森林では木の幹（PBI-75e2a2） */ const home = [P.position.clone(), P.facing, E.map((e) => e.root.position.clone())];
  const guns = { 魔法: [window.__magic, 0], 弓: [window.__bow, 0.3], レーザー: [window.__laser, 0], レーザー弾: [window.__laser, 0] }; const keys = ['onImpact', 'onBoltHit', 'onArrowHit', 'onBeamHit', 'onFire']; const keep = []; for (const g of [window.__magic, window.__bow, window.__laser]) for (const k of keys) if (g[k]) { keep.push([g, k, g[k]]); g[k] = () => {}; }
  const fire = (name, x, z, a) => { const [g, nose] = guns[name]; const o = { hit: '', tip: 0 }; P.position.set(x, H(x, z), z); P.facing = a; g.cancel(); g.onImpact = (...q) => { o.hit ||= JSON.stringify(typeof q[0] === 'number' ? q : [q[0].x, q[0].y, q[0].z]); };
    if (name === 'レーザー弾') L.set('swWeapon', false);
    if (name === 'レーザー') { g.press(); g.sweep(1 / 60); g.drawBeam(); o.tip = g.length; o.drawn = g.beam.scale.x * Math.cos(g.pitch); } else { if (name === '弓') g.release(1); else { g.press(); if (name === '魔法') { g.update(1 / 60, false); g.firing = false; } } const list = g.arrows ?? g.bolts; for (let i = 0; i < 60 && list.length; i++) { const b = list[0]; g.update(1 / 60, false); o.tip = Math.max(o.tip, b.traveled); } while (list.length) g.remove(0); }
    g.cancel(); if (name === 'レーザー弾') L.set('swWeapon', true); o.tip += forward + nose; return o; };
  const m = Object.fromEntries(Object.keys(guns).map((n) => [n, { hid: 0, hidHit: 0, was: 0, open: 0, diff: 0, over: 0, overMiss: 0, past: 0, off: 0 }])); let drawn = 0; if (window.__ai.enabled) window.__ai.toggle(); E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20)); const e = E.find((q) => q.size === 'medium');
  const bare = (f) => { live.forEach((q) => { q.length = 0; }); const o = f(); live.forEach((q, i) => q.push(...kept[i])); return o; };
  for (const c of rocks) for (let i = 0; i < 6; i++) for (const g of [0, 1.5]) for (const n of Object.keys(guns)) {
    const a = (i * Math.PI) / 3 + 0.2; const [ux, uz] = [Math.cos(a), Math.sin(a)]; const at = [c.x + ux * (c.radius + radius + g), c.z + uz * (c.radius + radius + g)]; const o = m[n];
    const foe = (s, w) => { const [x, z] = [c.x - ux * s - uz * w, c.z - uz * s + ux * w]; e.root.position.set(x, H(x, z), z); return Math.atan2(at[1] - z, x - at[0]); };
    let dir = foe(c.radius + radius + 0.1, 0); const now = fire(n, ...at, dir); o.hid++; if (now.hit) o.hidHit++; if (now.tip > Math.max(c.radius * 2 + radius + g, forward + guns[n][1])) o.past++; /* 触れて撃つと、出た瞬間（進み 0）の矢じりの先は細い幹の裏へ 2cm 出る */ if (now.drawn !== undefined) drawn = Math.max(drawn, Math.abs(now.drawn + forward - now.tip)); if (bare(() => fire(n, ...at, dir)).hit) o.was++;
    L.set('swStage', false); if (fire(n, ...at, dir).hit) o.off++; L.set('swStage', true);
    const tall = c.height; c.height = 0.2; const low = fire(n, ...at, dir); const free = bare(() => fire(n, ...at, dir)); c.height = tall; if (free.hit) { o.over++; if (low.hit !== free.hit) o.overMiss++; }
    dir = foe(-c.radius * 0.3, c.radius + 1.6); if (rocks.some((q) => Math.hypot(e.root.position.x - q.x, e.root.position.z - q.z) < q.radius + radius)) continue; /* 隣の岩の中には立てない */ const side = fire(n, ...at, dir); const plain = bare(() => fire(n, ...at, dir)); if (plain.hit) o.open++; if (side.hit !== plain.hit) o.diff++;
  }
  for (const [g, k, f] of keep) g[k] = f; P.position.copy(home[0]); P.facing = home[1]; E.forEach((q, i) => q.root.position.copy(home[2][i])); S.settleEnemies(); return { m, drawn };
};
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

/** src/tuning.ts の定数（PBI-73c2）。期待値に使う。ページの中では window.__T で読む（ゲームの状態ではないので、書いても挙動は変わらない） */
const TUNING = JSON.parse(JSON.stringify(await import('../src/tuning.ts')));
/** 武器 id を持った時の手応えの値（window.__weaponFeel() と同じ形）。武器の既定 layerDefaults、なければ全体の既定 */
const WEAPON_FEEL = { greatsword: TUNING.GREATSWING, hammer: TUNING.HAMMER_SWING, spear: TUNING.SPEAR_MOVES, twin: TUNING.TWIN_MOVES, whip: TUNING.WHIP_SWING, magic: TUNING.MAGIC_RAPID, bow: TUNING.BOW_SHOT, laser: TUNING.LASER_SWEEP, lightning: TUNING.LIGHTNING_STRIKE };
const feelOf = (id) => ({
  hitStopFirst: TUNING.HIT_STOP.firstHitSteps, hitStopMax: TUNING.HIT_STOP.maxStepsPerSwing, shakeTrauma: TUNING.CAMERA_SHAKE.traumaPerHit,
  knockbackSpeed: TUNING.KNOCKBACK.speed, knockbackForward: TUNING.KNOCKBACK.forwardBias, ...WEAPON_FEEL[id]?.layerDefaults,
});
// 層 swHit のうち一部だけを見る URL（PBI-73d2b1a）。攻撃側 = 止め・火花・軌跡、敵側 = のけぞり など。残りは部品の切替で OFF にする（ダメージ数字・コンボ表示・パッドの振動はどちらでも出る。PBI-73d2b1b）
const REACT_OFF = 'knockback=0&hitFlash=0&squash=0&stagger=0';
const HIT_BOTH = 'swHit=1';
// 層 swJump のうち基本だけ（ジャンプ・可変・先行入力・コヨーテ・段差・頂点の滞空・落下の重力増・角の補正）を見る URL（PBI-73e1b1a・b）。所属の細かい層は OFF。同じキーは先に書いた方が効くので、ON にする細かい層はこれより前に書く
const JUMP_ONLY = 'swJump=1';
// 落差 drop (m) の叩きつけが敵に当たった時に足す止めの step（PBI-73e1b2a）
const slamStop = (drop) => Math.min(TUNING.JUMP_SLAM_STOP.maxSteps, Math.round(drop * TUNING.JUMP_SLAM_STOP.stepsPerMeter));
// F を hold tick 押したジャンプの計算値（PBI-73e1b1b）: 最高点 (m)、頂点と着地の tick。初速 4H/T・重力 8H/T² に、離した後の上昇中は gr（PBI-67）、|vy| < 帯で滞空の倍率、帯の下で落下の倍率を掛け、変わり目ごとの式をつなぐ
const jumpCalc = (hold) => {
  const { height: H, airTime: A, shortHeight: S } = TUNING.JUMP; const g = (8 * H) / (A * A); const v0 = (4 * H) / A; const vb = v0 * TUNING.JUMP_HANG.speedRatio;
  const v1 = v0 - g / 60; const gr = Math.max(g, (v1 * v1) / (2 * (S - (v0 / 60 - g / 7200))));
  let [t, y, v] = [0, 0, v0]; const tick = (x) => Math.ceil(x * 60 - 1e-6);
  for (const to of [vb, 0]) while (v > to) { // 上り: 帯の外 → 帯の中。途中で離したらそこから gr
    const k = to ? 1 : TUNING.JUMP_HANG.gravityScale; const off = t >= hold / 60 - 1e-9; const G = (off ? gr : g) * k;
    const dt = off ? (v - to) / G : Math.min((v - to) / G, hold / 60 - t);
    y += v * dt - (G * dt * dt) / 2; t += dt; v = dt === (v - to) / G ? to : v - G * dt;
  }
  const peak = y; const top = tick(t); const gh = g * TUNING.JUMP_HANG.gravityScale; const down = (vb * vb) / (2 * gh);
  if (peak <= down) return { peak, top, ticks: tick(t + Math.sqrt((2 * peak) / gh)), gr };
  const gf = g * TUNING.JUMP_FALL.gravityScale;
  return { peak, top, ticks: tick(t + vb / gh + (-vb + Math.sqrt(vb * vb + 2 * gf * (peak - down))) / gf), gr };
};
const HIT_FB = `${HIT_BOTH}&${REACT_OFF}`;
const HIT_RE = `${HIT_BOTH}&hitStop=0&sparks=0&trail=0`;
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
/** PBI-82a: 何度も当て続ける節・位置だけを見る節で、敵を倒れなくする（倒れて消える・元の配置へ戻る動きを測定に混ぜない）。倒れる動きは PBI-82a の節が見る */
const noDefeat = (page) => page.evaluate(() => { window.__life.mortal = false; });
/**
 * PBI-84: V8 の最適化コンパイルを始めるまでの呼び出し回数を増やす。読み込み（約 600 回）のたびに最適化をやり直し、その裏の処理が CPU の 2 割ほどを使っていた。計算の結果は変わらない。
 * 計測（重い 8 節、2 回ずつ）: 既定 48.8・49.0s → 46.2・46.0s
 */
const JS_FLAGS = '--invocation-count-for-maglev=1500 --invocation-count-for-turbofan=60000';
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', `--js-flags=${JS_FLAGS}`] });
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
/** PBI-65e: 撮影で 1 フレーム描かれるのを待つ上限 (フレーム)。比較で隠れている側など、描かれないページで止まらないため */
const SHOT_DRAW_FRAMES = 12;
/**
 * PBI-65e: ページは、撮影の時の 1 フレームだけ WebGL の描画命令（draw・clear）を通す（ソフトウェア描画が CPU の大半を占めていた）。
 * three の render は毎フレーム走るので、行列・DOM・renderer.info・シェーダーのコンパイル（とそのエラー）は変わらない。描いた絵は次に描くまで画面に残る。
 * PBI-84: 実時間で進むページ・fixedClock だけのページも同じにする（以前は tick 送りのページだけ）。newPage / newContext に drawAll: true を渡したページは毎フレーム描く
 * 描画バッファも最初の撮影まで本当の大きさにしない（canvas.width / height は設定した値を返す）
 */
const gateDraw = (maxFrames) => {
  const raf = window.requestAnimationFrame.bind(window); // lightDraw が差し替える前のもの
  let on = false;
  let drawn = false;
  const gl = WebGL2RenderingContext.prototype;
  for (const k of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements', 'clear']) {
    const f = gl[k];
    gl[k] = function (...a) { if (!on) return; if (k !== 'clear') drawn = true; f.apply(this, a); };
  }
  const C = HTMLCanvasElement.prototype;
  const late = new Map(); // WebGL の canvas → まだ反映していない大きさ
  const { getContext } = C;
  C.getContext = function (kind, ...a) { const c = getContext.call(this, kind, ...a); if (kind === 'webgl2' && c && !late.has(this)) late.set(this, {}); return c; };
  const real = {};
  for (const k of ['width', 'height']) {
    real[k] = Object.getOwnPropertyDescriptor(C, k);
    Object.defineProperty(C, k, { ...real[k], get() { return late.get(this)?.[k] ?? real[k].get.call(this); }, set(v) { const l = late.get(this); if (l && !l.done) l[k] = Math.floor(v); else real[k].set.call(this, v); } });
  }
  window.__smokeGate = () => new Promise((res) => {
    late.forEach((l, c) => { for (const k of ['width', 'height']) if (l[k] !== undefined) { real[k].set.call(c, l[k]); delete l[k]; } l.done = true; });
    on = true;
    drawn = false;
    let n = 0;
    const f = () => { if (!drawn && ++n < maxFrames) { raf(f); return; } on = false; raf(() => res()); };
    raf(f);
  });
};
/** 撮影の前に、今の状態を 1 フレーム描く（比較の iframe も）。drawAll のページでは何もしない */
const drawOnce = (p) => Promise.all(p.frames().map((f) => f.evaluate(() => window.__smokeGate?.())));
const countPage = (p) => {
  let held = false;
  const flush = async () => { if (!held) return; held = false; const n = await p.evaluate(() => window.__gfl?.tick ?? 0).catch(() => 0); totals.ticks += n; }; // 2 本の並行で足し忘れないよう await の後に足す
  const load = (f) => async (...a) => { await flush(); totals.loads++; const r = await f(...a); held = /[?&]fixedClock=1/.test(p.url()) && /[?&]smokeHold=1/.test(p.url()); return r; };
  // PBI-73a: 既存の節は以前の既定（base=off）の上で見る。今の既定（全部 ON）で開く時は gotoNow
  const goto0 = p.goto.bind(p);
  const withBase = (url) => (/[?&]base=/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}base=off`);
  // PBI-75a1: 既定（全部 ON）で開く節も平らな床で測る。地形で開くのは URL に swStage を書いた時と、URL の往復・区分・画面の配置を見る節（gotoStage）だけ
  const flat = (url) => (/[?&](base=off|swStage=)/.test(url) ? url : `${url}${url.includes('?') ? '&' : '?'}swStage=0`);
  p.gotoNow = load((url, ...a) => goto0(flat(url), ...a));
  p.gotoStage = load(goto0);
  p.goto = load((url, ...a) => goto0(withBase(url), ...a));
  p.reload = load(p.reload.bind(p));
  const { screenshot, close } = p;
  p.screenshot = async (...a) => { totals.shots++; await drawOnce(p); return screenshot.apply(p, a); };
  p.close = async (...a) => { await flush(); return close.apply(p, a); };
  return { p, flush };
};
// browser.newPage も内部で newContext → newPage を通るので、ここだけで全ページを数える
const newContext0 = browser.newContext.bind(browser);
browser.newContext = async ({ drawAll = false, ...o } = {}) => {
  const c = await newContext0(o);
  await c.addInitScript((v) => { window.__T = v; }, TUNING);
  if (!drawAll) await c.addInitScript(gateDraw, SHOT_DRAW_FRAMES);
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
 * スクショの直前は毎フレームに戻し、drawOnce が最新の状態を描いたフレームを待ってから撮る。smokeHold のない読み込みには何もしない
 */
const lightDraw = async (p) => {
  await p.addInitScript((every) => {
    const q = new URLSearchParams(location.search);
    if (q.get('fixedClock') !== '1' || q.get('smokeHold') !== '1') return;
    const raf = window.requestAnimationFrame.bind(window);
    let n = every;
    let first = true; // 読み込み後の最初の描画（カメラの行列が決まる）は遅らせない
    window.requestAnimationFrame = (f) => { if (first) { first = false; return raf(f); } let i = 0; const g = (t) => (++i >= n ? f(t) : raf(g)); return raf(g); };
    window.__smokeFullDraw = (on) => { n = on ? 1 : every; }; // 描くのを待つのは countPage の drawOnce
  }, LIGHT_DRAW_EVERY);
  const shot = p.screenshot;
  p.screenshot = async (...a) => {
    await p.evaluate(() => window.__smokeFullDraw?.(true));
    try { return await shot.apply(p, a); } finally { await p.evaluate(() => window.__smokeFullDraw?.(false)); }
  };
  return p;
};
/**
 * PBI-73b2: パネルから消した層・部品ごとの切替を、テスト用の口 window.__panel で 1 回切り替える（以前のボタンと同じ経路）。kind = 'layer' | 'option'。
 * PBI-73c1: 画面から消した調整値は既定のまま確かめる（PBI-73c2。期待値は src/tuning.ts の定数 = TUNING / ページの中では window.__T）。
 * パネルは既定で閉じているので、列のボタンを押す・見る節は openPanel で開いてから
 */
const fine = (p, kind, id) => p.evaluate(([k, i]) => window.__panel[k](i), [kind, id]);
const openPanel = (p) => p.evaluate(() => { const t = document.querySelector('[data-option="layersToggle"]'); if (t.getAttribute('aria-expanded') === 'false') t.click(); });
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
  // 効果音: 層 swHit が OFF なら鳴らさず、ON なら鳴らす（PBI-73d2b1a）
  {
    const req = () => page.evaluate(() => window.__sfx.requested.swing);
    const r0 = await req();
    const swing = async (on) => { await page.evaluate((v) => window.__layers.set('swHit', v), on); await page.keyboard.press('Space'); await page.waitForTimeout(800); return req(); };
    const r1 = await swing(true); const r2 = await swing(false);
    if (r0 !== 0 || r1 !== 1 || r2 !== 1) errors.push(`効果音が swHit に従わない requested=${r0}->${r1}->${r2}（期待 0->1->1）`);
    console.log(`smoke: sfx follows swHit (requested ${r0}->${r1}->${r2})`);
  }
  // 層トグル: 既定 OFF → ボタンクリックで ON → スクショ（層 ON）→ API で OFF に戻す
  const L = () => page.evaluate(() => window.__layers && Object.fromEntries(window.__layers.ids().map((id) => [id, window.__layers.isOn(id)])));
  const before = await L();
  if (!before) errors.push('window.__layers がない');
  else {
    // 既定 ON はベースラインの修正として入れた層だけ（PBI-36 attackFacingLock, PBI-39b tapAttack, PBI-39c lunge）
    const defaultOnIds = ['attackFacingLock', 'tapAttack', 'lunge'];
    if (Object.entries(before).some(([id, on]) => on !== defaultOnIds.includes(id))) errors.push(`既定の ON/OFF が想定と違う: ${JSON.stringify(before)}`);
    await fine(page, 'layer', 'swHit');
    if (!(await L()).swHit) errors.push('トグルクリックで swHit が ON にならない');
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
    await fine(page, 'option', 'squash');
    await fine(page, 'option', 'stagger');
    await page.waitForTimeout(100);
    const gp = await page.evaluate(() => window.__gfl);
    if (midDeform && gp.deformed !== 0) errors.push(`部品 OFF でスケール・回転が戻らない deformed=${gp.deformed}`);
    if (!midDeform) errors.push('部品 OFF 確認用のヒットで変形しない');
    await fine(page, 'option', 'squash');
    await fine(page, 'option', 'stagger');
    await page.waitForTimeout(600);
    console.log(`smoke: layer ON stoppedSteps=${g2.stoppedSteps} sparks(peak seen)=${sparked} trail(seen)=${trailed}`);
    await page.evaluate(() => window.__layers.set('swHit', false));
    await page.waitForTimeout(100);
    const g3 = await page.evaluate(() => window.__gfl);
    if (g3.displaced !== 0 || g3.flashing !== 0 || g3.deformed !== 0) errors.push(`層2 OFF で元に戻らない ${JSON.stringify(g3)}`);
    // 層3a カメラシェイク: ON → ヒットで揺れる → 減衰して 0 → 揺れ中に OFF で即オフセット 0
    if (g3.shake !== 0) errors.push(`層3a OFF なのにカメラが揺れた shake=${g3.shake}`);
    await fine(page, 'layer', 'swCamera');
    if (!(await L()).swCamera) errors.push('トグルクリックで swCamera が ON にならない');
    await page.keyboard.press('Space');
    const shook = await page.waitForFunction(() => window.__gfl.shake > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!shook) errors.push('層3a ON でヒットしてもカメラが揺れない');
    else await page.screenshot({ path: resolve(root, 'screenshots/smoke-shake.png') });
    const settled = await page.waitForFunction(() => window.__shake.trauma === 0 && window.__gfl.shake === 0 && window.__shake.deviation() < 1e-6, null, { timeout: 2000, polling: 'raf' }).then(() => true, () => false);
    if (!settled) errors.push(`カメラシェイクが減衰して基準に戻らない trauma=${await page.evaluate(() => window.__shake.trauma)}`);
    await page.waitForTimeout(300); // 斬撃完了を待つ
    await page.keyboard.press('Space');
    const shook2 = await page.waitForFunction(() => window.__gfl.shake > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => window.__layers.set('swCamera', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const off = await page.evaluate(() => ({ shake: window.__gfl.shake, trauma: window.__shake.trauma, dev: window.__shake.deviation() }));
    if (!shook2) errors.push('OFF 確認用のヒットでカメラが揺れない');
    if (off.shake !== 0 || off.trauma !== 0 || off.dev > 1e-6) errors.push(`層3a OFF でカメラが基準に戻らない ${JSON.stringify(off)}`);
    console.log(`smoke: swCamera shook=${shook} settled=${settled} offDev=${off.dev}`);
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
    await fine(page, 'layer', 'swCamera');
    if (!(await L()).swCamera) errors.push('2 回目のトグルで swCamera が ON にならない');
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
    await page.evaluate(() => window.__layers.set('swCamera', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const zOff = await page.evaluate(() => window.__gfl.zoom);
    if (zOff !== 0) errors.push(`層4 OFF でズームが即 0 に戻らない ${zOff}`);
    console.log(`smoke: swCamera zoom peak=${zPeak.toFixed(3)} at frame ${zPeakIdx}/${zv.length} end=${zEnd} off=${zOff} shot=${zoomed}`);
    // 層3b UI（ダメージ数字）: ON → ヒットで数字が出る（撮影）→ 寿命で消える → 表示中に OFF で即消える
    await page.waitForTimeout(300);
    for (const id of ['knockback', 'hitFlash', 'squash', 'stagger']) await fine(page, 'option', id); // 何度も当てるので敵を動かさない（PBI-73d2b1b。この節の終わりまで）
    await fine(page, 'layer', 'swHit');
    if (!(await L()).swHit) errors.push('ダメージ数字の確認で swHit が ON にならない');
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
    await page.evaluate(() => window.__layers.set('swHit', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const dnOff = await page.evaluate(() => window.__gfl.damageNumbers);
    if (!popped2) errors.push('OFF 確認用のヒットでダメージ数字が出ない');
    if (dnOff !== 0) errors.push(`層3b OFF でダメージ数字が消えない n=${dnOff}`);
    await page.waitForTimeout(500);
    console.log(`smoke: damageNumbers popped=${popped} texts=${JSON.stringify(dnText)} faded=${faded} off=${dnOff}`);
    // 層3b コンボ表示: ON → ヒットで連続数が出る（撮影）→ 猶予切れで消える → 表示中に OFF で即消える
    await fine(page, 'layer', 'swHit');
    if (!(await L()).swHit) errors.push('コンボ表示の確認で swHit が ON にならない');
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
    await page.evaluate(() => window.__layers.set('swHit', false));
    await page.waitTicks(smokeTicks.offRead); // PBI-55d: tick 送り中の __gfl の写しは step でだけ更新される。OFF の次の 1 tick で読む
    const comboOff = await page.evaluate(() => ({ n: window.__gfl.combo, disp: document.querySelector('[data-ui="combo"]').style.display }));
    if (!comboShown2) errors.push('OFF 確認用のヒットでコンボが出ない');
    if (comboOff.n !== 0 || comboOff.disp !== 'none') errors.push(`層3b コンボ OFF で消えない ${JSON.stringify(comboOff)}`);
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    if ((await page.evaluate(() => document.querySelector('[data-ui="combo"]').style.display)) !== 'none') errors.push('コンボ OFF 中のヒットで表示が出た');
    console.log(`smoke: combo shown=${comboShown} text=${JSON.stringify(comboText)} broke=${comboBroke} off=${JSON.stringify(comboOff)}`);
    // PBI-73c1: 画面に調整値の入力・ボタンはない
    if (!(await page.isVisible('button[data-option="layersToggle"]')) || (await page.isVisible('[data-panel="layers"]'))) errors.push('PC 幅で切替の列が既定で折りたたまれていない');
    const uiLeft = await page.evaluate(() => [...document.querySelectorAll('[data-tuning], input[type="range"], button')].filter((e) => e.tagName !== 'BUTTON' || /調整値/.test(e.textContent) || /^tuning/.test(e.dataset.option ?? '')).length);
    if (uiLeft) errors.push(`PBI-73c1 調整値の画面が ${uiLeft} 個残っている`);
    console.log(`smoke: layers ${JSON.stringify(before)}`);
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
    await fine(ap, 'option', 'enemyAI');
    const attacked = await ap.waitForFunction(() => window.__gfl.playerHits > 0, null, { timeout: 6000, polling: 'raf' }).then(() => true, () => false);
    const pflash = await ap.evaluate(() => window.__gfl.playerFlashing > 0);
    if (!attacked) errors.push('敵 AI ON で予兆→攻撃がプレイヤーに当たらない');
    else if (!pflash) errors.push('敵の攻撃が当たってもプレイヤーに被弾表示が出ない');
    else await ap.screenshot({ path: resolve(root, 'screenshots/smoke-ai-attack.png') });
    // 中断: 予兆中の敵を斬ってノックバック → その敵の攻撃回数が増えない
    await fine(ap, 'layer', 'swHit');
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
  // PBI-41a: 被弾（層 swDefense）。?enemyAI=1 だけ（OFF）は S016 と同じ（発光だけ・動かない）。ON で被弾 tick・のけぞり・操作不能・無敵・HP を出力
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
    if (!offHit) errors.push('PBI-41a swDefense OFF で敵の攻撃が届かない（S016 と違う）');
    if (off.hurtCount !== 0 || off.hurtPushed !== 0 || off.hurtLean !== 0 || off.hpShown || Math.hypot(p1.x - p0.x, p1.z - p0.z) > 1e-9) errors.push(`PBI-41a swDefense OFF なのに被弾リアクションが出た ${JSON.stringify({ off: { c: off.hurtCount, p: off.hurtPushed, l: off.hurtLean, hp: off.hpShown }, p0, p1 })}`);
    // ON: 被弾 tick を記録し、のけぞり（押し出し + 傾き）・操作不能（Space で振れない）・HP 減少
    await hp.goto(`${pathToFileURL(html).href}?enemyAI=1&swDefense=1&fixedClock=1&smokeHold=1`); // PBI-52: 固定クロック（1 フレーム = 1 tick）で tick ごとの値を決定的に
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
    if (!(h1.hurtCount >= 1)) errors.push('PBI-41a swDefense ON で敵の攻撃が当たってものけぞらない');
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
  // PBI-49 (1): 振り途中に被弾したら振りを止める（層 swDefense ON）。被弾 tick と振り終了 tick が一致。OFF（S017）は振りが続く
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
    const on = await tryRun('swDefense=1');
    if (!on || on.cancels !== 1 || on.hurtTick !== on.end || !(on.start < on.hurtTick)) errors.push(`PBI-49 振り途中の被弾で振りが止まらない ${JSON.stringify(on)}`);
    const off = await tryRun('swDefense=0');
    if (!off || off.cancels !== 0 || !(off.end > off.hitTick)) errors.push(`PBI-49 swDefense OFF で振りが止まった（S017 と違う） ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-49 hurt interrupts swing ON start=${on?.start} hurtTick=${on?.hurtTick} swingEnd=${on?.end} cancels=${on?.cancels} | OFF start=${off?.start} hitTick~${off?.hitTick} swingEnd=${off?.end} (+${off ? off.end - off.hitTick : '-'} ticks)`);
    await ip.close();
  });
  // PBI-41b: 防御（層 swDefense）。OFF = 41a のみ（Shift+攻撃も通常の攻撃、ボタン非表示）。ON で回避/ガード・攻撃との排他（キャンセル可能時刻・攻撃バッファ）を状態遷移で出力
  T(async () => {
    const DEF = { hold: TUNING.DEFENSE.holdThreshold, cancel: TUNING.DEFENSE.attackCancelAfter, buffer: TUNING.DEFENSE.attackBuffer, evade: TUNING.DEFENSE.evadeTime };
    const dp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-55c: tick 送り
    dp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(defense): ${m.text()}`); });
    dp.on('pageerror', (e) => errors.push(`pageerror(defense): ${e.message}`));
    const g = () => dp.evaluate(() => ({ st: window.__gfl.defState, sw: window.__gfl.swings, ev: window.__gfl.evades, gd: window.__gfl.guards, cx: window.__gfl.defCancels, bf: window.__gfl.defBuffered, tick: window.__gfl.tick, x: window.__player.position.x, z: window.__player.position.z, swinging: window.__combat.isSwinging, log: window.__defense.log.slice() }));
    const shiftTap = async (ms = 0) => { await dp.keyboard.down('Shift'); await dp.keyboard.down('Space'); if (ms) await dp.waitForTimeout(ms); await dp.keyboard.up('Space'); await dp.keyboard.up('Shift'); };
    const idle = () => dp.waitForFunction(() => window.__gfl.defState === 'idle' && !window.__combat.isSwinging, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
    // OFF: Shift+Space は通常の攻撃、状態は idle/attack だけ、ボタン非表示
    await dp.goto(`${pathToFileURL(html).href}`);
    const o0 = await g();
    await shiftTap();
    await dp.waitForTimeout(500);
    const o1 = await g();
    const btnOff = await dp.evaluate(() => document.querySelector('button[data-option="defense"]').style.display);
    if (o1.sw !== o0.sw + 1 || o1.ev !== 0 || o1.gd !== 0 || o1.log.some((e) => e.to === 'evade' || e.to === 'guard') || btnOff !== 'none') errors.push(`PBI-41b swDefense OFF で 41a と違う ${JSON.stringify({ sw: [o0.sw, o1.sw], ev: o1.ev, gd: o1.gd, btnOff })}`);
    // ON: タップ = 回避（動く、攻撃は出ない）、押し続け = ガード（離すまで）
    await dp.goto(`${pathToFileURL(html).href}?swDefense=1`);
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
      await dp.goto(`${pathToFileURL(html).href}?swDefense=1&fixedClock=1`);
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
    // PBI-50 (3): holdThreshold を tick 整数で比べる。既定の長さで 12 tick ちょうど = 浮動小数の積み上げで 13 にぶれやすい値）で
    // 1 step ずつ進め（__gfl.stepBudget）、長押し = holdTicks step 押し続けでガード、短押し = holdTicks-1 step で離して回避。10 回とも判定 tick が同じ
    {
      const HOLD = DEF.hold;
      await dp.goto(`${pathToFileURL(html).href}?swDefense=1`);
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
      await dp.goto(`${pathToFileURL(html).href}?swDefense=1&enemyAI=1`);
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
    await mp.goto(`${pathToFileURL(html).href}?swDefense=1`);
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
    await mp.goto(`${pathToFileURL(html).href}?swDefense=1&enemyAI=1&fixedClock=1&smokeHold=1`);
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
  // PBI-42: ジャスト回避（層 swDefense）。予兆の終わり際に敵へ向かって回避（すり抜け）→ ON は被弾せずジャスト + スロー + 残像、OFF（回避なし・Shift+攻撃は通常の攻撃）は被弾。
  // 押すのは当たる 0.22〜0.27 秒前（PBI-73e1a2: パリィも ON なので、その窓 0.2 秒の内で押すとパリィが先に成立する）
  T(async () => {
    const jp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    jp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(justEvade): ${m.text()}`); });
    jp.on('pageerror', (e) => errors.push(`pageerror(justEvade): ${e.message}`));
    const run = (lead) => jp.evaluate((lead) => new Promise((res) => {
      let fired = false; let evTick = -1; let h0 = 0; let hEnd = 0; let minTs = 1; let maxGhosts = 0; let side1 = 0; let id = ''; let upAt = -1;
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
            upAt = g.tick + 6; // 押してから 6 tick で離す（11 tick 未満 = 回避）。離した時に回避が始まり、無敵が攻撃の判定の終わりまで届く
            window.__jeStart = { x: p.x, z: p.z, ex: t.x, ez: t.z };
          }
        } else {
          if (upAt >= 0 && g.tick >= upAt) { upAt = -1; window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', shiftKey: true })); }
          if (evTick < 0 && (g.evades > 0 || !window.__layers.isOn('swDefense'))) evTick = g.tick; // OFF は回避が出ないので押した次から数える
          minTs = Math.min(minTs, g.timeScale); maxGhosts = Math.max(maxGhosts, g.ghosts);
          const inv = window.__justEvade.invulnTicks;
          if (evTick >= 0 && g.tick <= evTick + inv) hEnd = g.playerHits;
          if (evTick >= 0 && g.tick > evTick + inv + 2) {
            const s = window.__jeStart; const dirx = s.ex - s.x; const dirz = s.ez - s.z;
            side1 = Math.sign((p.x - s.ex) * dirx + (p.z - s.ez) * dirz); // 敵の向こう側（+）へ抜けたか
            return res({ fired, id, evTick, evades: g.evades, swings: g.swings, hits: hEnd - h0, justs: g.justEvades, justTick: g.justTick, lead: g.justLead, invTicks: g.evadeInvulnTicks, inv, dodged: g.evadeDodged, slowSteps: g.slowSteps, minTs, maxGhosts, through: side1 > 0 });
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
        await jp.goto(`${pathToFileURL(html).href}?enemyAI=1&fixedClock=1&${q}`);
        r = await run(0.27);
        if (r.fired && !r.timeout) return r;
      }
      return r;
    };
    const on = await tryRun('swDefense=1');
    await jp.screenshot({ path: resolve(root, 'screenshots/smoke-just-evade.png') });
    const wantInv = Math.ceil((0.28 + 0.1) * 60 - 1e-6);
    if (!on || on.timeout || on.hits !== 0 || on.justs !== 1 || !(on.lead >= 0 && on.lead <= 0.3) || on.invTicks !== wantInv || !(on.dodged > 0) || !(on.minTs < 1) || !(on.slowSteps > 0) || !(on.maxGhosts > 0)) errors.push(`PBI-42 予兆中の回避でジャスト/無敵/スローにならない ${JSON.stringify(on)} wantInv=${wantInv}`);
    const off = await tryRun('swDefense=0');
    if (!off || off.timeout || !(off.hits >= 1) || off.evades !== 0 || off.swings !== 1 || off.justs !== 0 || off.invTicks !== 0 || off.minTs !== 1 || off.maxGhosts !== 0) errors.push(`PBI-42 swDefense OFF で被弾しない/回避・スローが出た/Shift+攻撃が通常の攻撃でない ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-42 justEvade ON evadeTick=${on?.evTick} justTick=${on?.justTick} lead=${on?.lead?.toFixed(3)}s invulnTicks=${on?.invTicks} (want ${wantInv}) dodgedTicks=${on?.dodged} hits=${on?.hits} through=${on?.through} slowSteps=${on?.slowSteps} timeScale=${on?.minTs} ghosts=${on?.maxGhosts} | OFF hits=${off?.hits} evades=${off?.evades} swings=${off?.swings} justs=${off?.justs} invulnTicks=${off?.invTicks} timeScale=${off?.minTs} -> screenshots/smoke-just-evade.png`);
    // PBI-50 (2)(4): 予兆の終わり際に回避するまでを共通に。opt.shotAt > 0: 回避から shotAt tick で止める（同 tick の ON/OFF スクショ）。
    // opt.inject > 0: ジャストの直後（スロー中）にヒットストップ inject step を足し、スローとヒットストップの重なりの step 数を測る
    const jeRun = (opt) => jp.evaluate((opt) => new Promise((res) => {
      let fired = false; let firedAt = -1; let injected = false; let tInj = 0; let hsMs = -1; let s0 = 0; let stop0 = 0; let slowStart = -1; let slowMs = -1; let maxGhosts = 0;
      // PBI-55d: 時刻はフレーム数（?fixedClock=1 の __smokeRaf 1 回 = 1 フレーム = LOOP.fixedDt 秒）から ms に換算（旧: performance.now の壁時計）
      let frames = -1;
      const now = () => frames / window.__smokeTicks.ticksPerMs;
      const t0 = now();
      const f = () => {
        frames++;
        const g = window.__gfl; const p = window.__player.position;
        if (!fired) {
          const t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= 0.25 && x.startsIn >= 0.22 && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach);
          if (t) {
            window.__player.facing = Math.atan2(-(p.z - t.z), p.x - t.x);
            fired = true; firedAt = g.tick; s0 = g.slowSteps; stop0 = g.stoppedSteps;
            window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space', shiftKey: true }));
            window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space', shiftKey: true }));
          }
        } else if (g.evadeTick >= 0 || (opt.shotAt > 0 && !window.__layers.isOn('swDefense'))) {
          const evadeTick = g.evadeTick >= 0 ? g.evadeTick : firedAt + 1; // OFF は回避が出ないので、押した次の tick から数える
          if (opt.shotAt > 0) {
            if (g.pauseAtTick < 0) g.pauseAtTick = evadeTick + opt.shotAt;
            if (g.simPaused) return res({ fired, evadeTick, tick: g.tick, ghosts: g.ghosts, ts: window.__justEvade.timeScale(), justs: g.justEvades, slowing: window.__justEvade.slowing, hits: g.playerHits });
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
        await jp.goto(`${pathToFileURL(html).href}?enemyAI=1&${q}`);
        r = await jeRun(opt);
        if (r.fired && !r.timeout && ok(r)) return r;
      }
      return r;
    };
    // (2) QA-18b: 回避から同じ tick（SHOT）で ON/OFF を撮り、残像数・スロー倍率をラベルに
    const SHOT = 5;
    // QA-21: 撮影 tick の残像数が壁時計で 3〜5 に揺れたので固定クロックで撮る
    const sOn = await jeTry('swDefense=1&fixedClock=1', { shotAt: SHOT, inject: 0 }, (r) => r.justs === 1);
    await shotLabel(jp, `swDefense ON  回避+${sOn?.tick - sOn?.evadeTick} tick\n残像 ${sOn?.ghosts}  スロー ×${sOn?.ts}`);
    await jp.screenshot({ path: resolve(root, 'screenshots/smoke-just-evade-on.png') });
    const sOff = await jeTry('swDefense=0&fixedClock=1', { shotAt: SHOT, inject: 0 }, () => true);
    await shotLabel(jp, `swDefense OFF  回避+${sOff?.tick - sOff?.evadeTick} tick\n残像 ${sOff?.ghosts}  スロー ×${sOff?.ts}`);
    await jp.screenshot({ path: resolve(root, 'screenshots/smoke-just-evade-off.png') });
    if (!sOn || sOn.timeout || sOn.tick - sOn.evadeTick !== SHOT || !(sOn.ghosts > 0) || !(sOn.ts < 1) || !sOff || sOff.timeout || sOff.tick - sOff.evadeTick !== SHOT || sOff.ghosts !== 0 || sOff.ts !== 1) errors.push(`PBI-50 swDefense の同 tick ON/OFF スクショで差が出ない ${JSON.stringify({ sOn, sOff })}`);
    console.log(`smoke: PBI-50 justEvade shot @evade+${SHOT} ON ghosts=${sOn?.ghosts} timeScale=${sOn?.ts} | OFF ghosts=${sOff?.ghosts} timeScale=${sOff?.ts} -> screenshots/smoke-just-evade-on.png smoke-just-evade-off.png`);
    // (4) スロー中にヒットストップ INJ step（被弾/ヒットのヒットストップ相当）を重ねる。規則: 止まる step は通常速度、その間スロー時計は止まる
    //     = スローの step 数は重ならない時と同じ（±1）、止めた step はすべてスロー中に数えられ、止まっていた実時間は INJ/60 s 前後（スロー倍率で伸びない）
    const INJ = 6;
    const base = await jeTry('swDefense=1&fixedClock=1', { shotAt: 0, inject: 0 }, (r) => r.justs === 1);
    const ovl = await jeTry('swDefense=1&fixedClock=1', { shotAt: 0, inject: INJ }, (r) => r.justs === 1);
    const slowedMs = (INJ / 60 / 0.35) * 1000;
    const wantSlow = Math.ceil((0.35 * 0.35) / (1 / 60) - 1e-6); // JUST_EVADE.slowTime * slowScale を step に切り上げ = 8
    if (!base || base.timeout || !ovl || ovl.timeout || base.slowSteps !== wantSlow || ovl.slowSteps !== wantSlow || ovl.stopped !== INJ || ovl.slowHitStop !== INJ || !(ovl.hsMs < slowedMs * 0.8)) errors.push(`PBI-50 スローとヒットストップの重なりが規則どおりでない ${JSON.stringify({ base, ovl, wantSlow, slowedMs })}`);
    console.log(`smoke: PBI-50 slow+hitstop overlap inject=${INJ} steps | want slowSteps=${wantSlow} | base slowSteps=${base?.slowSteps} slowMs=${base?.slowMs?.toFixed(0)} | overlap slowSteps=${ovl?.slowSteps} stoppedInSlow=${ovl?.slowHitStop} stopped=${ovl?.stopped} hitStopMs=${ovl?.hsMs?.toFixed(0)} (slowed would be ${slowedMs.toFixed(0)}) slowMs=${ovl?.slowMs?.toFixed(0)}`);
    await jp.close();
  });
  // PBI-44: 受けて弾く（層 swDefense）。予兆中の敵へ向きを off 度ずらしてガード → ON（有効角内）は被弾せず敵が大きく押される、OFF（ガードなし・Shift+攻撃は通常の攻撃）は被弾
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
        await gp.goto(`${pathToFileURL(html).href}?enemyAI=1&${q}`);
        r = await run(off);
        if (!r.timeout && (r.guarded || q === 'swDefense=0')) return r; // OFF はガードが出ない
      }
      return r;
    };
    // 見た目の扇（55 度）の外・有効角（90 度）の内 = 70 度ずらしても弾ける
    const on = await tryRun('swDefense=1', 70);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-bounce.png') });
    if (!on || on.timeout || !on.guarded || on.hits !== 0 || on.bounces !== 1 || !(on.ang > on.vis && on.ang <= on.eff) || !(on.knock >= 1.5) || !(on.blocked > 0)) errors.push(`PBI-44 ガードで受けても弾かない/被弾した ${JSON.stringify(on)}`);
    const side = await tryRun('swDefense=1', 130);
    if (!side || side.timeout || !(side.hits >= 1) || side.bounces !== 0) errors.push(`PBI-44 有効角の外（130 度）でも弾いた ${JSON.stringify(side)}`);
    const off = await tryRun('swDefense=0', 0);
    if (!off || off.timeout || off.guarded || !(off.hits >= 1) || off.bounces !== 0) errors.push(`PBI-44 swDefense OFF でガードした/被弾しない/弾いた ${JSON.stringify(off)}`);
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
        await gp.goto(`${pathToFileURL(html).href}?enemyAI=1&${q}`);
        r = await gShot(off);
        if (!r.timeout && ok(r)) return r;
      }
      return r;
    };
    const gOn = await gTry('swDefense=1', 0, (r) => r.bounces === 1);
    await shotLabel(gp, `swDefense ON  受け+${gOn?.tick - gOn?.at} tick\n弾き ${gOn?.bounces}  被弾 ${gOn?.hits}  敵 KB ${gOn?.knock?.toFixed(2)}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-bounce-on.png') });
    const gOff = await gTry('swDefense=0', 0, (r) => r.hits >= 1);
    await shotLabel(gp, `swDefense OFF  受け+${gOff?.tick - gOff?.at} tick\n弾き ${gOff?.bounces}  被弾 ${gOff?.hits}  敵 KB ${gOff?.knock?.toFixed(2)}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-bounce-off.png') });
    if (!gOn || gOn.timeout || gOn.tick - gOn.at !== GSHOT || gOn.bounces !== 1 || gOn.hits !== 0 || !(gOn.knock >= 1.5) || !gOff || gOff.timeout || gOff.tick - gOff.at !== GSHOT || gOff.bounces !== 0 || !(gOff.knock < 0.5)) errors.push(`PBI-50 弾きの同 tick ON/OFF スクショで差が出ない ${JSON.stringify({ gOn, gOff })}`);
    console.log(`smoke: PBI-50 guardBounce shot @recv+${GSHOT} ON bounces=${gOn?.bounces} hits=${gOn?.hits} enemyKB=${gOn?.knock?.toFixed(2)}m | OFF bounces=${gOff?.bounces} hits=${gOff?.hits} enemyKB=${gOff?.knock?.toFixed(2)}m -> screenshots/smoke-guard-bounce-on.png smoke-guard-bounce-off.png`);
    await gp.close();
  });
  // PBI-43: パリィ（層 swDefense）。予兆中の敵へ向いて防御入力（押し続け）。押した時刻で分ける:
  // 窓内（当たる 0.03〜0.12s 前）= パリィ（被弾なし・弾きなし）、窓外（0.3〜0.45s 前 = ガードが成立）= 弾き。swDefense OFF の窓内 = 被弾。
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
        await pp.goto(`${pathToFileURL(html).href}?enemyAI=1&fixedClock=1&${q}`);
        r = await run(arg);
        if (!r.timeout && ok(r)) return r;
      }
      return r;
    };
    const IN = { lo: 0.03, hi: 0.12 };
    const OUT = { lo: 0.3, hi: 0.45 };
    const shot = await tryRun('swDefense=1', { ...IN, mode: 'shot' }, (r) => r.parries === 1);
    await shotLabel(pp, `swDefense ON  窓 ${shot?.win} tick  押して ${shot?.lead} tick で当たる\nパリィ ${shot?.parries}  弾き ${shot?.bounces}  被弾 ${shot?.hits}`);
    await pp.screenshot({ path: resolve(root, 'screenshots/smoke-parry.png') });
    if (!shot || shot.timeout || shot.parries !== 1 || shot.bounces !== 0 || shot.hits !== 0 || !(shot.lead >= 0 && shot.lead <= shot.win)) errors.push(`PBI-43 窓内でパリィにならない ${JSON.stringify(shot)}`);
    const ctr = await tryRun('swDefense=1', { ...IN, mode: 'counter' }, (r) => r.counterHits > 0);
    const mul = await pp.evaluate(() => window.__T.PARRY.damageMul);
    if (!ctr || ctr.timeout || ctr.parries !== 1 || ctr.hits !== 0 || !(ctr.counterSwings >= 1) || !(ctr.counterHits >= 1) || ctr.dmg !== Math.max(1, Math.round(ctr.base * mul)) || !(ctr.dmg > ctr.base) || !(ctr.slow > 0)) errors.push(`PBI-43 パリィ後の反撃が当たらない/倍率が違う ${JSON.stringify(ctr)}`);
    const out = await tryRun('swDefense=1', { ...OUT, mode: 'plain' }, (r) => r.bounces === 1);
    if (!out || out.timeout || out.parries !== 0 || out.bounces !== 1 || out.hits !== 0) errors.push(`PBI-43 窓外（ガード成立後）で弾きにならない ${JSON.stringify(out)}`);
    const off = await tryRun('swDefense=0', { ...IN, mode: 'plain' }, (r) => r.hits >= 1);
    if (!off || off.timeout || off.parries !== 0 || off.bounces !== 0 || !(off.hits >= 1)) errors.push(`PBI-43 swDefense OFF の窓内で被弾しない/パリィ・弾きが出た ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-43 parry window=${shot?.win} ticks | in-window lead=${shot?.lead} -> parry=${shot?.parries} bounce=${shot?.bounces} hits=${shot?.hits} | out-window -> parry=${out?.parries} bounce=${out?.bounces} hits=${out?.hits} | counter swings=${ctr?.counterSwings} hits=${ctr?.counterHits} dmg=${ctr?.dmg} (base ${ctr?.base} x${mul}) slowSteps=${ctr?.slow} | OFF in-window hits=${off?.hits} bounce=${off?.bounces} -> screenshots/smoke-parry.png`);
    await pp.close();
  });
  // PBI-45: 溜めて返す（層 swDefense）。ハンマーの押し続け溜め中（敵の予兆中に攻撃を押し続ける）に敵の攻撃を受ける:
  // ON = 吸収（被弾 0）して溜め段階が進み、離すと返し技（範囲 rangeMul 倍・ダメージ damageMul 倍・受けた敵へ必中）。OFF = 当たっても発光だけで溜めは続く（吸収なし）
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
        await cp.goto(`${pathToFileURL(html).href}?weapon=hammer&enemyAI=1&swWeapon=1&fixedClock=1&${q}`);
        r = await run(mode);
        if (!r.timeout && ok(r)) return r;
      }
      return r;
    };
    const shot = await tryRun('swDefense=1', 'shot', (r) => r.absorbs === 1);
    await shotLabel(cp, `swDefense ON  溜め中に受けた\n吸収 ${shot?.absorbs}  被弾 ${shot?.hits}  溜め段階 ${shot?.before} → ${shot?.after}`);
    await cp.screenshot({ path: resolve(root, 'screenshots/smoke-charge-counter.png') });
    if (!shot || shot.timeout || shot.absorbs !== 1 || shot.hits !== 0 || !(shot.after > shot.before) || !shot.charging) errors.push(`PBI-45 溜め中の被弾が吸収されない/段階が進まない ${JSON.stringify(shot)}`);
    const ctr = await tryRun('swDefense=1', 'counter', (r) => r.counterHits > 0);
    if (!ctr || ctr.timeout || ctr.absorbs !== 1 || ctr.hits !== 0 || !(ctr.counterSwings >= 1) || !(ctr.counterHits >= 1) || !(ctr.dmg > ctr.base) || !(ctr.reach > ctr.baseReach)) errors.push(`PBI-45 離しても返し技が当たらない/威力が増えない ${JSON.stringify(ctr)}`);
    const off = await tryRun('swDefense=0', 'plain', (r) => r.hits >= 1);
    if (!off || off.timeout || off.absorbs !== 0 || !(off.hits >= 1) || !off.charging) errors.push(`PBI-45 swDefense OFF で吸収した/発光だけで溜めが続くはずが切れた ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-45 chargeCounter ON absorb=${shot?.absorbs} hits=${shot?.hits} stage ${shot?.before}->${shot?.after} (ratio ${shot?.ratio}) | counter swings=${ctr?.counterSwings} hits=${ctr?.counterHits} reach=${ctr?.reach?.toFixed(2)}m (base ${ctr?.baseReach?.toFixed(2)}m) dmg=${ctr?.dmg} (base ${ctr?.base}) | OFF absorb=${off?.absorbs} hits=${off?.hits} charging=${off?.charging} -> screenshots/smoke-charge-counter.png`);
    // PBI-52 (4): 吸収の段階差・返し技の範囲倍率（既定）
    const dStage = (r) => (r ? r.after - r.before : -1);
    const rMul = (r) => (r && r.baseReach ? +(r.reach / r.baseReach).toFixed(2) : -1);
    if (dStage(ctr) !== 2 || rMul(ctr) !== 1.5) errors.push(`PBI-52 段階の進み・返し技の範囲倍率が既定と違う ${JSON.stringify({ def: { d: dStage(ctr), m: rMul(ctr) } })}`);
    console.log(`smoke: PBI-52 chargeCounter default boost=2 -> stage +${dStage(ctr)} rangeMul x${rMul(ctr)}`);
    // PBI-81: 連撃する双剣の敵と 1 対 1（1.4m）。1 発目を吸収してすぐ離す → 振りの間の連撃は受けるだけ（火花だけ。被弾・吸収の数・溜めは増えない）で返し技が当たる。着弾後の硬直は無防備
    await cp.gotoNow(`${pathToFileURL(html).href}?weapon=hammer&fixedClock=1&smokeHold=1`);
    const link = await cp.evaluate(() => new Promise((res) => {
      const g = window.__gfl; const p = window.__player.position; const cc = window.__chargeCounter; const cb = window.__combat; const E = window.__enemies; const fx = window.__guardFx.events;
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
      const away = () => E.forEach((x, i) => { if (i) x.root.position.set(p.x + 60 + i * 5, x.root.position.y, p.z + 60); });
      E[0].root.position.set(p.x, E[0].root.position.y, p.z - 1.4);
      let st = 0; let n = 0; let fx0 = 0; let abs = 0; let hit = 0; let exposed = null;
      const out = () => { key('keyup'); res({ st, absorbs: cc.absorbs, swings: cc.counterSwings, hits: cc.counterHits, hurt: g.playerHits, sparks: fx.chargeCounter - fx0, at: hit - abs, exposed }); };
      const f = () => {
        away();
        if (st === 0 && window.__ai.threats().some((t) => t.phase === 'telegraph' && t.startsIn <= 0.15)) { key('keydown'); st = 1; }
        else if (st === 1 && cc.absorbs > 0) { key('keyup'); abs = g.tick; st = 2; }
        else if (st === 2 && !fx0 && g.tick > abs) fx0 = fx.chargeCounter;
        if (st === 2 && cc.counterHits > 0) { hit = g.tick; exposed = cb.isSwinging && !cb.isStriking && !cc.tryAbsorb(E[1]); return out(); }
        if (n++ > 600) return out();
        window.__smokeRaf(f);
      };
      f();
    }));
    if (link.absorbs !== 1 || link.swings !== 1 || link.hits !== 1 || link.hurt !== 0 || !(link.sparks >= 1) || link.exposed !== true) errors.push(`PBI-81 連撃の途中で返し技が止まる/硬直が無防備でない ${JSON.stringify(link)}`);
    console.log(`smoke: PBI-81 counter through chain absorb=${link.absorbs} hits=${link.hits} hurt=${link.hurt} braced sparks=${link.sparks} hit @+${link.at} exposed after=${link.exposed}`);
    await cp.close();
  });
  // PBI-40b: 層 swWeapon（fixedClock の tick 固定）。攻撃を連打して猶予内のヒットを重ねる → 振り始めの段階が 0 → 1（boostHits）→ 2（締め技, finisherHits）と上がり、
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
    // PBI-40c: ノックバック実距離（層 swHit ON）。連打の本走では敵が押し出され続けて届かなくなるので、段階ごとに読み込み直し、
    // count を段階のしきい値に置いて 1 回振る。最初のヒットの相手が、そのヒットから KB_TICKS tick 後（段階どうし同じ tick）に押された距離 = HitReaction.traveledOf
    const kbProbe = async (on, count) => {
      await sp.goto(`${pathToFileURL(html).href}?swWeapon=${on ? 1 : 0}&${HIT_BOTH}&fixedClock=1`);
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
    // PBI-57 (1): 締め技の回転角・長さ。層 swWeapon の ON/OFF で、count を締め技のしきい値に置いて 1 回振る。
    // 振り始めから FA_TICKS tick 後の掃いた角度（swordPivot のワールド向きを tick ごとに積算）と、振りの長さ（tick）を比べる
    const FA_TICKS = 12;
    const finProbe = (q) => sp.goto(`${pathToFileURL(html).href}?swHit=0&fixedClock=1&${q}`).then(() => sp.evaluate(({ FA_TICKS }) => new Promise((res) => {
      const g = window.__gfl; const hs = window.__hitStreak; const cb = window.__combat; const pv = window.__player.swordPivot;
      if (window.__ai?.enabled) window.__ai.toggle();
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
      const yaw = () => { pv.updateWorldMatrix(true, false); const e = pv.matrixWorld.elements; return Math.atan2(e[2], e[0]); };
      hs.count = window.__T.HIT_STREAK.finisherHits;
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
    const faDef = await finProbe('swWeapon=1'); const faOff = await finProbe('swWeapon=0');
    const faStr = (r) => `stage ${r.stage} arc ${r.arc}deg swept@+${FA_TICKS}t ${r.at}deg total ${r.total}deg ${r.ticks}t`;
    console.log(`smoke: PBI-57 finisher default ${faStr(faDef)} | swWeapon OFF ${faStr(faOff)}`);
    if (faDef.timeout || faOff.timeout || faDef.stage !== 2 || faDef.arc !== 540 || !(faDef.total > faOff.total) || !(faDef.ticks > faOff.ticks)) errors.push(`PBI-57 締め技の回転角・長さが普段の振りより大きくない on=${JSON.stringify(faDef)} off=${JSON.stringify(faOff)}`);
    if (faOff.stage !== 0 || faOff.arc !== 360) errors.push(`PBI-57 swWeapon OFF で締め技の回転角になる ${JSON.stringify(faOff)}`);
    await sp.goto(`${pathToFileURL(html).href}?swWeapon=1&${HIT_FB}&fixedClock=1`); await noDefeat(sp);
    const lay = await sp.evaluate(() => ({ on: window.__layers.isOn('swWeapon') }));
    const on = await press('on', 0);
    const firstOn = (st) => on.swings.find((s) => s.stage === st);
    const fin = on.swings.at(-1);
    await shotLabel(sp, `swWeapon ON 締め技の振り（段階 2・tick ${on.tick}）\n回転 ${fin?.arc}°（通常 ${firstOn(0)?.arc}°）  軌跡 x${fin?.trail} 色付き  ノックバック x${fin?.kb}  ダメージ x${fin?.dmg}\nノックバック実距離（ヒット+${KB_TICKS}t） 段0 ${kb[0].dist}m / 段1 ${kb[1].dist}m / 段2 ${kb[2].dist}m`);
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
    if (!lay.on) errors.push(`PBI-40b swWeapon が URL で ON にならない ${JSON.stringify(lay)}`);
    if (on.timeout || !s0 || !s1 || !s2 || on.finishers !== 1) errors.push(`PBI-40b swWeapon ON で段階 0→1→2 に上がらない ${JSON.stringify(stages)} ${JSON.stringify(on.timeout)}`);
    else {
      if (s1.count < HS.boost || s1.count >= HS.fin || s2.count < HS.fin) errors.push(`PBI-40b 段階としきい値が合わない s1.count=${s1.count} s2.count=${s2.count}`);
      if (s0.trail !== HS.trail[0] || s1.trail !== HS.trail[1] || s2.trail !== HS.trail[2] || s1.kb !== HS.kb[1] || s2.kb !== HS.kb[2] || s2.dmg !== HS.dmg[2]) errors.push(`PBI-40b 倍率が HIT_STREAK と違う ${JSON.stringify({ s0, s1, s2 })}`);
      if (!(s1.band > s0.band && s2.band > s1.band)) errors.push(`PBI-40b 段階で軌跡の帯が太くならない ${s0.band} ${s1.band} ${s2.band}`);
      for (let i = 1; i < stages.length; i++) if (stages[i] < stages[i - 1] && stages[i - 1] !== 2) errors.push(`PBI-40b 連打中に段階が下がった ${JSON.stringify(stages)}`);
    }
    if (brk.timeout || brk.breaks !== 1 || brk.stage !== 0 || brk.count !== 0) errors.push(`PBI-40b 連打をやめても途切れて段階 0 に戻らない ${JSON.stringify(brk)}`);
    // PBI-40c: 段階ごとのノックバック実距離（同じ KB_TICKS で比べる）が段階とともに伸び、締め技は剣の大振り回転（HIT_STREAK.finisherMotion.sword）
    const [k0, k1, k2, kOff] = kb.map((r) => r.dist);
    if (kb.some((r) => r.timeout) || kb.map((r) => r.stage).join('') !== '0120' || kb[1].hitTick !== kb[0].hitTick) errors.push(`PBI-40c ノックバック計測の段階か最初のヒットの tick が揃わない ${JSON.stringify(kb)}`);
    if (kb[3].kbMul !== 1 || Math.abs(kOff - k0) > 0.01) errors.push(`PBI-40c swWeapon OFF のノックバック実距離が段階 0 と違う OFF ${kOff} 段0 ${k0}`);
    const FM = { arc: 540, normal: TUNING.HOLD_MOVES_WEAPONS.sword.tap.arcDeg, off: 360 }; // 普段の振り: ON = 短押しの横薙ぎ、OFF = 1 回転
    if (!(k0 > 0 && k1 > k0 * 1.2 && k2 > k1 * 1.2)) errors.push(`PBI-40c 段階でノックバックの実距離が伸びない 段0 ${k0} 段1 ${k1} 段2 ${k2}`);
    if (fin?.arc !== FM.arc || !fin?.dur || on.swings.some((s) => s.stage < 2 && (s.arc !== FM.normal || s.dur))) errors.push(`PBI-40c 締め技だけが大振り回転になっていない ${JSON.stringify(on.swings.map((s) => [s.stage, s.arc, s.dur]))}`);
    // OFF の同 tick 撮影: 同じ連打で ON の撮影と同じ tick に止める（OFF は通常の振り・倍率 1）
    await sp.goto(`${pathToFileURL(html).href}?swWeapon=0&${HIT_FB}&fixedClock=1`);
    const offShot = await press('offShot', 0, on.tick);
    const oc = offShot.swings.at(-1);
    await shotLabel(sp, `swWeapon OFF 同 tick（tick ${offShot.tick}）通常の振り\n回転 ${oc?.arc}°  軌跡 x${oc?.trail}  ノックバック x${oc?.kb}  ダメージ x${oc?.dmg}\nノックバック実距離（ヒット+${KB_TICKS}t） ${kOff}m`);
    await sp.screenshot({ path: resolve(root, 'screenshots/smoke-hit-streak-off.png') });
    if (offShot.tick !== on.tick || offShot.swings.some((s) => s.arc !== FM.off || s.dur)) errors.push(`PBI-40c OFF の同 tick 撮影がずれたか振りが通常でない ${offShot.tick}/${on.tick} ${JSON.stringify(offShot.swings.map((s) => s.arc))}`);
    // OFF: 同じ連打で段階 0・倍率 1・帯の幅は ON の段階 0 と同じ・ダメージは素のまま
    await sp.goto(`${pathToFileURL(html).href}?swWeapon=0&${HIT_FB}&fixedClock=1`);
    const off = await press('off', on.swings.length);
    const offBad = off.swings.filter((s) => s.arc !== FM.off || s.dur || s.stage !== 0 || s.trail !== 1 || s.kb !== 1 || s.dmg !== 1 || s.range !== 1 || (s.band > 0 && s.band !== s0?.band) || (s.hits > 0 && s.dmgSeen !== s.base));
    if (off.timeout || off.finishers !== 0 || offBad.length) errors.push(`PBI-40b swWeapon OFF で以前と違う ${JSON.stringify({ timeout: off.timeout, finishers: off.finishers, bad: offBad.slice(0, 2) })}`);
    const fmt = (s) => (s ? `count=${s.count} trail x${s.trail} band=${s.band}m kb x${s.kb} dmg x${s.dmg} (${s.dmgSeen}/${s.base}) range x${s.range}` : 'none');
    console.log(`smoke: PBI-40b swWeapon ON stages ${stages.join('')} | stage0 ${fmt(s0)} | stage1 ${fmt(s1)} | stage2(finisher) ${fmt(s2)} | break after ${brk.ticksAfterLastHit} ticks -> stage ${brk.stage} | OFF ${off.swings.length} swings stage max ${Math.max(...off.swings.map((s) => s.stage))} band ${off.swings.map((s) => s.band).filter((b) => b > 0)[0]}m -> screenshots/smoke-hit-streak.png`);
    console.log(`smoke: PBI-40c hitStreak knockback distance (+${KB_TICKS} ticks after hit) stage0 ${k0}m stage1 ${k1}m (x${(k1 / k0).toFixed(2)}) stage2 ${k2}m (x${(k2 / k0).toFixed(2)}) | finisher arc ${fin?.arc}deg (normal ${firstOn(0)?.arc}deg) override=${fin?.dur} | OFF same tick ${offShot.tick}: arc ${oc?.arc}deg kb ${kOff}m (hit tick ${kb.map((r) => r.hitTick).join('/')} +${KB_TICKS}) -> screenshots/smoke-hit-streak.png, smoke-hit-streak-off.png`);
    await sp.close();
  });
  // PBI-46: 層 swWeapon（tick 送り。smokeHold で押下の tick を固定）。槍で地面（右半分の攻撃域より上）を長押し → その点へ突進し、進路の敵 2 体を左右へ弾く。
  // 進路の外の敵 1 体は弾かない。OFF は同じ押下が従来どおり攻撃になり突進しない（同 tick スクショ）。PC の右クリック長押し + scDist/scKnock の URL、キー K の長押し（向き x 最大距離）、地面の短いタップ = 通常攻撃
  T(async () => {
    const sp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    sp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(spearCharge): ${m.text()}`); });
    sp.on('pageerror', (e) => errors.push(`pageerror(spearCharge): ${e.message}`));
    const START = 10; const KB_TICKS = 12; const MAX_TICKS = 400;
    // kind: touch / mouse（右ボタン）/ key（K）。holdTicks = 押してから離すまで（-1 = 突撃が出たら離す）。stopTick = その tick で止める（-1 = 突撃の終わり + KB_TICKS）
    const run = (q, kind, holdTicks, stopTick = -1) => sp.goto(`${pathToFileURL(html).href}?weapon=spear&${HIT_BOTH}&fixedClock=1&smokeHold=1&${q}`).then(() => sp.evaluate(({ kind, holdTicks, stopTick, START, KB_TICKS, MAX_TICKS }) => new Promise((res) => {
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
          hits: g.hits - h0, hs: window.__hitStreak.count - hs0, hsOn: window.__layers.isOn('swWeapon'), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', dmg: g.lastHitDamage, ...extra };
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
    const on = await run('swWeapon=1', 'touch', -1);
    const lay = await sp.evaluate(() => ({ on: window.__layers.isOn('swWeapon') }));
    await shotLabel(sp, `spearCharge ON 地面長押し → 突撃（tick ${on.tick}）\n到達 ${on.traveled}m / 予定 ${on.planned}m  弾いた敵 ${on.knocked} 体（左右 ${on.sides.map((s) => (s[1] > 0 ? '左' : '右')).join('・')}）\n横ずれ 左の敵 ${on.lat[0]}m  右の敵 ${on.lat[1]}m  進路外 ${on.lat[2]}m`);
    await sp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge.png') });
    const off = await run('swWeapon=0', 'touch', on.firedTick - START, on.tick);
    await shotLabel(sp, `spearCharge OFF 同じ押下・同 tick（tick ${off.tick}）\n突撃 ${off.charges}  移動 ${off.moved}m  振り ${off.swings}（従来の攻撃）\n横ずれ ${off.lat.join(' / ')}m`);
    await sp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-off.png') });
    const ms = await run('swWeapon=1', 'mouse', -1);
    const ky = await run('swWeapon=1', 'key', -1);
    const tap = await run('swWeapon=1', 'touch', 3, START + 40);
    const SC = { maxDist: 6, side: [1, -1] };
    const want = +Math.min(Math.hypot(5, 1), SC.maxDist).toFixed(3);
    if (!lay.on) errors.push(`PBI-46 spearCharge が URL で ON にならない ${JSON.stringify(lay)}`);
    if (on.timeout || on.charges !== 1 || !on.aimed || Math.abs(on.traveled - want) > 0.01 || Math.abs(on.moved - want) > 0.05) errors.push(`PBI-46 長押しした点まで突進しない（予定 ${want}m） ${JSON.stringify(on)}`);
    if (on.knocked !== 2 || JSON.stringify(on.sides.sort()) !== JSON.stringify([[0, SC.side[0]], [1, SC.side[1]]]) || !(on.lat[0] > 0.5 && on.lat[1] < -0.5) || Math.abs(on.lat[2]) > 0.001) errors.push(`PBI-46 進路の敵が左右へ弾かれない/進路外を弾いた ${JSON.stringify(on)}`);
    if (off.charges !== 0 || !(off.moved < want / 2) || off.swings < 1 || off.tick !== on.tick) errors.push(`PBI-46 spearCharge OFF で従来（押下 = 攻撃・突進なし）と違う ${JSON.stringify(off)}`);
    if (ms.timeout || ms.charges !== 1 || !ms.aimed || Math.abs(ms.traveled - want) > 0.01 || ms.knocked !== 2) errors.push(`PBI-46 右クリック長押しで押した点まで突進しない ${JSON.stringify(ms)}`);
    if (ky.timeout || ky.charges !== 1 || ky.aimed || Math.abs(ky.traveled - SC.maxDist) > 0.01) errors.push(`PBI-46 K 長押しで向き x 最大距離に突進しない ${JSON.stringify(ky)}`);
    if (tap.charges !== 0 || tap.swings < 1) errors.push(`PBI-46 地面の短いタップが通常の攻撃にならない ${JSON.stringify(tap)}`);
    // PBI-58: 弾いた敵 1 体につき 1 ヒット（ヒット数・HUD・hitStreak・ダメージ）
    if (!on.hsOn || on.hits !== on.knocked || on.hs !== on.knocked || on.hud !== `hits: ${on.hits}` || !(on.dmg > 0)) errors.push(`PBI-58 槍の突撃の hits が弾いた敵数と違う ${JSON.stringify(on)}`);
    console.log(`smoke: PBI-58 spearCharge hits ${on.hits} (knocked ${on.knocked}) hitStreak +${on.hs} (layer ${on.hsOn}) HUD "${on.hud}" dmg ${on.dmg} | OFF hits ${off.hits}`);
    console.log(`smoke: PBI-46 spearCharge ON touch hold ${on.firedTick - START}t -> reach ${on.traveled}m (planned ${on.planned}m, moved ${on.moved}m) knocked ${on.knocked} sides ${JSON.stringify(on.sides)} lateral ${on.lat.join('/')}m | OFF same tick ${off.tick}: charges ${off.charges} moved ${off.moved}m swings ${off.swings} | mouse-right reach ${ms.traveled}m knocked ${ms.knocked} lat ${ms.lat[0]}m | key K reach ${ky.traveled}m aimed=${ky.aimed} | ground tap swings ${tap.swings} charges ${tap.charges} -> screenshots/smoke-spear-charge.png, smoke-spear-charge-off.png`);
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
    const run = (q, gs = false) => fp.goto(`${pathToFileURL(html).href}?${HIT_BOTH}&fixedClock=1&smokeHold=1&${q}`).then(() => fp.evaluate(({ gs, START, FX_TICKS, MAX_TICKS }) => new Promise((res) => {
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
    const on = await run('weapon=spear&swWeapon=1');
    if (!on.timeout) { await label('PBI-46b 槍突撃の見せ方 ON', on); await fp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-fx-on-390.png') }); }
    const shotOn = on.timeout ? null : await fp.screenshot();
    const off = await run('weapon=spear&swWeapon=1&chargeStance=0&chargeDust=0');
    if (!off.timeout) { await label('PBI-46b 部品 OFF（chargeStance=0 chargeDust=0）同 tick', off); await fp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-fx-off-390.png') }); }
    const shotOff = off.timeout ? null : await fp.screenshot();
    // PBI-47b: 部品 streakFade OFF = S027 の一様な帯（後ろ = 前）
    const nf = await run('weapon=spear&swWeapon=1&streakFade=0');
    if (!nf.timeout) { await label('PBI-47b 部品 streakFade OFF（S027 の一様な帯）同 tick', nf); await fp.screenshot({ path: resolve(root, 'screenshots/smoke-spear-charge-fade-off-390.png') }); }
    console.log(`smoke: PBI-47b spear streak fade ON rear ${on.rearA} -> front ${on.frontA} | streakFade=0 rear ${nf.rearA} front ${nf.frontA}`);
    if (on.timeout || !(on.rearA < on.frontA * 0.2) || Math.abs(on.frontA - on.streakA) > 0.001) errors.push(`PBI-47b 槍の軌跡が後ろほど薄くない ${JSON.stringify(on)}`);
    if (nf.timeout || nf.rearA !== nf.frontA || nf.streakA !== on.streakA || nf.tick !== on.tick || !nf.any) errors.push(`PBI-47b streakFade OFF で S027 の一様な帯にならない ${JSON.stringify(nf)}`);
    const gsr = await run('weapon=greatsword&swWeapon=1', true);
    console.log(`smoke: PBI-46b 390px ON ${str(on)} / 部品 OFF ${str(off)} / 大剣突撃 fx=${gsr.any} -> screenshots/smoke-spear-charge-fx-{on,off}-390.png`);
    if (on.timeout || !on.charging || on.pitch !== 10 || !(on.tipY < 0.6 && on.tipY > 0) || !(on.tipFwd > 2) || !(on.dust >= 2) || !(on.dustA > 0) || !(Math.abs(on.streak - on.traveled) < 0.05) || !(on.streakA > 0)) errors.push(`PBI-46b 突撃中に構え・土煙・軌跡が見えない ${JSON.stringify(on)}`);
    if (off.timeout || off.any || off.pitch !== 0 || off.dust !== 0 || off.streak !== 0 || off.tick !== on.tick || off.traveled !== on.traveled || String(off.pos) !== String(on.pos)) errors.push(`PBI-46b 部品 OFF で見せ方が残る/突撃が ON と違う on=${JSON.stringify(on)} off=${JSON.stringify(off)}`);
    if (shotOn && shotOff && Buffer.compare(shotOn, shotOff) === 0) errors.push('PBI-46b ON と部品 OFF のスクショが同じ');
    if (gsr.timeout || gsr.any) errors.push(`PBI-46b 大剣の突撃に槍の見せ方が出る ${JSON.stringify(gsr)}`);
    await fp.close();
  });
  // PBI-47: 層 swWeapon（tick 送り）。大剣で地面を長押し → その点へ突進し、進路の敵 2 体（横 0.4m と、槍の吸着幅 0.9m を超える 1.2m。押す点の近くは敵の拾い上げに取られるので 3m まで）を串刺しにして
  // 到達点まで運び、切り上げで打ち上げる。進路外（2.5m）の敵は動かない。OFF は同じ押下が従来どおり攻撃（同 tick）。空中で層 OFF → 重力で落ちて 2 tick 以上かけて着地（PBI-58）
  T(async () => {
    const gp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(greatswordCharge): ${m.text()}`); });
    gp.on('pageerror', (e) => errors.push(`pageerror(greatswordCharge): ${e.message}`));
    const START = 10; const AIR_TICKS = 20; const MAX_TICKS = 500;
    const run = (q, holdTicks, stopTick = -1) => gp.goto(`${pathToFileURL(html).href}?weapon=greatsword&${HIT_BOTH}&fixedClock=1&smokeHold=1&${q}`).then(() => gp.evaluate(({ holdTicks, stopTick, START, AIR_TICKS, MAX_TICKS }) => new Promise((res) => {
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
        hits: g.hits - h0, hs: window.__hitStreak.count - hs0, hsOn: window.__layers.isOn('swWeapon'), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', dmg: g.lastHitDamage, traveled: +gc.traveled.toFixed(3), carried: gc.carriedCount, launches: gc.launches,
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
    const on = await run('swWeapon=1', -1);
    const lay = await gp.evaluate(() => ({ on: window.__layers.isOn('swWeapon') }));
    await shotLabel(gp, `greatswordCharge ON 地面長押し → 突撃・串刺し・切り上げ（tick ${on.tick}）\n突進 ${on.traveled}m  運んだ敵 ${on.carried} 体  運んだ距離 ${on.dist.map((d) => d[1]).join(' / ')}m\n切り上げ最高点 ${on.maxY}m  今の高さ ${on.y.join(' / ')}m  進路外の移動 ${on.moved[2]}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-greatsword-charge.png') });
    // PBI-58: 空中で層 OFF → 1 tick ごとに読み、2 体とも着地（y = 0）するまでの tick 数を数える（S027 は 1 tick で y = 0）
    // PBI-59: OFF の直前に上向きの速さを持つ敵の数（rise0）、OFF + 1 tick 後の数（rise1 = 0）、OFF 後に y が OFF 時より上がった最大量（up <= 0）も読む
    const offMid = () => gp.evaluate(() => new Promise((res) => {
      const g = window.__gfl; const gc = window.__greatswordCharge; const E = window.__enemies; const t0 = g.tick; let last = t0; let y1 = null; let rise1 = -1; let up = -Infinity; const MAX = 200;
      const ys = () => E.slice(0, 2).map((e) => +e.root.position.y.toFixed(3));
      const yBefore = ys(); const rise0 = gc.rising; const carried0 = gc.carriedCount;
      window.__layers.set('swWeapon', false); g.freezeFx = false; g.simPaused = false;
      const f = () => {
        if (g.tick !== last) {
          last = g.tick;
          const y = ys();
          if (y1 === null) { y1 = y; rise1 = gc.rising; }
          up = Math.max(up, ...y.map((v, i) => +(v - yBefore[i]).toFixed(3)));
          if (y.every((v) => v === 0) || g.tick - t0 > MAX) { g.simPaused = true; g.freezeFx = true; return res({ yBefore, y1, y, fallTicks: g.tick - t0, rise0, rise1, up, carried0, on: window.__layers.isOn('swWeapon') }); }
        }
        window.__smokeRaf(f);
      };
      f();
    }));
    const offAir = await offMid();
    // PBI-59: 打ち上げ直後（上昇中）に OFF → 次 tick で上向きの速さ 0、その高さから落ちて着地。運び中（到達の 1 tick 前）に OFF → 宙に浮かず y = 0 のまま
    const riseRun = await run('swWeapon=1', -1, on.endTick + 12);
    const offRise = await offMid();
    const carryRun = await run('swWeapon=1', -1, on.endTick - 1);
    const offCarry = await offMid();
    const off = await run('swWeapon=0', on.firedTick - START, on.tick);
    await shotLabel(gp, `greatswordCharge OFF 同じ押下・同 tick（tick ${off.tick}）\n突撃 ${off.charges}  移動 ${off.pMoved}m  振り ${off.swings}（従来の攻撃）  敵の高さ ${off.y.join(' / ')}m`);
    await gp.screenshot({ path: resolve(root, 'screenshots/smoke-greatsword-charge-off.png') });
    const want = +Math.min(Math.hypot(5, 1), 6).toFixed(3);
    if (!lay.on) errors.push(`PBI-47 greatswordCharge が URL で ON にならない ${JSON.stringify(lay)}`);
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
    const run = (q, deep = false) => gp.goto(`${pathToFileURL(html).href}?weapon=greatsword&swWeapon=1&${HIT_BOTH}&fixedClock=1&smokeHold=1&${q}`).then(() => gp.evaluate(({ START, SHOT_TICKS, MAX_TICKS, deep }) => new Promise((res) => {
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
    // PBI-59: 奥向きの突撃（同 tick・390px）。既定は幅が横向きの半分以上
    const deep = await shot('', 'PBI-59 奥向きの突撃 縦の軌跡（向き補正 ON）', 'smoke-greatsword-charge-fx-deep-390.png', true);
    const str = (o) => `tick ${o.tick} vy ${o.vy} y ${o.y?.join('/')} peak ${o.peak}m launchStop ${o.stop} (req ${o.lastStop}) hits ${o.hits} "${o.hud}" | arc top ${o.arcTop}m a ${o.arcA} | marks ${o.marks} top ${o.markTop}m shadow r ${o.shadowR}`;
    console.log(`smoke: PBI-47b 390px ON ${str(on)} / 部品 OFF ${str(off)} -> screenshots/smoke-greatsword-charge-fx-{on,off}-390.png`);
    if (on.timeout || on.launches !== 1 || on.carried !== 2 || on.hits !== 4 || on.hud !== 'hits: 4' || !(on.arcA > 0.2) || !(on.arcTop > 2) || on.marks !== 2 || !(on.markTop > 0.5) || !(Math.abs(on.peak - 2.2) < 0.01) || on.stop !== 8) errors.push(`PBI-47b 切り上げの軌跡・影/高さ線・打ち上げ高さ 2.2m・ヒットストップ 8 が出ない ${JSON.stringify(on)}`);
    if (off.timeout || off.any || off.arcA !== 0 || off.marks !== 0 || off.vy !== 7 || off.tick !== on.tick || off.hits !== 4 || off.stop !== 8 || !(off.peak < 1.3)) errors.push(`PBI-47b 部品 OFF で S027 の見た目・高さ（初速 7）にならない ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-59 390px arc apparent width side ${on.arcW}px (h ${on.arcH}) / deep ${deep.arcW}px (h ${deep.arcH}, ratio ${(deep.arcW / on.arcW).toFixed(2)}) | tick side ${on.tick} deep ${deep.tick} hits ${deep.hits} "${deep.hud}" -> screenshots/smoke-greatsword-charge-fx-deep{,-s028}-390.png`);
    if (deep.timeout || deep.launches !== 1 || deep.carried !== 2 || deep.hits !== 4 || deep.hud !== 'hits: 4' || !(deep.arcA > 0.2) || deep.tick !== on.tick || !(deep.arcW >= on.arcW / 2)) errors.push(`PBI-59 奥向きの突撃で縦の軌跡の幅が横向きの半分未満 ${JSON.stringify({ side: on.arcW, deep })}`);
    await gp.close();
  });
  // PBI-52 (4)(5): パリィの窓（正直な窓 + 嘘の手前上乗せ）の既定の tick 数
  // 実被弾のヒットストップ step 数（層 swDefense の既定）。敵の攻撃が当たった時の停止 step 数を見る（固定クロック・tick 固定）
  T(async () => {
    const sp = await browser.newPage({ viewport: { width: 960, height: 540 } });
    sp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(sliders52): ${m.text()}`); });
    sp.on('pageerror', (e) => errors.push(`pageerror(sliders52): ${e.message}`));
    const win = async (q) => {
      await sp.goto(`${pathToFileURL(html).href}?swDefense=1&fixedClock=1${q}`);
      await sp.waitForFunction(() => window.__gfl.tick > 2, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
      return sp.evaluate(() => window.__gfl.parryWindow);
    };
    const wDef = await win('');
    const wantT = (sec) => Math.ceil(sec * 60 - 1e-6);
    if (wDef !== wantT(0.2)) errors.push(`PBI-52 パリィの窓の tick 数が既定と違う ${wDef}`);
    const hs = async (q) => {
      await sp.goto(`${pathToFileURL(html).href}?enemyAI=1&swDefense=1&fixedClock=1${q}`);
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
    if (hDef.timeout || hDef.stopped !== TUNING.GUARD_FX.hurtHitStopSteps) errors.push(`PBI-52 実被弾のヒットストップの step 数が既定と違う ${JSON.stringify(hDef)}`);
    console.log(`smoke: PBI-52 parry window ticks default=${wDef} | hurt hitStop steps default=${hDef.stopped} (hurtTick ${hDef.hurtTick})`);
    await sp.close();
  });
  // PBI-51: 受けの手応え（層 swDefense）。4 種（弾き・ジャスト回避・パリィ・吸収）を実戦で起こし、受けた tick + FXT で止めて
  // 発音要求数・火花数・表示中の火花・閃光を測る（tick 固定）。ON = 各 1 回・火花 = GUARD_FX の数、OFF = 受けそのものが起きず被弾し、0。
  // 弾きは同 tick の ON/OFF スクショ 2 枚。実被弾: ジャスト回避のスロー中に敵の攻撃が実際に当たる → ヒットストップ中はスロー時計停止
  T(async () => {
    const fp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り（旧: 実時間で、予兆を拾う tick が揺れ得た）
    fp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(guardFx): ${m.text()}`); });
    fp.on('pageerror', (e) => errors.push(`pageerror(guardFx): ${e.message}`));
    const FXT = 2;
    const BASE = { guardBounce: 'enemyAI=1', justEvade: 'enemyAI=1', parry: 'enemyAI=1', chargeCounter: 'weapon=hammer&enemyAI=1&swWeapon=1' };
    const fxRun = (kind) => fp.evaluate(({ kind, FXT }) => new Promise((res) => {
      const W = { guardBounce: [0.3, 0.45, true, true], justEvade: [0.22, 0.25, true, false], parry: [0.03, 0.12, true, true], chargeCounter: [0.05, 0.15, false, true] }[kind];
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
    const fxTry = async (kind, q, ok) => {
      let r = null;
      for (let i = 0; i < 4; i++) {
        await fp.goto(`${pathToFileURL(html).href}?${q}&${BASE[kind]}`);
        r = await fxRun(kind);
        if (!r.timeout && ok(r)) return r;
      }
      return r;
    };
    const want = { guardBounce: 12, justEvade: 6, parry: 16, chargeCounter: 10 }; // GUARD_FX.sparks[].count
    const parts = [];
    for (const kind of ['guardBounce', 'justEvade', 'parry', 'chargeCounter']) {
      const on = await fxTry(kind, 'swDefense=1&swHit=1', (r) => r.n === 1 && r.hits === 0);
      if (kind === 'guardBounce') {
        await shotLabel(fp, `swDefense ON  弾き+${on?.tick - on?.at} tick\n音 ${on?.fx?.[kind]?.soundReq}  火花 ${on?.fx?.[kind]?.sparks}（表示中 ${on?.fx?.activeSparks}）`);
        await fp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-fx-on.png') });
      }
      if (kind === 'chargeCounter') await fp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-fx-absorb.png') });
      const off = await fxTry(kind, 'swDefense=0&swHit=1', (r) => r.hits >= 1);
      if (kind === 'guardBounce') {
        await shotLabel(fp, `swDefense OFF  被弾+${off?.tick - off?.at} tick\n音 ${off?.fx?.[kind]?.soundReq}  火花 ${off?.fx?.[kind]?.sparks}（表示中 ${off?.fx?.activeSparks}）`);
        await fp.screenshot({ path: resolve(root, 'screenshots/smoke-guard-fx-off.png') });
      }
      const o = on?.fx?.[kind]; const x = off?.fx?.[kind];
      if (!on || on.timeout || on.n !== 1 || on.hits !== 0 || on.tick - on.at !== FXT || o.events !== 1 || o.soundReq !== 1 || o.sparks !== want[kind] || !(on.fx.activeSparks > 0) || (kind === 'chargeCounter') !== (on.fx.flashes === 1) || (kind === 'chargeCounter' && !on.fx.flashing)) errors.push(`PBI-51 swDefense ON で ${kind} の音/火花が出ない ${JSON.stringify(on)}`);
      if (!off || off.timeout || off.n !== 0 || !(off.hits >= 1) || off.tick - off.at !== FXT || x.events !== 0 || x.soundReq !== 0 || x.sparks !== 0 || off.fx.activeSparks !== 0 || off.fx.flashes !== 0) errors.push(`PBI-51 swDefense OFF で ${kind} の受け・音・火花が出た/被弾しない ${JSON.stringify(off)}`);
      parts.push(`${kind} ON sound=${o?.soundReq} (played ${on?.played}) sparks=${o?.sparks} (want ${want[kind]}) visible=${on?.fx?.activeSparks}${kind === 'chargeCounter' ? ` flash=${on?.fx?.flashes}` : ''} @+${on?.tick - on?.at} | OFF sound=${x?.soundReq} sparks=${x?.sparks} visible=${off?.fx?.activeSparks}`);
    }
    // 層 swHit OFF なら火花だけ（音は鳴らさない）
    const noSfx = await fxTry('guardBounce', 'swDefense=1&swHit=0', (r) => r.n === 1 && r.hits === 0);
    if (!noSfx || noSfx.timeout || noSfx.fx.guardBounce.soundReq !== 0 || noSfx.fx.guardBounce.sparks !== want.guardBounce) errors.push(`PBI-51 swHit OFF で受けの音が鳴った/火花が出ない ${JSON.stringify(noSfx)}`);
    console.log(`smoke: PBI-51 guardFx ${parts.join(' || ')} | swHit OFF sound=${noSfx?.fx?.guardBounce?.soundReq} sparks=${noSfx?.fx?.guardBounce?.sparks} -> screenshots/smoke-guard-fx-on.png smoke-guard-fx-off.png smoke-guard-fx-absorb.png`);
    // (2) 既定ではジャスト回避のスローが無敵より先に終わる: 躱した敵の攻撃はスロー中に当たらず、スローの step 数は規則どおり
    const hsRun = () => fp.evaluate(() => new Promise((res) => {
      let t = null; let ev = -1; let s0 = 0; let hs0 = 0; let st0 = 0; let h0 = 0; let hitTick = -1; let slowSeen = false; let hitSlowing = false;
      const t0 = performance.now(); const pl = window.__player; const je = window.__justEvade;
      const f = () => {
        const g = window.__gfl; const p = pl.position;
        if (!t) {
          t = window.__ai.threats().find((x) => x.phase === 'telegraph' && x.startsIn <= 0.25 && x.startsIn >= 0.22 && Math.hypot(p.x - x.x, p.z - x.z) <= x.reach) || null;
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
    let hOn = null;
    for (let i = 0; i < 4; i++) {
      await fp.goto(`${pathToFileURL(html).href}?enemyAI=1&swDefense=1`);
      hOn = await hsRun();
      if (!hOn.timeout && hOn.justs === 1) break;
    }
    if (hOn.timeout || hOn.justs !== 1 || hOn.hits !== 0 || hOn.slowSteps !== hOn.want || !(hOn.invuln >= hOn.want) || hOn.stopped !== 0) errors.push(`PBI-51 ジャスト回避のスロー中に被弾する/スローの step 数が違う ${JSON.stringify(hOn)}`);
    console.log(`smoke: PBI-51 just-evade slow (default) hits=${hOn.hits} invuln=${hOn.invuln} slowSteps=${hOn.slowSteps} (want ${hOn.want})`);
    await fp.close();
  });
  // PBI-33c: 武器を替えただけなら URL に出るのは weapon だけ（調整値は出ない。73c3c）。開き直すと武器の既定の手応えになる
  T(async () => {
    const up = await browser.newPage({ viewport: { width: 960, height: 540 } });
    up.on('console', (m) => { if (m.type() === 'error') errors.push(`console(url33c): ${m.text()}`); });
    up.on('pageerror', (e) => errors.push(`pageerror(url33c): ${e.message}`));
    const S = () => up.evaluate(() => ({ w: window.__gfl.weapon, q: window.__urlState.query(), v: window.__weaponFeel() }));
    await up.goto(pathToFileURL(html).href);
    await up.waitForTimeout(300);
    const s0 = await S();
    if (s0.w !== 'sword' || s0.q !== '') errors.push(`剣の既定 URL が空でない q=${s0.q}`);
    console.log(`smoke: url sword default query length=${s0.q.length} params=${[...new URLSearchParams(s0.q).keys()].length}`);
    const out = [];
    // PBI-73c2: 9 武器を一周し、手応えの値がどの武器でもその武器の既定（なければ全体の既定）になり、剣に戻ると元に戻る
    for (let i = 0; i < 9; i++) {
      const prevW = (await S()).w;
      await up.keyboard.press('KeyQ');
      await up.waitForFunction((x) => window.__gfl?.weapon !== x, prevW, { timeout: 3000 }).catch(() => {});
      const s = await S();
      out.push(`${s.w}:?${s.q}:${s.v.hitStopFirst}/${s.v.knockbackSpeed}`);
      if (JSON.stringify(s.v) !== JSON.stringify(feelOf(s.w))) errors.push(`${s.w} に切り替えて手応えの値がその武器の既定にならない ${JSON.stringify({ got: s.v, want: feelOf(s.w) })}`);
      if (s.q !== (s.w === 'sword' ? '' : `weapon=${s.w}`)) errors.push(`武器既定のままなのに URL に weapon 以外が出る ${s.w} q=${s.q}`);
    }
    console.log(`smoke: url33c untouched ${out.join(' ')}`);
    const changed = [];
    for (const w of ['greatsword', 'spear', 'hammer', 'twin']) {
      await up.goto(`${pathToFileURL(html).href}?weapon=${w}`);
      await up.waitForFunction((x) => window.__gfl?.weapon === x, w, { timeout: 3000 }).catch(() => {});
      const a = await S();
      if (JSON.stringify(a.v) !== JSON.stringify(feelOf(w)) || a.w !== w || a.q !== `weapon=${w}`) errors.push(`?weapon=${w} を開いて URL・手応えの値が武器の既定にならない ${JSON.stringify(a)}`);
      changed.push(`${w}:?${a.q}`);
    }
    console.log(`smoke: url33c open ${changed.join(' ')}`);
    // PBI-73c3c: 以前の URL に付いていた調整値（数・数でない値・空・範囲外）は無視する。値は武器の既定のまま、URL に書き戻さず、武器を替えても既定に追従する。層と武器の指定は効く
    if (await up.evaluate(() => '__tuning' in window)) errors.push('PBI-73c3c window.__tuning が残っている');
    for (const old of ['knockbackSpeed=12&hitStopFirst=3', 'hitStopFirst=abc&knockbackSpeed=', 'hitStopFirst=NaN&knockbackSpeed=1e9']) {
      await up.goto(`${pathToFileURL(html).href}?${old}&weapon=hammer&swHit=1`);
      await up.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
      const a = await S();
      const on = await up.evaluate(() => window.__layers.isOn('swHit'));
      const q = [...new URLSearchParams(a.q)].map((x) => x.join('=')).sort().join('&');
      if (a.w !== 'hammer' || !on || q !== 'swHit=1&weapon=hammer' || JSON.stringify(a.v) !== JSON.stringify(feelOf('hammer'))) errors.push(`PBI-73c3c 調整値つきの URL ?${old} が無視されない/層と武器が効かない ${JSON.stringify({ ...a, on })}`);
      await up.keyboard.press('KeyQ');
      await up.waitForFunction(() => window.__gfl?.weapon !== 'hammer', null, { timeout: 3000 }).catch(() => {});
      const b = await S();
      if (b.w === 'hammer' || JSON.stringify(b.v) !== JSON.stringify(feelOf(b.w))) errors.push(`PBI-73c3c ?${old} の後の武器切替で値が既定に追従しない ${JSON.stringify(b)}`);
      console.log(`smoke: 73c3c ?${old} -> ${a.w} ?${q} ${a.v.hitStopFirst}/${a.v.knockbackSpeed} -> ${b.w} ${b.v.hitStopFirst}/${b.v.knockbackSpeed}`);
    }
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
    const W = () => wp.evaluate(() => ({ id: window.__gfl.weapon, len: window.__gfl.weaponLength, hs: window.__weaponFeel().hitStopFirst, kb: window.__weaponFeel().knockbackSpeed, q: window.__urlState.query(), label: document.querySelector('button[data-option="weaponSwitch"]').textContent }));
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
      await wp.keyboard.press('KeyQ'); // PBI-27a: 弓 → レーザー
      await wp.keyboard.press('KeyQ'); // PBI-30a1: レーザー → 雷撃 → 剣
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
      // URL 共有: ?weapon=greatsword → 大剣と大剣の既定値
      await wp.goto(`${pathToFileURL(html).href}?weapon=greatsword`);
      await wp.waitForFunction(() => window.__gfl?.weaponLength > 0, null, { timeout: 3000 }).catch(() => {});
      const w4 = await W();
      if (w4.id !== 'greatsword' || w4.hs !== 6 || w4.kb !== 10 || !(w4.len > w0.len)) errors.push(`URL から武器が復元されない ${JSON.stringify(w4)}`);
      await wp.keyboard.press('KeyQ'); // 大剣 → 槍（槍は knockbackSpeed の既定を持たない＝剣の初期値に戻る対象）
      await wp.waitForTimeout(100);
      const w7 = await W();
      if (w7.id !== 'spear' || w7.kb !== w0.kb || w7.hs !== 2) errors.push(`次の武器の既定に追従しない ${JSON.stringify({ w7, want: w0.kb })}`);
      // PBI-12c: 大剣の斬撃軌跡が大剣の先端（handleOffset + length）に沿う。剣より外へ出る
      await wp.goto(`${pathToFileURL(html).href}?${HIT_FB}`);
      await wp.waitForTimeout(300);
      const trSword = await wp.evaluate(() => window.__gfl.trailOuter);
      // PBI-52 (2): 壁時計の待ち（450ms）ではなく、振り始め（予備動作 greatswordWindup の後）から TRAIL_TICKS tick で止めて測る（固定クロック）
      await wp.goto(`${pathToFileURL(html).href}?weapon=greatsword&${HIT_FB}&fixedClock=1&smokeHold=1`);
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
      qResolve({ w0, w1, w2, w4, h0, h1, trSword, tr });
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
          await wp.goto(`${pathToFileURL(html).href}?weapon=greatsword${HOLD_Q}${query}`);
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
            const angles = []; const press = Math.ceil(window.__T.HOLD_MOVES.threshold * 60); // 長押し（溜め横薙ぎ）。OFF は押した長さに関係なくすぐ振る
            let a0 = pivot.rotation.y;
            for (let t = 1; t <= 240 && c.isSwinging; t++) {
              c.update(dt, startTick < 0);
              if (startTick < 0 && c.swings !== s0) { startTick = t; a0 = pivot.rotation.y; }
              else if (startTick >= 0 && pivot.visible) angles.push(pivot.rotation.y - a0);
            }
            const n = angles.length;
            const half = Math.floor(n / 2);
            const deg = 180 / Math.PI;
            const w1 = (angles[half - 1] / half / dt) * deg;
            const w2 = ((angles[n - 1] - angles[half - 1]) / (n - half) / dt) * deg;
            return { startTick, press, n, w1: Math.round(w1), w2: Math.round(w2), angles: angles.map((a) => Math.round(a * 1e4) / 1e4).join() };
          });
        };
        const heavy = await measure('');
        const off = await measure('&swWeapon=0');
        console.log(`smoke: PBI-38a 大剣 判定開始 ${heavy.startTick} tick（OFF ${off.startTick}）角速度 前半 ${heavy.w1}°/s 後半 ${heavy.w2}°/s（OFF ${off.w1}/${off.w2}）`);
        if (!(heavy.startTick > heavy.press + 2 && off.startTick === 0 && Math.abs(off.w1 - off.w2) <= 1)) errors.push(`PBI-38a 大剣の判定開始が長押しのしきい値より予備動作ぶん遅れない/OFF がすぐ等速で振らない ${JSON.stringify({ heavy: [heavy.startTick, heavy.press], off: [off.startTick, off.w1, off.w2] })}`);
        if (!(heavy.w1 < heavy.w2)) errors.push(`PBI-38a 大剣の角速度が前半遅く後半速くない ${JSON.stringify(heavy)}`);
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
            const fw = window.__T.HAMMER_SLAM.forward;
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
        const slamOff = await slamRun('&swWeapon=0');
        console.log(`smoke: PBI-38b slam ON kind=${slamOn.kind} 着弾点=(${slamOn.impact}) 当たり=[${slamOn.hit}]（着弾点/足元/横）最大仰角 ${slamOn.pitch}° / OFF kind=${slamOff.kind} 着弾点=(${slamOff.impact}) 当たり=[${slamOff.hit}] 仰角 ${slamOff.pitch}°`);
        if (slamOn.kind !== 'circle' || slamOn.hit !== '0' || slamOn.impact !== `${await wp.evaluate(() => window.__T.HAMMER_SLAM.forward)},0` || !(slamOn.pitch >= 90)) errors.push(`PBI-38b 叩きつけが前方の着弾点の敵だけに当たらない ${JSON.stringify(slamOn)}`);
        if (slamOff.kind !== 'arc' || slamOff.hit !== '0,1,2' || slamOff.pitch !== 0) errors.push(`PBI-38b swWeapon OFF で S013 の横扇と違う ${JSON.stringify(slamOff)}`);
        // 390px: 縦の振り下ろしの途中を保存
        const sctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
        const sp = await lightDraw(await sctx.newPage());
        sp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slam390): ${m.text()}`); });
        sp.on('pageerror', (e) => errors.push(`pageerror(slam390): ${e.message}`));
        await sp.goto(`${pathToFileURL(html).href}?weapon=hammer&softAim=0${HOLD_Q}`);
        await tickUntil(sp, () => window.__gfl?.weapon === 'hammer', 3000);
        const mid = await sp.evaluate(() => {
          const c = window.__combat;
          if (window.__ai?.enabled) window.__ai.toggle();
          c.cancel();
          window.__player.facing = 0; // 画面の右向き: 柄が縦に回るのを横から見る
          c.tryStart(null);
          const s0 = c.swings;
          for (let t = 1; t <= 240 && (c.swings === s0 || c.elapsed < window.__T.HAMMER_SWING.duration * 0.23); t++) c.update(1 / 60);
          return Math.round(window.__player.swordPivot.rotation.z * 180 / Math.PI);
        });
        await sp.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-slam-390.png') });
        console.log(`smoke: PBI-38b 390px 振り下ろし途中の仰角 ${mid}° -> screenshots/smoke-hammer-slam-390.png`);
        await sctx.close();
        // PBI-53: 縦叩きつけの見せ方（層 swWeapon の部品 slamTrail / slamShadow）。390px 俯瞰（swCamera=1）・固定クロックで
        // 振り始めから同じ tick（振り下ろし途中）で止め、ON / 部品 OFF の 2 枚を保存。層 swWeapon OFF も同 tick で見た目 0 を確かめる
        const fxShot = async (q, file) => {
          const fctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
          const fp = tickify(await lightDraw(await fctx.newPage())); // PBI-55c: smokeHold で開いてから止める tick までを決定的に（並列で ON/部品 OFF の tick がずれない）
          fp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamFx${q}): ${m.text()}`); });
          fp.on('pageerror', (e) => errors.push(`pageerror(slamFx${q}): ${e.message}`));
          await fp.goto(`${pathToFileURL(html).href}?weapon=hammer&softAim=0&swCamera=1&fixedClock=1&smokeHold=1${q}`);
          await fp.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
          const r = await fp.evaluate(() => new Promise((res) => {
            const g = window.__gfl;
            const c = window.__combat;
            if (window.__ai?.enabled) window.__ai.toggle();
            c.cancel();
            window.__player.facing = 0;
            c.tryStart(null);
            // 短押し（溜めなし）の振り下ろしの 55%（tapDuration）。1 frame = 1 tick なので決定的
            const k = Math.round(window.__T.HAMMER_SWING.tapDuration * 60 * 0.55);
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
        const fxLayer = await fxShot('&swWeapon=0', null);
        const fxSide = await fxShot('&slamSideCam=1', 'screenshots/smoke-hammer-slamfx-sidecam-390.png');
        const fxStr = (r) => `tick+${r.k} 仰角 ${r.pitch}° 進み ${r.progress} 軌跡 ${r.samples} 影 ${r.shadow}(r ${r.shadowR}) 予兆の満ち ${r.fill}`;
        console.log(`smoke: PBI-53 ON ${fxStr(fxOn)} / 部品 OFF ${fxStr(fxParts)} / 層 OFF ${fxStr(fxLayer)} -> screenshots/smoke-hammer-slamfx-{on,off}-390.png`);
        if (fxOn.timeout || !(fxOn.samples >= 3) || !fxOn.shadow || !(fxOn.shadowR > 0) || !(fxOn.fill > 0 && fxOn.fill < 1)) errors.push(`PBI-53 振り下ろし途中に軌跡・影・予兆円が見えない ${JSON.stringify({ ...fxOn, shot: undefined })}`);
        if (fxParts.samples !== 0 || fxParts.shadow || fxParts.shadowR !== 0) errors.push(`PBI-53 部品 OFF で軌跡・影が残る ${JSON.stringify({ ...fxParts, shot: undefined })}`);
        if (fxParts.tick !== fxOn.tick || fxParts.pitch !== fxOn.pitch || fxParts.progress !== fxOn.progress || fxParts.px !== fxOn.px || fxParts.pz !== fxOn.pz) errors.push(`PBI-53 部品 OFF で同 tick の振りが ON と違う on=${fxStr(fxOn)} off=${fxStr(fxParts)}`);
        if (fxLayer.samples !== 0 || fxLayer.shadow || fxLayer.progress !== -1 || fxLayer.pitch !== 0) errors.push(`PBI-53 層 swWeapon OFF で見せ方が出る/横扇でない ${JSON.stringify({ ...fxLayer, shot: undefined })}`);
        if (fxOn.shot && fxParts.shot && Buffer.compare(fxOn.shot, fxParts.shot) === 0) errors.push('PBI-53 ON と部品 OFF のスクショが同じ');
        // PBI-53b: 俯瞰の同 tick で軌跡が頭から、影が予兆円から画面上で離れている（見分けられる）。横寄りカメラは既定 OFF で S021 と同じカメラ、ON で同 tick の振りのままカメラだけ寄る
        const SEP_PX = 10;
        console.log(`smoke: PBI-53b 俯瞰 390px 軌跡-頭 ${fxOn.dTrailHead}px 外端-頭 ${fxOn.dTipHead}px 影-予兆円 ${fxOn.dShadowRing}px / 横寄り OFF ${fxOn.side}m cam ${fxOn.cam} ・ON ${fxSide.side}m cam ${fxSide.cam} -> screenshots/smoke-hammer-slamfx-{on,sidecam}-390.png`);
        if (fxOn.over?.length || fxParts.over?.length || fxSide.over?.length) errors.push(`PBI-53b スクショの数値ラベルがボタンに重なる ${fxOn.over} ${fxParts.over} ${fxSide.over}`);
        if (!(fxOn.dTrailHead >= SEP_PX) || !(fxOn.dTipHead >= SEP_PX) || !(fxOn.dShadowRing >= SEP_PX)) errors.push(`PBI-53b 俯瞰で軌跡・影・予兆円が頭/互いに重なる ${JSON.stringify(fxOn.scr)}`);
        if (fxOn.side !== 0 || fxParts.side !== 0 || fxLayer.side !== 0 || String(fxOn.cam) !== String(fxParts.cam)) errors.push(`PBI-53b 横寄り OFF/層 OFF でカメラが違う on=${fxOn.cam}(${fxOn.side}) parts=${fxParts.cam} layer=${fxLayer.cam}(${fxLayer.side})`);
        if (fxSide.timeout || !(fxSide.side > 0) || String(fxSide.cam) === String(fxOn.cam) || fxSide.tick !== fxOn.tick || fxSide.pitch !== fxOn.pitch || fxSide.progress !== fxOn.progress) errors.push(`PBI-53b 横寄り ON でカメラが寄らない/振りが変わる ${JSON.stringify({ ...fxSide, shot: undefined })}`);
        // PBI-53c: 大剣の短押し=縦斬り（層 swWeapon の slam）に同じ軌跡・影・予兆円。390px 俯瞰・固定クロックで振り下ろしの 55% の tick に止めて撮る。
        // 層 swWeapon OFF（URL）は同じ手順で見せ方 0。ON のページで止めたまま層を OFF → 1 tick 進めて消えるのも確かめる。数値ラベルは調整値ボタンに重ならない
        const gsShot = async (q, file, toggle = false) => {
          const gctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
          const gp = tickify(await lightDraw(await gctx.newPage()));
          gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(gsSlamFx${q}): ${m.text()}`); });
          gp.on('pageerror', (e) => errors.push(`pageerror(gsSlamFx${q}): ${e.message}`));
          await gp.goto(`${pathToFileURL(html).href}?weapon=greatsword&softAim=0&lunge=0&swCamera=1&fixedClock=1&smokeHold=1${q}`);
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
          // ON のページ: 止めたまま層 swWeapon を OFF → 1 tick 進めてから読む（OFF 直後の値は 1 tick 古い）
          let toggled = null;
          if (toggle && !r.timeout) {
            toggled = await gp.evaluate(() => new Promise((res) => {
              const g = window.__gfl;
              const raf = window.__smokeRaf || requestAnimationFrame;
              window.__layers.toggle('swWeapon');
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
        const gsOn = await gsShot('&swWeapon=1', 'screenshots/smoke-greatsword-slamfx-on-390.png', true);
        const gsParts = await gsShot('&swWeapon=1&slamTrail=0&slamShadow=0', 'screenshots/smoke-greatsword-slamfx-off-390.png');
        const gsLayer = await gsShot('&swWeapon=0', null);
        const gsStr = (r) => `${r.kind} tick+${r.k} 仰角 ${r.pitch}° 進み ${r.progress} 軌跡 ${r.samples} 影 ${r.shadow}(r ${r.shadowR}) 予兆の満ち ${r.fill}`;
        console.log(`smoke: PBI-53c 大剣 ON ${gsStr(gsOn)} 軌跡-先端 ${gsOn.dTrailHead}px 影-予兆円 ${gsOn.dShadowRing}px ラベル重なり [${gsOn.over}] / 部品 OFF ${gsStr(gsParts)} / 層 swWeapon OFF ${gsStr(gsLayer)} / 振り中に層 OFF+1tick ${JSON.stringify(gsOn.toggled)} -> screenshots/smoke-greatsword-slamfx-{on,off}-390.png`);
        if (gsOn.timeout || gsOn.kind !== 'slam' || !(gsOn.samples >= 3) || !gsOn.shadow || !(gsOn.shadowR > 0) || !(gsOn.fill > 0 && gsOn.fill < 1)) errors.push(`PBI-53c 大剣の縦斬りで軌跡・影・予兆円が見えない ${JSON.stringify({ ...gsOn, shot: undefined })}`);
        if (!(gsOn.dTrailHead >= SEP_PX) || !(gsOn.dShadowRing >= SEP_PX)) errors.push(`PBI-53c 俯瞰で軌跡・影・予兆円が先端/互いに重なる ${JSON.stringify(gsOn.scr)}`);
        if (gsOn.side !== 0) errors.push(`PBI-53c 大剣で横寄りカメラが掛かる ${gsOn.side}`);
        if (gsParts.samples !== 0 || gsParts.shadow || gsParts.tick !== gsOn.tick || gsParts.pitch !== gsOn.pitch || gsParts.progress !== gsOn.progress) errors.push(`PBI-53c 部品 OFF で見せ方が残る/同 tick の振りが違う on=${gsStr(gsOn)} off=${gsStr(gsParts)}`);
        if (gsOn.shot && gsParts.shot && Buffer.compare(gsOn.shot, gsParts.shot) === 0) errors.push('PBI-53c ON と部品 OFF のスクショが同じ');
        if (gsLayer.timeout || gsLayer.kind === 'slam' || gsLayer.samples !== 0 || gsLayer.shadow || gsLayer.progress !== -1) errors.push(`PBI-53c 層 swWeapon OFF で縦斬り/見せ方が出る ${JSON.stringify({ ...gsLayer, shot: undefined })}`);
        if (!gsOn.toggled || gsOn.toggled.samples !== 0 || gsOn.toggled.shadow) errors.push(`PBI-53c 振り中に層 swWeapon OFF で見せ方が消えない ${JSON.stringify(gsOn.toggled)}`);
        if (gsOn.over.length || gsParts.over.length) errors.push(`PBI-53c スクショの数値ラベルがボタンに重なる ${gsOn.over} ${gsParts.over}`);
        const dimStr = (r) => `軌跡幅 ${r.dims?.trailW}m 横帯 ${r.dims?.sideW}m 影 r ${r.shadowR}m 予兆円の縁 ${r.dims?.ringW}m`;
        console.log(`smoke: PBI-57 大剣寸法 既定 ${dimStr(gsOn)} | ハンマー 既定 ${dimStr(fxOn)}`);
        if (gsOn.dims?.ringW !== TUNING.GREATSWORD_SLAM_FX.ringWidth || gsOn.dims?.sideW !== TUNING.GREATSWORD_SLAM_FX.trailSideWidth || !(gsOn.dims?.trailW > 0)) errors.push(`PBI-57 大剣の寸法が既定と違う ${dimStr(gsOn)}`);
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
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&swWeapon=0&${HIT_FB}`);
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
        await wp.goto(`${pathToFileURL(html).href}?weapon=spear&swWeapon=0&softAim=0&attackFacingLock=${lock ? 1 : 0}`);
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
          await wp.goto(`${pathToFileURL(html).href}?${HIT_RE}&momentumLink=${link ? 1 : 0}`); // swHit: ノックバックを測るため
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
          await wp.goto(`${pathToFileURL(html).href}?weapon=spear&swWeapon=0&softAim=0&momentumLink=${link ? 1 : 0}&fixedClock=1`);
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
      // PBI-37: 層 swWeapon ON で槍の短押し=突き（line）だけ、長押し=払い（arc）だけ。しきい値は既定
      {
        await wp.goto(`${pathToFileURL(html).href}?weapon=spear`);
        await wp.waitForTimeout(300);
        const th = await wp.evaluate(() => {
          if (window.__ai.enabled) window.__ai.toggle();
          const log = [];
          window.__holdLog = log;
          let s = window.__gfl.swings;
          // PBI-55c: tick 送り（同期フレーム）でも振りの切り替わりを取りこぼさないよう、毎フレームの監視 __smokeEach で見る
          window.__smokeEach(() => { if (window.__holdLog !== log) return false; if (window.__gfl.swings !== s) { s = window.__gfl.swings; log.push(window.__gfl.hitShape); } return true; });
          return window.__T.HOLD_MOVES.threshold;
        });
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
        // PBI-37c: 槍は swWeapon 既定 ON（上は URL に書いていない）。URL は槍既定との差分のみ、OFF は swWeapon=0 で載る
        const hq = await wp.evaluate(() => ({ on: window.__layers.isOn('swWeapon'), q: window.__urlState.query() }));
        if (!hq.on || new URLSearchParams(hq.q).get('swWeapon') !== null) errors.push(`PBI-37c 槍の swWeapon 既定 ON が URL 差分にならない ${JSON.stringify(hq)}`);
        await wp.evaluate(() => window.__panel.layer('swWeapon'));
        const hqOff = await wp.evaluate(() => ({ on: window.__layers.isOn('swWeapon'), q: window.__urlState.query() }));
        if (hqOff.on || new URLSearchParams(hqOff.q).get('swWeapon') !== '0') errors.push(`PBI-37c 槍で swWeapon をトグル OFF にして URL に載らない ${JSON.stringify(hqOff)}`);
        // base=off では武器の既定（layerOn）で ON になる: 剣 OFF、Q で大剣・槍・ハンマー・二刀へ → ON
        await wp.goto(pathToFileURL(html).href);
        await wp.waitForTimeout(300);
        const seq = [];
        for (let i = 0; i < 5; i++) {
          seq.push(await wp.evaluate(() => `${window.__gfl.weapon}:${window.__layers.isOn('swWeapon') ? 1 : 0}`));
          await wp.keyboard.press('KeyQ');
          await wp.waitForTimeout(80);
        }
        if (seq.join() !== 'sword:0,greatsword:1,spear:1,hammer:1,twin:1') errors.push(`PBI-37c 武器ごとの swWeapon 既定が違う ${seq}`);
        console.log(`smoke: swWeapon 37c default spear on=${hq.on} url=${hq.q || '(empty)'} | toggle off url=${hqOff.q} | switch ${seq.join(' ')}`);
        await wp.goto(`${pathToFileURL(html).href}?weapon=spear`); // 以下の 14c の確認は槍の既定で
        await wp.waitForTimeout(300);
      }
      // PBI-14c: 槍の layerDefaults（仮値）が効き、判定の長さの外の敵に届かない
      const spDef = await wp.evaluate(() => ({ hs: window.__weaponFeel().hitStopFirst, kf: window.__weaponFeel().knockbackForward }));
      if (spDef.hs !== 2 || spDef.kf !== 0.7) errors.push(`槍の layerDefaults が適用されない ${JSON.stringify(spDef)}`);
      // 突きの軌跡は判定の長さ（spearLength）まで伸びた直線の帯。伸び切ったら撮影用に軌跡を止めて撮る（突き 1 回だけ）
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&${HIT_FB}`);
      await wp.waitForTimeout(300);
      const wantLen = await wp.evaluate((fid) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        const e = window.__enemies.find((x) => x.id === fid);
        window.__player.facing = Math.atan2(-(e.root.position.z - p.z), e.root.position.x - p.x);
        const L = window.__T.SPEAR_MOVES.thrust.length;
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
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&softAim=0`);
      await wp.waitForTimeout(300);
      await wp.evaluate((fid) => {
        if (window.__ai.enabled) window.__ai.toggle();
        const p = window.__player.position;
        const e = window.__enemies.find((x) => x.id === fid);
        const k = (window.__T.SPEAR_MOVES.thrust.length + 1) / Math.hypot(e.root.position.x - p.x, e.root.position.z - p.z);
        e.root.position.set(p.x + (e.root.position.x - p.x) * k, e.root.position.y, p.z + (e.root.position.z - p.z) * k); // 向きは同じまま、判定の長さの 1m 外へ
        window.__player.facing = Math.atan2(-(e.root.position.z - p.z), e.root.position.x - p.x);
      }, far.id);
      const shortH = await wp.evaluate(() => window.__gfl.hits);
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(400);
      const shortHits = (await wp.evaluate(() => window.__gfl.hits)) - shortH;
      if (shortHits !== 0) errors.push(`突きの判定の長さの 1m 外の敵に当たった`);
      console.log(`smoke: spear 14c defaults=${JSON.stringify(spDef)} trailLine=${trailLine} shortHits=${shortHits}`);
      // PBI-14b: 層 swWeapon OFF では退かない（14a と同じ）。ON で突きの後に後方へ退き、突きの途中の短押しで次の突きが出る（2 回ぶん退く）
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&softAim=0&swWeapon=0`);
      await wp.waitForTimeout(300);
      await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
      const pos = () => wp.evaluate(() => ({ x: window.__player.position.x, z: window.__player.position.z, f: window.__player.facing }));
      const back = (a, b) => -((b.x - a.x) * Math.cos(a.f) - (b.z - a.z) * Math.sin(a.f)); // 向きと逆向きへの移動量
      await wp.waitForTimeout(500);
      const off0 = await pos();
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(500);
      const offBack = back(off0, await pos());
      if (Math.abs(offBack) > 1e-6) errors.push(`swWeapon OFF で突きの後に動いた ${offBack}`);
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&swWeapon=1&softAim=0`);
      await wp.waitForTimeout(300);
      await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
      const on0 = await pos();
      const on0s = await wp.evaluate(() => window.__gfl.swings);
      const wantBack = 2 * TUNING.SPEAR_STEP.backstepDistance;
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(60);
      await wp.keyboard.press('Space');
      const onSwept = await wp.waitForFunction((s) => window.__gfl.swings >= s + 2 && window.__gfl.hitShape === 'line', on0s, { timeout: 1500, polling: 'raf' }).then(() => true, () => false);
      await wp.waitForTimeout(400);
      const onBack = back(on0, await pos());
      if (!(Math.abs(onBack - wantBack) < 0.05)) errors.push(`swWeapon ON で突きの後に ${wantBack} 退かない（${onBack.toFixed(3)}）`);
      if (!onSwept) errors.push('swWeapon ON で突きの途中の入力から次の突きが出ない');
      console.log(`smoke: spearStep off back=${offBack.toFixed(3)} on back=${onBack.toFixed(3)}/${wantBack} chain=${onSwept}`);
      // PBI-14d: 入力バッファの失効。突きの直後（硬直明けまでの残りが inputBuffer より長い）に押した入力は捨てられて払いが出ない
      await wp.goto(`${pathToFileURL(html).href}?weapon=spear&swWeapon=1`);
      await wp.waitForTimeout(300);
      const bx0 = await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); return window.__gfl.swings; });
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(20);
      await wp.keyboard.press('Space');
      await wp.waitForTimeout(700);
      const bx = await wp.evaluate(() => ({ swings: window.__gfl.swings, step: window.__gfl.attackStep }));
      if (bx.swings !== bx0 + 1) errors.push(`入力バッファを過ぎた入力が捨てられない（次の突きが出た）${JSON.stringify({ bx0, bx })}`);
      console.log(`smoke: spear buffer expiry swings +${bx.swings - bx0} (期待 +1)`);
    } finally {
      await wp.close();
    }
  }, true);
  // PBI-37b: 層 swWeapon ON で剣・大剣・二刀の短押しと長押しが別の motion（tick 送り）。OFF は押した長さで技が変わらない（S013）
  T(async () => {
    const { wp } = await weaponPage(true);
    try {
      const sig = () => {
        const c = window.__combat; const st = c.step; const m = st.motion; const D = 180 / Math.PI;
        return `#${c.stepIndex}:${st.hitShape.kind}/${m.kind ?? 'sweep'}/arc${Math.round(m.arc * D)}/wu${+(m.windup ?? 0).toFixed(3)}${st.dash ? `/dash${st.dash.distance}` : ''}`;
      };
      const run = async (weapon, hm) => {
        await wp.goto(`${pathToFileURL(html).href}?weapon=${weapon}&swWeapon=${hm}&softAim=0&lunge=0`);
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
        if (off.hold.length !== 1 || off.hold[0] !== off.tap[0] || off.hold.some((x) => /dash/.test(x))) errors.push(`PBI-37b ${weapon} 層 swWeapon OFF で押した長さで技が変わる ${JSON.stringify(off)}`);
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
          return { d: Math.hypot(n.dx, n.dz), windup: window.__T.HAMMER_SWING.windup, swings: window.__gfl.swings, hits: window.__gfl.hits };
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
        const sh0 = await wp.evaluate(() => ({ swings: window.__gfl.swings, min: window.__T.HAMMER_SWING.minPower }));
        await wp.keyboard.press('Space');
        const shortSwung = await wp.waitForFunction((s) => window.__gfl.swings > s, sh0.swings, { timeout: 1500, polling: 'raf' }).then(() => true, () => false);
        const shortPow = await wp.evaluate(() => window.__gfl.power);
        if (!shortSwung || !(Math.abs(shortPow - sh0.min) < 1e-6 && shortPow < hFull.power)) errors.push(`短押しで弱い振りにならない swung=${shortSwung} power=${shortPow} min=${sh0.min}`);
        console.log(`smoke: hammer charge full power=${hFull.power} short power=${shortPow}`);
        // 次の検査のために開き直す
        await wp.goto(`${pathToFileURL(html).href}?weapon=hammer`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
        console.log(`smoke: hammer hs=${hm.hs} windup=${hd.windup} hit=${hHit}`);
        // PBI-15b: ON で着弾点から輪が広がり、遠い敵ほど遅れて押される（OFF で輪も押しも出ないのは下の fAuto の振りで見る）
        // PBI-15e: 押しは 0.5m より大きく（既定の実測 0.60m）、衝撃波の上限（maxPushDistance）以内
        await wp.goto(`${pathToFileURL(html).href}?weapon=hammer&swWeapon=1`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
        await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
        await wp.keyboard.down('Space');
        await holdFor(wp, HAMMER_FEEL_HOLD_MS); // PBI-60。溜め切り（強さ 1）
        await wp.keyboard.up('Space');
        const ringSeen = await wp.waitForFunction(() => window.__shockwave.ringRadius > 1, null, { timeout: 3000, polling: 'raf' }).then(() => true, () => false);
        await wp.evaluate(() => { window.__gfl.freezeFx = true; });
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-shockwave.png') });
        await wp.evaluate(() => { window.__gfl.freezeFx = false; });
        await wp.waitForFunction(() => window.__shockwave.active === 0, null, { timeout: 4000 }).catch(() => {});
        const swLog = await wp.evaluate(() => window.__shockwave.log.slice());
        const swPush = await wp.evaluate(() => ({ pushed: window.__gfl.pushed, kbMax: window.__T.KNOCKBACK.maxDistance, cap: window.__T.SHOCKWAVE.maxPushDistance }));
        if (!(swPush.pushed > 0.5 && swPush.pushed <= swPush.cap + 1e-6)) errors.push(`衝撃波で押せない/押しが上限を超える ${JSON.stringify(swPush)}`);
        console.log(`smoke: shockwave push ${swPush.pushed.toFixed(2)}m (kb cap ${swPush.kbMax}, shockwave cap ${swPush.cap})`);
        const near = swLog.reduce((a, b) => (b.dist < a.dist ? b : a), swLog[0]);
        const far = swLog.reduce((a, b) => (b.dist > a.dist ? b : a), swLog[0]);
        if (!ringSeen) errors.push('swWeapon ON で衝撃波の輪が出ない');
        if (swLog.length < 2 || !(far.dist > near.dist && far.t > near.t)) errors.push(`衝撃波で遠い敵が近い敵より遅れて押されない ${JSON.stringify(swLog)}`);
        console.log(`smoke: hammer shockwave ring=${ringSeen} pushes=${swLog.length} near ${near?.dist.toFixed(2)}@${near?.t.toFixed(3)}s far ${far?.dist.toFixed(2)}@${far?.t.toFixed(3)}s`);
        // PBI-15d: 溜めの強さがヒットストップ・押し距離に効く（早離し < 溜め切り）。swWeapon OFF は自動 windup（押したままでも振る・強さ 1・溜め切りと同じ手応え）
        const feelRun = async (q, holdMs) => {
          await wp.goto(`${pathToFileURL(html).href}?weapon=hammer&${HIT_BOTH}${q}`);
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
          return { hit, ...(await wp.evaluate(() => ({ kbMax: window.__T.KNOCKBACK.maxDistance, hs: window.__gfl.hitStopSwing, push: window.__gfl.pushed, power: window.__gfl.power }))) };
        };
        const wu = HAMMER_FEEL_HOLD_MS;
        const fShort = await feelRun('&swWeapon=1', 0);
        const fFull = await feelRun('&swWeapon=1', wu);
        const fAuto = await feelRun('&swWeapon=0', wu);
        const swOff = await wp.evaluate(() => ({ pushes: window.__shockwave.pushes, active: window.__shockwave.active }));
        if (swOff.pushes !== 0 || swOff.active !== 0) errors.push(`swWeapon OFF なのに衝撃波が出た ${JSON.stringify(swOff)}`);
        if (!fShort.hit || !fFull.hit || !(fShort.hs < fFull.hs && fShort.push < fFull.push)) errors.push(`早離しと溜め切りでヒットストップ/押し距離の差が出ない short=${JSON.stringify(fShort)} full=${JSON.stringify(fFull)}`);
        if (!fAuto.hit || fAuto.power !== 1 || fAuto.hs !== fFull.hs || Math.abs(fAuto.push - fAuto.kbMax) > 1e-6) errors.push(`swWeapon OFF（自動 windup の横扇）が強さ 1・同じ止め・上限までの押しでない auto=${JSON.stringify(fAuto)} full=${JSON.stringify(fFull)}`);
        // PBI-37: 層 swWeapon ON のハンマー。短押し（早離し）=溜めなしの速い一撃、長押し=溜め振り。手応えの数値は S013 の早離し/溜め切りと同じ
        const hTap = await feelRun('&swWeapon=1', 0);
        const hHold = await feelRun('&swWeapon=1', wu);
        if (!hTap.hit || !hHold.hit || hTap.hs !== fShort.hs || hHold.hs !== fFull.hs || Math.abs(hTap.push - fShort.push) > 1e-6 || Math.abs(hHold.push - fFull.push) > 1e-6 || hTap.power !== fShort.power || hHold.power !== fFull.power) errors.push(`PBI-37 ハンマーの短押し/長押しが S013 の早離し/溜め切りと違う tap=${JSON.stringify(hTap)} hold=${JSON.stringify(hHold)}`);
        console.log(`smoke: holdMoves hammer tap hs=${hTap.hs} push=${hTap.push.toFixed(2)} power=${hTap.power} / hold hs=${hHold.hs} push=${hHold.push.toFixed(2)} power=${hHold.power}`);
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
      // PBI-16a: 二刀は Q 4 回（剣 → 大剣 → 槍 → ハンマー → 二刀）。1 入力で多段（twinHitCount 拍 × 半径内の敵）
      {
        await wp.goto(`${pathToFileURL(html).href}?${HIT_FB}`);
        await wp.waitForTimeout(300);
        for (let i = 0; i < 4; i++) await wp.keyboard.press('KeyQ');
        await wp.waitForTimeout(100);
        const tw = await W();
        if (tw.id !== 'twin' || !tw.label.includes('二刀')) errors.push(`Q 4 回で二刀にならない ${JSON.stringify(tw)}`);
        if (!(tw.len < w0.len)) errors.push(`二刀の刃が剣より短くない len=${tw.len}`);
        // PBI-16c: 二刀に切り替えると swWeapon が ON で始まる。トグルで OFF にでき、以下の 16a の計測は OFF（1 段）で行う
        const tcOn = await wp.evaluate(() => window.__layers.isOn('swWeapon'));
        if (!tcOn) errors.push('二刀に切り替えても swWeapon が ON にならない');
        await wp.evaluate(() => window.__panel.layer('swWeapon'));
        const tcOff = await wp.evaluate(() => window.__layers.isOn('swWeapon'));
        if (tcOff) errors.push('swWeapon をトグルで OFF にできない');
        // 敵 1 体の隣に立つ（他の敵は半径の外）。1 入力 → hits が拍の数だけ増える。拍の時刻を記録して間隔を測る
        const twinRun = async (shot) => {
          const st = await wp.evaluate(() => {
            if (window.__ai.enabled) window.__ai.toggle();
            const e = window.__enemies[0].root.position;
            const p = window.__player.position;
            p.x = e.x - 1; p.z = e.z;
            window.__player.facing = 0;
            const r = window.__T.TWIN_MOVES.radius;
            const inR = window.__enemies.filter((o) => Math.hypot(o.root.position.x - p.x, o.root.position.z - p.z) <= r).length;
            const log = [];
            window.__twinLog = log; // 前の計測の tick は自分の log にだけ書く（混ざらない）
            const h0 = window.__gfl.hits;
            // PBI-55d: 拍の時刻は __gfl.tick を ms に換算（1 tick = LOOP.fixedDt 秒）。同期フレームでも取りこぼさないよう __smokeEach で毎フレーム見る
            const t0 = window.__gfl.tick;
            const ms = () => (window.__gfl.tick - t0) / window.__smokeTicks.ticksPerMs;
            window.__smokeEach(() => { if (window.__twinLog !== log) return false; if (window.__gfl.hits !== h0 + log.length) log.push(ms()); return ms() < 3000; });
            return { h0, s0: window.__gfl.swings, inR, n: window.__T.TWIN_MOVES.hitCount, dt: window.__T.TWIN_MOVES.hitInterval };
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
        console.log(`smoke: twin hits ${t1.hits}(n=${t1.n}, ${t1.dt}s, span ${t1.span.toFixed(0)}ms); trails ${t1.mid.trail}/${t1.mid.twin}`);
      }
      // PBI-16b: 層 swWeapon ON で連打が 3 段の剣舞につながり、間が空く（猶予 twinLink を過ぎる）と 1 段目へ戻る。猶予は URL で復元。剣と手応えの量を比べる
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
        // PBI-16c: weapon=twin だけで swWeapon は既定 ON（URL に swWeapon を書かない）
        const cOn = await comboRun('weapon=twin&' + HIT_FB, mash, 'smoke-twin-combo-on');
        if (cOn.steps.join() !== '0,1,2') errors.push(`二刀の連打で 3 段がつながらない（既定 ON） steps=${cOn.steps}`);
        const dq = new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
        if (dq.get('swWeapon') !== null) errors.push(`二刀の既定 ON の swWeapon が URL に載る ${dq}`);
        const cOff = await comboRun('weapon=twin&swWeapon=0&' + HIT_FB, mash, 'smoke-twin-combo-off');
        if (!(cOff.steps.length > 0 && cOff.steps.every((x) => x === 0))) errors.push(`swWeapon OFF で 1 段目以外が出た steps=${cOff.steps}`);
        const cGap = await comboRun('weapon=twin&swWeapon=1', [650]);
        if (cGap.steps.join() !== '0,0') errors.push(`二刀で間が空いても 1 段目に戻らない steps=${cGap.steps}`);
        // PBI-16c: 刃の見分け（960x540 と 390px で 2 本の刃と軌跡を撮る）。刃の寸法・色を出す
        for (const [w, h, name] of [[960, 540, 'smoke-twin-blades-960'], [390, 844, 'smoke-twin-blades-390']]) {
          await wp.setViewportSize({ width: w, height: h });
          // 1 段目の振りの途中で撮る
          await wp.goto(`${pathToFileURL(html).href}?weapon=twin&${HIT_FB}`);
          await wp.waitForFunction(() => !!window.__gfl && !!window.__enemies, null, { timeout: 3000 }).catch(() => {});
          await wp.waitForTimeout(200);
          await wp.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
          await wp.keyboard.press('Space');
          await wp.waitForTimeout(100);
          await wp.screenshot({ path: resolve(root, `screenshots/${name}.png`) });
        }
        await wp.setViewportSize({ width: 960, height: 540 });
        const bl = await wp.evaluate(() => ({ len: window.__gfl.weaponLength, ...window.__T.TWIN }));
        console.log(`smoke: twin blades ${JSON.stringify(bl)}`);
        // 剣など他武器は swWeapon の影響なし: 剣に戻すと swWeapon は全体の既定（OFF）に戻る
        await wp.goto(`${pathToFileURL(html).href}?weapon=twin`);
        await wp.waitForFunction(() => window.__gfl?.weapon === 'twin', null, { timeout: 3000 }).catch(() => {});
        await wp.keyboard.press('KeyQ');
        await wp.keyboard.press('KeyQ'); // PBI-17a1: 二刀 → 鞭
        await wp.keyboard.press('KeyQ'); // PBI-18a: 鞭 → 魔法
        await wp.keyboard.press('KeyQ'); // PBI-26a: 魔法 → 弓
        await wp.keyboard.press('KeyQ'); // PBI-27a: 弓 → レーザー
        await wp.keyboard.press('KeyQ'); // PBI-30a1: レーザー → 雷撃 → 剣
        await wp.waitForTimeout(100);
        const back = await wp.evaluate(() => ({ w: window.__gfl.weapon, on: window.__layers.isOn('swWeapon'), q: window.__urlState.query() }));
        if (back.w !== 'sword' || back.on || back.q !== '') errors.push(`二刀から剣に戻すと swWeapon/URL が S013 に戻らない ${JSON.stringify(back)}`);
        const sw = await comboRun(HIT_FB, []);
        const per = (r) => (r.hits ? r.stop / r.hits : 0);
        if (sw.weapon !== 'sword' || !(sw.hits > 0 && cOn.hits > sw.hits)) errors.push(`剣/二刀の比較が取れない sword=${JSON.stringify(sw)} twin=${JSON.stringify(cOn)}`);
        if (!(per(cOn) < per(sw))) errors.push(`二刀の 1 ヒットあたりのヒットストップが剣より短くない ${per(cOn)} vs ${per(sw)}`);
        console.log(`smoke: twin combo steps on=${cOn.steps} off=${cOff.steps} gap650(link0.25)=${cGap.steps}`);
        console.log(`smoke: feel sword 1 input hits=${sw.hits} hitstop=${sw.stop}step (${per(sw).toFixed(2)}/hit) | twin 3-step combo hits=${cOn.hits} hitstop=${cOn.stop}step (${per(cOn).toFixed(2)}/hit)`);
      }
      // PBI-40a/37b: 剣・大剣の連打。層 swWeapon ON = 短押しの技（剣 横薙ぎ・大剣 縦斬り）のくり返し。tick 固定で連打（6 tick ごとに Space、n 段出たら止める）/間を空けた 2 回入力を流し、
      // 段番号と掃く角度（度）を振りの開始ごとに記録する。OFF = 1 入力 1 回転（段 0・360 度）、二刀は剣舞の段
      {
        const chainRun = async (q, n, gapTicks = 0, dist = 1) => {
          await wp.goto(`${pathToFileURL(html).href}?fixedClock=1&${q}`);
          await wp.waitForFunction(() => !!window.__gfl && !!window.__enemies && window.__gfl.tick > 2, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
          return wp.evaluate(({ n, gapTicks, dist }) => new Promise((res) => {
            if (window.__ai.enabled) window.__ai.toggle();
            const g = window.__gfl;
            const e = window.__enemies[0].root.position;
            const p = window.__player.position;
            p.x = e.x - dist; p.z = e.z;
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
          }), { n, gapTicks, dist });
        };
        const sOn = await chainRun('swWeapon=1&' + HIT_FB, 3);
        await wp.screenshot({ path: resolve(root, 'screenshots/smoke-combo-chain-sword.png') });
        if (sOn.steps.join() !== '0,0,0' || sOn.arcs.some((x) => x !== TUNING.HOLD_MOVES_WEAPONS.sword.tap.arcDeg) || !(sOn.hits > 0)) errors.push(`剣の連打が短押しの横薙ぎのくり返しにならない ${JSON.stringify(sOn)}`);
        const sOff = await chainRun(HIT_FB, 3);
        if (!(sOff.steps.length > 0 && sOff.steps.every((x) => x === 0) && sOff.arcs.every((x) => x === 360))) errors.push(`swWeapon OFF の剣が S013（段 0・1 回転）でない ${JSON.stringify(sOff)}`);
        const gOn = await chainRun('weapon=greatsword&swWeapon=1&' + HIT_FB, 2, 0, TUNING.HOLD_MOVES_WEAPONS.greatsword.tap.forward);
        if (gOn.steps.join() !== '0,0' || gOn.arcs.join() !== '0,0' || !(gOn.hits > 0)) errors.push(`大剣の連打が短押しの縦斬り（掃く角度 0）のくり返しにならない ${JSON.stringify(gOn)}`);
        const gOff = await chainRun('weapon=greatsword&swWeapon=0&' + HIT_FB, 2);
        if (!(gOff.steps.length > 0 && gOff.steps.every((x) => x === 0) && gOff.arcs.every((x) => x === 360))) errors.push(`swWeapon OFF の大剣が S013 でない ${JSON.stringify(gOff)}`);
        const sGap = await chainRun('swWeapon=1', 0, 90);
        if (sGap.steps.join() !== '0,0') errors.push(`剣で間が空いても 1 段目に戻らない ${JSON.stringify(sGap)}`);
        const tOn = await chainRun('weapon=twin&swWeapon=1', 3);
        if (tOn.steps.join() !== '0,1,2') errors.push(`swWeapon ON の二刀の連打が剣舞の 3 段にならない ${JSON.stringify(tOn)}`);
        const tOff = await chainRun('weapon=twin&swWeapon=0', 3);
        if (!tOff.steps.length || !tOff.steps.every((x) => x === 0)) errors.push(`swWeapon OFF の二刀が段でつながった ${JSON.stringify(tOff)}`);
        console.log(`smoke: PBI-40a sword steps=${sOn.steps} arcs=${sOn.arcs} ticks=${sOn.ticks} hits=${sOn.hits} | off steps=${sOff.steps} arcs=${sOff.arcs} hits=${sOff.hits}`);
        console.log(`smoke: PBI-40a greatsword steps=${gOn.steps} arcs=${gOn.arcs} ticks=${gOn.ticks} hits=${gOn.hits} | off steps=${gOff.steps} hits=${gOff.hits}; gap90 ${sGap.steps}; twin ${tOn.steps} / swWeapon=0 ${tOff.steps}`);
      }
    } finally {
      await wp.close();
    }
  }, true);
  // PBI-17a1: 鞭は Q 5 回（剣 → 大剣 → 槍 → ハンマー → 二刀 → 鞭）。しなって遅れて届く広い払い: 同じ向きの近・中・遠の敵に、遠いほど遅れて当たる。
  // 計測は swHit OFF（ヒットストップで時刻がずれない）
  T(async () => {
    const { wp, W } = await weaponPage(true);
    try {
      await wp.goto(`${pathToFileURL(html).href}?swHit=0`);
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
          const arc = (window.__T.WHIP_SWING.arcDeg * Math.PI) / 180;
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
          return { h0, s0: window.__gfl.swings, ids, lag: window.__T.WHIP_SWING.lag, dur: window.__T.WHIP_SWING.duration, r: window.__T.WHIP_SWING.radius };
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
      console.log(`smoke: PBI-17a1 whip dists ${DISTS.join('/')}m | ${fmt(r1)}`);
    } finally {
      await wp.close();
    }
  });
  // PBI-17a2: 鞭のしなりの見た目（層 swWeapon。鞭では既定 ON）。390px・固定クロックで振り始めから同じ tick（払いの 55%）で止め、
  // 根元と先端の角度差（曲がり）・先端の光・残像・hits/HUD を出す。層 OFF で S028 の仮の見た目（中ほどの角度の箱）
  T(async () => {
    const shot = async (q, file) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(whip390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(whip390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&swCamera=1${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
        const r = await pg.evaluate(() => new Promise((res) => {
          const g = window.__gfl;
          const c = window.__combat;
          if (window.__ai?.enabled) window.__ai.toggle();
          c.cancel();
          const p = window.__player.position;
          window.__player.facing = Math.PI / 2; // 画面の上向き: 右から上を通って左へ払う（縦長の画面に収まる）
          const start = Math.PI / 2 - (window.__T.WHIP_SWING.arcDeg * Math.PI) / 360;
          const a = start + Math.PI / 6; // 払い始めから 30°
          const DISTS = [1.4, 4.3]; // 根元寄り・先端寄り（先端は遅れて当たる）
          window.__enemies.forEach((e, i) => {
            const d = DISTS[i];
            if (d === undefined) e.root.position.set(p.x + 40 + i * 5, e.root.position.y, p.z + 40);
            else e.root.position.set(p.x + Math.cos(a) * d, e.root.position.y, p.z - Math.sin(a) * d);
          });
          const h0 = g.hits;
          c.tryStart(null);
          const k = Math.round(window.__T.WHIP_SWING.duration * 60 * 0.55);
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
                res({ tick: g.tick, k, on: window.__layers.isOn('swWeapon'), active: fx.active, swordVis: window.__player.sword.visible,
                  tipDist: tp ? r2(Math.hypot(tp[0] - pp.x, tp[2] - pp.z)) : -1, radius: window.__T.WHIP_SWING.radius, curve: window.__T.WHIP_VISUAL.curveVisualMul,
                  bend: r2(fx.bendDeg), rootDeg: r2(fx.rootDeg), tipDeg: r2(fx.tipDeg), glow: r2(fx.tipGlow), ghosts: fx.ghostCount, trail: g.trail,
                  pivotDeg: r2(window.__player.swordPivot.rotation.y * 180 / Math.PI), lag: window.__T.WHIP_SWING.lag,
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
            window.__layers.set('swWeapon', false);
            (window.__smokeRaf || requestAnimationFrame)(() => res({ active: window.__whipFx.active, swordVis: window.__player.sword.visible, ghosts: window.__whipFx.ghostCount }));
          }));
        }
        return r;
      } finally {
        await ctx.close();
      }
    };
    const on = await shot('', 'smoke-whip-390.png');
    const off = await shot('&swWeapon=0', 'smoke-whip-390-off.png');
    const hudOk = (o) => o.hud === `hits: ${o.hits}`;
    // PBI-17b3: 曲がりの見た目の係数 0.5 で角度差がおよそ半分。判定（tick・hits・判定半径）と先端の届く距離は変わらない
    console.log(`smoke: PBI-17b3 whip curve 1.0 bend ${on.bend}° tip ${on.tipDist}m hits ${on.hits}`);
    if (on.timeout || !on.on || !on.active || on.swordVis || !(on.bend >= 30) || !(on.glow > 0) || !(on.ghosts >= 1) || on.trail !== 0 || !(on.hits >= 1) || !hudOk(on))
      errors.push(`PBI-17a2 鞭の見た目 ON で曲がり・先端の光・残像・hits/HUD が出ない ${JSON.stringify(on)}`);
    if (!on.offNow || on.offNow.active || !on.offNow.swordVis || on.offNow.ghosts !== 0) errors.push(`PBI-17a2 振りの途中で層 OFF にしても仮の見た目に戻らない ${JSON.stringify(on.offNow)}`);
    if (off.timeout || off.on || off.active || !off.swordVis || off.ghosts !== 0 || off.tick !== on.tick || off.hits !== on.hits || !hudOk(off)) errors.push(`PBI-17a2 層 OFF で S028 の仮の見た目に戻らない/判定が変わる ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-17a2 whip 390px tick ${on.tick} (k ${on.k}) lag ${on.lag}: root ${on.rootDeg}° tip ${on.tipDeg}° bend ${on.bend}° glow ${on.glow} ghosts ${on.ghosts} trail ${on.trail} hits ${on.hits} HUD "${on.hud}" scr ${JSON.stringify(on.scr)} | midway OFF+1f ${JSON.stringify(on.offNow)} | layer OFF tick ${off.tick} pivot ${off.pivotDeg}° swordVis ${off.swordVis} ghosts ${off.ghosts} hits ${off.hits} -> screenshots/smoke-whip-390.png, smoke-whip-390-lag0.png, smoke-whip-390-off.png`);
  });
  // PBI-17b3: 鞭の絡む線と巻き付きの輪（層 swWeapon）。390px・固定クロックで長押し → 拘束した tick + 6 で止め、同じ tick でスクショと数値:
  // 線の端（敵側）と対象の敵の x/z の差・輪の数・手元側の端と武器の回転軸の差。層 OFF なら線なし・引き寄せ/ヒット数/HUD は同じ
  T(async () => {
    const shot = async (q, file) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(tether390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(tether390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&swCamera=1${q}`);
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
          let armed = false; let lineSeen = false;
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
                res({ tick: g.tick, on: window.__layers.isOn('swWeapon'), active: t.active, rings: t.ringCount, pulling: !!c.bindTarget,
                  endErr: ends ? r2(Math.hypot(ends.to[0] - tgt.x, ends.to[2] - tgt.z)) : -1, handErr: ends ? r2(Math.hypot(ends.from[0] - piv.x, ends.from[1] - piv.y, ends.from[2] - piv.z)) : -1,
                  end: ends ? ends.to.map(r2) : null, enemy: [r2(tgt.x), r2(tgt.z)], scr: ends ? { hand: scr(ends.from), end: scr(ends.to) } : null,
                  dist: r2(Math.hypot(tgt.x - window.__player.position.x, tgt.z - window.__player.position.z)),
                  hits: g.hits - h0.hits, binds: c.binds - h0.binds, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '' });
              }));
              return;
            }
            if (window.__whipTether.active) lineSeen = true;
            if (n++ > 600) return res({ timeout: true, on: window.__layers.isOn('swWeapon'), lineSeen, binds: c.binds - h0.binds, swings: g.swings });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), h0);
        if (file) await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        if (r.active) {
          // 止めたまま層を OFF → 1 フレーム進めてから読む: 線と輪が消える
          r.offNow = await pg.evaluate(() => new Promise((res) => {
            window.__layers.set('swWeapon', false);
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
    const off = await shot('&swWeapon=0', 'smoke-whip-tether-390-off.png');
    const hudOk = (o) => o.hud === `hits: ${o.hits}`;
    if (on.timeout || !on.on || !on.active || !on.pulling || on.rings < 1 || !(on.endErr >= 0 && on.endErr <= 0.01) || !(on.handErr >= 0 && on.handErr <= 0.01) || on.binds !== 1 || on.hits !== 1 || !hudOk(on))
      errors.push(`PBI-17b3 引き寄せ中に線と巻き付きが出ない/線の端が敵とずれる ${JSON.stringify(on)}`);
    if (!on.offNow || on.offNow.active || on.offNow.rings !== 0) errors.push(`PBI-17b3 引き寄せ中に層 OFF にしても線が消えない ${JSON.stringify(on.offNow)}`);
    // OFF は長押しでも払いだけ（拘束なし）: 600 フレーム待っても拘束が起きず、線も出ない
    if (!off.timeout || off.on || off.lineSeen || off.binds !== 0 || !(off.swings >= 1)) errors.push(`PBI-17b3 層 OFF で拘束・線が出る/払いが出ない ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-17b3 whip tether 390px tick ${on.tick}: active ${on.active} rings ${on.rings} end ${JSON.stringify(on.end)} enemy ${JSON.stringify(on.enemy)} endErr ${on.endErr}m handErr ${on.handErr}m dist ${on.dist}m scr ${JSON.stringify(on.scr)} binds ${on.binds} hits ${on.hits} HUD "${on.hud}" | midway OFF+1f ${JSON.stringify(on.offNow)} | layer OFF binds ${off.binds} line ${off.lineSeen} -> screenshots/smoke-whip-tether-390.png, smoke-whip-tether-390-off.png`);
  });
  // PBI-18a: 魔法連射（層 swWeapon。魔法では既定 ON）。Q 6 回で魔法。前方 5m の敵 1 体へ、溜め短（4 tick）/溜め切り（90 tick）で押して離し、
  // 弾数・連射時間（1 発目から最後の発までの tick）・間隔を出す。着弾ごと（毎 tick）に hits・hitStreak の増分が着弾数と一致し、HUD が hits と一致するかを見る。
  // 層 OFF = 1 押し 1 発（溜めなし）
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
          if (now.h - prev.h !== k || (k > 0 && window.__layers.isOn('swWeapon') && now.hs - prev.hs !== k) || hud !== `hits: ${g.hits}`) log.bad.push({ tick: g.tick, k, dh: now.h - prev.h, dhs: now.hs - prev.hs, hud });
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
        return { layer: window.__layers.isOn('swWeapon'), charge: +charge.toFixed(3), ratio: +(b.ratio ?? 0).toFixed(3), count: b.count, burst: +(b.burst ?? 0).toFixed(3), interval: +(b.interval ?? 0).toFixed(3),
          fired: m.fired - st.f0, bolts: m.hits - st.mh0, hits: g.hits - st.h0, hs: log.hsSum, swings: g.swings - st.s0,
          fireTicks: log.lastFire - log.firstFire, hitTicks: log.hitTicks, bad: log.bad.slice(0, 3), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits };
      }, [st, charge]);
    };
    const fmt = (x) => `n=${x.count} fired=${x.fired} burst=${x.burst}s(${x.fireTicks}t) iv=${x.interval}s r=${x.ratio} hits=${x.hits} hs=${x.hs} HUD="${x.hud}"`;
    const okRun = (x) => x.fired === x.count && x.bolts === x.fired && x.hits === x.fired && x.hs === (x.layer ? x.fired : 0) && x.bad.length === 0 && x.hud === `hits: ${x.gh}` && x.swings === 1;
    try {
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&swWeapon=1`);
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
      // 層 OFF = 1 押し 1 発（溜めなし）。URL でも層トグルでも
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&swWeapon=0&weapon=magic`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
      const off = await run(90);
      if (off.layer || off.count !== 1 || off.charge !== 0 || !okRun(off)) errors.push(`PBI-18a 層 swWeapon OFF で 1 押し 1 発に戻らない ${fmt(off)} charge=${off.charge}`);
      console.log(`smoke: PBI-18a magic short(4t) ${fmt(short)} | long(90t) ${fmt(long)} | swWeapon=0 ${fmt(off)} -> screenshots/smoke-magic.png`);
    } finally {
      await wp.close();
    }
  });
  // PBI-18c: 魔法連射の狙い（MAGIC_RAPID.aimMode。既定 0 = 毎発プレイヤーの向き）。向き 0 のまま、横 30°・5m の敵 1 体へ溜め切り（90 tick）で連射し、
  // 狙い（既定 = 向き）の着弾数を、横 30° の敵と正面の敵で出す。
  // 着弾ごとに hits・hitStreak・HUD が一致するか、既定 URL が weapon=magic のみかを見る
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
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&swWeapon=1&weapon=magic${q}`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
    };
    try {
      await open('');
      const off30 = await run(30);
      const off0 = await run(0);
      // 既定 URL
      await wp.goto(`${pathToFileURL(html).href}?weapon=magic`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'magic', null, { timeout: 3000 }).catch(() => {});
      const defQ = await wp.evaluate(() => window.__urlState.query());
      const all = [off30, off0];
      if (!all.every(ok)) errors.push(`PBI-18c 着弾ごとに hits・hitStreak・HUD が一致しない/体の向きが変わる ${JSON.stringify(all)}`);
      if (off30.aimed !== 0 || off0.aimed !== 0 || !(off0.hits > off30.hits)) errors.push(`PBI-18c 既定（向き）の弾が敵へ寄る/正面の敵に当たらない 30deg ${fmt(off30)} front ${fmt(off0)}`);
      if (defQ !== 'weapon=magic') errors.push(`PBI-18c 既定 URL に触っていない値が出る q=${defQ}`);
      console.log(`smoke: PBI-18c magic aim 30deg OFF(default) ${fmt(off30)} | front ${fmt(off0)} | default q="${defQ}"`);
    } finally {
      await wp.close();
    }
  });
  // PBI-28a1: 爆発の範囲攻撃（層 swWeapon）。tick 送り（smokeHold）。前方 4m の直撃 1 体 + 横 1.5m / 2.5m の 2 体 + 半径外（横 3.6m）の 1 体へ魔法 1 発（連射は 1 発目で打ち切る）・弓 1 本。
  // 炸裂の中心からの距離と 1 体ごとのダメージを出す: 近い順に大きく、式（中心 power → 端 edgeRatio）どおり、半径外は 0。毎 tick の hits と HUD が一致。
  // 層 OFF は直撃 1 体だけで見た目も出ない。剣では炸裂しない
  // PBI-28a2: 爆風の遅れと外向きの押し。炸裂からの命中 tick（ヒットストップで止まった step を除く）が ceil(距離 / 速さ) の近い順、
  // 当たった後に動いた向きと「着弾点 → 敵」の内積（out）・「プレイヤー → 敵」の内積（pl）。待ちの途中の割り込み（mid）も見る
  // PBI-28b: 爆発の見た目。見た目を外した実行（noFx）と毎 tick の hits・全敵の位置が同じ。予兆は弾の飛行中だけ出て着弾点と一致し、
  // 輪の半径は毎 tick 爆風の front と同じ（遅れなしの炸裂は ringSpeed）。12 連続の炸裂でも maxBursts 組まで、終われば全部消える。390px で予兆→炸裂→爆風を撮る
  T(async () => {
    const { wp } = await weaponPage(true);
    await lightDraw(wp);
    // 魔法の連射を 1 発目で打ち切る（1 発の炸裂だけを見る）
    await wp.addInitScript(() => { window.__one = () => { const m = window.__magic; const fire = m.onFire; m.onFire = () => { fire(); m.cancel(); }; }; });
    const run = async (q, holdTicks, mid = '', dist = 4) => {
      await wp.goto(`${pathToFileURL(html).href}?softAim=0&${HIT_RE}${q}`); await noDefeat(wp);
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
        window.__one();
        // 片方だけ外した比べる相手: 見た目なし / 爆風の押しなし / 弓の着弾の押しなし
        const without = {
          noFx: () => { window.__blast.onBurst = () => {}; fx.update = () => {}; },
          noBlastPush: () => { window.__blast.push = () => {}; Object.defineProperty(window.__blast, 'directPush', { get: () => null }); },
          noImpact: () => { window.__bow.onImpact = () => {}; },
        };
        without[mid]?.();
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
          layerOff: () => window.__layers.set('swWeapon', false), gone: () => window.__combat.enemies.splice(0, 1),
        };
        let acted = !acts[mid];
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
        const log = window.__blastLog; const g = window.__gfl; const B = window.__T.BLAST;
        const hits = [...log.hits].sort((a, b) => a.d - b.d);
        return { on: window.__layers.isOn('swWeapon'), burst: log.burst, left: window.__blast.waves.length, weapon: g.weapon, dirs: log.dirs().filter(Boolean).sort((a, b) => a.d - b.d), hits, ticks: new Set(log.hits.map((h) => h.tick)).size, bad: log.bad.slice(0, 3), sig: log.sig.join(';'), gh: g.hits, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '',
          fx: log.fx, fxShown: window.__blastFx.shown, fxLeft: window.__blastFx.visible, blasts: window.__blast.count, base: g.weapon === 'bow' ? window.__bow.lastShot?.damage : window.__magic.damage, R: B.radius, P: B.power, E: B.edgeRatio, C: B.curve, q: window.__urlState.query() };
      });
    };
    const fmt = (x) => `base=${x.base} blasts=${x.blasts} [${x.hits.map((h) => `${h.id}${h.d < 0 ? '' : ` ${h.d.toFixed(2)}m`} dmg=${h.dmg}`).join(', ')}] hits=${x.gh} HUD="${x.hud}"`;
    const want = (x, d) => Math.max(1, Math.round(x.base * x.P * (x.E + (1 - x.E) * (1 - d / x.R) ** x.C)));
    const okOn = (x, ids) => x.on && x.blasts === 1 && x.bad.length === 0 && x.hits.map((h) => h.id).join() === ids && x.hits.every((h, i) => h.target === h.id && h.d <= x.R && h.dmg === want(x, h.d) && (i === 0 || h.dmg < x.hits[i - 1].dmg)) && x.gh === x.hits.length && x.hud === `hits: ${x.gh}`;
    const okOff = (x) => !x.on && x.blasts === 0 && x.bad.length === 0 && x.gh === 1 && x.hits.length === 1 && x.hits[0].id === 'enemy-2' && x.hits[0].dmg === x.base && x.hud === 'hits: 1' && !x.fx.length && !x.fxShown;
    try {
      const mOff = await run('&weapon=magic&swWeapon=0', 2);
      const bOff = await run('&weapon=bow&swWeapon=0', 80);
      const wv = await run('&weapon=magic', 2);
      const wBow = await run('&weapon=bow', 80);
      const sOn = await run('&weapon=sword&swWeapon=1', 2);
      const all3 = 'enemy-2,enemy-3,enemy-0';
      if (!okOn(wv, all3) || !okOn(wBow, all3)) errors.push(`PBI-28a1 爆発のダメージが近い順でない/式と違う/半径外に当たる/hits・HUD 不一致 magic ${fmt(wv)} bow ${fmt(wBow)} ${JSON.stringify([wv.bad, wBow.bad])}`);
      if (!okOff(mOff) || !okOff(bOff)) errors.push(`PBI-28a1 層 swWeapon OFF で直撃 1 体だけに戻らない/見た目が出る magic ${fmt(mOff)} bow ${fmt(bOff)}`);
      if (!sOn.on || sOn.blasts !== 0 || sOn.fxShown || sOn.gh < 1) errors.push(`PBI-28a1 剣で炸裂する blasts ${sOn.blasts} hits ${sOn.gh}`);
      console.log(`smoke: PBI-28a1 blast magic ON ${fmt(wv)} | OFF ${fmt(mOff)} | bow(80t) ON ${fmt(wBow)} | OFF ${fmt(bOff)} | sword blasts=${sOn.blasts} hits=${sOn.gh}`);
      // PBI-28a2
      const midRun = {};
      for (const m of ['stop', 'weapon', 'layerOff', 'gone']) midRun[m] = await run('&weapon=magic', 2, m);
      const fd = (x) => x.dirs.map((v) => `${v.id} ${v.d.toFixed(2)}m +${v.wait}t${v.stop ? `(stop ${v.stop})` : ''} out=${v.out.toFixed(2)} pl=${v.pl.toFixed(2)} moved=${v.moved.toFixed(2)}`).join(', ');
      const due = (x, i) => (i === 0 || !x.burst.speed ? 0 : Math.ceil((x.dirs[i].d / x.burst.speed) * 60));
      const hitsOk = (x, ids = all3) => x.bad.length === 0 && x.left === 0 && x.blasts === 1 && x.dirs.map((v) => v.id).join() === ids && x.gh === x.hits.length && x.hud === `hits: ${x.gh}` && x.hits.every((h) => h.dmg === want(x, h.d));
      const timed = (x) => x.dirs.every((v, i) => v.wait === due(x, i) && (i === 0 || !x.burst.speed || v.wait > x.dirs[i - 1].wait));
      const outward = (x) => x.dirs.slice(1).every((v) => v.out > 0.99 && v.pl < 0.95); // 先頭 = 直撃（中心付近は弾の向き）
      const forward = (x) => x.dirs[0].pl > 0.99;
      if (!hitsOk(wv) || !timed(wv) || !outward(wv) || !forward(wv) || wv.burst.speed !== 12 || wv.burst.radius !== 3) errors.push(`PBI-28a2 爆風が近い順に遅れて届かない/外向きに押さない/hits・HUD 不一致 ${fd(wv)} ${JSON.stringify([wv.burst, wv.bad, wv.left])}`);
      if (!hitsOk(wBow) || !timed(wBow) || !outward(wBow) || !forward(wBow)) errors.push(`PBI-28a2 弓で爆風が近い順に遅れて届かない/外向きに押さない ${fd(wBow)} ${JSON.stringify([wBow.burst, wBow.bad, wBow.left])}`);
      const { stop, weapon, layerOff, gone } = midRun;
      if (!hitsOk(stop) || !timed(stop) || stop.dirs.slice(1).some((v, i) => v.stop !== wv.dirs[i + 1].stop + 10)) errors.push(`PBI-28a2 ヒットストップ中に爆風が止まらない ${fd(stop)}`);
      const same = (a, b) => JSON.stringify(a.dirs) === JSON.stringify(b.dirs);
      if (!hitsOk({ ...weapon, base: wv.base }) || !same(weapon, wv) || weapon.weapon === 'magic') errors.push(`PBI-28a2 待ちの間の武器切替で命中が変わる weapon=${weapon.weapon} ${fd(weapon)} ${JSON.stringify(weapon.bad)}`);
      if (!hitsOk(layerOff, 'enemy-2') || !hitsOk(gone, 'enemy-2,enemy-3')) errors.push(`PBI-28a2 待ちの間の層 swWeapon OFF/敵の消滅で残りが消えない layerOff ${fd(layerOff)} gone ${fd(gone)}`);
      console.log(`smoke: PBI-28a2 wave magic ${fd(wv)} hits=${wv.gh} HUD="${wv.hud}" | bow(80t) ${fd(wBow)}`);
      console.log(`smoke: PBI-28a2 wave mid(+2t) hitStop10 ${fd(stop)} | weapon->${weapon.weapon} ${fd(weapon)} | layerOff ${fd(layerOff)} | gone ${fd(gone)}`);
      // PBI-66: 弓の直撃の押しは着弾の押し（BOW_FX.impact）と爆風の遠くへ動く方。近い着弾は周囲の敵以上、遠い着弾は爆風の押しなしと同じ。片方の押しを外した実行（noBlastPush / noImpact）と比べる
      const mv = (x, id) => x.dirs.find((v) => v.id === id)?.moved ?? -1;
      const around = (x) => Math.max(...x.dirs.filter((v) => v.id !== 'enemy-2').map((v) => v.moved));
      const bNear = await run('&weapon=bow', 80, 'noBlastPush');
      const bFar = await run('&weapon=bow', 80, '', 9.5);
      const bFarOff = await run('&weapon=bow', 80, 'noBlastPush', 9.5);
      const bNoImpact = await run('&weapon=bow', 80, 'noImpact');
      const eq = (a, b) => Math.abs(a - b) < 1e-6;
      const d66 = [wBow, bNear, bFar, bFarOff, bNoImpact].map((x) => [mv(x, 'enemy-2'), around(x)]);
      if (![bFar, bNoImpact].every((x) => hitsOk(x)) || !hitsOk(bFarOff) || d66[0][0] < d66[0][1] - 1e-6 || !(d66[0][0] > d66[1][0] + 0.1) || !(d66[2][0] > d66[0][0]) || !eq(d66[2][0], d66[3][0]) || !eq(d66[4][0], d66[0][0]))
        errors.push(`PBI-66 弓の直撃の押しが着弾の押しと爆風の大きい方にならない ${JSON.stringify(d66)} hits ${[wBow, bNear, bFar, bFarOff, bNoImpact].map((x) => x.gh)}`);
      const f66 = (i) => `${d66[i][0].toFixed(3)}/${d66[i][1].toFixed(3)}m`;
      console.log(`smoke: PBI-66 bow 直撃/周囲の移動 4m ${f66(0)} (爆風の押しなし ${f66(1)}, 着弾の押しなし ${f66(4)}) | 9.5m ${f66(2)} (爆風の押しなし ${f66(3)}) | hits ${[wBow, bNear, bFar, bFarOff, bNoImpact].map((x) => x.gh).join('/')}`);
      // PBI-28b
      const nWave = await run('&weapon=magic', 2, 'noFx');
      const nBow = await run('&weapon=bow', 80, 'noFx');
      const fxOk = (x, off) => {
        const marks = x.fx.filter((f) => f.mark); const bursts = x.fx.filter((f) => f.front !== undefined); const spread = bursts.filter((f) => f.front > 0 && f.front < x.burst.radius);
        return x.sig === off.sig && !off.fxShown && x.fxShown === 1 && !x.fxLeft.cores && !x.fxLeft.rings && !x.fxLeft.marks && marks.length > 3 && marks.every((f) => f.front === undefined && Math.hypot(f.mark[0] - x.burst.x, f.mark[1] - x.burst.z) < 0.01)
          && bursts[0].cores === 1 && bursts[0].rings === 0 && spread.length > 3 && spread.every((f) => Math.abs(f.front - f.wave) < 1e-6) && Math.max(...bursts.map((f) => f.front)) === x.burst.radius;
      };
      const fxf = (x, off) => `same=${x.sig === off.sig} marks=${x.fx.filter((f) => f.mark).length}t bursts=${x.fx.filter((f) => f.front !== undefined).length}t front=[${x.fx.filter((f) => f.front > 0).slice(0, 4).map((f) => f.front.toFixed(2)).join()}..] left=${Object.values(x.fxLeft).join('/')}`;
      if (!fxOk(wv, nWave) || !fxOk(wBow, nBow)) errors.push(`PBI-28b 見た目が挙動を変える/予兆が着弾点とずれる/輪が爆風と合わない/消え残る magic ${fxf(wv, nWave)} bow ${fxf(wBow, nBow)}`);
      await wp.setViewportSize({ width: 390, height: 844 });
      await wp.goto(`${pathToFileURL(html).href}?softAim=0&${HIT_RE}&weapon=magic`);
      await wp.evaluate(() => {
        window.__one();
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
      const still = await wp.evaluate(() => window.__blastFx.active.map((b) => [b.age, b.front]));
      await wp.waitTicks(60); const after = await seen();
      await crowd(3); await wp.waitTicks(3);
      await wp.evaluate(() => window.__layers.set('swWeapon', false)); await wp.waitTicks(1);
      const off = await seen();
      if (cap !== 6 || during !== '6/6/0' || after !== '0/0/0' || off !== '0/0/0') errors.push(`PBI-28b 炸裂の上限・片付けがおかしい cap=${cap} during=${during} after=${after} off=${off}`);
      if (!still.length || still.some(([age, front]) => !(age > 0) || Math.abs(front - Math.min(3, TUNING.BLAST.visual.ringSpeed * age)) > 1e-6)) errors.push(`PBI-28b 遅れなしの輪が ringSpeed で広がらない ${JSON.stringify(still)}`);
      console.log(`smoke: PBI-28b blastFx magic ${fxf(wv, nWave)} | bow ${fxf(wBow, nBow)} | 12 bursts cap=${cap} during=${during} after=${after} layerOff=${off} -> screenshots/smoke-blast-{telegraph,burst,ring}-390.png`);
    } finally {
      await wp.close();
    }
  });
  // PBI-26a: 弓（層 swWeapon。弓では既定 ON）。Q 7 回で弓。前方 dist m の敵 1 体へ、押し続け holdTicks tick → 離して 1 本放ち、
  // 溜めの割合・届く距離・速さ・ダメージ・着弾数を出す。溜め切りで 10m 先に当たり、早離し（4 tick）は届かない。着弾の tick に hits・hitStreak の増分と HUD が一致するか。
  // 層 OFF（URL swWeapon=0。連続ヒットの段も数えない）= 押した瞬間に溜めなしの即射。既定 URL は weapon=bow のみ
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
          if (now.h - prev.h !== k || (k > 0 && window.__layers.isOn('swWeapon') && now.hs - prev.hs !== k) || hud !== `hits: ${g.hits}`) log.bad.push({ tick: g.tick, k, dh: now.h - prev.h, hud });
          prev = now;
          return true;
        });
        return { f0: b.fired, bh0: b.hits, h0: g.hits, s0: g.swings, ex: p.x + dist, ez: p.z };
      }, dist);
      await wp.keyboard.down('Space');
      await wp.waitTicks(holdTicks);
      const charge = await wp.evaluate(() => window.__gfl.charge);
      await wp.keyboard.up('Space');
      // PBI-26b: 着弾のヒットストップが終わるまで待つ（止まっている間の押下は明けまで届かず、次の 1 本を数え損ねる）
      await wp.waitForFunction(() => !window.__bow.busy && window.__bow.activeBolts === 0 && !window.__hitStop.active, null, { timeout: 6000 }).catch(() => {});
      return wp.evaluate(([st, charge]) => {
        const b = window.__bow;
        const g = window.__gfl;
        const log = window.__bowLog;
        window.__bowLog = null;
        const s = b.lastShot ?? {};
        return { layer: window.__layers.isOn('swWeapon'), charge: +charge.toFixed(3), ratio: +(s.ratio ?? -1).toFixed(3), range: +(s.range ?? 0).toFixed(2), speed: +(s.speed ?? 0).toFixed(1), dmg: s.damage, lastDmg: g.lastHitDamage, blastD: window.__blast.last ? Math.hypot(st.ex - window.__blast.last.x, st.ez - window.__blast.last.z) : -1,
          fired: b.fired - st.f0, arrows: b.hits - st.bh0, hits: g.hits - st.h0, hs: log.hsSum, swings: g.swings - st.s0, bad: log.bad.slice(0, 3), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits };
      }, [st, charge]);
    };
    const fmt = (x) => `r=${x.ratio} range=${x.range}m v=${x.speed} dmg=${x.dmg} fired=${x.fired} hits=${x.hits} HUD="${x.hud}"`;
    const ok = (x) => x.fired === 1 && x.arrows === x.hits && x.hs === (x.layer ? x.hits : 0) && x.bad.length === 0 && x.hud === `hits: ${x.gh}` && x.swings === 1;
    try {
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&swWeapon=1`);
      await wp.waitForTimeout(300);
      for (let i = 0; i < 7; i++) await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const wk = await W();
      if (wk.id !== 'bow' || !wk.label.includes('弓') || new URLSearchParams(wk.q).get('weapon') !== 'bow') errors.push(`PBI-26a Q 7 回で弓にならない ${JSON.stringify(wk)}`);
      const full10 = await run(10, 70);
      const early10 = await run(10, 4);
      const early5 = await run(5, 4);
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&swWeapon=0&weapon=bow`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'bow', null, { timeout: 3000 }).catch(() => {});
      const off10 = await run(10, 70);
      const off5 = await run(5, 70);
      await wp.goto(`${pathToFileURL(html).href}?weapon=bow`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'bow', null, { timeout: 3000 }).catch(() => {});
      const defQ = await wp.evaluate(() => window.__urlState.query());
      const all = [full10, early10, early5, off10, off5];
      if (!all.every(ok)) errors.push(`PBI-26a 1 押し 1 本・着弾ごとに hits・hitStreak・HUD が一致しない ${JSON.stringify(all)}`);
      // 直撃のダメージは、矢 1 本のダメージに着弾点からの距離の減衰を掛けた爆発の値（BLAST。PBI-73d2a1 で swWeapon に入った）
      const X = TUNING.BLAST;
      const blastDmg = Math.max(1, Math.round(full10.dmg * X.power * (X.edgeRatio + (1 - X.edgeRatio) * (1 - full10.blastD / X.radius) ** X.curve)));
      if (!(full10.blastD >= 0 && full10.layer && full10.ratio === 1 && full10.charge === 1 && full10.hits === 1 && full10.lastDmg === blastDmg)) errors.push(`PBI-26a 溜め切りで 10m 先の敵に当たらない ${fmt(full10)} lastDmg=${full10.lastDmg} want=${blastDmg}`);
      if (!(early10.hits === 0 && early10.ratio < 1 && early10.range < full10.range && early10.speed < full10.speed && early10.dmg < full10.dmg && early5.hits === 1)) errors.push(`PBI-26a 早離しが 10m に届く/近くに当たらない/溜めで伸びない early10 ${fmt(early10)} early5 ${fmt(early5)}`);
      if (!(!off10.layer && off10.ratio === 0 && off10.charge === 0 && off10.hits === 0 && off5.hits === 1)) errors.push(`PBI-26a 層 swWeapon OFF で溜めなしの即射にならない off10 ${fmt(off10)} off5 ${fmt(off5)}`);
      if (defQ !== 'weapon=bow') errors.push(`PBI-26a 既定 URL に触っていない値が出る q=${defQ}`);
      console.log(`smoke: PBI-26a bow full(70t)@10m ${fmt(full10)} | early(4t)@10m ${fmt(early10)} | early(4t)@5m ${fmt(early5)} | swWeapon=0 @10m ${fmt(off10)} @5m ${fmt(off5)} | default q="${defQ}"`);
      // PBI-26c（PBI-73c3b で既定値の検査に）: 途中の溜め（40 tick）の矢は、溜めの割合で射程・速さ・ダメージが最小〜最大の間になり、15m 先には届かない。溜め切り = 最大、早離し・即射は最小側
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&swWeapon=1&weapon=bow`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'bow', null, { timeout: 3000 }).catch(() => {});
      const base15 = await run(15, 40);
      const B = TUNING.BOW_SHOT;
      const at = (lo, hi, r) => lo + (hi - lo) * r;
      const shotOk = (x, r) => Math.abs(x.ratio - r) < 1e-3 && Math.abs(x.range - at(B.minRange, B.maxRange, r)) < 0.01 && Math.abs(x.speed - at(B.minSpeed, B.maxSpeed, r)) < 0.1 && x.dmg === Math.round(at(B.minDamage, B.maxDamage, r) * B.damageMul);
      if (!ok(base15) || base15.hits !== 0) errors.push(`PBI-26c 40 tick の溜めで 1 本出ない/15m 先に届いた ${JSON.stringify(base15)}`);
      const wants = [[full10, 1], [base15, 40 / 60 / B.drawTime], [early10, 4 / 60 / B.drawTime], [off10, B.offRatio]];
      if (!wants.every(([x, r]) => shotOk(x, r))) errors.push(`PBI-26c 溜めの割合どおりの射程・速さ・ダメージにならない ${wants.map(([x, r]) => `want r=${r.toFixed(3)} ${fmt(x)}`).join(' | ')}`);
      console.log(`smoke: PBI-26c bow 40t@15m ${fmt(base15)}`);
    } finally {
      await wp.close();
    }
  });
  // PBI-27a: レーザー（層 swWeapon。レーザーでは既定 ON）。Q 8 回でレーザー。横並び 3 体（前方 5m、横 ±3.5m = 向き -35°/0°/+35°）を、
  // 向き -60° で照射を始めてから上キーを 2 tick 押して +90° へ 1.5s（90 tick）で薙ぎ、敵ごとの当たり tick・角度を出す（毎 tick で hits・hitStreak の増分と HUD が一致するか）。
  // 向きを変えなければ 1 体にヒット間隔ごと、早離し（24 tick）で照射が止まる、薙ぐ速さは既定の旋回速度（LASER_SWEEP.turnSpeedDeg）どおり、層 OFF = 単発の直線弾（手前の 1 体だけ。hitStreak の段も同じ層なので 0）。既定 URL は weapon=laser のみ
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
          if (now.h - prev.h !== k || (k > 0 && now.hs - prev.hs !== (window.__layers.isOn('swWeapon') ? k : 0)) || hud !== `hits: ${g.hits}`) log.bad.push({ tick: g.tick, k, dh: now.h - prev.h, hud });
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
        return { layer: window.__layers.isOn('swWeapon'), fired: l.fired - st.f0, beam: l.hits - st.lh0, hits: g.hits - st.h0, hs: log.hsSum, swings: g.swings - st.s0, fireTicks: log.fire, seq: log.seq, ids: log.seq.map((s) => s.id).join(),
          bad: log.bad.slice(0, 3), hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', gh: g.hits };
      }, st);
    };
    const fmt = (x) => `[${x.seq.map((s) => `e${s.id}@${s.tick}t/${s.deg}deg`).join(' ')}] fire=${x.fireTicks}t hits=${x.hits} hs=${x.hs} HUD="${x.hud}"`;
    const ok = (x) => x.fired === 1 && x.swings === 1 && x.beam === x.hits && x.hs === (x.layer ? x.hits : 0) && x.seq.length === x.hits && x.bad.length === 0 && x.hud === `hits: ${x.gh}`;
    const open = async (q) => {
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&weapon=laser${q}`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 }).catch(() => {});
      return new URLSearchParams(await wp.evaluate(() => window.__urlState.query()));
    };
    const row = { at: [[5, 3.5], [5, 0], [5, -3.5]], from: -60, turn: true, holdTicks: 110 };
    const line = { at: [[4, 0], [6, 0]], from: 0, turn: false, holdTicks: 110 };
    try {
      await wp.goto(`${pathToFileURL(html).href}?swHit=0&softAim=0&swWeapon=1`);
      await wp.waitForTimeout(300);
      for (let i = 0; i < 8; i++) await wp.keyboard.press('KeyQ');
      await wp.waitForTimeout(100);
      const wk = await W();
      if (wk.id !== 'laser' || !wk.label.includes('レーザー') || new URLSearchParams(wk.q).get('weapon') !== 'laser') errors.push(`PBI-27a Q 8 回でレーザーにならない ${JSON.stringify(wk)}`);
      const sweep = await run({ ...row, shot: 40 });
      const dwell = await run({ ...line, at: [[4, 0]] });
      const early = await run({ ...line, at: [[4, 0]], holdTicks: 24 });
      await open('&swWeapon=0');
      const off = await run(line);
      const offRow = await run(row);
      await wp.goto(`${pathToFileURL(html).href}?weapon=laser`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 }).catch(() => {});
      const defQ = await wp.evaluate(() => window.__urlState.query());
      const all = [sweep, dwell, early, off, offRow];
      if (!all.every(ok)) errors.push(`PBI-27a 当たりごとに hits・hitStreak・HUD が一致しない ${JSON.stringify(all)}`);
      if (!(sweep.layer && sweep.ids === '0,1,2' && sweep.fireTicks === 90)) errors.push(`PBI-27a 1.5s の薙ぎで横並び 3 体に順に当たらない ${fmt(sweep)}`);
      if (!(dwell.hits === 6 && dwell.fireTicks === 90 && early.hits === 2 && early.fireTicks < dwell.fireTicks)) errors.push(`PBI-27a ヒット間隔・早離しの停止が効かない dwell ${fmt(dwell)} early ${fmt(early)}`);
      const [first, last] = [sweep.seq[0], sweep.seq[sweep.seq.length - 1]];
      const swept = last ? last.deg - first.deg : 0;
      const wantDeg = last ? ((last.tick - first.tick) / 60) * TUNING.LASER_SWEEP.turnSpeedDeg : 0;
      if (!(swept > 0 && Math.abs(swept - wantDeg) <= 1.5)) errors.push(`PBI-27a 薙ぐ速さが旋回速度 ${TUNING.LASER_SWEEP.turnSpeedDeg}°/s と違う 角度 ${swept} want ${wantDeg.toFixed(1)} ${fmt(sweep)}`); // 角度は 1° に丸めた値の差
      if (!(!off.layer && off.ids === '0' && off.fireTicks === 0 && offRow.hits === 0)) errors.push(`PBI-27a 層 swWeapon OFF で単発の直線弾にならない line ${fmt(off)} row ${fmt(offRow)}`);
      if (defQ !== 'weapon=laser') errors.push(`PBI-27a 既定 URL に触っていない値が出る q=${defQ}`);
      console.log(`smoke: PBI-27a laser sweep 3 in a row ${fmt(sweep)} | no turn ${fmt(dwell)} | early(24t) ${fmt(early)} | 1〜3 体目 ${swept}°（want ${wantDeg.toFixed(1)}°） | swWeapon=0 line(4m,6m) ${fmt(off)} row ${fmt(offRow)} | default q="${defQ}" -> screenshots/smoke-laser.png`);
    } finally {
      await wp.close();
    }
  });
  // PBI-27b: レーザーの当たりの手応え（層 swWeapon。レーザーでは既定 ON）。390px・tick 送り。向き 40° から上（90°）へ薙ぎ、60°・90° の敵 2 体に当たり、130° の敵には当たらない。
  // 当たりごとの止め step（当たった tick から stoppedSteps が増えた分）・1 照射の合計と上限・火花を出し、手応えの処理をページの中で外した時（plain）と当たりの順・止めを除いた tick・角度が一致するか。層 OFF（直線弾）は当たっても止め・火花が 0 か。
  // swWeapon=1 を URL で明示して照射中に Q で切り替え → その後 60 tick 押し続けても hits が増えず、照射が止まるか（切り替えない時は増える）
  T(async () => {
    const withPage = async (q, fn) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(laser390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(laser390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=laser&softAim=0&swHit=0&swCamera=1${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 });
        return await fn(pg);
      } finally {
        await ctx.close();
      }
    };
    /** 敵を [向き(度), 距離(m)] に置き、当たりの記録を始める */
    const setup = (pg, from, at, plain = false) => pg.evaluate(({ from, at, plain }) => {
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
        if (!plain) fx(h);
        log.seq.push({ id: h.enemy.id.replace('enemy-', ''), tick: g.tick - log.t0, sim: g.tick - log.t0 - (g.stoppedSteps - log.s0), deg: Math.round(l.angle / rad), s0: g.stoppedSteps });
      };
    }, { from, at, plain });
    const run = (q, { file = null, plain = false, at = [[60, 4], [90, 5], [130, 4]] } = {}) => withPage(q, async (pg) => {
      await setup(pg, 40, at, plain);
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
        return { layer: window.__layers.isOn('swWeapon'), impact, seq, total: g.stoppedSteps - log.s0, beamStops: fx.beamStops, sparks: fx.sparksEmitted, hits: g.hits - log.h0, gh: g.hits, busy: window.__laser.busy,
          max: window.__T.LASER_FX.impact.maxStopPerBeam, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', q: window.__urlState.query() };
      }, impact);
    });
    const fmt = (x) => `[${x.seq.map((s) => `e${s.id}@${s.tick}t/${s.deg}deg+${s.stop}`).join(' ')}] stops=${x.total}/${x.max} sparks=${x.sparks} hits=${x.hits} HUD="${x.hud}"`;
    const simSeq = (x) => x.seq.map((s) => `${s.id}@${s.sim}/${s.deg}`).join();
    const on = await run('', { file: 'smoke-laser-390-impact.png' });
    const plain = await run('', { plain: true });
    const off = await run('&swWeapon=0', { file: 'smoke-laser-390-impact-off.png', at: [[40, 4]] });
    const ids = new Set(on.seq.map((s) => s.id));
    if (!(on.layer && on.seq[0]?.stop > 0 && on.total > 0 && on.total <= on.max && on.total === on.beamStops && on.sparks > 0 && on.impact.sparks > 0)) errors.push(`PBI-27b 当たりで小さな止め・火花が出ない/上限を超える ${JSON.stringify(on.impact)} ${fmt(on)}`);
    if (!(ids.has('0') && ids.has('1') && !ids.has('2'))) errors.push(`PBI-27b 薙ぎでなぞった敵だけに当たらない ${fmt(on)}`);
    if (off.layer || off.hits !== 1 || off.total !== 0 || off.sparks !== 0 || off.impact.sparks !== 0) errors.push(`PBI-27b 層 swWeapon OFF で弾が当たらない/止め・火花が残る ${fmt(off)}`);
    if (plain.total !== 0 || plain.sparks !== 0 || simSeq(on) !== simSeq(plain) || on.hits !== plain.hits || on.hud !== `hits: ${on.gh}` || on.busy) errors.push(`PBI-27b 手応えで当たりの順・間隔・hits が変わる ${fmt(on)} | plain ${fmt(plain)}`);
    // 既定では 6 回 × 2 step = 12 が上限 10 で頭打ちになる（PBI-73c3b）
    const I = TUNING.LASER_FX.impact;
    if (!(on.hits * I.hitStopSteps > I.maxStopPerBeam) || on.total !== I.maxStopPerBeam || on.seq[0]?.stop !== I.hitStopSteps) errors.push(`PBI-27b 止めが当たりごと ${I.hitStopSteps} step・合計 ${I.maxStopPerBeam} step にならない ${fmt(on)}`);
    const sw = (press) => withPage('&swWeapon=1', async (pg) => {
      await setup(pg, 90, [[90, 4]]);
      await pg.keyboard.down('Space');
      await pg.waitTicks(40);
      const read = () => pg.evaluate(() => ({ weapon: window.__gfl.weapon, sweep: window.__layers.isOn('swWeapon'), firing: window.__laser.isFiring, lh: window.__laser.hits, hits: window.__gfl.hits }));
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
      errors.push(`PBI-27b swWeapon=1 で武器を切り替えても照射が止まらない switch ${JSON.stringify(swQ)} stay ${JSON.stringify(stay)}`);
    console.log(`smoke: PBI-27b laser impact 390px ON ${fmt(on)} | plain ${fmt(plain)} | swWeapon=0 ${fmt(off)} | swWeapon=1 Q mid-beam hits ${swQ.before.lh}->${swQ.after.lh} (${swQ.after.weapon}, swWeapon ${swQ.after.sweep ? 1 : 0}, firing ${swQ.after.firing ? 1 : 0}) / no switch ${stay.before.lh}->${stay.after.lh} -> screenshots/smoke-laser-390-impact.png, -impact-off.png`);
  });
  // PBI-27c: レーザーの照射の見た目（太さの脈動・地面の焦げ跡。層 swWeapon。レーザーでは既定 ON）。390px・tick 送り（smokeHold）。27b と同じ並びで 40° から上（90°）へ薙ぐ。
  // 照射中の見た目の太さの最小/最大・焦げ跡の数（最大と離した時）・消え切るまでの tick・消えた後の数を出し、見た目の処理をページの中で外した時（plain。太さ = 判定の太さ・跡 0）と当たりの tick・角度・hits が一致するか。層 OFF（直線弾）はビームも跡も出ないか。
  // 既定の旋回速度で回しながら続けて 2 回照射して跡が上限を超えないか、層を明示したまま照射中に武器を替える / 層を切ると跡がすぐ 0 になるか
  T(async () => {
    const run = async (q, { file = null, act = null, plain = false } = {}) => {
      const SPIN = act === 'spin' ? TUNING.LASER_SWEEP.turnSpeedDeg / 60 : 0; // 1 tick に回す角度（度）
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(laser27c${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(laser27c${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=laser&softAim=0&swHit=0&swCamera=1${q}`);
        await pg.waitForFunction(() => window.__gfl?.weapon === 'laser', null, { timeout: 3000 });
        await pg.evaluate((plain) => {
          if (window.__ai?.enabled) window.__ai.toggle();
          if (plain) window.__laserFx.pulse = window.__laserFx.scorch.update = () => {};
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
        }, plain);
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
        await step(36, SPIN);
        if (file) await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        const mid = await pg.evaluate(() => window.__laserFx.scorch.active);
        let cleared = null;
        if (act === 'weapon') await pg.keyboard.press('KeyQ');
        if (act === 'layer') await pg.evaluate(() => window.__layers.set('swWeapon', false));
        if (act === 'weapon' || act === 'layer') {
          cleared = await pg.evaluate(() => ({ n: window.__laserFx.scorch.active, w: window.__laser.beamWidth }));
          await step(4);
          Object.assign(cleared, await pg.evaluate(() => ({ later: window.__laserFx.scorch.active, weapon: window.__gfl.weapon, on: window.__layers.isOn('swWeapon'), firing: window.__laser.isFiring })));
        }
        await step(44, SPIN);
        await pg.keyboard.up('Space');
        await step(2);
        if (act === 'spin') { // 硬直が明けたらもう 1 回照射して、前の跡が消える前に重ねる
          await step(20, SPIN);
          await pg.keyboard.down('Space');
          await step(95, SPIN);
          await pg.keyboard.up('Space');
          await step(2);
        }
        const atUp = await pg.evaluate(() => ({ n: window.__laserFx.scorch.active, i: window.__laser27c.n.length }));
        await step(140);
        return await pg.evaluate(({ mid, cleared, atUp }) => {
          const log = window.__laser27c;
          const gone = log.n.findIndex((n, i) => i >= atUp.i && n === 0);
          return { layer: window.__layers.isOn('swWeapon'), wMin: Math.min(...log.w), wMax: Math.max(...log.w), beamTicks: log.w.length, cycles: log.w.filter((w, i) => i > 0 && log.w[i - 1] < window.__T.LASER_SWEEP.width && w >= window.__T.LASER_SWEEP.width).length, base: window.__T.LASER_SWEEP.width,
            mid, cleared, max: Math.max(...log.n), up: atUp.n, gone: gone < 0 ? null : gone - atUp.i, end: log.n[log.n.length - 1], stamped: window.__laserFx.scorch.stamped, seq: log.seq, hits: window.__gfl.hits - log.h0, q: window.__urlState.query() };
        }, { mid, cleared, atUp });
      } finally {
        await ctx.close();
      }
    };
    const fmt = (x) => `width=${x.wMin.toFixed(3)}..${x.wMax.toFixed(3)}m (base ${x.base}) scorch mid=${x.mid} max=${x.max} up=${x.up} gone@+${x.gone}t end=${x.end} hits=${x.hits}`;
    const on = await run('', { file: 'smoke-laser-390-look.png' });
    const plain = await run('', { plain: true });
    const off = await run('&swWeapon=0', { file: 'smoke-laser-390-look-off.png' });
    const spin = await run('', { act: 'spin' });
    const swap = await run('&swWeapon=1', { act: 'weapon' });
    const cut = await run('', { act: 'layer' });
    const near = (a, b) => Math.abs(a - b) < 1e-6;
    if (!(on.layer && on.wMin < on.base * 0.8 && on.wMax > on.base * 1.2 && on.max > 5 && on.up > 0 && on.gone > 0 && on.end === 0)) errors.push(`PBI-27c 太さの脈動・焦げ跡が出ない/消えない ${fmt(on)}`);
    if (off.layer || off.beamTicks !== 0 || off.stamped !== 0 || off.max !== 0) errors.push(`PBI-27c 層 swWeapon OFF でビーム・焦げ跡が出る ${off.beamTicks}t ${fmt(off)}`);
    if (!near(plain.wMin, plain.base) || !near(plain.wMax, plain.base) || plain.stamped !== 0 || plain.hits === 0 || on.hits !== plain.hits || on.seq.join() !== plain.seq.join()) errors.push(`PBI-27c 見た目で当たりが変わる [${on.seq}] ${fmt(on)} | plain [${plain.seq}] ${fmt(plain)}`);
    const P = TUNING.LASER_FX.pulse;
    const S = TUNING.LASER_FX.scorch;
    if (Math.abs(on.wMax - on.base * (1 + P.amount)) > 0.02 * on.base || Math.abs(on.wMin - on.base * (1 - P.amount)) > 0.02 * on.base || Math.abs(on.cycles / (on.beamTicks / 60) - P.frequency) > 1 || Math.abs(on.gone - S.life * 60) > 2)
      errors.push(`PBI-27c 脈動の幅・速さか跡の消える時間が既定（±${P.amount}・${P.frequency}Hz・${S.life}s）と違う cycles=${on.cycles}/${on.beamTicks}t ${fmt(on)}`);
    if (!(spin.stamped > spin.max && spin.max === S.max)) errors.push(`PBI-27c 焦げ跡が上限（${S.max}）で止まらない stamped=${spin.stamped} ${fmt(spin)}`);
    if (!(swap.mid > 0 && swap.cleared.n === 0 && swap.cleared.later === 0 && swap.cleared.on && swap.cleared.weapon !== 'laser')) errors.push(`PBI-27c 武器切替で焦げ跡が残る ${swap.mid} ${JSON.stringify(swap.cleared)}`);
    if (!(cut.mid > 0 && cut.cleared.n === 0 && cut.cleared.later === 0 && !cut.cleared.on && !cut.cleared.firing && near(cut.cleared.w, cut.base))) errors.push(`PBI-27c 照射中に層を切っても見た目が残る ${cut.mid} ${JSON.stringify(cut.cleared)}`);
    console.log(`smoke: PBI-27c laser look 390px ON ${fmt(on)} [${on.seq.join(' ')}] | plain ${fmt(plain)} | swWeapon=0 beam=${off.beamTicks}t scorch=${off.stamped} | pulse ${on.cycles}/${on.beamTicks}t | spin stamped=${spin.stamped} max=${spin.max} | Q mid-beam scorch ${swap.mid}->${swap.cleared.n} (${swap.cleared.weapon}) | swWeapon off mid-beam scorch ${cut.mid}->${cut.cleared.n} width ${cut.cleared.w.toFixed(3)} -> screenshots/smoke-laser-390-look.png, -look-off.png`);
  });
  // PBI-26b: 弓の見た目と手応え（層 swWeapon。弓では既定 ON）。390px・固定クロック。上向きの敵 1 体へ
  // 溜め 2・30・50・70 tick でスクショ（弦・照準・段の色）→ 離して反動のスクショ → 着弾の 4 tick 後で止めてスクショ。遠く（溜め切り 9.5m）と近く（早離し 3m）で着弾の差を出す。
  // swWeapon OFF は溜めなしの即射で、弓の形・照準・反動・着弾の止まりと火花が 0。矢は射程（minRange）どおり近く（3m）だけに当たり、押さない（base=off なので汎用の押し hitReaction も OFF）
  T(async () => {
    const run = async (q, { dist = 9.5, hold = 70, tag = null } = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(bow390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(bow390${q}): ${e.message}`));
      const shot = (name) => (tag ? pg.screenshot({ path: resolve(root, `screenshots/smoke-bow-390-${name}${tag}.png`) }) : null);
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=bow&softAim=0&swCamera=1${q}`);
        await pg.evaluate(() => Object.defineProperty(window.__shake, 'trauma', { get: () => 0, set() {} })); // 当たりの汎用の揺れを止め、反動の揺れ（kick）だけを測る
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
          return { layer: window.__layers.isOn('swWeapon'), draw, rel: rel.recoil, impact, shot: b.lastShot,
            fired: b.fired - st.f0, arrows: b.hits - st.bh0, hits: g.hits - st.h0, gh: g.hits, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '',
            stops: fx.impactStops - st.is0, stopped: g.stoppedSteps - st.ss0, flew: r3(fx.lastImpact?.dist ?? 0), pushed: r3(st.z0 - window.__enemies[0].root.position.z), sparks: fx.sparksEmitted - st.sp0,
            kicks: fx.kicks - st.k0, recoilPeak: r3(log.maxRecoil), shake: r3(log.maxShake), endRecoil: fx.recoil, endKick: window.__shake.kickTrauma, ring: fx.ringVisible, shape: fx.shapeVisible, q: window.__urlState.query() };
        }, [st, draw, rel, impact]);
      } finally {
        await ctx.close();
      }
    };
    const near = { dist: 3, hold: 2 };
    const off3 = '&swWeapon=0';
    const on = await run('', { tag: '-on' });
    const onNear = await run('', { ...near, tag: '-on-near' });
    const off = await run(off3, { tag: '-off' });
    const offNear = await run(off3, near);
    const okHits = (x, ratio, n) => x.shot.ratio === ratio && x.fired === 1 && x.arrows === n && x.hits === n && x.hud === `hits: ${x.gh}`;
    const fmt = (x) => `hits=${x.hits} HUD="${x.hud}" draw ${x.draw.map((d) => `${d.t}t:s${d.s}/pull${d.pull}/aim${d.aim}`).join(' ')} recoil=${x.recoilPeak}m kicks=${x.kicks} shake=${x.shake} stops=${x.stops}(sim ${x.stopped}) pushed=${x.pushed}m sparks=${x.sparks}`;
    if (!on.layer || off.layer) errors.push(`PBI-26b 弓で層 swWeapon が既定 ON にならない/URL で OFF にならない on=${on.layer} off=${off.layer}`);
    if (on.draw.length !== 4 || !on.draw.every((d, i) => d.shape && (i === 0 || (d.s > on.draw[i - 1].s && d.pull > on.draw[i - 1].pull && d.aim < on.draw[i - 1].aim))) || on.draw[3].aim !== 0 || on.draw[3].s !== 3)
      errors.push(`PBI-26b 溜め段階で弦が引かれない/照準が収束しない ${JSON.stringify(on.draw)}`);
    if (!(on.kicks === 1 && on.rel > 0 && on.recoilPeak > onNear.recoilPeak && onNear.recoilPeak > 0 && on.endRecoil === 0 && on.endKick === 0)) errors.push(`PBI-26b 反動が出ない/溜めで大きくならない/戻らない far ${fmt(on)} near ${fmt(onNear)} end ${on.endRecoil}/${on.endKick}`);
    if (on.impact.timeout || !on.impact.ring || !(on.impact.sparks > 0) || on.stopped !== on.stops || !(on.stops > onNear.stops && onNear.stops > 0 && on.pushed > onNear.pushed && on.pushed > offNear.pushed && on.sparks > onNear.sparks) || on.ring)
      errors.push(`PBI-26b 遠くの着弾が近くより重くならない far ${fmt(on)} | near ${fmt(onNear)} | ${JSON.stringify(on.impact)}`);
    const B = TUNING.BOW_SHOT;
    if (!okHits(on, 1, 1) || !okHits(onNear, onNear.shot.ratio, 1) || !(onNear.shot.ratio > 0 && onNear.shot.ratio < 1) || !okHits(off, B.offRatio, 0) || !okHits(offNear, B.offRatio, 1))
      errors.push(`PBI-26b 矢・hits・HUD が溜めの割合・射程どおりでない on ${fmt(on)} | near ${fmt(onNear)} | off ${fmt(off)} | off near ${fmt(offNear)}`);
    const plain = (x) => !x.shape && x.draw.length > 0 && x.draw.every((d) => !d.shape && d.s === 0 && d.pull === 0 && d.aim === -1) && x.kicks === 0 && x.recoilPeak === 0 && x.stops === 0 && x.stopped === 0 && x.sparks === 0 && x.shake === 0;
    if (!plain(off) || !plain(offNear) || offNear.pushed !== 0) errors.push(`PBI-26b 層 OFF で見た目・止まり・押しが残る off ${fmt(off)} | near ${fmt(offNear)}`);
    console.log(`smoke: PBI-26b bow 390px far(70t@9.5m) ${fmt(on)} flew=${on.flew}m | near(2t@3m) ${fmt(onNear)} flew=${onNear.flew}m | swWeapon=0 far ${fmt(off)} near ${fmt(offNear)} -> screenshots/smoke-bow-390-draw-{start,mid,mid2,full}-on.png, -release-on.png, -impact-far-on.png, -impact-near-on-near.png, -draw-*-off.png`);
    // PBI-26c（PBI-73c3b で既定値の検査に）: 着弾の止め・火花・反動が、飛んだ距離と溜めで BOW_FX の near〜far（min〜max）を補間した値になる。ノックバックは上限以内
    const X = TUNING.BOW_FX.impact;
    const Rc = TUNING.BOW_FX.recoil;
    for (const [x, name, pushMin] of [[on, '遠い', 0.8], [onNear, '近い', 0.4]]) {
      const k = Math.min(1, Math.max(0, (x.flew - X.nearDist) / (X.farDist - X.nearDist)));
      const at = (a, b, r) => a + (b - a) * r;
      const top = at(Rc.distanceMin, Rc.distanceMax, x.shot.ratio); // 記録は放った次の tick からなので、戻り 1 tick 分だけ小さい
      const want = { stops: Math.round(at(X.stopNear, X.stopFar, k)), sparks: Math.round(at(X.sparkNear, X.sparkFar, k)), push: at(X.pushDistNear, X.pushDistFar * X.pushFarMul, k) };
      if (x.stops !== want.stops || x.sparks !== want.sparks || !(x.recoilPeak <= top + 1e-3 && x.recoilPeak >= top * (1 - 1 / 60 / Rc.returnTime) - 1e-3) || !(x.pushed <= want.push + 1e-3 && x.pushed > want.push * pushMin))
        errors.push(`PBI-26c ${name}着弾・反動が既定の補間と違う want ${JSON.stringify({ ...want, recoil: top })} ${fmt(x)} flew=${x.flew}`);
    }
  });
  // PBI-18b: 魔法連射の見た目（層 swWeapon。魔法では既定 ON）。390px・固定クロック。上向き 5m の敵 1 体へ
  // 溜め 40 tick（途中の段）と 90 tick（溜め切り）でスクショ、離して最初の着弾の次の tick で止めてスクショ（火花・小ヒットストップ）。
  // 溜め段階ごとの粒の数・着弾のヒットストップ step・反動の押し戻し/揺れを出す。swWeapon OFF は 1 押し 1 発で、粒・反動・着弾の止まりと火花が 0
  T(async () => {
    const run = async (q, shots) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(magic390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(magic390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=magic&softAim=0&swCamera=1${q}`);
        await pg.evaluate(() => Object.defineProperty(window.__shake, 'trauma', { get: () => 0, set() {} })); // 当たりの汎用の揺れを止め、反動の揺れ（kick）だけを測る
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
          return { layer: window.__layers.isOn('swWeapon'), mid, full, impact, stages: log.stages,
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
    const allOff = await run('&swWeapon=0', 'off');
    const okHits = (x, n) => x.count === n && x.fired === n && x.bolts === n && x.hits === n && x.hud === `hits: ${x.gh}`;
    const fmt = (x) => `n=${x.count} bolts=${x.bolts} hits=${x.hits} HUD="${x.hud}" motes(mid s${x.mid.stage}=${x.mid.motes}, full s${x.full.stage}=${x.full.motes}) stops=${x.impactStops}(sim ${x.stopped}) sparks=${x.sparks} kicks=${x.kicks} recoil=${x.recoilPeak}m shake=${x.shakeDev} fireTicks=${x.fireTicks}`;
    const stageList = Object.entries(on.stages).map(([s, n]) => `s${s}=${n}`).join(' ');
    if (!on.layer || allOff.layer) errors.push(`PBI-18b 魔法で層 swWeapon が既定 ON にならない/URL で OFF にならない on=${on.layer} off=${allOff.layer}`);
    const st = Object.keys(on.stages).map(Number);
    const motesUp = st.every((s, i) => i === 0 || on.stages[s] > on.stages[st[i - 1]]);
    if (st.length < 3 || !motesUp || !(on.full.motes > on.mid.motes && on.mid.motes > 0) || on.full.charge !== 1) errors.push(`PBI-18b 溜め段階で粒の数が増えない ${stageList} mid ${JSON.stringify(on.mid)} full ${JSON.stringify(on.full)}`);
    if (on.impact.timeout || !(on.impact.sparks > 0) || !(on.impactStops > 0) || on.stopped !== on.impactStops || !(on.sparks > 0)) errors.push(`PBI-18b 着弾で小ヒットストップ・火花が出ない ${JSON.stringify(on.impact)} ${fmt(on)}`);
    if (!(on.kicks === on.fired && on.recoilPeak > 0 && on.shakeDev > 0 && on.endRecoil === 0 && on.endKick === 0)) errors.push(`PBI-18b 発射反動（押し戻し・揺れ）が出ない/戻らない ${fmt(on)} end ${on.endRecoil}/${on.endKick}`);
    if (!okHits(on, TUNING.MAGIC_RAPID.maxBolts) || !okHits(allOff, TUNING.MAGIC_RAPID.offBolts)) errors.push(`PBI-18b 着弾数・hits・HUD が弾数（溜め切り/OFF の 1 押し）と一致しない on ${fmt(on)} | off ${fmt(allOff)}`);
    if (allOff.mid.motes !== 0 || allOff.full.motes !== 0 || allOff.impactStops !== 0 || allOff.stopped !== 0 || allOff.sparks !== 0 || allOff.kicks !== 0 || allOff.recoilPeak !== 0 || allOff.shakeDev !== 0 || (allOff.impact.sparks ?? 0) !== 0)
      errors.push(`PBI-18b 層 OFF で見た目が残る ${fmt(allOff)}`);
    console.log(`smoke: PBI-18b magic 390px motes by stage ${stageList} | ON ${fmt(on)} impact@tick ${on.impact.tick} sparks ${on.impact.sparks} | swWeapon=0 ${fmt(allOff)} -> screenshots/smoke-magic-390-charge-mid.png, -charge-full.png, -impact.png, -charge-full-off.png, -impact-off.png`);
    // PBI-18d（PBI-73c3b で既定値の検査に）: 溜め切り 12 発 × 2 step = 24 が上限 10 で頭打ち、段は motes.stages まで・粒は段の数どおり、反動は distance まで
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
    const M = TUNING.MAGIC_FX;
    if (!(on.bolts * M.impact.hitStopSteps > M.impact.maxStopPerBurst) || on.impactStops !== M.impact.maxStopPerBurst || on.stopped !== on.impactStops) errors.push(`PBI-18d 着弾ヒットストップの合計が上限 ${M.impact.maxStopPerBurst} にならない ${fmt(on)}`);
    if (on.full.stage !== M.motes.stages || on.full.motes !== M.motes.baseMotes + M.motes.motesPerStage * M.motes.stages || !(on.recoilPeak <= M.recoil.distance + 1e-3 && on.recoilPeak >= M.recoil.distance * (1 - 1 / 60 / M.recoil.returnTime) - 1e-3)) errors.push(`PBI-18d 溜め切りの段・粒の数か反動の距離が既定と違う ${fmt(on)}`);
    if (defQ !== 'weapon=magic') errors.push(`PBI-18d 既定 URL に触っていない値が出る q=${defQ}`);
    console.log(`smoke: PBI-18d magic stopTicks ${on.stopped}/${M.impact.maxStopPerBurst} (n=${on.count}) | full s${on.full.stage}=${on.full.motes} recoil ${on.recoilPeak}m | default q="${defQ}"`);
  });
  // PBI-17b2: 鞭の拘束・固定（層 swWeapon。鞭では既定 ON）。敵 AI ON・前方 4.4m の敵を長押しで拘束して既定の距離だけ引き寄せ、
  // 引き寄せが終わった tick から敵の位置が初めて変わる tick までを数える（固定 tick = 既定の拘束時間）。層 OFF ではすぐ動く。
  // 固定中は AI が攻撃しない・輪が脈打つ、解放で輪がほどける。途中で層 OFF → 1 tick 後に解放。ヒット数・HUD も一致を見る
  T(async () => {
    const run = async (q, { file, midOff = false } = {}) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(hold390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(hold390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&swHit=0&swCamera=1${q}`);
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
          let n = 0; let lineSeen = false;
          const f = () => {
            if (window.__combat.binds > h0.binds) { const e = window.__enemies[0].root.position; return res({ tick: window.__gfl.tick, x: e.x, z: e.z }); }
            if (window.__whipTether.active) lineSeen = true;
            if (n++ > 300) return res({ timeout: true, layer: window.__layers.isOn('swWeapon'), lineSeen, binds: window.__combat.binds - h0.binds, holds: window.__combat.holds, swings: window.__gfl.swings, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', hudHits: window.__gfl.hits });
            (window.__smokeRaf || requestAnimationFrame)(f);
          };
          f();
        }), h0);
        await pg.keyboard.up('Space');
        if (bind.timeout) return bind;
        const r = await pg.evaluate(([h0, bind, midOff]) => new Promise((res) => {
          const g = window.__gfl;
          const c = window.__combat;
          const t = window.__whipTether;
          const id = window.__enemies[0].id;
          const pos = window.__enemies[0].root.position;
          let px = bind.x;
          let pz = bind.z;
          let pullEnd = -1; // 引き寄せの最後の tick
          let away = false; // 引き寄せた敵の攻撃範囲から離れ、動けるようになったら追って動くようにする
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
              window.__layers.set('swWeapon', false);
              (window.__smokeRaf || requestAnimationFrame)(() => {
                offNow = { held: !!c.heldTarget, pinned: c.isPinned(id), released: c.releases - h0.rel, last: c.lastHold };
                (window.__smokeRaf || requestAnimationFrame)(f);
              });
              return;
            }
            if (c.bindTarget) { pullEnd = g.tick; px = pos.x; pz = pos.z; }
            else if (!away) { away = true; window.__player.position.z += 4; }
            const moved = Math.hypot(pos.x - px, pos.z - pz) > 1e-4;
            if (moved || n++ > 400) {
              (window.__smokeRaf || requestAnimationFrame)(() => res({ frozenTicks: moved ? g.tick - pullEnd : -1, pulled: Math.round(Math.hypot(px - bind.x, pz - bind.z) * 100) / 100, midState, minPulse: Math.round(minPulse * 1000) / 1000, maxLeft: Math.round(maxLeft * 100) / 100, releasing: releasing || t.releasing, offNow,
                holds: c.holds, released: c.releases - h0.rel, lastHold: c.lastHold, atkDuring: window.__ai.attacksOf(id) - h0.atk, aiOn: window.__ai.enabled, layer: window.__layers.isOn('swWeapon'),
                hold: window.__T.WHIP_HOLD.duration, hits: g.hits - h0.hits, binds: c.binds - h0.binds, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', hudHits: g.hits }));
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
          await pg.evaluate(() => { const p = window.__player.position; p.z -= 4; /* 離れた分を戻す */ window.__enemies[0].root.position.set(p.x, window.__enemies[0].root.position.y, p.z - 4.4); window.__combat.cancel(); });
          await pg.keyboard.down('Space');
          await pg.waitForFunction((b) => window.__combat.binds > b, h0.binds + 1, { timeout: 3000 }).catch(() => {});
          await pg.keyboard.up('Space');
          await pg.waitTicks(30);
          r.shotHeld = await pg.evaluate(() => ({ held: !!window.__combat.heldTarget, active: window.__whipTether.active, rings: window.__whipTether.ringCount, pulse: Math.round(window.__whipTether.pulse * 1000) / 1000 }));
          await pg.screenshot({ path: resolve(root, `screenshots/${file}`) });
        }
        return r;
      } finally {
        await ctx.close();
      }
    };
    const on = await run('', { file: 'smoke-whip-hold-390.png' });
    const off = await run('&swWeapon=0');
    const mid = await run('', { midOff: true });
    const hudOk = (o) => o.hud === `hits: ${o.hudHits}`;
    const fps = 60;
    const near = (a, b) => Math.abs(a - b) <= 6;
    if (on.timeout || !on.aiOn || !on.layer || !near(on.frozenTicks, on.hold * fps) || on.atkDuring !== 0 || on.midState !== 'idle' || !(on.minPulse < 1) || !on.releasing || on.released !== 1 || on.binds !== 1 || on.hits !== 1 || !hudOk(on) || !on.shotHeld?.held || !on.shotHeld?.active)
      errors.push(`PBI-17b2 敵 AI ON で拘束中に敵が固定されない/拘束時間どおりに解放されない ${JSON.stringify(on)}`);
    const pull = TUNING.WHIP_BIND.pullDistance; // 拘束した tick の後からの移動なので最初の 1 tick 分は入らない
    if (!(on.pulled > pull * 0.8 && on.pulled <= pull + 0.01)) errors.push(`PBI-17b2 既定の距離 ${pull}m だけ引き寄せない ${on.pulled}m`);
    if (!off.timeout || off.layer || off.lineSeen || off.binds !== 0 || off.holds !== 0 || !(off.swings >= 1) || !hudOk(off)) errors.push(`PBI-17b2 層 OFF の長押しで拘束・固定が起きる/払いが出ない ${JSON.stringify(off)}`);
    if (mid.timeout || !mid.offNow || mid.offNow.held || mid.offNow.pinned || mid.offNow.released !== 1 || !(mid.frozenTicks >= 0 && mid.frozenTicks < 30)) errors.push(`PBI-17b2 拘束中に層 OFF にしても解放されない ${JSON.stringify(mid)}`);
    const fmt = (x) => `pulled ${x.pulled}m frozen ${x.frozenTicks}t (hold ${x.hold}s) ai ${x.aiOn} mid ${x.midState} atk ${x.atkDuring} pulse ${x.minPulse} release ${x.releasing} binds ${x.binds} hits ${x.hits} HUD "${x.hud}"`;
    console.log(`smoke: PBI-17b2 whip hold 390px on ${fmt(on)} held-shot ${JSON.stringify(on.shotHeld)} | layer OFF binds ${off.binds} swings ${off.swings} | midway OFF+1t ${JSON.stringify(mid.offNow)} frozen ${mid.frozenTicks}t -> screenshots/smoke-whip-hold-390.png`);
  });
  // PBI-17b4: 鞭の絡む線と拘束の仕上げ。390px・固定クロック・敵 AI OFF で前方 4.4m の敵を長押しで拘束し、拘束した tick + 60（1.0s）で止めて同じ tick でスクショと数値:
  // 線（拘束が終わるまで張ったまま）・輪・線の太さ(m/px)・鞭本体（直線メッシュ・節）が隠れているか・拘束の印（層 swWeapon の部品）。
  T(async () => {
    const shot = async (q, file) => {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      const pg = tickify(await ctx.newPage());
      pg.on('console', (m) => { if (m.type() === 'error') errors.push(`console(tetherHold390${q}): ${m.text()}`); });
      pg.on('pageerror', (e) => errors.push(`pageerror(tetherHold390${q}): ${e.message}`));
      try {
        await pg.goto(`${pathToFileURL(html).href}?weapon=whip&softAim=0&swCamera=1${q}`);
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
                res({ dk: g.tick - bind.tick, layer: window.__layers.isOn('swWeapon'), held: !!c.heldTarget, pulling: !!c.bindTarget,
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
        return r;
      } finally {
        await ctx.close();
      }
    };
    const on = await shot('', 'smoke-whip-tether-hold-390.png');
    const hudOk = (o) => o.hud === `hits: ${o.hudHits}`;
    if (on.timeout || on.dk !== 60 || !on.layer || !on.held || !on.active || on.rings < 1 || !(on.px >= 3) || on.swordVis || !on.bodyHidden || !on.mark || on.hits !== 1 || !hudOk(on))
      errors.push(`PBI-17b4 拘束中（1.0s）に線・輪が張ったまま/本体が隠れる/印が出る、にならない ${JSON.stringify(on)}`);
    const fmt = (x) => `held ${x.held} line ${x.active} rings ${x.rings} thick ${x.thick}m ${x.px}px swordVis ${x.swordVis} bodyHidden ${x.bodyHidden} mark ${x.mark} hits ${x.hits} HUD "${x.hud}"`;
    console.log(`smoke: PBI-17b4 whip tether+hold 390px @bind+${on.dk}t ON ${fmt(on)} markPulse ${on.markPulse} -> screenshots/smoke-whip-tether-hold-390.png`);
  });
  // PBI-17b1: 鞭の拘束・引き寄せ（層 swWeapon。鞭では既定 ON）。長押し = 向きへ打ち出す線で一番近い 1 体だけを引き寄せる、短押し = 払い（引き寄せない）。
  // 向きの線上に近・遠の 2 体と、払いの扇に入る横の 1 体を置き、プレイヤーからの距離を前後で出す。引き寄せ距離は WHIP_BIND.pullDistance。swWeapon=0 は S028 の払いだけ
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
        const end = await wp.evaluate(() => ({ hits: window.__gfl.hits, binds: window.__combat.binds, swings: window.__gfl.swings, shape: window.__gfl.hitShape, bind: window.__combat.lastBind, hud: document.querySelector('[data-ui="hud"]')?.textContent ?? '', holdMoves: window.__layers.isOn('swWeapon'), pull: window.__T.WHIP_BIND.pullDistance }));
        const r2 = (x) => Math.round(x * 100) / 100;
        return { before, after, hits: end.hits - st.h0, binds: end.binds - st.b0, swings: end.swings - st.s0, shape: end.shape, pulled: end.bind && end.binds > st.b0 ? r2(end.bind.pulled) : -1, hudOk: end.hud === `hits: ${end.hits}`, holdMoves: end.holdMoves, pull: end.pull };
      };
      const fmt = (x) => `${x.shape} binds ${x.binds} hits ${x.hits} pulled ${x.pulled}m dist ${x.before.join('/')} -> ${x.after.join('/')}m`;
      await wp.goto(`${pathToFileURL(html).href}?weapon=whip&swHit=0&softAim=0`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
      const hold = await run(true);
      await wp.screenshot({ path: resolve(root, 'screenshots/smoke-whip-bind.png') });
      const tap = await run(false);
      await wp.goto(`${pathToFileURL(html).href}?weapon=whip&swHit=0&softAim=0&swWeapon=0`);
      await wp.waitForFunction(() => window.__gfl?.weapon === 'whip', null, { timeout: 3000 }).catch(() => {});
      const off = await run(true);
      const near = (a, b) => Math.abs(a - b) <= 0.05;
      if (!hold.holdMoves || hold.binds !== 1 || hold.hits !== 1 || hold.shape !== 'line' || !near(hold.pulled, hold.pull) || !near(hold.before[0] - hold.after[0], hold.pull) || !near(hold.after[1], hold.before[1]) || !near(hold.after[2], hold.before[2]) || !hold.hudOk)
        errors.push(`PBI-17b1 鞭の長押しで一番近い 1 体だけが引き寄せられない ${JSON.stringify(hold)}`);
      if (tap.binds !== 0 || tap.shape !== 'whip' || tap.swings !== 1 || !(tap.hits >= 1) || tap.after.some((d, i) => d < tap.before[i] - 0.01) || !tap.hudOk) errors.push(`PBI-17b1 鞭の短押しで払いにならない/引き寄せが起きる ${JSON.stringify(tap)}`);
      if (off.holdMoves || off.binds !== 0 || off.shape !== 'whip' || off.swings !== 1 || off.after.some((d, i) => d < off.before[i] - 0.01)) errors.push(`PBI-17b1 swWeapon=0 で S028 の払いに戻らない ${JSON.stringify(off)}`);
      console.log(`smoke: PBI-17b1 whip bind hold ${fmt(hold)} | tap ${fmt(tap)} | swWeapon=0 ${fmt(off)} -> screenshots/smoke-whip-bind.png`);
    } finally {
      await wp.close();
    }
  });
  T(async () => {
    const q = await qRes;
    if (!q) return;
    const { w0, w1, w2, w4, h0, h1, trSword, tr } = q;
    console.log(`smoke: weapon pc ${w0.id}(len ${w0.len}) -> ${w1.id}(len ${w1.len}, hs ${w1.hs}) hits+${h1 - h0} -> ${w2.id}; trail ${trSword} -> ${tr.outer}; url ${w4.q}`);
  });
  // PBI-32: コンボ猶予はゲーム時間（ヒットストップ中は減らさない）。実時間に切り替えると同じ条件で途切れる（OFF で S007 の挙動）。
  // PC 960x540 で層列を展開しても下端がはみ出さない（列だけスクロール、「層」ボタンは画面内）
  T(async () => {
    const hp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-63: tick 送り（旧: 実時間の rAF でコンボの最大を拾っていた）
    hp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(hitstop-combo): ${m.text()}`); });
    hp.on('pageerror', (e) => errors.push(`pageerror(hitstop-combo): ${e.message}`));
    await hp.goto(pathToFileURL(html).href);
    await hp.waitForTimeout(1000);
    await openPanel(hp);
    const lay = await hp.evaluate(() => {
      const r = (el) => { const b = el.getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; };
      const list = document.querySelector('[data-panel="layers"]');
      return { list: r(list), scroll: list.scrollHeight > list.clientHeight, fade: list.dataset.fade, toggle: r(document.querySelector('button[data-option="layersToggle"]')), vh: window.innerHeight };
    });
    if (lay.list.bottom > lay.vh || lay.toggle.bottom > lay.vh) errors.push(`960x540 で層列・「層」ボタンが下端からはみ出す ${JSON.stringify(lay)}`);
    // PBI-33: はみ出す時は下端にフェード（スクロールの目印）。下端まで送るとフェードが上端に移る
    if (lay.scroll && lay.fade !== 'bottom') errors.push(`960x540 で層列がはみ出すのにスクロールの目印がない fade=${lay.fade}`);
    if (lay.scroll) {
      const endFade = await hp.evaluate(async () => {
        const l = document.querySelector('[data-panel="layers"]'); l.scrollTop = l.scrollHeight;
        for (let i = 0; i < 50 && l.dataset.fade !== 'top'; i++) await new Promise((res) => setTimeout(res, 20)); // tick 送りのページでは rAF が来ない
        return l.dataset.fade;
      });
      if (endFade !== 'top') errors.push(`層列を下端まで送ってもフェードが top にならない fade=${endFade}`);
      await hp.evaluate(() => { document.querySelector('[data-panel="layers"]').scrollTop = 0; });
    }
    // ヒットストップつきの多段ヒット（PBI-73c2: 既定の止めと猶予のまま。猶予が止めより長いので実時間/ゲーム時間の切替の差は見ない）
    await hp.evaluate(() => {
      window.__layers.set('swHit', true);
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
    console.log(`smoke: combo under hitstop game=${JSON.stringify(g)}; pc540 layers=${JSON.stringify(lay)}`);
    await hp.close();
  });
  // PBI-64 / PBI-28b（PBI-73b2 で書き直し）: 切替の列を開いても、どの武器でも武器ボタンに重ならない。列が画面に収まらない 844x390 でも、送れば全部のボタンが押せ、続きがある側の端だけフェードする
  T(async () => {
    const gp = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    gp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(panel overlap): ${m.text()}`); });
    gp.on('pageerror', (e) => errors.push(`pageerror(panel overlap): ${e.message}`));
    await gp.goto(`${pathToFileURL(html).href}?weapon=sword&fixedClock=1&smokeHold=1`);
    await openPanel(gp);
    await gp.click('button[data-option="recordIo"]'); // 録画の欄も開いて全部のボタンを出す（PBI-73c2 で既定は畳む）
    const out = [];
    for (const size of [[960, 540], [844, 390]]) {
      await gp.setViewportSize({ width: size[0], height: size[1] });
      for (let i = 0; i < 9; i++) {
        const r = await gp.evaluate(() => {
          const btn = document.querySelector('button[data-option="weaponSwitch"]'); btn.click();
          const w = btn.getBoundingClientRect(); const c = document.querySelector('[data-panel="layers"]').getBoundingClientRect();
          return { label: btn.textContent, w: [w.left, w.top, w.right, w.bottom], c: [c.left, c.top, c.right, c.bottom], over: c.left < w.right && w.left < c.right && c.top < w.bottom && w.top < c.bottom };
        });
        if (r.over || !(r.c[3] > r.c[1])) errors.push(`PBI-64 ${size.join('x')} 切替の列で武器ボタンが隠れる ${JSON.stringify(r)}`);
      }
      const v = await gp.evaluate(async () => {
        const l = document.querySelector('[data-panel="layers"]'); const more = l.scrollHeight - l.clientHeight; const fade = [];
        const frame = () => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
        await frame();
        for (const k of [0.5, 1, 0]) { l.scrollTop = k * more; await frame(); fade.push(l.dataset.fade + (l.style.maskImage ? '' : '-')); }
        const btns = [...l.querySelectorAll('button')].filter((b) => b.offsetParent); // ステージの種類（PBI-75d1a）は地形が OFF の間は隠れる
        const missed = btns.filter((b) => { b.scrollIntoView({ block: 'nearest' }); const q = b.getBoundingClientRect(); return q.left < 0 || q.right > innerWidth || q.top < 0 || q.bottom > innerHeight || document.elementFromPoint((q.left + q.right) / 2, (q.top + q.bottom) / 2) !== b; });
        return { more, fade: fade.join(), n: btns.length, missed: missed.map((b) => b.textContent) };
      });
      if (v.missed.length || v.fade !== (v.more > 4 ? 'both,top,bottom' : 'none-,none-,none-') || (size[1] === 390 && !(v.more > 4))) errors.push(`PBI-64/28b ${size.join('x')} 列のボタンに届かない/フェードが違う ${JSON.stringify(v)}`);
      out.push(`${size.join('x')} はみ出し ${v.more}px フェード ${v.fade} 押せる ${v.n - v.missed.length}/${v.n}`);
    }
    await gp.close();
    console.log(`smoke: PBI-64/28b 切替の列 全武器で武器ボタンに重ならない / ${out.join(' / ')}`);
  });
  // PBI-10b1・10b2: 頂点の滞空（JUMP_HANG）と落下の重力増（JUMP_FALL）。最高点が計算（帯 ±r·v0 の中だけ重力 k 倍: H + h_b(1/k−1)）と合い、帯を抜けた tick の vy・高さ（−v_b から重力 g·k）と着地 tick も計算どおり
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(jumpHangFall): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(jumpHangFall): ${e.message}`));
    const H = 1.2, A = 0.6, r = TUNING.JUMP_HANG.speedRatio, kh = TUNING.JUMP_HANG.gravityScale, kf = TUNING.JUMP_FALL.gravityScale; const g = (8 * H) / (A * A); const vb = ((4 * H) / A) * r;
    const jumpOnce = async () => {
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&${JUMP_ONLY}`);
      return p.evaluate(() => new Promise((done) => {
        const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'KeyF' }));
        const j = window.__jump; const pl = window.__player; let n = 0; const ys = []; const vs = [];
        key('keydown');
        const f = () => { n++; ys.push(pl.position.y); vs.push(j.vy); if (j.airborne && n < 400) { window.__smokeRaf(f); return; } key('keyup'); done({ ys, vs, ticks: n }); };
        window.__smokeRaf(f);
      }));
    };
    const out = [];
    for (const k of [kf]) {
      const res = await jumpOnce(); const peak = Math.max(...res.ys);
      const top = H + ((vb * vb) / (2 * g)) * (1 / kh - 1); const tc = A / 2 - vb / g + (2 * vb) / (g * kh); const yc = top - (vb * vb) / (2 * g * kh);
      const t2 = (-vb + Math.sqrt(vb * vb + 2 * g * k * yc)) / (g * k); const ticks = Math.ceil((tc + t2) * 60 - 1e-6);
      const i = res.vs.findIndex((v, i) => i > 0 && res.vs[i - 1] > -vb && v <= -vb); const d = (i + 1) / 60 - tc;
      const vy = -vb - g * k * d; const y = yc - vb * d - (g * k * d * d) / 2;
      if (Math.abs(peak - top) > 0.005 || i < 1 || Math.abs(res.vs[i] - vy) > 1e-6 || Math.abs(res.ys[i] - y) > 1e-4 || res.ticks !== ticks) errors.push(`PBI-10b2 滞空と落下 ×${k} の最高点/境目/着地 tick が計算と違う ${JSON.stringify({ peak, top, i, v: res.vs[i], vy, y: res.ys[i], yc: y, ticks: res.ticks, want: ticks })}`);
      out.push(`滞空+落下 ×${k} ${peak.toFixed(3)}m/${res.ticks}t(境目 t${i + 1} vy ${res.vs[i].toFixed(3)} y ${res.ys[i].toFixed(4)})`);
    }
    console.log(`smoke: PBI-10b1/10b2 頂点の滞空と落下の重力増 最高点/着地 tick ${out.join(' ')}`);
    await p.close();
  });
  // PBI-10b3: 角の補正（JUMP_CORNER）。段差（0.9m）の手前の壁ぎわで W を押したまま、最高点が天面より「不足」m 低いジャンプ（長押し）をする。
  // 補正幅 5 点（0 を含む）× 不足 5 点で、不足 ≤ 補正幅の時だけ天面（0.9m）に乗り、それ以外は床へ落ちる。乗った後は天面に立ったまま。補正幅 0.2 でも縁から歩いて降りられる
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(corner): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(corner): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&${JUMP_ONLY}`);
    // at に置いて n tick。keys = [tick, 押す(1)/離す(0), code]（その tick の step より前）。stopZ = ここより奥へ来たら W を離す。peak = 最高点
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const fire = (n) => o.keys.forEach((k) => { if (k[0] === n) key(k[1], k[2]); });
      P.set(...o.at); j.lastX = P.x; j.lastZ = P.z;
      let n = 0; let lands = j.lands; const land = []; let bad = 0; let peak = 0;
      const f = () => {
        n++; if (j.airborne) peak = Math.max(peak, P.y);
        if (j.lands > lands) land.push(n, P.y); lands = j.lands;
        const d = Math.hypot(Math.max(0, Math.abs(P.x) - 1.6), Math.max(0, Math.abs(P.z + 6) - 1.4));
        if (P.y < 0 || (P.y < 0.9 - 1e-6 && d <= 0) || (!j.airborne && P.y !== 0 && P.y !== 0.9)) bad++;
        if (o.stopZ !== undefined && P.z < o.stopZ) key(0, 'KeyW');
        if (n === o.n) { ['KeyW', 'KeyS', 'KeyF'].forEach((k) => key(0, k)); res({ peak, land, bad, end: [P.y, P.z], air: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const rows = [];
    // PBI-73c2: 既定の補正幅のまま、ジャンプを押す長さで最高点を変える（不足 = 0.9m - 最高点）
    const REACH = TUNING.JUMP_CORNER.reach; let saved = 0; let failed = 0;
    for (const hold of [1, 2, 3, 4, 5, 6, 7, 10]) {
        const r = await run({ at: [0, 0, -4.2], n: 60, stopZ: -5, keys: [[1, 1, 'KeyW'], [1, 1, 'KeyF'], [1 + hold, 0, 'KeyF']] });
        const short = 0.9 - r.peak; const want = short <= REACH ? 0.9 : 0;
      if (short > REACH) failed++; else if (short > 0) saved++;
        if (r.bad || r.air || r.land.length !== 2 || r.land[1] !== want || r.end[0] !== want) errors.push(`PBI-10b3 ${hold}t 押し 不足 ${short}m で乗れた/落ちたが違う ${JSON.stringify({ want, ...r })}`);
        rows.push(`${hold}t 不足${short.toFixed(2)}:${r.land[1] === 0.9 ? '乗' : '落'}${r.land[0]}t`);
    }
    if (!saved || !failed) errors.push(`PBI-10b3 補正で乗る・届かず落ちるの両方が出ていない ${rows.join(' ')}`);
    const off = await run({ at: [0, 0.9, -4.9], n: 60, keys: [[1, 1, 'KeyS']] });
    if (off.bad || off.air || off.land[1] !== 0 || off.end[0] !== 0) errors.push(`PBI-10b3 縁から歩いて降りられない ${JSON.stringify(off)}`);
    console.log(`smoke: PBI-10b3 角の補正 乗れた/落ちた（既定の補正幅 ${REACH}m）${rows.join(' | ')} | 縁から歩いて降りる: 床 ${off.land[0]}t`);
    await p.close();
  });
  // PBI-20a1: 層 moveAccel（移動の加速・減速カーブ）。D を押して最高速（PLAYER.speed）に届く tick、離して止まる tick が 加速/減速時間 × 60 の切り上げ（0 は 1 tick 目）。
  // OFF は毎 tick 速度 = 入力 × speed（以前の挙動）。URL の層が読み込まれる。比較モード（cmp=moveAccel）の B 側だけ立ち上がる。ボタンはジャンプの列の最後（960x540 / 390x844 で画面内）
  T(async () => {
    const watch = (p, tag) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(moveAccel ${tag}): ${m.text()}`); }); p.on('pageerror', (e) => errors.push(`pageerror(moveAccel ${tag}): ${e.message}`)); };
    const open = async (q, vp = { width: 960, height: 540 }) => { const p = await lightDraw(await browser.newPage({ viewport: vp })); watch(p, q); await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&${q}`); await p.evaluate(() => new Promise((r) => window.__smokeRaf(r))); return p; };
    // keys = [tick, 押す(1)/離す(0), code]（その tick の step より前。離すのを先に）。戻り値 = 毎 tick の [vx, vz]
    const run = (p, o) => p.evaluate((o) => new Promise((res) => {
      const pl = window.__player;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const fire = (n) => o.keys.filter((k) => k[0] === n).sort((a, b) => a[1] - b[1]).forEach((k) => key(k[1], k[2]));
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
    for (const t of [TUNING.MOVE_ACCEL.accelTime]) {
      const a = await run(p, { n: 40, keys: [[1, 1, 'KeyD']] });
      const ai = a.findIndex((r) => Math.abs(r[0] - sp) < 1e-9) + 1;
      const mono = a.every((r, i) => i === 0 || r[0] >= a[i - 1][0]);
      if (ai !== want(t) || !mono) errors.push(`PBI-20a1 加速 ${t}s で最高速の tick が違う/単調でない ${JSON.stringify({ ai, want: want(t), mono })}`);
      acc.push(`${t}s ${ai}t`);
      const d = await run(p, { n: 40, keys: [[1, 1, 'KeyD'], [20, 0, 'KeyD']] });
      const di = d.findIndex((r, i) => i >= 19 && r[0] === 0) - 18;
      const slide = d.slice(19, 19 + want(t) - 1).every((r) => r[0] > 0 && r[0] < sp);
      if (di !== want(t) || !slide) errors.push(`PBI-20a1 減速 ${t}s で止まる tick が違う/途中で止まった ${JSON.stringify({ di, want: want(t), slide })}`);
      dec.push(`${t}s ${di}t`);
    }
    await p.close();
    // OFF: 毎 tick 速度 = 入力 × speed
    const keys = [[1, 1, 'KeyD'], [20, 1, 'KeyW'], [40, 0, 'KeyD'], [55, 0, 'KeyW'], [70, 1, 'KeyA'], [90, 0, 'KeyA'], [91, 1, 'KeyD'], [92, 0, 'KeyD']];
    const po = await open('');
    const off = await run(po, { n: 100, keys });
    const exp = (n) => { const h = (c) => { let on = false; keys.forEach((k) => { if (k[2] === c && k[0] <= n) on = !!k[1]; }); return on; }; const x = Number(h('KeyD')) - Number(h('KeyA')); const y = Number(h('KeyW')); const l = Math.hypot(x, y) || 1; return [x / l * sp, -y / l * sp]; };
    const offBad = off.filter((r, i) => { const e = exp(i + 1); return Math.abs(r[0] - e[0]) > 1e-9 || Math.abs(r[1] - e[1]) > 1e-9; }).length;
    if (offBad) errors.push(`PBI-20a1 OFF で速度が入力 × speed と違う tick が ${offBad}`);
    await po.close();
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
    console.log(`smoke: PBI-20a1 移動の加速・減速 最高速の tick（加速 ${acc.join(' ')}）停止の tick（離してから。減速 ${dec.join(' ')}）| OFF 入力×速さと違う tick ${offBad}/100 | 比較 B 最高速 ${bTick}t A ${cmp.a?.[0]}`);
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
    for (const [name, q, kind] of [['のけぞり', 'swDefense=1', 'hurt'], ['槍突撃', 'weapon=spear&swWeapon=1', 'charge'], ['大剣突撃', 'weapon=greatsword&swWeapon=1', 'charge']]) {
      const off = await scene(q, kind); const on = await scene(`${q}&moveAccel=1`, kind);
      if (off.fail || on.fail || Math.abs(off.dist - on.dist) > 1e-9 || off.ticks !== on.ticks || !(off.ticks > 0)) errors.push(`PBI-20a2 ${name} 強制移動の距離/tick が OFF と違う ${JSON.stringify({ off, on })}`);
      rows.push(`${name} ${off.dist?.toFixed(3)}m/${off.ticks}t=${on.dist?.toFixed(3)}m/${on.ticks}t`);
    }
    // 突撃明けの立ち上げ: OFF は明けた tick から最高速、ON は倍率 0 から加速時間（既定 0.1s = 6 tick）
    const ro = await scene('weapon=spear&swWeapon=1', 'ramp'); const rn = await scene('weapon=spear&swWeapon=1&moveAccel=1', 'ramp');
    const sp = ro.vs?.[0] ?? 0;
    const rampT = rn.vs ? rn.vs.findIndex((v) => Math.abs(v - sp) < 1e-9) + 1 : 0;
    const rampMono = !!rn.vs && rn.vs[0] > 0 && rn.vs[0] < sp && rn.vs.slice(0, rampT).every((v, i) => i === 0 || v >= rn.vs[i - 1]);
    if (!(sp > 0) || rampT !== 6 || !rampMono) errors.push(`PBI-20a2 突撃明けの立ち上げが違う ${JSON.stringify({ sp, rampT, rampMono, vs: rn.vs?.slice(0, 8) })}`);
    console.log(`smoke: PBI-20a2 強制移動 OFF=ON（入力 0）${rows.join(' ')} | 突撃明け 立ち上げ ${rampT}t`);
  });
  // PBI-10a1: 層 swJump。最高点 (m)・着地 tick が設定値から計算した値と合う。攻撃中・被弾中・防御中は跳べず、空中は横移動だけ。層 OFF / ON で跳ばない時は同じ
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
    const rows = [];
    // PBI-67: 押し長さ 1〜25t の全部で、最高点も着地 tick も減らない。既定は 1t = 計算値（0.53m）、頂点の tick 以上（23t〜）= 計算値（1.275m/44t）、離した後 1 tick で消える速さ ≤ 1.5m/s
    const sweeps = {};
    /** 開いているページ（地上・キーを離した状態）で押し長さを 1〜25t 流す */
    const sweep = async (name) => {
      const r = [];
      for (let hold = 1; hold <= 25; hold++) r.push(await jumpOnce(jp, hold));
      const back = r.findIndex((v, i) => i > 0 && (v.peak < r[i - 1].peak - 1e-9 || v.ticks < r[i - 1].ticks));
      const loss = Math.max(...r.map((v) => v.loss));
      const long = jumpCalc(60); const full = (v) => Math.abs(v.peak - long.peak) <= 0.03 && v.ticks === long.ticks;
      if (back >= 0 || !r.slice(long.top - 1).every(full) || r.some((v) => v.jumps !== 1 || v.lands !== 1)) errors.push(`PBI-67 ${name} 押し長さに対して最高点/着地 tick が単調でない、または 頂点の tick 以上が計算値でない（${back + 1}t） ${JSON.stringify(r.map((v) => [v.peak, v.ticks]))}`);
      if (name === '既定' && (Math.abs(r[0].peak - jumpCalc(1).peak) > 0.03 || loss > 1.5)) errors.push(`PBI-67 既定の 1t の高さ/離した後に 1 tick で消える速さが違う ${JSON.stringify({ peak: r[0].peak, loss })}`);
      sweeps[name] = `${name} ${back < 0 ? '単調' : '単調でない'} 1tick の減速 最大 ${loss.toFixed(2)}m/s ${r.map((v, i) => `${i + 1}t:${v.peak.toFixed(3)}m/${v.ticks}t`).join(' ')}`;
    };
    {
      await jp.goto(url(JUMP_ONLY));
      const out = [];
      let last = -1;
      for (const hold of [1, 6, 10, 60]) {
        const r = await jumpOnce(jp, hold);
        const w = jumpCalc(hold);
        // 高さの許容 = 最高点が step の間に来る分（どちらも滞空の倍率つき。上り gr・下り g で前後の step から最も遠い時。gr = g なら g·(dt/2)²/2 ≒ 1mm）。着地 tick はぴったり
        const kh = TUNING.JUMP_HANG.gravityScale; const g = (kh * 8 * TUNING.JUMP.height) / TUNING.JUMP.airTime ** 2; const gr = hold < w.top ? kh * w.gr : g;
        const tol = (g * gr) / (Math.sqrt(g) + Math.sqrt(gr)) ** 2 / 3600 / 2 + 1e-6;
        if (Math.abs(r.peak - w.peak) > tol || r.ticks !== w.ticks || r.jumps !== 1 || r.lands !== 1 || r.y !== 0 || r.peak < last) errors.push(`PBI-10a1 hold ${hold} の最高点/着地 tick が設定値と違う ${JSON.stringify({ r, w })}`);
        last = r.peak;
        out.push(`hold ${hold}t: ${r.peak.toFixed(4)}m/${r.ticks}t（計算 ${w.peak.toFixed(4)}/${w.ticks}）`);
      }
      rows.push(`既定 ${out.join(' ')}`);
      await sweep('既定');
    }
    console.log(`smoke: PBI-10a1 ジャンプの最高点/着地 tick ${rows.join(' | ')}`);
    // 上の計算との比較と同じ設定なので、そのページで続けて流した（PBI-65）
    console.log(`smoke: PBI-67 押し長さ 1〜25t の最高点/着地 ${sweeps['既定']}`);
    // 空中: 横移動はできる（速さは地上と同じ）。攻撃は振りでなく急降下 1 回になり、防御は出ない。着地後は攻撃できる（敵は遠くへ置く = 叩きつけの止めを足さない）
    await jp.goto(url(`swDefense=1&${JUMP_ONLY}`));
    await jp.evaluate(() => window.__enemies.forEach((e, i) => e.root.position.set(50 + i, 0, 50)));
    const air = await jumpOnce(jp, 60, { move: 'KeyD', act: true });
    const after = await jp.evaluate(() => new Promise((res) => { const s = window.__gfl.swings; window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Space' })); window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' })); window.__smokeRaf(() => res(window.__gfl.swings - s)); }));
    const airSlams = await jp.evaluate(() => window.__jump.slams);
    if (airSlams !== 1 || Math.abs(air.dx - 5 * (air.ticks / 60)) > 1e-6 || air.sw !== 0 || air.def !== 0 || air.states !== 'idle' || after !== 1) errors.push(`PBI-10a1 空中の横移動・攻撃/防御の禁止が違う ${JSON.stringify({ air, airSlams, after })}`);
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
      const r = await tryJump(`swDefense=1&${JUMP_ONLY}`, state);
      const want = state === 'idle' ? 1 : 0;
      if (r.st !== state || r.jumps !== want || (r.y > 0) !== (want === 1)) errors.push(`PBI-10a1 ${state} 中のジャンプ可否が違う ${JSON.stringify(r)}`);
      no.push(`${state} ${r.jumps}`);
    }
    // 敵の当たりは高さを見ない: 跳び続けて空中で被弾する。空中で層を OFF にしたらその場で足元へ戻る
    await jp.goto(url(`enemyAI=1&swDefense=1&${JUMP_ONLY}`));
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
    const offY = await jp.evaluate(() => { window.__layers.set('swJump', false); return { y: window.__player.position.y, air: window.__jump.airborne }; });
    if (offY.y !== 0 || offY.air) errors.push(`PBI-10a1 空中で層を OFF にしても足元へ戻らない ${JSON.stringify(offY)}`);
    // 以前と同じ: 移動・攻撃・防御・敵 AI の同じ操作を 400 tick 流し、層 OFF（F も押す）/ ON（跳ばない）の tick ごとの状態が一致
    const trace = (q, pressF) => jp.goto(url(`swDefense=1&enemyAI=1&${HIT_FB}${q}`)).then(() => jp.evaluate((pressF) => new Promise((res) => {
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
    const tOn = await trace(`&${JUMP_ONLY}`, false);
    const diff = tOff.out.findIndex((v, i) => v !== tOn.out[i]);
    if (diff >= 0 || tOff.btn !== 'none' || tOn.btn === 'none' || tOff.jumps || tOn.jumps || !tOff.hits || !tOff.hurt) errors.push(`PBI-10a1 層 OFF（F 押下）/ ON（跳ばない）で挙動が変わる ${JSON.stringify({ diff, btn: [tOff.btn, tOn.btn], jumps: [tOff.jumps, tOn.jumps], hits: tOff.hits, hurt: tOff.hurt })}`);
    console.log(`smoke: PBI-10a1 空中 dx=${air.dx.toFixed(3)}m/${air.ticks}t 攻撃 ${air.sw} 防御 ${air.def} 着地後の攻撃 ${after} | 跳べた回数 ${no.join(' ')} | 空中で被弾 y=${hit?.y.toFixed(3)}m | OFF=ON(跳ばない) ${diff < 0 ? '一致' : `差 ${diff}`} 400t（hits ${tOff.hits} 被弾 ${tOff.hurt}）`);
    // PBI-10a2: ジャンプの先行入力。1 回目のジャンプの着地の N tick 前に 2 回目を押す。猶予の内側（N ≤ 猶予）は着地と同じ tick に跳び、外側は跳ばない。離していたら短押しの高さ。押したまま着地しても 3 回目は跳ばない
    // rel = 押してから離すまでの tick（null = 押したまま）。ev = 押した後、着地の 1 tick 前に起こすこと
    const LAND = jumpCalc(60).ticks; // 既定のジャンプの着地 tick
    const bufferedJump = (N, rel, ev = null, act = null) => jp.evaluate(({ N, rel, ev, act, LAND }) => new Promise((res) => {
      const key = (type, code = 'KeyF', shiftKey = false) => window.dispatchEvent(new KeyboardEvent(type, { code, shiftKey }));
      const click = (id) => document.querySelector(`[data-option="${id}"]`).click();
      const toggle = (id) => { window.__layers.set(id, false); window.__layers.set(id, true); };
      const hurt = () => { const P = window.__player.position; window.__hurt.hit({ x: P.x + 1, y: 0, z: P.z }, window.__gfl.tick); };
      const does = { blur: () => window.dispatchEvent(new Event('blur')), 武器切替: () => key('keydown', 'KeyQ'), '層 OFF': () => toggle('swJump'), 'AI OFF': () => { click('enemyAI'); click('enemyAI'); }, 被弾: hurt };
      const j = window.__jump; const P = window.__player.position; const s = { jumps: j.jumps, lands: j.lands };
      let n = 0; let land = 0; let land2 = 0; let jumpAt = 0; let peak = 0; const ys = [];
      key('keydown');
      const f = () => {
        n++; ys.push(P.y);
        if (!land && j.lands > s.lands) land = n;
        if (!land2 && j.lands > s.lands + 1) land2 = n;
        if (!jumpAt && j.jumps > s.jumps + 1) jumpAt = n;
        if (land) peak = Math.max(peak, P.y);
        if (n === 24) key('keyup'); // 頂点の後に離す（1 回目は可変でも最高点まで）
        if (act === '被弾中' && n === LAND - 1 - N) hurt();
        if (n === LAND - 1 - N) key('keydown');
        if (rel !== null && n === LAND - 1 - N + rel) key('keyup');
        if (ev && n === LAND - 2) does[ev]();
        if (n < 200 && (j.airborne || n < (land2 || LAND) + 8)) { window.__smokeRaf(f); return; }
        key('keyup'); key('keyup', 'KeyQ');
        window.__smokeRaf(() => res({ land, jumpAt, land2, peak, jumps: j.jumps - s.jumps, ys: ys.join() }));
      };
      window.__smokeRaf(f);
    }), { N, rel, ev, act, LAND });
    const buf = [];
    const BUF = Math.round(TUNING.JUMP.bufferTime * 60); // 既定の猶予（tick）
    for (const [name, W] of [[`既定 ${TUNING.JUMP.bufferTime}s`, BUF]]) {
      await jp.goto(url(JUMP_ONLY));
      for (const [how, rel, top] of [['押したまま', null, jumpCalc(60).peak], ['着地前に離す', 0, jumpCalc(1).peak]]) {
        const out = [];
        for (let N = 0; N <= W + 2; N++) {
          const r = await bufferedJump(N, rel);
          const inside = N <= W;
          if (r.land !== LAND || r.jumpAt !== (inside ? LAND : 0) || r.jumps !== (inside ? 2 : 1) || Math.abs(r.peak - (inside ? top : 0)) > 2e-3) errors.push(`PBI-10a2 ${name} ${how} 着地の ${N}t 前の押しの結果が違う ${JSON.stringify({ ...r, ys: undefined })}`);
          out.push(`${N}t前:${r.jumpAt ? `${r.jumpAt}t に跳ぶ ${r.peak.toFixed(3)}m` : '跳ばない'}`);
        }
        buf.push(`${name} ${how} ${out.join(' ')}`);
      }
    }
    console.log(`smoke: PBI-10a2 着地(${LAND}t)の N tick 前の押し ${buf.join(' | ')}`);
    // 覚えた押しは消える・攻撃/被弾/防御中の押しは覚えない
    const gone = [];
    for (const ev of [null, 'blur', '武器切替', '層 OFF', 'AI OFF', '被弾', '被弾中']) {
      await jp.goto(url(`swDefense=1&enemyAI=0&${JUMP_ONLY}`));
      const r = await bufferedJump(3, null, ev === '被弾中' ? null : ev, ev === '被弾中' ? ev : null);
      if (r.jumps !== (ev ? 1 : 2)) errors.push(`PBI-10a2 ${ev ?? '何もしない'} で覚えた押しの扱いが違う ${JSON.stringify({ ...r, ys: undefined })}`);
      gone.push(`${ev ?? '何もしない'} ${r.jumps - 1}`);
    }
    // 攻撃・防御の終わる 3 tick 前の押し（1 回目は終わる tick を測るだけ）。既定の猶予の内側だが、終わった後に跳ばない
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
    await jp.goto(url(`swDefense=1&enemyAI=0&${JUMP_ONLY}`));
    for (const state of ['attack', 'guard', 'evade']) {
      const { end } = await busyPress(state, 0);
      const r = await busyPress(state, end - 3);
      if (!end || r.end !== end || r.jumps) errors.push(`PBI-10a2 ${state} 中の押しを覚えている ${JSON.stringify({ end, r })}`);
      gone.push(`${state}(${end}t で終わる) ${r.jumps}`);
    }
    console.log(`smoke: PBI-10a2 2 回目のジャンプ ${gone.join(' ')}`);
    await jp.close();
    // ボタン: 防御ボタン・説明・HP・ボトムシートなど他の UI と重ならない。390px はタップの長さで高さが変わる
    const ui = [];
    for (const [width, height] of [[960, 540], [844, 390], [390, 844], [390, 700]]) {
      const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: width < 960, isMobile: width < 960 });
      const bp = await lightDraw(await ctx.newPage());
      watch(bp, `${width}x${height}`);
      await bp.goto(url(`swDefense=1&enemyAI=1&swCamera=1&weapon=greatsword&${JUMP_ONLY}`));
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
        await bp.click('button[data-option="layersToggle"]');
        await checkHp('列を開く');
        await bp.click('button[data-option="layersToggle"]');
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
        const tap = (hold) => bp.evaluate(({ sel, hold }) => new Promise((res) => {
          const el = document.querySelector(sel); const sw = window.__gfl.swings; const j0 = window.__jump.jumps;
          const ev = (type, t) => t.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'touch', bubbles: true, cancelable: true }));
          ev('pointerdown', el);
          let n = 0;
          const f = () => { n++; if (n === hold) ev('pointerup', el); if (window.__jump.airborne) window.__smokeRaf(f); else res({ peak: window.__jump.peak, sw: window.__gfl.swings - sw, jumps: window.__jump.jumps - j0 }); };
          window.__smokeRaf(f);
        }), { sel, hold });
        const short = await tap(1); const long = await tap(60);
        if (short.sw || long.sw || short.jumps !== 1 || long.jumps !== 1 || Math.abs(short.peak - jumpCalc(1).peak) > 2e-3 || Math.abs(long.peak - jumpCalc(60).peak) > 2e-3) errors.push(`PBI-10a1 ジャンプボタンの短押し/長押しが違う ${JSON.stringify({ short, long })}`);
        o.push(`ボタン 短 ${short.peak.toFixed(4)}m 長 ${long.peak.toFixed(4)}m`);
      }
      // 最高点の近くで撮る（影・体の高さ）。PBI-67: 被弾で跳べないことがあるので AI OFF で開き直し、撮影の前後とも空中なのを確かめる
      await bp.goto(url(`swDefense=1&enemyAI=0&swCamera=1&weapon=greatsword&${JUMP_ONLY}`));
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
  // PBI-10a3: 段差（高さ 0.9m の台。PBI-19a3 で 0.6 から。上からは乗れ、横は壁）とコヨーテ（跳ばずに縁を離れた後も猶予の間は跳べる）
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(step): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(step): ${e.message}`));
    const open = (q = '') => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&${JUMP_ONLY}${q}`);
    // at = [x, y, z] に置いて n tick 進める。keys = [tick, 押す(1)/離す(0), code, shift]（その tick の step より前に出す。1 始まり）。stopZ = ここまで来たら W を離す。tune = 調整値、on = 層
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump;
      const key = (on, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey }));
      const fire = (n) => o.keys.forEach((k) => { if (k[0] === n) key(k[1], k[2], k[3]); });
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
    await open(`&swDefense=1`);
    // 最高点が 0.9m − 角の補正幅（JUMP_CORNER.reach）以上の時だけ乗る（4t まで床、5t から乗る）
    const climb = [];
    let landTick = 0;
    for (const [hold, want] of [60, 1, 4, 5].map((hold) => [hold, jumpCalc(hold).peak >= 0.9 - TUNING.JUMP_CORNER.reach ? 0.9 : 0])) {
      const r = await run({ at: [0, 0, -4.2], n: 110, stopZ: -5.6, keys: [[1, 1, 'KeyW'], [1, 1, 'KeyF'], [1 + hold, 0, 'KeyF']] });
      if (r.bad || r.air || r.jump.length !== 1 || r.land.length !== 2 || Math.abs(r.land[1] - want) > 1e-6 || r.end[1] !== r.land[1]) errors.push(`PBI-10a3 ${hold}t 押しで段差に乗る/乗らないが違う ${JSON.stringify(r)}`);
      landTick ||= r.land[0];
      climb.push(`${hold}t: ${r.land[1].toFixed(2)}m(${r.land[0]}t)`);
    }
    // 横から: 歩き・回避でぶつかっても外（中心が壁から 0.4m）に残る
    const side = [];
    for (const [k, x, z, ax, want] of [['KeyW', 0, -3.7, 2, -4.2], ['KeyS', 0, -8.4, 2, -7.8], ['KeyA', 2.6, -6, 0, 2], ['KeyD', -2.6, -6, 0, -2]]) {
      for (const evade of [false, true]) {
        const r = await run({ at: [x, 0, z], n: 40, keys: [[1, 1, k], ...(evade ? [[2, 1, 'Space', true], [4, 0, 'Space']] : [])] });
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
    const edge = async (N) => { const r = await run({ at: [0, 0.9, -4.9], n: 100, keys: [[1, 1, 'KeyS'], [off.fall[0] + N, 1, 'KeyF'], [off.fall[0] + N + 2, 0, 'KeyF']] }); return { ...r, at: off.fall[0] + N }; };
    for (const [name, W] of [['既定 0.1s', 6]]) {
      const out = [];
      for (const N of [...new Set([0, 1, W, W + 1, 17])]) {
        const r = await edge(N);
        const want = N <= W || N === 17;
        if (r.bad || r.air || r.jump.join() !== (want ? `${r.at}` : '')) errors.push(`PBI-10a3 コヨーテ ${name} 縁を離れて ${N}t 後の押しの結果が違う ${JSON.stringify(r)}`);
        out.push(`${N}t:${r.jump.length ? (N === 17 ? '床から' : '跳ぶ') : '×'}`);
      }
      table.push(`${name} ${out.join(' ')}`);
    }
    // 2 段ジャンプにならない: 跳んで縁を離れた後の押し・コヨーテで跳んだ後の押し。1 回の押しで 2 回跳ばない。段差の上への着地でも先行入力が効く
    const hop = await run({ at: [0, 0.9, -4.7], n: 80, keys: [[1, 1, 'KeyS'], [1, 1, 'KeyF'], [4, 0, 'KeyF'], [5, 1, 'KeyF'], [7, 0, 'KeyF'], [9, 1, 'KeyF'], [11, 0, 'KeyF']] });
    const twice = await run({ at: [0, 0.9, -4.9], n: 80, keys: [[1, 1, 'KeyS'], [6, 1, 'KeyF'], [8, 0, 'KeyF'], [9, 1, 'KeyF'], [11, 0, 'KeyF']] });
    const once = await edge(3);
    const late = await edge(11);
    const top = await run({ at: [0, 0, -4.2], n: 90, stopZ: -5.4, keys: [[1, 1, 'KeyW'], [1, 1, 'KeyF'], [26, 0, 'KeyF'], [30, 1, 'KeyF'], [70, 0, 'KeyF']] });
    const got = [hop, twice, once, late, top].map((r) => r.jump.join('/'));
    if ([hop, twice, once, late, top].some((r) => r.bad || r.air) || got.join() !== `1,6,${once.at},${off.land[0]},1/${top.land[0]}` || Math.abs(top.land[1] - 0.9) > 1e-6 || Math.abs(top.peak - 0.9 - jumpCalc(60).peak) > 2e-3) errors.push(`PBI-10a3 2 段ジャンプになる、または先行入力との組み合わせが違う ${JSON.stringify({ hop, twice, once, late, top })}`);
    console.log(`smoke: PBI-10a3 コヨーテ（縁を離れて N tick 後の押し）${table.join(' | ')} | 跳んだ tick: 跳んで離れて連打 ${got[0]} コヨーテ後に連打 ${got[1]} 猶予内 ${got[2]} 猶予外 ${got[3]}（着地） 段差の上の着地で先行 ${got[4]}`);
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
  // PBI-19a1: 層の列「ジャンプ」グループと、叩きつけ（層 swJump。空中で攻撃を押すと急降下。当たりは PBI-19a2 の節）
  T(async () => {
    const errorsOn = (p, tag) => { p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(${tag}): ${m.text()}`); }); p.on('pageerror', (e) => errors.push(`pageerror(${tag}): ${e.message}`)); };
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    errorsOn(p, 'slam');
    const url = `${pathToFileURL(html).href}?enemyAI=0&swDefense=1&${JUMP_ONLY}`;
    await p.goto(url);
    await p.waitTicks(1);
    // 960x540 で切替の列を開く: 列のボタンが段差・中央のプレイヤー・武器ボタン・ジャンプボタンに重ならない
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
      return {
        col: [Math.min(...btns.map((r) => r.l)), Math.max(...btns.map((r) => r.r)), Math.max(...btns.map((r) => r.b))].map(Math.round), stepLeft: Math.round(avoid.段差.l),
        over: Object.entries(avoid).filter(([, a]) => btns.some((r) => r.l < a.r && a.l < r.r && r.t < a.b && a.t < r.b)).map(([k]) => k), // 列は中で送れるので、画面からのはみ出しは列の枠で見る（全部のボタンに届くかは PBI-71 が見る）
        out: btns.some((r) => r.l < 0) || rect(document.querySelector(`[data-panel="${panel}"]`)).b > innerHeight,
      };
    }, panel);
    await openPanel(p);
    const lay = await measure('layers');
    if (lay.over.length || lay.out) errors.push(`PBI-19a1/70 960x540 切替の列の位置が違う ${JSON.stringify(lay)}`);
    await p.click('button[data-option="layersToggle"]');
    // keys = [tick, 押す(1)/離す(0), code, shift]、js = [tick, 式]。どちらもその tick の step より前。離すのを押すより先に出す
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl;
      const key = (on, code, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey }));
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
    // 踏み切り後 1〜43t の押し: 押さない時より遅く着地しない（同時押しの猶予 0 = 19a1 の挙動。猶予は PBI-19a3 の節）
    const none = await run({ n: 50, keys: J }); const { top } = jumpCalc(60); // top = 頂点の tick
    if (none.land.join() !== `${jumpCalc(60).ticks}`) errors.push(`PBI-19a1 押さない時の着地が計算と違う ${JSON.stringify(none)}`);
    const table = [];
    for (let t = 1; t <= 43; t++) {
      const r = await run({ n: 50, keys: [...J, ...atk(1 + t)] });
      if (r.bad || r.left || r.sw || r.jump.join() !== '1' || r.slam.join() !== `${t <= 5 ? top + 1 : 1 + t}` || r.land.length !== 1 || r.land[0] > none.land[0]) errors.push(`PBI-19a1 踏み切り後 ${t}t の攻撃で急降下しない/着地が遅い ${JSON.stringify(r)}`);
      table.push(r.land[0] - 1);
    }
    // 床は 0m、段差の上は 0.9m に着き、押さない時より早い
    const speeds = [];
    for (const [name, at] of [['床', [0, 0, 3]], ['段差', [0, 0.9, -6]]]) {
        const r = await run({ at, n: 55, keys: [...J, ...atk(20)] });
        if (r.bad || r.left || r.land.length !== 1 || r.y !== at[1] || r.land[0] > none.land[0] - 1) errors.push(`PBI-19a1 ${name} への急降下の着地が違う ${JSON.stringify(r)}`);
      speeds.push(`${name} ${r.land[0]}t`);
    }
    // 縁から落ちている間・同時押し・急降下中の連打（コヨーテで跳ばず、先行入力で着地の tick に 1 回だけ跳ぶ）
    const edge0 = await run({ at: [0, 0.9, -4.9], n: 40, keys: [[1, 1, 'KeyS']] });
    const edge = await run({ at: [0, 0.9, -4.9], n: 40, keys: [[1, 1, 'KeyS'], ...atk(edge0.fall[0] + 3)] });
    const both = await run({ n: 50, keys: [...J, ...atk(1)] });
    const mashKeys = (shift) => [...J.slice(0, 1), [10, 0, 'KeyF'], ...atk(16), [17, 1, 'KeyF'], [18, 0, 'KeyF'], [18, 1, 'Space', shift], [19, 0, 'Space']]; // 着地 19t までに攻撃（shift = 回避）とジャンプを押し直す
    const mash = await run({ n: 60, keys: mashKeys(false) }); const mashEv = await run({ n: 60, keys: mashKeys(true) });
    const brief = (r) => `跳${r.jump.join('/')} 降${r.slam.join('/')} 着${r.land.join('/')}`;
    if (edge.bad || edge.left || edge.slam.length !== 1 || edge.land[0] >= edge0.land[0]) errors.push(`PBI-19a1 縁から落ちる間の攻撃で急降下しない ${JSON.stringify({ edge0, edge })}`);
    if (both.jump.length !== 1 || both.slam.join() !== `${top + 1}` || both.land.length !== 1 || both.sw || both.left) errors.push(`PBI-19a1 同時押しが 1 回跳んで頂点から 1 回降りるにならない ${JSON.stringify(both)}`);
    if ([mash, mashEv].some((m) => m.jump.length !== 2 || m.jump[1] !== m.land[0] || m.slam.length !== 1 || m.land.length !== 2 || m.sw || m.df || m.left)) errors.push(`PBI-19a1 急降下中の連打が、着地の tick の先行入力 1 回にならない ${JSON.stringify([mash, mashEv])}`);
    // 被弾・武器切替で普通の落下に戻り、その後は攻撃もジャンプもできる
    const stops = [];
    for (const [name, src] of [['被弾', 'window.__hurt.hit({ x: 2, y: 0, z: 0 }, window.__gfl.tick)'], ['武器切替', 'document.querySelector(\'[data-option="weaponSwitch"]\').click()']]) {
      const o = { n: 90 };
      const mid = await run({ ...o, keys: [...J, ...atk(18)], js: [[20, src]] });
      const wait = await run({ ...o, keys: [...J, ...atk(1)], js: [[10, src]] });
      await run({ n: 1, keys: [] });
      const next = await run({ n: 260, keys: [...atk(1), [200, 1, 'KeyF'], [240, 0, 'KeyF']] });
      if (mid.left || wait.left || mid.slam.length !== 1 || wait.slam.length || mid.land[0] <= table[17] + 2 || wait.land[0] < none.land[0] || next.sw !== 1 || next.jump.length !== 1 || next.land.length !== 1 || next.slam.length) errors.push(`PBI-19a1 ${name} で急降下が残る ${JSON.stringify({ mid, wait, next })}`);
      stops.push(`${name} ${mid.land[0]}/${wait.land[0]}t`);
    }
    // 急降下中・頂点を待つ間に層 swJump を OFF にしたら、その tick に足元へ戻り、ON に戻しても残らない
    for (const [name, t, at, slam] of [['急降下中', 18, 20, 1], ['待つ間', 1, 10, 0]]) {
      const off = await run({ n: at + 2, keys: [...J, ...atk(t)], js: [[at, 'window.__layers.set("swJump", false)']] });
      const back = await run({ n: 50, on: { swJump: true }, keys: J });
      if (off.left || off.h !== 0 || off.slam.length !== slam || off.land.length || back.slam.length || back.land.join() !== none.land.join()) errors.push(`PBI-19a1 ${name}の層 swJump の OFF で急降下が残る ${JSON.stringify({ off, back })}`);
    }
    const shot = await run({ n: top + 3, keep: true, keys: [...J, ...atk(1)] });
    if (!(shot.h > 0 && shot.h < jumpCalc(60).peak - 0.1)) errors.push(`PBI-19a1 急降下のスクショの高さが違う ${JSON.stringify(shot)}`);
    await p.screenshot({ path: resolve(root, 'screenshots/smoke-jump-slam.png') });
    await p.close();
    console.log(`smoke: PBI-19a1 切替の列 960x540 x${lay.col[0]}-${lay.col[1]} 下端 ${lay.col[2]}（段差の左端 ${lay.stepLeft}）重なり[${lay.over}]`);
    console.log(`smoke: PBI-19a1 急降下 押さない着地 ${none.land[0] - 1}t、踏み切り後 1〜43t の攻撃 → 着地 ${table.join(',')} | 既定の速さ ${speeds.join(' ')} | 縁 ${edge0.land[0]}→${edge.land[0]}t | 同時 ${brief(both)} | 連打 ${brief(mash)} | やめる（急降下中/待ち中）${stops.join(' ')}`);
  });
  // PBI-19a3: 同時押しの猶予（slamGrace）と、段差 0.9m（4t 以下のタップでは乗れない）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamGrace): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamGrace): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&swDefense=1&${JUMP_ONLY}`);
    await p.waitTicks(1);
    // 踏み切りの tick = 1。hold = ジャンプを押す tick 数、atk = 踏み切りから何 tick 後に攻撃を押すか（2 tick で離す）、js = [tick, 式]、climb = 段差へ前進
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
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
    const slammed = (hold) => { const w = jumpCalc(hold); return `${Number(w.peak.toFixed(3)).toFixed(2)}m/${w.top + Math.ceil((w.peak / TUNING.JUMP_SLAM.speed) * 60) - 1}t`; }; const best = slammed(50); // 頂点から降りた時の計算値（着地は踏み切りの次の tick から数える）
    const table = [];
    for (const [hold, name, want] of [[50, '長押し', best], [1, '1t 押し', slammed(1)]]) {
      for (const [grace, G] of [[TUNING.JUMP_SLAM.grace, 5]]) {
        const row = [];
        for (const t of [0, 1, 3, 5, 6, 9, 10]) {
          if (hold === 1 && t > 5) continue;
          const r = await run({ hold, atk: [t] });
          if (r.left || r.n !== '1,1,1,0' || (brief(r) === want) !== (t <= G)) errors.push(`PBI-19a3 ${name} 猶予 ${grace} 踏み切り後 ${t}t の攻撃の結果が違う ${JSON.stringify(r)}`);
          row.push(`${t}t ${brief(r)}`);
        }
        table.push(`${name} 猶予 ${grace}: ${row.join(' ')}`);
      }
    }
    // 待つ間の連打・ヒットストップ中の同時押し（2 つの止め方）は 1 回だけ頂点から降りる。待つ間の被弾・武器切替で残らない（層 OFF は PBI-19a1 の節）
    const mash = await run({ hold: 50, atk: [1, 4] });
    if (mash.n !== '1,1,1,0' || brief(mash) !== best) errors.push(`PBI-19a3 待つ間の連打の結果が違う ${JSON.stringify(mash)}`);
    // PBI-19a4: 猶予内の押しで頂点を待つ間は、猶予の外の再押しでも降りず頂点まで待つ（1 回目 0〜4t × 2 回目 +1〜12t、長押し）
    const re = { bad: [] };
    for (let a = 0; a <= 4; a++) for (let d = 1; d <= 12; d++) {
      const r = await run({ hold: 50, atk: [a, a + d] });
      if (r.left || r.n !== '1,1,1,0' || brief(r) !== best) re.bad.push(`${a}+${d} ${brief(r)}`);
    }
    const mash4 = await run({ hold: 50, atk: [0, 2, 4, 6] });
    if (re.bad.length || mash4.n !== '1,1,1,0' || brief(mash4) !== best) errors.push(`PBI-19a4 待つ間の再押しで降りる ${JSON.stringify({ bad: re.bad, mash4 })}`);
    const stops = [];
    for (const mode of ['keepMove', 'all']) {
      const r = await run({ hold: 60, atk: [3], js: [3, `window.__hitStop.mode = '${mode}'; window.__hitStop.add(8)`] });
      if (r.left || r.n !== '1,1,1,0' || r.peak !== Number(jumpCalc(60).peak.toFixed(3))) errors.push(`PBI-19a3 ヒットストップ（${mode}）中の同時押しが違う ${JSON.stringify(r)}`);
      stops.push(`${mode} ${brief(r)}`);
    }
    for (const [name, src] of [['被弾', 'window.__hurt.hit({ x: 2, y: 0, z: 0 }, window.__gfl.tick)'], ['武器切替', 'document.querySelector(\'[data-option="weaponSwitch"]\').click()']]) {
      const r = await run({ hold: 50, atk: [3], js: [10, src] });
      if (r.left || r.n !== '1,1,0,0' || r.land !== jumpCalc(50).ticks - 1) errors.push(`PBI-19a3 待つ間の${name}で急降下が残る ${JSON.stringify(r)}`);
    }
    // 段差: 4t 以下の押しは最高点が 0.9m − 角の補正幅に届かず床へ、5t 以上は乗る
    const step = [];
    for (const hold of [1, 3, 4, 5, 20]) {
      const r = await run({ hold, climb: true });
      if (r.left || r.n !== '1,1,0,0' || r.y !== (hold <= 4 ? 0 : 0.9) || r.peak >= 0.9 - TUNING.JUMP_CORNER.reach !== hold > 4) errors.push(`PBI-19a3 ${hold}t 押しで段差に乗る/乗らないが違う ${JSON.stringify(r)}`);
      step.push(`${hold}t ${r.peak.toFixed(2)}m→${r.y}m`);
    }
    await p.close();
    console.log(`smoke: PBI-19a3 同時押しの猶予（最高点/着地）${table.join(' | ')} | 連打 ${brief(mash)} | 19a4 再押し 0〜4t×+1〜12t ${60 - re.bad.length}/60 が ${best} 連打 0,2,4,6t ${brief(mash4)} | ヒットストップ中 ${stops.join(' ')} | 段差 0.9m ${step.join(' ')}`);
  });
  // PBI-19a2: 急降下で着地した tick に、足元の半径 slamRadius 内の敵へ 1 回ずつ当たる（高さの差は見ない）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamRadius): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamRadius): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&${JUMP_ONLY}`);
    await p.waitTicks(1);
    // atk = 踏み切りから何 tick 後に攻撃を押すか（2 tick で離す。null = 押さない）。around = 足元からの距離の列（敵を等角度に置く。なければ初期配置、残りの敵は遠くへ）
    // hits = [tick, 当たった数] の列、stop = ヒットストップで止まった step、move = 敵の最大の移動 (m)
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__slamHome ??= E.map((e) => e.clone());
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
        if (n === 50) { key(0, 'KeyF'); key(0, 'Space'); res({ ...r, slams: j.slams - c[1], stop: G.stoppedSteps - c[2], sfx: (window.__sfx?.requested?.hit ?? 0) - c[3], drop: j.slamDrop, left: j.airborne || j.slamming }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    /** 着地の tick にだけ want 体へ当たったか（want = 0 なら 1 度も当たらない） */
    const ok = (r, want, y = 0) => !r.left && r.y === y && r.land > 0 && JSON.stringify(r.hits) === (want ? JSON.stringify([[r.land, want]]) : '[]');
    // 踏み切り後 1〜43t の 1 tick 刻み（初期配置で半径 2.1m 以内は 2 体）。押さない着地は 0
    const table = [];
    for (let t = 1; t <= 43; t++) {
      const r = await run({ atk: t });
      if (r.slams !== 1 || !ok(r, 2)) errors.push(`PBI-19a2 踏み切り後 ${t}t の急降下の当たりが違う ${JSON.stringify(r)}`);
      table.push(r.hits.reduce((s, h) => s + h[1], 0));
    }
    const plain = await run({ atk: null });
    if (!ok(plain, 0)) errors.push(`PBI-19a2 普通の着地で当たる ${JSON.stringify(plain)}`);
    // 初期配置と、境目の ±0.05m に 3 体ずつ（床・段差 0.9m の上）
    const radii = [];
    for (const [radius, want] of [[TUNING.JUMP_SLAM.radius, 2]]) {
      const around = [0, 1, 2, 3, 4, 5].map((i) => radius + (i % 2 ? 0.05 : -0.05));
      const r = await run({ atk: 12 });
      const floor = await run({ atk: 12, at: [2.5, 0, 1], around });
      const step = await run({ atk: 12, at: [0, 0.9, -6], around });
      if (!ok(r, want) || !ok(floor, 3) || !ok(step, 3, 0.9)) errors.push(`PBI-19a2 半径 ${radius}m の当たりが違う ${JSON.stringify([r, floor, step])}`);
      radii.push(`${radius}m ${[r, floor, step].map((q) => q.hits[0]?.[1] ?? 0).join('/')}`);
    }
    // 層 swHit: 敵 1 体で、OFF なら叩きつけの止め（落差の分）だけで、のけぞり・音はなし、ON なら全部動く（止めは 1 ヒット = 3 step を足す。続けて 2 回目も同じ）
    const layersOn = [];
    const one = async (on) => { const r = await run({ atk: 12, around: [1.5], on: { swHit: false, ...on } }); if (!ok(r, 1)) errors.push(`PBI-19a2 敵 1 体への当たりが 1 回でない ${JSON.stringify(r)}`); return [r.stop - slamStop(r.drop), r.move > 0.1 ? 1 : 0, r.sfx].join(); };
    for (const [name, on, want] of [['OFF', {}, '0,0,0'], ['ON', { swHit: true }, '3,1,1'], ['ON 2 回目', { swHit: true }, '3,1,1']]) {
      const got = await one(on);
      if (got !== want) errors.push(`PBI-19a2 ヒットの層「${name}」の動きが違う ${got}（期待 ${want}）`);
      layersOn.push(`${name} ${got}`);
    }
    await p.close();
    console.log(`smoke: PBI-19a2 叩きつけの当たり 1〜43t の攻撃 → ${table.join('')} 体 | 押さない ${plain.hits.length} | 半径（初期配置/床の境目/段差の境目）${radii.join(' ')} | 止め（叩きつけの分を引く）,のけぞり,音 ${layersOn.join(' / ')}`);
  });
  // PBI-19b1: 叩きつけの止め（層 swJump）。同時押しで頂点から降り、叩き始めの高さ（jumpHeight）5 点で足した止めの step を表に出す。
  // 高いほど減らない・当たらない着地では足さない・step は落差 × JUMP_SLAM_STOP.stepsPerMeter の四捨五入・ヒットの層 ON では HIT_STOP の分に足す・ヒットの層によらず当たりと着地点が同じ。スクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamStop): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamStop): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&${REACT_OFF}&${JUMP_ONLY}`);
    await p.waitTicks(1);
    // hold = ジャンプを押す tick 数（省略 = 最高点まで。頂点 = 叩き始めの高さ）。far = 敵を遠くへ。shotAt = 着地から何 tick 後に止めて返すか（スクショ用）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamStop; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__stopHome ??= E.map((e) => e.clone());
      for (const [k, v] of Object.entries({ swHit: false, ...o.on })) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.far) e.set(50 + i, 0, 50); else if (o.at) e.set(P.x + (i < 2 ? 1 - 2 * i : 50 + i), 0, P.z + (i < 2 ? 1.2 : 50)); else e.copy(window.__stopHome[i]); });
      const c = [j.lands, G.stoppedSteps, S.count]; let last = G.hits; let n = 0; const r = { land: 0, hits: [], at: '' };
      const fire = (m) => { if (m === 1) { key(1, 'KeyF'); key(1, 'Space'); } if (m === 3) key(0, 'Space'); if (m === 1 + o.hold) key(0, 'KeyF'); };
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
    const HIT_STEPS = Math.min(TUNING.HIT_STOP.maxStepsPerSwing, TUNING.HIT_STOP.firstHitSteps + TUNING.HIT_STOP.extraHitSteps); // ヒットの層だけの止め（剣。2 体に当たる）
    for (const hold of [1, 5, 9, 13, 60]) {
      const on = await run({ hold }); const far = await run({ hold, far: true }); const fb = await run({ hold, on: { swHit: true } }); const want = slamStop(on.drop);
      if (!same(on, fb) || on.hits.length !== 1 || on.hits[0][1] !== 2 || on.hits[0][2] !== 2 || on.stop < prev || on.stop <= 0 || on.stop !== want || on.added !== 1 || far.stop || far.added || far.hits.length || fb.stop !== HIT_STEPS + on.stop) errors.push(`PBI-19b1 ${hold}t 押し の止めが違う ${JSON.stringify({ on, far, fb: fb.stop, want })}`);
      prev = on.stop;
      table.push(`${hold}t(落差 ${on.drop.toFixed(2)}) ${on.stop}/${fb.stop}`);
    }
    // 段差 0.9m の上で 1.2m（落差 1.2m）: 床と同じ step
    const st = await run({ at: [0, 0.9, -6] });
    if (st.left || st.hits[0]?.[1] !== 2 || st.stop !== prev || st.at !== '0.000,0.900,-6.000') errors.push(`PBI-19b1 段差の上の止めが違う ${JSON.stringify({ st, prev })}`);
    // スクショ: 1.2m・ヒットの層 ON で着地から 5 tick（ヒットの層の 3 step を過ぎてもまだ止まっている）
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      await p.waitTicks(10); // 前のスクショで途中のまま返した止めを終わらせる
      const r = await run({ shotAt: 5, on: { swHit: true } });
      await shotLabel(p, `叩きつけの止め  1.2m 着地+5 tick 止め ${r.stop} step`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-stop-${w}.png`) });
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    console.log(`smoke: PBI-19b1 叩きつけの止め（step/m 4。押す長さ: 叩きつけだけ/ヒットの層 ON）${table.join(' | ')} | 敵なし 0 | 段差の上 1.2m ${st.stop} -> screenshots/smoke-jump-slam-stop-{960,390}.png`);
  });
  // PBI-19b3: 叩きつけの沈み（層 swJump と swCamera）。同時押しで頂点から降り、叩き始めの高さ（jumpHeight）5 点で沈みの深さ（目標 dip と、カメラに掛かった最も深い値）を表に出す。
  // 高いほど減らない・当たる敵がいない着地でも沈む・沈んでいる途中の層 swJump の OFF で残らない（swCamera OFF は PBI-76 の節）。スクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamSink): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamSink): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&swCamera=1&${JUMP_ONLY}`);
    await p.waitTicks(1);
    // hold = ジャンプを押す tick 数（省略 = 最高点まで。頂点 = 叩き始めの高さ）。far = 敵を遠くへ。shotAt = 着地から何 tick 後に止めて返すか（スクショ用）。cutAt = 着地から何 tick 後に層 swJump を OFF にするか（2 tick 後に返す）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamSink; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__sinkHome ??= E.map((e) => e.clone());
      for (const [k, v] of Object.entries({ swHit: false, swJump: true, ...o.on })) window.__layers.set(k, v);
      P.set(0, 0, 0); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.far) e.set(50 + i, 0, 50); else e.copy(window.__sinkHome[i]); });
      const c = [j.lands, S.count]; let last = G.hits; let n = 0; let deep = 0; const r = { land: 0, hits: [], at: '' };
      const fire = (m) => { if (m === 1) { key(1, 'KeyF'); key(1, 'Space'); } if (m === 3) key(0, 'Space'); if (m === 1 + o.hold) key(0, 'KeyF'); };
      const f = () => {
        n++;
        if (!r.land && j.lands > c[0]) { r.land = n; r.at = [P.x, P.y, P.z].map((v) => v.toFixed(3)).join(); }
        if (G.hits !== last) { r.hits.push([n, G.hits - last, G.lastHitDamage]); last = G.hits; }
        deep = Math.max(deep, -S.offset);
        if (o.cutAt && r.land && n === r.land + o.cutAt) { r.before = S.offset; window.__layers.set('swJump', false); }
        if (o.cutAt && r.land && n === r.land + o.cutAt + 2) { key(0, 'KeyF'); res({ ...r, rest: S.offset, left: j.airborne }); return; }
        if (n === (o.shotAt !== undefined && r.land ? r.land + o.shotAt : 90)) { key(0, 'KeyF'); res({ ...r, deep, dip: S.last.dip, drop: S.last.drop, added: S.count - c[1], rest: S.offset, left: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const table = []; let prev = 0;
    for (const hold of [1, 5, 9, 13, 60]) {
      const on = await run({ hold }); const far = await run({ hold, far: true });
      if (on.left || on.hits.length !== 1 || on.hits[0][1] !== 2 || on.hits[0][2] !== 2 || on.deep < prev || on.deep <= 0 || on.added !== 1 || Math.abs(on.dip - on.drop * TUNING.JUMP_SLAM_SINK.dipPerMeter) > 1e-9 || on.rest
        || far.hits.length || far.added !== 1 || Math.abs(far.deep - on.deep) > 1e-9) errors.push(`PBI-19b3 ${hold}t 押し の沈みが違う ${JSON.stringify({ on, far })}`);
      prev = on.deep;
      table.push(`${hold}t(落差 ${on.drop.toFixed(2)}) ${on.dip.toFixed(3)}/${on.deep.toFixed(3)}m 敵なし ${far.deep.toFixed(3)}`);
    }
    const cut = await run({ cutAt: 2 });
    if (!cut.land || !(cut.before < 0) || cut.rest || cut.left) errors.push(`PBI-19b3 沈みの途中の層 swJump の OFF で沈みが残る ${JSON.stringify(cut)}`);
    // スクショ: 1.2m で着地した tick（一番深く沈んだところ）
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      await p.waitTicks(10); // 前の run で途中のまま返した止めを終わらせる
      const r = await run({ shotAt: 0 });
      await shotLabel(p, `叩きつけの沈み  1.2m 着地の tick 沈み ${(-r.rest).toFixed(3)}m`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-sink-${w}.png`) });
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    console.log(`smoke: PBI-19b3 叩きつけの沈み（m/m 0.2。押す長さ: 目標/実測の最深）${table.join(' | ')} | 途中の OFF ${cut.before.toFixed(3)} → ${cut.rest} -> screenshots/smoke-jump-slam-sink-{960,390}.png`);
  });
  // PBI-19b2: 叩きつけの輪（層 swJump）。同時押しで頂点から降り、当たりの半径（slamRadius）3 点で輪の外径の最大が ±0.05m。段差 0.9m の上では着地面の高さに出る。
  // 当たる敵がいない着地でも出る・輪が出ている途中の層 swJump の OFF で消える。
  // 844x390 で全グループ全開の時、列のボタンとジャンプボタンの重なり（横 px）が 1.41px を超えない。スクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamRing): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamRing): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&${JUMP_ONLY}`);
    await p.waitTicks(1);
    // at = 足元の位置、far = 敵を遠くへ、shotAt = 着地から何 tick 後に止めて返すか（スクショ用）。cutAt = 着地から何 tick 後に層 swJump を OFF にして返すか
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamRing; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__ringHome ??= E.map((e) => e.clone());
      for (const [k, v] of Object.entries({ swHit: false, swJump: true, ...o.on })) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.far) e.set(50 + i, 0, 50); else if (o.at) e.set(P.x + (i < 2 ? 1 - 2 * i : 50 + i), 0, P.z + (i < 2 ? 1.2 : 50)); else e.copy(window.__ringHome[i]); });
      const c = [j.lands, S.count]; let last = G.hits; let n = 0; let wide = 0; let seen = 0; const r = { land: 0, hits: [], at: '', ring: '' };
      const fire = (m) => { if (m === 1) { key(1, 'KeyF'); key(1, 'Space'); } if (m === 3) key(0, 'Space'); };
      const f = () => {
        n++;
        if (!r.land && j.lands > c[0]) { r.land = n; r.at = [P.x, P.y, P.z].map((v) => v.toFixed(3)).join(); r.ring = S.visible ? [S.last.x, S.last.y, S.last.z].map((v) => v.toFixed(3)).join() : ''; }
        if (G.hits !== last) { r.hits.push([n, G.hits - last, G.lastHitDamage]); last = G.hits; }
        wide = Math.max(wide, S.radius); if (S.visible) seen++;
        if (o.cutAt && r.land && n === r.land + o.cutAt) { r.before = S.radius; window.__layers.set('swJump', false); key(0, 'KeyF'); res({ ...r, vis: S.visible, left: j.airborne }); return; }
        if (n === (o.shotAt !== undefined && r.land ? r.land + o.shotAt : 60)) { key(0, 'KeyF'); res({ ...r, wide, seen, max: S.last.radius, added: S.count - c[1], vis: S.visible, left: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const table = [];
    for (const radius of [TUNING.JUMP_SLAM.radius]) {
      const on = await run({}); const far = await run({ far: true });
      if (on.left || on.hits.length !== 1 || on.hits[0][1] !== 2 || on.hits[0][2] !== 2 || !on.land || on.added !== 1 || Math.abs(on.wide - radius) > 0.05 || Math.abs(on.max - radius) > 1e-9 || on.ring !== on.at || on.vis || !on.seen
        || far.hits.length || far.added !== 1 || Math.abs(far.wide - radius) > 0.05) errors.push(`PBI-19b2 半径 ${radius}m の輪が違う ${JSON.stringify({ on, far })}`);
      table.push(`${radius}m→${on.wide.toFixed(3)}m（${on.seen}t 当たり ${on.hits.map((h) => h[1]).join() || 0} 敵なし ${far.wide.toFixed(3)}m）`);
    }
    // 段差 0.9m の上: 輪は着地面の高さ（0.9m）に出る
    const st = await run({ at: [0, 0.9, -6] });
    if (st.left || st.hits[0]?.[1] !== 2 || st.at !== '0.000,0.900,-6.000' || st.ring !== st.at || Math.abs(st.wide - 2.1) > 0.05) errors.push(`PBI-19b2 段差の上の輪が違う ${JSON.stringify({ st })}`);
    const cut = await run({ cutAt: 6 });
    if (!cut.land || !(cut.before > 0) || cut.vis || cut.left) errors.push(`PBI-19b2 輪の途中の層 swJump の OFF で輪が残る ${JSON.stringify(cut)}`);
    // スクショ: 半径 2.1m で着地から 8 tick（叩きつけの止め 5 step の後の、広がる途中の輪）。PBI-69: HUD の hits はページの累計なので、撮る前に読み込み直して 0 から数え、
    // HUD の hits = G.hits = この 1 回の当たり数 を確かめる（S045 の 20/22 は前の run の累計の差だった）
    const shots = [];
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      await p.goto(`${pathToFileURL(html).href}?enemyAI=0&${JUMP_ONLY}`);
      await p.waitTicks(1);
      const r = await run({ shotAt: 8 });
      const hud = await p.evaluate(() => ({ text: document.querySelector('[data-ui="hud"]')?.textContent ?? '', total: window.__gfl.hits }));
      const own = r.hits.reduce((a, x) => a + x[1], 0);
      if (hud.text !== `hits: ${hud.total}` || hud.total !== own || !own) errors.push(`PBI-69 19b2 ${w} のスクショで HUD の hits と当たり数が合わない ${JSON.stringify({ hud, own })}`);
      shots.push(`${w} HUD ${hud.text.replace('hits: ', '')}/当たり ${own}`);
      await shotLabel(p, `叩きつけの輪  着地 +8t 輪の外径 ${r.wide.toFixed(2)}m  当たり ${own}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-ring-${w}.png`) });
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.close();
    // 844x390 で切替の列を開く: 列のボタンとジャンプボタンの重なり（横 px。縦も重なるものだけ）
    const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true });
    const lp = await lightDraw(await ctx.newPage());
    lp.on('pageerror', (e) => errors.push(`pageerror(slamRing 844): ${e.message}`));
    await lp.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swDefense=1&enemyAI=0&weapon=greatsword&${JUMP_ONLY}`);
    await lp.evaluate(() => new Promise((res) => window.__smokeRaf(res)));
    await openPanel(lp);
    const ov = await lp.evaluate(() => {
      const j = document.querySelector('[data-option="jumpButton"]').getBoundingClientRect(); let mx = 0;
      for (const col of document.querySelectorAll('[data-panel^="layers"]')) {
        const c = col.getBoundingClientRect();
        for (const b of col.querySelectorAll('button')) { const r = b.getBoundingClientRect(); if (!r.width) continue; const ox = Math.min(r.right, j.right) - Math.max(r.left, j.left); const oy = Math.min(r.bottom, c.bottom, j.bottom) - Math.max(r.top, c.top, j.top); if (ox > 0 && oy > 0) mx = Math.max(mx, ox); }
      }
      return { mx };
    });
    await ctx.close();
    if (ov.mx > 1.41) errors.push(`PBI-19b2 844x390 の列とジャンプボタンが重なる ${JSON.stringify(ov)}`);
    console.log(`smoke: PBI-19b2 叩きつけの輪（半径→外径の最大）${table.join(' | ')} | 段差の上 高さ ${st.ring.split(',')[1]}m 外径 ${st.wide.toFixed(3)}m | 途中の OFF 外径 ${cut.before.toFixed(2)} → ${cut.vis ? '残る' : '消える'} | 844x390 列との重なり 横 ${ov.mx.toFixed(2)}px | スクショ ${shots.join(' ')} -> screenshots/smoke-jump-slam-ring-{960,390}.png`);
  });
  // PBI-19b4: 叩きつけの予兆円（層 swJump）。同時押しで頂点から降りる間、円の半径が当たりの半径（slamRadius）3 点で ±0.05m、
  // 着地の直前の円の中心 = 実際の着地点（段差 0.9m の上でも着地面の高さ）。着地・被弾・武器切替・層 OFF の後は残らない。
  // スクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(slamTele): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(slamTele): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&${JUMP_ONLY}`);
    await p.waitTicks(1);
    // at = 足元の位置、cut = 円が出て 2 tick 後に実行する式（被弾・武器切替・層 OFF）、shotAt = 円が出て何 tick 後に止めて返すか（スクショ用）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const P = window.__player.position; const j = window.__jump; const G = window.__gfl; const S = window.__slamTelegraph; const E = window.__enemies.map((e) => e.root.position);
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__teleHome ??= E.map((e) => e.clone());
      j.reset(); // 前の run の落下（武器切替・被弾の後）を残さない
      for (const [k, v] of Object.entries({ swHit: false, swJump: true, ...o.on })) window.__layers.set(k, v);
      P.set(...(o.at || [0, 0, 0])); j.lastX = P.x; j.lastZ = P.z;
      E.forEach((e, i) => { if (o.at) e.set(P.x + (i < 2 ? 1 - 2 * i : 50 + i), 0, P.z + (i < 2 ? 1.2 : 50)); else e.copy(window.__teleHome[i]); });
      // 着地から 10 tick 見る（叩きつけの止め 5 step を次の run に残さない）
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
        const end = o.shotAt !== undefined ? (first ? first + o.shotAt : 0) : r.land ? r.land + 10 : r.cut >= 0 ? r.cut + 3 : 0;
        if (n === end || n === 90) { key(0, 'KeyF'); res({ ...r, seen, lo: seen ? lo : 0, hi, center, after, vis: S.visible, slamming: j.slamming, left: j.airborne }); return; }
        fire(n + 1);
        window.__smokeRaf(f);
      };
      fire(1);
      window.__smokeRaf(f);
    }), o);
    const table = [];
    for (const radius of [TUNING.JUMP_SLAM.radius]) {
      const on = await run({});
      if (on.left || on.hits.length !== 1 || on.hits[0][1] !== 2 || on.hits[0][2] !== 2 || !on.land || !on.seen || Math.abs(on.lo - radius) > 0.05 || Math.abs(on.hi - radius) > 0.05 || on.center !== on.at || on.after || on.vis) errors.push(`PBI-19b4 半径 ${radius}m の予兆円が違う ${JSON.stringify({ on })}`);
      table.push(`${radius}m→${on.lo.toFixed(3)}〜${on.hi.toFixed(3)}m（${on.seen}t 当たり ${on.hits.map((h) => h[1]).join() || 0}）`);
    }
    // 段差 0.9m の上: 円は着地面の高さ（0.9m）に出て、中心は着地点
    const st = await run({ at: [0, 0.9, -6] });
    if (st.left || st.hits[0]?.[1] !== 2 || st.at !== '0.000,0.900,-6.000' || st.center !== st.at || Math.abs(st.hi - 2.1) > 0.05 || st.after) errors.push(`PBI-19b4 段差の上の予兆円が違う ${JSON.stringify({ st })}`);
    // スクショ: 半径 2.1m で円が出て 1 tick（急降下の途中）
    for (const [w, h] of [[960, 540], [390, 844]]) {
      await p.setViewportSize({ width: w, height: h });
      const r = await run({ shotAt: 1 });
      if (!r.vis) errors.push(`PBI-19b4 スクショ ${w} で予兆円が見えない ${JSON.stringify(r)}`);
      await shotLabel(p, `叩きつけの予兆円  急降下中 円の半径 ${r.hi.toFixed(2)}m`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-jump-slam-telegraph-${w}.png`) });
    }
    await p.evaluate(() => document.getElementById('smoke-label')?.remove());
    await p.setViewportSize({ width: 960, height: 540 });
    // 急降下の途中の被弾・武器切替・層 OFF: その後 3 tick 円が出ない
    const cuts = [];
    for (const [name, src] of [['被弾', 'window.__hurt.hit({ x: 2, y: 0, z: 0 }, window.__gfl.tick)'], ['武器切替', 'document.querySelector(\'[data-option="weaponSwitch"]\').click()'], ['層 OFF', 'window.__layers.set("swJump", false)']]) {
      const r = await run({ cut: src });
      if (r.cut < 0 || r.after > 1 || r.vis) errors.push(`PBI-19b4 ${name}の後に予兆円が残る ${JSON.stringify(r)}`);
      cuts.push(`${name} ${r.vis || r.after > 1 ? '残る' : '消える'}`);
    }
    await p.close();
    console.log(`smoke: PBI-19b4 叩きつけの予兆円（半径→円の半径 最小〜最大）${table.join(' | ')} | 段差の上 高さ ${st.center.split(',')[1]}m 中心=着地点 ${st.center === st.at ? '一致' : '差'} | ${cuts.join(' ')} -> screenshots/smoke-jump-slam-telegraph-{960,390}.png`);
  });
  // PBI-08a1: 草の揺れ（層 propSway。既定 OFF。グループ「プロップ」）。tick 送り。剣の 1 振りで、刃の先端の円（外端半径）から 0/0.5/1/1.5/2/2.5m 外の輪（120 点）の最大角を表に出す
  // （遠いほど増えない・届く距離 1.5m 以上は 0。当たった振り/空振りの両方）。9 武器で、振りの範囲の角度の中の草は回転の向き（回らない武器は向いている方）へ倒れる。
  // 層 ON/OFF で当たり・敵の位置が毎 tick 一致（敵 AI ON）、OFF で草なし。URL の往復。ON/OFF のスクショ 960x540・390x844
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propSway): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propSway): ${e.message}`));
    const DS = [0, 0.5, 1, 1.5, 2, 2.5];
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propSway=1`);
    await p.waitTicks(1);
    // o.ring: 半径 0.25〜3.5m・48 方向の点で向きを見る / o.ds: 外端 + d の輪で最大角。o.far = 敵を遠くへ（空振り）
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const S = window.__propSway; const P = window.__player.position; const pv = window.__player.swordPivot; const G = window.__gfl;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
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
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&${HIT_BOTH}&propSway=${on}`);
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
    console.log(`smoke: PBI-08a1 草の揺れ（強さ 50° 届く距離 1.5m。剣の外端からの距離: 当たり/空振りの最大角）${tab.join(' | ')}（当たり ${hit.hits}） | 向き 一致/範囲内 ${dirs.join(' ')} | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} 草 ${tr[0].shown}/${tr[1].shown} 倒れた最大 ${tr[0].bent}） -> screenshots/smoke-prop-sway-{on,off}-{960,390}.png`);
  });
  // PBI-08a2: 吊り下げ物の揺れ（層 propHang。既定 OFF。グループ「プロップ」）。tick 送り。敵を遠くへ置いて剣の 1 振り（空振り）。
  // プレイヤーからの距離の輪（各 120 点）で、刃が当たる 5 点（刃の内側）と風圧だけの 5 点（刃の外）の最大振れ角・止まるまでの秒を表に出す
  // （当たり > 風圧、風圧は遠いほど増えない）。減衰 5 点で止まるまでの秒が減る。層 ON/OFF で当たり・敵の位置が毎 tick 一致（敵 AI ON）、OFF でランタンなし。
  // URL の往復。ON/OFF のスクショ 960x540・390x844（読み込み直して同じ tick）。PBI-08a4: 実際のジャンプの急降下・叩きつけ（跳ぶ高さ 5 点）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propHang): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propHang): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propHang=1`);
    await p.waitTicks(1);
    // o.rs: プレイヤーからの半径 (m) の輪 120 点ずつ。剣の 1 振り（敵は遠く）の後、全部止まるまで（上限 o.max tick）進める
    const run = (o) => p.evaluate((o) => new Promise((res) => {
      const H = window.__propHang; const G = window.__gfl;
      const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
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
    const t = await run({ rs: [...RH, ...RW], max: 900 });
    const hitR = t.rows.slice(0, 5); const windR = t.rows.slice(5);
    const nonInc = (a) => a.every((v, i) => i === 0 || v <= a[i - 1] + 1e-9);
    if (t.hits || t.rows.some((r) => !r.n || r.still) || hitR.some((r) => r.peak < 30) || windR.some((r) => !(r.peak > 0 && r.peak < Math.min(...hitR.map((h) => h.peak)) / 2)) || !nonInc(windR.map((r) => r.peak)) || !nonInc(windR.map((r) => r.stop)) || Math.max(...windR.map((r) => r.stop)) >= Math.min(...hitR.map((r) => r.stop))) errors.push(`PBI-08a2 当たり/風圧の最大振れ角・止まるまでの秒が違う ${JSON.stringify(t)}`);
    const tab = [...RH.map((r, i) => `当たり ${r}m ${hitR[i].peak.toFixed(1)}°/${hitR[i].stop.toFixed(2)}s`), ...RW.map((r, i) => `風圧 ${r}m ${windR[i].peak.toFixed(1)}°/${windR[i].stop.toFixed(2)}s`)];
    // PBI-08a3: 高さ差。剣の 1 振り（半径 1.5m の輪 = 刃が当たる距離）で、ランタンの高さを刃の高さから dh ずらした輪 5 つの最大振れ角。
    // 地上の振り（ランタンは刃の上）と、ジャンプ中の振り（ジャンプは振りの途中に始められないので、プレイヤーを最高点 JUMP.height に置いたまま振る。ランタンは刃の下）。
    // ジャンプ中は静止したランタンの高さの輪も足す（実際の配置: 刃との差 0.86m）。読み込み直して 1 回ずつ
    const DH = [0, 0.4, 0.8, 1.2, 1.6]; const hgt = {};
    for (const jump of [0, 1]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propHang=1&swJump=1`);
      await p.waitTicks(1);
      hgt[jump] = await p.evaluate(({ DH, jump }) => new Promise((res) => {
        const H = window.__propHang; const P = window.__player;
        const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        window.__enemies.forEach((e, i) => e.root.position.set(50 + i, 0, 50));
        const hy = jump ? window.__T.JUMP.height : 0;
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
    // PBI-08a4: 実際のジャンプの急降下・叩きつけ（?swJump=1&propHang=1）。ジャンプを 1/3/5/8/40 tick 押し、
    // 踏み切りの次の tick に攻撃（同時押しの猶予で頂点から急降下）。半径 1.5m・静止したランタンの高さの輪（120 点）で、急降下中だけ／着地の叩きつけだけの最大振れ角。
    // 地上の振り（08a3 の地上 dh0 = 08a2 の 1.5m）との差を出す。急降下は高さによらず > 0、叩きつけは落差に単調増・地上以上（PBI-08a5 叩きつけの風圧。S050 は地上より小さかった）
    const HOLD = [1, 3, 5, 8, 40]; const slamT = [];
    for (const hold of HOLD) {
      const row = { hold };
      for (const only of ['descent', 'impact']) {
        await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propHang=1&${JUMP_ONLY}`);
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
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&${HIT_BOTH}&propHang=${on}`);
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
    console.log(`smoke: PBI-08a2 吊り下げ物の揺れ（倍率 1・減衰 1.6。プレイヤーからの距離: 最大振れ角/止まるまで）${tab.join(' | ')} | 08a3 高さ差（1.5m）${htab} | 08a4/08a5 実ジャンプ（1.5m・静止ランタンの高さ）${stab} | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} ランタン ${tr[0].shown}/${tr[1].shown} 揺れた最大 ${tr[0].swung}） | 同 tick スクショ ${shots.map((x) => `${x.w}${x.on ? 'ON' : 'OFF'} t${x.tick} 当たり ${x.total}`).join(' ')} -> screenshots/smoke-prop-hang-{on,off}-{960,390}.png`);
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
    const tab = {};
    for (const weapon of WEAPONS) {

      await p.goto(`${pathToFileURL(html).href}?weapon=${weapon}&enemyAI=0&propRoll=1`);
      await p.waitTicks(1);
      tab[weapon] = await p.evaluate((MU) => new Promise((res) => {
        const R = window.__propRoll; const G = window.__gfl;
        const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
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
    const dec = (a) => a.every((v, i) => i === 0 || v < a[i - 1]);
    for (const w of WEAPONS) {
      const t = tab[w];
      if (t.hits || t.rows.some((r) => !r.n || r.still || r.multi || r.d - r.dMin > 0.02) || !dec(t.rows.map((r) => r.d)) || !dec(t.rows.map((r) => r.t)) || t.dirOk !== t.dirN || (w === 'sword' && t.turn.split('/').length !== 1)) errors.push(`PBI-08b1 ${w} の移動距離・止まるまでの秒・向きが違う ${JSON.stringify(t)}`);
    }
    for (let g = 0; g < MU.length; g++) if (!(tab.sword.rows[g].d < tab.greatsword.rows[g].d && tab.greatsword.rows[g].d < tab.hammer.rows[g].d)) errors.push(`PBI-08b1 摩擦 ${MU[g]} で武器の強さの順に遠くへ行かない`);
    // 層 ON/OFF: 敵 AI ON・剣で 2 振り。当たり・敵とプレイヤーの位置が毎 tick 一致、OFF で樽なし
    const tr = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&${HIT_BOTH}&propRoll=${on}`);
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
    console.log(`smoke: PBI-08b1 樽が転がる（倍率 1。摩擦→移動距離/止まるまで）${WEAPONS.map((w) => `${w} ${row(w)}（押した点 ${tab[w].rows[0].n}）`).join(' | ')} | 向き 一致 ${WEAPONS.map((w) => `${tab[w].dirOk}/${tab[w].dirN}`).join(' ')} 剣の回り ${tab.sword.turn} | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} 樽 ${tr[0].shown}/${tr[1].shown} 動いた ${tr[0].moved}/${tr[1].moved}） | 同 tick スクショ ${shots.map((x) => `390${x.on ? 'ON' : 'OFF'} t${x.tick} 当たり ${x.total}`).join(' ')} -> screenshots/smoke-prop-roll-{on,off}-390.png`);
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
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&${JUMP_ONLY}&propRoll=1`);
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
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&${HIT_BOTH}&swDefense=1&${JUMP_ONLY}&propRoll=${on}`);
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
  // (2) 消える秒: 場の木箱を耐久の回数（既定 3。振るたびに木箱を元の位置へ戻す）で割り、破片が全部消えるまでのシミュレーション秒を実測（PROP_BREAK.debrisLife）
  // (3) 敵 AI ON で層 ON/OFF の当たり・敵とプレイヤーの位置が毎 tick 一致 (4) 割れる瞬間のスクショ 390x844・960x540（読み込み直して同じ tick）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propBreak): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propBreak): ${e.message}`));
    const DUR = [TUNING.PROP_BREAK.breakHits]; const GAP = 50;
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=1&propBreak=1`);
    await p.waitTicks(1);
    const dur = await p.evaluate(([DUR, GAP]) => new Promise((res) => {
      const R = window.__propRoll; const G = window.__gfl; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
      const rows = []; let di = 0; let n = 0; const h0 = G.hits;
      const start = () => {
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
    // (2) 消える秒（場の木箱。既定の耐久の回数だけ振る。押されて離れるので、振るたびに木箱を元の位置へ戻す）
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=1&propBreak=1`);
    await p.waitTicks(1);
    await p.addInitScript(() => { window.__crateHome = () => { for (const b of window.__propRoll.barrels) if (b.kind && !b.broken) { b.x = b.x0; b.z = b.z0; b.vx = b.vz = 0; b.moving = false; } }; });
    await p.reload();
    await p.waitTicks(1);
    const life = await p.evaluate(([HITS, GAP]) => new Promise((res) => {
      const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const crates = R.barrels.filter((b) => b.kind); const gone = crates.map(() => -1); let n = 0; let top = 0; let peak = 0;
      const f = () => {
        n++; for (let s = 0; s < HITS; s++) { if (n === 1 + s * GAP) { window.__crateHome(); key(1, 'Space'); } if (n === 3 + s * GAP) key(0, 'Space'); }
        crates.forEach((b, i) => {
          const alive = b.debris.filter((d) => d.mesh.visible).length;
          for (const d of b.debris) if (d.mesh.visible) top = Math.max(top, d.y);
          if (b.broken && !alive && gone[i] < 0) gone[i] = R.time - b.brokeTime;
        });
        peak = Math.max(peak, R.debrisAlive);
        if (n < HITS * GAP + 100) { window.__smokeRaf(f); return; }
        res({ gone, top, peak, alive: R.debrisAlive, broken: R.brokenCount, shownCrates: crates.filter((b) => b.obj.visible).length, meshes: crates.flatMap((b) => b.debris).filter((d) => d.mesh.visible).length });
      };
      window.__smokeRaf(f);
    }), [DUR[0], GAP]);
    const LIFE = TUNING.PROP_BREAK.debrisLife; const DT = 1 / 60; // LOOP.fixedDt
    if (life.broken !== 2 || life.gone.some((g) => g < LIFE - 1e-6 || g > LIFE + DT + 1e-6) || life.alive || life.meshes || life.shownCrates || !(life.top > 0.3) || life.peak !== 16) errors.push(`PBI-08b2 破片が debrisLife 秒で消えない、または残る ${JSON.stringify(life)}`);
    // (3) 敵 AI ON で層 ON/OFF（既定の耐久 3・剣で 3 振り。振るたびに木箱を元の位置へ戻す）
    const tr = [];
    for (const on of [1, 0]) {
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&${HIT_BOTH}&swDefense=1&propRoll=1&propBreak=${on}`);
      await p.waitTicks(1);
      tr.push(await p.evaluate(() => new Promise((res) => {
        const G = window.__gfl; const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
        const t = []; let n = 0;
        const f = () => {
          n++; for (const s of [1, 60, 120]) { if (n === s) { window.__crateHome(); key(1, 'Space'); } if (n === s + 2) key(0, 'Space'); }
          const pl = window.__player.position;
          t.push([G.hits, G.playerHits, G.hp, `${pl.x.toFixed(6)}/${pl.z.toFixed(6)}`, window.__enemies.map((e) => `${e.root.position.x.toFixed(6)}/${e.root.position.z.toFixed(6)}`).join(';')].join());
          if (n === 200) res({ tr: t.join('|'), hits: G.hits, broken: R.brokenCount }); else window.__smokeRaf(f);
        };
        window.__smokeRaf(f);
      })));
    }
    if (tr[0].tr !== tr[1].tr || !tr[0].hits || !tr[0].broken || tr[1].broken) errors.push(`PBI-08b2 層 ON/OFF で当たり・敵とプレイヤーの動きが違う、または OFF で割れる ${JSON.stringify(tr.map((r) => [r.hits, r.broken]))}`);
    // (4) 割れる瞬間のスクショ（既定の耐久の回数だけ剣を振り、最後の振りの 20 tick 目。読み込み直して同じ tick）
    const shots = [];
    for (const [w, h] of [[390, 844], [960, 540]]) {
      await p.setViewportSize({ width: w, height: h });
      for (const on of [1, 0]) {
        await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=1&propBreak=${on}`);
        await p.waitTicks(1);
        const s = await p.evaluate(([HITS, GAP]) => new Promise((res) => {
          const R = window.__propRoll; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
          let n = 0; const f = () => { n++; for (let s = 0; s < HITS; s++) { if (n === 1 + s * GAP) { window.__crateHome(); key(1, 'Space'); } if (n === 3 + s * GAP) key(0, 'Space'); } if (n === (HITS - 1) * GAP + 20) res({ broken: R.brokenCount, debris: R.debrisAlive }); else window.__smokeRaf(f); };
          window.__smokeRaf(f);
        }), [DUR[0], GAP]);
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
    console.log(`smoke: PBI-08b2 木箱が壊れる（耐久→割れた点/割れた当たりの回数）${dur.rows.map((r) => `${r.D}→${r.broken}点/${r.at}回`).join(' ')} | 破片が消える秒 ${life.gone.map((g) => g.toFixed(3)).join('/')}s（debrisLife ${LIFE}。最大 ${life.peak} 個・最高 ${life.top.toFixed(2)}m・終わりに 残り ${life.alive}） | ON/OFF 毎 tick ${tr[0].tr === tr[1].tr ? '一致' : '差'}（当たり ${tr[0].hits} 割れた ${tr[0].broken}/${tr[1].broken}） | 同 tick スクショ ${shots.map((x) => `${x.w}${x.on ? 'ON' : 'OFF'} t${x.tick} 割れ ${x.broken} 破片 ${x.debris}`).join(' ')} -> screenshots/smoke-prop-break-{on,off}-{390,960}.png`);
  });
  // PBI-08b4: プロップ応答（層の依存と段差）。tick 送り・390x844。
  // (1) propRoll OFF・propBreak ON: 木箱の試験用の点（と樽の点）を 2 重の輪に置き D+1 振り。耐久 1〜5 の全点で木箱は D 回目に割れ、動かない。樽の点は数えない。
  //     場の物は木箱 2 個だけが見え（樽は出さない）、propRoll ON の回り方は S048 と毎 tick 一致（使い捨ての比較で確認。ここでは 08b1〜08b3 の節が守る）
  // (2) 敵 AI ON で propBreak だけ ON と全部 OFF: 割れる・木箱が動かない。同じ tick でスクショ 390x844（読み込み直す）。PBI-08b5 から木箱が塞ぐので当たり・位置は分かれてよい
  // (3) swJump ON・propRoll ON: 段差の 4 面へ樽・木箱を押す強さ 5 点（ハンマーの 4.5m/s × 倍率）で打ち出し、めり込みの最大・段差の内側の数・跳ね返り・止まる位置（段差までの隙間）を表に
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propDep): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propDep): ${e.message}`));
    const DUR = [TUNING.PROP_BREAK.breakHits]; const GAP = 50; const SLACK = 0.0001 + 1e-9; // PROP_ROLL.squeezeSlack
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=0&propBreak=1`);
    await p.waitTicks(1);
    const dur = await p.evaluate(([DUR, GAP]) => new Promise((res) => {
      const R = window.__propRoll; const G = window.__gfl; const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code }));
      const scene = { shown: R.visibleCount, barrelsShown: R.barrels.filter((b) => !b.kind && b.obj.visible).length, cratesShown: R.barrels.filter((b) => b.kind && b.obj.visible).length };
      window.__enemies.forEach((e, k) => e.root.position.set(50 + k, 0, 50));
      const rows = []; let di = 0; let n = 0; const h0 = G.hits;
      const start = () => {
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
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&${HIT_BOTH}&swDefense=1&${JUMP_ONLY}&propRoll=0&propBreak=${on}`);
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
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&${JUMP_ONLY}&propRoll=1`);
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
  // (3) 割れた後: 正面 4 方向から耐久の回数（既定 3）だけ振って割り、同じ向きへ歩くと通り抜ける（中心が足跡を通る）。
  // (4) 390x844 で木箱へ歩くプレイヤーを ON/OFF 同じ tick で撮る（ON は手前で止まり、OFF はすり抜ける）。
  // propRoll ON・全プロップ OFF の毎 tick 一致は S049 との使い捨て比較で確認（ここでは 08b1〜08b4 の節が層の挙動を守る）
  T(async () => {
    const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } })));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(propBlock): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(propBlock): ${e.message}`));
    const EPS = 1e-9; const H = 0.25; const PR = 0.4; // PROP_ROLL.crateSize / 2・PLAYER.radius
    const DIRS = [[1, 0, 'KeyD'], [-1, 0, 'KeyA'], [0, -1, 'KeyW'], [0, 1, 'KeyS']];
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=0&propBreak=1`);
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
    await p.goto(`${pathToFileURL(html).href}?enemyAI=1&propRoll=0&propBreak=1`);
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
    // (3) 割れた後は通れる（既定の耐久・正面 4 方向。まず 15 tick 押し付けて向きを合わせ、耐久の回数だけ振って割り、40 tick 歩く）
    await p.goto(`${pathToFileURL(html).href}?enemyAI=0&propRoll=0&propBreak=1`);
    await p.waitTicks(1);
    const pass = await p.evaluate(([DIRS, H, HITS, GAP]) => new Promise((res) => {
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
        for (let s = 0; s < HITS; s++) { if (n === 17 + s * GAP) key(1, 'Space'); if (n === 19 + s * GAP) key(0, 'Space'); }
        const W = 20 + HITS * GAP; // 最後の振りが終わってから歩き出す tick
        if (n === W) key(1, code);
        if (n === W + 40) key(0, code);
        const o = R.blockOverlaps(); if (!cur.c.broken) cur.pen = Math.max(cur.pen, o.player);
        if (cur.brokeTick < 0 && cur.c.broken) cur.brokeTick = n;
        if (n > W && Math.abs(pl.x - cur.c.x) <= H && Math.abs(pl.z - cur.c.z) <= H) cur.inside++;
        if (n < W + 42) { window.__smokeRaf(f); return; }
        rows.push({ broken: cur.c.broken, brokeTick: cur.brokeTick, pen: cur.pen, inside: cur.inside, along: (pl.x - cur.c.x) * cur.ux + (pl.z - cur.c.z) * cur.uz });
        ri++;
        if (ri < runs.length) { start(); window.__smokeRaf(f); } else { R.reset(); res(rows); }
      };
      window.__smokeRaf(f);
    }), [DIRS, H, TUNING.PROP_BREAK.breakHits, 50]);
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
    await vp.evaluate(() => window.__layers.set('swCamera', true));
    const sil = () => vp.evaluate(() => window.__player.body.overlayShown('silhouette'));
    if (!(await sil())) errors.push(`${tag}: swCamera ON で体の透かしが出ない`);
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
    await vp.evaluate(() => window.__layers.set('swCamera', false));
    const fovOff = await vp.evaluate(() => window.__cameraView.camera.fov);
    if (fovOff !== fovS011) errors.push(`${tag}: 層4 OFF で画角が S011 に戻らない fov=${fovOff}`);
    if (await sil()) errors.push(`${tag}: swCamera OFF で体の透かしが残る`);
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
    // 視点の指定が往復する
    const uq = 'swCamera=1&cameraView=close';
    const up2 = await browser.newPage({ viewport: { width: 960, height: 540 } });
    up2.on('pageerror', (e) => errors.push(`pageerror(view url): ${e.message}`));
    await up2.goto(`${pathToFileURL(html).href}?${uq}`);
    await up2.waitForTimeout(400);
    const r = await up2.evaluate(() => ({ mode: window.__cameraView.mode, q: window.__urlState.query(), label: document.querySelector('button[data-option="cameraView"]').textContent }));
    const sorted = (q) => [...new URLSearchParams(q)].map(([k, v]) => `${k}=${v}`).sort().join('&');
    if (r.mode !== 'close' || sorted(r.q) !== sorted(uq) || !r.label.includes('寄り')) errors.push(`視点の URL 往復が合わない ${JSON.stringify(r)}`);
    console.log(`smoke: view url ${JSON.stringify(r)}`);
    await up2.close();
    // PBI-07c（S013 QA）: 縦長の画角・寄りの距離下限が 390px 縦で効く
    const pq = 'swCamera=1&cameraView=close';
    const up3 = tickify(await browser.newPage({ viewport: { width: 390, height: 700 } })); // PBI-63: tick 送り（PBI-62 と同じ）
    up3.on('pageerror', (e) => errors.push(`pageerror(view portrait url): ${e.message}`));
    await up3.goto(`${pathToFileURL(html).href}?${pq}`);
    await up3.waitTicks(2); // PBI-55c と同じ: 開いた直後は目標が未計算で差が小さく見える
    await up3.waitForFunction(() => window.__cameraView.settle < 0.005, null, { timeout: 3000, polling: 'raf' }).catch(() => {});
    await up3.waitForTimeout(500); // 差が 0.005 を切った後の残りも詰めて、整定後の値を読む（旧: fov 79.98）
    const pr = await up3.evaluate(() => ({ mode: window.__cameraView.mode, portrait: window.__cameraView.portrait, q: window.__urlState.query(), v: [window.__T.CAMERA_VIEW.portrait.fovDeg, window.__T.CAMERA_VIEW.portrait.close.fitRadius, window.__T.CAMERA_VIEW.portrait.close.distance], fov: Number(window.__cameraView.camera.fov.toFixed(2)), dist: Number(window.__cameraView.distance.toFixed(2)) }));
    if (pr.mode !== 'close' || !pr.portrait || sorted(pr.q) !== sorted(pq) || Math.abs(pr.fov - pr.v[0]) > 0.5 || !(pr.dist >= pr.v[2])) errors.push(`縦長の画角・寄りの距離が既定にならない ${JSON.stringify(pr)}`);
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
      const r = await tp.evaluate(() => ({ swings: window.__gfl.swings, hits: window.__gfl.hits, facing: window.__gfl.attackFacing, body: window.__player.facing, target: window.__combat.targetEnemy?.id ?? null, markers: window.__tapAttack.markersShown, pickD: window.__tapAttack.lastPickDistance, radius: window.__T.TAP_ATTACK.radius }));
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
    // 吸着半径: 既定の半径の内側（0.8 倍）の横の空き地のタップは敵を拾い、外側（1.3 倍）は拾わない
    const wide = async (scale) => {
      const tp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } }));
      await tp.goto(`${pathToFileURL(html).href}`);
      await tp.waitForTimeout(500);
      const r = await tp.evaluate((scale) => {
        const e = window.__enemies[0];
        const s = window.__tapAttack.screenPoint(e);
        const s2 = window.__tapAttack.screenPoint({ root: { position: { x: e.root.position.x + window.__T.TAP_ATTACK.radius * scale, y: 0, z: e.root.position.z } } });
        const picked = window.__tapAttack.pick(s.x + (s2.x - s.x), s.y + (s2.y - s.y));
        return { picked: picked?.id ?? null, id: e.id };
      }, scale);
      await tp.close();
      return r;
    };
    const wn = await wide(1.3);
    const ww = await wide(0.8);
    if (wn.picked !== null || ww.picked !== ww.id) errors.push(`PBI-39b 吸着半径が拾い上げに効かない 外側=${wn.picked} 内側=${ww.picked}`);
    console.log(`smoke: tapAttack radius x1.3 -> picked=${wn.picked} / x0.8 -> picked=${ww.picked}`);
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
    const back = TUNING.SPEAR_STEP.backstepDistance; // 槍は突きの後に退く（PBI-14b）。前へは動かない
    if (sOff.lunges !== 0 || Math.abs(sOff.moved - back) > 1e-6 || Math.abs(sOff.r.gap - (DIST + back)) > 1e-6 || sOff.hits !== 0) errors.push(`PBI-39c 層 lunge OFF で 39b と違う（踏み込んだ/当たった） ${JSON.stringify(sOff)}`);
    if (hOn.lunges !== 0 || hOn.moved > 1e-6 || hOn.hits !== 0) errors.push(`PBI-39c ハンマーが間合いを詰めた ${JSON.stringify(hOn)}`);
    console.log(`smoke: lunge spear ON dist=${DIST} lunge=${sOn.r.lungeD.toFixed(3)} (snap ${sOn.r.snap.toFixed(3)}) moved=${sOn.moved.toFixed(3)} gap=${sOn.r.gap.toFixed(3)} hits+${sOn.hits} | OFF moved=${sOff.moved.toFixed(3)} hits+${sOff.hits} | hammer ON moved=${hOn.moved.toFixed(3)} lunges=${hOn.lunges} hits+${hOn.hits}`);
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
    // 2) 2 体: A = +8° 4.5m、B = -20° 2m は角度の近い A。角度の差が小さければ（B = -10°）距離の近い B。スコアは SOFT_AIM の重みどおり
    const two = [{ deg: 8, dist: 4.5 }, { deg: -20, dist: 2 }];
    const [wa] = await aimRun('weapon=spear', two, [{ facingDeg: 0, waitMs: 500 }]);
    const [wb] = await aimRun('weapon=spear', [two[0], { deg: -10, dist: 2 }], [{ facingDeg: 0, waitMs: 500 }]);
    const SA = TUNING.SOFT_AIM;
    const wantScore = (x) => SA.angleWeight * (1 - Math.abs(x.offsetDeg) / SA.angleDeg) + SA.distWeight * (1 - x.dist / SA.range) + SA.crowdWeight * x.crowd + (x.recent ? SA.recentWeight : 0);
    if (wa.target !== wa.ids[0] || wb.target !== wb.ids[1]) errors.push(`PBI-39 角度・距離で狙う敵が入れ替わらない 角度=${wa.target} 距離=${wb.target} ${JSON.stringify({ wa: wa.scores, wb: wb.scores })}`);
    if ([wa, wb].some((r) => r.scores.length !== 2 || r.scores.some((x) => Math.abs(x.score - wantScore(x)) > 1e-3))) errors.push(`PBI-39 スコアが既定の重みと違う ${JSON.stringify({ wa: wa.scores, wb: wb.scores })}`);
    console.log(`smoke: softAim B=-20° -> ${wa.target} [${fmt(wa)}] | B=-10° -> ${wb.target} [${fmt(wb)}]`);
    // 3) 直前に当てた敵: B を突いて当て、猶予内に正面（A 寄り）で突くと B を狙う。既定の猶予（SOFT_AIM.recentGrace）より長く待つと A
    const [rb1, rb2] = await aimRun('weapon=spear', two, [{ facingDeg: -20, waitMs: 500 }, { facingDeg: 0, waitMs: 500 }]);
    const [, rx2] = await aimRun('weapon=spear', two, [{ facingDeg: -20, waitMs: SA.recentGrace * 1000 + 500 }, { facingDeg: 0, waitMs: 500 }]);
    if (!(rb1.dHits > 0) || rb2.target !== rb2.ids[1] || !rb2.scores.some((x) => x.recent)) errors.push(`PBI-39 直前に当てた敵が猶予内で優先されない ${JSON.stringify({ rb1: rb1.target, rb2 })}`);
    if (rx2.target !== rx2.ids[0] || rx2.scores.some((x) => x.recent)) errors.push(`PBI-39 猶予を過ぎても直前の敵を優先した ${JSON.stringify(rx2)}`);
    console.log(`smoke: softAim recent within grace -> ${rb2.target} [${fmt(rb2)}] | after grace -> ${rx2.target} [${fmt(rx2)}]`);
    // 4) 剣（既定で softAim OFF）は従来どおり: 20° ずれた敵へ向きを変えない
    const [sw] = await aimRun('weapon=sword', [{ deg: 20, dist: 1.5 }], [{ facingDeg: 0, waitMs: 500 }]);
    if (sw.layer || sw.aimed || Math.abs(sw.facing) > 1e-6) errors.push(`PBI-39 剣で softAim が効いた ${JSON.stringify(sw)}`);
    console.log(`smoke: softAim sword default layer=${sw.layer} facing=${sw.facing.toFixed(2)}°`);
  });

  // PBI-48: ソフトエイム対象への踏み込み（LUNGE.softAimScale の既定）、390px の softAim / momentumLink ON/OFF スクショ
  T(async () => {
    // 槍で正面 5.6m の敵（ソフトエイム対象、間合いの外）。Space で振る（タップなし）と softAimScale 倍だけ詰める。既定は 1 = タップした敵と同じ距離
    const scaleRun = async (tap) => {
      const tp = tickify(await browser.newPage({ viewport: { width: 960, height: 540 } })); // PBI-55c: tick 送り
      tp.on('pageerror', (e) => errors.push(`pageerror(softAimScale): ${e.message}`));
      await tp.goto(`${pathToFileURL(html).href}?weapon=spear&lunge=1`);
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
    const s1 = await scaleRun(false);
    const t1 = await scaleRun(true);
    const SC = TUNING.LUNGE.softAimScale;
    if (!s1.soft || s1.lunges !== 1 || !(s1.d > 1) || s1.scale !== SC) errors.push(`PBI-48 ソフトエイム対象へ既定の倍率 ${SC} で詰めない ${JSON.stringify(s1)}`);
    if (t1.soft || t1.lunges !== 1 || t1.scale !== 1 || Math.abs(s1.d - t1.d * SC) > 1e-3) errors.push(`PBI-48 タップした敵へ詰めない/ソフトエイムの距離が倍率どおりでない ${JSON.stringify({ t1, s1 })}`);
    console.log(`smoke: softAimScale lunge (spear 5.6m) softAim ${s1.d.toFixed(3)} (scale ${s1.scale}) | tap ${t1.d.toFixed(3)} soft=${t1.soft}`);
    // 390px の ON/OFF スクショ 4 枚: softAim（槍・20° ずれた敵へ突きの途中）、momentumLink（右へ動きながら剣を振る途中。ON で体の向きの目印が見える）
    const sp = tickify(await browser.newPage({ viewport: { width: 390, height: 844 } })); // PBI-55c: tick 送り
    const MOMENTUM_SHOT_TICKS = 10; // 振り始めからこの tick 数で止めて撮る（ON/OFF で同じ）
    const momShots = [];
    sp.on('pageerror', (e) => errors.push(`pageerror(shots48): ${e.message}`));
    for (const on of [true, false]) {
      await sp.goto(`${pathToFileURL(html).href}?${HIT_FB}&weapon=spear&swWeapon=0&softAim=${on ? 1 : 0}`);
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
      await sp.goto(`${pathToFileURL(html).href}?${HIT_FB}&momentumLink=${on ? 1 : 0}`);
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
  // スマホ幅・タッチ: パネルを閉じた状態で、右下タップで攻撃が出る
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
  console.log(`smoke: mobile tap attack closed=${closedSw}`);
  await checkViews(async () => lightDraw(await ctx.newPage()), 'mobile', true);
  // URL 共有: クエリなし = 既定値（空クエリ）。クエリ付き URL を開くと設定が復元され、未知/不正な値は無視される
  const q0 = await mp.evaluate(() => window.__urlState && window.__urlState.query());
  if (q0 !== '') errors.push(`クエリなしで既定値になっていない query=${q0}`);
  const query = 'swHit=1&tapAttack=0&swCamera=1&enemyAI=1&sparks=0&hitStopMode=keepMove&bogus=3&attackFacingLock=maybe&stagger=xyz';
  // PBI-14d: スマホ（390px）でも突きの帯が見える（伸び切ったら軌跡を止めて撮る）
  {
    const sp2 = tickify(await lightDraw(await ctx.newPage())); // PBI-63: tick 送り
    sp2.on('pageerror', (e) => errors.push(`pageerror(spear-mobile): ${e.message}`));
    await sp2.goto(`${pathToFileURL(html).href}?weapon=spear&${HIT_FB}`);
    await sp2.waitForFunction(() => window.__gfl?.weapon === 'spear', null, { timeout: 3000 }).catch(() => {});
    await sp2.waitForTimeout(300);
    // PBI-35: 縦長画面では横向きの突きが右端で切れる。届く敵のうち画面の上方向（-z）に最も近い敵へ向けて撮る
    const mt = await sp2.evaluate(() => {
      if (window.__ai.enabled) window.__ai.toggle();
      const L = window.__T.SPEAR_MOVES.thrust.length;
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
    await hp2.goto(`${pathToFileURL(html).href}?weapon=hammer&swWeapon=1`);
    await hp2.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
    await hp2.waitForTimeout(300);
    const cdp = await ctx.newCDPSession(hp2);
    const s0 = await hp2.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); return { swings: window.__gfl.swings, windup: window.__T.HAMMER_SWING.windup }; });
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
  // PBI-15e: スマホ（390px）で衝撃波の輪が読める
  {
    const sw2 = await ctx.newPage();
    sw2.on('pageerror', (e) => errors.push(`pageerror(shockwave-mobile): ${e.message}`));
    await sw2.goto(`${pathToFileURL(html).href}?weapon=hammer&swWeapon=1`);
    await sw2.waitForFunction(() => window.__gfl?.weapon === 'hammer', null, { timeout: 3000 }).catch(() => {});
    await sw2.evaluate(() => { if (window.__ai.enabled) window.__ai.toggle(); });
    await sw2.keyboard.press('Space');
    const ring = await sw2.waitForFunction(() => window.__shockwave.ringRadius > 1, null, { timeout: 3000, polling: 'raf' }).then(() => true, () => false);
    await sw2.evaluate(() => { window.__gfl.freezeFx = true; });
    await sw2.screenshot({ path: resolve(root, 'screenshots/smoke-hammer-shockwave-mobile.png') });
    if (!ring) errors.push('スマホで衝撃波の輪が出ない');
    console.log(`smoke: shockwave mobile ring=${ring}`);
    await sw2.close();
  }
  const up = await ctx.newPage();
  up.on('pageerror', (e) => errors.push(`pageerror(url): ${e.message}`));
  up.on('console', (m) => { if (m.type() === 'error') errors.push(`console(url): ${m.text()}`); });
  await up.goto(`${pathToFileURL(html).href}?${query}`);
  await up.waitForTimeout(500);
  const restored = await up.evaluate(() => ({
    swHit: window.__layers.isOn('swHit'), tapAttack: window.__layers.isOn('tapAttack'), attackFacingLock: window.__layers.isOn('attackFacingLock'), swCamera: window.__layers.isOn('swCamera'),
    ai: window.__ai.enabled, sparks: window.__hitFeedbackParts.partOn('sparks'),
    mode: window.__hitStop.mode,
    q: window.__urlState.query(),
  }));
  const expect = { swHit: true, tapAttack: false, attackFacingLock: true, swCamera: true, ai: true, sparks: false, mode: 'keepMove' };
  for (const [k, v] of Object.entries(expect)) if (restored[k] !== v) errors.push(`URL から ${k} が復元されない ${restored[k]} (期待 ${v})`);
  const want = new URLSearchParams('swHit=1&tapAttack=0&swCamera=1&enemyAI=1&sparks=0&hitStopMode=keepMove');
  const got = new URLSearchParams(restored.q);
  if ([...want].some(([k, v]) => got.get(k) !== v) || [...got].length !== [...want].length) errors.push(`復元後の書き出しが元と一致しない ${restored.q}`);
  if (!(await up.locator('button[data-switch="swHit"]').textContent()).endsWith(': ON')) errors.push('URL 復元後に層ボタン表示が更新されていない');
  // URL をコピー: タップで反応（コピー済み表示 or 選択可能テキストのフォールバック）し、URL を開き直すと同じ設定
  await openPanel(up);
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
  // スマホ幅: URL で層 swHit を ON にしてタップ攻撃 → ダメージ数字を撮影（読める大きさの確認用）
  const dp = tickify(await lightDraw(await ctx.newPage())); // PBI-55c: tick 送り
  dp.on('pageerror', (e) => errors.push(`pageerror(dmg-mobile): ${e.message}`));
  dp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(dmg-mobile): ${m.text()}`); });
  await dp.goto(`${pathToFileURL(html).href}?${HIT_FB}`);
  await dp.waitForTimeout(800);
  if (!(await dp.evaluate(() => window.__layers.isOn('swHit')))) errors.push('URL から swHit が復元されない');
  await dp.evaluate(() => { window.__gfl.freezeFx = true; });
  await dp.touchscreen.tap(360, 650);
  const mPopped = await dp.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  if (!mPopped) errors.push('スマホ幅で層3b ON のヒットでダメージ数字が出ない');
  else await dp.screenshot({ path: resolve(root, 'screenshots/smoke-damage-mobile.png') });
  // スマホ幅パネル配置（PBI-03b3）: 層ボタン列は既定で折りたたみ・1 タップで開閉
  if (await dp.isVisible('button[data-switch="swHit"]')) errors.push('スマホ幅で層ボタン列が既定で折りたたまれていない');
  await dp.tap('button[data-option="layersToggle"]');
  if (!(await dp.isVisible('button[data-switch="swHit"]'))) errors.push('層 ▼ のタップで層ボタン列が開かない');
  await dp.tap('button[data-option="layersToggle"]');
  if (await dp.isVisible('button[data-switch="swHit"]')) errors.push('層 ▲ のタップで層ボタン列が閉じない');
  await dp.evaluate(() => { window.__gfl.freezeFx = false; });
  await dp.waitForTimeout(1500);
  await dp.evaluate(() => { window.__gfl.freezeFx = true; });
  const sw0 = await dp.evaluate(() => window.__gfl.swings);
  await dp.touchscreen.tap(360, 650);
  const mPopped2 = await dp.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  if (!(await dp.evaluate((s) => window.__gfl.swings > s, sw0))) errors.push('列を閉じた後に右下タップで攻撃が出ない');
  if (!mPopped2) errors.push('列を閉じた後のヒットでダメージ数字が出ない');
  // コンボ表示（スマホ幅）: 層ボタン列と重ならない（左上）
  const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const mCombo = await dp.waitForFunction(() => window.__gfl.combo > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  const comboBox = await dp.locator('[data-ui="combo"]').boundingBox();
  if (!mCombo) errors.push('スマホ幅でコンボが出ない');
  await dp.tap('button[data-option="layersToggle"]');
  for (const id of ['swHit', 'swCamera', 'layersToggle']) {
    const sel = id === 'layersToggle' ? 'button[data-option="layersToggle"]' : `button[data-switch="${id}"]`;
    if (overlap(comboBox, await dp.locator(sel).boundingBox())) errors.push(`コンボが層ボタン ${id} に重なる ${JSON.stringify(comboBox)}`);
  }
  if (mCombo) await dp.screenshot({ path: resolve(root, 'screenshots/smoke-combo-mobile.png') });
  // 武器切替（PBI-12b）スマホ: ボタンのタップで切替。ボタンはコンボ（最大サイズ・ポップ中）・層ボタン・右端の攻撃タップ領域と重ならない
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
    if (wBox && wBox.x + wBox.width > 390 - 64) errors.push(`武器ボタンが右端の攻撃タップ領域に掛かる ${JSON.stringify(wBox)}`);
    for (const sel of ['button[data-option="layersToggle"]', 'button[data-switch="swHit"]']) {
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
    await dp.touchscreen.tap(360, 650);
    await dp.waitForTimeout(200);
    await dp.screenshot({ path: resolve(root, 'screenshots/smoke-weapon-mobile.png') });
    console.log(`smoke: weapon mobile btn=${JSON.stringify(wBox)} comboMax=${JSON.stringify(comboMax)} -> ${mw.id}`);
  }
  console.log(`smoke: mobile combo ${JSON.stringify(comboBox)}`);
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
          ['防御', `&swDefense=1`, [[1, 'b', 1, 1], [3, 'b', 1, 0]], [[1, 'k', 1, 'Space', 1], [3, 'k', 0, 'Space']], 40],
          ['ジャンプ', `&${JUMP_ONLY}`, [[1, 'b', 0, 1], [40, 'b', 0, 0]], [[1, 'k', 1, 'KeyF'], [40, 'k', 0, 'KeyF']], 80],
          ['突撃', '&weapon=spear&swWeapon=1', [[1, 'b', 3, 1], [50, 'b', 3, 0]], [[1, 'k', 1, 'KeyK'], [50, 'k', 0, 'KeyK']], 70],
          ['武器', '', [[1, 'b', 5, 1], [3, 'b', 5, 0]], [[1, 'k', 1, 'KeyQ'], [3, 'k', 0, 'KeyQ']], 5],
          ['視点', '&swCamera=1', [[1, 'b', 4, 1], [3, 'b', 4, 0]], [[1, 'k', 1, 'KeyV'], [3, 'k', 0, 'KeyV']], 5],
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
        await open(`&swDefense=1&${JUMP_ONLY}`);
        const sw = [];
        for (const [id, b, want] of [[PRO, 1, 'jumps'], [PRO, 0, 'evades'], [XBOX, 0, 'jumps'], [XBOX, 1, 'evades']]) {
          const r = await run({ n: 60, ev: [[1, 'pad', id], [2, 'b', b, 1], [4, 'b', b, 0], [59, 'pad', null]] });
          const other = want === 'jumps' ? 'evades' : 'jumps';
          if (r[want] !== 1 || r[other] !== 0) errors.push(`PBI-68a ${id.slice(0, 14)} のボタン ${b} が ${want} にならない ${JSON.stringify(r)}`);
          sw.push(`${id.startsWith('Pro') ? 'Pro' : 'Xbox'} b${b}=${want === 'jumps' ? 'ジャンプ' : '防御'}`);
        }
        swLine = sw.join(' ');
        // 切断: 攻撃（溜め）とジャンプを押したまま抜く → 押しが残らない（次の tick で attackHeld / jumpHeld が false）
        await open(`&weapon=hammer&${JUMP_ONLY}`);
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
      await open(`&swDefense=1&${JUMP_ONLY}`);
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
  // PBI-68b1: パッド振動（tick 送り）。偽パッドの vibrationActuator.playEffect に渡した値を記録し、ヒット/止め/着地で
  // 既定の強さ（磁力）・長さ（ms）になるか、非対応・未接続・層 swHit OFF で呼ばないか、パッドの有無で毎 tick 同じかを見る
  T(async () => {
    const t0 = Date.now();
    const shots = [];
    let tableLine = ''; let noLine = ''; let eqLine = '';
    for (const [w, h] of [[960, 540], [390, 844]]) {
      const p = tickify(await lightDraw(await browser.newPage({ viewport: { width: w, height: h } })));
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-68b1): ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`pageerror(PBI-68b1): ${e.message}`));
      await p.addInitScript(() => { window.__fakePads = []; navigator.getGamepads = () => window.__fakePads; window.__rumbleCalls = []; });
      const open = (q) => p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0${q}`);
      // pad: 'ok' = 記録する playEffect / 'bad' = playEffect なし / 'none' = vibrationActuator なし / null = 未接続。keys = [tick, 押す1/離す0, code]（その tick の step より前）
      const run = (o) => p.evaluate((o) => new Promise((res) => {
        const P = window.__player.position; const j = window.__jump; const g = window.__gfl;
        if (o.far) window.__enemies.forEach((e, i) => e.root.position.set(50 + i, 0, 50));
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
      // 止めはヒット（60ms）より長く止まる大剣（6 step。1 振りの上限 5 step まで）で見る。着地は敵を遠くへ置く（着地だけ）
      // ヒットだけの値は止めを OFF にして見る（ON だと止めの値と 1 回にまとまる）
      const kinds = [
        ['ヒット', '&swHit=1&hitStop=0', ATK, 30, false, [0.1, 0.35, 60]],
        ['止め', '&' + HIT_FB + '&weapon=greatsword', ATK, 60, false, [0.3, 0.35, (Math.min(TUNING.GREATSWING.layerDefaults.hitStopFirst, TUNING.HIT_STOP.maxStepsPerSwing) * 1000) / 60]],
        ['着地', `&swHit=1&${JUMP_ONLY}`, SLAM, 60, true, [0.5, 0.4, 180]],
      ];
      const close = (a, b) => Math.abs(a - b) < 1e-6;
      if (w === 960) {
        const rows = [];
        for (const [name, q, keys, n, far, base] of kinds) {
            await open(q);
            const r = await run({ n, keys, pad: 'ok', far });
            const c = r.calls[0];
            const want = base;
            const got = c ? [c[1].strongMagnitude, c[1].weakMagnitude, c[1].duration] : [];
            if (!c || c[0] !== 'dual-rumble' || c[1].startDelay !== 0 || !want.every((v, i) => close(v, got[i])) || r.cnt[2]) errors.push(`PBI-68b1 ${name} の値 ${JSON.stringify(got)}（計算 ${JSON.stringify(want)}）${JSON.stringify(r.cnt)}`);
            rows.push(`${name} ${got.map((v, i) => (i < 2 ? v.toFixed(3) : v.toFixed(1))).join('/')}`);
        }
        tableLine = `strong/weak/ms ${rows.join(' | ')}`;
        // 呼ばない: playEffect なし・vibrationActuator なし・未接続・層 OFF。どれもコンソールエラー 0（errors に積まれる）
        const no = [];
        for (const [label, pad] of [['playEffectなし', 'bad'], ['actuatorなし', 'none'], ['未接続', null], ['層OFF', 'ok']]) {
          for (const [name, kq, keys, n, far] of kinds) {
            await open(label === '層OFF' ? kq.replace('swHit=1', 'swHit=0') : kq);
            const r = await run({ n, keys, pad, far });
            if (r.calls.length || r.cnt[0] || r.cnt[2] || (label === '層OFF') !== (r.cnt[1] === 0)) errors.push(`PBI-68b1 ${label} ${name} で呼んだ ${JSON.stringify({ calls: r.calls, cnt: r.cnt })}`);
          }
          no.push(label);
        }
        noLine = `呼ばない ${no.join('・')} x 3 種 = 0 回`;
        // パッドが振動しても未接続と毎 tick 同じ（位置・ヒット数・止めた step・着地数）
        const eq = [];
        for (const [name, q, keys, n, far] of kinds) {
          const tr = [];
          for (const pad of [null, 'ok']) {
            await open(q);
            tr.push((await run({ n, keys, pad, far })).trace);
          }
          if (tr[0] !== tr[1]) errors.push(`PBI-68b1 ${name} パッド有無で tick ごとの値が違う`);
          eq.push(`${name} ${n}t`);
        }
        eqLine = `毎 tick 一致（未接続=接続）${eq.join(' ')}`;
      }
      // 各サイズ: 3 種を既定の倍率で 1 回ずつ + 層の列のスクショ（叩きつけの列にパッド振動）
      const one = [];
      for (const [name, q, keys, n, far, base] of kinds) {
        await open(q);
        const r = await run({ n, keys, pad: 'ok', far });
        const c = r.calls[0]?.[1];
        if (!c || !close(c.strongMagnitude, base[0]) || !close(c.duration, base[2])) errors.push(`PBI-68b1 ${w}x${h} ${name} ${JSON.stringify(r.calls[0])}`);
        one.push(`${name}${r.calls.length}`);
      }
      await open(`&swHit=1&${JUMP_ONLY}`);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-pad-rumble-${w}x${h}.png`) });
      shots.push(`${w}x${h} ${one.join(' ')}`);
      await p.close();
    }
    console.log(`smoke: PBI-68b1 ${tableLine}`);
    console.log(`smoke: PBI-68b1 ${noLine} | ${eqLine}`);
    console.log(`smoke: PBI-68b1 ${shots.join(' / ')} -> screenshots/smoke-pad-rumble-{960x540,390x844}.png (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-68b2: パッドで層パネル（tick 送り）。偽パッドで Back を押して開き、十字キー + A だけで全スイッチに届くか、A で層が切り替わるか、
  // 開いている間は移動・攻撃が効かないか、B で閉じても防御にならないか、閉じた後は十字キーの移動がキーボードと毎 tick 同じかを見る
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
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&swDefense=1`);
      await p.evaluate(() => window.__layers && true); // 読み込み待ち
      const r = await p.evaluate(async (id) => {
        const N = window.__nv; const nav = window.__padNav; const g = window.__gfl; const P = window.__player.position;
        const out = { errs: [] };
        N.connect(id); await N.tick(2);
        await N.press(8);
        if (!nav.open || !nav.selected) { out.errs.push('Back で開かない'); return out; }
        out.start = nav.selected.dataset.switch || nav.selected.dataset.option;
        // スマホ幅は層の列が畳まれているので、最初の選択（層 ▼）を A で開いて下で最初の層へ
        if (nav.selected.dataset.option === 'layersToggle') { await N.press(0); for (let i = 0; i < 20 && !nav.selected.dataset.switch; i++) await N.press(13); }
        // A で層を切り替える（もう一度 A で戻す）
        const first = nav.selected;
        const a0 = first.getAttribute('aria-pressed');
        await N.press(0);
        const a1 = first.getAttribute('aria-pressed');
        await N.press(0);
        out.toggle = `${first.dataset.switch || first.dataset.option} ${a0}→${a1}→${first.getAttribute('aria-pressed')}`;
        if (!first.dataset.switch || a0 === a1 || first.getAttribute('aria-pressed') !== a0) out.errs.push(`A で層が切り替わらない ${out.toggle}`);
        // 開いている間は移動・攻撃が効かない（スティック・十字右・攻撃ボタンを 20 tick）
        const x0 = P.x; const z0 = P.z; const s0 = g.swings;
        window.__fakePads[0].axes[0] = 1; N.set(15, 1); N.set(2, 1);
        await N.tick(20);
        window.__fakePads[0].axes[0] = 0; N.set(15, 0); N.set(2, 0);
        await N.tick(2);
        out.blocked = { dx: +(P.x - x0).toFixed(4), dz: +(P.z - z0).toFixed(4), swings: g.swings - s0 };
        if (out.blocked.dx || out.blocked.dz || out.blocked.swings) out.errs.push(`開いている間に動く ${JSON.stringify(out.blocked)}`);
        // 全層に十字キー（下）+ A（閉じたグループ・層の開閉を開く）だけで届く
        const allL = [...document.querySelectorAll('[data-switch]')].map((e) => e.dataset.switch);
        const seenL = new Set(); let moves = 0;
        await N.press(14); await N.press(15); // 左右（列移動）もエラーなく動く
        for (; moves < 600 && seenL.size < allL.length; moves++) {
          const e = nav.selected;
          if (e.getAttribute('aria-expanded') === 'false') await N.press(0);
          if (e.dataset.switch) seenL.add(e.dataset.switch);
          await N.press(13);
        }
        out.layers = `${seenL.size}/${allL.length} ${moves}手`;
        if (seenL.size !== allL.length) out.errs.push(`届かない層 ${allL.filter((l) => !seenL.has(l)).join(',')}`);
        const sl = nav.selected;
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
      lines.push(`${w}x${h} 開始 ${r.start} A ${r.toggle} | 層 ${r.layers} | 開時 ${JSON.stringify(r.blocked)} | B閉 ${JSON.stringify(c.close?.evades)} | 閉後=キー ${c.eq}`);
      shots.push(`${w}x${h} 枠 ${JSON.stringify(r.ring)}`);
      await p.close();
    }
    lines.forEach((l) => console.log(`smoke: PBI-68b2 ${l}`));
    console.log(`smoke: PBI-68b2 ${shots.join(' / ')} -> screenshots/smoke-pad-panel-{960x540,390x844}.png (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-68b3: パッドの層パネルの仕上げ（tick 送り）。未接続では案内なし、接続中だけ「Back/− でパネル」、開いている間は LB/RB でページの先頭へ飛び
  // 一番下のボタンまでの手数（Back・RB/LB・十字キー・A を 1 手）を数える。開いている間の LB/RB はゲームに渡らず、閉じた後の LB/RB は キーボードの V/Q と毎 tick 同じ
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
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&swDefense=1`);
      await p.evaluate(() => window.__layers && true);
      const r = await p.evaluate(async (id) => {
        const N = window.__nv; const nav = window.__padNav; const T = window.__padTuning;
        const out = { errs: [] };
        const hintEl = () => document.querySelector('[data-ui="padHint"]');
        const hintShown = () => { const e = hintEl(); return !!e && e.style.display !== 'none' && e.getClientRects().length > 0; };
        const name = (e) => e?.dataset.switch || e?.dataset.option || '';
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
        // 開いた直後の選択は「層 ▼」。A で列を開く
        const pg0 = nav.pages; const g = window.__gfl; const wp0 = g.weapon; const vm0 = window.__cameraView.mode;
        if (name(nav.selected) !== 'layersToggle') { out.errs.push(`最初の選択が 層 ▼ でない ${name(nav.selected)}`); return out; }
        await mv(0);
        const atToggle = moves;
        const all = () => nav.items();
        const last = all()[all().length - 1];
        out.items = all().length; out.pagesIn = nav.pageStarts().length; out.last = name(last);
        // RB で一番下のボタンのページへ、下で一番下へ
        for (let i = 0; i < 60 && nav.selected !== last; i++) {
          const items = all(); const ci = items.indexOf(nav.selected); const li = items.indexOf(last);
          const next = nav.pageStarts().find((s) => s > ci);
          await mv(next !== undefined && next <= li ? 5 : 13);
        }
        out.rb = moves - atToggle; out.rbTotal = moves;
        if (nav.selected !== last) out.errs.push('RB + 下で一番下のボタンに届かない');
        // LB: 一番下のボタン → LB でそのページの先頭 → LB で前のページ
        const pi = (e) => all().indexOf(e);
        const s0 = pi(nav.selected); await N.press(4); const s1 = pi(nav.selected); await N.press(4); const s2 = pi(nav.selected);
        const st = nav.pageStarts(); const k = st.indexOf(s1);
        out.lb = `${s0}→${s1}→${s2}`;
        if (k < 1 || s1 >= s0 || s2 !== st[k - 1]) out.errs.push(`LB でページの先頭/前のページへ行かない ${out.lb} 先頭 ${st.join(',')}`);
        // 層 ▲ から LB（回って最後のページ）+ 下で一番下のボタンへ
        for (let i = 0; i < 300 && name(nav.selected) !== 'layersToggle'; i++) await N.press(12);
        let m2 = 0;
        await N.press(4); m2++;
        for (let i = 0; i < 40 && nav.selected !== last; i++) { await N.press(pi(nav.selected) > pi(last) ? 12 : 13); m2++; }
        out.lbRoute = m2; out.lbTotal = atToggle + m2;
        if (out.lbTotal > 20) out.errs.push(`一番下のボタンまで ${out.lbTotal} 手（20 手以内）`);
        if (nav.selected !== last) out.errs.push('LB + 下で一番下のボタンに届かない');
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
      lines.push(`${w}x${h} 案内 未接続${r.before ? 'あり' : 'なし'}→「${r.closedText}」→開「${r.openText}」 | ボタン ${r.items} 個 ${r.pagesIn} ページ | 一番下（${r.last}）まで: Back + A + RB/下 ${r.rb} 手 = ${r.rbTotal} 手、層▲から LB+下 ${r.lbRoute} 手 = ${r.lbTotal} 手 | LB ${r.lb} | 開時 ${JSON.stringify(r.openGame)} | 閉後 ${c.closed}`);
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
      await p.goto(`${pathToFileURL(html).href}?enemyAI=1&swDefense=1&fixedClock=1&smokeHold=1&${JUMP_ONLY}`);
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
      await openPanel(p);
      // PBI-73c2: 欄は既定で畳む。見出しで開くと書き出し・読み込みが使える
      if (await p.isVisible('button[data-option="recordExport"]')) errors.push('PBI-73c2 録画の欄が既定で畳まれていない');
      await p.click('button[data-option="recordIo"]');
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
      { name: '剣', q: `weapon=sword&enemyAI=1&swDefense=1&` + HIT_BOTH, flip: 'swHit',
        keys: [[5, 1, 'KeyW'], [20, 0, 'KeyW'], [30, 1, 'Space'], [33, 0, 'Space'], [50, 1, 'Space'], [53, 0, 'Space'], [70, 1, 'KeyD'], [72, 1, 'Space'], [75, 0, 'Space'], [95, 0, 'KeyD'], [100, 1, 'Space'], [103, 0, 'Space'], [125, 1, 'Space'], [128, 0, 'Space']] },
      { name: 'ハンマー', q: 'weapon=hammer&enemyAI=0&' + HIT_BOTH + '&swWeapon=1', flip: 'swWeapon',
        keys: [[5, 1, 'KeyD'], [5, 1, 'KeyW'], [8, 0, 'KeyD'], [8, 0, 'KeyW'], [20, 1, 'Space'], [24, 0, 'Space'], [110, 1, 'KeyA'], [130, 0, 'KeyA']] },
      { name: '叩きつけ', q: `weapon=sword&enemyAI=1&swDefense=1&` + HIT_BOTH + `&${JUMP_ONLY}`, flip: 'swJump',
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
      { name: '剣', q: `weapon=sword&enemyAI=1&swDefense=1&` + HIT_BOTH, flip: 'swHit',
        keys: [[5, 1, 'KeyW'], [20, 0, 'KeyW'], [30, 1, 'Space'], [33, 0, 'Space'], [50, 1, 'Space'], [53, 0, 'Space'], [70, 1, 'KeyD'], [72, 1, 'Space'], [75, 0, 'Space'], [95, 0, 'KeyD'], [100, 1, 'Space'], [103, 0, 'Space'], [125, 1, 'Space'], [128, 0, 'Space']] },
      { name: 'ハンマー', q: 'weapon=hammer&enemyAI=0&' + HIT_BOTH + '&swWeapon=1', flip: 'swWeapon',
        keys: [[5, 1, 'KeyD'], [5, 1, 'KeyW'], [8, 0, 'KeyD'], [8, 0, 'KeyW'], [20, 1, 'Space'], [24, 0, 'Space'], [110, 1, 'KeyA'], [130, 0, 'KeyA']] },
      { name: '叩きつけ', q: `weapon=sword&enemyAI=1&swDefense=1&` + HIT_BOTH + `&${JUMP_ONLY}`, flip: 'swJump',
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
      q.set('cmp', [...window.__switches.list.map((s) => `-${s.id}`), ...on, ...window.__layers.ids().filter((id) => !on.includes(id)).map((id) => `-${id}`)].join(',')); // 全部引いてから足し、大スイッチと同じ id の層が足した所属の層を引く（PBI-73e1a1）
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
    // PBI-09b4: 分割中は層の列が畳まれ、開くと見出し 1〜2 行・層ボタン 1 行で「層」ボタンに重ならない。B 側のボタンの文言（PC/スマホ幅の UI）が A と同じ。確かめたら畳む
    const splitUi = () => m.evaluate(() => {
      const q = (d, o) => d.querySelector(`[data-option="${o}"]`);
      const lt = q(document, 'layersToggle');
      const seen = () => [...document.querySelectorAll('[data-panel] button')].filter((e) => e.offsetParent);
      const folded = !!lt.offsetParent && !seen().length;
      lt.click();
      const lines = (e) => { const r = document.createRange(); r.selectNodeContents(e); return new Set([...r.getClientRects()].map((c) => Math.round(c.top))).size; };
      const max = (es) => Math.max(...es.map(lines));
      const list = document.querySelector('[data-panel="layers"]').getBoundingClientRect();
      const tune = lt.getBoundingClientRect();
      const res = { folded, head: max(seen().filter((e) => !e.dataset.switch)), layer: max(seen().filter((e) => e.dataset.switch)), gap: list.top - tune.bottom, inView: list.height > 0 && list.bottom <= innerHeight && innerWidth - tune.right < 20 };
      lt.click();
      const kind = (d) => ['weaponSwitch', 'jumpButton'].map((o) => q(d, o).textContent).join('/');
      return { ...res, a: kind(document), b: kind(document.querySelector('iframe').contentDocument), refolded: !seen().length };
    });
    const uiOk = (u) => u.folded && u.refolded && u.head <= 2 && u.layer === 1 && u.gap >= 0 && u.inView && u.a === u.b;
    await m.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyB' })));
    // B（iframe）の resize は次の描画の機会に届くので、両側の縦横比が合うまで待つ（最大 2 秒。合わなければ下の asp で落ちる）
    await m.evaluate(async () => {
      const f = document.querySelector('iframe');
      const same = (cam, e) => { const r = e.getBoundingClientRect(); return Math.abs(cam.aspect - r.width / r.height) < 1e-6; };
      for (let i = 0; i < 100 && !(same(window.__camera, document.getElementById('app')) && same(f.contentWindow.__camera, f)); i++) await new Promise((res) => setTimeout(res, 20));
    });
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
    out.push(`分割の層パネル（畳む・開いた時の見出し/層ボタンの行数・「層」ボタンとの間隔・B の UI）${Object.entries(uis).map(([w, u]) => `${w}: ${u.folded} ${u.head}/${u.layer} ${u.gap}px ${u.a === u.b ? 'A と同じ' : 'NG'}`).join(' ')}`);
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
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&moveAccel=1`);
      const offNone = await p.evaluate(() => !document.querySelector('[data-option="compareEdit"]') && !__urlState.query().includes('cmp'));
      await Promise.all([p.waitForEvent('load'), p.evaluate(() => document.querySelector('[data-option="compare"]').click())]);
      const state = () => p.evaluate(async () => {
        for (let i = 0; !window.__cmp.ready && i < 200; i++) await new Promise((res) => setTimeout(res, 20));
        for (let i = 0; i < 3; i++) await new Promise((res) => window.__smokeRaf(res));
        const L = document.querySelector('iframe').contentWindow.__layers;
        const on = (l) => l.ids().filter((id) => l.isOn(id)).sort().join();
        return { a: on(window.__layers), b: on(L), edit: window.__cmp.editB, shown: window.__switches.list.every((s) => { const l = window.__cmp.editB ? L : window.__layers; const want = s.on.every((i) => l.isOn(i)) ? 'true' : s.layers.some((i) => l.isOn(i)) ? 'mixed' : 'false'; return document.querySelector(`[data-switch="${s.id}"]`).getAttribute('aria-pressed') === want; }), url: window.__urlState.url() };
      });
      // 編集対象のボタンを押す（層ごとの切替はテスト用の口。パッドは開いて LB/RB・十字キーで選んで A）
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
      const flip = async (id) => { await fine(p, 'layer', id); return true; };
      await openPanel(p);
      const s0 = await state();
      const okPress = [await press(EDIT), await flip('swHit'), await flip('swCamera')];
      const s1 = await state(); // B だけ 2 層 ON。ボタンは B の層を示す
      const optOff = await p.evaluate(() => document.querySelector('[data-option="enemyAI"]').disabled);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-compare-edit-${w}.png`) });
      okPress.push(await flip('swCamera'), await press(EDIT), await flip('swHit'), await flip('moveAccel'));
      const s2 = await state(); // B は swHit だけ、A は moveAccel → swHit
      await p.reload();
      const s3 = await state();
      await p.goto(`${s2.url}&fixedClock=1&smokeHold=1`);
      const s4 = await state();
      const aNext = s0.a.split(',').map((id) => (id === 'moveAccel' ? 'swHit' : id)).sort().join(); // 既定 ON の層はそのまま
      const same = (s) => s.a === s2.a && s.b === s2.b && !s.edit && s.shown;
      const ok = offNone && okPress.every(Boolean) && s0.a.split(',').includes('moveAccel') && s0.b === '' && s0.shown
        && s1.edit && s1.a === s0.a && s1.b === 'swCamera,swHit' && s1.shown && optOff
        && !s2.edit && s2.a === aNext && s2.b === 'swHit' && s2.shown && same(s3) && same(s4);
      if (!ok) errors.push(`PBI-09b3 ${w}x${h} B 側の構成の編集・復元 ${JSON.stringify({ offNone, okPress, optOff, s0, s1, s2, s3, s4 })}`);
      out.push(`${w}x${h}${pad ? ' パッド' : ''} B 編集 A[${s1.a}] B[${s1.b}] → A 編集 A[${s2.a}] B[${s2.b}] 読み込み直し ${same(s3)} 共有 URL ${same(s4)}`);
      await p.close();
    }
    console.log(`smoke: PBI-09b3 B 側の構成 ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-71: 層の列（比較・録画・URL の欄込み）が「層」ボタンを覆わない。列のスクロール上端/下端で elementFromPoint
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
        const hitOk = (el) => { el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); const t = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return t === el || el.contains(t); };
        const toggleOk = () => { const t = q('layersToggle'); const r = t.getBoundingClientRect(); return r.bottom <= innerHeight && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === t; };
        const cols = [...document.querySelectorAll('[data-panel]')];
        const res = [];
        {
          await frame();
          cols.forEach((c) => { c.scrollTop = 0; });
          const top = toggleOk();
          cols.forEach((c) => { c.scrollTop = c.scrollHeight; });
          const bottom = toggleOk();
          const shown = [...document.querySelectorAll('button[data-switch], button[data-option="enemyAI"]')].filter((e) => e.offsetParent);
          // PBI-73c1: 列に残る全部のボタンと欄が押せて、画面からはみ出さない
          const bad = [...document.querySelectorAll('[data-panel="layers"] button, [data-panel="layers"] textarea')].filter((e) => e.offsetParent).filter((e) => { const ok = hitOk(e); const r = e.getBoundingClientRect(); return !ok || r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight; }).map((e) => e.textContent || e.tagName);
          const cb = ['compare', ...(cmp ? ['compareView'] : [])].filter((o) => !q(o) || !hitOk(q(o)));
          const afterScroll = toggleOk();
          res.push({ top, bottom, afterScroll, shown: shown.length, total: window.__switches.list.length + 1, bad, cb });
        }
        return res;
      }, cmp);
      // 列を開いたまま実際にクリックして閉じること
      await p.click('button[data-option="layersToggle"]', { timeout: 3000 }).catch((e) => errors.push(`PBI-71 ${tag} 列を開いて layersToggle をクリックできない: ${e.message.split('\n')[0]}`));
      const closed = await p.evaluate(() => document.querySelector('[data-option="layersToggle"]').getAttribute('aria-expanded') === 'false');
      for (const r of rows) {
        const ok = r.top && r.bottom && r.afterScroll && !r.bad.length && !r.cb.length && r.shown === r.total;
        if (!ok) errors.push(`PBI-71 ${tag} で「層」ボタンが覆われる/列のボタンが押せない ${JSON.stringify(r)}`);
      }
      if (!closed) errors.push(`PBI-71 ${tag} 「層」ボタンで列が閉じない`);
      out.push(`${tag} ${rows.map((r) => `${r.top && r.bottom && r.afterScroll ? 'OK' : 'NG'}(${r.shown})`).join(' ')} 閉じる ${closed}`);
      await p.close();
    }
    console.log(`smoke: PBI-71 「層」ボタンの重なり ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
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
    const p = await open('&' + HIT_RE + '&enemyBody=1');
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
      let from = -1; let hitAt = -1; let sent = false; let left = 0; let h = ai.playerHits; const h0 = h; const b0 = g.bounces; const q0 = g.parries;
      for (let n = 0; n < 400; n++) {
        await f();
        const st = ai.stateOf(e.id);
        if (from < 0 && st === 'telegraph') from = g.tick;
        if (from < 0) continue;
        const t = ai.threats().find((x) => x.enemyId === e.id);
        if (!sent && mode !== 'hit' && t && t.startsIn <= (mode === 'guard' ? 0.4 : 0.25)) { sent = true; key('keydown'); if (mode === 'evade') { await f(); key('keyup'); } }
        if (ai.playerHits > h) { h = ai.playerHits; if (hitAt < 0) hitAt = g.tick; }
        if (st === 'idle' && ++left > 5) break;
      }
      if (mode === 'guard') key('keyup');
      return { ...ai.swingLog(e.id), hitLead: hitAt - from, hits: ai.playerHits - h0, bounces: g.bounces - b0, parries: g.parries - q0, dist: +Math.hypot(e.root.position.x - P.position.x, e.root.position.z - P.position.z).toFixed(2) };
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
    for (const [mode, q] of [['guard', `&swDefense=1`], ['evade', `&swDefense=1`]]) {
      await open(`&enemyBody=1&enemyWeapon=1${q}`);
      for (const [i, id] of want) {
        const r = await attack(i, mode);
        if (r.hits !== 0 || !(r.active > 0) || r.parries !== 0 || (mode === 'guard' && r.bounces !== 1)) errors.push(`PBI-69b ${id} に ${mode} が効かない ${JSON.stringify(r)}`);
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
  // PBI-80a: 敵の守り（層 enemyDefend）。ON で敵がステップバックして戦闘が変わり、同じ seed なら 2 回とも同じ。層を切ると選択も乱数も動かず元の戦闘に戻る。プレイヤーの振りにも下がる
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-80a): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-80a): ${e.message}`));
    await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&base=off&swStage=0&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1&enemyTarget=1&enemyTiming=1&enemyTuned=1`);
    const r = await p.evaluate(() => {
      const B = window.__battle; const A = window.__ai; const E = window.__enemies; const D = A.defend; const step = B.deps.step;
      const set = (id, on) => window.__layers.set(id, on);
      const fight = () => { const n = { ...D.made }; const x = B.run(4, 1800, ['small', 'medium']); return { hits: JSON.stringify(x.hits), back: D.made.stepback - n.stepback, deflected: D.made.deflected - n.deflected, counter: D.made.counter - n.counter, asked: D.made.asked - n.asked }; };
      const off = fight(); set('enemyDefend', true); const on = fight(); const on2 = fight(); set('enemyDefend', false); const again = fight();
      // プレイヤーの振り: 中を 1.4m 前に置き、必ず下がる乱数で剣を 1 回振る
      set('enemyBattle', false); set('enemyDefend', true); step(); window.__reaction.clear(); // 戦闘の最後の押し・ひるみを残さない
      const P = window.__player; const e = E[2]; E.forEach((f, i) => { A.enter(A.states.get(f.id), 'idle', 99); f.root.position.set(P.position.x + Math.cos(P.facing) * (f === e ? 1.4 : 40 + i * 4), 0, P.position.z - Math.sin(P.facing) * (f === e ? 1.4 : 40)); });
      const rand = D.rand; D.rand = () => 0; const from = e.root.position.clone();
      const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true }));
      const seen = new Set(); key('keydown'); step(); key('keyup');
      let far = 0;
      for (let t = 0; t < 40; t++) { step(); seen.add(A.stateOf(e.id)); far = Math.max(far, e.root.position.distanceTo(from)); }
      // PBI-80b 受け流し: 同じ敵を前に戻し、必ず受け流す乱数で剣を 1 回振る。当たらず、火花と音が出る。守りを切って振ると当たる
      set('swHit', true); set('swWeapon', true); // base=off の剣は振り始めの tick に当たり、守りが間に合わない
      const swing = () => {
        const s = A.states.get(e.id); A.enter(s, 'idle', 99); s.defendRest = 0; window.__reaction.clear();
        e.root.position.set(P.position.x + Math.cos(P.facing) * 1.4, 0, P.position.z - Math.sin(P.facing) * 1.4);
        const C = window.__combat; const F = window.__enemyParryFx; const from = [C.hits, D.made.deflected, F.events, window.__sfx.enemyParryRequested]; let sparks = 0;
        key('keydown'); step(); key('keyup');
        for (let t = 0; t < 50; t++) { step(); sparks = Math.max(sparks, F.activeSparks); }
        return { hits: C.hits - from[0], deflected: D.made.deflected - from[1], fx: F.events - from[2], sound: window.__sfx.enemyParryRequested - from[3], sparks };
      };
      const c = D.tuning.chance.player.medium; D.rand = () => c.stepback + c.parry / 2;
      // PBI-80c 反撃: 弾いた後に必ず反撃する乱数で、予兆（telegraph）に入る。その途中で守りを切ると消える
      const cr = D.counterRand; D.counterRand = () => 0;
      const parry = swing(); const st = A.states.get(e.id); parry.counter = !!st.counter && st.state === 'telegraph';
      set('enemyDefend', false); parry.cleared = !st.counter && st.state === 'idle'; const bare = swing(); D.counterRand = cr;
      D.rand = rand;
      return { off, on, on2, again, far, player: seen.has('defend'), parry, bare };
    });
    const ok = r.off.hits === r.again.hits && !r.off.asked && !r.again.asked && r.on.hits === r.on2.hits && r.on.hits !== r.off.hits && r.on.back > 0 && r.player && r.far > 1
      && r.on.deflected > 0 && !r.off.deflected && !r.parry.hits && r.parry.deflected === 1 && r.parry.fx === 1 && r.parry.sound === 1 && r.parry.sparks > 0 && r.bare.hits === 1 && !r.bare.fx
      && r.on.counter > 0 && !r.off.counter && r.parry.counter && r.parry.cleared;
    if (!ok) { for (const k of ['off', 'on', 'on2', 'again']) r[k].hits = r[k].hits.length; errors.push(`PBI-80a 敵の守り ${JSON.stringify(r)}`); }
    await p.close();
    console.log(`smoke: PBI-80a 敵の守り 30 秒でステップバック ${r.on.back} 回（来た攻撃 ${r.on.asked}）・同じ seed で一致・OFF で元の戦闘 / プレイヤーの振りで ${r.far.toFixed(2)}m 下がる / 受け流し ${r.on.deflected} 回・プレイヤーの剣を弾いて当たり ${r.parry.hits}（守り OFF ${r.bare.hits}）・火花 ${r.parry.sparks} / 反撃 ${r.on.counter} 回 OK (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-73a: 今の既定（パラメータなし = 例外以外の全層と敵 AI が ON）で起動し、台本どおり操作してエラー 0。個別の指定（propSway=0）は既定の上で効く。base=off は以前の既定（3 層だけ ON）
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 }, drawAll: true })); // PBI-84: 今の既定（全部 ON）の 6 回の読み込みは、撮影の時だけでなく毎フレーム本当に描く
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-73a): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-73a): ${e.message}`));
    const read = () => p.evaluate(() => { const L = window.__layers; const on = L.ids().filter((i) => L.isOn(i)); return { on: on.join(), n: on.length, off: L.ids().filter((i) => !L.isOn(i)).join(), ai: window.__ai.enabled, q: window.__urlState.query(), base: window.__urlState.url().includes('base=off') }; });
    await p.gotoStage(pathToFileURL(html).href);
    const now = await read();
    await p.gotoStage(`${pathToFileURL(html).href}?propSway=0`);
    const one = await read();
    await p.gotoStage(`${pathToFileURL(html).href}?base=off`);
    const old = await read();
    const except = 'enemyBattle';
    if (now.off !== except || !now.ai || now.q !== '' || now.base) errors.push(`PBI-73a 既定で例外以外が ON になっていない ${JSON.stringify(now)}`);
    if (one.off.split(',').sort().join() !== `${except},propSway`.split(',').sort().join() || one.q !== 'propSway=0') errors.push(`PBI-73a 個別の指定が既定の上で効かない ${JSON.stringify(one)}`);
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
      await p.gotoStage(url(''));
      const press = (sel) => (mobile ? p.tap(sel, { timeout: 3000 }) : p.click(sel, { timeout: 3000 }));
      // PBI-73b2: パネルを閉じた状態で見えるのは「層」だけ（73c1 で「調整値」を消した）。画面の上のボタンはどれもプレイヤー・敵（体の箱を投影した矩形）に重ならない
      await p.evaluate(() => new Promise((r) => window.__smokeRaf(r)));
      const field = await p.evaluate(() => {
        const cam = window.__cameraView.camera; cam.updateMatrixWorld();
        const v = window.__player.position.clone();
        const body = (o) => { const q = [-0.4, 0.4].flatMap((x) => [0, 1.8].flatMap((y) => [-0.4, 0.4].map((z) => { v.set(o.x + x, o.y + y, o.z + z).project(cam); return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight]; }))); return { l: Math.min(...q.map((a) => a[0])), r: Math.max(...q.map((a) => a[0])), t: Math.min(...q.map((a) => a[1])), b: Math.max(...q.map((a) => a[1])) }; };
        const at = [['player', window.__player.position], ...window.__enemies.map((e) => [e.id, e.root.position])].map(([id, o]) => ({ id, ...body(o) }));
        const btns = [...document.querySelectorAll('button')].filter((b) => b.offsetParent && getComputedStyle(b).visibility !== 'hidden').map((b) => { const r = b.getBoundingClientRect(); return { id: b.dataset.option || b.dataset.switch || b.textContent, l: r.left, r: r.right, t: r.top, b: r.bottom }; });
        return { btns: btns.map((b) => b.id), n: at.length, over: btns.flatMap((b) => at.filter((a) => b.l < a.r && a.l < b.r && b.t < a.b && a.t < b.b).map((a) => `${b.id}×${a.id}`)), out: btns.filter((b) => b.l < 0 || b.t < 0 || b.r > innerWidth || b.b > innerHeight).map((b) => b.id) };
      });
      if (field.over.length || field.out.length || field.n !== 7 || !field.btns.includes('layersToggle') || field.btns.some((b) => /^sw|enemyAI|record|compare|tuning|shareUrl/.test(b))) bad(`${w}x${h} 閉じた状態のボタンが戦闘の場を隠す`, field);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-panel-closed-${w}.png`) });
      await press('button[data-option="layersToggle"]');
      info = await p.evaluate(() => ({ list: window.__switches.list, of: window.__switches.of, except: window.__switches.except, ids: window.__layers.ids() }));
      const base = await on(p);
      const all = [...info.list.flatMap((s) => s.layers), ...Object.keys(info.of).filter((i) => info.of[i] === 'fixedOn')];
      if (info.list.length > 12 || !same(all, info.ids) || new Set(all).size !== all.length || info.list.some((s) => !s.layers.length || (info.ids.includes(s.id) && !s.layers.includes(s.id)))) bad('区分の漏れ・重複・12 個超', { n: info.list.length, all: all.length, ids: info.ids.length });
      // 開いた列: 切替は大スイッチ + 敵 AI で（モデルとステージは同じ行）、全部画面内で一番手前。層・部品のボタンはない
      const seen = await p.evaluate(() => {
        const shown = (e) => e.offsetParent !== null;
        const box = (e) => { const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); return { id: e.dataset.switch || e.dataset.option, ok: top === e && r.x >= 0 && r.y >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, bottom: r.bottom }; };
        return { other: [...document.querySelectorAll('[data-panel] button:not([data-switch])')].map((e) => e.dataset.option).join(), sw: [...document.querySelectorAll('button[data-switch], button[data-option="enemyAI"]')].filter(shown).map(box) };
      });
      if (seen.other !== 'stage,enemyAI,shareUrl,record,replay,compare,recordIo,recordExport,recordImport' || seen.sw.length > 13 || seen.sw.length !== info.list.length + 1 || seen.sw.some((s) => !s.ok)) bad(`${w}x${h} で大スイッチが押せない`, seen);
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
      // 所属の層を 1 つ OFF にすると大スイッチは「一部」。押すと ON にそろう
      await fine(p, 'layer', 'propSway');
      const part = await p.evaluate(() => [document.querySelector('[data-switch="swProp"]').textContent, window.__urlState.query()]);
      await press('button[data-switch="swProp"]');
      if (!part[0].endsWith('一部') || part[1] !== 'propSway=0' || !same(await on(p), base)) bad('一部だけ OFF の表示', part);
      await ctx.close();
    }
    // URL: 大スイッチの上に層ごとの指定が重なる。OFF は武器を一周しても保つ。操作の台本でエラーなし
    const p = listen(await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } })));
    await p.gotoStage(url('&swCamera=0&swProp=0&propSway=1&swWeapon=0'));
    const weapon = info.list.find((s) => s.id === 'swWeapon').layers;
    const u = await on(p);
    const u2 = await p.evaluate(() => { const b = document.querySelector('button[data-option="weaponSwitch"]'); for (let i = 0; i < 9; i++) b.click(); return [window.__layers.ids().filter((i) => window.__layers.isOn(i)), window.__urlState.query()]; });
    if (u.includes('swCamera') || u.includes('propRoll') || !u.includes('propSway') || u.some((i) => weapon.includes(i)) || !same(u, u2[0]) || new URLSearchParams(u2[1]).get('swWeapon') !== '0') bad('URL の大スイッチ', u2[1]);
    await p.gotoStage(url(info.list.map((s) => `&${s.id}=0`).join('')));
    const none = await on(p);
    const { g } = await p.evaluate(play, { seed: 5, ticks: 300 });
    if (none.length || !(g.swings > 0)) bad('全スイッチ OFF', { none, swings: g.swings });
    // cmp=: 「-」= 既定から引く、なし = その大スイッチだけ ON。B を編集して押すと B だけ変わり、アドレスバーにも載る
    const all = info.ids.filter((i) => !info.except.includes(i));
    const members = (id) => info.list.find((s) => s.id === id).layers;
    const onB = () => p.evaluate(() => { const L = document.querySelector('iframe').contentWindow.__layers; return L.ids().filter((i) => L.isOn(i)); });
    const ready = () => p.waitForFunction(() => window.__cmp.ready, null, { timeout: 10000 });
    await p.gotoStage(url('&cmp=swHit,propSway')); await ready();
    const only = await onB();
    if (!same(only, [...members('swHit'), 'propSway'])) bad('cmp=swHit,propSway', only);
    await p.gotoStage(url('&cmp=-swCamera')); await ready();
    const minus = await onB();
    if (!same(minus, all.filter((i) => !members('swCamera').includes(i))) || !same(await on(p), all)) bad('cmp=-swCamera', minus);
    // PBI-73d1a: 大スイッチと所属の層が食い違う構成・消えた層 id 入りの URL・cmp= も、書き出して開き直すと同じ構成になる
    for (const [q, want] of [['&swWeapon=0&swProp=0&propSway=1&laserSweep=1', ['propSway', '-swWeapon', '-propRoll', '-laserSweep']], ['&propSway=0&hammerSlam=0', ['swWeapon', '-propSway', 'propRoll']], ['&base=off&weapon=hammer&swWeapon=0&hammerSlam=1', ['-swWeapon']], ['&base=off&swWeapon=1&swProp=1&propSway=0', ['swWeapon', 'propRoll', '-propSway']], ['&base=off&swDefense=1&guardBounce=0&swJump=1&swAssist=1&softAim=0', ['swDefense', 'swJump', 'momentumLink', '-guardBounce', '-softAim']]]) {
      await p.gotoStage(url(q)); const a = await on(p);
      const back = await p.evaluate(() => window.__urlState.query());
      await p.gotoStage(url(`${/base=off/.test(q) ? '&base=off' : ''}&${back}`)); const b = await on(p);
      if (!same(a, b) || want.some((i) => a.includes(i.replace('-', '')) === i.startsWith('-'))) bad(`URL の往復 ${q}`, back);
    }
    for (const c of ['swProp,-propSway,hammerSlam', 'swHit,propSway,hammerSlam']) {
      await p.gotoStage(url(`&cmp=${c}`)); await ready(); const a = await onB();
      const back = await p.evaluate(() => new URLSearchParams(window.__cmp.withB('')).get('cmp'));
      await p.gotoStage(url(`&cmp=${back}`)); await ready(); const b = await onB();
      if (!same(a, b) || a.includes('propSway') === c.startsWith('swProp') || a.includes('swWeapon') !== c.startsWith('swProp')) bad(`cmp= の往復 ${c}`, back);
    }
    await p.gotoStage(url('&cmp=-swCamera')); await ready();
    const ab = await p.evaluate(play, { seed: 5, ticks: 120 });
    await openPanel(p);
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
  }, true);
  // PBI-73f: 全部 ON の見え方。無敵の間も体を描き続け弱く明滅、二刀の数字は敵ごとにまとまって重ならない、陰の体の透かし、衝撃波は手前の敵を引き戻さず 2.8m は遠くへ（詳しい数え方は scripts/look-compare.mjs）
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-73f): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-73f): ${e.message}`));
    const open = (q) => p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&${q}`);
    const wait = (n) => p.evaluate((n) => new Promise((res) => { const f = () => (n-- > 0 ? window.__smokeRaf(f) : res()); f(); }), n);
    const key = (on, code) => p.evaluate(([on, code]) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true })), [on, code]);
    await open('weapon=sword');
    const hurt = await p.evaluate(() => new Promise((res) => {
      const B = window.__player.body; const mat = B.rig.materials[0]; const blue = mat.color.getHex(); const m = { hidden: 0, invuln: 0, flips: 0, tinted: 0, left: true, sil: B.overlayShown('silhouette') };
      let last = 0; let up = false; let n = 0;
      const f = () => {
        if (!B.shown || !B.mesh.parent.visible || mat.opacity < 1) m.hidden++;
        if (window.__gfl.hurtInvuln) { m.invuln++; const r = mat.color.r; if (r > last && !up) { m.flips++; up = true; } if (r < last) up = false; last = r; m.tinted = Math.max(m.tinted, r); } else if (mat.color.getHex() !== blue) m.left = false;
        if (n++ < 900) window.__smokeRaf(f); else res({ ...m, count: window.__gfl.hurtCount });
      };
      f();
    }));
    if (hurt.hidden || !hurt.count || !(hurt.tinted > 0.1) || hurt.flips > hurt.count * 3 || !hurt.left || !hurt.sil) errors.push(`PBI-73f 無敵の明滅 ${JSON.stringify(hurt)}`);
    await open('weapon=twin&enemyAI=0');
    await p.evaluate(() => window.__enemies.slice(0, 3).forEach((e, i) => { const q = window.__player.position; const a = (i - 1) * 0.7; e.root.position.set(q.x + Math.cos(a) * 1.3, 0, q.z + Math.sin(a) * 1.3); }));
    for (let i = 0; i < 6; i++) { await key(true, 'Space'); await wait(3); await key(false, 'Space'); await wait(9); }
    const num = await p.evaluate(() => {
      const r = [...document.querySelectorAll('[data-ui="damageNumbers"] > div')].filter((d) => d.style.display !== 'none' && Number(d.style.opacity) >= 0.5).map((d) => { const b = d.getBoundingClientRect(); return { l: b.left, r: b.right, t: b.top + b.height * 0.15, b: b.bottom - b.height * 0.15 }; });
      const area = (a) => (a.r - a.l) * (a.b - a.t);
      const over = r.filter((a, i) => r.some((b, j) => i !== j && Math.max(0, Math.min(a.r, b.r) - Math.max(a.l, b.l)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.t, b.t)) >= 0.25 * Math.min(area(a), area(b)))).length;
      return { n: r.length, over, hits: window.__gfl.hits };
    });
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    await p.screenshot({ path: resolve(root, 'screenshots/smoke-numbers-twin-390.png') });
    if (!num.n || num.over || num.n >= num.hits / 2) errors.push(`PBI-73f 二刀の数字が重なる ${JSON.stringify(num)}`);
    const wave = [];
    for (const d of [1.2, 1.6, 2, 2.8]) {
      const r = [];
      for (const on of [0, 1]) {
        await open('weapon=hammer&enemyAI=0');
        if (!on) await p.evaluate(() => { window.__shockwave.push = () => {}; }); // 輪の押しだけ止めた時と比べる
        await p.evaluate((d) => { const q = window.__player.position; window.__enemies.forEach((e, i) => e.root.position.set(q.x + (i ? 30 + i * 3 : d), 0, q.z)); }, d);
        await key(true, 'Space'); await wait(3); await key(false, 'Space'); await wait(120);
        r.push(await p.evaluate(() => window.__enemies[0].root.position.distanceTo(window.__player.position)));
      }
      if (r[1] < r[0] - 1e-6 || r[0] <= d || (d > 2.5 && r[1] < r[0] + 0.2)) errors.push(`PBI-73f 衝撃波 ${d}m OFF→ON ${r}`);
      wave.push(`${d}m ${r.map((x) => x.toFixed(2)).join('→')}`);
    }
    await p.close();
    console.log(`smoke: PBI-73f 被弾 ${hurt.count} 体なし ${hurt.hidden} 明滅 ${hurt.flips} / 二刀の数字 ${num.n}（当たり ${num.hits}）重なり ${num.over} / 衝撃波 OFF→ON ${wave.join(' ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-74a: 層 swModel（全部 ON）。カプセルが出ない・高さ・向き・歩きと待機の関節・被弾の色・透かし・残像・描画呼び出しの数。swModel=0 と base=off はモデルを作らずカプセルのまま
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-74a): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-74a): ${e.message}`));
    const open = (q) => p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0${q}`);
    await open('');
    const r = await p.evaluate(async () => {
      const P = window.__player; const B = P.body; const E = window.__enemies; const J = window.__justEvade;
      const step = (n, f) => new Promise((res) => { const g = () => { f?.(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
      const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true }));
      const shown = (o, out = []) => { if (o.visible) { if (o.isMesh) out.push(o); o.children.forEach((c) => shown(c, out)); } return out; };
      const v = P.position.clone();
      const span = (axis) => { P.root.updateMatrixWorld(true); const n = B.mesh.geometry.getAttribute('position').count; let a = Infinity; let b = -Infinity; for (let i = 0; i < n; i++) { const x = B.mesh.getVertexPosition(i, v).applyMatrix4(B.mesh.matrixWorld)[axis]; a = Math.min(a, x); b = Math.max(b, x); } return [a, b]; };
      const legs = () => ['thighR', 'thighL', 'shinR', 'shinL', 'footR', 'footL'].map((n) => B.rig.bones.get(n).rotation.z);
      // 正面 = 腰・胸・頭の関節の +X が床の上で向く角度
      const off = () => { P.root.updateMatrixWorld(true); return Math.max(...['hips', 'chest', 'head'].map((n) => { const e = B.rig.bones.get(n).matrixWorld.elements; const d = Math.atan2(-e[2], e[0]) - P.bodyFacing; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))); })) * 180 / Math.PI; };
      E.forEach((e, i) => e.root.position.set(60 + i * 3, 0, 60));
      await step(5);
      const m = { capsule: shown(P.root).filter((o) => o.geometry.type === 'CapsuleGeometry').length, height: span('y'), idleOff: 0, moveOff: 0, low: Infinity, sil: B.overlayShown('silhouette') };
      await step(60, () => { m.idleOff = Math.max(m.idleOff, off()); });
      const idle = legs(); const lo = [...idle]; const hi = [...idle];
      for (const keys of [['KeyD'], ['KeyD', 'KeyW'], ['KeyA'], ['KeyS']]) {
        keys.forEach((k) => key(k, true));
        await step(30, () => { m.moveOff = Math.max(m.moveOff, off()); legs().forEach((a, i) => { lo[i] = Math.min(lo[i], a); hi[i] = Math.max(hi[i], a); }); m.low = Math.min(m.low, span('y')[0]); });
        keys.forEach((k) => key(k, false));
      }
      m.swing = lo.map((a, i) => (hi[i] - a) * 180 / Math.PI);
      await step(40); m.back = Math.max(...legs().map((a, i) => Math.abs(a - idle[i])));
      const base = B.rig.materials.map((x) => x.color.getHex());
      window.__hurt.hit(P.position.clone().setX(P.position.x + 1), window.__gfl.tick);
      const tinted = new Set(); await step(20, () => B.rig.materials.forEach((x, i) => { if (x.color.getHex() !== base[i]) tinted.add(i); }));
      m.tinted = `${tinted.size}/${base.length}`; await step(60); m.untinted = B.rig.materials.every((x, i) => x.color.getHex() === base[i]);
      J.slowLeft = 5; await step(2); const g = J.ghosts[0]?.mesh; const n = B.mesh.geometry.getAttribute('position').count;
      m.ghost = !!g && g.geometry.getAttribute('position').count === n; if (g) { const y = []; for (let i = 0; i < n; i++) y.push(v.fromBufferAttribute(g.geometry.getAttribute('position'), i).applyMatrix4(g.matrix).y); m.ghostTop = Math.max(...y); }
      await step(60);
      return m;
    });
    // 体 1 つの描画呼び出し: 体を出した時と隠した時の 1 フレームの差
    r.calls = await p.evaluate(async () => {
      const G = WebGL2RenderingContext.prototype; let n = 0;
      for (const k of ['drawElements', 'drawArrays']) { const f = G[k]; G[k] = function (...a) { n++; return f.apply(this, a); }; }
      const count = () => new Promise((res) => requestAnimationFrame(() => { n = 0; requestAnimationFrame(() => res(n)); }));
      const B = window.__player.body; const a = await count(); B.setShown(false); const b = await count(); B.setShown(true); return a - b;
    });
    const h = r.height[1] - r.height[0];
    if (r.capsule || Math.abs(h - 1.6) > 0.16 || r.idleOff > 5 || r.moveOff > 5 || r.low < -0.05 || Math.min(...r.swing) < 20 || r.back > 1e-9 || !/^(\d+)\/\1$/.test(r.tinted) || !r.untinted || !r.sil || !r.ghost || Math.abs(r.ghostTop - r.height[1]) > 0.05 || !(r.calls > 0 && r.calls <= 20)) errors.push(`PBI-74a モデル ${JSON.stringify(r)}`);
    // 途中で OFF → カプセルに戻る。最初から OFF・base=off はモデルを作らない
    const mode = () => p.evaluate(() => { const P = window.__player; const cap = P.root.children[0]; return `${cap.visible ? 'カプセル' : 'モデル'}${P.body.rig ? '' : '・作っていない'}${P.body.overlayShown('silhouette') ? '・透かし' : ''}`; });
    const modes = [await mode()];
    for (const on of [false, true]) { await p.evaluate((on) => window.__layers.set('swModel', on), on); modes.push(await mode()); }
    for (const q of ['&swModel=0', '&base=off', '&base=off&swModel=1']) { await open(q); modes.push(await mode()); }
    if (modes.join() !== 'モデル・透かし,カプセル・透かし,モデル・透かし,カプセル・作っていない・透かし,カプセル・作っていない,モデル') errors.push(`PBI-74a 切替 ${modes}`);
    await p.close();
    console.log(`smoke: PBI-74a 高さ ${h.toFixed(3)}m 向きの差 停止 ${r.idleOff.toFixed(2)}° 移動 ${r.moveOff.toFixed(2)}° 脚の振れ ${r.swing.map((x) => x.toFixed(0)).join('/')}° 待機へ戻った差 ${r.back} 足の最下点 ${r.low.toFixed(3)}m 色 ${r.tinted} 残像の頭 ${r.ghostTop?.toFixed(3)}m 描画呼び出し ${r.calls} / ${modes.join(' → ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-74b: 武器の構えと動作（全部 ON、9 武器）。手の中心と柄の握り位置（武器のメッシュから測る）の距離が振り・溜めの全 tick で 0.15m 以下、溜め中の姿勢が待機と違う、空中・着地・回避・ガードで脚が曲がる、武器を下ろすと待機へ戻る
  T(async () => {
    const t0 = Date.now(); const out = [];
    const p = await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-74b): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-74b): ${e.message}`));
    for (const w of ['sword', 'greatsword', 'hammer', 'spear', 'twin', 'whip', 'magic', 'bow', 'laser']) {
      await p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&weapon=${w}`);
      const r = await p.evaluate(async (w) => {
        const P = window.__player; const R = P.body.rig; const E = window.__enemies; const A = P.body.motion.action; const D = 180 / Math.PI;
        const step = (n, f) => new Promise((res) => { const g = () => { f?.(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
        const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey, bubbles: true }));
        E.forEach((e, i) => e.root.position.set(60 + i * 3, 0, 60));
        await step(30);
        const spec = A.a.holds[w]; const v = P.position.clone(); const g = P.position.clone();
        const at = (o, x, y, z) => g.set(x, y, z).applyMatrix4(o.matrixWorld);
        const hand = () => { P.root.updateMatrixWorld(true); return at(R.bones.get(`fore${spec.main}`), 0, -R.hand, 0).clone(); };
        const pose = () => ({ chest: (R.bones.get('hips').rotation.y + R.bones.get('chest').rotation.y) * D, y: hand().y, thigh: R.bones.get('thighR').rotation.z * D, shin: R.bones.get('shinR').rotation.z * D });
        const idle = pose(); const m = { n: 0, gap: 0, turn: 0, rise: 0 };
        const watch = () => {
          if (!P.swordPivot.visible) return;
          const h = hand(); const bow = window.__bowFx.shape; const len = P.sword.geometry.parameters.width;
          if (bow.visible) at(bow, 0, 0, 0);
          else if (window.__whipFx.active) { const s = window.__whipFx.segs[0]; v.copy(at(s, -0.5, 0, 0)); g.sub(at(s, 0.5, 0, 0).clone()).normalize().multiplyScalar(-spec.grip).add(v); }
          else at(P.sword, -len / 2 + spec.grip, 0, 0);
          m.n++; m.gap = Math.max(m.gap, h.distanceTo(g));
          const q = pose(); m.turn = Math.max(m.turn, Math.abs(q.chest - idle.chest)); m.rise = Math.max(m.rise, Math.abs(q.y - idle.y));
        };
        for (const hold of [3, 3, 3, 50]) { key('Space', true); await step(hold, watch); key('Space', false); await step(hold > 3 ? 70 : 14, watch); }
        await step(60, watch); const back = pose(); m.back = Math.max(...Object.keys(idle).map((k) => Math.abs(back[k] - idle[k])));
        if (w === 'sword') {
          const peak = async (n) => { let t = 0; let s = 0; await step(n, () => { const q = pose(); t = Math.max(t, Math.abs(q.thigh - idle.thigh)); s = Math.max(s, Math.abs(q.shin - idle.shin)); }); return [Math.round(t), Math.round(s)]; };
          const J = window.__jump; const till = async (on) => { let i = 0; while (J.airborne !== on && i++ < 120) await step(1); };
          key('KeyF', true); await till(true); m.air = await peak(10); key('KeyF', false); await till(false); m.land = await peak(2); await step(40);
          key('Space', true, true); await step(3); key('Space', false, true); m.evade = await peak(8); await step(40);
          key('Space', true, true); await step(20); m.guard = await peak(3); key('Space', false, true); await step(40);
        }
        return m;
      }, w);
      if (!(r.n > 20) || !(r.gap <= 0.15) || !(r.turn > 5 || r.rise > 0.1) || !(r.back < 0.5) || (w === 'sword' && (!['air', 'land'].every((k) => r[k][0] > 10 && r[k][1] > 15) || !['evade', 'guard'].every((k) => r[k][0] + r[k][1] > 30)))) errors.push(`PBI-74b ${w} ${JSON.stringify(r)}`);
      out.push(`${w} ${r.gap.toFixed(3)}m（${r.n}t 胸 ${r.turn.toFixed(0)}° 手 ${r.rise.toFixed(2)}m）${r.air ? ` 脚 空中 ${r.air} 着地 ${r.land} 回避 ${r.evade} ガード ${r.guard}` : ''}`);
    }
    await p.close();
    console.log(`smoke: PBI-74b 手と柄の最大距離 ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-74c: 敵の体格ごとのモデル（全部 ON）。カプセルが出ない・高さ（カプセルの ±10%）・胴の横幅の半分（当たりの半径の ±20%）・部品の数と寸法比が 3 種で違う・向き（入れ物と腰）が AI と 5° 以下・歩きで脚が動く・
  // 主の手と武器の柄の距離・予兆の色（判定が出たら元の色）と被弾の光りが全材質に出て戻る・傾き・陣営の輪・体格と swModel の切替
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-74c): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-74c): ${e.message}`));
    const open = (q) => p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1${q}`);
    await open('&enemyAI=0');
    const rest = await p.evaluate(async () => {
      const E = window.__enemies; const v = E[0].root.position.clone();
      const step = (n) => new Promise((res) => { const g = () => { if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
      const shown = (o, out = []) => { if (o.visible) { if (o.isMesh) out.push(o); o.children.forEach((c) => shown(c, out)); } return out; };
      window.__player.position.set(60, 0, 60); await step(5);
      const capsules = E.flatMap((e) => shown(e.root)).filter((o) => o.geometry.type === 'CapsuleGeometry').length;
      const bodies = E.slice(0, 3).map((e, i) => {
        e.root.updateMatrixWorld(true);
        const { mesh, group } = e.body.rig; const inv = group.matrixWorld.clone().invert(); const skin = mesh.geometry.getAttribute('skinIndex');
        const trunk = ['hips', 'chest'].map((n) => mesh.skeleton.bones.findIndex((b) => b.name === n));
        const y = [Infinity, -Infinity]; const z = [Infinity, -Infinity];
        const add = (r, x) => { r[0] = Math.min(r[0], x); r[1] = Math.max(r[1], x); };
        for (let k = 0; k < skin.count; k++) { mesh.getVertexPosition(k, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(inv); add(y, v.y); if (trunk.includes(skin.getX(k))) add(z, v.z); }
        const b = window.__enemyBody(i); const h = y[1] - y[0]; const w = (z[1] - z[0]) / 2;
        return { size: b.size, h, w, hk: h / (b.length + b.radius * 2), wk: w / b.radius, low: y[0], bones: mesh.skeleton.bones.length, verts: skin.count, colors: mesh.material.length };
      });
      return { capsules, bodies };
    });
    await open('');
    const live = await p.evaluate(async () => {
      const E = window.__enemies; const A = window.__ai; const P = window.__player; const R = window.__reaction; const D = 180 / Math.PI;
      const step = (n, f) => new Promise((res) => { const g = () => { f?.(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
      window.__hurt.hit = () => false; // 被弾で押されると的がずれる
      const three = E.slice(0, 3); const v = P.position.clone(); const g = P.position.clone();
      E.forEach((e, i) => e.root.position.set(P.position.x + (i < 3 ? [-3, 0, 3][i] : 60 + i * 4), 0, P.position.z + (i < 3 ? [0, -3, 0][i] : 60)));
      const m = three.map(() => ({ front: 0, hips: 0, walk: [0, 0], gap: 0, ticks: 0, tele: false, wind: false, plain: 0, dirty: 0, ready: [], pull: [], low: 0, high: 0 }));
      const diff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) * D;
      const base = three.map((e) => e.body.rig.materials.map((x) => x.color.getHex()));
      const same = (i) => three[i].body.rig.materials.every((x, k) => x.color.getHex() === base[i][k]);
      const changed = (i) => three[i].body.rig.materials.every((x, k) => x.color.getHex() !== base[i][k]);
      await step(1);
      // 的を動かし続ける（向きが変わり続けても体がずれないか）
      const x0 = P.position.x; const z0 = P.position.z; let n = 0; const first = three.map((e) => A.facingOf(e.id));
      await step(330, () => { P.position.x = x0 + Math.sin(++n / 25) * 0.5; P.position.z = z0 + Math.sin(n / 25) * 0.5; three.forEach((e, i) => {
        const r = e.body.rig; const s = m[i]; const st = A.stateOf(e.id); const f = A.facingOf(e.id);
        s.front = Math.max(s.front, diff(r.group.rotation.y, f)); s.turned = Math.max(s.turned ?? 0, diff(f, first[i]));
        if (st === 'idle' && !A.attacksOf(e.id) || st === 'approach') s.hips = Math.max(s.hips, diff(r.group.rotation.y + r.bones.get('hips').rotation.y, f));
        if (st === 'approach') { const a = r.bones.get('thighR').rotation.z * D; s.walk = s.seen ? [Math.min(s.walk[0], a), Math.max(s.walk[1], a)] : [a, a]; s.seen = true; }
        // PBI-74d1: 接近中の胸と向きの差、最初の予兆の胸のひねり（中 = 横薙ぎ。右肩を後ろへ引くほど負）
        e.root.updateMatrixWorld(true); const c = r.bones.get('chest').matrixWorld.elements; const chest = Math.atan2(-c[2], c[0]) - f;
        if (st === 'approach') s.ready.push(diff(chest, 0)); if (st === 'telegraph' && !A.attacksOf(e.id)) s.pull.push(Math.atan2(Math.sin(chest), Math.cos(chest)) * D);
        const hy = r.handAt('R', v.clone()).y; if (st === 'approach') s.low = Math.max(s.low, hy); if (st === 'telegraph') s.high = Math.max(s.high, hy); // PBI-74d2: 大は武器を下げて近づき、予兆で頭上へ上げる
        if (st === 'telegraph') s.tele ||= changed(i); const hot = A.swingLog(e.id).active > 0; if (st === 'attack' && !hot) s.wind ||= changed(i); if (hot && (st === 'attack' || st === 'idle')) { if (same(i)) s.plain++; else s.dirty++; } // PBI-79: 溜めは予兆の色、判定が出た後は元の色（大の判定は 1 tick で、その tick のうちに idle へ移る）
        // 手の中心と、武器のメッシュから測った握り位置
        const w = A.states.get(e.id).view.mesh; if (!w) return;
        const spec = e.body.motion.action.a.holds; const hold = spec[A.swingLog(e.id).weapon];
        e.root.updateMatrixWorld(true);
        v.set(0, -r.hand, 0).applyMatrix4(r.bones.get(`fore${hold.main}`).matrixWorld);
        g.set(-w.geometry.parameters.width / 2 + hold.grip, 0, 0).applyMatrix4(w.matrixWorld);
        s.gap = Math.max(s.gap, v.distanceTo(g)); s.ticks++;
      }); });
      A.enabled = true; A.toggle(); await step(20); // AI を切ると色が戻り、武器が消える
      const back = three.every((e, i) => e.body.rig.materials.every((x, k) => x.color.getHex() === base[i][k])) && three.every((e) => !A.weaponOf(e.id));
      three.forEach((e) => R.push(e.id, 1, 0, 3)); await step(2);
      const flash = three.every((e) => e.body.rig.materials.every((x) => x.emissive.getHex() === 0xffffff && x.emissiveIntensity > 0.5)); const lean = Math.min(...three.map((e) => Math.abs(e.root.rotation.z) * D));
      await step(60); const calm = three.every((e) => e.body.rig.materials.every((x) => x.emissive.getHex() === 0));
      const shape = () => E.map((e) => { const { rig, capsule } = e.body; const on = rig?.group.visible && rig.group.parent === e.root; return capsule.visible ? 'カ' : on ? `${rig.mesh.skeleton.bones.length}` : '?'; }).join(' ');
      const modes = [shape()];
      for (const [id, on] of [['enemyBody', false], ['swModel', false], ['swModel', true], ['enemyBody', true]]) { window.__layers.set(id, on); await step(2); modes.push(shape()); }
      A.toggle(); window.__layers.set('enemyBattle', true); await step(5);
      const rings = E.filter((e) => e.root.children.some((o) => o.visible && o.geometry?.type === 'RingGeometry')).length;
      for (const s of m) { s.ready = s.ready.sort((a, b) => a - b)[s.ready.length >> 1]; s.pull = [0, 1, 2, 3, 4].map((k) => s.pull[Math.round((k * (s.pull.length - 1)) / 4)]); }
      return { m, back, flash, lean, calm, modes, rings };
    });
    const off = [];
    for (const q of ['&swModel=0', '&base=off']) { await open(q); off.push(await p.evaluate(() => window.__enemies.every((e) => !e.body.rig && e.body.capsule.visible))); }
    await p.close();
    const kinds = new Set(rest.bodies.map((b) => `${b.bones} ${b.verts}`)).size; const ratios = rest.bodies.map((b) => b.w / b.h);
    const badBody = rest.bodies.some((b) => Math.abs(b.hk - 1) > 0.1 || Math.abs(b.wk - 1) > 0.2 || Math.abs(b.low) > 0.05);
    const badLive = Math.min(...live.m.map((s) => s.turned)) < 10 || live.m.some((s) => s.front > 5 || s.hips > 5 || s.walk[1] - s.walk[0] < 20 || s.gap > 0.15 || s.ticks < 100 || !s.tele || !s.wind || !s.plain || s.dirty || !(s.ready <= 20));
    const pull = live.m[2].pull; const badPull = !(pull[0] - pull[2] >= 30) || pull.some((x, i) => i > 0 && !(x < pull[i - 1]));
    const [all, noBody, noModel, noBody2, again] = live.modes; const same = (x) => new Set(x.split(' ')).size === 1;
    if (rest.capsules || badBody || kinds !== 3 || new Set(ratios.map((x) => x.toFixed(2))).size !== 3 || badLive || badPull || !(live.m[1].high - live.m[1].low >= 0.3) || !live.back || !live.flash || !(live.lean > 1) || !live.calm || live.rings !== 6
      || new Set(all.split(' ')).size !== 3 || !same(noBody) || noBody !== noBody2 || noModel !== 'カ カ カ カ カ カ' || again !== all || off.includes(false)) errors.push(`PBI-74c ${JSON.stringify({ rest, live, off })}`);
    console.log(`smoke: PBI-74c カプセル ${rest.capsules} / ${rest.bodies.map((b, i) => { const s = live.m[i]; return `${b.size} 高さ ${b.h.toFixed(3)}m（${b.hk.toFixed(2)} 倍）胴の半幅 ${b.w.toFixed(3)}m（${b.wk.toFixed(2)} 倍）関節 ${b.bones} 向きの差 ${s.front.toFixed(2)}° 腰 ${s.hips.toFixed(2)}° 脚の振れ ${(s.walk[1] - s.walk[0]).toFixed(0)}° 手と柄 ${s.gap.toFixed(3)}m（${s.ticks}t）接近の胸 ${s.ready.toFixed(1)}°`; }).join(' / ')} 横薙ぎの予兆の胸 ${pull.map((x) => x.toFixed(0)).join('→')}° 叩きつけの予兆で上がる手 ${(live.m[1].high - live.m[1].low).toFixed(2)}m 傾き ${live.lean.toFixed(1)}° 輪 ${live.rings} 切替 ${live.modes.join(' → ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-75a1: 層 swStage（全部 ON）。地形と高さの式の差・高低差、歩き・回避・攻撃・押し・大剣の打ち上げの全 tick で、地面にいるプレイヤーと敵の足元と地面の差、段差の縁からの落下、OFF では地形を作らず床に戻る
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-75a1): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-75a1): ${e.message}`));
    const open = async (q) => { await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1${q}`); await noDefeat(p); };
    await open('&weapon=greatsword');
    const r = await p.evaluate(async () => {
      const P = window.__player; const E = window.__enemies; const J = window.__jump; const G = window.__gfl; const S = window.__greatswordCharge; const H = window.__stage.height;
      let scene = P.root; while (scene.parent) scene = scene.parent;
      const T = scene.getObjectByName('terrain'); const a = T.geometry.getAttribute('position');
      const m = { mesh: 0, top: 0, ticks: 0, player: 0, enemy: 0, n: 0, pMax: 0, eMax: 0, rise: 0, air: 0, launched: 0, hits: 0, evades: 0, landed: 0 };
      for (let i = 0; i < a.count; i++) m.top = Math.max(m.top, a.getY(i));
      for (let i = 0; i < a.count; i += 3) { const c = ['getX', 'getY', 'getZ'].map((g) => (a[g](i) + a[g](i + 1) + a[g](i + 2)) / 3); m.mesh = Math.max(m.mesh, Math.abs(c[1] - H(c[0], c[2]))); }
      // PBI-75b1b: プロップの足元と地面の差（草・柱の根元、樽・木箱は中心 − 底までの高さ。全種類の表は scripts/stage-fx.mjs）
      const R = window.__T.PROP_ROLL;
      window.__propGap = () => {
        const g = { gap: 0, top: 0, ys: 0 }; const see = (q, half) => { const h = H(q.x, q.z); g.gap = Math.max(g.gap, Math.abs(q.y - half - h)); g.top = Math.max(g.top, h); g.ys = Math.max(g.ys, q.y - half); };
        for (const t of window.__propSway.sceneTufts) see(t.obj.position, 0);
        for (const t of window.__propHang.stands) { see(t.pole.position, 0); g.gap = Math.max(g.gap, Math.abs(t.pivot.position.y - t.pole.position.y - window.__T.PROP_HANG.pivotY)); }
        for (const b of window.__propRoll.sceneBarrels) see(b.obj.position, b.kind ? R.crateSize / 2 : R.barrelRadius);
        return g;
      };
      m.props = window.__propGap();
      const watch = () => {
        m.ticks++;
        if (J.airborne) m.air++; else { m.player = Math.max(m.player, Math.abs(P.position.y - J.groundBelow())); m.pMax = Math.max(m.pMax, P.position.y); }
        for (const e of E) { const q = e.root.position; if (S.isAirborne(e)) { m.launched++; continue; } if (window.__stage.feet.falling(e)) continue; m.n++; m.enemy = Math.max(m.enemy, Math.abs(q.y - H(q.x, q.z))); m.eMax = Math.max(m.eMax, q.y); }
      };
      const step = (n) => new Promise((res) => { const g = () => { if (m.on) watch(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
      const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey, bubbles: true }));
      await step(5); m.on = true;
      const hold = async (codes, n) => { codes.forEach((k) => key(k, true)); await step(n); codes.forEach((k) => key(k, false)); };
      // 丘を上り下りして歩く（敵は追ってくる）。途中で攻撃・回避・突撃（打ち上げ）
      for (const [codes, n] of [[['KeyD'], 200], [['KeyW'], 120], [['KeyA'], 240], [['KeyS'], 260], [['KeyD', 'KeyW'], 160]]) {
        await hold(codes, n);
        const q = P.position; E.slice(0, 3).forEach((e, i) => { e.root.position.x = q.x + Math.cos(P.facing) * (1.4 + i); e.root.position.z = q.z - Math.sin(P.facing) * (1.4 + i); e.root.position.y = H(e.root.position.x, e.root.position.z); });
        key('Space', true); await step(4); key('Space', false); await step(70);
        key(window.__T.GREATSWORD_CHARGE.key, true); await step(60); key(window.__T.GREATSWORD_CHARGE.key, false); await step(150);
        key('Space', true, true); await step(3); key('Space', false, true); await step(40);
      }
      m.hits = G.hits; m.evades = G.evades;
      // 段差: 天面から歩いて出ると、張り付かず落ちて地面に着く
      const at = window.__T.JUMP_STEP; E.forEach((e, i) => { e.root.position.x = 30 + i * 3; e.root.position.y = H(e.root.position.x, e.root.position.z); });
      P.position.set(at.x, at.height, at.z); await step(2); m.stood = P.position.y; const falls = J.falls;
      await hold(['KeyD'], 60); await step(60); m.fell = J.falls - falls; m.landed = P.position.y - H(P.position.x, P.position.z);
      return m;
    });
    // PBI-75a2: 丘の点を狙った突撃の向き・距離、ジャンプの影の中心と地面、寄りの注視点と足元の地面（全部の表は scripts/stage-aim.mjs）
    const aim = await p.evaluate(async () => {
      const P = window.__player; const H = window.__stage.height; const S = window.__greatswordCharge; const J = window.__jump; const V = window.__cameraView; const C = window.__camera; const E = window.__enemies; const m = { deg: 0, dist: 0, shadow: 0, ticks: 0 };
      const step = (n, each) => new Promise((res) => { const g = () => { each?.(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
      const jump = (on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'KeyF', bubbles: true }));
      if (window.__ai.enabled) window.__ai.toggle(); E.forEach((e, i) => { e.root.position.x = 30 + i * 3; e.root.position.y = H(e.root.position.x, e.root.position.z); });
      const canvas = document.querySelector('canvas'); const b = canvas.getBoundingClientRect();
      for (const [x, z] of [[6.3, -2.6], [3.3, 5.5]]) {
        P.position.set(5, H(5, 2), 2); await step(60); C.updateMatrixWorld();
        const q = P.position.clone().set(x, H(x, z), z).project(C); const n = S.charges;
        const ev = (type) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'mouse', button: 2, clientX: b.left + (q.x + 1) / 2 * b.width, clientY: b.top + (1 - q.y) / 2 * b.height, bubbles: true, cancelable: true }));
        ev('pointerdown'); for (let i = 0; i < 60 && S.charges === n; i++) await step(1); ev('pointerup');
        m.deg = Math.max(m.deg, S.charges > n ? Math.abs(S.angle - Math.atan2(2 - z, x - 5)) * 180 / Math.PI : 999); m.dist = Math.max(m.dist, Math.abs(S.planned - Math.hypot(x - 5, z - 2)));
        await step(60);
      }
      jump(true); await step(30, () => { if (!J.shadow.visible) return; m.ticks++; const s = J.shadow.position; m.shadow = Math.max(m.shadow, Math.abs(s.y - H(s.x, s.z))); }); jump(false);
      V.toggle(); await step(150); m.ground = H(P.position.x, P.position.z); m.focus = Math.abs(V.focusPoint[1] - m.ground); V.toggle(); await step(30);
      window.__ai.toggle();
      return m;
    });
    if (!(aim.deg <= 1) || !(aim.dist <= 0.1) || !aim.ticks || !(aim.shadow <= 0.1) || !(aim.ground > 0.2) || !(aim.focus <= 0.05)) errors.push(`PBI-75a2 地面の狙い・影・注視点 ${JSON.stringify(aim)}`);
    // PBI-75b5: 縦画面の俯瞰で、丘の上の端に立っても頭から足元までが画面の内側 24px 以上。注視点は 1 tick 0.1m 以下で寄り、中央では原点、OFF では寄せない（全部の表は scripts/stage-view.mjs）
    const vp0 = p.viewportSize(); await p.setViewportSize({ width: 390, height: 844 }); await p.waitForFunction(() => window.__cameraView.portrait); // 画面の大きさの変化は遅れて届く
    const edge = await p.evaluate(async () => {
      const P = window.__player; const H = window.__stage.height; const V = window.__cameraView; const C = window.__camera; const home = P.position.clone(); const v = home.clone(); const m = { min: 1e9, move: 0 }; let last = V.focusPoint;
      const step = (n) => new Promise((res) => { const g = () => { const q = V.focusPoint; m.move = Math.max(m.move, Math.hypot(q[0] - last[0], q[2] - last[2])); last = q; if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
      const { radius: R, length: L } = window.__T.PLAYER; const c = document.querySelector('canvas'); window.__ai.toggle();
      const margin = () => { C.updateMatrixWorld(); let d = 1e9; for (let i = 0; i < 8; i++) for (const y of [0, 2 * R + L]) { v.set(P.position.x + Math.cos(i * Math.PI / 4) * R, P.position.y + y, P.position.z + Math.sin(i * Math.PI / 4) * R).project(C); d = Math.min(d, (1 - Math.abs(v.x)) / 2 * c.clientWidth, (1 - Math.abs(v.y)) / 2 * c.clientHeight); } return d; };
      m.portrait = V.portrait; m.mode = V.mode; P.position.set(0, 0, 0); await step(120); m.home = Math.hypot(V.focusPoint[0], V.focusPoint[2]); m.move = 0;
      for (const [x, z] of [[6, 2], [-7, -2]]) { P.position.set(x, H(x, z), z); await step(200); m.min = Math.min(m.min, margin()); }
      // PBI-75b6: 丘の端から突撃と同じ速さ（16m/s・6m）で右へ動いても画面から出ず、注視点は 1 tick 0.3m 以下・前の tick との差 0.03m 以下で追う（突撃・回避の全部の表は scripts/stage-view.mjs --rush）
      const { move } = m; P.position.set(6, H(6, 2), 2); await step(250); Object.assign(m, { rushMin: 1e9, rushRun: 0, rushMove: 0, rushDiff: 0 }); let run = 0; let q0 = V.focusPoint; let u0 = [0, 0];
      for (let i = 0; i < 60; i++) {
        if (i < 22) { P.position.x += 16 / 60; P.position.y = H(P.position.x, 2); }
        await new Promise((res) => window.__smokeRaf(res)); const q = V.focusPoint; const u = [q[0] - q0[0], q[2] - q0[2]]; const d = margin(); run = d < 24 ? run + 1 : 0;
        m.rushMin = Math.min(m.rushMin, d); m.rushRun = Math.max(m.rushRun, run); m.rushMove = Math.max(m.rushMove, Math.hypot(...u)); m.rushDiff = Math.max(m.rushDiff, Math.hypot(u[0] - u0[0], u[1] - u0[1])); q0 = q; u0 = u;
      }
      window.__layers.set('swStage', false); await step(120); m.move = move; // OFF にした後の戻りは視点の切替と同じ速さなので数えない
      m.off = Math.hypot(V.focusPoint[0], V.focusPoint[2]); window.__layers.set('swStage', true); P.position.copy(home); await step(60); window.__ai.toggle();
      return m;
    });
    await p.setViewportSize(vp0); await p.waitForFunction(() => !window.__cameraView.portrait);
    if (!edge.portrait || edge.mode !== 'overhead' || !(edge.min >= 24) || !(edge.move > 0 && edge.move <= 0.1) || !(edge.home <= 0.01) || !(edge.off <= 0.01)) errors.push(`PBI-75b5 俯瞰の端の余白・注視点 ${JSON.stringify(edge)}`);
    if (!(edge.rushMin >= 0) || !(edge.rushRun <= 15) || !(edge.rushMove > 0.2 && edge.rushMove <= 0.3) || !(edge.rushDiff <= 0.03)) errors.push(`PBI-75b6 突撃の速さで端を越える時の余白・注視点 ${JSON.stringify(edge)}`);
    console.log(`PBI-75b6 突撃の速さ: 余白 最小 ${edge.rushMin.toFixed(0)}px 24px 未満 ${edge.rushRun}tick 注視点 最大 ${edge.rushMove.toFixed(4)}m/tick 差 ${edge.rushDiff.toFixed(4)}m`);
    console.log(`PBI-75b5 俯瞰の端: 余白 最小 ${edge.min.toFixed(0)}px 注視点 最大 ${edge.move.toFixed(4)}m/tick OFF ${edge.off.toExponential(1)}m`);
    // PBI-75b1a: 地面に貼る輪（急降下の輪・敵の印）が起伏の面に沿う。OFF では写しを出さず板をそのまま描く（全種類の表は scripts/stage-ground.mjs）
    const drape = await p.evaluate(async () => {
      const H = window.__stage.height; const E = window.__enemies[0]; const v = E.root.position.clone(); const m = { lo: 9, hi: -9, ground: 0, seen: 0 };
      const step = (n) => new Promise((res) => { const g = () => { if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
      window.__ai.toggle(); E.root.position.set(6, H(6, 4), 4); window.__slamRing.land(4.2, H(4.2, -5.5), -5.5); window.__tapAttack.showMarker(E); await step(8);
      const meshes = [window.__slamRing.mesh, window.__tapAttack.marker]; const copy = (o) => o.children.find((c) => c.name === 'drape');
      for (const o of meshes) { const c = copy(o); if (!o.visible || !c?.visible || o.layers.mask) continue; m.seen++; const g = c.geometry.getAttribute('position'); for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i).applyMatrix4(c.matrixWorld); const h = H(v.x, v.z); m.lo = Math.min(m.lo, v.y - h); m.hi = Math.max(m.hi, v.y - h); m.ground = Math.max(m.ground, h); } }
      // PBI-75b1b: 斜面（崖から離れた所。PBI-75c1）で出した火花が埋まらず、返し技の閃光が地面からの高さに出る。OFF ではプロップが高さ 0 に戻る
      const X = window.__hitSparks; const S = window.__T.HIT_SPARK; const low = () => { for (const s of X.pool) if (s.life > 0) { m.sparks++; const k = s.mesh.scale.x; // 両端と中心の下の面 − 描いた面（式の高さは丘で描いた面より数 cm 高く、比べると乱数で負になる）
        for (const u of [-0.5, 0, 0.5]) { v.set(0, 0, u * S.length * k).applyQuaternion(s.mesh.quaternion).add(s.mesh.position); m.spark = Math.min(m.spark, v.y - S.thickness * k / 2 - window.__stage.drawn(v.x, v.z)); } } };
      m.spark = 9; m.sparks = 0; X.emit({ x: 4.2, y: H(4.2, -5.5) - window.__T.HIT_SPARK.offsetY, z: -5.5 }); low(); for (let i = 0; i < 6; i++) { await step(1); low(); }
      const F = window.__guardFx; const P = window.__player; F.trigger('chargeCounter', E.root.position); const q = F.flashMesh.position; m.flash = Math.abs(q.y - H(P.position.x, P.position.z) - window.__T.GUARD_FX.flash.y);
      // PBI-75b3: 斜面へ水平に出した武器の頂点が 0.15m より深く埋まらず、OFF では持ち上げない（全武器・敵・毎 tick の表は scripts/stage-weapon.mjs）
      const pv = P.swordPivot; const home = P.position.clone(); const deep = () => { let d = -9; const g = P.sword.geometry.getAttribute('position'); P.sword.updateWorldMatrix(true, false); for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i).applyMatrix4(P.sword.matrixWorld); d = Math.max(d, H(v.x, v.z) - v.y); } return d; };
      P.position.set(2, H(2, -0.5), -0.5); pv.visible = true; pv.rotation.set(0, 0, 0); await step(1); m.weapon = deep(); m.tilt = pv.rotation.z; pv.rotation.z = 0; m.buried = deep(); await step(1);
      // PBI-75b4: 坂で被弾（縮む・傾く）を繰り返す敵の二刀の先が、持ち上げなし（0.18m/tick）+ 0.1m より速く動かず、反対側の刃も埋まらない（直す前は 0.65m。全武器の表は scripts/stage-weapon.mjs）
      const T = window.__ai.states.get(E.id).view; const er = E.root; const eh = [er.position.clone(), er.rotation.clone(), er.scale.clone(), T.pivot.visible, T.pivot.rotation.clone()];
      const end = (s) => v.set(s * (T.mesh.position.x + T.mesh.geometry.parameters.width / 2), 0, 0).applyMatrix4(T.pivot.matrixWorld).clone(); let last = null; m.jump = 0; m.back = -9;
      for (let i = 0; i < 8; i++) {
        const [xz, y, rx, rz] = i % 2 ? [1.2, 0.7, 0.09, -0.34] : [0.98, 1.05, 0.046, -0.14]; er.position.set(2.99, H(2.99, -0.24), -0.24); er.scale.set(xz, y, xz); er.rotation.set(rx, 0, rz); T.pivot.visible = true; T.pivot.rotation.set(0, 2.812, 0);
        await step(1); T.pivot.updateWorldMatrix(true, false); const a = end(1); const b = end(-1); if (last) m.jump = Math.max(m.jump, a.distanceTo(last)); last = a; m.back = Math.max(m.back, H(b.x, b.z) - b.y);
      }
      er.position.copy(eh[0]); er.rotation.copy(eh[1]); er.scale.copy(eh[2]); T.pivot.visible = eh[3]; T.pivot.rotation.copy(eh[4]); await step(1);
      window.__layers.set('swStage', false); await step(1); m.off = meshes.every((o) => o.layers.mask === 1 && !copy(o)?.visible); m.offY = window.__propGap().ys; m.flat = pv.rotation.z; pv.visible = false; P.position.copy(home); window.__layers.set('swStage', true); await step(60); window.__ai.toggle();
      return m;
    });
    if (drape.seen !== 2 || !(drape.lo > 0) || !(drape.hi <= 0.1) || !(drape.ground > 0.2) || !drape.off || !drape.sparks || !(drape.spark > -1e-6) || !(drape.flash <= 0.05) || !(Math.abs(drape.offY) < 1e-9)) errors.push(`PBI-75b1a・75b1b 地面に貼る輪・火花・閃光・プロップ ${JSON.stringify(drape)}`);
    if (!(drape.weapon <= 0.15) || !(drape.buried > 0.15) || !(drape.tilt > 0) || drape.flat !== 0) errors.push(`PBI-75b3 坂の武器 ${JSON.stringify([drape.weapon, drape.buried, drape.tilt, drape.flat])}`);
    if (!(drape.jump > 0.1) || !(drape.jump <= 0.28) || !(drape.back <= 0.15)) errors.push(`PBI-75b4 坂で被弾する二刀の先の跳ね ${JSON.stringify([drape.jump, drape.back])}`);
    // PBI-75b2a: 弾・矢・レーザーは丘越しの敵に当たらず手前で止まり、上り・下り・平地の敵には当たる。描いた中心は面より上。OFF では丘越しでも当たり、高さは固定（全部の組は scripts/stage-shot.mjs）
    const shot = await p.evaluate(() => {
      const P = window.__player; const E = window.__enemies; const { height: H, drawn } = window.__stage; const home = [P.position.clone(), P.facing, E.map((e) => e.root.position.clone())]; const m = { low: 9, off: 0 };
      const guns = { magic: window.__magic, bow: window.__bow, laser: window.__laser }; const keys = ['onImpact', 'onBoltHit', 'onArrowHit', 'onBeamHit', 'onFire'];
      const fire = (name, [x, z, a, d]) => {
        const g = guns[name]; const keep = keys.filter((k) => g[k]).map((k) => [k, g[k]]); for (const [k] of keep) g[k] = () => {};
        E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20)); const [ex, ez] = [x + Math.cos(a) * d, z - Math.sin(a) * d]; E[0].root.position.set(ex, H(ex, ez), ez); P.position.set(x, H(x, z), z); P.facing = a; g.cancel(); const h0 = g.hits;
        const see = (o) => { m.low = Math.min(m.low, o.y - drawn(o.x, o.z)); m.off = Math.max(m.off, Math.abs(o.y - 0.9)); };
        if (name === 'laser') { g.press(); g.sweep(1 / 60); g.drawBeam(); for (const k of [-0.5, 0, 0.5]) see(g.beam.localToWorld(P.position.clone().set(k, 0, 0))); }
        else { if (name === 'bow') g.release(1); else { g.press(); g.update(1 / 60, false); g.firing = false; } for (let i = 0; i < 60; i++) { for (const b of g.bolts ?? g.arrows) see(b.mesh.position); g.update(1 / 60, false); } }
        g.cancel(); const hit = g.hits > h0; for (const [k, f] of keep) g[k] = f; return hit ? '当' : '外';
      };
      const spots = { 丘越し: [10, -2, 2.88, 8], 上り: null, 下り: null, 平地: [-0.2, 0, 0, 3] }; let up = 0; let down = 0;
      for (let x = -8; x <= 8; x += 2) for (let z = 0; z <= 8; z += 2) for (let k = 0; k < 8; k++) { const a = (k * Math.PI) / 4; const dh = H(x + Math.cos(a) * 5, z - Math.sin(a) * 5) - H(x, z); if (dh > up) { up = dh; spots.上り = [x, z, a, 5]; } if (dh < down) { down = dh; spots.下り = [x, z, a, 5]; } }
      window.__ai.toggle(); const all = () => Object.keys(guns).map((n) => Object.values(spots).map((q) => fire(n, q)).join('')).join(' ');
      m.on = all(); const low = m.low; m.dh = [up, down]; window.__layers.set('swStage', false); m.off = 0; m.offHits = all(); m.low = low; window.__layers.set('swStage', true);
      P.position.copy(home[0]); P.facing = home[1]; E.forEach((e, i) => e.root.position.copy(home[2][i])); window.__stage.settleEnemies(); window.__ai.toggle();
      return m;
    });
    if (shot.on !== '外当当当 外当当当 外当当当' || shot.offHits !== '当当当当 当当当当 当当当当' || !(shot.low > 0) || !(shot.off < 1e-9) || !(shot.dh[0] > 0.9) || !(shot.dh[1] < -0.9)) errors.push(`PBI-75b2a 坂の弾道 ${JSON.stringify(shot)}`);
    console.log(`PBI-75b2a 坂の弾道（丘越し・上り・下り・平地 × 魔法・弓・レーザー）: ${shot.on} 面との差の最小 ${shot.low.toFixed(3)}m 高低差 ${shot.dh.map((n) => n.toFixed(2))}m OFF ${shot.offHits}`);
    // PBI-75b2c: 弓の照準線 2 本の長さ = 中心の向きへ放った矢が消えるまでの距離（敵なし・上り / 下り / 平地 / 丘越し × 溜め 0〜100%。全部の組は scripts/stage-bowline.mjs）
    const lines = await p.evaluate(() => {
      const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const g = window.__bow; const fx = window.__bowFx; const home = [P.position.clone(), P.facing, E.map((e) => e.root.position.clone()), g.onFire];
      const m = { n: 0, gap: 0, cut: 0, side: 0 }; window.__ai.toggle(); g.onFire = () => {}; Object.defineProperty(fx, 'holding', { value: true, configurable: true }); /* 武器を替えずに弓の線だけ出す */ E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20));
      for (const [x, z] of [[-6, 0], [0, 0], [6, 2], [10, -2]]) for (let k = 0; k < 8; k++) for (const r of [0, 0.25, 0.5, 0.75, 1]) {
        const a = (k * Math.PI) / 4; P.position.set(x, H(x, z), z); P.facing = a; g.cancel(); g.press(); g.update(10, true); g.charged *= r; fx.update(0, true);
        const range = 5 + 9 * g.chargeRatio; const len = fx.aims.filter((o) => o.visible).map((o) => o.scale.x); let end = 0; g.update(1 / 60, false); const path = g.arrows.at(-1).path;
        for (let i = 0; i < 240 && g.arrows.length; i++) { const b = g.arrows.at(-1); g.update(1 / 60, false); end = b.traveled; }
        m.n++; m.gap = Math.max(m.gap, ...len.map((l) => Math.abs(l - end)), len.length ? 0 : 99); m.cut += path.reach < range - 0.1; m.side += len.length === 2 && path.reach < range - 0.1; g.cancel();
      }
      fx.hideStage(); delete fx.holding; g.onFire = home[3]; P.position.copy(home[0]); P.facing = home[1]; E.forEach((e, i) => e.root.position.copy(home[2][i])); window.__stage.settleEnemies(); window.__ai.toggle();
      return m;
    });
    if (!(lines.gap <= 0.1) || !(lines.cut > 0) || !(lines.side > 0)) errors.push(`PBI-75b2c 弓の照準線と矢の距離 ${JSON.stringify(lines)}`);
    console.log(`PBI-75b2c 弓の照準線（坂・溜め 0〜100%）: ${lines.n} 組 矢の距離との差の最大 ${lines.gap.toFixed(3)}m・矢が地形で止まる ${lines.cut} 組（うち線 2 本 ${lines.side}）`);
    // PBI-75b2b: 近接は足元の高低差が STAGE.melee.maxRise 以下なら当たり、超えると外れる（自→敵 / 敵→自 / 敵→敵。全部の武器・攻撃の表は scripts/stage-melee.mjs）。層 OFF は高低差なしで当たる
    const melee = await p.evaluate((max) => {
      const P = window.__player; const E = window.__enemies; const S = window.__stage; const A = window.__ai; const B = window.__battle; const C = window.__combat; const step = B.deps.step; const L = window.__layers;
      const home = [P.position.clone(), P.facing, E.map((e) => e.root.position.clone())]; const waves = S.waves.slice(); const battleOn = L.isOn('enemyBattle'); const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'Space', key: ' ', bubbles: true }));
      const [X, Z, d] = [9, 9, 1.3]; const K = Math.PI; if (!A.enabled) A.toggle();
      const hill = (dh) => { const w = (n) => ({ height: (Math.abs(dh) * 9) / 8 / (n * n), kx: (n * K) / d, kz: 0, phase: n * ((dh >= 0 ? -K / 2 : K / 2) - (K / d) * X) }); S.waves.splice(0, S.waves.length, w(1), w(3)); };
      const run = (n, a, b) => { for (let i = 0; i < n; i++) { [P, ...E.map((e) => e.root)].forEach((o, i) => { const p = o.position; const at = o === a ? [X, Z] : o === b ? [X + d, Z] : [-12 + i, -13]; p.x = at[0]; p.z = at[1]; }); step(); } };
      const one = (dh) => {
        hill(dh); const n = [];
        L.set('enemyBattle', false); A.toggle(); run(90, P, E[0].root); P.facing = 0; let h = C.hits; for (let i = 0; i < 3; i++) { key('keydown'); run(3, P, E[0].root); key('keyup'); run(30, P, E[0].root); } n.push(C.hits - h);
        run(60, P, E[0].root); A.toggle(); h = A.playerHits; run(300, E[0].root, P); n.push(A.playerHits - h);
        L.set('enemyBattle', true); B.configure({ seed: 1, lineup: [{ size: 'medium', team: 0 }, { size: 'large', team: 1 }] }); run(300, E[0].root, E[1].root); n.push(B.hits.length);
        return n.map((v) => (v > 0 ? '当' : '外')).join('');
      };
      const on = [0, max - 0.01, 0.01 - max, max + 0.01, -max - 0.01, 2].map(one).join(' '); L.set('swStage', false); const off = one(2); L.set('swStage', true);
      S.waves.splice(0, S.waves.length, ...waves); B.configure({ seed: 1 }); L.set('enemyBattle', battleOn); P.position.copy(home[0]); P.facing = home[1]; E.forEach((e, i) => e.root.position.copy(home[2][i])); S.settleEnemies();
      return { on, off };
    }, TUNING.STAGE.melee.maxRise);
    if (melee.on !== '当当当 当当当 当当当 外外外 外外外 外外外' || melee.off !== '当当当') errors.push(`PBI-75b2b 坂の近接 ${JSON.stringify(melee)}`);
    console.log(`PBI-75b2b 坂の近接（自→敵・敵→自・敵→敵 × 高低差 0・±しきい値の直下・±直上・2m）: ${melee.on} OFF ${melee.off}`);
    // PBI-75c1: 崖。歩き・回避・突撃・敵の押しが下から面を抜けず、誰の足元も地面より下へ行かない。跳べば乗れ、歩いて出れば落ちる。崖を挟んだ敵が同じ場所で押し続けない。OFF では面がない（角度・武器を増やした表は scripts/stage-cliff.mjs）
    const cliff = await p.evaluate(async ([radius]) => {
      const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const H = S.height; const tick = window.__battle.deps.step; const L = window.__layers;
      const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
      const home = [P.position.clone(), P.facing, E.map((e) => e.root.position.clone())]; const put = (q, x, z) => { q.x = x; q.z = z; q.y = H(x, z); };
      const m = { sunk: 0, through: 0, near: 9, up: 0, falls: 0, air: 0, still: 0, far: 0, hits: 0, off: 0 };
      const at = (c, u, n) => [c.x - u * c.nz + n * c.nx, c.z + u * c.nx + n * c.nz]; const away = (c, q) => (q.x - c.x) * c.nx + (q.z - c.z) * c.nz; const side = (c, q) => (q.z - c.z) * c.nx - (q.x - c.x) * c.nz;
      const run = (n, each) => { for (let i = 0; i < n; i++) { tick(); for (const q of [P.position, ...E.map((e) => e.root.position)]) m.sunk = Math.max(m.sunk, H(q.x, q.z) - q.y); each?.(i); } };
      const stop = () => { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyF', 'KeyK']) key(k, false); };
      const park = (skip) => E.forEach((e, i) => { if (i >= skip) put(e.root.position, -14 + i, -13); });
      const into = (c, on = true) => key(c.nx < 0 ? 'KeyD' : c.nx > 0 ? 'KeyA' : c.nz > 0 ? 'KeyW' : 'KeyS', on); const out = (c) => into({ nx: -c.nx, nz: -c.nz });
      if (A.enabled) A.toggle();
      for (const c of S.cliffs) {
        const face = Math.atan2(c.nz, -c.nx);
        for (const act of ['walk', 'evade', 'charge', 'foe']) for (const turn of [-0.6, 0, 0.6]) {
          stop(); park(1); put(E[0].root.position, ...(act === 'foe' ? at(c, 0, 1) : [-14, -13])); put(P.position, ...(act === 'foe' ? [-12, 12] : at(c, 0, 1.5))); S.settleEnemies(); run(20); P.facing = face + turn; const who = act === 'foe' ? E[0].root.position : P.position;
          const see = () => { if (Math.abs(side(c, who)) < c.half) { const n = away(c, who); m.near = Math.min(m.near, n); if (n <= 0) m.through++; } };
          if (act === 'walk') { into(c); if (turn) key(c.nx ? (turn > 0 ? 'KeyW' : 'KeyS') : turn > 0 ? 'KeyA' : 'KeyD', true); run(30, see); }
          if (act === 'evade') { into(c); for (let i = 0; i < 2; i++) { key('Space', true, true); run(2, see); key('Space', false, true); run(18, see); } }
          if (act === 'charge') { key('KeyK', true); run(35, see); key('KeyK', false); run(40, see); }
          if (act === 'foe') { window.__reaction.push(E[0].id, Math.cos(face + turn), -Math.sin(face + turn), 16, 5); run(40, see); }
        }
        // 面に押し付けて跳ぶ → 乗る → 歩いて出る → 落ちる
        stop(); run(60); put(P.position, ...at(c, 0, radius)); run(5); into(c); run(10); key('KeyF', true); run(30); key('KeyF', false); run(30); stop(); run(20); if (away(c, P.position) < 0 && P.position.y === H(P.position.x, P.position.z)) m.up++;
        put(P.position, ...at(c, 0, -0.6)); run(2); const f0 = J.falls; out(c); run(50, () => { if (J.airborne) m.air++; }); stop(); run(20); m.falls += J.falls - f0;
      }
      // 崖の上のプレイヤーへ、下の敵 6 体が 600 tick
      const c = S.cliffs[0]; const spot = at(c, 0, -1); put(P.position, ...spot); E.forEach((e, i) => put(e.root.position, ...at(c, (i - 2.5) * 0.8, 1.5 + (i % 2)))); S.settleEnemies(); A.toggle();
      const last = E.map((e) => ({ x: e.root.position.x, z: e.root.position.z, n: 0 })); const h0 = A.playerHits;
      run(600, () => { P.position.x = spot[0]; P.position.z = spot[1]; E.forEach((e, i) => { const q = e.root.position; const l = last[i]; if (A.stateOf(e.id) !== 'approach' || Math.hypot(q.x - l.x, q.z - l.z) > 0.1) last[i] = { x: q.x, z: q.z, n: 0 }; else m.still = Math.max(m.still, ++l.n); }); });
      m.hits = A.playerHits - h0; m.far = Math.max(...E.map((e) => Math.hypot(e.root.position.x - spot[0], e.root.position.z - spot[1]))); A.toggle(); run(120);
      L.set('swStage', false); put(P.position, ...at(c, 0, 1)); run(2); into(c); run(40); stop(); m.off = away(c, P.position); run(20); L.set('swStage', true);
      P.position.copy(home[0]); P.facing = home[1]; E.forEach((e, i) => e.root.position.copy(home[2][i])); S.settleEnemies(); run(30); return { ...m, cliffs: S.cliffs.length };
    }, [TUNING.PLAYER.radius]);
    if (!cliff.cliffs || cliff.sunk > 1e-6 || cliff.through || cliff.near < 0.25 || cliff.up !== cliff.cliffs || cliff.falls !== cliff.cliffs || cliff.air < 10 || cliff.still > 30 || !cliff.hits || cliff.far > 3 || cliff.off > -1) errors.push(`PBI-75c1 崖 ${JSON.stringify(cliff)}`);
    console.log(`PBI-75c1 崖 ${cliff.cliffs} 枚: 下から抜けた tick ${cliff.through}・面との最小の距離 ${cliff.near.toFixed(2)}m・地面より下 ${cliff.sunk.toFixed(4)}m・跳んで乗る ${cliff.up}・歩いて落ちる ${cliff.falls}（空中 ${cliff.air}t）・敵の動かない接近 最長 ${cliff.still}t・600t で一番遠い敵 ${cliff.far.toFixed(1)}m・OFF で面の奥 ${(-cliff.off).toFixed(1)}m`);
    // PBI-75c1f: 縁の少し手前〜奥 0.6m への着地（通常・急降下 × 押す長さ）で、低い側へ落とされず、面の中に入る tick がない（全部の表は scripts/stage-cliff.mjs --only=land）
    const landT0 = Date.now(); const land = {};
    for (const [name, slam] of [['通常', 99], ['急降下', 3]]) land[name] = await p.evaluate(landings, { corner: TUNING.JUMP_CORNER.reach, r: TUNING.PLAYER.radius, holds: [1, 3, 5, 6, 7, 8, 9, 10, 12, 15, 18, 24, 30], slams: [slam], us: [0, -2.8], dirs: [[0, -1], [Math.SQRT1_2, -Math.SQRT1_2]], starts: slam < 99 ? [-0.2, 0, 0.15, 0.3, 0.45] : [0.2, 0.4, 0.6, 0.8, 1] });
    for (const [name, g] of Object.entries(land)) if (g.dropped || g.short || g.inside || g.edge < 200 || (name === '急降下' && g.slams < g.trials * 0.9)) errors.push(`PBI-75c1f 縁への着地 ${name} ${JSON.stringify(g)}`);
    console.log(`PBI-75c1f 縁への着地: ${Object.entries(land).map(([k, g]) => `${k} ${g.trials} 通り（縁の高さを通った ${g.edge}）落とされた ${g.dropped}・手前で乗れない ${g.short}・面の中 ${g.inside}t`).join('、')}（${((Date.now() - landT0) / 1000).toFixed(1)}s）`);
    // PBI-75c2a: 岩。歩き・回避・突撃・敵の押し・ジャンプと急降下で、毎 tick 誰も岩の中におらず、線が岩を通り抜けない。岩を挟んだ敵は回り込んで当てる。途中 ON は外へ出し、OFF では通れる（角度・武器を増やした表は scripts/stage-rock.mjs）
    const rockT0 = Date.now();
    const rock = await p.evaluate(async ([radius, sizes, barrel, places, carry]) => {
      const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const H = S.height; const tick = window.__battle.deps.step; const L = window.__layers; const R = window.__propRoll;
      const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
      const home = [P.position.clone(), P.facing, E.map((e) => e.root.position.clone())]; const b0 = R.barrels[0]; const bHome = [b0.x, b0.z]; const put = (q, x, z) => { q.x = x; q.z = z; q.y = H(x, z); last = null; };
      const m = { rocks: S.rocks.length, deep: -9, cut: 0, touch: 0, slams: 0, stand: 0, still: 0, hits: 0, idle: 0, on: -9, off: 9, gap: 9, drags: 0, dragCut: 0, dragFar: 0 }; let last = null;
      const all = () => [[P.position, radius], ...E.map((e) => [e.root.position, sizes[e.size].radius])]; const pen = (c, q, r) => c.radius + r - Math.hypot(q.x - c.x, q.z - c.z);
      const see = () => { const now = all().map(([q, r]) => [q.x, q.z, r]); now.forEach(([x, z, r], i) => { for (const c of S.rocks) { const d = pen(c, { x, z }, r); m.deep = Math.max(m.deep, d); if (d > -0.01) m.touch++; const a = last?.[i]; if (!a) continue; const [dx, dz] = [x - a[0], z - a[1]]; const l = dx * dx + dz * dz; if (!l) continue; const t = Math.min(1, Math.max(0, ((c.x - a[0]) * dx + (c.z - a[1]) * dz) / l)); if (pen(c, { x: a[0] + dx * t, z: a[1] + dz * t }, r) > 0.05) m.cut++; } }); last = now; };
      const run = (n, each) => { for (let i = 0; i < n; i++) { tick(); see(); each?.(i); } };
      const stop = () => { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyF', 'KeyK', 'KeyJ']) key(k, false); };
      const park = (skip) => E.forEach((e, i) => { if (i >= skip) put(e.root.position, -14 + i, -13); });
      if (A.enabled) A.toggle(); stop();
      for (const [q, r] of places) for (const c of S.rocks) m.gap = Math.min(m.gap, -pen(c, q, r));
      for (const c of S.rocks) for (const [k, code] of [['KeyA', 0], ['KeyW', Math.PI / 2], ['KeyD', Math.PI], ['KeyS', -Math.PI / 2]]) for (const off of [0, 0.5]) for (const act of ['walk', 'evade', 'charge', 'foe', 'jump', 'slam']) {
        const g = c.radius + radius + 0.5; const [ux, uz] = [Math.cos(code), Math.sin(code)]; const at = [c.x + ux * g - uz * off, c.z + uz * g + ux * off];
        stop(); park(1); put(E[0].root.position, ...(act === 'foe' ? [at[0] + ux * 0.4, at[1] + uz * 0.4] : [-14, -13])); put(P.position, ...(act === 'foe' ? [0, 0] : at)); S.settleEnemies(); run(2); P.facing = Math.atan2(uz, -ux);
        if (act === 'walk') { key(k, true); run(25); }
        if (act === 'evade') { key(k, true); key('Space', true, true); run(2); key('Space', false, true); run(18); }
        if (act === 'charge') { key('KeyK', true); run(30); key('KeyK', false); run(30); }
        if (act === 'foe') { window.__reaction.push(E[0].id, -ux, -uz, 24, 5); run(30); }
        if (act === 'jump' || act === 'slam') { key(k, true); key('KeyF', true); run(48, (i) => { if (act === 'slam' && i === 12) key('KeyJ', true); if (i === 14) key('KeyJ', false); if (J.slamming) m.slams++; }); stop(); run(12); if (J.airborne) m.stand++; }
      }
      // PBI-75c2f: 大剣の突撃が横の敵を刃の前へ寄せる 1 tick（1m を超える）の線が岩を横切る並び。岩は寄せる線の外側に、線が depth だけ入る所に置く（直す前の b7530da では通り抜ける。全部の組は scripts/stage-rock.mjs --only=carry）
      stop(); const G = window.__greatswordCharge; const swap = () => { key('KeyQ', true); key('KeyQ', false); }; let turns = 0; while (!G.active && turns < 20) { swap(); turns++; } const cut0 = m.cut;
      for (const c of S.rocks) for (let h = 0; h < 8; h++) for (const side of [1, -1]) for (const depth of [0.15, 0.4]) {
        const b = (h * Math.PI) / 4 + 0.1; const [dx, dz] = [Math.cos(b), Math.sin(b)]; const e = E.find((q) => q.size === 'large'); const reach = c.radius + sizes[e.size].radius; const [va, vl] = [1.4, -carry.keepOff * 1.5]; const v = Math.hypot(va, vl);
        const [ca, cl] = [-0.2 + va / 2 - (vl / v) * (reach - depth), 1.5 + vl / 2 + (va / v) * (reach - depth)]; const to = (al, la) => [c.x + dx * (al - ca) - dz * side * (la - cl), c.z + dz * (al - ca) + dx * side * (la - cl)];
        park(0); put(e.root.position, ...to(-0.2, 1.5)); put(P.position, ...to(0, 0)); S.settleEnemies(); run(1); P.facing = Math.atan2(-dz, dx); let got = false; let far = 0; let was = null;
        key('KeyK', true); run(28, () => { const q = e.root.position; if (G.carries(e)) got = true; if (was) far = Math.max(far, Math.hypot(q.x - was[0], q.z - was[1])); was = [q.x, q.z]; }); key('KeyK', false); run(20); if (got) m.drags++; m.dragFar = Math.max(m.dragFar, far);
      }
      m.dragCut = m.cut - cut0; swap(); let rest = 1; while (!G.active && rest < 20) { swap(); rest++; } for (let i = 0; turns && i < rest - turns; i++) swap(); stop(); run(60);
      // 岩を挟んだ敵 6 体が 600 tick（岩に触れて立つプレイヤー）
      stop(); for (const c of S.rocks.slice(0, 2)) { const spot = [c.x + c.radius + radius, c.z]; put(P.position, ...spot); E.forEach((e, i) => put(e.root.position, c.x - c.radius - 0.7 - (i % 2) * 1.3, c.z + ((i >> 1) - 1) * 1.3)); S.settleEnemies(); A.toggle();
        const from = E.map((e) => ({ x: e.root.position.x, z: e.root.position.z, n: 0, a: A.attacksOf(e.id) })); const h0 = A.playerHits;
        run(600, () => { P.position.x = spot[0]; P.position.z = spot[1]; E.forEach((e, i) => { const q = e.root.position; const l = from[i]; if (A.stateOf(e.id) !== 'approach' || Math.hypot(q.x - l.x, q.z - l.z) > 0.1) Object.assign(l, { x: q.x, z: q.z, n: 0 }); else m.still = Math.max(m.still, ++l.n); }); });
        m.idle += E.filter((e, i) => A.attacksOf(e.id) === from[i].a).length; m.hits += A.playerHits > h0 ? 1 : 0; A.toggle(); last = null; /* 敵 AI OFF は初期位置へ置き直す */ run(60); }
      // OFF で岩の中を歩いて抜け、中にいる時に ON
      const c = S.rocks[0]; L.set('swStage', false); park(0); put(P.position, c.x - c.radius - 1, c.z); key('KeyD', true); for (let i = 0; i < 60; i++) { tick(); m.off = Math.min(m.off, -pen(c, P.position, 0)); } stop();
      put(P.position, c.x, c.z); put(E[0].root.position, c.x + 0.2, c.z); b0.x = c.x; b0.z = c.z + 0.1; L.set('swStage', true); for (const [q, r] of [...all(), [b0, barrel]]) m.on = Math.max(m.on, pen(c, q, r)); run(20);
      [b0.x, b0.z] = bHome; P.position.copy(home[0]); P.facing = home[1]; E.forEach((e, i) => e.root.position.copy(home[2][i])); S.settleEnemies(); last = null; run(30); return m;
    }, [TUNING.PLAYER.radius, TUNING.ENEMY_BODY.sizes, TUNING.PROP_ROLL.bodyRadius[0], [...TUNING.PROP_ROLL.places.map(([deg, d]) => [{ x: d * Math.cos((deg * Math.PI) / 180), z: d * -Math.sin((deg * Math.PI) / 180) }, 0.3]), ...TUNING.ENEMIES.distances.map((d, i) => { const a = TUNING.ENEMIES.ringStartAngle + (i * Math.PI) / 3; return [{ x: d * Math.cos(a), z: d * -Math.sin(a) }, 0.6]; }), [{ x: 0, z: 0 }, 0.4]], { keepOff: 1 - TUNING.GREATSWORD_CHARGE.carryLateralKeep }]);
    if (!rock.rocks || rock.deep > 1e-6 || rock.cut || rock.drags < 100 || rock.touch < 1000 || !rock.slams || rock.stand || rock.still > 30 || rock.hits !== 2 || rock.idle || rock.on > 1e-6 || rock.off > -0.3 || rock.gap < 1) errors.push(`PBI-75c2a 岩 ${JSON.stringify(rock)}`);
    console.log(`PBI-75c2a 岩 ${rock.rocks} 個: 食い込み 最大 ${rock.deep.toFixed(6)}m・通り抜け ${rock.cut}（大剣の運び ${rock.drags} 回で ${rock.dragCut}・1 tick に最大 ${rock.dragFar.toFixed(2)}m）・触れた ${rock.touch}・急降下 ${rock.slams}t・敵の動かない接近 最長 ${rock.still}t・攻撃しない敵 ${rock.idle}・途中 ON の食い込み ${rock.on.toFixed(6)}m・初期位置から岩まで ${rock.gap.toFixed(1)}m（${((Date.now() - rockT0) / 1000).toFixed(1)}s）`);
    // PBI-75c2b: 弾・矢・レーザー（層 OFF の弾も）は岩の陰の敵に当たらず岩の手前で止まり、岩の横・手前の敵には岩なしと同じ点に当たる。低い岩は越える。岩に触れて撃っても裏へ出ない。OFF では岩越しでも当たる（全部の組は scripts/stage-rockshot.mjs）
    const rockShotT0 = Date.now();
    const cover = await p.evaluate(coverCheck, [TUNING.PLAYER.radius, TUNING.BOW_SHOT.forward]);
    for (const [n, o] of Object.entries(cover.m)) if (o.hidHit || o.past || !o.was || o.off !== o.hid || !o.open || o.diff || !o.over || o.overMiss) errors.push(`PBI-75c2b 岩の遮り ${n} ${JSON.stringify(o)}`);
    if (cover.drawn > 1e-6) errors.push(`PBI-75c2b ビームの見た目の長さ ${cover.drawn}`);
    console.log(`PBI-75c2b 岩の遮り: ${Object.entries(cover.m).map(([n, o]) => `${n} 陰 ${o.hidHit}/${o.hid}（岩なし ${o.was}・OFF ${o.off}）横 ${o.open} 違い ${o.diff} 低い岩 ${o.over} 外れ ${o.overMiss}`).join('、')}（${((Date.now() - rockShotT0) / 1000).toFixed(1)}s）`);
    // 見た目: 丘の上・斜面（敵 AI を止めて置く）
    for (const name of ['hill', 'slope']) { // 俯瞰の固定カメラに映る範囲で一番高い所・一番急な所
      await p.evaluate(async ([name]) => {
        const P = window.__player; const H = window.__stage.height; const E = window.__enemies; if (window.__ai.enabled) window.__ai.toggle();
        let best = [0, 0, -1];
        for (let x = -7; x <= 7; x += 0.5) for (let z = -2; z <= 5.5; z += 0.5) { if (window.__stage.cliffs.some((c) => Math.abs((x - c.x) * c.nx + (z - c.z) * c.nz) < 0.3)) continue; const h = H(x, z); const v = name === 'hill' ? h : Math.hypot(H(x + 0.2, z) - H(x - 0.2, z), H(x, z + 0.2) - H(x, z - 0.2)) / 0.4; if (v > best[2]) best = [x, z, v]; }
        P.position.set(best[0], 0, best[1]);
        E.forEach((e, i) => { const a = (i / E.length) * Math.PI * 2 + 0.5; e.root.position.set(best[0] + Math.cos(a) * (1.6 + (i % 3) * 0.8), 0, best[1] + Math.sin(a) * (1.6 + (i % 3) * 0.8)); });
        window.__stageBest = best;
        await new Promise((res) => { let n = 90; const g = () => (n-- > 0 ? window.__smokeRaf(g) : res()); g(); });
      }, [name]);
      r[name] = await p.evaluate(() => window.__stageBest);
      await p.screenshot({ path: resolve(root, `screenshots/smoke-stage-${name}.png`) });
    }
    if (!(r.mesh <= 0.05) || !(r.top >= 1.5) || !(r.player <= 0.05) || !(r.enemy <= 0.05) || !(r.pMax >= 1) || !(r.eMax >= 1) || !r.launched || !r.hits || !r.evades || !(r.props.gap <= 0.05) || !(r.props.top >= 0.3) || r.stood !== TUNING.JUMP_STEP.height || r.fell !== 1 || Math.abs(r.landed) > 1e-9) errors.push(`PBI-75a1 地形 ${JSON.stringify(r)}`);
    const mode = () => p.evaluate(() => { let s = window.__player.root; while (s.parent) s = s.parent; const t = s.getObjectByName('terrain'); const y = Math.max(window.__player.position.y, ...window.__enemies.map((e) => e.root.position.y)); return `${t ? (t.visible ? '地形' : '床') : '床・作っていない'}${y > 0.5 ? '・高い' : ''}`; });
    const modes = [await mode()];
    for (const on of [false, true]) { await p.evaluate((on) => window.__layers.set('swStage', on), on); modes.push(await mode()); }
    for (const q of ['&swStage=0', '&base=off', '&base=off&swStage=1']) { await open(q); modes.push(await mode()); }
    if (modes.join() !== '地形・高い,床,地形・高い,床・作っていない,床・作っていない,地形・高い') errors.push(`PBI-75a1 切替 ${modes}`);
    await p.close();
    console.log(`smoke: PBI-75a1 高低差 ${r.top.toFixed(2)}m 面と式の差 ${r.mesh.toFixed(3)}m プロップの足元の差 ${r.props.gap.toFixed(3)}m（地面 最大 ${r.props.top.toFixed(2)}m） ${r.ticks}t 足元の差 プレイヤー ${r.player.toFixed(4)}m（最高 ${r.pMax.toFixed(2)}m、空中 ${r.air}t）敵 ${r.enemy.toFixed(4)}m（最高 ${r.eMax.toFixed(2)}m、打ち上げ ${r.launched}）当たり ${r.hits} 回避 ${r.evades} 斜面の撮影点の傾き ${(Math.atan(r.slope[2]) * 180 / Math.PI).toFixed(0)}° 武器の深さ ${drape.buried.toFixed(2)} → ${drape.weapon.toFixed(2)}m / ${modes.join(' → ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }, true);
  // PBI-73c2: 390x700 で「層 ▼」の列を開いても、録画の欄は畳まれていて右下をふさがない（右下の 1/4 を 25x25 に割った 625 点のうちキャンバスが 350 以上。PBI-74a で 5x5 から細かくした: 点が粗いとボタン 1 個分の行のずれで数が大きく変わる）。見出しで開閉できる
  T(async () => {
    const c = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
    const p = await lightDraw(await c.newPage());
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(recordIo): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(recordIo): ${e.message}`));
    await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1`);
    await openPanel(p);
    const look = () => p.evaluate(() => {
      let canvas = 0;
      for (let i = 0; i < 25; i++) for (let k = 0; k < 25; k++) if (document.elementFromPoint(innerWidth * (0.51 + 0.02 * i), innerHeight * (0.51 + 0.02 * k))?.tagName === 'CANVAS') canvas++;
      const seen = (q) => document.querySelector(q).offsetParent !== null;
      return { canvas, open: document.querySelector('[data-option="recordIo"]').getAttribute('aria-expanded'), parts: ['[data-record="text"]', '[data-option="recordExport"]', '[data-option="recordImport"]'].filter(seen).length };
    });
    const folded = await look();
    await p.tap('button[data-option="recordIo"]'); const open = await look();
    await p.tap('button[data-option="recordIo"]'); const again = await look();
    if (folded.canvas < 350 || folded.open !== 'false' || folded.parts || open.open !== 'true' || open.parts !== 3 || JSON.stringify(again) !== JSON.stringify(folded)) errors.push(`PBI-73c2 録画の欄の開閉・右下の空きが違う ${JSON.stringify({ folded, open, again })}`);
    console.log(`smoke: PBI-73c2 390x700 列を開いた右下 625 点のキャンバス 畳む ${folded.canvas} / 録画の欄を開く ${open.canvas}`);
    await c.close();
    // PBI-73c3a: 960x540 で欄を開くと欄まで自動で送り、欄の下端が画面に入る
    const w = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    w.on('pageerror', (e) => errors.push(`pageerror(recordIo960): ${e.message}`));
    await w.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1`);
    await openPanel(w);
    const io = await w.evaluate(() => { document.querySelector('[data-option="recordIo"]').click(); const r = document.querySelector('[data-record="io"]').getBoundingClientRect(); return { top: Math.round(r.top), bottom: r.bottom, h: innerHeight }; });
    if (io.bottom > io.h || io.top < 0) errors.push(`PBI-73c3a 960x540 で開いた録画の欄が画面に入らない ${JSON.stringify(io)}`);
    console.log(`smoke: PBI-73c3a 960x540 録画の欄 上端 ${io.top} 下端 ${io.bottom.toFixed(1)} / ${io.h}`);
    await w.close();
  });
  // PBI-73d2b1a: swCamera OFF のまま当てて（近接 = 剣・ハンマー、発射反動と着弾 = 魔法・弓）、カメラの揺れが 0。同じ操作の swCamera ON では揺れる（空振りの検査にしない）。
  // カメラの位置のずれも 0（沈みと横寄りは次の PBI-76 の節）
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(shakeOff): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(shakeOff): ${e.message}`));
    const out = [];
    for (const [w, dist, hold] of [['sword', 1.2, 3], ['hammer', 1.6, 3], ['magic', 4, 40], ['bow', 4, 60], ['lightning', 4, 60]]) {
      const r = [];
      for (const cam of [1, 0]) {
        await p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&weapon=${w}&swCamera=${cam}`);
        r.push(await p.evaluate(async ([w, dist, hold]) => {
          const K = window.__shake; const G = window.__gfl; const q = window.__player.position; const m = { amount: 0, dev: 0, source: 0 };
          const fx = { magic: window.__magicFx, bow: window.__bowFx }[w];
          window.__player.facing = 0;
          window.__enemies.forEach((e, i) => e.root.position.set(q.x + (i ? 30 + i * 3 : dist), 0, q.z));
          const key = (on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'Space', bubbles: true }));
          const h0 = G.hits; const k0 = fx?.kicks ?? 0;
          for (let n = 0; n < hold + 120; n++) {
            if (n === 0) key(true);
            if (n === hold) key(false);
            await new Promise((res) => window.__smokeRaf(res));
            m.amount = Math.max(m.amount, K.amount); m.dev = Math.max(m.dev, K.deviation()); m.source = Math.max(m.source, K.trauma, K.kickTrauma);
          }
          return { ...m, hits: G.hits - h0, kicks: fx ? fx.kicks - k0 : -1 };
        }, [w, dist, hold]));
      }
      const [on, off] = r;
      if (!(on.hits > 0 && off.hits > 0 && on.kicks && off.kicks && on.amount > 0) || off.amount !== 0 || off.source !== 0 || off.dev > 1e-6) errors.push(`PBI-73d2b1a ${w} swCamera OFF で当ててカメラが揺れる/当たっていない ${JSON.stringify({ on, off })}`);
      out.push(`${w} 当たり ${off.hits}${off.kicks < 0 ? '' : ` 反動 ${off.kicks}`} 揺れ ON ${on.amount.toFixed(3)} → OFF ${off.amount}`);
    }
    await p.close();
    console.log(`smoke: PBI-73d2b1a swCamera OFF の揺れ ${out.join(' / ')}`);
  });
  // PBI-76: swCamera OFF で、衝撃波の沈み（ハンマーの短押し・溜め）・叩きつけの沈み・横寄り（slamSideCam）が出ない。輪・当たり・着地は ON と同じ。
  // 沈み（寄り）の途中で OFF にしても、その場から最後まで基準どおり。同じ操作の ON では動く（空振りの検査にしない）
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(sinkOff): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(sinkOff): ${e.message}`));
    const out = [];
    for (const [name, q, src, hold, slam] of [['衝撃波 短押し', 'weapon=hammer', 'wave', 3], ['衝撃波 溜め', 'weapon=hammer', 'wave', 70], ['叩きつけ 剣', 'weapon=sword', 'sink', 3, 1], ['叩きつけ ハンマー', 'weapon=hammer', 'sink', 3, 1], ['横寄り', 'weapon=hammer&slamSideCam=1', 'side', 3]]) {
      const r = {};
      for (const mode of ['on', 'off', 'mid']) {
        await p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&${q}&swCamera=${mode === 'off' ? 0 : 1}`);
        r[mode] = await p.evaluate(async ([src, hold, slam, mode]) => {
          const K = window.__shake; const G = window.__gfl; const P = window.__player.position; const W = window.__shockwave; const J = window.__jump;
          const moved = { wave: () => Math.abs(W.camApplied), sink: () => Math.abs(window.__slamSink.offset), side: () => window.__slamFx.sideCamAmount }[src];
          window.__player.facing = 0;
          window.__enemies.forEach((e, i) => e.root.position.set(P.x + (i ? 30 + i * 3 : 1.6), 0, P.z));
          const key = (on, code) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true }));
          const m = { moved: 0, dev: 0, ring: 0, hits: 0, lands: 0, cut: 0 }; const h0 = G.hits; const l0 = J.lands;
          for (let n = 0; n < hold + 130; n++) {
            if (n === 0) { if (slam) key(1, 'KeyF'); key(1, 'Space'); }
            if (n === hold) key(0, 'Space');
            if (n === 60 && slam) key(0, 'KeyF');
            await new Promise((res) => window.__smokeRaf(res));
            m.moved = Math.max(m.moved, moved()); m.ring = Math.max(m.ring, W.ringRadius);
            if (mode === 'mid' && !m.cut && moved() > 0.03) { m.cut = moved(); window.__layers.set('swCamera', false); }
            if (mode === 'off' || m.cut) m.dev = Math.max(m.dev, K.deviation());
          }
          return { ...m, hits: G.hits - h0, lands: J.lands - l0 };
        }, [src, hold, slam, mode]);
      }
      const { on, off, mid } = r; const same = (a, b) => a.hits === b.hits && a.lands === b.lands && a.ring === b.ring;
      if (!(on.moved > 0.03 && on.hits > 0 && mid.cut > 0) || (slam ? !on.lands : !on.ring) || !same(on, off) || !same(on, mid) || off.moved || off.dev > 1e-6 || mid.dev > 1e-6) errors.push(`PBI-76 ${name} swCamera OFF でカメラが動く/攻撃が ON と違う ${JSON.stringify(r)}`);
      out.push(`${name} ON ${on.moved.toFixed(3)}m → OFF ずれ ${off.dev.toFixed(6)} 途中（${mid.cut.toFixed(3)}m）で OFF ${mid.dev.toFixed(6)} 当たり ${off.hits} 輪 ${off.ring.toFixed(2)}`);
    }
    await p.close();
    console.log(`smoke: PBI-76 swCamera OFF の沈み ${out.join(' / ')}`);
  });
  // PBI-78: 接近のまま位置が 60 tick 以上変わらない敵が 0。直す前はプレイヤー静止 3600 tick で 6 体、戦闘 seed 5 の 1200 tick で 3 体止まった（長い検査は scripts/enemy-stall.mjs）
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-78): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-78): ${e.message}`));
    const out = [];
    for (const [name, seed, ticks] of [['プレイヤー静止', 0, 3600], ['戦闘 seed 5', 5, 1200]]) {
      await p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyBattle=${seed ? 1 : 0}`);
      const r = await p.evaluate(([seed, ticks]) => {
        const B = window.__battle; const A = window.__ai;
        if (seed) B.configure({ seed });
        const s = window.__enemies.map((e) => ({ e, x: NaN, z: NaN, run: 0, max: 0, walked: 0 }));
        for (let n = 0; n < ticks; n++) {
          B.deps.step();
          for (const o of s) {
            const q = o.e.root.position; const near = A.stateOf(o.e.id) === 'approach';
            if (near) o.walked++;
            o.run = near && Math.hypot(q.x - o.x, q.z - o.z) < 1e-9 ? o.run + 1 : 0;
            o.max = Math.max(o.max, o.run); o.x = q.x; o.z = q.z;
          }
        }
        return { stalled: s.filter((o) => o.max >= 60).length, max: Math.max(...s.map((o) => o.max)), walked: s.filter((o) => o.walked).length, hits: seed ? B.hits.length : A.playerHits };
      }, [seed, ticks]);
      if (r.stalled || r.walked !== 6 || !r.hits) errors.push(`PBI-78 ${name} で敵が止まる/接近・当たりがない ${JSON.stringify(r)}`);
      out.push(`${name} ${ticks} tick 停止 ${r.stalled} 体（最長 ${r.max} tick）当たり ${r.hits}`);
    }
    await p.close();
    console.log(`smoke: PBI-78 敵の停止 ${out.join(' / ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-79b: 予兆・溜めの体の色は「元の色」か「色相 25〜60°・明度 0.5 以上」だけ。混ざる途中の色は各予兆の最初の 4 tick 以内（ヒットストップで止まった tick も数える。体格 3 種 × 全材質。表 = 進行 0.1 刻み × 点滅の山と谷、続けて実際の予兆の全 tick）
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 960, height: 540 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-79b): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-79b): ${e.message}`));
    await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=0`);
    const r = await p.evaluate(() => {
      const E = window.__enemies.slice(0, 3); const A = window.__ai; const P = window.__player; const K = window.__T.ENEMY_AI;
      window.__hurt.hit = () => false; window.__smokeRaf(() => {});
      window.__enemies.forEach((e, i) => e.root.position.set(P.position.x + (i < 3 ? [-3, 0, 3][i] : 60 + i * 4), 0, P.position.z + (i < 3 ? [0, -3, 0][i] : 60)));
      const hsl = (x) => { const [a, b, c] = [x >> 16, (x >> 8) & 255, x & 255].map((v) => v / 255); const hi = Math.max(a, b, c); const lo = Math.min(a, b, c); const d = hi - lo; const h = !d ? 0 : hi === a ? ((b - c) / d + 6) % 6 : hi === b ? (c - a) / d + 2 : (a - b) / d + 4; return [h * 60, (hi + lo) / 2]; };
      const mats = E.map((e) => e.body.rig.materials); const base = mats.map((l) => l.map((x) => x.color.getHex()));
      const same = (i) => mats[i].every((x, k) => x.color.getHex() === base[i][k]);
      const good = (i) => mats[i].every((x) => { const [h, l] = hsl(x.color.getHex()); return h >= 25 && h <= 60 && l >= 0.5; });
      const seen = { h: [360, 0], l: 1 };
      const note = (i) => mats[i].forEach((x) => { const [h, l] = hsl(x.color.getHex()); seen.h = [Math.min(seen.h[0], h), Math.max(seen.h[1], h)]; seen.l = Math.min(seen.l, l); });
      const out = E.map((e, i) => ({ size: window.__enemyBody(i).size, mats: mats[i].length, table: 0, bad: [], teles: 0, mix: 0, late: 0, wind: 0, back: 0 }));
      // 表: 点滅の山・谷の時刻 t に止め、予兆の長さを t / 進行 に替えて、同じ点滅のまま進行だけを変える
      const at = { 谷: 1 / K.telegraphPulseHz, 山: 1.5 / K.telegraphPulseHz }; const colors = {};
      E.forEach((e, i) => {
        const s = A.states.get(e.id); A.enter(s, 'telegraph'); const { tuned } = s.swing;
        for (const side of ['山', '谷']) for (let n = 0; n <= 10; n++) {
          s.swing.tuned = { ...tuned, telegraphTime: n ? (at[side] * 10) / n : Infinity }; s.t = at[side]; A.paintTelegraph(s); out[i].table++; colors[`${side}${n}`] = mats[i][0].color.getHexString();
          if (good(i)) note(i); else out[i].bad.push(`${side}${n / 10}`);
        }
        s.swing.tuned = tuned; A.enter(s, 'idle');
      });
      const from = [0, 0, 0]; const was = ['', '', ''];
      for (let n = 0; n < 480; n++) {
        window.__smokeRaf(() => {});
        E.forEach((e, i) => {
          const s = A.states.get(e.id); const o = out[i]; const tele = s.state === 'telegraph';
          if (tele && was[i] !== 'telegraph') { o.teles++; from[i] = 0; }
          was[i] = s.state;
          if (tele) { from[i]++; if (good(i)) note(i); else if (!same(i)) o.mix = Math.max(o.mix, from[i]); else if (from[i] > 4) o.late++; }
          else if (s.state === 'attack' && s.log.active === 0) { o.wind++; if (good(i)) note(i); else o.late++; }
          else if (!same(i)) o.back++;
        });
      }
      return { out, seen, colors };
    });
    await p.close();
    if (new Set(r.out.map((o) => o.size)).size !== 3 || r.out.some((o) => o.bad.length || o.table !== 22 || o.teles < 2 || o.mix > 4 || o.late || o.back || !o.wind)) errors.push(`PBI-79b 予兆の色 ${JSON.stringify(r)}`);
    console.log(`smoke: PBI-79b 予兆の色 ${r.out.map((o) => `${o.size} 材質 ${o.mats} 表 ${o.table - o.bad.length}/${o.table} 予兆 ${o.teles} 回 混ざる色 ${o.mix ? `${o.mix} tick 目まで` : 'なし'} 溜め ${o.wind}t`).join(' / ')} 色相 ${r.seen.h.map((x) => x.toFixed(1)).join('〜')}° 明度 ${r.seen.l.toFixed(2)} 以上 進行 0.2/0.9 = 山 ${r.colors['山2']}/${r.colors['山9']} 谷 ${r.colors['谷2']}/${r.colors['谷9']} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  });
  // PBI-75d1a・75d2a・75d2b1: ステージの種類（草原 → 砂漠 → 雪原 → 岩山 → 川べり → 湿地 → 森林 → 草原）。高低差と崖の数は岩山が一番。ボタンと URL の往復、行が増えない、OFF では作らない、動きの途中の切替で全員が新しい地面の上・岩の外、往復で溜まらない、砂漠の崖への着地（全部の組は scripts/stage-switch.mjs と各 stage-*.mjs の --stage=desert）
  T(async () => {
    const t0 = Date.now();
    const p = await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-75d1a): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-75d1a): ${e.message}`));
    const open = (q) => p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1${q}`);
    const look = () => p.evaluate(() => { let s = window.__player.root; while (s.parent) s = s.parent; const b = document.querySelector('[data-option="stage"]'); const r = b.getBoundingClientRect(); const m = document.querySelector('[data-switch="swStage"]').getBoundingClientRect(); const q = new URLSearchParams(window.__urlState.query()); return `${window.__stage.kind()} ${b.textContent} ${b.style.display === 'none' ? '隠す' : r.top === m.top && r.left > m.left && r.right <= innerWidth && document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2) === b ? '同じ行' : '違う行'} stage=${q.get('stage')} ${s.getObjectByName('terrain')?.visible ? '地形' : '床'}`; });
    const press = () => p.evaluate(() => document.querySelector('[data-option="stage"]').click());
    const seen = []; const see = async () => { await openPanel(p); seen.push(await look()); };
    const share = async () => { const q = await p.evaluate(() => window.__urlState.query()); await open(`&${q}`); await see(); };
    await open(''); await see(); await press(); await see(); await share(); await press(); await see(); await share(); await press(); await see(); await share(); await press(); await see(); await share(); await press(); await see(); await share(); await press(); await see(); await share(); await press(); await see();
    await open('&stage=nowhere'); await see(); await open('&stage=desert&swStage=0'); await see(); await p.evaluate(() => window.__layers.set('swStage', true)); await see();
    const want = ['grass 草原 同じ行 stage=null 地形', 'desert 砂漠 同じ行 stage=desert 地形', 'desert 砂漠 同じ行 stage=desert 地形', 'snow 雪原 同じ行 stage=snow 地形', 'snow 雪原 同じ行 stage=snow 地形', 'rocky 岩山 同じ行 stage=rocky 地形', 'rocky 岩山 同じ行 stage=rocky 地形', 'river 川べり 同じ行 stage=river 地形', 'river 川べり 同じ行 stage=river 地形', 'marsh 湿地 同じ行 stage=marsh 地形', 'marsh 湿地 同じ行 stage=marsh 地形', 'forest 森林 同じ行 stage=forest 地形', 'forest 森林 同じ行 stage=forest 地形', 'grass 草原 同じ行 stage=null 地形', 'grass 草原 同じ行 stage=null 地形', 'desert 砂漠 隠す stage=desert 床', 'desert 砂漠 同じ行 stage=desert 地形'];
    if (seen.join('|') !== want.join('|')) errors.push(`PBI-75d1a 切替 ${seen.join(' | ')}`);
    await open('&weapon=greatsword&enemyBattle=0');
    const args = (acts, waits, angles) => ({ acts, waits, angles, pairs: [['grass', 'desert'], ['desert', 'grass'], ['desert', 'snow'], ['snow', 'rocky'], ['rocky', 'river'], ['river', 'marsh'], ['marsh', 'forest'], ['forest', 'grass']], radius: TUNING.PLAYER.radius, sizes: TUNING.ENEMY_BODY.sizes, barrel: TUNING.PROP_ROLL.bodyRadius });
    const r = { ...await p.evaluate(switching, args(['jump', 'charge', 'barrel'], [8], 1)), ...await p.evaluate(switching, args(['battle'], [5], 1)) };
    const trips = await p.evaluate(roundTrips, { n: 5, kinds: Object.keys(TUNING.STAGE_KINDS) });
    for (const [act, m] of Object.entries(r)) if (badSwitch(m, act) || (act === 'charge' && !m.held)) errors.push(`PBI-75d1a 途中の切替 ${act} ${JSON.stringify(m)}`);
    if (trips.first !== trips.last || trips.terrains !== Object.keys(TUNING.STAGE_KINDS).length) errors.push(`PBI-75d1a 往復 ${JSON.stringify(trips)}`);
    await open('&weapon=magic&stage=desert&enemyBattle=0'); const shoot = (await p.evaluate(switching, args(['shoot'], [3], 2))).shoot; if (badSwitch(shoot, 'shoot')) errors.push(`PBI-75d1a 途中の切替 弾 ${JSON.stringify(shoot)}`);
    const table = await p.evaluate((kinds) => { const S = window.__stage; const was = S.kind(); const t = kinds.map((k) => { S.set(k); let top = 0; for (let x = -14; x <= 14; x += 0.25) for (let z = -14; z <= 14; z += 0.25) top = Math.max(top, S.height(x, z)); return { k, top, cliffs: S.cliffs.length, rocks: S.rocks.length }; }); S.set(was); return t; }, Object.keys(TUNING.STAGE_KINDS)); // 高低差 = 一番低い広場 (0m) から、±14m の一番高い所まで
    const rocky = table.find((t) => t.k === 'rocky'); for (const t of table) if (t !== rocky && !(rocky.top >= t.top + 0.5 && rocky.cliffs > t.cliffs && rocky.rocks !== t.rocks)) errors.push(`PBI-75d2b1・75d2b2 岩山の高低差・崖の数・岩の数 ${JSON.stringify(table)}`);
    const outlined = await p.evaluate(() => ['hud', 'hp'].map((k) => (getComputedStyle(document.querySelector(`[data-ui="${k}"]`)).textShadow.match(/rgb\(0, 0, 0\)/g) ?? []).length)); if (!outlined.every((n) => n >= 8)) errors.push(`PBI-75d2b2 hits と HP の縁取り ${outlined}`);
    const grounds = [];
    for (const stage of ['desert', 'snow', 'rocky', 'river', 'marsh', 'forest']) {
      if (stage !== 'desert') await open(`&weapon=magic&stage=${stage}&enemyBattle=0`);
      const land = await p.evaluate(landings, { corner: TUNING.JUMP_CORNER.reach, r: TUNING.PLAYER.radius, holds: /rocky|river|marsh|forest/.test(stage) ? [12] : [6, 12, 30], slams: [3], us: [0, -2.8], dirs: [[0, -1]], starts: [0, 0.3] }); // 岩山は崖が 7 枚あるので押す長さを 1 つに絞る
      if (land.dropped || land.short || land.inside || !land.edge) errors.push(`PBI-75d1a ${stage} の崖への着地 ${JSON.stringify(land)}`);
      const steep = await p.evaluate(() => { const { height: H, cliffs } = window.__stage; let s = 0; for (let x = -14; x <= 14; x += 0.25) for (let z = -14; z <= 14; z += 0.25) { if (cliffs.some((c) => Math.abs((x - c.x) * c.nx + (z - c.z) * c.nz) < 0.1)) continue; s = Math.max(s, Math.hypot(H(x + 0.05, z) - H(x - 0.05, z), H(x, z + 0.05) - H(x, z - 0.05)) * 10); } return (Math.atan(s) * 180) / Math.PI; });
      if (steep > 25) errors.push(`PBI-75d1a ${stage} の傾き ${steep}`);
      grounds.push(`${stage} 傾き ${steep.toFixed(1)}° 着地 ${land.trials} 通り`);
    }
    for (const [name, width, height] of [['sp', 390, 844], ['pc', 960, 540]]) { await p.setViewportSize({ width, height }); for (const stage of ['desert', 'snow', 'rocky', 'river', 'marsh', 'forest']) { await open(`&stage=${stage}`); await p.evaluate(() => new Promise((res) => { let n = 90; const g = () => (n-- > 0 ? window.__smokeRaf(g) : res()); g(); })); await p.screenshot({ path: resolve(root, `screenshots/smoke-stage-${stage}-${name}.png`) }); } }
    await p.close();
    console.log(`smoke: PBI-75d1a ステージの種類 ボタン・URL ${seen.length}/${want.length}、途中の切替 ${Object.entries({ ...r, shoot }).map(([k, m]) => `${k} ${m.busy}/${m.cases}`).join(' ')}（運びの途中 ${r.charge.held}・岩への食い込み ${Math.max(...Object.values(r).map((m) => m.rock)).toFixed(6)}m・通り抜け ${Object.values(r).reduce((n, m) => n + m.cut, 0)}）、往復 5 回 物/形状/素材/地形 ${trips.first} → ${trips.last}、${grounds.join('・')}、高低差/崖/岩 ${table.map((t) => `${t.k} ${t.top.toFixed(2)}m/${t.cliffs}/${t.rocks}`).join(' ')} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  }, true);
  // PBI-75d1f: 敵のいない槍の突撃（キー）で、上り坂を画面の奥へ走っても自機が俯瞰の画面から出ない。注視点は 1 tick 0.3m・前の tick との差 0.03m 以下で、着いた後は体だけで決まる元の所に戻る（散らした全部の表は scripts/stage-view.mjs --rush --random=400）
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => errors.push(`pageerror(rushCamera): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(rushCamera): ${m.text()}`); });
    const out = [];
    for (const [stage, x, z, deg] of [['desert', -9.4, -5.8, 113], ['grass', -10.92, -8.93, 172.8], ['snow', -9.4, -5.8, 113], ['rocky', 13.88, -1.85, 91.6], ['river', -9.4, -5.8, 113], ['marsh', -9.4, -5.8, 113], ['forest', -9.4, -5.8, 113]]) {
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=1&swCamera=1&stage=${stage}&weapon=spear&cameraView=overhead&enemyBattle=0`); await p.waitForFunction(() => window.__stage && window.__smokeRaf);
      out.push(await p.evaluate(async ([stage, x, z, deg, R, top]) => {
        const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const V = window.__cameraView; const C = window.__camera; const S = window.__spearCharge; const c = document.querySelector('canvas'); const v = P.position.clone();
        if (window.__ai.enabled) window.__ai.toggle(); E.forEach((e, i) => { e.root.position.x = 30 + i * 3; e.root.position.y = H(e.root.position.x, e.root.position.z); });
        const tick = () => new Promise((res) => window.__smokeRaf(res)); const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyK', bubbles: true }));
        const margin = () => { C.updateMatrixWorld(); let d = 1e9; for (let i = 0; i < 8; i++) for (const y of [0, top]) { v.set(P.position.x + Math.cos(i * Math.PI / 4) * R, P.position.y + y, P.position.z + Math.sin(i * Math.PI / 4) * R).project(C); d = Math.min(d, (1 - Math.abs(v.x)) / 2 * c.clientWidth, (1 - Math.abs(v.y)) / 2 * c.clientHeight); } return d; };
        P.position.set(x, H(x, z), z); P.facing = deg * Math.PI / 180; for (let i = 0; i < 400; i++) await tick();
        const m = { stage, min: 1e9, run: 0, move: 0, diff: 0 }; const n = S.charges; let run = 0; let q0 = V.focusPoint; let u0 = [0, 0]; key('keydown');
        for (let i = 0; i < 160; i++) {
          if (i === 60) key('keyup'); await tick(); const d = margin(); const q = V.focusPoint; const u = [q[0] - q0[0], q[2] - q0[2]]; run = d < 24 ? run + 1 : 0;
          m.min = Math.min(m.min, d); m.run = Math.max(m.run, run); m.move = Math.max(m.move, Math.hypot(...u)); m.diff = Math.max(m.diff, Math.hypot(u[0] - u0[0], u[1] - u0[1])); q0 = q; u0 = u;
        }
        m.charges = S.charges - n; m.end = margin(); return m;
      }, [stage, x, z, deg, TUNING.PLAYER.radius, 2 * TUNING.PLAYER.radius + TUNING.PLAYER.length]));
    }
    await p.close();
    for (const m of out) if (!(m.min >= 0) || !(m.run <= 30) || !(m.move > 0.2 && m.move <= 0.3) || !(m.diff <= 0.0301) || m.charges !== 1 || !(m.end >= 24)) errors.push(`PBI-75d1f 突撃中の俯瞰の余白・注視点 ${JSON.stringify(m)}`);
    console.log(`smoke: PBI-75d1f 突撃の俯瞰 ${out.map((m) => `${m.stage} 余白 最小 ${m.min.toFixed(1)}px（24px 未満 ${m.run}tick・止まった後 ${m.end.toFixed(0)}px）注視点 ${m.move.toFixed(4)}m/tick 差 ${m.diff.toFixed(4)}m`).join('、')}`);
  });
  // PBI-75c3: 岩・崖で止まる突撃（草原・砂漠・雪原・岩山）。大剣は運んだ敵に切り上げが当たる。槍・大剣とも止まった次の tick に着地点の輪がない。槍の俯瞰の注視点が先へ行って戻る量は 0.63m 以下。ジャンプの層は OFF のまま（段の間の岩へは崖の上から突撃するので、縁を出た後に落ちないと次の突撃が出ない。PBI-75c5）（散らした全部の表は scripts/stage-rock.mjs --only=carry と scripts/stage-view.mjs --rush --wall=400）
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => errors.push(`pageerror(rushWall): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(rushWall): ${m.text()}`); });
    const out = [];
    for (const [stage, weapon, view] of [['grass', 'greatsword'], ['desert', 'greatsword'], ['grass', 'spear', [[-4, -2.7, 90], [2.2, 1, 0]]], ['desert', 'spear', [[-4.4, -4.6, 90], [-2.5, 0, 180]]], ['snow', 'greatsword'], ['snow', 'spear', [[-5.2, 0, 90], [7, 0, 90]]], ['rocky', 'greatsword']]) {
      await p.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=1&swCamera=1&stage=${stage}&weapon=${weapon}&cameraView=overhead&enemyBattle=0`); await p.waitForFunction(() => window.__stage && window.__smokeRaf);
      out.push(await p.evaluate(async ([stage, weapon, view]) => {
        const P = window.__player; const E = window.__enemies; const S = window.__stage; const H = S.height; const V = window.__cameraView; const G = weapon === 'spear' ? window.__spearCharge : window.__greatswordCharge; const step = window.__battle.deps.step;
        if (window.__ai.enabled) window.__ai.toggle(); const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyK', bubbles: true })); const put = (q, x, z) => { q.x = x; q.z = z; q.y = H(x, z); }; const park = () => E.forEach((e, i) => put(e.root.position, 30 + i * 3, 0));
        const m = { stage, weapon, stops: 0, caught: 0, hit: 0, ring: 0, back: 0 }; let off = 0; const look = () => { if (G.charging) off = 0; else if (off++ > 0 && G.marker.visible) m.ring++; };
        const spots = [...S.rocks.flatMap((k) => [0.4, 2.5, 4.6].map((a) => [k.x + Math.cos(a) * (k.radius + 2.5), k.z + Math.sin(a) * (k.radius + 2.5), -Math.cos(a), -Math.sin(a)])), ...S.cliffs.flatMap((c) => [-0.5, 0.5].map((u) => [c.x - u * c.nz + 2.5 * c.nx, c.z + u * c.nx + 2.5 * c.nz, -c.nx, -c.nz]))];
        for (const [i, [x, z, dx, dz]] of spots.entries()) {
          const e = E[i % E.length]; park(); put(P.position, x, z); if (weapon !== 'spear') put(e.root.position, x + dx * 1.2, z + dz * 1.2); S.settleEnemies(); window.__jump.snap(); step(); P.facing = Math.atan2(-dz, dx); const n = G.launches; let got = false; off = -99;
          key('keydown'); for (let k = 0; k < 70; k++) { step(); look(); got ||= G.carries(e); } key('keyup'); for (let k = 0; k < 20; k++) step();
          if (G.traveled < G.planned - 1e-6) m.stops++; if (got) { m.caught++; if (G.launches === n + 1 && G.carriedDist.has(e.id)) m.hit++; }
        }
        m.spots = spots.length; park(); const tick = () => new Promise((res) => window.__smokeRaf(res));
        for (const [x, z, deg] of view ?? []) {
          put(P.position, x, z); window.__jump.snap(); P.facing = deg * Math.PI / 180; for (let i = 0; i < 400; i++) await tick(); const track = []; key('keydown'); for (let i = 0; i < 160; i++) { if (i === 60) key('keyup'); await tick(); track.push(V.focusPoint); }
          const end = track.at(-1); const away = (q, o) => Math.hypot(q[0] - o[0], q[2] - o[2]); const a = G.angle; const top = track.reduce((q, o) => (away(o, track[0]) > away(q, track[0]) ? o : q)); m.back = Math.max(m.back, away(top, end), ...track.map((q) => (q[0] - end[0]) * Math.cos(a) - (q[2] - end[2]) * Math.sin(a))); if (!(G.traveled < G.planned - 1e-6)) m.back = 99;
        }
        return m;
      }, [stage, weapon, view]));
    }
    await p.close();
    for (const m of out) if (m.stops !== m.spots || m.hit !== m.caught || (m.weapon === 'greatsword' && m.caught !== m.spots) || m.ring || !(m.back <= 0.63)) errors.push(`PBI-75c3 岩・崖で止まる突撃 ${JSON.stringify(m)}`);
    console.log(`smoke: PBI-75c3 岩・崖で止まる突撃 ${out.map((m) => `${m.stage} ${m.weapon} 止まった ${m.stops}/${m.spots}・運んだ ${m.caught}（切り上げ ${m.hit}）・輪 ${m.ring}t・注視点の戻り ${m.back.toFixed(2)}m`).join('、')}`);
  });
  // PBI-75c5: ジャンプの層が OFF でも、崖の縁から出た体は地面まで落ちる。突撃（再現点 2 つと全部の崖）・歩き・回避・被弾の押し出しで、縁を出てから 60 tick 以内に着地し、次の突撃が出る。跳ぶ・急降下は受けない（散らした全部の表は scripts/cliff-fall.mjs）
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => errors.push(`pageerror(cliffFall): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(cliffFall): ${m.text()}`); });
    const out = [];
    for (const [stage, weapon, q, spots] of [['rocky', 'spear', '&swJump=0', [[4.63, -13.09, 324]]], ['grass', 'spear', '&base=off&swCamera=1&swDefense=1', [[7, 1, 180]]], ['desert', 'greatsword', '&swJump=0', []], ['snow', 'greatsword', '&swJump=0', []]]) {
      await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=1&stage=${stage}&weapon=${weapon}&enemyBattle=0${q}`); await p.waitForFunction(() => window.__stage && window.__jump);
      out.push(await p.evaluate(([stage, weapon, spots]) => {
        const P = window.__player; const p = P.position; const S = window.__stage; const J = window.__jump; const H = S.height; const G = weapon === 'spear' ? window.__spearCharge : window.__greatswordCharge; const step = window.__battle.deps.step;
        if (window.__ai.enabled) window.__ai.toggle(); window.__enemies.forEach((e, i) => { e.root.position.x = 30 + i * 3; e.root.position.z = 0; }); S.settleEnemies();
        const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey, bubbles: true }));
        const m = { stage, weapon, on: J.on, n: 0, falls: 0, air: 0, stuck: 0, miss: 0, slams: J.slams, jumps: J.jumps };
        const charge = () => { const n = G.charges; key('KeyK', true); for (let i = 0; i < 40; i++) step(); key('KeyK', false); return G.charges === n + 1; };
        const cases = spots.map((c) => ['突撃', ...c]); for (const c of S.cliffs) for (const act of ['突撃', '歩き', '回避', '被弾']) cases.push([act, c.x - (act === '被弾' ? 0.2 : 0.6) * c.nx, c.z - (act === '被弾' ? 0.2 : 0.6) * c.nz, Math.atan2(-c.nz, c.nx) * 180 / Math.PI]);
        for (const [act, x, z, deg] of cases) {
          const a = deg * Math.PI / 180; J.reset(); p.x = x; p.z = z; p.y = H(x, z); J.lastX = x; J.lastZ = z; J.lastY = p.y; J.snap(); for (let i = 0; i < 40; i++) step(); P.facing = a; const falls = J.falls; m.n++;
          let air = 0; const real = J.settle; J.settle = function () { real.call(this); air = this.airborne ? air + 1 : 0; m.air = Math.max(m.air, air); if (air === 5) { key('KeyF', true); key('Space', true); } if (air === 7) { key('KeyF', false); key('Space', false); } }; // 落ちている間に跳ぶ・攻撃を押す
          if (act === '突撃') { if (!charge()) m.miss++; } else if (act === '被弾') { window.__hurt.hit({ x: x - Math.cos(a), y: p.y, z: z + Math.sin(a) }, 0); } else {
            const codes = [Math.cos(a) > 0.38 && 'KeyD', Math.cos(a) < -0.38 && 'KeyA', Math.sin(a) > 0.38 && 'KeyW', Math.sin(a) < -0.38 && 'KeyS'].filter(Boolean); codes.forEach((c) => key(c, true)); step(); if (act === '回避') { key('Space', true, true); step(); step(); key('Space', false); } for (let i = 0; i < 24; i++) step(); codes.forEach((c) => key(c, false));
          }
          for (let i = 0; i < 100; i++) step(); key('KeyF', false); key('Space', false); J.settle = real; if (J.falls > falls) m.falls++; if (J.airborne || Math.abs(p.y - H(p.x, p.z)) > 1e-6) m.stuck++;
          if (!charge()) m.miss++; for (let i = 0; i < 100; i++) step();
        }
        m.slams = J.slams - m.slams; m.jumps = J.jumps - m.jumps; return m;
      }, [stage, weapon, spots]));
    }
    await p.close();
    for (const m of out) if (m.on || m.falls !== m.n || m.stuck || m.miss || !(m.air <= 60) || m.slams || m.jumps) errors.push(`PBI-75c5 ジャンプ OFF で崖から出た体 ${JSON.stringify(m)}`);
    console.log(`smoke: PBI-75c5 ジャンプ OFF で崖から出た体 ${out.map((m) => `${m.stage} ${m.weapon} 落ちた ${m.falls}/${m.n}・空中 最大 ${m.air}t・浮き ${m.stuck}・不発 ${m.miss}`).join('、')}`);
  });
  // PBI-75c4: (a) 砂漠の右クリックの突撃で自機が俯瞰の画面から出ない（押している間に先回りしても、着く点は押した時に指した地面のまま）。(b) 練習用の段差で止まる・滑る突撃（キー・右クリック）で、注視点が先へ行って戻る量は 0.63m 以下（散らした全部の表は scripts/stage-view.mjs --rush --pointer / --touch / --step=200）
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => errors.push(`pageerror(rushPointer): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(rushPointer): ${m.text()}`); });
    const out = [];
    for (const [stage, cases] of [['desert', [['a', -0.29, -9.46, 109.1, true], ['a', 10.66, -13.29, 76.1, true]]], ['grass', [['b', -0.37, -5.54, 104, false], ['b', -1.9, -1.92, 69.3, true]]]]) {
      await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=1&stage=${stage}&weapon=spear&cameraView=overhead`); await p.waitForFunction(() => window.__stage && window.__smokeRaf); // 今の既定（段差の層も ON）で開く
      out.push(...await p.evaluate(async ([stage, cases, R, top]) => {
        const P = window.__player; const E = window.__enemies; const H = window.__stage.height; const V = window.__cameraView; const C = window.__camera; const S = window.__spearCharge; const c = document.querySelector('canvas'); const v = P.position.clone(); const res = [];
        if (window.__ai.enabled) window.__ai.toggle(); E.forEach((e, i) => { e.root.position.x = 30 + i * 3; e.root.position.y = H(e.root.position.x, e.root.position.z); });
        const tick = () => new Promise((done) => window.__smokeRaf(done));
        const margin = () => { C.updateMatrixWorld(); let d = 1e9; for (let i = 0; i < 8; i++) for (const y of [0, top]) { v.set(P.position.x + Math.cos(i * Math.PI / 4) * R, P.position.y + y, P.position.z + Math.sin(i * Math.PI / 4) * R).project(C); d = Math.min(d, (1 - Math.abs(v.x)) / 2 * c.clientWidth, (1 - Math.abs(v.y)) / 2 * c.clientHeight); } return d; };
        for (const [kind, x, z, deg, pointer] of cases) {
          const a = deg * Math.PI / 180; P.position.set(x, H(x, z), z); P.facing = a; for (let i = 0; i < 400; i++) await tick();
          C.updateMatrixWorld(); const b = c.getBoundingClientRect(); let at = [0, 0]; let aim = null; // 着く点が画面の外なら画面の中へ縮める
          for (let len = 6; pointer && !aim && len > 1; len -= 0.25) { const [tx, tz] = [x + Math.cos(a) * len, z - Math.sin(a) * len]; v.set(tx, H(tx, tz), tz).project(C); if (Math.abs(v.x) < 0.96 && Math.abs(v.y) < 0.96) { aim = [tx, tz]; at = [b.left + (v.x + 1) / 2 * b.width, b.top + (1 - v.y) / 2 * b.height]; } }
          const press = (on) => (pointer ? (on ? c : window).dispatchEvent(new PointerEvent(on ? 'pointerdown' : 'pointerup', { pointerId: 7, pointerType: 'mouse', button: 2, buttons: on ? 2 : 0, clientX: at[0], clientY: at[1], bubbles: true, cancelable: true })) : window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'KeyK', bubbles: true })));
          const m = { stage, kind, at: `${x},${z}`, min: 1e9, run: 0, move: 0, diff: 0 }; const n = S.charges; let run = 0; const track = [V.focusPoint]; let u0 = [0, 0]; press(true);
          for (let i = 0; i < 160; i++) {
            if (i === 60) press(false); await tick(); const d = margin(); const q0 = track.at(-1); const q = V.focusPoint; const u = [q[0] - q0[0], q[2] - q0[2]]; run = d < 24 ? run + 1 : 0; track.push(q);
            m.min = Math.min(m.min, d); m.run = Math.max(m.run, run); m.move = Math.max(m.move, Math.hypot(...u)); m.diff = Math.max(m.diff, Math.hypot(u[0] - u0[0], u[1] - u0[1])); u0 = u;
          }
          const end = track.at(-1); const away = (q, o) => Math.hypot(q[0] - o[0], q[2] - o[2]); const far = track.reduce((q, o) => (away(o, track[0]) > away(q, track[0]) ? o : q));
          m.back = Math.max(away(far, end), ...track.map((q) => (q[0] - end[0]) * Math.cos(S.angle) - (q[2] - end[2]) * Math.sin(S.angle)));
          m.aim = aim ? Math.hypot(S.start.x + Math.cos(S.angle) * S.planned - aim[0], S.start.z - Math.sin(S.angle) * S.planned - aim[1]) : 0; m.charges = S.charges - n; m.end = margin(); m.short = S.planned - Math.hypot(P.position.x - S.start.x, P.position.z - S.start.z); res.push(m); // short = 段差に当たって届かなかった分
        }
        return res;
      }, [stage, cases, TUNING.PLAYER.radius, 2 * TUNING.PLAYER.radius + TUNING.PLAYER.length]));
    }
    await p.close();
    for (const m of out) if (!(m.min >= 0) || !(m.run <= 30) || !(m.move <= 0.3) || !(m.kind === 'a' ? m.move > 0.2 : m.short > 0.5) || !(m.diff <= 0.0301) || !(m.back <= 0.63) || !(m.aim <= 0.05) || m.charges !== 1 || !(m.end >= 24)) errors.push(`PBI-75c4 突撃の俯瞰（${m.kind === 'a' ? '右クリックの余白' : '段差の戻り'}）${JSON.stringify(m)}`);
    console.log(`smoke: PBI-75c4 突撃の俯瞰 ${out.map((m) => `${m.stage} (${m.at}) 余白 最小 ${m.min.toFixed(1)}px・戻り ${m.back.toFixed(2)}m・狙いのずれ ${m.aim.toFixed(3)}m・注視点 ${m.move.toFixed(4)}m/tick 差 ${m.diff.toFixed(4)}m`).join('、')}`);
  });
  // PBI-75d1b・75d2a: 足を取られる場所（砂漠の深い砂・雪原の深い雪・川べりの浅瀬 = 水の真ん中の 4 点・湿地のぬかるみ）。全部の円で、歩きの移動距離が倍率どおり（±5%。プレイヤーと敵の大中小）、砂から跳ぶと踏み切りの倍率、回避・突撃・押しは外と同じ。1m あたりの足の運びと歩幅も外と同じ（滑らない）。草原には無い（一覧は scripts/stage-pace.mjs）
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 960, height: 540 } }); p.on('pageerror', (e) => errors.push(`pageerror(pace): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(pace): ${m.text()}`); });
    const open = async (q) => { await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&weapon=spear&enemyBattle=0&${q}`); await p.waitForFunction(() => window.__stage && window.__smokeRaf); return p.evaluate(pacing); };
    const flat = await open('swStage=0&stage=desert'); const grass = await open('swStage=1&stage=grass'); const sand = await open('swStage=1&stage=desert');
    const snow = await open('swStage=1&stage=snow'); const river = await open('swStage=1&stage=river'); const marsh = await open('swStage=1&stage=marsh'); const kinds = [['砂', sand], ['雪', snow], ['浅瀬', river], ['ぬかるみ', marsh]];
    if (grass.spots !== 0 || sand.spots === 0 || !(sand.scale < 1) || snow.spots === 0 || !(snow.scale < 1) || river.spots === 0 || !(river.scale < 1) || marsh.spots === 0 || !(marsh.scale < 1) || new Set(kinds.map(([, k]) => k.scale)).size !== kinds.length) errors.push(`PBI-75d1b 円の数 草原 ${grass.spots} 砂漠 ${sand.spots} 倍率 ${sand.scale} 雪原 ${snow.spots} 倍率 ${snow.scale} 川べり ${river.spots} 倍率 ${river.scale} 湿地 ${marsh.spots} 倍率 ${marsh.scale}`);
    for (const [name, slow] of kinds) for (const [k, v] of Object.entries(slow.out)) {
      const want = /歩き|ジャンプ/.test(k) ? slow.scale : 1;
      if (!(v.out > 0.1) || !(Math.abs(v.ratio / want - 1) <= 0.05)) errors.push(`PBI-75d1b ${name}の${k} ${v.in}m / 外 ${v.out}m（倍率 ${want}）`);
      if (/歩き/.test(k) && (!(v.legsOut.perM > 1) || !(Math.abs(v.legsIn.perM / v.legsOut.perM - 1) <= 0.05) || !(v.legsIn.walk >= 0.95))) errors.push(`PBI-75d1b ${name}の${k}の足 ${JSON.stringify([v.legsIn, v.legsOut])}`);
      if (!(Math.abs(flat.out[k].ratio - 1) <= 0.05) || Math.abs(grass.out[k].out / v.out - 1) > 0.05) errors.push(`PBI-75d1b ${k} OFF の比 ${flat.out[k].ratio}、草原 ${grass.out[k].out}m / ${name}の外 ${v.out}m`);
    }
    await p.close();
    for (const [name, slow] of kinds) console.log(`smoke: PBI-75d1b ${name}の移動倍率 ${slow.scale}（円 ${slow.spots}）${Object.entries(slow.out).map(([k, v]) => `${k} ${v.in.toFixed(2)}/${v.out.toFixed(2)}m`).join('・')}`);
  });
  // PBI-75e1a2: 浅瀬の水しぶき。歩く・跳ぶ（踏み切りと着地）・突撃・回避・敵の歩きで、水の中では決まった種類が出て粒と輪が見え、岸のすぐ外と草地・層 OFF では出ない。敵の 1 回の粒はプレイヤーの半分以下（一覧とスクショは scripts/stage-splash.mjs）
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } }); p.on('pageerror', (e) => errors.push(`pageerror(splash): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(splash): ${m.text()}`); });
    const open = async (q) => { await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&stage=river&weapon=spear&enemyBattle=0&${q}`); await p.waitForFunction(() => window.__stage && window.__smokeRaf); if (await p.evaluate(() => !window.__splash)) { errors.push('PBI-75e1a2 しぶきが無い'); return null; } return p.evaluate(splashing, [RIVER]); };
    const on = await open('swStage=1'); const off = on && await open('swStage=0');
    if (on) {
      for (const [k, want] of Object.entries(SPLASH_WANT)) { const v = on['水'][k]; if (want.some((w) => !(v[w] >= 1)) || !(v.peak >= 1) || !(v.rings >= 1)) errors.push(`PBI-75e1a2 水の中の${k} ${JSON.stringify(v)}`); }
      const per = (v) => v.drops / v.walk; if (!(per(on['水']['敵']) <= per(on['水']['歩く']) / 2)) errors.push(`PBI-75e1a2 敵の粒 ${per(on['水']['敵'])} / プレイヤー ${per(on['水']['歩く'])}`);
      for (const [name, r] of [['ON', on], ['OFF', off]]) for (const [where, acts] of Object.entries(r)) for (const [k, v] of Object.entries(acts)) {
        const none = name === 'OFF' || where === '草地' || (where === '岸' && k !== '敵'); // 岸の敵は的へ向かって川の曲がりを横切るので、水の外で増えないことだけを見る
        if (v.wrong || (none && (v.drops || v.peak || v.rings))) errors.push(`PBI-75e1a2 ${name} ${where}の${k}でしぶき ${JSON.stringify(v)}`);
      }
      console.log(`smoke: PBI-75e1a2 しぶきの粒（水 / 岸 / 草地 / OFF） ${Object.keys(SPLASH_WANT).map((k) => `${k} ${on['水'][k].drops}/${on['岸'][k].drops}/${on['草地'][k].drops}/${off['水'][k].drops}`).join('・')}`);
      // PBI-75e1b1: 川べりから湿地へ切り替えて、ぬかるみの中を歩く・跳ぶ・突撃しても水しぶきは出ない（泥はねは PBI-75e1b2）
      const mud = await p.evaluate(async () => {
        window.__layers.set('swStage', true); window.__stage.set('river'); window.__stage.set('marsh'); // OFF で開いているので、川の粒の物を作ってから切り替える
        const P = window.__player; const S = window.__stage; const J = window.__jump; const W = window.__splash; const s = S.slow.spots[0]; const n = W.emitted; let seen = 0; let slow = 0; let air = 0; let c0;
        const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
        const run = (k) => { for (let i = 0; i < k; i++) { window.__battle.deps.step(); W.update(1 / 60); seen = Math.max(seen, W.activeDrops, W.activeRings); slow += S.pace(P.position.x, P.position.z) < 1; air += J.airborne; } };
        for (const [code, hold, after] of [['KeyD', 45, 20], ['KeyF', 12, 60], ['KeyK', 60, 60]]) { P.position.x = s.x - 1; P.position.z = s.z; P.position.y = S.height(s.x - 1, s.z); J.snap(); P.facing = 0; if (code === 'KeyK') c0 = window.__spearCharge.charges; key(code, true); run(hold); key(code, false); run(after); }
        return { drops: W.emitted - n, seen, slow, air, charges: window.__spearCharge.charges - c0 };
      });
      if (mud.drops || mud.seen || !(mud.slow > 60) || !mud.air || mud.charges !== 1) errors.push(`PBI-75e1b1 ぬかるみの水しぶき ${JSON.stringify(mud)}`);
      console.log(`smoke: PBI-75e1b1 ぬかるみ（${mud.slow} tick）の水しぶき ${mud.drops}`);
    }
    await p.close();
  });
  // PBI-75e1b2: ぬかるみの泥はね。水しぶきと同じ 5 つの動きで、泥の中では決まった種類が出てかたまりと跡が見え、すぐ外と草地・層 OFF では出ない。水しぶきは出ず、出ている途中の OFF とステージの切替で消え、戻すとまた出る（一覧とスクショは scripts/stage-splash.mjs --stage=marsh）
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 390, height: 844 } }); p.on('pageerror', (e) => errors.push(`pageerror(mud): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(mud): ${m.text()}`); });
    const open = async (q) => { await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&stage=marsh&weapon=spear&enemyBattle=0&${q}`); await p.waitForFunction(() => window.__stage && window.__smokeRaf); if (await p.evaluate(() => !window.__mudSplash)) { errors.push('PBI-75e1b2 泥はねが無い'); return null; } return p.evaluate(splashing, [MARSH]); };
    const off = await open('swStage=0'); const on = off && await open('swStage=1');
    if (on) {
      for (const [k, want] of Object.entries(SPLASH_WANT)) { const v = on['水'][k]; if (want.some((w) => !(v[w] >= 1)) || !(v.peak >= 1) || !(v.rings >= 1)) errors.push(`PBI-75e1b2 泥の中の${k} ${JSON.stringify(v)}`); }
      const per = (v) => v.drops / v.walk; if (!(per(on['水']['敵']) <= per(on['水']['歩く']) / 2)) errors.push(`PBI-75e1b2 敵のかたまり ${per(on['水']['敵'])} / プレイヤー ${per(on['水']['歩く'])}`);
      for (const [name, r] of [['ON', on], ['OFF', off]]) for (const [where, acts] of Object.entries(r)) for (const [k, v] of Object.entries(acts)) {
        const none = name === 'OFF' || k !== '敵' && where !== '水'; // 敵は的へ向かって泥を横切ることがあるので、泥の外で増えないことだけを見る。跡（rings）は前の動きの分が残る
        if (v.wrong || (none && (v.drops || v.peak || (name === 'OFF' && v.rings)))) errors.push(`PBI-75e1b2 ${name} ${where}の${k}で泥はね ${JSON.stringify(v)}`);
      }
      const cut = await p.evaluate(() => {
        const M = window.__mudSplash; const P = window.__player; const S = window.__stage; const s = S.slow.spots[0]; const water = window.__splash.emitted; const group = () => P.root.parent.getObjectByName('mudSplash');
        const key = (on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: 'KeyD', key: 'KeyD', bubbles: true }));
        const walk = () => { P.position.x = s.x - 1; P.position.z = s.z; P.position.y = S.height(s.x - 1, s.z); window.__jump.snap(); const n = M.emitted; key(true); for (let i = 0; i < 20; i++) { window.__battle.deps.step(); M.update(1 / 60); } key(false); return [M.emitted - n, M.activeMarks, !!group()?.visible].join(); };
        const seen = () => { M.update(1 / 60); return [M.activeDrops, M.activeMarks, !!group()?.visible].join(); };
        const out = { on: walk() }; window.__layers.set('swStage', false); out.off = seen(); out.offWalk = walk(); window.__layers.set('swStage', true); out.back = walk(); S.set('river'); out.river = seen(); S.set('marsh'); out.marsh = walk(); return { ...out, water: window.__splash.emitted - water };
      });
      const shown = (v) => { const [n, marks, see] = v.split(','); return n > 0 && marks > 0 && see === 'true'; };
      if (![cut.on, cut.back, cut.marsh].every(shown) || [cut.off, cut.offWalk, cut.river].some((v) => v !== '0,0,false') || cut.water) errors.push(`PBI-75e1b2 途中の切替 ${JSON.stringify(cut)}`);
      console.log(`smoke: PBI-75e1b2 泥はねのかたまり（泥 / すぐ外 / 草地 / OFF） ${Object.keys(SPLASH_WANT).map((k) => `${k} ${on['水'][k].drops}/${on['岸'][k].drops}/${on['草地'][k].drops}/${off['水'][k].drops}`).join('・')}、途中の切替 ${JSON.stringify(cut)}`);
    }
    await p.close();
  });
  // PBI-75e2a1: 木の幹。移動・回避・大剣の突撃・敵を運ぶ突撃・幹を挟んだ敵の接近で、毎 tick 誰も幹の中におらず、前後の tick を結ぶ線も幹を横切らない。OFF では通れる。体が葉の陰に入った木だけ葉が薄くなる。ボタンは 7 種を 1 周する（角度・武器を増やした表は scripts/stage-rock.mjs --stage=forest）
  T(async () => {
    const t0 = Date.now(); const p = await browser.newPage({ viewport: { width: 390, height: 844 } }); p.on('pageerror', (e) => errors.push(`pageerror(tree): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(tree): ${m.text()}`); });
    await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=1&stage=forest&weapon=greatsword&enemyBattle=0`); await p.waitForFunction(() => window.__stage && window.__smokeRaf); await noDefeat(p);
    const r = await p.evaluate(async ([radius, sizes, front]) => {
      const P = window.__player; const E = window.__enemies; const S = window.__stage; const A = window.__ai; const G = window.__greatswordCharge; const L = window.__layers; const tick = window.__battle.deps.step; if (A.enabled) A.toggle();
      const m = { kind: S.kind(), trees: S.trees.length, ticks: 0, deep: -9, cut: 0, touch: { walk: 0, evade: 0, charge: 0, carry: 0, foe: 0 }, carried: 0, far: 0, still: 0, idle: 0, hit: 0, off: 9, clear: 0, faded: 1, others: 1, next: [] }; let act = 'walk'; let last = null;
      const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
      const stop = () => { for (const k of ['KeyD', 'KeyA', 'KeyS', 'KeyW', 'KeyK']) key(k, false); }; const walk = (dx, dz) => { stop(); if (dx > 0.38) key('KeyD', true); if (dx < -0.38) key('KeyA', true); if (dz > 0.38) key('KeyS', true); if (dz < -0.38) key('KeyW', true); };
      const look = () => { m.ticks++; const now = [[P.position, radius], ...E.map((e) => [e.root.position, sizes[e.size].radius])].map(([q, r]) => [q.x, q.z, r]);
        now.forEach(([x, z, r], i) => { for (const k of S.trees) { const full = k.radius + r; const deep = full - Math.hypot(x - k.x, z - k.z); m.deep = Math.max(m.deep, deep); if (deep > -0.01) m.touch[act]++;
          const a = last?.[i]; if (!a) continue; const [dx, dz] = [x - a[0], z - a[1]]; const l = dx * dx + dz * dz; if (!l) continue; if (i && act === 'carry') m.far = Math.max(m.far, Math.sqrt(l)); const t = Math.min(1, Math.max(0, ((k.x - a[0]) * dx + (k.z - a[1]) * dz) / l)); if (full - Math.hypot(a[0] + dx * t - k.x, a[1] + dz * t - k.z) > 0.05) m.cut++; } }); last = now; };
      const run = (n, each) => { for (let i = 0; i < n; i++) { tick(); look(); each?.(); } }; const put = (q, x, z) => { q.x = x; q.z = z; q.y = S.height(x, z); last = null; }; const park = (n) => E.forEach((e, i) => { if (i >= n) put(e.root.position, -13 + i * 1.5, -13.4); });
      for (const c of S.trees) for (let h = 0; h < 6; h++) for (const turn of [-0.4, 0, 0.4]) for (act of ['walk', 'evade', 'charge', 'carry']) {
        const a = (h * Math.PI) / 3 + 0.1; const [dx, dz] = [-Math.cos(a + turn), -Math.sin(a + turn)]; const g = c.radius + radius + (act === 'carry' ? front + 0.6 : act === 'charge' ? 1 : 0.4); const [x, z] = [c.x + Math.cos(a) * g, c.z + Math.sin(a) * g];
        stop(); park(act === 'carry' ? 1 : 0); put(P.position, x, z); if (act === 'carry') put(E[h].root.position, x + dx * 0.9 - dz * 0.5, z + dz * 0.9 + dx * 0.5); if (act === 'carry') E.forEach((e, i) => { if (i !== h) put(e.root.position, -13 + i * 1.5, -13.4); }); S.settleEnemies(); run(1); P.facing = Math.atan2(-dz, dx);
        if (act === 'walk') { walk(dx, dz); run(24); } else if (act === 'evade') { walk(dx, dz); key('Space', true, true); run(2); key('Space', false, true); run(20); } else { let got = false; key('KeyK', true); run(36, () => { got ||= E.some((e) => G.carries(e)); }); key('KeyK', false); run(14); if (got && act === 'carry') m.carried++; }
      }
      act = 'foe'; stop(); run(60); for (const c of S.trees.slice(0, 2)) { const spot = [c.x + c.radius + radius, c.z]; put(P.position, ...spot); E.forEach((e, i) => put(e.root.position, c.x - c.radius - 0.7 - (i % 2) * 1.3, c.z + ((i >> 1) - 1) * 1.3)); S.settleEnemies(); A.toggle();
        const from = E.map((e) => ({ x: e.root.position.x, z: e.root.position.z, n: 0, a: A.attacksOf(e.id) })); const h0 = A.playerHits;
        run(600, () => { P.position.x = spot[0]; P.position.z = spot[1]; E.forEach((e, i) => { const q = e.root.position; const l = from[i]; if (A.stateOf(e.id) !== 'approach' || Math.hypot(q.x - l.x, q.z - l.z) > 0.1) Object.assign(l, { x: q.x, z: q.z, n: 0 }); else m.still = Math.max(m.still, ++l.n); }); });
        m.idle += E.filter((e, i) => A.attacksOf(e.id) === from[i].a).length; m.hit += A.playerHits > h0 ? 1 : 0; A.toggle(); last = null; run(60); }
      // 葉: 幹のすぐ奥に立つと、その木だけ薄くなる
      const c = S.trees[0]; const leaves = () => { const out = []; P.root.parent.traverse((o) => { if (o.name === 'leaves') out.push([Math.hypot(o.parent.position.x - c.x, o.parent.position.z - c.z) < 1e-6, o.material.opacity]); }); return out; }; const frames = (n) => new Promise((done) => { const g = () => (n-- > 0 ? window.__smokeRaf(g) : done()); g(); });
      park(0); put(P.position, 0, 0); S.settleEnemies(); await frames(90); m.clear = leaves().find(([mine]) => mine)[1]; put(P.position, c.x, c.z - 1); await frames(90); m.faded = leaves().find(([mine]) => mine)[1]; m.others = leaves().filter(([mine, o]) => !mine && o < 0.99).length;
      // PBI-75e2b2: 敵の体の透かし。幹のすぐ奥（カメラから見て）の敵の、透かしだけで色が変わる画素の数。幹の手前では 0、層 swCamera OFF と swStage OFF では出ない
      const scene = P.root.parent; const C = window.__camera; const foe = E[1]; const sil = []; foe.root.traverse((o) => { if (o.name === 'silhouette') sil.push(o); });
      const snap = async () => { let a; scene.onAfterRender = (g) => { if (a) return; const gl = g.getContext(); /* 次のフレームは描画命令を通さないので、最初の 1 回だけ読む */ const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight]; a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); }; await window.__smokeGate(); scene.onAfterRender = () => {}; return a; };
      const k = S.trees[9]; const painted = async (side) => { const [vx, vz] = [k.x - C.position.x, k.z - C.position.z]; const l = Math.hypot(vx, vz); put(foe.root.position, k.x + side * vx / l, k.z + side * vz / l); await frames(3); const a = await snap(); const kept = sil.map((o) => o.visible); sil.forEach((o) => { o.visible = false; }); const b = await snap(); sil.forEach((o, i) => { o.visible = kept[i]; }); let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 30) n++; return n; };
      const shown = () => E.filter((e) => e.body.overlayShown('silhouette')).length; put(P.position, k.x + 1.6, k.z + 1.6); await frames(40);
      m.sil = [await painted(1), await painted(-1), shown()]; for (const id of ['swCamera', 'swStage']) { L.set(id, false); m.sil.push(shown()); L.set(id, true); } m.sil.push(shown()); park(0); await frames(1);
      // OFF では幹の所を歩いて抜ける
      L.set('swStage', false); put(P.position, c.x - c.radius - 1, c.z); key('KeyD', true); for (let i = 0; i < 50; i++) { tick(); m.off = Math.min(m.off, Math.hypot(P.position.x - c.x, P.position.z - c.z)); } stop(); L.set('swStage', true);
      for (let i = 0; i < 7; i++) { document.querySelector('[data-option="stage"]').click(); m.next.push(S.kind()); } return m;
    }, [TUNING.PLAYER.radius, TUNING.ENEMY_BODY.sizes, TUNING.GREATSWORD_CHARGE.carryFront]);
    if (r.kind !== 'forest' || !r.trees || r.deep > 1e-6 || r.cut || Object.values(r.touch).some((n) => n < 300) || r.carried < r.trees * 9 || r.still > 30 || r.idle || r.hit !== 2 || r.clear < 0.99 || r.faded > 0.25 || r.others > 3 || r.sil[0] < 200 || r.sil.slice(1).join() !== '0,6,0,0,6' || r.off > 0.1 || r.next.join() !== 'grass,desert,snow,rocky,river,marsh,forest') errors.push(`PBI-75e2a1 木 ${JSON.stringify(r)}`);
    console.log(`smoke: PBI-75e2a1 木 ${r.trees} 本 ${r.ticks} tick: 食い込み 最大 ${r.deep.toFixed(6)}m・横切り ${r.cut}・触れた ${JSON.stringify(r.touch)}・運び ${r.carried} 回（1 tick に最大 ${r.far.toFixed(2)}m）・敵の動かない接近 最長 ${r.still}t・攻撃しない敵 ${r.idle}・葉の濃さ ${r.clear.toFixed(2)} → ${r.faded.toFixed(2)}（ほかに薄い木 ${r.others}）・敵の透かし 幹の奥 ${r.sil[0]}px・手前 ${r.sil[1]}px・出ている敵（ON / swCamera OFF / swStage OFF / 戻す）${r.sil.slice(2).join(' / ')}・OFF で幹の中心まで ${r.off.toFixed(2)}m（${((Date.now() - t0) / 1000).toFixed(1)}s）`);
    await p.close();
  });
  // PBI-75e2a2: 木の幹で弾・矢・レーザーが止まる（75c2b と同じ検査を、岩と幹の全部で）。弓の照準線の長さ = 矢が消えるまでの距離 = 円柱の定義から数えた幹・岩の面まで。角度と狙いを増やした表は scripts/stage-rockshot.mjs・stage-bowline.mjs の --stage=forest
  T(async () => {
    const t0 = Date.now(); const p = await browser.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => errors.push(`pageerror(treeshot): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(treeshot): ${m.text()}`); });
    await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=1&stage=forest&weapon=bow&enemyBattle=0`); await p.waitForFunction(() => window.__stage && window.__smokeRaf);
    const cover = await p.evaluate(coverCheck, [TUNING.PLAYER.radius, TUNING.BOW_SHOT.forward]);
    const aim = await p.evaluate(([radius, B]) => {
      const P = window.__player; const E = window.__enemies; const S = window.__stage; const H = S.height; const g = window.__bow; const fx = window.__bowFx; const all = S.solids; g.onFire = () => {}; E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20)); if (window.__ai.enabled) window.__ai.toggle();
      const m = { n: 0, gap: 0, stop: 0, ground: 0, off: 0, side: 0, bad: null };
      for (const c of S.trees) for (let k = 0; k < 6; k++) for (const far of [0.02, 1.5, 4]) for (const w of [0, 0.7, 1.5]) for (const r of [0, 0.5, 1]) {
        const a = (k * Math.PI) / 3 + 0.2; const d = c.radius + radius + far; const [x, z] = [c.x + Math.cos(a) * d, c.z + Math.sin(a) * d]; if (all.some((q) => Math.hypot(x - q.x, z - q.z) < q.radius + radius)) continue;
        const f = Math.atan2(z - c.z, c.x - x) + Math.asin((w * c.radius) / d); const [dx, dz] = [Math.cos(f), -Math.sin(f)]; P.position.set(x, H(x, z), z); P.facing = f; g.cancel(); g.press(); g.update(10, true); g.charged *= r; fx.update(0, true);
        const len = fx.aims.filter((o) => o.visible).map((o) => o.scale.x); const range = B.minRange + (B.maxRange - B.minRange) * g.chargeRatio; g.update(1 / 60, false); let end = 0; for (let i = 0; i < 240 && g.arrows.length; i++) { const b = g.arrows.at(-1); g.update(1 / 60, false); end = b.traveled; }
        m.n++; const gap = Math.max(...len.map((l) => Math.abs(l - end)), len.length ? 0 : 99); if (gap > m.gap) { m.gap = gap; m.bad = [x, z, f, r]; } if (len.length === 2 && end < range - 0.1) m.side++;
        // 矢じりの先が最初に面に入る所。高さは、届く距離の先の地面へ向く線（敵なし）と、面の上端で見る
        const T = B.forward + range; const slope = (H(x + dx * T, z + dz * T) - H(x, z)) / T; let hit = null; const near = all.filter((q) => Math.abs((q.x - x) * dz - (q.z - z) * dx) < q.radius + 1e-6); /* PBI-84: 線が通らない幹は 0.002m ごとに見ない（結果は同じ） */ for (let t = 0; near.length && t <= T + B.arrowLength / 2 && hit === null; t += 0.002) if (near.some((q) => Math.hypot(x + dx * t - q.x, z + dz * t - q.z) < q.radius && H(x, z) + B.height + slope * t < H(q.x, q.z) + q.height)) hit = t;
        if (hit !== null) { const want = Math.max(0, hit - B.forward - B.arrowLength / 2); const tip = B.forward + end + B.arrowLength / 2; if (end < want - 0.1 && H(x, z) + B.height + slope * tip - S.drawn(x + dx * tip, z + dz * tip) < 0.05) { m.ground++; continue; } /* 先に地面で止まる */ m.stop++; m.off = Math.max(m.off, Math.abs(end - want)); } g.cancel();
      }
      return m;
    }, [TUNING.PLAYER.radius, TUNING.BOW_SHOT]);
    for (const [n, o] of Object.entries(cover.m)) if (o.hidHit || o.past || !o.was || o.off !== o.hid || !o.open || o.diff || !o.over || o.overMiss) errors.push(`PBI-75e2a2 幹の遮り ${n} ${JSON.stringify(o)}`);
    if (cover.drawn > 1e-6 || !(aim.gap <= 0.1) || !(aim.off <= 0.1) || aim.stop < 300 || !aim.side) errors.push(`PBI-75e2a2 照準と止まる所 ビーム ${cover.drawn} 弓 ${JSON.stringify(aim)}`);
    console.log(`smoke: PBI-75e2a2 幹の遮り: ${Object.entries(cover.m).map(([n, o]) => `${n} 陰 ${o.hidHit}/${o.hid}（幹なし ${o.was}・OFF ${o.off}）横 ${o.open} 違い ${o.diff} 低い幹 ${o.over} 外れ ${o.overMiss}`).join('、')}・弓の照準線 ${aim.n} 組 矢との差 最大 ${aim.gap.toFixed(3)}m・面で止まる ${aim.stop} 組（先に地面 ${aim.ground}） 面との差 最大 ${aim.off.toFixed(3)}m（${((Date.now() - t0) / 1000).toFixed(1)}s）`);
    await p.close();
  });
  // PBI-82a: 敵の体力。剣で倒すまでの回数・倒れている間は的でない・元の配置へ戻る（プレイヤーが上に立っていれば 1.5m 以上離れる）・攻撃の途中で倒しても続きが残らない・敵同士では減らない・swHit=0 は倒れない
  T(async () => {
    const p = await browser.newPage({ viewport: { width: 640, height: 360 } }); p.on('pageerror', (e) => errors.push(`pageerror(life): ${e.message}`)); p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(life): ${m.text()}`); });
    await p.gotoStage(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&swStage=0&enemyAI=0`); await p.waitForFunction(() => window.__life && window.__smokeRaf);
    const r = await p.evaluate(async (T) => {
      const P = window.__player; const E = window.__enemies; const C = window.__combat; const L = window.__life; const Ls = window.__layers; const tick = () => new Promise((f) => window.__smokeRaf(f)); const run = async (n) => { for (let i = 0; i < n; i++) await tick(); };
      const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true })); const weapon = async (id) => { for (let i = 0; i < 12 && window.__gfl.weapon !== id; i++) { key('KeyQ', true); key('KeyQ', false); await tick(); } };
      const home = E.map((e) => e.root.position.clone()); const reset = () => { L.reset(); E.forEach((e, i) => e.root.position.copy(home[i])); };
      const only = (e, x) => { E.forEach((o, i) => o.root.position.set(60 + i * 8, 0, 60)); P.position.set(0, 0, 0); P.facing = 0; e.root.position.set(x, 0, 0); }; const kill = (e) => C.registerExternalHit(e, 99);
      const m = { cuts: {}, still: 0, bad: [] }; const ok = (name, v) => { if (!v) m.bad.push(name); };
      for (const i of [0, 1]) { const e = E[i]; let n = 0; while (L.isAlive(e.id) && n < 30) { only(e, 1.6); n++; key('Space', true); await run(3); key('Space', false); for (let k = 0; k < 60 && (k < 2 || C.isSwinging); k++) await tick(); } m.cuts[e.size] = n; reset(); await run(90); }
      // 倒れている間: 的・当たり・目印から外れ、倒れ、消え、元の配置に立つプレイヤーから離れて戻る
      const e = E[0]; only(e, 1.6); e.root.position.copy(home[0]); P.position.copy(home[0]).x += 0.3; kill(e); await tick(); window.__hitStop.remaining = 0; ok('倒れない', !L.isAlive(e.id) && L.hpOf(e.id) === 0); ok('狙い', C.lastHitEnemy !== e && !C.enemies.includes(e));
      const hits = C.hits; C.slamHit(); ok('倒れた敵に当たる', C.hits === hits); let t = 0; let flat = 0; let hid = 0; const at = P.position.clone(); while (!L.isAlive(e.id) && t < 600) { flat = Math.max(flat, e.root.rotation.x ** 2 + e.root.rotation.z ** 2); if (!e.root.visible) hid++; await tick(); t++; }
      m.back = t; m.near = Math.hypot(e.root.position.x - at.x, e.root.position.z - at.z); ok('倒れる・消える', flat > 2 && hid > 60); ok('戻る', t < 600 && m.near >= T.min && e.root.visible && L.hpOf(e.id) === T.hp.small);
      kill(e); await run(90); P.position.set(9, 0, 9); await run(240); ok('元の配置', L.isAlive(e.id) && e.root.position.distanceTo(home[0]) < 1e-9);
      // 大剣: 運んでいる途中・打ち上げの途中。鞭: 引き寄せ・固定。レーザー: 照射中。弓: 爆風が広がる途中
      const G = window.__greatswordCharge; const big = E[1];
      await weapon('greatsword'); for (const air of [false, true]) { reset(); only(big, 2.5); key('KeyK', true); let seen = false; for (let i = 0; i < 200 && !seen; i++) { await tick(); seen = air ? G.isAirborne(big) && big.root.position.y > 0.3 : G.carries(big); } key('KeyK', false); ok(`大剣 ${air} 場面`, seen); kill(big); await tick(); for (let i = 0; i < 40 && L.isAlive(big.id); i++) await tick(); ok(`大剣 ${air}`, !L.isAlive(big.id) && !G.carries(big)); await run(120); ok(`大剣 ${air} 着地`, !G.isAirborne(big) && Math.abs(big.root.position.y) < T.r + 1e-6 && !G.charging); }
      await weapon('whip'); for (const held of [false, true]) { reset(); only(big, 3); key('Space', true); let seen = false; for (let i = 0; i < 200 && !seen; i++) { await tick(); seen = held ? C.heldTarget === big : C.bindTarget === big; } key('Space', false); ok(`鞭 ${held} 場面`, seen); kill(big); for (let i = 0; i < 40 && L.isAlive(big.id); i++) await tick(); await run(2); ok(`鞭 ${held}`, !L.isAlive(big.id) && !C.bindTarget && !C.heldTarget && !window.__whipTether.active); await run(60); ok(`鞭 ${held} 輪`, window.__whipTether.ringCount === 0); }
      await weapon('laser'); reset(); only(big, 3); key('Space', true); await run(20); ok('照射 場面', window.__laser.isFiring); kill(big); await run(6); const n = C.hits; ok('照射', !L.isAlive(big.id)); await run(30); ok('照射 当たり', C.hits === n); key('Space', false); await run(60);
      await weapon('bow'); reset(); only(E[0], 3); E[2].root.position.set(4.5, 0, 0); key('Space', true); await run(80); key('Space', false); for (let i = 0; i < 60 && !window.__blast.waves.length; i++) await tick(); ok('爆風 場面', window.__blast.waves.length > 0 || !L.isAlive(E[0].id)); kill(E[2]); await run(60); ok('爆風', !L.isAlive(E[2].id) && !window.__blast.waves.length);
      // PBI-82b: 止めは ふつう < とどめ、同じ tick に 3 体でも上限まで・足すのは 1 回。吹き飛ぶ・破片・音が出て、10 回倒した後に描画物の数が戻る。戻ると合図
      await weapon('sword'); const X = window.__defeatFx; const S = window.__hitStop; const near = async () => { reset(); [E[1], E[2], E[4]].forEach((o, i) => o.root.position.set(2, 0, i * 2 - 2)); await run(40); }; P.position.set(0, 0, 0);
      let sc = P.root; while (sc.parent) sc = sc.parent; const drawn = () => { let c = 0; sc.traverse((o) => { if (o.isMesh) c++; }); let v = 0; sc.traverseVisible((o) => { if (o.isMesh) v++; }); return `${c}/${v}`; };
      const stopOf = (list, dmg) => { list.forEach((o) => C.registerExternalHit(o, dmg)); L.settle(); return S.remainingSteps; };
      const cut = async (left) => { await near(); P.facing = 0; if (left) L.lives.get(E[2].id).taken = T.hp.medium - left; const n = C.hits; key('Space', true); for (let i = 0; i < 40 && C.hits === n; i++) await tick(); key('Space', false); return S.remainingSteps; };
      m.stop = [await cut(0)]; await run(60); const made = { ...X.made }; const snd = window.__sfx.lifeRequested.defeat; m.stop.push(await cut(0.01)); const x0 = E[2].root.position.x; await run(40); m.fly = E[2].root.position.x - x0; await run(8); ok('破片', X.made.shatters === made.shatters + 1 && X.activePieces > 5); ok('とどめの音', window.__sfx.lifeRequested.defeat === snd + 1);
      S.beginAttack(); await near(); const st = X.made.stops; m.stop.push(stopOf([E[1], E[2], E[4]], 99)); ok('3 体', X.made.stops === st + 1 && L.standing.length === 3); const back = X.made.backs; await run(320); ok('戻る合図', X.made.backs === back + 3);
      const long = async (dmg) => { await near(); S.beginAttack(); S.add(T.fx.stop.cap); return stopOf([E[1]], dmg); }; const usual = await long(0.01); ok('長い止めのとどめ', await long(99) === usual + T.fx.stop.over); // ハンマーの叩きつけなど、もとの止めが cap より長い一撃
      await near(); await run(60); const base = drawn(); for (let i = 0; i < 10; i++) { await near(); stopOf([E[1], E[2], E[4]], 99); await run(48); } await near(); await run(90); m.drawn = [base, drawn()]; ok('描画物', base === drawn() && X.activePieces === 0 && X.activeRings === 0);
      ok('止め', m.stop[0] > 0 && m.stop[0] < m.stop[1] && m.stop[1] <= T.fx.stop.cap && m.stop[2] <= T.fx.stop.cap && m.stop[2] >= T.fx.stop.steps); ok('吹き飛ぶ', m.fly > 1.5);
      // 倒れている途中の層 OFF: すぐ全員が立ち、以後は何度当てても倒れない
      const d = L.defeats; Ls.set('swHit', false); ok('OFF で立つ', E.every((o) => L.isAlive(o.id) && o.root.visible && o.root.scale.x === 1 && !o.root.rotation.x)); for (let i = 0; i < 20; i++) kill(E[0]); await run(3); ok('OFF で倒れる', L.defeats === d); Ls.set('swHit', true);
      reset(); P.position.set(12, 0, 12); if (!window.__ai.enabled) window.__ai.toggle(); Ls.set('enemyBattle', true); await run(900); m.fight = window.__battle.hits.length; ok('敵同士で減る', m.fight > 5 && L.defeats === d && E.every((o) => L.lives.get(o.id).taken === 0));
      const foe = E.find((o) => window.__battle.teamOf(o.id) === 0); kill(foe); await run(40); ok('倒れた敵を敵が狙う', !L.isAlive(foe.id) && E.every((o) => window.__battle.foeOf(o.id) !== foe.id)); return m;
    }, { min: TUNING.ENEMY_LIFE.minPlayerDistance, hp: TUNING.ENEMY_LIFE.hp, r: TUNING.ENEMY_BODY.sizes.large.radius, fx: TUNING.DEFEAT_FX });
    if (r.bad.length || r.cuts.small < 3 || r.cuts.small > 5 || r.cuts.large < 8 || r.cuts.large > 12) errors.push(`PBI-82a 敵の体力 ${JSON.stringify(r)}`);
    console.log(`smoke: PBI-82a 敵の体力: 剣で 小 ${r.cuts.small} 回・大 ${r.cuts.large} 回、戻るまで ${r.back} tick・プレイヤーから ${r.near?.toFixed(2)}m、敵同士の当たり ${r.fight} 回では減らない`);
    console.log(`smoke: PBI-82b とどめ: 止め ふつう/とどめ/3 体同時 = ${r.stop?.join('/')} tick、吹き飛び ${r.fly?.toFixed(2)}m、10 回倒した前後の描画物 ${r.drawn?.join(' → ')}`);
    await p.close();
  });
  // PBI-30a1: 雷撃。離してから 3 tick 以内に、狙った敵と半径内の敵だけに当たる。閃光・輪・止めは swWeapon=0 で出ない。体格 3 種を倒せる。途中の武器の切替で残らない
  T(async () => {
    const p = await lightDraw(await browser.newPage({ viewport: { width: 390, height: 844 } }));
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`console(PBI-30a1): ${m.text()}`); });
    p.on('pageerror', (e) => errors.push(`pageerror(PBI-30a1): ${e.message}`));
    const out = [];
    for (const on of [1, 0]) {
      await p.gotoNow(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&enemyAI=0&weapon=lightning&swWeapon=${on}`);
      out.push(await p.evaluate((chainStop) => {
        const E = window.__enemies; const P = window.__player; const Z = window.__lightning; const X = window.__lightningFx; const L = window.__life; const G = window.__gfl;
        const tick = (n = 1) => { for (let i = 0; i < n; i++) window.__smokeRaf(() => {}); };
        const key = (code, down) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
        const put = (spots) => { P.position.set(0, 0, 0); P.facing = 0; window.__combat.lastHitEnemy = null; E.forEach((e, i) => e.root.position.set(...(spots[i] ? [spots[i][0], 0, spots[i][1]] : [60 + i * 4, 0, 60]))); window.__stage.settleEnemies(); };
        const N = window.__lightningChain; const swing = (hold) => { const h = Z.hits; const s0 = G.stoppedSteps; const c0 = N.hits; let arcs = 0; const seen = { bolts: 0, balls: 0, rings: 0, aim: 0 }; let wait = -1;
          const look = () => { arcs = Math.max(arcs, window.__lightningChainFx.visible); const v = X.visible; for (const k in seen) seen[k] = Math.max(seen[k], v[k]); };
          key('Space', true); for (let i = 0; i < hold; i++) { tick(); look(); } if (Z.hits > h) wait = 0; key('Space', false);
          for (let t = 1; t <= 70; t++) { tick(); look(); if (wait < 0 && Z.hits > h) wait = t; } return { wait, hits: Z.hits - h, seen, chain: N.hits - c0, arcs, stop: G.stoppedSteps - s0 - (N.hits - c0) * chainStop }; };
        tick(5); L.mortal = false;
        put([[4, 0], [4.9, 0], [4, 2.5]]); const tap = swing(2); put([[4, 0], [4.9, 0], [4, 2.5]]); const full = swing(60); put([]); const none = swing(2);
        L.mortal = true; const down = E.slice(0, 6).filter((e, i, a) => a.findIndex((o) => o.size === e.size) === i).map((e) => { let n = 0; const d = L.defeats; const m = window.__defeatFx.made.stops; while (L.defeats === d && n < 20) { put([]); e.root.position.set(4, 0, 0); swing(2); n++; } return `${e.size} ${n}${window.__defeatFx.made.stops > m ? '' : '!'}`; });
        tick(30); put([[4, 0]]); L.mortal = false; const h = Z.hits; key('Space', true); tick(3); key('Space', false); tick(); key('KeyQ', true); key('KeyQ', false); tick(70); const v = X.visible; const swap = [G.weapon, Z.hits - h, v.bolts + v.balls + v.rings + v.aim];
        // PBI-30a2: 硬直。敵 AI ON で近づく敵に短押しを当て、止め明けから 60 tick の「固まった tick・その間に動いた距離・電気が見えた tick・解けた後に動いた距離」
        for (let i = 0; i < 12 && G.weapon !== 'lightning'; i++) { key('KeyQ', true); key('KeyQ', false); tick(); }
        const A = window.__ai; const U = window.__enemyStun; put([[5, 0]]); A.enabled = true; tick(5); const n = Z.hits; key('Space', true); tick(2); key('Space', false); for (let i = 0; i < 10 && Z.hits === n; i++) tick();
        const stun = { ticks: 0, moved: 0, arcs: 0, after: 0 }; const p = E[0].root.position; let at = p.clone();
        for (let t = 0; t < 60; t++) { const s0 = G.stoppedSteps; const on = U.isStunned(E[0].id); tick(); if (G.stoppedSteps > s0) continue; if (window.__enemyStunFx.visible) stun.arcs++; const d = p.distanceTo(at); if (on) { stun.ticks++; stun.moved = Math.max(stun.moved, d); } else { stun.after += d; } at = p.clone(); }
        A.toggle();
        return { tap, full, none, down, swap, stun };
      }, TUNING.LIGHTNING_CHAIN.hitStop));
    }
    const [a, b] = out; const F = TUNING.LIGHTNING_FX.impact; const shown = (r) => Object.values(r.seen).join('');
    const bad = !(a.tap.wait > 0 && a.tap.wait <= 3 && a.tap.hits >= 1 && a.full.hits >= a.tap.hits && a.none.hits === 0) || shown(a.tap) !== '1111' || shown(a.none) !== '1111' || a.tap.stop !== F.hitStopMin || a.full.stop !== F.hitStopMax || a.none.stop
      || shown(b.tap) !== '0000' || b.tap.stop || b.tap.hits !== a.tap.hits || b.full.hits !== b.tap.hits || a.down.length !== 3 || out.some((o) => o.down.some((t) => t.endsWith('!') || Number(t.split(' ')[1]) >= 20) || o.swap.join() !== 'sword,1,0');
    if (bad) errors.push(`PBI-30a1 雷撃 ${JSON.stringify(out)}`);
    // PBI-30b: 連鎖。半径の外の 3 体目（一番近い敵から 2.5m）へ 1 段だけ飛び、稲妻が見える。敵なしと swWeapon=0 では出ない（stop は連鎖の止めを除いた値）
    const links = out.map((o) => [o.tap, o.full, o.none].map((x) => `${x.chain}${x.arcs ? '見' : ''}`).join()).join('/');
    if (links !== '1見,1見,0/0,0,0') errors.push(`PBI-30b 雷撃の連鎖 ${links} ${JSON.stringify(out)}`);
    console.log(`smoke: PBI-30b 雷撃の連鎖（短押し,溜め切り,敵なし / OFF）: ${links}`);
    const steps = Math.round(TUNING.ENEMY_STUN.minTime * 60);
    if (Math.abs(a.stun.ticks - steps) > 1 || a.stun.moved > 1e-9 || a.stun.arcs < steps - 1 || a.stun.after < 0.1 || b.stun.ticks || b.stun.arcs || b.stun.after < 0.1) errors.push(`PBI-30a2 雷撃の硬直 ${JSON.stringify(out.map((o) => o.stun))}`);
    console.log(`smoke: PBI-30a2 雷撃の硬直: ${a.stun.ticks} tick（動いた ${a.stun.moved.toFixed(3)}m、解けた後 ${a.stun.after.toFixed(2)}m）、OFF ${b.stun.ticks} tick`);
    console.log(`smoke: PBI-30a1 雷撃: 離して ${a.tap.wait} tick、当たり 短押し ${a.tap.hits}・溜め切り ${a.full.hits}、止め ${a.tap.stop}/${a.full.stop}、倒すまで ${a.down.join('・')}、OFF の見た目 ${shown(b.tap)}`);
    await p.close();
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
console.log('smoke: OK (0 errors) -> screenshots/smoke.png, screenshots/smoke-layers-on.png, screenshots/smoke-shake.png, screenshots/smoke-camera-zoom.png, screenshots/smoke-ai-attack.png, screenshots/smoke-player-hurt.png, screenshots/smoke-defense-390.png, screenshots/smoke-just-evade.png, screenshots/smoke-damage-numbers.png, screenshots/smoke-damage-mobile.png, screenshots/smoke-combo.png, screenshots/smoke-combo-mobile.png, screenshots/smoke-weapon-pc.png, screenshots/smoke-weapon-trail.png, screenshots/smoke-weapon-mobile.png, screenshots/smoke-spear-thrust.png, screenshots/smoke-spear-thrust-mobile.png, screenshots/smoke-hammer.png, screenshots/smoke-hammer-charge.png, screenshots/smoke-hammer-mobile.png, screenshots/smoke-hammer-shockwave.png, screenshots/smoke-hammer-shockwave-mobile.png, screenshots/smoke-hammer-slam-390.png, screenshots/smoke-hammer-slamfx-on-390.png, screenshots/smoke-hammer-slamfx-off-390.png, screenshots/smoke-twin.png, screenshots/smoke-twin-hits.png, screenshots/smoke-layers-pc-540.png, screenshots/smoke-hit-streak.png, screenshots/smoke-compare-b-390.png, screenshots/smoke-compare-split-390.png');
console.log(totalsLine());
console.log(elapsedLine());
