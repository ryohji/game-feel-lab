// 敵の体力（PBI-82a）の測定と確認。npm run build の後に使う。
//   node scripts/enemy-life.mjs         倒すまでの回数の表（武器 10 × 体格 3。既定の全層 ON・敵 AI OFF・平らな床）。セルは 押した回数/当たりの数。
//     1 体を 1.6m 先に置き、振り終わるたびに置き直して次を押す（空振りと押し出しの影響を除く）。短押し = 3 tick、長押し = 60 tick（二刀の長押しは突進で近い敵を通り抜けるので 4m 先）
//   node scripts/enemy-life.mjs stress  play-input の台本を全武器 × 平ら・森林で回し（倒れやすいよう体力を 3 分の 1 に見立て、当たりを 3 倍で数える）、毎 tick の決まりを確かめる
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS } from './play-input.mjs';
import { ENEMY_LIFE } from '../src/tuning.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
const html = pathToFileURL(resolve(import.meta.dirname, '../dist/index.html')).href;
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const errors = [];
const open = async (q) => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(`${q}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${q}: ${m.text()}`); });
  await page.goto(`${html}?fixedClock=1&smokeHold=1&${q}`);
  return page;
};

const count = async (weapon, hold) => {
  const page = await open(`weapon=${weapon}&enemyAI=0&swStage=0`);
  const cells = await page.evaluate(async ([hold, at]) => {
    const P = window.__player; const E = window.__enemies; const C = window.__combat; const L = window.__life; const out = {};
    const tick = () => new Promise((r) => window.__smokeRaf(r));
    const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { code: 'Space', key: ' ', bubbles: true }));
    for (const e of E) {
      if (out[e.size]) continue;
      const away = () => E.forEach((o, i) => { if (o !== e) o.root.position.set(60 + i * 8, 0, 60); }); // 戻ってきた体に当てない
      e.root.position.set(60, 0, -60); away();
      for (let i = 0; i < 200; i++) await tick(); // 前の体の連続ヒットの強化・弾を切る
      // 倒れたかは測る敵だけを見る（倒した数で見ると、先に倒した体が戻って巻き込まれた時に早く止まる）
      const { hits } = C; let presses = 0;
      while (L.isAlive(e.id) && presses < 60) {
        P.position.set(0, 0, 0); P.facing = 0; e.root.position.set(at, 0, 0); away(); presses++;
        key('keydown'); for (let i = 0; i < hold && L.isAlive(e.id); i++) await tick(); key('keyup');
        for (let i = 0; i < 240 && L.isAlive(e.id) && (i < 2 || C.isSwinging || window.__magic.activeBolts || window.__bow.activeBolts); i++) await tick();
      }
      for (let i = 0; i < 240 && C.isSwinging; i++) await tick();
      out[e.size] = `${presses}/${C.hits - hits}`;
    }
    return out;
  }, [hold, weapon === 'twin' && hold > 3 ? 4 : 1.6]);
  await page.close();
  return cells;
};

