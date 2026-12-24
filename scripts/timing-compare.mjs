// タイミングずれ補正（PBI-69g。層 enemyTiming）の比較: npm run build && node scripts/timing-compare.mjs [最初の seed 最後の seed。既定 4 23]
// enemyTarget ON を土台に、踏み込みの上限 5 点と受付の猶予 5 点を、もう片方が 0（単独の効果）と既定値（実際に使う組）の 2 通りで回し、6 組の合計と組ごとの表を出す。
// 命中率 = 当たった振り / 全振り、受付 = 次の段に入れた数 / 受付が開いた数（両陣営の合計。定義は src/game/battleLog.ts）。判定は丸める前の値で「各点が 1 つ前以上」。
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = resolve(import.meta.dirname, '../dist/index.html');
if (!existsSync(html)) { console.error('dist/index.html がありません。先に npm run build'); process.exit(1); }

const [first, last] = [Number(process.argv[2] ?? 4), Number(process.argv[3] ?? 23)];
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i);
const NAMES = { small: '小', medium: '中', large: '大' };
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&base=off&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1&enemyTarget=1`);
  const { lungeMaxes, linkGraces } = await page.evaluate(() => window.__battle.reportDefaults);
  // timing = null は層 OFF
  const runs = (timing) => page.evaluate(([seeds, timing]) => {
    window.__layers.set('enemyTiming', !!timing);
    return window.__battle.report(seeds, undefined, undefined, timing ?? undefined).runs.map(({ matchup, rows, lunges }) => ({ matchup, rows, lunges }));
  }, [seeds, timing]);
  const name = (r) => r.matchup.map((s) => NAMES[s]).join('対');
  const total = (list, n, of) => list.flatMap((r) => r.rows).reduce((a, w) => [a[0] + w[n], a[1] + w[of]], [0, 0]);
  const rate = ([n, of]) => (of ? (100 * n) / of : NaN);
  const cell = (list, n, of, digits = 1) => { const t = total(list, n, of); return t[1] ? `${rate(t).toFixed(digits)}%` : 'なし'; };
  const small = (list) => list.map((r) => ({ ...r, rows: r.rows.filter((w) => w.size === 'small') }));

  const table = async (title, points, columns) => {
    const results = [];
    for (const p of points) results.push({ ...p, list: await runs(p.timing) });
    const combos = [...new Set(results[0].list.map(name))];
    const of = (list, m) => list.filter((r) => name(r) === m);
    console.log(`\n${title}`);
    for (const c of columns) {
      const rows = (r) => (c.small ? small(r.list) : r.list);
      const v = results.map((r) => rate(total(rows(r), ...c.keys)));
      const on = v.filter((_, i) => results[i].timing);
      console.log(`${c.label}: ${on.every((x, i) => i === 0 || x >= on[i - 1]) ? '下がらない' : '下がる点がある'}`);
      const names = c.small ? combos.filter((m) => m.includes('小')) : combos;
      console.log(`| ${c.label} | 6 組合計 | ${names.map((m) => (c.small ? `${m}の小` : m)).join(' | ')} | 踏み込んだ振り | 1 振りの最大 (m) |\n|${' --- |'.repeat(names.length + 4)}`);
      for (const r of results) {
        const [n, all] = total(rows(r), ...c.keys);
        console.log(`| ${r.label} | ${rate([n, all]).toFixed(2)}% (${n}/${all}) | ${names.map((m) => cell(c.small ? small(of(r.list, m)) : of(r.list, m), ...c.keys)).join(' | ')} | ${r.list.reduce((k, x) => k + x.lunges.count, 0)} | ${Math.max(...r.list.map((x) => x.lunges.max)).toFixed(3)} |`);
      }
    }
    for (const r of results) {
      const cap = r.timing?.lungeMax;
      const max = Math.max(...r.list.map((x) => x.lunges.max));
      if (cap !== undefined && max > cap + 1e-9) errors.push(`踏み込み ${max} が上限 ${cap} を超えた`);
    }
  };
  const HIT = { label: '命中率', keys: ['landed', 'swings'] };
  const LINK = { label: '連撃の受付', keys: ['linked', 'linkOpened'] };
  const SMALL = { ...LINK, label: '小の連撃の受付', small: true };
  console.log(`seed ${first}〜${last}`);
  const lunge = (rest) => lungeMaxes.map((lungeMax) => ({ label: `${lungeMax}m`, timing: { lungeMax, ...rest } }));
  const grace = (rest) => linkGraces.map((linkGrace) => ({ label: `${linkGrace} tick`, timing: { linkGrace, ...rest } }));
  await table('踏み込みの上限（猶予 0）', [{ label: '層 OFF', timing: null }, ...lunge({ linkGrace: 0 })], [HIT, LINK, SMALL]);
  await table('踏み込みの上限（猶予は既定値）', lunge({}), [HIT]);
  await table('受付の猶予（踏み込み 0）', grace({ lungeMax: 0 }), [LINK, SMALL]);
  await table('受付の猶予（踏み込みは既定値）', grace({}), [LINK]);
} finally {
  await browser.close();
}
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
