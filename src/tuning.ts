// すべての調整値をここに集約する（マジックナンバー禁止）。

/** 層の既定を以前のものに戻す URL のキー（PBI-73a。LAYER_DEFAULT） */
const BASE_URL_KEY = 'base';

export const LOOP = {
  /** 固定タイムステップ（秒） */
  fixedDt: 1 / 60,
  /** 1 フレームで処理する最大ステップ数（スパイラル・オブ・デス防止） */
  maxStepsPerFrame: 5,
  /**
   * 固定クロック（PBI-52。smoke の計測用）: URL に `fixedClock=1` があると、1 描画フレーム = fixedDt 秒として進める
   * （壁時計を読まない。描画側の演出 realDt も fixedDt）。負荷でフレームが落ちてもゲーム時間が遅れるだけで tick ごとの値は同じになる。
   * 既定（キーなし）は従来どおり壁時計
   */
  fixedClockUrlKey: 'fixedClock',
  /**
   * PBI-55c: fixedClock と一緒に `smokeHold=1` があると、通常の描画フレームでは時間を進めず描画だけする（smoke の tick 送り専用）。
   * 時間は window.__smokeRaf の同期フレームでだけ進むので、待ちの tick 数が壁時計や並列の負荷に左右されない
   */
  smokeHoldUrlKey: 'smokeHold',
};

/**
 * smoke の tick 送り（PBI-55a）: ?fixedClock=1 のとき、壁時計の待ち（waitForTimeout）の代わりに __gfl.tick で数える待ち。
 * window.__smokeTicks で smoke から読む。ゲームの挙動には使わない
 */
export const SMOKE_TICKS = {
  /** 36b 向き: ページを開いてから最初の振りまでの待ち（旧 300ms） */
  turnSettle: 18,
  /** 36b 向き: 上移動を押してから 2 段目を押すまで（旧 60ms） */
  turnMoveLead: 4,
  /** 36b 向き: 層 OFF で 2 段目を押してから読むまで（旧 100ms） */
  turnOffRead: 6,
  /** 36b 向き: 連携（attackStep=1）・向き直り（turnTicks≥0）を待つ上限 */
  turnWaitMax: 90,
  /** 49 満ち表示: enemyAI ON で最初の被弾を待つ上限（旧 8s） */
  hurtWaitMax: 480,
  /** 49 満ち表示: 押してから満ち表示を待つ上限（旧 2s） */
  holdFillWaitMax: 120,
  /** PBI-55b: window.__smokeRaf が 1 回の呼び出しで同期で進めるフレーム数の上限（超えたら通常の rAF に戻す） */
  syncFrameMax: 20000,
  /** PBI-55c: tick 送りにした節の壁時計の待ち（ms）を tick 数へ換算する係数（1 tick = LOOP.fixedDt 秒） */
  ticksPerMs: 1 / (1000 * LOOP.fixedDt),
  /** PBI-55c: waitForFunction に timeout が無いときの tick 上限（Playwright 既定 30s 相当） */
  untilDefaultTicks: 1800,
  /** PBI-55c: tick 送りで続けて押す 2 つの入力を同じ tick に入れないための間（先の入力を 1 step 進めてから次を押す。旧: 呼び出しの間に流れた数フレーム） */
  inputLead: 1,
  /** PBI-55d: 層4 ズーム節で OFF のヒット後にズームを採る tick 数（旧 壁時計 900ms 分の rAF） */
  zoomOffSample: 54,
  /** PBI-55d: 層4 ズーム節で ON のヒット後にズームを採る tick 数（旧 壁時計 1000ms 分の rAF）。寄り→保持→戻りが収まる長さ */
  zoomOnSample: 60,
  /** PBI-55d: 層を OFF にしてから __gfl を読むまでの tick 数（tick 送りでは __gfl の写しが step でだけ更新される。旧: 呼び出しの間に流れた数フレーム） */
  offRead: 1,
};

/** smoke の流し方（PBI-55b）。window.__smokeRun で smoke から読む。ゲームの挙動には使わない */
export const SMOKE_RUN = {
  /**
   * 独立した節を同時に流す本数。PBI-55c で壁時計の節（槍の連携・Q 切替・3b 数字・39b 目印・PBI-53 位置・48/49 撮影・防御・36b surge・ハンマー）を
   * ?fixedClock=1&smokeHold=1 の tick 送りにしたので 2。旧: 壁時計で測る節が
   * 描画の取り合い（2 コア）でフレームが半分になり落ちる（PBI-55b 計測）。環境変数 SMOKE_LANES で上書き可
   */
  lanes: 2,
  /** 所要時間の目安（秒）。超えたら末尾の elapsed 行に「超過」と出す */
  budgetSec: 180,
};

export const CAMERA = {
  fov: 50,
  near: 0.1,
  far: 200,
  /** 斜め上からの位置 */
  position: { x: 0, y: 10, z: 10 },
  lookAt: { x: 0, y: 0, z: 0 },
};

export const RENDER = {
  clearColor: 0x1b1d23,
  maxPixelRatio: 2,
};

export const FLOOR = {
  size: 30,
  color: 0x3a3f4b,
  gridDivisions: 30,
  gridColor: 0x555b6a,
  gridCenterColor: 0x6c7385,
  /** z-fighting を避けるためのグリッドの持ち上げ量 */
  gridOffsetY: 0.01,
};

/** 地形（PBI-75a1。層 swStage。game/stage.ts）。種類ごとの値は STAGE_KINDS */
export const STAGE = {
  /** 既定の種類と、種類を指定する URL のキー（値は STAGE_KINDS のキー。例 ?stage=desert。PBI-75d1a） */
  kind: 'grass' as keyof typeof STAGE_KINDS,
  urlKey: 'stage',
  /** 地形のメッシュ: 一辺 (m)・分割数（1 マス 0.5m。粗いと面と高さの式がずれて足が沈む・浮く）・色のむらの三角形ごとの進み (rad) */
  mesh: { size: 48, divisions: 96, patchStep: 2.4, roughness: 1 },
  /** 起伏と移動の速さが読めるように地面に沿わせる線: 何マスごとか（2 = 1m。平らな床の格子と同じ間隔）・持ち上げ (m)・濃さ */
  lines: { every: 2, lift: 0.015, opacity: 0.3 },
  /** 画面の点が指す地面（PBI-75a2）: 視線をたどる刻み (m)・たどる長さの上限 (m)・面を越えた後に二分する回数 */
  ray: { step: 0.1, reach: 48, refine: 16 },
  /** 影の円を斜面に寝かせる: 傾きを測る幅 (m。左右・前後にこの距離ずつ)・丸い地面に縁が埋まらないための持ち上げ (m) */
  shadow: { probe: 0.4, lift: 0.035 },
  /** 地面に貼る輪・予兆円・印・軌跡・焦げ跡を面に沿わせる（PBI-75b1a。game/stageDrape.ts）: 三角形の辺の上限 (m)・1 辺を分ける数の上限・面に埋まらないための持ち上げ (m) */
  drape: { cell: 0.5, maxSplit: 16, lift: 0.03 },
  /** 樽・木箱を斜面に寝かせる時に傾きを測る幅 (m。左右・前後にこの距離ずつ。底の半分くらい。PBI-75b1b) */
  prop: { probe: 0.25 },
  /** 武器が埋まる分だけ先を持ち上げる（PBI-75b3。game/weaponLift.ts）: 面から空ける高さ (m。描いた面と式の差の分)・箱の長さを分けて見る数・角度を決め直す回数の上限・前の回との差がこれより小さければ終わる (rad)・深さの傾きを見る角度の幅 (rad)・1 回に変える角度の上限 (rad)。
   *  run* = 突撃の構えが前後の場所も見る間隔 (m)・見る距離 (m)・離れた分だけ引く傾き (rad/m。大きいほど丘の手前まで上げないが、先が速く動く。PBI-75b4)
   *  tipSpare = 二刀の両端が 1 tick に、持ち上げない時より余分に動いてよい量 (m)・halvings = それに収まる傾きを探す回数 */
  weapon: { clear: 0.03, along: 4, passes: 12, settled: 1e-4, probe: 1e-3, maxStep: 0.5, runStep: 0.25, runReach: 5, runSlope: 0.08, tipSpare: 0.08, halvings: 12 },
  /** 弾・矢・レーザーの弾道（PBI-75b2a。game/shotPath.ts）: 線が地面に当たる所を探す刻み (m)・越えた後に二分する回数・地面に触れたとみなす太さの倍率（横向きの斜面に角が埋まらない分。1 + tan 25°）・
   *  レーザーが薙ぐ先の敵へ先に上下の向きを合わせ始める角度 (度)・上下の向きを変える速さ (度/秒)・
   *  敵が岩の陰か見る時に岩の半径を小さく見る量 (m。岩の面にちょうどある点を陰とみなさない。PBI-75c2b) */
  shot: { step: 0.1, refine: 12, girth: 1.5, leadDeg: 20, pitchSpeedDeg: 120, rockSlack: 1e-6 },
  /** 近接が届く、足元の地面の高低差の上限 (m。ちょうどは届く。PBI-75b2b。プレイヤー・敵の全部の近接）。崖の高さ 0.9m より低く: 崖を挟むと外れる。PBI-75c1f */
  melee: { maxRise: 0.8 },
  /** 崖（PBI-75c1。形は STAGE_KINDS の cliffs。game/cliff.ts・cliffWalk.ts・cliffMesh.ts）: 歩いて越えられる段の上限 (m)・1 tick にこれより動いたら位置の置き直しとみなす (m)・敵が落ちる重力 (m/s²。プレイヤーの落下 8 × JUMP.height / airTime² と同じくらい)・
   *  敵が端を回る時に体の外へ空ける幅 (m)・突撃が面に当たって止まる、進めなかった分の割合 */
  cliff: { climb: 0.12, maxMove: 1, gravity: 26.7, aroundGap: 0.15, haltRatio: 0.5,
    /** 見た目: 縁の帯の幅・足元の帯の幅・面からの持ち上げ (m)・面の明るさのむら（割合） */
    look: { rim: 0.16, foot: 0.3, lift: 0.02, patch: 0.08 } },
  /** 岩（PBI-75c2a。形は STAGE_KINDS の rocks。game/rock.ts・rockWalk.ts・rockMesh.ts）: 1 tick の移動を分けて当てる刻み (m。突撃がすり抜けない・岩に沿って滑る)・敵が回る時に体の外へ空ける幅 (m)・
   *  敵が 1 回に狙う回り込みの角度の下限 (rad)・岩に触れて立つ的をさえぎりとみなさない余り (m)・1 tick に回り込む時、前後の位置を結ぶ線が岩に入ってよい深さ (m) */
  rock: { step: 0.05, aroundGap: 0.15, minTurn: 0.3, touch: 0.02, chord: 0.05,
    /** 見た目: 面の数・下から上への輪 [高さの割合, 半径の割合]・頂点ごとの半径と高さのむら（割合）・面ごとの明るさのむら（割合）・地面に埋める深さ (m) */
    look: { sides: 9, rings: [[0, 1.02], [0.35, 1], [0.78, 0.82], [1, 0.45]], jitter: 0.07, patch: 0.1, sink: 0.15 } },
  /** 木の見た目（PBI-75e2a1。位置・太さ・色は STAGE_KINDS の woods。当たりは岩と同じ口で、値も rock。game/treeMesh.ts・treeFade.ts）: 幹の面の数・上端と根元の太さの倍率・地面に埋める深さ (m)・面ごとの明るさのむら（割合） */
  tree: { sides: 7, top: 0.7, root: 1.25, sink: 0.15, patch: 0.1,
    /** 葉のかたまり: [中心の横のずれ x・z、幹の上端からの高さ、半径]（すべて葉の半径に対する割合）・縦のつぶれ・頂点のむら（割合） */
    blobs: [[0, 0, 0.45, 1], [0.42, 0.3, 0.95, 0.62], [-0.4, -0.2, 0.9, 0.66]] as readonly (readonly [number, number, number, number])[], flat: 0.75, jitter: 0.08,
    /** 葉の透かし: カメラから体（足元〜頭）への線がこの余裕 (m) まで葉に近づいたら薄くする。その濃さ・変わる速さ (1/s) */
    fade: { margin: 0.6, opacity: 0.18, rate: 24 } },
  /** 足を取られる場所の見た目（PBI-75d1b。範囲と色は STAGE_KINDS の slow。game/paceMesh.ts）: 風紋の 1 本の幅・横に区切る長さ・縁の帯の幅・地面からの持ち上げ (m。格子の線より上、影と貼る輪より下)・風紋のうねりの高さ (m) と波数 (rad/m) */
  slow: { stripe: 0.28, cell: 0.25, rim: 0.09, lift: 0.022, wave: 0.12, waveK: 1.7 },
  /** 川（PBI-75e1a1。範囲と色は STAGE_KINDS の slow.river。game/river.ts・riverMesh.ts）: 岸の平らな砂利の幅 (m)。以下は見た目だけ: 流れの方向に区切る長さ (m)・幅を分ける数・濡れた土の帯の幅・泡の帯の幅と揺れの割合と波数 (rad/m)・明るさのむら（割合）・水のつや・
   *  流れの筋（列の数・列の中の間隔・長さの半分の最小と最大・太さの半分・水からの持ち上げ。m） */
  river: { shore: 0.55, cell: 0.25, rows: 10, wet: 0.14, foam: 0.1, foamWave: 0.45, foamK: 5.3, patch: 0.05, roughness: 0.35,
    streak: { lanes: 7, gap: 1.7, min: 0.2, max: 0.55, half: 0.028, lift: 0.003 } },
  /** 浅瀬の水しぶき（PBI-75e1a2。game/splash.ts。見た目だけ）: 足がこの高さ (m) より上なら水に触れていない・この速さ (m/s) 以上は突撃（回避・踏み込みも。歩きは PLAYER.speed × 0.7）・敵の粒の数の倍率・
   *  踏み切りと着地の速さがこの値 (m/s) の時に粒の数が 1 倍・その倍率の上限（急降下） */
  splash: { touch: 0.05, rushSpeed: 7, enemyScale: 0.4, powerSpeed: 9, maxPower: 2,
    /** 出す所の足元からの半径 (m)・粒の太さの最小と最大 (m)・速さ 1m/s あたり伸びる割合・寿命 (s)・重力 (m/s²)・色・濃さ・同時に出せる粒と輪の数 */
    radius: 0.38, size: [0.09, 0.18] as readonly [number, number], stretch: 0.16, life: 0.6, gravity: 14, color: 0xeafaff, alpha: 0.9, maxDrops: 320, maxRings: 24,
    /** 種類ごと: 進む間隔 (m。踏み切りと着地は 0 = 1 回だけ)・粒の数・横と上の初速の最小と最大 (m/s)・進む向きへ足す初速 (m/s)・左右の真横からの散らばり (度。90 = 全方向)・輪の終わりの半径 (m)・何回に 1 回輪を出すか（突撃は重なってばねに見えるので減らす） */
    kinds: {
      walk: { spacing: 0.55, drops: 9, out: [0.8, 1.9], up: [1.4, 2.8], along: 0.5, spreadDeg: 60, ring: 0.7, ringEvery: 1 },
      jump: { spacing: 0, drops: 18, out: [0.8, 2], up: [2, 4], along: 0, spreadDeg: 90, ring: 1, ringEvery: 1 },
      land: { spacing: 0, drops: 28, out: [1.4, 3], up: [2, 4.2], along: 0, spreadDeg: 90, ring: 1.35, ringEvery: 1 },
      rush: { spacing: 0.25, drops: 12, out: [1.6, 3.4], up: [1.8, 4], along: 2.5, spreadDeg: 30, ring: 0.8, ringEvery: 5 },
    } satisfies Record<string, { spacing: number; drops: number; out: readonly [number, number]; up: readonly [number, number]; along: number; spreadDeg: number; ring: number; ringEvery: number }>,
    /** 輪: 寿命 (s)・太さの半分 (m)・出た時の濃さ・途切れ（濃さの揺れの割合）と、いびつさ（半径の揺れの割合）と、1 周の波の数（予兆円・着弾の輪と見分ける）・地面からの高さ (m。水面と流れの筋より上)・分割数 */
    ring: { life: 0.55, half: 0.09, alpha: 0.6, gaps: 0.75, wobble: 0.07, lobes: 5, lift: 0.04, segments: 28 } },
  /** ぬかるみの見た目（PBI-75e1b2。範囲と色は STAGE_KINDS の slow と slow.mud。game/mudMesh.ts）: 区切る長さ (m)・ふちのいびつさ（半径の割合）と 1 周の波の数・ふちの濡れた土の帯の幅 (m)・
   *  色のむらの細かさ (1/m)・水たまりの細かさ (1/m) と、むら（0〜1）がこの範囲を越えると泥 → 水たまり・表面のうねりの見かけの傾き（形は平らなまま、照りだけ）と細かさ (1/m)・つや */
  mud: { cell: 0.15, wobble: 0.025, lobes: 3, rim: 0.2, patchK: 1.5, poolK: 1.5, pool: [0.58, 0.95] as readonly [number, number], bump: 0.55, bumpK: 3.4, roughness: 0.42 },
  /** 泥はね（PBI-75e1b2。game/mudSplash.ts。見た目だけ）: touch〜maxPower は水しぶき splash と同じ意味 */
  mudSplash: { touch: 0.05, rushSpeed: 7, enemyScale: 0.4, powerSpeed: 9, maxPower: 2,
    /** 出す所の足元からの半径 (m)・かたまりの太さの最小と最大 (m)・重力 (m/s²。水より重い)・落ちずに消えるまで (s)・同時に出せるかたまりと跡の数 */
    radius: 0.34, size: [0.15, 0.3] as readonly [number, number], gravity: 21, life: 1.2, maxDrops: 200, maxMarks: 220,
    /** 落ちた跡・足跡: 残る時間 (s)・縮んで沈み始める割合・かたまりの太さに対する跡の半径・足跡の半径 (m)・足跡の縦横比・左右の足の開き (m)・地面からの高さ (m。泥の面より上、影と予兆の輪より下)・形の角の数・傾きを測る幅 (m) */
    mark: { life: 2.6, sink: 0.55, splat: 0.58, print: 0.24, long: 1.5, side: 0.14, lift: 0.027, sides: 7, probe: 0.1 },
    /** 種類ごと: 水しぶき splash の kinds と同じ意味。mark = 足元に残す跡の大きさの倍率 */
    kinds: {
      walk: { spacing: 0.5, drops: 8, out: [0.8, 1.9], up: [1.5, 2.6], along: 0.3, spreadDeg: 60, mark: 1 },
      jump: { spacing: 0, drops: 11, out: [0.8, 2], up: [1.8, 3.2], along: 0, spreadDeg: 90, mark: 1.7 },
      land: { spacing: 0, drops: 18, out: [1.6, 3.4], up: [1.6, 3], along: 0, spreadDeg: 90, mark: 2.4 },
      rush: { spacing: 0.3, drops: 7, out: [1.4, 3], up: [1.6, 3.2], along: 2, spreadDeg: 30, mark: 1.2 },
    } satisfies Record<string, { spacing: number; drops: number; out: readonly [number, number]; up: readonly [number, number]; along: number; spreadDeg: number; mark: number }> },
};

/** 岩 1 つ（PBI-75c2a）。当たりは縦の円柱。体は高さを見ない（跳んでも越えられず、上に乗れない）が、弾・矢・レーザーは上を越える（PBI-75c2b） */
export interface Rock {
  x: number;
  z: number;
  radius: number;
  /** 高さ (m。見た目と、弾が越える高さ)。上に乗れないので、跳んだ足（JUMP.height + 坂や段の分）が届かない高さにする */
  height: number;
}

/** 木 1 本（PBI-75e2a1）。幹は細い岩として当たる（radius = 幹の半径、height = 幹の高さ。葉はその上で、何にも当たらない） */
export interface Tree extends Rock {
  /** 葉の半径 (m) */
  leaves: number;
}

/** 崖 1 枚（PBI-75c1）。メッシュのマスに合わせるため、位置・長さは 0.5m 刻み、向きは x か z に平行 */
export interface Cliff {
  /** 面の中央 */
  x: number;
  z: number;
  /** 面が向く方（低い側。長さ 1） */
  nx: number;
  nz: number;
  /** 面の高さ (m)。JUMP.height より低く: 登りの踏み切りは面から体の半径だけ離れた低い所なので、坂の分の余裕も要る */
  height: number;
  /** 高さが一定の所の長さの半分・両端で 0 へ下がる長さ・高い側の奥で元の起伏へ戻る長さ (m) */
  half: number;
  taper: number;
  depth: number;
}

/** 足を取られる場所（PBI-75d1b。砂漠の深い砂・雪原の深い雪・湿地のぬかるみ）。体の中心が円の中にある間、地面での歩きがプレイヤーも敵も scale 倍になる。
 *  回避・突撃・踏み込み・ノックバックには掛けず、ジャンプは踏み切った所の倍率を着地まで保つ（game/pace.ts。理由と実測は team/decisions.md） */
export interface SlowGround {
  scale: number;
  spots: readonly { x: number; z: number; radius: number }[];
  /** 風紋の 2 色と、縁の帯の色 */
  color: number;
  stripeColor: number;
  rimColor: number;
  /** 浅瀬（PBI-75e1a1。川べり）。あれば、円に加えてこの帯の中でも足を取られる。色は color = 深い側の水、stripeColor = 流れの筋、rimColor = 岸の濡れた土 */
  river?: River;
  /** 泥（PBI-75e1b2。湿地）。あれば円を風紋ではなくぬかるみで描き、踏むと泥が散る。色は color と stripeColor = 泥の 2 色のむら、rimColor = ふちの濡れた土 */
  mud?: Mud;
}

/** ぬかるみの色（PBI-75e1b2）: 水たまり・飛ぶかたまりの暗い方と明るい方・足跡と落ちた跡・突撃の土煙 */
export interface Mud { poolColor: number; clodColors: readonly [number, number]; markColor: number; dustColor: number }

/** 川 1 本（PBI-75e1a1。game/river.ts）。x 方向に地形の端から端まで流れる。水の中と岸は高さ 0 で、岸の外から fade かけて元の起伏へ上がる */
export interface River {
  /** 真ん中の z = z + bend × sin(x × bendK + phase)（m・rad/m・rad） */
  z: number;
  bend: number;
  bendK: number;
  phase: number;
  /** 水の幅の半分 (m) と、その増減 (m・rad/m) */
  half: number;
  swell: number;
  swellK: number;
  /** 起伏が元に戻る幅 (m。岸 STAGE.river.shore の外から) */
  fade: number;
  /** 岸に近い側の水・水際の泡・岸の砂利の色 */
  edgeColor: number;
  foamColor: number;
  shoreColor: number;
}

/** ステージの種類 1 つ分のデータ（PBI-75d1a）。STAGE_KINDS に足せば、ボタンと URL に出る */
export interface StageKind {
  /** 切替ボタンの表示 */
  label: string;
  /** 波 (高さ m・x と z の波数 rad/m・位相 rad)。高さの和が一番高い丘。傾きの最大 ≈ Σ 高さ × 波数 / 2 */
  waves: readonly { height: number; kx: number; kz: number; phase: number }[];
  /** 高さ 0 の平らな場所（中心・半径・丘へつながる幅 m。全部の割合を掛ける）。広場 = プレイヤーの初期位置、奥 = 練習用の段差 JUMP_STEP（角の地面は 0.05m 以下） */
  flats: readonly { x: number; z: number; radius: number; fade: number }[];
  lowColor: number;
  highColor: number;
  /** 三角形ごとの明るさのむら（割合） */
  patch: number;
  /** 地面に沿わせる線の色 */
  lineColor: number;
  /** 崖と、面・縁の帯・足元の帯の色（PBI-75c1） */
  cliffs: Cliff[];
  cliffColor: number;
  cliffRimColor: number;
  cliffFootColor: number;
  /** 岩と、その色（PBI-75c2a） */
  rocks: Rock[];
  rockColor: number;
  /** 木と、幹・葉の色（PBI-75e2a1）。葉は木の並び順に leafColors を繰り返す。なければ木はない */
  woods?: { trees: Tree[]; trunkColor: number; leafColors: readonly number[] };
  /** 草むら（PROP_SWAY）の色 */
  tuftColor: number;
  /** 足を取られる場所（PBI-75d1b）。null = ない（どこも倍率 1） */
  slow: SlowGround | null;
}
export const STAGE_KINDS = {
  /** 草原: ゆるい丘（傾きは 25° 以下）。俯瞰の固定カメラの縦画面でも手前と左右に丘が見えるように波の位相を選んだ */
  grass: {
    label: '草原',
    waves: [
      { height: 1.5, kx: 0.25, kz: 0.15, phase: 1.28 },
      { height: 0.8, kx: -0.12, kz: 0.3, phase: 1.61 },
      { height: 0.2, kx: 0.5, kz: -0.42, phase: 6.14 },
    ],
    flats: [{ x: 0, z: 0, radius: 0.5, fade: 7.3 }, { x: 0, z: -6, radius: 1.5, fade: 5.6 }],
    lowColor: 0x35633a, highColor: 0xc3cf6a, patch: 0.09, lineColor: 0x1f3d26,
    // 東の尾根の上り斜面（近接が高低差で外れる所ができる）と、西の丘の奥（俯瞰のカメラに面が向く）。広場・練習用の段差・敵の初期位置・物から 1m 以上離し、崖を足しても傾きは 25° 以下
    cliffs: [
      { x: 5, z: 1, nx: -1, nz: 0, height: 0.9, half: 1, taper: 3, depth: 5 },
      { x: -9, z: -1, nx: 0, nz: 1, height: 0.9, half: 1, taper: 2.5, depth: 5 },
    ],
    cliffColor: 0x7a5c3e, cliffRimColor: 0xf0e2a8, cliffFootColor: 0x1c2f1f,
    // 戦う広場（敵の初期位置は中心から 3.8m まで）の外に置く。岩どうし・崖・段差との間は 1.5m（大の敵の体 + aroundGap の両側）以上
    rocks: [
      { x: 1.4, z: 6, radius: 0.7, height: 1.9 },
      { x: -3.8, z: 6.2, radius: 1, height: 2.2 },
      { x: -7, z: 7.7, radius: 0.8, height: 2 },
      { x: -4, z: -5.5, radius: 0.9, height: 2.1 },
      { x: 4.5, z: -7.5, radius: 1.1, height: 2.4 },
    ],
    rockColor: 0x8d9199,
    tuftColor: 0x4ade80,
    slow: null,
  },
  /** 砂漠: 東西に長い砂丘の尾根がうねって並ぶ（傾きは 25° 以下）。平らな場所は草原と同じ（初期位置と練習用の段差） */
  desert: {
    label: '砂漠',
    waves: [
      { height: 1.86, kx: 0.1, kz: 0.3, phase: 0.42 },
      { height: 0.44, kx: -0.25, kz: 0.07, phase: 4.82 },
    ],
    flats: [{ x: 0, z: 0, radius: 0.5, fade: 7.3 }, { x: 0, z: -6, radius: 1.5, fade: 5.6 }],
    lowColor: 0x6b4a3a, highColor: 0xfbe6c6, patch: 0.05, lineColor: 0x4f3a2e,
    // 広場の西の岩棚（面が東を向く）と、北東の砂丘の奥（俯瞰のカメラに面が向く）。置き方の決まりは草原と同じ
    cliffs: [
      { x: -5.5, z: 0, nx: 1, nz: 0, height: 0.9, half: 1, taper: 3.5, depth: 5 },
      { x: 8, z: -7, nx: 0, nz: 1, height: 0.9, half: 1, taper: 3.5, depth: 5 },
    ],
    cliffColor: 0x8a4f33, cliffRimColor: 0xffedc2, cliffFootColor: 0x4a2f1c,
    rocks: [
      { x: 3.4, z: 6, radius: 1, height: 2.3 },
      { x: -1.6, z: 6.6, radius: 0.7, height: 2 },
      { x: 8.4, z: 3.2, radius: 1.2, height: 2.5 },
      { x: -4.4, z: -7.6, radius: 0.9, height: 2.2 },
      { x: -8.2, z: 7.6, radius: 0.8, height: 2 },
    ],
    rockColor: 0x9a6248,
    tuftColor: 0xb5a642,
    // 広場の東と南西（始めの画面に見え、敵が中を通ってくる）と、外側に 2 つ。初期位置・練習用の段差・岩・崖の面には重ねない
    slow: {
      scale: 0.6,
      spots: [
        { x: 4.4, z: -1.2, radius: 2.2 },
        { x: -2.4, z: 3.7, radius: 1.8 },
        { x: 9.5, z: 8.5, radius: 2.8 },
        { x: -10.5, z: -9, radius: 2.8 },
      ],
      color: 0xe2bd86, stripeColor: 0xbf955f, rimColor: 0x3f2b20,
    },
  },
  /** 雪原: 風で寄せられた短い雪だまりのこぶが斜めに並ぶ。突撃の俯瞰のカメラが端で切れやすい長い上り坂を作らないため、波は草原・砂漠より低く短い（傾きは 25° 以下）。平らな場所は草原と同じ */
  snow: {
    label: '雪原',
    waves: [
      { height: 0.5, kx: 0.5, kz: 0.33, phase: 2.97 },
      { height: 0.36, kx: -0.28, kz: 0.48, phase: 6.27 },
      { height: 0.12, kx: 0.85, kz: -0.3, phase: 6.03 },
    ],
    flats: [{ x: 0, z: 0, radius: 0.5, fade: 7.3 }, { x: 0, z: -6, radius: 1.5, fade: 5.6 }],
    lowColor: 0x8eabcf, highColor: 0xffffff, patch: 0.035, lineColor: 0x4a6688,
    // 北東の氷の棚（俯瞰のカメラに面が向く）と、南西の棚（面が東を向く）。置き方の決まりは草原と同じ
    cliffs: [
      { x: 7, z: -3, nx: 0, nz: 1, height: 0.9, half: 1, taper: 4, depth: 5 },
      { x: -6, z: 5.5, nx: 1, nz: 0, height: 0.9, half: 1, taper: 4, depth: 5 },
    ],
    cliffColor: 0x4f7ea8, cliffRimColor: 0xffffff, cliffFootColor: 0x2b4460,
    rocks: [
      { x: -5.6, z: -4, radius: 0.9, height: 2.1 },
      { x: 6.4, z: 3.2, radius: 1.1, height: 2.4 },
      { x: 3.6, z: 8.8, radius: 0.8, height: 2 },
      { x: -1, z: 9, radius: 0.7, height: 1.9 },
      { x: 11.8, z: 2, radius: 1.2, height: 2.5 },
      { x: -8.5, z: -7.5, radius: 1, height: 2.2 },
    ],
    rockColor: 0x59626e,
    tuftColor: 0x5f8f86,
    // 深い雪。砂より重い。広場の西と南東（始めの画面に見える）と、外側に 3 つ。重ねない物は砂漠と同じで、岩から 1m 以上離す（岩から離れる歩きまで遅くしない）
    slow: {
      scale: 0.45,
      spots: [
        { x: -4.6, z: -0.3, radius: 1.8 },
        { x: 2.4, z: 4.7, radius: 1.9 },
        { x: 9, z: 8, radius: 2.8 },
        { x: -11, z: -2, radius: 2.6 },
        { x: 9, z: -11, radius: 2.4 },
      ],
      color: 0xffffff, stripeColor: 0xa9c4e4, rimColor: 0x3f6291,
    },
  },
  /** 岩山: 高い丘と、段になって重なる崖（傾きは 25° 以下）。平らな場所は草原と同じ。足を取られる場所はない */
  rocky: {
    label: '岩山',
    waves: [
      { height: 2.11, kx: -0.02, kz: 0.21, phase: 5.55 },
      { height: 0.62, kx: -0.03, kz: -0.35, phase: 0.29 },
      { height: 0.09, kx: -0.53, kz: -0.59, phase: 0.79 },
    ],
    flats: [{ x: 0, z: 0, radius: 0.5, fade: 7.3 }, { x: 0, z: -6, radius: 1.5, fade: 5.6 }],
    lowColor: 0x554a42, highColor: 0xf4e2bc, patch: 0.07, lineColor: 0x2e2925,
    // 奥の左右に 2 段ずつ（俯瞰のカメラに面が向く）、手前の左右に広場を向く 1 枚ずつ、手前の端に 1 枚。崖の数が多いので奥行きを 6m にして傾きを抑える。置き方の決まりは草原と同じ
    cliffs: [
      { x: 8, z: -4, nx: 0, nz: 1, height: 0.9, half: 1, taper: 3.5, depth: 6 },
      { x: 8.5, z: -10, nx: 0, nz: 1, height: 0.9, half: 1, taper: 4, depth: 6 },
      { x: -8, z: -4.5, nx: 0, nz: 1, height: 0.9, half: 1, taper: 3.5, depth: 6 },
      { x: -8.5, z: -10.5, nx: 0, nz: 1, height: 0.9, half: 1, taper: 4, depth: 6 },
      { x: -6.5, z: 5, nx: 1, nz: 0, height: 0.9, half: 1, taper: 3.5, depth: 6 },
      { x: 6.5, z: 5, nx: -1, nz: 0, height: 0.9, half: 1, taper: 3.5, depth: 6 },
      { x: 0, z: 11, nx: 0, nz: -1, height: 0.9, half: 1, taper: 3.5, depth: 6 },
    ],
    cliffColor: 0x6b4a38, cliffRimColor: 0xf3dfb4, cliffFootColor: 0x241c18,
    // 岩で通り道を作る（PBI-75d2b2）。2 つで 1 組の門と、崖の段の間・奥の道を左右に分ける岩。通り道の幅は、岩どうし・岩と崖の面のどちらも 1.9m 以上（一番太い大の敵は 1.2m）
    rocks: [
      // 手前の門（広場から手前の崖へ）
      { x: -1.6, z: 6.4, radius: 0.9, height: 2.2 },
      { x: 2.4, z: 6.8, radius: 0.8, height: 2 },
      // 奥の道を分ける岩
      { x: 0, z: -11.5, radius: 1.1, height: 2.4 },
      // 東の門（崖の上）
      { x: 11.5, z: 0.5, radius: 1.2, height: 2.5 },
      { x: 9.8, z: 4.6, radius: 0.9, height: 2.1 },
      // 西の門（崖の上）
      { x: -10.5, z: -0.5, radius: 1.1, height: 2.4 },
      { x: -10.2, z: 4, radius: 0.9, height: 2.1 },
      // 奥の崖の段の間（左右）
      { x: 8.6, z: -7, radius: 1, height: 2.2 },
      { x: -7.5, z: -7.5, radius: 1, height: 2.2 },
    ],
    rockColor: 0x7f7b78,
    tuftColor: 0x8a9a4e,
    slow: null,
  },
  /** 川べり: 広場の手前を浅い川が左右に横切り、両岸から低い丘へ上がる（傾きは 25° 以下）。平らな場所は草原と同じ */
  river: {
    label: '川べり',
    waves: [
      { height: 0.9, kx: 0.14, kz: 0.34, phase: 4.4 },
      { height: 0.5, kx: -0.3, kz: 0.2, phase: 2.44 },
      { height: 0.12, kx: 0.6, kz: -0.5, phase: 3.85 },
    ],
    flats: [{ x: 0, z: 0, radius: 0.5, fade: 7.3 }, { x: 0, z: -6, radius: 1.5, fade: 5.6 }],
    lowColor: 0x4d7a45, highColor: 0xd2dc8c, patch: 0.08, lineColor: 0x27452c,
    // 北東の丘の奥と、北西の川を見下ろす岸（どちらも俯瞰のカメラに面が向く）。川には重ねない。ほかの置き方の決まりは草原と同じ
    cliffs: [
      { x: 7.5, z: -4, nx: 0, nz: 1, height: 0.9, half: 1, taper: 3.5, depth: 5 },
      { x: -8, z: -1, nx: 0, nz: 1, height: 0.9, half: 1, taper: 3.5, depth: 5 },
    ],
    cliffColor: 0x6f5b45, cliffRimColor: 0xe9e6a6, cliffFootColor: 0x24361f,
    // 川の両岸（水から 1m 以上離す）と奥
    rocks: [
      { x: 3, z: 8.6, radius: 0.9, height: 2.1 },
      { x: -3.4, z: 9.2, radius: 0.8, height: 2 },
      { x: -4, z: -5.5, radius: 0.9, height: 2.1 },
      { x: 4.5, z: -8.5, radius: 1, height: 2.3 },
      { x: 10.5, z: 0.5, radius: 1.1, height: 2.4 },
    ],
    rockColor: 0x7d8a92,
    tuftColor: 0x6fbf6a,
    // 浅瀬。砂より軽い
    slow: {
      scale: 0.7,
      spots: [],
      color: 0x3a9cc4, stripeColor: 0xe6f9ff, rimColor: 0x5a4a34,
      river: { z: 4.4, bend: 0.8, bendK: 0.36, phase: 0.6, half: 1.5, swell: 0.2, swellK: 0.55, fade: 5, edgeColor: 0x86d6d2, foamColor: 0xf4fdff, shoreColor: 0xc4b48c },
    },
  },
  /** 湿地（PBI-75e1b1）: 低い島のような丘の間に、ぬかるみが点々とある。外側のぬかるみは低い平らな所にたまる（flats の 3 つ目から）。泥の見た目と泥はねは slow.mud（PBI-75e1b2） */
  marsh: {
    label: '湿地',
    waves: [
      { height: 0.75, kx: 0.34, kz: 0.22, phase: 2.2 },
      { height: 0.5, kx: -0.26, kz: 0.36, phase: 0.9 },
      { height: 0.12, kx: 0.7, kz: -0.45, phase: 4.6 },
    ],
    flats: [
      { x: 0, z: 0, radius: 0.5, fade: 7.3 }, { x: 0, z: -6, radius: 1.5, fade: 5.6 },
      { x: 6.5, z: 6, radius: 2.3, fade: 5.5 }, { x: -9.5, z: 9, radius: 2.7, fade: 4.5 }, { x: 9.5, z: -12.5, radius: 2.5, fade: 4.5 }, { x: -9.5, z: -11, radius: 2.6, fade: 4.5 },
    ],
    lowColor: 0x4c5a35, highColor: 0xa9ad68, patch: 0.1, lineColor: 0x252d1a,
    // 北東と西の土手（どちらも俯瞰のカメラに面が向く）。ぬかるみには重ねない。ほかの置き方の決まりは草原と同じ
    cliffs: [
      { x: 8, z: -3.5, nx: 0, nz: 1, height: 0.9, half: 1, taper: 4, depth: 5 },
      { x: -9, z: -1, nx: 0, nz: 1, height: 0.9, half: 1, taper: 4, depth: 5 },
    ],
    cliffColor: 0x54452f, cliffRimColor: 0xc9cb8a, cliffFootColor: 0x1b2113,
    rocks: [
      { x: 10.4, z: 1.8, radius: 1.1, height: 2.4 },
      { x: 3, z: 9.6, radius: 0.9, height: 2.1 },
      { x: -4.6, z: 7.4, radius: 0.8, height: 2 },
      { x: -3.6, z: -9.2, radius: 0.9, height: 2.1 },
      { x: 4.6, z: -9.5, radius: 1, height: 2.2 },
    ],
    rockColor: 0x757c6c,
    tuftColor: 0x9fb54e,
    // ぬかるみ。砂より重く、深い雪より軽い。数は一番多い（広場のまわりに 3 つと、外側に 5 つ）。重ねない物は雪原と同じ
    slow: {
      scale: 0.52,
      spots: [
        { x: 5.4, z: 1.2, radius: 2 },
        { x: -1.2, z: 5, radius: 1.9 },
        { x: -5.8, z: 2.4, radius: 1.9 },
        { x: 6.5, z: 6, radius: 2.3 },
        { x: -9.5, z: 9, radius: 2.7 },
        { x: -1, z: 12.6, radius: 2.2 },
        { x: 9.5, z: -12.5, radius: 2.5 },
        { x: -9.5, z: -11, radius: 2.6 },
      ],
      color: 0x493322, stripeColor: 0x73563a, rimColor: 0x251a10,
      mud: { poolColor: 0x8b8873, clodColors: [0x38261a, 0x8f6b48], markColor: 0x2a1c11, dustColor: 0x73563a },
    },
  },
  /** 森林（木の当たりは PBI-75e2a1、配置と色は PBI-75e2b1）: 戦う広場を 5 つの木立ちが囲み、木立ちの間が通り道になる。俯瞰で体を隠しやすい手前は小さい木を左右に分け、奥は大きい木にする */
  forest: {
    label: '森林',
    waves: [
      { height: 0.9, kx: 0.2, kz: 0.26, phase: 5.5 },
      { height: 0.5, kx: -0.3, kz: 0.18, phase: 1 },
      { height: 0.12, kx: 0.6, kz: -0.5, phase: 5.2 },
    ],
    flats: [{ x: 0, z: 0, radius: 0.5, fade: 7.3 }, { x: 0, z: -6, radius: 1.5, fade: 5.6 }],
    // 草原・湿地と見分ける: 青みの深い苔の緑から、落ち葉の混じる枯れ草色へ
    lowColor: 0x2a6048, highColor: 0xa39a5c, patch: 0.11, lineColor: 0x12291f,
    cliffs: [
      { x: 8, z: -3.5, nx: 0, nz: 1, height: 0.9, half: 1, taper: 3.5, depth: 5 },
      { x: -9, z: -1, nx: 0, nz: 1, height: 0.9, half: 1, taper: 3.5, depth: 5 },
    ],
    cliffColor: 0x5f4a35, cliffRimColor: 0xd9e09a, cliffFootColor: 0x10201a,
    rocks: [
      { x: 1.6, z: 8.6, radius: 0.9, height: 2.1 },
      { x: -3.4, z: -11.2, radius: 0.9, height: 2.1 },
    ],
    rockColor: 0x7c8a80,
    // 幹の面どうし・岩・崖・段差との間は 1.5m 以上（置き方の決まりは草原の岩と同じ）
    woods: {
      trees: [
        // 手前の左右
        { x: 4.6, z: 6.2, radius: 0.24, height: 2.3, leaves: 1.1 },
        { x: 7.4, z: 7.6, radius: 0.28, height: 2.6, leaves: 1.3 },
        { x: -4.4, z: 6.6, radius: 0.24, height: 2.4, leaves: 1.15 },
        { x: -7.2, z: 7.8, radius: 0.28, height: 2.6, leaves: 1.3 },
        { x: -1.6, z: 11, radius: 0.28, height: 2.6, leaves: 1.3 },
        // 西と東
        { x: -6.8, z: 2.6, radius: 0.26, height: 2.6, leaves: 1.25 },
        { x: -10.2, z: 3.8, radius: 0.32, height: 3, leaves: 1.5 },
        { x: 6.6, z: 2.2, radius: 0.26, height: 2.6, leaves: 1.25 },
        { x: 10.6, z: 2.8, radius: 0.32, height: 3, leaves: 1.5 },
        // 奥の左右（大きい木）
        { x: -4, z: -5.6, radius: 0.3, height: 2.9, leaves: 1.45 },
        { x: -6.6, z: -8.4, radius: 0.34, height: 3.2, leaves: 1.65 },
        { x: -10.4, z: -9.6, radius: 0.3, height: 2.9, leaves: 1.45 },
        { x: 3.8, z: -7.4, radius: 0.3, height: 2.8, leaves: 1.4 },
        { x: 6.6, z: -10, radius: 0.34, height: 3.2, leaves: 1.65 },
        { x: 10.6, z: -10.8, radius: 0.3, height: 2.9, leaves: 1.45 },
        { x: 0.6, z: -10.6, radius: 0.32, height: 3, leaves: 1.5 },
      ],
      trunkColor: 0x7a5638, leafColors: [0x4f9a4a, 0x7fb04a, 0x3c8560, 0xcf9a3c],
    },
    tuftColor: 0x6cc774,
    slow: null,
  },
} satisfies Record<string, StageKind>;

