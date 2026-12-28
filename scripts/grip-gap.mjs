// 添える手と柄・弦の距離、頭と武器の距離を毎 tick 測る（PBI-74e1）: node scripts/grip-gap.mjs [dist/index.html] [--states] [--only=player|enemy] [--stage]
// 測り方（どれもワールド座標。体の骨・頭の頂点・武器のメッシュから測り、体の側が狙った点は使わない）:
//   手 = 前腕の骨から見た手の中心。添える手 = 両手持ちは武器のメッシュの柄の範囲 holds.off の一番近い点まで、弓は弦をつまむ点まで、二刀は 2 本目の刃のメッシュの柄まで
//   柄 = 添える手から柄の中心線のどこか一番近い点まで（holds.off の範囲を変えても比べられる値。両手持ちだけ）。主 = 主の手から握り位置まで
//   頭 = 頭の骨に付く頂点と、頭の面を細かく分けた点（辺の 1/4 ごと）から、武器の箱（柄・槌・2 本目の刃）までの最小距離（0 = 中に入っている）
//   敵: 3 体格 × 4 系統（どの体格にも 4 系統の武器を持たせる）。5m 先から近づき、予兆 → 攻撃 → 硬直を 3 回。武器が見えている全 tick
//   プレイヤー: 両手持ちの武器（槍は止まった所からの突撃も）。止まって / 走りながら / 振りの途中で跳ぶ、短押し 3 回・長押し（溜め切り）・その後 60 tick
//   --stage = 平らな床でなく起伏の斜面 SLOPES の順に立って測る（PBI-75b3。坂で持ち上げた柄から手が離れないか）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const LIMIT = 0.15;
const errors = [];
const STAGE = process.argv.includes('--stage');
const SLOPES = [[2.5, -4], [2, -0.5], [-1, 2], [2.5, 2]];

