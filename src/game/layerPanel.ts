// 画面右上のフィール層トグル（DOM ボタン。クリック/タップ両対応）。
// HUD は左下、仮想スティックは左半分のタッチ、攻撃は右半分のキャンバスタップ。
// ボタンはキャンバス外の要素なので攻撃入力にはならない。
import { COMPARE as C, LAYERS, LAYER_PANEL as P, MOBILE_PANEL as M, TUNING_SLIDERS, TUNING_PANEL as T, URL_SHARE as U, type LayerId } from '../tuning';
import type { LayerEditor, LayerEditTarget } from '../engine/compareSim';
import { switches, switchPlan, switchState } from '../engine/bigSwitch';
import { applyBaseDefaults, baseOff, layers } from '../engine/layers';
import { mobileQuery } from '../engine/uiKind';
import { applyState, captureDefaults, encodeState, shareUrl, type ShareableOption } from './urlState';
import { markLayerTouched, markSliderSet, onWeaponChange, resetToWeaponDefaults } from '../weapons';

/** 層トグル以外の切替ボタン（例: ヒットストップの停止モード） */
export interface PanelOption {
  id: string;
  label: () => string;
  onClick: () => void;
  /** URL 共有用の現在値（ON/OFF は URL_SHARE.on/off、多値はモード名など） */
  value: () => string;
}

/** PBI-09b3: 層ボタンの編集対象（null = このページの層 = 比較の A 側。比較 OFF はいつも null）。口は createLayerPanel が中身を入れる */
let editTarget: LayerEditTarget | null = null;
/** 共有 URL のクエリへの追加（比較中だけ main が入れる。cmp= の B の構成） */
let queryExtra: ((q: string) => string) | null = null;
export const layerEditor: LayerEditor & { setQueryExtra: (fn: (q: string) => string) => void } = {
  setTarget: () => {}, repaint: () => {}, mountHead: () => {}, setSplit: () => {},
  setQueryExtra: (fn) => { queryExtra = fn; },
};

