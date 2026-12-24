// 画面右上の切替パネル（DOM ボタン。クリック/タップ両対応）。層をまとめる大スイッチと敵 AI だけを出す（PBI-73b2。層・部品ごとの切替は URL だけ）。
// HUD は左下、仮想スティックは左半分のタッチ、攻撃は右半分のキャンバスタップ。
// ボタンはキャンバス外の要素なので攻撃入力にはならない。
import { COMPARE as C, LAYER_PANEL as P, MOBILE_PANEL as M, TUNING_SLIDERS, TUNING_PANEL as T, URL_SHARE as U, type LayerId } from '../tuning';
import type { LayerEditor, LayerEditTarget } from '../engine/compareSim';
import { switches, switchPlan, switchState } from '../engine/bigSwitch';
import { applyBaseDefaults, layers } from '../engine/layers';
import { mobileQuery } from '../engine/uiKind';
import { applyState, captureDefaults, encodeState, shareUrl, type ShareableOption } from './urlState';
import { markLayerTouched, markSliderSet, onWeaponChange, resetToWeaponDefaults } from '../weapons';

/** 大スイッチ以外の切替（敵 AI・部品） */
export interface PanelOption {
  id: string;
  /** ボタンの表示。ない切替（部品）はボタンを出さず URL だけ（PBI-73b2） */
  label?: () => string;
  onClick: () => void;
  /** URL 共有用の現在値（ON/OFF は URL_SHARE.on/off、多値はモード名など） */
  value: () => string;
}

/** PBI-09b3: 切替の編集対象（null = このページの層 = 比較の A 側。比較 OFF はいつも null）。口は createLayerPanel が中身を入れる */
let editTarget: LayerEditTarget | null = null;
/** 共有 URL のクエリへの追加（比較中だけ main が入れる。cmp= の B の構成） */
let queryExtra: ((q: string) => string) | null = null;
export const layerEditor: LayerEditor & { setQueryExtra: (fn: (q: string) => string) => void } = {
  setTarget: () => {}, repaint: () => {}, mountHead: () => {}, setSplit: () => {},
  setQueryExtra: (fn) => { queryExtra = fn; },
};

/**
 * shareOnly: パネルにボタンを出さず URL 共有だけに載せる切替（例: 武器。専用ボタンは別にある）。
 * options より先に反映する（武器の layerDefaults の後に URL のスライダー値で上書きするため、スライダーは最後）。
 */
