// PBI-09b1 比較モード（2 構成の同時シミュレーション）: 同じ入力・同じ初期状態から、層構成 A（このページ）と B（隠した iframe）を毎 tick 並走させる。
// B は同じページを about:blank の iframe へ書き直して作る（モジュールの状態・window の __* が A と別。file:// でも同じオリジンのまま触れる）。
// B の URL は A の今の設定（武器など）に B の層構成を重ねたもの + COMPARE.roleUrlKey。B は自分のループでは時間を進めず、
// A の update が tick を進めるたびに、A がその tick に受けた入力（ライブ = InputTape.capture / 再生 = InputReplay.step の戻り値）を渡して 1 tick 進める。
// 始める時は読み込み直す（INPUT_TAPE と同じく tick 1 から、同じ乱数の種）。表示は A、COMPARE.viewKeys / ボタンで B の iframe を前に出す。
import { COMPARE as C, INPUT_TAPE as R, LAYERS, LAYER_PANEL as P, URL_SHARE as U } from '../tuning';
import { formatConfig, layerKeys, parseConfig, switches } from './bigSwitch';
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
  /** PBI-75d1a: ステージの種類を A に合わせる */
  setStage: (id: string) => void;
  visible: boolean;
  /** PBI-09b3: B の今の層の ON/OFF・切替（層パネルで押したのと同じ）・変化の知らせ（武器切替での変化も） */
  isOn: (id: string) => boolean;
  toggle: (id: string) => void;
  onLayer: ((id: string) => void) | null;
}

/** PBI-09b3: 層ボタンが読み書きする相手 */
export interface LayerEditTarget { isOn: (id: string) => boolean; toggle: (id: string) => void }
/** PBI-09b3: 層パネルの口（編集対象の差し替え・層ボタンの書き直し・列の上の見出し） */
export interface LayerEditor {
  setTarget: (t: LayerEditTarget | null) => void;
  repaint: (id: string) => void;
  mountHead: (el: HTMLElement) => void;
  /** PBI-09b4: 分割の出入り・分割中の向きの変化（列を畳む・画面全体を基準に置く・高さを詰め直す） */
  setSplit: (on: boolean) => void;
}

/** 比較の表示（PBI-09b2） */
export type CompareView = (typeof C.viewOrder)[number];

/** 構成名（ON の層 id の集合 → 表示名。PBI-09b2 の分割ラベル） */
export function configName(on: Set<string>): string {
  const n = LAYERS.filter((l) => on.has(l.id)).length;
  return n === 0 ? C.configNames.allOff : n === LAYERS.length ? C.configNames.allOn : C.configNames.some(n, LAYERS.length);
}

/** 今の設定（query）と B の構成（cmp。null = 比較 OFF）の URL。録画（rec=）と smoke のキーは残す */
function compareUrl(query: string, cmp: string | null): string {
  const cur = new URLSearchParams(window.location.search);
  const q = new URLSearchParams(query);
  for (const k of R.keepUrlKeys) { const v = cur.get(k); if (v !== null) q.set(k, v); }
  const rec = cur.get(R.urlKey);
  if (rec) q.set(R.urlKey, rec);
  if (cmp === null) q.delete(C.urlKey); else q.set(C.urlKey, cmp);
  const { href } = window.location;
  return `${href.split(/[?#]/)[0]}?${q.toString()}`;
}

/** 比較の ON/OFF を変えて読み込み直す */
export function reloadCompare(query: string, cmp: string | null): void { window.location.replace(compareUrl(query, cmp)); }

/**
 * A 側の比較。active = false（URL に cmp がない）なら何もしない（比較 OFF は以前と同じ）。
 * parent: A のパネルと同じ重なりの文脈（#app。fixed は自分の重なりを作るので、iframe も中に入れてパネルを上に出す）。
 * query: A の今の設定（層・武器。urlState.query）。layerDefault: 層 id の既定（今の武器の既定を含む）
 */
export class CompareSim {
  readonly active = activeA;
  /** B の今の構成（ON の層 id。比較 OFF なら空。B の層が変わるたびに合わせる） */
  readonly bLayers = new Set<string>();
  /** 表示（A だけ / B だけ / PBI-09b2 分割 = A と B を同時に） */
  view: CompareView = 'a';
  /** 表示を切り替えた時に呼ぶ（ボタンの書き直し） */
  onView: (() => void) | null = null;
  /** PBI-09b2: 分割の出入り・向きの変化で A の描画領域（parent）の大きさが変わった時に呼ぶ（main の resize） */
  onLayout: (() => void) | null = null;
  /** PBI-09b2: A の構成名（分割のラベル。main が層の状態から作る） */
  nameA: () => string = () => '';
  /** PBI-09b3: 層パネルの編集対象が B か */
  editB = false;
  /** B の構成が変わった時に呼ぶ（層ボタンの書き直し） */
  private onLayerB: ((id: string) => void) | null = null;
  private query: (() => string) | null = null;
  private editor: LayerEditor | null = null;
  private frame: HTMLIFrameElement | null = null;
  private labels: [HTMLDivElement, HTMLDivElement] | null = null;
  private labelA = '';
  /** アドレスバーの書き換えを予約済みか */
  private syncing = false;
  private parent: HTMLElement | null = null;

