// Emplacements de publicité. Tant qu'aucune régie n'est branchée (mode free), le bonus est donné sans vidéo.
// mode admob : vidéo récompensée par le module @capacitor-community/admob, dans l'application seulement. Jamais de publicité imposée.
import type { Balance } from './sim'; import { adsLeft, countAd } from './wallet';
export type Place = 'double' | 'login' | 'chance' | 'coins';
const admob = () => (globalThis as any).Capacitor?.isNativePlatform?.() ? (globalThis as any).Capacitor.Plugins?.AdMob : undefined;
let ready = false;
const usable = (b: Balance) => { const A = b.shop.ads; return A.mode === 'free' || (A.mode === 'admob' && !!A.rewarded && !!admob()); };
/** Le bouton de cet emplacement peut-il s'afficher ? */
export const adReady = (b: Balance, place: Place) => usable(b) && adsLeft(b, place) > 0;
export const adLabel = (b: Balance) => b.shop.ads.mode === 'admob' ? 'Regarder une vidéo' : 'Bonus gratuit';
/** Montre la vidéo. Rend vrai si le joueur a droit à sa récompense. */
export async function rewarded(b: Balance, place: Place): Promise<boolean> {
  if (!adReady(b, place)) return false;
  if (b.shop.ads.mode === 'admob') {
    const A = admob();
    try { if (!ready) { await A.initialize(); ready = true; } await A.prepareRewardVideoAd({ adId: b.shop.ads.rewarded }); const r = await A.showRewardVideoAd(); if (!r) return false; } catch { return false; }
  }
  countAd(place); return true;
}
/** Entre deux parties : emplacement prévu pour une publicité plein écran, éteint par défaut. */
export async function between(b: Balance, games: number) {
  const I = b.shop.ads.interstitial, A = admob(); if (!I.enabled || !I.id || !A || b.shop.ads.mode !== 'admob' || games % Math.max(1, I.everyGames)) return;
  try { if (!ready) { await A.initialize(); ready = true; } await A.prepareInterstitial({ adId: I.id }); await A.showInterstitial(); } catch { /* pas de publicité disponible */ }
}
