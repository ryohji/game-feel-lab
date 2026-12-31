// 雷撃（PBI-30a1）の測定と確認。npm run build の後に使う。
//   node scripts/lightning.mjs              表: 離してから当たるまでの tick・狙い方ごとの落ちる所・岩/木/崖・途中の切替。決まりを外れたら FAIL
//   node scripts/lightning.mjs shot 出力.png [--size=390x844] [--stage=grass]   同じ入力の並び: 溜め中 / 落ちた tick / +6 / +14（上段 = 短押し、下段 = 溜め切り）と swWeapon=0
//   node scripts/lightning.mjs stun         硬直（PBI-30a2）: 敵の状態ごと・重ね・倒れる/戻る・切替・空中/崖ぎわ・鞭/突撃・敵同士の戦闘・操作の台本に雷を混ぜる。決まりを外れたら FAIL
//   node scripts/lightning.mjs stunshot 出力.png   硬直中の画像（上 = 雷撃、下 = swWeapon=0）
//   node scripts/lightning.mjs chain        連鎖（PBI-30b）: 敵の間隔の表・段の間隔・同じ敵に 2 回当たらない・倒れる/切替の割り込み・操作の台本。決まりを外れたら FAIL
//   node scripts/lightning.mjs chainstat    連鎖の届く距離を選ぶ表: 操作の台本（seed 101〜180）で落ちた雷ごとの、届く距離と段数の平均
//   node scripts/lightning.mjs chainshot 出力.png [--size=390x844] [--stage=grass] [--view=close]   連鎖の画像（上 = 短押し、中 = 溜め切り、下 = swWeapon=0）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ENEMY_BODY, ENEMY_STUN, LIGHTNING_CHAIN, LIGHTNING_STRIKE as L, SPEAR_CHARGE } from '../src/tuning.ts';
import { play } from './play-input.mjs';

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
  await page.goto(`${html}?fixedClock=1&smokeHold=1&${q.includes('enemyAI=') ? '' : 'enemyAI=0&'}weapon=lightning&${q}`);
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
    // 敵 e の所へ次の tick に雷を落とす（ratio = 溜めの割合。落ちる処理は本物と同じ）。解けるまでの tick（止めの間は数えない）・動いた距離・idle 以外だった tick
    window.zap = (e, ratio = 0) => { const p = e.root.position; Z.falling.push({ x: p.x, z: p.z, ratio, radius: 0.9, damage: 1, left: 1 }); };
    window.watch = (e, max = 400) => {
      const A = window.__ai; const G = window.__gfl; const S = window.__enemyStun; window.tick(); const r = { stun: S.isStunned(e.id), ticks: 0, moved: 0, busy: 0, swung: 0 };
      const at = e.root.position.clone(); const n = A.attacksOf(e.id);
      while (S.isStunned(e.id) && r.ticks < max) { const s = G.stoppedSteps; window.tick(); if (G.stoppedSteps === s) r.ticks++; if (S.isStunned(e.id)) { r.moved = Math.max(r.moved, Math.hypot(e.root.position.x - at.x, e.root.position.z - at.z)); if (A.stateOf(e.id) !== 'idle') r.busy++; } }
      r.swung = A.attacksOf(e.id) - n; r.after = -1; const free = e.root.position.clone();
      for (let t = 0; t < 400 && r.after < 0; t++) { window.tick(); if (A.stateOf(e.id) !== 'idle' || e.root.position.distanceTo(free) > 0.05) r.after = t; }
      return r;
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

const stun = async () => {
  const cap = Math.round(ENEMY_STUN.maxTotal * 60); const long = (r) => Math.round((ENEMY_STUN.minTime + (ENEMY_STUN.maxTime - ENEMY_STUN.minTime) * r) * 60);
  const good = (r, n) => r.stun && Math.abs(r.ticks - n) <= 1 && r.moved < 1e-9 && r.busy === 0 && r.swung === 0 && r.after >= 0;
  const p = await open('enemyAI=1&swStage=0');
  // 敵の状態ごと: その状態の at tick 目に当てる（プレイヤーは動かない。守りは剣の振りで誘う）
  for (const [state, at, ratio] of [['approach', 5, 0], ['approach', 5, 1], ['telegraph', 3, 0], ['telegraph', 20, 0], ['attack', 1, 0], ['attack', 12, 0], ['attack', 15, 1], ['idle', 5, 0]]) {
    const r = await p.evaluate(([state, at, ratio]) => {
      const A = window.__ai; const out = [];
      for (const i of [0, 1, 2]) { const e = window.__enemies[i]; window.put([0, 0], 0, [0, 1, 2].map((k) => (k === i ? [state === 'approach' ? 5 : 1.6, 0] : [40 + k * 4, 40]))); window.__enemyStun.reset();
        let t = 0; let run = 0; while (run < at && t++ < 1200) { window.tick(); run = A.stateOf(e.id) === state ? run + 1 : 0; } window.zap(e, ratio); out.push({ met: t < 1200, ...window.watch(e) }); }
      return out;
    }, [state, at, ratio]);
    console.log(`${check(r.every((x) => x.met && good(x, long(ratio))), `状態 ${state} ${at} ${JSON.stringify(r)}`)} 敵が ${state} の ${at} tick 目（溜め ${ratio}）: 硬直 ${r.map((x) => x.ticks).join('/')} tick・動いた ${Math.max(...r.map((x) => x.moved)).toFixed(3)}m・解けてから動くまで ${r.map((x) => x.after).join('/')} tick`);
  }
  // 守りの途中（下がる・受け流す・反撃の予兆）: 敵同士を戦わせて、守りに入って 3 tick 後に当てる
  const w = await open('enemyAI=1&swStage=0&enemyBattle=1');
  const def = await w.evaluate(() => {
    const A = window.__ai; const out = { evade: [], parry: [], counter: [] }; const S = window.__enemyStun;
    window.__lightningChain.start = () => {}; // 連鎖でほかの敵まで固まると反撃まで進まないので、ここだけ連鎖なしで見る
    const now = (e) => (A.evadeOf(e.id) ? 'evade' : A.parryingOf(e.id) ? 'parry' : A.states.get(e.id).counter ? 'counter' : null);
    for (let n = 0; n < 6000 && Object.values(out).some((o) => o.length < 4); n++) {
      window.tick();
      for (const e of window.__enemies) { const k = now(e); if (!k || out[k].length >= 4) continue; window.tick(3); if (now(e) !== k) break; S.reset(); window.zap(e); out[k].push(window.watch(e)); break; }
    }
    return out;
  });
  for (const k of ['evade', 'parry', 'counter']) console.log(`${check(def[k].length > 0 && def[k].every((x) => x.stun && x.busy === 0 && x.swung === 0 && x.after >= 0 && Math.abs(x.ticks - long(0)) <= 1), `守り ${k} ${JSON.stringify(def[k])}`)} 守りの途中（${k}）${def[k].length} 回: 硬直 ${def[k].map((x) => x.ticks).join('/')} tick・動いた（ほかの敵の押しを含む）${Math.max(...def[k].map((x) => x.moved)).toFixed(3)}m`);
  await w.close();
  // 重ねて当てる: every tick ごとに当て続け、続けて固まる最長と、解けた後にもう一度固まるまで
  for (const [every, ratio] of [[1, 0], [10, 0], [28, 0], [28, 1], [50, 1]]) {
    const r = await p.evaluate(([every, ratio]) => {
      const e = window.__enemies[0]; const S = window.__enemyStun; const G = window.__gfl; S.reset(); window.put([0, 0], 0, [[3, 0]]); const runs = []; const gaps = []; let run = 0; let gap = 0; let sim = 0; let last = -1;
      while (sim < 900) { const s = G.stoppedSteps; if (sim % every === 0 && sim !== last) window.zap(e, ratio); last = sim; window.tick(); if (G.stoppedSteps !== s) continue; sim++; if (S.isStunned(e.id)) { if (gap) gaps.push(gap); gap = 0; run++; } else { if (run) runs.push(run); run = 0; gap++; } }
      window.__lightning.falling.length = 0; window.tick(120); return { max: Math.max(...runs), n: runs.length, gap: Math.min(...gaps.slice(1)), left: S.isStunned(e.id) };
    }, [every, ratio]);
    console.log(`${check(r.max <= cap + 1 && r.n > 1 && !r.left, `重ね ${JSON.stringify(r)}`)} ${every} tick ごとに重ねる（溜め ${ratio}）: 続けて固まる最長 ${r.max} tick（上限 ${cap}）・間 ${r.gap} tick 以上`);
  }
  // 延長の決まり: 長い硬直の途中に短い雷 → 縮まない・足さない
  const ext = await p.evaluate(() => { const e = window.__enemies[0]; const S = window.__enemyStun; const go = (a, b, t) => { S.reset(); S.hit(e, a); window.tick(t); S.hit(e, b); return Math.round(S.leftOf(e.id) * 60); }; return [go(1, 0, 10), go(0, 0, 30), go(0, 1, 30)]; });
  console.log(`${check(ext[0] === long(1) - 10 && ext[1] === long(0) && ext[2] === long(1), `延長 ${ext}`)} 残り: 長い硬直 10 tick 後に短い雷 ${ext[0]}・短い 30 tick 後に短い雷 ${ext[1]}・短い 30 tick 後に長い雷 ${ext[2]} tick`);
  // 硬直中に倒れる → 戻る
  const life = await p.evaluate(() => { const L = window.__life; const S = window.__enemyStun; const e = window.__enemies[0]; S.reset(); window.put([0, 0], 0, [[3, 0]]); L.mortal = true; let n = 0; while (L.isAlive(e.id) && n++ < 20) { window.zap(e); window.tick(12); }
    const down = !S.isStunned(e.id) && !L.isAlive(e.id); let t = 0; while (!L.isAlive(e.id) && t++ < 1500) window.tick(); const back = S.isStunned(e.id); window.tick(5); window.zap(e); const again = window.watch(e); L.mortal = false; return { n, down, t, back, again }; });
  console.log(`${check(life.down && life.t < 1500 && !life.back && life.again.stun && life.again.after >= 0, `倒れる ${JSON.stringify(life)}`)} 硬直中に ${life.n} 回目で倒れて ${life.t} tick で戻り、また固まって（${life.again.ticks} tick）動き出す`);
  // 硬直中の切替
  for (const act of ['KeyQ', 'swWeapon', 'swHit', 'enemyWeapon', 'enemyDefend', 'enemyBody', 'swModel', 'swStage', 'enemyAI']) {
    const r = await p.evaluate((act) => { const S = window.__enemyStun; const e = window.__enemies[0]; const A = window.__ai; S.reset(); window.put([0, 0], 0, [[3, 0]]); window.tick(3); window.zap(e, 1); window.tick(25); const on = S.isStunned(e.id); const swap = (v) => { if (act === 'KeyQ') { window.key('KeyQ', true); window.key('KeyQ', false); } else if (act === 'enemyAI') window.__ai.enabled !== v && [...document.querySelectorAll('button')].find((b) => b.textContent.includes('敵AI') || b.textContent.includes('敵 AI'))?.click(); else window.__layers.set(act, v); };
      swap(false); window.tick(); const mid = S.isStunned(e.id); window.tick(130); const end = S.isStunned(e.id); const vis = window.__enemyStunFx.visible; swap(true); window.put([0, 0], 0, [[4, 0]]); let t = 0; const n = A.attacksOf(e.id); while (A.attacksOf(e.id) === n && t++ < 900) window.tick(); return { on, mid, end, vis, t, ai: A.enabled }; }, act);
    console.log(`${check(r.on && !r.end && r.vis === 0 && r.t < 900 && r.mid === !['swWeapon', 'enemyAI'].includes(act), `切替 ${act} ${JSON.stringify(r)}`)} 硬直中に ${act}: 直後 ${r.mid ? '固まったまま' : '解ける'}・その後 ${r.t} tick で攻撃`);
  }
  await p.close();
  // 空中・崖ぎわ
  for (const stage of ['grass', 'rocky', 'snow']) {
    const s = await open(`enemyAI=1&swStage=1&stage=${stage}`);
    const r = await s.evaluate(() => {
      const S = window.__stage; const c = [...S.cliffs].sort((a, b) => b.height - a.height)[0]; if (!c) return null; const e = window.__enemies[0]; const R = window.__enemyStun; const out = [];
      for (const [name, wait, gap] of [['縁の 0.1m 内側', 0, -0.1], ['縁から押して落ちる途中', 1, -0.05], ['崖の下の面のきわ', 0, 0.8]]) {
        const at = [c.x + c.nx * gap, c.z + c.nz * gap]; R.reset(); window.put([c.x + c.nx * 6, c.z + c.nz * 6], 0, [at]); S.settleEnemies(); window.tick(2);
        let air = 0; if (wait) { window.__reaction?.push(e.id, c.nx, c.nz, 9, 1.5); while (e.root.position.y >= S.height(at[0], at[1]) - 0.02 && air++ < 60) window.tick(); }
        const y0 = e.root.position.y; const g0 = S.height(e.root.position.x, e.root.position.z); window.zap(e, 1); const w = window.watch(e); out.push({ name, air: +(y0 - g0).toFixed(2), ...w, sink: +(e.root.position.y - S.height(e.root.position.x, e.root.position.z)).toFixed(3) });
      }
      return out;
    });
    for (const x of r ?? []) console.log(`${check(x.stun && x.busy === 0 && x.after >= 0 && Math.abs(x.sink) < 0.02, `${stage} ${JSON.stringify(x)}`)} ${stage} ${x.name}（当てた時の高さ ${x.air}m）: 硬直 ${x.ticks} tick・動いた ${x.moved.toFixed(2)}m・解けた後の足元 ${x.sink}m`);
    await s.close();
  }
  // 大剣の突撃: 串刺しで運ばれている途中と、打ち上げられた途中
  for (const when of ['運ばれている', '打ち上げの']) {
    const g = await open('enemyAI=1&swStage=0');
    const r = await g.evaluate(([up, key]) => {
      for (let i = 0; i < 12 && window.__gfl.weapon !== 'greatsword'; i++) { window.key('KeyQ', true); window.key('KeyQ', false); window.tick(); }
      window.put([0, 0], 0, [[3, 0]]); const e = window.__enemies[0]; const p = e.root.position; window.key(key, true); window.tick(3); let t = 0; let going = false;
      while ((up ? p.y < 0.3 : p.x < 3.2) && t++ < 300) { going ||= p.x > 3.05; if (!going) p.set(3, 0, 0); window.tick(); } window.key(key, false);
      const y = p.y; window.zap(e, 1); const w = window.watch(e); let land = 0; while (p.y > 0 && land++ < 200) window.tick(); return { t, y, ...w, end: p.y };
    }, [when === '打ち上げの', SPEAR_CHARGE.key]);
    console.log(`${check(r.t < 300 && r.stun && r.busy === 0 && r.after >= 0 && Math.abs(r.end) < 0.02, `突撃 ${when} ${JSON.stringify(r)}`)} 大剣の突撃で${when}途中（高さ ${r.y.toFixed(2)}m）: 硬直 ${r.ticks} tick・運ばれた ${r.moved.toFixed(2)}m・着地した高さ ${r.end.toFixed(2)}m`);
    await g.close();
  }
  // 操作の台本（9 武器 + 雷撃を切り替え続ける。突撃の運び・鞭の拘束・ガード・パリィを含む）に、でたらめな時に雷を混ぜる
  for (const q of ['swStage=0', 'swStage=1&stage=grass', 'swStage=1&stage=rocky', 'swStage=1&stage=marsh&enemyBattle=1']) {
    const f = await open(`enemyAI=1&${q}`);
    await f.evaluate(() => {
      window.__life.mortal = true; const S = window.__enemyStun; const A = window.__ai; const L = window.__life; const E = window.__enemies; let x = 7; const rnd = () => ((x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff); const run = E.map(() => 0); const was = S.updateSim.bind(S);
      const z = window.__z = { on: 0, air: 0, pinned: 0, down: 0, run: 0, bad: 0, swung: 0, attacks: 0 }; const n = E.map((e) => A.attacksOf(e.id));
      S.updateSim = (dt) => { was(dt); E.forEach((e, i) => { const on = S.isStunned(e.id); const a = A.attacksOf(e.id); if (on) { z.on++; if (run[i] && a !== n[i]) z.swung++; if (A.stateOf(e.id) !== 'idle') z.bad++; if (e.root.position.y > window.__stage.height(e.root.position.x, e.root.position.z) + 0.05) z.air++; if (window.__combat.isPinned(e.id)) z.pinned++; if (!L.isAlive(e.id)) z.down++; } z.attacks += a - n[i]; n[i] = a; run[i] = on ? run[i] + 1 : 0; z.run = Math.max(z.run, run[i]); if (!Number.isFinite(e.root.position.x + e.root.position.y + e.root.position.z)) z.bad++; });
        if (rnd() < 0.06) { const e = E[Math.floor(rnd() * E.length)]; if (L.isAlive(e.id)) window.zap(e, rnd()); } };
    });
    await f.evaluate(play, { seed: 9, ticks: 5400, scene: 10, swap: 300, skip: '', jumpy: false, each: false });
    const z = await f.evaluate(() => { const S = window.__enemyStun; window.tick(300); return { ...window.__z, defeats: window.__life.defeats, count: S.count }; });
    console.log(`${check(z.on > 0 && z.bad === 0 && z.swung === 0 && z.down === 0 && z.run <= cap + 1 && z.attacks > 0, `台本 ${q} ${JSON.stringify(z)}`)} 台本 ${q}: 固めた ${z.count} 回・倒れた ${z.defeats}・空中 ${z.air}・拘束中 ${z.pinned} tick・最長 ${z.run} tick・硬直中の攻撃 ${z.swung}・敵の攻撃 ${z.attacks}`);
    await f.close();
  }
};

const stunShot = async () => {
  const cells = [];
  for (const q of ['', '&swWeapon=0']) {
    const p = await open(`enemyAI=1&swStage=1&stage=grass${q}`);
    const snap = async (name) => { await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); cells.push([`${q || '雷撃'} ${name}`, (await p.screenshot({ clip: { x: 280, y: 90, width: 400, height: 320 } })).toString('base64')]); };
    await p.evaluate(() => { window.put([0, 0], 0, [[2, -0.6], [2.4, 0.6], [3.2, 0]]); window.tick(12); for (const e of window.__enemies.slice(0, 3)) window.zap(e); window.tick(1); let n = 0; while (window.__hitStop.active && n++ < 30) window.tick(); window.tick(6); });
    await snap('+6'); await p.evaluate(() => window.tick(20)); await snap('+26'); await p.evaluate(() => window.tick(30)); await snap('+56'); await p.close();
  }
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  await page.setContent(`<body style="margin:2px;font:12px sans-serif;display:grid;grid-template-columns:repeat(3,1fr);gap:3px">${cells.map(([l, b]) => `<div>${l}<img src="data:image/png;base64,${b}" style="width:100%;display:block"></div>`).join('')}`);
  await page.screenshot({ path: args[1], fullPage: true });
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

const chain = async () => {
  const K = LIGHTNING_CHAIN; const reachOf = (size) => K.reach + ENEMY_BODY.sizes[size].radius - ENEMY_BODY.sizes.medium.radius;
  // page 側: 雷 1 発の記録。hits = [敵, 止めを除いた経過 tick, 飛んだ距離, ダメージ]。at tick 目（当たった tick = 0）に act を割り込ませる
  const setup = (page) => page.evaluate(() => {
    const E = window.__enemies; const N = window.__lightningChain; const Z = window.__lightning; const G = window.__gfl;
    window.bolt = (hold, act = null, at = 0) => {
      const out = { direct: [], hits: [], drops: 0, stop: 0, lit: 0 }; let sim = 0; let landed = false; const [wasHit, wasLand, wasDrop] = [N.onHit, Z.onLand, N.onDrop];
      Z.onLand = (s, t) => { landed = true; sim = 0; out.direct = t.map((e) => E.indexOf(e)); wasLand(s, t); };
      N.onHit = (k) => { out.hits.push([E.indexOf(k.to.enemy), sim, +Math.hypot(k.to.x - k.from.x, k.to.z - k.from.z).toFixed(3), k.damage]); wasHit(k); };
      N.onDrop = (k) => { out.drops++; wasDrop(k); };
      window.key('Space', true); window.tick(hold); window.key('Space', false);
      for (let t = 0, after = 0; after < 90 && t < 400; t++) { const s = G.stoppedSteps; sim++; window.tick(); if (G.stoppedSteps > s) { sim--; out.stop++; } if (landed) { if (after === at && act) act(); after++; } out.lit = Math.max(out.lit, window.__lightningChainFx.visible); }
      [N.onHit, Z.onLand, N.onDrop] = [wasHit, wasLand, wasDrop]; out.left = N.active.length + window.__lightningChainFx.visible; return out;
    };
  });
  const sizes = (p) => p.evaluate(() => window.__enemies.map((e) => e.size));
  const p = await open('swStage=0'); await setup(p); const S = await sizes(p);
  // 敵の間隔 5 点 × 体格 3 種: 0 番（狙った敵）から gap m 先の 1 体へ
  for (const size of ['small', 'medium', 'large']) {
    const i = S.lastIndexOf(size); const row = [];
    for (const d of [-1, -0.05, 0.05, 0.5, 1]) {
      const gap = reachOf(size) + d; const r = await p.evaluate(([i, gap]) => { const s = []; s[0] = [3, 0]; s[i] = [3 + gap, 0]; for (let k = 0; k < 6; k++) s[k] ??= [60 + k * 9, 60]; window.put([0, 0], 0, s); return window.bolt(3); }, [i, gap]);
      row.push(`${gap.toFixed(2)}m ${r.hits.length ? '届く' : '届かない'}`); check(r.direct.join() === '0' && r.hits.length === (d < 0 ? 1 : 0), `間隔 ${size} ${gap} ${JSON.stringify(r)}`);
    }
    console.log(`間隔（相手 ${size}）: ${row.join(' / ')}`);
  }
  // 一列に 2m 間隔: 近い順・段の間隔・段数の上限・ダメージ・止め
  for (const [name, hold, r] of [['短押し', 3, 0], ['溜め切り', 70, 1]]) {
    const x = await p.evaluate((h) => { window.put([0, 0], 0, [0, 1, 2, 3, 4, 5].map((k) => [2 + k * 2, 0])); return window.bolt(h); }, hold);
    const max = Math.round(K.minLinks + (K.maxLinks - K.minLinks) * r); const order = x.hits.map((h) => h[0]);
    console.log(`${check(order.join() === [1, 2, 3, 4, 5].slice(0, max).join() && x.hits.every((h, i) => h[1] === K.stepDelay * (i + 1)) && x.lit > 0 && x.left === 0, `一列 ${name} ${JSON.stringify(x)}`)} 一列 2m 間隔・${name}: 直接 ${x.direct} → 連鎖 ${order.join('→')}（当たった tick ${x.hits.map((h) => h[1]).join('/')}、ダメージ ${x.hits.map((h) => h[3]).join('/')}、止めの合計 ${x.stop} step、同時に見えた稲妻 ${x.lit}）`);
  }
  // でたらめな並び（seed 101〜180）: 同じ敵に 2 回当たらない・段数の上限・届く距離
  const rnd = await p.evaluate(() => { const rows = []; for (let seed = 101; seed <= 180; seed++) { let x = seed; for (let i = 0; i < 5; i++) x = (Math.imul(x, 1664525) + 1013904223) | 0; const r = () => ((x = (Math.imul(x, 1664525) + 1013904223) | 0) >>> 0) / 4294967296; window.put([0, 0], 0, [0, 1, 2, 3, 4, 5].map(() => [1 + r() * 6, (r() - 0.5) * 6])); rows.push(window.bolt(seed % 2 ? 3 : 70)); } return rows; });
  let dup = 0; let over = 0; let far = 0; let hops = 0; const dist = {};
  rnd.forEach((x, n) => { const all = [...x.direct, ...x.hits.map((h) => h[0])]; dup += all.length - new Set(all).size; over += x.hits.length > (n % 2 ? K.maxLinks : K.minLinks) ? 1 : 0; far += x.hits.filter((h) => h[2] > reachOf(S[h[0]]) + 1e-3).length; hops += x.hits.length; dist[x.hits.length] = (dist[x.hits.length] ?? 0) + 1; });
  console.log(`${check(!dup && !over && !far && hops > 0, `でたらめ ${dup} ${over} ${far} ${hops}`)} でたらめな並び 80 通り: 連鎖の当たり ${hops}・同じ敵に 2 回 ${dup}・段数の超過 ${over}・距離の超過 ${far}・段数の分布 ${JSON.stringify(dist)}`);
  // 途中で倒れる: 元・飛んでいる先・全員・次の次
  for (const [name, ids] of [['飛んでいる先', [1]], ['元の敵', [0]], ['元と先', [0, 1]], ['次の次', [2]], ['全員', [0, 1, 2, 3, 4, 5]]]) for (const at of [0, 9, 12, 20]) {
    const x = await p.evaluate(([ids, at]) => { const L = window.__life; const E = window.__enemies; L.reset(); L.mortal = true; for (const v of L.lives.values()) v.taken = 0; window.put([0, 0], 0, [[2, 0], [4, 0], [3, 2], [5, 2], [6, 0], [7, 2]]);
      let r0 = 0; const r = window.bolt(70, () => { for (const i of ids) { const l = L.lives.get(E[i].id); if (!l.down) { l.taken = 999; } } L.settle(); r0 = ids.filter((i) => !L.isAlive(E[i].id)).length; }, at); L.mortal = false; L.reset(); return { ...r, dead: r0 }; }, [ids, at]).catch((e) => ({ error: e.message, hits: [], direct: [] }));
    const all = [...x.direct, ...x.hits.map((h) => h[0])];
    console.log(`${check(!x.error && x.dead === ids.length && x.left === 0 && new Set(all).size === all.length && (ids.length < 6 || x.hits.length < 4), `倒れる ${name} ${at} ${JSON.stringify(x)}`)} 当たって ${at} tick 後に${name}が倒れる: 連鎖 ${x.hits.map((h) => h[0]).join('→') || 'なし'}・選び直し ${x.drops}`);
  }
  // 連鎖のダメージで倒れる
  const kill = await p.evaluate(() => { const L = window.__life; const E = window.__enemies; L.reset(); L.mortal = true; for (const e of E) L.lives.get(e.id).taken = window.__life.hpOf(e.id) - 1; const d = L.defeats; window.put([0, 0], 0, [0, 1, 2, 3, 4, 5].map((k) => [2 + k * 2, 0])); const r = window.bolt(70); const n = L.defeats - d; L.mortal = false; L.reset(); return { ...r, n }; });
  console.log(`${check(kill.hits.length === K.maxLinks && kill.n === K.maxLinks + 1 && kill.left === 0, `連鎖で倒す ${JSON.stringify(kill)}`)} 残り体力 1 の 6 体に溜め切り: 連鎖 ${kill.hits.length}・倒れた ${kill.n}`);
  // 途中の切替
  for (const act of ['KeyQ', 'evade', 'swWeapon', 'swHit', 'swStage', 'enemyBody', 'swModel']) { const row = []; let ok = true;
    for (const at of [0, 9, 13, 20, 30]) {
      const x = await p.evaluate(([act, at]) => { for (let i = 0; i < 12 && window.__gfl.weapon !== 'lightning'; i++) { window.key('KeyQ', true); window.key('KeyQ', false); window.tick(); }
        window.put([0, 0], 0, [0, 1, 2, 3, 4, 5].map((k) => [2 + k * 2, 0])); const was = act.startsWith('Key') || act === 'evade' ? null : window.__layers.isOn(act); let n = -1;
        const r = window.bolt(70, () => { if (was !== null) window.__layers.set(act, !was); else for (const on of [true, false]) window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code: act === 'evade' ? 'KeyJ' : act, shiftKey: act === 'evade', bubbles: true })); n = window.__lightningChain.active.length; }, at);
        if (was !== null) window.__layers.set(act, was); window.tick(5); return { ...r, n }; }, [act, at]);
      const all = [...x.direct, ...x.hits.map((h) => h[0])]; row.push(x.hits.length); ok &&= x.left === 0 && new Set(all).size === all.length && (act !== 'swWeapon' || x.n === 0) && (!['KeyQ', 'evade'].includes(act) || x.hits.length === K.maxLinks);
      if (!ok) errors.push(`連鎖の途中の切替 ${act} ${at} ${JSON.stringify(x)}`);
    }
    console.log(`${ok ? 'OK' : 'NG'} 当たって 0/9/13/20/30 tick 後に ${act}: 連鎖の当たり ${row.join('/')}`);
  }
  await p.close();
  const off = await open('swStage=0&swWeapon=0'); await setup(off);
  const o = await off.evaluate(() => { window.put([0, 0], 0, [0, 1, 2, 3, 4, 5].map((k) => [2 + k * 2, 0])); return window.bolt(3); });
  console.log(`${check(o.direct.length === 1 && !o.hits.length && !o.lit, `OFF ${JSON.stringify(o)}`)} swWeapon=0: 直接 ${o.direct.length}・連鎖 ${o.hits.length}・稲妻 ${o.lit}`); await off.close();
  // 操作の台本（敵 AI ON・倒れる・武器の切替あり）
  for (const q of ['swStage=0', 'swStage=1&stage=grass', 'swStage=1&stage=rocky', 'swStage=1&stage=marsh&enemyBattle=1']) {
    const f = await open(`enemyAI=1&${q}`);
    await f.evaluate(() => { window.__life.mortal = true; const N = window.__lightningChain; const L = window.__life; const z = window.__z = { n: 0, dup: 0, dead: 0, drops: 0, fired: 0, cliff: 0 }; const seen = new Map(); const [h, d, l] = [N.onHit, N.onDrop, window.__lightning.onLand]; let last = null;
      window.__lightning.onLand = (s, t) => { l(s, t); if (N.active.length) seen.set(N.active.at(-1).struck, new Set(t.map((e) => e.id))); z.fired++; };
      N.onHit = (k) => { z.n++; const s = seen.get(k.struck); if (!s || s.has(k.to.enemy.id)) z.dup++; s?.add(k.to.enemy.id); if (!L.isAlive(k.to.enemy.id)) z.dead++; const H = window.__stage.height; z.cliff = Math.max(z.cliff, Math.abs(H(k.to.x, k.to.z) - H(k.from.x, k.from.z))); h(k); }; N.onDrop = (k) => { z.drops++; d(k); }; });
    await f.evaluate(play, { seed: 101, ticks: 5400, scene: 0, swap: 0, skip: '', jumpy: false, each: false });
    await f.evaluate(play, { seed: 102, ticks: 3600, scene: 0, swap: 150, skip: '', jumpy: false, each: false });
    const z = await f.evaluate(() => { window.tick(200); return { ...window.__z, defeats: window.__life.defeats, left: window.__lightningChain.active.length }; });
    console.log(`${check(z.n > 0 && !z.dup && !z.dead && !z.left, `台本 ${q} ${JSON.stringify(z)}`)} 台本 ${q}: 雷 ${z.fired}・連鎖の当たり ${z.n}・同じ敵に 2 回 ${z.dup}・倒れた敵に ${z.dead}・選び直し ${z.drops}・倒した ${z.defeats}・地面の差の最大 ${z.cliff.toFixed(2)}m`);
    await f.close();
  }
};

