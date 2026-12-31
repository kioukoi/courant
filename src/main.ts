import { App } from './app';
import { setupReminder } from './remind';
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
  const root = document.getElementById('app')!, app = new App(balance), hud = new Hud(app, new MapView(app, document.getElementById('map')!), root);
  const run = () => { hud.map.onFrame = ms => { app.advance(ms); hud.frame(ms); }; };
  run(); setupReminder(app);
  // nouvelle carte : on jette la vue et on la redessine, l'interface reste en place
  app.onMap = () => { const old = document.getElementById('map')!, el = old.cloneNode(false) as HTMLElement; hud.map.destroy(); old.replaceWith(el); hud.attach(new MapView(app, el)); run(); };
  const away = () => { if (!app.started) return; app.save('auto'); if (!app.sim.s.crisis) app.setSpeed(0); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) away(); }); addEventListener('pagehide', away);
  (window as any).courant = { app, hud, get map() { return hud.map; } }; // accès console pour l'équilibrage
}
boot();
