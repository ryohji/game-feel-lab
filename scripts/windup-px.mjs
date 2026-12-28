// 予備動作がゲームの画面でどれだけ見えるかを測る（PBI-74f）: node scripts/windup-px.mjs [dist/index.html] [--shots=<一覧の画像.png>] [--pairs] [--json=<file>] [--at=<予兆の進み。既定 0.5 = 中間>]
// 測り方（3 体格 × 4 系統 × 2 画面。どの体格にも 4 系統の武器を持たせる）:
//   敵は 4 方向（画面の右・奥・左・手前）からプレイヤーへ歩いてきて、3.5m で予兆に入る（的だけを敵の 1.3m 前の点に替えるので、状態・時間・姿勢はゲームのまま）
//   基準 = 接近の最後の tick。中間 = 予兆（telegraph）の時間のちょうど半分の tick（溜めの windup は含まない）。終わり = 予兆の最後の tick
//   (1) 武器の先（二刀は 2 本とも）と両手のうち、画面で一番動いた点の移動量 px ÷ 接近中の体（武器なし）の画面の高さ px
//   (2) 体 + 武器の輪郭どうしで重ならない画素 ÷ どちらかに入る画素（1 − 共通 / 合併）。画素は 4 倍の細かさで三角形を塗って数える（色・遮り・地面は関係しない）
//   表の値は 4 方向の中央値（2 番目と 3 番目の平均）と、かっこ内に 4 方向の最小。歩き = 接近どうしで歩きの半歩ずれを比べた (2)（姿勢を変えなくても出る値）
//   合格の仮値: 中央値で (1) 0.35 以上かつ (2) 30% 以上
//   関節 = 腰・胸・両上腕の骨（体の向きから見た角度）で、接近と中間の差の最大。食い込み = 予兆の全 tick と続く 6 tick で、頭の頂点が武器の箱へ入った深さの最大 (m)（0 = 重ならない）。手と柄 = 予兆の全 tick で、主の手/添える手と握る所の距離の最大
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (k) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const AT = Number(arg('at') ?? 0.5); // 中間の代わりに測る予兆の進み
const PASS = { move: 0.35, area: 0.3 };
const SIZES = [[960, 540], [390, 844]];
const BODIES = { small: '小', medium: '中', large: '大' };
const FAMILIES = { sweep: '横薙ぎ', thrust: '突き', slam: '叩きつけ', spin: '一周' };
const errors = [];