export const LIGHT = {
  ambientColor: 0xffffff,
  ambientIntensity: 0.5,
  sunColor: 0xffffff,
  sunIntensity: 1.2,
  sunPosition: { x: 5, y: 10, z: 7 },
};

export const INPUT = {
  /** 仮想スティックの最大半径（px） */
  stickRadius: 60,
  /** スティックの不感帯（0..1） */
  stickDeadZone: 0.15,
  /** 攻撃キー */
  attackKeys: ['Space', 'KeyJ'],
  /** ジャンプキー（PBI-10a1。仮。層 swJump ON の時だけ効く） */
  jumpKeys: ['KeyF'],
};

/**
 * PBI-68a ゲームパッド（Gamepad API の standard 配置の番号）。ボタンはキーボードの同じキーを押したことにする（操作の中身はキーボードと共通）。
 * 割当は「ボタンの刻印」で揃える: Xbox の A = Switch の A（位置は Xbox が下、Switch が右）。X/Y は刻印が入れ替わるので位置で揃える（左 = 攻撃）。
 * 未接続なら何もしない（キーボード・タッチの挙動は不変）。
 */
export const GAMEPAD = {
  /** 左スティックの不感帯（0..1、半径）。これ未満は 0、外側は 0..1 に引き伸ばす */
  deadZone: 0.15,
  /** 感度（不感帯の外の傾きに掛ける倍率。長さは 1 で頭打ち） */
  sensitivity: 1,
  /** 左スティックの軸番号（x, y。y は下が +） */
  stickAxes: [0, 1] as [number, number],
  /** アナログのボタン（LT/RT など）を押したとみなす値 */
  pressThreshold: 0.5,
  /** 十字キー（standard 配置 12..15）も移動に使う */
  dpad: { up: 12, down: 13, left: 14, right: 15 },
  /** 操作ごとのボタン番号。standard = Xbox / DualSense（0 下 A×, 1 右 B○, 2 左 X□, 3 上 Y△, 4 LB, 5 RB, 6 LT, 7 RT, 8 Back） */
  layouts: {
    standard: { attack: [2, 7], defense: [1, 6], jump: [0], charge: [3], weapon: [5], view: [4] },
    /** Switch Pro（0 下 B, 1 右 A, 2 左 Y, 3 上 X）: 刻印 A = ジャンプ、B = 防御 */
    switchPro: { attack: [2, 7], defense: [0, 6], jump: [1], charge: [3], weapon: [5], view: [4] },
  } as Record<'standard' | 'switchPro', Record<'attack' | 'defense' | 'jump' | 'charge' | 'weapon' | 'view', number[]>>,
  /** Gamepad.id にこれが含まれれば Switch Pro の割当（小文字で比較。057e = 任天堂のベンダー ID） */
  switchProIds: ['057e', 'pro controller', 'nintendo'],
  /**
   * PBI-68b2 十字キーで層パネルを操作: toggleButtons（standard 8 = Back / Switch の −）で開閉。開いている間はゲームに移動・ボタンを渡さない。
   * 十字キー上下で選択、confirm（刻印 A）で押す、左右は隣の列へ、cancel（刻印 B）でも閉じる
   */
  panelNav: {
    toggleButtons: [8] as readonly number[],
    confirm: { standard: [0], switchPro: [1] } as Record<'standard' | 'switchPro', readonly number[]>,
    cancel: { standard: [1], switchPro: [0] } as Record<'standard' | 'switchPro', readonly number[]>,
    /** 押し続けの繰り返し: 押してからこの step 数で始め、以後この間隔（60 step = 1 秒） */
    repeatDelaySteps: 20,
    repeatIntervalSteps: 5,
    /** 左右で隣の列を探す: 横に重なってよい px と、縦のずれの重み（横の距離 1 に対して） */
    columnSlackPx: 2,
    columnYWeight: 3,
    /** 選択中の枠（内側に描く: 列のスクロール枠で切れないように） */
    ring: { outline: '3px solid #38bdf8', outlineOffset: '-3px' },
    /**
     * PBI-68b3 グループ（ページ）送り: 開いている間だけ LB（4）で前、RB（5）で次のページの先頭へ（端で反対側へ回る。閉じている間は従来どおり視点・武器切替）。
     * ページの先頭 = 見えている最初の要素・開閉ボタン（aria-expanded を持つ）・種類（大スイッチ / その他のボタン）が変わる所。
     * LB はページの途中ならそのページの先頭へ、先頭なら前のページへ
     */
    pagePrev: [4] as readonly number[],
    pageNext: [5] as readonly number[],
  },
  /** PBI-68b3 パッド接続中だけ出す案内（閉じている時 = 開き方、開いている時 = ページ送りと閉じ方）。未接続・切断後は出さない */
  hint: {
    closed: { standard: '🎮 Back でパネル', switchPro: '🎮 − でパネル' } as Record<'standard' | 'switchPro', string>,
    open: { standard: '🎮 LB/RB ページ・B 閉じる', switchPro: '🎮 L/R ページ・B 閉じる' } as Record<'standard' | 'switchPro', string>,
    /** 位置: 接続の表示（toast top 180px、1 行 約 26px）の下。左上の武器ボタン・右の層の列に掛からない */
    left: '8px', top: '212px', font: '12px sans-serif', color: '#e0f2fe', background: 'rgba(0,0,0,0.5)', padding: '3px 8px', radius: '6px',
  },
  /** 接続/切断の表示 */
  toast: {
    connected: '🎮 接続: ', disconnected: '🎮 切断: ', layoutLabels: { standard: '', switchPro: '（Switch 配置）' },
    showMs: 2500, nameMax: 28,
    /** 位置: 武器ボタン（WEAPON_UI 左上 132px）の下。上端の層の列・右の層ボタン・右下のジャンプ/防御に掛からない */
    left: '8px', top: '180px', maxWidth: 'min(360px, calc(100vw - 96px))', font: '13px sans-serif', color: '#fff', background: 'rgba(0,0,0,0.65)', padding: '4px 10px', radius: '6px',
  },
};

export const CAPSULE = {
  capSegments: 6,
  radialSegments: 16,
};

export const PLAYER = {
  color: 0x3b82f6,
  /** カプセルの半径と円柱部の長さ */
  radius: 0.4,
  length: 0.8,
  /** 移動速度（単位/秒） */
  speed: 5,
  /** 初期の向き（ラジアン、0 = +X 方向、反時計回り） */
  initialFacing: 0,
  /** 移動入力がこの長さ未満なら向きを変えない */
  facingThreshold: 0.1,
};

export const SWORD = {
  color: 0xd9dde6,
  /** 剣（細長い箱）の寸法 */
  length: 1.8,
  width: 0.12,
  thickness: 0.06,
  /** 体の中心から柄までの距離 */
  handleOffset: 0.3,
  /** 剣の高さ（床から） */
  height: 0.8,
};

export const SWING = {
  /** 斬撃の所要時間（秒） */
  duration: 0.35,
  /** 回転角（ラジアン）。2π で一回転 */
  arc: Math.PI * 2,
  /** 当たり判定の半径（プレイヤー中心から） */
  radius: 2.4,
  /** ヒット 1 回あたりのダメージ（現状は表示しない） */
  damage: 1,
};

/** 武器（定義は src/weapons/。剣の数値は上の SWORD / SWING） */
export const WEAPON = {
  /** 起動時の武器 id */
  defaultId: 'sword',
  /** 武器切替キー（PC）。押すたびに登録順で次の武器へ */
  switchKeys: ['KeyQ'],
  /** URL 共有のキー（?weapon=greatsword） */
  urlKey: 'weapon',
};

/** 大剣: 剣より長く重い（遅い・広い・強い） */
export const GREATSWORD = {
  color: 0x8f6a3a,
  length: 2.4,
  width: 0.22,
  thickness: 0.1,
  handleOffset: 0.3,
  height: 0.8,
};

/** 武器が切替時に替える手応えの値（PBI-73c3d1）。書かない値は全体の既定（HIT_STOP / CAMERA_SHAKE / KNOCKBACK）。書き込み先は src/weapons/index.ts */
export interface WeaponFeel {
  /** HIT_STOP.firstHitSteps */
  hitStopFirst?: number;
  /** HIT_STOP.maxStepsPerSwing */
  hitStopMax?: number;
  /** CAMERA_SHAKE.traumaPerHit */
  shakeTrauma?: number;
  /** KNOCKBACK.speed */
  knockbackSpeed?: number;
  /** KNOCKBACK.forwardBias */
  knockbackForward?: number;
}

export const GREATSWING = {
  duration: 0.6,
  arc: Math.PI * 2,
  radius: 3.0,
  damage: 2,
  /**
   * 振り始めの重さ（PBI-38a。層 swWeapon が ON の時だけ）。
   * windup = 入力から振り始めまでの予備動作（秒。判定なし。ハンマーの windup と同じ仕組み）
   * windupBackDeg = 予備動作の間に後ろへ引く角度（度。見た目だけ）
   * easeIn = 振りの加速カーブの指数（掃いた割合 = 経過割合^easeIn。1 = 等速、大きいほど前半遅く後半速い）
   * windup 0・easeIn 1 で S013 と同じ（層 OFF と同じ）
   */
  windup: 0.22,
  windupBackDeg: 30,
  easeIn: 2,
  /** 大剣を持っている時の層の既定（PBI-16c と同じ仕組み）。振り始めの重さと連続コンボ（PBI-54）は大剣では既定 ON（剣は comboChain OFF のまま） */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
  /** 切替時に適用する手応えの値（WeaponFeel）。重い手応え寄り */
  layerDefaults: { hitStopFirst: 6, knockbackSpeed: 10, shakeTrauma: 0.55 } satisfies WeaponFeel,
};

/** ハンマー（PBI-15a / 15c）: 細い柄（color/width/thickness）の先に重い頭（head）。真上から T 字に見える */
export const HAMMER = {
  /** 柄（木） */
  color: 0x7a5534,
  length: 1.9,
  width: 0.14,
  thickness: 0.14,
  handleOffset: 0.25,
  height: 0.8,
  /** 頭: 柄の先端に付く箱。length = 柄に沿った長さ、width = 柄と直交する長さ（T の横棒） */
  head: { color: 0x6d6f78, length: 0.55, width: 1.0, thickness: 0.5 },
  /** 溜めの見た目: 溜めの割合に応じて頭の色が color → chargeColor、溜め切りで fullColor。発光と大きさも増す */
  charge: { chargeColor: 0xff8a2a, fullColor: 0xfff2a0, emissiveMax: 0.9, grow: 0.3 },
};

export const HAMMER_SWING = {
  /** 溜め上限（秒）。押し続けてこの秒数で溜め切り（最大の強さ）。離すと振る。この間は判定なし */
  windup: 0.45,
  /** 最小溜め（秒）。これより早く離しても、ここまで溜めてから振る（PBI-15c） */
  chargeMin: 0.12,
  /** 最小溜めで振った時の強さ（0..1。ダメージに掛ける。溜め切りで 1） */
  minPower: 0.34,
  /** 溜めの間に武器を振り始めの向きから後ろへ引く角度（度。見た目だけ） */
  windupBackDeg: 35,
  /** 振りの所要時間（秒）。剣 0.35・大剣 0.6 より遅い */
  duration: 0.8,
  /** 掃く角度（度。hammer.ts でラジアンにする）。向きを中心に左右へ半分ずつ */
  arcDeg: 150,
  radius: 2.6,
  damage: 3,
  /** 振り終わり後の硬直（秒） */
  recovery: 0.25,
  /** 短押し技（層 swWeapon。PBI-37）: 溜めなしの速い一撃の振りの時間（秒）。強さは minPower */
  tapDuration: 0.5,
  /** 切替時に適用する調整値（仮値）。大剣（hitStopFirst 6）より重い手応え */
  layerDefaults: { hitStopFirst: 10, hitStopMax: 12, knockbackSpeed: 14, shakeTrauma: 0.8 } satisfies WeaponFeel,
  /** ハンマーを持っている時の層の既定（PBI-16c と同じ仕組み）。縦の叩きつけはハンマーでは既定 ON（PBI-38b） */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
};

/**
 * ハンマーの縦の叩きつけ（PBI-38b。層 swWeapon が ON の時だけ。motion 種別 slam）。
 * 頭上（raiseDeg）から前方の地面（landDeg）へ柄が縦に回って振り下ろす。溜め/予備動作の間は raiseDeg からさらに windupBackDeg だけ後ろへ引く。
 * 判定は着弾の瞬間だけ: 攻撃の向きに forward m 先の着弾点を中心にした半径 radius の円。衝撃波（PBI-15b）もこの着弾点から広がる。
 * 時間・溜め・強さは HAMMER_SWING と共用。OFF = S013 の横扇（arcDeg）
 */
export const HAMMER_SLAM = {
  /** 振り上げの角度（度。水平前方 0 → 真上 90 → それ以上で頭の後ろ） */
  raiseDeg: 110,
  /** 着弾の角度（度。負 = 水平より下。柄の高さ HAMMER.height から頭が床に届く角度） */
  landDeg: -20,
  /** 振り下ろしの加速カーブの指数（振り下ろした割合 = 経過割合^easeIn。1 = 等速） */
  easeIn: 2,
  /** 着弾点までの前方距離（m。プレイヤー中心から） */
  forward: 2.3,
  /** 着弾点を中心にした判定の円の半径（m） */
  radius: 1.4,
};

/**
 * ハンマー縦叩きつけの見せ方（PBI-53。層 swWeapon の部品。実効 ON = 層 swWeapon ON かつ部品 ON かつ今の段が slam）。
 * 部品 slamTrail: 振り下ろしの間、頭の通り道（柄先の内端〜外端）を縦の弧のリボンで残す（実時間で消える）。
 * 部品 slamShadow: 溜め〜振り下ろしの間、頭の真下の地面に影（頭が高いほど大きく薄い）と、着弾点に判定の円の予兆円（振り下ろしに合わせて中が満ちる）。
 * strength は両部品の不透明度の倍率（0 = 見えない）
 */
export const HAMMER_SLAM_FX = {
  /** 見た目の強さ（不透明度の倍率） */
  strength: 1,
  /** 軌跡の寿命（秒） */
  trailLife: 0.5,
  /** 軌跡の幅（m。柄先から柄の根元側へ） */
  trailWidth: 0.7,
  /** 軌跡の色・先頭の不透明度・フェードの指数・最大サンプル数 */
  trailColor: 0xffe2b0,
  trailAlpha: 0.9,
  trailFadePower: 1.5,
  /** 内端（柄の根元側）の不透明度の倍率（外端 = 1） */
  trailInnerAlphaScale: 0.35,
  /** 横の帯（頭の幅方向。俯瞰で通り道が帯に見える）の幅 (m) と不透明度の倍率 */
  trailSideWidth: 0.6,
  trailSideAlphaScale: 0.8,
  /** PBI-53b 俯瞰で頭に隠れない工夫: 軌跡の外端を柄先よりさらに外へ伸ばす (m)・横の帯を頭の幅方向へずらす (m。負 = 俯瞰で画面の奥側、体と重ならない)・軌跡全体を上（俯瞰のカメラ側）へ持ち上げる (m)。
   * 0/0/0 で S021 の位置 */
  trailOuterExtend: 0.5,
  trailSideShift: -0.7,
  trailLift: 0.35,
  trailMaxSamples: 64,
  /** 影: 色・頭が床にある時の半径 (m)・高さ 1m あたりの半径の伸び・床にある時の不透明度・この高さ (m) で不透明度が minAlphaRatio まで落ちる */
  shadowColor: 0x000000,
  shadowRadius: 0.35,
  shadowGrowPerMeter: 0.25,
  /** PBI-53b: 俯瞰で見分けやすいよう濃く（S021: 0.55 / 0.25） */
  shadowAlpha: 0.75,
  shadowFadeHeight: 3,
  shadowMinAlphaRatio: 0.5,
  /** 予兆円: 色・縁の太さ (m)・縁の不透明度（溜め中 → 着弾直前）・中の円の不透明度（振り下ろした割合で半径が満ちる） */
  ringColor: 0xff8a50,
  /** PBI-53b: 俯瞰で見分けやすいよう縁を太く・溜め中から濃く（S021: 0.08 / 0.35 / 0.9 / 0.3） */
  ringWidth: 0.12,
  ringAlphaStart: 0.55,
  ringAlphaEnd: 0.95,
  fillAlpha: 0.3,
  /** PBI-53b 部品 slamSideCam: 振り下ろし中だけカメラを画面の横（カメラの右方向、負で左）へ寄せる量 (m)・寄る時間 (s)・戻る時間 (s)。
   * 寄せてもプレイヤーが画面の同じ位置に残るよう向きを足元へ向け直す */
  sideCamOffset: 1.6,
  sideCamInTime: 0.12,
  sideCamOutTime: 0.3,
  /** 床からの高さ (m。影 < 予兆円の順に重ねる)・円の分割数 */
  shadowHeight: 0.012,
  ringHeight: 0.018,
  segments: 40,
};

/**
 * 大剣の縦斬りの見せ方（PBI-53c）。層 swWeapon の大剣 短押し=縦斬り（slam）に HAMMER_SLAM_FX の軌跡・影・予兆円を付ける。
 * 部品の切替（slamTrail / slamShadow）・強さ・寿命・色・不透明度はハンマーと共用。
 * ここは大剣の寸法だけ（意味は HAMMER_SLAM_FX の同名の値）。刀身が長く細いので、縦の帯は長く・横の帯は細く・影は小さく。横寄りカメラはハンマーだけ
 */
export const GREATSWORD_SLAM_FX: { weaponId: string; trailWidth: number; trailSideWidth: number; trailOuterExtend: number; trailSideShift: number; trailLift: number; shadowRadius: number; ringWidth: number } = {
  weaponId: 'greatsword',
  trailWidth: 1.2,
  trailSideWidth: 0.3,
  trailOuterExtend: 0.3,
  trailSideShift: -0.45,
  trailLift: 0.35,
  shadowRadius: 0.25,
  /** 予兆円の縁の太さ (m。PBI-57 で大剣用に分離。既定はハンマーと同じ値 = S026 と同じ見た目) */
  ringWidth: 0.12,
};

/** PBI-53 の部品の切替（層 swWeapon ON 中のサブ切替。既定 ON） */
export const HAMMER_SLAM_FX_PARTS = {
  slamTrail: { defaultOn: true },
  slamShadow: { defaultOn: true },
  /** PBI-53b: 振り中だけ横へ寄るカメラ（既定 OFF。層 swCamera も ON の時だけ） */
  slamSideCam: { defaultOn: false },
} as const;

export type HammerSlamFxPart = keyof typeof HAMMER_SLAM_FX_PARTS;

/**
 * ハンマーの地面衝撃波（PBI-15b）。LAYERS の 'swWeapon' が ON の時だけ。
 * 振り終わりに頭が地面に落ちた点（プレイヤーから HAMMER_SWING.radius 先）から輪が広がり、
 * 輪が届いた（距離 / speed 秒後の）敵を着弾点から外へ押す。シミュレーション時間で進む（ヒットストップ中は止まる）。
 * 溜めの強さ power（minPower..1）で半径・押す強さ・カメラを lerp(powerScaleMin, 1, power) 倍にする。
 */
export const SHOCKWAVE = {
  /** 輪の最大半径 (m) */
  radius: 4.5,
  /** 輪の広がる速さ (m/s) */
  speed: 7,
  /** 押す初速 (m/s)。距離で strengthFalloff まで線形に弱まる */
  strength: 9,
  /** 輪の縁での押す強さの割合（中心 1 → 縁でこの値） */
  strengthFalloff: 0.4,
  /** 衝撃波 1 回の押しの総移動上限 (m)。KNOCKBACK.maxDistance（1m）とは別（PBI-15e） */
  maxPushDistance: 2.5,
  /** 溜め最小（power = 0 相当）での倍率。power 1 で 1 倍 */
  powerScaleMin: 0.5,
  /** 輪の見た目: 太さ (m)・色・不透明度（広がるにつれ 0 へ）・床からの高さ・分割数 */
  ringWidth: 0.35,
  ringColor: 0xffd27a,
  ringOpacity: 0.85,
  ringHeight: 0.03,
  ringSegments: 48,
  /** カメラの沈み込み（層 swCamera が ON の時だけ）: 着弾で下へ dip (m) ずれ、減衰振動で戻る */
  cameraDip: 0.22,
  cameraFreq: 6,
  cameraDecay: 7,
  /** 沈み込みがこの時間 (s) を過ぎたら打ち切って基準へ戻す */
  cameraDuration: 0.6,
};

/** 槍（PBI-14a）: 細長い柄。突きで前へ伸び、払いで扇に振る */
export const SPEAR = {
  color: 0xb8c4a0,
  length: 2.6,
  width: 0.08,
  thickness: 0.08,
  handleOffset: 0.2,
  height: 0.8,
};

/** 槍の連携: 突き（細長い判定、剣・大剣の半径の外まで届く）→ 払い（向きを中心にした扇） */
export const SPEAR_MOVES = {
  thrust: {
    /** 所要時間（秒）。短く鋭く */
    duration: 0.18,
    /** 見た目で前へ伸びる距離 */
    reach: 1.2,
    /** 判定の長さ（プレイヤー中心から）。GREATSWING.radius(3.0) より長い */
    length: 4.2,
    /** 判定の幅 */
    width: 0.7,
    /** モーションの何割で伸び切るか */
    extendRatio: 0.6,
    /** 突いた後の硬直（秒） */
    recovery: 0.12,
    damage: 1,
  },
  sweep: {
    duration: 0.26,
    /** 払う角度（度。spear.ts でラジアンにする）。向きを中心に左右へ半分ずつ */
    arcDeg: 120,
    radius: 3.2,
    recovery: 0.2,
    damage: 1,
  },
  /** 硬直明け後も次の段を出せる猶予（秒） */
  linkWindow: 0.3,
  /**
   * 切替時に適用する手応えの値（WeaponFeel）。仮値（PBI-14c）:
   * ヒットストップは短め（突きの速さを殺さない）、ノックバックは突いた向きへ寄せる
   */
  layerDefaults: { hitStopFirst: 2, hitStopMax: 3, knockbackForward: 0.7 } satisfies WeaponFeel,
  /** 切替時に ON/OFF する層（PBI-37c）: 槍は短押し=突き/長押し=払いを既定 ON。URL/トグルで OFF にすると S013 の突き→払い連携 */
  layerOn: { swWeapon: true, softAim: true } as Partial<Record<LayerId, boolean>>,
};

/** 鞭（PBI-17a1）の見た目（仮。見せ方は後続 PBI）: 細く長い */
export const WHIP = {
  color: 0x9a5b34,
  length: 3.8,
  width: 0.05,
  thickness: 0.05,
  handleOffset: 0.3,
  height: 0.8,
};

/**
 * 鞭の払い（PBI-17a1。hitShape 'whip'）: 向きを中心にした広い扇を、根元から先端へしなって遅れて掃く（先端ほど遅れて当たる）。
 * 先端の遅れ = lag × duration 秒
 */
export const WHIP_SWING = {
  /** 振りの所要時間（秒。先端が掃き切るまで） */
  duration: 0.5,
  /** 払う角度（度）。向きを中心に左右へ半分ずつ */
  arcDeg: 200,
  /** 判定の半径（先端まで）。剣 SWING.radius(2.4)・槍の払い(3.2) より広い */
  radius: 4.6,
  /** 遅れのない根元の半径 */
  inner: 0.8,
  /** 先端の遅れ（所要時間に対する割合、0..maxLag） */
  lag: 0.4,
  /** 遅れの上限（1 だと根元が掃けない） */
  maxLag: 0.9,
  /** 見た目（仮）の鞭を置く角度 = 根元から先端までのこの割合の点が掃いた角度 */
  visualFraction: 0.5,
  /** 振りの加速カーブの指数（1 = 等速） */
  easeIn: 1,
  recovery: 0.25,
  damage: 1,
  /** 切替時に適用する調整値（PBI-17a2 の仮値）: 軽く速い鞭。ヒットストップは短く、シェイクは軽く、ノックバックは弱め（先端で弾く程度） */
  layerDefaults: { hitStopFirst: 2, hitStopMax: 3, shakeTrauma: 0.15, knockbackSpeed: 4 } satisfies WeaponFeel,
  /** 鞭を持っている時の層の既定（PBI-16c と同じ仕組み）: しなりの見た目（PBI-17a2）は鞭では既定 ON。PBI-17b1: 短押し=払い/長押し=拘束（holdMoves）も既定 ON */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
};

/** 魔法の杖（PBI-18a）の見た目（仮。見せ方・既定値は PBI-18b）: 細い柄 + 先端の玉。溜めで玉が光る */
export const MAGIC = {
  color: 0x6b5a8e,
  length: 1.3,
  width: 0.06,
  thickness: 0.06,
  handleOffset: 0.25,
  height: 0.9,
  head: { color: 0x7dd3fc, length: 0.22, width: 0.22, thickness: 0.22 },
  charge: { chargeColor: 0xa78bfa, fullColor: 0xf0abfc, emissiveMax: 1, grow: 0.6 },
};

/**
 * 魔法連射（PBI-18a。新武器の判定・動き。層 swWeapon）: 押し続けで溜め（chargeTime 秒で溜め切り）、離すと小魔弾を撃ち続ける。
 * 溜めの割合 r（0..1）→ 弾数 = round(minBolts + (maxBolts − minBolts) × r)、連射時間（1 発目から最後の発まで）= minBurst + (maxBurst − minBurst) × r、
 * 間隔 = 連射時間 / (弾数 − 1)。弾は撃った瞬間の向き（player.facing）へ speed m/s で range m まで飛び、最初に hitRadius 以内に入った敵 1 体に当たって消える。
 * 着弾ごとにヒット数・hit イベント（hitStreak・コンボ）に数える。層 OFF = 1 押し 1 発（offBolts 発・溜めなし）。
 */
export const MAGIC_RAPID = {
  /** 溜め切りまでの秒数 */
  chargeTime: 1.2,
  /** 溜め 0（すぐ離す）と溜め切りの弾数 */
  minBolts: 2,
  maxBolts: 12,
  /** 溜め 0 と溜め切りの連射時間（秒。1 発目から最後の発まで） */
  minBurst: 0.15,
  maxBurst: 1.5,
  /** 層 OFF の 1 押しの弾数 */
  offBolts: 1,
  /** 撃ち終わり後の硬直（秒） */
  recovery: 0.15,
  /** 発射時刻の比較の誤差よけ（秒。step の積算の丸め誤差で 1 step 遅れないように） */
  timeEpsilon: 1e-6,
  /** 弾の速さ（m/s）・届く距離（m）・当たる半径（m。弾と敵の中心の水平距離） */
  speed: 16,
  range: 9,
  hitRadius: 0.6,
  /** 弾の出る位置: プレイヤー中心から向きへ forward m・高さ height m */
  forward: 0.6,
  height: 0.9,
  damage: 1,
  /**
   * 連射の狙い（PBI-18c。softAim の角度ずれ angleDiff を流用）: aimMode 0 = 毎発プレイヤーの向き（既定、S030 のまま）/
   * 1 = 毎発、向きから ±aimMaxDeg 以内かつ range 以内の最寄りの敵へ弾の向きを寄せる（体の向きは変えない。候補がなければ向きのまま）。
   */
  aimMode: 0,
  /** 寄せ角の上限（度。向きから左右それぞれ。これより外の敵には寄せない） */
  aimMaxDeg: 40,
  /** 弾の見た目（仮）: 球の半径・色・分割数 */
  boltRadius: 0.12,
  boltColor: 0xc4b5fd,
  boltSegments: 8,
  /**
   * 切替時に適用する調整値（PBI-18b。仮値）: 小魔弾は 1 押しで最大 12 発当たるので、1 発ごとの汎用の揺れ（CAMERA_SHAKE.traumaPerHit の加算）と
   * ノックバック初速を小さくする（剣の 0.35 / 既定のまま だと連射で画面が揺れ続け、敵が射程外へ押し出される）
   */
  layerDefaults: { shakeTrauma: 0.06, knockbackSpeed: 2 } satisfies WeaponFeel,
  /** 魔法を持っている時の層の既定: 溜め連射と見た目（PBI-18b）は層 swWeapon で既定 ON */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
};

/**
 * 爆発の範囲攻撃（PBI-28a1。game/blast.ts。層 swWeapon）: 魔法・弓の弾が敵に着弾した点で炸裂し、radius m 以内の敵全員へ同時に当たる（直撃した敵も含めて 1 体 1 ヒット）。
 * ダメージ = 弾 1 発のダメージ × power × 減衰。減衰 = edgeRatio + (1 − edgeRatio) × (1 − 距離 / radius) ^ curve（中心 1 → 端 edgeRatio、半径外 0）。距離は敵の中心までの水平距離。
 * 層 OFF = 直撃の 1 体だけ。敵に当たらず射程で消えた弾は炸裂しない
 */
export const BLAST = {
  /** 爆風の届く半径（m） */
  radius: 3,
  /** 中心のダメージ（弾 1 発のダメージの何倍か） */
  power: 6,
  /** 半径の端でのダメージの割合（中心 = 1） */
  edgeRatio: 0.2,
  /** 減衰の曲げ（1 = 直線、大きいほど中心から急に落ちる） */
  curve: 1,
  /**
   * 爆風の伝わり方（PBI-28a2。層 swWeapon）。
   * speed = 0 で向きだけ、push = 0 で遅れだけの効果になる（分けて比べるため）
   */
  wave: {
    /** 爆風の広がる速さ（m/s）。直撃した敵は着弾の tick、ほかは距離 / speed 秒後に届く。0 = 遅れなし（全員同時） */
    speed: 12,
    /** 着弾点から外向きに押す強さ（KNOCKBACK.speed と maxDistance の何倍か）。0 = 外向きに押さない（28a1 の向きと強さのまま）。弓の直撃は BOW_FX.impact の押しと比べて遠くへ動く方だけが効く（PBI-66。足さない） */
    push: 2,
    /** 着弾点からこの距離（m）以内の敵は外向きが定まらないので、弾の来た向き（プレイヤー → 着弾点）へ押す */
    centerRadius: 0.3,
  },
  /** 予兆（PBI-28b。層 swWeapon）: 飛んでいる弾が着弾しそうな点の床に、爆風の半径の輪 + 着弾に向けて縮む輪。命中は遅らせない */
  telegraph: {
    /** 敵の攻撃予兆（橙）・爆風の輪（橙〜黄）と見分けるため青系にする */
    color: 0x5eead4,
    opacity: 0.7,
    /** 外側の輪（爆風の届く範囲）と、縮む輪の太さ（m）・床からの高さ（m） */
    edgeWidth: 0.07,
    closingWidth: 0.18,
    height: 0.025,
    /** 着弾点がこの距離（m）以内の弾は 1 つにまとめる（連射で同じ敵を狙う時に輪が重ならない）。同時に出す数の上限 */
    mergeDistance: 0.8,
    maxMarks: 4,
  },
  /** 炸裂と爆風の輪（PBI-28b。層 swWeapon）。時間はシミュレーションの秒（ヒットストップ中は止まる） */
  visual: {
    /** 炸裂の玉: 膨らみ切った半径（m）・出始めの大きさ（割合）・消えるまで（秒）・色・濃さ・高さ（m）・分割数 */
    coreRadius: 0.9,
    coreStart: 0.45,
    coreTime: 0.13,
    coreColor: 0xfff1b8,
    coreOpacity: 0.85,
    coreHeight: 0.9,
    coreSegments: 16,
    /** 破片の数と色（HitSparks を流用） */
    sparkCount: 10,
    sparkColor: 0xffb454,
    /** 床の輪: 太さ（m）・色・濃さ・床からの高さ（m）・分割数 */
    ringWidth: 0.4,
    ringColor: 0xff9a3c,
    ringOpacity: 0.9,
    ringHeight: 0.035,
    ringSegments: 48,
    /** 遅れなし（wave.speed = 0）の時に輪が広がる速さ（m/s）。遅れありの時は当たり側の BLAST.wave.speed に合わせ、この値は使わない */
    ringSpeed: 18,
    /** 端まで広がった輪が消えるまで（秒） */
    ringFade: 0.12,
    /** 同時に出す炸裂の上限（超えたら一番古いものを替える）と、新しい炸裂 1 回ごとに古いものへ掛ける濃さ */
    maxBursts: 6,
    crowdDim: 0.6,
  },
};

