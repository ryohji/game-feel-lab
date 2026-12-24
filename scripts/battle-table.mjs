// 敵同士の戦闘の集計表（PBI-69e）を出す: npm run build && node scripts/battle-table.mjs
// 小中大の 6 組 × seed 3 個を描画なしで 2 回ずつ回し、2 回とも同じ値か・命中数がヒット列の数え直しと合うかを確かめてから Markdown の表を出す。
// 引数で層を足せる（例: node scripts/battle-table.mjs enemyTarget=1）。組・seed・長さは src/tuning.ts の ENEMY_BATTLE.report、指標の定義は src/game/battleLog.ts。
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = resolve(import.meta.dirname, '../dist/index.html');
if (!existsSync(html)) { console.error('dist/index.html がありません。先に npm run build'); process.exit(1); }

const layers = ['enemyAI=1', 'enemyBody=1', 'enemyWeapon=1', 'enemyChain=1', 'enemyBattle=1', ...process.argv.slice(2)];
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1&base=off&${layers.join('&')}`);
  const { a, b, ms } = await page.evaluate(() => {
    const t0 = performance.now();
    const a = window.__battle.report();
    return { a, b: window.__battle.report(), ms: performance.now() - t0 };
  });
  if (JSON.stringify(a) !== JSON.stringify(b)) errors.push('同じ seed の 2 回目が一致しない');
  for (const run of a.runs) {
    for (const row of run.rows) {
      const ids = run.fighters.filter((f) => f.size === row.size).map((f) => f.id);
      const recount = run.hits.filter((h) => ids.includes(h.attacker)).length;
      if (recount !== row.landed) errors.push(`命中数 ${row.landed} ≠ ヒット列 ${recount}: ${run.matchup} seed ${run.seed} ${row.size}`);
    }
  }
  console.log(a.table);
  console.log(`\n${layers.join(' ')} / ${a.runs[0].ticks} tick / ${a.runs.length} 戦 × 2 回 ${(ms / 1000).toFixed(1)}s`);
} finally {
  await browser.close();
}
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK: 2 回とも同じ値、命中数 = ヒット列の数え直し');