const setup = (slopes) => {
  const spot = (k) => (slopes ? slopes[k % slopes.length] : [0, 0]);
  const P = window.__player; const E = window.__enemies; const v = P.position.clone(); const g = v.clone();
  const inBox = (p, inv, b) => { const q = p.clone().applyMatrix4(inv); const d = [Math.abs(q.x) - b.width / 2, Math.abs(q.y) - b.height / 2, Math.abs(q.z) - b.depth / 2]; return [Math.hypot(...d.map((x) => Math.max(0, x))), Math.max(0, -Math.max(...d))]; };
  const cache = new Map();
  /** 頭だけの面（頂点の番号 3 つ組） */
  const headFaces = (rig) => {
    if (!cache.has(rig)) {
      const { mesh } = rig; const skin = mesh.geometry.getAttribute('skinIndex'); const head = mesh.skeleton.bones.findIndex((b) => b.name === 'head'); const ix = mesh.geometry.index.array; const out = [];
      for (let i = 0; i < ix.length; i += 3) if (skin.getX(ix[i]) === head) out.push([ix[i], ix[i + 1], ix[i + 2]]);
      cache.set(rig, out);
    }
    return cache.get(rig);
  };
  const toSegment = (p, m, from, to) => { const a = v.set(from, 0, 0).applyMatrix4(m).clone(); const b = v.set(to, 0, 0).applyMatrix4(m).clone().sub(a); const t = Math.max(0, Math.min(1, p.clone().sub(a).dot(b) / b.lengthSq())); return p.distanceTo(a.addScaledVector(b, t)); };
  /** 今の 1 tick を測る。w = 武器のメッシュ */
  window.__grip = (body, root, w, id) => {
    body.refresh(); root.updateMatrixWorld(true);
    const { rig } = body; const spec = body.motion.action.a.holds[id];
    const hand = (s) => v.set(0, -rig.hand, 0).applyMatrix4(rig.bones.get(`fore${s}`).matrixWorld).clone();
    const len = w.geometry.parameters.width; const off = hand(spec.main === 'R' ? 'L' : 'R'); let gap = null; let shaft = null;
    const bow = window.__bowFx.shape;
    if (spec.off === 'string') gap = off.distanceTo(g.set(window.__bowFx.nockX, 0, 0).applyMatrix4(bow.matrixWorld));
    else if (spec.off === 'twin') { const t = w.children.find((c) => c.name === 'twin'); gap = off.distanceTo(g.set(-len / 2 + spec.grip, 0, 0).applyMatrix4(t.matrixWorld)); }
    else if (spec.off) { gap = toSegment(off, w.matrixWorld, -len / 2 + spec.off[0], -len / 2 + spec.off[1]); const h = w.children.find((c) => c.name === 'head'); shaft = toSegment(off, w.matrixWorld, -len / 2, len / 2 - (h ? h.geometry.parameters.width : 0)); }
    const main = spec.off === 'string' ? hand(spec.main).distanceTo(g.set(0, 0, 0).applyMatrix4(bow.matrixWorld)) : hand(spec.main).distanceTo(g.set(-len / 2 + spec.grip, 0, 0).applyMatrix4(w.matrixWorld));
    const boxes = []; w.traverse((o) => { if (o.isMesh && o.visible && o.geometry.parameters?.depth) boxes.push([o.matrixWorld.clone().invert(), o.geometry.parameters]); });
    const at = new Map(); const point = (i) => { if (!at.has(i)) at.set(i, rig.mesh.getVertexPosition(i, v).applyMatrix4(rig.mesh.matrixWorld).clone()); return at.get(i); };
    let head = Infinity; let deep = 0; let face = Infinity;
    if (spec.off !== 'string') {
      const faces = headFaces(rig); for (const f of faces) f.forEach(point);
      for (const p of at.values()) for (const [m, b] of boxes) { const [d, s] = inBox(p, m, b); head = Math.min(head, d); deep = Math.max(deep, s); }
      face = head;
      if (head < 0.3) for (const [a, b, c] of faces) for (let i = 0; i <= 4; i++) for (let j = 0; i + j <= 4; j++) {
        const p = point(a).clone().multiplyScalar(i / 4).addScaledVector(point(b), j / 4).addScaledVector(point(c), (4 - i - j) / 4);
        for (const [m, x] of boxes) face = Math.min(face, inBox(p, m, x)[0]);
      }
    }
    return [gap, shaft, main, head, deep, face];
  };
  const step = (n, f) => { while (n-- > 0) { window.__smokeRaf(() => {}); f?.(); } };
  window.__gripEnemies = () => {
    const A = window.__ai; window.__hurt.hit = () => false; const out = [];
    const byId = Object.fromEntries(E.slice(0, 3).map((e) => { const w = A.firstSwing(A.states.get(e.id)).weapon; return [w.id, w]; }));
    const key = (t) => window.dispatchEvent(new KeyboardEvent(t, { code: 'Space', bubbles: true })); key('keydown'); step(3); key('keyup'); step(90);
    const weapons = { sweep: byId.sword, thrust: window.__combat.weapon, slam: byId.hammer, spin: byId.twin };
    if (weapons.thrust.id !== 'spear') throw new Error('槍がない');
    const Swing = A.firstSwing(A.states.get(E[0].id)).constructor; let family; let turn = 0;
    A.firstSwing = (s) => new Swing(weapons[family], true, 0, A.hooks.tuned?.(s.enemy) ?? null);
    for (const size of ['small', 'medium', 'large']) for (family of Object.keys(weapons)) {
      if (slopes) { const [x, z] = spot(turn++); P.position.set(x, 0, z); window.__jump.snap(); }
      const i = E.findIndex((_, k) => window.__enemyBody(k).size === size); const e = E[i]; const s = A.states.get(e.id); const o = P.position;
      A.target = (x) => (x === e ? { position: o, body: 0 } : null);
      E.forEach((x, k) => { if (x !== e) x.root.position.set(o.x + 60 + k * 5, 0, o.z + 60); });
      A.enter(s, 'idle'); s.attacks = 0; s.link = null; e.root.position.set(o.x + 5, 0, o.z); window.__stage.settleEnemies(); s.wait = 0; const rows = [];
      for (let n = 0; n < 900 && !(s.attacks >= 3 && s.state === 'idle' && s.wait - s.t < 0.05); n++) { step(1); if (s.view.visible) rows.push([s.state === 'attack' && s.t < (s.swing?.step.motion.windup ?? 0) ? 'windup' : s.state, ...window.__grip(e.body, e.root, s.view.mesh, s.view.held.id)]); }
      A.target = () => null; out.push([`敵 ${size} ${weapons[family].id}`, rows]);
    }
    return out;
  };
  window.__gripPlayer = (id) => {
    const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true })); const out = [];
    for (const mode of ['止', '走', '跳']) {
      const rows = []; E.forEach((e, i) => e.root.position.set(60 + i * 3, 0, 60)); P.position.set(0, 0, 0);
      const S = window.__spearChargeFx?.stance;
      const watch = () => { if (S?.visible) { const w = S.getObjectByProperty('isMesh', true); rows.push(['dash', ...window.__grip(P.body, P.root, w, 'spear')]); } else if (P.swordPivot.visible) rows.push([window.__combat.isCharging ? 'charge' : 'swing', ...window.__grip(P.body, P.root, P.sword, id)]); };
      ['KeyD', 'KeyW', 'KeyA', 'KeyS'].forEach((dir, k) => {
        if (slopes) { const [x, z] = spot(k); P.position.set(x, 0, z); window.__jump.snap(); }
        if (mode === '走') key(dir, true); step(mode === '走' ? 12 : 1);
        for (const hold of k % 2 ? [50] : [3, 3, 3]) {
          key('Space', true); step(hold, watch); if (mode === '跳') { key('KeyF', true); step(3, watch); key('KeyF', false); } key('Space', false); step(hold > 3 ? 70 : 14, watch);
        }
        if (id === 'spear' && mode === '止') { step(60, watch); key('KeyK', true); step(60, watch); key('KeyK', false); }
        step(60, watch); if (mode === '走') key(dir, false);
      });
      step(60, watch); out.push([`自 ${id} ${mode}`, rows]);
    }
    return out;
  };
};

