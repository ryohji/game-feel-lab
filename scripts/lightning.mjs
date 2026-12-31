// 雷撃（PBI-30a1）の測定と確認。npm run build の後に使う。
//   node scripts/lightning.mjs              表: 離してから当たるまでの tick・狙い方ごとの落ちる所・岩/木/崖・途中の切替。決まりを外れたら FAIL
//   node scripts/lightning.mjs shot 出力.png [--size=390x844] [--stage=grass]   同じ入力の並び: 溜め中 / 落ちた tick / +6 / +14（上段 = 短押し、下段 = 溜め切り）と swWeapon=0
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { LIGHTNING_STRIKE as L } from '../src/tuning.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = pathToFileURL(resolve(import.meta.dirname, '../dist/index.html')).href;
const args = process.argv.slice(2);
const opt = (k, d) => args.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (q, more = {}) => {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, ...more });
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${q}: ${m.text()}`); });
  await page.goto(`${html}?fixedClock=1&smokeHold=1&enemyAI=0&weapon=lightning&${q}`);
  await page.evaluate(() => {
    const E = window.__enemies; const P = window.__player; const C = window.__combat; const S = window.__stage; const Z = window.__lightning;
    window.__life.mortal = false;
    window.tick = (n = 1) => { for (let i = 0; i < n; i++) window.__smokeRaf(() => {}); };
    window.key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
    // プレイヤーを at に facing 向きで立たせ、spots に敵を置く（ほかは遠く）
    window.put = (at, facing, spots) => {
      E.forEach((e, i) => { const s = spots[i]; const [x, z] = s ?? [60 + i * 4, 60]; e.root.position.set(x, S.height(x, z), z); });
      P.position.set(at[0], S.height(...at), at[1]); P.facing = facing; C.targetEnemy = null; C.lastHitEnemy = null;
    };
    // hold tick 押して離す。離した tick（押した tick と同じこともある）から当たる（落ちる）までの tick と、落ちた所・当たった敵
    window.strike = (hold = 1) => {
      let land = null; const was = Z.onLand; Z.onLand = (s, t) => { land = { x: s.x, z: s.z, damage: s.damage, radius: s.radius, ids: t.map((e) => E.indexOf(e)) }; was(s, t); };
      window.key('Space', true); if (hold > 0) window.tick(hold); window.key('Space', false);
      let t = 0; while (!land && t < 60) { window.tick(); t++; } Z.onLand = was;
      const d = land && Math.hypot(land.x - P.position.x, land.z - P.position.z); window.tick(60); return { t, d, ...land };
    };
    window.tick(5);
  });
  return page;
};
const check = (ok, text) => { if (!ok) errors.push(text); return ok ? 'OK' : 'NG'; };

const table = async () => {
  const p = await open('swStage=0');
  for (const [name, hold] of [['押して同じ tick に離す', 0], ['短押し', 3], ['溜め切り', 70]]) {
    const r = await p.evaluate((h) => { window.put([0, 0], 0, [[3, 0]]); return window.strike(h); }, hold);
    console.log(`${check(r.t <= 3 && r.ids?.length === 1, name)} ${name}: 離してから ${r.t} tick・ダメージ ${r.damage}・半径 ${r.radius?.toFixed(2)}m`);
  }
  for (const [name, spots, want] of [
    ['正面 1m', [[1, 0]], 1], ['正面 5m', [[5, 0]], 5], ['正面 7.5m', [[7.5, 0]], 7.5], ['正面 9m（範囲の外）', [[9, 0]], L.emptyDistance], ['敵なし', [], L.emptyDistance],
    ['横 25° の 4m', [[4 * Math.cos(0.436), 4 * Math.sin(0.436)]], 4], ['横 45° の 4m', [[2.83, 2.83]], L.emptyDistance], ['真後ろ 3m', [[-3, 0]], L.emptyDistance], ['重なり 0m', [[0, 0]], 0],
  ]) {
    const r = await p.evaluate((s) => { window.put([0, 0], 0, s); return window.strike(3); }, spots);
    console.log(`${check(Math.abs(r.d - want) < 0.1, `狙い ${name} ${r.d}`)} 狙い ${name}: ${r.d.toFixed(2)}m 先・当たり ${r.ids.length}`);
  }
  // タップした敵（範囲の外）: その方向の range 先へ落ちて外れる
  const far = await p.evaluate(() => { window.put([0, 0], 0, [[0, -11]]); window.__combat.tryStart(window.__enemies[0]); const Z = window.__lightning; let at = null; const was = Z.onLand; Z.onLand = (s, t) => { at = { d: Math.hypot(s.x, s.z), n: t.length }; was(s, t); }; window.tick(60); Z.onLand = was; return { ...at, facing: window.__player.facing }; });
  console.log(`${check(Math.abs(far.d - L.range) < 0.1 && far.n === 0, `範囲の外 ${JSON.stringify(far)}`)} 狙い 11m 先（範囲の外）の敵をタップ: 向き ${(far.facing * 57.3).toFixed(0)}°・${far.d.toFixed(2)}m 先・当たり ${far.n}`);
  // 途中の切替: 溜め中・落ちている途中・光っている途中に、武器・層・回避を割り込ませる（swHit の OFF は敵を元の配置へ戻すので、当たりの数は見ない。離すのと同じ tick の回避は防御が勝ち、落ちない）
  for (const [name, act] of [['武器の切替', 'KeyQ'], ['回避', 'evade'], ['swWeapon', 'swWeapon'], ['swHit', 'swHit']]) for (const at of [-10, 0, 1, 2, 5]) {
    const r = await p.evaluate(([act, at]) => {
      const W = () => window.__gfl.weapon; for (let i = 0; i < 12 && W() !== 'lightning'; i++) { window.key('KeyQ', true); window.key('KeyQ', false); window.tick(); }
      window.put([0, 0], 0, [[3, 0], [3.5, 0.5]]); const n = window.__lightning.hits; const f = window.__lightning.fired;
      const go = () => { if (act.startsWith('sw')) window.__layers.set(act, false); else for (const on of [true, false]) window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: act === 'evade' ? 'KeyJ' : act, shiftKey: act === 'evade', bubbles: true })); };
      window.key('Space', true); window.tick(20); if (at < 0) { go(); window.tick(10); } window.key('Space', false); if (at >= 0) { window.tick(at); go(); }
      window.tick(90); if (act.startsWith('sw')) window.__layers.set(act, true); window.tick(5);
      const v = window.__lightningFx.visible; return { hits: window.__lightning.hits - n, fired: window.__lightning.fired - f, busy: window.__lightning.busy, left: v.bolts + v.balls + v.rings + v.aim };
    }, [act, at]);
    console.log(`${check(!r.busy && r.left === 0 && r.fired === (act === 'evade' && at <= 0 ? 0 : 1) && (act === 'swHit' || r.hits === r.fired * 2), `割り込み ${name} ${at} ${JSON.stringify(r)}`)} 割り込み ${name} ${at < 0 ? '溜め中' : `離して ${at} tick`}: 落とした ${r.fired} 当たり ${r.hits}`);
  }
  await p.close();
  // 岩・木・崖
  for (const stage of ['grass', 'desert', 'snow', 'rocky', 'river', 'marsh', 'forest']) {
    const s = await open(`swStage=1&stage=${stage}`);
    const rows = await s.evaluate((r) => {
      const S = window.__stage; const out = []; if (S.kind() !== r.stage) return [`（${S.kind()} になった）`];
      const near = (list) => [...list].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0];
      for (const [name, k] of [['岩', near(S.rocks)], ['木', near(S.trees)]]) {
        if (!k) continue; const g = k.radius + 0.5;
        window.put([k.x - g - 1.5, k.z], 0, [[k.x + g, k.z]]); let h = window.strike(3); out.push(`${name}（半径 ${k.radius.toFixed(2)} 高さ ${k.height.toFixed(2)}）の向こうの敵: 当たり ${h.ids.length}`);
        window.put([k.x - g - 1.5, k.z], 0, [[k.x - g, k.z]]); h = window.strike(3); out.push(`${name}の手前の敵: 当たり ${h.ids.length}`);
        window.put([k.x - 4, k.z], 0, []); h = window.strike(3); out.push(`敵なしで${name}の中心を狙う: 縁から ${(Math.hypot(h.x - k.x, h.z - k.z) - k.radius).toFixed(2)}m の手前`);
      }
      const c = near(S.cliffs); if (c) {
        const lo = [c.x + c.nx * 0.9, c.z + c.nz * 0.9]; const hi = [c.x - c.nx * 0.9, c.z - c.nz * 0.9]; const face = (a, b) => Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
        const from = [c.x + c.nx * 3, c.z + c.nz * 3]; const over = [c.x - c.nx * 3, c.z - c.nz * 3];
        window.put(from, face(from, hi), [hi]); let h = window.strike(3); out.push(`崖（高さ ${c.height.toFixed(2)}）の下から上の敵: 当たり ${h.ids.length}`);
        window.put(over, face(over, lo), [lo]); h = window.strike(3); out.push(`崖の上から下の敵: 当たり ${h.ids.length}`);
        window.put(from, face(from, lo), [lo, hi]); h = window.strike(70); out.push(`崖の下 0.9m に落とし、上 0.9m の敵（半径 ${h.radius}m）: 当たった敵 ${h.ids.join()}（0 = 下、1 = 上）`);
      }
      return out;
    }, { stage });
    for (const r of rows) console.log(`${stage}: ${r}`);
    await s.close();
  }
  // タッチ: 指で敵をタップ / 何もない所を長押しして離す
  const t = await open('swStage=1&stage=grass', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const at = await t.evaluate(() => { window.put([0, 0], 0, [[0, -3]]); window.tick(60); return window.__tapAttack.screenPoint(window.__enemies[0]); });
  await t.touchscreen.tap(at.x, at.y);
  const tapped = await t.evaluate(() => { window.tick(30); return { fired: window.__lightning.fired, hits: window.__lightning.hits }; });
  const cdp = await t.context().newCDPSession(t);
  await t.evaluate(() => window.put([0, 0], 0, []));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 300, y: 600 }] });
  const hold = await t.evaluate(() => { window.tick(40); return window.__lightning.chargeRatio; });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const rel = await t.evaluate(() => { window.tick(30); return window.__lightning.fired; });
  console.log(`${check(tapped.fired === 1 && tapped.hits === 1 && rel === 2, `タッチ ${JSON.stringify([tapped, hold, rel])}`)} タッチ: 敵をタップ 落とした ${tapped.fired} 当たり ${tapped.hits} / 空き地の長押し 溜め ${hold.toFixed(2)} → 落とした ${rel - 1}`);
  await t.close();
};

const shot = async () => {
  const [width, height] = opt('size', '960x540').split('x').map(Number);
  const W = Math.min(390, width); const H = Math.min(440, height); const clip = { x: (width - W) / 2, y: (height - H) / 2, width: W, height: H };
  const cells = [];
  for (const [label, hold, q] of [['短押し', 3, ''], ['溜め切り', 70, ''], ['swWeapon=0', 3, '&swWeapon=0']]) {
    const p = await open(`swStage=1&stage=${opt('stage', 'grass')}${q}`, { viewport: { width, height } });
    const snap = async (name) => { await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); cells.push([`${label} ${name}`, (await p.screenshot({ clip })).toString('base64')]); };
    await p.evaluate((h) => { window.put([0, 0], 0.6, [[2.6, -1.8], [3.6, -1.2]]); window.tick(40); window.key('Space', true); window.tick(h); }, hold);
    await snap('押している間');
    await p.evaluate(() => { window.key('Space', false); window.tick(1); }); if (!q) { await p.evaluate(() => window.tick(1)); await snap('落ちる途中'); await p.evaluate(() => window.tick(1)); }
    await snap('落ちた'); await p.evaluate(() => { let n = 0; while (window.__hitStop.active && n++ < 30) window.tick(); window.tick(6); }); await snap('止め明け +6');
    await p.close();
  }
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
  await page.setContent(`<body style="margin:4px;font:13px sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:4px">${cells.map(([l, b]) => `<div>${l}<img src="data:image/png;base64,${b}" style="width:100%;display:block"></div>`).join('')}</body>`);
  await page.screenshot({ path: args[1], fullPage: true });
};

try { if (args[0] === 'shot') await shot(); else await table(); } finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK');
