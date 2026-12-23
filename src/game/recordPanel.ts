// PBI-09a1 比較モード（入力の録画）の UI: 層パネルの列に「録画/停止」ボタン、調整値シートに書き出し/読み込みの欄。
// 録画はメモリ（tape.last）に残り、書き出しでテキスト欄と URL（INPUT_TAPE.urlKey=）に載る。読み込みは欄の文字列（URL ごとでも可）から。
import { INPUT_TAPE as R, LAYER_PANEL as P, TUNING_PANEL as T } from '../tuning';
import { decodeRecording, encodeRecording, type InputTape } from '../engine/inputTape';
import { shareUrl } from './urlState';

const style = (el: HTMLElement): void => {
  Object.assign(el.style, {
    font: P.font, padding: P.padding, minHeight: P.minHeight, border: P.border, borderRadius: P.radius,
    cursor: 'pointer', touchAction: 'manipulation', userSelect: 'none', pointerEvents: 'auto', flexShrink: '0',
  });
};

/**
 * list: 層・部品ボタンの列（[data-panel="layers"]）。sheet: 調整値シート（[data-tuning="body"]）。
 * tick / query: 録画開始時の tick と URL クエリ（層・武器・調整値）
 */
export function createRecordPanel(tape: InputTape, list: HTMLElement, sheet: HTMLElement, tick: () => number, query: () => string): void {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.dataset.option = 'record';
  style(btn);
  const paint = () => {
    const rec = tape.recording;
    btn.textContent = rec ? R.labels.recording : tape.last ? R.labels.last(tape.last.frames.length) : R.labels.idle;
    btn.style.color = rec ? P.colorOn : P.colorOff;
    btn.style.background = rec ? P.bgOn : P.bgOff;
    btn.setAttribute('aria-pressed', String(rec));
  };
  btn.addEventListener('click', () => {
    if (tape.recording) { tape.stop(); setStatus(); } else tape.start(tick(), query());
    paint();
    btn.blur();
  });
  list.appendChild(btn);

  // 調整値シート: 見出し・欄・書き出し/読み込み・状態
  const box = document.createElement('div');
  box.dataset.record = 'io';
  Object.assign(box.style, { display: 'flex', flexDirection: 'column', gap: P.gap });
  const title = document.createElement('span');
  title.textContent = R.ioTitle;
  const field = document.createElement('textarea');
  field.dataset.record = 'text';
  field.rows = R.textRows;
  Object.assign(field.style, { width: T.sliderWidth, font: P.font, boxSizing: 'border-box', userSelect: 'text', resize: 'vertical' });
  // 欄へのキー入力をゲームの操作にしない（Input は window の bubble で聞いている）
  for (const t of ['keydown', 'keyup'] as const) field.addEventListener(t, (e) => e.stopPropagation());
  const row = document.createElement('div');
  Object.assign(row.style, { display: 'flex', gap: P.gap });
  const status = document.createElement('span');
  status.dataset.record = 'status';
  const setStatus = (text?: string) => { status.textContent = text ?? (tape.last ? R.status.loaded(tape.last.frames.length) : R.status.none); };
  const mk = (id: string, label: string, fn: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.option = id;
    style(b);
    Object.assign(b.style, { color: P.colorOff, background: P.bgOff });
    b.textContent = label;
    b.addEventListener('click', () => { fn(); b.blur(); });
    row.appendChild(b);
  };
  mk('recordExport', R.exportLabel, () => {
    if (!tape.last) { setStatus(); return; }
    const code = encodeRecording(tape.last);
    field.value = code;
    const q = new URLSearchParams(query());
    q.set(R.urlKey, code);
    try { history.replaceState(null, '', shareUrl(q.toString())); } catch { /* file:// などで失敗しても続行 */ }
    setStatus(R.status.exported(tape.last.frames.length));
  });
  mk('recordImport', R.importLabel, () => {
    const rec = decodeRecording(field.value);
    if (!rec) { setStatus(R.status.bad); return; }
    tape.last = rec;
    setStatus();
    paint();
  });
  box.append(title, field, row, status);
  sheet.appendChild(box);

  // 読み込み時: URL に録画があればメモリへ
  const fromUrl = new URLSearchParams(window.location.search).get(R.urlKey);
  if (fromUrl) {
    const rec = decodeRecording(fromUrl);
    if (rec) { tape.last = rec; field.value = fromUrl; }
  }
  setStatus();
  paint();
}
