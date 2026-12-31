// Parties automatiques sur chaque carte, scénario et quelques défis du jour. npm run modes
import { Sim } from '../src/sim'; import { terrain, startDistricts, setMap, mapDef } from '../src/world'; import { readBalance } from '../src/data';
import { century, daily, hash, scenario } from '../src/meta'; import { makeBot, opening, Style } from './bot';
export function play(mode: any, style: Style, seed: number, level = 'normal') {
  const { balance } = readBalance(); setMap(mode.map);
  const sim = new Sim(balance, terrain, startDistricts(mode.districts), undefined, seed, level, mode); if (mode.map.id === 'hasard') sim.randomMods = mapDef(mode.map);
  const act = makeBot(sim, style); opening(sim); let g = 0, weeks = 0, tense = 0, crises = 0, blackouts = 0; const popAt: Record<number, number> = {};
  while (sim.s.outcome === 'playing' && g++ < 90000) { act(); sim.step(); popAt[sim.year] = Math.round(sim.population); for (const e of sim.events) { if (e.type === 'crisis') crises++; if (e.type === 'blackout') blackouts++; } sim.events = []; const T = sim.totals; if (T.capacity) { weeks++; if (T.demand / T.capacity > .88) tense++; } }
  const gr = sim.s.reports.map(r => r.grade);
  return { out: sim.s.outcome, year: sim.year, pop: Math.round(sim.population), popAt, score: sim.score.total, tense: tense / Math.max(1, weeks), crises, blackouts, a: gr.filter(x => x === 'A').length / Math.max(1, gr.length), goals: sim.s.reports.filter(r => r.milestone).map(r => r.milestone!.ok), stars: sim.s.play.stars, projects: sim.s.play.projects?.length ?? 0 };
}
if (process.argv[1]?.endsWith('/modes.mjs')) {
  const B = readBalance().balance, what = process.argv[2] ?? 'all', N = Number(process.argv[3] ?? 6);
  const sum = (label: string, L: ReturnType<typeof play>[]) => { const med = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)], avg = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    console.log(label.padEnd(22), 'faillites', L.filter(r => r.out === 'bankrupt').length + '/' + L.length, 'pop', Math.round(med(L.map(r => r.pop)) / 1000) + 'k', 'score', med(L.map(r => r.score)), 'tendu', Math.round(avg(L.map(r => r.tense)) * 100) + '%', 'crises', avg(L.map(r => r.crises)).toFixed(1), 'A', Math.round(avg(L.map(r => r.a)) * 100) + '%', 'obj', avg(L.map(r => r.goals.filter(Boolean).length)).toFixed(1), 'missions', Math.round(avg(L.map(r => r.stars))), 'projets', Math.round(avg(L.map(r => r.projects)))); };
  const seeds = Array.from({ length: N }, (_, k) => k + 1);
  if (what === 'all' || what === 'century') for (const style of ['bon', 'moyen'] as Style[]) sum('siècle ' + style, seeds.map(s => play(century(B, { id: 'vallee' }), style, s)));
  if (what === 'all' || what === 'maps') for (const m of [...B.maps.map(x => x.id), 'hasard']) sum('carte ' + m, seeds.map(s => play(century(B, m === 'hasard' ? { id: m, seed: s * 77 } : { id: m }), 'bon', s)));
  if (what === 'all' || what === 'scen') for (const sc of B.scenarios) sum('scénario ' + sc.id, seeds.map(s => play(scenario(sc), 'bon', s)));
  if (what === 'all' || what === 'daily') for (const day of ['2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07']) { const m = daily(B, day); sum(`jour ${day.slice(5)} ${m.from}`, [play(m, 'bon', hash('hasard ' + m.id))]); }
}