const stress = async (weapon, stage) => {
  const q = `weapon=${weapon}&${stage}`;
  const page = await open(q);
  await page.evaluate((min) => {
    const L = window.__life; const E = window.__enemies; const P = window.__player; const C = window.__combat; const S = window.__stage; const T = window.__tapAttack;
    const m = window.__lifeSeen = { bad: {}, defeats: 0, returns: 0, air: 0, held: 0, carried: 0, close: Infinity };
    const bad = (k) => { m.bad[k] = (m.bad[k] ?? 0) + 1; };
    const was = new Map(E.map((e) => [e, true]));
    const emit = C.registerExternalHit.bind(C); C.registerExternalHit = (e, ...a) => { if (!L.isAlive(e.id)) bad('倒れた敵への当たり'); emit(e, ...a); };
    const apply = C.applyHit.bind(C); C.applyHit = (e, ...a) => { if (!L.isAlive(e.id)) bad('倒れた敵への振り'); apply(e, ...a); };
    const push = window.__reaction.push.bind(window.__reaction); window.__reaction.push = (id, ...a) => { if (!L.isAlive(id)) bad('倒れた敵への押し'); push(id, ...a); };
    const defeat = L.defeat.bind(L); L.defeat = (l) => { const e = l.enemy; if (e.root.position.y - S.height(e.root.position.x, e.root.position.z) > 0.05) m.air++; if (C.isPinned(e.id)) m.held++; if ([window.__spearCharge, window.__greatswordCharge].some((c) => c.carries(e))) m.carried++; defeat(l); };
    const L0 = L.hpOf.bind(L); L.hpOf = (id) => { const l = L.lives.get(id); return l.down ? 0 : Math.max(0, L0(id) - l.taken * 2); };
    window.__smokeEach(() => {
      // 拘束・運び・打ち上げの途中と、照射の途中で倒す
      if (window.__gfl.tick % 11 === 0) for (const e of E) if (L.isAlive(e.id) && (C.isPinned(e.id) || [window.__spearCharge, window.__greatswordCharge].some((c) => (c.charges % 2 && c.carries(e)) || c.isAirborne(e)) || (window.__laser.isFiring && C.lastHitEnemy === e))) C.registerExternalHit(e, 99);
      for (const e of E) {
        const r = e.root; const p = r.position; const up = L.isAlive(e.id); const flat = Math.hypot(p.x - P.position.x, p.z - P.position.z);
        if (up && !was.get(e)) { m.close = Math.min(m.close, flat); if (flat < min - 0.2) bad('近くに戻った'); if (r.scale.x !== 1 || r.rotation.x || r.rotation.z) bad('戻った体の形'); if (L.hpOf(e.id) <= 0) bad('戻った体力'); }
        was.set(e, up);
        if (up && !r.visible) bad('立っているのに見えない');
        if (![p.x, p.y, p.z, r.scale.x, r.quaternion.x].every(Number.isFinite)) bad('NaN');
        if (up) continue;
        if (window.__ai.stateOf(e.id) !== 'idle') bad('倒れた敵の行動');
        if (window.__ai.threats().some((t) => t.enemyId === e.id)) bad('倒れた敵の攻撃');
        if (C.targetEnemy === e || C.bindTarget === e || C.heldTarget === e) bad('倒れた敵を狙っている');
        if (T.markerVisible && T.markerEnemy === e) bad('倒れた敵の目印');
        if (e.body.overlayShown('silhouette')) bad('倒れた敵の透かし');
        if ([window.__spearCharge, window.__greatswordCharge].some((c) => c.carries(e))) bad('倒れた敵を運んでいる');
        if (C.enemies.includes(e)) bad('並びに残っている');
      }
      if (C.enemies.length !== E.filter((e) => L.isAlive(e.id)).length) bad('並びの数');
      m.defeats = L.defeats; m.returns = L.returns;
    });
  }, ENEMY_LIFE.minPlayerDistance);
  await page.evaluate(play, { seed: 11, ticks: 3600 });
  const m = await page.evaluate(() => window.__lifeSeen);
  // 倒れている途中の OFF: その場で全員が立ち、体力も減らない
  const off = await page.evaluate(() => { window.__layers.set('swHit', false); return window.__enemies.every((e) => window.__life.isAlive(e.id) && e.root.visible && e.root.scale.x === 1); });
  await page.close();
  if (Object.keys(m.bad).length || !off || !m.defeats || !m.returns) errors.push(`${q}: ${JSON.stringify(m.bad)} OFF ${off} 倒した ${m.defeats} 戻った ${m.returns}`);
  console.log(`${q}: 倒した ${m.defeats}（宙 ${m.air}・拘束中 ${m.held}・運び中 ${m.carried}）戻った ${m.returns} 一番近く ${m.close === null ? '-' : m.close.toFixed(2)}m 違反 ${JSON.stringify(m.bad)}`);
};

try {
  if (process.argv[2] === 'stress') { for (const s of ['swStage=0', 'swStage=1&stage=forest']) for (const w of WEAPONS) await stress(w, s); } else {
    console.log('| 武器 | 短押し 小 | 中 | 大 | 長押し 小 | 中 | 大 |\n|---|---|---|---|---|---|---|');
    for (const w of WEAPONS) {
      const [a, b] = [await count(w, 3), await count(w, 60)];
      console.log(`| ${w} | ${[a, b].flatMap((c) => [c.small, c.medium, c.large]).join(' | ')} |`);
    }
  }
} finally { await browser.close(); }
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK');
