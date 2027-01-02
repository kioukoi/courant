// Pièces d'or : elles restent d'une partie à l'autre. Cadeau du jour et compteurs de publicité. Aucun affichage ici.
import type { Balance } from './sim'; import { today } from './meta';
export interface Wallet { coins: number; total: number; last: string; streak: number; adDay: string; ads: Record<string, number>; games: number }
const KEY = 'courant.wallet', blank = (): Wallet => ({ coins: 0, total: 0, last: '', streak: 0, adDay: '', ads: {}, games: 0 });
let memory: Wallet | null = null; // si le navigateur refuse le stockage, les pièces vivent le temps de la visite
export function wallet(): Wallet { try { const x = JSON.parse(localStorage.getItem(KEY) ?? 'null'); if (x && typeof x.coins === 'number') return { ...blank(), ...x }; } catch { /* illisible */ } return memory ?? blank(); }
function put(w: Wallet) { memory = w; try { localStorage.setItem(KEY, JSON.stringify(w)); } catch { /* stockage refusé */ } }
export function earn(n: number) { const w = wallet(); n = Math.max(0, Math.round(n)); w.coins += n; w.total += n; put(w); return n; }
export function spend(n: number) { const w = wallet(); if (w.coins < n) return false; w.coins -= n; put(w); return true; }
const yesterday = () => { const d = new Date(); d.setDate(d.getDate() - 1); return today(d); };
/** Cadeau du jour : due = à prendre aujourd'hui, day = rang dans la série (0 = premier jour), reward = pièces. */
export function login(b: Balance) {
  const w = wallet(), L = b.shop.login, due = w.last !== today(), streak = due ? (w.last === yesterday() ? w.streak + 1 : 1) : w.streak, day = (Math.max(1, streak) - 1) % L.length;
  return { due, day, streak, reward: L[day] ?? 0 };
}
export function claimLogin(b: Balance, double = false) { const s = login(b); if (!s.due) return 0; const w = wallet(); w.last = today(); w.streak = s.streak; put(w); return earn(s.reward * (double ? 2 : 1)); }
/** Nombre de bonus encore permis aujourd'hui à cet emplacement. */
export function adsLeft(b: Balance, place: string) { const w = wallet(), max = (b.shop.ads.perDay as Record<string, number>)[place] ?? 0; return Math.max(0, max - (w.adDay === today() ? w.ads[place] ?? 0 : 0)); }
export function countAd(place: string) { const w = wallet(); if (w.adDay !== today()) { w.adDay = today(); w.ads = {}; } w.ads[place] = (w.ads[place] ?? 0) + 1; put(w); }
export function countGame() { const w = wallet(); w.games++; put(w); return w.games; }