const chainStat = async () => {
  const list = [];
  for (let from = 101; from <= 180; from += 10) {
    const p = await open(`enemyAI=1&swStage=1&stage=${['grass', 'rocky', 'forest', 'marsh'][((from - 101) / 10) % 4]}`);
    await p.evaluate(() => { window.__life.mortal = true; window.__snap = []; const Z = window.__lightning; const was = Z.onLand; Z.onLand = (s, t) => { was(s, t); if (t.length) window.__snap.push({ r: s.ratio, t: t.map((e) => e.id), all: Z.enemies.map((e) => [e.id, e.root.position.x, e.root.position.z, e.size]) }); }; });
    for (let seed = from; seed < from + 10; seed++) await p.evaluate(play, { seed, ticks: 900, scene: 0, swap: 0, skip: '', jumpy: false, each: false });
    list.push(...await p.evaluate(() => window.__snap)); await p.close();
  }
  for (const reach of [2, 2.5, 3, 3.5, 4]) {
    const n = list.map(({ r, t, all }) => { const max = Math.round(LIGHTNING_CHAIN.minLinks + (LIGHTNING_CHAIN.maxLinks - LIGHTNING_CHAIN.minLinks) * r); const hit = new Set(t); let from = all.filter((e) => hit.has(e[0])); let c = 0;
      while (c < max) { let best = null; let bd = reach; for (const a of from) for (const b of all) { const d = Math.hypot(a[1] - b[1], a[2] - b[2]) - ENEMY_BODY.sizes[b[3]].radius + ENEMY_BODY.sizes.medium.radius; if (!hit.has(b[0]) && d <= bd) { best = b; bd = d; } } if (!best) break; hit.add(best[0]); from = [best]; c++; }
      return c; });
    console.log(`届く距離 ${reach}m: 当たった雷 ${n.length} 発・平均 ${(n.reduce((a, b) => a + b, 0) / n.length).toFixed(2)} 段・連鎖なし ${(n.filter((v) => !v).length / n.length * 100).toFixed(0)}%`);
  }
};

