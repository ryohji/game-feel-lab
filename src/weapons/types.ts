// 武器定義の型。数値の実体は src/tuning.ts に置き、定義はそれを参照する（マジックナンバー禁止）。

/** モーション: 振りの時間と、その間に掃く角度（開始角 = 振り始めの向き） */
export interface WeaponMotion {
  /** 所要時間（秒） */
  duration: number;
  /** 掃く角度（ラジアン、反時計回り）。2π で一回転 */
  arc: number;
}

/** 判定形状。'arc' = プレイヤー中心の扇（掃いた角度範囲かつ半径内）。槍の突き等は 12b 以降で種類を足す */
export interface ArcHitShape {
  kind: 'arc';
  /** 半径（プレイヤー中心から） */
  radius: number;
}
export type WeaponHitShape = ArcHitShape;

/** 見た目（細長い箱）。回転軸からの柄の距離と高さ */
export interface WeaponModel {
  color: number;
  length: number;
  width: number;
  thickness: number;
  handleOffset: number;
  height: number;
}

export interface WeaponDef {
  id: string;
  /** 表示名（12b の切替 UI 用） */
  label: string;
  motion: WeaponMotion;
  hitShape: WeaponHitShape;
  /** ヒット 1 回あたりのダメージ */
  damage: number;
  model: WeaponModel;
  /**
   * 層ごとの既定調整値（TUNING_SLIDERS の id → 値）。武器に切り替えた時に適用する想定（12b）。
   * 空なら tuning.ts の初期値そのまま。
   */
  layerDefaults: Partial<Record<string, number>>;
}