/** 弓（PBI-26a）の見た目（仮の棒。層 swWeapon ON の間は BOW_FX.stage の弓の形に替わる） */
export const BOW = {
  color: 0x8b5a2b,
  length: 1.1,
  width: 0.05,
  thickness: 0.05,
  handleOffset: 0.2,
  height: 0.9,
  charge: { chargeColor: 0xd9a066, fullColor: 0xfde68a, emissiveMax: 0.8, grow: 0 },
};

/**
 * 弓（PBI-26a。新武器の判定・動き。層 swWeapon。18a の溜め・弾の仕組みを流用）: 押してつがえ、押し続けで引き絞り（drawTime 秒で溜め切り）、離して 1 本放つ。
 * 溜めの割合 r（0..1）→ 届く距離 = minRange + (maxRange − minRange) × r、矢の速さ・ダメージも同様に min〜max を r で補間（ダメージは四捨五入）。
 * 矢は放った瞬間の向き（player.facing）へまっすぐ飛び、通り道が hitRadius 以内を通った最初の敵 1 体に当たって消える。着弾はヒット数・hit イベントに数える。
 * 層 OFF = 押した瞬間に溜めなしの即射（r = offRatio）。
 * 値は 26a のまま
 */
export const BOW_SHOT = {
  /** 溜め切りまでの秒数 */
  drawTime: 1,
  /** 層 OFF の即射に使う溜めの割合（0 = 溜めなしと同じ矢） */
  offRatio: 0,
  /** 溜め 0 / 溜め切りの届く距離（m。矢の出る位置から） */
  minRange: 5,
  maxRange: 14,
  /** 溜め 0 / 溜め切りの矢の速さ（m/s） */
  minSpeed: 14,
  maxSpeed: 32,
  /** 溜め 0 / 溜め切りの 1 本のダメージ */
  minDamage: 1,
  maxDamage: 3,
  /** 1 本のダメージに掛ける倍率（PBI-26c。補間した値に掛けてから四捨五入。1 = 26a のまま） */
  damageMul: 1,
  /** 当たる半径（m。矢と敵の中心の水平距離） */
  hitRadius: 0.6,
  /** 放った後の硬直（秒） */
  recovery: 0.25,
  /** 矢の出る位置: プレイヤー中心から向きへ forward m・高さ height m */
  forward: 0.6,
  height: 0.9,
  /** 矢の見た目（仮）: 長さ・太さ・色 */
  arrowLength: 0.6,
  arrowThickness: 0.04,
  arrowColor: 0xf5f5f4,
  /**
   * 切替時に適用する調整値（PBI-26b。仮値）: 汎用の揺れ（CAMERA_SHAKE）は小さめにし、遠い着弾の重さは BOW_FX.impact の揺れで足す。
   * ノックバックは BOW_FX.impact が距離で決めるので、汎用の初速は変えない（層 OFF で 26a と同じ押し方）。着弾は汎用ヒットストップの対象外（hit.charge）
   */
  layerDefaults: { shakeTrauma: 0.2 } satisfies WeaponFeel,
  /** 弓を持っている時の層の既定: 引き絞りと見た目（PBI-26b）は層 swWeapon で既定 ON */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
};

/** レーザーの杖（PBI-27a）の見た目（仮） */
export const LASER = {
  color: 0x334155,
  length: 1,
  width: 0.1,
  thickness: 0.1,
  handleOffset: 0.2,
  height: 0.9,
};

/**
 * レーザー（PBI-27a。新武器の判定・動き。層 swWeapon。game/laserSweep.ts）: 押し続けの間だけ照射し（最大 duration 秒）、
 * ビームの向きがプレイヤーの向きを turnSpeedDeg 度/秒で追うので、移動/向きの入力で横に薙ぐ。なぞった敵には触れた瞬間と、触れている間 hitInterval 秒おきに当たる。
 * 当たりはヒット数・hit イベント（hitStreak・コンボ）に数える。層 OFF = 1 押しで単発の直線弾（最初の敵 1 体に当たって消える）。
 */
export const LASER_SWEEP = {
  /** 押し続けで照射できる最大の秒数 */
  duration: 1.5,
  /** 旋回速度（度/秒。ビームがプレイヤーの向きを追う速さ） */
  turnSpeedDeg: 100,
  /** 同じ敵に続けて当たる間隔（秒） */
  hitInterval: 0.25,
  /** ビームの太さ（m。見た目と判定で共通（見た目だけ LASER_FX.pulse で脈打つ）。判定は敵の体の半径 ENEMIES.radius を足す） */
  width: 0.3,
  /** ビームの長さ（m。根元から。層 OFF の弾の届く距離も同じ） */
  range: 9,
  /** ビームの根元: プレイヤー中心から向きへ forward m・高さ height m */
  forward: 0.6,
  height: 0.9,
  /** 1 回の当たりのダメージ */
  damage: 1,
  /** 照射の後（層 OFF は撃った後）の硬直（秒） */
  recovery: 0.3,
  /** 判定の刻み（度）: 1 step の回転がこれを超えたら刻んで調べる（速い薙ぎで敵を飛び越さない） */
  maxStepDeg: 2,
  /** 時刻の比較の誤差よけ（秒。step の積算の丸め） */
  timeEpsilon: 1e-6,
  /** 層 OFF の弾の速さ（m/s）・球の分割数（半径は width / 2） */
  boltSpeed: 16,
  boltSegments: 8,
  /** ビームと弾の色（仮） */
  color: 0x67e8f9,
  /** 切替時に適用する手応えの値（WeaponFeel）。なし（手応えは LASER_FX） */
  layerDefaults: {} satisfies WeaponFeel,
  /** レーザーを持っている時の層の既定: 薙ぎ払い・当たりの手応え・見た目（swWeapon）は base=off でも ON */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
};

/**
 * レーザーの手応え（PBI-27b）と見た目（PBI-27c。game/laserFx.ts。層 swWeapon）。当たりの数・間隔・薙ぎの角度は変えない。値は仮値。
 * - impact（当たりの手応え）: ビームが敵に当たるたびに hitStopSteps step 止め（1 回の照射で maxStopPerBeam step まで）、当たった点に sparkCount 個の火花（sparkColor）。
 *   止めの上限に達した後も火花は出る。
 * - pulse（太さの脈動）: 照射中のビームの見た目の太さを 1 ± amount 倍の間で 1 秒に frequency 回脈打たせる。判定の太さ（LASER_SWEEP.width）は変えない。
 * - scorch（地面の焦げ跡）: ビームの先か根元が gap m 動くごとに真下の地面へ跡を 1 本残す。hotColor から coolTime 秒で color に冷め、最後の fadeTime 秒で薄れて life 秒で消える。
 */
export const LASER_FX = {
  impact: {
    hitStopSteps: 2,
    maxStopPerBeam: 10,
    sparkCount: 6,
    sparkColor: 0xcffafe,
  },
  pulse: {
    amount: 0.4,
    frequency: 7,
  },
  scorch: {
    /** 跡の数の上限（超えたら古い順に消す。起動時に確保） */
    max: 64,
    /** 跡の間隔（m）・幅（m。両脇へ透ける）・両端の透ける長さ（m）・地面からの高さ（m） */
    gap: 0.4,
    width: 0.45,
    endFade: 1.2,
    y: 0.02,
    /** 消えるまで・最後の薄れ・冷めるまで（秒） */
    life: 2,
    fadeTime: 1.2,
    coolTime: 0.2,
    opacity: 0.75,
    hotColor: 0xfb923c,
    color: 0x0c0a09,
  },
};

/** 雷撃の杖（PBI-30a1）の見た目（仮）: 魔法の杖より短く、先端の玉が黄色く光る */
export const LIGHTNING = {
  color: 0x475569,
  length: 1.15,
  width: 0.07,
  thickness: 0.07,
  handleOffset: 0.25,
  height: 0.9,
  head: { color: 0xfde047, length: 0.2, width: 0.2, thickness: 0.2 },
  charge: { chargeColor: 0xfacc15, fullColor: 0xffffff, emissiveMax: 1, grow: 0.6 },
};

/**
 * 雷撃（PBI-30a1。層 swWeapon。game/lightningStrike.ts）: 押して離すと、狙った地点に fallSteps step で雷が落ち、半径内の敵全員に 1 回ずつ当たる。
 * 溜めの割合 r = 押した秒数 / chargeTime（0..1。弓と同じ扱い）→ ダメージ（四捨五入）と半径を min〜max で補間。
 * 落ちる所: 押した時に狙った敵 → 向きから左右 aimDeg 以内・range 以内の一番近い敵 → 向きの emptyDistance 先。層 OFF = 押した瞬間に r = offRatio で落とす。値は仮値
 */
export const LIGHTNING_STRIKE = {
  /** 溜め切りまでの秒数・層 OFF で使う溜めの割合 */
  chargeTime: 0.9,
  offRatio: 0,
  /** 離してから当たるまでの step 数 */
  fallSteps: 2,
  /** 溜め 0 / 溜め切りのダメージと、落ちた所からの当たる半径（m。体格の補正は別に足す） */
  minDamage: 2,
  maxDamage: 4,
  minRadius: 0.9,
  maxRadius: 1.5,
  /** 狙える距離（m。体の中心から）と、敵がいない時に落ちる距離（m） */
  range: 8,
  emptyDistance: 4,
  /** 敵を拾う角度（度。離した時の向きから左右それぞれ） */
  aimDeg: 30,
  /** 敵のいない所が岩・幹の中だった時に、縁から空ける距離（m）と、手前へ戻す刻み（m） */
  rockGap: 0.3,
  rockStep: 0.05,
  /** 落とした後の硬直（秒） */
  recovery: 0.4,
  /** 切替時に適用する手応えの値: 揺れは LIGHTNING_FX.impact で足すので、汎用の揺れは小さめ */
  layerDefaults: { shakeTrauma: 0.15 } satisfies WeaponFeel,
  /** 雷撃を持っている時の層の既定: 溜め・閃光・輪・止めは層 swWeapon で既定 ON */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
};

/** 雷撃の見た目と手応え（PBI-30a1。game/lightningFx.ts。層 swWeapon）。当たる敵・ダメージは変えない。値は仮値 */
export const LIGHTNING_FX = {
  /** 稲妻の折れ方の乱数の種・同時に出す数の上限（起動時に確保） */
  seed: 3001,
  maxStrikes: 3,
  /** 稲妻: 高さ（m）・幹の線の数・折れ幅（m）・折れ方を変える間隔（step）・消えるまで（秒）・芯と外側の太さ（m）と色・外側の濃さ・溜め切りの太さの倍率 */
  bolt: {
    top: 9,
    segments: 10,
    jag: 0.32,
    rejagSteps: 3,
    flash: 0.2,
    coreWidth: 0.1,
    coreColor: 0xffffff,
    glowWidth: 0.3,
    glowColor: 0x8b5cf6,
    glowOpacity: 0.55,
    fullScale: 1.6,
    /** 枝: 本数・1 本の線の数・1 線で外へ/下へ進む量（m）・幹に対する太さ */
    branches: 4,
    branchSegments: 2,
    branchReach: 0.45,
    branchDrop: 0.7,
    branchWidth: 0.55,
  },
  /** 落ちた所の玉: 出始めと消える時の大きさ（当たる半径に対する割合）・色・濃さ・高さ（m）・分割数 */
  ball: { start: 0.45, end: 0.75, color: 0xfef9c3, opacity: 0.8, height: 0.5, segments: 16 },
  /** 床の輪: 出始めの大きさ（当たる半径に対する割合）・広がって消えるまで（秒）・太さ（m）・色・濃さ・床からの高さ（m）・分割数 */
  ring: { start: 0.45, time: 0.32, width: 0.18, color: 0xa78bfa, opacity: 0.95, height: 0.04, segments: 48 },
  /** 溜めている間の狙いの輪: 太さ（m）・色・溜め 0 / 溜め切りの濃さ */
  aim: { width: 0.07, color: 0xfde047, opacityMin: 0.45, opacityMax: 0.95 },
  /** 溜め 0 / 溜め切りの止め（step。当たった時だけ）・揺れのトラウマ加算・その上限と減衰（1/s）・火花の数と色 */
  impact: { hitStopMin: 4, hitStopMax: 8, shakeMin: 0.3, shakeMax: 0.55, shakeCap: 0.6, shakeDecayPerSec: 4, sparkCount: 14, sparkColor: 0xfef08a },
};

/**
 * 雷撃の連鎖（PBI-30b。game/lightningChain.ts・lightningChainFx.ts。層 swWeapon）: 当たった敵から、まだ当たっていない近い敵へ稲妻が 1 本ずつ飛ぶ。
 * 1 発につき同じ敵には 1 回だけ。硬直の長さは落ちた雷と同じ溜めの割合。値は仮値
 */
export const LIGHTNING_CHAIN = {
  /** 連鎖数の上限（溜め 0 / 溜め切り。四捨五入） */
  minLinks: 2,
  maxLinks: 4,
  /** 次の敵へ届く距離（m。中心の間。相手の体格の補正は別に足す） */
  reach: 3,
  /** 1 段ごとに、飛び始めてから当たるまでの step 数 */
  stepDelay: 5,
  /** 落ちた雷のダメージに掛ける割合（四捨五入、最小 1） */
  damageScale: 0.5,
  /** 1 段ごとの止め（step） */
  hitStop: 2,
  /** 稲妻: 乱数の種・同時に出す数・線の数・折れ幅（m）・山なりの高さ（m）・体の高さに対する付け根の高さ・折れ方を変える間隔（step）・着いてから消えるまで（秒）・芯と外側の太さ（m）と色・外側の濃さ・着いた所の玉（半径 m） */
  fx: {
    seed: 3003,
    maxArcs: 8,
    segments: 8,
    jag: 0.2,
    arch: 0.25,
    height: 0.6,
    rejagSteps: 3,
    flash: 0.25,
    coreWidth: 0.08,
    coreColor: 0xffffff,
    glowWidth: 0.26,
    glowColor: 0x8b5cf6,
    glowOpacity: 0.6,
    ball: { radius: 0.35, color: 0xfef9c3, opacity: 0.8, segments: 12 },
  },
};

/**
 * 雷撃の硬直（PBI-30a2。game/enemyStun.ts・enemyStunFx.ts。層 swWeapon）: 当たった敵がその場で固まり、動かず・攻撃しない。値は仮値。
 * 重ねて当てたら残りと新しい長さの長い方（足さない）。続けて固まるのは maxTotal 秒までで、上限で解けた後 immuneTime 秒は固まらない
 */
export const ENEMY_STUN = {
  /** 溜め 0 / 溜め切りの長さ（秒） */
  minTime: 0.6,
  maxTime: 1.2,
  maxTotal: 1.8,
  immuneTime: 0.8,
  /** 当たってから構えの姿勢に戻すまで（秒）。その後は姿勢も止める */
  poseTime: 0.2,
  /** 体のまわりの電気: 乱数の種・1 体の本数・1 本の線の数・1 本が回り込む角度（rad）・体の半径に対する距離・折れ幅（m）・折れ方を変える間隔（step）・解ける前に細くなる時間（秒）・芯と外側の太さ（m）と色・外側の濃さ */
  arc: {
    seed: 3002,
    arcs: 5,
    segments: 5,
    sweep: 1.8,
    radius: 1.25,
    jag: 0.22,
    rejagSteps: 4,
    fadeTime: 0.15,
    coreWidth: 0.035,
    coreColor: 0xffffff,
    glowWidth: 0.1,
    glowColor: 0x8b5cf6,
    glowOpacity: 0.6,
  },
};

/**
 * 弓の見た目と手応え（PBI-26b。game/bowFx.ts）。層 swWeapon で引き絞りとまとめて ON/OFF（OFF = 溜めなしの即射で見た目なし。矢の届く距離・速さ・ダメージ・hits は変えない）。
 * - stage（溜め段階）: 仮の棒を弓の形に替え、溜めの割合 r で弦を引く（弓幹もしなる）。地面の照準線 2 本が spreadDeg から 0 へ収束し、長さは今放った時の届く距離。
 *   r を stages 段に分けて色を変える（colors[段]。最後 = 溜め切り。照準は 1 本に重なって太くなる）。
 * - recoil（放った瞬間の反動）: 弓を手元へ押し戻し、画面を揺らす（CameraShake.kick。着弾の揺れと同じく層 swCamera が ON の時だけ）。どちらも r で min〜max を補間。
 * - impact（着弾の手応え）: 矢が飛んだ距離 nearDist〜farDist を 0..1 にし、ヒットストップ・ノックバック・揺れ・火花・輪を near〜far で補間。
 * 補間の端は遠い着弾・溜め切り側の値。値は 26b のまま
 */
export const BOW_FX = {
  stage: {
    stages: 3,
    /** 段 0..stages の色（弓・弦・矢・照準で共通） */
    colors: [0x94a3b8, 0x38bdf8, 0xfb923c, 0xfef08a],
    /** 段の境目の比較の誤差よけ（r × stages の丸め） */
    epsilon: 1e-6,
    /** 弓幹: 片側の長さ（m）・節の数・太さ（m）・握りの位置（m。回転軸から前へ） */
    half: 0.85,
    limbSegments: 8,
    limbWidth: 0.09,
    grip: 1.2,
    /** 弓幹の先が手元へ反る量（m）と、溜め切りで増える量・片側の長さが縮む割合 */
    curve: 0.22,
    curvePull: 0.22,
    halfShrink: 0.18,
    /** 弦の太さ（m）・溜め切りで引く距離（m） */
    stringWidth: 0.04,
    pull: 0.6,
    /** つがえた矢の長さ・太さ（m） */
    arrowLength: 0.95,
    arrowWidth: 0.06,
    /** 照準線: 溜め 0 の開き（度。左右それぞれ）・太さ（m）・溜め切りの太さ（m）・地面からの高さ（m）・濃さ・溜め切りの濃さ */
    spreadDeg: 24,
    aimWidth: 0.06,
    /** 線の長さ方向の分割数（起伏に沿わせるため。1 つが STAGE.drape.cell より短くなる数） */
    aimSegments: 32,
    aimFullWidth: 0.12,
    aimHeight: 0.03,
    aimAlpha: 0.55,
    aimFullAlpha: 0.9,
  },
  recoil: {
    /** 押し戻す距離（m。溜め 0 / 溜め切り）と戻るまでの秒数（線形） */
    distanceMin: 0.12,
    distanceMax: 0.5,
    returnTime: 0.2,
    /** 揺れのトラウマ加算（溜め 0 / 溜め切り）・上限・減衰（1/s） */
    shakeKickMin: 0.15,
    shakeKickMax: 0.5,
    shakeMax: 0.6,
    shakeDecayPerSec: 4,
  },
  impact: {
    /** 矢が飛んだ距離（m）: nearDist 以下 = near の値、farDist 以上 = far の値 */
    nearDist: 4,
    farDist: 9,
    /** ヒットストップ（step） */
    stopNear: 2,
    stopFar: 10,
    /** ノックバックの初速（m/s）・最大移動距離（m）。向きは矢の飛ぶ向き。hitStreak の倍率は初速に掛かる */
    pushSpeedNear: 6,
    pushSpeedFar: 28,
    pushDistNear: 1,
    pushDistFar: 2.5,
    /** 遠い着弾の押しの倍率（PBI-26c）: pushSpeedFar と pushDistFar の両方に掛ける（片方だけだと減衰か上限で頭打ちになる） */
    pushFarMul: 1,
    /** 揺れのトラウマ加算・上限・減衰（1/s） */
    shakeKickNear: 0,
    shakeKickFar: 0.6,
    shakeMax: 0.7,
    shakeDecayPerSec: 3,
    /** 火花の数・色 */
    sparkNear: 6,
    sparkFar: 28,
    sparkColor: 0xfef08a,
    /** 着弾点の輪（カメラ向き）: 広がり切りの半径（m）・広がり始めの割合・太さの割合・出ている秒数・濃さ・色・分割数 */
    ringNear: 0.5,
    ringFar: 1.7,
    ringStart: 0.35,
    ringThickness: 0.16,
    ringTime: 0.3,
    ringAlpha: 0.95,
    ringColor: 0xfffbeb,
    ringSegments: 40,
  },
};

/**
 * 魔法連射の見た目（PBI-18b。game/magicFx.ts）。層 swWeapon で溜め連射とまとめて ON/OFF（OFF = 1 押し 1 発で見た目なし。判定・弾数・hits は変えない）。
 * - motes（溜め段階の光の粒）: 溜めの割合 r を stages 段に分け、段 s（0..stages）で baseMotes + s × motesPerStage 個の粒が杖の先を回る。
 *   溜め切り（s = stages）は粒の色が fullColor・大きさ fullScale 倍。
 * - recoil（発射反動）: 1 発ごとに杖を手元へ distance m 押し戻し（returnTime 秒で戻る）、画面を細かく揺らす（CameraShake.kick。層 swCamera が ON の時だけ）。
 * - impact（着弾の手応え）: 着弾ごとに hitStopSteps step 止め（1 回の連射で maxStopPerBurst step まで）、着弾点に sparkCount 個の火花（sparkColor）。
 * 値は S031 のまま
 */
export const MAGIC_FX = {
  motes: {
    stages: 4,
    baseMotes: 1,
    motesPerStage: 2,
    /** 粒の半径（m）・杖の先からの回る半径（m）・回る速さ（rad/s）・上下の揺れ（m） */
    radius: 0.07,
    orbit: 0.34,
    spin: 6,
    bob: 0.05,
    color: 0xede9fe,
    fullColor: 0xf0abfc,
    fullScale: 1.4,
    segments: 6,
    /** 段の境目の比較の誤差よけ（r × stages の丸め） */
    epsilon: 1e-6,
  },
  recoil: {
    /** 押し戻す距離（m。杖が手元へ下がる）と戻るまでの秒数（線形） */
    distance: 0.12,
    returnTime: 0.09,
    /** 1 発ごとの揺れのトラウマ加算・上限・減衰（1/s）。揺れ量は CAMERA_SHAKE の exponent・maxOffset・maxAngle で決まる */
    shakeKick: 0.3,
    shakeMax: 0.45,
    shakeDecayPerSec: 5,
  },
  impact: {
    hitStopSteps: 2,
    maxStopPerBurst: 10,
    sparkCount: 6,
    sparkColor: 0xd8b4fe,
  },
};

/**
 * 鞭の拘束・引き寄せ（PBI-17b1。層 swWeapon の鞭の長押し。短押し = WHIP_SWING の払い。しきい値は HOLD_MOVES.threshold と共用）。
 * 向きへまっすぐ打ち出す細い線（hitShape 'line'）で、範囲に入った敵のうち一番近い 1 体だけを絡め取り、
 * pullDuration 秒でプレイヤーの方へ pullDistance m 引き寄せる（stopDistance より近くへは引かない）。引き寄せ中はノックバックで押し返さない。
 */
export const WHIP_BIND = {
  /** 打ち出しの時間（秒） */
  duration: 0.3,
  recovery: 0.3,
  /** 届く長さ（m。プレイヤー中心から）・判定の幅（m）・何割の時間で伸び切るか */
  length: 5,
  width: 0.9,
  extendRatio: 0.6,
  /** 打ち出しで鞭の見た目が前へ伸びる距離（m） */
  thrust: 0.6,
  damage: 1,
  /** 引き寄せる距離（m）・かける時間（秒）・これより近くへは引かない距離（m。プレイヤー中心から） */
  pullDistance: 3,
  pullDuration: 0.25,
  stopDistance: 1.2,
};

/**
 * 鞭の拘束・固定（PBI-17b2。層 swWeapon。鞭では既定 ON）: 拘束（WHIP_BIND）で絡め取った敵を、引き寄せの間と引き寄せが終わってから duration 秒、
 * その場に固定する（敵 AI・ノックバックで動かない。攻撃の予兆・攻撃も止まる）。別の敵を拘束する・武器を替える・層 OFF で解放。OFF = S029/17b3（引き寄せのみ）。
 * 伝え方（層 swWeapon の絡む線 WhipTether の上）: 拘束中は線を張ったまま輪が締め付けるように脈打ち、残り warnTime 秒で脈が速くなる。
 * 解放の瞬間に線が消え、輪が releaseScale 倍へ広がりながら releaseTime 秒で消える（ほどける）
 */
export const WHIP_HOLD = {
  /** 拘束時間（秒。引き寄せが終わってから。0 = 引き寄せの間だけ） */
  duration: 1.5,
  /** 拘束中の輪の脈: 速さ（Hz）・縮む割合（輪の半径に対して）。残り warnTime 秒は warnHz */
  pulseHz: 3,
  pulseAmount: 0.15,
  warnTime: 0.4,
  warnHz: 10,
  /** 解放: 輪が広がる倍率・消えるまでの秒数 */
  releaseScale: 1.8,
  releaseTime: 0.2,
  /**
   * 拘束の印（PBI-17b4。層 swWeapon の部品。）: 拘束中の敵の足元に平らな輪を敷く。
   * markAlpha = 不透明度（0 = 部品 OFF）。輪の内径・外径は敵の半径の倍率、markLift = 床からの高さ(m)。
   * 脈は線の輪と同じ（pulseHz / warnHz / pulseAmount）
   */
  markAlpha: 0.75,
  markColor: 0xffb020,
  markInnerMul: 1.25,
  markOuterMul: 1.75,
  markLift: 0.02,
  markSegments: 32,
};

/**
 * 鞭の見せ方（PBI-17a2。層 swWeapon が ON の時だけ。OFF = S028 の仮の見た目 = 中ほどの角度に置いたまっすぐな箱）。
 * 根元（柄の距離 WHIP.handleOffset）から先端（判定の半径 whipRadius）までを segments 本の節でつなぎ、
 * 各節の角度は判定と同じ遅れ（combat.whipPose）で決める（whipLag = 0 ならまっすぐ）。先端だけ光り、短い残像を引く。
 * 汎用の斬撃の軌跡（層1 trail）は鞭の見た目 ON の間は出さない（先端の残像だけにする）
 */
export const WHIP_FX = {
  /** 節の数（多いほど滑らかな曲線） */
  segments: 16,
  /** 根元・先端の節の太さ（m。先へ細くなる） */
  rootWidth: 0.08,
  tipWidth: 0.025,
  /** 節の厚み（m） */
  thickness: 0.05,
  /** 節どうしの継ぎ目を埋める重なり（m。節の長さに足す） */
  overlap: 0.02,
  /** 縮退を避ける節の最短長（m） */
  minSegment: 0.001,
  /** 先端の光: 色・半径(m)・不透明度（0 = 光らない） */
  tipColor: 0xfff0b8,
  tipRadius: 0.18,
  tipAlpha: 0.95,
  /** 先端の光の球の分割数（幅・高さ） */
  tipDetail: 12,
  /** 先端の残像: 寿命（秒。短め）・先頭の不透明度・フェードの指数・最小の大きさ（寿命の終わり、先端の光に対する比）・最大数 */
  trailLife: 0.08,
  trailAlpha: 0.55,
  trailFadePower: 1.5,
  trailMinScale: 0.35,
  trailMax: 12,
};

/**
 * 鞭の曲がりの見た目（PBI-17b3。層 swWeapon の中だけ）: 根元の角度からの遅れを見た目だけ curveVisualMul 倍する。
 * 1.0 = S029 の曲がり（判定と同じ遅れ）。判定・WHIP_SWING.lag・先端の届く距離は変えない
 * PBI-17b4: 絡む線の太さ（m。断面の幅と厚みの両方。17b3 は 0.05 で 390px だと細すぎた）。
 * hideBodyWhileTethered = 線を張っている間（引き寄せ〜拘束の終わり）は鞭本体（仮の直線メッシュ・しなりの節）を隠して線と重ねない
 */
export const WHIP_VISUAL = {
  curveVisualMul: 1.0,
  tetherThickness: 0.12,
  hideBodyWhileTethered: true,
};

/**
 * 鞭の絡む線（PBI-17b3。層 swWeapon）: 手元（武器の回転軸）から絡め取った敵まで張った線と、敵に巻き付いた輪。
 * 引き寄せ中（combat.bindTarget）に出す。17b2 の拘束中も同じ部品に対象を渡して使う（WhipTether.update の target）。
 */
export const WHIP_TETHER = {
  /** 線と輪の色（線の太さは PBI-17b4 から WHIP_VISUAL.tetherThickness） */
  color: 0x9a5b34,
  /** 輪: 本数・敵の半径に対する輪の半径の倍率・輪の太さ（m）・一番下の輪の高さ（敵の背丈に対する割合）・輪どうしの間隔（同） */
  ringCount: 2,
  ringRadiusMul: 1.15,
  ringTube: 0.04,
  ringHeightRatio: 0.45,
  ringSpacingRatio: 0.12,
  /** 輪の分割数（管の断面・周） */
  ringTubeSegments: 6,
  ringSegments: 24,
  /** 巻き付く速さ: 輪が 0 から元の大きさになるまでの秒数（0 = すぐ） */
  wrapIn: 0.08,
};

/**
 * 槍の退き・キャンセル（PBI-14b）。LAYERS の 'swWeapon' が ON の時だけ効く（OFF = 14a と同じ挙動）。
 * 突きの後に後方へ短く退き、硬直の終わり際（cancelWindow）に先行入力があれば次の段を前倒しで出す。
 */
export const SPEAR_STEP = {
  /** 突きの後に退く距離 */
  backstepDistance: 0.8,
  /** 退く動きの所要時間（秒）。イーズアウトで減速する */
  backstepDuration: 0.15,
  /** 硬直の残りがこの秒数以下なら、先行入力で硬直をキャンセルして次の段を出す */
  cancelWindow: 0.08,
  /** 先行入力を覚えておく秒数（これより早い入力は捨てる。OFF 時は振り終わりまで無期限） */
  inputBuffer: 0.2,
};

/**
 * 小剣二刀（PBI-16a / 16c）: 短い刃 2 本。twin.angleDeg = 回転軸を挟んだ 2 本目の向き（180 = 反対側）。
 * 16c: 剣（長さ 1.8・幅 0.12・灰白）と見分けられるよう、短いが幅広・厚めで、色相をずらした発光色にする。
 * 色 = HSL(hue, saturation, lightness)、emissive = 発光の強さ（色そのものを光らせる）。
 * 軌跡: trailWidth = 帯が刃の長さの何割を覆うか（剣は 1 - SWORD_TRAIL.innerFraction = 0.55）。帯の色は刃の色
 */
export const TWIN = {
  /** 刃の長さ。剣より短く保つ */
  length: 1.2,
  /** 刃の幅（太さ） */
  width: 0.18,
  thickness: 0.08,
  handleOffset: 0.25,
  height: 0.8,
  /** 色相（度）。190 = 水色（剣の灰白・敵の色と別） */
  hue: 190,
  saturation: 0.9,
  lightness: 0.58,
  /** 発光の強さ（0 = なし。暗い床の上でも刃が浮いて見える） */
  emissive: 0.45,
  /** 軌跡の幅（刃の長さに対する割合、0..1） */
  trailWidth: 0.85,
  twin: { angleDeg: 180 },
};

/**
 * 二刀の多段（PBI-16a）: 1 入力で hitCount 拍の回転斬り。1 拍 = hitInterval 秒で beatArcDeg 回り、
 * 左右の刃が交互に前を通る。拍ごとに半径内の各敵へ 1 回ずつ当たる（振りの時間 = hitCount × hitInterval）。
 */
export const TWIN_MOVES = {
  /** 1 入力の多段の数（拍の数） */
  hitCount: 6,
  /** 拍の間隔（秒） */
  hitInterval: 0.07,
  /** 判定の半径（プレイヤー中心から） */
  radius: 1.8,
  /** 1 拍で回る角度（度）。刃 2 本が反対向きなので 180 で 1 拍ごとに全周を 1 回掃く */
  beatArcDeg: 180,
  /** ヒット 1 回あたりのダメージ */
  damage: 1,
  /**
   * 切替時に適用する調整値（PBI-16b）: 軽く速い手応え。多段でヒットストップが 1 振りの上限まで積み上がらないよう
   * 初回・上限とも 1 step（剣は初回 3・上限 5）。シェイクは 1 ヒットを軽く、ノックバックは弱く（多段の間に半径の外へ押し出さない）
   */
  layerDefaults: { hitStopFirst: 1, hitStopMax: 1, shakeTrauma: 0.08, knockbackSpeed: 1.5 } satisfies WeaponFeel,
  /** 切替時に ON/OFF する層（PBI-16c）: 剣舞コンボはオーナー好評につき二刀では既定 ON。ユーザーが URL/トグルで触った層は保つ */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
};

/**
 * 二刀の剣舞コンボ（PBI-16b）。LAYERS の 'swWeapon' が ON の時だけ（OFF = 16a と同じ 1 入力 1 回の多段）。
 * 連打で 3 段がつながる。段 i の拍の数 = beats（16c: 3/3/6）、拍の間隔 = hitInterval × intervalScale、
 * 半径 = radius × radiusScale。3 段目は締め（拍が多く、少し広く速い・硬直長め）。最後の段の後は 1 段目に戻る。
 */
export const TWIN_COMBO = {
  steps: [
    { beats: 3, intervalScale: 1, radiusScale: 1, recovery: 0.03 },
    { beats: 3, intervalScale: 1, radiusScale: 1, recovery: 0.03 },
    /** 締め: 拍間隔の倍率 intervalScale（< 1 で速い）・半径の倍率 radiusScale・recovery */
    { beats: 6, intervalScale: 0.8, radiusScale: 1.2, recovery: 0.2 },
  ],
  /** 硬直明け後、この秒数以内の入力なら次の段（過ぎたら 1 段目へ） */
  linkWindow: 0.25,
  /** 振りの途中の入力（先行入力）を覚えておく秒数 */
  inputBuffer: 0.25,
  /** 硬直の残りがこの秒数以下なら、先行入力で硬直を切り上げて次の段へ */
  cancelWindow: 0.03,
  /** 退きはしない（chain.step の形を満たすため 0） */
  backstepDistance: 0,
  backstepDuration: 0.1,
};

/**
 * 剣・大剣の連続入力コンボ（PBI-40a）。LAYERS の 'swWeapon' が ON の時だけ（OFF = S013 の 1 入力 1 回転）。
 * 段・猶予・先行入力の仕組みは二刀の剣舞（TWIN_COMBO）と共通（src/weapons/combo.ts）。猶予・先行入力・キャンセル猶予は剣・大剣で共用。
 * 段の値: arcDeg = 掃く角度（度。負 = 逆向き＝返し）、startOffsetDeg = 向きからの開始角（度。-arc/2 で向きを中心に掃く）、
 * duration = 振りの秒数、recovery = 硬直（秒）、radiusScale / damageScale = 武器の半径・ダメージの倍率、
 * windup / windupBackDeg / easeIn = 予備動作（秒）・引く角度（度）・加速カーブ（大剣 2 段目の重さ。0/0/1 で軽い振り）
 */
