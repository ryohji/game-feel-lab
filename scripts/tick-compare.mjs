// 2 つのビルドの敵の動きが毎 tick 一致するかを確かめる（PBI-69h）。層を足した後に「層 OFF は前の版と同じ」を示すのに使う。
//   git worktree add --detach /tmp/base ed1b3f2 && ln -s $PWD/node_modules /tmp/base/node_modules && (cd /tmp/base && npm run build)
//   npm run build && node scripts/tick-compare.mjs /tmp/base/dist/index.html
// 比べるもの: 毎 step の 6 体の位置（丸めなし）・状態・向き・振りの記録と、当たりの列。戦闘は 6 組 × seed 1〜3 × 3600 tick、プレイヤー狙いは 3600 tick。
// ずれ補正の猶予の既定は 69h で 4 → 0 に変えたので、linkGrace は両方に同じ値（0 と 4）を渡す。プレイヤー狙いは値を渡せないので enemyTiming OFF だけ。
// 新しい層 enemyTuned は、1 戦だけ ON で回してから OFF に戻した後の値で比べる（層のない古いビルドでは何もしない）。
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
if (!process.argv[2]) { console.error('使い方: node scripts/tick-compare.mjs <前の版の dist/index.html>'); process.exit(1); }
const builds = [resolve(process.argv[2]), resolve(import.meta.dirname, '../dist/index.html')];
const BATTLE = ['enemyAI', 'enemyBody', 'enemyWeapon', 'enemyBattle'];
const CONFIGS = [
  { layers: BATTLE },
  { layers: [...BATTLE, 'enemyChain'] },
  { layers: [...BATTLE, 'enemyChain', 'enemyTarget'] },
  { layers: [...BATTLE, 'enemyChain', 'enemyTiming'], timing: { linkGrace: 4 } },
  { layers: [...BATTLE, 'enemyChain', 'enemyTarget', 'enemyTiming'], timing: { linkGrace: 0 } },
  { layers: [...BATTLE, 'enemyChain', 'enemyTarget', 'enemyTiming'], timing: { linkGrace: 4 } },
  { layers: ['enemyAI'] },
  { layers: ['enemyAI', 'enemyBody', 'enemyWeapon', 'enemyChain'] },
];

const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const trace = async (file, { layers, timing }) => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&${layers.map((l) => `${l}=1`).join('&')}`);
  const out = await page.evaluate(([battle, timing]) => {
    const B = window.__battle; const A = window.__ai; const E = window.__enemies;
    const step = B.deps.step;
    // 文字列を 2 本の 32 bit ハッシュに畳む（毎 tick の値を全部持つと大きすぎる）
    let h1 = 0; let h2 = 0; let ticks = 0;
    const swung = new Set(); // この戦闘で予兆に入った敵。振りの記録は前の戦闘の値が次の予兆まで残るので、入ってから（lead は判定が出てから、lunged は振り始めてから）比べる
    const eat = (s) => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = (Math.imul(h1, 31) + c) | 0; h2 = Math.imul(h2 ^ c, 16777619); } };
    B.deps.step = () => {
      step(); ticks++;
      eat(E.map((e) => {
        if (A.stateOf(e.id) === 'telegraph') swung.add(e.id);
        const l = A.swingLog(e.id);
        return [e.root.position.x, e.root.position.z, A.stateOf(e.id), A.facingOf(e.id), ...(swung.has(e.id) ? [l.active > 0 ? l.lead : null, l.active, l.steps, l.linkOpen, l.steps.length ? l.lunged : null] : [])].join();
      }).join('|'));
    };
    const marks = [];
    const done = (name) => { marks.push(`${name} ${ticks} ${h1} ${h2}`); h1 = h2 = ticks = 0; };
    if (battle) {
      if ('tuned' in B) { window.__layers.set('enemyTuned', true); B.run(1, 600, ['small', 'large']); window.__layers.set('enemyTuned', false); h1 = h2 = ticks = 0; }
      for (const m of B.reportDefaults?.matchups ?? []) for (const seed of [1, 2, 3]) { swung.clear(); const r = B.run(seed, 3600, m, undefined, timing); eat(JSON.stringify(r.hits)); done(`${m} seed ${seed}`); }
    } else { for (let i = 0; i < 3600; i++) B.deps.step(); done('player'); }
    return marks;
  }, [layers.includes('enemyBattle'), timing]);
  await page.close();
  return out;
};
try {
  for (const c of CONFIGS) {
    const [a, b] = [await trace(builds[0], c), await trace(builds[1], c)];
    const bad = b.filter((x, i) => x !== a[i]);
    const name = `${c.layers.join('+')}${c.timing ? ` linkGrace=${c.timing.linkGrace}` : ''}`;
    if (!a.length || a.length !== b.length || bad.length) errors.push(`${name}: ${bad.length}/${a.length} 件が不一致`);
    console.log(`${bad.length ? '不一致' : '一致'} ${a.length - bad.length}/${a.length}: ${name}`);
  }
} finally {
  await browser.close();
}
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK: 毎 tick 一致');
