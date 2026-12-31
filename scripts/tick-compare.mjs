// 2 つのビルドの敵の動きが毎 tick 一致するかを確かめる（PBI-69h）。層を足した後に「層 OFF は前の版と同じ」を示すのに使う。
//   git worktree add --detach /tmp/base ed1b3f2 && ln -s $PWD/node_modules /tmp/base/node_modules && (cd /tmp/base && npm run build)
//   npm run build && node scripts/tick-compare.mjs /tmp/base/dist/index.html
// 比べるもの: 毎 step の 6 体の位置（丸めなし）・状態・向き・振りの記録と、当たりの列。戦闘は 6 組 × seed 1〜3 × 3600 tick、プレイヤー狙いは 3600 tick。
// ずれ補正の猶予の既定は 69h で 4 → 0 に変えたので、linkGrace は両方に同じ値（0 と 4）を渡す。プレイヤー狙いは値を渡せないので enemyTiming OFF だけ。
// 新しい層 enemyTuned は、1 戦だけ ON で回してから OFF に戻した後の値で比べる（層のない古いビルドでは何もしない）。
// PBI-73a: 続けて、プレイヤー操作の台本（play-input.mjs）を base=off の全武器 × 3 構成（既定 / 敵 AI・防御・ジャンプ ON / 全層 ON）× 3600 tick で比べる
// PBI-73c1: さらに既定（全 ON）の全武器と、途中で武器を切り替える構成（base=off / 既定）も比べる。調整値つき URL の 2 構成は、URL の調整値を無視するようにした 73c3c で外した。引数 2 に play を付けると操作の台本だけ
// PBI-73d1b1: 引数 2 に switch を付けると、全部 ON と swWeapon=0 の全武器・武器の切替だけ（細かい層を大スイッチに置き換えた時の確認。base=off は対象外の時に使う）
// PBI-73d2a1: 武器の台本では、爆発の見た目（予兆・炸裂の輪の半径 = 頂点なので行列には出ない）と爆風の当たり・押しも畳んで比べ、件数を出す（炸裂 / 爆風の当たり（うち遅れ）/ 押し / 予兆の tick / 輪の tick）。
//   switch では、swWeapon を途中で切り替える構成（台本の TOGGLE tick ごとに OFF ↔ ON。爆風が広がっている途中の OFF を含む）も魔法・弓で比べる
// PBI-73d2a2: レーザーの当たり（敵・点・向き）・ビームの太さと向き・当たりの火花・焦げ跡（跡の位置・向き・経過 = 頂点なので行列には出ない）も畳み、件数を出す。
//   切り替える構成にレーザーも足す（照射中・跡が残っている時の OFF、弾が飛んでいる途中の ON を含む）
// PBI-73d2b2: カメラの位置・向き・画角と揺れ量・ズームは台本（play-input）が毎 tick 畳んでいる。ここでは揺れの元（trauma / kick）・視点・視点ボタン・体の透かし（表示と描く順）を足し、件数を出す。
//   switch では、swCamera=0・途中で切り替える・寄り（cameraView=close）・縦長の画面も比べる。切り替える構成は V で視点も変え、押した直後（次の更新の前）のカメラも畳む
// PBI-73d2b1a: 打撃の手応えは、止めの残り・止めた step・帯（斬撃の軌跡など）の頂点・敵 6 体の拡縮と傾きと光り・効果音を鳴らそうとした回数（振り / 当たり / 受け）を毎 tick 畳み、件数を出す。
//   switch では、swHit=0 の全武器・武器の切替・途中で切り替える構成も比べる（押した直後の値も畳む）
// PBI-73d2b1b: ダメージ数字とコンボ表示の DOM（文字・位置・色・大きさ・濃さ）と、偽パッドに渡した振動の値を毎 tick 畳み、件数を出す（構成は増やさない）
// PBI-73e1a1: HP・防御ボタン・操作の説明の DOM と、体の傾き・点滅・残像の数・無敵/スロー/操作不能の状態を毎 tick 畳み、回避 / ガード / ジャスト / のけぞり / 弾き / パリィ / 吸収の回数を出す。
//   switch では、swDefense=0 の 4 構成と、途中で切り替える 4 構成も比べる（押した直後の値も畳む）
// PBI-73e1a2: 弾きの扇・敵の硬直、パリィの輪・スロー・反撃、吸収の段階・返し技、受けの火花・閃光・音の数を毎 tick 畳み、吸収・返し技・反撃・火花の回数と、それぞれの途中の OFF を出す（構成は増やさない）
// PBI-73e1b1a: ジャンプの速さ・重力・空中の tick・覚えた押し・足元の影・ジャンプボタンを毎 tick 畳み、跳んだ / 着地 / 縁から落ちた / 急降下 / 短押し / 先行入力 / コヨーテの回数を出す。
//   switch では、swJump=0 の 4 構成・途中で切り替える 4 構成と、ジャンプだけを続ける台本（play-input の jumpy）の 5 構成も比べる
// PBI-73e1b1b: 段差に乗った / 段差の壁 / 頂点の滞空の tick / 速い落下の tick / 角の補正（段差・崖）の回数も出し、段差だけの台本（play-input の jumpy = 'step'）の 4 構成を足した
// PBI-73e1b2a: 叩きつけの着地（落差・当たった数・足した止めの step）も畳み、敵に当たった着地と止めを足した回数を出す。敵の近くへ置いて叩きつけだけを続ける台本（play-input の jumpy = 'slam'）の 5 構成を足した
// PBI-73e1b2b: 叩きつけの沈み（カメラに掛けた量）・輪・予兆円（表示・半径・中心・濃さ）も畳み、沈みの tick / 輪の tick / 予兆円の tick と、それぞれの途中の OFF を出す。叩きつけの台本に swCamera=0 と swCamera を途中で切り替える 2 構成を足した
// PBI-76: 引数 3 に nosink を付けると、両方の版で衝撃波と叩きつけのカメラの沈みだけ掛けずに比べる（違いが沈みだけから来ていることの確認）
// PBI-74a: 引数 4 に model0 を付けると全部の構成に swModel=0 を足し、体の見た目の値も含めて比べる（乱数の列も同じ = OFF ではモデルを作らない）。
//   付けなければ、プレイヤーの体（カプセル・目印・モデル）の行列と材質だけを除いて比べる（表示・透かしの有無・残像の数と位置は比べる）。モデルを作る分だけ乱数を使うので、読み込み後に種をそろえる
// PBI-74c: 付けない時は敵 6 体の体（カプセルとモデル）の行列・材質も除く（位置・傾き・つぶれと、カプセルの材質の光りは比べる）
// PBI-74e1: 付けない時に角度を除く敵の武器は、縦振り（大のハンマー）の構え・予兆だけ（PBI-74d2 は縦振りの全 tick、PBI-74f は二刀の予兆も除いていた）。振りの間・連撃の受付中と、ほかの武器は全 tick 比べる。除いた数と比べた数を出す
// PBI-74e2: 二刀の予兆（telegraph の tick だけ）の角度も除く（引き方を変えたため）。二刀の待機・接近・攻撃・硬直は比べる
// 引数 3 に battle を付けると、全部 ON（モデルあり）と swModel=0 で、敵同士の戦闘 6 組 × seed 4〜6 だけを比べる
// PBI-75a1: どの構成も swStage=0（平らな床）で比べる。地形ありの足元の高さは smoke の PBI-75a1 の節が見る
// PBI-75d2b2: HP・防御ボタン・説明の字の縁取り（text-shadow）は比べない（文字・位置・色は比べる）
// PBI-75d1b: 環境変数 TC_STAGE='swStage=1&stage=grass' で、平らな床の代わりにそのステージで比べる
// 環境変数 TC_ONLY=<文字> で、名前にその文字を含む構成だけを比べる（MODE が switch の時の途中確認用）
// PBI-82a: 敵が倒れる版と倒れない版を比べる時は環境変数 TC_LIFE を付ける。off = 敵が倒れないようにして全部の tick を比べる、
//   first = 倒れるままにして、最初に倒れる前の tick までを毎 tick 比べる（どちらも操作の台本だけに効く。付けなければそのまま比べる）
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { play, WEAPONS as ALL } from './play-input.mjs';
/** 古い版にもある 9 武器。雷撃（PBI-30a1）は比べず、武器の切替でも飛ばす。両方の版に雷撃がある時は TC_ALL=1 で足す */
const WEAPONS = process.env.TC_ALL ? ALL : ALL.filter((w) => w !== 'lightning');
import { JUMP_HANG, LASER_SWEEP } from '../src/tuning.ts';

