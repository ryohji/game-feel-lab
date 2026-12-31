// ステージの種類の切替（PBI-75d1a。草原・砂漠・雪原・岩山・川べり・湿地・森林。直接回すと全部の向きの組。--only=snow でその種類を含む組だけ）を測る: npm run build && node scripts/stage-switch.mjs [dist/index.html]
//   場面（歩き・ジャンプ・急降下・突撃・敵の運びと打ち上げ・ノックバック・弾と矢・転がる樽・戦闘）を、切替先の岩と崖のまわり × 切り替える tick ごとに作り、切り替えて 40 tick 進める
//   switching はブラウザの中で動く。smoke.mjs は間引いた組で同じ物を回す
// 正しいかどうかは種類のデータ（岩の円・崖の線）と位置だけから見る（ゲームの当たりの式は使わない）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * acts = 場面の名前、waits = 場面を始めてから切り替えるまでの tick、angles = 岩のまわりの角度の数。
 * pairs = 切り替える [前の種類, 次の種類]。
 * busy = 切り替えた時にその動きの途中だった組、held = 敵を運んでいる途中だった組。返す値（m）: rock = 切替の直後と以後の岩への食い込み、wall = 直後の体と崖の面の重なり、feet = 地面にいる体の足元と地面の差、below = 足元が地面の下、clear = 空中の体の、地面からの高さが切替で変わった量、
 * cut = 切替の後の 1 tick の線が岩を通り抜けた数、shot = 弾が岩の中・地面の下だった tick、prop = 樽・木箱の岩への食い込み / propY = 樽・木箱・草・吊り柱の高さと、その場に置き直した高さの差、stuck = 40 tick + 60 tick で着地しない体（戦闘は続いているので数えない）
 */