export const COMBO_CHAIN = {
  /** 硬直明け後、この秒数以内の入力なら次の段（過ぎたら 1 段目へ） */
  linkWindow: 0.25,
  /** 振りの途中の入力（先行入力）を覚えておく秒数 */
  inputBuffer: 0.3,
  /** 硬直の残りがこの秒数以下なら、先行入力で硬直を切り上げて次の段へ */
  cancelWindow: 0.03,
  /** 退きはしない（chain.step の形を満たすため） */
  backstepDistance: 0,
  backstepDuration: 0.1,
  /** 剣: 横薙ぎ → 返し（逆向き）→ 回転斬り（締め） */
  sword: [
    { arcDeg: 150, startOffsetDeg: -75, duration: 0.2, recovery: 0.05, radiusScale: 1, damageScale: 1, windup: 0, windupBackDeg: 0, easeIn: 1 },
    { arcDeg: -150, startOffsetDeg: 75, duration: 0.2, recovery: 0.05, radiusScale: 1, damageScale: 1, windup: 0, windupBackDeg: 0, easeIn: 1 },
    /** 締め: 1 回転・少し広く・硬直長め */
    { arcDeg: 360, startOffsetDeg: 0, duration: 0.35, recovery: 0.2, radiusScale: 1.1, damageScale: 2, windup: 0, windupBackDeg: 0, easeIn: 1 },
  ],
  /** 大剣: 横薙ぎ（軽め）→ 重い回転斬り（予備動作 + 加速カーブ + 大ダメージ） */
  greatsword: [
    { arcDeg: 180, startOffsetDeg: -90, duration: 0.4, recovery: 0.08, radiusScale: 1, damageScale: 1, windup: 0, windupBackDeg: 0, easeIn: 1 },
    /** 2 段目（重い） */
    { arcDeg: 360, startOffsetDeg: 0, duration: 0.6, recovery: 0.35, radiusScale: 1.15, damageScale: 2, windup: 0.3, windupBackDeg: 45, easeIn: 2.2 },
  ],
  /**
   * PBI-56: 大剣の段に掛ける振り始めの重さ（層 swWeapon が ON の時だけ。OFF = S022 の段の値のまま）。
   * 段 i（greatsword[i] と同じ並び）に GREATSWING の windup / windupBackDeg / easeIn を倍率で足す:
   * windup += GREATSWING.windup × windupScale、windupBackDeg += GREATSWING.windupBackDeg × windupScale、easeIn += (GREATSWING.easeIn − 1) × easeInScale。
   * 2 段目を重く（倍率大きめ）。0/0 で S022 と同じ。（PBI-56b、仮値）
   */
  greatswordWeight: [
    { windupScale: 0.4, easeInScale: 0.6 },
    { windupScale: 0.6, easeInScale: 0.8 },
  ],
};

/** 武器切替ボタン（PC・スマホ共通）。スマホ幅でもコンボ表示（左上）・層パネル（右上）・ボトムシート・右端の攻撃タップ領域と重ならない位置 */
export const WEAPON_UI = {
  /** 画面左からの位置と、上からの位置（コンボ表示の最大サイズ × ヒット時のポップ拡大でも重ならない高さ） */
  left: '8px',
  top: '132px',
  /** ラベル（武器名の前）と PC 用のキー表示 */
  labelPrefix: '武器: ',
  keyHint: ' [Q]',
};

export const ENEMIES = {
  color: 0xf472b6,
  radius: 0.4,
  length: 0.8,
  /** 配置の開始角度（ラジアン） */
  ringStartAngle: Math.PI / 6,
  /**
   * プレイヤー初期位置からの距離（1 体ずつ）。等角度で並べる。
   * SWING.radius(2.4) の内外を混在させ、1 振りで当たる敵と当たらない敵を分ける。
   * 内: 1.6, 2.0, 2.2 / 外: 3.2, 3.8, 3.0
   */
  distances: [1.6, 3.2, 2.0, 3.8, 2.2, 3.0],
};

export type EnemySize = 'small' | 'medium' | 'large';
export interface EnemyBodySpec {
  /** 体の半径・胴の長さ (m)。見た目のカプセルと当たりの両方が読む。高さ = length + radius × 2 */
  radius: number;
  length: number;
  /** ノックバックの倍率（重いほど小さい。初速と最大距離に掛ける。衝撃波・弾きの押しにも効く） */
  knockback: number;
  /** ひるみ時間の倍率（STAGGER.duration に掛ける。揺れの周期も同じだけ伸び縮みする） */
  stagger: number;
}
/** 敵の体格 3 種（PBI-69a。層 enemyBody）。中は ENEMIES と倍率 1 = 層 OFF と同じ */
export const ENEMY_BODY = {
  sizes: {
    small: { radius: 0.3, length: 0.6, knockback: 1.4, stagger: 1.35 },
    medium: { radius: ENEMIES.radius, length: ENEMIES.length, knockback: 1, stagger: 1 },
    large: { radius: 0.6, length: 1.1, knockback: 0.55, stagger: 0.6 },
  } as Record<EnemySize, EnemyBodySpec>,
  /** 敵 1 体ずつの体格（ENEMIES.distances と同じ並び）。各 2 体を、間合いの内（1.6/2.0/2.2m）と外（3.2/3.8/3.0m）に 1 体ずつ */
  assign: ['small', 'large', 'medium', 'small', 'large', 'medium'] as readonly EnemySize[],
};

/** 敵の体力と、倒れて戻るまで（PBI-82a。層 swHit。OFF = 減らず、倒れない）。プレイヤーの攻撃の hit イベントの damage だけで減る */
export const ENEMY_LIFE = {
  /** 体格ごとの体力（層 enemyBody OFF は全員が中） */
  hp: { small: 4, medium: 7, large: 12 } as Readonly<Record<EnemySize, number>>,
  /** 倒れ切るまでの時間 (s)・倒れる角度（度）・進みの何乗で倒れるか（大きいほど初めがゆっくり）。宙で倒した時は着地から */
  fallTime: 0.45,
  fallDeg: 90,
  fallEase: 2,
  /** とどめで吹き飛ぶ距離 (m。体格のノックバック倍率を掛ける)・途中の高さ (m)・飛び方（大きいほど出だしが速い）。倒れ切るまでの間に飛ぶ。宙で倒した時は飛ばない（PBI-82b） */
  flyDistance: 2.6,
  flyHeight: 0.7,
  flyEase: 1.8,
  /** 倒れる先に岩・木・崖の面があれば、その手前でもたれて止まる: 食い込みを許す深さ (m)、もたれる角度を探す回数（2 分法）、体に沿って崖を見る点の数、角度が 1 秒に増える上限（度。道が急に開いた時に跳ばない） */
  lean: { slack: 0.02, tries: 10, parts: 6, maxDegPerSec: 600 },
  /** 倒れ切ってから体が破片に分かれるまで (s。PBI-82b) */
  lieTime: 0.07,
  /** 破片になってから元の配置へ戻るまで (s) */
  returnDelay: 3.6,
  /**
   * 戻る時のプレイヤーとの最短距離（中心間 m）。元の配置がこれより近ければ、プレイヤーから aside m の輪を spots 等分した点のうち、
   * 条件を満たして元の配置に一番近い所へ戻る（どこも満たさなければ満たすまで待つ）
   */
  minPlayerDistance: 1.5,
  aside: 2,
  spots: 16,
};

/** とどめの手応え（PBI-82b。層 swHit）: 倒した一撃だけに足す物と、戻る時の合図。吹き飛びは ENEMY_LIFE.fly*、音は SFX.defeat / SFX.back */
export const DEFEAT_FX = {
  /**
   * ヒットストップ（step 数）: その tick の残りに extra を足し、少なくとも steps、合計は cap まで（同じ tick に何体倒しても 1 回分）。
   * もとの止めが長い一撃（ハンマーのジャンプ叩きつけなど）は cap を超えてよく、もとの残り + over = どの攻撃でもとどめの方が長い。
   * again 秒（ゲーム時間）以内に続けて倒した分には足さない（連撃・爆風で止まり続けないように）
   */
  stop: { steps: 10, extra: 2, cap: 12, over: 1, again: 0.2 },
  /** 当たった瞬間に飛び散る明るいかけら。height = 体の高さの何倍の所から出すか、speed/up = 横・上の速さ (m/s)、away = 吹き飛ぶ向きへの上乗せ (m/s)、size = 1 辺 (m) */
  chips: { count: 14, height: 0.6, speed: [2.5, 6] as const, up: [2, 6] as const, away: 3, size: [0.13, 0.26] as const, life: 0.5, color: 0xfff1b8 },
  /** 着地した体が分かれる破片（色は体の色）。size = 1 辺（体の半径の倍率） */
  shatter: { count: 18, speed: [0.5, 2.6] as const, up: [1.5, 4.5] as const, away: 1.2, size: [0.35, 0.8] as const, life: 1.1 },
  /** 戻る合図: 足元の輪が ringFrom → ringTo (m) に縮み、まわりから count 個のかけらが上がる。spread = 出る輪の半径（体の半径の倍率）、ringWidth = 太さ（外径の割合） */
  back: { ringFrom: 1.6, ringTo: 0.5, ringTime: 0.4, ringWidth: 0.12, ringSegments: 40, ringOpacity: 0.9, ringLift: 0.03, count: 8, spread: 1.3, up: [2.5, 4] as const, size: 0.09, life: 0.45, color: 0xffffff },
  /** 破片の動き: 重力 (m/s²)・床で跳ね返る割合・床で残る横の速さと回転の割合・回転の最大 (rad/s)・消える前に縮む時間 (s) */
  gravity: 16,
  bounce: 0.35,
  slide: 0.55,
  spin: 14,
  shrinkTime: 0.3,
  /** 同時に出せる破片の数（6 体がほぼ同時に倒れても足りる数）と、ばらつきの種 */
  poolSize: 200,
  seed: 82,
};

/**
 * 敵の武器振り（PBI-69b。層 enemyWeapon。敵 AI ON の時だけ）。モーション・判定・見た目は武器定義（src/weapons）の 1 段目をそのまま使い、
 * 予兆は ENEMY_AI.telegraphTime、振り終わりの硬直は 武器の recovery + ENEMY_AI.recoverTime
 */
export const ENEMY_WEAPON = {
  /** 体格 → 武器の id（層 enemyBody OFF は全員が中） */
  bySize: { small: 'twin', medium: 'sword', large: 'hammer' } as Record<EnemySize, string>,
  /** 予兆の間に武器を後ろへ引く角度（度。見た目だけ）。溜め（windup）のある武器は溜めの windupBack を使うので引かない */
  telegraphBackDeg: 40,
  /** 体がモデルの時だけ telegraphBackDeg の代わりに使う、系統ごとの角度（見た目だけ。PBI-74f）。deg = 引き切る角度（振り始めの 1 tick でこの角度だけ戻るので、大きくすると武器が飛んで見える）、ease = 早めに引く強さ（1 = 一定の速さ）。一周は刃 2 本が反対向きで動きが目立たないので、予兆の前半で引き切って構えたまま止める。省略 = telegraphBackDeg を一定の速さで */
  modelBack: { spin: { deg: 39, ease: 4 } } as Partial<Readonly<Record<SwingFamily, { deg: number; ease: number }>>>,
  /** 体がモデルの時の縦振りの武器（見た目だけ。PBI-74d2）: 待機・接近中の柄の角度（度。水平前方 0）と、予兆の進みの何乗で頭上へ上げるか */
  slamReadyDeg: 15,
  slamRaiseEase: 0.8,
  /** 時間の比較の余裕 (s)。固定 tick の足し算の端数で 1 tick 延びないように */
  timeEpsilon: 1e-6,
};

/**
 * 敵の連撃（PBI-69c。層 enemyChain。層 enemyWeapon が ON の時だけ）。段・硬直・連携の猶予（linkWindow）・硬直の切り上げ（cancelWindow）は
 * 武器定義の chain の値をそのまま使い、ここには敵だけの値（どこまで・どれだけ遅れて次を出すか）を置く。仮値（調整は PBI-69h）
 */
export const ENEMY_CHAIN = {
  /** 段を引く時に、プレイヤー側の ON/OFF に関係なく ON として読む連携の層（剣・二刀は swWeapon が ON の時だけ段を持つ） */
  layerOn: { swWeapon: true } as Partial<Record<LayerId, boolean>>,
  /**
   * 体格ごと: maxSteps = 出す段数の上限（武器の段数より多くは出ない。1 = 連撃しない）、
   * inputDelay = 振り終わりから次の段を入力するまでの遅れ（秒。硬直中なら先行入力として硬直明けに出る。硬直 + linkWindow を超えると続かない）。
   * 大のハンマーは chain を持たないので 1 段
   */
  bySize: {
    small: { maxSteps: 3, inputDelay: 0.05 },
    medium: { maxSteps: 2, inputDelay: 0.12 },
    large: { maxSteps: 1, inputDelay: 0.2 },
  } as Record<EnemySize, { maxSteps: number; inputDelay: number }>,
};

/**
 * 敵同士の戦闘（PBI-69d。層 enemyBattle。敵 AI ON の時だけ）。接近・予兆・硬直は ENEMY_AI、振りは ENEMY_WEAPON / ENEMY_CHAIN、体格は ENEMY_BODY のまま。
 * ここには陣営・乱数・当たった時の押しだけを置く。仮値（調整は PBI-69h）
 */
export const ENEMY_BATTLE = {
  /** 乱数の種（陣営分けと迷い）。層を ON にするたびにこの種で最初から始める */
  seed: 1,
  /** 行動に入る前（攻撃後・ひるみ後・開始時）に足す迷いの時間の範囲 (s) */
  hesitate: { min: 0, max: 0.5 },
  /** 当たった相手の押し（初速 m/s・総移動の上限 m）。体格の倍率（ENEMY_BODY.knockback）が両方に掛かる。ひるみの長さは STAGGER × 体格 */
  push: { speed: 6, maxDistance: 1.0 },
  /**
   * 踏ん張り: true の体格は、予兆が終わって振り（溜めを含む）に入ってから振り終わるまで、当たっても押されず・ひるまない（当たりには数える）。
   * 大のハンマーは予兆 + 溜め + 振り下ろしが約 2s あり、小・中の攻撃に毎回潰されて一度も当てられないため。予兆の間に当てれば今までどおり潰せる
   */
  armor: { small: false, medium: false, large: true } as Record<EnemySize, boolean>,
  /** 陣営の色（足元の輪） */
  teamColors: [0x38bdf8, 0xfacc15] as readonly number[],
  /** 足元の輪（内径・外径は体の半径に対する倍率、y は床からの高さ m） */
  ring: { inner: 1.15, outer: 1.45, segments: 32, y: 0.02 },
  /**
   * 一括実行（PBI-69e。`__battle.report()` / scripts/battle-table.mjs）: 対戦する体格の組（陣営 0 と 1。3 対 3）・乱数の種・1 回の長さ (tick)。
   * stallSteps = step を送っても戦闘が進まない時（停止・比較モードの読み込み中など）に諦めるまでの数
   */
  report: {
    matchups: [['small', 'small'], ['medium', 'medium'], ['large', 'large'], ['small', 'medium'], ['small', 'large'], ['medium', 'large']] as readonly (readonly [EnemySize, EnemySize])[],
    seeds: [1, 2, 3] as readonly number[],
    ticks: 3600,
    /** 狙いの切り替え回数を比べる保持時間 (s)（PBI-69f。scripts/target-compare.mjs） */
    holdTimes: [0, 0.25, 0.5, 0.75, 1] as readonly number[],
    /** 命中率・受付を比べる踏み込みの上限 (m) と受付の猶予 (tick)（PBI-69g。scripts/timing-compare.mjs） */
    lungeMaxes: [0, 0.2, 0.4, 0.6, 0.8] as readonly number[],
    linkGraces: [0, 2, 4, 6, 8] as readonly number[],
    stallSteps: 120,
  },
};

/**
 * 敵の狙い選び（PBI-69f。層 enemyTarget）。点数 = 距離・向き・相手の硬直の重み付きの和で、一番高い相手を狙う（敵同士の戦闘の中だけ）。
 * 予兆の間の向き直りの上限（turnSpeed）はプレイヤーを狙う時にも効く。仮値（調整は PBI-69h）
 */
export const ENEMY_TARGET = {
  /** 近さの重みと、点数が 0 になる距離 (m) */
  distanceWeight: 1,
  range: 6,
  /** 今の向きに近い相手の重み（真後ろで 0） */
  facingWeight: 0.3,
  /** 相手がひるみ・硬直で攻撃していない時に足す点 */
  stunWeight: 0.2,
  /** 狙いを変えてから、次に変えられるまでの時間 (s)。0 = 毎 tick 選び直す */
  holdTime: 0.5,
  /** 予兆の間に向き直れる速さの上限 (rad/s) */
  turnSpeed: 6,
};

/**
 * 敵のタイミングずれ補正（PBI-69g。層 enemyTiming。層 enemyWeapon が ON の時だけ。プレイヤーを狙う時にも効く）。
 * 踏み込み = 判定が出る時に的が間合いの少し外なら、的の方へ動いて詰める。猶予 = 連撃の受付（武器の linkWindow）を延ばす。仮値（調整は PBI-69h）
 */
export const ENEMY_TIMING = {
  /** 1 振りで踏み込む距離の上限 (m)。0 = 踏み込まない。間合いの外へこれより離れた相手には動かない */
  lungeMax: 0.4,
  /** 間合いの端からこれだけ内側まで詰める (m)。上限に含む */
  lungeInside: 0.05,
  /** 踏み込みにかける時間 (s)。速さの上限 = lungeMax / lungeTime。溜めのある武器は判定が出る時に踏み込み終わる */
  lungeTime: 0.1,
  /** 連撃の受付を延ばす長さ (tick)。0 = 武器の linkWindow のまま（押した相手は待っても戻らず、踏み込みだけで足りるので既定は 0。[Q-69g]） */
  linkGrace: 0,
};

/** 体格 1 つ分の、調整後の値（層 enemyTuned） */
export interface EnemyTunedSpec {
  /** 予兆の長さ (s)。ENEMY_AI.telegraphTime の代わり */
  telegraphTime: number;
  /** 溜めの長さ (s)。武器の windup の代わり（溜めのある武器だけ。省略 = 武器のまま） */
  windup?: number;
  /** 振り終わりから次の段を入力するまでの遅れ (s)。ENEMY_CHAIN.bySize の inputDelay の代わり */
  inputDelay: number;
  /** 踏ん張り。ENEMY_BATTLE.armor の代わり */
  armor: boolean;
}
/**
 * 敵の調整後の値の組（PBI-69h。層 enemyTuned。層 enemyWeapon が ON の時だけ。次の予兆・振りから効く。プレイヤーを狙う時にも効く）。
 * 選んだ理由と前後の表は docs/FINDINGS.md「敵の調整」、比べ直すのは scripts/tuned-compare.mjs
 */
export const ENEMY_TUNED: Record<EnemySize, EnemyTunedSpec> = {
  small: { telegraphTime: 0.6, inputDelay: 0.05, armor: false },
  medium: { telegraphTime: 0.8, inputDelay: 0.05, armor: false },
  large: { telegraphTime: 0.6, windup: 0.3, inputDelay: 0.2, armor: true },
};

/** 敵の守りの種類（PBI-80a ステップバック・80b 受け流し）。動きは game/enemyDefend.ts の MOVES */
export type EnemyDefendMove = 'stepback' | 'parry';
/**
 * 敵の守りの選択（PBI-80a。層 enemyDefend = 大スイッチ swEnemy。敵 AI ON の時だけ。敵同士・プレイヤー相手の両方）。
 * 自分に来る攻撃 1 つにつき 1 回、chance の確率で守りを出す。攻撃の後の硬直・振りの途中・ひるみの間は出さない（隙は残す）
 */
export const ENEMY_DEFEND = {
  /** 乱数の種と、敵同士の戦闘の seed を混ぜる時の掛け数 */
  seed: 80,
  seedStep: 1009,
  /** 相手の判定が出るまでの残りがこれ以下になったら選ぶ (s)。長いと下がり終わりに届き、短いと下がり切る前に当たる */
  decideLead: 0.2,
  /** 当たる円の外でも、これだけ近ければ自分への攻撃とみなす (m)（相手の踏み込みの分） */
  margin: 0.4,
  /** プレイヤーの振りは、向きから左右これ以内の敵だけが自分への攻撃とみなす（度） */
  playerArcDeg: 100,
  /** 守りを出してから次に出せるまで (s)。続けて逃げ回らない */
  cooldown: 1.2,
  /** 守りごとの確率（合計 1 以下。残り = 守らない）。相手（敵 / プレイヤー）× 体格。大は踏ん張りで受けるので下がらない */
  chance: {
    enemy: { small: { stepback: 0.15, parry: 0.1 }, medium: { stepback: 0.6, parry: 0.3 }, large: { stepback: 0, parry: 0 } },
    player: { small: { stepback: 0.25, parry: 0.1 }, medium: { stepback: 0.35, parry: 0.15 }, large: { stepback: 0, parry: 0 } },
  } as Record<'enemy' | 'player', Record<EnemySize, Record<EnemyDefendMove, number>>>,
  /**
   * ステップバック: distance = 下がる距離 (m)、time = かける時間 (s)、ease = 出だしの速さ（1 = 一定、大きいほど始めが速い）、wait = 下がった後の待ち (s)。
   * 下がる先が岩・幹・崖・地面の端なら shrink (m) ずつ縮め、minDistance (m) 未満なら下がらない。cliffGap = 崖の縁・面から体の外に残す余裕 (m)
   */
  stepback: { distance: 1.3, time: 0.3, ease: 2, wait: 0.05, minDistance: 0.4, shrink: 0.1, cliffGap: 0.1 },
  /**
   * 受け流し（PBI-80b）: 選んだ攻撃だけを武器で弾く。raise = 武器を上げ切って弾けるまで (s。それより早い当たりは受ける)、hold = 判定が出てから構え続ける時間 (s)、
   * follow = 弾いた後に武器を払い切るまで (s)、wait = 終わった後の待ち (s)。ready / swept = 構え・払った後の武器の角度（度。yaw = 正面から左、pitch = 上）、sweepEase = 払いの出だしの速さ
   */
  parry: {
    raise: 0.05, hold: 0.4, follow: 0.25, wait: 0.05,
    ready: { yaw: 65, pitch: 50 }, swept: { yaw: -80, pitch: 15 }, sweepEase: 3,
    /** 弾かれた敵の押し（速さ m/s・上限 m。ひるみも出る = 連撃が止まる）と、プレイヤーの攻撃を弾いた時の止め (step) */
    recoil: { speed: 5, maxDistance: 0.6 },
    hitStopSteps: 5,
    /** 火花: 色・数・守る側から攻める側への位置の割合・高さ (m。HIT_SPARK.offsetY に足す)。ヒットの火花・プレイヤーのパリィと色で分ける */
    sparks: { color: 0x67e8f9, count: 14, along: 0.35, y: 0.35 },
  },
  /**
   * 反撃（PBI-80c）: ステップバックの後・受け流しで弾いた後に、守った相手へすぐ振り返す。chance = 確率（相手 × 体格 × 守り。出さない時はふだんの行動へ戻る）、
   * telegraph = 予兆の長さ (s。色と構えはふだんの予兆と同じ。プレイヤーが見てから避けられる長さを保つ)、stepTime = 予兆の最後のこの時間で踏み込む (s)、
   * stepMax = 踏み込みの上限 (m。止まる距離 ENEMY_AI.stopDistance まで。行き先は予兆の始めの相手の位置で決め、追いかけない)
   */
  counter: {
    chance: {
      enemy: { small: { stepback: 0.5, parry: 0.5 }, medium: { stepback: 0.5, parry: 0.5 }, large: { stepback: 0, parry: 0 } },
      player: { small: { stepback: 0.5, parry: 0.5 }, medium: { stepback: 0.5, parry: 0.5 }, large: { stepback: 0, parry: 0 } },
    } as Record<'enemy' | 'player', Record<EnemySize, Record<EnemyDefendMove, number>>>,
    telegraph: 0.5, stepTime: 0.25, stepMax: 1.6,
    /** 反撃を決める乱数の種（守りの乱数とは別の列）を ENEMY_DEFEND.seed からずらす数 */
    seedOffset: 7,
  },
  /** 時間の比較の余裕 (s) */
  timeEpsilon: 1e-6,
};

/** フィール層の定義。既定はすべて OFF（層0 = ベースライン） */
/**
 * 層の既定（PBI-73a）: except の層以外は全部 ON（敵 AI も）。except は理由つきで、例外の一覧はここだけに置く（PBI-73b のパネルもこれを読む）。
 * URL に base=off を付けると以前の既定（LAYERS の defaultOn / ENEMY_AI.defaultOn）に戻る（smoke 用。73e で消す）。読むのは engine/layers.ts の layerDefault
 */
export const LAYER_DEFAULT = {
  urlKey: BASE_URL_KEY,
  baseOff: 'off',
  except: {
    enemyBattle: '敵がプレイヤーを狙わなくなるモード切替',
  } as Readonly<Record<string, string>>,
};

/** フィール層の一覧。defaultOn は URL の base=off の時の既定（ふだんの既定は LAYER_DEFAULT） */
export const LAYERS = [
  /**
   * 打撃の手応え（PBI-73d2b1a）: 大スイッチと同じ id の層。ヒットストップ・火花・斬撃の軌跡（HIT_FEEDBACK_PARTS）、効果音、敵の被弾リアクション（ノックバック・白フラッシュ・つぶれ・よろめき）、
   * ダメージ数字（DAMAGE_NUMBERS）、コンボ表示（COMBO）、パッドの振動（PAD_RUMBLE。読むだけでゲームの状態は変えない。非対応ブラウザ・未接続では呼ばない）を
   * これ 1 つで ON/OFF する。OFF = どれも出ない。属する細かい層はない
   */
  { id: 'swHit', label: '打撃の手応え', defaultOn: false },
  /**
   * カメラ（PBI-73d2b2）: 大スイッチと同じ id の層。ヒットの揺れ・ヒットの微ズーム・俯瞰/寄りの視点切替・体の透かし（プレイヤーの体が敵・プロップの陰になった部分を単色で重ねる）を
   * これ 1 つで ON/OFF する。OFF = 揺れ・ズームなし、S011 の視点、陰の体は隠れたまま。属する細かい層はない
   */
  { id: 'swCamera', label: 'カメラ', defaultOn: false },
  /**
   * モデル（PBI-74a）: 大スイッチと同じ id の層。プレイヤーを関節つきの人型（PLAYER_RIG・PLAYER_MOTION）、敵を体格ごとのモデル（ENEMY_MODEL。PBI-74c）で描く。見た目だけで、当たり・位置・状態は変えない。
   * OFF = カプセルと体の向きの目印。属する細かい層はない
   */
  { id: 'swModel', label: 'モデル', defaultOn: false },
  /**
   * ステージ（PBI-75a1）: 大スイッチと同じ id の層。地面を起伏のある地形（STAGE・STAGE_KINDS）にし、地面にいるプレイヤーと敵の足元を地面の高さに乗せる。横の移動・当たり（x/z）は変えない。
   * OFF = 平らな床と格子（地形を作らない）。属する細かい層はない
   */
  { id: 'swStage', label: 'ステージ', defaultOn: false },
  /** 攻撃の向き固定（PBI-36）: 攻撃開始時の向きを、振り・連携の段・硬直・連携猶予のあいだ使い続ける（移動入力では回らない）。OFF = 段ごとに player.facing を読み直す（S013）。全武器 */
  { id: 'attackFacingLock', label: '攻撃の向き固定', defaultOn: true },
  /** 敵タップで攻撃（PBI-39b）: スマホは敵をタップ、PC は敵をクリックすると、その敵の方向へ向き直って振る（攻撃の向き固定の開始値）。敵以外のタップ/クリックは従来どおり。OFF = S013（マウスは無視、タップは左右の領域どおり）。全武器 */
  { id: 'tapAttack', label: '敵タップで攻撃', defaultOn: true },
  /** 間合い詰め（PBI-39c）: 敵タップで狙った敵が武器の間合い（判定の半径/長さ）の外なら、振る前にその敵へ踏み込む。距離・速さ・上限は武器ごと（LUNGE）。OFF = 39b（その場で振る）。全武器（ハンマーは既定で詰めない） */
  { id: 'lunge', label: '間合い詰め', defaultOn: true },
  /** 移動と攻撃の結びつき（PBI-36b）: 振り始めに体が攻撃方向へ素早く向き直り（MOMENTUM.turnTime）、移動の勢いを踏み込み・ノックバックに上乗せ。OFF = 36 のみ（体 = 移動の向き、上乗せなし）。全武器 */
  { id: 'momentumLink', label: '移動と攻撃の結びつき', defaultOn: false },
  /** ソフトエイム（PBI-39）: 攻撃開始時に向きから ±SOFT_AIM.angleDeg・range 内の敵へ向きを吸着（strength で補間）。狙う敵は重み付きスコア（タップ > 直前に当てた敵 > 当てやすさ）。全体の既定は OFF、槍に切り替えると ON（SPEAR_MOVES.layerOn）。OFF = 補正 0（39b/39c のまま） */
  { id: 'softAim', label: 'ソフトエイム', defaultOn: false },
  /**
   * 防御（PBI-73e1a1・73e1a2）: 大スイッチと同じ id の層。これ 1 つで次をまとめて ON/OFF する。
   * プレイヤーの被弾（PLAYER_HURT。敵 AI の攻撃が当たるとのけぞり・点滅・短い操作不能・HP 表示。体力処理なし）、
   * 防御入力と回避・ガード（DEFENSE。スマホ: 右下の防御ボタン、PC: Shift+攻撃。タップ=回避、押し続け=ガード。攻撃と防御は排他）、
   * 回避の無敵・すり抜け・ジャスト回避（JUST_EVADE。短いスロー + 残像）、
   * 受けて弾く（GUARD_BOUNCE。ガード中に正面から受けると被弾せず、敵が大きくのけぞる）、
   * いなして逆襲（PARRY。当たる瞬間の防御入力でパリィ → スロー、反撃は吸着・必中・ダメージ倍率。窓内なら弾きより優先）、
   * 溜めて返す（CHARGE_COUNTER。swWeapon の押し続け溜め中に受けると吸収して溜め段階が進み、離すと返し技。返し技は振り始め〜着弾も受けて止まらない）、
   * 受けの手応え（GUARD_FX の火花/閃光と SFX.guard の音 = swHit も ON の時だけ鳴る、実被弾のヒットストップ）。
   * OFF = 当たると発光だけ、Shift+攻撃は通常の攻撃、防御ボタンなし、溜め中に当たっても溜めは続く。属する細かい層はもうない
   */
  { id: 'swDefense', label: '防御', defaultOn: false },
  /**
   * 武器の技と演出（PBI-73d1a）: 大スイッチと同じ id の層。細かい層を消した技はこれ 1 つで ON/OFF する。OFF = 各武器の最初の挙動（技なし）。
   * 属する細かい層はもうない（PBI-73d2a2）。base=off では layerOn に書いた武器だけ ON
   */
  { id: 'swWeapon', label: '武器の技と演出', defaultOn: false },
  /**
   * ジャンプ（PBI-73e1b1a）: 大スイッチと同じ id の層。これ 1 つで次をまとめて ON/OFF する。
   * ジャンプ（JUMP。F / ジャンプボタンで跳ぶ。空中は横移動だけで攻撃・防御は始められない。敵の攻撃の当たりは高さを見ない）、
   * 可変ジャンプ（JUMP.shortHeight。上昇中に離すと低く終わる = 押した長さで高さが変わる）、
   * 先行入力（JUMP.bufferTime。着地の少し前に押したジャンプを覚えておき、着地した tick に跳ぶ）、
   * コヨーテタイム（JUMP.coyoteTime。跳ばずに縁を離れた後も、猶予の間は跳べる）、
   * 練習用の段差（JUMP_STEP。敵の輪の奥の台。上からは乗れ、横は壁。敵と弾は無視する）、
   * 頂点の滞空（JUMP_HANG。頂点の前後だけ重力を弱めて少し浮く）、落下の重力増（JUMP_FALL。滞空の帯を抜けたら重力を強めて速く落ちる）、
   * 角の補正（JUMP_CORNER。段差・崖の角に足がわずかに掛かったまま下がり始めたら、縁の内側へ寄せて乗せる）。滞空・重力増・角の補正は、跳ばずに縁から落ちる間は効かない（滞空・重力増は急降下中も）、
   * 叩きつけ（JUMP_SLAM。空中で攻撃を押すと急降下し、着地で足元の半径内の敵に当たる。ジャンプと攻撃の同時押しは頂点で降りる。全武器共通）、
   * 叩きつけの止め（JUMP_SLAM_STOP。当たった着地で、叩き始めた高さに応じてヒットストップを足す）、
   * 叩きつけの沈み（JUMP_SLAM_SINK。着地でカメラを落差に応じて下へ沈ませ、減衰振動で戻す。当たる敵がいなくても沈む。層 swCamera も ON の時だけ）、
   * 叩きつけの輪（JUMP_SLAM_RING。着地点に当たりの半径まで広がる輪。当たる敵がいなくても出る）、叩きつけの予兆円（JUMP_SLAM_TELEGRAPH。急降下の間、真下の着地面に当たりの半径の円）。
   * OFF = 跳ばない・ジャンプボタンなし・段差なし（崖の縁から出た体は落ちて着地する）
   */
  { id: 'swJump', label: 'ジャンプ', defaultOn: false },
  /** 移動の加速・減速カーブ（PBI-20a1）: 走り出しは MOVE_ACCEL.accelTime 秒かけて最高速へ立ち上げ、離すと decelTime 秒かけて止まる（カーブの形は accelCurve / decelCurve）。OFF = 入力そのままの速度（S053） */
  { id: 'moveAccel', label: '移動 加速・減速', defaultOn: false },
  /** 草の揺れ（PBI-08a1。PROP_SWAY）: 敵の配置の周りにプリミティブの草むらを置き、振りの軌跡（武器の刃の線が tick 間に掃いた範囲）から届く距離以内の草が、振りの向きに倒れて戻る。当たり・空振りを問わない。見た目だけ（当たり・敵の動きは変えない）。OFF = 草を出さない */
  { id: 'propSway', label: '草の揺れ', defaultOn: false },
  /** 吊り下げ物の揺れ（PBI-08a2。PROP_HANG）: プレイヤーの初期位置の周りに柱から吊るしたランタンを置き、振りの軌跡（草の揺れと同じ刃の掃いた範囲）からの距離で振り子として揺らす。刃が当たる（hitRadius 以内）と大きく、風圧だけ（windReach 以内）なら小さく。見た目だけ（当たり・敵の動きは変えない）。OFF = 吊り下げ物を出さない */
  { id: 'propHang', label: '吊り下げ物の揺れ', defaultOn: false },
  /** 樽が転がる（PBI-08b1。PROP_ROLL）: プレイヤーの初期位置の周りに樽・木箱を置き、刃（草の揺れと同じ刃の掃いた範囲）が当たると振りの向きに押し出し、樽は転がり木箱は滑って地面の摩擦で止まる。見た目だけ（当たりを吸わない。敵・プレイヤーの動きは変えない）。OFF = 樽・木箱を出さない */
  { id: 'propRoll', label: '樽が転がる', defaultOn: false },
  /** 木箱が壊れる（PBI-08b2。PROP_BREAK）: 層 propRoll の木箱に刃が breakHits 回当たる（1 振り 1 回）と割れて破片が飛び、debrisLife 秒で消える。層 propRoll OFF でも木箱だけを置き（樽は出さない）、動かさずに割る（PBI-08b4）。その時の木箱は敵・プレイヤーが通れない静的な障害物（足跡 crateSize 角。割れたら通れる。PBI-08b5）。当たり（攻撃）は変えない。OFF = 木箱は割れない（08b1 の滑るだけ。propRoll も OFF なら何も置かない） */
  { id: 'propBreak', label: '木箱が壊れる', defaultOn: false },
  /** 敵の体格 3 種（PBI-69a。ENEMY_BODY）: 6 体を小・中・大 各 2 体にし、大きさ（見た目と当たり）・ノックバック・ひるみ時間を変える。OFF = 全員が中（以前と同じ） */
  { id: 'enemyBody', label: '敵 体格 3 種', defaultOn: false },
  /** 敵の武器振り（PBI-69b。ENEMY_WEAPON）: 敵 AI の攻撃を、体格ごとの武器（小=二刀・中=剣・大=ハンマー）の 1 段目の振りと判定にする。OFF = 以前の円の攻撃 */
  { id: 'enemyWeapon', label: '敵 武器を振る', defaultOn: false },
  /** 敵の連撃（PBI-69c。ENEMY_CHAIN）: 振りの後、硬直中〜linkWindow 内に相手が次の段の間合いにいれば、武器の連携（chain）の次の段を予兆なしで出す。層 enemyWeapon が ON の時だけ。OFF = 1 段だけ */
  { id: 'enemyChain', label: '敵 連撃', defaultOn: false },
  /** 敵同士の戦闘（PBI-69d。ENEMY_BATTLE）: 敵が 2 陣営（足元の輪の色）に分かれ、近い相手を狙って戦う。当たるとノックバックとひるみ（HP・死亡なし）。ON で全員を初期位置へ戻して始める。敵 AI が ON の時だけ。OFF = 全員がプレイヤーを狙う */
  { id: 'enemyBattle', label: '敵 同士で戦う', defaultOn: false },
  /** 敵の狙い選び（PBI-69f。ENEMY_TARGET）: 敵同士の戦闘で、近さ・向き・相手の硬直の点数で狙いを選び、保持時間が過ぎるまで変えない。予兆の間は旋回速度の上限内で向き直る。OFF = 一番近い相手を狙い、向きは即座に合わせる */
  { id: 'enemyTarget', label: '敵 狙いを選ぶ', defaultOn: false },
  /** 敵のタイミングずれ補正（PBI-69g。ENEMY_TIMING）: 判定が出る時に相手が間合いの少し外なら踏み込んで詰め、連撃の受付を数 tick 延ばす。層 enemyWeapon（猶予は enemyChain も）が ON の時だけ。OFF = 補正なし */
  { id: 'enemyTiming', label: '敵 ずれを補正', defaultOn: false },
  /** 敵の調整後の値（PBI-69h。ENEMY_TUNED）: 体格ごとの予兆・溜めの長さ、連撃の次の段の入力遅れ、踏ん張りを調整後の組に切り替える。層 enemyWeapon（入力遅れは enemyChain も）が ON の時だけ。OFF = 69g までの値 */
  { id: 'enemyTuned', label: '敵 調整後の値', defaultOn: false },
  /** 敵の守り（PBI-80a。ENEMY_DEFEND）: 自分に来る攻撃に合わせて、確率でステップバック・受け流しをする（敵同士・プレイヤー相手）。OFF = 守らない（乱数も引かない） */
  { id: 'enemyDefend', label: '敵 守る', defaultOn: false },
] as const;

