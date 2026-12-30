// 今のステージの種類（PBI-75d1a。データは STAGE_KINDS）: 草原・砂漠・雪原・岩山・川べり・湿地（と作りかけの森林）の切替の口。起伏・崖・岩・色はここの KIND を毎回読む。
// 種類だけを持ち、層 swStage（地形そのものの ON/OFF）は見ない。
import { STAGE, STAGE_KINDS, type StageKind } from '../tuning';

export type StageId = keyof typeof STAGE_KINDS;
const IDS = Object.keys(STAGE_KINDS) as StageId[];

let id: StageId = STAGE.kind;
/** 今の種類のデータ（切り替わると差し替わるので、控えずに読む） */
export let KIND: StageKind = STAGE_KINDS[id];

export const stageId = (): StageId => id;

/** 切替の前に呼ぶ。返した関数は、新しい種類に変わった後に登録順に呼ぶ */
type Watcher = () => () => void;
const watchers: Watcher[] = [];
export function watchStage(fn: Watcher): void { watchers.push(fn); }

export function setStage(next: StageId): void {
  if (next === id) return;
  const after = watchers.map((w) => w());
  id = next;
  KIND = STAGE_KINDS[id];
  for (const f of after) f();
}

/** ボタンで回る種類。作りかけ（draft）は URL でだけ開く */
const READY = IDS.filter((k) => !(STAGE_KINDS[k] as StageKind).draft);

/** 作りかけの種類の名前なら開いて true */
export function openDraft(name: string): boolean {
  const found = IDS.find((k) => k === name && !READY.includes(k));
  if (found) setStage(found);
  return !!found;
}

/** 次の種類へ（最後の次と、作りかけの次は最初） */
export function nextStage(): void { setStage(READY[(READY.indexOf(id) + 1) % READY.length]); }