const { chromium } = createRequire(import.meta.url)('playwright');
if (!process.argv[2]) { console.error('使い方: node scripts/tick-compare.mjs <前の版の dist/index.html>'); process.exit(1); }
const MODE = process.argv[3]; // なし / play / switch
const NO_SINK = process.argv[4] === 'nosink';
const MODEL0 = process.argv[4] === 'model0';
const builds = [resolve(process.argv[2]), resolve(import.meta.dirname, '../dist/index.html')];
const BATTLE = ['enemyAI', 'enemyBody', 'enemyWeapon', 'enemyBattle'];
const CONFIGS = [
  { layers: BATTLE },
  { layers: [...BATTLE, 'enemyChain'] },
  { layers: [...BATTLE, 'enemyChain', 'enemyTarget'] },
  { layers: [...BATTLE, 'enemyChain', 'enemyTiming'], timing: { linkGrace: 4 } },
  { layers: [...BATTLE, 'enemyChain', 'enemyTarget', 'enemyTiming'], timing: { linkGrace: 0 } },
  { layers: [...BATTLE, 'enemyChain', 'enemyTarget', 'enemyTiming'], timing: { linkGrace: 4 } },
  { layers: ['enemyAI'] },
  { layers: ['enemyAI', 'enemyBody', 'enemyWeapon', 'enemyChain'] },
];