export function createLayerPanel(parent: HTMLElement, options: PanelOption[] = [], shareOnly: ShareableOption[] = []): HTMLElement {
  const shared: ShareableOption[] = [...shareOnly, ...options];
  // 既定値を控えてから URL のクエリを反映する（ボタン・スライダーは反映後の値で描く）
  applyBaseDefaults();
  const defaults = captureDefaults(shared);
  applyState(window.location.search, shared);
  const currentQuery = () => {
    const q = encodeState(shared, defaults);
    return queryExtra ? queryExtra(q) : q;
  };
  (window as unknown as { __urlState: { query: () => string; url: () => string } }).__urlState = {
    query: currentQuery, url: () => shareUrl(currentQuery()),
  };
  const box = document.createElement('div');
  Object.assign(box.style, {
    position: 'absolute', top: P.margin, right: P.margin,
    display: 'flex', flexDirection: 'column', gap: P.gap, alignItems: 'flex-end',
    // 上下マージンを除いた高さに収め、超えたらパネル内スクロール（低い画面でボタンが画面外に出ないように）
    maxHeight: `calc(100% - 2 * ${P.margin})`, overflowY: 'auto', touchAction: 'pan-y',
    // 外枠は列の最大幅まで広がるので、空白部分が攻撃タップを吸わないようにする（子要素だけ auto）
    pointerEvents: 'none',
  });
  /** PBI-09b3: 列の上に置く見出し（比較中の編集対象ボタン）。列と一緒に出し入れする */
  let head: HTMLElement | null = null;
  // 切替の列: 低い画面では列だけスクロールする（縮む）。上の「層」「調整値」の行は常に画面内
  const list = document.createElement('div');
  list.dataset.panel = 'layers';
  Object.assign(list.style, {
    display: 'flex', flexDirection: 'column', gap: P.gap, alignItems: 'flex-end',
    minHeight: '0', flex: '0 1 auto', overflowY: 'auto',
    touchAction: 'pan-y', pointerEvents: 'none',
  });
  // スクロールの目印（PBI-33）: 続きがある側の端をフェードさせる。スクロール・リサイズ・開閉で塗り直す
  const paintFade = () => {
    const more = list.scrollHeight - list.clientHeight;
    const top = list.scrollTop > P.scrollEndSlackPx;
    const bottom = more - list.scrollTop > P.scrollEndSlackPx;
    list.dataset.fade = top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : 'none';
    const mask = top || bottom
      ? `linear-gradient(to bottom, ${top ? 'transparent' : '#000'} 0, #000 ${top ? P.scrollFade : '0px'}, #000 calc(100% - ${bottom ? P.scrollFade : '0px'}), ${bottom ? 'transparent' : '#000'} 100%)`
      : '';
    list.style.maskImage = mask;
    list.style.setProperty('-webkit-mask-image', mask);
  };
  list.addEventListener('scroll', paintFade, { passive: true });
  // 「層 ▲/▼」: 切替の列を 1 タップで折りたたむ（PBI-73b2 で PC 幅でも出し、既定は閉じる = 戦闘の場を隠さない）
  const mq = mobileQuery();
  let layersOpen = M.layersDefaultOpen;
  /** PBI-09b4: 比較の分割中か・その間の列の開閉（分割に入るたびに既定から。単独表示の開閉 layersOpen は出たら元のまま） */
  let split = false;
  let splitOpen = C.splitLayersDefaultOpen;
  let tuningOpen = T.defaultOpen;
  const layersToggle = document.createElement('button');
  layersToggle.type = 'button';
  layersToggle.dataset.option = 'layersToggle';
  Object.assign(layersToggle.style, btnStyle(), { flexShrink: '0' });
  const paintButtons = () => {
    const open = split ? splitOpen : layersOpen;
    layersToggle.textContent = open ? M.layersToggleLabels.open : M.layersToggleLabels.closed;
    layersToggle.setAttribute('aria-expanded', String(open));
    const hide = tuningOpen || !open;
    list.style.display = hide ? 'none' : 'flex';
    if (head) head.style.display = hide ? 'none' : '';
    // PBI-67: スマホ幅で列が出ている間は、行を覆う右下のジャンプ・防御ボタンを隠す（表示の ON/OFF = display は各ボタンが持つので visibility で）
    for (const el of parent.querySelectorAll<HTMLElement>(M.hideWhileLayersOpen.join())) el.style.visibility = mq.matches && !hide ? 'hidden' : '';
    paintFade();
  };
  layersToggle.addEventListener('click', () => { if (split) splitOpen = !splitOpen; else layersOpen = !layersOpen; paintButtons(); layersToggle.blur(); });
  mq.addEventListener('change', paintButtons);
  // PBI-73b1: 大スイッチ。編集対象が B なら B の層を読み書きする
  const isOn = (id: LayerId) => (editTarget ? editTarget.isOn(id) : layers.isOn(id));
  const setLayer = (id: LayerId, on: boolean) => {
    if (editTarget) { if (editTarget.isOn(id) !== on) editTarget.toggle(id); }
    else { layers.set(id, on); markLayerTouched(id); }
  };
  const addButton = (key: 'switch' | 'option', id: string, onClick: () => void) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset[key] = id;
    Object.assign(btn.style, btnStyle(), { flexShrink: '0' });
    btn.addEventListener('click', () => { onClick(); btn.blur(); });
    list.appendChild(btn);
    return btn;
  };
  const switchPaints: (() => void)[] = [];
  const switchButtons = switches.map((s) => {
    const btn = addButton('switch', s.id, () => { for (const [id, on] of switchPlan(s, switchState(s, isOn) !== 'on')) setLayer(id, on); });
    const paint = () => {
      const st = switchState(s, isOn);
      btn.textContent = `${s.label}: ${P.switchStates[st]}`;
      btn.style.color = st === 'on' ? P.colorOn : P.colorOff;
      btn.style.background = st === 'on' ? P.bgOn : P.bgOff;
      btn.setAttribute('aria-pressed', st === 'part' ? 'mixed' : String(st === 'on'));
    };
    layers.subscribe((id) => { if (s.layers.includes(id)) paint(); });
    switchPaints.push(paint);
    paint();
    return btn;
  });
  const optionPaints = new Map<string, () => void>();
  const optionButtons = options.flatMap((opt) => {
    const label = opt.label;
    if (!label) return []; // 部品の切替（PBI-73b2）: URL だけ
    const btn = addButton('option', opt.id, () => { opt.onClick(); paint(); });
    const paint = () => { btn.textContent = label(); };
    optionPaints.set(opt.id, paint);
    paint();
    return [btn];
  });
  // テスト用の口（PBI-73b2）: パネルから消した細かい切替を、ボタンと同じ経路（編集対象・触った印）で 1 回切り替える
  (window as unknown as { __panel: { layer: (id: LayerId) => void; option: (id: string) => void } }).__panel = {
    layer: (id) => setLayer(id, !isOn(id)),
    option: (id) => { options.find((o) => o.id === id)!.onClick(); optionPaints.get(id)?.(); },
  };
  window.addEventListener('resize', paintFade);
  // スライダー表示中は切替の列を隠し、パネルを右上に収める（右下の攻撃タップ領域を空ける）
  box.append(createTuningSliders(currentQuery, layersToggle, (open) => { tuningOpen = open; paintButtons(); }), list);
  parent.appendChild(box);
  paintButtons(); // DOM に載ってから寸法が決まる
  Object.assign(layerEditor, {
    setTarget: (t) => {
      editTarget = t;
      switchPaints.forEach((paint) => paint());
      for (const b of switchButtons) b.style.border = t ? C.editLayerBorderB : P.border;
      for (const b of optionButtons) { b.disabled = t !== null; b.style.opacity = t ? C.editDisabledOpacity : ''; }
    },
    repaint: () => switchPaints.forEach((paint) => paint()),
    mountHead: (el) => { head = el; box.insertBefore(el, list); paintButtons(); },
    // PBI-09b4: 分割中は A の領域（半分）ではなく画面全体を基準に置き、開いた列は全幅の上に重ねる
    setSplit: (on) => {
      if (on !== split) splitOpen = C.splitLayersDefaultOpen;
      split = on;
      box.style.position = on ? 'fixed' : 'absolute';
      paintButtons();
    },
  } satisfies LayerEditor);
  return box; // PBI-68b2: パッドの十字キー操作が見る
}

