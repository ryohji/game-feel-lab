// 森林で、体（自分と敵）が木の幹・葉に隠れる割合と、それでも分かる割合を画素で測る（PBI-75e2b2）: node scripts/stage-hide.mjs [dist/index.html] [--samples=30] [--seed=1] [--shots=<前置き>] [--q=swCamera=0]
//   体の画素 = 木を全部消した絵で、その体を消すと色が変わる画素（影を含む）。ある条件の絵で体を消しても色の差が DIFF 以下の画素を「分からない」と数える
//   幹 = 葉だけ消した絵、葉 = 幹を消し葉を濃くした絵（葉の透かしがない時）、実際 = 今の絵。「体の半分以上が分からない」体の数も出す
//   散らす = 自分は ±12m、敵は自分から 1.5〜8m の乱数。幹の奥 = 各木の、カメラから見て幹のすぐ奥に自分か敵 1 体を立たせる
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (k, or) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? or;
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const shots = arg('shots');
const DIFF = 20; // 色の差（0〜255、一番大きい成分）
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const setup = ({ seed, DIFF }) => {
  const P = window.__player; const E = window.__enemies; const C = window.__camera; const S = window.__stage; const scene = P.root.parent;
  if (window.__ai.enabled) window.__ai.toggle();
  let s = seed >>> 0; const rnd = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const frames = (n) => new Promise((done) => { const g = () => (n-- > 0 ? window.__smokeRaf(g) : done()); g(); });
  const free = (x, z) => S.solids.concat(S.trees).every((k) => Math.hypot(x - k.x, z - k.z) > k.radius + 0.7);
  const put = (q, x, z) => { q.x = x; q.z = z; q.y = S.height(x, z); };
  let R = null; scene.onAfterRender = (r) => { R = r; };
  const trees = []; const collect = () => { trees.length = 0; scene.traverse((o) => { if (o.name === 'leaves') trees.push({ leaves: o, trunk: o.parent.children.find((k) => k !== o) }); }); };
  const snap = () => { R.render(scene, C); const gl = R.getContext(); const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight]; const a = new Uint8Array(w * h * 4); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, a); return a; };
  const differs = (a, b, i) => Math.max(Math.abs(a[i] - b[i]), Math.abs(a[i + 1] - b[i + 1]), Math.abs(a[i + 2] - b[i + 2])) > DIFF;
  const looks = {
    none: () => { for (const t of trees) t.leaves.visible = t.trunk.visible = false; },
    trunk: () => { for (const t of trees) t.leaves.visible = false; },
    leaf: () => { for (const t of trees) { t.trunk.visible = false; t.leaves.material.opacity = 1; t.leaves.material.depthWrite = true; } },
    real: () => {},
  };
  /** 見る体ごとの { px: 体の画素, trunk / leaf / real: そのうち分からない画素 } */
  const measure = (bodies) => {
    collect(); const kept = trees.map((t) => [t.leaves.material.opacity, t.leaves.material.depthWrite]); const out = bodies.map(() => ({ px: 0 })); const masks = [];
    for (const [k, look] of Object.entries(looks)) {
      look(); const all = snap();
      bodies.forEach((root, n) => { root.visible = false; const gone = snap(); root.visible = true;
        if (k === 'none') { masks[n] = []; for (let i = 0; i < all.length; i += 4) if (differs(all, gone, i)) masks[n].push(i); out[n].px = masks[n].length; } else out[n][k] = masks[n].filter((i) => !differs(all, gone, i)).length; });
      trees.forEach((t, i) => { t.leaves.visible = t.trunk.visible = true; [t.leaves.material.opacity, t.leaves.material.depthWrite] = kept[i]; });
    }
    return out;
  };
  window.__sh = { P, E, C, S, rnd, frames, free, put, measure, roots: [P.root, ...E.map((e) => e.root)] };
};
const pct = (n, d) => `${(100 * n / Math.max(1, d)).toFixed(1)}%`;
const show = (name, list) => {
  const seen = list.filter((o) => o.px > 100); const sum = (k) => seen.reduce((a, o) => a + o[k], 0); const half = (k) => seen.filter((o) => o[k] > o.px / 2).length;
  console.log(`  ${name}: ${seen.length} 体 分からない画素 幹 ${pct(sum('trunk'), sum('px'))} 葉（濃い時）${pct(sum('leaf'), sum('px'))} 実際 ${pct(sum('real'), sum('px'))} / 半分以上が分からない体 幹 ${half('trunk')} 葉 ${half('leaf')} 実際 ${half('real')} / 実際の最悪 ${pct(Math.max(0, ...seen.map((o) => o.real / o.px)), 1)}`);
};
for (const size of [{ width: 960, height: 540 }, { width: 390, height: 844 }]) {
  const page = await browser.newPage({ viewport: size });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1&stage=forest&enemyBattle=0&${arg('q', '')}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  await page.evaluate(setup, { seed: Number(arg('seed', 1)), DIFF });
  console.log(`${size.width}x${size.height}`);
  const scatter = await page.evaluate(async (samples) => {
    const { P, E, S, rnd, frames, free, put, measure, roots } = window.__sh; const out = [];
    for (let n = 0; n < samples; n++) {
      let x; let z; do { x = rnd() * 24 - 12; z = rnd() * 24 - 12; } while (!free(x, z)); put(P.position, x, z);
      for (const e of E) { let a; let b; do { const t = rnd() * 2 * Math.PI; const d = 1.5 + rnd() * 6.5; a = x + Math.cos(t) * d; b = z + Math.sin(t) * d; } while (!free(a, b) || Math.abs(a) > 14 || Math.abs(b) > 14); put(e.root.position, a, b); }
      S.settleEnemies(); await frames(60); out.push(measure(roots));
    }
    return out;
  }, Number(arg('samples', 30)));
  show('散らす 自分', scatter.map((o) => o[0])); show('散らす 敵', scatter.flatMap((o) => o.slice(1)));
  const behind = { 自分: [], 敵: [] };
  for (const who of Object.keys(behind)) for (let i = 0; i < await page.evaluate(() => window.__sh.S.trees.length); i++) {
    behind[who].push(await page.evaluate(async ([mine, i]) => {
      const { P, E, C, S, frames, put, measure } = window.__sh; const t = S.trees[i]; E.forEach((e, k) => put(e.root.position, -13 + k * 1.5, 13.4)); const e = E[i % E.length]; const root = mine ? P.root : e.root;
      if (!mine) put(P.position, t.x + (t.x > 0 ? -1.6 : 1.6), t.z + 1.6);
      for (let n = 0; n < 3; n++) { const [dx, dz] = [t.x - C.position.x, t.z - C.position.z]; const l = Math.hypot(dx, dz); const g = t.radius + 0.75; put(root.position, t.x + dx / l * g, t.z + dz / l * g); S.settleEnemies(); await frames(40); }
      return measure([root])[0];
    }, [who === '自分', i]));
    if (shots && [0, 9].includes(i)) await page.screenshot({ path: `${shots}-${who === '自分' ? 'me' : 'foe'}-${i}-${size.width}.png` });
  }
  for (const [who, list] of Object.entries(behind)) show(`幹の奥 ${who}`, list);
  await page.close();
}
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors[0]}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
