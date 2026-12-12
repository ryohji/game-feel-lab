// スモークテスト: dist/index.html を file:// で開き、Space で斬撃 → swings/hits を確認、斬撃中にスクショ保存。
import { createRequire } from 'node:module';
import { existsSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch {
  console.error('smoke: playwright を解決できません（NODE_PATH を確認）');
  process.exit(1);
}

const root = resolve(import.meta.dirname, '..');
const html = resolve(root, 'dist/index.html');
if (!existsSync(html)) {
  console.error('smoke: dist/index.html がありません。先に npm run build');
  process.exit(1);
}

const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  await page.goto(pathToFileURL(html).href);
  await page.waitForTimeout(1500);
  await page.keyboard.press('Space');
  await page.waitForTimeout(120); // 斬撃の途中
  mkdirSync(resolve(root, 'screenshots'), { recursive: true });
  await page.screenshot({ path: resolve(root, 'screenshots/smoke.png') });
  await page.waitForTimeout(800); // 斬撃完了を待つ
  const gfl = await page.evaluate(() => window.__gfl);
  if (!gfl) errors.push('window.__gfl がない');
  else {
    if (!(gfl.swings >= 1)) errors.push(`swings=${gfl.swings} (>=1 を期待)`);
    if (!(gfl.hits >= 1)) errors.push(`hits=${gfl.hits} (>=1 を期待)`);
    console.log(`smoke: swings=${gfl.swings} hits=${gfl.hits}`);
  }
} finally {
  await browser.close();
}

if (errors.length) {
  console.error(`smoke: FAIL (${errors.length} errors)`);
  errors.forEach((e) => console.error('  ' + e));
  process.exit(1);
}
console.log('smoke: OK (0 errors) -> screenshots/smoke.png');
