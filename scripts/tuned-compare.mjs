// 敵の調整（PBI-69h。層 enemyTuned）の前後の表: npm run build && node scripts/tuned-compare.mjs [最初の seed 最後の seed。既定 4 23] [差し替えの JSON]
// 土台は enemyTarget + enemyTiming ON。前 = enemyTuned OFF、後 = ON、もう 1 つ = ON で大の踏ん張りだけ外す。seed の全戦を合計し、組 × 振る側の体格ごとに出す。
// 値を試す時は JSON を渡す（例: 101 120 '{"small":{"telegraphTime":0.5}}'）。値選びは seed 101〜120 だけで行い、4〜23 は最後の判定に使う。
// 振り出し遅れは戦ごとの中央値の範囲、ヒット間隔は同じ 1 体の連続した当たりの間の中央値（全戦をまとめる）、大の当て数は 1 戦（3 体 60 秒）の平均。定義は src/game/battleLog.ts
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = resolve(import.meta.dirname, '../dist/index.html');
if (!existsSync(html)) { console.error('dist/index.html がありません。先に npm run build'); process.exit(1); }

const [first, last] = [Number(process.argv[2] ?? 4), Number(process.argv[3] ?? 23)];
const override = process.argv[4] ? JSON.parse(process.argv[4]) : {};
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i);
const NAMES = { small: '小', medium: '中', large: '大' };
const SIZES = Object.keys(NAMES);
const MIN_LEAD_GAP = 8; // 受け入れ条件: 隣り合う体格の振り出し遅れの差 (tick)
const errors = [];
const median = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return !s.length ? null : s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const sum = (list, k) => list.reduce((n, r) => n + (r[k] ?? 0), 0);
const pc = (n, of) => (of ? `${((100 * n) / of).toFixed(1)}% (${n}/${of})` : 'なし');

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&base=off&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1&enemyTarget=1&enemyTiming=1`);
  const runs = (tuned) => page.evaluate(([seeds, tuned]) => {
    window.__layers.set('enemyTuned', !!tuned);
    // 行ごとにヒット間隔の元の値も付ける
    return window.__battle.report(seeds, undefined, undefined, undefined, tuned ?? undefined).runs.flatMap((r) => r.rows.map((row) => {
      const ids = r.fighters.filter((f) => f.size === row.size).map((f) => f.id);
      const gaps = ids.flatMap((id) => { const at = r.hits.filter((h) => h.attacker === id).map((h) => h.tick); return at.slice(1).map((t, i) => t - at[i]); });
      return { ...row, matchup: r.matchup, seed: r.seed, gaps };
    }));
  }, [seeds, tuned]);
  const variants = [
    { label: '前（OFF）', rows: await runs(null) },
    { label: '後（ON）', rows: await runs(override) },
    { label: '後・大の踏ん張りなし', rows: await runs({ ...override, large: { ...override.large, armor: false } }) },
  ];
  const leads = (rows) => { const v = rows.map((r) => r.lead).filter((x) => x !== null); return v.length ? (Math.min(...v) === Math.max(...v) ? `${v[0]}` : `${Math.min(...v)}〜${Math.max(...v)}`) : 'なし'; };
  const line = (rows) => [leads(rows), pc(sum(rows, 'landed'), sum(rows, 'swings')), pc(sum(rows, 'linked'), sum(rows, 'linkOpened')), median(rows.flatMap((r) => r.gaps)) ?? 'なし', sum(rows, 'cut'),
    rows.some((r) => r.armored !== null) ? pc(sum(rows, 'armored'), sum(rows, 'taken')) : 'なし'];
  const HEAD = ['振り出し遅れ', '命中率', '連撃の受付', 'ヒット間隔', '潰れ', '踏ん張り中/受けた数'];
  const table = (title, groups) => {
    console.log(`\n${title}\n| | 振る側 | 条件 | ${HEAD.join(' | ')} |\n|${' --- |'.repeat(HEAD.length + 3)}`);
    for (const [name, side, pick] of groups) for (const v of variants) console.log(`| ${name} | ${side} | ${v.label} | ${line(v.rows.filter(pick)).join(' | ')} |`);
  };
  console.log(`seed ${first}〜${last}${process.argv[4] ? ` 差し替え ${process.argv[4]}` : ''}`);
  table('6 組合計', [['合計', '全部', () => true], ...SIZES.map((s) => ['合計', NAMES[s], (r) => r.size === s])]);
  const matchups = [...new Set(variants[0].rows.map((r) => r.matchup.join()))].map((m) => m.split(','));
  table('組ごと', matchups.flatMap((m) => [...new Set(m)].map((s) => [m.map((x) => NAMES[x]).join('対'), NAMES[s], (r) => r.matchup.join() === m.join() && r.size === s])));

  console.log(`\n大の当て数（1 戦の平均。大対大は 6 体、ほかは 3 体）\n| 条件 | ${matchups.filter((m) => m.includes('large')).map((m) => m.map((x) => NAMES[x]).join('対')).join(' | ')} | 合計 |\n| --- | --- | --- | --- | --- |`);
  for (const v of variants) {
    const n = matchups.filter((m) => m.includes('large')).map((m) => sum(v.rows.filter((r) => r.size === 'large' && r.matchup.join() === m.join()), 'landed'));
    console.log(`| ${v.label} | ${n.map((x) => (x / seeds.length).toFixed(1)).join(' | ')} | ${n.reduce((a, b) => a + b, 0)} |`);
  }
  for (const v of variants) {
    const range = SIZES.map((s) => v.rows.filter((r) => r.size === s && r.lead !== null).map((r) => r.lead));
    const gaps = [0, 1].map((i) => Math.min(...range[i + 1]) - Math.max(...range[i]));
    console.log(`${v.label}: 振り出し遅れの差（全戦で最も小さい差） 小→中 ${gaps[0]}・中→大 ${gaps[1]} tick → ${gaps.every((g) => g >= MIN_LEAD_GAP) ? '達成' : '未達'}（条件 ${MIN_LEAD_GAP} 以上）`);
  }
} finally {
  await browser.close();
}
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
