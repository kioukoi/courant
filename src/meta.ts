// Ce qui dure d'une partie à l'autre : modes de jeu, succès, défi du jour. Aucun affichage ici.
import type { Balance, Mode, Scenario, Sim } from './sim';

const store = { get(k: string) { try { return localStorage.getItem(k); } catch { return null; } }, set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* stockage refusé */ } } };
const read = <T>(k: string, d: T): T => { try { return { ...d, ...JSON.parse(store.get(k) ?? '{}') }; } catch { return d; } };

export const hash = (t: string) => { let h = 2166136261; for (let k = 0; k < t.length; k++) h = Math.imul(h ^ t.charCodeAt(k), 16777619); h ^= h >>> 15; h = Math.imul(h, 2246822519); return (h ^ h >>> 13) >>> 0; };
const names = (b: Balance, id: string) => b.maps.find(m => m.id === id)?.name ?? 'Carte au sort';

export const century = (b: Balance, map: { id: string; seed?: number }): Mode => ({ kind: 'century', id: 'century', name: names(b, map.id), from: b.time.startYear, to: b.time.endYear, map, budget: 1, forbid: [], districts: 2, failures: 1, debt: 1 });
export const scenario = (s: Scenario): Mode => ({ kind: 'scenario', id: s.id, name: s.name, from: s.from, to: s.to, map: { id: s.map }, budget: s.budget, forbid: s.forbid, goal: s.goal, districts: s.districts, failures: s.failures, debt: s.debt });
/** Jour local, au format 2026-12-31. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
/** Le défi d'un jour : tout est tiré de la date, donc identique chez tous les joueurs. */
export function daily(b: Balance, day = today()): Mode {
  const h = hash('defi ' + day), k = h % b.daily.starts.length, from = b.daily.starts[k];
  return { kind: 'daily', id: day, name: `Défi du ${day.slice(8)}/${day.slice(5, 7)}`, from, to: from + b.daily.years, map: { id: 'hasard', seed: hash('carte ' + day) }, budget: b.daily.budget, forbid: [], goal: b.daily.goal, districts: b.daily.districts[k] ?? 2, failures: 1, debt: 1.3 };
}
// code à envoyer à un ami : jour, score et une clé de contrôle contre les fautes de frappe
const key = (day: string, score: number) => (hash(`${day}:${score}:courant`) % 46656).toString(36).toUpperCase().padStart(3, '0');
export const shareCode = (day: string, score: number) => `ET-${day.replace(/-/g, '')}-${score}-${key(day, score)}`;
export function readCode(code: string): { day: string; score: number } | null {
  const m = /^\s*ET-(\d{4})(\d\d)(\d\d)-(\d{1,4})-([0-9A-Z]{3})\s*$/i.exec(code); if (!m) return null;
  const day = `${m[1]}-${m[2]}-${m[3]}`, score = +m[4]; return key(day, score) === m[5].toUpperCase() ? { day, score } : null;
}

// ---------- succès ----------
export interface Album { got: Record<string, string>; maps: string[]; scenarios: string[]; days: string[] }
const ALBUM = 'courant.trophies';
export const album = () => read<Album>(ALBUM, { got: {}, maps: [], scenarios: [], days: [] });
function measure(sim: Sim, A: Album, end: number | null): Record<string, number> {
  const s = sim.s, P = s.play, plants = (t: string) => s.nodes.filter(n => n.kind === 'plant' && sim.ready(n) && (n.type === t || sim.plantDef(n.type).family === t)).length, T = sim.totals;
  return {
    linked: sim.districts.filter(d => sim.ready(d) && sim.netOf(d.id)?.capacity > 0).length, pop: T.capacity > 0 ? sim.population : 0, capacity: T.capacity, streak: P.best, stars: P.stars,
    gradeA: s.reports.filter(r => r.grade === 'A').length, milestones: s.reports.filter(r => r.milestone?.ok).length, techs: s.techs.length, techsLeft: sim.b.techs.length - s.techs.length,
    nuclear: plants('nuclear'), wind: plants('wind'), solar: plants('solar'), hydro: plants('hydro'), thieves: s.reports.reduce((a, r) => a + r.frauds, 0) + s.year.frauds,
    crisisWon: P.count.crisisWon ?? 0, projects: P.projects?.length ?? 0, final: end ?? 0, hard: end !== null && sim.lv.id === 'difficile' ? 1 : 0,
    maps: A.maps.length, scenarios: A.scenarios.length, dailies: A.days.length,
  };
}
/** Vérifie les succès. end = score final quand la partie vient de se terminer sans faillite. Rend les nouveaux. */
export function unlock(sim: Sim, end: number | null = null) {
  const A = album(), m = sim.s.play.mode, map = m?.map.id === 'hasard' ? `hasard:${m.map.seed}` : m?.map.id ?? 'vallee', add = (L: string[], v: string) => { if (!L.includes(v)) L.push(v); };
  if (sim.totals.capacity > 0) add(A.maps, map);
  if (end !== null && m?.kind === 'scenario') add(A.scenarios, m.id); if (end !== null && m?.kind === 'daily') add(A.days, m.id);
  const v = measure(sim, A, end), out = sim.b.achievements.filter(a => !A.got[a.id] && (a.metric === 'techsLeft' ? v.techsLeft <= a.value : (v[a.metric] ?? 0) >= a.value));
  for (const a of out) A.got[a.id] = today(); store.set(ALBUM, JSON.stringify(A)); return out;
}