export const switching = async ({ acts, waits, angles, pairs, radius, sizes, barrel }) => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const R = window.__propRoll; const tick = window.__battle.deps.step;
  if (window.__life) window.__life.mortal = false; // PBI-82a: 場面ごとに同じ敵へ当てる。倒れて元の配置へ戻る動きを混ぜない
  const charges = [window.__spearCharge, window.__greatswordCharge]; const guns = [window.__magic, window.__bow, window.__laser];
  const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
  const halt = () => { for (const k of ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyF', 'KeyK', 'KeyJ']) key(k, false); };
  const run = (n, each) => { for (let i = 0; i < n; i++) { tick(); each?.(i); } };
  const bodies = () => [[P.position, radius, () => J.airborne], ...E.map((e) => [e.root.position, sizes[e.size].radius, () => charges.some((c) => c.isAirborne(e)) || S.feet.falling(e)])];
  const put = (q, x, z) => { q.x = x; q.z = z; q.y = S.height(x, z); };
  const pen = (q, r) => Math.max(...(S.solids ?? S.rocks).map((c) => c.radius + r - Math.hypot(q.x - c.x, q.z - c.z)));
  const max = (m, k, v) => { if (v > m[k]) m[k] = v; };
  const home = { p: P.position.clone(), f: P.facing, e: E.map((e) => e.root.position.clone()), b: R.barrels.map((b) => [b.x, b.z]), ai: A.enabled, kind: S.kind() };
  const onStep = (q) => Math.abs(q.x) <= 1.6 && Math.abs(q.z + 6) <= 1.6; // 練習用の段差のまわり（足元は天面のことがある）
  const out = {};
  for (const act of acts) {
    const m = out[act] = { cases: 0, busy: 0, held: 0, rock: -9, wall: -9, feet: 0, below: 0, clear: 0, cut: 0, shot: 0, shots: 0, prop: -9, propY: 0, stuck: 0 };
    for (const [from, to] of pairs) {
      S.set(to); const spots = [...(S.solids ?? S.rocks).map((c) => ({ x: c.x, z: c.z, r: c.radius })), ...S.cliffs.map((c) => ({ x: c.x + c.nx * 0.2, z: c.z + c.nz * 0.2, r: 0.2 }))]; S.set(from);
      for (const c of spots) for (let k = 0; k < angles; k++) for (const wait of waits) {
        // 切替先の岩・崖の面へ向かって始める（今のステージの岩の中からは始めない）
        const a = (k * 2 * Math.PI) / angles + 0.3; const [dx, dz] = [Math.cos(a), Math.sin(a)]; const at = [c.x - dx * (c.r + 0.5), c.z - dz * (c.r + 0.5)];
        halt(); if (A.enabled) A.toggle(); S.set(from); run(30); E.forEach((e, i) => put(e.root.position, -13 + i * 1.5, -13.5)); put(P.position, ...at); if (pen(P.position, radius) > 0) continue;
        J.reset?.(); P.position.y = S.height(P.position.x, P.position.z); P.facing = Math.atan2(-dz, dx); S.settleEnemies(); run(2); P.facing = Math.atan2(-dz, dx);
        const go = () => { key('KeyD', dx > 0.38); key('KeyA', dx < -0.38); key('KeyS', dz > 0.38); key('KeyW', dz < -0.38); };
        if (act === 'walk') go();
        if (act === 'jump' || act === 'slam') { go(); key('KeyF', true); if (act === 'slam') { run(8); key('KeyJ', true); } }
        if (act === 'charge') { E.slice(0, 3).forEach((e, i) => put(e.root.position, at[0] + dx * (1 + i * 0.5) - dz * (i - 1) * 0.5, at[1] + dz * (1 + i * 0.5) + dx * (i - 1) * 0.5)); S.settleEnemies(); key('KeyK', true); run(30); key('KeyK', false); }
        if (act === 'foe') { put(P.position, 0, 0); E.slice(0, 3).forEach((e, i) => { put(e.root.position, at[0] - dz * (i - 1) * 0.7, at[1] + dx * (i - 1) * 0.7); }); S.settleEnemies(); E.slice(0, 3).forEach((e) => window.__reaction.push(e.id, dx, dz, 12, 3)); }
        if (act === 'shoot') { key('KeyJ', true); run(20); key('KeyJ', false); }
        if (act === 'barrel') { const b = R.barrels[k % R.barrels.length]; b.x = b.px = at[0]; b.z = b.pz = at[1]; b.vx = dx * 4; b.vz = dz * 4; b.moving = true; put(P.position, 0, 0); }
        if (act === 'battle') { E.forEach((e, i) => put(e.root.position, c.x + Math.cos(i * 1.05) * (c.r + 0.9), c.z + Math.sin(i * 1.05) * (c.r + 0.9))); S.settleEnemies(); A.toggle(); run(60); }
        run(wait);
        const flying = guns.flatMap((g) => g?.arrows ?? g?.bolts ?? []);
        if (act === 'walk' || act === 'foe' || act === 'battle' || act === 'barrel' || ((act === 'jump' || act === 'slam') && J.airborne) || (act === 'charge' && charges.some((g) => g.charging || E.some((e) => g.isAirborne(e)))) || (act === 'shoot' && flying.length)) m.busy++;
        if (E.some((e) => charges.some((g) => g.carries(e)))) m.held++;
        const up = bodies().map(([q, , air]) => (air() ? q.y - S.height(q.x, q.z) : null)); const step0 = bodies().map(([q]) => onStep(q));
        S.set(to); m.cases++;
        // 直後（tick を進める前）
        bodies().forEach(([q, r], i) => {
          max(m, 'rock', pen(q, r)); const h = S.height(q.x, q.z); if (step0[i] || onStep(q)) return;
          if (up[i] === null) max(m, 'feet', Math.abs(q.y - h)); else max(m, 'clear', Math.abs(q.y - h - up[i]));
          for (const w of S.cliffs) { const n = (q.x - w.x) * w.nx + (q.z - w.z) * w.nz; const u = (q.z - w.z) * w.nx - (q.x - w.x) * w.nz; if (up[i] === null && n > 0 && Math.abs(u) < w.half) max(m, 'wall', r - n); }
        });
        const props = () => R.barrels.forEach((b) => { if (b.broken) return; max(m, 'prop', pen(b, barrel[b.kind])); });
        props(); { const items = () => [...R.barrels.filter((b) => !b.broken && b.obj).map((b) => b.obj), ...window.__propSway.tufts.map((t) => t.obj), ...window.__propHang.stands.flatMap((q) => [q.pole, q.pivot])].map((o) => o.position.y); const y = items(); for (const q of [R, window.__propSway, window.__propHang]) q.settle(); items().forEach((v, i) => max(m, 'propY', Math.abs(v - y[i]))); }
        let last = bodies().map(([q]) => [q.x, q.z]);
        run(40, (i) => {
          if (i === 20) halt();
          bodies().forEach(([q, r, air], j) => {
            max(m, 'rock', pen(q, r)); const [x, z] = last[j]; const [mx, mz] = [q.x - x, q.z - z]; const l = mx * mx + mz * mz;
            if (l) for (const w of (S.solids ?? S.rocks)) { const t = Math.min(1, Math.max(0, ((w.x - x) * mx + (w.z - z) * mz) / l)); if (w.radius + r - Math.hypot(x + mx * t - w.x, z + mz * t - w.z) > 0.05) m.cut++; }
            const h = S.height(q.x, q.z); max(m, 'below', h - q.y); if (!air() && !onStep(q)) max(m, 'feet', Math.abs(q.y - h));
          });
          last = bodies().map(([q]) => [q.x, q.z]); if (act === 'barrel') props();
          for (const b of guns.flatMap((g) => g?.arrows ?? g?.bolts ?? [])) { const q = b.mesh.position; if (!b.traveled) continue; /* 撃った所が岩の中（岩に触れて撃った弾）は進まず消える */ m.shots++; if (q.y < S.drawn(q.x, q.z) || (S.solids ?? S.rocks).some((w) => Math.hypot(q.x - w.x, q.z - w.z) < w.radius - 1e-6 && q.y < S.height(w.x, w.z) + w.height)) { m.shot++; } }
        });
        run(60); if (act !== 'battle') m.stuck += bodies().filter(([, , air]) => air()).length;
        R.barrels.forEach((b, i) => { [b.x, b.z] = home.b[i]; b.px = b.x; b.pz = b.z; b.vx = b.vz = 0; });
      }
    }
  }
  halt(); if (A.enabled) A.toggle(); S.set(home.kind); P.position.copy(home.p); P.facing = home.f; E.forEach((e, i) => e.root.position.copy(home.e[i])); S.settleEnemies(); run(60); if (home.ai) A.toggle(); return out;
};

/** 往復 n 回でシーンの物・形状・素材の数が変わらないか [1 回目の後, n 回目の後]（three の番号ではなく、シーンをたどって数える） */
export const roundTrips = async ({ n, kinds }) => {
  const S = window.__stage; let root = window.__player.root; while (root.parent) root = root.parent; const kind = S.kind(); const frame = () => new Promise((res) => window.__smokeRaf(res));
  const count = () => { const [o, g, t] = [new Set(), new Set(), new Set()]; let lands = 0; root.traverse((q) => { o.add(q); if (q.name === 'terrain') lands++; if (q.geometry) g.add(q.geometry.uuid); for (const x of [q.material ?? []].flat()) t.add(x.uuid); }); return [o.size, g.size, t.size, lands].join('/'); };
  const ids = new Set(); const trip = async () => { for (const k of [...kinds.slice(1), kinds[0]]) { S.set(k); await frame(); ids.add(root.getObjectByName('terrain').uuid); } };
  await trip(); const first = count(); for (let i = 1; i < n; i++) await trip(); const last = count(); S.set(kind); await frame(); return { first, last, terrains: ids.size };
};

export const badSwitch = (m, act) => m.rock > 1e-6 || m.wall > 1e-3 || m.feet > 1e-6 || m.below > 1e-6 || m.clear > 1e-6 || m.cut || m.shot || m.prop > 0.02 || m.propY > 1e-6 || m.stuck || m.busy < m.cases * 0.3 || (act === 'shoot' && !m.shots);

if (process.argv[1] && resolve(process.argv[1]) === import.meta.filename) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const { PLAYER, ENEMY_BODY, PROP_ROLL, STAGE_KINDS } = await import('../src/tuning.ts');
  const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html'); const errors = [];
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const kinds = Object.keys(STAGE_KINDS); const only = process.argv.find((a) => a.startsWith('--only='))?.slice(7);
  const pairs = kinds.flatMap((a) => kinds.filter((b) => b !== a && (!only || a === only || b === only)).map((b) => [a, b]));
  const args = (acts, waits, angles) => ({ acts, waits, angles, pairs, radius: PLAYER.radius, sizes: ENEMY_BODY.sizes, barrel: PROP_ROLL.bodyRadius });
  const f = (v) => (Number.isInteger(v) ? v : v.toFixed(4));
  for (const [weapon, acts, waits] of [['sword', ['walk', 'jump', 'foe', 'barrel'], [0, 3, 8, 14, 20, 27]], ['sword', ['slam'], [0, 1, 2, 3]], ['spear', ['charge'], [0, 4, 8, 12, 16, 24]], ['greatsword', ['charge', 'battle'], [0, 4, 8, 12, 16, 24, 32]], ['magic', ['shoot'], [0, 5, 10]], ['bow', ['shoot'], [0, 5, 10]], ['laser', ['shoot'], [0, 5, 10]], ['laser&swWeapon=0', ['shoot'], [0, 5, 10]]]) {
    const page = await browser.newPage(); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1&enemyBattle=0&weapon=${weapon}`);
    for (const act of acts) { const m = (await page.evaluate(switching, args([act], waits, 6)))[act]; const bad = weapon === 'laser' ? m.rock > 1e-6 : badSwitch(m, act); if (bad) errors.push(`${weapon} ${act}`); console.log(`${bad ? '× ' : ''}${weapon} ${act}: ${Object.entries(m).map(([k, v]) => `${k} ${f(v)}`).join(' ')}`); }
    if (acts.includes('walk')) { const r = await page.evaluate(roundTrips, { n: 20, kinds }); if (r.first !== r.last || r.terrains !== kinds.length) errors.push('往復'); console.log(`往復 20 回: 物/形状/素材/地形 ${r.first} → ${r.last}、作った地形 ${r.terrains}`); }
    await page.close();
  }
  console.log(errors.length ? `エラー ${errors.length}: ${errors.slice(0, 5).join(' / ')}` : 'エラー 0'); await browser.close();
}