  constructor(parent: HTMLElement, query: string, layerDefault: (id: string) => boolean) {
    if (!this.active) return;
    this.parent = parent;
    for (const id of parseConfig(startQuery.get(C.urlKey) ?? C.defaultB, C.listSep, C.minus, layerDefault)) this.bLayers.add(id);
    // B の URL: A の設定から層のキーを除き、B の構成で既定と違う層だけ載せる（単独の読み込みと同じ形）。smoke の固定クロックなどは残す
    const q = new URLSearchParams(query);
    for (const s of switches) q.delete(s.id);
    for (const l of LAYERS) q.delete(l.id);
    const onB = (id: string): boolean => this.bLayers.has(id);
    for (const id of layerKeys(onB, (l) => onB(l) !== layerDefault(l))) q.set(id, onB(id) ? U.on : U.off);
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
    // PBI-09b2: 分割の各側のラベル（画面に固定で各側の下端中央。B は iframe の上に重ねる）
    const mkLabel = (): HTMLDivElement => {
      const d = document.createElement('div');
      d.dataset.ui = 'compareLabel';
      Object.assign(d.style, { ...C.sideLabelStyle, position: 'fixed', transform: 'translateX(-50%)', pointerEvents: 'none', whiteSpace: 'nowrap', display: 'none' });
      parent.appendChild(d);
      return d;
    };
    this.labels = [mkLabel(), mkLabel()];
    this.paintLabelB();
    window.addEventListener('resize', () => { if (this.view === 'split') this.layout(); });
  }

  /** B を全面に表示中か（09b1 の切替表示） */
  get showingB(): boolean { return this.view === 'b'; }
  /** PBI-09b2: A と B を並べて表示中か */
  get split(): boolean { return this.view === 'split'; }
  /** B を描くか（全面か分割） */
  get drawB(): boolean { return this.view !== 'a'; }

  /** B の口（B の読み込みが終わるまで null） */
  get b(): CompareB | null {
    return (this.frame?.contentWindow as unknown as { __cmpB?: CompareB } | null)?.__cmpB ?? null;
  }

  /** A の tick を進めてよいか（比較中は B の準備ができるまで待つ。同じ tick 1 から並走させる） */
  get ready(): boolean { return !this.active || this.b !== null; }

  /** A のこの tick の入力を B に渡して 1 tick 進める */
  step(frame: InputFrame, trace: boolean): void {
    const b = this.b;
    if (!b) return;
    if (!b.onLayer) this.watch(b);
    b.step(frame, trace);
  }

  /** PBI-09b3: B の層の変化を受けて、構成・ラベル・層ボタン・URL を合わせる */
  private watch(b: CompareB): void {
    b.onLayer = (id) => {
      if (b.isOn(id)) this.bLayers.add(id); else this.bLayers.delete(id);
      this.paintLabelB();
      this.onLayerB?.(id);
      this.syncUrl();
    };
  }

  private paintLabelB(): void {
    if (this.labels) this.labels[1].textContent = C.sideLabel(C.viewNames.b, configName(this.bLayers));
  }

  /** PBI-09b3: 共有 URL・録画のクエリに B の構成を足す */
  withB(query: string): string {
    const q = new URLSearchParams(query);
    q.set(C.urlKey, this.cmpValue());
    return q.toString();
  }

  /** B の構成の文字列（LAYERS の順。URL の cmp=） */
  private cmpValue(): string { return formatConfig(this.bLayers, C.listSep, C.minus); }

  /** PBI-09b3: 比較中に A・B の層を変えたらアドレスバーも合わせる（読み込み直し・録画/再生の読み込み直しで両方の構成が戻る） */
  syncUrl(): void {
    if (!this.query || this.syncing) return;
    // 大スイッチは 1 回で多くの層を変える。履歴 API の回数制限に掛からないよう、同じ処理の中の変化は 1 回にまとめる（PBI-73b1）
    this.syncing = true;
    queueMicrotask(() => { this.syncing = false; this.writeUrl(); });
  }

  private writeUrl(): void {
    if (!this.query) return;
    try { history.replaceState(null, '', compareUrl(this.query(), this.cmpValue())); } catch { /* file:// などで失敗しても続行 */ }
  }

  /** A の描画フレームごと（draw = A が描くフレームか） */
  render(draw: boolean): void {
    this.b?.render(draw && this.drawB);
    if (this.split && this.labels) {
      const name = this.nameA();
      if (name !== this.labelA) { this.labelA = name; this.labels[0].textContent = C.sideLabel(C.viewNames.a, name); }
    }
  }

