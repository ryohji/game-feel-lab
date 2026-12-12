// スモークテスト: dist/index.html を file:// で開き、2 秒後にエラー 0 ならスクショ保存。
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
  await page.waitForTimeout(2000);
  if (errors.length === 0) {
    mkdirSync(resolve(root, 'screenshots'), { recursive: true });
    await page.screenshot({ path: resolve(root, 'screenshots/smoke.png') });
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
