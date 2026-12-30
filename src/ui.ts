// Petites fonctions partagées par les écrans.
import type { Balance, Sim } from './sim';
export const NB = '\u00a0';
export const esc = (s: unknown) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const int = (v: number) => Math.round(v).toString().replace(/\B(?=(\d{3})+$)/g, NB).replace('-', '−');
export const dec = (v: number, d = 1) => v.toFixed(d).replace('.', ',').replace('-', '−');
export const mw = (v: number) => (Math.abs(v) >= 100 ? int(v) : dec(v).replace(/,0$/, ''));
export const pct = (v: number) => `${Math.round(v * 100)}${NB}%`;
/** Montant abrégé : valeur et unité séparées. */
export function short(b: Balance, v: number): [string, string] {
  const c = b.economy.currency, a = Math.abs(v); if (a >= 1e9) return [dec(v / 1e9, a >= 1e10 ? 1 : 2), `${NB}Md${NB}${c}`]; if (a >= 1e6) return [dec(v / 1e6, a >= 1e8 ? 0 : a >= 1e7 ? 1 : 2), `${NB}M${NB}${c}`];
  return a >= 1e5 ? [int(v / 1e3), `${NB}k${NB}${c}`] : [int(v), `${NB}${c}`];
}
export const money = (b: Balance, v: number) => Math.abs(v) >= 1e6 ? short(b, v).join('') : `${int(v)}${NB}${b.economy.currency}`;
export const bar = (w: string, cls = '') => `<i class="bar ${cls}"><i data-w="${w}"></i></i>`;
export const yearsOld = (sim: Sim, x: { born: number; readyTick: number }) => { const y = Math.floor((sim.s.tick - x.born) / sim.b.time.weeksPerYear); return y < 1 ? 'neuf' : `${y} an${y > 1 ? 's' : ''}`; };
