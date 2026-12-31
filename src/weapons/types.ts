import type { LayerId, WeaponFeel } from '../tuning';

// 武器定義の型。数値の実体は src/tuning.ts に置き、定義はそれを参照する（マジックナンバー禁止）。

/** モーション: 振りの時間と、その間に掃く角度（開始角 = 振り始めの向き） */
export interface WeaponMotion {
  /** 所要時間（秒） */
  duration: number;
  /** 掃く角度（ラジアン、反時計回り）。2π で一回転 */
  arc: number;
  /** 振り始めの角度ずれ（向きからのラジアン）。省略 = 0（向きから反時計回りに掃く）。払いを向きの中心に振るなら -arc/2 */
  startOffset?: number;
  /** 突きで武器が前へ伸びる距離（見た目）。省略 = 0 */
  thrust?: number;
  /** 振り終わり後の硬直（秒）。この間は次の振りが出ない（連携の先行入力は受け付ける）。省略 = 0 */
  recovery?: number;
  /**
   * モーションの種別（PBI-38b）。'sweep' = 水平に arc を掃く（既定）。'slam' = 柄が縦に回る振り下ろし:
   * 向きは振り始めのまま（arc は使わない）、仰角 raise（頭上）→ land（前方の地面）へ。溜めの windupBack は raise からさらに後ろへ引く角度
   */
  kind?: 'sweep' | 'slam';
  /** slam の振り上げ・着弾の仰角（ラジアン。0 = 水平前方、正 = 上） */
  raise?: number;
  land?: number;
  /** 振りの加速カーブの指数（PBI-38a）。掃いた角度 = arc × 経過割合^easeIn。省略 = 1（等速）。> 1 で前半遅く後半速い */
  easeIn?: number;
  /** 溜め（秒）。攻撃入力から振り始めまで。判定なし。省略 = 0（すぐ振る） */
  windup?: number;
  /** 溜めの間に振り始めの向きから後ろへ引く角度（ラジアン。見た目だけ）。省略 = 0 */
  windupBack?: number;
  /**
   * 押し続けで溜める（PBI-15c）。あれば windup は「溜め上限」: 押している間だけ溜まり、離すと振る。
   * min 秒より早く離しても min まで溜めてから振る。強さ = minPower（min で離す）〜 1（windup で溜め切り）。省略 = 入力から windup 秒で自動で振る。
   * 層 swWeapon が OFF の時も自動で振る（PBI-15d。強さ 1・手応えの倍率なし）
   */
  charge?: { min: number; minPower: number };
  /**
   * 多段（PBI-16a。二刀）: 振りを count 拍に等分し、拍ごとに当たった記録を消して同じ敵へ何度も当てる。
   * 拍 k の判定は「その拍で掃いた角度」を period ごとに繰り返した範囲（刃が period おきに並ぶ = 2 本なら π）。省略 = 1 振り 1 回
   */
  multiHit?: { count: number; period: number };
}

/** 判定形状。'arc' = プレイヤー中心の扇（掃いた角度範囲かつ半径内）。'line' = 向きに沿った細長いカプセル（突き） */
export interface ArcHitShape {
  kind: 'arc';
  /** 半径（プレイヤー中心から） */
  radius: number;
}
/** 突き: プレイヤー中心から向きに沿った線分（長さ length）からの距離が width/2 以内。長さは突きの伸びに合わせて 0 → length */
export interface LineHitShape {
  kind: 'line';
  length: number;
  /** 判定の幅（線分からの距離の 2 倍） */
  width: number;
  /** モーションの何割で length まで伸び切るか（0〜1） */
  extendRatio: number;
}
/** 叩きつけ（PBI-38b）: 向きに forward 先の着弾点を中心にした半径 radius の円。判定は振り終わり（着弾）の瞬間だけ */
export interface CircleHitShape {
  kind: 'circle';
  forward: number;
  radius: number;
}
/**
 * 鞭の払い（PBI-17a1）: プレイヤー中心の扇（半径 radius）だが、根元から先端へしなって遅れて届く。
 * 距離 d の点の掃いた割合 = (経過割合 − lag × f) / (1 − lag) を 0..1 に丸めたもの（f = (d − inner)/(radius − inner) を 0..1 に丸めたもの）。
 * 根元（inner 以内）は振りの (1 − lag) で掃き切り、先端は lag ぶん遅れて振り終わりちょうどに掃き切る。lag = 0 なら arc と同じ
 */
export interface WhipHitShape {
  kind: 'whip';
  radius: number;
  /** 遅れのない根元の半径 */
  inner: number;
  /** 先端の遅れ（振りの所要時間に対する割合、0..<1） */
  lag: number;
}
export type WeaponHitShape = ArcHitShape | LineHitShape | CircleHitShape | WhipHitShape;

