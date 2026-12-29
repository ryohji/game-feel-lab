// 接近（approach）のまま位置が変わらない敵がいないかを確かめる（PBI-78）: npm run build && node scripts/enemy-stall.mjs [調べる dist/index.html] [--stage=rocky（PBI-75d2b2。省略 = 草原）]
// プレイヤー静止と、敵同士の戦闘 seed 1〜5 を、既定（全部 ON）と base=off + 敵の層で 10800 tick ずつ回す。60 tick 以上続いた敵の数・最初に 60 tick に達した tick・その時の的との差を出す。
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? resolve(import.meta.dirname, '../dist/index.html'));
const STAGE = process.argv.filter((a) => a.startsWith('--stage=')).map((a) => `&stage=${a.slice(8)}`).join('');
const TICKS = 10800;
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  for (const [name, query] of [['既定', ''], ['base=off + 敵の層', '&base=off&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1']]) {
    for (const seed of [0, 1, 2, 3, 4, 5]) { // 0 = 戦闘なし（プレイヤー静止）
      const page = await browser.newPage();
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(`${pathToFileURL(html).href}?fixedClock=1&smokeHold=1${STAGE}${query}&enemyBattle=${seed ? 1 : 0}`);
      const r = await page.evaluate(([seed, ticks]) => {
        const B = window.__battle; const A = window.__ai;
        if (seed) B.configure({ seed });
        const s = window.__enemies.map((e) => ({ e, x: NaN, z: NaN, run: 0, max: 0, first: 0 }));
        for (let n = 1; n <= ticks; n++) {
          B.deps.step();
          for (const o of s) {
            const p = o.e.root.position;
            o.run = A.stateOf(o.e.id) === 'approach' && Math.hypot(p.x - o.x, p.z - o.z) < 1e-9 ? o.run + 1 : 0;
            if (o.run === 60 && !o.first) o.first = n;
            o.max = Math.max(o.max, o.run); o.x = p.x; o.z = p.z;
          }
        }
        return { stalled: s.filter((o) => o.first).length, first: s.map((o) => o.first), max: Math.max(...s.map((o) => o.max)), battle: B.active, hits: seed ? B.hits.length : A.playerHits };
      }, [seed, TICKS]);
      if (r.battle !== !!seed || !r.hits) errors.push(`${name} seed ${seed}: 戦闘の有無が違う/当たりがない ${JSON.stringify(r)}`);
      if (r.stalled) errors.push(`${name} ${seed ? `戦闘 seed ${seed}` : 'プレイヤー静止'}: 停止 ${r.stalled} 体`);
      console.log(`${name} ${seed ? `戦闘 seed ${seed}` : 'プレイヤー静止'}: 停止 ${r.stalled} 体 / 最長 ${r.max} tick / 最初に 60 tick に達した tick ${r.first.join(',')} / 当たり ${r.hits}`);
      await page.close();
    }
  }
} finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK: 停止 0');