const chainShot = async () => {
  const [width, height] = opt('size', '960x540').split('x').map(Number); const W = Math.min(480, width); const H = Math.min(400, height); const clip = { x: (width - W) / 2, y: (height - H) / 2, width: W, height: H }; const cells = [];
  for (const [label, hold, q] of [['短押し', 3, ''], ['溜め切り', 70, ''], ['swWeapon=0', 3, '&swWeapon=0']]) {
    const p = await open(`swStage=1&stage=${opt('stage', 'grass')}${opt('view', '') ? `&cameraView=${opt('view', '')}` : ''}${q}`, { viewport: { width, height } });
    await p.evaluate((h) => { window.put([0, 0], 0.6, [[1.8, -1.2], [2.6, 0.6], [0.8, 1.9], [-1.3, 2.2], [-2.1, 0.2]]); window.tick(40); window.key('Space', true); window.tick(h); window.key('Space', false); const G = window.__gfl; window.sim = (n) => { while (n > 0) { const s = G.stoppedSteps; window.tick(); if (G.stoppedSteps === s) n--; } }; window.sim(3); }, hold);
    for (const n of [4, 4, 6, 8]) { await p.evaluate((n) => window.sim(n), n); await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); cells.push([`${label} +${n}`, (await p.screenshot({ clip })).toString('base64')]); }
    await p.close();
  }
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.setContent(`<body style="margin:2px;font:12px sans-serif;display:grid;grid-template-columns:repeat(4,1fr);gap:3px">${cells.map(([l, b]) => `<div>${l}<img src="data:image/png;base64,${b}" style="width:100%;display:block"></div>`).join('')}`);
  await page.screenshot({ path: args[1], fullPage: true });
};

try { if (args[0] === 'chain') await chain(); else if (args[0] === 'chainstat') await chainStat(); else if (args[0] === 'chainshot') await chainShot(); else if (args[0] === 'shot') await shot(); else if (args[0] === 'stun') await stun(); else if (args[0] === 'stunshot') await stunShot(); else await table(); } finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK');
