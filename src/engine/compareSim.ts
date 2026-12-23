// PBI-09b1 比較モード（2 構成の同時シミュレーション）: 同じ入力・同じ初期状態から、層構成 A（このページ）と B（隠した iframe）を毎 tick 並走させる。
// B は同じページを about:blank の iframe へ書き直して作る（モジュールの状態・window の __* が A と別。file:// でも同じオリジンのまま触れる）。
// B の URL は A の今の設定（武器・調整値など）に B の層構成を重ねたもの + COMPARE.roleUrlKey。B は自分のループでは時間を進めず、
// A の update が tick を進めるたびに、A がその tick に受けた入力（ライブ = InputTape.capture / 再生 = InputReplay.step の戻り値）を渡して 1 tick 進める。
// 始める時は読み込み直す（INPUT_TAPE と同じく tick 1 から、同じ乱数の種）。表示は A、COMPARE.viewKeys / ボタンで B の iframe を前に出す。
import { COMPARE as C, INPUT_TAPE as R, LAYERS, LAYER_PANEL as P, URL_SHARE as U } from '../tuning';
import type { InputFrame } from './inputTape';

/** 読み込み時の URL */
const startQuery = new URLSearchParams(window.location.search);
/** このページが B 側（iframe の中）か */
export const isCompareB = startQuery.get(C.roleUrlKey) === C.roleB;
/** このページが A 側で比較中か（URL に B の構成がある） */
const activeA = !isCompareB && startQuery.has(C.urlKey);
/** B を作るための元のページ（main が DOM を足す前の HTML。モジュールの評価時に控える） */
const snapshot = activeA ? `<!doctype html>${document.documentElement.outerHTML}` : '';

/** B 側が window.__cmpB に出す口 */
export interface CompareB {
  /** A のこの tick の入力で 1 tick 進める（trace = この tick の状態を trace に積むか。A が録画中・再生中の tick） */
  step: (frame: InputFrame, trace: boolean) => void;
  /** A の描画フレームごとに呼ぶ（draw = B を表示中か） */
  render: (draw: boolean) => void;
  /** 時間を進めずに描くだけ（smoke の tick 送り中のフレーム） */
  draw: () => void;
  /** 毎 tick の状態（A の __replayTrace と同じ形） */
  trace: number[][];
  visible: boolean;
}

/** B の層構成の文字列（ON の層 id を区切って並べる）→ ON の層 id の集合 */
const parseB = (v: string): Set<string> => new Set(v.split(C.listSep).map((s) => s.trim()).filter((s) => s !== ''));

/** 比較の ON/OFF を変えて読み込み直す（cmp = B の構成、null = 比較 OFF）。録画（rec=）と smoke のキーは残す */
export function reloadCompare(query: string, cmp: string | null): void {
  const cur = new URLSearchParams(window.location.search);
  const q = new URLSearchParams(query);
  for (const k of R.keepUrlKeys) { const v = cur.get(k); if (v !== null) q.set(k, v); }
  const rec = cur.get(R.urlKey);
  if (rec) q.set(R.urlKey, rec);
  if (cmp === null) q.delete(C.urlKey); else q.set(C.urlKey, cmp);
  const { href } = window.location;
  window.location.replace(`${href.split(/[?#]/)[0]}?${q.toString()}`);
}

/**
 * A 側の比較。active = false（URL に cmp がない）なら何もしない（比較 OFF は以前と同じ）。
 * parent: A のパネルと同じ重なりの文脈（#app。fixed は自分の重なりを作るので、iframe も中に入れてパネルを上に出す）。
 * query: A の今の設定（層・武器・調整値。urlState.query）。layerDefault: 層 id の既定（今の武器の既定を含む）
 */
export class CompareSim {
  readonly active = activeA;
  /** B の構成（ON の層 id。比較 OFF なら空） */
  readonly bLayers = activeA ? parseB(startQuery.get(C.urlKey) ?? C.defaultB) : new Set<string>();
  /** B を表示中か */
  showingB = false;
  /** 表示を切り替えた時に呼ぶ（ボタンの書き直し） */
  onView: (() => void) | null = null;
  private frame: HTMLIFrameElement | null = null;

