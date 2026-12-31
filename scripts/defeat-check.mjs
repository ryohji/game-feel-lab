// とどめ（PBI-82b）の確認: node scripts/defeat-check.mjs [stop|lean] [ビルドの html]
//   stop  重い攻撃（ジャンプ叩きつけ・溜め・突撃）の「ふつう / とどめ」の止め (tick)。平らな床、敵は 1.4m 先
//   lean  倒れる体（カプセル）が岩・木・崖の面に食い込む深さの最大 (m)。ステージごとに、岩・木・崖の手前へ体格 × 距離 × 横のずれで置いて倒す
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ENEMY_BODY } from '../src/tuning.ts';
const { chromium } = createRequire(import.meta.url)('playwright');
const [mode = 'stop', file = resolve(import.meta.dirname, '../dist/index.html')] = process.argv.slice(2);
const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (q) => {
  const p = await b.newPage({ viewport: { width: 320, height: 200 } });
  p.on('pageerror', (e) => console.log('ERROR', e.message));
  await p.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&enemyAI=0&${q}`);
  await p.evaluate(() => { window.tick = (n = 1) => { for (let i = 0; i < n; i++) window.__smokeRaf(() => {}); }; window.tick(5); });
  return p;
};
if (mode === 'stop') {
  const rows = [];
  // [名前, 武器, 跳ぶか, 押す tick, 敵の距離]
  for (const [name, weapon, jump, hold, d] of [['ハンマー 叩きつけ', 'hammer', 1, 3, 1.4], ['ハンマー 溜め', 'hammer', 0, 90, 1.4], ['槍 突撃', 'spear', 0, 90, 2.5], ['大剣 突撃', 'greatsword', 0, 90, 2.5],
    ['剣 ジャンプ', 'sword', 1, 3, 1.4], ['大剣 ジャンプ', 'greatsword', 1, 3, 1.4], ['槍 ジャンプ', 'spear', 1, 3, 1.4]]) {
    const row = { 攻撃: name };
    for (const n of [1, 3]) {
      for (const kill of [false, true]) {
        const p = await open(`weapon=${weapon}&swStage=0`);
        row[`${n}体 ${kill ? 'とどめ' : 'ふつう'}`] = await p.evaluate(([jump, hold, d, n, kill]) => {
          const P = window.__player; const E = window.__enemies; const L = window.__life; const G = window.__gfl;
          const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : 'f', bubbles: true }));
          L.mortal = kill;
          E.forEach((e, i) => { const a = P.facing + (i - (n - 1) / 2) * 0.35; if (i < n) e.root.position.set(P.position.x + Math.cos(a) * d, 0, P.position.z + Math.sin(a) * d); else e.root.position.set(40 + i * 6, 0, 40); });
          window.__stage.settleEnemies();
          if (kill) for (let i = 0; i < n; i++) L.lives.get(E[i].id).taken = L.hpOf(E[i].id) - 0.01;
          if (jump) { key('keydown', 'KeyF'); window.tick(8); key('keyup', 'KeyF'); }
          key('keydown', 'Space');
          let most = 0; let run = 0; const at = G.stoppedSteps; let last = at; // 止まり続けた長さの最大
          for (let t = 0; t < 260; t++) {
            if (t === hold) key('keyup', 'Space');
            window.tick();
            run = G.stoppedSteps > last ? run + 1 : 0; last = G.stoppedSteps; most = Math.max(most, run);
          }
          return `${most}${kill ? `（${L.defeats}体）` : ''}`;
        }, [jump, hold, d, n, kill]);
        await p.close();
      }
    }
    rows.push(row);
  }
  console.table(rows);
} else {
  const rows = [];
  for (const kind of ['grass', 'desert', 'snow', 'rocky', 'marsh', 'river', 'forest']) {
    const p = await open(`stage=${kind}&swStage=1`);
    rows.push(await p.evaluate(([kind, sizes]) => {
      const S = window.__stage; const P = window.__player; const L = window.__life; const C = window.__combat; const E = window.__enemies;
      if (S.kind() !== kind) return { ステージ: `${kind} なし` };
      const V = P.position.constructor; const axis = new V();
      const r = { ステージ: kind, 回数: 0, 岩木: 0, 崖: 0, 所: '', '最大の回転/tick': 0 };
      const run = (e, ex, ez, dx, dz, label) => {
        const { radius: R, length } = sizes[e.size];
        L.reset();
        E.forEach((o, i) => { if (o !== e) o.root.position.set(-40 - i * 3, 0, 40); });
        e.root.position.set(ex, 0, ez); P.position.set(ex - dx * 1.6, 0, ez - dz * 1.6);
        S.settleEnemies(); window.tick(2);
        if (Math.hypot(e.root.position.x - ex, e.root.position.z - ez) > 0.4) return; // ほかの岩・崖に押し出された
        P.position.set(e.root.position.x - dx * 1.6, P.position.y, e.root.position.z - dz * 1.6);
        const n = L.defeats; C.registerExternalHit(e, 99); r.回数++;
        let was = 0;
        for (let t = 0; t < 70; t++) {
          window.tick();
          if (L.defeats === n) continue;
          if (!e.root.visible) break;
          const o = e.root.position; axis.set(0, 1, 0).applyQuaternion(e.root.quaternion);
          const ang = Math.acos(Math.min(1, axis.y)) * 57.2958; r['最大の回転/tick'] = Math.max(r['最大の回転/tick'], +Math.abs(ang - was).toFixed(1)); was = ang;
          for (let i = 0; i <= 10; i++) {
            const s = R + (length * i) / 10; const [x, y, z] = [o.x + axis.x * s, o.y + axis.y * s, o.z + axis.z * s];
            for (const k of S.solids) { const deep = k.radius + R - Math.hypot(x - k.x, z - k.z); if (deep > r.岩木) { r.岩木 = deep; r.所 = label; } }
            for (const c of S.cliffs) {
              const away = (px, pz) => (px - c.x) * c.nx + (pz - c.z) * c.nz; const u = (z - c.z) * c.nx - (x - c.x) * c.nz;
              if (away(o.x, o.z) <= 0 || Math.abs(u) > c.half) continue;
              const top = S.height(c.x - u * c.nz, c.z + u * c.nx);
              if (y < top) r.崖 = Math.max(r.崖, R - away(x, z));
            }
          }
        }
      };
      const three = ['small', 'medium', 'large'].map((s) => E.find((e) => e.size === s));
      const spots = [...S.solids.slice(0, 8).map((k) => ({ x: k.x, z: k.z, gap: k.radius, dirs: [0.4, 2.5, 4.6].map((a) => [Math.cos(a), Math.sin(a)]) })), ...S.cliffs.map((c) => ({ x: c.x, z: c.z, gap: 0, dirs: [[-c.nx, -c.nz]] }))];
      for (const s of spots) for (const [dx, dz] of s.dirs) for (const e of three) for (const far of [0.02, 0.6, 1.5]) for (const side of [0, 0.5]) {
        const back = s.gap + sizes[e.size].radius + far;
        run(e, s.x - dx * back - dz * side, s.z - dz * back + dx * side, dx, dz, `${e.size} ${far} ${side}`);
      }
      if (kind === 'rocky') { const d = Math.hypot(0.8, 1.38); for (const e of three) run(e, 12.7, 2.58, -0.8 / d, -1.38 / d, `QA ${e.size}`); }
      r.岩木 = +r.岩木.toFixed(2); r.崖 = +r.崖.toFixed(2);
      return r;
    }, [kind, ENEMY_BODY.sizes]));
    await p.close();
  }
  console.table(rows);
}
await b.close();
