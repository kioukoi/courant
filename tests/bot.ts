import { Sim } from '../src/sim'; import { terrain, startDistricts } from '../src/world'; import { readBalance } from '../src/data';
export type Style = 'bon' | 'moyen' | 'passif';
/** Case libre la plus proche d'un point, en spirale. */
export function spotNear(sim: Sim, type: string, o: { i: number; j: number }, max = 34) {
  for (let r = 0, best: any = null, bd = 1e9; r <= max; r++) {
    for (let a = -r; a <= r; a++) for (const [i, j] of a === -r || a === r ? Array.from({ length: 2 * r + 1 }, (_, q) => [a, q - r]) : [[a, -r], [a, r]]) { const I = Math.round(o.i) + i, J = Math.round(o.j) + j, d = Math.hypot(i, j); if (d < bd && !sim.canPlace(I, J, type)) { bd = d; best = { i: I, j: J }; } }
    if (best && bd <= r) return best as { i: number; j: number }; if (r === max) return best as { i: number; j: number } | null;
  } return null;
}
/** Joueur automatique : raccorde, construit, renforce, cherche, choisit. */
export function makeBot(sim: Sim, style: Style) {
  const S = () => sim.s, margin = style === 'bon' ? .78 : .93; let wait = 0; const base = sim.s.tariff;
  const near = (n: any, l = S().nodes) => l.filter(m => m !== n).sort((a, b) => sim.lineLength(n, a) - sim.lineLength(n, b));
  const linkTo = (n: any, ok = (m: any) => true) => { for (const m of near(n)) if (ok(m) && sim.addLine(n.id, m.id).ok) return true; return false; };
  const mid = () => { const d = sim.districts, k = d.reduce((a, n) => a + n.pop, 0); return { i: d.reduce((a, n) => a + n.i * n.pop, 0) / k, j: d.reduce((a, n) => a + n.j * n.pop, 0) / k }; };
  const main = () => { const N = [...S().nets].sort((a, b) => b.capacity - a.capacity)[0]; return new Set(N?.nodes ?? []); };
  // relie un ouvrage au réseau principal, avec un poste source en relais si c'est trop loin
  const join = (n: any) => {
    const M = main(); if (M.has(n.id)) return; if (linkTo(n, m => M.has(m.id) && m.kind !== 'plant')) return; if (linkTo(n, m => M.has(m.id))) return;
    const t = near(n).find(m => M.has(m.id)), sub = sim.bestSub; if (!t || !sub || S().budget < sim.subCost(sub.id) + sim.lineCost(30, 'hta')) return;
    const L = sim.lineLength(n, t), f = Math.min(.5, 7 / L), at = spotNear(sim, 'land', { i: n.i + (t.i - n.i) * f, j: n.j + (t.j - n.j) * f }); if (!at) return;
    const r = sim.placeSubstation(sub.id, at.i, at.j); if (r.ok) { const p = sim.node(r.id); sim.addLine(n.id, r.id); if (!linkTo(p, m => M.has(m.id) && m.kind === 'substation')) linkTo(p, m => M.has(m.id)); }
  };
  return () => {
    const s = S();
    if (s.pending) { const c = sim.choices; let k = c.findIndex(x => !x.blocked && x.cost > 0 && x.cost < s.budget * .25); if (k < 0) k = c.findIndex(x => !x.blocked); sim.choose(k); return; }
    if (s.crisis) { const c = s.crisis; for (const f of c.faults) if (!f.done && !f.left) sim.crisisRepair(f.id); if (style !== 'passif') { sim.crisisImport(c.supply < c.need); for (const id of c.nodes) { const n = sim.node(id)!; if (c.supply < c.need && n.kind === 'district' && n.shed === 'none') { sim.toggleShed(id); break; } } } sim.crisisStep(.5); return; }
    for (const n of s.nodes) if (n.kind === 'district' && n.shed === 'player') sim.toggleShed(n.id);
    if (style !== 'passif') for (const g of [...s.play.goals]) if (g.done) sim.claim(g.id);
    if (!process.env.NOPROJ && style !== 'passif' && s.tick % 26 === 0) { const gp = sim.projects.find(x => !x.done && x.cost < s.budget * .35); if (gp) sim.fund(gp.p.id); }
    for (const a of s.thieves) if (a.found) sim.hunt(a.node, style === 'bon');
    if (s.tick % 4 === 0 && style !== 'passif') { const d = sim.districts.filter(x => sim.gap(x) > .035 && !s.agents.some(a => a.node === x.id))[0]; if (d) sim.assignAgent(d.id); }
    if (style === 'passif' && s.tick > 60) return;
    // Ce joueur n'utilise ni vent ni soleil : les batteries ne lui serviraient à rien.
    const prio = ['dynamos', 'transfos', 'pulverise', 'barrages', 'moulins', 'ht', 'turbines', 'tht', 'atomique', 'rep', 'cycles', 'francis']; for (const t of [...sim.b.techs].sort((a, b) => (prio.indexOf(a.id) + 99) % 99 - (prio.indexOf(b.id) + 99) % 99)) if (t.id !== 'batteries' && sim.techState(t) === 'ready') { sim.research(t.id); break; }
    if (s.tick % 26 === 0) s.tariff = s.budget < sim.weeklySales * 6 ? 1.25 : s.budget < sim.weeklySales * 15 ? 1.1 : base;
    if (--wait > 0) return; wait = 2;
    if (s.tick % (style === 'bon' ? 4 : 12) === 0) { const lost = s.nodes.find(n => sim.ready(n) && !sim.linesOf(n.id).length) ?? s.nodes.find(n => n.kind === 'district' && sim.ready(n) && !sim.netOf(n.id).capacity && !sim.linesOf(n.id).some(l => !sim.up(l))); if (lost) join(lost); }
    { const T = sim.totals, o = s.nodes.find(n => n.kind === 'plant' && sim.age(n) > 38 && sim.defOf(n).mw < T.demand * .04); if (o && T.demand / Math.max(1, T.capacity - o.avail) < .7) sim.demolish(o.id); }
    // surcharge : renforcer, sinon doubler le chemin
    const hot = [...s.lines, ...s.nodes.filter(n => n.kind === 'substation')].filter(x => x.load > (style === 'bon' ? .85 : 1.05)).sort((a, b) => b.load - a.load)[0];
    if (hot) { const u = sim.upgradeOf(hot.id, true); if (u) { if (s.budget > u.cost) sim.upgrade(hot.id, true); } else if ('a' in hot) { const l = hot as any; for (const e of [l.a, l.b]) if (linkTo(sim.node(e))) break; } }
    const old = [...s.nodes, ...s.lines].find(x => sim.age(x) > 32 && (x as any).kind !== 'district' && sim.modernizeCost(x.id) < s.budget * .2); if (old && style === 'bon' && !s.autoRenew) sim.modernize(old.id);
    const T = sim.totals, pend = s.nodes.some(n => n.kind === 'plant' && (!sim.ready(n) || n.growTick)), load = T.capacity ? T.demand / T.capacity : 9;
    if (!pend && load > margin) {
      // agrandir une centrale en service quand cela apporte autant qu'une neuve
      const up = process.env.NOGROW ? undefined : s.nodes.map(n => ({ n, g: sim.growthOf(n.id) })).filter(x => x.g?.open && sim.ready(x.n) && !x.n.growTick && !x.n.broken && !sim.plantDef(x.n.type).variable && x.g.cost < s.budget * .8).map(x => ({ id: x.n.id, add: x.g!.cap - sim.defOf(x.n).mw })).filter(x => x.add <= Math.max(6, T.demand * 1.2)).sort((a, b) => b.add - a.add)[0];
      const opts = sim.b.plants.filter(p => sim.unlocked(p) && !p.variable && !p.storage && (p.id !== 'mill' || !s.techs.includes('dynamos') || !!s.play.mode?.forbid.includes('coal')) && sim.plantCost(p.id) + sim.lineCost(8, 'hta') * 2 < s.budget).sort((a, b) => b.mw - a.mw);
      if (up && !(opts[0] && opts[0].mw <= Math.max(6, T.demand * 1.6) && opts[0].mw > up.add)) { sim.grow(up.id); return; }
      for (const p of opts) { if (p.mw > Math.max(6, T.demand * 1.6)) continue; const at = spotNear(sim, p.id, mid()); if (!at) continue; const r = sim.placePlant(p.id, at.i, at.j); if (r.ok) { const n = sim.node(r.id); join(n); for (let k = 0; k < (p.mw > 200 ? 3 : p.mw > 10 ? 1 : 0); k++) linkTo(n, m => m.kind !== 'plant'); break; } }
    }
  };
}
/** Premier coup : un moulin relié à Valbourg, et les deux quartiers ensemble. */
export function opening(sim: Sim) { const c = sim.s.nodes[0], at = spotNear(sim, 'mill', c)!, r = sim.placePlant('mill', at.i, at.j) as any; const a = sim.addLine(r.id, c.id), b = sim.addLine(c.id, sim.s.nodes[1].id); return a.ok && b.ok; }
if (process.argv[1]?.endsWith('bot.mjs')) { const pick = process.argv.slice(2); for (const [style, tariff, seed, level] of [['bon', 1, 1, 'facile'], ['bon', 1, 1, 'normal'], ['bon', 1, 2, 'normal'], ['bon', 1, 1, 'difficile'], ['moyen', 1, 1, 'facile'], ['moyen', 1, 1, 'normal'], ['moyen', 1, 2, 'difficile'], ['passif', 1, 1, 'normal']] as [Style, number, number, string][]) {
  if (pick.length && !pick.includes(style + '-' + level + '-' + seed)) continue;
  const { balance, errors } = readBalance(); if (errors.length) console.log(errors);
  const sim = new Sim(balance, terrain, startDistricts(), undefined, seed, level); sim.s.tariff = tariff; const act = makeBot(sim, style), log: string[] = [], n: Record<string, number> = {}; if (!opening(sim)) console.log('OUVERTURE IMPOSSIBLE');
  let g = 0, kcl = 0, low = 1e9; const wx: string[] = [], t0 = Date.now(); while (sim.s.outcome === 'playing' && g++ < 60000) { act(); sim.step(); low = Math.min(low, sim.s.budget / sim.inflation); for (const e of sim.events) { n[e.type] = (n[e.type] ?? 0) + 1; if (e.type === 'weather') wx.push(`${e.text.slice(0, 10)} ${sim.year}`); if (e.type === 'report') { const r = sim.s.reports.at(-1)!; if (r.milestone || (r.year + 1) % 10 === 0 || r.year < 1912) { const f = new Map<string, number>(); for (const q of sim.s.nodes) if (q.kind !== 'district') f.set(q.type, (f.get(q.type) ?? 0) + 1); const net = (r.revenue - r.costs) / r.revenue; log.push(`${r.year + 1} pop ${Math.round(r.pop / 1e3)}k/${sim.districts.length}q sat ${r.sat.toFixed(0)} caisse ${(r.budget / 1e6).toFixed(1)}M soit ${(r.budget / r.revenue).toFixed(2)} an de ventes, marge ${(net * 100).toFixed(0)}% ${sim.totals.demand.toFixed(0)}/${sim.totals.capacity.toFixed(0)}MW ${r.grade} tech ${sim.s.techs.length} noir ${r.darkWeeks}s ${r.milestone ? (r.milestone.ok ? 'OBJ OK' : 'OBJ RATÉ') : ''} ${[...f].map(x => x.join(':')).join(' ')} sans ${sim.trouble.off.length}`); } } } sim.events = []; }
  for (const q of sim.s.nodes) { let f = q.prod - q.served; for (const l of sim.s.lines) if (l.a === q.id) f -= l.flow; else if (l.b === q.id) f += l.flow; kcl = Math.max(kcl, Math.abs(f)); }
  console.log(`\n== ${style} ${level} graine ${seed} : ${sim.s.outcome} ${sim.year} pop ${Math.round(sim.population / 1e3)}k (${Date.now() - t0} ms, Kirchhoff ${kcl.toExponential(0)}, caisse mini ${(low / 1e6).toFixed(2)}M)\n` + log.join('\n') + '\n' + JSON.stringify(n) + '\n' + wx.join(', '));
} }