const med = (a) => { const s = [...a].sort((x, y) => x - y); return s[s.length >> 1]; };
const f3 = (x) => (Number.isFinite(x) ? x.toFixed(3) : '-');
const line = (name, rows) => {
  const col = (k) => rows.map((r) => r[k]).filter((x) => x !== null); const gap = col(1); const shaft = col(2);
  const over = gap.filter((x) => x > LIMIT).length;
  return `${name}（${rows.length}t）: ${gap.length ? `添える手 最大 ${f3(Math.max(...gap))} 中央 ${f3(med(gap))} ${LIMIT}超 ${over}t${shaft.length ? ` 柄 最大 ${f3(Math.max(...shaft))}` : ''}` : '片手'} / 主 最大 ${f3(Math.max(...col(3)))} / 頭 最小 ${f3(Math.min(...col(4)))}（0 が ${col(4).filter((x) => x === 0).length}t 深さ ${f3(Math.max(...col(5)))}）面 ${f3(Math.min(...col(6)))}（0 が ${col(6).filter((x) => x === 0).length}t）`;
};
const show = (list) => {
  for (const [name, rows] of list) {
    if (!rows.length) { errors.push(`${name}: 0 tick`); continue; }
    console.log(line(name, rows));
    if (process.argv.includes('--states')) for (const s of new Set(rows.map((r) => r[0]))) console.log('   ' + line(s, rows.filter((r) => r[0] === s)));
  }
};
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (weapon, more = '') => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=${STAGE ? 1 : 0}&weapon=${weapon}${more}`);
  await page.evaluate(() => new Promise((r) => { let n = 5; const f = () => (n-- ? window.__smokeRaf(f) : r()); f(); }));
  await page.evaluate(setup, STAGE ? SLOPES : null);
  return page;
};
try {
  if (only !== 'player') { const p = await open('spear'); show(await p.evaluate(() => window.__gripEnemies())); await p.close(); }
  if (only !== 'enemy') for (const w of ['spear', 'hammer', 'laser', 'bow', 'greatsword', 'twin']) { const p = await open(w, '&enemyAI=0'); show(await p.evaluate((id) => window.__gripPlayer(id), w)); await p.close(); }
} finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.slice(0, 5).join('\n')}`); process.exit(1); }