/** 連携の 1 段（突き→払い 等） */
export interface AttackStep {
  motion: WeaponMotion;
  hitShape: WeaponHitShape;
  damage: number;
  /** 振り終わりに後方へ退く段か（WeaponChain.step の層が ON の時だけ） */
  backstep?: boolean;
  /** 固定の強さ（0..1。ダメージに掛け、hit に power として載せる）。省略 = 1（溜め武器は溜めで決まる）。ハンマーの短押し技 */
  power?: number;
  /** 突進（PBI-37b。二刀の突進斬り）: 振り始めから duration 秒で向きへ distance m 進む（移動の勢いの踏み込みに足す）。省略 = なし。
   * 進んでいる間は、進路の前 front m・横 halfWidth m 以内の敵にも、振りの判定形状に関係なく当たる（PBI-83。追い越してすり抜けない） */
  dash?: { distance: number; duration: number; front: number; halfWidth: number };
  /**
   * 拘束・引き寄せ（PBI-17b1。鞭の長押し）: 範囲に入った敵のうち一番近い 1 体だけに当て、duration 秒でプレイヤーの方へ distance m 引き寄せる
   * （プレイヤー中心から stop m より近くへは引かない）。その hit はノックバックしない（bind）。省略 = 通常の振り
   */
  bind?: { distance: number; duration: number; stop: number };
}

/** 短押し/長押しの技（PBI-37）。層 swWeapon ON の時だけ: 押した時間が threshold 秒未満で離せば tap、threshold に達したら hold */
export interface HoldMoves {
  tap: AttackStep;
  hold: AttackStep;
  /** しきい値（秒） */
  threshold: number;
  /** PBI-37b: true なら短押しは武器の連携（chain）の段を連打で進める（二刀の剣舞）。chain がなければ tap */
  tapChain?: boolean;
}

/** 退き・キャンセル猶予・入力バッファ。層 swWeapon が ON の時だけ効く（OFF なら連携は従来どおり） */
export interface ChainStepFeel {
  backstepDistance: number;
  backstepDuration: number;
  cancelWindow: number;
  inputBuffer: number;
}

/** 連携: 振りの途中/硬直中の攻撃入力で次の段へ。最後の段の後は最初に戻る */
export interface WeaponChain {
  steps: AttackStep[];
  /** 硬直が明けた後も、この秒数以内の入力なら次の段から出す（過ぎたら最初の段へ） */
  linkWindow: number;
  /** 退き・キャンセル（省略 = なし） */
  step?: ChainStepFeel;
}

/** 見た目（細長い箱）。回転軸からの柄の距離と高さ */
export interface WeaponModel {
  color: number;
  length: number;
  width: number;
  thickness: number;
  handleOffset: number;
  height: number;
  /** 柄の先端に付ける頭（ハンマー）。省略 = 箱 1 つ */
  head?: { color: number; length: number; width: number; thickness: number };
  /** 溜めの見た目（頭の色・発光・大きさ）。省略 = 溜めても見た目は変わらない */
  charge?: { chargeColor: number; fullColor: number; emissiveMax: number; grow: number };
  /** 2 本目の刃（二刀）: 回転軸を挟んで angleDeg（度）回した位置に同じ刃を置く。省略 = 1 本 */
  twin?: { angleDeg: number };
  /** 発光の強さ（0..1。色そのものを光らせる。PBI-16c 二刀）。省略 = 0 */
  emissive?: number;
  /** 軌跡の見た目（PBI-16c 二刀）: width = 帯が刃の長さの何割を覆うか、color = 帯の色。省略 = SWORD_TRAIL の値 */
  trail?: { width: number; color: number };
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
   * 武器に切り替えた時に適用する手応えの値（12b）。書かない値は tuning.ts の初期値そのまま。
   */
  layerDefaults: WeaponFeel;
  /** 切り替えた時に ON/OFF する層（PBI-16c）。ユーザーが URL/トグルで触った層は上書きしない。離れたら LAYERS の既定へ戻す */
  layerOn?: Partial<Record<LayerId, boolean>>;
  /** true なら振り終わりに地面へ着弾し 'impact' イベントを出す（ハンマー。PBI-15b） */
  groundImpact?: boolean;
  /** 連携（省略 = motion/hitShape/damage の 1 段だけ。剣・大剣はこれ） */
  chain?: WeaponChain;
  /** 短押し/長押しの技（省略 = 押した時間で技が変わらない） */
  holdMoves?: HoldMoves;
  /** 間合い詰め（PBI-39c。層 lunge）。値は tuning.ts の LUNGE。省略 = 詰めない */
  lunge?: LungeDef;
  /** 魔法連射（PBI-18a）: 振らずに溜め→連射の小魔弾を撃つ（game/magicRapid.ts。値は MAGIC_RAPID）。省略 = 振る武器 */
  rapidFire?: boolean;
  /** 弓（PBI-26a）: 振らずに引き絞り→1 本放つ（game/bowShot.ts。値は BOW_SHOT）。省略 = 振る武器 */
  bowShot?: boolean;
  /** レーザー（PBI-27a）: 振らずに押し続けで照射して薙ぐ（game/laserSweep.ts。値は LASER_SWEEP）。省略 = 振る武器 */
  laserBeam?: boolean;
  /** 雷撃（PBI-30a1）: 振らずに、押して離すと狙った地点へ雷を落とす（game/lightningStrike.ts。値は LIGHTNING_STRIKE）。省略 = 振る武器 */
  lightningStrike?: boolean;
}

/** 間合い詰めの武器ごとの値: distance = 1 回の最大距離(m)、speed = 速さ(m/s)、maxRange = 詰める対象になる敵との距離の上限(m) */
export interface LungeDef {
  distance: number;
  speed: number;
  maxRange: number;
}
