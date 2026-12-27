// 層3b UI フィードバック: コンボ表示。スイングをまたいだ連続ヒット数を画面左上に出し、途切れまでの猶予をバーで見せる。
// 猶予（COMBO.graceSec）内に次のヒットがなければ途切れてフェードアウト。層 swHit が OFF の間は数えず何も出さない。
// 猶予の時計は COMBO.defaultClock: 'game' = シミュレーション step で数え、ヒットストップ中は減らさない / 'real' = 実時間（S007 の挙動）。
import { COMBO as C, type ComboClock } from '../tuning';
import { layers } from '../engine/layers';
import { onHit } from '../engine/events';

export class ComboCounter {
  private readonly box: HTMLDivElement;
  private readonly num: HTMLSpanElement;
  private readonly bar: HTMLDivElement;
  /** 現在の連続ヒット数（途切れたら 0） */
  count = 0;
  /** 最後のヒットからの経過（秒。clock に応じてゲーム時間か実時間） */
  private sinceHit = 0;
  /** 猶予を数える時計（実行時に切り替え可能） */
  clock: ComboClock = C.defaultClock;
  /** 猶予切れで途切れた回数（スモーク確認用） */
  breaks = 0;
  /** 途切れた後のフェード経過（秒）。負 = フェード中でない */
  private fadeAge = -1;
  private shown = 0;

  constructor(parent: HTMLElement) {
    this.box = document.createElement('div');
    this.box.dataset.ui = 'combo';
    Object.assign(this.box.style, {
      position: 'absolute', top: C.top, left: C.left, display: 'none', pointerEvents: 'none',
      fontFamily: C.fontFamily, fontWeight: C.fontWeight, textShadow: C.outline, transformOrigin: 'left top',
    });
    this.num = document.createElement('span');
    const label = document.createElement('span');
    label.textContent = ` ${C.label}`;
    Object.assign(label.style, { fontSize: `${C.labelPx}px`, color: C.colors[0] });
    const track = document.createElement('div');
    Object.assign(track.style, { width: `${C.barWidthPx}px`, height: `${C.barHeightPx}px`, background: C.barBg, marginTop: `${C.barGapPx}px` });
    this.bar = document.createElement('div');
    Object.assign(this.bar.style, { height: '100%', width: '100%', background: C.barColor, transformOrigin: 'left center' });
    track.appendChild(this.bar);
    const line = document.createElement('div');
    line.append(this.num, label);
    this.box.append(line, track);
    parent.appendChild(this.box);
    onHit(() => {
      if (!layers.isOn('swHit')) return;
      if (this.fadeAge >= 0) this.clear(); // 途切れて消えかけの表示は捨てて 1 から数え直す
      this.count++;
      this.sinceHit = 0;
    });
    layers.subscribe((id, on) => { if (id === 'swHit' && !on) this.clear(); });
  }

  /** 表示中のヒット数（非表示なら 0） */
  get visible(): number { return this.shown; }

  /** 猶予の時計を 'game' ⇔ 'real' で切り替える */
  toggleClock(): void {
    this.clock = this.clock === 'game' ? 'real' : 'game';
  }

  /** シミュレーション step ごと（ヒットストップで止まった step では呼ばない）。clock='game' の時だけ猶予を進める */
  tickGame(dt: number, freeze = false): void {
    if (this.clock !== 'game' || freeze || this.count === 0 || this.fadeAge >= 0) return;
    this.sinceHit += dt;
  }

  /** 即座に消して数をリセット（層 OFF 時） */
  clear(): void {
    this.count = 0;
    this.fadeAge = -1;
    this.shown = 0;
    this.box.style.display = 'none';
  }

  /** 描画フレームごと（実時間）。表示・フェードを進め、clock='real' なら猶予も進める。freeze 中は経過を止める（スモーク撮影用） */
  update(realDt: number, freeze = false): void {
    if (!layers.isOn('swHit')) return;
    const dt = freeze ? 0 : realDt;
    if (this.fadeAge >= 0) {
      this.fadeAge += dt;
      if (this.fadeAge >= C.fadeSec) { this.clear(); return; }
      this.box.style.opacity = String(1 - this.fadeAge / C.fadeSec);
      return;
    }
    if (this.count === 0) return;
    if (this.clock === 'real') this.sinceHit += dt;
    if (this.sinceHit >= C.graceSec) {
      // 途切れ: 表示していたらフェード、していなければそのままリセット
      this.count = 0;
      this.breaks++;
      if (this.shown > 0) { this.fadeAge = 0; this.bar.style.transform = 'scaleX(0)'; } else this.clear();
      return;
    }
    if (this.count < C.minShow) return;
    this.shown = this.count;
    let tier = 0;
    while (tier < C.colorSteps.length && this.count >= C.colorSteps[tier]) tier++;
    this.num.textContent = String(this.count);
    this.num.style.color = C.colors[Math.min(tier, C.colors.length - 1)];
    this.num.style.fontSize = `${C.fontPx * Math.min(C.sizeMax, 1 + C.sizeStep * (this.count - 1))}px`;
    const pop = this.sinceHit < C.popTime ? C.popScale + (1 - C.popScale) * (this.sinceHit / C.popTime) : 1;
    this.box.style.transform = `scale(${pop})`;
    this.box.style.opacity = '1';
    this.bar.style.transform = `scaleX(${1 - this.sinceHit / C.graceSec})`;
    this.box.style.display = 'block';
  }
}
