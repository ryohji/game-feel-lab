// 崖の縁の近くへの着地を網羅する（PBI-75c1f）。stage-cliff.mjs（全部）と smoke.mjs（軽い版）がブラウザの中で動かす。
// 跳んだ体を頂点で「縁から測って n」の所へ横に置き直し、後は本物の入力・本物の tick で降ろす（頂点は縁より十分高く、置き直しは崖の判定に関わらない）。
// 正しいかどうかは tick の終わりの位置だけから、ゲームの当たりの式を使わずに決める:
//   dropped = 足元が縁より高いまま（tick の始め）、その tick の横の移動で縁の内側へ入ったのに、低い側へ出された
//   short   = 縁の少し手前（縁から corner m 下がった所で体が面に触れる幅）で縁の高さを通り、内へ進んでいる（または真下へ降りている）のに乗れなかった（層 jumpCorner の補正）
//   inside  = tick の終わりに足元が面の中・地面の下（m）。体の球と面の重なりは wall（m）
export const landings = ({ holds, slams, starts, us, dirs, corner, r }) => {
  const P = window.__player; const E = window.__enemies; const S = window.__stage; const J = window.__jump; const A = window.__ai; const H = S.height; const step = window.__battle.deps.step;
  const home = [P.position.clone(), P.facing, E.map((e) => e.root.position.clone()), A.enabled]; if (A.enabled) A.toggle();
  const key = (code, on) => window.dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, key: code, bubbles: true }));
  const at = (c, u, n) => [c.x - u * c.nz + n * c.nx, c.z + u * c.nx + n * c.nz];
  const un = (c, p) => { const x = p.x - c.x; const z = p.z - c.z; return [z * c.nx - x * c.nz, x * c.nx + z * c.nz]; };
  const rise = (c, u) => c.height * Math.min(1, Math.max(0, (c.half + c.taper - Math.abs(u)) / c.taper));
  const top = (c, u) => H(...at(c, u, 0));
  const walk = (x, z) => { key('KeyD', x > 0.38); key('KeyA', x < -0.38); key('KeyS', z > 0.38); key('KeyW', z < -0.38); };
  const halt = () => { walk(0, 0); key('KeyF', false); key('Space', false); };
  const out = { trials: 0, slams: 0, edge: 0, dropped: 0, short: 0, inside: 0, wall: 0, worst: null, bad: [] };
  E.forEach((e, i) => { const p = e.root.position; p.x = -14 + i; p.z = -13; }); S.settleEnemies();
  S.cliffs.forEach((c, ci) => {
    for (const side of ['下', '上']) for (const u of us) for (const [du, dn] of dirs) for (const hold of holds) for (const slam of slams) for (const n0 of starts) {
      // 踏み切り: 下からは面から離れた所、上からは縁の奥。頂点で横だけ u, n0 へ
      halt(); for (let i = 0; i < 40 && (J.airborne || i < 2); i++) step();
      const p = P.position; const [sx, sz] = at(c, u, side === '下' ? 2.5 : -1.2); p.x = sx; p.z = sz; step(); step(); p.x = sx; p.z = sz; p.y = H(sx, sz); step();
      const [dx, dz] = [-du * c.nz + dn * c.nx, du * c.nx + dn * c.nz];
      const jumps = J.jumps; key('KeyF', true); let i = 0; for (; i < hold && (i < 2 || J.rising); i++) step(); key('KeyF', false);
      for (let g = 40; g-- && J.rising;) step();
      if (J.jumps === jumps || p.y <= top(c, u) + 0.05) continue; // 縁より上がれない短押し
      [p.x, p.z] = at(c, u, n0); J.lastX = p.x; J.lastZ = p.z; /* 置き直した所から見る（PBI-75d1a: 縁の奥にいたままだと、最初の 1 tick が「縁の外へ離れる」に見える） */ walk(dx, dz); out.trials++; let edge = false; let miss = false; let close = false; const lands = J.lands; const slammed = J.slams;
      for (let t = 0; t < 40 && J.lands === lands; t++) {
        if (t === slam) key('Space', true); if (t === slam + 2) key('Space', false);
        const [bu, bn] = un(c, p); const by = p.y; step();
        const [au, an] = un(c, p); const wn = bn + (P.vx * c.nx + P.vz * c.nz) / 60; const wu = bu + (P.vz * c.nx - P.vx * c.nz) / 60; // この tick に行くはずの所
        if (rise(c, wu) <= 0.12 || Math.abs(wu - au) > 0.6) continue; // 歩いて越えられる端は見ない
        const high = by >= Math.max(top(c, bu), top(c, wu)); const passes = high && p.y < top(c, wu);
        const low = Math.max(0, Math.min(corner, Math.min(rise(c, wu), rise(c, 2 * wu - bu)) - 0.12)); const reach = Math.sqrt(low * (2 * r - low)); // 端の低い段では触れる幅も狭い（corner m 下がるのは次の tick になることがある）
        if (passes && wn > 0 && wn < reach && wn <= bn + 1e-9) close = true;
        const why = high && wn <= 0 && an > 0 ? 'dropped' : close && J.lands > lands && an > 0 ? 'short' : null;
        if (passes || (high && J.lands > lands)) edge = true;
        const rim = at(c, au, 0); const deep = an > 0 && an < r ? Math.min(top(c, au) - p.y, rise(c, au) - 0.12, r) : 0;
        const wall = deep > 0 ? Math.sqrt(deep * (2 * r - deep)) - an : 0; const inside = Math.max(0, H(p.x, p.z) - p.y);
        out.wall = Math.max(out.wall, wall); if (inside > 1e-6 || wall > 1e-3) out.inside++;
        if (inside > (out.worst ?? 0)) out.worst = inside;
        if (why && !miss) { miss = true; out[why]++; if (out.bad.length < 6) out.bad.push(`${why} 崖${ci} ${side}から u${u} n${n0} 向き${du},${dn} ${hold}t 急降下${slam} : n ${bn.toFixed(3)}→${an.toFixed(3)}（行くはず ${wn.toFixed(3)}） 縁から ${(by - H(...rim)).toFixed(3)}→${(p.y - H(...rim)).toFixed(3)}`); }
      }
      if (edge) out.edge++; if (J.slams > slammed) out.slams++;
    }
  });
  halt(); for (let i = 0; i < 60; i++) step();
  P.position.copy(home[0]); P.facing = home[1]; E.forEach((e, i) => e.root.position.copy(home[2][i])); S.settleEnemies(); if (A.enabled !== home[3]) A.toggle(); for (let i = 0; i < 5; i++) step();
  return out;
};
