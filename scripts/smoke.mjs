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

const TOTAL_ENEMIES = 6; // src/tuning.ts ENEMIES.distances の長さ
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
    if (gfl.weapon !== 'sword') errors.push(`weapon=${gfl.weapon} (sword を期待)`);
    if (!(gfl.swings >= 1)) errors.push(`swings=${gfl.swings} (>=1 を期待)`);
    // 配置は剣の半径の内外が混在: 1 振りで一部だけ当たる（全員同時ヒットしない）
    if (gfl.stoppedSteps !== 0 || gfl.sparks !== 0 || gfl.trail !== 0 || gfl.flashing !== 0 || gfl.displaced !== 0 || gfl.deformed !== 0 || gfl.damageNumbers !== 0 || gfl.combo !== 0) errors.push(`層OFF なのにフィードバックが動いた ${JSON.stringify(gfl)}`);
    if (!(gfl.hits >= 1 && gfl.hits < TOTAL_ENEMIES)) errors.push(`hits=${gfl.hits} (1..${TOTAL_ENEMIES - 1} を期待)`);
    console.log(`smoke: weapon=${gfl.weapon} swings=${gfl.swings} hits=${gfl.hits}`);
  }
  // 層トグル: 既定 OFF → ボタンクリックで ON → スクショ（層 ON）→ API で OFF に戻す
  const L = () => page.evaluate(() => window.__layers && Object.fromEntries(window.__layers.ids().map((id) => [id, window.__layers.isOn(id)])));
  const before = await L();
  if (!before) errors.push('window.__layers がない');
  else {
    if (Object.values(before).some(Boolean)) errors.push(`既定で ON の層がある: ${JSON.stringify(before)}`);
    await page.click('button[data-layer="hitFeedback"]');
    const after = await L();
    if (!after.hitFeedback) errors.push('トグルクリックで hitFeedback が ON にならない');
    await page.click('button[data-layer="hitReaction"]');
    after.hitReaction = (await L()).hitReaction;
    if (!after.hitReaction) errors.push('トグルクリックで hitReaction が ON にならない');
    await page.evaluate(() => { window.__gfl.freezeFx = true; }); // 撮影遅延で火花が消えないよう凍結
    await page.keyboard.press('Space');
    // ヒット直後の火花を写す: 火花が出た瞬間にスクショ
    const sparked = await page.waitForFunction(() => window.__gfl.sparks > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    const trailed = await page.evaluate(() => window.__gfl.trail > 1);
    const flashed = await page.evaluate(() => window.__gfl.flashing > 0);
    const deformedSeen = page.waitForFunction(() => window.__gfl.deformed > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.screenshot({ path: resolve(root, 'screenshots/smoke-layers-on.png') });
    if (!sparked) errors.push('層ON でヒットしても火花が出ない');
    if (!trailed) errors.push('層ON で斬撃の軌跡が出ない');
    if (!flashed) errors.push('層2 ON でヒットしても白フラッシュしない');
    await page.evaluate(() => { window.__gfl.freezeFx = false; });
    if (!(await deformedSeen)) errors.push('層2 ON でヒットしてもスクワッシュ/よろめきしない');
    await page.waitForTimeout(800);
    const g2 = await page.evaluate(() => window.__gfl);
    if (!(g2.swings >= 2)) errors.push(`層ON後の斬撃が走らない swings=${g2.swings}`);
    if (!(g2.stoppedSteps > 0)) errors.push('層ON でヒットストップが働かない');
    if (g2.sparks !== 0) errors.push(`火花が寿命で消えない sparks=${g2.sparks}`);
    if (g2.trail !== 0) errors.push(`軌跡が寿命で消えない trail=${g2.trail}`);
    if (!(g2.displaced > 0)) errors.push('層2 ON でノックバックしない');
    if (g2.flashing !== 0) errors.push(`白フラッシュが消えない flashing=${g2.flashing}`);
    if (g2.deformed !== 0) errors.push(`スクワッシュ/よろめきが戻らない deformed=${g2.deformed}`);
    // 部品 OFF: 変形中に スクワッシュ・よろめき を個別 OFF → 初期スケール・回転へ戻る → ON に戻す
    await page.keyboard.press('Space');
    const midDeform = await page.waitForFunction(() => window.__gfl.deformed > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.click('button[data-option="squash"]');
    await page.click('button[data-option="stagger"]');
    await page.waitForTimeout(100);
    const gp = await page.evaluate(() => window.__gfl);
    if (midDeform && gp.deformed !== 0) errors.push(`部品 OFF でスケール・回転が戻らない deformed=${gp.deformed}`);
    if (!midDeform) errors.push('部品 OFF 確認用のヒットで変形しない');
    await page.click('button[data-option="squash"]');
    await page.click('button[data-option="stagger"]');
    await page.waitForTimeout(600);
    console.log(`smoke: layer ON stoppedSteps=${g2.stoppedSteps} sparks(peak seen)=${sparked} trail(seen)=${trailed}`);
    await page.evaluate(() => window.__layers.set('hitFeedback', false));
    await page.evaluate(() => window.__layers.set('hitReaction', false));
    await page.waitForTimeout(100);
    const g3 = await page.evaluate(() => window.__gfl);
    if (g3.displaced !== 0 || g3.flashing !== 0 || g3.deformed !== 0) errors.push(`層2 OFF で元に戻らない ${JSON.stringify(g3)}`);
    // 層3a カメラシェイク: ON → ヒットで揺れる → 減衰して 0 → 揺れ中に OFF で即オフセット 0
    if (g3.shake !== 0) errors.push(`層3a OFF なのにカメラが揺れた shake=${g3.shake}`);
    await page.click('button[data-layer="cameraShake"]');
    if (!(await L()).cameraShake) errors.push('トグルクリックで cameraShake が ON にならない');
    await page.keyboard.press('Space');
    const shook = await page.waitForFunction(() => window.__gfl.shake > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!shook) errors.push('層3a ON でヒットしてもカメラが揺れない');
    else await page.screenshot({ path: resolve(root, 'screenshots/smoke-shake.png') });
    const settled = await page.waitForFunction(() => window.__shake.trauma === 0 && window.__gfl.shake === 0 && window.__shake.deviation() < 1e-6, null, { timeout: 2000, polling: 'raf' }).then(() => true, () => false);
    if (!settled) errors.push(`カメラシェイクが減衰して基準に戻らない trauma=${await page.evaluate(() => window.__shake.trauma)}`);
    await page.waitForTimeout(300); // 斬撃完了を待つ
    await page.keyboard.press('Space');
    const shook2 = await page.waitForFunction(() => window.__gfl.shake > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => window.__layers.set('cameraShake', false));
    const off = await page.evaluate(() => ({ shake: window.__gfl.shake, trauma: window.__shake.trauma, dev: window.__shake.deviation() }));
    if (!shook2) errors.push('OFF 確認用のヒットでカメラが揺れない');
    if (off.shake !== 0 || off.trauma !== 0 || off.dev > 1e-6) errors.push(`層3a OFF でカメラが基準に戻らない ${JSON.stringify(off)}`);
    console.log(`smoke: cameraShake shook=${shook} settled=${settled} offDev=${off.dev}`);
    // 層3b UI（ダメージ数字）: ON → ヒットで数字が出る（撮影）→ 寿命で消える → 表示中に OFF で即消える
    await page.waitForTimeout(300);
    await page.click('button[data-layer="uiFeedback"]');
    if (!(await L()).uiFeedback) errors.push('トグルクリックで uiFeedback が ON にならない');
    await page.evaluate(() => { window.__gfl.freezeFx = true; });
    await page.keyboard.press('Space');
    const popped = await page.waitForFunction(() => window.__gfl.damageNumbers >= 2, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!popped) errors.push('層3b ON でヒットしてもダメージ数字が出ない');
    else await page.screenshot({ path: resolve(root, 'screenshots/smoke-damage-numbers.png') });
    const dnText = await page.evaluate(() => [...document.querySelectorAll('[data-ui="damageNumbers"] > div')].filter((d) => d.style.display !== 'none').map((d) => d.textContent));
    if (popped && !dnText.every((t) => /^\d+$/.test(t))) errors.push(`ダメージ数字の表示が数字でない ${JSON.stringify(dnText)}`);
    await page.evaluate(() => { window.__gfl.freezeFx = false; });
    const faded = await page.waitForFunction(() => window.__gfl.damageNumbers === 0, null, { timeout: 3000, polling: 'raf' }).then(() => true, () => false);
    if (!faded) errors.push('ダメージ数字が寿命で消えない');
    await page.keyboard.press('Space');
    const popped2 = await page.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => window.__layers.set('uiFeedback', false));
    const dnOff = await page.evaluate(() => window.__gfl.damageNumbers);
    if (!popped2) errors.push('OFF 確認用のヒットでダメージ数字が出ない');
    if (dnOff !== 0) errors.push(`層3b OFF でダメージ数字が消えない n=${dnOff}`);
    await page.waitForTimeout(500);
    console.log(`smoke: damageNumbers popped=${popped} texts=${JSON.stringify(dnText)} faded=${faded} off=${dnOff}`);
    // 層3b コンボ表示: ON → ヒットで連続数が出る（撮影）→ 猶予切れで消える → 表示中に OFF で即消える
    await page.click('button[data-layer="uiCombo"]');
    if (!(await L()).uiCombo) errors.push('トグルクリックで uiCombo が ON にならない');
    await page.evaluate(() => { window.__gfl.freezeFx = true; });
    await page.keyboard.press('Space');
    const comboShown = await page.waitForFunction(() => window.__gfl.combo >= 2, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    if (!comboShown) errors.push('層3b コンボ ON でヒットしてもコンボ数が出ない');
    else await page.screenshot({ path: resolve(root, 'screenshots/smoke-combo.png') });
    const comboText = await page.evaluate(() => document.querySelector('[data-ui="combo"]').textContent);
    await page.evaluate(() => { window.__gfl.freezeFx = false; });
    const comboBroke = await page.waitForFunction(() => window.__gfl.combo === 0, null, { timeout: 4000, polling: 'raf' }).then(() => true, () => false);
    if (!comboBroke) errors.push('コンボが猶予切れで消えない');
    await page.keyboard.press('Space');
    const comboShown2 = await page.waitForFunction(() => window.__gfl.combo > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
    await page.evaluate(() => window.__layers.set('uiCombo', false));
    const comboOff = await page.evaluate(() => ({ n: window.__gfl.combo, disp: document.querySelector('[data-ui="combo"]').style.display }));
    if (!comboShown2) errors.push('OFF 確認用のヒットでコンボが出ない');
    if (comboOff.n !== 0 || comboOff.disp !== 'none') errors.push(`層3b コンボ OFF で消えない ${JSON.stringify(comboOff)}`);
    await page.keyboard.press('Space');
    await page.waitForTimeout(400);
    if ((await page.evaluate(() => document.querySelector('[data-ui="combo"]').style.display)) !== 'none') errors.push('コンボ OFF 中のヒットで表示が出た');
    console.log(`smoke: combo shown=${comboShown} text=${JSON.stringify(comboText)} broke=${comboBroke} off=${JSON.stringify(comboOff)}`);
    // 調整値スライダー: 既定は閉じる → 開いて動かすと tuning 値が変わる → 初期値リセットで戻る
    const tv = () => page.evaluate(() => window.__tuning && window.__tuning.get('knockbackSpeed'));
    const tv0 = await tv();
    if (tv0 === undefined) errors.push('window.__tuning がない');
    if (await page.isVisible('[data-tuning="body"]')) errors.push('スライダー群が既定で開いている');
    if (await page.isVisible('button[data-option="layersToggle"]')) errors.push('PC 幅で層の折りたたみボタンが出ている');
    await page.click('button[data-option="tuningToggle"]');
    await page.locator('input[data-tuning="knockbackSpeed"]').fill('12');
    const tv1 = await tv();
    if (tv1 !== 12) errors.push(`スライダーで KNOCKBACK.speed が変わらない ${tv0} -> ${tv1}`);
    await page.click('button[data-option="tuningReset"]');
    const tv2 = await tv();
    if (tv2 !== tv0) errors.push(`初期値リセットで戻らない ${tv2} (期待 ${tv0})`);
    console.log(`smoke: tuning knockbackSpeed ${tv0} -> ${tv1} -> reset ${tv2}`);
    console.log(`smoke: layers ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
  }
  // 敵 AI（PBI-13b）: 新しいページで AI ON → 予兆→攻撃でプレイヤーに被弾表示 → 層2 ON で予兆中に斬ると攻撃が潰れる
  {
    const ap = await browser.newPage({ viewport: { width: 960, height: 540 } });
    ap.on('console', (m) => { if (m.type() === 'error') errors.push(`console(ai): ${m.text()}`); });
    ap.on('pageerror', (e) => errors.push(`pageerror(ai): ${e.message}`));
    await ap.goto(pathToFileURL(html).href);
    await ap.waitForTimeout(500);
    await ap.click('button[data-option="enemyAI"]');
    const attacked = await ap.waitForFunction(() => window.__gfl.playerHits > 0, null, { timeout: 6000, polling: 'raf' }).then(() => true, () => false);
    const pflash = await ap.evaluate(() => window.__gfl.playerFlashing > 0);
    if (!attacked) errors.push('敵 AI ON で予兆→攻撃がプレイヤーに当たらない');
    else if (!pflash) errors.push('敵の攻撃が当たってもプレイヤーに被弾表示が出ない');
    else await ap.screenshot({ path: resolve(root, 'screenshots/smoke-ai-attack.png') });
    // 中断: 予兆を長くして、予兆中の敵を斬ってノックバック → その敵の攻撃回数が増えない
    await ap.click('button[data-option="tuningToggle"]');
    await ap.locator('input[data-tuning="aiTelegraphTime"]').fill('3');
    await ap.click('button[data-option="tuningToggle"]');
    await ap.click('button[data-layer="hitReaction"]');
    await ap.waitForFunction(() => window.__gfl.aiAttack === 0 && window.__gfl.aiTelegraph > 0, null, { timeout: 6000, polling: 'raf' }).catch(() => {});
    const ids = ['enemy-0', 'enemy-1', 'enemy-2', 'enemy-3', 'enemy-4', 'enemy-5'];
    const snap = () => ap.evaluate((ids) => ids.map((id) => ({ id, st: window.__ai.stateOf(id), n: window.__ai.attacksOf(id), kb: window.__reaction.isKnockedBack(id) })), ids);
    const pre = await snap();
    await ap.keyboard.press('Space');
    await ap.waitForTimeout(400);
    const post = await snap();
    const known = pre.some((e) => e.st !== undefined);
    const interrupted = pre.filter((e, i) => e.st === 'telegraph' && post[i].st !== 'telegraph' && post[i].st !== 'attack' && post[i].n === e.n);
    if (!known) errors.push('敵 ID が想定と違う（smoke の ids を更新）');
    else if (interrupted.length === 0) errors.push(`予兆中に斬っても攻撃が中断されない pre=${JSON.stringify(pre)} post=${JSON.stringify(post)}`);
    console.log(`smoke: enemyAI attacked=${attacked} playerFlash=${pflash} interrupted=${interrupted.map((e) => e.id)}`);
    await ap.close();
  }
  // スマホ幅・タッチ: 調整値パネルを閉じた状態/開いた状態で、右下タップで攻撃が出る（パネルがタップを吸わない）
  const ctx = await browser.newContext({ viewport: { width: 390, height: 700 }, hasTouch: true, isMobile: true });
  const mp = await ctx.newPage();
  mp.on('pageerror', (e) => errors.push(`pageerror(mobile): ${e.message}`));
  await mp.goto(pathToFileURL(html).href);
  await mp.waitForTimeout(1000);
  const tapAttack = async (state) => {
    const s0 = await mp.evaluate(() => window.__gfl.swings);
    await mp.touchscreen.tap(360, 650);
    await mp.waitForTimeout(500); // 斬撃完了を待つ
    const s1 = await mp.evaluate(() => window.__gfl.swings);
    if (!(s1 > s0)) errors.push(`パネル${state}の状態で右下タップしても攻撃が出ない swings ${s0} -> ${s1}`);
    return s1 - s0;
  };
  const closedSw = await tapAttack('閉じた');
  await mp.touchscreen.tap(...(await (async () => { const b = await mp.locator('button[data-option="tuningToggle"]').boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; })()));
  if (!(await mp.isVisible('[data-tuning="body"]'))) errors.push('タップでスライダー群が開かない');
  const openSw = await tapAttack('開いた');
  console.log(`smoke: mobile tap attack closed=${closedSw} open=${openSw}`);
  // URL 共有: クエリなし = 既定値（空クエリ）。クエリ付き URL を開くと設定が復元され、未知/不正な値は無視される
  const q0 = await mp.evaluate(() => window.__urlState && window.__urlState.query());
  if (q0 !== '') errors.push(`クエリなしで既定値になっていない query=${q0}`);
  const query = 'hitFeedback=1&cameraShake=1&enemyAI=1&sparks=0&hitStopMode=keepMove&knockbackSpeed=12&aiTelegraphTime=1.5&bogus=3&hitStopFirst=abc&hitReaction=maybe&stagger=xyz';
  const up = await ctx.newPage();
  up.on('pageerror', (e) => errors.push(`pageerror(url): ${e.message}`));
  up.on('console', (m) => { if (m.type() === 'error') errors.push(`console(url): ${m.text()}`); });
  await up.goto(`${pathToFileURL(html).href}?${query}`);
  await up.waitForTimeout(500);
  const restored = await up.evaluate(() => ({
    hitFeedback: window.__layers.isOn('hitFeedback'), hitReaction: window.__layers.isOn('hitReaction'), cameraShake: window.__layers.isOn('cameraShake'),
    ai: window.__ai.enabled, sparks: window.__hitFeedbackParts.partOn('sparks'), sfx: window.__hitFeedbackParts.partOn('sfx'),
    mode: window.__hitStop.mode, kb: window.__tuning.get('knockbackSpeed'), tele: window.__tuning.get('aiTelegraphTime'),
    q: window.__urlState.query(),
  }));
  const expect = { hitFeedback: true, hitReaction: false, cameraShake: true, ai: true, sparks: false, sfx: true, mode: 'keepMove', kb: 12, tele: 1.5 };
  for (const [k, v] of Object.entries(expect)) if (restored[k] !== v) errors.push(`URL から ${k} が復元されない ${restored[k]} (期待 ${v})`);
  const want = new URLSearchParams('hitFeedback=1&cameraShake=1&enemyAI=1&sparks=0&hitStopMode=keepMove&knockbackSpeed=12&aiTelegraphTime=1.5');
  const got = new URLSearchParams(restored.q);
  if ([...want].some(([k, v]) => got.get(k) !== v) || [...got].length !== [...want].length) errors.push(`復元後の書き出しが元と一致しない ${restored.q}`);
  if (!(await up.locator('button[data-layer="hitFeedback"]').textContent()).includes('ON')) errors.push('URL 復元後に層ボタン表示が更新されていない');
  // URL をコピー: タップで反応（コピー済み表示 or 選択可能テキストのフォールバック）し、URL を開き直すと同じ設定
  await up.tap('button[data-option="tuningToggle"]');
  await up.tap('button[data-option="shareUrl"]');
  await up.waitForTimeout(200);
  const label = await up.locator('button[data-option="shareUrl"]').textContent();
  const fb = await up.isVisible('[data-share="url"]');
  if (!fb && !label.includes('コピーしました')) errors.push(`URL をコピーが反応しない label=${label}`);
  const shared = await up.evaluate(() => window.__urlState.url());
  await up.goto(shared);
  await up.waitForTimeout(300);
  const q2 = await up.evaluate(() => window.__urlState.query());
  if (q2 !== restored.q) errors.push(`共有 URL を開き直すと設定が変わる ${q2} != ${restored.q}`);
  console.log(`smoke: url share restored q=${restored.q} copy=${fb ? 'fallback' : 'clipboard'}`);
  await up.close();
  // スマホ幅: URL で層3b を ON にしてタップ攻撃 → ダメージ数字を撮影（読める大きさの確認用）
  const dp = await ctx.newPage();
  dp.on('pageerror', (e) => errors.push(`pageerror(dmg-mobile): ${e.message}`));
  dp.on('console', (m) => { if (m.type() === 'error') errors.push(`console(dmg-mobile): ${m.text()}`); });
  await dp.goto(`${pathToFileURL(html).href}?uiFeedback=1&uiCombo=1&comboMinShow=1`);
  await dp.waitForTimeout(800);
  if (!(await dp.evaluate(() => window.__layers.isOn('uiFeedback')))) errors.push('URL から uiFeedback が復元されない');
  await dp.evaluate(() => { window.__gfl.freezeFx = true; });
  await dp.touchscreen.tap(360, 650);
  const mPopped = await dp.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  if (!mPopped) errors.push('スマホ幅で層3b ON のヒットでダメージ数字が出ない');
  else await dp.screenshot({ path: resolve(root, 'screenshots/smoke-damage-mobile.png') });
  // スマホ幅パネル配置（PBI-03b3）: 層ボタン列は既定で折りたたみ・1 タップで開閉。調整値は下部のボトムシート（40vh 以下）
  if (await dp.isVisible('button[data-layer="hitFeedback"]')) errors.push('スマホ幅で層ボタン列が既定で折りたたまれていない');
  await dp.tap('button[data-option="layersToggle"]');
  if (!(await dp.isVisible('button[data-layer="hitFeedback"]'))) errors.push('層 ▼ のタップで層ボタン列が開かない');
  await dp.tap('button[data-option="layersToggle"]');
  if (await dp.isVisible('button[data-layer="hitFeedback"]')) errors.push('層 ▲ のタップで層ボタン列が閉じない');
  await dp.evaluate(() => { window.__gfl.freezeFx = false; });
  await dp.waitForTimeout(1500);
  await dp.tap('button[data-option="tuningToggle"]');
  const sheet = await dp.locator('[data-tuning="body"]').boundingBox();
  const vh = 700;
  if (!sheet || sheet.height > vh * 0.4 + 1 || sheet.y + sheet.height < vh - 1) errors.push(`調整値がボトムシート（下端・高さ 40vh 以下）になっていない ${JSON.stringify(sheet)}`);
  else if (sheet.x + sheet.width > 360) errors.push(`ボトムシートが右下の攻撃タップ位置を覆う ${JSON.stringify(sheet)}`);
  await dp.evaluate(() => { window.__gfl.freezeFx = true; });
  const sw0 = await dp.evaluate(() => window.__gfl.swings);
  await dp.touchscreen.tap(360, 650);
  const mPopped2 = await dp.waitForFunction(() => window.__gfl.damageNumbers > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  if (!(await dp.evaluate((s) => window.__gfl.swings > s, sw0))) errors.push('ボトムシート表示中に右下タップで攻撃が出ない');
  if (mPopped2) await dp.screenshot({ path: resolve(root, 'screenshots/smoke-mobile-sheet.png') });
  else errors.push('ボトムシート表示中のヒットでダメージ数字が出ない');
  // コンボ表示（スマホ幅）: ボトムシート・層ボタン列と重ならない（左上）
  const overlap = (a, b) => a && b && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
  const mCombo = await dp.waitForFunction(() => window.__gfl.combo > 0, null, { timeout: 1000, polling: 'raf' }).then(() => true, () => false);
  const comboBox = await dp.locator('[data-ui="combo"]').boundingBox();
  if (!mCombo) errors.push('スマホ幅でコンボが出ない');
  else if (overlap(comboBox, sheet)) errors.push(`コンボがボトムシートに重なる ${JSON.stringify(comboBox)}`);
  await dp.tap('button[data-option="tuningToggle"]');
  await dp.tap('button[data-option="layersToggle"]');
  for (const id of ['hitFeedback', 'uiCombo', 'layersToggle']) {
    const sel = id === 'layersToggle' ? 'button[data-option="layersToggle"]' : `button[data-layer="${id}"]`;
    if (overlap(comboBox, await dp.locator(sel).boundingBox())) errors.push(`コンボが層ボタン ${id} に重なる ${JSON.stringify(comboBox)}`);
  }
  if (mCombo) await dp.screenshot({ path: resolve(root, 'screenshots/smoke-combo-mobile.png') });
  console.log(`smoke: mobile combo ${JSON.stringify(comboBox)}`);
  console.log(`smoke: mobile sheet ${JSON.stringify(sheet)}`);
  await dp.close();
  await ctx.close();
} finally {
  await browser.close();
}

if (errors.length) {
  console.error(`smoke: FAIL (${errors.length} errors)`);
  errors.forEach((e) => console.error('  ' + e));
  process.exit(1);
}
console.log('smoke: OK (0 errors) -> screenshots/smoke.png, screenshots/smoke-layers-on.png, screenshots/smoke-shake.png, screenshots/smoke-ai-attack.png, screenshots/smoke-damage-numbers.png, screenshots/smoke-damage-mobile.png, screenshots/smoke-mobile-sheet.png, screenshots/smoke-combo.png, screenshots/smoke-combo-mobile.png');
