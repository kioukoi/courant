// Simulation pure : aucune dépendance au rendu, état 100 % sérialisable, hasard reproductible.
import { Mode, Milestone, Agent, CareAct, CareGroup, CarePlan, BoosterDef, Goal, LogEntry, MissionDef, Play, Asset, Balance, Choice, EventDef, EvType, GameEvent, GLine, GNode, HistoryDef, Kind, Level, LineType, Net, NetStatus, Num, PlantDef, Report, Result, Shed, State, SubType, Tech, Terrain, YearStats } from './types';
import { solveFlows } from './grid';
export * from './types';
const HOURS = 168;
export const SAVE_VERSION = 4;

/** Valeur d'un nombre éventuellement donné sous forme [[année, valeur], ...]. */
export function num(v: Num, y: number): number {
  if (typeof v === 'number') return v;
  if (y <= v[0][0]) return v[0][1];
  for (let k = 1; k < v.length; k++) if (y <= v[k][0]) { const [x0, a] = v[k - 1], [x1, b] = v[k]; return a + (b - a) * (y - x0) / (x1 - x0); }
  return v[v.length - 1][1];
}
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export class Sim {
  s: State;
  events: GameEvent[] = [];
  /** change dès que la topologie change : le rendu s'en sert pour savoir quand reconstruire */
  version = 0;
  private byId = new Map<number, GNode>(); private netByNode = new Map<number, Net>(); private fx: Record<string, number> = {};
  constructor(public b: Balance, public terrain: Terrain, start: { name: string; i: number; j: number; population: number }[], saved?: State, seed = 1900, level = 'normal', mode?: Mode) {
    if (saved) { this.s = saved; this.migrate(); this.s.play ??= this.newPlay(); for (const t of b.techs) if (t.cost === 0 && !saved.techs.includes(t.id)) saved.techs.push(t.id); for (const l of saved.lines) if (l.broken && l.fire) l.weak = true; this.index(); this.effects(); this.solve(false); if (!saved.play.goals.length) this.startPlay(true); return; }
    this.s = {
      v: SAVE_VERSION, level, past: [], lastTown: 0, seed, tick: 0, budget: b.economy.startBudget * (b.levels.find(l => l.id === level)?.budget ?? 1), tariff: 1, devFund: 0, rp: b.research.startRP, rdShare: b.research.budgetShare.start, techs: b.techs.filter(t => t.cost === 0).map(t => t.id), autoRepair: true,
      nextId: 1, nameIdx: 0, nodes: [], lines: [], nets: [], blackouts: 0, weather: null, pending: null, lastEvent: 0, lastCrisis: -1e6,
      rivers: terrain.rivers.map(r => ({ q: r.flow, noise: 0 })), wind: .55, sun: .6, thieves: [], agents: Array.from({ length: b.fraud.agents }, (_, k): Agent => ({ id: k + 1, node: null, weeks: 0 })), crisis: null,
      last: { revenue: 0, fuel: 0, maintenance: 0, overhead: 0, research: 0, tax: 0, repairs: 0 }, play: this.newPlay(), year: this.blankYear(0, b.economy.startBudget), reports: [], outcome: 'playing', done: false,
    };
    for (const d of start) { const n = this.mkNode('district', 'district', d.name, d.i, d.j, 0, 0); n.pop = d.population; n.born = 0; this.s.nodes.push(n); }
    if (mode) this.enter(mode);
    this.s.year.pop0 = this.population; this.index(); this.effects(); this.solve(false); this.startPlay(false);
  }
  /** Règles propres au mode : année de départ, caisse, recherches déjà connues. */
  private enter(m: Mode) {
    const s = this.s, b = this.b, W = b.time.weeksPerYear; s.play.mode = m; s.tick = (m.from - b.time.startYear) * W; s.lastTown = s.tick; s.lastEvent = s.tick;
    if (m.from > b.time.startYear) {
      for (const t of b.techs) if (t.minYear < m.from && !s.techs.includes(t.id)) s.techs.push(t.id);
      s.past = b.history.filter(h => h.year < m.from).map(h => h.id);
      for (const n of s.nodes) { n.born = s.tick; n.readyTick = s.tick; n.pop = Math.round(n.pop * (1 + (m.from - 1900) / 40)); }
    }
    s.budget = b.economy.startBudget * this.lv.budget * m.budget * this.inflation * (1 + (m.from - b.time.startYear) * (m.from - b.time.startYear) / 90);
    s.year = this.blankYear(0, s.budget);
  }
  get endYear() { return this.s.play.mode?.to ?? this.b.time.endYear; }
  get mapMods() { return this.b.maps.find(m => m.id === this.s.play.mode?.map.id) ?? this.randomMods ?? this.b.maps[0]; }
  /** Multiplicateurs d'une carte tirée au sort, fournis par l'application. */
  randomMods: { id: string; name: string; text: string; wind: number; sun: number; growth: number; popCap: number; lines: number } | null = null;
  /** Objectifs de la partie : ceux de la période, ou un objectif final calculé pour les périodes sans jalon. */
  get milestones(): Milestone[] {
    const m = this.s.play.mode, L = this.b.milestones; if (!m || m.kind === 'century') return L;
    const inside = L.filter(x => x.year > m.from && x.year <= m.to); if (inside.length) return inside.map(x => ({ ...x, population: Math.round(x.population * (m.goal ?? 1) / 1000) * 1000 }));
    const curve = [[m.from, 0], ...L.map(x => [x.year, x.population])];
    return [{ year: m.to, population: Math.max(12000, Math.round(num([[1900, 3500], ...curve.slice(1)], m.to) * (m.goal ?? .8) / 1000) * 1000), minSatisfaction: 60, subsidyWeeks: 0 }];
  }
  // ---------- grands projets ----------
  get projects() { const done = this.s.play.projects ?? []; return this.b.projects.filter(p => p.year <= this.year || done.includes(p.id)).map(p => ({ p, done: done.includes(p.id), cost: this.round(Math.max(this.scaled(p.base), p.weeks * this.weeklySales)) })); }
  fund(id: string): Result {
    const x = this.projects.find(q => q.p.id === id); if (!x || x.done) return { ok: false, reason: 'Projet indisponible' }; if (this.s.budget < x.cost) return { ok: false, reason: 'Budget insuffisant' }; if (this.s.budget - x.cost < this.weeklySales * 52) return { ok: false, reason: 'Garde un an de ventes en réserve' };
    this.spend(x.cost); (this.s.play.projects ??= []).push(id); for (const d of this.districts) d.sat = Math.min(100, d.sat + x.p.sat); this.tally('project'); this.note('chantier', `Grand projet : ${x.p.name}`, this.fmt(-x.cost)); this.changed(); return { ok: true, id: 0, cost: x.cost };
  }
  private get projectDemand() { const done = this.s.play.projects; return done?.length ? this.b.projects.reduce((a, p) => a + (done.includes(p.id) ? p.demand : 0), 1) : 1; }
  /** Parties d'avant la carte élargie : une seule sorte de ligne, crises historiques passées déjà vécues. */
  private migrate() {
    const s = this.s, o = this.terrain.legacy;
    if (s.v < 4) { if (o) for (const n of s.nodes) { n.i += o.i; n.j += o.j; } while (s.rivers.length < this.terrain.rivers.length) s.rivers.push({ q: this.terrain.rivers[s.rivers.length].flow, noise: 0 }); if (s.v === 3) s.v = SAVE_VERSION; }
    if (s.v >= 3) return; const old: Record<string, number> = { bt: 12, mt: 45, ht: 160, tht: 1100 };
    s.techs = s.techs.map(t => t === 'lignes_bt' ? 'lignes_hta' : t); s.level = 'normal'; s.lastTown = s.tick; this.effects();
    for (const l of s.lines) { l.n = clamp(Math.ceil((old[l.type] ?? 12) / this.circuitMW), 1, this.b.network.maxCircuits); l.type = this.b.lineTypes[0].id; }
    s.past = this.b.history.filter(h => h.year + h.month / 12 < this.yearFloat).map(h => h.id); s.v = SAVE_VERSION;
  }
  private blankYear(pop0: number, budget0: number): YearStats { return { revenue: 0, costs: 0, mwh: 0, peak: 0, darkWeeks: 0, blackouts: 0, failures: 0, frauds: 0, fines: 0, pop0, budget0, rp: 0 }; }
  private rnd() { let a = this.s.seed = (this.s.seed + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  private index() { this.byId = new Map(this.s.nodes.map(n => [n.id, n])); }
  private effects() { this.fx = {}; for (const id of this.s.techs) for (const [k, v] of Object.entries(this.b.techs.find(t => t.id === id)?.effects ?? {})) this.fx[k] = (this.fx[k] ?? 1) * v; }

  // ---------- lecture ----------
  get yearFloat() { return this.b.time.startYear + this.s.tick / this.b.time.weeksPerYear; }
  get year() { return Math.floor(this.yearFloat + 1e-9); }
  get week() { return (this.s.tick % this.b.time.weeksPerYear) + 1; }
  get month() { return Math.min(12, Math.floor((this.week - 1) / this.b.time.weeksPerYear * 12) + 1); }
  /** Niveau de difficulté choisi. */
  get lv(): Level { return this.b.levels.find(l => l.id === this.s.level) ?? this.b.levels[0]; }
  /** Lumière du jour, de 0 (nuit) à 1 (plein jour). t = semaine, fractions admises. */
  light(t = this.s.tick) { return clamp(.5 + .95 * Math.sin(2 * Math.PI * (t / this.b.time.dayNightWeeks + .12)), 0, 1); }
  /** Direction vers laquelle souffle le vent, en radians à l'écran. Il tourne lentement, avec des hésitations. */
  windAngle(t = this.s.tick) { return Math.PI + 2 * Math.PI * t / this.b.time.windTurnWeeks + .6 * Math.sin(t / 9) + .35 * Math.sin(t / 3.7 + 1); }
  get era() { let e = this.b.eras[0]; for (const x of this.b.eras) if (this.year >= x.from) e = x; return e; }
  node(id: number) { return this.byId.get(id); }
  line(id: number) { return this.s.lines.find(l => l.id === id); }
  linesOf(id: number) { return this.s.lines.filter(l => l.a === id || l.b === id); }
  plantDef(type: string): PlantDef { return this.b.plants.find(p => p.id === type) ?? this.b.plants[0]; }
  private defs = new Map<string, PlantDef>();
  /** Fiche d'une centrale posée, agrandissements compris : puissance, prix, entretien et eau. */
  defOf(n: { type: string; size?: number }): PlantDef {
    const d = this.plantDef(n.type), k = Math.min(n.size ?? 0, d.upgrades?.length ?? 0); if (!k) return d; const id = d.id + k, c = this.defs.get(id); if (c) return c;
    const G = this.b.economy.plantGrowth, U = d.upgrades!.slice(0, k), u = U[k - 1], r = u.mw / d.mw, w = Math.pow(r, G.water), x = (v?: number) => v === undefined ? v : v * w;
    const out: PlantDef = { ...d, mw: u.mw, sprite: u.sprite ?? d.sprite, cost: d.cost + U.reduce((a, _, q) => a + this.growthPrice(d, q), 0), maintenancePerWeek: d.maintenancePerWeek * Math.pow(r, G.maintenance), flowNominal: x(d.flowNominal), flowRequired: x(d.flowRequired), flowScram: x(d.flowScram), withdraw: x(d.withdraw), damLoss: x(d.damLoss) }; this.defs.set(id, out); return out;
  }
  private growthPrice(d: PlantDef, k: number) { const u = d.upgrades![k]; return u.cost ?? d.cost * (u.mw - (k ? d.upgrades![k - 1].mw : d.mw)) / d.mw * this.b.economy.plantGrowth.costShare; }
  /** Prochain agrandissement d'une centrale, ou null si elle est au maximum. */
  growthOf(id: number): { cap: number; cost: number; weeks: number; year: number; open: boolean; water?: number } | null {
    const n = this.node(id); if (n?.kind !== 'plant') return null; const d = this.plantDef(n.type), k = n.size ?? 0, u = d.upgrades?.[k]; if (!u) return null; const e = this.defOf({ type: n.type, size: k + 1 });
    return { cap: u.mw, cost: this.scaled(this.growthPrice(d, k)), weeks: Math.max(1, Math.round(d.buildWeeks * this.b.economy.plantGrowth.weeksShare)), year: u.minYear, open: this.year >= u.minYear, water: e.flowNominal ?? e.flowRequired };
  }
  /** Lance l'agrandissement : la centrale garde sa puissance actuelle pendant les travaux. */
  grow(id: number): Result {
    const n = this.node(id), g = this.growthOf(id); if (!n || !g) return { ok: false, reason: 'Centrale déjà au maximum' }; if (!this.ready(n)) return { ok: false, reason: 'Encore en chantier' }; if (n.growTick) return { ok: false, reason: 'Agrandissement déjà en cours' }; if (n.broken) return { ok: false, reason: 'Répare-la avant de l\'agrandir' }; if (!g.open) return { ok: false, reason: `Possible à partir de ${g.year}` };
    if (this.s.budget < g.cost) return { ok: false, reason: 'Budget insuffisant' };
    this.spend(g.cost); n.cost += g.cost; n.growTick = this.s.tick + g.weeks; this.tally('upgrade'); this.note('chantier', `Agrandissement : ${n.name}, ${g.cap} MW`, this.fmt(-g.cost)); this.changed(); return { ok: true, id, cost: g.cost };
  }
  lineType(id: string): LineType { return this.b.lineTypes.find(t => t.id === id) ?? this.b.lineTypes[0]; }
  subType(id: string): SubType { return this.b.substationTypes.find(t => t.id === id) ?? this.b.substationTypes[0]; }
  ready(x: { readyTick: number }) { return x.readyTick <= this.s.tick; }
  up(x: Asset) { return this.ready(x) && !x.broken; }
  get districts() { return this.s.nodes.filter(n => n.kind === 'district'); }
  get population() { return this.districts.reduce((a, n) => a + n.pop, 0); }
  get satisfaction() { const p = this.population; return p ? this.districts.reduce((a, n) => a + n.sat * n.pop, 0) / p : 0; }
  netOf(id: number): Net { return this.netByNode.get(id)!; }
  get totals() {
    let capacity = 0, demand = 0, served = 0, worst: Net | null = null;
    for (const n of this.s.nets) {
      capacity += n.capacity; served += n.served; if (n.capacity > 0) demand += n.demand;
      if ((n.status === 'deficit' || n.status === 'blackout') && (!worst || n.demand - n.capacity > worst.demand - worst.capacity)) worst = n;
    }
    return { capacity, demand, served, worst };
  }
  /** Technologie acquise ET année atteinte. */
  unlocked(d: { tech: string; minYear: number; id?: string }) { if (d.id && this.s.play.mode?.forbid.includes(d.id)) return false; return this.s.techs.includes(d.tech) && this.year >= d.minYear; }
  techState(t: Tech): 'done' | 'ready' | 'poor' | 'locked' | 'early' {
    if (this.s.techs.includes(t.id)) return 'done';
    if (!t.requires.every(r => this.s.techs.includes(r))) return 'locked';
    if (this.year < t.minYear) return 'early';
    return this.s.rp >= t.cost ? 'ready' : 'poor';
  }
  effect(k: string) { return this.fx[k] ?? 1; }
  has(flag: string) { return flag in this.fx; }
  /** Multiplicateur météo courant. */
  mod(k: string) { const w = this.s.weather; return w ? w.mods.reduce((a, m) => a * (m[k] ?? 1), 1) : 1; }
  get inflation() { return Math.pow(1 + this.b.economy.costInflationPerYear, this.yearFloat - this.b.time.startYear); }
  get refPrice() { const k = this.b.economy.kwhPrice; return k.ref * Math.pow(1 + k.refGrowthPerYear, this.yearFloat - this.b.time.startYear) * this.lv.price; }
  get price() { return this.refPrice * this.s.tariff; }
  private round(v: number) { const a = Math.abs(v), m = a >= 1e7 ? 1e5 : a >= 1e6 ? 1e4 : a >= 1e5 ? 5000 : 500; return Math.round(v / m) * m; }
  scaled(v: number) { return this.round(v * this.inflation * this.lv.cost * this.mod('build')); }
  plantCost(type: string) { return this.scaled(this.plantDef(type).cost); }
  subCost(type: string) { return this.scaled(this.subType(type).cost); }
  lineCost(len: number, type: string) { const t = this.lineType(type); return this.scaled((t.baseCost + len * t.costPerCell) * this.effect('lineCost') * this.mapMods.lines); }
  /** Puissance d'un circuit HTA avec les recherches acquises. */
  get circuitMW() { return this.b.lineTypes[0].capacityMW * this.effect('lineCap'); }
  /** Portée d'une ligne entre deux bâtiments : les postes sources portent plus loin. */
  reach(a: GNode, b: GNode) { const r = this.b.network.reachCells, k = +(a.kind === 'substation') + +(b.kind === 'substation'); return k === 2 ? r.hub : k ? r.poste : r.direct; }
  lineLength(a: GNode, b: GNode) { return Math.hypot(a.i - b.i, a.j - b.j); }
  /** Meilleurs types disponibles. */
  get bestLine() { return [...this.b.lineTypes].reverse().find(t => this.unlocked(t)) ?? this.b.lineTypes[0]; }
  get bestSub() { return [...this.b.substationTypes].reverse().find(t => this.unlocked(t)); }
  capacityOf(x: GLine | GNode) { return 'a' in x ? this.lineType(x.type).capacityMW * this.effect('lineCap') * x.n : x.kind === 'substation' ? this.subType(x.type).throughputMW : Infinity; }
  nameOf(x: GLine | GNode) { return 'a' in x ? `Ligne ${this.node(x.a)?.name ?? '?'} – ${this.node(x.b)?.name ?? '?'}` : x.name; }
  age(x: Asset) { return Math.max(0, this.s.tick - x.born) / this.b.time.weeksPerYear; }
  get weeklySales() { return Math.max(3000, this.s.last.revenue); }
  get debtLimit() { return (this.s.play.mode?.debt ?? 1) * -Math.max(this.b.economy.bankruptcyDebtMin * this.inflation, this.b.economy.bankruptcyDebtWeeks * this.s.last.revenue) * this.lv.debt; }
  weatherDef(id = this.s.weather?.id): EventDef | HistoryDef | undefined { return this.b.events.find(e => e.id === id) ?? this.b.history.find(e => e.id === id); }
  /** Vrai si l'événement est une crise historique, pas de la météo. */
  isHistory(id?: string) { return this.b.history.some(e => e.id === id); }
  get teams() { return this.b.failures.teams + Math.floor((this.s.lines.length + this.s.nodes.filter(n => n.kind === 'substation').length) / this.b.failures.assetsPerTeam) + (this.s.weather?.teams ?? 0); }
  get teamsBusy() { return [...this.s.nodes, ...this.s.lines].filter(x => x.repair > 0).length; }
  /** Score sur 1000, comparable d'une partie à l'autre. Une partie interrompue ne compte que les années vécues. */
  get score() {
    const W = this.b.score, R = this.s.reports, pts: Record<string, number> = { A: 1, B: .65, C: .35, D: .15, E: 0 }, m = this.s.play.mode, years = this.endYear - (m?.from ?? this.b.time.startYear), short = years / (this.b.time.endYear - this.b.time.startYear);
    const M = this.milestones, total = W.milestone * 5, goals = Math.round(total * R.filter(r => r.milestone?.ok).length / Math.max(1, M.length));
    // hors du siècle complet, la population, les missions et les projets se comparent à la durée jouée
    const full = !m || m.kind === 'century', popRef = full ? W.popMax : M[M.length - 1].population * 1.6, stars = full ? W.starsMax : Math.max(8, W.starsMax * short * 1.2);
    const open = this.b.projects.filter(p => p.year <= this.endYear), ref = full ? open.reduce((a, p) => a + p.points, 0) * .8 : Math.max(10, open.reduce((a, p) => a + p.points, 0) * .35), done = this.s.play.projects ?? [];
    const pop = Math.round(W.pop * clamp(this.population / popRef, 0, 1));
    const quality = Math.round(W.quality * clamp(R.reduce((a, r) => a + (pts[r.grade] ?? 0), 0) / years, 0, 1)), missions = Math.round(W.missions * clamp(this.s.play.stars / stars, 0, 1));
    const projects = Math.round(W.projects * clamp(this.b.projects.reduce((a, p) => a + (done.includes(p.id) ? p.points : 0), 0) / ref, 0, 1));
    return { total: pop + goals + quality + missions + projects, pop, goals, quality, missions, projects };
  }
  get nextMilestone() { return this.milestones.find(m => m.year > this.year) ?? null; }

  // ---------- construction ----------
  canPlace(i: number, j: number, type = 'land', self = -1): string | null {
    const def = this.b.plants.find(p => p.id === type), river = def?.site === 'river';
    if (this.s.nodes.some(n => n.id !== self && Math.abs(n.i - i) < 2 && Math.abs(n.j - j) < 2)) return 'Emplacement occupé';
    if (river) return this.terrain.onRiver(i, j) ? null : 'À poser sur un fleuve';
    for (let a = 0; a < 2; a++) for (let c = 0; c < 2; c++) if (!this.terrain.buildable(i + a, j + c)) return 'Terrain non constructible';
    if (def?.nearWaterPx && this.terrain.river(i, j).dist > def.nearWaterPx) return 'Trop loin du fleuve';
    return null;
  }
  private place(kind: Kind, type: string, name: string, i: number, j: number, cost: number, weeks: number, rot?: number): Result {
    const why = this.canPlace(i, j, type); if (why) return { ok: false, reason: why };
    if (this.s.budget < cost) return { ok: false, reason: 'Budget insuffisant' };
    const n = this.mkNode(kind, type, name, i, j, this.s.tick + weeks, cost); if (rot !== undefined) n.rot = rot;
    this.s.nodes.push(n); this.spend(cost); if (kind === 'substation') this.tally('hub'); this.note('chantier', `Construction : ${n.name}`, this.fmt(-cost)); this.changed(); return { ok: true, id: n.id, cost };
  }
  private count(kind: Kind, type: string) { let k = 1; const names = new Set(this.s.nodes.filter(n => n.kind === kind && n.type === type).map(n => n.name)), s = kind === 'plant' ? this.plantDef(type).short : 'Poste'; while (names.has(`${s} n° ${k}`)) k++; return `${s} n° ${k}`; }
  placePlant(type: string, i: number, j: number, rot?: number): Result { const d = this.b.plants.find(p => p.id === type); if (!d || !this.unlocked(d)) return { ok: false, reason: 'Centrale pas encore débloquée' }; return this.place('plant', type, this.count('plant', type), i, j, this.plantCost(type), d.buildWeeks, rot); }
  placeSubstation(type: string, i: number, j: number, rot?: number): Result {
    const d = this.subType(type); if (!this.unlocked(d)) return { ok: false, reason: 'Poste pas encore débloqué' };
    let k = 1; const names = new Set(this.s.nodes.map(n => n.name)); while (names.has(`Poste n° ${k}`)) k++;
    return this.place('substation', type, `Poste n° ${k}`, i, j, this.subCost(type), d.buildWeeks, rot);
  }
  /** Les quartiers naissent seuls : près d'un quartier qui se remplit, ou au loin pour un village isolé. */
  private towns() {
    const s = this.s, D = this.b.districts, all = this.districts; if (s.tick - s.lastTown < D.minWeeksBetween || all.length >= Math.floor(num(D.maxCount, this.yearFloat))) return;
    const lit = all.filter(d => d.served > 0), wait = all.filter(d => !this.linesOf(d.id).length).length; if (!lit.length || wait >= D.maxWaiting) return;
    const pop = lit.reduce((a, d) => a + d.pop, 0), full = pop / lit.length / num(D.maxPopulation, this.yearFloat), happy = this.satisfaction; if (happy < 40) return;
    if (this.rnd() > this.mapMods.growth * D.perYear / this.b.time.weeksPerYear * (.5 + full) * (happy / 60) * this.mod('growth')) return;
    const far = this.rnd() < D.farShare, R = far ? D.far : D.near;
    for (let q = 0; q < 60; q++) {
      let u = this.rnd() * pop, p = lit[0]; for (const d of lit) if ((u -= d.pop) <= 0) { p = d; break; }
      const an = this.rnd() * 2 * Math.PI, r = R[0] + this.rnd() * (R[1] - R[0]), i = Math.round(p.i + Math.cos(an) * r), j = Math.round(p.j + Math.sin(an) * r);
      if (this.canPlace(i, j) || s.nodes.some(n => Math.hypot(n.i - i, n.j - j) < (far ? 9 : 4))) continue;
      const base = D.names[s.nameIdx % D.names.length] ?? 'Quartier', lap = Math.floor(s.nameIdx / D.names.length); s.nameIdx++; s.lastTown = s.tick;
      const n = this.mkNode('district', 'district', lap ? `${base} ${lap + 1}` : base, i, j, s.tick + D.buildWeeks, 0); n.pop = Math.round(D.startPopulation * (.7 + this.rnd() * .8)); s.nodes.push(n); this.changed(); return;
    }
  }
  checkLine(aId: number, bId: number, type = this.bestLine.id): Result {
    const a = this.node(aId), b = this.node(bId), net = this.b.network;
    if (!a || !b || a === b) return { ok: false, reason: 'Choisis deux bâtiments' };
    if (this.s.lines.some(l => (l.a === aId && l.b === bId) || (l.a === bId && l.b === aId))) return { ok: false, reason: 'Déjà reliés' };
    const len = this.lineLength(a, b); if (len > this.reach(a, b)) return { ok: false, reason: a.kind === 'substation' || b.kind === 'substation' ? 'Trop loin, ajoute un poste source' : 'Trop loin, passe par un poste source' };
    for (const n of [a, b]) if (this.linesOf(n.id).length >= net.maxLines[n.kind]) return { ok: false, reason: `${n.name} a déjà ${net.maxLines[n.kind]} lignes` };
    if (!this.unlocked(this.lineType(type))) return { ok: false, reason: 'Ligne pas encore débloquée' };
    const cost = this.lineCost(len, type); if (this.s.budget < cost) return { ok: false, reason: 'Budget insuffisant' };
    return { ok: true, id: 0, cost };
  }
  addLine(aId: number, bId: number, type = this.bestLine.id): Result {
    const r = this.checkLine(aId, bId, type); if (!r.ok) return r;
    const ready = this.s.tick + this.b.network.lineBuildWeeks;
    const l: GLine = { id: this.s.nextId++, a: aId, b: bId, len: this.lineLength(this.node(aId)!, this.node(bId)!), type, cost: r.cost, readyTick: ready, born: ready, cond: 1, broken: false, fire: false, repair: 0, load: 0, flow: 0, n: 1 };
    this.s.lines.push(l); this.tally('line'); this.spend(r.cost); this.note('chantier', this.nameOf(l), this.fmt(-r.cost)); this.changed(); return { ok: true, id: l.id, cost: r.cost };
  }
  /** Renfort possible : un ou deux circuits de plus pour une ligne, un poste plus gros pour un poste. */
  upgradeOf(id: number, smart = false): { type: string; n: number; name: string; cost: number; cap: number } | null {
    const l = this.line(id), n = this.node(id);
    const pick = <T extends { tech: string; minYear: number }>(list: T[], cap: (x: T) => number, cur: number, load: number) => { const up = list.filter(x => this.unlocked(x) && cap(x) > cur); return smart ? up.find(x => cap(x) >= cur * load * 1.4) ?? up[up.length - 1] : up[up.length - 1]; };
    if (l) { const N = this.b.network, n = smart ? clamp(Math.ceil(l.n * l.load * 1.25), l.n + 1, N.maxCircuits) : l.n + 1; return l.n < N.maxCircuits ? { type: l.type, n, name: `${n} circuits`, cost: this.round(this.lineCost(l.len, l.type) * N.circuitShare * (n - l.n)), cap: this.circuitMW * n } : null; }
    if (n?.kind === 'substation') { const c = this.subType(n.type), t = pick(this.b.substationTypes, x => x.throughputMW, c.throughputMW, n.load); return t ? { type: t.id, n: 0, name: t.name, cost: Math.max(0, this.subCost(t.id) - this.refundOf(n)), cap: t.throughputMW } : null; }
    return null;
  }
  upgrade(id: number, smart = false): Result {
    const u = this.upgradeOf(id, smart), x = this.line(id) ?? this.node(id); if (!u || !x) return { ok: false, reason: 'Rien à améliorer' };
    if (this.s.budget < u.cost) return { ok: false, reason: 'Budget insuffisant' };
    this.spend(u.cost); x.type = u.type; if ('a' in x) x.n = u.n; x.cost += u.cost; this.renew(x); this.tally('upgrade'); if (!smart) this.note('chantier', `Renfort : ${this.nameOf(x)}`, this.fmt(-u.cost)); this.changed(); return { ok: true, id, cost: u.cost };
  }
  // ---------- déplacement ----------
  /** Prix pour déplacer un ouvrage : gratuit tant qu'il est en chantier. Les lignes rallongées se paient au mètre. */
  moveCost(id: number, i: number, j: number) {
    const n = this.node(id); if (!n) return 0; const to = { ...n, i, j }; let c = this.ready(n) ? this.price0(n) * this.b.economy.moveShare : 0;
    for (const l of this.linesOf(id)) { const o = this.node(l.a === id ? l.b : l.a)!, len = this.lineLength(to, o); if (len > l.len + .01) c += Math.max(0, this.lineCost(len, l.type) - this.lineCost(l.len, l.type)) * (1 + (l.n - 1) * this.b.network.circuitShare); }
    return this.round(c);
  }
  /** Sens d'un ouvrage : les moulins et barrages suivent le courant tant que le joueur n'a pas choisi. */
  wetSite(type: string) { return this.b.plants.find(p => p.id === type)?.site === 'river'; }
  facing(n: { type: string; i: number; j: number; rot?: number }) { return n.rot ?? (this.wetSite(n.type) ? this.terrain.facing(n.i, n.j) : 0); }
  /** Sens suivant : un quart de tour sur un fleuve, vu de l'autre côté ailleurs. */
  turned(n: { type: string; i: number; j: number; rot?: number }) { return (this.facing(n) + 1) % (this.wetSite(n.type) ? 4 : 2); }
  rotate(id: number, rot?: number): Result { const n = this.node(id); if (!n || n.kind === 'district') return { ok: false, reason: 'Un quartier ne se tourne pas' }; n.rot = rot ?? this.turned(n); return { ok: true, id, cost: 0 }; }
  /** Raison d'un refus, ou null si l'ouvrage peut aller en (i, j) sans perdre de ligne. */
  canMove(id: number, i: number, j: number): string | null {
    const n = this.node(id); if (!n || n.kind === 'district') return 'Un quartier ne se déplace pas'; if (n.broken) return 'Répare-le avant de le déplacer'; if (this.s.crisis) return 'Impossible pendant une crise';
    const why = this.canPlace(i, j, n.type, id); if (why) return why; const to = { ...n, i, j };
    for (const l of this.linesOf(id)) { const o = this.node(l.a === id ? l.b : l.a)!; if (this.lineLength(to, o) > this.reach(n, o)) return `Trop loin de ${o.name}, sa ligne ne suivrait plus`; }
    return null;
  }
  move(id: number, i: number, j: number): Result {
    const n = this.node(id), why = this.canMove(id, i, j); if (!n || why) return { ok: false, reason: why ?? 'Impossible' }; if (n.i === i && n.j === j) return { ok: false, reason: 'Choisis un autre endroit' };
    const cost = this.moveCost(id, i, j); if (this.s.budget < cost) return { ok: false, reason: 'Budget insuffisant' };
    this.spend(cost); n.i = i; n.j = j; for (const l of this.linesOf(id)) l.len = this.lineLength(this.node(l.a)!, this.node(l.b)!);
    this.note('chantier', `Déplacement : ${n.name}`, cost ? this.fmt(-cost) : 'Gratuit pendant le chantier'); this.changed(); return { ok: true, id, cost };
  }

  // ---------- entretien par groupe ----------
  private assets(): (GLine | GNode)[] { return [...this.s.lines, ...this.s.nodes.filter(n => n.kind !== 'district')]; }
  private groupOf(x: GLine | GNode) { return 'a' in x ? 'line' : x.kind === 'substation' ? 'substation' : 'plant:' + x.type; }
  /** État affiché, de 0 à 1 : l'âge l'use peu à peu, les surcharges et les pannes l'abîment en plus. Moderniser le remet à 1. */
  health(x: Asset) { const f = this.b.failures; return x.broken ? 0 : x.cond * Math.max(f.wearFloor, 1 - f.wearPerYear * this.age(x)); }
  private isOld(x: Asset) { return this.ready(x) && !x.broken && (this.age(x) >= this.b.economy.renewYears || this.health(x) < .7); }
  private isHot(x: GLine | GNode) { return this.ready(x) && !x.broken && x.load > .8 && !('kind' in x && x.kind === 'plant'); }
  /** Groupes d'ouvrages présents sur la carte, du plus général au plus précis. */
  get careGroups(): CareGroup[] {
    const A = this.assets(), mk = (id: string, kind: CareGroup['kind'], name: string, L: (GLine | GNode)[]): CareGroup => ({ id, kind, name, count: L.length, cond: L.reduce((a, x) => a + this.health(x), 0) / (L.length || 1), age: L.reduce((a, x) => a + this.age(x), 0) / (L.length || 1), broken: L.filter(x => x.broken).length, old: L.filter(x => this.isOld(x)).length, hot: L.filter(x => this.isHot(x)).length });
    const by = (g: string) => A.filter(x => this.groupOf(x) === g), out = [mk('all', 'all', 'Tout le réseau', A), mk('line', 'line', 'Lignes HTA', by('line')), mk('substation', 'substation', 'Postes sources', by('substation'))];
    for (const p of this.b.plants) { const L = by('plant:' + p.id); if (L.length) out.push(mk('plant:' + p.id, 'plant', p.name, L)); }
    return out.filter(g => g.count > 0);
  }
  /** Ce que coûterait une commande sur un groupe, et ce que la caisse permet, en commençant par le plus urgent. all = même les ouvrages récents ou peu chargés. */
  carePlan(group: string, act: CareAct, all = false): CarePlan {
    const L = this.assets().filter(x => group === 'all' || this.groupOf(x) === group), F = this.b.failures; let list: { x: GLine | GNode; c: number; k: number }[] = [];
    if (act === 'repair') list = L.filter(x => x.broken && !x.repair).map(x => ({ x, c: this.round(this.repairCost(x) * (1 + F.rushMarkup)), k: 'a' in x ? 1 : 2 }));
    else if (act === 'renew') list = L.filter(x => !x.broken && this.ready(x) && (all ? this.age(x) >= 1 || x.cond < 1 : this.isOld(x))).map(x => ({ x, c: this.modernizeCost(x.id), k: this.age(x) + (1 - x.cond) * 60 }));
    else for (const x of L) { if (!this.ready(x) || x.broken || !(all || this.isHot(x))) continue; const u = this.upgradeOf(x.id, true); if (u) list.push({ x, c: u.cost, k: x.load }); }
    list.sort((a, b) => b.k - a.k); let left = this.s.budget, canCost = 0; const ids: number[] = []; for (const q of list) if (q.c <= left) { left -= q.c; canCost += q.c; ids.push(q.x.id); }
    return { act, todo: list.length, cost: list.reduce((a, q) => a + q.c, 0), can: ids.length, canCost, ids };
  }
  care(group: string, act: CareAct, all = false): Result {
    const p = this.carePlan(group, act, all), name = this.careGroups.find(g => g.id === group)?.name ?? ''; if (!p.todo) return { ok: false, reason: act === 'repair' ? 'Aucune panne dans ce groupe' : 'Rien à faire dans ce groupe' }; if (!p.can) return { ok: false, reason: 'Budget insuffisant' };
    const b0 = this.s.budget;
    for (const id of p.ids) { const x = (this.line(id) ?? this.node(id))!; if (act === 'repair') { const c = this.round(this.repairCost(x) * (1 + this.b.failures.rushMarkup)); this.spend(c); x.repair = 'a' in x ? 1 : 2; } else if (act === 'renew') { this.spend(this.modernizeCost(id)); this.renew(x); this.tally('modernize'); } else this.upgrade(id, true); }
    this.note('chantier', `${{ repair: 'Réparation', renew: 'Modernisation', boost: 'Renfort' }[act]} : ${name}, ${p.can} ouvrage${p.can > 1 ? 's' : ''}`, this.fmt(this.s.budget - b0)); this.changed(); return { ok: true, id: p.can, cost: b0 - this.s.budget };
  }
  /** Modernisation automatique : une ligne ou un poste âgé à la fois, en gardant une réserve en caisse. Les centrales, trop chères, restent au joueur. */
  private autoCare() {
    if (!this.s.autoRenew || this.s.tick % 4) return; const x = this.assets().filter(q => this.isOld(q) && ((q as any).kind !== 'plant')).sort((a, b) => this.age(b) - this.age(a))[0]; if (!x) return;
    const c = this.round(this.modernizeCost(x.id) * (1 + this.b.failures.autoRepairMarkup)); if (c < this.s.budget * .1 && this.s.budget - c >= this.weeklySales * this.b.economy.renewReserveWeeks) { this.spend(c); this.renew(x); this.changed(); }
  }
  /** Tout ce qui ne va pas sur le réseau, et le prix pour le remettre d'aplomb d'un coup. */
  get trouble() {
    const all: (GLine | GNode)[] = [...this.s.lines, ...this.s.nodes], broken = all.filter(x => x.broken), hot = all.filter(x => !x.broken && x.load > 1 && !('kind' in x && x.kind !== 'substation'));
    const strong = [...broken.filter(x => x.weak), ...hot].filter(x => this.upgradeOf(x.id)), plain = broken.filter(x => !x.repair && !strong.includes(x)), stuck = hot.filter(x => !strong.includes(x));
    const cost = strong.reduce((a, x) => a + this.upgradeOf(x.id, true)!.cost, 0) + plain.reduce((a, x) => a + this.round(this.repairCost(x) * (1 + this.b.failures.rushMarkup)), 0);
    return { broken, hot, strong, plain, stuck, cost, off: this.districts.filter(d => this.ready(d) && d.shed === 'none' && d.served <= 0) };
  }
  /** Répare tout et renforce ce qui surchauffe, avec des équipes extérieures. */
  fixAll(): Result {
    const t = this.trouble; if (!t.strong.length && !t.plain.length) return { ok: false, reason: 'Rien à réparer pour l\'instant' }; if (this.s.budget < t.cost) return { ok: false, reason: 'Budget insuffisant' };
    for (const x of t.strong) this.upgrade(x.id, true);
    for (const x of t.plain) { const c = this.round(this.repairCost(x) * (1 + this.b.failures.rushMarkup)); this.spend(c); x.repair = 'a' in x ? 1 : 2; }
    this.changed(); return { ok: true, id: 0, cost: t.cost };
  }
  private renew(x: Asset) { x.born = this.s.tick; x.cond = 1; x.broken = false; x.fire = false; x.repair = 0; x.weak = false; }
  private price0(x: GLine | GNode) { return 'a' in x ? this.lineCost(x.len, x.type) * (1 + (x.n - 1) * this.b.network.circuitShare) : x.kind === 'plant' ? this.scaled(this.defOf(x).cost) : x.kind === 'substation' ? this.subCost(x.type) : 0; }
  modernizeCost(id: number) { const x = this.line(id) ?? this.node(id); return x ? this.round(this.price0(x) * this.b.economy.modernizeShare) : 0; }
  modernize(id: number): Result {
    const x = this.line(id) ?? this.node(id), cost = this.modernizeCost(id); if (!x || !cost) return { ok: false, reason: 'Impossible' };
    if (this.s.budget < cost) return { ok: false, reason: 'Budget insuffisant' };
    this.spend(cost); this.renew(x); this.tally('modernize'); this.changed(); return { ok: true, id, cost };
  }
  repairCost(x: GLine | GNode) { const f = this.b.failures; return this.round(this.price0(x) * (f.repairCostShare + (x.fire ? f.fireExtraShare : 0))); }
  repair(id: number, auto = false): Result {
    const x = this.line(id) ?? this.node(id); if (!x || !x.broken || x.repair) return { ok: false, reason: 'Pas de réparation à faire' };
    if (this.teamsBusy >= this.teams) return { ok: false, reason: 'Toutes les équipes sont occupées' };
    const cost = this.round(this.repairCost(x) * (auto ? 1 + this.b.failures.autoRepairMarkup : 1)); if (this.s.budget < cost) return { ok: false, reason: 'Budget insuffisant' };
    const kind = 'a' in x ? 'line' : x.kind === 'plant' ? 'plant' : 'substation';
    this.spend(cost); this.s.last.repairs = cost; x.repair = this.b.failures.repairWeeks[kind]; return { ok: true, id, cost };
  }
  refundOf(x: { cost: number }) { return this.round(x.cost * this.b.economy.demolishRefund); }
  demolish(id: number) {
    const n = this.node(id), l = this.line(id), gone = l ?? n, b0 = this.s.budget, name = gone ? this.nameOf(gone) : '';
    if (n && n.kind !== 'district') {
      this.s.budget += this.refundOf(n); for (const x of this.linesOf(id)) this.s.budget += this.refundOf(x);
      this.s.lines = this.s.lines.filter(x => x.a !== id && x.b !== id); this.s.nodes = this.s.nodes.filter(x => x !== n);
    } else if (l) { this.s.budget += this.refundOf(l); this.s.lines = this.s.lines.filter(x => x !== l); }
    if (this.s.budget !== b0 || l) this.note('chantier', `Démolition : ${name}`, this.fmt(this.s.budget - b0)); this.changed();
  }
  toggleShed(id: number) {
    const n = this.node(id); if (!n || n.kind !== 'district') return;
    n.shed = n.shed === 'none' ? 'player' : 'none'; if (this.s.crisis && n.shed === 'player') n.sat = Math.max(0, n.sat + this.b.crisis.shedSatisfaction); this.changed();
  }
  setTariff(d: number) { const k = this.b.economy.kwhPrice; this.s.tariff = clamp(Math.round((this.s.tariff + d * k.step) * 100) / 100, k.min, k.max); }
  setRd(d: number) { const k = this.b.research.budgetShare; this.s.rdShare = clamp(Math.round((this.s.rdShare + d * k.step) * 1000) / 1000, 0, k.max); }
  private spend(v: number) { this.s.budget -= v; this.s.year.costs += v; }

  // ---------- eau et nucléaire ----------
  releaseWater(id: number): Result { const n = this.node(id), r = this.b.river.release; if (!n || n.release || n.releaseCd) return { ok: false, reason: 'Lâcher indisponible' }; n.release = r.weeks; n.releaseCd = r.cooldownWeeks; this.solve(false); return { ok: true, id, cost: 0 }; }
  private pay(id: number, cost: number, f: (n: GNode) => void): Result { const n = this.node(id); if (!n) return { ok: false, reason: 'Impossible' }; if (this.s.budget < cost) return { ok: false, reason: 'Budget insuffisant' }; this.spend(cost); f(n); this.solve(false); return { ok: true, id, cost }; }
  boost(id: number) { const k = this.b.nuclear.boost; return this.pay(id, this.scaled(k.cost), n => { n.boost = k.weeks; }); }
  emergency(id: number) { const k = this.b.nuclear.emergency; return this.pay(id, this.scaled(k.cost), n => { n.cool = k.weeks; n.boost = 0; if (n.scram > 1) n.scram = 1; }); }
  addTower(id: number) { return this.pay(id, this.scaled(this.b.nuclear.towerCost), n => { n.tower = true; }); }
  /** Débit au droit d'une centrale, après barrages et prélèvements situés en amont. */
  flowAt(r: number, t: number, self = -1) {
    let q = this.s.rivers[r].q;
    for (const n of this.s.nodes) {
      if (n.kind !== 'plant' || n.id === self || !this.ready(n)) continue;
      const d = this.defOf(n); if (!d.damLoss && !d.withdraw) continue;
      const p = this.terrain.river(n.i, n.j); if (p.r !== r || p.t >= t) continue;
      if (d.damLoss) q *= n.release ? this.b.river.release.flow : 1 - d.damLoss * this.effect('damLoss');
      if (d.withdraw && !n.broken && !n.scram) q -= d.withdraw * (n.tower ? 1.4 : 1) * n.eff;
    }
    return Math.max(0, q);
  }
  /** Puissance disponible d'une centrale cette semaine. */
  private available(n: GNode, advance: boolean) {
    const d = this.defOf(n), N = this.b.nuclear; if (!this.ready(n)) return 0;
    if (d.storage) { n.charge = clamp(n.charge ?? 0, 0, this.storeOf(n)); n.eff = n.charge / this.storeOf(n); return n.broken ? 0 : Math.min(d.mw, n.charge); }
    let mw = d.mw * (this.s.play.relief > 0 ? 1 + (this.b.missions.boosters.find(x => x.power)?.power ?? 0) : 1), eff = 1;
    if (d.site === 'river') {
      const p = this.terrain.river(n.i, n.j); n.flow = this.flowAt(p.r, p.t, n.id);
      eff = clamp(n.flow / (d.flowNominal || 1), 0, 1.1) * (n.release ? this.b.river.release.power : 1); mw *= this.effect('hydroMw') * this.mod('hydro');
    } else if (d.flowRequired) {
      const p = this.terrain.river(n.i, n.j), k = n.tower ? N.towerFlow : 1, req = d.flowRequired * k, scr = (d.flowScram ?? 0) * k * (this.has('safeNuclear') ? .7 : 1);
      n.flow = this.flowAt(p.r, p.t, n.id) + (n.cool ? N.emergency.flowBonus : 0);
      eff = n.flow >= req ? 1 : clamp((n.flow - scr) / Math.max(1, req - scr), 0, 1);
      n.temp = Math.round(290 + 38 * (1 - eff) + (n.boost ? 9 : 0) - (n.cool ? 6 : 0));
      if (advance && !n.broken) {
        if (n.scram > 0) { n.scram--; if (!n.scram && (n.flow <= scr * 1.1 || n.temp >= 322)) n.scram = 1; }
        else if (n.refuel > 0) { if (!--n.refuel) n.fuel = 100; }
        else {
          n.fuel = Math.max(0, n.fuel - 100 / N.fuelWeeks * (n.prod > 0 ? 1 : 0)); if (n.fuel <= 0) { n.refuel = N.refuelWeeks; this.emit('info', `${n.name} : arrêt pour recharge du combustible`, n.id); }
          if (n.flow <= scr || n.temp >= 322) { n.scram = N.scramWeeks; n.boost = 0; this.emit('scram', `${n.name} : arrêt d'urgence, eau insuffisante`, n.id); }
          else if (n.boost && eff < .75 && !this.has('safeNuclear') && this.rnd() < N.boost.meltdownPerWeek) { this.meltdown(n); return 0; }
        }
      }
      mw *= this.effect('nuclearMw') * this.mod('nuclear') * (n.boost ? 1 + N.boost.mwShare : 1); if (n.scram || n.refuel) eff = 0;
    } else if (d.variable) { eff = d.variable === 'wind' ? clamp(this.s.wind * this.mod('wind') * this.mapMods.wind, 0, 1) : clamp(this.s.sun * this.light() * this.mod('solar') * this.mapMods.sun, 0, 1); if (d.variable === 'wind') mw *= this.effect('windMw'); }
    else mw *= this.mod('thermal');
    n.eff = eff; return n.broken ? 0 : mw * eff * (1 - Math.min(.25, Math.max(0, this.age(n) - 35) * .008));
  }
  /** Énergie que la batterie peut garder, en MW x semaines. */
  storeOf(n: GNode) { const d = this.defOf(n); return d.mw * (d.storage?.weeks ?? 0); }
  private meltdown(n: GNode) {
    n.broken = true; n.fire = true; n.cond = 0; n.boost = 0; n.scram = 0; for (const d of this.districts) d.sat = Math.max(0, d.sat - 35);
    this.s.year.failures++; this.emit('meltdown', `Accident nucléaire à ${n.name}`, n.id);
  }

  // ---------- tick : 1 semaine ----------
  step() {
    const s = this.s, b = this.b; if (s.outcome === 'bankrupt' || s.crisis || s.pending) return;
    const era = this.era, y0 = this.year; s.tick++; s.last.repairs = 0;
    if (s.fuelDeal && s.tick >= s.fuelDeal.until) { delete s.fuelDeal; if (this.burnsFuel) this.emit('info', 'Contrat de combustible terminé, retour au prix moyen. Tu peux renégocier dans Ville.'); }
    if (this.year > y0) {
      for (const d of [...b.plants, ...b.lineTypes, ...b.substationTypes]) if (d.minYear === this.year && s.techs.includes(d.tech)) this.emit('unlock', `Nouveau : ${d.name}`, undefined, d.id);
      for (const p of b.projects) if (p.year === this.year) this.emit('info', `Nouveau grand projet : ${p.name}`);
      this.closeYear(y0, this.era !== era ? this.era.label : undefined);
    }
    for (const n of s.nodes) if (n.readyTick === s.tick) { this.version++; if (n.kind === 'district') this.emit('town', `${n.name} vient de naître, ses habitants attendent le courant`, n.id); else { this.tally('build'); this.emit('built', `${n.name} : mise en service`, n.id); } }
    for (const n of s.nodes) if (n.growTick && n.growTick <= s.tick) { n.growTick = undefined; n.size = (n.size ?? 0) + 1; if (!n.broken) this.renew(n); this.version++; this.emit('built', `${n.name} passe à ${this.defOf(n).mw} MW`, n.id); }
    for (const l of s.lines) if (l.readyTick === s.tick) this.version++;
    this.surgeTick(); this.weatherTick(); this.repairs(); this.autoCare(); this.wearAndTear(); this.solve(true); this.money(); this.people(); this.towns(); this.fraudTick(); this.playTick();
    if (s.budget < this.debtLimit) { s.outcome = 'bankrupt'; this.emit('bankrupt', 'Faillite'); }
  }
  /** Pointe de consommation : quelques semaines où la réserve compte vraiment. */
  private surgeTick() {
    const P = this.s.play, G = this.b.tension.surge; if (P.surge) { P.surge--; return; }
    if (this.s.tick > 156 && this.totals.capacity > 0 && this.rnd() < G.perYear / this.b.time.weeksPerYear) { P.surge = G.weeks; this.emit('warn', `Pointe de consommation : la demande monte pendant ${G.weeks} semaines`); }
  }
  private weatherTick() {
    const s = this.s, b = this.b, w = this.week / b.time.weeksPerYear * 2 * Math.PI, R = () => this.rnd() * 2 - 1;
    s.rivers.forEach((r, k) => { r.noise = r.noise * .85 + R() * b.river.noise * .55; r.q = Math.max(5, this.terrain.rivers[k].flow * (1 + b.river.seasonAmplitude * Math.cos(w - 12 / 52 * 2 * Math.PI)) * (1 + r.noise) * this.mod('flow')); });
    s.wind = clamp(s.wind + (.48 + .12 * Math.cos(w) - s.wind) * .3 + R() * .13, .12, .95); s.sun = clamp(.52 - .3 * Math.cos(w) + R() * .06, .1, .95);
    if (s.weather && --s.weather.left <= 0) { this.emit('weatherEnd', `${this.weatherDef()?.name ?? 'Météo'} : c'est fini`); s.weather = null; s.lastEvent = s.tick; }
    for (const n of s.nodes) { if (n.release) n.release--; if (n.releaseCd) n.releaseCd--; if (n.boost) n.boost--; if (n.cool) n.cool--; }
    const h = b.history.find(x => !s.past.includes(x.id) && this.yearFloat >= x.year + (x.month - 1) / 12);
    if (h) { s.past.push(h.id); if (this.yearFloat < h.year + 1) { this.startEvent(h); return; } }
    if (s.weather || s.nodes.filter(n => n.broken).length + s.lines.filter(l => l.broken).length >= b.failures.calmBroken || s.tick < 40 || s.tick - s.lastEvent < b.minWeeksBetween * this.lv.calm) return;
    const m = this.month;
    for (const e of b.events) {
      if (!e.months.includes(m)) continue;
      if (this.rnd() < num(e.perYear, this.yearFloat) / (e.months.length * b.time.weeksPerYear / 12)) { this.startEvent(e); break; }
    }
  }
  private startEvent(e: EventDef | HistoryDef) {
    const s = this.s, weeks = Math.round(e.weeks[0] + this.rnd() * (e.weeks[1] - e.weeks[0]));
    s.weather = { id: e.id, left: weeks, total: weeks, mods: [this.evalMods(e.mods)], teams: 0 }; s.lastEvent = s.tick;
    if (!e.minor && e.choices?.length && this.totals.capacity > 0) s.pending = e.id;
    this.emit('weather', e.name);
  }
  private evalMods(m: Record<string, Num>) { const o: Record<string, number> = {}; for (const k in m) if (k[0] !== '_') o[k] = num(m[k], this.yearFloat); return o; }
  /** Choix proposés pour l'événement en attente. */
  get choices(): { c: Choice; cost: number; blocked: string | null }[] {
    return (this.weatherDef(this.s.pending ?? '')?.choices ?? []).map(c => {
      const reactors = this.s.nodes.filter(n => n.kind === 'plant' && this.plantDef(n.type).flowRequired && !n.tower).length;
      const cost = this.scaled(c.cost * (c.give === 'tower' ? Math.max(1, reactors) : 1));
      return { c, cost, blocked: c.needs === 'nuclear' && !reactors ? 'Aucun réacteur à équiper' : cost > 0 && this.s.budget < cost ? 'Budget insuffisant' : null };
    });
  }
  choose(k: number) {
    const x = this.choices[k], w = this.s.weather; if (!x || x.blocked) return; this.note('choix', `${this.weatherDef(this.s.pending ?? '')?.name ?? 'Événement'} : ${x.c.title}`, [x.cost ? this.fmt(-x.cost) : 'Gratuit', x.c.satisfaction ? `satisfaction ${x.c.satisfaction > 0 ? '+' : '−'}${Math.abs(x.c.satisfaction)}` : ''].filter(Boolean).join(', ') + '. ' + x.c.text); this.spend(x.cost); this.tally('choose'); this.s.pending = null;
    if (w && x.c.mods) w.mods.push(this.evalMods(x.c.mods)); if (w && x.c.give === 'teams') w.teams = 2; if (x.c.rp) this.s.rp += x.c.rp;
    if (x.c.give === 'tower') for (const n of this.s.nodes) if (n.kind === 'plant' && this.plantDef(n.type).flowRequired) n.tower = true;
    if (x.c.satisfaction) for (const d of this.districts) d.sat = clamp(d.sat + x.c.satisfaction, 0, 100);
    this.solve(false);
  }

  // ---------- usure, pannes, réparations ----------
  private break_(x: GLine | GNode, fire: boolean) { x.broken = true; x.fire = fire; x.repair = 0; this.s.year.failures++; this.version++; this.emit('break', `${this.nameOf(x)} : ${fire ? 'incendie' : 'panne'}`, 'a' in x ? x.a : x.id); }
  private wearAndTear() {
    const f = this.b.failures, net = this.b.network, W = this.b.time.weeksPerYear, k = this.effect('failure') * this.lv.failures * (this.s.play.mode?.failures ?? 1);
    const roll = (x: GLine | GNode, base: number, weather: number) => {
      if (!this.up(x)) return;
      if (x.load > 1) x.cond = Math.max(this.s.tick - (this.s.lastBurn ?? -99) < net.cascadeWeeks ? .05 : 0, x.cond - net.overloadWearPerWeek * Math.min(1.5, x.load - 1)); else if (x.load < .95 && x.cond < 1) x.cond = Math.min(1, x.cond + net.recoverPerWeek);
      if (x.cond <= 0) { x.cond = 0; x.weak = true; this.s.lastBurn = this.s.tick; this.break_(x, true); return; }
      const age = this.age(x) / f.ageRefYears;
      if (this.rnd() < base / W * (1 + Math.min(6, 3 * age * age)) * weather * (2 - x.cond) * k) this.break_(x, this.rnd() < f.fireChance);
    };
    const wl = this.mod('lineFail'), wp = this.mod('plantFail');
    for (const l of this.s.lines) roll(l, f.basePerYear.line * (.4 + l.len / 8), wl);
    for (const n of this.s.nodes) if (n.kind !== 'district') roll(n, f.basePerYear[n.kind], wp > 1 && this.terrain.river(n.i, n.j).dist > 230 ? 1 : wp);
  }
  private repairs() {
    const all: (GLine | GNode)[] = [...this.s.nodes, ...this.s.lines];
    for (const x of all) if (x.repair > 0 && --x.repair === 0) { x.broken = false; x.fire = false; x.cond = Math.max(x.cond, .7); this.version++; this.emit('repaired', `${this.nameOf(x)} : réparé`, 'a' in x ? x.a : x.id, String(x.id)); }
    if (this.s.autoRepair) for (const x of all) if (x.broken && !x.repair && this.teamsBusy < this.teams) {
      // brûlé par une surcharge : on remet plus gros, sinon la même ligne rebrûle
      const u = x.weak ? this.upgradeOf(x.id, true) : null; if (u && u.cost < this.s.budget * .3) this.upgrade(x.id, true); else this.repair(x.id, true);
    }
  }

  // ---------- argent, habitants ----------
  /** Contrat de combustible en cours ; sans contrat, le prix moyen s'applique. */
  get fuelDeal() { const d = this.s.fuelDeal; return d && d.until > this.s.tick ? d : null; }
  get fuelFactor() { return this.fuelDeal?.factor ?? 1; }
  /** Négocier n'a de sens qu'avec une centrale qui brûle quelque chose. */
  get burnsFuel() { return this.s.nodes.some(n => n.kind === 'plant' && this.ready(n) && this.plantDef(n.type).fuelCostPerMWh > 0); }
  signFuel(factor: number): Result {
    if (this.fuelDeal) return { ok: false, reason: 'Contrat déjà en cours' }; const F = this.b.economy.fuelDeal, f = Math.round(clamp(factor, 1 - F.swing, 1 + F.swing) * 100) / 100, p = Math.round((f - 1) * 100);
    this.s.fuelDeal = { factor: f, until: this.s.tick + F.years * this.b.time.weeksPerYear }; this.note('choix', 'Contrat de combustible', p ? `${p > 0 ? '+' : '−'}${Math.abs(p)} % pendant ${F.years} ans` : `Prix moyen pendant ${F.years} ans`); return { ok: true, id: 0, cost: 0 };
  }
  private money() {
    const s = this.s, b = this.b, inf = this.inflation, L = s.last; let mwh = 0, fuel = 0, maint = s.agents.length * b.fraud.agentWagePerWeek;
    for (const n of s.nodes) {
      if (!this.ready(n)) continue;
      if (n.kind === 'plant') { const d = this.defOf(n); maint += d.maintenancePerWeek * (1 + Math.min(1, this.age(n) / 60)); fuel += n.prod * HOURS * b.economy.loadFactor * d.fuelCostPerMWh * this.fuelFactor * (d.family === 'thermique' ? this.effect('thermalFuel') * this.mod('fuel') : this.effect('nuclearFuel')); }
      else if (n.kind === 'substation') maint += this.subType(n.type).maintenancePerWeek;
      else { mwh += n.served * (1 - n.theft) * HOURS * b.economy.loadFactor; if (this.netOf(n.id).capacity > 0) maint += b.districts.maintenancePerWeek; }
    }
    for (const l of s.lines) if (this.ready(l)) maint += l.len * this.lineType(l.type).maintenancePerCell * l.n * this.effect('lineCost');
    L.revenue = mwh * 1000 * this.price; L.fuel = fuel * inf; L.maintenance = maint * inf; L.overhead = L.revenue * num(b.economy.overheadShare, this.yearFloat); L.research = L.revenue * s.rdShare;
    const free = L.revenue * b.economy.treasuryTax.freeWeeks, over = s.budget - Math.max(free, b.economy.startBudget * inf * 1.5); L.tax = over > 0 ? over * b.economy.treasuryTax.ratePerYear / b.time.weeksPerYear : 0;
    s.budget += L.revenue; this.spend(L.fuel + L.maintenance + L.overhead + L.research + L.tax);
    const pop = this.population, rel = pop ? this.districts.reduce((a, d) => a + (d.served > 0 && this.netOf(d.id).capacity ? d.rel : 0) * d.pop, 0) / pop : 0, r = b.research;
    const gain = (r.basePerYear + r.reliablePerYear * rel * rel + (L.revenue > 0 ? s.rdShare * 100 * r.perYearPerPercent : 0)) * this.effect('rp') / b.time.weeksPerYear;
    s.rp += gain; const Y = s.year; Y.rp += gain; Y.revenue += L.revenue; Y.mwh += mwh; Y.peak = Math.max(Y.peak, this.totals.served);
    if (s.nets.some(n => n.status === 'blackout')) Y.darkWeeks++;
  }
  private people() {
    const b = this.b, cap = num(b.districts.maxPopulation, this.yearFloat) * this.mapMods.popCap, p = b.population, malus = (this.s.tariff - 1) * b.satisfaction.priceSensitivity;
    for (const n of this.s.nodes) {
      if (n.kind !== 'district' || !this.ready(n)) continue;
      const connected = this.netOf(n.id).capacity > 0; let target = Math.max(12, b.satisfaction.unconnected - b.satisfaction.angerPerYear * this.age(n));
      if (connected) { n.rel += ((n.demand > 0 ? n.served / n.demand : 1) - n.rel) / b.satisfaction.reliabilityMemoryWeeks; target = 100 * Math.pow(n.rel, 1.5) * clamp(1 - malus, 0, 1.1); }
      n.sat += (Math.min(100, target) - n.sat) * b.satisfaction.adjustPerWeek;
      let g = !connected ? p.unconnectedGrowthPerWeek : n.served <= 0 ? -p.declinePerWeekWhenDark : p.growthPerWeek * (n.sat - p.minSatisfactionToGrow) / (100 - p.minSatisfactionToGrow);
      if (g > 0) g *= Math.max(0, 1 - n.pop / cap) * this.mod('growth'); n.pop = Math.max(50, n.pop * (1 + g));
    }
  }
  private closeYear(year: number, era?: string) {
    const s = this.s, Y = s.year, pop = this.population, sat = this.satisfaction, m = this.milestones.find(x => x.year === this.year); let milestone: Report['milestone'];
    if (m) { const ok = pop >= m.population && sat >= m.minSatisfaction, subsidy = ok ? this.round(m.subsidyWeeks * this.weeklySales) : 0; s.budget += subsidy; milestone = { ok, m, subsidy }; }
    const G = this.b.grade, D = this.districts.filter(d => this.ready(d)), waiting = D.filter(d => !(this.netOf(d.id)?.capacity > 0)).length / Math.max(1, D.length), T = this.totals, peak = T.capacity ? Y.peak / T.capacity : 1;
    const score = G.sat * clamp((sat - 70) / 30, 0, 1) + G.covered * clamp(1 - waiting * 5, 0, 1) + clamp(G.reliable - 4 * Y.failures - 5 * Y.darkWeeks, 0, G.reliable) + G.reserve * clamp((1 - peak) / .25, 0, 1) + G.money * clamp(((Y.revenue - Y.costs) / Math.max(1, Y.revenue) + .05) / .25, 0, 1);
    const r: Report = { ...Y, year, pop, sat, budget: s.budget, grade: score >= G.A ? 'A' : score >= G.B ? 'B' : score >= G.C ? 'C' : score >= G.D ? 'D' : 'E', milestone, era };
    s.reports.push(r); s.year = this.blankYear(pop, s.budget);
    if (era) this.emit('era', era);
    if (this.year >= this.endYear && !s.done) { s.done = true; s.outcome = 'finished'; this.emit('final', 'Fin du siècle'); }
    else if (m || era || (this.year - this.b.time.startYear) % this.b.report.everyYears === 0) this.emit('report', `Rapport ${year}`);
  }

  // ---------- recherche ----------
  research(id: string): Result {
    const t = this.b.techs.find(x => x.id === id); if (!t || this.techState(t) !== 'ready') return { ok: false, reason: 'Pas encore disponible' };
    this.s.rp -= t.cost; this.s.techs.push(id); this.effects(); this.solve(false); this.tally('tech'); this.note('recherche', t.name, `−${t.cost} RP`); this.emit('tech', `${t.name} : recherche terminée`, undefined, t.id); return { ok: true, id: 0, cost: t.cost };
  }
  get fundPrice() { return this.scaled(this.b.research.fundPrice); }
  buyRP(): Result { const c = this.fundPrice; if (this.s.devFund < c) return { ok: false, reason: 'Fonds de développement insuffisant' }; this.s.devFund -= c; this.s.rp++; return { ok: true, id: 0, cost: c }; }

  // ---------- fraude ----------
  private fraudTick() {
    const s = this.s, F = this.b.fraud; if (this.year < F.startYear) return;
    for (const d of this.districts) {
      if (d.served <= 0 || s.thieves.some(t => t.node === d.id)) continue;
      const p = F.perYearPerDistrict * this.lv.fraud * Math.max(.2, 1 + (s.tariff - 1) * F.priceEffect) * (1.6 - d.sat / 100) / this.b.time.weeksPerYear;
      if (this.rnd() < p) { s.thieves.push({ id: s.nextId++, node: d.id, share: F.share[0] + this.rnd() * (F.share[1] - F.share[0]), since: s.tick, found: false, cooldown: 0, stolen: 0 }); if (this.has('fraudSense')) this.emit('fraudClue', `Écart de consommation à ${d.name}`, d.id); }
    }
    for (const t of s.thieves) { const d = this.node(t.node); if (!d) continue; t.stolen += d.served * d.theft * HOURS * this.b.economy.loadFactor; if (t.cooldown) t.cooldown--; if (s.tick - t.since === 26 && !t.found) this.emit('fraudClue', `Écart de consommation à ${d.name}`, d.id); }
    for (const a of s.agents) {
      if (a.node === null) continue; const t = s.thieves.find(x => x.node === a.node), d = this.node(a.node); if (!d) { a.node = null; continue; }
      if (t?.cooldown || t?.found) continue;
      if (++a.weeks >= F.searchWeeks) { if (t) { t.found = true; this.emit('fraudFound', `Voleur localisé à ${d.name}`, d.id); } else { a.node = null; this.emit('fraudNone', `Aucun voleur à ${d.name}, l'agent revient`, d.id); } a.weeks = 0; }
    }
  }
  /** Écart mesuré entre énergie livrée et facturée, avec un léger bruit de mesure. */
  gap(d: GNode) { return d.theft + (Math.sin(d.id * 12.9 + Math.floor(this.s.tick / 6)) + 1) * .008; }
  assignAgent(node: number): Result {
    const has = this.s.agents.find(a => a.node === node); if (has) { has.node = null; has.weeks = 0; return { ok: true, id: node, cost: 0 }; }
    const a = this.s.agents.find(x => x.node === null); if (!a) return { ok: false, reason: 'Aucun agent libre' }; a.node = node; a.weeks = 0; return { ok: true, id: node, cost: 0 };
  }
  get agentCost() { return this.scaled(this.b.fraud.agentCost); }
  hireAgent(): Result { if (this.s.agents.length >= this.b.fraud.maxAgents) return { ok: false, reason: 'Équipe complète' }; if (this.s.budget < this.agentCost) return { ok: false, reason: 'Budget insuffisant' }; const c = this.agentCost; this.spend(c); this.s.agents.push({ id: this.s.agents.length + 1, node: null, weeks: 0 }); return { ok: true, id: 0, cost: c }; }
  /** Fin de la traque. Gain = énergie récupérée + amende, versé au fonds de développement. */
  hunt(node: number, caught: boolean): number {
    const s = this.s, t = s.thieves.find(x => x.node === node), d = this.node(node); if (!t || !d) return 0;
    for (const a of s.agents) if (a.node === node) { a.node = null; a.weeks = 0; }
    if (!caught) { t.found = false; t.cooldown = 12; return 0; }
    const weekly = d.demand * d.theft * HOURS * this.b.economy.loadFactor * 1000 * this.price, gain = this.round(t.stolen * 1000 * this.price + weekly * this.b.fraud.fineWeeks);
    s.devFund += gain; s.rp += this.b.fraud.rp; s.year.frauds++; this.tally('thief'); s.year.fines += gain; s.thieves = s.thieves.filter(x => x !== t); this.solve(false); return gain;
  }

  // ---------- missions, série, coups de pouce, journal ----------
  private newPlay(): Play { return { stars: 0, turn: 0, goals: [], streak: 0, best: 0, step: 0, boosters: Object.fromEntries(this.b.missions.boosters.map(x => [x.id, x.start])), relief: 0, seen: [], log: [], count: {} }; }
  /** Début de partie ou ancienne sauvegarde : ce qui est déjà débloqué n'est pas une nouveauté. */
  private startPlay(old: boolean) { const P = this.s.play; P.seen = this.novelties(); if (!old) P.seen = P.seen.filter(x => x[0] !== 't'); this.fillGoals(); }
  private tally(k: string) { const c = this.s.play.count; c[k] = (c[k] ?? 0) + 1; }
  private fmt(v: number) { const a = Math.abs(v), c = this.b.economy.currency; return `${v < 0 ? '−' : '+'}${a >= 1e6 ? (a / 1e6).toFixed(2).replace('.', ',') + ' M' : Math.round(a).toString().replace(/\B(?=(\d{3})+$)/g, '\u00a0')}\u00a0${c}`; }
  private note(kind: LogEntry['kind'], title: string, text: string) { const L = this.s.play.log; L.push({ tick: this.s.tick, kind, title, text }); if (L.length > 80) L.splice(0, L.length - 80); }
  missionDef(k: string): MissionDef { return this.b.missions.list.find(x => x.id === k) ?? this.b.missions.list[0]; }
  private gauge(k: string): number {
    const c = this.s.play.count, on = () => this.districts.filter(d => this.ready(d) && this.netOf(d.id)?.capacity > 0);
    switch (k) { case 'linked': return on().length; case 'served': return on().reduce((a, d) => a + d.pop, 0); case 'capacity': return this.totals.capacity; case 'sat': return this.satisfaction; case 'calm': return this.s.play.streak; default: return c[k] ?? 0; }
  }
  /** Avancement d'une mission : fait et à faire. */
  goalState(g: Goal) { const d = this.missionDef(g.kind), v = this.gauge(g.kind), now = d.grow || d.step ? v : g.kind === 'calm' ? Math.min(v, this.s.tick - g.since) : v - g.base; return { now: g.done ? g.target : clamp(now, 0, g.target), target: g.target }; }
  goalText(g: Goal) { const d = this.missionDef(g.kind), n = g.target; return (n === 1 && d.one ? d.one : d.many).replace('{n}', n >= 1000 ? n.toString().replace(/\B(?=(\d{3})+$)/g, '\u00a0') : String(n).replace('.', ',')); }
  goalReward(g: Goal) { const d = this.missionDef(g.kind); return { money: this.round(d.weeks * this.weeklySales), rp: d.rp }; }
  private nice(v: number) { const m = Math.pow(10, Math.max(v < 10 ? -1 : 0, Math.floor(Math.log10(Math.max(.1, v))) - 1)); return Math.round(Math.ceil(v / m - 1e-9) * m * 10) / 10; }
  private fillGoals(skip = '') {
    const P = this.s.play, M = this.b.missions, L = M.list;
    for (let q = 0; P.goals.length < M.slots && q < L.length * 2; q++) {
      const k = P.turn++, d = L[k % L.length], v = this.gauge(d.id); if (d.id === skip || this.year < d.minYear || P.goals.some(g => g.kind === d.id)) continue;
      if (d.id === 'hub' && !this.bestSub) continue; if (d.id === 'thief' && this.year < this.b.fraud.startYear) continue; if (d.id === 'tech' && this.s.techs.length >= this.b.techs.length) continue; if (d.id === 'sat' && v > 84) continue;
      if (d.id === 'choose' && !this.s.nets.some(n => n.capacity > 0)) continue;
      if (d.id === 'modernize' && this.assets().filter(x => this.isOld(x)).length < 2) continue;
      if (d.id === 'upgrade' && !this.s.lines.some(l => l.load > .6)) continue;
      if (d.id === 'project' && !this.projects.some(x => !x.done && x.cost < Math.max(this.s.budget * 1.5, 1))) continue;
      if (d.id === 'linked' && this.districts.length >= num(this.b.districts.maxCount, this.b.time.endYear) && this.districts.every(x => this.netOf(x.id)?.capacity > 0)) continue;
      const lap = Math.floor(k / L.length), target = d.step ? Math.min(90, Math.max(50, (Math.floor(v / d.step) + 1) * d.step)) : d.grow ? this.nice(Math.max(d.id === 'served' ? 2500 : 1, v * d.grow)) : (d.n ?? [1])[Math.min(lap, (d.n ?? [1]).length - 1)];
      P.goals.push({ id: k, kind: d.id, target, base: v, since: this.s.tick, done: false });
    }
  }
  get rank() { const R = this.b.missions.ranks, st = this.s.play.stars; let k = 0; R.forEach((r, i) => { if (st >= r.stars) k = i; }); return { k, name: R[k].name, from: R[k].stars, next: R[k + 1]?.stars ?? null, nextName: R[k + 1]?.name ?? '' }; }
  private playTick() {
    const P = this.s.play, T = this.totals; if (P.relief > 0) P.relief--;
    if (T.served > 0) {
      if (this.s.nets.some(n => n.status === 'deficit' || n.status === 'blackout')) { if (P.streak >= 26) this.emit('streakEnd', `Série terminée : ${P.streak} semaines sans coupure`); P.streak = P.step = 0; }
      else { P.streak++; P.best = Math.max(P.best, P.streak); if (T.demand < T.capacity * .8) this.tally('reserve'); }
      const S = this.b.missions.streak; if (P.streak >= (S.steps[P.step] ?? Infinity)) {
        // une ancienne sauvegarde peut avoir plusieurs paliers de retard : une seule récompense
        while (P.streak >= (S.steps[P.step] ?? Infinity)) P.step++; for (const d of this.districts) d.sat = Math.min(100, d.sat + S.satisfaction);
        let gift = ''; if (P.streak >= S.boosterFrom) { const B = this.b.missions.boosters, x = B[P.step % B.length]; P.boosters[x.id] = (P.boosters[x.id] ?? 0) + 1; gift = `, +1 ${x.name}`; }
        this.emit('streak', `${P.streak} semaines sans coupure, satisfaction +${S.satisfaction}${gift}`); }
    }
    for (const g of P.goals) if (!g.done) { const s = this.goalState(g); if (s.now >= s.target) { g.done = true; this.emit('goal', this.goalText(g)); } }
    const late = P.goals.find(g => !g.done && this.s.tick - g.since > this.b.missions.expireWeeks); if (late) this.swapGoal(late.id);
    if (P.goals.length < this.b.missions.slots) this.fillGoals();
  }
  /** Ramasse la récompense d'une mission terminée. */
  claim(id: number): { money: number; rp: number; booster: BoosterDef | null; rank: string } | null {
    const P = this.s.play, g = P.goals.find(x => x.id === id); if (!g?.done) return null; const r = this.goalReward(g), k0 = this.rank.k; let booster: BoosterDef | null = null;
    this.s.budget += r.money; this.s.year.revenue += r.money; this.s.rp += r.rp; P.stars++; P.goals = P.goals.filter(x => x !== g);
    if (this.rank.k > k0) { const B = this.b.missions.boosters; booster = B[(this.rank.k - 1) % B.length]; P.boosters[booster.id] = (P.boosters[booster.id] ?? 0) + 1; this.emit('rank', this.rank.name); }
    this.fillGoals(g.kind); return { ...r, booster, rank: this.rank.name };
  }
  swapGoal(id: number) { const P = this.s.play, g = P.goals.find(x => x.id === id); if (!g || g.done) return; P.goals = P.goals.filter(x => x !== g); this.fillGoals(g.kind); }
  /** Achat en boutique. Les pièces sont comptées ailleurs : ici, seulement l'effet dans la partie. */
  canBuy(id: string): Result {
    const it = this.b.shop.items.find(x => x.id === id), P = this.s.play; if (!it) return { ok: false, reason: 'Article inconnu' };
    if (P.mode?.kind === 'daily') return { ok: false, reason: 'Fermée pendant le défi du jour' };
    if ((P.bought?.[id] ?? 0) >= it.perGame) return { ok: false, reason: 'Limite atteinte pour cette partie' };
    if (!it.chance && this.s.outcome !== 'playing') return { ok: false, reason: 'Partie terminée' };
    return { ok: true, id: 0, cost: it.price };
  }
  buy(id: string): Result {
    const r = this.canBuy(id), it = this.b.shop.items.find(x => x.id === id), P = this.s.play; if (!r.ok || !it) return r;
    if (it.booster) { const B = this.b.missions.boosters, d = B[(P.bought?.[id] ?? 0) % B.length]; P.boosters[d.id] = (P.boosters[d.id] ?? 0) + 1; }
    else if (it.rp) this.s.rp += it.rp; else if (it.weeks) this.s.budget += this.round(it.weeks * this.weeklySales);
    (P.bought ??= {})[id] = (P.bought[id] ?? 0) + 1; this.note('coup', `Boutique : ${it.name}`, it.text); this.changed(); return r;
  }
  useBooster(id: string): Result {
    const P = this.s.play, d = this.b.missions.boosters.find(x => x.id === id); if (!d || !(P.boosters[id] > 0)) return { ok: false, reason: 'Aucun en réserve. Gagne un grade pour en recevoir.' };
    if (d.power) { if (P.relief > 0) return { ok: false, reason: 'Déjà en marche' }; P.relief = d.weeks ?? 8; }
    else if (d.satisfaction) for (const n of this.districts) n.sat = Math.min(100, n.sat + d.satisfaction);
    else { const all = [...this.s.lines, ...this.s.nodes].filter(x => x.broken); if (!all.length || this.s.crisis) return { ok: false, reason: 'Aucune panne à réparer' }; for (const x of all) { x.broken = false; x.fire = false; x.repair = 0; x.cond = Math.max(x.cond, .8); } }
    P.boosters[id]--; this.note('coup', `Coup de pouce : ${d.name}`, d.text); this.changed(); return { ok: true, id: 0, cost: 0 };
  }
  /** Tout ce qui est ouvert au joueur : centrales, postes, recherches possibles, services. */
  novelties(): string[] {
    const b = this.b, open = (d: { tech: string; minYear: number }) => this.unlocked(d);
    return [...b.plants.filter(open).map(d => 'p:' + d.id), ...b.substationTypes.filter(open).map(d => 's:' + d.id), ...b.techs.filter(t => ['ready', 'done'].includes(this.techState(t))).map(t => 't:' + t.id), ...(this.year >= b.fraud.startYear ? ['f:fraude'] : [])];
  }
  /** Nouveautés pas encore regardées. */
  get fresh() { const S = new Set(this.s.play.seen); return this.novelties().filter(x => !S.has(x) && !(x[0] === 't' && this.s.techs.includes(x.slice(2)))); }
  see(ids: string[]) { const P = this.s.play; for (const x of ids) if (!P.seen.includes(x)) P.seen.push(x); }

  // ---------- mode crise ----------
  private startCrisis(nodes: GNode[]) {
    const s = this.s, C = this.b.crisis, ids = new Set(nodes.map(n => n.id)), pool: (GLine | GNode)[] = [...s.lines.filter(l => ids.has(l.a) && this.up(l)), ...nodes.filter(n => n.kind === 'substation' && this.up(n))];
    const k = Math.min(pool.length, C.faults[0] + Math.floor(this.rnd() * (C.faults[1] - C.faults[0] + 1))), faults = [];
    for (let q = 0; q < k; q++) { const x = pool.splice(Math.floor(this.rnd() * pool.length), 1)[0]; x.broken = true; x.fire = true; x.repair = 0; s.year.failures++; faults.push({ id: x.id, name: this.nameOf(x), cost: this.repairCost(x), left: 0, done: false }); }
    const need = nodes.reduce((a, n) => a + n.demand, 0); this.version++; s.lastCrisis = s.tick;
    s.crisis = { nodes: [...ids], left: C.seconds, total: C.seconds, gauge: 5, importing: false, importMW: Math.max(.5, Math.round(need * C.importShare * 10) / 10), faults, supply: 0, need: 0 };
    this.crisisBalance(); this.emit('crisis', 'Mode crise');
  }
  private crisisBalance() { const c = this.s.crisis!; c.supply = c.importing ? c.importMW : 0; c.need = 0; for (const id of c.nodes) { const n = this.node(id); if (!n) continue; if (n.kind === 'plant') c.supply += n.avail; else if (n.shed === 'none') c.need += n.demand; } }
  /** Coût d'une seconde d'import. */
  get importCost() { const c = this.s.crisis; return c ? this.round(c.importMW * HOURS * this.b.economy.loadFactor * 1000 * this.refPrice * this.b.crisis.importPriceFactor / this.b.crisis.seconds) : 0; }
  crisisImport(on: boolean) { if (this.s.crisis) { this.s.crisis.importing = on; this.crisisBalance(); } }
  crisisRepair(id: number): Result {
    const c = this.s.crisis, f = c?.faults.find(x => x.id === id); if (!c || !f || f.done || f.left) return { ok: false, reason: 'Déjà en cours' };
    if (c.faults.filter(x => x.left > 0).length >= this.teams) return { ok: false, reason: 'Toutes les équipes sont occupées' }; if (this.s.budget < f.cost) return { ok: false, reason: 'Budget insuffisant' };
    this.spend(f.cost); f.left = this.b.crisis.repairSeconds; return { ok: true, id, cost: f.cost };
  }
  /** Vitesse de rétablissement, en points par seconde. */
  get gaugeRate() { const c = this.s.crisis; if (!c) return 0; const r = c.need ? c.supply / c.need : 0, open = c.faults.filter(f => !f.done).length, C = this.b.crisis; return r >= 1 ? C.gaugePerSecond * Math.max(.2, 1 - open * C.faultPenalty) : r > .85 ? .3 : -.7; }
  /** Avance la crise de dt secondes réelles. Le calendrier est figé pendant ce temps. */
  crisisStep(dt: number) {
    const c = this.s.crisis; if (!c) return; this.crisisBalance(); c.left -= dt; if (c.importing) this.spend(this.importCost * dt);
    for (const f of c.faults) if (f.left > 0 && (f.left -= dt) <= 0) { f.left = 0; f.done = true; const x = this.line(f.id) ?? this.node(f.id); if (x) { x.broken = false; x.fire = false; x.cond = .8; this.version++; } }
    c.gauge = clamp(c.gauge + this.gaugeRate * dt, 0, 100); if (c.gauge >= 100) this.endCrisis(true); else if (c.left <= 0) this.endCrisis(false);
  }
  endCrisis(won: boolean) {
    const c = this.s.crisis; if (!c) return; const C = this.b.crisis; this.s.crisis = null;
    for (const id of c.nodes) { const n = this.node(id); if (!n) continue; n.deficit = 0; n.dark = won ? 0 : this.b.blackout.durationWeeks; if (n.kind === 'district') { n.sat = clamp(n.sat + (won ? C.winSatisfaction : C.failSatisfaction), 0, 100); if (n.shed === 'player') n.shed = 'auto'; } }
    if (won) this.tally('crisisWon'); this.note('crise', won ? 'Crise surmontée' : 'Crise perdue', won ? 'Réseau rétabli à temps' : `Coupure de ${this.b.blackout.durationWeeks} semaines`); this.version++; this.solve(false); this.emit(won ? 'crisisWon' : 'crisisLost', won ? 'Réseau rétabli' : 'Blackout total');
  }

  // ---------- réseau ----------
  private changed() { this.version++; this.index(); this.solve(false); }
  season() {
    const y = this.yearFloat, x = 2 * Math.PI * (this.s.tick % this.b.time.weeksPerYear) / this.b.time.weeksPerYear, c = Math.cos(x), D = this.b.demand;
    return (1 + num(D.winterPeak, y) * Math.max(0, c) + num(D.summerPeak, y) * Math.max(0, -c)) * (1 + num(D.dataCenters, y)) * this.effect('demand') * this.mod('demand')
      * num(this.b.tension.demand, y) * this.projectDemand * (this.s.play.surge ? this.b.tension.surge.demand : 1);
  }
  private solve(advance: boolean) {
    const s = this.s, b = this.b.blackout, y = this.yearFloat, kw = num(this.b.demand.kwPerCapita, y) * this.season();
    const before = new Map<number, NetStatus>(); for (const net of s.nets) for (const id of net.nodes) before.set(id, net.status);
    for (const n of s.nodes) {
      n.served = 0; if (n.kind !== 'district') n.load = 0; else { const t = s.thieves.find(q => q.node === n.id); n.demand = this.ready(n) ? n.pop / 1000 * kw / (1 - (t?.share ?? 0)) : 0; n.theft = t?.share ?? 0; }
      if (n.kind === 'plant') n.avail = this.available(n, advance); n.prod = 0;
    }
    for (const l of s.lines) { l.flow = 0; l.load = 0; }
    let crisis: GNode[] | null = null; const inCrisis = new Set(s.crisis?.nodes ?? []);
    s.nets = this.components().map(nodes => {
      const plants = nodes.filter(n => n.kind === 'plant' && this.ready(n)), homes = nodes.filter(n => n.kind === 'district' && this.ready(n)), bats = plants.filter(n => this.plantDef(n.type).storage), gens = plants.length - bats.length;
      // base : centrales seules. firm : ce sur quoi on peut compter quelques semaines, pour ne pas rebrancher sur une batterie presque vide.
      const capacity = plants.reduce((a, n) => a + n.avail, 0), base = capacity - bats.reduce((a, n) => a + n.avail, 0), firm = base + bats.reduce((a, n) => a + Math.min(n.avail, (n.charge ?? 0) / 4), 0);
      let deficit = Math.max(0, ...nodes.map(n => n.deficit)), dark = Math.max(0, ...nodes.map(n => n.dark)), status: NetStatus;
      const sum = () => homes.reduce((a, n) => a + (n.shed === 'none' ? n.demand : 0), 0), asc = (f: Shed) => homes.filter(n => n.shed === f).sort((p, q) => p.demand - q.demand);
      if (nodes.some(n => inCrisis.has(n.id))) status = 'blackout';
      else if (capacity <= 0 && !gens) { deficit = dark = 0; for (const n of homes) if (n.shed === 'auto') n.shed = 'none'; status = homes.length ? 'unpowered' : 'idle'; }
      else {
        if (dark > 0 && advance && --dark === 0) {
          let load = 0, cut = 0; for (const n of asc('none')) if (load + n.demand <= firm * b.reconnectLoad) load += n.demand; else { n.shed = 'auto'; cut++; }
          deficit = 0; this.emit('restored', cut ? `Courant rétabli, ${cut} quartier${cut > 1 ? 's' : ''} encore délesté${cut > 1 ? 's' : ''}` : 'Courant rétabli', homes[0]?.id);
        }
        if (dark > 0) status = 'blackout';
        else {
          for (const n of asc('auto')) if (sum() + n.demand <= firm * b.reconnectLoad) { n.shed = 'none'; if (advance) this.emit('reconnected', `${n.name} : courant rétabli`, n.id); }
          const demand = sum();
          if (demand > capacity + 1e-9) {
            if (advance) deficit++; status = 'deficit';
            if (deficit > b.graceWeeks) {
              dark = b.durationWeeks; deficit = 0; status = 'blackout'; s.blackouts++; s.year.blackouts++;
              const share = homes.reduce((a, n) => a + n.pop, 0) / Math.max(1, this.population), C = this.b.crisis;
              if (share >= C.minPopShare && this.year >= C.startYear && s.tick - s.lastCrisis >= C.minWeeksBetween) crisis = nodes; else this.emit('blackout', 'Blackout', homes.find(n => n.shed === 'none')?.id);
            }
          } else { deficit = 0; status = homes.length ? (demand > capacity * b.warnLoad || (demand > base && bats.reduce((a, n) => a + (n.charge ?? 0), 0) < 3 * (demand - base)) ? 'warn' : 'ok') : 'idle'; }
        }
      }
      for (const n of nodes) { n.deficit = deficit; n.dark = dark; }
      const demand = sum(), served = status === 'blackout' || status === 'unpowered' ? 0 : Math.min(demand, capacity), ratio = demand > 0 ? served / demand : 0;
      for (const n of homes) n.served = n.shed === 'none' ? n.demand * ratio : 0;
      // Ordre d'appel : les centrales sans combustible d'abord.
      // Les batteries passent en dernier : elles comblent le manque, et se chargent avec ce que les centrales ont en trop.
      const room = (n: GNode) => n.broken ? 0 : Math.min(this.defOf(n).mw, Math.max(0, this.storeOf(n) - (n.charge ?? 0)) / this.plantDef(n.type).storage!.efficiency), space = bats.reduce((a, n) => a + room(n), 0), extra = status === 'blackout' ? 0 : Math.min(space, Math.max(0, base - served));
      const order = [...plants].sort((p, q) => +!!this.plantDef(p.type).storage - +!!this.plantDef(q.type).storage || this.plantDef(p.type).fuelCostPerMWh - this.plantDef(q.type).fuelCostPerMWh || p.id - q.id);
      // La charge ralentit d'elle-même si elle devait surcharger une ligne ou un poste : on compare au réseau sans elle.
      const calm = new Map<number, number>(), heavy = (x: GLine | GNode) => x.load > Math.max(.9, (calm.get(x.id) ?? 0) + .005);
      for (const [go, part] of (extra > 1e-6 ? [[0, 0], [1, 1], [2, .5], [3, .2], [4, 0]] : [[4, 0]])) {
      const fill = extra * part; for (const n of bats) n.served = space > 0 ? fill * room(n) / space : 0;
      let left = served + fill; for (const n of order) { n.prod = Math.min(n.avail, left); left -= n.prod; n.load = n.avail ? n.prod / n.avail : 0; }
      if (served + fill > 0) {
        const ids = new Set(nodes.map(n => n.id)), lines = s.lines.filter(l => ids.has(l.a) && this.up(l) && this.live(l)); solveFlows(nodes, lines, l => this.lineType(l.type).y * l.n);
        const thru = new Map<number, number>(); for (const l of lines) { l.load = Math.abs(l.flow) / this.capacityOf(l); thru.set(l.a, (thru.get(l.a) ?? 0) + Math.abs(l.flow)); thru.set(l.b, (thru.get(l.b) ?? 0) + Math.abs(l.flow)); }
        for (const n of nodes) if (n.kind === 'substation') n.load = (thru.get(n.id) ?? 0) / 2 / this.subType(n.type).throughputMW;
        if (!go) { for (const x of [...lines, ...nodes]) calm.set(x.id, x.load); continue; }
        if (part && (lines.some(heavy) || nodes.some(n => n.kind === 'substation' && heavy(n)))) continue;
      } else if (!go) continue;
      break; }
      if (advance) for (const n of bats) n.charge = clamp((n.charge ?? 0) + n.served * this.plantDef(n.type).storage!.efficiency - n.prod, 0, this.storeOf(n));
      const net: Net = { id: Math.min(...nodes.map(n => n.id)), nodes: nodes.map(n => n.id), capacity, demand, served, load: capacity ? demand / capacity : demand ? 9.99 : 0, status, weeksLeft: dark || (status === 'deficit' ? b.graceWeeks - deficit + 1 : 0) };
      if (advance) { const anchor = (plants[0] ?? nodes[0]).id, prev = before.get(anchor); if (status === 'deficit' && prev !== 'deficit') this.emit('deficit', 'Déficit de production', anchor); if (status === 'warn' && prev === 'ok') this.emit('warn', `Réserve faible : ${Math.round(net.load * 100)} % de charge`, anchor); }
      return net;
    });
    this.netByNode.clear(); for (const n of s.nets) for (const id of n.nodes) this.netByNode.set(id, n);
    if (crisis) this.startCrisis(crisis);
  }
  /** Une ligne conduit si ses deux bouts tiennent (un poste en panne coupe ses lignes). */
  private live(l: GLine) { const ok = (id: number) => { const n = this.node(id); return !!n && this.ready(n) && !(n.kind === 'substation' && n.broken); }; return ok(l.a) && ok(l.b); }
  private components(): GNode[][] {
    const adj = new Map<number, number[]>(); for (const n of this.s.nodes) adj.set(n.id, []);
    for (const l of this.s.lines) if (this.up(l) && this.live(l)) { adj.get(l.a)!.push(l.b); adj.get(l.b)!.push(l.a); }
    const seen = new Set<number>(), out: GNode[][] = [];
    for (const n of this.s.nodes) { if (seen.has(n.id)) continue; const comp: GNode[] = [], stack = [n.id]; seen.add(n.id); while (stack.length) { const id = stack.pop()!; comp.push(this.node(id)!); for (const k of adj.get(id)!) if (!seen.has(k)) { seen.add(k); stack.push(k); } } out.push(comp); }
    return out;
  }
  /** Un même avertissement ne se répète pas sans arrêt : délai minimal par type et par ouvrage, en semaines. */
  private said = new Map<string, number>();
  private emit(type: EvType, text: string, node?: number, ref?: string) {
    const gap = ({ warn: 78, deficit: 26, scram: 40, reconnected: 26, fraudFound: 26, fraudClue: 52 } as Partial<Record<EvType, number>>)[type];
    if (gap) { const k = type + (node ?? ''), t = this.said.get(k); if (t !== undefined && this.s.tick - t < gap) return; this.said.set(k, this.s.tick); }
    this.events.push({ tick: this.s.tick, type, text, node, ref }); }
  private mkNode(kind: Kind, type: string, name: string, i: number, j: number, readyTick: number, cost: number): GNode {
    return { id: this.s.nextId++, kind, type, name, i, j, readyTick, born: readyTick, cost, cond: 1, broken: false, fire: false, repair: 0, load: 0, prod: 0, avail: 0, pop: kind === 'district' ? this.b.districts.startPopulation : 0, sat: this.b.satisfaction.start, rel: 1, demand: 0, served: 0, shed: 'none', theft: 0, deficit: 0, dark: 0, eff: 1, fuel: 100, scram: 0, boost: 0, cool: 0, release: 0, releaseCd: 0, tower: false, flow: 0, temp: 290, refuel: 0 };
  }
}