/**
 * ソフトエイム（PBI-39。層 softAim）。攻撃開始時、向きから ±angleDeg かつ range(m) 以内の敵を候補にし、重み付きスコアが最大の敵へ
 * 向きを strength(0..1) の割合だけ回す（1 = 敵の中心へ真っすぐ、0 = 補正なし）。選んだ敵は combat の target（39c の間合い詰めの対象）になる。
 * タップした敵（39b）は範囲外でも候補にし、選ばれたら敵タップと同じく真っすぐ向く。
 * スコア = tapWeight x タップ + recentWeight x 直前に当てた敵（recentGrace 秒以内） + angleWeight x (1 - 角度ずれ/angleDeg)
 *        + distWeight x (1 - 距離/range) + crowdWeight x (その敵へ向けた時に判定形状へ入る他の敵の数)
 */
export const SOFT_AIM = {
  /** 吸着する角度の範囲（度。向きから左右それぞれ） */
  angleDeg: 30,
  /** 吸着する距離の上限（m） */
  range: 6,
  /** 補正の強さ（0 = なし、1 = 敵の中心へ真っすぐ） */
  strength: 0.85,
  /** 重み: タップした敵（最優先にするため他の合計より十分大きく） */
  tapWeight: 100,
  /** 重み: 直前に当てた敵 */
  recentWeight: 2,
  /** 直前に当てた敵を優先する猶予（秒。ゲーム時間） */
  recentGrace: 1.5,
  /** 重み: 角度ずれの小ささ */
  angleWeight: 1,
  /** 重み: 距離の近さ */
  distWeight: 0.5,
  /** 重み: 巻き込める他の敵の数（1 体あたり） */
  crowdWeight: 0.3,
};


/**
 * 移動と攻撃の結びつき（PBI-36b。層 momentumLink）。攻撃の向きは移動から独立のまま（PBI-36）。
 * 体の向き（Player.bodyFacing）は段の開始で攻撃の向きへ turnTime 秒で回り、振り終わりまで保つ（硬直・猶予中は移動の向きに戻る）。
 * 段の開始時の移動速度のうち攻撃の向きの成分 v(m/s, 0 以上) から、振り始めに 前へ v x stepCoef(m) を stepTime 秒（イーズアウト）で踏み込む。
 * ノックバック: 押し距離に 1 + knockbackCoef x (v / PLAYER.speed) を掛ける。
 */
/**
 * 移動の加速・減速カーブ（PBI-20a1。層 moveAccel）。速度 = 入力 × PLAYER.speed × 倍率 m（0..1）。
 * 入力あり: 進み u を dt / accelTime ずつ進め m = 1 − (1 − u)^accelCurve（1 = 直線、大きいほど出だしが速い）。
 * 入力なし: 最後の入力の向きのまま、進み u を dt / decelTime ずつ進め m = (1 − u)^decelCurve（大きいほど止まり始めが速く尾が長い）。
 * 段階の切替では今の m から u を逆算するので速度は途切れない。時間 0 = その tick で最高速/停止
 */
export const MOVE_ACCEL = {
  /** 止まった状態から最高速までの秒数 */
  accelTime: 0.1,
  /** 最高速から止まるまでの秒数 */
  decelTime: 0.1,
  /** 立ち上げのカーブの指数 */
  accelCurve: 2,
  /** 減衰のカーブの指数 */
  decelCurve: 2,
  /** 進み u がこれ以内で 1 に届いたら 1 とみなす（dt / 時間 の積み上げの誤差よけ） */
  epsilon: 1e-9,
};

export const MOMENTUM = {
  /** 回頭時間（秒）。0 = 即座 */
  turnTime: 0.05,
  /** 踏み込み係数（秒。移動速度 x これ = 上乗せの踏み込み距離 m） */
  stepCoef: 0.12,
  /** 上乗せの踏み込みにかける時間（秒） */
  stepTime: 0.12,
  /** ノックバックへの上乗せ係数（全速で 1 + これ 倍） */
  knockbackCoef: 0.5,
  /** 体の向きが攻撃の向きに揃ったとみなす差（ラジアン。smoke の回頭 tick 数用） */
  alignEpsilon: 1e-3,
  /** 体の向きの目印（層 ON の時だけ見える。体の前に付く小さな箱） */
  nose: { color: 0xfacc15, size: 0.18, forward: 0.4, height: 1.2 },
};

/** 敵タップで攻撃（PBI-39b） */
export const TAP_ATTACK = {
  /**
   * 吸着半径（m）。タップ位置から伸ばした視線と敵の縦軸（足元〜頭）の最短距離がこれ以下なら、その敵を狙う（嘘: 見た目 ENEMIES.radius 0.4 より広め）。
   * 複数該当したら最も近い敵
   */
  radius: 0.9,
  /** smoke で許す「敵の方向」と「攻撃の向き」の差（度）。向きは敵中心へ直接合わせるので実際は 0 */
  aimToleranceDeg: 0.5,
  /** 狙った敵の目印（足元の輪） */
  marker: {
    color: 0xfde047,
    opacity: 0.9,
    /** 表示時間（秒） */
    life: 0.35,
    /** 輪の内径・外径（m） */
    innerRadius: 0.55,
    outerRadius: 0.75,
    /** 消えるまでに広がる倍率 */
    growScale: 1.4,
    /** 床からの高さ（z ファイティング回避） */
    y: 0.03,
    segments: 32,
  },
};

/**
 * 間合い詰め（PBI-39c。層 lunge）。狙った敵（敵タップ）との距離が段の間合い（arc = 半径、line = 長さ）を超えていれば、振る前に踏み込む。
 * 止まる位置 = 敵から 間合い x stopRatio。踏み込む距離 = min(必要な距離, distance)。敵が maxRange より遠ければ詰めない（その場で振る）。
 * 嘘: 踏み込み終端でまだ間合いの外なら、snap(m) までその場で敵へ吸着して空振りさせない。
 * 武器ごと: distance = 1 回の踏み込みの最大距離(m)、speed = 踏み込む速さ(m/s)、maxRange = 詰める対象になる敵との距離の上限(m)。distance 0 = 詰めない
 */
export const LUNGE = {
  /** 止まる位置（間合いに対する割合。1 未満で間合いの内側に入り込む） */
  stopRatio: 0.8,
  /** 踏み込み終端の吸着量（m） */
  snap: 0.5,
  /**
   * ソフトエイム（層 softAim）で選んだ敵（タップした敵以外）へ詰める距離の倍率（PBI-48 / Q-6）。
   * 0 = タップした敵だけ詰める、1 = タップと同じ（S016 の挙動）
   */
  softAimScale: 1,
  /** 槍: 長く速く */
  spear: { distance: 2.6, speed: 18, maxRange: 8 },
  /** 大剣: 短く重く（遅い） */
  greatsword: { distance: 1.0, speed: 6, maxRange: 4.6 },
  /** 剣: 中 */
  sword: { distance: 1.6, speed: 12, maxRange: 4.4 },
  /** 二刀: 中 */
  twin: { distance: 1.6, speed: 12, maxRange: 3.8 },
  /** ハンマー: 詰めない（その場で叩く） */
  hammer: { distance: 0, speed: 8, maxRange: 0 },
};

/** 短押し/長押し（PBI-37）。押した時間が threshold 秒未満で離せば短押し技、threshold に達したら長押し技（ハンマーは HAMMER_SWING.chargeMin を使う） */
/**
 * 槍の突撃（PBI-46。層 swWeapon。槍だけ）。地面を holdSec 押し続けると、押した地面の点へ speed で突進する（距離は maxDistance で頭打ち、
 * minDistance 未満なら向き x minDistance）。点が取れない時（キー key の長押し・地面に当たらない）は向き x maxDistance。
 * 進路の敵（突進の向きに前 hitFront / 後ろ hitBack・横 hitHalfWidth 以内。1 回の突撃で 1 体 1 回）を、進路のどちら側にいるかで左右へ弾く
 * （横向き + 前向き forwardMix の向きに初速 knockSpeed・総移動 knockDistance。HitReaction.push なので knockback 層に関係なく動く）。
 * 入力の分け方（仮決定 2026-12-14）: 攻撃域（スマホ: 右半分の下 touchAttackZoneFrac）の長押し = 払い（holdMoves）、それより上の地面の長押し = 突撃。
 * 地面の短いタップ（holdSec 未満で離す）は離した時に通常の攻撃。PC は右クリック（mouseButton）長押しでマウス位置を狙う
 */
export const SPEAR_CHARGE = {
  weaponId: 'spear',
  /** 長押しのしきい値（秒。ゲーム時間） */
  holdSec: 0.35,
  /** 突進の最大距離（m） */
  maxDistance: 6,
  /** 押した点が近すぎる時の最短距離（m。向き x この距離） */
  minDistance: 1,
  /** 突進の速さ（m/s） */
  speed: 16,
  /** 進路の判定: 横の半幅・前・後ろ（m。プレイヤー中心から） */
  hitHalfWidth: 0.9,
  hitFront: 0.8,
  hitBack: 0.3,
  /** 弾く初速（m/s） */
  knockSpeed: 24,
  /** 弾く総移動の上限（m） */
  knockDistance: 2.5,
  /** 弾く向きの前方寄せ（0 = 真横、1 = 横と前が同じ割合） */
  forwardMix: 0.25,
  /** 進路の真上の敵（横ずれ 0）を弾く側（1 = 左、-1 = 右） */
  centerSide: 1,
  /** 1 体弾くごとのヒットストップ (step。層1 のヒットストップ部品 ON の時だけ) */
  hitStopSteps: 2,
  /** 1 体弾くごとのダメージ（PBI-58。ヒット数・連続ヒットに 1 回数える） */
  knockDamage: 2,
  /** スマホ: 右半分のうち下からこの割合は攻撃域（従来どおり攻撃）。それより上が地面（突撃の長押し） */
  touchAttackZoneFrac: 0.4,
  /** PC: 地面長押しの代わりのマウスボタン（2 = 右） */
  mouseButton: 2,
  /** 向き x 最大距離で突撃するキー（長押し） */
  key: 'KeyK',
  /** 突進先の目印（地面の輪）: 色・内外半径 (m)・分割数・不透明度・高さ */
  marker: { color: 0x7dd3fc, innerRadius: 0.35, outerRadius: 0.5, segments: 32, opacity: 0.85, y: 0.03 },
};

/**
 * 槍の突撃の見せ方（PBI-46b。層 swWeapon ON 中の部品。槍の突撃（mode 'knock'）だけ。大剣の突撃 'skewer' には付けない）。見た目だけでシミュレーションには触らない。
 * 部品 chargeStance: 突撃中だけ槍を体の前へ構える（握りを stanceHeight へ下げ・stanceBack だけ引き、穂先を stancePitchDeg 下げる）。S026 は突撃中に槍が見えない。
 * 部品 chargeDust: 突撃中、足元の少し後ろに土煙（地面の円が広がりながら上がって薄れる。dustSpacing m 進むごとに 1 つ、左右交互）と、
 *   突撃の始点〜今の位置の地面に軌跡の帯（突撃が終わると streakLife 秒で消える）。
 * strength は土煙・軌跡の不透明度の倍率（0 = 見えない）
 */
export const SPEAR_CHARGE_FX = {
  /** 土煙・軌跡の強さ（不透明度の倍率） */
  strength: 1,
  /** 構え: 穂先を下げる角度（度） */
  stancePitchDeg: 10,
  /** 構え: 握りの高さ (m。通常の振りは SPEAR.height)・握りを体の後ろへ引く量 (m) */
  stanceHeight: 0.6,
  stanceBack: 0.3,
  /** 構え: 穂先がこの高さ (m) より下がらないよう下げ角を頭打ちにする（地面に刺さらない） */
  tipMinHeight: 0.05,
  /** 土煙: この距離 (m) 進むごとに 1 つ・寿命 (s)・半径 (m。出た時 → 消える時)・寿命の間に上がる高さ (m) */
  dustSpacing: 0.35,
  dustLife: 0.45,
  dustRadiusStart: 0.18,
  dustRadiusEnd: 0.6,
  dustRise: 0.25,
  /** 土煙: 足元から後ろへ (m)・左右交互のずらし (m) */
  dustBack: 0.35,
  dustSide: 0.22,
  /** 土煙: 色・出た時の不透明度・フェードの指数・床からの高さ (m)・同時に出せる数・円の分割数 */
  dustColor: 0xc9a979,
  dustAlpha: 0.75,
  dustFadePower: 1.5,
  dustHeight: 0.03,
  dustMax: 32,
  dustSegments: 20,
  /** 軌跡: 色・幅 (m)・不透明度・突撃後に消えるまで (s)・床からの高さ (m) */
  streakColor: 0xe9dcc0,
  streakWidth: 0.45,
  streakAlpha: 0.5,
  streakLife: 0.4,
  streakHeight: 0.02,
  /** PBI-47b 部品 streakFade: 軌跡を後ろ（始点）ほど薄く。不透明度の倍率 = streakFadeMin + (1 - streakFadeMin) * (前からの割合)^streakFadePower。分割数 streakFadeSegments */
  streakFadeMin: 0,
  streakFadePower: 1.2,
  streakFadeSegments: 16,
};

/** PBI-46b の部品の切替（層 swWeapon ON 中のサブ切替。既定 ON） */
export const SPEAR_CHARGE_FX_PARTS = {
  chargeStance: { defaultOn: true },
  chargeDust: { defaultOn: true },
  /** PBI-47b: 軌跡を後ろほど薄く（OFF = S027 の一様な帯。chargeDust OFF なら帯自体が出ない） */
  streakFade: { defaultOn: true },
} as const;

export type SpearChargeFxPart = keyof typeof SPEAR_CHARGE_FX_PARTS;

/**
 * 大剣の突撃・串刺し切り上げ（PBI-47。層 swWeapon。大剣だけ）。入力・突進は SPEAR_CHARGE と同じ仕組み（src/game/spearCharge.ts を mode 'skewer' で流用）。
 * 進路の敵（前 hitFront / 後ろ hitBack・横 hitHalfWidth 以内。嘘: 吸着幅を槍より広く）を刃に串刺しにし、プレイヤーの前 carryFront の位置へ寄せて到達点まで運ぶ
 * （横ずれは carryLateralKeep 倍に縮める）。運ぶ間は carryHitInterval 秒ごとに短いヒットストップ carryHitStopSteps。
 * 到達点で切り上げ: 上へ初速 launchUp・重力 gravity で放物線、前へ launchForwardSpeed・総移動 launchForwardDistance で押す。切り上げのヒットストップ launchHitStopSteps（大きめ）。
 * 入力の分け方は槍と同じ（攻撃域より上の地面の長押し / 右クリック長押し / キー長押し）
 */
export const GREATSWORD_CHARGE = {
  weaponId: 'greatsword',
  /** 長押しのしきい値（秒） */
  holdSec: 0.35,
  /** 突進の最大距離（m） */
  maxDistance: 6,
  /** 押した点が近すぎる時の最短距離（m） */
  minDistance: 1,
  /** 突進の速さ（m/s。槍より遅め） */
  speed: 12,
  /** 串刺しの吸着判定: 横の半幅（嘘: 広め）・前・後ろ（m） */
  hitHalfWidth: 1.4,
  hitFront: 1.0,
  hitBack: 0.3,
  /** 運ぶ位置: プレイヤーの前 (m)・横ずれを残す割合（0 = 刃の線上に揃える） */
  carryFront: 1.0,
  carryLateralKeep: 0.3,
  /** 運ぶ間の短いヒットストップ (step) と間隔（秒）。串刺しにした瞬間も 1 回 */
  carryHitStopSteps: 1,
  carryHitInterval: 0.08,
  /** 切り上げ: 上への初速 (m/s)・重力 (m/s^2) */
  launchUp: 7,
  gravity: 20,
  /** 切り上げの前への押し: 初速 (m/s)・総移動 (m) */
  launchForwardSpeed: 6,
  launchForwardDistance: 1.5,
  /** 切り上げのヒットストップ (step。大きめ。層1 のヒットストップ部品 ON の時だけ)。振りのヒットストップ（HIT_STOP）とは別の値で、振りの上限にも数えない */
  launchHitStopSteps: 8,
  /** PBI-47b 部品 gcLaunchLift ON の時の打ち上げの最高点 (m。敵の足元の高さ)。初速は離散積分（LOOP.fixedDt）で最高点がこの値になるよう求める。OFF = launchUp（S027） */
  launchHeight: 2.2,
  /** PBI-58: 串刺し（敵 1 体につき 1 回）・切り上げ（1 体につき 1 回）のダメージ。どちらもヒット数・連続ヒットに数える */
  skewerDamage: 2,
  launchDamage: 3,
  touchAttackZoneFrac: 0.4,
  mouseButton: 2,
  key: 'KeyK',
  /** 突進先の目印 */
  marker: { color: 0xfca5a5, innerRadius: 0.4, outerRadius: 0.6, segments: 32, opacity: 0.85, y: 0.03 },
};

/**
 * 大剣の突撃の見せ方（PBI-47b。層 swWeapon ON 中の部品。大剣の突撃（mode 'skewer'）だけ）。
 * 部品 gcUpperArc: 切り上げた瞬間、到達点に縦の弧（突撃の向きの縦の面。前の下 → 上）を出し、arcLife 秒で薄れる。見た目だけ。
 * 部品 gcAirMark: 打ち上げた敵の真下に影（高いほど小さく薄い）と、地面から敵までの縦の線。見た目だけ。
 * 部品 gcLaunchLift: 打ち上げ高さを GREATSWORD_CHARGE.launchHeight で決める。OFF = 初速 launchUp（S027 の最高 0.97m）。
 * strength は弧・影・線の不透明度の倍率
 */
export const GREATSWORD_CHARGE_FX = {
  strength: 1,
  /** 弧: 中心の高さ (m)・半径 (m)・太さ (m)・前の下 → 上の角度（度。0 = 前、90 = 真上）・分割数 */
  arcCenterY: 1.0,
  arcCenterFwd: 0.3,
  arcRadius: 1.5,
  arcThickness: 0.35,
  arcFromDeg: -45,
  arcToDeg: 100,
  arcSegments: 32,
  /** 弧: 前の軸とカメラの視線（水平）のなす角の |sin| の下限（PBI-59。奥向きの突撃でも幅が見えるよう、これ未満なら面をカメラ側へ回す）。0 = S028（常に突撃の向き） */
  arcMinFacing: 0.6,
  /** 弧: 色・不透明度・濃いまま保つ秒数 (s。切り上げのヒットストップ中も見える)・その後に薄れて消えるまで (s)・フェードの指数 */
  arcColor: 0xffe2b0,
  arcAlpha: 0.9,
  arcHold: 0.15,
  arcLife: 0.45,
  arcFadePower: 1.5,
  /** 影: 色・不透明度（地面にいる時）・半径 (m。地面 → shadowFullHeight の高さで shadowRadiusMinMul 倍まで縮む)・床からの高さ (m) */
  shadowColor: 0x000000,
  shadowAlpha: 0.45,
  shadowRadius: 0.55,
  shadowRadiusMinMul: 0.5,
  /** 影: shadowFullHeight の高さでの不透明度の倍率（地面 1 → この値へ線形。PBI-59。0.5 = S028 と同じ見た目） */
  shadowAlphaMinMul: 0.5,
  shadowFullHeight: 3,
  shadowHeight: 0.02,
  shadowSegments: 24,
  /** 縦の線: 色・不透明度・太さ (m)。敵の高さが lineMinY 以下なら出さない */
  lineColor: 0xfff2c8,
  lineAlpha: 0.7,
  lineWidth: 0.05,
  lineMinY: 0.05,
  /** 同時に印を出せる敵の数 */
  markMax: 8,
};

/** PBI-47b の部品の切替（層 swWeapon ON 中のサブ切替。既定 ON） */
export const GREATSWORD_CHARGE_FX_PARTS = {
  gcUpperArc: { defaultOn: true },
  gcAirMark: { defaultOn: true },
  gcLaunchLift: { defaultOn: true },
} as const;

export type GreatswordChargeFxPart = keyof typeof GREATSWORD_CHARGE_FX_PARTS;

export const HOLD_MOVES = {
  /** しきい値（秒） */
  threshold: 0.2,
};

/**
 * 短押し/長押しの技の他武器への割り当て（PBI-37b。層 swWeapon ON の時だけ。仮値。しきい値は HOLD_MOVES.threshold と共用）。
 * 剣・大剣の段は COMBO_CHAIN の段と同じ形（arcDeg / startOffsetDeg / duration / recovery / radiusScale / damageScale / windup / windupBackDeg / easeIn）。
 * 長押しの windup は「しきい値まで押した後の溜め」（見た目は後ろへ引く）。OFF = S013（各武器の従来の振り・連携）
 */
export const HOLD_MOVES_WEAPONS = {
  /** 剣: 短押し=横薙ぎ（向きを中心に 150 度）、長押し=溜め回転斬り（一回転・少し広く・大ダメージ） */
  sword: {
    tap: { arcDeg: 150, startOffsetDeg: -75, duration: 0.2, recovery: 0.05, radiusScale: 1, damageScale: 1, windup: 0, windupBackDeg: 0, easeIn: 1 },
    hold: { arcDeg: 360, startOffsetDeg: 0, duration: 0.35, recovery: 0.2, radiusScale: 1.15, damageScale: 2, windup: 0.15, windupBackDeg: 40, easeIn: 1.5 },
  },
  /** 大剣: 短押し=縦斬り（slam: 頭上 raiseDeg → 前方 landDeg、判定は前方 forward 先の半径 radius の円）、長押し=溜め横薙ぎ */
  greatsword: {
    tap: { duration: 0.35, recovery: 0.15, raiseDeg: 100, landDeg: -15, easeIn: 1.8, forward: 2.2, radius: 1.2, damageScale: 1.3 },
    hold: { arcDeg: 200, startOffsetDeg: -100, duration: 0.45, recovery: 0.3, radiusScale: 1.1, damageScale: 2, windup: 0.3, windupBackDeg: 50, easeIn: 2.2 },
  },
  /** 小剣二刀: 短押し=剣舞（層 swWeapon の段を連打で進める。OFF なら従来の 1 段）、長押し=突進斬り（前へ dashDistance m を dashDuration 秒で進みながら扇） */
  twin: {
    hold: { arcDeg: 120, startOffsetDeg: -60, duration: 0.3, recovery: 0.2, radiusScale: 1.1, damageScale: 2, dashDistance: 3, dashDuration: 0.25,
      /** 進んでいる間の体当たりの判定（PBI-83）: 前 pathFront m・横 pathHalfWidth m 以内の敵は、刃の扇がまだ届いていなくても斬る（1 回の突進で 1 体 1 回）。
       *  突進は出だしが速く、刃が正面を向く前に敵を追い越すので、扇だけでは近い敵をすり抜ける */
      pathFront: 0.8, pathHalfWidth: 0.9 },
  },
};

/**
 * 溜めの強さ → 手応えの倍率（PBI-15d）。押し続け溜め（層 swWeapon）の振りのヒットだけに掛ける（hit.power がある時だけ）。
 * 倍率 = min + (max - min) * 強さ。min = 強さ 0 の倍率、max = 強さ 1（溜め切り）の倍率。
 * 強さは HAMMER_SWING.minPower（早離し）〜 1。max 1 なら溜め切りは S010 と同じ手応え。
 * hitStop はヒットストップの step 数と 1 振りの上限、knockback は初速と最大距離、shake はトラウマ加算に掛ける。
 */
/** min = 最小溜め、max = 溜め切りの倍率（PBI-15e） */
export const CHARGE_FEEL = {
  hitStop: { min: 0.1, max: 1 },
  knockback: { min: 0.1, max: 1 },
  shake: { min: 0.2, max: 1 },
};

export type LayerId = (typeof LAYERS)[number]['id'];

/**
 * 大スイッチ（PBI-73b1）: パネル・URL（id=1/0）・比較の cmp= で層をまとめて切り替える。並び = パネルの並び。
 * withExcept: ON にした時に LAYER_DEFAULT.except の層も ON にするか（モード切替そのもののスイッチだけ true）
 */
export const BIG_SWITCHES = [
  { id: 'swHit', label: '打撃の手応え', withExcept: false },
  { id: 'swCamera', label: 'カメラ', withExcept: false },
  { id: 'swModel', label: 'モデル', withExcept: false },
  { id: 'swStage', label: 'ステージ', withExcept: false },
  { id: 'swAssist', label: '操作の補助', withExcept: false },
  { id: 'swWeapon', label: '武器の技と演出', withExcept: false },
  { id: 'swDefense', label: '防御', withExcept: false },
  { id: 'swJump', label: 'ジャンプ', withExcept: false },
  { id: 'swProp', label: 'プロップ', withExcept: false },
  { id: 'swEnemy', label: '敵の賢さ', withExcept: false },
  { id: 'swBattle', label: '敵同士の戦闘', withExcept: true },
] as const;
export type BigSwitchId = (typeof BIG_SWITCHES)[number]['id'];

/**
 * 層 → 大スイッチの区分。定義はここだけ。どのスイッチでも切り替えない層は 'fixedOn'（今は 0 件）。
 * キーが LayerId なので、層の書き漏れ・重複・消した層の残りは npm run build（tsc）でエラーになる
 */
export const LAYER_SWITCH: Record<LayerId, BigSwitchId | 'fixedOn'> = {
  // 打撃の手応え（swHit = 大スイッチと同じ id の層）
  swHit: 'swHit',
  // カメラ（swCamera = 大スイッチと同じ id の層）
  swCamera: 'swCamera',
  // モデル（swModel = 大スイッチと同じ id の層）
  swModel: 'swModel',
  // ステージ（swStage = 大スイッチと同じ id の層）
  swStage: 'swStage',
  // 操作の補助
  attackFacingLock: 'swAssist', tapAttack: 'swAssist', lunge: 'swAssist', momentumLink: 'swAssist', softAim: 'swAssist',
  moveAccel: 'swAssist',
  // 武器の技と演出（swWeapon = 大スイッチと同じ id の層。消した細かい層の判定はこれ）
  swWeapon: 'swWeapon',
  // 防御（swDefense = 大スイッチと同じ id の層）
  swDefense: 'swDefense',
  // ジャンプ（swJump = 大スイッチと同じ id の層。消した細かい層の判定はこれ）
  swJump: 'swJump',
  // プロップ
  propSway: 'swProp', propHang: 'swProp', propRoll: 'swProp', propBreak: 'swProp',
  // 敵の賢さ
  enemyBody: 'swEnemy', enemyWeapon: 'swEnemy', enemyChain: 'swEnemy', enemyTarget: 'swEnemy', enemyTiming: 'swEnemy',
  enemyTuned: 'swEnemy', enemyDefend: 'swEnemy',
  // 敵同士の戦闘
  enemyBattle: 'swBattle',
};

/** 層1 の個別切替（層 swHit が ON の時のサブ切替）。既定はすべて ON */
export const HIT_FEEDBACK_PARTS = {
  hitStop: { defaultOn: true },
  sparks: { defaultOn: true },
  trail: { defaultOn: true },
} as const;

export type HitFeedbackPart = keyof typeof HIT_FEEDBACK_PARTS;

/** ヒットストップ中に何を止めるか: 'all' = 全停止 / 'keepMove' = プレイヤー移動は止めない（敵と攻撃だけ止める） */
export type HitStopMode = 'all' | 'keepMove';

/** 層1 攻撃フィードバック: ヒットストップ */
export const HIT_STOP = {
  /** 最初のヒットで止めるシミュレーション step 数（LOOP.fixedDt 単位。3 ≈ 50ms） */
  firstHitSteps: 3,
  /** 同一スイングの 2 ヒット目以降に足す step 数 */
  extraHitSteps: 1,
  /** 1 スイングで止める合計 step 数の上限（3 ヒット連続でも重くならないよう 8→5） */
  maxStepsPerSwing: 5,
  /** 既定の停止モード（パネルのボタンで切り替え可能） */
  defaultMode: 'all' as HitStopMode,
};

/** 層1 攻撃フィードバック: ヒットスパーク（プールした小片を放射状に飛ばす） */
export const HIT_SPARK = {
  /** 1 ヒットあたりの破片数 */
  count: 8,
  /** プールの総数（同時に出せる最大破片数） */
  poolSize: 64,
  /** 初速（ユニット/秒）の最小・最大 */
  speedMin: 6,
  speedMax: 11,
  /** 上向き成分の最大（ユニット/秒）。水平方向の放射に少し上下のばらつきを足す */
  upSpread: 3,
  /** 寿命（秒）の最小・最大 */
  lifeMin: 0.1,
  lifeMax: 0.18,
  /** 速度の減衰（1 秒あたりの残存率） */
  dragPerSec: 0.02,
  /** 破片の太さと長さ（長さ方向は速度方向に揃える） */
  thickness: 0.08,
  length: 0.5,
  /** 発生位置の中心からの距離（敵カプセルの表面の少し外。めり込んで見えなくなるのを防ぐ） */
  spawnRadius: 0.5,
  /** 発生位置の高さオフセット（敵の中心あたり） */
  offsetY: 0.6,
  /** 色（明るい黄白） */
  color: 0xfff3a0,
};

/** 層1 攻撃フィードバック: 斬撃の軌跡（剣先が掃いた帯をリボンで描き、実時間でフェードアウト） */
export const SWORD_TRAIL = {
  /** 保持するサンプル数の上限（描画フレームごとに 1 つ。寿命内に収まる数より多めに） */
  maxSamples: 48,
  /** 1 サンプルの寿命（秒）。これを過ぎた部分は消える＝軌跡の長さを決める */
  life: 0.16,
  /** サンプル間を角度で補間する分割数（フレーム間で剣が大きく回っても円弧が角ばらない） */
  subdivisions: 4,
  /**
   * リボンの外端・内端（回転軸からの距離）は表示中の武器の model から取る（PBI-12c）:
   * 外端 = handleOffset + length（武器の先端）、内端 = handleOffset + length × innerFraction。差が太さ
   */
  innerFraction: 0.45,
  /** 高さ（回転軸の高さからのオフセット）。床・剣とのちらつきを避けて少しだけ上げる */
  offsetY: 0.02,
  /** 色（先端側＝新しいほど明るい） */
  color: 0xcfe8ff,
  /** 不透明度: 最新サンプル・内端の倍率 */
  headAlpha: 0.85,
  innerAlphaScale: 0.15,
  /** 経過に対するフェードの曲がり（>1 で早めに薄くなる） */
  fadePower: 1.6,
  /**
   * 突きの軌跡（PBI-14c）: 判定（LineHitShape）の伸びた先を向きに沿って並べた直線の帯。
   * 帯の先端 = 判定の長さ × 伸び、幅 = 判定の幅 × lineWidthFraction（判定より細く見せる）
   */
  lineWidthFraction: 0.9,
  /** 突きの帯の寿命（秒）。振りの life と別。長いほど突いた筋が残る */
  lineLife: 0.26,
  /** 突きの帯の最新サンプルの不透明度（振りの headAlpha より濃く。加算合成なので 1 で最も明るい） */
  lineAlpha: 1,
  /** 突きの帯のフェードの曲がり（<1 で寿命の終わりまで濃さを保つ） */
  lineFadePower: 0.7,
};

export const LAYER_PANEL = {
  /** PBI-73b1: 大スイッチの表示（part = 所属の層の一部だけ ON。押すと ON にそろえる） */
  switchStates: { on: 'ON', off: 'OFF', part: '一部' },
  /** PBI-75a1: 値の大スイッチを、キーの大スイッチと同じ行の右に並べる（スマホの右下の空きを減らさない） */
  switchBeside: { swStage: 'swModel' } as Readonly<Partial<Record<BigSwitchId, BigSwitchId>>>,
  /** PBI-75d1a: 切替のボタン（id）を、キーの値の大スイッチと同じ行の右に並べる */
  optionBeside: { stage: 'swStage' } as Readonly<Partial<Record<string, BigSwitchId>>>,
  font: '12px monospace',
  margin: '8px',
  gap: '4px',
  padding: '6px 10px',
  /** タップしやすい最小高さ（px） */
  minHeight: '32px',
  colorOn: '#1b1d23',
  bgOn: '#facc15',
  colorOff: '#c8ccd6',
  bgOff: 'rgba(40,44,54,0.85)',
  border: '1px solid #555b6a',
  radius: '4px',
  /** 層列がスクロールできる時の目印（PBI-33）: 続きがある側の端をこの長さでフェードさせる（CSS mask） */
  scrollFade: '40px',
  /** 端まで何 px 以内なら「続きなし」としてフェードを消すか（小数スクロール位置の誤差よけ） */
  scrollEndSlackPx: 2,
  /** 列の中の欄（録画の書き出し/読み込み・URL の手動コピー）の枠。73c1 で調整値シートから移した */
  sheet: {
    width: '220px', maxWidth: '100%', padding: '6px 10px', border: '1px solid #555b6a', borderRadius: '4px', background: 'rgba(40,44,54,0.85)',
    color: '#c8ccd6', font: '12px monospace', boxSizing: 'border-box', pointerEvents: 'auto', flexShrink: '0',
  },
};

/**
 * PBI-68b1 ゲームパッド振動（層 swHit）。vibrationActuator.playEffect('dual-rumble', …) に渡す値の元。
 * 渡す値 = 元の値 × 倍率（強さ = strengthScale、長さ = durationScale。強さは 1 で頭打ち）。倍率 0 なら呼ばない。
 * 1 step に複数の出来事が重なったら成分ごとの最大を 1 回だけ渡す（次の step の頭で出す）。
 */
export const PAD_RUMBLE = {
  /** 強さの倍率（0..2） */
  strengthScale: 1,
  /** 長さの倍率（0..2） */
  durationScale: 1,
  /** 元の値（strong = 低い周波数の重いモーター、weak = 高い周波数の軽いモーター、0..1。durationMs はミリ秒）。倍率 2 で 1 を超えないように 0.5 以下 */
  effects: {
    /** ヒット: 軽く短い */
    hit: { strong: 0.1, weak: 0.35, durationMs: 60 },
    /** ヒットストップ（止まり始めた step）: 重く、止める step 数ぶん長い（durationMs は 1 step あたり） */
    stop: { strong: 0.3, weak: 0.25, durationMs: 1000 / 60 },
    /** ジャンプ叩きつけの着地: 一番重く長い */
    land: { strong: 0.5, weak: 0.4, durationMs: 180 },
  },
  /** 渡す波形の種類（Gamepad API の GamepadHapticEffectType） */
  effectType: 'dual-rumble' as const,
  /** 記録しておく直近の呼び出し数（smoke 用） */
  logMax: 32,
};

export const HUD = {
  font: '12px monospace',
  color: '#c8ccd6',
  margin: '8px',
  /** 黒い縁取り（PBI-75d2b2。雪原・砂漠の明るい地面でも読めるように。hits と HP 表示で同じ物を使う）。文字が小さいので 1px */
  outline: '1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000, 1px 1px 0 #000, -1px 1px 0 #000, 1px -1px 0 #000, -1px -1px 0 #000, 0 0 3px #000',
};

