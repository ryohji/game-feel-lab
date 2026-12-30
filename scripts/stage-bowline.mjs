// 弓の照準線 2 本の長さと、矢が実際に飛ぶ距離を比べる（PBI-75b2c）: node scripts/stage-bowline.mjs [前の版の dist/index.html] [--ticks=1800]
// 1) 溜め 0〜100% × 上り・下り・平地・丘越し（敵なし / 中心の向きの 6m 先に敵 1 体）の表と、格子の全組での差の最大。
//    矢の距離 = 線を描いた直後に放し、消えた所までの水平距離（敵の体には当てない）。線の長さは描いた箱の大きさ
// 2) 操作の台本（play-input.mjs）を坂の 4 か所から回し、矢の位置・当たりを毎 tick 畳んで前の版と比べる（swStage=1）。放つ直前の線と、放った矢の届く距離の差も出す
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play } from './play-input.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const before = process.argv.slice(2).find((a) => !a.startsWith('--'));
const ticks = Number(process.argv.find((a) => a.startsWith('--ticks='))?.slice(8) ?? 1800);
const now = resolve(import.meta.dirname, '../dist/index.html');
const STAGE = process.argv.filter((a) => a.startsWith('--stage=')).map((a) => `&stage=${a.slice(8)}`).join(''); // PBI-75e2a2: ステージの種類（--stage=forest。省略 = 草原）
const TOL = 0.1; // 線と矢の差の許し（m。受け入れ条件）
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (file) => {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { let r = 7; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&swStage=1&weapon=bow${STAGE}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf);
  return page;
};
const table = async (file) => {
  const page = await open(file);
  const out = await page.evaluate(() => {
    const [P, E, g, fx, H] = [window.__player, window.__enemies, window.__bow, window.__bowFx, window.__stage.height];
    if (window.__ai.enabled) window.__ai.toggle();
    g.onFire = () => {}; g.onImpact = () => {}; g.onArrowHit = () => {};
    const RS = [0, 0.2, 0.4, 0.6, 0.8, 1];
    const one = ([x, z, a], r, foe) => {
      E.forEach((e, i) => e.root.position.set(-20 + i, 0, 20));
      if (foe) { const [ex, ez] = [x + Math.cos(a) * 6, z - Math.sin(a) * 6]; E[0].root.position.set(ex, H(ex, ez), ez); }
      P.position.set(x, H(x, z), z); P.facing = a; g.cancel(); g.press();
      while (g.chargeRatio < r - 1e-9) g.update(Math.min(1 / 60, (r - g.chargeRatio) * 0.5 + 1e-6), true);
      fx.update(0, true);
      const lines = fx.aims.filter((m) => m.visible).map((m) => m.scale.x);
      let end = null; const remove = g.remove; g.remove = function (i) { const b = this.arrows[i]; end = Math.hypot(b.x - x, b.z - z); remove.call(this, i); };
      const touch = g.enemies; g.update(1 / 60, false); g.enemies = []; // 線は放つ時に決まる。飛ぶ間は体に当てない
      for (let i = 0; i < 240 && end === null; i++) g.update(1 / 60, false);
      g.enemies = touch; g.remove = remove; g.cancel();
      return { lines, arrow: end - 0.6 };
    };
    const spots = []; for (let x = -10; x <= 10; x += 2) for (let z = -10; z <= 10; z += 2) for (let k = 0; k < 8; k++) spots.push([x, z, (k * Math.PI) / 4 + 0.2]);
    const inside = spots.filter(([x, z, a]) => Math.abs(x + Math.cos(a) * 15) < 16 && Math.abs(z - Math.sin(a) * 15) < 16);
    const rise = ([x, z, a], d) => H(x + Math.cos(a) * d, z - Math.sin(a) * d) - H(x, z);
    const full = inside.map((q) => ({ q, d: rise(q, 5), reach: g.reachAt.call({ ...g, player: { position: { x: q[0], z: q[1] } }, enemies: [] }, q[2], 14) }));
    const top = (list, key) => list.reduce((m, o) => (key(o) > key(m) ? o : m)).q;
    const pick = { 上り: top(full, (o) => o.d), 下り: top(full, (o) => -o.d), 平地: top(full, (o) => -Math.max(...[2, 4, 6, 8, 10, 12, 14].flatMap((d) => [-0.42, 0, 0.42].map((t) => Math.abs(rise([o.q[0], o.q[1], o.q[2] + t], d)))))), 丘越し: top(full, (o) => -Math.abs(o.reach - 7)) };
    const cells = []; for (const [name, q] of Object.entries(pick)) for (const foe of [false, true]) cells.push({ name: `${name}${foe ? '・敵あり' : ''}`, q, dh: rise(q, 5), row: RS.map((r) => one(q, r, foe)) });
    const all = { n: 0, worst: 0, over: 0, cut: 0 };
    for (const q of inside) for (const r of RS) for (const foe of [false, true]) { const o = one(q, r, foe); const d = Math.max(...o.lines.map((l) => Math.abs(l - o.arrow))); all.n++; all.over += d > 0.1; all.worst = Math.max(all.worst, d); all.cut += o.arrow < 5 + 9 * r - 0.1; }
    return { RS, cells, all };
  });
  await page.close();
  return out;
};
const script = async (file) => {
  const page = await open(file); const out = [];
  await page.evaluate(() => {
    const g = window.__bow; const s = window.__t = { h: 0, n: 0, fired: 0, hits: 0, gap: 0, over: 0 };
    const eat = (t) => { for (let i = 0; i < t.length; i++) s.h = (Math.imul(s.h, 31) + t.charCodeAt(i)) | 0; };
    const hit = g.onArrowHit; g.onArrowHit = (e, d, x, z) => { s.hits++; eat(`hit ${e.id} ${d} ${x} ${z}`); hit(e, d, x, z); };
    const fire = g.onFire; g.onFire = () => { s.fired++; const len = window.__bowFx.aims[0].scale.x; const d = Math.abs(len - g.arrows.at(-1).path.reach); if (window.__bowFx.aims[0].visible) { s.gap = Math.max(s.gap, d); s.over += d > 0.1; } fire(); };
    window.__smokeEach(() => { s.n++; const P = window.__player; eat(`${P.position.toArray()} ${P.facing} ${g.arrows.map((b) => `${b.mesh.position.toArray()} ${b.mesh.rotation.z} ${b.traveled}`)} ${window.__enemies.map((e) => `${e.root.position.toArray()} ${e.hp}`)}`); });
  });
  for (const [i, [x, z]] of [[0, 0], [6, 3], [-6, 3], [3, 5]].entries()) {
    await page.evaluate(([x, z]) => { const [P, E, H] = [window.__player, window.__enemies, window.__stage.height]; P.position.set(x, H(x, z), z); E.forEach((e, i) => { const a = i * 1.05 + 0.3; const r = 3 + (i % 3) * 1.5; e.root.position.set(x + Math.cos(a) * r, 0, z + Math.sin(a) * r); }); window.__stage.settleEnemies(); }, [x, z]);
    await page.evaluate(play, { seed: 5 + i, ticks: Math.ceil(ticks / 4) });
    out.push(await page.evaluate(() => ({ ...window.__t })));
  }
  await page.close();
  return out;
};
const f = (n) => n.toFixed(2);
for (const [tag, file] of [...(before ? [['前の版', resolve(before)]] : []), ['今', now]]) {
  const { RS, cells, all } = await table(file);
  console.log(`${tag}: 線の長さ（左/右）→ 矢の距離 m。溜め ${RS.map((r) => `${r * 100}%`).join(' | ')}`);
  for (const c of cells) console.log(`  ${c.name}（5m 先の高低差 ${f(c.dh)}m）: ${c.row.map((o) => `${o.lines.map(f).join('/')}→${f(o.arrow)}`).join(' | ')}`);
  console.log(`  格子 ${all.n} 組: 差の最大 ${all.worst.toFixed(3)}m・${TOL}m 超え ${all.over} 組・矢が地形で止まる ${all.cut} 組`);
  if (tag === '今' && (all.over || !all.cut || all.worst > TOL)) errors.push('線と矢の差');
}
const cur = await script(now); const old = before ? await script(resolve(before)) : null;
const e = cur.at(-1); console.log(`台本 swStage=1 弓: ${e.n} tick 発射 ${e.fired} 当たり ${e.hits}・放つ直前の線と矢の差 最大 ${e.gap.toFixed(3)}m（${TOL}m 超え ${e.over} 回${old ? `。前の版 最大 ${old.at(-1).gap.toFixed(3)}m・${old.at(-1).over} 回` : ''}）`);
if (!e.fired || !e.hits) errors.push('台本で矢が出ていない・当たっていない');
if (old) { const same = old.every((o, i) => o.h === cur[i].h && o.n === cur[i].n && o.hits === cur[i].hits); console.log(`前の版と毎 tick ${same ? '一致' : '不一致'}（矢の位置・向き・当たり・プレイヤー・敵）`); if (!same) errors.push('前の版と動きが違う'); }
await browser.close();
console.log(errors.length ? `エラー ${errors.length}: ${errors.join(' / ').slice(0, 1500)}` : 'エラー 0');
process.exit(errors.length ? 1 : 0);
