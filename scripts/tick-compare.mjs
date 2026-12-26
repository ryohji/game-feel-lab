// 2 つのビルドの敵の動きが毎 tick 一致するかを確かめる（PBI-69h）。層を足した後に「層 OFF は前の版と同じ」を示すのに使う。
//   git worktree add --detach /tmp/base ed1b3f2 && ln -s $PWD/node_modules /tmp/base/node_modules && (cd /tmp/base && npm run build)
//   npm run build && node scripts/tick-compare.mjs /tmp/base/dist/index.html
// 比べるもの: 毎 step の 6 体の位置（丸めなし）・状態・向き・振りの記録と、当たりの列。戦闘は 6 組 × seed 1〜3 × 3600 tick、プレイヤー狙いは 3600 tick。
// ずれ補正の猶予の既定は 69h で 4 → 0 に変えたので、linkGrace は両方に同じ値（0 と 4）を渡す。プレイヤー狙いは値を渡せないので enemyTiming OFF だけ。
// 新しい層 enemyTuned は、1 戦だけ ON で回してから OFF に戻した後の値で比べる（層のない古いビルドでは何もしない）。
// PBI-73a: 続けて、プレイヤー操作の台本（play-input.mjs）を base=off の全武器 × 3 構成（既定 / 敵 AI・防御・ジャンプ ON / 全層 ON）× 3600 tick で比べる
// PBI-73c1: さらに既定（全 ON）の全武器と、途中で武器を切り替える構成（base=off / 既定）も比べる。調整値つき URL の 2 構成は、URL の調整値を無視するようにした 73c3c で外した。引数 2 に play を付けると操作の台本だけ
// PBI-73d1b1: 引数 2 に switch を付けると、全部 ON と swWeapon=0 の全武器・武器の切替だけ（細かい層を大スイッチに置き換えた時の確認。base=off は対象外の時に使う）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS } from './play-input.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
if (!process.argv[2]) { console.error('使い方: node scripts/tick-compare.mjs <前の版の dist/index.html>'); process.exit(1); }
const MODE = process.argv[3]; // なし / play / switch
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
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&base=off&${layers.map((l) => `${l}=1`).join('&')}`);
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
  for (const c of MODE ? [] : CONFIGS) {
    const [a, b] = [await trace(builds[0], c), await trace(builds[1], c)];
    const bad = b.filter((x, i) => x !== a[i]);
    const name = `${c.layers.join('+')}${c.timing ? ` linkGrace=${c.timing.linkGrace}` : ''}`;
    if (!a.length || a.length !== b.length || bad.length) errors.push(`${name}: ${bad.length}/${a.length} 件が不一致`);
    console.log(`${bad.length ? '不一致' : '一致'} ${a.length - bad.length}/${a.length}: ${name}`);
  }
  // プレイヤー操作。乱数は種を固定する（火花・数字のばらつき）
  const playTrace = async (file, q, base = 'base=off&', swap = 0) => {
    const page = await browser.newPage();
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { let r = 7; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&${base}${q}`);
    const out = await page.evaluate(play, { seed: 5, ticks: 3600, scene: 10, swap });
    const ids = await page.evaluate(() => window.__layers.ids());
    await page.close();
    return { ...out, ids };
  };
  const { ids } = await playTrace(builds[0], '');
  if (MODE !== 'switch') for (const [name, q] of [['既定', ''], ['敵 AI・防御・ジャンプ ON', '&enemyAI=1&playerHurt=1&defense=1&jump=1&hitFeedback=1'], ['全層 ON（enemyBattle 以外）', `&enemyAI=1&${ids.filter((i) => i !== 'enemyBattle').map((i) => `${i}=1`).join('&')}`]]) for (const w of WEAPONS) {
    const [a, b] = [await playTrace(builds[0], `weapon=${w}${q}`), await playTrace(builds[1], `weapon=${w}${q}`)];
    const same = a.marks.join() === b.marks.join();
    if (!same) errors.push(`操作 ${name} ${w}: 不一致`);
    console.log(`${same ? '一致' : '不一致'}: 操作 ${name} ${w} ${a.g.tick} tick 振り ${a.g.swings} 当たり ${a.g.hits} 被弾 ${a.g.playerHits}`);
  }
  const SWAP = 300; // 9 武器を一周以上（3600 / 300 = 12 回）
  for (const [name, q, base, swap] of [
    ...WEAPONS.map((w) => [`全部 ON ${w}`, `weapon=${w}`, '', 0]),
    ...(MODE === 'switch' ? [...WEAPONS.map((w) => [`swWeapon OFF ${w}`, `weapon=${w}&swWeapon=0`, '', 0]), ['swWeapon OFF 武器を切替', 'swWeapon=0', '', SWAP]]
      : [['base=off 武器を切替', 'enemyAI=1&hitFeedback=1&hitReaction=1', 'base=off&', SWAP]]),
    ['全部 ON 武器を切替', '', '', SWAP],
  ]) {
    const [a, b] = [await playTrace(builds[0], q, base, swap), await playTrace(builds[1], q, base, swap)];
    const same = a.marks.join() === b.marks.join();
    if (!same) errors.push(`操作 ${name}: 不一致`);
    console.log(`${same ? '一致' : '不一致'}: 操作 ${name} ${a.g.tick} tick 振り ${a.g.swings} 当たり ${a.g.hits} 被弾 ${a.g.playerHits} 最後の武器 ${a.g.weapon}`);
  }
} finally {
  await browser.close();
}
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK: 毎 tick 一致');
