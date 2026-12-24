// 大スイッチ（PBI-73b1）: 層をまとめて ON/OFF する。区分は tuning.ts の LAYER_SWITCH だけに置き、パネル・URL・cmp= はどれもここを通る。
import { BIG_SWITCHES, LAYERS, LAYER_DEFAULT, LAYER_SWITCH, type BigSwitchId, type LayerId } from '../tuning';

interface SwitchDef { id: BigSwitchId; label: string; withExcept: boolean; /** 所属の層（OFF で全部 OFF） */ layers: LayerId[]; /** ON にする層（LAYER_DEFAULT.except を除く。withExcept なら除かない） */ on: LayerId[] }

export const switches: SwitchDef[] = BIG_SWITCHES.map((s) => {
  const ids = LAYERS.map((l) => l.id).filter((id) => LAYER_SWITCH[id] === s.id);
  return { ...s, layers: ids, on: ids.filter((id) => s.withExcept || !(id in LAYER_DEFAULT.except)) };
});

/** ON にする層が全部 ON なら on、所属の層が全部 OFF なら off、それ以外は part（詳細や URL で一部だけ変えた時） */
export function switchState(s: SwitchDef, isOn: (id: LayerId) => boolean): 'on' | 'off' | 'part' {
  if (s.on.every(isOn)) return 'on';
  return s.layers.some(isOn) ? 'part' : 'off';
}

/** 大スイッチを on にした時に書く層と値（ON では例外の層に触らない = OFF から戻すと OFF のまま） */
export function switchPlan(s: SwitchDef, on: boolean): [LayerId, boolean][] {
  return (on ? s.on : s.layers).map((id) => [id, on]);
}

/**
 * cmp= の文字列 → ON の層 id の集合。層 id と大スイッチの id を混ぜて並べられる。
 * 「-」を付けた項目が 1 つでもあれば、空ではなく既定の構成（def）から始めてそれを OFF にする（例: cmp=-swCamera = 既定からカメラだけ OFF）
 */
export function parseConfig(value: string, sep: string, minus: string, def: (id: LayerId) => boolean): Set<string> {
  const tokens = value.split(sep).map((t) => t.trim()).filter((t) => t !== '');
  const set = new Set<string>(tokens.some((t) => t.startsWith(minus)) ? LAYERS.map((l) => l.id).filter(def) : []);
  for (const t of tokens) {
    const off = t.startsWith(minus);
    const id = off ? t.slice(minus.length) : t;
    const s = switches.find((x) => x.id === id);
    for (const l of s ? (off ? s.layers : s.on) : [id]) if (off) set.delete(l); else set.add(l);
  }
  return set;
}
