// Rassemble les fichiers d'équilibrage et valide ceux que le joueur charge.
import balance from '../data/balance.json'; import eras from '../data/eras.json'; import plants from '../data/plants.json'; import techs from '../data/techs.json'; import events from '../data/events.json'; import missions from '../data/missions.json'; import modes from '../data/modes.json'; import projects from '../data/projects.json'; import achievements from '../data/achievements.json'; import shop from '../data/shop.json';
import type { Balance } from './sim';
export const FILES = { 'balance.json': balance, 'plants.json': plants, 'techs.json': techs, 'events.json': events, 'eras.json': eras, 'missions.json': missions, 'modes.json': modes, 'projects.json': projects, 'achievements.json': achievements, 'shop.json': shop } as Record<string, object>;
export const DEFAULTS = Object.assign({}, ...Object.values(FILES));
/** Fusionne un ou plusieurs JSON avec les valeurs par défaut et signale les erreurs de type. */
export function readBalance(...raws: object[]): { balance: Balance; errors: string[] } {
  const errors: string[] = [], raw = Object.assign({}, ...raws);
  const typ = (v: unknown) => Array.isArray(v) ? 'liste' : v === null ? 'null' : ({ number: 'nombre', string: 'texte', boolean: 'vrai/faux', object: 'objet' } as Record<string, string>)[typeof v];
  const curve = (v: any) => typeof v === 'number' || (Array.isArray(v) && v.length > 0 && v.every(p => Array.isArray(p) && p.length === 2 && p.every(q => typeof q === 'number')));
  const merge = (def: any, val: any, path: string): any => {
    if (val === undefined) return def;
    if (curve(def) && curve(val) && (Array.isArray(def) || !Array.isArray(val))) return val;
    if (typ(def) !== typ(val)) { errors.push(`${path} : ${typ(def)} attendu, ${typ(val)} reçu`); return def; }
    if (Array.isArray(def)) {
      if (!def.length) return val; if (!val.length) { if (/requires|needs$/.test(path)) return val; errors.push(`${path} : la liste est vide`); return def; }
      return val.map((v: any, k: number) => { const ref = v && typeof v === 'object' && 'id' in v ? def.find((d: any) => d.id === v.id) : typeof v === 'object' && v ? null : def[Math.min(k, def.length - 1)]; return ref === null || (ref === undefined && typeof v === 'object') ? v : merge(ref, v, `${path}[${k}]`); });
    }
    if (def && typeof def === 'object') { const out: any = { ...val }; for (const k of Object.keys(def)) if (k[0] !== '_') { const v = merge(def[k], val[k], path ? `${path}.${k}` : k); if (val[k] !== undefined || path.indexOf('[') < 0) out[k] = v; } return out; }
    return val;
  };
  const b = merge(DEFAULTS, raw, '') as Balance, pos = (k: string, v: unknown) => { if (!(typeof v === 'number' && v > 0)) errors.push(`${k} : nombre supérieur à 0 attendu`); };
  if (b.time.ticksPerSecond.length < 3) errors.push('time.ticksPerSecond : 3 vitesses attendues'); pos('time.weeksPerYear', b.time.weeksPerYear); pos('economy.kwhPrice.ref', b.economy.kwhPrice.ref);
  b.plants.forEach((p, k) => { pos(`plants[${k}].mw`, p.mw); pos(`plants[${k}].cost`, p.cost); p.upgrades?.forEach((u, q) => { pos(`plants[${k}].upgrades[${q}].mw`, u.mw); if (!(u.minYear > 0)) errors.push(`plants[${k}].upgrades[${q}].minYear : année attendue`); }); if (!b.techs.some(t => t.id === p.tech)) errors.push(`plants[${k}].tech : « ${p.tech} » n'existe pas dans techs.json`); });
  b.lineTypes.forEach((p, k) => pos(`lineTypes[${k}].capacityMW`, p.capacityMW)); b.substationTypes.forEach((p, k) => pos(`substationTypes[${k}].throughputMW`, p.throughputMW));
  b.techs.forEach((t, k) => { for (const r of t.requires ?? []) if (!b.techs.some(x => x.id === r)) errors.push(`techs[${k}].requires : « ${r} » n'existe pas`); });
  return { balance: b, errors };
}
