// フィール層レジストリ: 層ID → ON/OFF。購読で変更を受け取れる。
import { LAYERS, type LayerId } from '../tuning';

export type { LayerId };
type Listener = (id: LayerId, on: boolean) => void;

const state = new Map<LayerId, boolean>(LAYERS.map((l) => [l.id, l.defaultOn]));
const listeners = new Set<Listener>();
/** 読み取りの一時的な差し替え（withOverrides の間だけ） */
let overrides: Partial<Record<LayerId, boolean>> | null = null;

export const layers = {
  ids: (): LayerId[] => LAYERS.map((l) => l.id),
  isOn: (id: LayerId): boolean => overrides?.[id] ?? state.get(id) ?? false,
  set(id: LayerId, on: boolean): void {
    if (!state.has(id)) throw new Error(`unknown layer: ${id}`);
    if (state.get(id) === on) return;
    state.set(id, on);
    listeners.forEach((fn) => fn(id, on));
  },
  /** fn の間だけ isOn の答えを over に差し替えて読む（状態は変えず、通知もしない）。別の持ち手の武器定義を引く時に使う（PBI-69b） */
  withOverrides<T>(over: Partial<Record<LayerId, boolean>>, fn: () => T): T {
    const prev = overrides;
    overrides = over;
    try { return fn(); } finally { overrides = prev; }
  },
  toggle(id: LayerId): void { layers.set(id, !layers.isOn(id)); },
  /** 変更を購読する。戻り値で解除 */
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