const btnStyle = (): Partial<CSSStyleDeclaration> => ({
  font: P.font, padding: P.padding, minHeight: P.minHeight,
  border: P.border, borderRadius: P.radius, cursor: 'pointer',
  touchAction: 'manipulation', userSelect: 'none',
  color: P.colorOff, background: P.bgOff, pointerEvents: 'auto',
});

/** 調整値スライダー群（折りたたみ。既定は閉じる）。値は tuning のオブジェクトを直接書き換えて即反映 */
function createTuningSliders(
  currentQuery: () => string, beside: HTMLElement, onOpenChange: (open: boolean) => void,
): HTMLElement {
  const wrap = document.createElement('div');
  Object.assign(wrap.style, { pointerEvents: 'none', display: 'flex', flexDirection: 'column', gap: P.gap, alignItems: 'flex-end', flexShrink: '0' });

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.dataset.option = 'tuningToggle';
  Object.assign(toggle.style, btnStyle());

  const body = document.createElement('div');
  body.dataset.tuning = 'body';
  Object.assign(body.style, {
    flexDirection: 'column', gap: P.gap, width: T.width, maxHeight: T.maxHeight, overflowY: 'auto',
    padding: P.padding, border: P.border, borderRadius: P.radius, background: P.bgOff,
    color: P.colorOff, font: P.font, boxSizing: 'border-box', pointerEvents: 'auto',
  });

  // スマホ幅: 画面下部の半透明ボトムシート（右端は攻撃タップ用に空ける）。PC 幅: 右上のパネル（従来どおり）
  const mq = mobileQuery();
  const desktopStyle = { position: '', left: '', right: '', bottom: '', width: T.width, maxHeight: T.maxHeight, background: P.bgOff, borderRadius: P.radius };
  const paintLayout = () => {
    Object.assign(body.style, mq.matches
      ? { position: 'fixed', left: '0', right: M.attackGap, bottom: '0', width: 'auto', maxHeight: M.sheetMaxHeight, background: M.sheetBg, borderRadius: M.sheetRadius }
      : desktopStyle);
  };
  mq.addEventListener('change', paintLayout);
  paintLayout();

  let open = T.defaultOpen;
  const paintOpen = () => {
    body.style.display = open ? 'flex' : 'none';
    toggle.textContent = open ? T.toggleLabels.open : T.toggleLabels.closed;
    toggle.setAttribute('aria-expanded', String(open));
    onOpenChange(open);
  };
  toggle.addEventListener('click', () => { open = !open; paintOpen(); toggle.blur(); });

  const refreshers: (() => void)[] = [];
  for (const def of TUNING_SLIDERS) {
    const row = document.createElement('label');
    Object.assign(row.style, { display: 'flex', flexDirection: 'column' });
    const text = document.createElement('span');
    const input = document.createElement('input');
    input.type = 'range';
    input.dataset.tuning = def.id;
    input.min = String(def.min);
    input.max = String(def.max);
    input.step = String(def.step);
    input.style.width = T.sliderWidth;
    const refresh = () => {
      const v = def.target[def.key] as number;
      input.value = String(v);
      text.textContent = `${def.label}: ${Number.isInteger(def.step) ? v : v.toFixed(T.valueDigits)}`;
    };
    input.addEventListener('input', () => { def.target[def.key] = Number(input.value); markSliderSet(def); refresh(); });
    refreshers.push(refresh);
    refresh();
    row.append(text, input);
    body.appendChild(row);
  }

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.dataset.option = 'tuningReset';
  Object.assign(reset.style, btnStyle());
  reset.textContent = T.resetLabel;
  reset.addEventListener('click', () => {
    resetToWeaponDefaults();
    refreshers.forEach((r) => r());
    reset.blur();
  });
  body.appendChild(reset);
  body.appendChild(createShareButton(currentQuery));

  // 武器切替で layerDefaults が適用されたらスライダー表示を追従させる
  onWeaponChange(() => refreshers.forEach((r) => r()));

  // テスト用: 現在値の参照
  (window as unknown as { __tuning: { get: (id: string) => number | undefined } }).__tuning = {
    get: (id) => { const d = TUNING_SLIDERS.find((x) => x.id === id); return d ? (d.target[d.key] as number) : undefined; },
  };

  // 「層 ▼」は調整値ボタンと同じ行に置く（閉じた時は 1 行だけ。PBI-73b2）
  const row = document.createElement('div');
  Object.assign(row.style, { display: 'flex', gap: P.gap, pointerEvents: 'none' });
  row.append(beside, toggle);
  paintOpen();
  wrap.append(row, body);
  return wrap;
}

