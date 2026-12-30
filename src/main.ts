import { App } from './app';
import { MapView } from './scene';
import { Hud } from './hud';
import { FILES, readBalance } from './data';

async function boot() {
  const embedded: object[] = Object.keys(FILES).map(f => JSON.parse(document.getElementById(f)?.textContent || '{}'));
  let { balance, errors } = readBalance(...embedded); if (errors.length) console.warn('équilibrage intégré', errors);
  // Servi par un serveur web, les JSON posés à côté du jeu sont prioritaires sur la copie intégrée.
  if (location.protocol.startsWith('http')) {
    const near = await Promise.all(Object.keys(FILES).map(async f => { try { const r = await fetch('data/' + f, { cache: 'no-store' }); return r.ok ? await r.json() : {}; } catch { return {}; } }));
    if (near.some(o => Object.keys(o).length)) { const x = readBalance(...embedded, ...near); if (x.errors.length) console.warn('JSON voisins ignorés', x.errors); else balance = x.balance; }
  }
  await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 800))]);
  const root = document.getElementById('app')!, app = new App(balance), map = new MapView(app, document.getElementById('map')!), hud = new Hud(app, map, root);
  map.onFrame = ms => { app.advance(ms); hud.frame(ms); };
  const away = () => { if (!app.started) return; app.save('auto'); if (!app.sim.s.crisis) app.setSpeed(0); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); }); addEventListener('pagehide', away);
  (window as any).courant = { app, map, hud }; // accès console pour l'équilibrage
}
boot();