/**
 * shareOnly: パネルにボタンを出さず URL 共有だけに載せる切替（例: 武器。専用ボタンは別にある）。
 * 層ボタンの切替より先に反映する（武器の layerDefaults の後に URL のスライダー値で上書きするため、スライダーは最後）。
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
  const buttons: HTMLButtonElement[] = [];
  /** PBI-09b3: 層の列の上に置く見出し（比較中の編集対象ボタン）。列と一緒に出し入れする */
  let head: HTMLElement | null = null;
  const layerPaints = new Map<string, () => void>();
  const optionButtons: HTMLButtonElement[] = [];
  // 層・部品ボタン列: 低い画面では列だけスクロールし（max-height + 縮む）、下の調整値ボタンは常に画面内に残す
  const list = document.createElement('div');
  list.dataset.panel = 'layers';
  Object.assign(list.style, {
    display: 'flex', flexDirection: 'column', gap: P.gap, alignItems: 'flex-end',
    maxHeight: P.listMaxHeight, minHeight: '0', flex: '0 1 auto', overflowY: 'auto',
    touchAction: 'pan-y', pointerEvents: 'none',
  });
  // PBI-52 / PBI-54: PC 幅では武器系・防御系の層を層列の左の列（開閉グループ）へ（960x540 で層列が画面内に収まるように）。
  // スマホ幅は 1 列（層列の最後の層の後に、同じ順で開閉ボタン + 層）
  const cols = document.createElement('div');
  Object.assign(cols.style, {
    display: 'flex', flexDirection: 'row', gap: P.gap, alignItems: 'flex-start',
    minHeight: '0', flex: '0 1 auto', pointerEvents: 'none',
  });
  const groups = P.layerGroups.map((g) => {
    const col = document.createElement('div');
    col.dataset.panel = g.panel;
    Object.assign(col.style, {
      display: 'flex', flexDirection: 'column', gap: P.gap, alignItems: 'flex-end',
      maxHeight: P.listMaxHeight, minHeight: '0', flex: '0 1 auto', overflowY: 'auto',
      touchAction: 'pan-y', pointerEvents: 'none',
    });
    const toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.dataset.option = g.option;
    Object.assign(toggle.style, btnStyle(), { flexShrink: '0', padding: P.groupTogglePadding });
    return { def: g, col, toggle, btns: [] as HTMLButtonElement[], open: g.defaultOpen };
  });
  let firstOption: HTMLButtonElement | null = null;
  /** グループの開閉ボタンと層ボタンを幅に合わせて置き直す（PC: 各グループの列、スマホ: 層列の最後の層の後 = 部品ボタンの前） */
  const placeColumns = () => {
    const mobile = mq.matches;
    for (const g of groups) {
      for (const el of [g.toggle, ...g.btns]) {
        if (mobile) list.insertBefore(el, firstOption);
        else g.col.appendChild(el);
      }
    }
  };
  // スクロールの目印（PBI-33。PBI-28b でグループの列にも）: 続きがある側の端をフェードさせる。スクロール・リサイズ・開閉・武器切替で塗り直す
  const fadeColumns = [list, ...groups.map((g) => g.col)];
  const paintFade = (el: HTMLElement) => {
    const more = el.scrollHeight - el.clientHeight;
    const top = el.scrollTop > P.scrollEndSlackPx;
    const bottom = more - el.scrollTop > P.scrollEndSlackPx;
    el.dataset.fade = top && bottom ? 'both' : top ? 'top' : bottom ? 'bottom' : 'none';
    const mask = top || bottom
      ? `linear-gradient(to bottom, ${top ? 'transparent' : '#000'} 0, #000 ${top ? P.scrollFade : '0px'}, #000 calc(100% - ${bottom ? P.scrollFade : '0px'}), ${bottom ? 'transparent' : '#000'} 100%)`
      : '';
    el.style.maskImage = mask;
    el.style.setProperty('-webkit-mask-image', mask);
  };
  for (const el of fadeColumns) el.addEventListener('scroll', () => paintFade(el), { passive: true });
  // PBI-64: 左の武器ボタンの横幅に掛かるほど左へ伸びたグループの列は、ボタンの上で止めて列内スクロールにする（掛からない列は従来の高さ）
  const weaponButton = parent.querySelector<HTMLElement>('button[data-option="weaponSwitch"]');
  // PBI-71: 列は横並び（cols）の中なので縦に縮まず、パネルの下端からはみ出して下の「調整値」ボタンを覆っていた。
  // 各列の高さを「パネルの下端 − 調整値ボタン（wrap）− 間隔」までに抑える（列の中はスクロール）
  let tuningWrap: HTMLElement | null = null;
  const fitGroups = () => {
    const w = weaponButton?.getBoundingClientRect();
    const cs = getComputedStyle(box);
    const gapPx = parseFloat(cs.rowGap) || 0;
    const host = (box.offsetParent as HTMLElement | null) ?? document.documentElement;
    const bottom = host.getBoundingClientRect().top + host.clientHeight - (parseFloat(cs.top) || 0);
    const reserve = tuningWrap ? tuningWrap.offsetHeight + gapPx : 0;
    for (const col of fadeColumns) {
      const c = col.getBoundingClientRect();
      const caps = [P.listMaxHeight, `${Math.max(0, bottom - reserve - c.top)}px`];
      // PBI-64: 左の武器ボタンの横幅に掛かるほど左へ伸びたグループの列は、ボタンの上で止める
      if (w && col !== list && c.left < w.right && c.right > w.left) caps.push(`${w.top - c.top}px - ${P.gap}`);
      col.style.maxHeight = `min(${caps.join(', ')})`;
    }
    fadeColumns.forEach(paintFade);
  };
  // スマホ幅と比較の分割中（PBI-09b4）だけ出す「層 ▲/▼」: 層・部品ボタン列を 1 タップで折りたたむ
  const mq = mobileQuery();
  let layersOpen = M.layersDefaultOpen;
  /** PBI-09b4: 比較の分割中か・その間の列の開閉（分割に入るたびに既定から。単独表示の開閉 layersOpen は出たら元のまま） */
  let split = false;
  let splitOpen = C.splitLayersDefaultOpen;
  let tuningOpen = T.defaultOpen;
  /** PBI-73b1: 「詳細」（層ごとの細かいチェックと部品切替）を開いているか */
  let detailOpen = baseOff;
  const detailToggle = document.createElement('button');
  detailToggle.type = 'button';
  detailToggle.dataset.option = 'detailToggle';
  Object.assign(detailToggle.style, btnStyle());
  detailToggle.addEventListener('click', () => { detailOpen = !detailOpen; paintButtons(); detailToggle.blur(); });
  const layersToggle = document.createElement('button');
  layersToggle.type = 'button';
  layersToggle.dataset.option = 'layersToggle';
  Object.assign(layersToggle.style, btnStyle(), { flexShrink: '0' });
  const paintButtons = () => {
    const mobile = mq.matches;
    const foldable = mobile || split;
    const open = split ? splitOpen : layersOpen;
    layersToggle.style.display = foldable ? '' : 'none';
    layersToggle.textContent = open ? M.layersToggleLabels.open : M.layersToggleLabels.closed;
    layersToggle.setAttribute('aria-expanded', String(open));
    const hide = tuningOpen || (foldable && !open);
    for (const b of buttons) b.style.display = hide || (!detailOpen && !P.keepOptions.includes(b.dataset.option ?? '')) ? 'none' : '';
    for (const b of switchButtons) b.style.display = hide || detailOpen ? 'none' : '';
    detailToggle.style.display = hide ? 'none' : '';
    detailToggle.textContent = detailOpen ? P.detailLabels.open : P.detailLabels.closed;
    detailToggle.setAttribute('aria-pressed', String(detailOpen));
    list.style.display = hide ? 'none' : 'flex';
    if (head) head.style.display = hide ? 'none' : '';
    for (const g of groups) {
      g.col.style.display = hide || mobile || !detailOpen ? 'none' : 'flex';
      g.toggle.style.display = hide || !detailOpen ? 'none' : '';
      const label = g.open ? g.def.labels.open : g.def.labels.closed;
      // PBI-20a2: PC 幅の列は改行の印で 2 行（幅を変えない）、スマホ幅の 1 列は 1 行
      g.toggle.textContent = mobile ? label.split(P.groupToggleLineBreak).join('') : label;
      g.toggle.style.whiteSpace = mobile ? '' : P.groupToggleWhiteSpace;
      g.toggle.setAttribute('aria-expanded', String(g.open));
      if (!g.open) for (const b of g.btns) b.style.display = 'none';
    }
    // PBI-67: スマホ幅で列が出ている間は、行を覆う右下のジャンプ・防御ボタンを隠す（表示の ON/OFF = display は各ボタンが持つので visibility で）
    for (const el of parent.querySelectorAll<HTMLElement>(M.hideWhileLayersOpen.join())) el.style.visibility = mobile && !hide ? 'hidden' : '';
    fitGroups();
  };
  for (const g of groups) g.toggle.addEventListener('click', () => { g.open = !g.open; paintButtons(); g.toggle.blur(); });
  layersToggle.addEventListener('click', () => { if (split) splitOpen = !splitOpen; else layersOpen = !layersOpen; paintButtons(); layersToggle.blur(); });
  mq.addEventListener('change', () => { placeColumns(); paintButtons(); });
  box.appendChild(layersToggle);
  // PBI-73b1: 大スイッチ。「詳細」を閉じている間の列（層ボタン・部品・グループの代わり）。編集対象が B なら B の層を読み書きする
  const switchPaints: (() => void)[] = [];
  const switchButtons = switches.map((s) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.switch = s.id;
    Object.assign(btn.style, btnStyle(), { flexShrink: '0' });
    const isOn = (id: LayerId) => (editTarget ? editTarget.isOn(id) : layers.isOn(id));
    const paint = () => {
      const st = switchState(s, isOn);
      btn.textContent = `${s.label}: ${P.switchStates[st]}`;
      btn.style.color = st === 'on' ? P.colorOn : P.colorOff;
      btn.style.background = st === 'on' ? P.bgOn : P.bgOff;
      btn.setAttribute('aria-pressed', st === 'part' ? 'mixed' : String(st === 'on'));
    };
    btn.addEventListener('click', () => {
      for (const [id, on] of switchPlan(s, switchState(s, isOn) !== 'on')) {
        if (editTarget) { if (editTarget.isOn(id) !== on) editTarget.toggle(id); }
        else { layers.set(id, on); markLayerTouched(id); }
      }
      btn.blur();
    });
    layers.subscribe((id) => { if (s.layers.includes(id)) paint(); });
    switchPaints.push(paint);
    paint();
    list.appendChild(btn);
    return btn;
  });
  for (const def of LAYERS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.layer = def.id;
    Object.assign(btn.style, {
      font: P.font, padding: P.padding, minHeight: P.minHeight,
      border: P.border, borderRadius: P.radius, cursor: 'pointer',
      touchAction: 'manipulation', userSelect: 'none', pointerEvents: 'auto',
      flexShrink: '0', // 全グループを開いて名前が 2 行に折り返しても、行を潰さず列のスクロールで見せる（PBI-19a1）
    });
    const paint = () => {
      const on = editTarget ? editTarget.isOn(def.id) : layers.isOn(def.id);
      btn.textContent = `${def.label}: ${on ? 'ON' : 'OFF'}`;
      btn.style.color = on ? P.colorOn : P.colorOff;
      btn.style.background = on ? P.bgOn : P.bgOff;
      btn.setAttribute('aria-pressed', String(on));
    };
    btn.addEventListener('click', () => {
      if (editTarget) editTarget.toggle(def.id);
      else { layers.toggle(def.id); markLayerTouched(def.id); }
      btn.blur();
    });
    layerPaints.set(def.id, paint);
    layers.subscribe((id) => { if (id === def.id) { paint(); fitGroups(); } });
    paint();
    buttons.push(btn);
    list.appendChild(btn);
    groups.find((g) => g.def.layers.includes(def.id))?.btns.push(btn);
  }
  for (const opt of options) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.option = opt.id;
    Object.assign(btn.style, {
      font: P.font, padding: P.padding, minHeight: P.minHeight,
      border: P.border, borderRadius: P.radius, cursor: 'pointer',
      touchAction: 'manipulation', userSelect: 'none',
      color: P.colorOff, background: P.bgOff, pointerEvents: 'auto',
    });
    btn.textContent = opt.label();
    btn.addEventListener('click', () => { opt.onClick(); btn.textContent = opt.label(); btn.blur(); });
    buttons.push(btn);
    optionButtons.push(btn);
    list.appendChild(btn);
    firstOption ??= btn;
  }
  // 右から 層列 → 武器系 → 武器固有 → 防御系 → レーザー・爆発 → プロップ → ジャンプ → 叩きつけ（layerGroups の順に右から左へ）
  for (const g of [...groups].reverse()) cols.appendChild(g.col);
  cols.appendChild(list);
  box.appendChild(cols);
  placeColumns();
  window.addEventListener('resize', fitGroups);
  onWeaponChange(fitGroups); // 武器名の長さでボタンの幅が変わる（ボタンの表示は先に更新済み）
  // スライダー表示中は層・部品ボタンを隠し、パネルを右上に収める（右下の攻撃タップ領域を空ける）
  tuningWrap = createTuningSliders(currentQuery, detailToggle, (open) => { tuningOpen = open; paintButtons(); });
  box.appendChild(tuningWrap);
  paintButtons();
  parent.appendChild(box);
  fitGroups(); // DOM に載ってから寸法が決まる
  Object.assign(layerEditor, {
    setTarget: (t) => {
      editTarget = t;
      for (const [id, paint] of layerPaints) {
        paint();
        box.querySelector<HTMLElement>(`[data-layer="${id}"]`)!.style.border = t ? C.editLayerBorderB : P.border;
      }
      switchPaints.forEach((paint) => paint());
      for (const b of switchButtons) b.style.border = t ? C.editLayerBorderB : P.border;
      for (const b of optionButtons) { b.disabled = t !== null; b.style.opacity = t ? C.editDisabledOpacity : ''; }
      fitGroups();
    },
    repaint: (id) => { layerPaints.get(id)?.(); switchPaints.forEach((paint) => paint()); fitGroups(); },
    mountHead: (el) => { head = el; box.insertBefore(el, cols); paintButtons(); },
    // PBI-09b4: 分割中は A の領域（半分）ではなく画面全体を基準に置き、開いた列は全幅の上に重ねる。領域の大きさが変わるので列の高さも詰め直す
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

  // 「詳細」は調整値ボタンと同じ行に置く（列の高さを変えない。PBI-73b1）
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