  /** 表示を次へ（A → B → 分割 → A） */
  toggleView(): void {
    if (!this.active || !this.frame) return;
    const order = C.viewOrder;
    this.view = order[(order.indexOf(this.view) + 1) % order.length];
    this.frame.style.visibility = this.drawB ? 'visible' : 'hidden';
    const b = this.b;
    if (b) b.visible = this.drawB;
    this.layout();
    this.onView?.();
  }

  /** PBI-09b2: 分割なら A の描画領域（parent）と B の iframe を画面の半分ずつに、そうでなければ全面に戻す */
  private layout(): void {
    const f = this.frame;
    const p = this.parent;
    if (!f || !p || !this.labels) return;
    const [la, lb] = this.labels;
    const pct = `${C.splitFrac * 100}%`;
    const rest = `${(1 - C.splitFrac) * 100}%`;
    Object.assign(p.style, { right: '', bottom: '' });
    Object.assign(f.style, { inset: '0', width: '100%', height: '100%' });
    la.style.display = lb.style.display = this.split ? '' : 'none';
    if (this.split) {
      const sideBySide = window.innerWidth / window.innerHeight >= C.splitSideBySideMinAspect;
      if (sideBySide) {
        p.style.right = rest;
        Object.assign(f.style, { left: pct, width: rest });
      } else {
        p.style.bottom = rest;
        Object.assign(f.style, { top: pct, height: rest });
      }
      // ラベルは各側の下端中央（上端は HP・層の列と重なる）
      const gap = C.sideLabelStyle.bottom;
      Object.assign(la.style, sideBySide ? { left: `${(C.splitFrac / 2) * 100}%`, bottom: gap } : { left: '50%', bottom: `calc(${rest} + ${gap})` });
      Object.assign(lb.style, { left: sideBySide ? `${(C.splitFrac + (1 - C.splitFrac) / 2) * 100}%` : '50%', bottom: gap });
      this.labelA = '';
    }
    this.onLayout?.();
    this.editor?.setSplit(this.split);
  }

  /** 層パネルの列に「比較 ON/OFF」と（比較中なら）「表示: A/B」のボタンを足す。panel: A のパネル（比較中は B の iframe より上に出す）。editor: 層ボタンの編集対象の口（PBI-09b3） */
  mountButtons(list: HTMLElement, panel: HTMLElement, query: () => string, editor: LayerEditor): void {
    const mk = (id: string): HTMLButtonElement => {
      const b = document.createElement('button');
      b.type = 'button';
      b.dataset.option = id;
      Object.assign(b.style, {
        font: P.font, padding: P.padding, minHeight: P.minHeight, border: P.border, borderRadius: P.radius,
        cursor: 'pointer', touchAction: 'manipulation', userSelect: 'none', pointerEvents: 'auto', flexShrink: '0',
      });
      return b;
    };
    const paint = (b: HTMLButtonElement, on: boolean, text: string) => {
      b.textContent = text;
      b.style.color = on ? P.colorOn : P.colorOff;
      b.style.background = on ? P.bgOn : P.bgOff;
      b.setAttribute('aria-pressed', String(on));
    };
    const toggle = list.appendChild(mk('compare'));
    paint(toggle, this.active, this.active ? C.labels.on : C.labels.off);
    toggle.addEventListener('click', () => { toggle.blur(); reloadCompare(query(), this.active ? null : C.defaultB); });
    if (!this.active) return;
    panel.style.zIndex = C.panelZ;
    const view = list.appendChild(mk('compareView'));
    const paintView = () => paint(view, this.drawB, C.labels.view(this.split ? C.splitName : this.showingB ? C.viewNames.b : C.viewNames.a));
    view.addEventListener('click', () => { view.blur(); this.toggleView(); });
    this.onView = paintView;
    paintView();
    // PBI-09b3: 編集対象（A / B）。B の間は層ボタンが B の層を読み書きする
    const targetB: LayerEditTarget = {
      isOn: (id) => this.bLayers.has(id),
      toggle: (id) => {
        const b = this.b;
        if (!b) return; // B の読み込み中（最初の一瞬）は受けない
        if (!b.onLayer) this.watch(b);
        b.toggle(id);
      },
    };
    const edit = mk('compareEdit');
    const paintEdit = () => {
      edit.textContent = C.editLabel(this.editB ? C.viewNames.b : C.viewNames.a);
      edit.style.color = this.editB ? C.editColorB : P.colorOff;
      edit.style.background = this.editB ? C.editBgB : P.bgOff;
      edit.setAttribute('aria-pressed', String(this.editB));
    };
    edit.addEventListener('click', () => {
      edit.blur();
      this.editB = !this.editB;
      paintEdit();
      editor.setTarget(this.editB ? targetB : null);
    });
    this.onLayerB = (id) => { if (this.editB) editor.repaint(id); };
    this.query = query;
    paintEdit();
    editor.mountHead(edit);
    this.editor = editor;
    // 表示の切替にすぐ届くよう、層の列が閉じていれば開く（録画・再生の読み込み直しと同じ）
    if (view.offsetParent === null) list.ownerDocument.querySelector<HTMLElement>('[data-option="layersToggle"]')?.click();
  }
}
