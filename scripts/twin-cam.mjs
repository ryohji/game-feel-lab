// 二刀の突進斬り（長押し）の俯瞰カメラの余白を、敵の距離ごとに測る（PBI-83 直し）。npm run build の後に使う。
//   node scripts/twin-cam.mjs [dist/index.html] [--stage=grass,marsh,desert,snow] [--random=40] [--seed=1] [--dist=0,0.9,1.4,2,2.6,3.2,4,5] [--q=swHit=0]   距離 0 = 敵なし
//   --run で走りながら（向きは上下左右に丸め、振り出すまで方向キーを押す）、--hold=11 で押す長さ (tick。12 未満は短押し = 剣舞。「始めからのずれ」で見る)
//   --at=x,z,度,距離,敵の番号 で 1 件だけ、毎 tick を出す（--size=960 / 390 で画面を 1 つに）
// 始点（±14m）と向きは seed 固定の乱数（先頭に QA の再現点を足す）。余白の測り方は stage-view.mjs と同じ（体の円柱の外枠と画面の 4 辺の最小の距離 px。負 = 切れる）。
// 「揺れなし」「寄りなし」= 同じ tick を、カメラの揺れ（CAMERA_SHAKE）・当たりの寄り（CAMERA_ZOOM）を除いて測った参考の値。合否は「余白」だけで決める
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PLAYER } from '../src/tuning.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const arg = (k, or) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? or;
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? resolve(import.meta.dirname, '../dist/index.html'));
const LIMIT = { foe: -16, none: 0, move: 0.3, diff: 0.0301, back: 0.75 };
const at = arg('at')?.split(',').map(Number);
const dists = arg('dist', '0,0.9,1.4,2,2.6,3.2,4,5').split(',').map(Number);
let seed = Number(arg('seed', 1)) >>> 0;
const rnd = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const starts = [[-11.41, -6.69, 190.5]];
for (let i = 0; i < Number(arg('random', 40)); i++) starts.push([+(rnd() * 28 - 14).toFixed(2), +(rnd() * 28 - 14).toFixed(2), +(rnd() * 360).toFixed(1)]);
const run = process.argv.includes('--run'); if (run) starts.forEach((q) => { q[2] = Math.round(q[2] / 90) % 4 * 90; });
const cases = at ? [at] : dists.flatMap((d) => starts.map(([x, z, deg], i) => [x, z, deg, d, i ? i % 6 : 5]));
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const bad = [];
for (const stage of arg('stage', 'grass,marsh,desert,snow').split(',')) for (const [width, height] of [[960, 540], [390, 844]].filter(([w]) => !arg('size') || w === Number(arg('size')))) {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&enemyAI=0&swStage=1&stage=${stage}&weapon=twin&cameraView=overhead&${arg('q', '')}`);
  await page.waitForFunction(() => window.__stage && window.__smokeRaf && window.__life);
  const rows = await page.evaluate(([cases, { radius: R, length: L }, trace, run, hold]) => {
    const P = window.__player; const E = window.__enemies; const C = window.__camera; const H = window.__stage.height; const V = window.__cameraView; const K = window.__combat;
    window.__life.mortal = false; { let o = E[0].root; while (o.parent) o = o.parent; o.visible = false; } // 描かない（測る値は行列だけで決まる）
    const tick = (n = 1) => { for (let i = 0; i < n; i++) window.__smokeRaf(() => {}); };
    const key = (on, code = 'Space') => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
    const v = P.position.clone(); const { clientWidth: w, clientHeight: h } = document.querySelector('canvas');
    const margin = (c) => {
      c.updateMatrixWorld(); let m = 1e9;
      for (let i = 0; i < 16; i++) for (const up of [0, 2 * R + L]) {
        v.set(P.position.x + Math.cos(i * Math.PI / 8) * R, P.position.y + up, P.position.z + Math.sin(i * Math.PI / 8) * R).project(c);
        const x = (v.x + 1) / 2 * w; const q = (1 - v.y) / 2 * h; m = Math.min(m, x, w - x, q, h - q);
      }
      return m;
    };
    const ghost = C.clone(); const out = [];
    const also = (zoom, shake) => { ghost.fov = C.fov; ghost.aspect = C.aspect; ghost.zoom = zoom ? C.zoom : 1; ghost.updateProjectionMatrix(); ghost.position.copy(shake ? C.position : V.basePos); ghost.quaternion.copy(shake ? C.quaternion : V.baseQuat); return margin(ghost); };
    for (const [x, z, deg, d, who] of cases) {
      const a = deg * Math.PI / 180;
      const put = (o = { x, z }) => E.forEach((e, i) => { const q = e.root.position; const near = d > 0 && i === who; q.x = near ? o.x + Math.cos(a) * d : 40 + i * 3; q.z = near ? o.z - Math.sin(a) * d : 40; q.y = H(q.x, q.z); });
      put(); P.position.set(x, H(x, z), z); P.facing = a; K.targetEnemy = null; K.lastHitEnemy = null;
      for (let n = 0; n < 700; n++) { tick(); if (n > 60 && V.settle < 1e-3) break; }
      put(); P.position.set(x, H(x, z), z); P.facing = a; tick();
      const go = ['KeyD', 'KeyW', 'KeyA', 'KeyS'][Math.round(deg / 90) % 4]; if (run) { key(true, go); tick(20); put(P.position); }
      const r = { at: [x, z, deg, d, who].join(), d, min: 1e9, zoom: 1e9, shake: 1e9, both: 1e9, move: 0, diff: 0, run: 0, back: 0, log: [] };
      let streak = 0; const f0 = V.focusPoint; if (run) tick(); const f1 = V.focusPoint; let u0 = [f1[0] - f0[0], f1[2] - f0[2]]; // 走っている間の注視点の速さから測る
       const s0 = K.swings; const h0 = K.hits; const track = [V.focusPoint]; let start = null; const p0 = [P.position.x, P.position.z];
      for (let t = 0; t < 170; t++) {
        if (t === 0) key(true); if (t === hold) { key(false); if (run && start === null) key(false, go); } // 空中などで振りが出ない件でも方向キーを残さない
         if (run && start === null && t < hold) put(P.position);
        const before = K.hits; tick(); if (start === null && K.swings > s0) { start = t; if (run) key(false, go); }
        const m = margin(C); r.min = Math.min(r.min, m); streak = m < 24 ? streak + 1 : 0; r.run = Math.max(r.run, streak);
        const [mz, ms, mb] = [also(false, true), also(true, false), also(false, false)]; r.zoom = Math.min(r.zoom, mz); r.shake = Math.min(r.shake, ms); r.both = Math.min(r.both, mb);
        const q = V.focusPoint; const l = track.at(-1); const u = [q[0] - l[0], q[2] - l[2]]; track.push(q);
        r.move = Math.max(r.move, Math.hypot(...u)); r.diff = Math.max(r.diff, Math.hypot(u[0] - u0[0], u[1] - u0[1])); u0 = u;
        if (trace && start !== null && t - start < 45) r.log.push(`${t - start}: 余白 ${m.toFixed(1)} 寄りなし ${mz.toFixed(1)} 揺れなし ${ms.toFixed(1)} 両方なし ${mb.toFixed(1)} | 体 ${P.position.x.toFixed(2)},${P.position.y.toFixed(2)},${P.position.z.toFixed(2)} 注視点 ${q[0].toFixed(2)},${q[2].toFixed(2)} 速さ ${Math.hypot(...u).toFixed(3)} zoom ${C.zoom.toFixed(3)}${K.hits > before ? ' *当たり' : ''}`);
      }
      const end = track.at(-1); const [dx, dz] = [Math.cos(a), -Math.sin(a)]; const off = (q, o) => Math.hypot(q[0] - o[0], q[2] - o[2]); const top = track.reduce((b, q) => (off(q, track[0]) > off(b, track[0]) ? q : b));
      r.back = Math.max(...track.map((q) => (q[0] - end[0]) * dx + (q[2] - end[2]) * dz), off(top, end));
      r.top = off(top, track[0]); r.end = margin(C); r.swings = K.swings - s0; r.hits = K.hits - h0; r.dist = Math.hypot(P.position.x - p0[0], P.position.z - p0[1]); out.push(r);
    }
    return out;
  }, [cases, PLAYER, !!at, run, Number(arg('hold', 60))]);
  if (at) { console.log(`${stage} ${width}x${height} 振り ${rows[0].swings} 当たり ${rows[0].hits}\n${rows[0].log.join('\n')}`); await page.close(); continue; }
  for (const d of dists) {
    const a = rows.filter((r) => r.d === d); const low = a.reduce((p, q) => (q.min < p.min ? q : p)); const min = (k) => Math.min(...a.map((r) => r[k])).toFixed(1); const max = (k, n = 3) => Math.max(...a.map((r) => r[k])).toFixed(n);
    const limit = d ? LIMIT.foe : LIMIT.none; const over = a.filter((r) => r.min < limit || r.move > LIMIT.move + 1e-4 || r.diff > LIMIT.diff || r.back > LIMIT.back || (!d && r.run > 30)); bad.push(...over.map((r) => `${stage} ${width} ${r.at}: ${r.min.toFixed(1)}px ${r.move.toFixed(3)} ${r.diff.toFixed(4)} 戻り ${r.back.toFixed(2)} 連続 ${r.run}`));
    console.log(`${stage} ${width}x${height} ${d ? `敵 ${d}m` : '敵なし'}: 余白 ${low.min.toFixed(1)}（${low.at}）寄りなし ${min('zoom')} 揺れなし ${min('shake')} 両方なし ${min('both')} | 24px 未満 ${max('run', 0)}tick 注視点 ${max('move')} 差 ${max('diff', 4)} 戻り ${max('back', 2)} 始めからのずれ ${max('top', 2)} 停止時 ${min('end')} | 当たった件 ${a.filter((r) => r.hits).length}/${a.length} 振りが出た件 ${a.filter((r) => r.swings).length} 外れ ${over.length}`);
  }
  await page.close();
}
await browser.close();
if (errors.length) console.log(`エラー ${errors.length}: ${errors[0]}`);
console.log(at ? '' : bad.length ? `FAIL ${bad.length}\n${bad.slice(0, Number(arg('show', 12))).join('\n')}` : 'OK');
process.exit(bad.length || errors.length ? 1 : 0);
