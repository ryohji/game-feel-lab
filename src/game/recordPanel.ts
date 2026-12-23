// PBI-09a1 比較モード（入力の録画）の UI: 層パネルの列に「録画/停止」ボタン、調整値シートに書き出し/読み込みの欄。
// 録画はメモリ（tape.last）に残り、書き出しでテキスト欄と URL（INPUT_TAPE.urlKey=）に載る。読み込みは欄の文字列（URL ごとでも可）から。
// PBI-09a2: 録画の開始と「再生」は読み込み直して（URL の INPUT_TAPE.modeUrlKey）同じ初期状態の tick 1 から始める。層・武器・調整値は押した時の現在値。
import { INPUT_TAPE as R, LAYER_PANEL as P, TUNING_PANEL as T } from '../tuning';
import { decodeRecording, encodeRecording, type InputTape, type Recording } from '../engine/inputTape';
import type { InputReplay } from '../engine/inputReplay';
import { shareUrl } from './urlState';

const style = (el: HTMLElement): void => {
  Object.assign(el.style, {
    font: P.font, padding: P.padding, minHeight: P.minHeight, border: P.border, borderRadius: P.radius,
    cursor: 'pointer', touchAction: 'manipulation', userSelect: 'none', pointerEvents: 'auto', flexShrink: '0',
  });
};

/**
 * list: 層・部品ボタンの列（[data-panel="layers"]）。sheet: 調整値シート（[data-tuning="body"]）。
 * tick / query: 録画開始時の tick と URL クエリ（層・武器・調整値）。
 * 戻り値 mode: 読み込み直しの理由（録画開始 / 再生 / なし）。paint: 再生ボタンの表示を書き直す
 */
export function createRecordPanel(tape: InputTape, replay: InputReplay, list: HTMLElement, sheet: HTMLElement, tick: () => number, query: () => string):
  { mode: string | null; paint: () => void } {
  /** 今の層・武器・調整値で読み込み直す（rec を付けると再生用に URL へ載せる） */
  const reloadAs = (mode: string, rec: Recording | null) => {
    const cur = new URLSearchParams(window.location.search);
    const q = new URLSearchParams(query());
    for (const k of R.keepUrlKeys) { const v = cur.get(k); if (v !== null) q.set(k, v); }
    const code = rec ? encodeRecording(rec) : cur.get(R.urlKey);
    if (code) q.set(R.urlKey, code);
    q.set(R.modeUrlKey, mode);
    window.location.replace(shareUrl(q.toString()));
  };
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
    btn.blur();
    if (!tape.recording) { replay.stop(); reloadAs(R.modes.record, null); return; }
    tape.stop();
    setStatus();
    paint();
  });
  list.appendChild(btn);

  // PBI-09a2: 再生（録画があれば読み込み直して流す。再生中に押すと止めてライブ操作へ戻る）
  const play = document.createElement('button');
  play.type = 'button';
  play.dataset.option = 'replay';
  style(play);
  const paintPlay = () => {
    const on = replay.playing;
    play.textContent = on ? R.playLabels.playing(replay.index, replay.length) : tape.last ? R.playLabels.idle : R.playLabels.none;
    play.style.color = on ? P.colorOn : P.colorOff;
    play.style.background = on ? P.bgOn : P.bgOff;
    play.setAttribute('aria-pressed', String(on));
  };
  play.addEventListener('click', () => {
    play.blur();
    if (replay.playing) { replay.stop(); return; }
    if (tape.recording) tape.stop();
    if (tape.last) reloadAs(R.modes.play, tape.last);
    else { setStatus(); paintAll(); }
  });
  list.appendChild(play);
  const paintAll = () => { paint(); paintPlay(); };
  replay.onEnd = paintAll;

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
    paintAll();
  });
  box.append(title, field, row, status);
  sheet.appendChild(box);

  // 読み込み時: URL に録画があればメモリへ
  const fromUrl = new URLSearchParams(window.location.search).get(R.urlKey);
  if (fromUrl) {
    const rec = decodeRecording(fromUrl);
    if (rec) { tape.last = rec; field.value = fromUrl; }
  }
  // PBI-09a2: 読み込み直しの理由。録画開始 = tick 0 から録る、再生 = URL の録画を tick 1 から流す。理由のキーは URL から消す（手で読み込み直しても繰り返さない）
  const cur = new URLSearchParams(window.location.search);
  let mode = cur.get(R.modeUrlKey);
  if (mode === R.modes.record) tape.start(tick(), query());
  else if (mode === R.modes.play && tape.last) replay.start(tape.last);
  else mode = null;
  if (cur.has(R.modeUrlKey)) {
    cur.delete(R.modeUrlKey);
    try { history.replaceState(null, '', shareUrl(cur.toString())); } catch { /* file:// などで失敗しても続行 */ }
  }
  // 停止・再生のボタンにすぐ届くよう、層の列が閉じていれば開く
  if (mode && btn.offsetParent === null) list.ownerDocument.querySelector<HTMLElement>('[data-option="layersToggle"]')?.click();
  setStatus();
  paintAll();
  return { mode, paint: paintPlay };
}