const setup = (AT) => {
  const A = window.__ai; const E = window.__enemies; const P = window.__player; const cam = window.__camera; const D = 180 / Math.PI;
  window.__hurt.hit = () => false;
  const byId = Object.fromEntries(E.slice(0, 3).map((e) => { const w = A.firstSwing(A.states.get(e.id)).weapon; return [w.id, w]; }));
  // 槍は敵のふだんの武器にないので、プレイヤーに持たせて（URL の weapon=spear）1 回振り、武器定義を借りる
  const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'Space', bubbles: true })); const tick = (n) => { while (n-- > 0) window.__smokeRaf(() => {}); };
  key('keydown'); tick(3); key('keyup'); tick(90);
  const weapons = { sweep: byId.sword, slam: byId.hammer, spin: byId.twin, thrust: window.__combat.weapon };
  if (weapons.thrust.id !== 'spear' || !weapons.sweep || !weapons.slam || !weapons.spin) throw new Error('4 系統の武器がそろわない');
  const Swing = A.firstSwing(A.states.get(E[0].id)).constructor;
  let family = 'sweep';
  A.firstSwing = (s) => new Swing(weapons[family], true, 0, A.hooks.tuned?.(s.enemy) ?? null);
  A.paint = () => {}; // 予兆の色を消す
  const v = P.position.clone(); const step = () => window.__smokeRaf(() => {});
  const px = (p) => { p.project(cam); return [((p.x + 1) / 2) * innerWidth, ((1 - p.y) / 2) * innerHeight]; };
  const SS = 4; const W = innerWidth * SS; const H = innerHeight * SS;
  const fill = (mask, a, b, c) => {
    const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]) * SS)); const x1 = Math.min(W - 1, Math.ceil(Math.max(a[0], b[0], c[0]) * SS));
    const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]) * SS)); const y1 = Math.min(H - 1, Math.ceil(Math.max(a[1], b[1], c[1]) * SS));
    const e = (p, q, x, y) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = (x + 0.5) / SS; const Y = (y + 0.5) / SS; const i = e(a, b, X, Y); const j = e(b, c, X, Y); const k = e(c, a, X, Y);
      if ((i >= 0 && j >= 0 && k >= 0) || (i <= 0 && j <= 0 && k <= 0)) mask.add(y * W + x);
    }
  };
  const draw = (mesh, mask, box) => {
    const n = mesh.geometry.getAttribute('position').count; const pts = [];
    for (let i = 0; i < n; i++) { const q = px(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld)); pts.push(q); if (box) { box[0] = Math.min(box[0], q[1]); box[1] = Math.max(box[1], q[1]); } }
    const ix = mesh.geometry.index.array;
    for (let i = 0; i < ix.length; i += 3) fill(mask, pts[ix[i]], pts[ix[i + 1]], pts[ix[i + 2]]);
  };
  const local = P.root.quaternion.clone(); const rotOf = (o) => { o.matrixWorld.decompose(v, local, v.clone()); return local.clone(); };
  const blades = (e) => { const m = A.states.get(e.id).view.mesh; return [m, ...m.children.filter((c) => c.name === 'twin')]; };
  /** 今の姿を、位置 at に置いたつもりで写し取る */
  const snap = (e, at) => {
    const keep = e.root.position.clone(); if (at) e.root.position.copy(at);
    e.body.refresh(); e.root.updateMatrixWorld(true); cam.updateMatrixWorld();
    const r = e.body.rig; const mask = new Set(); const box = [Infinity, -Infinity];
    draw(r.mesh, mask, box); const w = A.states.get(e.id).view.mesh; w.traverse((o) => { if (o.isMesh) draw(o, mask); });
    const points = [...blades(e).map((m) => { const g = m.geometry.parameters; return px(v.set(g.width / 2, 0, 0).applyMatrix4(m.matrixWorld)); }),
      ...['R', 'L'].map((s) => px(v.set(0, -r.hand, 0).applyMatrix4(r.bones.get(`fore${s}`).matrixWorld)))];
    const inv = rotOf(r.group).invert(); const rots = ['hips', 'chest', 'armR', 'armL'].map((n) => inv.clone().multiply(rotOf(r.bones.get(n))));
    const mid = px(e.root.position.clone().setY(e.root.position.y + (window.__enemyBody(E.indexOf(e)).length) / 1.2));
    e.root.position.copy(keep); e.root.updateMatrixWorld(true);
    return { mask, tall: box[1] - box[0], points, rots, mid };
  };
  /** 頭の頂点が武器の箱へ入った深さの最大 */
  const sink = (e) => {
    e.body.refresh(); e.root.updateMatrixWorld(true);
    const { mesh } = e.body.rig; const skin = mesh.geometry.getAttribute('skinIndex'); const head = mesh.skeleton.bones.findIndex((b) => b.name === 'head'); let deep = 0;
    const boxes = []; A.states.get(e.id).view.mesh.traverse((o) => { if (o.isMesh) boxes.push([o.matrixWorld.clone().invert(), o.geometry.parameters]); });
    for (let i = 0; i < skin.count; i++) if (skin.getX(i) === head) {
      const p = mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).clone();
      for (const [m, g] of boxes) { const q = p.clone().applyMatrix4(m); deep = Math.max(deep, Math.min(g.width / 2 - Math.abs(q.x), g.height / 2 - Math.abs(q.y), g.depth / 2 - Math.abs(q.z))); }
    }
    return deep;
  };
  const cmp = (a, b) => {
    let both = 0; for (const i of a.mask) if (b.mask.has(i)) both++;
    const n = a.points.length === b.points.length ? a.points.map((p, i) => [p, b.points[i]]) : [[a.points[0], b.points[0]], [a.points.at(-2), b.points.at(-2)], [a.points.at(-1), b.points.at(-1)]];
    return { px: Math.max(...n.map(([p, q]) => Math.hypot(p[0] - q[0], p[1] - q[1]))), area: 1 - both / (a.mask.size + b.mask.size - both),
      turn: Math.max(...a.rots.map((q, i) => q.angleTo(b.rots[i]))) * D };
  };
  const seen = {};
  /** 1 組を最初から動かして測る。stop = 'approach' | 'mid' なら、その瞬間で止めて画面に残す */
  window.__windup = (size, fam, dir, stop) => {
    family = fam; const idx = E.findIndex((e, i) => window.__enemyBody(i).size === size); const e = E[idx]; const s = A.states.get(e.id);
    const o = P.position; const c = Math.cos((dir * Math.PI) / 2); const n = Math.sin((dir * Math.PI) / 2); const spot = (d) => e.root.position.clone().set(o.x + c * d, 0, o.z - n * d);
    let goal = o; A.target = (x) => (x === e ? { position: goal, body: 0 } : null);
    E.forEach((x, i) => { if (x !== e) x.root.position.set(o.x + 60 + i * 5, 0, o.z + 60); });
    A.enter(s, 'idle'); e.root.position.copy(spot(5)); s.wait = 0;
    const at = spot(3.5); const walk = [];
    for (let i = 0; i < 300 && e.root.position.distanceTo(o) > 3.5; i++) { step(); if (s.state === 'approach') walk.push([e.body.motion.phase, snapLite(e)]); }
    const base = snap(e, at); if (stop === 'approach') return base.mid;
    // 歩きの半歩ずれ（位相が π 離れた tick）との差
    const ph = walk.at(-1)[0]; const half = walk.map(([p]) => Math.abs(Math.abs(Math.atan2(Math.sin(p - ph), Math.cos(p - ph))) - Math.PI)); const pose = walk[half.indexOf(Math.min(...half))][1];
    const now = snapLite(e); pose(); const other = snapPosed(e, at); now();
    e.root.position.copy(at); goal = spot(3.5 - 1.3);
    const w0 = []; let mid = null; let deep = 0; let grab = [0, 0]; let after = 0; let tele = 0;
    for (let i = 0; i < 200; i++) {
      step(); if (s.state !== 'telegraph') { if (s.state !== 'attack' || after++ >= 6) break; deep = Math.max(deep, sink(e)); continue; }
      tele ||= s.swing.tuned?.telegraphTime ?? 0.8; deep = Math.max(deep, sink(e)); grab = e.body.motion.handGap(e.body.rig).map((x, k) => Math.max(x, grab[k]));
      e.root.updateMatrixWorld(true); const q = e.body.rig.bones.get('chest').matrixWorld.elements; const y = Math.atan2(-q[2], q[0]) - s.facing; w0.push(Math.atan2(Math.sin(y), Math.cos(y)) * D);
      if (!mid && s.t >= tele * AT - 1e-6) { mid = snap(e); if (stop === 'mid') return mid.mid; }
    }
    A.target = () => null;
    seen[`${size} ${fam} ${dir}`] = mid;
    const r = cmp(base, mid);
    return { tall: base.tall, ...r, walk: cmp(base, other).area, deep, grab, ticks: w0.length, chest: [0, 1, 2, 3, 4, 5, 6].map((k) => Math.round(w0[Math.round((k * (w0.length - 1)) / 6)])) };
  };
  // 歩きの姿だけを覚えて後で付け直す
  const snapLite = (e) => { e.body.refresh(); const list = [...e.body.rig.bones.values()].map((b) => [b, b.quaternion.clone(), b.position.clone()]); return () => list.forEach(([b, q, p]) => { b.quaternion.copy(q); b.position.copy(p); }); };
  const snapPosed = (e, at) => { const f = e.body.refresh; e.body.refresh = () => {}; const r = snap(e, at); e.body.refresh = f; return r; };
  window.__windupPair = (size, a, b, dir) => cmp(seen[`${size} ${a} ${dir}`], seen[`${size} ${b} ${dir}`]);
};