  constructor(parent: HTMLElement, query: string, layerDefault: (id: string) => boolean) {
    if (!this.active) return;
    // B の URL: A の設定から層のキーを除き、B の構成で既定と違う層だけ載せる（単独の読み込みと同じ形）。smoke の固定クロックなどは残す
    const q = new URLSearchParams(query);
    for (const l of LAYERS) {
      q.delete(l.id);
      const on = this.bLayers.has(l.id);
      if (on !== layerDefault(l.id)) q.set(l.id, on ? U.on : U.off);
    }
    for (const k of R.keepUrlKeys) { const v = startQuery.get(k); if (v !== null && k !== C.urlKey) q.set(k, v); }
    q.set(C.roleUrlKey, C.roleB);
    const f = document.createElement('iframe');
    f.tabIndex = -1;
    f.setAttribute('aria-hidden', 'true');
    Object.assign(f.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', border: '0', visibility: 'hidden', pointerEvents: 'none', zIndex: C.frameZ });
    parent.appendChild(f);
    const doc = f.contentDocument!;
    doc.open();
    // document.open で iframe の URL は A と同じになる。モジュールが走る前に B の URL へ置き換える
    f.contentWindow!.history.replaceState(null, '', `${window.location.href.split(/[?#]/)[0]}?${q.toString()}`);
    doc.write(snapshot);
    doc.close();
    this.frame = f;
    // 表示切替のキー。InputTape・InputReplay より先に登録する: 再生中のライブ入力の止めより前なので再生中も効き、
    // ここで止めるので録画にも B への入力にもゲームの操作にも入らない
    const onKey = (e: KeyboardEvent) => {
      if (!C.viewKeys.includes(e.code)) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || t.tagName === 'TEXTAREA' || t.tagName === 'INPUT')) return;
      e.stopImmediatePropagation();
      if (e.type === 'keydown' && !e.repeat) this.toggleView();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    window.addEventListener('keyup', onKey, { capture: true });
  }

  /** B の口（B の読み込みが終わるまで null） */
  get b(): CompareB | null {
    return (this.frame?.contentWindow as unknown as { __cmpB?: CompareB } | null)?.__cmpB ?? null;
  }

  /** A の tick を進めてよいか（比較中は B の準備ができるまで待つ。同じ tick 1 から並走させる） */
  get ready(): boolean { return !this.active || this.b !== null; }

  /** A のこの tick の入力を B に渡して 1 tick 進める */
  step(frame: InputFrame, trace: boolean): void { this.b?.step(frame, trace); }

  /** A の描画フレームごと（draw = A が描くフレームか） */
  render(draw: boolean): void { this.b?.render(draw && this.showingB); }

  toggleView(): void {
    if (!this.active || !this.frame) return;
    this.showingB = !this.showingB;
    this.frame.style.visibility = this.showingB ? 'visible' : 'hidden';
    const b = this.b;
    if (b) b.visible = this.showingB;
    this.onView?.();
  }

  /** 層パネルの列に「比較 ON/OFF」と（比較中なら）「表示: A/B」のボタンを足す。panel: A のパネル（比較中は B の iframe より上に出す） */
  mountButtons(list: HTMLElement, panel: HTMLElement, query: () => string): void {
    const mk = (id: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.option = id;
      Object.assign(b.style, {
        font: P.font, padding: P.padding, minHeight: P.minHeight, border: P.border, borderRadius: P.radius,
        cursor: 'pointer', touchAction: 'manipulation', userSelect: 'none', pointerEvents: 'auto', flexShrink: '0',
      });
      list.appendChild(b);
      return b;
    };
    const paint = (b: HTMLButtonElement, on: boolean, text: string) => {
      b.textContent = text;
      b.style.color = on ? P.colorOn : P.colorOff;
      b.style.background = on ? P.bgOn : P.bgOff;
      b.setAttribute('aria-pressed', String(on));
    };
    const toggle = mk('compare');
    paint(toggle, this.active, this.active ? C.labels.on : C.labels.off);
    toggle.addEventListener('click', () => { toggle.blur(); reloadCompare(query(), this.active ? null : C.defaultB); });
    if (!this.active) return;
    panel.style.zIndex = C.panelZ;
    const view = mk('compareView');
    const paintView = () => paint(view, this.showingB, C.labels.view(this.showingB ? C.viewNames.b : C.viewNames.a));
    view.addEventListener('click', () => { view.blur(); this.toggleView(); });
    this.onView = paintView;
    paintView();
    // 表示の切替にすぐ届くよう、層の列が閉じていれば開く（録画・再生の読み込み直しと同じ）
    if (view.offsetParent === null) list.ownerDocument.querySelector<HTMLElement>('[data-option="layersToggle"]')?.click();
  }
}
