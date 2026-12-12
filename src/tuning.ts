// すべての調整値をここに集約する（マジックナンバー禁止）。

export const LOOP = {
  /** 固定タイムステップ（秒） */
  fixedDt: 1 / 60,
  /** 1 フレームで処理する最大ステップ数（スパイラル・オブ・デス防止） */
  maxStepsPerFrame: 5,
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

export const ENEMIES = {
  color: 0xf472b6,
  count: 6,
  radius: 0.4,
  length: 0.8,
  /** プレイヤー初期位置の周囲に円形配置する距離（剣の半径内に入る） */
  ringRadius: 2.0,
  /** 配置の開始角度（ラジアン） */
  ringStartAngle: Math.PI / 6,
};

export const HUD = {
  font: '12px monospace',
  color: '#c8ccd6',
  margin: '8px',
};
