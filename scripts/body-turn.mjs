// 体の向きの戻りと、敵の武器の 1 tick の飛びを測る（PBI-74e2）: node scripts/body-turn.mjs [dist/index.html] [--only=player|enemy] [--rows]
// 測り方（モデルの入れ物でなく、腰の骨の +X が床の上で向く角度をワールド行列から読む）:
//   プレイヤー: 9 武器 × 止まって / 走りながら / 振り終わりに逆へ走る / 振りの後に跳ぶ × 4 方向 × 短押し 1〜4 回・長押し。
//     n frame 目 = 武器をしまって（見えなくなって）から n 回目の tick の後。次に武器が出るか 40 frame まで。差 = 腰の向き − 体の向き（bodyFacing）
//     5° 以内まで = その後ずっと 5° 以下になる最初の n。回り = 腰（ワールド）が 1 tick に回った最大
//   敵: 3 体格 × 4 系統。予兆の最後の tick から攻撃の終わりまで（連撃の段と、その受付中を含む）の、武器の向き（床の上の角度）と腰の 1 tick の変化の最大
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { WEAPONS } from './play-input.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
const rowsOn = process.argv.includes('--rows');
const errors = [];

const setup = () => {
  const P = window.__player; const E = window.__enemies; const D = 180 / Math.PI;
  const wrap = (d) => Math.atan2(Math.sin(d), Math.cos(d)) * D;
  const yawOf = (o) => { const e = o.matrixWorld.elements; return Math.atan2(-e[2], e[0]); };
  const hipsOf = (body, root) => { body.refresh(); root.updateMatrixWorld(true); return yawOf(body.rig.bones.get('hips')); };
  const step = (n, f) => { while (n-- > 0) { window.__smokeRaf(() => {}); f?.(); } };
  const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true }));
  window.__turnPlayer = () => {
    const out = {};
    for (const mode of ['止', '走', '逆走', '跳']) {
      const runs = []; let run = null; let armed = false; let last = 0;
      const watch = () => {
        const h = hipsOf(P.body, P.root); const stance = window.__spearChargeFx?.stance;
        if (P.swordPivot.visible || stance?.visible) { run = null; armed = true; } else if (armed) { armed = false; runs.push(run = []); }
        if (run && run.length < 40) run.push([Math.abs(wrap(h - P.bodyFacing)), Math.abs(wrap(h - last))]);
        last = h;
      };
      const dirs = ['KeyD', 'KeyW', 'KeyA', 'KeyS'];
      dirs.forEach((dir, k) => {
        E.forEach((e, i) => e.root.position.set(60 + i * 3, 0, 60)); P.position.set(0, 0, 0);
        const back = dirs[(k + 2) % 4];
        for (const taps of [1, 2, 3, 4, 0]) {
          key(dir, true); step(mode === '走' || mode === '逆走' ? 12 : 2, watch); if (mode === '止' || mode === '跳') key(dir, false);
          for (let i = 0; i < Math.max(1, taps); i++) { key('Space', true); step(taps ? 3 : 50, watch); key('Space', false); step(9, watch); }
          if (mode === '逆走') { key(dir, false); key(back, true); }
          if (mode === '跳') { key('KeyF', true); step(3, watch); key('KeyF', false); }
          step(110, watch); key(dir, false); key(back, false); step(20, watch);
        }
      });
      out[mode] = runs;
    }
    return out;
  };
  window.__turnEnemies = () => {
    const A = window.__ai; window.__hurt.hit = () => false; const out = [];
    const byId = Object.fromEntries(E.slice(0, 3).map((e) => { const w = A.firstSwing(A.states.get(e.id)).weapon; return [w.id, w]; }));
    key('Space', true); step(3); key('Space', false); step(90);
    const weapons = { sweep: byId.sword, thrust: window.__combat.weapon, slam: byId.hammer, spin: byId.twin };
    if (weapons.thrust.id !== 'spear') throw new Error('槍がない');
    const Swing = A.firstSwing(A.states.get(E[0].id)).constructor; let family;
    A.firstSwing = (s) => new Swing(weapons[family], true, 0, A.hooks.tuned?.(s.enemy) ?? null);
    for (const size of ['small', 'medium', 'large']) for (family of Object.keys(weapons)) {
      const i = E.findIndex((_, k) => window.__enemyBody(k).size === size); const e = E[i]; const s = A.states.get(e.id); const o = P.position;
      A.target = (x) => (x === e ? { position: o, body: 0 } : null);
      E.forEach((x, k) => { if (x !== e) x.root.position.set(o.x + 60 + k * 5, 0, o.z + 60); });
      A.enter(s, 'idle'); s.attacks = 0; e.root.position.set(o.x + 2.5, 0, o.z); s.wait = 0;
      const rows = []; let before = null; let was = '';
      for (let n = 0; n < 400 && !(s.attacks && s.state === 'idle' && !s.link); n++) {
        step(1); const w = s.view.pivot?.rotation.y ?? 0; const h = e.body.rig ? hipsOf(e.body, e.root) : 0;
        if (before && (s.state === 'attack' || was === 'attack')) rows.push([was === 'telegraph' ? '始' : s.state === 'attack' ? '振' : '後', wrap(w - before[0]), wrap(h - before[1])]);
        before = [w, h]; was = s.state;
      }
      A.target = () => null; out.push([`${size} ${weapons[family].id}`, rows]);
    }
    return out;
  };
};

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (query) => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=0&${query}`);
  await page.evaluate(() => new Promise((r) => { let n = 5; const f = () => (n-- ? window.__smokeRaf(f) : r()); f(); }));
  await page.evaluate(setup);
  return page;
};
const max = (a) => Math.max(0, ...a);
try {
  if (only !== 'enemy') for (const w of WEAPONS) {
    const p = await open(`weapon=${w}&enemyAI=0`); const r = await p.evaluate(() => window.__turnPlayer()); await p.close();
    const text = Object.entries(r).map(([mode, runs]) => {
      if (!runs.length) errors.push(`${w} ${mode}: 武器をしまった回が 0`);
      const settle = runs.map((x) => x.findLastIndex(([d]) => d > 5) + 2);
      const worst = runs[settle.indexOf(max(settle))] ?? [];
      return `${mode} ${runs.length} 回 5° 以内まで 最大 ${max(settle)}f 差 1f ${max(runs.map((x) => x[0]?.[0] ?? 0)).toFixed(0)}° 8f ${max(runs.map((x) => x[7]?.[0] ?? 0)).toFixed(1)}° 回り ${max(runs.flatMap((x) => x.map((y) => y[1]))).toFixed(0)}°/t${rowsOn ? `\n    ${worst.slice(0, 26).map((y) => y[0].toFixed(0)).join(' ')}\n   ` : ''}`;
    });
    console.log(`自 ${w}: ${text.join(' / ')}`);
  }
  if (only !== 'player') {
    const p = await open('weapon=spear&enemyAI=1');
    for (const [name, rows] of await p.evaluate(() => window.__turnEnemies())) {
      const of = (k, i) => max(rows.filter((r) => r[0] === k).map((r) => Math.abs(r[i])));
      if (!rows.length) errors.push(`${name}: 0 tick`);
      console.log(`敵 ${name}（${rows.length}t）: 武器 予兆→攻撃 ${of('始', 1).toFixed(1)}° 振り ${of('振', 1).toFixed(1)}°/t 後 ${of('後', 1).toFixed(1)}° / 腰 ${of('始', 2).toFixed(1)}° ${of('振', 2).toFixed(1)}°/t${rowsOn ? `\n    武器 ${rows.slice(0, 14).map((r) => r[1].toFixed(0)).join(' ')} | 腰 ${rows.slice(0, 14).map((r) => r[2].toFixed(0)).join(' ')}` : ''}`);
    }
    await p.close();
  }
} finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.slice(0, 5).join('\n')}`); process.exit(1); }