/** 効果音（WebAudio で合成。音声ファイルなし）。層 swHit で ON/OFF */
export const SFX = {
  /** 全体音量（0 で無音） */
  masterVolume: 0.6,
  /** AudioContext を作成/resume するユーザー操作イベント（スマホの自動再生制限対策） */
  unlockEvents: ['pointerdown', 'touchstart', 'keydown'] as const,
  /** ヒット音: 低いサイン波の打撃 + 短いノイズのアタック */
  hit: {
    volume: 0.9,
    /** 打撃トーンの開始・終了周波数（Hz）。短時間で下降させて重さを出す */
    toneFreqStart: 220,
    toneFreqEnd: 60,
    toneDuration: 0.12,
    /** アタックのノイズ（バンドパス）の長さ・中心周波数・Q・音量比 */
    noiseDuration: 0.05,
    noiseFreq: 2500,
    noiseQ: 0.8,
    noiseGain: 0.7,
    /** 同じ step 内の多段ヒットで音が重なりすぎないよう、最短間隔（秒） */
    minInterval: 0.03,
  },
  /** 空振り（スイング）音: バンドパスしたノイズを周波数スイープさせる「ヒュッ」 */
  swing: {
    volume: 0.35,
    duration: 0.16,
    freqStart: 600,
    freqEnd: 2200,
    q: 1.2,
    /** 立ち上がりまでの時間（秒） */
    attack: 0.03,
  },
  /**
   * 受けの音（PBI-51。層 swDefense + swHit）。トーン（type の波形を freqStart→freqEnd へ duration 秒で下降/上昇）+ バンドパスノイズのアタック。
   * 弾き = 金属的な高い打音、ジャスト回避 = 空気の抜ける高いノイズ、パリィ = 澄んだ長めの高音、吸収 = 低く鈍い「受け止めた」音
   */
  guard: {
    guardBounce: { volume: 0.7, type: 'triangle' as OscillatorType, freqStart: 1400, freqEnd: 900, duration: 0.14, noiseFreq: 4000, noiseQ: 2, noiseDuration: 0.06, noiseGain: 0.8 },
    justEvade: { volume: 0.5, type: 'sine' as OscillatorType, freqStart: 700, freqEnd: 1600, duration: 0.18, noiseFreq: 3000, noiseQ: 0.7, noiseDuration: 0.16, noiseGain: 0.9 },
    parry: { volume: 0.7, type: 'sine' as OscillatorType, freqStart: 2000, freqEnd: 1700, duration: 0.32, noiseFreq: 5000, noiseQ: 1.5, noiseDuration: 0.05, noiseGain: 0.7 },
    chargeCounter: { volume: 0.9, type: 'sine' as OscillatorType, freqStart: 110, freqEnd: 45, duration: 0.24, noiseFreq: 300, noiseQ: 0.8, noiseDuration: 0.08, noiseGain: 0.6 },
  },
  /** 敵の受け流し（PBI-80b）: 高い金属音。敵同士は battleGain 倍の大きさ。minInterval (s) 以内は重ねない */
  enemyParry: { volume: 0.6, type: 'square' as OscillatorType, freqStart: 2600, freqEnd: 2100, duration: 0.16, noiseFreq: 6000, noiseQ: 2.5, noiseDuration: 0.05, noiseGain: 1, battleGain: 0.4, minInterval: 0.05 },
  /** とどめの音（PBI-82b。ふつうの当たり音に重ねる低く長い一打 + 砕けるノイズ）と、敵が元の配置へ戻る音（短く上がる） */
  defeat: { volume: 1, type: 'triangle' as OscillatorType, freqStart: 300, freqEnd: 38, duration: 0.5, noiseFreq: 900, noiseQ: 0.6, noiseDuration: 0.32, noiseGain: 0.8, minInterval: 0.05 },
  back: { volume: 0.25, type: 'sine' as OscillatorType, freqStart: 420, freqEnd: 880, duration: 0.22, noiseFreq: 5000, noiseQ: 1.5, noiseDuration: 0.08, noiseGain: 0.3, minInterval: 0.05 },
  /** 減衰の最終ゲイン（exponentialRamp は 0 を受け付けないため） */
  floorGain: 0.0001,
};

/** 層2 被弾リアクション: ノックバック（攻撃者から離れる向きへ押し出し、指数減衰） */
export const KNOCKBACK = {
  /** 初速 (m/s) */
  speed: 6,
  /** 減衰率 (1/s)。v *= exp(-damping * dt)。総移動距離 ≈ speed / damping */
  damping: 14,
  /** この速さ (m/s) を下回ったら停止 */
  minSpeed: 0.05,
  /** 1 回のノックバックの最大総移動距離 (m)。既定 1.0 は現状の総移動（≈0.48m @60Hz）より大きいので挙動は変わらない */
  maxDistance: 1.0,
  /** 押す向きの前方寄せ（PBI-14c）: 0 = 攻撃者から放射状（従来）、1 = 攻撃の向き（振り始めの向き）そのもの */
  forwardBias: 0,
};

/** 層2 被弾リアクション: 白フラッシュ（emissive を一瞬白く） */
export const HIT_FLASH = {
  /** 光っている時間 (s)。線形にフェードアウト */
  duration: 0.12,
  color: 0xffffff,
  /** 発光の最大強度 */
  intensity: 1.6,
};

/** 層2 被弾リアクション: スクワッシュ&ストレッチ（縦につぶれ→伸び戻る減衰振動。横は 1/sqrt で体積をおおむね保つ） */
export const SQUASH = {
  /** 最初のつぶれ量（縦スケールの減少率。0.3 → 縦 0.7 倍） */
  amount: 0.3,
  /** 振動の周波数 (Hz) */
  frequency: 6,
  /** 減衰率 (1/s) */
  decay: 12,
  /** これを過ぎたら初期スケールに戻して終了 (s) */
  duration: 0.3,
};

/** 層2 被弾リアクション: よろめき（攻撃者から離れる向きへ傾き、減衰振動で揺れ戻る） */
export const STAGGER = {
  /** 最大傾き (rad)。0.35 ≈ 20° */
  angle: 0.35,
  /** 揺れの周波数 (Hz) */
  frequency: 4,
  /** 減衰率 (1/s) */
  decay: 9,
  /** これを過ぎたら初期回転に戻して終了 (s) */
  duration: 0.45,
};

/** 層3a カメラシェイク（トラウマ方式: ヒットで加算→時間で線形減衰。揺れ量 = トラウマ^2 × 最大量） */
export const CAMERA_SHAKE = {
  /** ヒット 1 回あたりのトラウマ加算量（合計は maxTrauma で頭打ち） */
  traumaPerHit: 0.35,
  /** トラウマの上限 */
  maxTrauma: 1,
  /** トラウマの減衰速度 (1/s)。1.6 → 最大から約 0.6 秒で 0 */
  decayPerSec: 1.6,
  /** 揺れ量 = trauma^この指数 × 最大量 */
  exponent: 2,
  /** カメラのローカル右・上方向への最大オフセット（ワールド単位） */
  maxOffset: 0.3,
  /** 視線軸まわりの最大回転 (rad)。0.05 ≈ 2.9° */
  maxAngle: 0.05,
  /** 値ノイズの周波数 (Hz)。高いほど細かく揺れる */
  noiseFrequency: 18,
  /** 各軸のノイズ系列を分けるシード（x, y, 回転） */
  seeds: [11, 37, 73],
};

/** 層4 カメラアングル（前半）: ヒット時の微ズーム。camera.zoom = 1 + 寄り量。連続ヒットは今の寄りから寄り直す */
export const CAMERA_ZOOM = {
  /** 最大の寄り量（zoom の加算。0.06 → 画角が約 6% 狭まる） */
  amount: 0.06,
  /**
   * 二刀の突進斬りが当たった時（俯瞰）、注視点が目標からこれだけ遅れていたら寄らない (m。遅れ 0 で amount のまま、間は比例。PBI-83b)。
   * 画面の端へ突進している途中で寄ると、追いつく前の体が端からさらに約 25px はみ出すため。画面の中ほどの突進は今までどおり寄る
   */
  dashLag: 1.5,
  /** 寄りきるまでの時間 (s, 実時間。ease-out) */
  inTime: 0.06,
  /** 寄ったまま保つ時間 (s) */
  hold: 0.05,
  /** 戻るまでの時間 (s, smoothstep) */
  outTime: 0.3,
};

/**
 * 層4 カメラアングル（後半, PBI-07b）: 俯瞰と寄りの 2 視点を切り替える（層 swCamera が ON のときだけ）。
 * 視点は「注視点・見下ろし角・距離」で表す（方位はカメラが +Z 側 = S011 と同じ）。OFF = S011 の CAMERA そのまま。
 * 画面が狭い時（スマホ縦）は fitRadius の円が画面に収まるまで自動で距離を伸ばす（縦長は portrait の画角・半径を使う）。
 */
export const CAMERA_VIEW = {
  /** 層 ON 時の最初の視点 */
  defaultMode: 'overhead' as 'overhead' | 'close',
  /** 切替キー（PC） */
  switchKeys: ['KeyV'],
  /** URL 共有のキー（?cameraView=close） */
  urlKey: 'cameraView',
  labels: { overhead: '視点: 俯瞰', close: '視点: 寄り' },
  keyHint: ' [V]',
  /** 画面ボタンの位置（武器ボタン top 132px + 高さ 32px の下） */
  ui: { left: '8px', top: '172px' },
  /** 俯瞰: 高い角度から広く。注視点は原点固定（follow 0）。起伏の上（層 swStage）では edge の分だけ寄せる */
  overhead: {
    /** 見下ろし角（度。90 = 真上, S011 は 45） */
    pitchDeg: 68,
    /** 注視点からの距離（S011 は約 14.1） */
    distance: 15,
    /** 注視点がプレイヤーを追う割合（0 = 原点固定, 1 = プレイヤー中心） */
    follow: 0,
    /** 画面に必ず収める注視点まわりの半径（地面上, ワールド単位） */
    fitRadius: 5.5,
  },
  /** 寄り: 低めの角度で近く。プレイヤーを追う */
  close: {
    pitchDeg: 36,
    distance: 7.5,
    follow: 1,
    fitRadius: 4.4,
  },
  /** fitRadius の判定に掛ける余白（1 = ちょうど画面端） */
  fitMargin: 1.15,
  /**
   * 俯瞰で自キャラが画面の端に近づいたら、はみ出す分だけ注視点を寄せる（PBI-75b5。層 swStage が ON の時だけ。中央付近では原点のまま）。
   * pad = 体のまわりに空ける幅 (m。画面で約 30px/m。歩いている間は追従の遅れ PLAYER.speed / blendRate の分だけ狭くなる)
   * maxSpeed = 寄せる速さの上限 (m/s。60fps の 1 tick で 0.1m 以下。視点を切り替えた直後の移動には掛けない)
   */
  edge: {
    pad: 1.6, maxSpeed: 5.9,
    /**
     * PBI-75b6: 突撃・回避で画面の端を超えそうな時だけ、寄せる速さの上限を上げる。
     * startSpeed = 目標の動く速さがこれを超えたら急ぐ (m/s。歩きの最大は坂の分を入れて約 6)、speedTau = その速さをならす時間 (s)、
     * startMargin = 遅くても急ぎ始める余白（画面の高さに対する割合。高さ 844px で 24px）、
     * endSpeed = 急ぐのをやめる注視点の速さ (m/s)、rate = 急ぐ間の追従の速さ (1/s。blendRate の代わり)、
     * maxSpeed = 急ぐ間の上限 (m/s。突撃 16m/s に追える値。60fps の 1 tick で 0.3m 以下)、
     * accel = 注視点の加速の上限 (m/s²。60fps で前の tick との差が 0.03m 以下)、
     * leadSec = 長押しで突撃が始まるこの秒数前から、着く点が収まる所へ注視点を（maxSpeed まで上げずに）先に動かし始める（PBI-75d1f。ポインタの長押しは PBI-75c4 から。狙う地面は先に動かさない注視点で読むのでずれない）、
     * dashLeadSec = 二刀の突進斬りの leadSec（PBI-83 直し。長押しのしきい値 HOLD_MOVES.threshold が短いので、連打の短押しでは動かないように短くし、その間から maxSpeed で急ぐ）、
     * dashPad = 二刀の突進斬りの間、着く点と体のまわりに空ける幅 (m。edge.pad より狭い。PBI-83b。岩や敵に沿って曲がる途中の体を全部は追わず、行って戻る量を減らす)、
     * jumpDistance = 目標が 1 回でこれより動いたら位置の置き直しとみなし、急がない (m。突撃は描画が遅れても 5 step で 1.4m)
     */
    rush: { startSpeed: 8.5, speedTau: 0.02, startMargin: 0.0284, endSpeed: 1, rate: 21, maxSpeed: 17.98, accel: 107.9, leadSec: 0.15, dashLeadSec: 0.085, dashPad: 1.2, jumpDistance: 2 },
  },
  /** 視点・注視点の追従の速さ（1/s。指数補間。大きいほど速く切り替わる） */
  blendRate: 7,
  /** 自動距離の上限（極端な縦長画面で遠くなりすぎないように） */
  maxDistance: 40,
  /**
   * 縦長画面（スマホ縦, PBI-07c）: 画角を広げ、収める半径を小さくして距離を伸ばしすぎない。
   * 横長（aspect ≥ maxAspect）では使わない（960x540 は S012 と同じ）。層 OFF では画角も CAMERA.fov に戻す。
   */
  portrait: {
    /** これ未満の aspect（幅 / 高さ）を縦長とみなす */
    maxAspect: 1,
    /** 縦長時の画角（縦, 度。横長は CAMERA.fov） */
    fovDeg: 70,
    /** 俯瞰: 縦長でも敵 6 体が収まる半径・距離の下限（横長と同じ） */
    overhead: { fitRadius: 5.5, distance: 15 },
    /** 寄り: 剣の一回転斬り（SWING.radius 2.4）と内側 3 体が収まる半径・距離の下限 */
    close: { fitRadius: 2.8, distance: 6 },
  },
};

/** 層3b UI フィードバック: ダメージ数字（敵の頭上にポップ→浮き上がり→フェード。値は見た目用で体力処理なし） */
export const DAMAGE_NUMBERS = {
  /** 同時に出せる最大数（DOM 要素のプール） */
  poolSize: 32,
  /** 表示値の基準（SWING.damage × これ）。体力には影響しない */
  displayScale: 12,
  /** 表示値のばらつき（±割合） */
  variance: 0.2,
  /** 同じスイングの 2 ヒット目以降、1 ヒットごとに値を増やす割合 */
  comboBonus: 0.25,
  /** 出現位置: 敵の足元からの高さ（カプセル全高 1.6 の少し上） */
  headOffsetY: 1.9,
  /** 出現位置の水平ばらつき（ワールド単位, ±）。重なり防止 */
  jitterX: 0.25,
  /** 寿命内に浮き上がる高さ（ワールド単位） */
  rise: 0.9,
  /** 寿命（秒） */
  life: 0.8,
  /** 寿命のこの割合を過ぎたらフェードアウト開始 */
  fadeStart: 0.55,
  /** ポップ: 出現直後の拡大率と、等倍に戻るまでの時間（秒） */
  popScale: 1.8,
  popTime: 0.12,
  /** 基本の文字サイズ（px）。スマホ幅でも読める大きさ */
  fontPx: 26,
  /** 多段ヒット 1 段ごとの文字サイズ増加率と上限倍率 */
  comboSizeStep: 0.18,
  comboSizeMax: 1.6,
  /** 段数ごとの色（1 ヒット目, 2 ヒット目, 3 ヒット目以降） */
  colors: ['#ffffff', '#ffe066', '#ff8a3d'],
  fontFamily: 'system-ui, sans-serif',
  fontWeight: '800',
  /** 縁取り（背景に埋もれないよう影で輪郭を付ける） */
  outline: '0 0 3px #000, 0 2px 0 #000, 0 -1px 0 #000, 2px 0 0 #000, -2px 0 0 #000',
  /**
   * 多段のまとめ（PBI-73f。base=off では使わない）: 振りをまたいでも、同じ敵への前のヒットから window 秒以内のヒットは新しい数字を出さず、出ている数字に足す。
   * 足している間は浮き上がりを止め（window 秒）、popScale で小さく跳ねる。1 つの数字に足し続けるのは最初のヒットから maxTime 秒まで
   */
  merge: { window: 0.2, maxTime: 0.5, popScale: 1.3 },
  /**
   * 数字の置き場所（PBI-73f。base=off では使わない）: 出る時に cols × rows（数字の幅・高さの倍数。rows は上が正）の候補から、
   * この先の寿命の samples 点で他の数字・プレイヤーの体と重なる割合の合計が一番小さい所を選ぶ。寿命の間は動かさない。
   * charWidth / lineHeight = 文字の大きさに対する 1 文字の幅・行の高さ（見積もり）、minChars = 足されて伸びる分を見込んだ最小の文字数（大きさも comboSizeMax で見込む）、bodyWeight = 体と重なる時の重み、
   * farWeight = 元の位置から離れる量 1 つ分の重み（小さいほど遠くへ逃げる）、outWeight = 画面からはみ出す候補の重み
   */
  layout: { cols: [0, -1, 1, -2, 2], rows: [0, 1, 2, 3, -1], samples: [0, 0.25, 0.5, 0.75], charWidth: 0.62, lineHeight: 1.2, minChars: 3, bodyWeight: 6, farWeight: 0.08, outWeight: 4 },
  /** PBI-61: 固定クロック（?fixedClock=1、smoke）のときだけ値・位置のばらつきをこのシードの決まった乱数列にする（回ごとに同じ数字）。通常は Math.random */
  fixedClockSeed: 61,
};

/** 層3b コンボ表示（左上に連続ヒット数と途切れまでの残り猶予バー。スマホでも層ボタン列・ボトムシートと重ならない位置） */
/** コンボ猶予を数える時計: 'game' = ゲーム時間（ヒットストップ中は減らさない）/ 'real' = 実時間（S007 の挙動） */
export type ComboClock = 'game' | 'real';

export const COMBO = {
  /** 最後のヒットからこの秒数ヒットがなければコンボが途切れる（スイングをまたいで続く） */
  graceSec: 1.5,
  /** 既定の猶予の時計（パネルのボタンで切り替え可能。既定はヒットストップ中に止める） */
  defaultClock: 'game' as ComboClock,
  /** この連続ヒット数以上で表示する（1 = 単発でも出す） */
  minShow: 2,
  /** 途切れた後に消えるまでの時間（秒） */
  fadeSec: 0.35,
  /** ヒットごとのポップ: 拡大率と等倍に戻るまでの時間（秒） */
  popScale: 1.4,
  popTime: 0.1,
  /** 画面左上からの位置（HUD・層パネル・ボトムシートと重ならない） */
  top: '8px',
  left: '8px',
  /** 数字の文字サイズ（px）と、ヒット数に応じた拡大（1 ヒットごとの増加率・上限倍率） */
  fontPx: 34,
  sizeStep: 0.04,
  sizeMax: 1.5,
  /** 「HITS」ラベルの文字サイズ（px） */
  labelPx: 13,
  label: 'HITS',
  /** ヒット数ごとの色の境目（この数以上で次の色）と色 */
  colorSteps: [2, 5, 10],
  colors: ['#ffffff', '#ffe066', '#ff8a3d', '#ff4d6d'],
  /** 猶予バー（残り時間で縮む） */
  barWidthPx: 96,
  barHeightPx: 4,
  /** 数字とバーの間隔（px） */
  barGapPx: 2,
  barColor: '#facc15',
  barBg: 'rgba(0,0,0,0.45)',
  fontFamily: 'system-ui, sans-serif',
  fontWeight: '800',
  outline: '0 0 3px #000, 0 2px 0 #000, 0 -1px 0 #000, 2px 0 0 #000, -2px 0 0 #000',
};

/** 敵の簡易 AI（層0 の基礎挙動。既定 OFF = S005 までの静止した敵） */
export const ENEMY_AI = {
  /** URL の base=off の時の既定の ON/OFF（ふだんは ON。LAYER_DEFAULT） */
  defaultOn: false,
  /** 接近速度 (m/s) */
  approachSpeed: 1.6,
  /** プレイヤーとの中心間距離がこれ以下で止まり、予兆に入る (m) */
  stopDistance: 1.4,
  /** 停止距離との差がこれ以下なら着いたとみなす (m)。端数（1e-16〜1e-15 m）が座標の桁に消えて残り、接近のまま止まるのを防ぐ（PBI-78） */
  arriveSlack: 1e-6,
  /** 停止距離からこれだけ離れたら予兆を中断して再接近する（境界でのばたつき防止） (m) */
  resumeMargin: 0.15,
  /** 予兆の長さ (s)。終わると攻撃に移る */
  telegraphTime: 0.8,
  /** 攻撃の届く距離（敵とプレイヤーの中心間, m）。攻撃の持続中にこの距離以内なら 1 回だけ当たる */
  attackReach: 1.8,
  /** 攻撃の持続時間 (s) */
  attackDuration: 0.2,
  /** 攻撃後の硬直時間 (s)。終わると次の判断へ */
  recoverTime: 0.6,
  /** 予兆の色（PBI-79b）: 始まりの telegraphLeadTicks（1 = 最初の tick で切り替え）で元の色から橙へ移り、進行に合わせて橙 → 黄へ明るくする。振りの溜めの間は黄。
   *  判定が出たら元の色に戻す。元の色とゆっくり混ぜると、桃・紫の体が途中で赤茶になり傷んで見える。
   *  2 以上にすると、混ざる途中でヒットストップが掛かった時に赤茶のまま数 tick 止まる */
  telegraphColor: 0xff8c1a,
  telegraphEndColor: 0xffd640,
  telegraphLeadTicks: 1,
  /** 予兆中の点滅周波数 (Hz) と、点滅で橙へ戻す進行の割合（0 = 点滅なし） */
  telegraphPulseHz: 6,
  telegraphPulseAmount: 0.35,
  labels: { on: '敵 AI: ON', off: '敵 AI: OFF' },
};

/** 敵の攻撃がプレイヤーに当たった時の被弾表示（体力処理なし。プレイヤーを短く発光させるだけ） */
export const PLAYER_HIT = {
  /** 光っている時間 (s)。線形にフェードアウト */
  duration: 0.18,
  color: 0xff3030,
  /** 発光の最大強度 */
  intensity: 1.4,
};

/** プレイヤーの被弾リアクション（PBI-41a。層 swDefense）。HP は表示だけ（0 で最大へ戻る。ゲームオーバーなし） */
export const PLAYER_HURT = {
  /** 振り途中（溜め・振り・硬直）に被弾したら、その step で攻撃を止める（PBI-49。Combat.cancel）。false = S017 と同じ（振りは続く） */
  interruptSwing: true,
  /** 操作不能の時間 (s)。この間は移動・攻撃入力を受け付けない（溜めた攻撃入力も捨てる） */
  stunTime: 0.35,
  /** 無敵の時間 (s)（被弾の瞬間から数える）。この間は敵の攻撃が当たらず、体が点滅する */
  invulnTime: 0.9,
  /** のけぞりの押し出し初速 (m/s)。敵から離れる向き */
  knockbackSpeed: 7,
  /** 押し出しの最大距離 (m) */
  knockbackDistance: 0.6,
  /** 押し出し速度の減衰（1/s。指数減衰） */
  knockbackDecay: 12,
  /** のけぞりの傾き（rad。敵から離れる向きへ体を倒す） */
  leanAngle: 0.45,
  /** 傾きが戻るまでの時間 (s)。操作不能の間に戻す想定 */
  leanTime: 0.3,
  /** 点滅の周波数 (Hz)（無敵の間、体の表示を切り替える）。base=off の時だけ */
  blinkHz: 14,
  /**
   * 無敵の明滅（PBI-73f）: 体は常に描き、色を color へ 0〜amount の割合でなめらかに寄せて戻す。
   * 光過敏に配慮して 1 秒 3 回以下・白まで上げない（元の青が残る割合）
   */
  pulse: { hz: 3, color: 0xdbeafe, amount: 0.45 },
  /** HP 表示（体力処理なし。被弾で減り、0 になったら最大へ戻る） */
  maxHp: 100,
  damage: 10,
  hpLabel: 'HP',
  hpFont: 'bold 13px monospace',
  hpColor: '#fca5a5',
  /** スマホ幅は画面上端の中央。PC 幅は左下の hits 表示の右（上端は層列の見出しボタンが並ぶ。PBI-67） */
  hpTop: '8px',
  hpDesktop: { left: '96px', bottom: '8px' },
};

/** 体の透かし（PBI-73f。層 swCamera）: 敵・プロップの陰になった部分だけに重ねる単色。renderOrder = 敵などの後・自分の体と武器の前に描くための順 */
export const PLAYER_SILHOUETTE = {
  color: 0x93c5fd,
  opacity: 0.6,
  renderOrder: 1,
  /** 重なった部品を二度塗りしないための番号（残像はこの次から使う） */
  stencilRef: 1,
};

/** 敵の体の透かし（PBI-75e2b2。層 swCamera）: 木の幹の陰になった部分だけに重ねる単色。trunkOrder → renderOrder → ほかの全部（0）の順に描く。stencilRef = 残像の番号と重ならない値 */
export const ENEMY_SILHOUETTE = {
  color: 0xf9a8d4,
  opacity: 0.7,
  trunkOrder: -2,
  renderOrder: -1,
  stencilRef: 200,
};

/**
 * 関節つきの骨組み（PBI-74a。層 swModel）。寸法はここだけに置き、game/rig.ts が 1 つの SkinnedMesh にまとめる（色 1 つ = 描画呼び出し 1 回）。
 * 単位 m。正面 = +X、右 = +Z、足元 = 0。joints の at は親の関節から、parts の at は自分の関節から測る。
 * mirror の関節は右の値を書く。「名前R」「名前L」の 2 つになり、付いている部品と左右対称に置く。親も mirror なら同じ側につながる
 */
export type Vec3 = readonly [number, number, number];
export interface RigJoint { parent: string | null; at: Vec3; mirror?: true }
/** box: size = 前後・高さ・左右。prism: 角柱（size = 下の半径・高さ・上の半径、sides 角、flat = 前後・左右の倍率）。ball: size = 半径（前後・高さ・左右）。rot = 前後・ひねり・左右の傾き（度） */
export interface RigPart { joint: string; shape: 'box' | 'prism' | 'ball'; size: Vec3; at: Vec3; rot?: Vec3; flat?: readonly [number, number]; color: string }
export interface RigSpec { colors: Readonly<Record<string, number>>; joints: Readonly<Record<string, RigJoint>>; parts: readonly RigPart[] }

export const RIG = {
  /** prism の角の数・ball の分割 */
  prismSides: 7,
  ballDetail: 1,
  /** 画面外の判定に使う球の半径（m。中心は足元から同じ高さの半分）。手足を伸ばしても欠けない大きさ */
  boundRadius: 2,
};

/** プレイヤーの人型（独自デザイン: 青い外套・黄色い襟巻き・白い髪・革の手袋と靴。上からの視点で樽や敵と紛れない明るい色にする） */
export const PLAYER_RIG: RigSpec = {
  colors: { coat: PLAYER.color, cloth: 0x2b3a5c, skin: 0xffd9b0, leather: 0xb9814a, hair: 0xe8edf7, accent: 0xfacc15 },
  joints: {
    hips: { parent: null, at: [0, 0.72, 0] },
    chest: { parent: 'hips', at: [0, 0.1, 0] },
    head: { parent: 'chest', at: [0, 0.36, 0] },
    scarf: { parent: 'chest', at: [-0.19, 0.36, 0.05] },
    arm: { parent: 'chest', at: [0, 0.28, 0.29], mirror: true },
    fore: { parent: 'arm', at: [0, -0.27, 0], mirror: true },
    thigh: { parent: 'hips', at: [0, -0.02, 0.12], mirror: true },
    shin: { parent: 'thigh', at: [0, -0.32, 0], mirror: true },
    foot: { parent: 'shin', at: [0, -0.3, 0], mirror: true },
  },
  parts: [
    // 胴: 裾の広がる外套と帯
    { joint: 'hips', shape: 'prism', size: [0.3, 0.28, 0.22], at: [0, -0.05, 0], flat: [0.85, 1], color: 'coat' },
    { joint: 'hips', shape: 'prism', size: [0.225, 0.07, 0.225], at: [0, 0.09, 0], flat: [0.85, 1], color: 'leather' },
    { joint: 'chest', shape: 'prism', size: [0.21, 0.33, 0.27], at: [0, 0.17, 0], flat: [0.8, 1], color: 'coat' },
    // 襟巻き（後ろに垂れる端は走ると流れる）
    { joint: 'chest', shape: 'prism', size: [0.22, 0.11, 0.17], at: [0, 0.35, 0], color: 'accent' },
    { joint: 'scarf', shape: 'box', size: [0.04, 0.4, 0.15], at: [-0.02, -0.17, 0], color: 'accent' },
    // 頭: 顔・目・後ろへ流れる髪
    { joint: 'head', shape: 'ball', size: [0.21, 0.2, 0.2], at: [0.01, 0.21, 0], color: 'skin' },
    { joint: 'head', shape: 'box', size: [0.03, 0.08, 0.04], at: [0.2, 0.19, 0.075], color: 'cloth' },
    { joint: 'head', shape: 'box', size: [0.03, 0.08, 0.04], at: [0.2, 0.19, -0.075], color: 'cloth' },
    { joint: 'head', shape: 'ball', size: [0.235, 0.21, 0.23], at: [-0.05, 0.26, 0], color: 'hair' },
    { joint: 'head', shape: 'prism', size: [0.11, 0.24, 0.01], at: [-0.25, 0.33, 0], rot: [65, 0, 0], color: 'hair' },
    // 腕と手袋
    { joint: 'arm', shape: 'ball', size: [0.105, 0.105, 0.105], at: [0, 0, 0], color: 'coat' },
    { joint: 'arm', shape: 'prism', size: [0.07, 0.27, 0.09], at: [0, -0.135, 0], color: 'coat' },
    { joint: 'fore', shape: 'prism', size: [0.085, 0.22, 0.07], at: [0, -0.11, 0], color: 'leather' },
    { joint: 'fore', shape: 'ball', size: [0.085, 0.085, 0.075], at: [0, -0.25, 0], color: 'leather' },
    // 脚と靴
    { joint: 'thigh', shape: 'prism', size: [0.08, 0.34, 0.1], at: [0, -0.16, 0], color: 'cloth' },
    { joint: 'shin', shape: 'prism', size: [0.08, 0.3, 0.1], at: [0, -0.15, 0], color: 'leather' },
    { joint: 'foot', shape: 'box', size: [0.29, 0.08, 0.15], at: [0.05, -0.04, 0], color: 'leather' },
  ],
};

/** 関節の角度（度）: [前後, ひねり, 左右]。手足は正 = 前へ振る、胴と頭は負 = 前へ傾く、mirror の左右は負 = 外へ開く */
export type PoseTable = Readonly<Record<string, Vec3>>;
/** 武器 1 つの持ち方（PBI-74b）。武器の角度・位置は変えず、体の方を合わせる */
export interface HoldSpec {
  /** 主の手と、握る所（柄の手元の端から先へ m） */
  main: 'R' | 'L';
  grip: number;
  /** もう片方の手: null = 添えない、[from, to] = 柄のこの範囲で一番近い所（届かなければ伸ばし切る）、string = 弓の弦、twin = 2 本目の柄 */
  off: null | 'string' | 'twin' | readonly [number, number];
  /** 武器の向きから胸をひねる角度（度。正 = 右肩が武器の側へ出る） */
  twist: number;
  /** 突きで 1m 伸びるごとに足すひねり（度。省略 = 0） */
  thrustTwist?: number;
  /** 縦振りで柄が真上の時に足すひねり（度。省略 = 0。PBI-74e1） */
  raisedTwist?: number;
  /** 踏み込みで胴を倒す角度（度。省略 = ActionSpec.lean） */
  lean?: number;
  /** 構えの間ずっと足す角度（走る間は抜く） */
  pose: PoseTable;
  /** 敵が武器を構えて歩く間だけ足す角度（pose の代わり。省略 = なし。PBI-74e1） */
  carry?: PoseTable;
}
/** 振りの系統（PBI-74d1）: 横薙ぎ・突き・叩きつけ・一周 */
export type SwingFamily = 'sweep' | 'thrust' | 'slam' | 'spin';
/** 予備動作 1 系統の、溜め切った時の姿勢（PBI-74d1）: turn = 胴をさらにひねる角度（度。負 = 右肩を後ろへ引く）、pose = 足す角度（武器を持つ手は柄に合わせるので効かない） */
export interface WindupSpec { turn: number; pose: PoseTable }
/** 武器の構えと動作（PBI-74b。game/bodyAction.ts が読む）。角度は度 */
export interface ActionSpec {
  /** 武器 id ごとの持ち方 */
  holds: Readonly<Record<string, HoldSpec>>;
  /** 姿勢に入る・戻る・着地の沈みが戻る時間 (s) */
  inTime: number; outTime: number; landTime: number;
  /** 予備動作（敵の予兆・プレイヤーの溜め）の系統ごとの姿勢。windEase = 進みの何乗で深めるか（1 未満 = 早めに深くなる）、releaseTime = 振り始めてから抜ける時間 (s) */
  windups: Partial<Readonly<Record<SwingFamily, WindupSpec>>>; windEase: number; releaseTime: number;
  /** 構えているだけの間（待機・接近）に胸を正面からひねってよい角度（度。省略 = 制限なし） */
  readyTurn?: number;
  /** 胴が武器の向きを追う速さと、武器をしまった後に正面へ戻る速さ（度/s）。returnTime = 大きく回っていてもこの時間 (s) で戻し切る、returnEase = 戻りの終わりをゆっくりにする強さ（1 = 一定の速さ。PBI-74e2） */
  turnSpeed: number; returnSpeed: number; returnTime: number; returnEase: number;
  /** 腰が胸の向きに遅れてよい角度（超えた分は腰から足ごと回る）と、頭が正面を見ようと戻す角度 */
  hipLag: number; headTurn: number;
  /** 肩から柄に届かない時の踏み込み: 計算の回数・腕を伸ばし切らずに残す長さ (m)（offSlack = 添える手だけ、この距離までは柄から離れてよい。PBI-74e1）・足を開く上限・腰のずれが leanAt (m) で胴を lean 度倒す */
  reachPasses: number; armSlack: number; offSlack: number; maxLegs: number; leanAt: number; lean: number;
  /** 前の足を決める鋭さ・正面へ進む時に右足を前にする寄せ・前の膝を曲げる割合・足の裏を平らに戻す強さ（足を開く角度 rad あたり） */
  leadSharp: number; leadBias: number; frontKnee: number; footLevel: number;
  /** ひじを逃がす向き（胸から見た前後・上下・外） */
  elbow: Vec3;
  /** 縦振り: 頭上に構えた時（柄が真上で 1 倍）と、振り下ろした時に足す角度。raisedShift = 真上の時に体を柄から逃がす量（m。柄の向きの前後・左右） */
  raised: PoseTable; struck: PoseTable; raisedShift: readonly [number, number];
  /** 頭上に構えた時に足を閉じる割合（0 = 閉じない、1 = 閉じ切る）。足を開くと腰が落ちて頭上の柄に届かない（PBI-74e1） */
  raisedStand: number;
  /** 走りながら振る間に足を閉じる割合。走りの足の運びと重なって沈み込み、頭が柄の高さへ落ちるのを防ぐ（PBI-74e1） */
  runClose: number;
  /** 縦振りの間、頭の中心（首の関節から up m 上）を柄の中心線から radius m 以上、横へ離す（省略 = 離さない。PBI-74e1） */
  headClear?: { up: number; radius: number };
  /** 跳躍の上り・下り・急降下・着地・ガード・回避 */
  rise: PoseTable; fall: PoseTable; dive: PoseTable; land: PoseTable; guard: PoseTable; evade: PoseTable;
  /** 回避・突撃で進む向きへ足を開く角度と胴を倒す角度 */
  evadeStride: { legs: number; lean: number }; dashStride: { legs: number; lean: number };
}
/** 待機と歩き（PBI-74a）。体格ごとに差し替える（game/bodyMotion.ts が読む） */
export interface MotionSpec {
  idle: PoseTable;
  /** 息づかい: 周期 (s) と、息を吸い切った時に足す角度 */
  breath: { period: number; add: PoseTable };
  walk: {
    /** この速さ (m/s) で振れが最大 */
    fullSpeed: number;
    /** 進んだ距離 1m あたりの位相 (rad)。左右の 1 歩ずつで 2π */
    phasePerMeter: number;
    /** 止まる・歩き出す時に姿勢が移る時間 (s) */
    blendTime: number;
    /** 走る間ずっと足す角度 */
    lean: PoseTable;
    /** 位相の sin で振る角度（右足が前の時に +。mirror の左は逆に振る） */
    swing: PoseTable;
    /** 足を前へ運ぶ間だけ膝を曲げる角度（度） */
    kneeLift: number;
    /** 足の裏を地面と平行に戻す割合（0..1） */
    footLevel: number;
    /** 両足が離れる所で体が浮く高さ (m) */
    bounce: number;
  };
  /** 武器の構えと動作（PBI-74b）。省略 = 待機と歩きだけ */
  action?: ActionSpec;
}
/**
 * 予備動作の姿勢（PBI-74d1）。横薙ぎ = 背中が見えるまで腰からひねり、左腕を前へ伸ばして胴を横へ倒す。突き = 半身で膝を深く曲げて沈み、前へかがむ。
 * 叩きつけ = 伸び上がって胸を反らす。一周 = 横薙ぎと逆へ体を巻き、足を開いて沈む（PBI-74d2）。
 * 武器がまだ出ていない突撃の長押しでは、突きの右腕の角度も見える
 */
