// 狙い選び（PBI-69f。層 enemyTarget）の OFF/ON 比較: npm run build && node scripts/target-compare.mjs [確認用の seed の数。既定 20]
// 69e の __battle.report をそのまま使い、同じ seed どうしで命中率（当たった振り / 全振り。両陣営の合計）を並べる。
// 続けて、保持時間 ENEMY_BATTLE.report.holdTimes ごとの狙いの切り替え回数を出す。どちらも基準の seed（1〜3）と、その続きの seed の 2 通り。
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = resolve(import.meta.dirname, '../dist/index.html');
if (!existsSync(html)) { console.error('dist/index.html がありません。先に npm run build'); process.exit(1); }

const extra = Number(process.argv[2] ?? 20);
const NAMES = { small: '小', medium: '中', large: '大' };
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&base=off&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1`);
  const { seeds: base, holdTimes } = await page.evaluate(() => window.__battle.reportDefaults);
  // 1 戦 = { 組, 当たり, 振り, 切り替え }
  const runs = (on, seeds, target) => page.evaluate(([on, seeds, target]) => {
    window.__layers.set('enemyTarget', on);
    return window.__battle.report(seeds, undefined, target).runs.map((r) => ({
      seed: r.seed, matchup: r.matchup, switches: r.switches,
      landed: r.rows.reduce((n, w) => n + w.landed, 0), swings: r.rows.reduce((n, w) => n + w.swings, 0),
    }));
  }, [on, seeds, target]);
  const sum = (list, key) => list.reduce((n, r) => n + r[key], 0);
  const name = (r) => r.matchup.map((s) => NAMES[s]).join('対');
  const rate = (list) => (100 * sum(list, 'landed')) / sum(list, 'swings');
  const cell = (list) => `${rate(list).toFixed(1)}% (${sum(list, 'landed')}/${sum(list, 'swings')})`;

  const compare = async (seeds) => {
    const [off, on] = [await runs(false, seeds), await runs(true, seeds)];
    console.log(`\n命中率 seed ${seeds[0]}〜${seeds.at(-1)}\n| 組 | OFF | ON | 差 | 上がった seed | 切り替え OFF→ON |\n| --- | --- | --- | --- | --- | --- |`);
    let up = 0;
    for (const m of new Set(off.map(name))) {
      const [a, b] = [off, on].map((l) => l.filter((r) => name(r) === m));
      const d = rate(b) - rate(a);
      if (d > 0) up++;
      const wins = a.filter((r, i) => rate([b[i]]) > rate([r])).length;
      console.log(`| ${m} | ${cell(a)} | ${cell(b)} | ${d > 0 ? '+' : ''}${d.toFixed(1)} | ${wins}/${a.length} | ${sum(a, 'switches')}→${sum(b, 'switches')} |`);
    }
    console.log(`上がった組 ${up}/6`);
  };
  const sweep = async (seeds) => {
    const totals = [];
    for (const holdTime of holdTimes) totals.push(sum(await runs(true, seeds, { holdTime }), 'switches'));
    const falls = totals.every((n, i) => i === 0 || n < totals[i - 1]);
    console.log(`切り替え回数 seed ${seeds[0]}〜${seeds.at(-1)}（6 組の合計）保持 ${holdTimes.join('/')}s: ${totals.join(' / ')} ${falls ? '単調に減る' : '単調でない'}`);
  };
  const more = Array.from({ length: extra }, (_, i) => Math.max(...base) + 1 + i);
  const sets = extra > 0 ? [base, more] : [base];
  for (const seeds of sets) await compare(seeds);
  console.log('');
  for (const seeds of sets) await sweep(seeds);
} finally {
  await browser.close();
}
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
