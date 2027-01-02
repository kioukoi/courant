// Interface HTML : pilules, onglets, fiches, badges ancrés à la carte. Lit l'état, envoie des commandes.
import { living } from './living';
import ds from '../data/design-system.json';
import { App, Mode, Place } from './app';
import { readBalance } from './data';
import { MapView } from './scene';
import { Sound } from './audio';
import { CareAct, GameEvent, GNode, Mode as GameMode, Result } from './sim';
import { H, MAP, W, anchorAt, center } from './world';
import { ICONS, ic } from './icons';
import * as S from './screens';
import { century, daily, readCode, scenario, today } from './meta';
import { remind } from './remind';
import { claimLogin, countGame, earn, spend, wallet } from './wallet'; import { between, rewarded } from './ads';
import { NB, dec, esc, int, money, mw, pct, short } from './ui';

export interface Ctx { app: App; hud: Hud }
type Live = Record<string, string | number | boolean>;

import type { ScoreResult } from './app';
export class Hud {
  readonly sound: Sound;
  sheet: { name: string; arg?: number } | null = null; tab = 'prod'; filter = 'tout'; tech: string | null = null; huntState: S.Hunt | null = null; deal: S.Deal | null = null;
  private spT = 0; private sheetKey = ''; private panelKey = ''; private crisisKey = ''; private badges = new Map<string, HTMLElement>(); private toastT = 0; private slow = 0; private theme = ''; private calmed = false; private hudTxt = ''; private modalName = '';
  private q = (s: string) => this.root.querySelector(s) as HTMLElement;
  /** Score de la partie qui vient de finir. */
  result: ScoreResult | null = null;
  /** Pièces d'or gagnées par la partie qui vient de finir. */
  gain: { coins: number; doubled: boolean } | null = null;
  constructor(readonly app: App, public map: MapView, private root: HTMLElement) {
    this.sound = new Sound(app); this.tokens();
    const nav = [['production', 'Production', ds.icons.production], ['reseau', 'Réseau', ds.icons.grid], ['ville', 'Ville', ds.icons.city], ['recherche', 'Recherche', ds.icons.research]] as const;
    root.insertAdjacentHTML('beforeend', ICONS + `
      <div id="badges"></div><div id="vig" aria-hidden="true"></div>
      <header id="hud">
        <button class="pill" id="pYear" data-act="pause"><span id="pp"></span><b data-v="year"></b></button>
        <button class="pill" id="pMoney" data-act="tab" data-arg="ville">${ic(ds.icons.budget)}<b><span data-v="money"></span><s data-v="cur"></s></b></button>
        <button class="pill" id="pPower" data-act="tab" data-arg="reseau">${ic(ds.icons.power)}<span class="pw"><b><span data-v="power"></span><s>${NB}MW</s></b><i class="bar"><i data-w="load"></i></i></span></button>
      </header>
      <div id="under"><div id="banner" hidden>${ic(ds.icons.crisis)}<span data-v="banner"></span></div><button id="alarm" data-act="open" data-arg="pannes" hidden>${ic(ds.icons.alert)}<span data-v="alarm"></span><em>Voir</em></button><div id="wx" hidden>${ic(ds.icons.alert)}<span data-v="wx"></span></div><div id="netban" hidden><span data-v="netban"></span></div><div id="toast" role="status" aria-live="polite" hidden></div></div>
      <div id="legend" hidden><span style="--c:#38bdf8">Léger</span><span style="--c:#10b981">Normal</span><span style="--c:#e9c46a">Tension</span><span style="--c:#ef4444">Surcharge</span></div><pre id="debug" hidden></pre>
      <div id="floats" aria-hidden="true"></div>
      <button id="goal" data-act="goal" hidden><span class="gi"></span><span class="gt"><b data-v="gText"></b><i class="bar"><i data-w="gW"></i></i><small data-v="gSub"></small></span></button>
      <button id="news" data-act="news" hidden></button>
      <button id="care" data-act="open" data-arg="entretien" hidden>${ic(ds.icons.repair)}<span>Entretien</span><i hidden></i></button>
      <div id="tring" aria-hidden="true" hidden></div><div id="tuto" role="status" aria-live="polite" hidden></div>
      <div id="mini"><canvas aria-label="Mini-carte, toucher pour se déplacer"></canvas></div>
      <div id="foot">
        <div id="row"><button class="rnd" data-act="options" aria-label="Options">${ic('ic_gear')}</button><div id="skychip" role="img"><span id="sunic"></span><span id="windic">${ic('ic_arrow')}</span><b data-v="wind"></b></div><button class="rnd" id="mapbtn" data-act="mapon" aria-label="Mini-carte et météo">${ic('ic_map')}</button><div id="speed" role="group" aria-label="Vitesse">${['pause', 'play', 'fast', 'faster'].map((k, n) => `<button data-act="speed" data-arg="${n}" aria-label="${n ? 'Vitesse x' + n : 'Pause'}">${ic('ic_' + k)}</button>`).join('')}</div></div>
        <div id="nettools" hidden><button class="cta ghost" data-act="line">${ic(ds.icons.grid)}Ligne</button><button class="cta ghost" data-act="open" data-arg="postes">${ic(ds.icons.power)}Poste</button></div>
        <div id="hint" hidden></div>
        <nav id="nav">${nav.map(([k, l, i]) => `<button data-act="tab" data-arg="${k}">${ic(i)}<span>${l}</span><i class="dot" hidden></i></button>`).join('')}</nav>
        <div id="tool" hidden></div>
      </div>
      <section id="sheet" hidden></section><section id="panel" hidden></section><section id="crisis" hidden></section><div id="modal" hidden></div>
      <input type="file" id="file" accept=".json,application/json" multiple hidden>`);
    root.addEventListener('click', e => { const b = (e.target as HTMLElement).closest('[data-act]') as HTMLButtonElement | null; if (b && !b.disabled) { if (this.guarded(b, e.detail === 0)) return; this.sound.play('tap'); this.act(b.dataset.act!, b.dataset.arg ?? ''); } });
    root.addEventListener('pointerdown', () => { this.downAt = performance.now(); }, { capture: true });
    root.addEventListener('input', e => { const t = e.target as HTMLInputElement; if (t.id === 'mvol') { app.prefs.musicVol = +t.value; app.savePrefs(); this.sound.volume(); } if (t.id === 'vol') { app.prefs.volume = +t.value; app.savePrefs(); this.sound.volume(); } });
    (this.q('#file') as HTMLInputElement).addEventListener('change', e => this.importJson(e.target as HTMLInputElement));
    { const mc = this.q('#mini canvas') as HTMLCanvasElement, go = (e: PointerEvent) => { const r = mc.getBoundingClientRect(); this.map.focusAt((e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H); };
      mc.addEventListener('pointerdown', e => { mc.setPointerCapture(e.pointerId); go(e); }); mc.addEventListener('pointermove', e => { if (mc.hasPointerCapture(e.pointerId)) go(e); }); }
    const fit = () => {
      const C = root.classList, wide = root.clientWidth > root.clientHeight * .9 && root.clientWidth >= 620, low = root.clientHeight < 500, tel = !wide || low; C.toggle('wide', wide); C.toggle('lowh', low); C.toggle('nat', !!(globalThis as any).Capacitor?.isNativePlatform?.());
      // téléphone : tout tient sur une rangée de boutons, la carte garde le reste ; sur grand écran, chacun reprend sa place
      if (C.contains('tel') !== tel) { C.toggle('tel', tel); const row = this.q('#row'), sp = this.q('#speed'), goal = this.q('#goal'), care = this.q('#care'), sky = this.q('#skychip'), mini = this.q('#mini'); if (tel) { row.insertBefore(goal, sp); row.insertBefore(care, sp); row.insertBefore(this.q('#mapbtn'), sp); mini.append(sky); } else { this.q('#news').before(goal); this.q('#news').after(care); row.insertBefore(sky, sp); } }
    }; fit(); new ResizeObserver(fit).observe(root);
    // téléphone : la poignée du panneau se tire, vers le haut pour agrandir, vers le bas pour fermer
    { const sh = this.q('#sheet'); let y0 = -1; sh.addEventListener('pointerdown', e => { const t = e.target as HTMLElement; y0 = root.classList.contains('tel') && !root.classList.contains('wide') && t.closest('.grab,.sh') && !t.closest('button') ? e.clientY : -1; }); addEventListener('pointerup', e => { if (y0 < 0) return; const d = e.clientY - y0; y0 = -1; if (d < -24) sh.classList.add('tall'); else if (d > 24) { if (sh.classList.contains('tall')) sh.classList.remove('tall'); else this.act('close', ''); } else if ((e.target as HTMLElement).closest?.('.grab')) sh.classList.toggle('tall'); }); }
    this.bind();
    app.onEvent = e => this.event(e); app.onReset = () => { this.back = null; this.close(); this.newsQ = []; this.showNews(); this.tech = null; this.huntState = null; this.deal = null; this.setModal(''); this.q('#toast').hidden = true; this.tuto = -1; };
    app.onTrophy = n => { this.sound.play('win'); this.map.life?.fireworks(4); this.toast(`Succès : ${n}, +${app.balance.shop.earn.achievement} pièces d'or`); };
    addEventListener('keydown', e => { if ((e.target as HTMLElement).tagName === 'INPUT') return; const k = e.key.toLowerCase(); if (k === 'd') this.act('debug', ''); else if (k === 'r' && app.mode.t === 'place') this.act('turn', ''); else if (k === 'escape') { this.act('cancel', ''); this.close(); } else if (app.started && !app.busy && k === ' ') { e.preventDefault(); app.togglePause(); } else if (app.started && !app.busy && '123'.includes(k)) app.setSpeed(+k); else if (app.started && !app.busy) { const d = ({ arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] } as Record<string, number[]>)[k]; if (d) map.focusAt(map.cam.x + d[0] * 90 / map.cam.z, map.cam.y + d[1] * 90 / map.cam.z); else if (k === '+' || k === '=' || k === '-') { map.cam.z *= k === '-' ? .85 : 1.18; map.clamp(); } } });
    this.setModal('title');
  }
  /** Branche la carte, au départ et à chaque changement de carte. */
  private bind() {
    const { app } = this, map = this.map;
    map.onTap = (x, y) => this.tap(x, y); map.onLightning = () => this.sound.play('thunder');
    map.onMoment = (k, x, y, n) => { const snd = { born: '', opened: 'power', evolved: 'evolve', gone: 'collapse', strung: '', lit: 'line', moved: 'build', first: 'power' }[k]; if (snd && app.speed < 3) this.sound.play(snd); if (k === 'evolved' && n) this.float(x, y - 110, n.kind === 'district' ? `Le quartier grandit : ${n.name}` : `Ouvrage renforcé : ${n.name}`, 'up'); if (k === 'first' && n) this.float(x, y - 120, `${n.name} a le courant`, 'up'); };
  }
  attach(map: MapView) { this.map = map; this.bind(); }
  private tokens() {
    const st = this.root.style, set = (k: string, v: string) => st.setProperty(k, v);
    for (const [k, v] of Object.entries(ds.spacingPx)) set('--sp-' + k, v + 'px'); for (const [k, v] of Object.entries(ds.radiiPx)) set('--r-' + k, v + 'px');
    for (const [k, v] of Object.entries(ds.colors.semantic)) set('--' + k, v); for (const [k, v] of Object.entries(ds.typography.sizesPx)) set('--n-' + k, String(v));
    set('--display', `"${ds.typography.display}",system-ui,sans-serif`); set('--body', `"${ds.typography.body}",system-ui,sans-serif`); set('--mono', `"${ds.typography.mono}",ui-monospace,monospace`);
    set('--touch', ds.viewport.minTouchTargetPx + 'px'); set('--safe-t', ds.viewport.safeArea.topMinPx + 'px'); set('--safe-b', ds.viewport.safeArea.bottomMinPx + 'px');
  }
  // ---------- protection contre les appuis accidentels ----------
  private guardEnd = 0; private downAt = 0; private back: { sheet: Hud['sheet']; tab: string; mode: Mode; network: boolean } | null = null; pick: number | null = null; private newsQ: string[] = []; private newsT = 0;
  /** Une fenêtre vient de s'ouvrir toute seule : ses boutons restent inactifs un court instant, et un appui commencé avant ne compte pas. */
  private guard(ms = 1100) { this.guardEnd = performance.now() + ms; this.root.classList.add('guard'); this.root.style.setProperty('--guard', ms + 'ms'); }
  private guarded(b: HTMLElement, key = false) { return this.guardEnd > 0 && !!b.closest('#modal,#crisis,#sheet') && (performance.now() < this.guardEnd || (!key && this.downAt < this.guardEnd)); }
  /** Mémorise ce que le joueur faisait avant l'événement, pour y revenir ensuite. */
  private park() { const { app } = this; if (!this.back && (this.sheet || app.mode.t !== 'idle')) this.back = { sheet: ['hunt', 'deal'].includes(this.sheet?.name ?? '') ? null : this.sheet, tab: this.tab, mode: app.mode, network: app.network }; this.close(); app.mode = { t: 'idle' }; }
  private unpark() { const b = this.back, { app } = this; this.back = null; if (!b || app.sim.s.crisis || app.sim.s.pending || app.sim.s.outcome !== 'playing') return; app.network = b.network; this.tab = b.tab; if (b.sheet) this.open(b.sheet.name, b.sheet.arg); const m = b.mode, ok = (id: number | null) => id === null || !!app.sim.node(id); if ((m.t === 'place' && ok(m.move ?? null)) || (m.t === 'line' && ok(m.a) && ok(m.b))) { app.mode = m; this.toast('Tu peux reprendre ton chantier'); } }
  /** Texte qui s'élève au-dessus de la carte. */
  float(x: number, y: number, text: string, cls = '') { const el = document.createElement('div'), p = this.map.toScreen(x, y); if (p.x < -40 || p.x > this.map.vw + 40 || p.y < 0 || p.y > this.map.vh) return; el.className = 'float ' + cls; el.textContent = text; el.style.left = p.x + 'px'; el.style.top = p.y + 'px'; const box = this.q('#floats'); if (box.childElementCount > 5) box.firstElementChild!.remove(); box.append(el); setTimeout(() => el.remove(), 1700); }
  /** Pièces qui volent d'un bouton vers la caisse. */
  private flyCoins(from: DOMRect, n = 10) { const R = this.root.getBoundingClientRect(), to = this.q('#pMoney').getBoundingClientRect(), box = this.q('#floats'); if (!this.app.prefs.lively) n = 3; for (let k = 0; k < n; k++) { const el = document.createElement('i'); el.className = 'fly'; const x0 = from.left + from.width / 2 - R.left, y0 = from.top + from.height / 2 - R.top, x1 = to.left + 22 - R.left, y1 = to.top + to.height / 2 - R.top, mx = (x0 + x1) / 2 + (Math.random() - .5) * 160, my = Math.min(y0, y1) + (Math.random() - .2) * 120; box.append(el); const a = el.animate([{ transform: `translate(${x0}px,${y0}px) scale(.4)`, opacity: 0 }, { transform: `translate(${x0 + (Math.random() - .5) * 70}px,${y0 - 30 - Math.random() * 40}px) scale(1.1)`, opacity: 1, offset: .22 }, { transform: `translate(${mx}px,${my}px) scale(1)`, offset: .6 }, { transform: `translate(${x1}px,${y1}px) scale(.55)`, opacity: .9 }], { duration: 760 + k * 45, delay: k * 35, easing: 'cubic-bezier(.4,0,.6,1)', fill: 'both' }); a.onfinish = () => { el.remove(); this.bump('#pMoney'); }; } }
  private bump(sel: string) { const el = this.q(sel); el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); }
  private claim(id: number, from?: DOMRect) {
    const { app } = this, g = app.sim.s.play.goals.find(x => x.id === id); if (!g?.done) return; const el = from ?? this.q('#goal').getBoundingClientRect(), r = app.sim.claim(id); if (!r) return;
    this.sound.play('coins'); this.vibrate([20, 30, 40]); this.flyCoins(el); this.toast(`+${money(app.balance, r.money)}${r.rp ? ` et +${r.rp} point de recherche` : ''}`); this.sheetKey = '';
    if (r.booster) setTimeout(() => { this.sound.play('win'); this.map.life.fireworks(6); this.map.life.parade(); this.news('rank:' + r.rank + ':' + r.booster!.id); }, 700);
  }
  /** Carte « Nouveau » : visible quelques secondes, sans bloquer le jeu. */
  news(id: string) { if (!this.newsQ.includes(id)) this.newsQ.push(id); if (this.newsQ.length > 4) this.newsQ.shift(); if (this.newsQ.length === 1) this.showNews(); }
  private showNews() {
    const el = this.q('#news'), id = this.newsQ[0], b = this.app.balance; el.hidden = !id; if (!id) return; this.newsT = 9000; const [k, v, w] = id.split(':'), pl = b.plants.find(p => p.id === v), su = b.substationTypes.find(p => p.id === v), bo = b.missions.boosters.find(x => x.id === w);
    const art = pl ? S.img(pl.sprite ?? 'coal') : su ? S.img('poste' + (b.substationTypes.indexOf(su) % 3 + 1)) : `<span class="th">${ic(bo?.icon ?? ds.icons.fraud)}</span>`;
    el.innerHTML = `${art}<span><em>${k === 'rank' ? 'Nouveau grade' : 'Nouveau'}</em><b>${esc(k === 'rank' ? v : pl?.name ?? su?.name ?? 'Service anti-fraude')}</b><small>${k === 'rank' ? `Tu gagnes : ${esc(bo?.name)}` : k === 'f' ? 'Des voleurs se branchent sur ton réseau. Touche pour enquêter.' : 'Touche pour construire'}</small></span>`; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); if (k !== 'rank') this.sound.play('new');
  }
  vibrate(p: number | number[]) { try { navigator.vibrate?.(p); } catch { /* non pris en charge */ } }
  private try_(r: Result, ok = '', sound = 'coin') { if (r.ok) { this.sound.play(sound); if (ok) this.toast(ok); } else { this.sound.play('bad'); this.toast(r.reason, true); } this.sheetKey = this.panelKey = ''; return r.ok; }

  // ---------- entretien par groupe ----------
  /** Faux : seulement les ouvrages usés ou chargés. Vrai : tout le groupe. */
  careAll = false;
  private askCare(arg: string) {
    const [g, act] = arg.split('|') as [string, CareAct], { app } = this, sim = app.sim, p = sim.carePlan(g, act, this.careAll), name = sim.careGroups.find(x => x.id === g)?.name ?? '', V = { repair: 'Réparer', renew: 'Moderniser', boost: 'Renforcer' }[act];
    if (!p.can) { this.sound.play('bad'); this.toast(p.todo ? 'Budget insuffisant' : 'Rien à faire dans ce groupe', true); return; }
    const first = { repair: '', renew: ', les plus usés d\'abord', boost: ', les plus chargés d\'abord' }[act];
    this.setModal('ask', { title: `${V} : ${name}`, text: `${p.can < p.todo ? `Ta caisse permet ${p.can} ouvrage${p.can > 1 ? 's' : ''} sur ${p.todo}${first}` : `${p.can} ouvrage${p.can > 1 ? 's' : ''}`}. Il te restera ${money(app.balance, sim.s.budget - p.canCost)}.`, yes: `${V}, ${money(app.balance, p.canCost)}`, act: 'care!', arg });
  }
  private doCare(arg: string) {
    const [g, act] = arg.split('|') as [string, CareAct], sim = this.app.sim, ids = sim.carePlan(g, act, this.careAll).ids; this.setModal(''); const r = sim.care(g, act, this.careAll);
    if (this.try_(r, r.ok ? `${r.id} ouvrage${r.id > 1 ? 's' : ''} ${{ repair: 'en réparation', renew: 'remis à neuf', boost: 'renforcés' }[act]}` : '', 'build')) { this.vibrate(30); if (act !== 'repair') ids.slice(0, 26).forEach((id, k) => this.shine(id, k * .07)); }
  }
  private shine(id: number, delay = 0) { const n = this.app.sim.node(id), p = n ? center(n) : this.map.mid(id); if (p) this.map.life.renewed(p, delay); }

  // ---------- tuto de première partie ----------
  /** -1 : éteint. 0 : on construit et on relie. 1 à 3 : visite des boutons. */
  tuto = -1; private tutoAt: { sel?: string; n?: GNode } = {};
  private tutoEnd(done: boolean) { this.tuto = -1; this.app.prefs.tuto = true; this.app.savePrefs(); this.q('#tuto').hidden = this.q('#tring').hidden = true; if (this.app.started && !this.app.speed && this.app.sim.s.lines.length) this.app.setSpeed(1); if (done) { this.sound.play('win'); this.map.life.fireworks(5); } this.toast(done ? 'À toi de jouer. Bonne chance !' : 'Tuto passé. Tu le retrouves à chaque nouvelle partie.'); }
  /** L'étape se déduit de l'état du jeu : le joueur peut prendre un autre chemin sans casser le tuto. */
  private tutoStep(): { k: number; text: string; sel?: string; n?: GNode; next?: string } {
    const { app } = this, sim = app.sim, s = sim.s, m = app.mode, mill = s.nodes.find(n => n.kind === 'plant'), sh = this.sheet?.name;
    if (this.tuto === 0 && s.lines.length && sim.totals.served > 0) { this.tuto = 1; this.close(); app.setSpeed(0); this.sound.play('win'); }
    if (this.tuto === 1) return { k: 6, text: 'Bravo, la ville s\'éclaire ! Ici, tes missions : réussis-les pour gagner de l\'argent.', sel: '#goal', next: 'Suivant' };
    if (this.tuto === 2) return { k: 7, text: 'Entretien répare, modernise et renforce ton réseau par groupe, en un appui.', sel: '#care', next: 'Suivant' };
    if (this.tuto === 3) return { k: 8, text: 'Recherche débloque de nouvelles centrales. Le bouton brille quand une nouveauté t\'attend.', sel: '#nav [data-arg=recherche]', next: 'Jouer' };
    if (!mill) {
      if (m.t === 'place') return { k: 3, text: 'Fais glisser le moulin le long du fleuve si tu veux, puis touche Bâtir.', sel: '#tool [data-act=confirm]' };
      if (sh === 'production') return { k: 2, text: 'Voici ta première centrale, le moulin. Touche Construire.', sel: '#sheet [data-act=build]' };
      return { k: 1, text: 'Valbourg attend le courant. Ouvre Production pour choisir une centrale.', sel: '#nav [data-arg=production]' };
    }
    if (!s.lines.length) {
      if (m.t === 'line' && m.a !== null && m.b !== null) return { k: 4, text: 'Touche Relier pour tirer la ligne.', sel: '#tool [data-act=confirm]' };
      const from = m.t === 'line' && m.a !== null ? sim.node(m.a) : null, to = from && (from.kind === 'district' ? mill : [...sim.districts].sort((a, b) => sim.lineLength(from, a) - sim.lineLength(from, b)).find(d => sim.checkLine(from.id, d.id).ok));
      if (from) return to ? { k: 4, text: `Relie-le à ${to.name} : touche le bâtiment entouré.`, n: to } : { k: 4, text: 'Trop loin d\'un quartier. Touche Plus tard, puis le moulin, et Déplacer : c\'est gratuit pendant le chantier.', sel: '#tool [data-act=cancel]' };
      if (sh === 'node' && this.sheet!.arg === mill.id) return { k: 4, text: 'Touche Raccorder pour tirer une ligne.', sel: '#sheet [data-act=line]' };
      if (m.t === 'line') return { k: 4, text: 'Touche ton moulin pour commencer la ligne.', n: mill };
      if (m.t === 'place') return { k: 4, text: 'Choisis sa nouvelle place, puis valide.', sel: '#tool [data-act=confirm]' };
      return { k: 4, text: 'Il reste à relier la centrale. Touche ton moulin.', n: mill };
    }
    if (!app.speed) return { k: 5, text: 'Lance le temps : les ouvriers se mettent au travail.', sel: '#speed [data-arg="1"]' };
    return { k: 5, text: 'Les ouvriers travaillent. Tu peux accélérer, le courant arrive bientôt.', sel: app.speed < 3 ? '#speed [data-arg="3"]' : undefined };
  }
  private tutoDraw() {
    const el = this.q('#tuto'), on = this.tuto >= 0 && this.app.started && !this.modalName && !this.app.sim.s.crisis; el.hidden = !on; if (!on) { this.q('#tring').hidden = true; return; }
    const t = this.tutoStep(), key = `${t.k}|${t.text}`; this.tutoAt = { sel: t.sel, n: t.n };
    if (el.dataset.h !== key) { el.dataset.h = key; el.innerHTML = `<div class="tp">${Array.from({ length: 8 }, (_, k) => `<i class="${k < t.k ? 'on' : ''}"></i>`).join('')}</div><p>${esc(t.text)}</p><div class="tb"><button class="sm" data-act="tutoskip">Passer le tuto</button>${t.next ? `<button class="cta" data-act="tutonext">${t.next}</button>` : ''}</div>`; el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); if (t.n) this.map.focus(t.n, true); if (t.sel) this.q(t.sel)?.scrollIntoView?.({ block: 'nearest' }); }
  }
  /** Le cercle suit sa cible, bouton ou bâtiment. */
  private tutoRing() {
    const r = this.q('#tring'); if (this.tuto < 0 || this.q('#tuto').hidden) return; const { sel, n } = this.tutoAt, R = this.root.getBoundingClientRect(); let x = 0, y = 0, w = 0, h = 0;
    if (sel) { const b = this.q(sel)?.getBoundingClientRect(); if (b) { x = b.left - R.left - 5; y = b.top - R.top - 5; w = b.width + 10; h = b.height + 10; if (b.width < 2) w = 0; } } else if (n) { const c = center(n), p = this.map.toScreen(c.x, c.y - 20), z = this.map.cam.z; w = 250 * z; h = 190 * z; x = p.x - w / 2; y = p.y - h / 2; }
    r.hidden = !w; if (w) { r.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`; r.style.width = w.toFixed(1) + 'px'; r.style.height = h.toFixed(1) + 'px'; r.classList.toggle('round', !!n); }
  }

  // ---------- actions ----------
  act(a: string, arg: string) {
    const { app } = this, sim = app.sim, id = +arg;
    switch (a) {
      case 'goal': { const g = sim.s.play.goals.find(x => x.done); if (g) this.claim(g.id); else if (this.sheet?.name === 'missions') this.close(); else this.open('missions'); break; }
      case 'claim': this.claim(id, (this.root.querySelector(`[data-act=claim][data-arg="${id}"]`) as HTMLElement | null)?.getBoundingClientRect()); break;
      case 'swap': sim.swapGoal(id); this.sheetKey = ''; break;
      case 'booster': { const d = app.balance.missions.boosters.find(x => x.id === arg); if (this.try_(sim.useBooster(arg), d ? `${d.name} : c'est parti` : '', 'boost')) { this.vibrate(40); if (d?.satisfaction) this.map.life.fireworks(9); this.close(); } break; }
      case 'news': { const [k, v] = (this.newsQ.shift() ?? '').split(':'); this.showNews(); if (k === 'f') this.open('fraude'); else if (k === 'rank') this.open('missions'); else if (k) { app.network = false; this.tab = k === 's' ? 'net' : 'prod'; this.filter = 'tout'; this.open('production'); this.hot = v; } break; }
      case 'care': this.askCare(arg); break; case 'care!': this.doCare(arg); break;
      case 'careall': this.careAll = arg === '1'; this.sheetKey = ''; break;
      case 'autorenew': sim.s.autoRenew = !sim.s.autoRenew; this.sheetKey = ''; break;
      case 'move': { const n = sim.node(id); if (!n || n.kind === 'district') break; this.close(); app.network = false; app.mode = { t: 'place', kind: n.kind, type: n.type, i: n.i, j: n.j, move: id, rot: n.rot }; this.map.focus(n); break; }
      case 'tuto': this.setModal(''); this.tuto = 0; break; case 'tutoskip': this.tutoEnd(false); break; case 'tutonext': if (this.tuto >= 3) this.tutoEnd(true); else this.tuto++; break;
      case 'notuto': app.prefs.tuto = true; app.savePrefs(); this.setModal(''); break;
      case 'carnet': this.setModal('carnet'); break;
      case 'versions': this.setModal('versions', { from: arg }); break;
      case 'journal': this.open('journal'); break;
      case 'music': app.prefs.music = !app.prefs.music; app.savePrefs(); this.sound.volume(); this.sheetKey = ''; break;
      case 'lively': app.prefs.lively = !app.prefs.lively; app.savePrefs(); this.sheetKey = ''; break;
      case 'autoslow': app.prefs.autoSlow = !app.prefs.autoSlow; app.savePrefs(); this.sheetKey = ''; break;
      case 'choose': this.pick = id; this.sound.play('select'); this.setModal('event', {}, true); break;
      case 'speed': { const sp = this.q('#speed'); if (this.root.classList.contains('tel') && !sp.classList.contains('open')) { sp.classList.add('open'); clearTimeout(this.spT); this.spT = window.setTimeout(() => sp.classList.remove('open'), 5000); break; } sp.classList.remove('open'); app.setSpeed(id); break; }
      case 'mapon': app.prefs.mini = !app.prefs.mini; app.savePrefs(); break;
      case 'pause': app.togglePause(); break;
      case 'tab':
        if (arg === 'reseau') { const on = !app.network || !!this.sheet; this.close(); app.network = on; app.mode = { t: 'idle' }; }
        else if (this.sheet?.name === arg) this.close(); else { app.network = false; if (arg === 'production') this.tab = 'prod'; this.open(arg); } break;
      case 'open': if (arg === 'postes') { this.tab = 'net'; this.open('production'); } else if (arg.startsWith('line:')) this.open('line', +arg.slice(5)); else this.open(arg); break;
      case 'options': this.open('options'); break;
      case 'close': this.close(); break;
      case 'seg': this.tab = arg; break; case 'filter': this.filter = arg; break;
      case 'node': { const n = sim.node(id); if (n) { this.open('node', id); this.map.focus(n, true); } break; }
      case 'build': { const [kind, type] = arg.split(':') as [Place, string]; this.close(); app.network = false; const at = this.map.freeSpot(type); app.mode = { t: 'place', kind, type, ...at }; const c = center(at); this.map.focusAt(c.x, c.y); break; }
      case 'line': this.close(); app.mode = { t: 'line', a: arg ? id : null, b: null }; break;
      case 'turn': { const m = app.mode; if (m.t !== 'place') break; m.rot = sim.turned(m); this.sound.play('tap'); this.vibrate(10); break; }
      case 'rotate': if (this.try_(sim.rotate(id), '', 'tap')) this.vibrate(10); break;
      case 'cancel': app.mode = { t: 'idle' }; break;
      case 'confirm': this.confirm(); break;
      case 'shed': sim.toggleShed(id); this.vibrate(80); this.sound.play('zap'); this.crisisKey = ''; break;
      case 'tariff': sim.setTariff(id); break; case 'rd': sim.setRd(id); break;
      case 'auto': sim.s.autoRepair = !sim.s.autoRepair; this.sheetKey = ''; break;
      case 'fixall': if (this.try_(sim.fixAll(), 'Équipes en route, réseau remis en état', 'build')) { this.vibrate(30); this.close(); } break;
      case 'upgrade': if (this.try_(sim.upgrade(id), 'Ouvrage renforcé', 'build')) this.shine(id); break;
      case 'grow': if (this.try_(sim.grow(id), 'Travaux lancés, la centrale continue de produire', 'build')) this.shine(id); break;
      case 'modernize': if (this.try_(sim.modernize(id), 'Remis à neuf', 'build')) this.shine(id); break;
      case 'repair': this.try_(sim.repair(id), 'Équipe envoyée', 'build'); break;
      case 'release': this.try_(sim.releaseWater(id), 'Vannes ouvertes'); break;
      case 'tower': this.try_(sim.addTower(id), 'Tour construite', 'build'); break;
      case 'emergency': this.try_(sim.emergency(id), 'Refroidissement d\'appoint en marche'); break;
      case 'boost': this.setModal('ask', { title: 'Forcer la puissance ?', text: `+${pct(app.balance.nuclear.boost.mwShare)} de puissance pendant ${app.balance.nuclear.boost.weeks} semaines.${sim.has('safeNuclear') ? '' : ' Si l\'eau manque, le cœur peut fondre et la centrale est perdue.'}`, yes: `Forcer, ${money(app.balance, sim.scaled(app.balance.nuclear.boost.cost))}`, act: 'boost!', arg }); break;
      case 'boost!': this.setModal(''); this.try_(sim.boost(id), 'Puissance forcée'); break;
      case 'demolish': { const x = sim.line(id) ?? sim.node(id); if (x) this.setModal('ask', { title: 'Démolir ?', text: `${sim.nameOf(x)}. Tu récupères ${money(app.balance, sim.refundOf(x))}.`, yes: 'Démolir', act: 'demolish!', arg }); break; }
      case 'demolish!': this.setModal(''); sim.demolish(id); if (this.sheet?.arg === id) this.close(); break;
      case 'tech': this.tech = arg; break;
      case 'research': if (this.try_(sim.research(arg), '', 'done')) this.vibrate(30); break;
      case 'buyrp': this.try_(sim.buyRP(), '+1 point de recherche'); break;
      case 'agent': this.try_(sim.assignAgent(id), '', 'tap'); break;
      case 'hire': this.try_(sim.hireAgent(), 'Nouvel agent recruté'); break;
      case 'dealgo': this.deal = S.newDeal(app); app.busy = true; this.panelKey = ''; this.sound.play('tap'); break;
      case 'dealsign': this.sign(); break;
      case 'dealend': this.deal = null; this.open('ville'); break;
      case 'hunt': this.huntState = S.newHunt(app, id); this.open('hunt', id); app.busy = true; break;
      case 'probe': this.probe(id); break;
      case 'huntend': { const h = this.huntState, n = h && sim.node(h.node); this.huntState = null; app.busy = false; if (h?.over === 'won' && n) { this.close(); this.map.focus(n); const c = center(n); this.map.life.chase(c); this.toast('Voleur arrêté'); } else this.open('fraude'); break; }
      case 'crepair': this.try_(sim.crisisRepair(id), '', 'build'); this.crisisKey = ''; break;
      case 'cimport': sim.crisisImport(!sim.s.crisis?.importing); this.crisisKey = ''; break;
      case 'cshed': this.setModal('shed'); break;
      case 'cgiveup': sim.endCrisis(false); break;
      case 'choice': { if (this.pick === null || sim.choices[this.pick]?.blocked) break; const t = sim.choices[this.pick]?.c.title; sim.choose(this.pick); this.pick = null; this.setModal(''); this.sound.play('coin'); this.unpark(); this.toast(`Ton choix : ${t}. Il est noté dans le journal.`); break; }
      case 'debug': app.prefs.debug = !app.prefs.debug; app.savePrefs(); this.sheetKey = ''; break;
      case 'sound': app.prefs.sound = !app.prefs.sound; app.savePrefs(); this.sound.volume(); this.sheetKey = ''; break;
      case 'import': (this.q('#file') as HTMLInputElement).click(); break;
      case 'report': this.setModal('report'); break;
      case 'restart': this.setModal('ask', { title: 'Nouvelle partie ?', text: 'La sauvegarde automatique sera remplacée. Tes 3 emplacements restent intacts.', yes: 'Recommencer', act: 'new', arg: '' }); break;
      case 'new': this.setModal('level', { from: app.started && sim.s.outcome !== 'bankrupt' ? 'game' : 'title' }); break;
      case 'newlevel': app.prefs.level = arg; app.savePrefs(); this.setModal('maps'); break;
      case 'newmap': this.start(century(app.balance, arg === 'hasard' ? { id: arg, seed: (Date.now() % 1e9) | 0 } : { id: arg })); break;
      case 'daily': this.setModal('daily'); break;
      case 'playdaily': this.start(daily(app.balance), 'normal'); break;
      case 'scenarios': this.setModal('scenarios'); break;
      case 'scenario': { const x = app.balance.scenarios.find(q => q.id === arg); if (x) this.start(scenario(x)); break; }
      case 'trophies': this.setModal('trophies', { from: arg }); break;
      case 'compare': { const c = readCode((this.q('#code') as HTMLInputElement).value), mine = c ? app.records()['day:' + c.day]?.score : undefined; this.setModal('daily', { cmp: !c ? 'Code non reconnu.' : mine === undefined ? `Son score : ${c.score}. Tu n'as pas joué le défi du ${c.day === today() ? 'jour' : c.day}.` : `Lui : ${c.score}. Toi : ${mine}. ${mine > c.score ? 'Tu gagnes !' : mine < c.score ? 'À toi de le battre.' : 'Égalité.'}` }); break; }
      case 'copy': navigator.clipboard?.writeText(arg).then(() => this.toast('Code copié'), () => this.toast('Sélectionne le code pour le copier', true)); break;
      case 'remind': remind(app, !app.prefs.remind).then(() => { this.sheetKey = ''; }); break;
      case 'fund': { const r = sim.fund(arg); if (this.try_(r, 'Grand projet lancé', 'win')) { this.map.life.fireworks(8); this.vibrate(40); app.trophies(); } break; }
      case 'level': sim.s.level = arg; sim.s.play.easy = Math.min(sim.s.play.easy ?? 9, app.balance.levels.findIndex(l => l.id === arg)); this.sheetKey = ''; break;
      case 'resume': if (app.load('auto')) { this.map.focusAt(MAP.start.focus[0], MAP.start.focus[1]); this.setModal('back'); } break;
      case 'loads': this.setModal('saves', { from: arg }); break;
      case 'load': if (app.load(arg)) { this.map.focusAt(MAP.start.focus[0], MAP.start.focus[1]); this.setModal('back'); } break;
      case 'save': this.toast(app.save(arg) ? 'Partie sauvegardée' : 'Sauvegarde impossible sur ce navigateur', !app.save(arg)); this.setModal('saves', { from: 'game' }); break;
      case 'titleopt': this.setModal('titleopt'); break;
      case 'title': this.setModal(app.started ? '' : 'title'); break;
      case 'dismiss': this.setModal(''); break;
      case 'careyes': sim.s.autoRenew = true; sim.s.autoRepair = true; this.setModal(''); this.toast('Les équipes s\'en chargent. Tu peux changer cela dans Entretien.'); break;
      case 'shop': this.setModal('shop', { from: arg }); break;
      case 'gift': this.setModal('gift'); break;
      case 'giftget': { const n = claimLogin(app.balance); if (n) { this.sound.play('coins'); this.toast(`+${n} pièces d'or`); } this.setModal('title'); break; }
      case 'giftx2': rewarded(app.balance, 'login').then(ok => { if (!ok) return; const n = claimLogin(app.balance, true); if (n) { this.sound.play('coins'); this.toast(`+${n} pièces d'or`); } this.setModal('title'); }); break;
      case 'adcoins': rewarded(app.balance, 'coins').then(ok => { if (!ok) return; const n = earn(app.balance.shop.ads.coins); this.sound.play('coins'); this.toast(`+${n} pièces d'or`); this.setModal('shop', { from: arg }); }); break;
      case 'double': { const g = this.gain; if (!g || g.doubled || !g.coins) break; rewarded(app.balance, 'double').then(ok => { if (!ok) return; g.doubled = true; earn(g.coins); this.sound.play('coins'); this.toast(`+${g.coins} pièces d'or`); this.setModal(this.modalName, {}, true); }); break; }
      case 'buy': { const [item, from] = arg.split(':'), it = app.balance.shop.items.find(x => x.id === item), c = sim.canBuy(item); if (!it) break;
        if (!c.ok || wallet().coins < it.price) { this.sound.play('bad'); this.toast(c.ok ? 'Pas assez de pièces d\'or' : c.reason, true); break; }
        if (sim.buy(item).ok && spend(it.price)) { this.sound.play('coins'); this.toast(`${it.name} : c'est fait`); this.sheetKey = ''; } this.setModal('shop', { from }); break; }
      case 'rechance': { const it = app.balance.shop.items.find(x => x.chance), again = () => { if (app.retry(true)) { this.setModal(''); this.toast(`Nouvelle chance : te revoilà en ${app.sim.year}`); } }; if (!it || !app.chance(true) || !sim.canBuy(it.id).ok) break;
        if (arg === 'ad') rewarded(app.balance, 'chance').then(ok => { if (ok) again(); }); else if (spend(it.price)) again(); else { this.sound.play('bad'); this.toast('Pas assez de pièces d\'or', true); } break; }
      case 'retry': if (app.retry()) { this.setModal(''); this.toast(`Seconde chance : te revoilà en ${app.sim.year}`); } break;
      case 'continue': if (sim.s.outcome === 'finished') sim.s.outcome = 'playing'; { const r = sim.s.reports[sim.s.reports.length - 1]; if (this.modalName === 'report' && r?.milestone?.ok) this.map.life.parade(); } this.setModal(''); app.setSpeed(app.lastSpeed); this.unpark(); break;
    }
    this.refresh();
  }
  private start(game: GameMode, level = this.app.prefs.level) { void between(this.app.balance, countGame()); this.gain = null;
    const { app } = this; app.reset(undefined, undefined, level, game); app.started = true; this.map.focusAt(MAP.start.focus[0], MAP.start.focus[1]); this.setModal('intro');
  }
  private probe(k: number) {
    const h = this.huntState; if (!h || h.over || h.seen[k] !== undefined) return; const d = S.huntDistance(h, k); h.seen[k] = d; h.left--;
    if (d === 0) { h.over = 'won'; h.gain = this.app.sim.hunt(h.node, true); this.sound.play('win'); this.vibrate([30, 40, 80]); } else { this.sound.play(d === 1 ? 'warn' : 'tap'); if (h.left <= 0) this.huntLost(); } this.panelKey = '';
  }
  /** Fin de la négociation : le prix affiché devient celui du contrat. */
  private sign(late = false) { const d = this.deal; if (!d || d.over) return; d.over = late ? 'late' : 'signed'; const F = this.app.balance.economy.fuelDeal; d.factor = late ? 1 + F.swing * F.late : S.dealAt(d, d.t); this.app.sim.signFuel(d.factor); d.factor = this.app.sim.fuelFactor; this.app.busy = false; this.vibrate(30); this.sound.play(d.factor <= 1 ? 'win' : 'bad'); this.panelKey = ''; }
  private huntLost() { const h = this.huntState!; h.over = 'lost'; this.app.sim.hunt(h.node, false); this.sound.play('bad'); this.panelKey = ''; }
  private tap(x: number, y: number) {
    const { app, map } = this, sim = app.sim, n = map.pick(x, y), m = app.mode; if (!app.started || app.busy || sim.s.crisis) return;
    if (m.t === 'place') { const a = anchorAt(x, y); m.i = a.i; m.j = a.j; }
    else if (m.t === 'line') { if (!n) this.toast('Touche un bâtiment'); else if (m.a === null) m.a = n.id; else if (n.id !== m.a) m.b = n.id; this.sound.play('tap'); }
    else if (n) this.open('node', n.id); else { const l = map.pickLine(x, y); if (l) this.open('line', l.id); else this.close(); }
    this.refresh();
  }
  private confirm() {
    const { app } = this, sim = app.sim, m = app.mode;
    if (m.t === 'place' && m.move !== undefined) { const n = sim.node(m.move)!; if (n.i === m.i && n.j === m.j) { sim.rotate(m.move, m.rot); this.sound.play('build'); this.vibrate(30); app.mode = { t: 'idle' }; return; }
      const r = sim.move(m.move, m.i, m.j); if (r.ok && m.rot !== undefined) sim.rotate(m.move, m.rot); if (this.try_(r, r.ok && !r.cost ? 'Déplacé, gratuit pendant le chantier' : 'Ouvrage déplacé, ses lignes ont suivi', 'build')) { this.vibrate(30); app.mode = { t: 'idle' }; } }
    else if (m.t === 'place') {
      const r = m.kind === 'plant' ? sim.placePlant(m.type, m.i, m.j, m.rot) : sim.placeSubstation(m.type, m.i, m.j, m.rot);
      if (this.try_(r, '', 'build') && r.ok) { this.vibrate(30); app.mode = { t: 'line', a: r.id, b: null }; }
    } else if (m.t === 'line' && m.a !== null && m.b !== null) { const b = m.b, r = sim.addLine(m.a, b); if (this.try_(r, `Ligne vers ${sim.node(b)?.name}, prête dans ${app.balance.network.lineBuildWeeks} semaines`, 'line')) { this.vibrate(20); app.mode = { t: 'idle' }; } }
  }
  private async importJson(inp: HTMLInputElement) {
    const fs = [...(inp.files ?? [])]; inp.value = ''; if (!fs.length) return;
    try { const { balance, errors } = readBalance(...await Promise.all(fs.map(async f => JSON.parse(await f.text())))); if (errors.length) { this.setModal('jsonerr', errors); return; } this.app.reset(balance); this.app.started = true; this.toast('Équilibrage chargé, nouvelle partie'); }
    catch (e) { this.setModal('jsonerr', ['Fichier JSON illisible : ' + (e as Error).message]); }
  }
  private event(e: GameEvent) {
    const { app } = this, slow = () => { if (app.calmDown()) this.bump('#speed'); }, P = (s: string) => this.sound.play(s);
    if (e.type === 'era') this.map.life.fireworks(10);
    switch (e.type) {
      case 'deficit': slow(); this.vibrate(40); P('warn'); this.toast('Déficit : construis une centrale ou déleste un quartier', true); break;
      case 'blackout': slow(); this.vibrate([120, 60, 120]); P('dark'); this.map.shake(); this.toast('Blackout', true); break;
      case 'crisis': this.park(); app.network = false; app.setSpeed(1); this.guard(); this.vibrate([200, 80, 200]); P('dark'); P('alarm'); this.map.shake(); break;
      case 'crisisWon': app.trophies(); app.setSpeed(0); P('win'); this.guard(); this.map.life.fireworks(8); this.setModal('msg', { title: 'Réseau rétabli', text: 'Tu as évité la coupure générale. Les habitants te font davantage confiance.' }); break;
      case 'crisisLost': app.setSpeed(0); P('dark'); this.guard(); this.setModal('msg', { title: 'Blackout total', text: `Le réseau reste coupé ${app.balance.blackout.durationWeeks} semaines. Profites-en pour construire ou réparer.` }); break;
      case 'weather': slow(); if (app.sim.s.pending) { P('event'); this.vibrate(30); this.park(); this.pick = null; this.setModal('event'); this.guard(); } else this.toast(e.text); break;
      case 'report': slow(); this.setModal('report'); this.guard(); P('done'); break;
      case 'goal': P('goal'); this.vibrate(30); this.bump('#goal'); this.toast(`Mission réussie : ${e.text}`); break;
      case 'rank': earn(app.balance.shop.earn.rank); break;
      case 'streak': P('win'); this.map.life.fireworks(5); this.toast(e.text); break;
      case 'streakEnd': this.toast(e.text, true); break;
      case 'era': P('win'); break;
      case 'final': this.result = app.record(); this.gain = { coins: app.payout(this.result.parts.total), doubled: false }; app.trophies(this.result.parts.total); app.setSpeed(0); P('win'); this.guard(); this.map.life.fireworks(20); this.setModal('report'); break;
      case 'bankrupt': this.result = app.record(); this.gain = { coins: app.payout(this.result.parts.total), doubled: false }; app.setSpeed(0); P('dark'); this.guard(); this.back = null; app.mode = { t: 'idle' }; this.close(); this.setModal('bankrupt'); break;
      case 'meltdown': app.setSpeed(0); P('alarm'); this.guard(); this.map.shake(); this.vibrate([300, 100, 300]); this.setModal('msg', { title: 'Accident nucléaire', text: `${e.text}. Le réacteur est détruit et la confiance s'effondre. La réparation coûtera très cher.` }); break;
      case 'repaired': { const n = app.sim.node(+(e.ref ?? 0)), p = n ? center(n) : this.map.mid(+(e.ref ?? 0)); if (p) this.map.life.repaired(p); break; }
      case 'break': {
        // une panne isolée s'annonce ; au-delà, tout est résumé dans la pastille d'alerte
        if (this.offerCare()) break; const n = app.sim.trouble.broken.length; if (n < 2) { P('zap'); slow(); this.toast(e.text, true); }
        else if (n >= 3 && !this.calmed) { this.calmed = true; P('warn'); // en plein chantier, on ralentit sans rien fermer ; sinon pause et fiche des pannes
          if (this.sheet || app.mode.t !== 'idle') { slow(); this.toast(`${n} pannes sur le réseau, touche « Voir »`, true); } else { app.setSpeed(0); this.q('#toast').hidden = true; this.open('pannes'); this.guard(700); } } break; } case 'scram': slow(); P('alarm'); this.toast(e.text, true); break; case 'warn': P('warn'); this.toast(e.text, true); break;
      case 'fraudFound': slow(); case 'fraudClue': P('warn'); this.toast(e.text); break; case 'built': case 'town': P('done'); this.toast(e.text); break; case 'tech': case 'unlock': { P('done'); const F = app.sim.fresh.filter(x => x[0] !== 't'); if (!F.length) this.toast(e.text); else for (const x of F) this.news(x); break; }
      default: this.toast(e.text);
    }
  }
  /** Quand les pannes s'accumulent, on propose une seule fois de confier la modernisation aux équipes. */
  private offerCare() {
    const { app } = this, s = app.sim.s; if (s.play.offered || s.autoRenew || s.crisis || this.modalName || app.mode.t !== 'idle' || s.year.failures < 3) return false;
    s.play.offered = true; this.sound.play('warn'); this.setModal('care'); this.guard(); return true;
  }
  toast(t: string, bad = false) { const el = this.q('#toast'); el.textContent = t; el.className = bad ? 'bad' : ''; el.hidden = false; this.toastT = 3600; }

  // ---------- fiches, panneaux, fenêtres ----------
  /** Élément mis en avant à l'ouverture de la liste de construction. */
  hot = '';
  private markSeen() { const n = this.sheet?.name, sim = this.app.sim; if (n === 'production') sim.see(sim.fresh.filter(x => x[0] === (this.tab === 'prod' ? 'p' : 's'))); else if (n === 'recherche') sim.see(sim.fresh.filter(x => x[0] === 't')); else if (n === 'fraude') sim.see(['f:fraude']); }
  open(name: string, arg?: number) { this.markSeen(); this.hot = ''; if (this.sheet?.name !== name) this.q('#sheet').classList.remove('tall'); this.sheet = { name, arg }; this.sheetKey = this.panelKey = ''; this.app.selected = name === 'node' ? arg! : null; this.app.mode = { t: 'idle' }; }
  close() { this.markSeen(); if (this.deal) { this.sign(); this.deal = null; } if (this.huntState && !this.huntState.over) this.huntLost(); this.huntState = null; if (this.sheet?.name === 'hunt') this.app.busy = false; this.sheet = null; this.app.selected = null; }
  setModal(kind: string, data: any = {}, keep = false) {
    const el = this.q('#modal'); if (!keep) { this.guardEnd = 0; this.root.classList.remove('guard'); } this.modalName = kind; el.hidden = !kind; if (this.sheet?.name !== 'hunt' && !(this.deal && !this.deal.over)) this.app.busy = !!kind && kind !== 'shed'; if (!kind) { el.innerHTML = ''; return; }
    el.className = kind; el.innerHTML = S.modal({ app: this.app, hud: this }, kind, data); if (kind === 'title') living(el.querySelector('.tart')!, () => this.app.prefs.lively);
  }

  // ---------- rafraîchissement ----------
  frame(ms: number) {
    this.placeBadges(); this.tutoRing(); if (this.toastT > 0 && (this.toastT -= ms) <= 0) this.q('#toast').hidden = true;
    if (this.guardEnd && performance.now() > this.guardEnd) this.root.classList.remove('guard'); if (this.newsT > 0 && this.newsQ.length && !this.app.busy && (this.newsT -= ms) <= 0) { this.newsQ.shift(); this.showNews(); }
    const D = this.deal; if (D && !D.over) { D.t += Math.min(ms, 250) / 1000; if (D.t >= D.total) { D.t = D.total; this.sign(true); } else { const p = this.root.querySelector('#panel .deal path.now'); if (p) { const g = S.dealPath(D); p.setAttribute('d', g.d); const c = this.root.querySelector('#panel .deal circle')!; c.setAttribute('cy', String(g.y)); c.setAttribute('class', g.up ? 'up' : ''); } } }
    const h = this.huntState; if (h && !h.over && (h.time -= ms / 1000) <= 0) { h.time = 0; this.huntLost(); }
    if ((this.slow += ms) > 110) { this.slow = 0; this.refresh(); const T = this.app.sim.totals; { const s = this.app.sim, fx = s.weatherDef()?.fx ?? '', go = this.app.started && this.app.speed > 0 && !this.app.busy; this.sound.scape({ load: T.capacity ? T.demand / T.capacity : 0, on: go && T.served > 0, day: s.light(), wind: s.s.wind * (fx === 'storm' || fx === 'wind' ? 1.4 : 1), rain: fx === 'storm' ? 1 : fx === 'rain' ? .7 : 0, mood: s.s.crisis && this.app.started ? 'crisis' : this.app.started ? s.era.theme as '1900' : '1900', playing: go, pan: this.map.life?.wx ?? 0 }); } }
  }
  private live(): Live {
    const { app } = this, sim = app.sim, s = sim.s, b = app.balance, T = sim.totals, o: Live = {}, w = T.worst;
    o.year = String(sim.year); [o.money, o.cur] = short(b, s.budget); o.power = w ? `−${mw(Math.max(.1, w.demand - w.capacity))}` : `${T.capacity >= 30 ? int(T.demand) : mw(T.demand)}/${T.capacity >= 30 ? int(T.capacity) : mw(T.capacity)}`; o.load = T.capacity ? Math.min(1, T.demand / T.capacity) : 0;
    const bo = s.nets.filter(n => n.status === 'blackout'); if (bo.length) o.banner = `Blackout, retour dans ${bo.reduce((a, n) => Math.max(a, n.weeksLeft), 0)} sem.`;
    if (s.weather) o.wx = `${sim.weatherDef()?.name}, encore ${s.weather.left > 60 ? `${Math.ceil(s.weather.left / b.time.weeksPerYear)} ans` : `${s.weather.left} sem.`}`;
    { const t = sim.trouble, P = (k: number, w: string) => k ? `${k} ${w}${k > 1 ? 's' : ''}` : ''; o.alarm = [P(t.broken.filter(x => !x.repair).length, 'panne'), P(t.hot.length, 'surcharge'), t.off.length ? `${P(t.off.length, 'quartier')} dans le noir` : ''].filter(Boolean).slice(0, 2).join(', '); }
    const bad = s.nodes.filter(n => n.broken || (n.kind === 'substation' && n.load > 1) || ['deficit', 'blackout'].includes(sim.netOf(n.id).status)).length, al = s.lines.filter(l => l.broken || l.load > 1).length + bad; o.netban = `${s.nodes.length - bad}/${s.nodes.length} nœuds stables, ${al ? `${al} alerte${al > 1 ? 's' : ''}` : 'aucune alerte'}`;
    { const G = [...s.play.goals].sort((x, y) => +y.done - +x.done || (sim.goalState(y).now / y.target) - (sim.goalState(x).now / x.target))[0]; if (G) { const q = sim.goalState(G); o.gText = sim.goalText(G); o.gW = q.now / q.target; o.gSub = G.done ? 'Touche pour ramasser' : `${G.kind === 'capacity' ? mw(q.now) : int(q.now)} sur ${G.kind === 'capacity' ? mw(q.target) : int(q.target)}`; o.gIcon = G.done ? 'ic_gift' : sim.missionDef(G.kind).icon; o.gDone = G.done; } }
    o.wind = pct(s.wind); S.live({ app, hud: this }, o); return o;
  }
  refresh() {
    const fresh = this.app.sim.fresh, { app } = this, sim = app.sim, m = app.mode, C: Ctx = { app, hud: this };
    if (this.theme !== sim.era.theme) { this.theme = sim.era.theme; const e = (ds.colors.eras as Record<string, Record<string, string>>)[this.theme] ?? ds.colors.eras['1900']; for (const k in e) this.root.style.setProperty('--' + k, e[k]); }
    // fiche du bas et panneau plein écran partagent le même mécanisme : on ne reconstruit que si la clé change
    const put = (sel: string, r: S.View | null, old: string) => { const el = this.q(sel), vis = !!r && m.t === 'idle'; el.hidden = !vis; if (r && r.key !== old) { const id = this.sheet!.name + (this.sheet!.arg ?? ''), keep = el.dataset.n === id, sc = [...el.querySelectorAll('.scroll')].map(x => [x.scrollTop, x.scrollLeft]); el.innerHTML = r.html; el.dataset.n = id; if (keep) el.querySelectorAll('.scroll').forEach((x, k) => { if (sc[k]) [x.scrollTop, x.scrollLeft] = sc[k]; }); else r.ready?.(el); } return r?.key ?? ''; };
    const full = this.sheet && S.PANELS.includes(this.sheet.name); const view = this.sheet ? S.view(C, this.sheet.name, this.sheet.arg) : null; if (this.sheet && !view) this.close();
    this.sheetKey = put('#sheet', full ? null : view, this.sheetKey); this.panelKey = put('#panel', full ? view : null, this.panelKey);
    const cr = sim.s.crisis, ce = this.q('#crisis'); ce.hidden = !cr || !app.started; if (cr) { const v = S.crisis(C); if (v.key !== this.crisisKey) { ce.innerHTML = v.html; this.crisisKey = v.key; } } else this.crisisKey = '';
    if (this.modalName === 'shed') { if (!cr) this.setModal(''); else { const h = S.modal(C, 'shed', {}), el = this.q('#modal'); if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; } } }
    const L = this.live();
    for (const x of this.root.querySelectorAll<HTMLElement>('[data-v]')) { const v = L[x.dataset.v!]; if (v !== undefined && x.textContent !== v) x.textContent = String(v); }
    for (const x of this.root.querySelectorAll<HTMLElement>('[data-w]')) { const v = `scaleX(${Math.min(1, +(L[x.dataset.w!] ?? 0)).toFixed(3)})`; if (x.style.transform !== v) x.style.transform = v; }
    for (const x of this.root.querySelectorAll<HTMLButtonElement>('[data-dis]')) x.disabled = !!L[x.dataset.dis!];
    for (const x of this.root.querySelectorAll<HTMLElement>('[data-show]')) x.hidden = !L[x.dataset.show!];
    const hud = this.q('#hud'), txt = hud.textContent! + hud.clientWidth; if (this.hudTxt !== txt || hud.scrollWidth > hud.clientWidth) { this.hudTxt = txt; for (let t = 1; t > .55; t -= .05) { hud.style.setProperty('--tight', String(t)); if (hud.scrollWidth <= hud.clientWidth) break; } }
    const st = sim.s.nets.map(n => n.status), dark = st.includes('blackout'), alert = dark || st.includes('deficit'), cls = (k: string, v: boolean) => this.root.classList.toggle(k, v);
    cls('crisis', dark); cls('alert', alert); cls('low', !alert && st.includes('warn')); cls('debt', sim.s.budget < 0); cls('oncrisis', !!cr && app.started); cls('net', app.network);
    this.q('#banner').hidden = !dark || !!cr; { const t = sim.trouble, k = t.broken.length + t.hot.length; if (!k) this.calmed = false; this.q('#alarm').hidden = !!cr || !app.started || (!k && !(t.off.length > 1 && sim.s.lines.length > 0)); }
    this.q('#wx').hidden = !sim.s.weather || !!cr || !this.q('#alarm').hidden; this.q('#netban').hidden = this.q('#legend').hidden = !app.network;
    const pi = ic(app.speed ? ds.icons.year : 'ic_pause'); if (this.q('#pp').dataset.h !== pi) { this.q('#pp').innerHTML = pi; this.q('#pp').dataset.h = pi; } this.q('#pYear').setAttribute('aria-label', `${sim.year}, ${app.speed ? 'mettre en pause' : 'reprendre'}`);
    this.root.querySelectorAll<HTMLElement>('#speed button').forEach((x, k) => x.setAttribute('aria-pressed', String(k === app.speed)));
    this.root.querySelectorAll<HTMLElement>('#nav button').forEach(x => { const a = x.dataset.arg!; x.setAttribute('aria-pressed', String(a === 'reseau' ? app.network : this.sheet?.name === a)); (x.querySelector('.dot') as HTMLElement).hidden = !(a === 'recherche' ? app.balance.techs.some(t => sim.techState(t) === 'ready') : a === 'ville' ? sim.s.thieves.some(t => t.found) : false); x.classList.toggle('fresh', app.started && fresh.some(q => q[0] === ({ production: 'p', reseau: 's', recherche: 't', ville: 'f' } as Record<string, string>)[a])); });
    this.root.querySelector('#nettools [data-act=open]')!.classList.toggle('fresh', fresh.some(q => q[0] === 's'));
    const th = this.tool(m), tool = this.q('#tool'); if (tool.dataset.h !== th) { tool.innerHTML = th; tool.dataset.h = th; }
    { const g = this.q('#goal'), gi = ic(String(L.gIcon ?? 'ic_star')), box = g.firstElementChild as HTMLElement; g.hidden = !app.started || !!cr || !!th || !L.gText; g.classList.toggle('done', !!L.gDone); if (box.dataset.h !== gi) { box.innerHTML = gi; box.dataset.h = gi; } }
    tool.hidden = !th; this.q('#nav').hidden = this.q('#row').hidden = !!th; this.q('#nettools').hidden = !!th || !app.network;
    this.tutoDraw(); { const k = app.started && !cr && !th; this.q('#care').hidden = !k; if (k) { const br = sim.trouble.broken.filter(x => !x.repair).length; const i = this.q('#care i'); i.textContent = br ? String(br) : ''; i.hidden = !br; this.q('#care').classList.toggle('bad', br > 0); } }
    const hint = th || this.sheet || !app.started || this.tuto >= 0 ? '' : this.hint(), hel = this.q('#hint'); hel.hidden = !hint; if (hint && hel.textContent !== hint) hel.textContent = hint;
    this.root.classList.toggle('mapon', !!app.prefs.mini); this.q('#mapbtn').setAttribute('aria-pressed', String(!!app.prefs.mini)); if (this.tutoAt?.sel?.startsWith('#speed') && this.tuto >= 0) this.q('#speed').classList.add('open'); this.q('#goal').style.setProperty('--p', String(L.gDone ? 1 : L.gW ?? 0));
    this.miniMap(); this.badgeSet(); this.debugText();
  }
  /** Mini-carte : terrain, réseau, quartiers sans courant et zone affichée. */
  private miniMap() {
    const { app, map } = this, sim = app.sim, box = this.q('#mini'), show = app.started && !sim.s.crisis; box.hidden = !show; if (!show || !map.mini) return;
    this.root.style.setProperty('--foot', this.q('#foot').offsetHeight + 'px'); { const g = this.q('#goal').offsetHeight; if (g) this.root.style.setProperty('--goalh', g + 'px'); }
    const day = sim.light() > .5, sc = this.q('#skychip'), icn = ic(day ? 'ic_sun' : 'ic_moon'), si = this.q('#sunic'); if (si.dataset.h !== icn) { si.innerHTML = icn; si.dataset.h = icn; } this.q('#windic').style.transform = `rotate(${Math.atan2(map.life.wy, map.life.wx).toFixed(2)}rad)`; sc.classList.toggle('nuit', !day); sc.setAttribute('aria-label', `${day ? 'Jour' : 'Nuit'}, vent ${pct(sim.s.wind)}`);
    const cv = box.firstElementChild as HTMLCanvasElement, w = cv.clientWidth * 2, h = cv.clientHeight * 2; if (!w) return; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    const c = cv.getContext('2d')!, kx = w / W, ky = h / H; c.drawImage(map.mini, 0, 0, w, h); if (!day) { c.fillStyle = 'rgba(10,22,56,.4)'; c.fillRect(0, 0, w, h); }
    c.lineWidth = 2.5; for (const l of sim.s.lines) { const a = center(sim.node(l.a)!), b = center(sim.node(l.b)!); c.strokeStyle = l.broken || l.load > 1 ? '#ef4444' : '#22303a'; c.beginPath(); c.moveTo(a.x * kx, a.y * ky); c.lineTo(b.x * kx, b.y * ky); c.stroke(); }
    for (const n of sim.s.nodes) { const p = center(n), off = n.kind === 'district' && sim.ready(n) && n.served <= 0, r = n.kind === 'district' ? 6 : 4.5; c.fillStyle = n.broken || off ? '#ef4444' : n.kind === 'district' ? '#fff3c4' : n.kind === 'plant' ? '#38bdf8' : '#e9c46a'; c.strokeStyle = '#12181f'; c.lineWidth = 1.5; c.beginPath(); if (n.kind === 'district') c.arc(p.x * kx, p.y * ky, r, 0, 7); else c.rect(p.x * kx - r, p.y * ky - r, r * 2, r * 2); c.fill(); c.stroke(); }
    const a = map.toWorld(0, 0), b = map.toWorld(map.vw, map.vh); c.strokeStyle = '#fff'; c.lineWidth = 3; c.strokeRect(a.x * kx + 1.5, a.y * ky + 1.5, (b.x - a.x) * kx - 3, (b.y - a.y) * ky - 3);
  }
  private tool(m: Mode): string {
    const { app } = this, sim = app.sim, b = app.balance, turn = `<button class="cta ghost turn" data-act="turn" aria-label="Tourner le bâtiment">${ic('ic_turn')}<span>Tourner</span></button>`;
    if (m.t === 'place' && m.move !== undefined) {
      const n = sim.node(m.move); if (!n) { app.mode = { t: 'idle' }; return ''; } const still = n.i === m.i && n.j === m.j, spun = still && m.rot !== n.rot, why = still ? null : sim.canMove(n.id, m.i, m.j), cost = sim.moveCost(n.id, m.i, m.j), poor = sim.s.budget < cost;
      return `<p>${esc(spun ? 'Touche Valider pour garder ce sens' : still ? `Fais glisser ${n.name} vers sa nouvelle place` : why ?? (poor ? 'Budget insuffisant' : sim.ready(n) ? 'Ses lignes suivent. Touche Déplacer pour valider.' : 'Encore en chantier : le déplacement est gratuit'))}</p><button class="cta ghost" data-act="cancel">Annuler</button>${turn}<button class="cta" data-act="confirm" ${(still && !spun) || why || (!still && poor) ? 'disabled' : ''}>${spun ? 'Valider' : 'Déplacer'} <em>${still ? '' : cost ? money(b, cost) : 'Gratuit'}</em></button>`;
    }
    if (m.t === 'place') {
      const why = sim.canPlace(m.i, m.j, m.type), cost = m.kind === 'plant' ? sim.plantCost(m.type) : sim.subCost(m.type), d = m.kind === 'plant' ? sim.plantDef(m.type) : null;
      const extra = d?.flowNominal || d?.flowRequired ? S.waterHint(sim, m.type, m.i, m.j) : '';
      return `<p>${why ?? (extra || 'Fais glisser le bâtiment, puis valide')}</p><button class="cta ghost" data-act="cancel">Annuler</button>${turn}<button class="cta" data-act="confirm" ${why || sim.s.budget < cost ? 'disabled' : ''}>Bâtir <em>${money(b, cost)}</em></button>`;
    }
    if (m.t !== 'line') return '';
    const a = m.a !== null ? sim.node(m.a) : null, c = m.b !== null ? sim.node(m.b) : null; if (m.a !== null && !a) { app.mode = { t: 'idle' }; return ''; }
    const far = !!a && !c && !sim.s.nodes.some(n => sim.checkLine(a.id, n.id).ok);
    if (!a) return `<p>Touche le bâtiment de départ</p><button class="cta ghost" data-act="cancel">Annuler</button>`;
    if (far) return `<p>${esc(a.name)} est trop loin du réseau. Pose un poste source entre les deux, il servira de relais.</p><button class="cta ghost" data-act="cancel">Plus tard</button><button class="cta" data-act="${sim.bestSub ? 'build' : 'open'}" data-arg="${sim.bestSub ? 'substation:' + sim.bestSub.id : 'recherche'}">${sim.bestSub ? 'Poste source' : 'Recherche'}</button>`;
    if (!c) return `<p>Relier ${esc(a.name)} : touche un bâtiment en vert</p><button class="cta ghost" data-act="cancel">Plus tard</button>`;
    const r = sim.checkLine(a.id, c.id), cost = sim.lineCost(sim.lineLength(a, c), b.lineTypes[0].id);
    return `<p>${r.ok ? `Ligne de ${esc(a.name)} à ${esc(c.name)}` : esc(r.reason)}</p><button class="cta ghost" data-act="cancel">Annuler</button><button class="cta" data-act="confirm" ${r.ok ? '' : 'disabled'}>Relier <em>${money(b, cost)}</em></button>`;
  }
  private hint() {
    const sim = this.app.sim, s = sim.s; if (s.tick > 200) return '';
    if (!s.nodes.some(n => n.kind === 'plant')) return 'Ouvre Production et pose ton premier moulin au bord du fleuve.';
    if (!s.lines.length) return 'Ouvre Réseau, puis Ligne, et relie le moulin à Valbourg.';
    if (!this.app.speed && s.tick < 30) return 'Lance le temps avec les boutons de vitesse.';
    if (sim.techState(this.app.balance.techs.find(t => t.id === 'dynamos') ?? this.app.balance.techs[0]) === 'ready') return 'Ouvre Recherche et débloque les dynamos à vapeur, pour passer au charbon.';
    if (sim.districts.some(d => sim.ready(d) && !sim.linesOf(d.id).length)) return 'Un quartier attend le courant : touche-le, puis Raccorder.';
    return '';
  }

  // ---------- badges ancrés à la carte ----------
  private want: { id: string; x: number; y: number }[] = [];
  private badgeSet() {
    const { app } = this, sim = app.sim, out: { id: string; x: number; y: number; html: string; cls: string }[] = [], warn = ic(ds.icons.alert);
    const on = (n: GNode, cls: string, html: string, dy = 80) => { const c = center(n); out.push({ id: 'n' + n.id, x: c.x, y: c.y - (app.network ? 42 : dy), cls, html }); };
    const m = app.mode;
    if (m.t === 'line' && m.a !== null && m.b !== null) { const c = sim.node(m.b), a = sim.node(m.a); if (c && a) { const r = sim.checkLine(m.a, m.b); on(c, r.ok ? 'good' : 'crit', r.ok ? money(app.balance, r.cost) : esc(r.reason)); } }
    else if (m.t === 'idle') {
      const lab = app.network && (sim.s.nodes.length <= 16 || this.map.cam.z > .62);
      for (const n of sim.s.nodes) {
        const net = sim.netOf(n.id), high = n.kind === 'plant' ? 130 : 84;
        if (n.repair) on(n, 'mute', `${ic(ds.icons.repair)}${n.repair} sem.`, high); else if (n.broken) on(n, 'crit', `${warn}${n.fire ? 'Incendie' : 'En panne'}`, high);
        else if (!sim.ready(n)) on(n, 'mute', `${ic(ds.icons.repair)}${n.readyTick - sim.s.tick} sem.`);
        else if (n.kind === 'district' && sim.s.thieves.some(t => t.node === n.id && t.found)) on(n, 'good', `${ic(ds.icons.fraud)}Voleur localisé`);
        else if (n.kind === 'district' && n.shed !== 'none') on(n, 'warn', `${warn}Délesté`); else if (n.kind === 'district' && net.status === 'blackout') on(n, 'crit', `${warn}Blackout`); else if (n.kind === 'district' && !net.capacity) on(n, 'warn', `${warn}Non raccordé`);
        else if (n.scram) on(n, 'crit', `${warn}Arrêt d'urgence`, high); else if (n.kind === 'substation' && n.load > 1) on(n, 'crit', `${warn}Poste ${pct(n.load)}`);
        else if (n.kind === 'plant' && n.id === net.nodes.find(i => { const q = sim.node(i)!; return q.kind === 'plant' && sim.up(q); }) && ['deficit', 'warn', 'idle'].includes(net.status)) {
          if (net.status === 'deficit') on(n, 'crit big', `${warn}<span><b>Déficit, ${Math.ceil(net.load * 100)}${NB}%</b><small>Coupure dans ${net.weeksLeft} sem.</small></span>`, high); else if (net.status === 'warn') on(n, 'warn', `${warn}Charge ${pct(net.load)}`, high); else on(n, 'warn', `${warn}Non raccordée`, high);
        } else if (lab) { const c = center(n); out.push({ id: 'n' + n.id, x: c.x, y: c.y + 78, cls: 'lab', html: `<b>${esc(n.name)}</b>${n.kind === 'plant' && sim.plantDef(n.type).storage ? `${Math.round(n.eff * 100)}${NB}%, ${mw(n.prod)}/${mw(sim.defOf(n).mw)}` : n.kind === 'plant' ? `${mw(n.prod)}/${mw(n.avail)}` : mw(n.kind === 'district' ? n.demand : sim.capacityOf(n))}${NB}MW` }); }
      }
      const hot = sim.s.lines.filter(l => l.broken || l.load > 1).sort((a, b) => +b.broken - +a.broken || b.load - a.load).slice(0, 7);
      for (const l of hot) { const p = this.map.mid(l.id); if (p) out.push({ id: 'l' + l.id, x: p.x, y: p.y - 6, cls: 'crit', html: l.repair ? `${ic(ds.icons.repair)}${l.repair} sem.` : l.broken ? `${warn}Ligne rompue` : `${warn}Ligne ${pct(l.load)}` }); }
    }
    if (app.prefs.debug) for (const l of sim.s.lines) if (!out.some(q => q.id === 'l' + l.id)) { const p = this.map.mid(l.id); if (p) out.push({ id: 'l' + l.id, x: p.x, y: p.y, cls: 'dbg', html: sim.ready(l) ? `${mw(Math.abs(l.flow))}/${mw(sim.capacityOf(l))}` : 'chantier' }); }
    // Plus de trois alertes : de simples pastilles, le détail est dans la fiche « Voir ».
    const rank = (c: string) => c.includes('big') ? 0 : c.startsWith('crit') ? 1 : c.startsWith('good') ? 2 : c.startsWith('warn') ? 3 : 4; out.sort((a, b) => rank(a.cls) - rank(b.cls));
    if (m.t === 'idle' && out.filter(q => /^(crit|warn)/.test(q.cls)).length > 3) for (const q of out) if (/^(crit|warn|mute)/.test(q.cls) && !q.cls.includes('big')) { q.html = q.html.match(/<svg[\s\S]*?<\/svg>/)?.[0] ?? q.html; q.cls += ' pin'; }
    { let k = 0; for (let i = 0; i < out.length; i++) if (out[i].cls.includes('pin') && ++k > 6) out.splice(i--, 1); }
    const box = this.q('#badges'), keep = new Set(out.map(q => q.id)); for (const [id, el] of this.badges) if (!keep.has(id)) { el.remove(); this.badges.delete(id); }
    for (const q of out) { let el = this.badges.get(q.id); if (!el) { el = document.createElement('div'); box.append(el); this.badges.set(q.id, el); } if (el.className !== 'badge ' + q.cls) el.className = 'badge ' + q.cls; if (el.dataset.h !== q.html) { el.innerHTML = q.html; el.dataset.h = q.html; } }
    this.want = out;
  }
  private placeBadges() { const used: { x: number; y: number; w: number; h: number }[] = []; for (const o of this.want) { const el = this.badges.get(o.id); if (!el) continue; const p = this.map.toScreen(o.x, o.y);
    // deux étiquettes ne se recouvrent jamais : la plus grave gagne
    let W = +(el.dataset.bw ?? 0), H = +(el.dataset.t ?? 0); if (!W || el.dataset.k !== el.className + o.id + el.textContent) { W = el.offsetWidth; H = el.offsetHeight; el.dataset.bw = String(W); el.dataset.t = String(H); el.dataset.k = el.className + o.id + el.textContent; }
    const hit = used.some(u => Math.abs(u.x - p.x) < (u.w + W) / 2 + 2 && p.y - H < u.y && u.y - u.h < p.y); el.style.visibility = hit ? 'hidden' : ''; if (!hit) used.push({ x: p.x, y: p.y, w: W, h: H }); el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-100%)`; } }
  private debugText() {
    const el = this.q('#debug'), { app } = this, sim = app.sim; el.hidden = !app.prefs.debug || !app.started; if (el.hidden) return;
    const T = sim.totals, nm = (i: number) => (sim.node(i)?.name ?? '?').replace(/^(.{1,7}).* n° (\d+)$/, '$1 $2').slice(0, 11).padEnd(11), f = (v: number) => dec(v, 2).padStart(8), s = sim.s;
    el.textContent = `tick ${s.tick}  ${sim.year} S${sim.week}  ${Math.round(this.map.fps)} img/s\nproduction ${f(T.served)} / ${dec(T.capacity)} MW\ndemande    ${f(T.demand)} MW\nhab ${int(sim.population)}  sat ${sim.satisfaction.toFixed(0)}  RP ${dec(s.rp)}\n` + s.rivers.map((r, k) => `${sim.terrain.rivers[k].name.padEnd(9)} ${int(r.q)} m³/s`).join('  ') + `\nvent ${pct(s.wind)}  soleil ${pct(s.sun)}  ${s.weather?.id ?? 'météo calme'}\n`
      + s.nets.map(n => `réseau ${n.id}: ${n.status} ${n.capacity ? pct(n.load) : ''}`).slice(0, 4).join('\n') + '\n' + s.lines.slice().sort((a, b) => b.load - a.load).slice(0, 6).map(l => `${nm(l.a)}${l.flow < 0 ? '<' : '>'}${nm(l.b)}${f(Math.abs(l.flow))} ${l.broken ? 'HS' : pct(l.load)}`).join('\n');
  }
}