/** 「URL をコピー」ボタン。clipboard API が使えなければ選択可能なテキスト欄に URL を出す */
function createShareButton(currentQuery: () => string): HTMLElement {
  const wrap = document.createElement('div');
  Object.assign(wrap.style, { display: 'flex', flexDirection: 'column', gap: P.gap });
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.option = 'shareUrl';
  Object.assign(btn.style, btnStyle());
  btn.textContent = U.copyLabel;
  const fallback = document.createElement('div');
  fallback.dataset.share = 'fallback';
  Object.assign(fallback.style, { display: 'none', flexDirection: 'column' });
  const hint = document.createElement('span');
  hint.textContent = U.fallbackHint;
  const field = document.createElement('input');
  field.type = 'text';
  field.readOnly = true;
  field.dataset.share = 'url';
  Object.assign(field.style, { width: T.sliderWidth, font: P.font, boxSizing: 'border-box', userSelect: 'text' });
  fallback.append(hint, field);

  const showFallback = (url: string) => {
    field.value = url;
    fallback.style.display = 'flex';
    field.focus();
    field.select();
  };
  btn.addEventListener('click', () => {
    const url = shareUrl(currentQuery());
    // アドレスバーも合わせる（そのままブックマーク・共有できるように）
    try { history.replaceState(null, '', url); } catch { /* file:// などで失敗しても続行 */ }
    btn.blur();
    const clip = navigator.clipboard;
    if (!clip || !window.isSecureContext) { showFallback(url); return; }
    clip.writeText(url).then(() => {
      fallback.style.display = 'none';
      btn.textContent = U.copiedLabel;
      setTimeout(() => { btn.textContent = U.copyLabel; }, U.copiedLabelMs);
    }, () => showFallback(url));
  });
  wrap.append(btn, fallback);
  return wrap;
}
