// Contrôleur : relie simulation, carte et interface, gère temps et sauvegardes. Aucun calcul de jeu ici.
import { Balance, GameEvent, Mode as Game, SAVE_VERSION, Sim, State } from './sim';
import { mapDef, setMap, startDistricts, terrain } from './world';
import { album, century, hash, unlock } from './meta';
import { earn } from './wallet';

export type Place = 'plant' | 'substation';
export type Mode = { t: 'idle' } | { t: 'place'; kind: Place; type: string; i: number; j: number; /** ouvrage déjà posé que l'on déplace */ move?: number; /** sens choisi à la main */ rot?: number } | { t: 'line'; a: number | null; b: number | null };
export interface SaveInfo { slot: string; year: number; pop: number; date: string }
export interface Best { score: number; year: number; pop: number; date: string }
export interface ScoreResult { parts: Sim['score']; level: string; isNew: boolean; best: number }
const RECORDS = 'courant.records', POINTS = 'courant.points';
interface Point { gid: number; year: number; state: State }
interface Prefs { remind: boolean; sound: boolean; volume: number; music: boolean; musicVol: number; lively: boolean; autoSlow: boolean; debug: boolean; level: string; tuto: boolean; mini: boolean }
const KEY = 'courant.save.', SLOTS = ['auto', '1', '2', '3'];
const store = { get(k: string) { try { return localStorage.getItem(k); } catch { return null; } }, set(k: string, v: string) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };

export class App {
  sim!: Sim;
  speed = 0; lastSpeed = 1; // 0 = pause, sinon 1..3
  mode: Mode = { t: 'idle' };
  selected: number | null = null;
  network = false; // vue réseau (écran 5)
  started = false; busy = false; // busy : une fenêtre bloque le temps
  prefs: Prefs = { remind: false, sound: true, volume: .7, music: true, musicVol: .55, lively: !matchMedia('(prefers-reduced-motion: reduce)').matches, autoSlow: true, debug: false, level: 'normal', tuto: false, mini: false };
  acc = 0; private lastSave = 0; private pointYear = 0;
  onEvent: (e: GameEvent) => void = () => {};
  onReset: () => void = () => {};
  /** La carte a changé : le décor doit être redessiné. */
  onMap: () => void = () => {};
  /** Un succès vient d'être gagné. */
  onTrophy: (name: string) => void = () => {};
  private checkTick = 0;
  /** Un événement ramène le jeu en vitesse normale. Une partie en pause reste en pause. */
  calmDown() { if (this.prefs.autoSlow && this.speed > 1) { this.setSpeed(1); return true; } return false; }
  constructor(public balance: Balance) {
    try { Object.assign(this.prefs, JSON.parse(store.get('courant.prefs') ?? '{}')); } catch { /* préférences illisibles */ }
    this.reset();
  }
  savePrefs() { store.set('courant.prefs', JSON.stringify(this.prefs)); }
  reset(b?: Balance, saved?: State, level = this.prefs.level, game?: Game) {
    if (b) this.balance = b;
    const mode = saved ? saved.play?.mode : game ?? century(this.balance, { id: 'vallee' }), spec = mode?.map ?? { id: 'vallee' }, changed = setMap(spec);
    if (changed) this.onMap();
    // le défi du jour tire son hasard de la date : tout le monde joue la même partie
    const seed = mode?.kind === 'daily' ? hash('hasard ' + mode.id) : (Date.now() % 1e9) | 0;
    this.sim = new Sim(this.balance, terrain, startDistricts(mode?.districts), saved, seed, level, saved ? undefined : mode);
    if (spec.id === 'hasard') this.sim.randomMods = mapDef(spec);
    this.checkTick = this.sim.s.tick;
    const P = this.sim.s.play; P.gid ??= Date.now(); P.easy ??= Math.max(0, this.balance.levels.findIndex(l => l.id === this.sim.s.level));
    this.pointYear = 0;
    this.speed = 0; this.lastSpeed = 1; this.mode = { t: 'idle' }; this.selected = null; this.network = false; this.acc = 0; this.lastSave = this.sim.s.tick; this.busy = false;
    this.onReset();
  }
  setSpeed(n: number) { if (n) this.lastSpeed = n; this.speed = n; this.acc = 0; }
  togglePause() { this.setSpeed(this.speed ? 0 : this.lastSpeed); }
  /** Pas de temps fixe : le nombre de semaines dépend du temps écoulé, jamais du nombre d'images. */
  advance(ms: number) {
    const s = this.sim.s;
    if (this.started && !this.busy) {
      if (s.crisis) { if (this.speed) this.sim.crisisStep(Math.min(ms, 250) / 1000); }
      else if (this.speed) {
        this.acc += Math.min(ms, 250) / 1000 * this.balance.time.ticksPerSecond[this.speed - 1];
        while (this.acc >= 1 && this.speed && !s.crisis && !s.pending && !this.busy) { this.acc--; this.sim.step(); this.drain(); }
      }
    }
    this.drain();
    if (this.started && s.tick - this.checkTick >= 13) { this.checkTick = s.tick; this.trophies(); }
    if (this.started && !s.crisis && !s.pending && s.tick - this.lastSave >= 26) { this.lastSave = s.tick; this.save('auto'); }
    if (this.started && !s.crisis && !s.pending && s.outcome === 'playing' && this.sim.year !== this.pointYear) this.mark();
  }
  trophies(end: number | null = null) { for (const a of unlock(this.sim, end)) { earn(this.balance.shop.earn.achievement); this.onTrophy(a.name); } }
  /** Pièces d'or de la partie : selon le score, moitié en cas de faillite, plus la prime du défi du jour. Ne verse que ce qui ne l'a pas déjà été. */
  payout(total: number) {
    const P = this.sim.s.play, E = this.balance.shop.earn, done = this.sim.s.outcome === 'finished';
    const due = Math.round(total * E.perScore * (done ? 1 : .5)) + (done && P.mode?.kind === 'daily' && !album().days.includes(P.mode.id) ? E.daily : 0), coins = Math.max(0, due - (P.paid ?? 0));
    P.paid = Math.max(P.paid ?? 0, due); return earn(coins);
  }
  /** Catégorie du record : le niveau pour le siècle, sinon le scénario ou le jour. */
  private board() { const m = this.sim.s.play.mode, L = this.balance.levels; return m?.kind === 'scenario' ? 'sc:' + m.id : m?.kind === 'daily' ? 'day:' + m.id : (L[this.sim.s.play.easy ?? 0] ?? this.sim.lv).id; }
  // ---------- points de reprise et records ----------
  private points(): Point[] { try { const x = JSON.parse(store.get(POINTS) ?? '[]'); return Array.isArray(x) ? x.filter(p => p.gid === this.sim.s.play.gid) : []; } catch { return []; } }
  /** Un point de reprise tous les cinq ans, les trois derniers sont gardés. */
  private mark() {
    const year = this.sim.year; this.pointYear = year; const L = this.points().filter(p => p.year < year);
    if (L.length && year % 5) return;
    store.set(POINTS, JSON.stringify([...L, { gid: this.sim.s.play.gid!, year, state: this.sim.s }].slice(-3)));
  }
  /** Année où la seconde chance ramènerait, ou null si elle n'est plus disponible. */
  chance(extra = false): Point | null {
    if ((this.sim.s.play.second && !extra) || this.sim.s.play.mode?.kind === 'daily') return null; const L = this.points().filter(p => p.year < this.sim.year), limit = this.sim.year - this.balance.secondChanceYears;
    return L.filter(p => p.year <= limit).pop() ?? L[0] ?? null;
  }
  retry(extra = false) {
    const p = this.chance(extra); if (!p) return false; const state = p.state, old = this.sim.s.play; state.play.second = true; state.play.paid = old.paid; state.play.bought = { ...state.play.bought, chance: (old.bought?.chance ?? 0) + (extra ? 1 : 0) }; state.play.easy = Math.min(state.play.easy ?? 9, this.sim.s.play.easy ?? 9); state.budget = Math.max(0, state.budget); state.outcome = 'playing';
    this.reset(undefined, state); this.started = true; this.save('auto'); return true;
  }
  records(): Record<string, Best> { try { return JSON.parse(store.get(RECORDS) ?? '{}') ?? {}; } catch { return {}; } }
  /** Note le score de la partie dans le niveau le plus facile qu'elle a connu. */
  record(): ScoreResult {
    const parts = this.sim.score, level = this.board(), R = this.records(), old = R[level]?.score ?? 0, isNew = parts.total > old;
    if (isNew) { R[level] = { score: parts.total, year: this.sim.year, pop: Math.round(this.sim.population), date: new Date().toLocaleDateString('fr-FR') }; store.set(RECORDS, JSON.stringify(R)); }
    return { parts, level, isNew, best: Math.max(old, parts.total) };
  }
  private drain() { while (this.sim.events.length) this.onEvent(this.sim.events.shift()!); }

  // ---------- sauvegardes ----------
  save(slot: string) { const s = this.sim.s; if (s.outcome === 'bankrupt') return false; return store.set(KEY + slot, JSON.stringify({ v: SAVE_VERSION, year: this.sim.year, pop: Math.round(this.sim.population), date: new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }), state: s })); }
  private raw(slot: string) { try { const x = JSON.parse(store.get(KEY + slot) ?? 'null'); return x && (x.v === SAVE_VERSION || x.v === 3 || x.v === 2) && x.state?.nodes ? x : null; } catch { return null; } }
  saves(): (SaveInfo | { slot: string; empty: true })[] { return SLOTS.map(slot => { const x = this.raw(slot); return x ? { slot, year: x.year, pop: x.pop, date: x.date } : { slot, empty: true as const }; }); }
  load(slot: string) { const x = this.raw(slot); if (!x) return false; this.reset(undefined, x.state); this.started = true; return true; }
}
