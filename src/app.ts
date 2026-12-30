// Contrôleur : relie simulation, carte et interface, gère temps et sauvegardes. Aucun calcul de jeu ici.
import { Balance, GameEvent, SAVE_VERSION, Sim, State } from './sim';
import { startDistricts, terrain } from './world';

export type Place = 'plant' | 'substation';
export type Mode = { t: 'idle' } | { t: 'place'; kind: Place; type: string; i: number; j: number; /** ouvrage déjà posé que l'on déplace */ move?: number } | { t: 'line'; a: number | null; b: number | null };
export interface SaveInfo { slot: string; year: number; pop: number; date: string }
interface Prefs { sound: boolean; volume: number; music: boolean; musicVol: number; lively: boolean; autoSlow: boolean; debug: boolean; level: string; tuto: boolean }
const KEY = 'courant.save.', SLOTS = ['auto', '1', '2', '3'];
const store = { get(k: string) { try { return localStorage.getItem(k); } catch { return null; } }, set(k: string, v: string) { try { localStorage.setItem(k, v); return true; } catch { return false; } } };

export class App {
  sim!: Sim;
  speed = 0; lastSpeed = 1; // 0 = pause, sinon 1..3
  mode: Mode = { t: 'idle' };
  selected: number | null = null;
  network = false; // vue réseau (écran 5)
  started = false; busy = false; // busy : une fenêtre bloque le temps
  prefs: Prefs = { sound: true, volume: .7, music: true, musicVol: .55, lively: !matchMedia('(prefers-reduced-motion: reduce)').matches, autoSlow: true, debug: false, level: 'normal', tuto: false };
  acc = 0; private lastSave = 0;
  onEvent: (e: GameEvent) => void = () => {};
  onReset: () => void = () => {};
  /** Un événement ramène le jeu en vitesse normale. Une partie en pause reste en pause. */
  calmDown() { if (this.prefs.autoSlow && this.speed > 1) { this.setSpeed(1); return true; } return false; }
  constructor(public balance: Balance) {
    try { Object.assign(this.prefs, JSON.parse(store.get('courant.prefs') ?? '{}')); } catch { /* préférences illisibles */ }
    this.reset();
  }
  savePrefs() { store.set('courant.prefs', JSON.stringify(this.prefs)); }
  reset(b?: Balance, saved?: State, level = this.prefs.level) {
    if (b) this.balance = b;
    this.sim = new Sim(this.balance, terrain, startDistricts(), saved, (Date.now() % 1e9) | 0, level);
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
    if (this.started && !s.crisis && !s.pending && s.tick - this.lastSave >= 26) { this.lastSave = s.tick; this.save('auto'); }
  }
  private drain() { while (this.sim.events.length) this.onEvent(this.sim.events.shift()!); }

  // ---------- sauvegardes ----------
  save(slot: string) { const s = this.sim.s; if (s.outcome === 'bankrupt') return false; return store.set(KEY + slot, JSON.stringify({ v: SAVE_VERSION, year: this.sim.year, pop: Math.round(this.sim.population), date: new Date().toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }), state: s })); }
  private raw(slot: string) { try { const x = JSON.parse(store.get(KEY + slot) ?? 'null'); return x && (x.v === SAVE_VERSION || x.v === 3 || x.v === 2) && x.state?.nodes ? x : null; } catch { return null; } }
  saves(): (SaveInfo | { slot: string; empty: true })[] { return SLOTS.map(slot => { const x = this.raw(slot); return x ? { slot, year: x.year, pop: x.pop, date: x.date } : { slot, empty: true as const }; }); }
  load(slot: string) { const x = this.raw(slot); if (!x) return false; this.reset(undefined, x.state); this.started = true; return true; }
}
