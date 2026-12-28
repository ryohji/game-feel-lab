// 起伏の上で、地面を狙う突撃・影・カメラの注視点が地面に合っているかを測る（PBI-75a2）: node scripts/stage-aim.mjs [dist/index.html] [--shots=<前置き>]
// 地面 = 描いている地形のメッシュの面（高さの式は使わない）。
//   狙い: 槍・大剣 × 俯瞰・寄り。画面の点（クリック位置）を格子で選び、その点の視線がメッシュに当たる所を正解とし、右クリック長押しで出た突撃の向き・予定距離・実際の到達点と比べる
//   影: ジャンプ・縦叩きつけの頭（ハンマー・大剣）・打ち上げた敵。毎 tick、影の全頂点と真下のメッシュの差（負 = 埋まる）
//   注視点: 歩き・ジャンプの毎 tick と止まった後の、注視点の高さ − 足元の地面の高さ。カメラと真下の地面の差の最小も出す
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const shots = process.argv.find((a) => a.startsWith('--shots='))?.slice(8);
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });

const setup = () => {
  const P = window.__player; const E = window.__enemies; const C = window.__camera; const H = window.__stage.height;
  let scene = P.root; while (scene.parent) scene = scene.parent;
  const at = scene.getObjectByName('terrain').geometry.getAttribute('position'); const N = Math.sqrt(at.count / 6); const L = -at.getX(0); const cell = (2 * L) / N;
  /** 描いた面の高さ */
  const face = (x, z) => {
    const ix = Math.min(N - 1, Math.max(0, Math.floor((x + L) / cell))); const iz = Math.min(N - 1, Math.max(0, Math.floor((z + L) / cell)));
    const u = (x + L) / cell - ix; const w = (z + L) / cell - iz; const i = (iz * N + ix) * 6;
    // 1 マス = 三角形 (奥左, 手前左, 奥右) と (手前左, 手前右, 奥右)
    return u + w <= 1 ? at.getY(i) * (1 - u - w) + at.getY(i + 1) * w + at.getY(i + 2) * u : at.getY(i + 4) * (u + w - 1) + at.getY(i + 3) * (1 - u) + at.getY(i + 5) * (1 - w);
  };
  const step = (n, each) => new Promise((res) => { const g = () => { each?.(); if (n-- > 0) window.__smokeRaf(g); else res(); }; g(); });
  const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, shiftKey, bubbles: true }));
  if (window.__ai.enabled) window.__ai.toggle();
  const park = () => E.forEach((e, i) => { e.root.position.set(-20 + i * 2, 0, -20); e.root.position.y = H(e.root.position.x, -20); });
  const put = async (x, z) => { P.position.set(x, H(x, z), z); P.facing = 0; await step(150); };
  const canvas = document.querySelector('canvas');
  /** 画面の点 → 描いた面の点（刻み 2cm → 二分） */
  const truth = (sx, sy) => {
    const r = canvas.getBoundingClientRect(); C.updateMatrixWorld();
    const o = C.position.clone(); const d = o.clone().set(((sx - r.left) / r.width) * 2 - 1, -((sy - r.top) / r.height) * 2 + 1, 0.5).unproject(C).sub(o).normalize();
    const above = (t) => o.y + d.y * t > face(o.x + d.x * t, o.z + d.z * t);
    for (let t = 0; t < 40; t += 0.02) if (!above(t + 0.02)) { let a = t; let b = t + 0.02; for (let i = 0; i < 20; i++) { const m = (a + b) / 2; if (above(m)) a = m; else b = m; } return o.clone().addScaledVector(d, b); }
    return null;
  };
  const point = (type, x, y) => canvas.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: 'mouse', button: 2, buttons: 2, clientX: x, clientY: y, bubbles: true, cancelable: true }));
  Object.assign(window, { __sa: { P, E, C, H, face, step, key, park, put, truth, point, canvas } });
};

const open = async (weapon, view) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1&weapon=${weapon}&cameraView=${view}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  await page.evaluate(setup);
  return page;
};

const aim = (id) => {
  const { P, step, park, put, truth, point, canvas, face } = window.__sa; const S = window[id];
  return (async () => {
    const out = []; const r = canvas.getBoundingClientRect(); park();
    for (const [x, z] of [[0, 0], [5, 2], [-5, 3], [8, 5], [0, 8], [-10, 0]]) for (const [u, v] of [[0.25, 0.3], [0.5, 0.25], [0.75, 0.3], [0.3, 0.6], [0.7, 0.6], [0.35, 0.8], [0.65, 0.8]]) {
      await put(x, z);
      const sx = r.left + r.width * u; const sy = r.top + r.height * v; const g = truth(sx, sy);
      if (!g) continue;
      const sx0 = P.position.x; const sz0 = P.position.z; const dx = g.x - sx0; const dz = g.z - sz0; const len = Math.hypot(dx, dz);
      if (len < 1 || len > 5.9) continue; // 距離の下限・上限で切られる点は除く
      const n = S.charges; point('pointerdown', sx, sy);
      for (let i = 0; i < 60 && S.charges === n; i++) await step(1);
      const planned = S.planned; const a = S.angle;
      for (let i = 0; i < 200 && S.charging; i++) await step(1);
      point('pointerup', sx, sy);
      const t = Math.atan2(-dz, dx); const da = Math.abs(Math.atan2(Math.sin(a - t), Math.cos(a - t))) * 180 / Math.PI;
      out.push({ from: [x, z], to: [g.x, g.z], h: face(g.x, g.z), rise: g.y - face(sx0, sz0), len, planned, da, dd: Math.abs(planned - len), end: Math.hypot(P.position.x - g.x, P.position.z - g.z), fired: S.charges - n });
      await step(60);
    }
    return out;
  })();
};