const PLAYER_WINDUPS: ActionSpec['windups'] = {
  sweep: { turn: -30, pose: { chest: [6, 0, 16], head: [0, 0, -10], armL: [70, 0, 30], foreL: [-10, 0, 0], thigh: [16, 0, -16], shin: [-30, 0, 0], foot: [14, 0, 16] } },
  thrust: { turn: -45, pose: { chest: [-26, 0, 0], head: [22, 0, 0], armR: [-55, 0, -10], foreR: [85, 0, 0], thigh: [46, 0, -14], shin: [-78, 0, 0], foot: [32, 0, 14] } },
  slam: { turn: 0, pose: { chest: [18, 0, 0], head: [-8, 0, 0], thigh: [-6, 0, -10], shin: [-10, 0, 0], foot: [16, 0, 10] } },
  spin: { turn: 80, pose: { chest: [-20, 0, -14], head: [16, 0, 10], thigh: [40, 0, -26], shin: [-70, 0, 0], foot: [30, 0, 26] } },
};
/** 武器の構えと動作（PBI-74b）。敵の体格（ENEMY_MODEL）は持ち方だけ差し替えて使う */
const PLAYER_ACTION: ActionSpec = {
  holds: {
    sword: { main: 'R', grip: 0.1, off: null, twist: 25, pose: { armL: [-20, 0, 35], foreL: [40, 0, 0], thigh: [10, 0, -6], shin: [-22, 0, 0], foot: [12, 0, 6] } },
    greatsword: { main: 'R', grip: 0.3, off: [0.05, 0.12], twist: 15, raisedTwist: -75, pose: { thigh: [16, 0, -10], shin: [-34, 0, 0], foot: [18, 0, 10] } },
    hammer: { main: 'R', grip: 0.35, off: [0.05, 0.15], twist: 15, raisedTwist: -75, pose: { thigh: [16, 0, -10], shin: [-34, 0, 0], foot: [18, 0, 10] } },
    spear: { main: 'R', grip: 0.04, off: [0.15, 0.6], twist: 10, thrustTwist: 46, lean: 24, pose: { thigh: [12, 0, -6], shin: [-26, 0, 0], foot: [14, 0, 6] } },
    twin: { main: 'R', grip: 0.08, off: 'twin', twist: 88, pose: { thigh: [14, 0, -8], shin: [-30, 0, 0], foot: [16, 0, 8] } },
    whip: { main: 'R', grip: 0.08, off: null, twist: 35, pose: { armL: [-10, 0, 45], foreL: [50, 0, 0], thigh: [8, 0, -8], shin: [-18, 0, 0], foot: [10, 0, 8] } },
    magic: { main: 'R', grip: 0.3, off: null, twist: 25, pose: { armL: [60, 0, 25], foreL: [35, 0, 0], thigh: [8, 0, -6], shin: [-18, 0, 0], foot: [10, 0, 6] } },
    bow: { main: 'L', grip: 0, off: 'string', twist: -50, pose: { hips: [0, -30, 0], chest: [4, 30, 0] } },
    lightning: { main: 'R', grip: 0.25, off: null, twist: 25, pose: { armL: [60, 0, 25], foreL: [35, 0, 0], thigh: [8, 0, -6], shin: [-18, 0, 0], foot: [10, 0, 6] } },
    laser: { main: 'R', grip: 0.12, off: [0.3, 0.5], twist: 10, pose: { thigh: [10, 0, -10], shin: [-22, 0, 0], foot: [12, 0, 10] } },
  },
  inTime: 0.05, outTime: 0.18, landTime: 0.22,
  windups: PLAYER_WINDUPS, windEase: 0.7, releaseTime: 0.1,
  turnSpeed: 3600, returnSpeed: 700, returnTime: 0.14, returnEase: 2,
  hipLag: 45, headTurn: 50,
  reachPasses: 5, armSlack: 0.01, offSlack: 0.08, maxLegs: 52, leanAt: 0.4, lean: 26,
  leadSharp: 3, leadBias: 0.6, frontKnee: 0.8, footLevel: 3,
  elbow: [-0.5, -1, 0.7],
  raised: { chest: [8, 0, 0], head: [-6, 0, 0], thigh: [6, 0, -8], shin: [-14, 0, 0] },
  struck: { chest: [-24, 0, 0], head: [10, 0, 0], thigh: [14, 0, -8], shin: [-30, 0, 0], foot: [14, 0, 8] },
  raisedShift: [-0.3, -0.25], raisedStand: 0.8, runClose: 0.5, headClear: { up: 0.2, radius: 0.38 },
  rise: { chest: [6, 0, 0], arm: [-30, 0, -40], fore: [30, 0, 0], thigh: [28, 0, 0], shin: [-62, 0, 0], foot: [-20, 0, 0], scarf: [20, 0, 0] },
  fall: { chest: [-12, 0, 0], arm: [10, 0, -75], fore: [25, 0, 0], thigh: [42, 0, -6], shin: [-36, 0, 0], foot: [-6, 0, 0], scarf: [-60, 0, 0] },
  dive: { chest: [-30, 0, 0], arm: [120, 0, -10], fore: [20, 0, 0], thigh: [55, 0, -8], shin: [-85, 0, 0], foot: [-15, 0, 0], scarf: [-90, 0, 0] },
  land: { chest: [-28, 0, 0], head: [14, 0, 0], arm: [-25, 0, -35], fore: [35, 0, 0], thigh: [52, 0, -10], shin: [-92, 0, 0], foot: [40, 0, 10] },
  guard: { chest: [-10, 0, 0], arm: [48, 25, 12], fore: [85, 0, 0], thigh: [22, 0, -10], shin: [-44, 0, 0], foot: [22, 0, 10] },
  evade: { head: [10, 0, 0], arm: [-35, 0, -30], fore: [55, 0, 0], thigh: [30, 0, 0], shin: [-60, 0, 0], foot: [30, 0, 0], scarf: [-60, 0, 0] },
  evadeStride: { legs: 34, lean: 34 }, dashStride: { legs: 44, lean: 24 },
};
export const PLAYER_MOTION: MotionSpec = {
  idle: { arm: [4, 0, -14], fore: [22, 0, 0], thigh: [0, 0, -5], foot: [0, 0, 5], scarf: [-8, 0, 0] },
  breath: { period: 2.6, add: { chest: [1.5, 0, 0], arm: [-1.5, 0, -2] } },
  walk: {
    fullSpeed: PLAYER.speed,
    phasePerMeter: 3.4,
    blendTime: 0.12,
    lean: { chest: [-10, 0, 0], head: [6, 0, 0], fore: [48, 0, 0], thigh: [6, 0, 0], shin: [-14, 0, 0], scarf: [-48, 0, 0] },
    swing: { thigh: [40, 0, 0], arm: [-42, 0, 0], chest: [0, 7, 0], hips: [0, -3, 0], head: [0, -4, 0] },
    kneeLift: 62,
    footLevel: 0.75,
    bounce: 0.05,
  },
  action: PLAYER_ACTION,
};

/**
 * 敵の体格ごとのモデル（PBI-74c。層 swModel。game/enemyBodies.ts が動かす）。武器は ENEMY_WEAPON.bySize の 1 種だけ持ち方を持つ。
 * 高さは ENEMY_BODY のカプセルの ±10%、胴の横幅の半分は当たりの半径の ±20% に収める。予兆の橙・攻撃の赤・陣営の輪の青と黄と紛れない桃〜紫にする
 */
/** 敵がふだんの武器以外を持った時の持ち方（予備動作は系統ごとなので、どの体格にどの武器を持たせても読めるようにする。PBI-74d1） */
const ENEMY_HOLDS: ActionSpec['holds'] = { sword: PLAYER_ACTION.holds.sword, spear: PLAYER_ACTION.holds.spear, hammer: { ...PLAYER_ACTION.holds.hammer, grip: 0, off: [0.12, 0.2] }, twin: PLAYER_ACTION.holds.twin };
const ENEMY_READY_TURN = 15;
/** 敵の一周の胴のひねり（度）。大きくすると、振り始めの 1 tick に腰が逆へ大きく回って見える。中は小さいと刃が頭に触れるので少し多め */
const ENEMY_SPIN_TURN: Record<EnemySize, number> = { small: 80, medium: 96, large: 80 };
const enemyWindups = (size: EnemySize): ActionSpec['windups'] => ({ ...PLAYER_WINDUPS, spin: { ...PLAYER_WINDUPS.spin!, turn: ENEMY_SPIN_TURN[size] } });
/** 大は肩が高いので、腰の高さの槍・二刀に両手が届くよう、歩く間は前へかがんで膝を曲げる（PBI-74e1） */
const LARGE_CARRY: PoseTable = { chest: [-24, 0, 0], head: [18, 0, 0], thigh: [22, 0, 0], shin: [-40, 0, 0], foot: [18, 0, 0] };
const WALK_LEVEL = { blendTime: 0.15, footLevel: 0.75 };
export const ENEMY_MODEL: Record<EnemySize, { rig: RigSpec; motion: MotionSpec }> = {
  // 小 = 前かがみの獣人: 大きな耳・突き出た鼻先・たてがみ・2 節の尾
  small: {
    rig: {
      colors: { fur: 0xf472b6, cream: 0xffe4e6, dark: 0x4a1d4f, cloth: 0x8b5cf6 },
      joints: {
        hips: { parent: null, at: [0, 0.5, 0] },
        chest: { parent: 'hips', at: [0.02, 0.07, 0] },
        head: { parent: 'chest', at: [0.03, 0.35, 0] }, // 肩の高さで前後に出る二刀の刃（高さ 0.8m）より上に頭を置く（PBI-74d1）
        ear: { parent: 'head', at: [-0.05, 0.22, 0.1], mirror: true },
        tail: { parent: 'hips', at: [-0.15, 0.02, 0] },
        tip: { parent: 'tail', at: [-0.24, 0, 0] },
        arm: { parent: 'chest', at: [0.02, 0.21, 0.24], mirror: true },
        fore: { parent: 'arm', at: [0, -0.2, 0], mirror: true },
        thigh: { parent: 'hips', at: [0, -0.02, 0.13], mirror: true },
        shin: { parent: 'thigh', at: [0, -0.22, 0], mirror: true },
        foot: { parent: 'shin', at: [0, -0.2, 0], mirror: true },
      },
      parts: [
        { joint: 'hips', shape: 'ball', size: [0.18, 0.15, 0.2], at: [0, 0, 0], color: 'fur' },
        { joint: 'hips', shape: 'prism', size: [0.23, 0.16, 0.19], at: [0, -0.04, 0], flat: [0.9, 1], color: 'cloth' },
        { joint: 'chest', shape: 'ball', size: [0.19, 0.2, 0.26], at: [0, 0.12, 0], color: 'fur' },
        { joint: 'chest', shape: 'ball', size: [0.12, 0.15, 0.16], at: [0.09, 0.1, 0], color: 'cream' },
        { joint: 'chest', shape: 'ball', size: [0.13, 0.14, 0.2], at: [-0.1, 0.22, 0], color: 'dark' },
        // 頭: 鼻先・鼻・目・耳
        { joint: 'head', shape: 'ball', size: [0.18, 0.16, 0.18], at: [0.03, 0.1, 0], color: 'fur' },
        { joint: 'head', shape: 'prism', size: [0.09, 0.17, 0.05], at: [0.23, 0.06, 0], rot: [-90, 0, 0], color: 'cream' },
        { joint: 'head', shape: 'box', size: [0.05, 0.05, 0.07], at: [0.32, 0.08, 0], color: 'dark' },
        { joint: 'head', shape: 'box', size: [0.04, 0.06, 0.04], at: [0.18, 0.14, 0.08], color: 'dark' },
        { joint: 'head', shape: 'box', size: [0.04, 0.06, 0.04], at: [0.18, 0.14, -0.08], color: 'dark' },
        { joint: 'ear', shape: 'prism', size: [0.09, 0.25, 0.01], at: [0, 0.09, 0], flat: [0.45, 1], color: 'fur' },
        { joint: 'ear', shape: 'prism', size: [0.055, 0.17, 0.01], at: [0.025, 0.07, 0], flat: [0.45, 1], color: 'cream' },
        // 尾
        { joint: 'tail', shape: 'prism', size: [0.05, 0.27, 0.085], at: [-0.12, 0, 0], rot: [90, 0, 0], color: 'fur' },
        { joint: 'tip', shape: 'prism', size: [0.095, 0.28, 0.01], at: [-0.12, 0, 0], rot: [90, 0, 0], color: 'dark' },
        // 腕・脚（手足の先は大きめ）
        { joint: 'arm', shape: 'prism', size: [0.05, 0.22, 0.075], at: [0, -0.09, 0], color: 'fur' },
        { joint: 'fore', shape: 'prism', size: [0.075, 0.17, 0.05], at: [0, -0.08, 0], color: 'dark' },
        { joint: 'fore', shape: 'ball', size: [0.075, 0.075, 0.07], at: [0, -0.19, 0], color: 'dark' },
        { joint: 'thigh', shape: 'prism', size: [0.06, 0.24, 0.1], at: [0, -0.1, 0], color: 'fur' },
        { joint: 'shin', shape: 'prism', size: [0.05, 0.21, 0.06], at: [0, -0.1, 0], color: 'dark' },
        { joint: 'foot', shape: 'box', size: [0.25, 0.06, 0.14], at: [0.06, -0.03, 0], color: 'dark' },
      ],
    },
    motion: {
      idle: { chest: [-4, 0, 0], head: [24, 0, 0], ear: [12, 0, -18], tail: [-30, 0, 0], tip: [-34, 0, 0], arm: [20, 0, -16], fore: [38, 0, 0], thigh: [18, 0, -6], shin: [-26, 0, 0], foot: [8, 0, 6] }, // 顔を上げて刃を避ける（PBI-74d1）
      breath: { period: 1.5, add: { chest: [3, 0, 0], arm: [-3, 0, -4], ear: [-10, 0, 0], tail: [-8, 14, 0], tip: [-10, 18, 0] } },
      walk: {
        ...WALK_LEVEL, fullSpeed: ENEMY_AI.approachSpeed, phasePerMeter: 6.6, kneeLift: 50, bounce: 0.05,
        lean: { ear: [30, 0, 0], tail: [14, 0, 0], tip: [16, 0, 0] },
        swing: { thigh: [30, 0, 0], arm: [-34, 0, 0], chest: [0, 6, 0], hips: [0, -4, 0], tail: [0, 24, 0], tip: [0, 30, 0] },
      },
      action: {
        ...PLAYER_ACTION, readyTurn: ENEMY_READY_TURN, raisedShift: [-0.2, -0.2], maxLegs: 30,
        // 一周は沈むと頭が刃（高さ 0.8m）に重なるので、背伸びして巻く（PBI-74d2）
        windups: { ...enemyWindups('small'), spin: { turn: ENEMY_SPIN_TURN.small, pose: { chest: [4, 0, 0], head: [6, 0, 0], ear: [-20, 0, 0], thigh: [-14, 0, -8], shin: [22, 0, 0], foot: [-6, 0, 8] } } },
        holds: { ...ENEMY_HOLDS, twin: { main: 'R', grip: 0.08, off: 'twin', twist: 45, pose: { thigh: [0, 0, -8], foot: [0, 0, 8] } } },
      },
    },
  },
  // 中 = 人型: 先のとがった頭巾と覆面・片側だけの肩当て・長い前垂れの盗賊
  medium: {
    rig: {
      colors: { tunic: ENEMIES.color, dark: 0x3b1f4a, skin: 0xe9b18f, metal: 0xc9c3d6 },
      joints: {
        hips: { parent: null, at: [0, 0.72, 0] },
        chest: { parent: 'hips', at: [0, 0.1, 0] },
        head: { parent: 'chest', at: [0, 0.37, 0] },
        cloth: { parent: 'hips', at: [0.2, 0.02, 0] },
        arm: { parent: 'chest', at: [0, 0.29, 0.34], mirror: true },
        fore: { parent: 'arm', at: [0, -0.28, 0], mirror: true },
        thigh: { parent: 'hips', at: [0, -0.02, 0.15], mirror: true },
        shin: { parent: 'thigh', at: [0, -0.32, 0], mirror: true },
        foot: { parent: 'shin', at: [0, -0.3, 0], mirror: true },
      },
      parts: [
        // 胴: 肩へ広がる上着・帯・前垂れ・肩当て（右だけ）
        { joint: 'hips', shape: 'prism', size: [0.28, 0.2, 0.25], at: [0, 0, 0], flat: [0.75, 1], color: 'dark' },
        { joint: 'chest', shape: 'prism', size: [0.24, 0.36, 0.34], at: [0, 0.17, 0], flat: [0.65, 1], color: 'tunic' },
        { joint: 'chest', shape: 'box', size: [0.05, 0.42, 0.09], at: [0.17, 0.17, 0], rot: [-8, 0, 38], color: 'dark' },
        { joint: 'cloth', shape: 'box', size: [0.035, 0.36, 0.22], at: [0.02, -0.17, 0], color: 'tunic' },
        { joint: 'chest', shape: 'prism', size: [0.17, 0.12, 0.09], at: [0, 0.35, 0.31], rot: [0, 0, 18], color: 'metal' },
        // 頭: 頭巾・目元・覆面
        { joint: 'head', shape: 'ball', size: [0.18, 0.18, 0.17], at: [0.03, 0.16, 0], color: 'skin' },
        { joint: 'head', shape: 'prism', size: [0.15, 0.15, 0.19], at: [0.04, 0.07, 0], color: 'dark' },
        { joint: 'head', shape: 'box', size: [0.03, 0.04, 0.05], at: [0.2, 0.19, 0.07], color: 'dark' },
        { joint: 'head', shape: 'box', size: [0.03, 0.04, 0.05], at: [0.2, 0.19, -0.07], color: 'dark' },
        { joint: 'head', shape: 'ball', size: [0.21, 0.2, 0.22], at: [-0.04, 0.2, 0], color: 'tunic' },
        { joint: 'head', shape: 'prism', size: [0.13, 0.28, 0.01], at: [-0.2, 0.29, 0], rot: [60, 0, 0], color: 'tunic' },
        // 腕・脚
        { joint: 'arm', shape: 'ball', size: [0.11, 0.11, 0.11], at: [0, 0, 0], color: 'tunic' },
        { joint: 'arm', shape: 'prism', size: [0.07, 0.28, 0.09], at: [0, -0.14, 0], color: 'skin' },
        { joint: 'fore', shape: 'prism', size: [0.095, 0.22, 0.075], at: [0, -0.11, 0], color: 'dark' },
        { joint: 'fore', shape: 'ball', size: [0.085, 0.085, 0.08], at: [0, -0.26, 0], color: 'skin' },
        { joint: 'thigh', shape: 'prism', size: [0.09, 0.34, 0.12], at: [0, -0.16, 0], color: 'dark' },
        { joint: 'shin', shape: 'prism', size: [0.08, 0.3, 0.1], at: [0, -0.15, 0], color: 'metal' },
        { joint: 'foot', shape: 'box', size: [0.29, 0.08, 0.16], at: [0.05, -0.04, 0], color: 'dark' },
      ],
    },
    motion: {
      idle: { chest: [-6, 0, 0], head: [4, 0, 0], arm: [6, 0, -14], fore: [24, 0, 0], thigh: [6, 0, -6], shin: [-12, 0, 0], foot: [6, 0, 6] },
      breath: { period: 2.4, add: { chest: [2, 0, 0], arm: [-2, 0, -3] } },
      walk: {
        ...WALK_LEVEL, fullSpeed: ENEMY_AI.approachSpeed, phasePerMeter: 5.2, kneeLift: 46, bounce: 0.035,
        lean: { chest: [-6, 0, 0], head: [4, 0, 0], cloth: [14, 0, 0] },
        swing: { thigh: [30, 0, 0], arm: [-28, 0, 0], chest: [0, 6, 0], hips: [0, -4, 0], cloth: [10, 0, 0] },
      },
      action: {
        ...PLAYER_ACTION, readyTurn: ENEMY_READY_TURN, windups: enemyWindups('medium'), maxLegs: 36,
        holds: { ...ENEMY_HOLDS, sword: { main: 'R', grip: 0.12, off: null, twist: 32, pose: { armL: [-16, 0, 30], foreL: [40, 0, 0], thigh: [12, 0, -8], shin: [-24, 0, 0], foot: [12, 0, 8] } } },
      },
    },
  },
  // 大 = 重量型: 肩幅の広い鎧・肩に埋まった小さな頭と 2 本の角・太い前腕・短い脚
  large: {
    rig: {
      colors: { hide: 0xc04a8f, plate: 0x5b4b7a, dark: 0x2a1838, bone: 0xf3e3cf },
      joints: {
        hips: { parent: null, at: [0, 0.92, 0] },
        chest: { parent: 'hips', at: [0, 0.16, 0] },
        head: { parent: 'chest', at: [0.12, 0.72, 0] },
        arm: { parent: 'chest', at: [0.02, 0.56, 0.6], mirror: true },
        fore: { parent: 'arm', at: [0, -0.46, 0], mirror: true },
        thigh: { parent: 'hips', at: [0, -0.04, 0.25], mirror: true },
        shin: { parent: 'thigh', at: [0, -0.4, 0], mirror: true },
        foot: { parent: 'shin', at: [0, -0.36, 0], mirror: true },
      },
      parts: [
        // 胴: 腹・帯・胸当て・背中の板
        { joint: 'hips', shape: 'prism', size: [0.44, 0.34, 0.4], at: [0, -0.02, 0], flat: [0.8, 1], color: 'dark' },
        { joint: 'chest', shape: 'ball', size: [0.38, 0.36, 0.46], at: [0.04, 0.16, 0], color: 'hide' },
        { joint: 'chest', shape: 'prism', size: [0.4, 0.42, 0.56], at: [0, 0.46, 0], flat: [0.65, 1], color: 'plate' },
        { joint: 'chest', shape: 'box', size: [0.12, 0.4, 0.6], at: [-0.34, 0.42, 0], rot: [-10, 0, 0], color: 'dark' },
        { joint: 'chest', shape: 'box', size: [0.05, 0.14, 0.24], at: [0.35, -0.04, 0], color: 'bone' },
        // 頭と角
        { joint: 'head', shape: 'ball', size: [0.2, 0.2, 0.2], at: [0.02, 0.12, 0], color: 'hide' },
        { joint: 'head', shape: 'prism', size: [0.17, 0.12, 0.13], at: [0.09, 0.02, 0], color: 'plate' },
        { joint: 'head', shape: 'box', size: [0.04, 0.05, 0.24], at: [0.19, 0.15, 0], color: 'dark' },
        { joint: 'head', shape: 'prism', size: [0.07, 0.28, 0.01], at: [0.04, 0.28, 0.2], rot: [-15, 0, 35], color: 'bone' },
        { joint: 'head', shape: 'prism', size: [0.07, 0.28, 0.01], at: [0.04, 0.28, -0.2], rot: [-15, 0, -35], color: 'bone' },
        // 腕（前腕が太い）と肩当て
        { joint: 'arm', shape: 'ball', size: [0.25, 0.21, 0.22], at: [0, 0.04, 0], color: 'plate' },
        { joint: 'arm', shape: 'prism', size: [0.13, 0.44, 0.16], at: [0, -0.24, 0], color: 'hide' },
        { joint: 'fore', shape: 'prism', size: [0.18, 0.38, 0.13], at: [0, -0.18, 0], color: 'plate' },
        { joint: 'fore', shape: 'ball', size: [0.16, 0.15, 0.15], at: [0, -0.44, 0], color: 'hide' },
        // 脚
        { joint: 'thigh', shape: 'prism', size: [0.17, 0.42, 0.21], at: [0, -0.2, 0], color: 'hide' },
        { joint: 'shin', shape: 'prism', size: [0.2, 0.36, 0.16], at: [0, -0.18, 0], color: 'plate' },
        { joint: 'foot', shape: 'box', size: [0.46, 0.12, 0.32], at: [0.07, -0.06, 0], color: 'dark' },
      ],
    },
    motion: {
      idle: { chest: [-10, 0, 0], head: [8, 0, 0], arm: [10, 0, -16], fore: [26, 0, 0], thigh: [12, 0, -8], shin: [-24, 0, 0], foot: [12, 0, 8] },
      breath: { period: 3.4, add: { chest: [2.5, 0, 0], arm: [-2, 0, -3] } },
      walk: {
        ...WALK_LEVEL, fullSpeed: ENEMY_AI.approachSpeed, phasePerMeter: 4.4, kneeLift: 34, bounce: 0.05,
        lean: { chest: [-5, 0, 0], head: [4, 0, 0] },
        swing: { thigh: [26, 0, 0], arm: [-18, 0, 0], chest: [0, 7, 4], hips: [0, -4, 0] },
      },
      action: {
        ...PLAYER_ACTION, readyTurn: ENEMY_READY_TURN, windups: enemyWindups('large'), raisedShift: [-0.4, -0.3], headClear: { up: 0.15, radius: 0.42 }, maxLegs: 24, // 短い脚を開きすぎると座り込んで見える
        holds: { ...ENEMY_HOLDS, spear: { ...ENEMY_HOLDS.spear, carry: LARGE_CARRY }, twin: { ...ENEMY_HOLDS.twin, carry: LARGE_CARRY }, hammer: { main: 'R', grip: 0.6, off: [0.1, 0.4], twist: 15, raisedTwist: -75, pose: { thigh: [6, 0, -8], shin: [-14, 0, 0], foot: [8, 0, 8] } } },
      },
    },
  },
};

/** 防御派生の共通土台（PBI-41b。層 swDefense）。パリィ判定・回避の無敵などは PBI-42〜45 でこの状態に乗せる */
export const DEFENSE = {
  /** 押し続けがこの秒数に達したらガード、それより前に離したら回避（タップ）。tick 整数に切り上げて比べる（PBI-50。0.2s → 12 tick が 13 にならない） */
  holdThreshold: 0.18,
  /** 攻撃（段）の開始からこの秒数以降なら、防御入力で攻撃をキャンセルして防御へ移る。前なら防御入力を保留してこの時刻に移る */
  attackCancelAfter: 0.12,
  /** attackCancelAfter を tick 数（LOOP.fixedDt 単位、切り上げ）へ直す時の浮動小数の誤差の許容。0.15s → 9 tick が 10 tick にならないように（PBI-49） */
  tickEpsilon: 1e-6,
  /** 攻撃中に保留した防御入力の寿命 (s)。キャンセル可能になる前に切れたら捨てる。holdThreshold と同じく tick 整数（切り上げ）で比べる（PBI-50） */
  defenseBuffer: 0.4,
  /** 防御中（回避/ガード/判定待ち）の攻撃入力を保持する秒数。防御が明けた時に残っていれば攻撃を出す。0 = 捨てる */
  attackBuffer: 0.25,
  /** 回避: 所要時間 (s) と移動距離 (m)。向きは移動入力（なければ向きの逆 = 後ろへ）。無敵は後続 PBI */
  evadeTime: 0.28,
  evadeDistance: 2.2,
  /** ガード中の移動速度の倍率 */
  guardMoveScale: 0.35,
  /** 状態遷移ログ（smoke 用）の最大件数 */
  logMax: 32,
  /** スマホの防御ボタン（右下。親指で届く位置。右端 64px の内に収める） */
  button: {
    size: '56px',
    right: '4px',
    bottom: '40px',
    font: 'bold 13px sans-serif',
    color: '#e5e7eb',
    bg: 'rgba(30,41,59,0.72)',
    bgActive: 'rgba(56,189,248,0.85)',
    border: '2px solid rgba(148,163,184,0.8)',
    radius: '50%',
    zIndex: '5',
    labels: { idle: '防御', evade: '回避', guard: 'ガード' },
    /** 押し続け中（タップか長押しかの判定待ち）にボタンの縁から満ちていく色。満ちたらガード（PBI-49） */
    holdFill: 'rgba(56,189,248,0.85)',
    /** ボタンの上の操作説明（タップ=回避・押し続け=ガード）。bottom はボタンの bottom + size + 余白 */
    hint: {
      text: 'タップ 回避\n長押し ガード',
      font: 'bold 10px sans-serif',
      lineHeight: '1.25',
      color: '#e5e7eb',
      bg: 'rgba(15,23,42,0.6)',
      padding: '2px 4px',
      radius: '4px',
      right: '2px',
      bottom: '100px',
    },
    /**
     * PC 幅（MOBILE_PANEL.maxWidth より広い）の配置（PBI-50 / QA-18a）。右上の層列は 960x540 で下端近くまで伸びるので、
     * ボタンと説明は左下（HUD の hits 表示の上）へ逃がす。説明は PC の操作（Shift+攻撃キー）にする
     */
    desktop: {
      left: '8px',
      bottom: '30px',
      hintLeft: '8px',
      hintBottom: '92px',
      hintText: 'Shift+攻撃\nタップ 回避\n長押し ガード',
    },
  },
};

/**
 * ジャンプの嘘（PBI-10a1。層 swJump）。重力と初速は height と airTime から決める（g = 8h/T², v0 = 4h/T）ので、
 * 2 つの値を変えても「その高さまで上がり、その時間で着地する」は崩れない。
 */
export const JUMP = {
  /** 最高点の高さ (m) */
  height: 1.2,
  /** 踏み切りから着地までの時間 (s) */
  airTime: 0.6,
  /**
   * 短押し（1 tick で離す）の最高点 (m。層 swJump ON)。離した後、頂点までの重力はこの高さになる強さに決まり、長く押すほど高くなる。
   * height 以上なら効かない。1 tick で上がる高さ（既定 0.13m）より低くはならない
   */
  shortHeight: 0.5,
  /** 離してから頂点までに上がる高さの下限 (m)。shortHeight が 1 tick で上がる高さ以下の時に、離した後の重力が無限にならないように */
  minReleaseRise: 0.01,
  /**
   * 先行入力の猶予 (s。層 swJump ON)。着地のこの秒数前までに空中で押したジャンプは、着地した tick に跳ぶ（tick 整数に切り上げ。既定 6 tick）。
   * 0 = 覚えない
   */
  bufferTime: 0.1,
  /**
   * コヨーテタイム (s。層 swJump ON)。跳ばずに縁を離れてからこの秒数の間は、空中でも押した tick に跳ぶ（tick 整数に切り上げ。既定 6 tick）。
   * 落ちた分の高さは戻さない。0 = 跳べない
   */
  coyoteTime: 0.1,
  /** 着地とみなす高さ (m)。浮動小数の誤差で着地が 1 tick 遅れないように */
  landEpsilon: 1e-6,
  /** 足元の影（空中だけ）: 半径は体の radiusScale 倍。fadeHeight (m) で minScale / minOpacity（倍率）まで縮む・薄まる */
  shadow: { color: 0x000000, radiusScale: 1.1, segments: 24, y: 0.02, opacity: 0.45, fadeHeight: 1.5, minScale: 0.6, minOpacity: 0.55 },
  /** ジャンプボタン。スマホ幅は右下の防御ボタンの操作説明（DEFENSE.button.hint）の上で、右端 64px の内に収める */
  button: {
    size: '56px',
    right: '4px',
    bottom: '136px',
    font: 'bold 11px sans-serif',
    color: '#e5e7eb',
    bg: 'rgba(30,41,59,0.72)',
    border: '2px solid rgba(250,204,21,0.8)',
    radius: '50%',
    zIndex: '5',
    label: 'ジャンプ',
    /** PC 幅（右上の層列を避けて左下）: 防御ボタンの右、操作説明の下 */
    desktop: { left: '72px', bottom: '30px', label: 'ジャンプ\n[F]' },
  },
};

/**
 * 頂点の滞空（PBI-10b1。層 swJump）。上下の速さ |vy| が「踏み切りの初速 × speedRatio」より小さい間だけ重力を gravityScale 倍にする。
 * 速さの帯で決めるので、頂点の前と後で同じだけ浮き、可変ジャンプの短押しでも頂点の前後に掛かる。帯の出入りは step の途中でも区切って積分する（jump.ts）。
 * 既定（高さ 1.2m・滞空 0.6s）: 初速 8m/s・帯 ±2m/s で、帯の中は 0.075s×2 → 0.15s×2（滞空 +0.15s ≒ +9 tick）、最高点 +0.075m。
 */
export const JUMP_HANG = {
  /** 帯の広さ（踏み切りの初速に対する比 0〜1） */
  speedRatio: 0.25,
  /** 帯の中の重力の倍率（1 = 変わらない。小さいほど浮く） */
  gravityScale: 0.5,
  /** 倍率の下限（0 で重力が消えて頂点から降りなくならないように） */
  minGravityScale: 0.05,
};

/**
 * 落下の重力増（PBI-10b2。層 swJump）。滞空の帯（JUMP_HANG）を下へ抜けたら（vy ≤ −帯）重力を gravityScale 倍にする。
 * 境目は jump.ts の integrate が step の途中でも区切って積分するので、高さ・速さは境目で途切れない（変わるのは重力だけ）。
 * 既定（高さ 1.2m・滞空 0.6s）: 落下 0.3s → 0.3/√1.5 ≒ 0.245s（18 → 15 tick）。
 */
export const JUMP_FALL = {
  /** 落下中の重力の倍率（1 = 変わらない。大きいほど速く落ちる） */
  gravityScale: 1.5,
  /** 倍率の下限（1 未満にして落下を遅くする用途は JUMP_HANG に任せる） */
  minGravityScale: 1,
};

/**
 * ジャンプ叩きつけ（PBI-19a1。層 swJump）: 空中で攻撃を押すと speed (m/s) で急降下する（全武器共通）。普通に落ちる方が速い時はその速さ。
 * 既定のジャンプは 8 m/s で着地するので、それより十分速くする
 */
export const JUMP_SLAM = {
  speed: 20,
  /**
   * 同時押しの猶予 (s。PBI-19a3)。踏み切りからこの秒数以内の攻撃は、その場で降りずに頂点まで待ってから急降下する（tick 整数に切り上げ。既定 5 tick）。
   * 指が少しずれても低い所で降りないように。0 = 同じ tick に押した時だけ待つ
   */
  grace: 0.08,
  /**
   * 着地の当たり（PBI-19a2）: 急降下で着地した tick に、足元から x/z の距離が radius (m) 以内の敵（中心で測る）へ 1 回ずつ当てる
   * 地面の高低差（STAGE.melee）のほかに高さの差は見ない（他の攻撃と同じ。段差 0.9m の上の足元は、床の敵の体 1.6m の中ほどの高さ）。
   */
  radius: 2.1,
  /** 威力（全武器共通。剣の 1 振り = 1）。振りごとの倍率（パリィ反撃・返し技・締め技）は掛けない */
  damage: 2,
};

/**
 * 叩きつけの止め（PBI-19b1。層 swJump）: 急降下の着地で 1 体以上に当たった時、ヒットの層の止め（HIT_STOP。振りの上限 5 step）とは別に
 * round(落差 m × stepsPerMeter) step（上限 maxSteps）を足す。落差 = 急降下を始めた足元の高さ − 着地面の高さ。高いほど減らない
 * 既定 4: 0.2/0.4/0.6/0.9/1.2m → 1/2/2/4/5 step（+ ヒットの層の 3 step）
 */
export const JUMP_SLAM_STOP = {
  stepsPerMeter: 4,
  maxSteps: 12,
};

/**
 * 叩きつけの沈み（PBI-19b3。層 swJump。層 swCamera も ON の時だけ）: 急降下の着地（当たりの有無を問わない）で、カメラを下へ dip = min(落差 m × dipPerMeter, maxDip) (m) ずらし、
 * ハンマーの衝撃波の沈み込み（SHOCKWAVE.cameraDip/Freq/Decay/Duration）と同じ式 −dip·e^(−decay·t)·cos(2π·freq·t) で戻す。t はシミュレーション時間（ヒットストップ中は沈んだまま）。
 * 落差は 19b1 と同じ（急降下を始めた足元の高さ − 着地面の高さ）。高いほど減らない
 * 既定 0.2: 0.2/0.4/0.6/0.9/1.2m → 0.04/0.08/0.12/0.18/0.24m（ハンマーの溜め最大 0.22m と同程度）
 */
export const JUMP_SLAM_SINK = {
  dipPerMeter: 0.2,
  maxDip: 0.5,
  freq: 6,
  decay: 7,
  /** この時間 (s) を過ぎたら打ち切って基準へ戻す */
  duration: 0.6,
};

/**
 * 叩きつけの輪（PBI-19b2。層 swJump）: 急降下の着地（当たりの有無を問わない）で、着地点の着地面の高さ + lift (m) に輪を出す。
 * 外径は startRatio × 半径から expandTime (s) で当たりの半径（JUMP_SLAM.radius。着地の時の値）まで広がり、そこで holdTime (s) かけて薄れて消える。
 * 太さ width (m)。色・不透明度・分割数はハンマーの衝撃波の輪（SHOCKWAVE.ringColor / ringOpacity / ringSegments）と同じ。
 * 時間はシミュレーション時間（ヒットストップ中は止まる。止まっている間も startRatio の大きさで見える）。半径は当たりの半径（JUMP_SLAM.radius）に従う
 */
export const JUMP_SLAM_RING = {
  startRatio: 0.35,
  expandTime: 0.12,
  holdTime: 0.2,
  width: 0.3,
  lift: 0.03,
};

/**
 * 叩きつけの予兆円（PBI-19b4。層 swJump）: 急降下の間（jump.slamming）、足元の真下の着地面の高さ + lift (m) に
 * 外径 = 当たりの半径（JUMP_SLAM.radius。毎 tick 参照）の円を出す。縁の太さ width (m)・縁の不透明度 edgeOpacity、内側の塗り fillOpacity。
 * 色は color。着地・被弾・武器切替・層 OFF で消す（急降下が終われば出さない）
 */
export const JUMP_SLAM_TELEGRAPH = {
  color: 0xff5a5a,
  width: 0.08,
  edgeOpacity: 0.7,
  fillOpacity: 0.15,
  lift: 0.02,
  segments: 48,
};

