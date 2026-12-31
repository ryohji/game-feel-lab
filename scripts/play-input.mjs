// プレイヤー操作の台本（PBI-73a）。tick-compare（毎 tick の一致）と smoke（全部 ON の起動）が page.evaluate に渡して使う。
// 乱数の種から 連打・長押し・回避・ガード・ジャンプ・叩きつけ・突撃（K）・歩き を順に選び、近い敵へ寄りながら ticks だけ進める。同じ状態なら同じ入力になる。
// 毎 tick の値（位置・向き・__gfl の数・カメラ・HP）を 2 本の 32 bit ハッシュに畳む。swap = この tick ごとに Q で次の武器へ（PBI-73c1）、skip = 飛ばす武器の表示名（古い版にない武器。PBI-30a1）。
// jumpy = 移動とジャンプ・叩きつけだけの台本（PBI-73e1b1a）: 決めた向きへ歩き続け（崖のあるステージでは崖の上に置いて縁から出る）、ジャンプを短い間で押し直し（先行入力）、縁から落ち始めたら 0〜8 tick 後に押す（コヨーテ）。
// jumpy = 'step' は練習用の段差だけの台本（PBI-73e1b1b）: 段差の 4 面の手前に置き、押す長さを変えて跳んで登り（届かない・角の補正で乗る・余裕で乗る）、時々連打し、そのまま歩いて反対の縁から落ちる（崖のあるステージでは崖の面でも跳ぶ）。
// jumpy = 'slam' は叩きつけだけの台本（PBI-73e1b2a）: 敵の近く（0.5〜2.5m。4 回に 1 回は段差の上）に置き、跳んで 0〜30 tick 後に攻撃を押す（同時押し・猶予の内外・下降中・時々 2 回）。戻り値 marks = 600 tick ごとのハッシュ、g = 最後の __gfl
export const WEAPONS = ['sword', 'greatsword', 'hammer', 'spear', 'twin', 'whip', 'magic', 'bow', 'laser', 'lightning'];
// each = [] を渡すと、最初の敵が倒れる前の tick まで、毎 tick のハッシュを足して返す（PBI-82a）
export const play = async ({ seed, ticks, scene = 0, swap = 0, skip = '', jumpy = false, each = false }) => {
  let r = seed;
  const rnd = () => { r = (Math.imul(r, 1664525) + 1013904223) | 0; return (r >>> 0) / 4294967296; };
  const G = window.__gfl; const P = window.__player; const E = window.__enemies; const C = window.__camera;
  let h1 = 0; let h2 = 0; const marks = []; let left = ticks;
  const eat = (s) => { for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = (Math.imul(h1, 31) + c) | 0; h2 = Math.imul(h2 ^ c, 16777619); } };
  let root = P.root ?? E[0].root; while (root.parent) root = root.parent;
  const look = () => root.traverse((o) => { if (o.visible && !/^(splash|mudSplash)$/.test(o.name) && !/^(splash|mudSplash)$/.test(o.parent?.name) && !window.__lookSkip?.(o)) eat([...o.matrix.elements, o.material?.opacity, o.material?.color?.getHex?.()].join()); }); // 見た目も畳む（層を 1 つずつ外す比較用。window.__lookSkip(o) が true の物は除く。浅瀬のしぶき splash（PBI-75e1a2）と泥はね mudSplash（PBI-75e1b2）も除く）
  const held = new Set();
  const key = (code, on, shift = false) => {
    if (on === held.has(code)) return;
    if (on) held.add(code); else held.delete(code);
    window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, shiftKey: shift, bubbles: true }));
  };
  // 近い敵の方へ（away = 離れる方へ）WASD を合わせる。画面の奥 = -z
  const steer = (mode) => {
    const up = E.filter((o) => window.__life?.isAlive(o.id) ?? true); // PBI-82a: 倒れている敵へは寄らない
    const e = (up.length ? up : E).reduce((a, b) => (P.position.distanceTo(b.root.position) < P.position.distanceTo(a.root.position) ? b : a));
    if (typeof mode === 'number') { const x = Math.cos(mode); const z = Math.sin(mode); key('KeyD', x > 0.4); key('KeyA', x < -0.4); key('KeyS', z > 0.4); key('KeyW', z < -0.4); return; }
    const s = mode === 'away' ? -1 : 1;
    const x = (e.root.position.x - P.position.x) * s; const z = (e.root.position.z - P.position.z) * s;
    const go = mode === 'away' || (mode === 'to' && Math.hypot(x, z) > 1.8);
    key('KeyD', go && x > 0.4); key('KeyA', go && x < -0.4); key('KeyS', go && z > 0.4); key('KeyW', go && z < -0.4);
  };
  const run = (n, mode = 'to') => new Promise((res) => {
    const f = () => {
      if (n-- <= 0 || left <= 0) { res(); return; }
      left--; steer(mode);
      if (swap && left % swap === 0) {
        const keep = window.__rand?.(); // 飛ばす武器のメッシュを作る分の乱数を戻す（後の火花の並びを変えない）
        key('KeyQ', true); key('KeyQ', false);
        if (skip && document.body.innerText.includes(`武器: ${skip}`)) { window.__rand?.(keep); key('KeyQ', true); key('KeyQ', false); }
      }
      window.__smokeRaf(() => {
        eat(JSON.stringify(G)); eat([P.position.x, P.position.y, P.position.z, ...C.position.toArray(), ...C.quaternion.toArray(), C.fov, ...E.flatMap((e) => [e.root.position.x, e.root.position.y, e.root.position.z, e.root.rotation.y])].join());
        if (scene && left % scene === 0) look();
        if (left % 600 === 0) marks.push(`${h1} ${h2}`);
        if (each && !(window.__life?.defeats)) each.push(`${h1} ${h2} ${window.__blastSeen?.().mark}`);
        f();
      });
    };
    f();
  });
  const press = async (code, n, mode, shift) => { key(code, true, shift); await run(n, mode); key(code, false, shift); };
  const J = window.__jump; let falls = 0;
  for (let turn = 0; jumpy === 'step' && left > 0; turn++) {
    for (let g = 0; g < 120 && J.airborne; g++) await run(1, 'stay');
    const walls = window.__stage?.cliffs ?? [];
    if (walls.length && turn % 2) { // 崖のあるステージでは 1 回おきに、崖の面の下から面へ向かって跳ぶ
      const c = walls[Math.floor(rnd() * walls.length)]; const u = (rnd() * 2 - 1) * c.half * 0.8; const n = 0.4 + rnd() * 0.5; const at = P.position;
      at.x = c.x - u * c.nz + n * c.nx; at.z = c.z + u * c.nx + n * c.nz; at.y = window.__stage.height(at.x, at.z);
      J.lastX = at.x; J.lastY = at.y; J.lastZ = at.z;
      const dir = Math.atan2(-c.nz, -c.nx); await press('KeyF', 4 + Math.floor(rnd() * 14), dir); await run(45, dir);
      continue;
    }
    const side = Math.floor(rnd() * 4); const [nx, nz] = [[1, 0], [-1, 0], [0, 1], [0, -1]][side]; const at = P.position;
    const [out, u] = [(nx ? 1.6 : 1.4) + 0.4 + rnd() * 0.8, (rnd() * 2 - 1) * 1.5];
    at.x = nx ? nx * out : u; at.z = -6 + (nz ? nz * out : u); at.y = window.__stage?.height(at.x, at.z) ?? 0;
    J.lastX = at.x; J.lastY = at.y; J.lastZ = at.z;
    const dir = Math.atan2(-nz, -nx); const hold = 1 + Math.floor(rnd() * 12);
    await press('KeyF', hold, dir); await run(30, dir);
    if (rnd() < 0.3) { await press('KeyF', 1 + Math.floor(rnd() * 8), dir); await run(8, dir); if (rnd() < 0.5) await press('Space', 3, dir); }
    await run(40, dir);
  }
  for (let turn = 0; jumpy === 'slam' && left > 0; turn++) {
    for (let g = 0; g < 120 && J.airborne; g++) await run(1, 'stay');
    const e = window.__enemies[Math.floor(rnd() * window.__enemies.length)].root.position; const at = P.position; const dir = rnd() * Math.PI * 2; const d = 0.5 + rnd() * 2;
    if (turn % 4 === 3) { at.x = 0; at.z = -6; } else { at.x = e.x + Math.cos(dir) * d; at.z = e.z + Math.sin(dir) * d; }
    at.y = J.step.ground(at.x, at.z, turn % 4 === 3 ? 100 : 0);
    J.lastX = at.x; J.lastY = at.y; J.lastZ = at.z;
    const hold = 1 + Math.floor(rnd() * 14); const wait = Math.floor(rnd() * 31);
    key('KeyF', true);
    if (wait < hold) { await run(wait, dir); key('Space', true); await run(hold - wait, dir); key('KeyF', false); } else { await run(hold, dir); key('KeyF', false); await run(wait - hold, dir); key('Space', true); }
    await run(2, dir); key('Space', false);
    if (rnd() < 0.3) { await run(2, dir); await press('Space', 2, dir); }
    await run(25 + Math.floor(rnd() * 20), 'stay');
  }
  while (jumpy && left > 0) {
    let dir = rnd() * Math.PI * 2;
    const watch = async (n) => { for (let k = 0; k < n; k++) { await run(1, dir); if (J.falls > falls) { falls = J.falls; await run(Math.floor(rnd() * 9), dir); await press('KeyF', 1 + Math.floor(rnd() * 10), dir); } } };
    const cliffs = window.__stage?.cliffs ?? [];
    if (cliffs.length) for (let i = 0; i < 4 && left > 0; i++) { // 崖の上の縁の 0.8m 手前に置いて、縁から歩いて出る
      for (let g = 0; g < 120 && J.airborne; g++) await run(1, 'stay');
      const c = cliffs[Math.floor(rnd() * cliffs.length)]; const u = (rnd() * 2 - 1) * c.half * 0.8; const at = P.position;
      at.x = c.x - u * c.nz - 0.8 * c.nx; at.z = c.z + u * c.nx - 0.8 * c.nz; at.y = window.__stage.height(at.x, at.z);
      J.lastX = at.x; J.lastY = at.y; J.lastZ = at.z;
      dir = Math.atan2(c.nz, c.nx);
      await watch(50);
    }
    for (let i = 0; i < 6 && left > 0; i++) {
      if (rnd() < 0.5) for (let k = 0, n = 2 + Math.floor(rnd() * 5); k < n; k++) { await press('KeyF', 1 + Math.floor(rnd() * 14), dir); await run(1 + Math.floor(rnd() * 12), dir); }
      if (rnd() < 0.2) { await press('KeyF', 6, dir); await press('Space', 3, dir); }
      await watch(40);
    }
  }
  while (left > 0) {
    const a = rnd();
    if (a < 0.35) for (let i = 0, n = 1 + Math.floor(rnd() * 5); i < n; i++) { await press('Space', 3); await run(8 + Math.floor(rnd() * 16)); }
    else if (a < 0.55) await press('Space', 20 + Math.floor(rnd() * 80), rnd() < 0.5 ? 'stay' : 'to');
    else if (a < 0.65) { await press('Space', 3, 'away', true); await run(10); }
    else if (a < 0.75) await press('Space', 20 + Math.floor(rnd() * 40), 'stay', true);
    else if (a < 0.82) await press('KeyF', 2 + Math.floor(rnd() * 20));
    else if (a < 0.9) { await press('KeyF', 8 + Math.floor(rnd() * 12)); await press('Space', 3); await run(30); }
    else if (a < 0.96) { await press('KeyK', 30 + Math.floor(rnd() * 40), 'stay'); await run(40); }
    else await run(30, rnd() < 0.5 ? 'to' : 'away');
    await run(4 + Math.floor(rnd() * 20));
  }
  for (const c of [...held]) key(c, false);
  marks.push(`${h1} ${h2}`);
  return { marks, each, g: JSON.parse(JSON.stringify(G)) };
};