const LIFE = process.env.TC_LIFE;
const STAGE_Q = process.env.TC_STAGE ?? 'swStage=0';
const errors = [];
const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const trace = async (file, { layers, timing, query, seeds = [1, 2, 3] }) => {
  const page = await browser.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&${STAGE_Q}&${query ?? `base=off&${layers.map((l) => `${l}=1`).join('&')}`}`);
  if (query && file === builds[1] && await page.evaluate(() => window.__enemies.some((e) => !!e.body.rig)) !== !query.includes('swModel=0')) errors.push(`${query}: モデルの有無が違う`);
  const out = await page.evaluate(([battle, timing, seeds]) => {
    const B = window.__battle; const A = window.__ai; const E = window.__enemies;
    const step = B.deps.step;
    // 文字列を 2 本の 32 bit ハッシュに畳む（毎 tick の値を全部持つと大きすぎる）
    let h1 = 0; let h2 = 0; let ticks = 0;
    const swung = new Set(); // この戦闘で予兆に入った敵。振りの記録は前の戦闘の値が次の予兆まで残るので、入ってから（lead は判定が出てから、lunged は振り始めてから）比べる
    const eat = (s) => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = (Math.imul(h1, 31) + c) | 0; h2 = Math.imul(h2 ^ c, 16777619); } };
    B.deps.step = () => {
      step(); ticks++;
      eat(E.map((e) => {
        if (A.stateOf(e.id) === 'telegraph') swung.add(e.id);
        const l = A.swingLog(e.id);
        return [e.root.position.x, e.root.position.z, A.stateOf(e.id), A.facingOf(e.id), ...(swung.has(e.id) ? [l.active > 0 ? l.lead : null, l.active, l.steps, l.linkOpen, l.steps.length ? l.lunged : null] : [])].join();
      }).join('|'));
    };
    const marks = [];
    const done = (name) => { marks.push(`${name} ${ticks} ${h1} ${h2}`); h1 = h2 = ticks = 0; };
    if (battle) {
      if ('tuned' in B) { window.__layers.set('enemyTuned', true); B.run(1, 600, ['small', 'large']); window.__layers.set('enemyTuned', false); h1 = h2 = ticks = 0; }
      for (const m of B.reportDefaults?.matchups ?? []) for (const seed of seeds) { swung.clear(); const r = B.run(seed, 3600, m, undefined, timing); eat(JSON.stringify(r.hits)); done(`${m} seed ${seed}`); }
    } else { for (let i = 0; i < 3600; i++) B.deps.step(); done('player'); }
    return marks;
  }, [layers.includes('enemyBattle'), timing, seeds]);
  await page.close();
  return out;
};
try {
  for (const c of MODE === 'battle' ? ['enemyBattle=1', 'enemyBattle=1&swModel=0'].map((query) => ({ layers: ['全部 ON', ...query.replaceAll('=1', '').split('&')], query, seeds: [4, 5, 6] })) : MODE ? [] : CONFIGS) {
    const [a, b] = [await trace(builds[0], c), await trace(builds[1], c)];
    const bad = b.filter((x, i) => x !== a[i]);
    const name = `${c.layers.join('+')}${c.timing ? ` linkGrace=${c.timing.linkGrace}` : ''}`;
    if (!a.length || a.length !== b.length || bad.length) errors.push(`${name}: ${bad.length}/${a.length} 件が不一致`);
    console.log(`${bad.length ? '不一致' : '一致'} ${a.length - bad.length}/${a.length}: ${name}`);
  }
  // プレイヤー操作。乱数は種を固定する（火花・数字のばらつき）
  const playTrace = async (file, q, base = 'base=off&', swap = 0, toggle = 0, sw = 'swWeapon', viewport = undefined, jumpy = false) => {
    const page = await browser.newPage(viewport && { viewport });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(() => { let r = 7; window.__reseed = () => { r = 7; }; window.__rand = (to) => { if (to !== undefined) r = to; return r; }; Math.random = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; }; });
    await page.goto(`${pathToFileURL(file).href}?fixedClock=1&smokeHold=1&${STAGE_Q}&${base}${q}${MODEL0 ? '&swModel=0' : ''}`);
    const model = await page.evaluate((model0) => {
      const P = window.__player;
      if (model0) return !!P.body?.rig;
      const [body, , marker] = P.root.children;
      const capsules = window.__enemies.map((e) => e.root.children[0]); // PBI-74c: 敵の体も除く（カプセルの材質の光りは hitFeel が比べる）
      // PBI-74e1: 縦振りの敵の武器は、構え・予兆（振り以外で、連撃の受付中でない）の角度だけ変わる。ほかの tick と武器は比べる
      const lowered = (o) => { for (const s of window.__ai.states.values()) if (s.view.pivot === o) { const skip = s.view.held.slam && s.state !== 'attack' && !s.link; const pull = s.view.held.id === 'twin' && s.state === 'telegraph'; count[skip ? 'skip' : pull ? 'pull' : 'seen']++; return skip || pull; } return false; };
      const count = window.__angleCount = { skip: 0, pull: 0, seen: 0 }; // 武器の角度を除いた / 比べた数（敵 1 体の 1 tick = 1）
      window.__lookSkip = (o) => { if (lowered(o)) return true; for (let a = o; a; a = a.parent) if (a === body || a === marker || a.name === 'bodyModel' || capsules.includes(a)) return true; return false; };
      window.__reseed();
      return !!P.body?.rig;
    }, MODEL0);
    if (file === builds[1] && !base && !/swModel=0/.test(q) && model === MODEL0) errors.push(`${q}: モデルが${model ? 'ある' : 'ない'}`);
    await page.evaluate(([toggle, beamBase, sw, JUMP_HANG]) => {
      const B = window.__blast; const F = window.__blastFx; const G = window.__gfl;
      const n = { burst: 0, hit: 0, late: 0, push: 0, mark: 0, ring: 0, cut: 0, beam: 0, laserHit: 0, boltHit: 0, pulse: 0, sweep: 0, scorch: 0, spark: 0, beamCut: 0, boltOn: 0, shake: 0, zoom: 0, close: 0, sil: 0, shakeCut: 0, zoomCut: 0, stop: 0, trail: 0, flash: 0, bent: 0, sound: 0, stopCut: 0, trailCut: 0, bentCut: 0, num: 0, combo: 0, rumble: 0, numCut: 0, comboCut: 0, evadeCut: 0, guardCut: 0, stunCut: 0, slowCut: 0, invulnCut: 0, guardStunCut: 0, counterCut: 0, fxCut: 0, short: 0, buffered: 0, coyote: 0, airCut: 0, slamAirCut: 0, bufCut: 0 }; let h1 = 0; let h2 = 0;
      const eat = (...v) => { const s = v.join(); for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = (Math.imul(h1, 31) + c) | 0; h2 = Math.imul(h2 ^ c, 16777619); } };
      window.__blastSeen = () => ({ n: { ...n, absorb: window.__chargeCounter.absorbs, ccHits: window.__chargeCounter.counterHits, paHits: window.__parry.counterHits, jumps: window.__jump.jumps, lands: window.__jump.lands, falls: window.__jump.falls, slams: window.__jump.slams, fxSparks: Object.values(window.__guardFx.sparkCount).reduce((a, b) => a + b, 0) }, mark: `${h1} ${h2}` });
      const wrap = (o, k, f) => { const f0 = o[k].bind(o); o[k] = (...a) => { f(...a); return f0(...a); }; };
      wrap(B, 'onBurst', (b) => { n.burst++; eat('b', G.tick, b.x, b.z, b.radius, b.speed); });
      wrap(B, 'onBlastHit', (e, damage, d, late) => { n.hit++; if (late) n.late++; eat('h', G.tick, e.id, damage, d, late); });
      wrap(B, 'push', (id, ...a) => { n.push++; eat('p', G.tick, id, ...a); });
      const L = window.__laser; const X = window.__laserFx; const S = X.scorch; let angle = 0;
      wrap(L, 'onImpact', (h) => { n[L.isFiring ? 'laserHit' : 'boltHit']++; eat('l', G.tick, h.enemy.id, h.x, h.y, h.z, h.dx, h.dz); });
      const C = window.__camera; const K = window.__shake; const V = window.__cameraView; const body = window.__player.root.children[0];
      const viewBtn = document.querySelector('button[data-option="cameraView"]');
      const silhouette = () => { let hit; const f = (o) => { if (!o.visible) return; if (o.name === 'silhouette') hit = o; o.children.forEach(f); }; f(body.parent); return hit; };
      const camera = () => eat('c', ...C.position.toArray(), ...C.quaternion.toArray(), C.fov, C.zoom, K.trauma, K.kickTrauma, K.amount, K.deviation(), V.mode, V.settle, viewBtn.style.display, silhouette()?.visible ?? false, body.parent.renderOrder);
      const H = window.__hitStop; const R = window.__reaction; const A = window.__sfx; const E = window.__enemies;
      let root = window.__player.root; while (root.parent) root = root.parent;
      const ribbons = root.children.filter((o) => o.isMesh && o.geometry.getAttribute('color')?.itemSize === 4 && o.geometry.index); // 頂点の色が RGBA の帯（斬撃の軌跡・縦叩きつけの帯・焦げ跡など）
      const mats = E.map((e) => { const l = []; e.root.traverse((o) => { for (let a = o; a; a = a.parent) if (a.name === 'bodyModel') return; if (o.material?.emissive) l.push(o.material); }); return l; });
      const sounds = () => [...Object.values(A.requested), ...Object.values(A.guardRequested)];
      const hitFeel = () => {
        eat('H', H.remainingSteps, H.lastSwingSteps, G.stoppedSteps, G.sparks, R.flashing, R.deformed, R.displaced, ...sounds());
        E.forEach((e, i) => eat(...e.root.position.toArray(), ...e.root.scale.toArray(), ...e.root.rotation.toArray(), ...mats[i].map((m) => `${m.emissive.getHex()} ${m.emissiveIntensity}`)));
        for (const m of ribbons) { const c = m.visible ? m.geometry.drawRange.count : 0; eat('t', c); if (c) { const v = Math.max(...m.geometry.index.array.slice(0, c)) + 1; eat(...m.geometry.attributes.position.array.slice(0, v * 3), ...m.geometry.attributes.color.array.slice(0, v * 4)); } }
      };
      // 画面の数字とパッドの振動（偽パッドは何も押さない）
      const pad = { id: 'fake', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: [...Array(17)].map(() => ({ pressed: false, value: 0 })), vibrationActuator: { playEffect: (t, p) => { n.rumble++; eat('r', G.tick, t, JSON.stringify(p)); return Promise.resolve('complete'); } } };
      navigator.getGamepads = () => [pad];
      const nums = [...document.querySelectorAll('[data-ui="damageNumbers"] > div')]; const comboBox = document.querySelector('[data-ui="combo"]'); const comboParts = [comboBox, ...comboBox.querySelectorAll('*')];
      const shown = (el) => el.style.display !== 'none';
      const ui = () => { for (const el of nums) eat(shown(el) ? el.textContent + el.style.cssText : '-'); eat(comboBox.textContent, ...comboParts.map((el) => el.style.cssText), window.__padRumble.calls, window.__padRumble.skipped); };
      // 防御: 画面の HP・ボタン・説明と、体の見た目・状態
      const U = window.__hurt; const D = window.__defense; const J = window.__justEvade; const mesh = window.__player.root.children[0];
      const defUi = ['[data-ui="hp"]', 'button[data-option="defense"]', '[data-ui="defense-hint"]'].map((q) => document.querySelector(q));
      if (defUi.some((el) => !el)) throw new Error('HP・防御ボタン・説明が見つからない');
      const defend = () => { for (const el of defUi) eat(el.style.cssText.replace(/ ?text-shadow:[^;]*;/, ''), el.textContent, ...[...el.querySelectorAll('*')].map((c) => c.style.cssText)); eat(D.state, D.holdProgress, D.busy, U.stunned, U.invulnerable, window.__player.body?.shown ?? mesh.visible, ...mesh.position.toArray(), ...mesh.rotation.toArray(), J.justs, J.invulnerable, J.slowing, J.ghostCount, J.slowSteps, J.dodged, window.__parry.timeScale()); receive(); };
      const GB = window.__guardBounce; const PA = window.__parry; const CC = window.__chargeCounter; const GF = window.__guardFx;
      const stunned = () => E.some((e) => GB.isStunned(e.id) || PA.isStunned(e.id));
      const receive = () => eat(JSON.stringify(GF.stats()), GF.flashMesh.visible, GF.flashMat.opacity, GF.flashMesh.scale.x, GB.group.visible, GB.mat.opacity, GB.mat.color.getHex(), GB.bounces, GB.blockedTicks, PA.ring.visible, PA.ring.scale.x, PA.ring.material.opacity, PA.parries, PA.slowSteps, PA.counterLeft, PA.counterSwings, PA.counterHits, CC.stage, CC.stageBefore, CC.stageAfter, CC.absorbs, CC.counterSwings, CC.counterHits, CC.target?.id, CC.absorbed.size, ...E.flatMap((e) => [GB.isStunned(e.id), PA.isStunned(e.id)]));
      const JP = window.__jump; const jumpBtn = document.querySelector('[data-option="jumpButton"]'); let was = {};
      const jumping = () => eat('J', JP.airborne, JP.vy, JP.gravity, JP.releaseGravity, JP.released, JP.airTicks, JP.falling, JP.slamming, JP.slamQueued, JP.peak, JP.fromBuffer, JP.tapped, JSON.stringify(JP.buffered), JP.jumps, JP.lands, JP.falls, JP.slams, JP.shadow.visible, JP.shadow.scale.x, JP.shadow.material.opacity, ...JP.shadow.position.toArray(), jumpBtn.style.cssText);
      n.stepOn = n.stepWall = n.hang = n.fast = n.corner = n.cliffCorner = n.stepCut = 0;
      const step0 = JP.step; const [lift, push, cliff] = [step0.liftOnCorner.bind(step0), step0.pushOut.bind(step0), JP.cliffCorner.bind(JP)];
      step0.liftOnCorner = (...a) => { const r = lift(...a); if (r) n.corner++; return r; };
      step0.pushOut = (p, ...a) => { const [x, z] = [p.x, p.z]; push(p, ...a); if (p.x !== x || p.z !== z) n.stepWall++; };
      JP.cliffCorner = (...a) => { const r = cliff(...a); if (r) n.cliffCorner++; return r; };
      const SS = window.__slamStop; const land0 = SS.land.bind(SS); n.slamHit = n.slamStop = 0;
      SS.land = (...a) => { land0(...a); eat('S', G.tick, JSON.stringify(SS.last), SS.count); if (SS.last.hits) n.slamHit++; if (SS.last.steps) n.slamStop++; };
      const [SK, SR, ST] = [window.__slamSink, window.__slamRing, window.__slamTelegraph]; n.sink = n.slamRing = n.slamTele = n.sinkCut = n.slamRingCut = n.slamTeleCut = 0;
      const slamLook = () => eat('s', SK.offset, SK.deepest, SK.count, JSON.stringify(SK.last), SR.visible, SR.radius, SR.widest, SR.count, JSON.stringify(SR.last), SR.mesh.material.opacity, ...SR.mesh.position.toArray(), ST.visible, ST.radius, ST.count, JSON.stringify(ST.last), ST.fill.visible, ST.fill.scale.x, ST.edge.material.opacity, ST.fill.material.opacity, ...ST.edge.position.toArray());
      const jumpCount = () => {
        if (SK.offset) n.sink++; if (SR.visible) n.slamRing++; if (ST.visible) n.slamTele++;
        if (JP.lands > was.lands && step0.supports(...window.__player.position.toArray().filter((_, i) => i !== 1), window.__player.position.y)) n.stepOn++;
        if (JP.airborne && !JP.falling && !JP.slamming) { const band = JP.launchSpeed * JUMP_HANG.speedRatio; if (JP.vy <= -band) n.fast++; else if (JP.vy < band) n.hang++; }
        if (JP.released && !was.released) n.short++;
        if (JP.jumps > was.jumps) { if (JP.fromBuffer) n.buffered++; else if (was.falling) n.coyote++; }
        was = { released: JP.released, jumps: JP.jumps, lands: JP.lands, falling: JP.falling };
      };
      if (!nums.length) throw new Error('ダメージ数字の枠が見つからない');
      if (!ribbons.length) throw new Error('帯が見つからない');
      const update = F.update.bind(F); let last = -1;
      F.update = (...a) => {
        update(...a);
        eat('f', G.tick, JSON.stringify(F.visible), ...F.active.map((b) => `${b.age} ${b.front} ${b.faded}`), ...F.telegraphs.map((l) => `${l.x} ${l.z} ${l.left} ${l.progress}`));
        if (G.tick !== last) { if (F.visible.marks) n.mark++; if (F.visible.rings) n.ring++; }
        eat('L', L.fired, L.hits, L.isFiring, L.busy, L.angle, L.beamWidth, L.activeBolts, X.impactStops, X.beamStops, X.sparksEmitted, X.sparkActive, S.stamped, ...S.marks.map((m) => `${m.x} ${m.z} ${m.angle} ${m.age}`));
        camera(); hitFeel(); ui(); defend(); jumping(); slamLook();
        if (G.tick !== last) {
          jumpCount();
          if (H.active) n.stop++;
          if (nums.some(shown)) n.num++;
          if (shown(comboBox)) n.combo++;
          if (ribbons.some((m) => m.visible)) n.trail++;
          if (R.flashing) n.flash++;
          if (R.deformed) n.bent++;
          n.sound = sounds().reduce((x, y) => x + y, 0);
          if (K.amount) n.shake++;
          if (C.zoom !== 1) n.zoom++;
          if (viewBtn.style.display !== 'none' && V.mode === 'close') n.close++;
          if (silhouette()?.visible) n.sil++;
        }
        if (G.tick !== last) {
          if (L.isFiring) { n.beam++; if (L.angle !== angle) n.sweep++; }
          if (L.beamWidth && Math.abs(L.beamWidth - beamBase) > 1e-6) n.pulse++;
          if (S.active) n.scorch++;
          if (X.sparkActive) n.spark++;
          angle = L.angle;
        }
        // パネルの大スイッチを押す = 属する層をまとめて切り替える（古い版では細かい層も一緒に）
        if (toggle && G.tick !== last && G.tick % toggle === 0) {
          const btn = document.querySelector(`button[data-switch="${sw}"]`); const on = btn?.getAttribute('aria-pressed') === 'true';
          if (sw === 'swWeapon') {
            if (on && B.waves.length) n.cut++;
            if (on && L.isFiring && S.active) n.beamCut++;
            if (!on && L.activeBolts) n.boltOn++;
          } else if (sw === 'swHit') {
            if (on && H.active) n.stopCut++;
            if (on && ribbons.some((m) => m.visible)) n.trailCut++;
            if (on && R.deformed) n.bentCut++;
            if (on && nums.some(shown)) n.numCut++;
            if (on && shown(comboBox)) n.comboCut++;
          } else if (sw === 'swJump') {
            if (on && JP.airborne) n.airCut++;
            if (on && JP.slamming) n.slamAirCut++;
            if (on && SK.offset) n.sinkCut++;
            if (on && SR.visible) n.slamRingCut++;
            if (on && ST.visible) n.slamTeleCut++;
            if (on && JP.onStep) n.stepCut++;
            if (on && JP.buffered) n.bufCut++;
          } else if (sw === 'swDefense') {
            if (on && D.state === 'evade') n.evadeCut++;
            if (on && D.state === 'guard') n.guardCut++;
            if (on && U.stunned) n.stunCut++;
            if (on && J.slowing) n.slowCut++;
            if (on && J.invulnerable) n.invulnCut++;
            if (on && stunned()) n.guardStunCut++;
            if (on && (PA.counterLeft > 0 || CC.target)) n.counterCut++;
            if (on && (GF.activeSparks || GF.flashing)) n.fxCut++;
          } else {
            if (on && K.amount) n.shakeCut++;
            if (on && C.zoom !== 1) n.zoomCut++;
            if (G.tick % (toggle * 3) === 0) for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code: 'KeyV', bubbles: true }));
          }
          btn?.click(); // 古い版にないスイッチ（swModel）は押さない
          camera(); hitFeel(); ui(); defend(); jumping(); slamLook();
        }
        last = G.tick;
      };
    }, [toggle, LASER_SWEEP.width, sw, JUMP_HANG]);
    if (LIFE === 'off') await page.evaluate(() => { if (window.__life) window.__life.mortal = false; });
    if (NO_SINK) await page.evaluate(() => { window.__shockwave.applyCamera = () => {}; window.__slamSink.applyCamera = () => {}; });
    const out = await page.evaluate(play, { seed: 5, ticks: 3600, scene: 10, swap, skip: process.env.TC_ALL ? '' : '雷撃', jumpy, each: LIFE === 'first' ? [] : false });
    const ids = await page.evaluate(() => window.__layers.ids());
    const blast = await page.evaluate(() => window.__blastSeen()); const angle = await page.evaluate(() => window.__angleCount);
    await page.close();
    return { ...out, marks: [...out.marks, blast.mark], ids, blast: blast.n, angle };
  };
  const compare = (a, b) => {
    if (LIFE !== 'first') return { same: a.marks.join() === b.marks.join(), upTo: '' };
    const n = Math.min(a.each.length, b.each.length); const bad = a.each.slice(0, n).findIndex((x, i) => x !== b.each[i]);
    return { same: n > 0 && bad < 0, upTo: `（倒れる前の ${n} tick${bad < 0 ? '' : `。最初の違い ${bad + 1}`}）` };
  };
  const { ids } = MODE === 'battle' ? { ids: [] } : await playTrace(builds[0], '');
  if (MODE !== 'switch' && MODE !== 'battle') for (const [name, q] of [['既定', ''], ['敵 AI・防御・ジャンプ ON', '&enemyAI=1&swDefense=1&swJump=1&swHit=1'], ['全層 ON（enemyBattle 以外）', `&enemyAI=1&${ids.filter((i) => i !== 'enemyBattle').map((i) => `${i}=1`).join('&')}`]]) for (const w of WEAPONS) {
    const [a, b] = [await playTrace(builds[0], `weapon=${w}${q}`), await playTrace(builds[1], `weapon=${w}${q}`)];
    const { same, upTo } = compare(a, b);
    if (!same) errors.push(`操作 ${name} ${w}: 不一致`);
    console.log(`${same ? '一致' : '不一致'}${upTo}: 操作 ${name} ${w} ${a.g.tick} tick 振り ${a.g.swings} 当たり ${a.g.hits} 被弾 ${a.g.playerHits}`);
  }
  const TOGGLE = 47;
  const blastText = (x) => (x.burst ? ` 爆発 ${x.burst} 当たり ${x.hit}（遅れ ${x.late}）押し ${x.push} 予兆 ${x.mark}t 輪 ${x.ring}t${x.cut ? ` 広がる途中の OFF ${x.cut}` : ''}` : '');
  const laserText = (x) => (x.laserHit || x.boltHit ? ` レーザー 照射 ${x.beam}t（薙ぎ ${x.sweep}t）当たり ${x.laserHit} 弾の当たり ${x.boltHit} 脈動 ${x.pulse}t 火花 ${x.spark}t 焦げ跡 ${x.scorch}t${x.beamCut || x.boltOn ? ` 照射中の OFF ${x.beamCut} 弾の途中の ON ${x.boltOn}` : ''}` : '');
  const cameraText = (x) => ` 揺れ ${x.shake}t ズーム ${x.zoom}t 寄り ${x.close}t 透かし ${x.sil}t${x.shakeCut || x.zoomCut ? ` 揺れ中の OFF ${x.shakeCut} ズーム中の OFF ${x.zoomCut}` : ''}`;
  const hitText = (x) => ` 止め ${x.stop}t 帯 ${x.trail}t 光り ${x.flash}t 傾き ${x.bent}t 音 ${x.sound} 数字 ${x.num}t コンボ ${x.combo}t 振動 ${x.rumble}${x.stopCut || x.trailCut || x.bentCut ? ` 止め中の OFF ${x.stopCut} 帯の途中 ${x.trailCut} 傾き中 ${x.bentCut} 数字の途中 ${x.numCut} コンボの途中 ${x.comboCut}` : ''}`;
  const defText = (g, x) => ` 回避 ${g.evades} ガード ${g.guards} ジャスト ${g.justEvades} のけぞり ${g.hurtCount} 無敵で回避 ${g.evadeDodged} 弾き ${g.bounces} パリィ ${g.parries} 反撃 ${x.paHits} 吸収 ${x.absorb} 返し技 ${x.ccHits} 受けの火花 ${x.fxSparks}${x.evadeCut || x.guardCut || x.stunCut || x.slowCut || x.invulnCut || x.guardStunCut || x.counterCut || x.fxCut ? ` 回避中の OFF ${x.evadeCut} ガード中 ${x.guardCut} のけぞり中 ${x.stunCut} スロー中 ${x.slowCut} 無敵中 ${x.invulnCut} 敵の硬直中 ${x.guardStunCut} 反撃の構え中 ${x.counterCut} 火花・閃光中 ${x.fxCut}` : ''}`;
  const jumpText = (x) => ` 跳んだ ${x.jumps} 着地 ${x.lands} 縁から落ちた ${x.falls} 急降下 ${x.slams}（敵に当たった着地 ${x.slamHit} 止めを足した ${x.slamStop} 沈み ${x.sink}t 輪 ${x.slamRing}t 予兆円 ${x.slamTele}t${x.sinkCut || x.slamRingCut || x.slamTeleCut ? ` 途中の OFF 沈み ${x.sinkCut} 輪 ${x.slamRingCut} 予兆円 ${x.slamTeleCut}` : ''}）上昇中に離した ${x.short} 先行入力 ${x.buffered} コヨーテ ${x.coyote} 段差に乗った ${x.stepOn} 段差の壁 ${x.stepWall}t 頂点の滞空 ${x.hang}t 速い落下 ${x.fast}t 角の補正 段差 ${x.corner} 崖 ${x.cliffCorner}${x.airCut ? ` 空中の OFF ${x.airCut} 急降下中 ${x.slamAirCut} 段差の上 ${x.stepCut} 覚えた押しあり ${x.bufCut}` : ''}`;
  const SWAP = 300; // 9 武器を一周以上（3600 / 300 = 12 回）
  for (const [name, q, base, swap, toggle, sw, viewport, jumpy] of [
    ...WEAPONS.map((w) => [`全部 ON ${w}`, `weapon=${w}`, '', 0]),
    ...(MODE === 'switch' ? [...WEAPONS.map((w) => [`swWeapon OFF ${w}`, `weapon=${w}&swWeapon=0`, '', 0]), ['swWeapon OFF 武器を切替', 'swWeapon=0', '', SWAP], ...['magic', 'bow', 'laser'].map((w) => [`swWeapon を途中で切替 ${w}`, `weapon=${w}`, '', 0, TOGGLE]),
      ...['sword', 'hammer', 'magic', 'bow'].map((w) => [`swCamera OFF ${w}`, `weapon=${w}&swCamera=0`, '', 0]), ['swCamera OFF 武器を切替', 'swCamera=0', '', SWAP],
      ...['sword', 'twin', 'bow'].map((w) => [`swCamera を途中で切替 ${w}`, `weapon=${w}`, '', 0, TOGGLE, 'swCamera']),
      ['寄りの視点', 'cameraView=close', '', SWAP], ['縦長・swCamera を途中で切替', 'weapon=sword', '', SWAP, TOGGLE, 'swCamera', { width: 390, height: 844 }],
      ...WEAPONS.map((w) => [`swHit OFF ${w}`, `weapon=${w}&swHit=0`, '', 0]), ['swHit OFF 武器を切替', 'swHit=0', '', SWAP],
      ...['sword', 'greatsword', 'twin', 'magic'].map((w) => [`swHit を途中で切替 ${w}`, `weapon=${w}`, '', 0, TOGGLE, 'swHit']),
      ...['sword', 'hammer', 'bow'].map((w) => [`swDefense OFF ${w}`, `weapon=${w}&swDefense=0`, '', 0]), ['swDefense OFF 武器を切替', 'swDefense=0', '', SWAP],
      ...['sword', 'hammer', 'spear', 'magic'].map((w) => [`swDefense を途中で切替 ${w}`, `weapon=${w}`, '', 0, TOGGLE, 'swDefense']),
      ...['sword', 'hammer', 'bow'].map((w) => [`swJump OFF ${w}`, `weapon=${w}&swJump=0`, '', 0]), ['swJump OFF 武器を切替', 'swJump=0', '', SWAP],
      ...['sword', 'hammer', 'spear', 'magic'].map((w) => [`swJump を途中で切替 ${w}`, `weapon=${w}`, '', 0, TOGGLE, 'swJump']),
      ['swJump ジャンプの台本 sword', 'weapon=sword', '', 0, 0, , , true], ['swJump ジャンプの台本 武器を切替', '', '', SWAP, 0, , , true], ['swJump ジャンプの台本 敵 AI OFF', 'weapon=sword&enemyAI=0', '', 0, 0, , , true],
      ['swJump ジャンプの台本 swJump=0', 'weapon=sword&swJump=0', '', 0, 0, , , true], ['swJump ジャンプの台本 途中で切替', 'weapon=sword&enemyAI=0', '', 0, TOGGLE, 'swJump', , true],
      ['swJump 段差の台本 sword', 'weapon=sword&enemyAI=0', '', 0, 0, , , 'step'], ['swJump 段差の台本 敵 AI ON・武器を切替', '', '', SWAP, 0, , , 'step'],
      ['swJump 段差の台本 swJump=0', 'weapon=sword&swJump=0', '', 0, 0, , , 'step'], ['swJump 段差の台本 途中で切替', 'weapon=sword&enemyAI=0', '', 0, TOGGLE, 'swJump', , 'step'],
      ['swJump 叩きつけの台本 sword', 'weapon=sword', '', 0, 0, , , 'slam'], ['swJump 叩きつけの台本 敵 AI OFF・武器を切替', 'enemyAI=0', '', 97, 0, , , 'slam'],
      ['swJump 叩きつけの台本 swHit=0', 'weapon=hammer&swHit=0', '', 0, 0, , , 'slam'], ['swJump 叩きつけの台本 swJump=0', 'weapon=sword&swJump=0', '', 0, 0, , , 'slam'],
      ['swJump 叩きつけの台本 途中で切替', 'weapon=sword&enemyAI=0', '', 0, TOGGLE, 'swJump', , 'slam'],
      ['swCamera OFF 叩きつけの台本', 'weapon=sword&swCamera=0', '', 0, 0, , , 'slam'], ['swCamera を途中で切替 叩きつけの台本', 'weapon=sword&enemyAI=0', '', 0, TOGGLE, 'swCamera', , 'slam'],
      ...(MODEL0 ? [] : [['swModel を途中で切替', 'weapon=sword', '', SWAP, TOGGLE, 'swModel']])]
      : [['base=off 武器を切替', 'enemyAI=1&swHit=1', 'base=off&', SWAP]]),
    ['全部 ON 武器を切替', '', '', SWAP],
  ].filter(([name]) => MODE !== 'battle' && name.includes(process.env.TC_ONLY ?? ''))) {
    const [a, b] = [await playTrace(builds[0], q, base, swap, toggle, sw, viewport, jumpy), await playTrace(builds[1], q, base, swap, toggle, sw, viewport, jumpy)];
    const { same, upTo } = compare(a, b);
    if (!same) errors.push(`操作 ${name}: 不一致`);
    console.log(`${same ? '一致' : '不一致'}${upTo}: 操作 ${name} ${a.g.tick} tick 振り ${a.g.swings} 当たり ${a.g.hits} 被弾 ${a.g.playerHits} 最後の武器 ${a.g.weapon}${blastText(a.blast)}${laserText(b.blast)}${cameraText(b.blast)}${hitText(b.blast)}${defText(b.g, b.blast)}${jumpText(b.blast)}${b.angle ? ` 敵の武器の角度 除外 縦振り ${b.angle.skip}t 二刀の予兆 ${b.angle.pull}t 比較 ${b.angle.seen}t` : ''}`);
  }
} finally {
  await browser.close();
}
if (errors.length) { console.error(`FAIL\n${errors.join('\n')}`); process.exit(1); }
console.log('OK: 毎 tick 一致');
