// 敵の守り（PBI-80a〜。層 enemyDefend）の前後を測る: node scripts/enemy-defend.mjs [dist/index.html] [--part=battle|player|stage|counter] [--seeds=4-23] [--ticks=3600] [--weapons=sword,…] [--q=URL の指定] [--defend='{"stepback":{…}}']
// battle: 敵同士の戦闘 小対中（3 対 3、60 秒）の当て数の比（小 ÷ 中）を、seed の合計と seed ごとの中央値・範囲で出す。構成は FINDINGS「敵の調整」の後（enemyTuned まで ON）+ enemyDefend
// player: 今の既定（全部 ON）+ --q で、プレイヤー操作の台本（play-input.mjs）を武器 × seed だけ回し、振り・当たり・1 振りの当たりを出す
// stage: ステージ 7 種で、岩・幹・崖・地面の端のそばの敵に --n 回（半分は中・半分は小）、いろいろな向きから必ずステップバックさせ、毎 tick の線が岩・幹に入る（中・横切り）・崖を越える・浮く（転落）・端の外へ出る・押し戻される件を数える。続けて敵同士の戦闘も seed 1〜3 で同じ件を数える（下がっている間と、反撃の予兆・振りの間だけ）
// counter: 反撃（PBI-80c）が避けられるか。プレイヤーに剣を振らせて必ず守らせ・必ず反撃させ、反撃の予兆の始まりから遅れ 9〜27 tick で 棒立ち / 回避 / ガード / 歩いて離れる をした時の被弾と、予兆の始まりから判定が出るまでの tick を出す（体格 2 × 守り 2 × --n 回。向きは毎回変える）
// --json=パス: battle の seed ごとの結果を書き出す（2 つの結果は scripts/enemy-defend-diff.mjs で比べる）
// 層 enemyDefend のない前の版の dist も同じ引数で測れる（守りの数は 0）。--defend は ENEMY_DEFEND の値の差し替え（__ai.defend.tuning へ上書き。値選び用）
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS } from './play-input.mjs';

