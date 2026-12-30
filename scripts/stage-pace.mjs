// 足を取られる場所（PBI-75d1b。砂漠の深い砂・雪原の深い雪・川べりの浅瀬・湿地のぬかるみ）の内と外で、動き 1 つごとの移動距離を測る: npm run build && node scripts/stage-pace.mjs [dist/index.html] [--stage=desert|snow|river|marsh]
//   pacing はブラウザの中で動く。smoke.mjs も同じ物を回す。歩き・回避・突撃・ジャンプ・被弾の押し・敵（大中小）の歩きと押し。歩きは足の運び（1m あたりの位相と歩幅の割合）も出す
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** 戻り値: 動きの名前 → { in, out, ratio }（m）。spots の全部の円で測り、in は外との比が 倍率から一番遠い円の値 */
export const pacing = () => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const tick = window.__battle.deps.step;
  const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
  const run = (n) => { for (let i = 0; i < n; i++) tick(); };
  const put = (q, x, z) => { q.x = x; q.z = z; q.y = S.height(x, z); };
  const far = () => E.forEach((e, i) => put(e.root.position, -22 + i * 1.5, 22));
  const ai = (on) => { if (A.enabled !== on) A.toggle(); };
  const place = (x, z) => { ai(false); far(); put(P.position, x, z); S.settleEnemies(); J.snap(); window.__reaction.clear(); run(60); put(P.position, x, z); J.snap(); P.facing = 0; };
  const from = (q) => { const [x, z] = [q.x, q.z]; return () => Math.hypot(q.x - x, q.z - z); };
  /** n tick 進め、その間の足の位相の進み (rad) を返す */
  const legs = (m, n) => { let sum = 0; for (let i = 0; i < n; i++) { const f = m?.phase ?? 0; tick(); sum += ((m?.phase ?? 0) - f + 3 * Math.PI) % (2 * Math.PI) - Math.PI; } return sum; };
  const acts = {
    // 立ち上がりの後の 30 tick。足: 位相 ÷ 距離と、歩幅の割合
    歩き: (x, z) => { place(x - 1.6, z); key('KeyD', true); run(12); const d = from(P.position); const m = P.body.motion; const turn = legs(m, 30); const go = d(); const walk = m?.walk ?? 0; key('KeyD', false); run(30); return { d: go, perM: turn / go, walk }; },
    回避: (x, z) => { place(x - 1, z); key('KeyD', true); key('ShiftLeft', true, true); run(6); key('ShiftLeft', false); const n = window.__defense.evades; key('Space', true, true); run(3); key('Space', false, true); for (let i = 0; i < 60 && window.__defense.evades === n; i++) tick(); key('KeyD', false); const d = from(P.position); run(40); return { d: d() }; },
    突撃: (x, z) => { place(x - 1, z); const d = from(P.position); key('KeyK', true); run(60); key('KeyK', false); run(60); return { d: d() }; },
    ジャンプ: (x, z) => { place(x - 1.8, z); key('KeyD', true); run(12); key('KeyF', true); for (let i = 0; i < 60 && !J.airborne; i++) tick(); const d = from(P.position); let n = 0; while (J.airborne && n++ < 200) tick(); const go = d(); key('KeyF', false); key('KeyD', false); run(30); return { d: (go * 36) / n }; }, // 着く所の高さで滞空が変わるので、平らな所の滞空 36 tick（JUMP.airTime 0.6 秒）あたりに直す
    被弾の押し: (x, z) => { place(x, z); const d = from(P.position); const at = P.position.clone(); at.x -= 1; window.__hurt.hit(at, 0); run(90); return { d: d() }; },
  };
  for (const [name, size] of [['小', 'small'], ['中', 'medium'], ['大', 'large']]) {
    const i = E.findIndex((_, k) => window.__enemyBody(k).size === size);
    acts[`敵${name} 歩き`] = (x, z) => { place(x + 9, z); far(); /* 測らない敵が元の場所から的を殴ると、当たりの止めが混ざる */ const e = E[i]; put(e.root.position, x - 1.2, z); S.settleEnemies(); ai(true); run(60); const m = e.body.motion; const d = from(e.root.position); const turn = legs(m, 60); const go = d(); const walk = m?.walk ?? 0; ai(false); return { d: go, perM: turn / go, walk }; };
    acts[`敵${name} 押し`] = (x, z) => { place(x + 9, z); const e = E[i]; put(e.root.position, x - 1, z); S.settleEnemies(); const d = from(e.root.position); window.__reaction.push(e.id, 1, 0, 8); run(90); return { d: d() }; };
  }
  const slow = S.slow; const out = {}; const r = slow?.river;
  // 川（PBI-75e1a1）は円の代わりに、水の真ん中の 4 点（左右へ動いても水から出ない所）で測る
  const spots = [...(slow?.spots ?? []), ...(r ? [-10, -4, 4, 9].map((x) => ({ x, z: r.z + r.bend * Math.sin(x * r.bendK + r.phase) })) : [])];
  for (const [name, act] of Object.entries(acts)) {
    const base = act(17, 1); let worst = null; const want = slow?.scale ?? 1;
    for (const s of spots) { const r = act(s.x, s.z); if (!worst || Math.abs(r.d / base.d - want) > Math.abs(worst.d / base.d - want)) worst = r; }
    out[name] = { in: worst?.d ?? null, out: base.d, ratio: worst ? worst.d / base.d : null, legsIn: worst, legsOut: base };
  }
  return { scale: slow?.scale ?? 1, spots: spots.length, out };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
  const stage = process.argv.find((a) => a.startsWith('--stage='))?.slice(8) ?? 'desert';
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } }); const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1&stage=${stage}&weapon=spear&enemyBattle=0`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  const r = await page.evaluate(pacing);
  console.log(`${stage} 倍率 ${r.scale}、円 ${r.spots}\n動き | 外 (m) | 中 (m) | 比 | 足: 1m あたりの位相・歩幅の割合 外 / 中`);
  const leg = (l) => (l?.perM ? `${l.perM.toFixed(2)}・${l.walk.toFixed(2)}` : '-');
  for (const [k, v] of Object.entries(r.out)) console.log(`${k} | ${v.out.toFixed(3)} | ${v.in?.toFixed(3) ?? '-'} | ${v.ratio?.toFixed(3) ?? '-'} | ${leg(v.legsOut)} / ${leg(v.legsIn)}`);
  console.log(`エラー ${errors.length}`, errors.slice(0, 3));
  await browser.close();
}