const mid2 = (a) => { const s = [...a].sort((x, y) => x - y); return (s[1] + s[2]) / 2; };
const pct = (x) => `${(x * 100).toFixed(0)}%`;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async ([width, height]) => {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=0&weapon=spear`);
  await page.evaluate(() => new Promise((r) => { let n = 5; const f = () => (n-- ? window.__smokeRaf(f) : r()); f(); }));
  await page.evaluate(setup, AT);
  return page;
};
const out = {};
try {
  for (const size of SIZES) {
    const page = await open(size); const name = size.join('x');
    console.log(`== ${name}（接近 → 予兆の中間。4 方向の中央値（最小））`);
    for (const [b, bl] of Object.entries(BODIES)) for (const [f, fl] of Object.entries(FAMILIES)) {
      const r = []; for (let d = 0; d < 4; d++) r.push(await page.evaluate((a) => window.__windup(...a), [b, f, d]));
      const move = r.map((x) => x.px / x.tall); const area = r.map((x) => x.area);
      const ok = mid2(move) >= PASS.move && mid2(area) >= PASS.area;
      out[`${name} ${b} ${f}`] = { move, area };
      console.log(`${ok ? '○' : '×'} ${bl} ${fl}: (1) ${mid2(r.map((x) => x.px)).toFixed(0)}px = ${mid2(move).toFixed(2)} 倍（${Math.min(...move).toFixed(2)}） (2) ${pct(mid2(area))}（${pct(Math.min(...area))}） 歩き ${pct(mid2(r.map((x) => x.walk)))} 体 ${mid2(r.map((x) => x.tall)).toFixed(0)}px 関節 ${Math.min(...r.map((x) => x.turn)).toFixed(0)}° 食い込み ${Math.max(...r.map((x) => x.deep)).toFixed(3)}m 手と柄 ${[0, 1].map((k) => Math.max(...r.map((x) => x.grab[k])).toFixed(2)).join('/')}m 胸 ${r[0].chest.join('→')}°（${r[0].ticks}t）`);
    }
    if (process.argv.includes('--pairs')) {
      const F = Object.keys(FAMILIES);
      for (const [b, bl] of Object.entries(BODIES)) {
        const row = [];
        for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
          const r = []; for (let d = 0; d < 4; d++) r.push(await page.evaluate((a) => window.__windupPair(...a), [b, F[i], F[j], d]));
          const tall = await page.evaluate((a) => window.__windup(...a).tall, [b, F[i], 0]);
          row.push(`${FAMILIES[F[i]]}/${FAMILIES[F[j]]} ${(mid2(r.map((x) => x.px)) / tall).toFixed(2)} 倍 ${pct(mid2(r.map((x) => x.area)))} 関節 ${Math.min(...r.map((x) => x.turn)).toFixed(0)}°`);
        }
        console.log(`系統どうし（中間） ${bl}: ${row.join(' / ')}`);
      }
    }
    await page.close();
  }
  const shots = arg('shots');
  if (shots) {
    // 一覧: 画面ごとに 3 体格 × 4 系統の「接近 | 中間」。敵は画面の右（プレイヤーは左）。ゲームの描画をそのまま切り抜き 2 倍に拡大（色だけ消してある）
    const cells = [];
    for (const size of SIZES) {
      const page = await open(size); const [cw, ch] = size[0] > 500 ? [150, 120] : [110, 90];
      for (const b of Object.keys(BODIES)) for (const f of Object.keys(FAMILIES)) for (const stop of ['approach', 'mid']) {
        const [x, y] = await page.evaluate((a) => window.__windup(...a), [b, f, size[0] > 500 ? 0 : 1, stop]);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        const clip = { x: Math.max(0, Math.min(size[0] - cw, x - cw / 2)), y: Math.max(0, y - ch / 2), width: cw, height: ch };
        cells.push({ size: size.join('x'), b, f, stop, w: cw * 2, h: ch * 2, src: `data:image/png;base64,${(await page.screenshot({ clip })).toString('base64')}` });
      }
      await page.close();
    }
    const page = await browser.newPage({ viewport: { width: 2480, height: 1000 } });
    const html = SIZES.map((s) => { const k = s.join('x'); return `<h3>${k}（左 = 接近、右 = 予兆の中間。2 倍に拡大、予兆の色なし。敵は${s[0] > 500 ? '右' : '奥'}）</h3>` + Object.keys(BODIES).map((b) => `<div class=r>${Object.keys(FAMILIES).map((f) => `<div class=c><p>${b} ${f}</p>${cells.filter((c) => c.size === k && c.b === b && c.f === f).map((c) => `<img width=${c.w} height=${c.h} src="${c.src}">`).join('')}</div>`).join('')}</div>`).join(''); }).join('');
    await page.setContent(`<style>body{margin:8px;background:#111;color:#eee;font:14px sans-serif}.r{display:flex;gap:8px}p{margin:2px}img{margin-right:2px;image-rendering:pixelated}h3{margin:6px 0}</style>${html}`);
    await page.screenshot({ path: resolve(shots), fullPage: true }); await page.close();
    console.log(`一覧 ${resolve(shots)}`);
  }
  if (arg('json')) writeFileSync(arg('json'), JSON.stringify(out));
} finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.slice(0, 5).join('\n')}`); process.exit(1); }