const { chromium } = createRequire(import.meta.url)('playwright');
const file = resolve(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'dist/index.html');
const arg = (k, or) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? or;
const part = arg('part', 'battle');
const [first, last] = arg('seeds', part === 'battle' ? '4-23' : '1-2').split('-').map(Number);
const seeds = Array.from({ length: last - first + 1 }, (_, i) => first + i);
const ticks = Number(arg('ticks', 3600));
const over = arg('defend', '');
const BATTLE = 'base=off&enemyAI=1&enemyBody=1&enemyWeapon=1&enemyChain=1&enemyBattle=1&enemyTarget=1&enemyTiming=1&enemyTuned=1&enemyDefend=1';
const errors = [];
const mid = (v) => { const s = [...v].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const open = async (q) => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&${q}`);
  if (over) await page.evaluate((o) => { const t = window.__ai.defend.tuning; for (const [k, v] of Object.entries(JSON.parse(o))) Object.assign(t[k], v); }, over);
  return page;
};
try {
  if (part === 'battle') {
    const page = await open(`${arg('q', '').includes('enemyDefend=') ? BATTLE.replace('&enemyDefend=1', '') : BATTLE}&${arg('q', '')}`); // URL は先の指定が勝つ
    const rows = await page.evaluate(([seeds, ticks]) => seeds.map((seed) => {
      const made = window.__ai.defend?.made; const before = made ? { ...made } : {};
      const r = window.__battle.run(seed, ticks, ['small', 'medium']);
      const of = (s) => r.rows.find((x) => x.size === s);
      return { seed, s: of('small').landed, m: of('medium').landed, ss: of('small').swings, ms: of('medium').swings, made: made ? Object.fromEntries(Object.entries(made).map(([k, v]) => [k, v - (before[k] ?? 0)])) : {} };
    }), [seeds, ticks]);
    if (arg('json', '')) writeFileSync(arg('json', ''), JSON.stringify(rows));
    const sum = (k) => rows.reduce((n, r) => n + r[k], 0);
    const ratios = rows.map((r) => r.s / r.m);
    const mean = ratios.reduce((a, b) => a + b, 0) / rows.length;
    const sd = Math.sqrt(ratios.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, rows.length - 1));
    console.log(`小対中 seed ${first}〜${last}（${rows.length} 戦 × ${ticks} tick）: 当て数 小 ${sum('s')}（振り ${sum('ss')}）/ 中 ${sum('m')}（振り ${sum('ms')}）= 合計の比 ${(sum('s') / sum('m')).toFixed(2)}`);
    console.log(`seed ごとの比: 平均 ${mean.toFixed(2)}・標準偏差 ${sd.toFixed(2)}・中央値 ${mid(ratios).toFixed(2)}・範囲 ${Math.min(...ratios).toFixed(2)}〜${Math.max(...ratios).toFixed(2)}`);
    if (process.argv.includes('--each')) console.log(rows.map((r) => `${r.seed}: ${r.s}/${r.m}=${(r.s / r.m).toFixed(2)}`).join('  '));
    const total = {}; for (const r of rows) for (const [k, v] of Object.entries(r.made)) total[k] = (total[k] ?? 0) + v;
    console.log(`守りの数: ${JSON.stringify(total)}`);
  } else if (part === 'stage') {
    for (const stage of ['grass', 'desert', 'snow', 'rocky', 'river', 'marsh', 'forest']) {
      const page = await open(`swStage=1&stage=${stage}&enemyBattle=1`);
      const out = await page.evaluate(([n]) => {
        const A = window.__ai; const E = window.__enemies; const S = window.__stage; const B = window.__battle; const body = window.__enemyBody; const step = B.deps.step;
        let r = 7; const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; };
        const side = (c, p) => ({ n: (p.x - c.x) * c.nx + (p.z - c.z) * c.nz, u: Math.abs((p.z - c.z) * c.nx - (p.x - c.x) * c.nz) });
        const o = { 試し: 0, 下がった: 0, 短くした: 0, 出さない: 0, 岩に入る: 0, 崖を越える: 0, 浮く: 0, 端の外: 0, 押し戻し: 0, 戦闘で下がった: 0, 戦闘で反撃: 0, 戦闘の異常: 0 };
        /** この tick に p0 → p で起きた異常の名前 */
        const wrong = (p0, p, r) => {
          const bad = []; const [dx, dz] = [p.x - p0.x, p.z - p0.z]; const l = dx * dx + dz * dz;
          for (const k of S.solids) { const t = l ? Math.max(0, Math.min(1, ((k.x - p0.x) * dx + (k.z - p0.z) * dz) / l)) : 0; if (Math.hypot(p0.x + dx * t - k.x, p0.z + dz * t - k.z) < k.radius + r - 0.06) bad.push('岩に入る'); }
          for (const c of S.cliffs) { const [a, b] = [side(c, p0), side(c, p)]; if (a.n * b.n < 0 && b.u < c.half) bad.push('崖を越える'); }
          if (p.y > S.height(p.x, p.z) + 1e-3) bad.push('浮く');
          if (Math.max(Math.abs(p.x), Math.abs(p.z)) > 24 && Math.max(Math.abs(p0.x), Math.abs(p0.z)) <= 24) bad.push('端の外');
          return bad;
        };
        for (const s of [1, 2, 3]) {
          B.configure({ seed: s, sizes: ['small', 'medium'] });
          for (let t = 0; t < 3600; t++) {
            const was = E.map((e) => ({ x: e.root.position.x, z: e.root.position.z, on: A.stateOf(e.id) === 'defend' || !!A.states.get(e.id).counter, counter: !!A.states.get(e.id).counter, made: A.states.get(e.id).defend }));
            step();
            E.forEach((e, i) => { const now = A.states.get(e.id).defend; if (now && now !== was[i].made) o.戦闘で下がった++; if (A.states.get(e.id).counter && !was[i].counter) o.戦闘で反撃++; if (was[i].on && now === was[i].made) o.戦闘の異常 += wrong(was[i], e.root.position, body(i).radius).filter((x) => x !== '浮く' || t > 60).length; });
          }
        }
        window.__layers.set('enemyBattle', false); step();
        window.__player.position.set(100, 0, 100);
        const spots = [...S.solids.map((k) => ({ rock: k })), ...S.cliffs.map((c) => ({ cliff: c })), { edge: 1 }];
        for (let i = 0; i < n; i++) {
          const k = i % 2 ? 2 : 0; const e = E[k]; const R = body(k).radius; const q = spots[Math.floor(i / 2) % spots.length]; let x; let z;
          if (q.rock) { const a = rnd() * 7; const d = q.rock.radius + R + rnd() * 1.4; x = q.rock.x + Math.cos(a) * d; z = q.rock.z + Math.sin(a) * d; }
          else if (q.cliff) { const c = q.cliff; const u = (rnd() * 2 - 1) * (c.half + 1); const m = (rnd() < 0.5 ? -1 : 1) * (R + rnd() * 1.4); x = c.x - u * c.nz + m * c.nx; z = c.z + u * c.nx + m * c.nz; }
          else { x = (rnd() < 0.5 ? -1 : 1) * (22 + rnd() * 1.5); z = rnd() * 40 - 20; }
          if (S.solids.some((s) => Math.hypot(x - s.x, z - s.z) < s.radius + R)) continue;
          E.forEach((f, j) => { f.root.position.set(j === k ? x : 60 + j * 4, 0, j === k ? z : 60); A.enter(A.states.get(f.id), 'idle', 99); }); S.settleEnemies();
          const s = A.states.get(e.id); const p = e.root.position; const a = rnd() * 7; const from = { x: p.x + Math.cos(a) * 1.4, z: p.z + Math.sin(a) * 1.4 };
          o.試し++; const want = A.defend.tuning.stepback.distance;
          const rand = A.defend.rand; const c = A.defend.tuning.chance.enemy; const keep = JSON.stringify(c); A.defend.rand = () => 0; for (const z of Object.values(c)) z.stepback = 1;
          const act = A.defend.choose(e, { key: `t${i}`, from, area: { ...from, reach: 2 }, startsIn: 0, byPlayer: false });
          A.defend.rand = rand; Object.assign(c, JSON.parse(keep));
          if (!act) { o.出さない++; continue; }
          A.enter(s, 'defend'); s.defend = act; o.下がった++;
          const at = { x: p.x, z: p.z }; const { dx, dz } = act.evade; const seen = new Set();
          for (let t = 0; t < 40 && s.defend === act; t++) { const p0 = { x: p.x, z: p.z }; step(); wrong(p0, p, R).forEach((w) => seen.add(w)); }
          const off = Math.abs((p.x - at.x) * -dz + (p.z - at.z) * dx); if (off > 1e-6) seen.add('押し戻し');
          if (Math.hypot(p.x - at.x, p.z - at.z) < want - 0.05) o.短くした++;
          seen.forEach((w) => o[w]++);
        }
        return o;
      }, [Number(arg('n', 400))]);
      console.log(`${stage}: ${Object.entries(out).map(([k, v]) => `${k} ${v}`).join('・')}`);
      await page.close();
    }
  } else if (part === 'counter') {
    const page = await open(`swStage=0&${arg('q', '')}`);
    const out = await page.evaluate(([n]) => {
      const A = window.__ai; const E = window.__enemies; const P = window.__player; const D = A.defend; const step = window.__battle.deps.step;
      const key = (code, on, shiftKey = false) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey, bubbles: true }));
      const rows = [];
      for (const [size, k] of [['small', 0], ['medium', 2]]) for (const move of ['stepback', 'parry']) for (const [act, delay] of [['棒立ち', 0], ...[9, 15, 21, 27].flatMap((d) => [['回避', d], ['ガード', d], ['歩く', d]])]) {
        const o = { size, move, act, delay, 試し: 0, 反撃: 0, 被弾: 0, 続き: 0, lead: [] };
        const e = E[k]; const s = A.states.get(e.id); const c = D.tuning.chance.player[size];
        for (let i = 0; i < n; i++) {
          // 前の試しの被弾・無敵・連撃を残さない
          E.forEach((f, j) => { A.enter(A.states.get(f.id), 'idle', 99); f.root.position.set(20, 0, -18 + j * 3); });
          for (let t = 0; t < 120; t++) step();
          window.__reaction.clear(); P.position.set(0, 0, 0);
          const a = (i / n) * Math.PI * 2; P.facing = a; const d = move === 'stepback' ? 1.7 + 0.8 * ((i * 7) % n) / n : 1.3 + 0.3 * ((i * 7) % n) / n; // 近いと下がり切る前に剣が当たる
          e.root.position.set(Math.cos(a) * d, 0, -Math.sin(a) * d); A.enter(s, 'idle', 99); s.defendRest = 0;
          const [r1, r2] = [D.rand, D.counterRand]; D.rand = () => (move === 'stepback' ? 0 : c.stepback + c.parry / 2); D.counterRand = () => 0;
          key('Space', true); step(); key('Space', false);
          let from = -1; let seen = 0; const hits = A.playerHits; const held = []; let first = null; o.試し++;
          for (let t = 0; t < 150; t++) {
            if (from < 0 && s.counter) { from = t; o.反撃++; }
            if (from >= 0 && act !== '棒立ち') {
              const at = t - from - delay;
              if (act === '回避') { if (at === 0) key('Space', true, true); if (at === 3) key('Space', false, true); }
              else if (act === 'ガード') { if (at === 0) { key('Space', true, true); held.push('Space'); } }
              else if (at === 0) { const x = P.position.x - e.root.position.x; const z = P.position.z - e.root.position.z; const m = Math.max(Math.abs(x), Math.abs(z)); for (const [c, v] of [['KeyD', x], ['KeyA', -x], ['KeyS', z], ['KeyW', -z]]) if (v > 0.4 * m) { key(c, true); held.push(c); } }
            }
            step();
            if (from >= 0 && !seen && s.state === 'attack' && s.log.active > 0) { seen = 1; o.lead.push(s.log.lead); }
            if (from >= 0 && first === null && A.playerHits > hits) first = !!s.counter;
            if (from >= 0 && t - from > 20 && !s.counter && s.state !== 'attack' && !s.link) break;
          }
          for (const c of held) key(c, false, false);
          if (first === true) o.被弾++; else if (first === false) o.続き++;
          D.rand = r1; D.counterRand = r2;
        }
        o.lead = `${Math.min(...o.lead)}〜${Math.max(...o.lead)}`; rows.push(o);
      }
      return rows;
    }, [Number(arg('n', 24))]);
    for (const o of out) console.log(`${o.size} ${o.move} ${o.act}${o.delay ? ` 遅れ ${o.delay} tick` : ''}: 反撃 ${o.反撃}/${o.試し}・当たった ${o.被弾}・連撃の続きだけ当たった ${o.続き}・予兆から判定まで ${o.lead} tick`);
  } else {
    const all = { hits: 0, swings: 0, hurt: 0 };
    for (const w of arg('weapons', WEAPONS.join()).split(',')) {
      const cells = [];
      for (const seed of seeds) {
        const page = await open(`weapon=${w}&${arg('q', '')}`);
        const { g } = await page.evaluate(play, { seed, ticks });
        const made = await page.evaluate(() => JSON.stringify(window.__ai.defend?.made ?? {}));
        cells.push(`${g.hits}/${g.swings}`); all.hits += g.hits; all.swings += g.swings; all.hurt += g.playerHits;
        if (process.argv.includes('--each')) cells.push(made);
        await page.close();
      }
      console.log(`${w}: 当たり/振り ${cells.join('  ')}`);
    }
    console.log(`合計: 当たり ${all.hits} / 振り ${all.swings} = 1 振り ${(all.hits / all.swings).toFixed(3)}、敵の攻撃の命中 ${all.hurt}`);
  }
} finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${[...new Set(errors)].join('\n')}`); process.exit(1); }