const shadows = (weapon) => {
  const { P, E, H, face, step, key, park, put } = window.__sa; const J = window.__jump; const F = window.__slamFx; const X = window.__greatswordChargeFx; const v = P.position.clone();
  const acc = {};
  const eat = (name, m) => {
    if (!m.visible) return;
    m.updateMatrixWorld(true); const g = m.geometry.getAttribute('position'); const s = acc[name] ??= { ticks: 0, lo: Infinity, hi: -Infinity, ground: 0 }; s.ticks++;
    for (let i = 0; i < g.count; i++) { v.fromBufferAttribute(g, i).applyMatrix4(m.matrixWorld); const d = v.y - face(v.x, v.z); s.lo = Math.min(s.lo, d); s.hi = Math.max(s.hi, d); s.ground = Math.max(s.ground, face(v.x, v.z)); }
  };
  const watch = () => { eat('ジャンプ', J.shadow); eat(`縦叩きつけの頭 ${weapon}`, F.shadow); for (const m of X.marks) eat('打ち上げた敵', m.shadow); };
  return (async () => {
    for (const [x, z] of [[5, 2], [-5, 3], [6, -1], [-7, -2], [3, 6], [8, 5]]) {
      park(); await put(x, z);
      key('KeyF', true); await step(8, watch); key('KeyF', false); key('KeyD', true); await step(50, watch); key('KeyD', false); await step(20, watch);
      if (weapon === 'spear') continue;
      E.slice(0, 2).forEach((e, i) => { e.root.position.x = P.position.x + 1.6 + i; e.root.position.z = P.position.z; e.root.position.y = H(e.root.position.x, e.root.position.z); });
      P.facing = 0; key('Space', true); await step(3, watch); key('Space', false); await step(80, watch);
      if (weapon !== 'greatsword') continue;
      P.facing = 0; key('KeyK', true); await step(40, watch); key('KeyK', false); await step(160, watch);
    }
    return acc;
  })();
};

const focus = () => {
  const { P, C, face, step, key, park, put } = window.__sa; const V = window.__cameraView; const rows = [];
  return (async () => {
    park(); let move = 0; let clear = Infinity; let bob = 0;
    const look = () => V.focusPoint?.[1] ?? 0; // 前の版は 0 固定
    const watch = () => { const p = P.position; clear = Math.min(clear, C.position.y - face(C.position.x, C.position.z)); move = Math.max(move, Math.abs(look() - face(p.x, p.z))); };
    for (const [x, z] of [[0, 0], [5, 2], [-5, 3], [6, -1], [-7, -2], [3, 6], [8, 5]]) { await put(x, z); watch(); rows.push([x, z, face(x, z), look(), look() - face(x, z)]); }
    const still = Math.max(...rows.map((r) => Math.abs(r[4]))); move = 0;
    await put(0, 0);
    for (const k of ['KeyD', 'KeyW', 'KeyA', 'KeyS', 'KeyD']) { key(k, true); await step(120, watch); key(k, false); }
    await put(8, 5); const y = look(); key('KeyF', true); await step(60, () => { bob = Math.max(bob, Math.abs(look() - y)); }); key('KeyF', false);
    return { rows, still, move, clear, bob };
  })();
};
const f = (x, n = 3) => x.toFixed(n);

for (const [weapon, id] of [['spear', '__spearCharge'], ['greatsword', '__greatswordCharge']]) for (const view of ['overhead', 'close']) {
  const page = await open(weapon, view);
  const r = await page.evaluate(aim, id);
  console.log(`\n狙い ${weapon} ${view}: ${r.length} 点  最大の差 向き ${f(Math.max(...r.map((q) => q.da)), 2)}° 距離 ${f(Math.max(...r.map((q) => q.dd)))}m 到達点 ${f(Math.max(...r.map((q) => q.end)))}m  出なかった ${r.filter((q) => !q.fired).length}`);
  for (const q of r) console.log(`  足元 (${q.from}) → (${f(q.to[0], 1)}, ${f(q.to[1], 1)}) 高さ ${f(q.h, 2)} 高低差 ${f(q.rise, 2)}  向きの差 ${f(q.da, 2)}°  距離 ${f(q.len, 2)} → ${f(q.planned, 2)}`);
  if (shots && weapon === 'spear') { await page.evaluate(async () => { const { put } = window.__sa; await put(8, 5); }); await page.screenshot({ path: `${shots}-${view}.png` }); }
  await page.close();
}
for (const weapon of ['spear', 'greatsword', 'hammer']) {
  const page = await open(weapon, 'overhead');
  for (const [k, s] of Object.entries(await page.evaluate(shadows, weapon))) console.log(`影 ${weapon} / ${k}: ${s.ticks} tick  地面との差 ${f(s.lo)}〜${f(s.hi)}m（地面の高さ 最大 ${f(s.ground, 2)}m）`);
  await page.close();
}
for (const view of ['overhead', 'close']) {
  const page = await open('sword', view);
  const r = await page.evaluate(focus);
  console.log(`\n注視点 ${view}: 止まった時の差 最大 ${f(r.still)}m  歩き中 最大 ${f(r.move)}m  ジャンプ中の動き ${f(r.bob)}m  カメラと真下の地面 最小 ${f(r.clear, 2)}m`);
  for (const [x, z, h, y, d] of r.rows) console.log(`  (${x}, ${z}) 足元の地面 ${f(h, 2)}  注視点 ${f(y, 2)}  差 ${f(d)}`);
  await page.close();
}
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.slice(0, 3).join(' / ')}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
