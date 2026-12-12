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
