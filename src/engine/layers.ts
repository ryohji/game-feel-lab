// フィール層レジストリ: 層ID → ON/OFF。購読で変更を受け取れる。
import { LAYERS, type LayerId } from '../tuning';

export type { LayerId };
type Listener = (id: LayerId, on: boolean) => void;

const state = new Map<LayerId, boolean>(LAYERS.map((l) => [l.id, l.defaultOn]));
const listeners = new Set<Listener>();

export const layers = {
  ids: (): LayerId[] => LAYERS.map((l) => l.id),
  isOn: (id: LayerId): boolean => state.get(id) ?? false,
  set(id: LayerId, on: boolean): void {
    if (!state.has(id)) throw new Error(`unknown layer: ${id}`);
    if (state.get(id) === on) return;
    state.set(id, on);
    listeners.forEach((fn) => fn(id, on));
  },
  toggle(id: LayerId): void { layers.set(id, !layers.isOn(id)); },
  /** 変更を購読する。戻り値で解除 */
  subscribe(fn: Listener): () => void {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
};