/**
 * 草の揺れ（PBI-08a1。層 propSway）。敵の初期配置ごとに tuftsPerEnemy 個の草むらを clusterRadius (m) の輪に置く（向きは等間隔 + clusterStartAngle）。
 * 毎 tick（シミュレーション step。ヒットストップ中は止まる）、見えている武器の刃（柄の端〜先端の線。二刀は 2 本）が前の tick から今の tick までに
 * 掃いた四角形（地面へ投影）と各草むらの距離 d を測り、d < reach なら最大角 = maxAngleDeg × (1 − d/reach) で倒す（遠いほど増えない。reach の外は 0）。
 * 倒れる向き = 最も近い刃の点が tick 間に動いた向き（刃に沿って手元へ戻る分は捨てる。動いていなければ刃の水平の向き = 弓・魔法の構え）。
 * 1 回の振り（刃が見えている間）では、それまでより近づいた tick だけ倒し直す。
 * 倒れた後の角度 = 最大角 × e^(−decay·t) × cos(2π·freq·t)（t は倒れてからのシミュレーション時間、duration で 0 に戻す）。今の角度より大きい時だけ倒し直す。
 * 振り = 刃が振りの最中（combat.sweeping。溜め・予備動作・硬直は含まない。射撃武器は構え・撃っている間）。
 */
export const PROP_SWAY = {
  /** 揺れの強さ: 軌跡の上（d = 0）での最大角（度） */
  maxAngleDeg: 50,
  /** 届く距離 (m): 軌跡からこの距離以上の草は揺れない */
  reach: 1.5,
  freq: 2.5,
  decay: 3.5,
  /** 倒れてからこの時間 (s) で打ち切って直立に戻す */
  duration: 1.6,
  /** 向きの判定: tick 間の刃の動きがこの長さ (m) 未満なら「動いていない」として刃の外向きに倒す */
  minMove: 0.001,
  tuftsPerEnemy: 5,
  clusterRadius: 0.75,
  clusterStartAngle: 0.3,
  /** 1 つの草むらの葉（円錐）の数・高さ (m)・根元の半径 (m)・根元の散らばり (m)・外への開き（ラジアン） */
  blades: 3,
  bladeHeight: 0.38,
  bladeRadius: 0.035,
  bladeSpread: 0.07,
  bladeLean: 0.25,
  bladeSegments: 4,
  color: 0x4ade80,
};

/**
 * 吊り下げ物の揺れ（PBI-08a2。層 propHang）。プレイヤーの初期位置から (角度, 距離) の places に柱を立て、腕の先 (高さ pivotY) から
 * 長さ ropeLength の紐でランタンを吊るす（柱は吊り点から外へ armLength）。ランタンは 2 次元の振り子（角度ベクトル θ。度）:
 *   θ'' = −ω0²·θ − damping·θ'（ω0 = √(gravity/ropeLength)。シミュレーション時間で毎 tick。ヒットストップ中は止まる）
 * 毎 tick、草の揺れと同じ刃の掃いた四角形（地面へ投影）とランタンの (x, z) の距離 d を測り、押す強さ（度）を決める:
 *   d ≤ hitRadius（刃が当たる）: hitAngleDeg / hitRadius < d < windReach（風圧）: windAngleDeg × (1 − (d − hitRadius)/(windReach − hitRadius)) / それ以外: 0
 * 押す強さ × ampScale を、1 回の振りの中でそれまでの最大を超えた分だけ、角速度（× ω0）として刃の動く向きへ足す（向きは草の揺れと同じ）。
 * 振幅（√(θ² + (θ'/ω0)²)）は maxAngleDeg で頭打ち。stopDeg 未満になったら止める（止まるまでの秒 = 動き出してから止まるまで）。
 * PBI-08a3: d は高さも見る。刃の上で最も近い点が tick 間に通った高さの範囲と、静止したランタンの中心の高さ（pivotY − ropeLength − lanternHeight/2）
 *   の差から heightReach を引いた分（負は 0）を縦の隔たり g とし、d ← √(d² + g²)。地上の振り（刃の高さ 0.8m、ランタン 1.14m）は g = 0 で 08a2 のまま、
 *   ジャンプ中の振り（刃が高い）は遠くなり弱く押す
 */
export const PROP_HANG = {
  /** 振れ幅の倍率（押す強さに掛ける） */
  ampScale: 1,
  /** 減衰 (1/s)。大きいほど早く止まる（振幅は e^(−damping·t/2) で減る。2ω0 ≈ 8.9 未満の範囲で使う） */
  damping: 1.6,
  /** 刃が当たった時の押す強さ（度）と、当たりとみなす距離 (m) */
  hitAngleDeg: 40,
  hitRadius: 0.2,
  /** 風圧: hitRadius のすぐ外での押す強さ（度）と、届く距離 (m。これ以上は揺れない） */
  windAngleDeg: 14,
  windReach: 1.4,
  /** 刃とランタンの高さの差がこれ以内なら同じ高さとみなす (m。PBI-08a3。地上の振りの差 0.34m より大きく、ジャンプの頂点の差 0.86m より小さく) */
  heightReach: 0.4,
  /**
   * 急降下（PBI-08a4。層 swJump ON の時）: slamDescent = 急降下中（と着地した tick）も押す。刃のメッシュは振りの間しか出ないので、構えた刃の高さ
   * （足元 + 回転軸の高さ）が tick 間に落ちた範囲とランタンの高さの差（heightReach を引いた分）と、x/z はプレイヤーから武器の長さ × slamDescentReachScale を超えた分の √。
   * slamImpact = 着地の叩きつけで押す: 着弾点（着地した足元の高さ）から x/z の距離が JUMP_SLAM.radius × slamImpactRadiusScale を超えた分と、
   * 高さの差から heightReach を引いた分の √ を、刃と同じ押す強さの式（hitRadius/windReach）に通して外向きに押す。
   * 強さの倍率 = slamImpactMinScale（落差 0）〜 1（落差 slamImpactFullDrop m 以上）。false で S049 の挙動（急降下・着地では揺れない）
   * PBI-08a5（叩きつけの風圧）: 着地の叩きつけだけ、高さの差から引く分を heightReach ではなく slamImpactHeightReach (m) にする
   * （足元からこの高さまでを同じ高さとみなす。既定 1.2 = 静止したランタンの高さ 1.14m を含む。0.4 = heightReach と同じで S050 の挙動）。
   * 押す強さに slamImpactBoost を掛ける（1 = S050。落差の倍率と掛け合わせるので高く跳ぶほど大きい）
   */
  slamDescent: true,
  slamDescentReachScale: 1,
  slamImpact: true,
  slamImpactRadiusScale: 1,
  slamImpactMinScale: 0.5,
  slamImpactFullDrop: 1.2,
  slamImpactHeightReach: 1.2,
  slamImpactBoost: 1.5,
  /** 振幅の上限（度）と、止めるしきい値（度） */
  maxAngleDeg: 75,
  stopDeg: 1,
  gravity: 9.8,
  ropeLength: 0.5,
  /** 吊り点の高さ (m)・柱から吊り点までの腕の長さ (m) */
  pivotY: 1.75,
  armLength: 0.5,
  /** 置き場所: プレイヤーの初期位置からの [角度（度。x 軸から反時計回り）, 距離 (m)]。敵の配置（30° + 60°·k）の間の向き。剣の届く 2.1m の内外を混ぜる */
  places: [[0, 2.3], [60, 1.4], [120, 2.6], [180, 1.8], [240, 3.2], [300, 1.2]] as [number, number][],
  poleRadius: 0.035,
  ropeRadius: 0.008,
  lanternRadius: 0.12,
  lanternHeight: 0.22,
  lanternSegments: 8,
  poleColor: 0x8b5a2b,
  lanternColor: 0xf59e0b,
  lanternEmissive: 0x7c2d12,
};

/**
 * 樽が転がる（PBI-08b1。層 propRoll）。プレイヤーの初期位置から (角度, 距離, 種類) の places に樽（横倒しの円柱）・木箱を置く。
 * 毎 tick、草の揺れと同じ刃の掃いた四角形（地面へ投影）と物の (x, z) の距離が contactRadius 以下なら「当たり」。1 回の振りで 1 度だけ、
 * 刃の動く向き（草の揺れと同じ sweepDir）へ 速さ = pushSpeed × weaponPush[武器]（無ければ weaponPushDefault）× pushScale (m/s) を与える（動いていれば足す）。
 * 地面の摩擦で減速: 減速度 = friction × gravity × (樽 rollFrictionMul / 木箱 1)。移動距離 = v²/(2a)、止まるまで = v/a（摩擦に対して単調に減る）。
 * 樽は進む向きへ向きを変え、進んだ距離 / barrelRadius だけ転がる。木箱は滑るだけ。時間はシミュレーション時間（ヒットストップ中は止まる）。
 * 見た目だけ（当たり・敵・プレイヤーには触らない）。
 * 押し合いと場の端（PBI-08b3）: 樽・木箱は半径 bodyRadius[種類] の円。毎 tick（移動・押した後）solveIters 回まわして
 * 樽どうしは半分ずつ押し離し法線方向の速度を反発係数 barrelBounce で交換、敵・プレイヤー（半径 ENEMIES/PLAYER.radius。足元が bodyHeight 以上なら無視）からは
 * 樽だけを押し出し相手の速度（前 tick との差。bodySpeedMax で頭打ち）に対して bodyBounce で跳ねる（敵・プレイヤーは動かさない = 一方向）。
 * 段差（層 swJump ON の時だけ）と場の端（床 FLOOR.size の内側 edgeInset）は壁: 押し戻して wallBounce で跳ね返る。最後に場の端へ必ず収める。
 *
 * weaponPush の表（PBI-08b3 で決定。重さの順: 鞭 < 双剣 < 剣 < 槍 < 大剣 < ハンマー。摩擦 0.6・倍率 1 の平地で 1 振り後に転がる/滑る距離）:
 * | 武器 | weaponPush | 速さ m/s | 樽 m | 木箱 m |
 * | whip 鞭 | 0.7 | 1.75 | 0.43 | 0.26 |
 * | twin 双剣 | 0.8 | 2.00 | 0.57 | 0.34 |
 * | sword 剣 | 1.0 | 2.50 | 0.89 | 0.53 |
 * | spear 槍 | 1.1 | 2.75 | 1.07 | 0.64 |
 * | greatsword 大剣 | 1.4 | 3.50 | 1.74 | 1.04 |
 * | hammer ハンマー | 1.8 | 4.50 | 2.87 | 1.72 |
 * | その他（弓・魔法・レーザー。刃の軌跡がある時だけ） | weaponPushDefault 1 | 2.50 | 0.89 | 0.53 |
 */
export const PROP_ROLL = {
  /** 押す強さの倍率 */
  pushScale: 1,
  /** 地面の摩擦係数（減速度 = friction × gravity。樽は rollFrictionMul を掛ける） */
  friction: 0.6,
  /** 刃が当たった時に与える速さ (m/s。武器の倍率を掛ける前) */
  pushSpeed: 2.5,
  /** 武器ごとの当たりの強さ（pushSpeed に掛ける）。無い武器は weaponPushDefault */
  weaponPush: { sword: 1, twin: 0.8, spear: 1.1, greatsword: 1.4, hammer: 1.8, whip: 0.7 } as Record<string, number>,
  weaponPushDefault: 1,
  /** 刃の掃いた範囲からこの距離 (m) 以内なら当たり（樽の半径 + 刃の厚み） */
  contactRadius: 0.35,
  /** 樽の転がり摩擦は滑り摩擦のこの倍（転がる方が遠くまで行く） */
  rollFrictionMul: 0.6,
  /** この速さ (m/s) 未満で止める */
  stopSpeed: 0.02,
  gravity: 9.8,
  /** 置き場所: プレイヤーの初期位置からの [角度（度。x 軸から反時計回り）, 距離 (m), 0 = 樽 / 1 = 木箱]。敵（30° + 60°·k）・ランタン（60°·k）の間の向き。
   *  PBI-08b3: 初期位置で敵・プレイヤーと重ならない（中心距離 ≥ bodyRadius + 敵の半径）ように 15°/1.5 → 0°/1.4、275°/1.6 → 270°/1.3 */
  places: [[0, 1.4, 0], [95, 1.8, 1], [165, 1.3, 0], [215, 1.9, 0], [270, 1.3, 1], [335, 2.0, 0]] as [number, number, number][],
  /** 押し合いの円の半径 (m)。[樽（横倒しの円柱の足跡 0.56×0.6 を囲む）, 木箱（0.5 角の内接 0.25 と外接 0.35 の間）] */
  bodyRadius: [0.3, 0.3] as [number, number],
  /** 敵・プレイヤーの足元がこの高さ (m) 以上なら樽の上を越える（押し合わない）。樽の高さ 2 × barrelRadius 程度 */
  bodyHeight: 0.5,
  /** 押し合いを解く反復回数（樽が詰まった時に 1 tick で解き切る） */
  solveIters: 6,
  /** 反発係数: 樽どうし / 敵・プレイヤー / 壁（場の端・段差） */
  barrelBounce: 0.6,
  bodyBounce: 0.3,
  wallBounce: 0.4,
  /** 敵・プレイヤーの速さ（前 tick との差 / dt）の上限 (m/s)。smoke の瞬間移動で樽が飛ばないように */
  bodySpeedMax: 8,
  /** 挟まれた物の逃がし: 反復の後にこれ (m) より深く重なっていたら、重ならない一番近い点へ移す。移す先は円の外へ escapeGap (m) 足し、
   *  中心からこの距離 (m) 以内の円だけを候補に使う */
  squeezeSlack: 0.0001,
  escapeGap: 0.002,
  escapeReach: 1.5,
  /** 場の端: 床の端からこの距離 (m) 内側を壁にする */
  edgeInset: 0,
  barrelRadius: 0.28,
  barrelLength: 0.6,
  barrelSegments: 12,
  crateSize: 0.5,
  barrelColor: 0x92400e,
  crateColor: 0xb45309,
};

/**
 * 木箱が壊れる（PBI-08b2。層 propBreak。層 propRoll の木箱に乗せる）。刃の当たり（propRoll と同じ判定。1 回の振りで 1 回）を数え、
 * breakHits 回目の当たりで木箱を消して（押さない）debrisCount 個の破片を出す。破片の初速 = 当たりの向き × debrisSpeed
 * + 水平に均等な向き（i / debrisCount 周）× debrisSpread + 上へ debrisUp（偶数番は × debrisUpAlt）。重力 gravity で落ち、
 * 地面で debrisBounce で跳ね水平は debrisGroundFriction を掛ける。debrisLife 秒（シミュレーション時間）で消え、最後の debrisShrink 秒で縮む。
 * 割れた木箱は押し合い・当たりから外れる。乱数なし（毎回同じ飛び方）。PBI-08b4: 層 propRoll OFF でも、places の木箱だけを置いたまま（押さない・押し合わない）同じ判定で数えて割る。PBI-08b5: その木箱は足元が crateSize より下の敵・プレイヤーを足跡（crateSize 角）の外へ押し戻す（割れたら通れる）。breakHits = 耐久回数
 */
export const PROP_BREAK = {
  /** 耐久回数（この回数目の当たりで割れる） */
  breakHits: 3,
  debrisCount: 8,
  /** 破片の出る輪の半径（木箱の一辺に対する比） */
  debrisRingFrac: 0.25,
  /** 破片の z 軸回転の x 軸回転に対する比 */
  debrisSpinZRatio: 0.7,
  /** 破片の一辺 (m) */
  debrisSize: 0.14,
  /** 当たりの向きの速さ・水平に散る速さ・上への速さ (m/s) */
  debrisSpeed: 2.2,
  debrisSpread: 1.4,
  debrisUp: 3.2,
  debrisUpAlt: 0.6,
  /** 回転の速さ (rad/s) */
  debrisSpin: 9,
  gravity: 9.8,
  /** 地面で跳ねる時の反発係数（縦）と水平速度に掛ける倍率 */
  debrisBounce: 0.35,
  debrisGroundFriction: 0.6,
  /** 破片が消えるまで (s) と、最後に縮む長さ (s) */
  debrisLife: 1.2,
  debrisShrink: 0.3,
  debrisColor: 0xd97706,
};

/**
 * 練習用の段差（PBI-10a3。層 swJump）。height は普通のタップ（0.1 秒以下。最高点 0.9m 未満）では届かず、長押しなら乗れる高さ（PBI-19a3 で 0.6 → 0.9m）。
 * 位置は敵の初期配置（中心から 1.6〜3.8m）の外。depth は、壁ぎわから既定のジャンプで前へ押したままでも越えずに乗れる長さ（0.9m より上にいる 0.3s × 5m/s = 1.5m より長い）。
 * 足元の中心が天面の上にある間だけ支える。横の壁はカプセルの下端の丸みに合わせる（src/game/jumpStep.ts）。
 */
export const JUMP_STEP = {
  height: 0.9,
  /** 天面の中心 (x, z) と大きさ (m) */
  x: 0,
  z: -6,
  width: 3.2,
  depth: 2.8,
  color: 0x4d7c6f,
  edgeColor: 0xa7f3d0,
};

/**
 * 角の補正（PBI-10b3。層 swJump。段差 JUMP_STEP の角だけ）。上昇中でなく（vy ≤ 0）、足元が天面より 0 より下・reach 以内で、側面に触れている（jumpStep.ts の押し戻しが効く）tick に、
 * 足元の中心を天面の縁の内側へ寄せて（横へ動くのは最大 √(reach(2r − reach))。r = PLAYER.radius）天面に乗せる（着地。足元を上へ最大 reach 持ち上げる）。
 * 跳ばずに縁から落ちている間は効かない（縁から歩いて降りられなくならないように）。段差の下側（頭をぶつける天井）はないので、頭の補正はない。
 */
export const JUMP_CORNER = {
  /** 補正幅 (m): 天面からこの深さまで足が下がっていても乗せる（0 = 補正なし）。崖（層 swStage）では、1 tick にこれより深く降りる急降下でも、この深さを通った時に触れていれば乗せる（PBI-75c1f） */
  reach: 0.1,
  /** 寄せる先を天面の縁からこれだけ内側にする (m)。縁ちょうどだと計算の丸めで「天面の上でない」になり、乗った次の tick に落ちることがある */
  edgeInset: 0.01,
};

/**
 * 気持ちよく躱す（PBI-42。層 swDefense。防御の回避に乗せる）。嘘はすべてここ:
 * - 無敵は回避の見た目（DEFENSE.evadeTime）より invulnExtra 秒長い（tick 整数に切り上げ）。
 * - ジャスト判定の窓は広め: 回避を始めた時、届く距離（attackReach + reachMargin）にいる敵の攻撃判定が出るまで window 秒以内、
 *   または判定が出てから lateGrace 秒以内（まだ当たっていない）ならジャスト。
 * - すり抜け: 回避中は敵との押し合いを無視する（passThrough）。現状プレイヤーと敵の押し合い処理はないので、回避の移動を何にも止めさせない約束として持つ。
 */
export const JUST_EVADE = {
  /** 回避の無敵を見た目より長くする秒数 */
  invulnExtra: 0.1,
  /** ジャスト判定の窓（判定が出るまでの残り秒数がこれ以下） */
  window: 0.3,
  /** 判定が出てからこの秒数以内の回避もジャスト（遅め救済） */
  lateGrace: 0.05,
  /** 届く距離の上乗せ (m)。わずかに届かない敵の攻撃も躱したことにする */
  reachMargin: 0.3,
  /** 回避中は敵との押し合いを無視する */
  passThrough: true,
  /** ジャスト回避のスロー: 時間の倍率と長さ（実時間 s。step 数 = ceil(slowTime * slowScale / fixedDt) に直して数える。0.35×0.35 → 8 step。PBI-50） */
  slowScale: 0.35,
  slowTime: 0.35,
  /** 残像: 間隔（実時間 s）・寿命 (s)・最初の不透明度・色・最大数 */
  ghostInterval: 0.04,
  ghostLife: 0.25,
  ghostOpacity: 0.45,
  ghostColor: 0x7dd3fc,
  ghostMax: 8,
  /**
   * スローとヒットストップが重なった時の規則（PBI-50）。直列にする: ヒットストップ → スローの残り。
   * - pauseSlowOnHitStop: ヒットストップ中はスローの時計（残り step）を進めない（ヒットストップでスローが食われない）
   * - hitStopRealSpeed: ヒットストップ中の止まる step は通常速度（倍率 1）で数える（スローで止まる時間が 1/slowScale 倍に伸びない）
   * どちらも false で S018 に近い挙動（止まる step もスローの時計を進め、スロー倍率で伸びる）
   */
  pauseSlowOnHitStop: true,
  hitStopRealSpeed: true,
};

/**
 * 受けて弾く（PBI-44。層 swDefense。防御のガードに乗せる）。嘘はすべてここ:
 * - 有効角は見た目（足元の扇 = visualHalfAngleDeg）より angleExtraDeg 広い（向きから ±(visual + extra) 度以内の敵の攻撃を受ける）。
 * - 削りダメージなし（受けたら被弾処理を一切呼ばない）。
 * - 弾き: 敵を knockbackSpeed / knockbackDistance で大きく押し、enemyStun 秒は AI を止める（のけぞり）。ヒットストップ hitStopSteps（通常ヒットより長め）。
 */
export const GUARD_BOUNCE = {
  /** 見た目の扇の半角（度） */
  visualHalfAngleDeg: 55,
  /** 有効角の上乗せ（度） */
  angleExtraDeg: 35,
  /** 弾きのヒットストップ (step) */
  hitStopSteps: 7,
  /** 敵ノックバックの初速 (m/s) と総移動の上限 (m) */
  knockbackSpeed: 24,
  knockbackDistance: 2.0,
  /** 弾いた敵の AI を止める秒数（のけぞり） */
  enemyStun: 0.6,
  /** 足元の扇（ガード中だけ表示）: 内外半径 (m)・高さ・色・不透明度・弾いた瞬間の不透明度と戻る時間 (s)・分割数 */
  arc: { inner: 0.55, outer: 1.05, y: 0.03, color: 0x93c5fd, opacity: 0.28, flashOpacity: 0.85, flashTime: 0.18, segments: 24 },
};

/**
 * いなして逆襲（PBI-43。層 swDefense。防御入力に乗せる）。嘘はすべてここ:
 * - 窓: 防御入力を押した tick から、敵の攻撃が当たる tick までが window + earlyExtra 秒以内（tick に切り上げ）ならパリィ。
 *   earlyExtra が「当たる瞬間より手前に広げる」嘘。B-44: 弾き（guardBounce）は有効角内で常時、パリィは窓だけ。窓内ならパリィ優先。
 * - 成功: 被弾なし。敵を押して enemyStun 秒よろめかせる（AI 停止）。ヒットストップ hitStopSteps → スロー（slowScale で slowTime 実時間 s。
 *   step 数に直して数え、ヒットストップとの重なりは JUST_EVADE.pauseSlowOnHitStop / hitStopRealSpeed と同じ規則）。
 * - 反撃: counterTime 秒（シミュレーション時間）以内に始めた振りは damageMul 倍。狙いはパリィした敵へ吸着（tryStart の target）、
 *   その敵が magnetRange m 以内なら判定の形に関係なく必ず当たる。
 */
export const PARRY = {
  /** 正直な窓 (s)。当たる tick から遡ってこの秒数以内に押していればパリィ */
  window: 0.1,
  /** 窓を当たる瞬間より手前に広げる嘘 (s) */
  earlyExtra: 0.1,
  /** パリィのヒットストップ (step) */
  hitStopSteps: 9,
  /** スロー: 倍率と長さ（実時間 s） */
  slowScale: 0.3,
  slowTime: 0.3,
  /** 敵を押す初速 (m/s)・総移動の上限 (m)・よろめき (s) */
  knockbackSpeed: 10,
  knockbackDistance: 0.6,
  enemyStun: 1.0,
  /** 反撃猶予 (s)・反撃のダメージ倍率・必ず当たる距離 (m) */
  counterTime: 0.8,
  damageMul: 2.5,
  magnetRange: 3.0,
  /** 成功の輪（足元に広がる）: 色・不透明度・最大半径 (m)・寿命 (s)・高さ・分割数・内径比・広がり始めの大きさ比 */
  ring: { color: 0xfde047, opacity: 0.9, radius: 1.8, life: 0.25, y: 0.04, segments: 32, innerRatio: 0.85, startScale: 0.3 },
};

/**
 * 溜めて返す（PBI-45。層 swDefense。押し続け溜め = 層 swWeapon の溜め中だけ効く）。嘘はすべてここ:
 * - 吸収（スーパーアーマー）: 溜め中に敵の攻撃が当たる tick で被弾処理を呼ばない（のけぞり・操作不能・溜めの中断なし）。
 *   短いヒットストップ absorbHitStopSteps と発光で「受けた」ことだけ見せる。
 * - 溜め段階: 溜めの割合を stages 段に分ける（段 = floor(割合 × stages)、溜め切り = stages）。受けるたびに boostStages 段ぶん溜めを足す。
 * - 返し技: 受けた後に離した振り。判定の範囲（arc 半径 / line 長さ）を rangeMul 倍、ダメージを damageMul 倍（溜めの強さに上乗せ）。
 *   振り始めに受けた敵へ向き直り（吸着）、その敵が magnetRange m 以内なら判定の形に関係なく必ず当たる。
 */
export const CHARGE_COUNTER = {
  /** 溜め段階の数（溜め上限を等分） */
  stages: 3,
  /** 受けるたびに進める段数（溜め上限 × boostStages / stages 秒を足す） */
  boostStages: 2,
  /** 吸収のヒットストップ (step) */
  absorbHitStopSteps: 4,
  /** 返し技の判定範囲の倍率・ダメージ倍率・必ず当たる距離 (m) */
  rangeMul: 1.5,
  damageMul: 1.8,
  magnetRange: 4.0,
};

/**
 * 連続ヒットで強化（PBI-40b。層 swWeapon）。プレイヤーのヒットを graceSec（ゲーム時間。ヒットストップ中は止まる）内に重ねた数で段階を決め、
 * 振り始めにその段階を振り全体へ固定する。段階 0 = 通常、1 = 強化（boostHits 以上）、2 = 締め技（finisherHits 以上。撃つと数え直し）。
 * 倍率は [段階0, 段階1, 段階2] の順。段階 0 は必ず 1（層 OFF と同じ）。
 */
export const HIT_STREAK = {
  /** 最後のヒットからこの秒数ヒットがなければ途切れて段階 0 */
  graceSec: 1.5,
  /** 強化段階に入るヒット数 */
  boostHits: 5,
  /** 締め技が派生するヒット数 */
  finisherHits: 10,
  /** 軌跡の帯の太さの倍率（刃の内側へ広げる） */
  trailWidthMul: [1, 1.6, 2.2],
  /** 締め技の軌跡の色（段階 1 は武器の色のまま） */
  finisherTrailColor: 0xffb347,
  /** ノックバック初速の倍率（層 swHit の knockback ON の時だけ効く） */
  knockbackMul: [1, 1.5, 2.2],
  /** ダメージ・判定範囲の倍率（締め技だけ上げる） */
  damageMul: [1, 1, 1.5],
  rangeMul: [1, 1, 1.3],
  /** 締め技の段番号（PBI-57。上の倍率配列の添字。段階 0 通常 / 1 強化 / この値 締め技） */
  finisherStage: 2,
  /**
   * 締め技の専用モーション（PBI-40c）。武器 id ごとに、締め技の振りの掃く角度 arcDeg（度。向きは元の段の向き）と長さの倍率 durationMul で置き換える。
   * 掃く払い（判定 arc・多段でない段）だけに効く。載っていない武器は倍率（上の damageMul / rangeMul 等）だけ。
   * 剣の値は PBI-57
   */
  finisherMotion: {
    sword: { arcDeg: 540, durationMul: 1.4 },
  } as Record<string, { arcDeg: number; durationMul: number }>,
};

/**
 * 受けの手応え（PBI-51。層 swDefense）。弾き・ジャスト回避・パリィ・溜め返しの吸収の瞬間に、層1 の火花片（HIT_SPARK の形・速さ・寿命）を
 * 種類ごとの色・数で出す。吸収は短い白い閃光（プレイヤーを包む球が広がって消える）も出す。音は SFX.guard（層 swHit ON の時だけ）。
 * 実被弾（敵の攻撃がプレイヤーに当たった）にもヒットストップ hurtHitStopSteps を出す（スローとの重なりは JUST_EVADE の規則どおり）。
 */
export const GUARD_FX = {
  /** 実被弾のヒットストップ (step)。0 で出さない */
  hurtHitStopSteps: 4,
  /** 火花の発生位置: プレイヤー→敵の線上の割合（0 = プレイヤー、1 = 敵）と高さ (m。HIT_SPARK.offsetY に足す) */
  sparkAlong: 0.5,
  sparkY: 0.2,
  /** 種類ごとの火花の色・数（数はプールに収まる範囲で。プール = HIT_SPARK.poolSize） */
  sparks: {
    guardBounce: { color: 0x93c5fd, count: 12 },
    justEvade: { color: 0x7dd3fc, count: 6 },
    parry: { color: 0xfde047, count: 16 },
    chargeCounter: { color: 0xffffff, count: 10 },
  },
  /** 吸収の白い閃光: 色・最初の不透明度・寿命（実時間 s）・半径 (m) の始まりと終わり・高さ・分割数 */
  flash: { color: 0xffffff, opacity: 0.85, life: 0.12, radiusStart: 0.5, radiusEnd: 1.3, y: 0.8, segments: 16 },
};

export type GuardFxKind = keyof typeof GUARD_FX.sparks;

/**
 * 比較モード: 入力の録画（PBI-09a1）。層パネルの「録画/停止」で開始・終了し、列の下の欄に書き出し/読み込みする。
 * 録画はメモリ（最後の 1 本）と、書き出した文字列（URL の urlKey= / テキスト欄）に残る
 */
/** PBI-09b1 比較モード: B の層構成を載せる URL のキー（INPUT_TAPE の読み込み直しでも残す） */
const COMPARE_URL_KEY = 'cmp';

export const INPUT_TAPE = {
  /** 書き出し形式の版（違う版の文字列は読まない） */
  formatVersion: 1,
  /** URL のキー（書き出しでアドレスバーに付け、読み込み時に拾う） */
  urlKey: 'rec',
  /** pointerdown の押した要素がキャンバス（攻撃・スティックの領域）の時の記述 */
  canvasTarget: 'c',
  /** 層パネルの録画ボタンの表示（idle の n = 最後の録画の tick 数） */
  labels: { idle: '● 録画', recording: '■ 停止', last: (n: number) => `● 録画（前回 ${n} tick）` },
  /** 切替の列の書き出し/読み込み */
  ioLabels: { closed: '録画の書き出し/読み込み ▼', open: '録画の書き出し/読み込み ▲' },
  /** 書き出し/読み込みの欄を開いて始めるか（既定は畳む。PBI-73c2: 390x700 で開いた列がタップ攻撃を遮っていた） */
  ioDefaultOpen: false,
  exportLabel: '書き出し',
  importLabel: '読み込み',
  /** 書き出し欄の行数 */
  textRows: 3,
  status: {
    none: '録画なし',
    loaded: (n: number) => `${n} tick を読み込みました`,
    exported: (n: number) => `${n} tick を書き出しました（URL にも付けました）`,
    bad: '読み込めません（形式が違います）',
  },
  /** PBI-09a2: 録画開始・再生の時に付ける URL のキー（読み込み直して同じ初期状態から始める。読み込み後に URL から消す） */
  modeUrlKey: 'tape',
  /** modeUrlKey の値: 録画を始める / 再生する */
  modes: { record: 'rec', play: 'play' },
  /** 読み込み直しても残す URL のキー（層・武器・調整値は再生時の現在値で付け直す。smoke の固定クロックなどはそのまま） */
  keepUrlKeys: [LOOP.fixedClockUrlKey, LOOP.smokeHoldUrlKey, COMPARE_URL_KEY, BASE_URL_KEY],
  /** 再生ボタンの表示（n = 録画の tick 数、i = 流した tick 数） */
  playLabels: { idle: '▶ 再生', none: '▶ 再生（録画なし）', playing: (i: number, n: number) => `■ 再生中 ${i}/${n}` },
  /** 再生中のボタン表示を書き直す間隔（tick） */
  playPaintEvery: 15,
  /** 録画開始・再生のための読み込み直しで、ダメージ数字・火花のばらつきを始める乱数の種（回ごとに同じ列にする） */
  seed: 9001,
  /** pointerdown の pointerType の頭文字 → 型（再生で PointerEvent を作り直す） */
  pointerTypes: { m: 'mouse', t: 'touch', p: 'pen' } as Record<string, string>,
  /** keydown/keyup の修飾キーのビット（録画の flags。録画 inputTape と再生 inputReplay が共用する唯一の定義。PBI-09b1） */
  keyFlags: { shift: 1, repeat: 2, ctrl: 4, meta: 8, alt: 16 },
};

/**
 * PBI-09b1 比較モード（2 構成の同時シミュレーション）: 同じ入力・同じ初期状態から層構成 A（このページ）と B（隠した iframe）を毎 tick 並走させる。
 * 表示は A。キー/ボタンで B の表示に切り替える。B の構成は URL の urlKey（ON の層 id・大スイッチ id を listSep 区切り。空 = 全層 OFF。minus も参照）
 */
export const COMPARE = {
  urlKey: COMPARE_URL_KEY,
  /** B 側（iframe）の印に付ける URL のキーと値 */
  roleUrlKey: 'cmpRole',
  roleB: 'b',
  /** urlKey の層 id の区切り */
  listSep: ',',
  /** cmp= の項目の頭に付けると「既定の構成からその層・大スイッチを OFF」（例: cmp=-swCamera。PBI-73b1） */
  minus: '-',
  /** 比較を始める時の B の構成（空 = 全層 OFF。始めた後は層パネルの編集対象を B にして選ぶ。PBI-09b3） */
  defaultB: '',
  /** A/B の表示を切り替えるキー */
  viewKeys: ['KeyB'],
  /** 層パネルのボタン（比較 ON/OFF・表示の切替） */
  labels: { off: '比較 OFF', on: '比較 ON', view: (v: string) => `表示: ${v}（B キー）` },
  viewNames: { a: 'A', b: 'B' },
  /** PBI-09b3: 層パネルの一番上の「どちらの構成を変えるか」のボタン（v = viewNames）。B を編集中はボタンを塗り、層ボタンの枠の色も変える（幅は変えない。パッドの選択枠の水色とは別の色） */
  editLabel: (v: string) => `比較: ${v} を編集`,
  editColorB: '#0b1220',
  editBgB: '#c084fc',
  editLayerBorderB: '1px solid #c084fc',
  /** B を編集中は、A にしか効かない部品・敵 AI などのボタンを押せなくして薄くする */
  editDisabledOpacity: '0.4',
  /** B の iframe と、比較中の A のパネルの重なり順（パネルが上。分割のラベル sideLabelStyle.zIndex よりも上） */
  frameZ: '1',
  panelZ: '3',
  /** PBI-09b2: 表示の切替の順（A → B → 分割 → A）。分割の表示名 */
  viewOrder: ['a', 'b', 'split'] as const,
  splitName: 'A|B',
  /** 分割の向き: 幅 ÷ 高さがこれ以上なら左右（A 左・B 右）、未満なら上下（A 上・B 下）。各側は画面の半分（splitFrac） */
  splitSideBySideMinAspect: 1,
  splitFrac: 0.5,
  /** PBI-09b4: 分割に入った時に層パネルの列を開いておくか（false = 「層 ▼」に畳む。PC 幅でも分割中は開閉ボタンを出し、開くと画面全幅の上に重ねる） */
  splitLayersDefaultOpen: false,
  /** 分割の各側のラベル（構成名）。side = A/B、name = 構成名 */
  sideLabel: (side: string, name: string) => `${side}: ${name}`,
  /** 構成名（ON の層の数で表す） */
  configNames: { allOff: '全層 OFF', allOn: '全層 ON', some: (n: number, total: number) => `${n}/${total} 層 ON` },
  /** ラベルの見た目（各側の下端中央。操作は受けない） */
  sideLabelStyle: {
    bottom: '6px', font: '12px/1.3 system-ui, sans-serif', color: '#fff', background: 'rgba(0,0,0,0.55)',
    padding: '2px 8px', borderRadius: '4px', zIndex: '2',
  },
};

/** スマホ幅のパネル配置（PBI-03b3）。この幅以下をスマホ幅の UI にする */
export const MOBILE_PANEL = {
  /** スマホ扱いにする最大ビューポート幅（px） */
  maxWidth: 600,
  /** 層ボタン列の折りたたみボタン */
  layersToggleLabels: { open: '層 ▲', closed: '層 ▼' },
  /** 切替の列は既定で折りたたむ（右側の敵とダメージ数字を隠さない。PBI-73b2 で PC 幅も） */
  layersDefaultOpen: false,
  /** 層ボタン列を開いている間は隠す右下の操作（列の行を覆うため。閉じたら戻す。PBI-67） */
  hideWhileLayersOpen: ['[data-option="jumpButton"]', '[data-option="defense"]', '[data-ui="defense-hint"]'] as readonly string[],
};

/** 設定の URL 共有（クエリ文字列）。既定値と違う項目だけ書き出す。キーは層・部品の id をそのまま使う */
export const URL_SHARE = {
  copyLabel: 'URL をコピー',
  copiedLabel: 'コピーしました',
  /** コピー完了表示を元に戻すまでの時間 (ms) */
  copiedLabelMs: 1500,
  /** clipboard API が使えない時に出す選択可能テキストの説明 */
  fallbackHint: '長押しでコピー:',
  /** ON/OFF の書き出し値 */
  on: '1',
  off: '0',
  /** 切替ボタン（多値トグル）を目的の値まで押す最大回数（1 周して見つからなければ元の値で止まる） */
  maxOptionCycles: 16,
};
