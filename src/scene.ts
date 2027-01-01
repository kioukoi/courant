// Rendu de la carte (Phaser). Lit l'état de la simulation, ne le modifie jamais.
import type PhaserNS from 'phaser';
declare const Phaser: typeof PhaserNS;
import { App } from './app';
import { GLine, GNode, NetStatus } from './sim';
import { W, H, MAP, RIVERS, Pt, anchorAt, center, distToPath, iso, terrain } from './world';
import { Life } from './life'; import { vu } from './anims';
import { BLADES, SPRITES, STACKS, HOOK, riverOverlay, terrainArt, trees } from './art';

type Img = PhaserNS.GameObjects.Image;
interface NodeView { img: Img; lit: Img | null; key: string; flip: boolean; size?: number; x: number; y: number }
interface LineView { id: number; path: Pt[]; cum: number[]; len: number; poles: Img[] }
const COLORS: Record<NetStatus, number> = { ok: 0x38bdf8, warn: 0xe9c46a, deficit: 0xef4444, blackout: 0xef4444, unpowered: 0x8a8a84, idle: 0x10b981 };
const D = { ground: 0, mark: 2, objects: 10, wires: 4000, flow: 4100, smoke: 4200, night: 5000, lit: 5100, sky: 5150, net: 5200, netline: 5300, netflow: 5400, netnode: 5500, ghost: 6000 };

/** Points de courant affichés en même temps, partagés entre les lignes. */
const DOTS = 420;
export class MapView {
  cam = { x: MAP.start.focus[0], y: MAP.start.focus[1], z: .4 };
  vw = 390; vh = 700; dpr = 1; minZ = .3;
  life!: Life; scene!: PhaserNS.Scene; private game: PhaserNS.Game;
  private nodes = new Map<number, NodeView>(); private lines: LineView[] = [];
  private treeImgs: { x: number; y: number; img: Img; off: boolean }[] = [];
  /** Vignette du terrain, pour la mini-carte. */
  mini: HTMLCanvasElement | null = null; private gridAt = '';
  private wires!: PhaserNS.GameObjects.Graphics; private grid!: PhaserNS.GameObjects.Graphics;
  private night!: PhaserNS.GameObjects.Rectangle; nightA = 0;
  private dots: Img[] = []; private smokes: Img[] = []; private glints: { img: Img; r: number; p: number; o: number; v: number }[] = []; private marks: Img[] = [];
  private ghost!: Img; private ghostCell!: Img; private sig = ''; time = 0; ts = 1; private simRef: unknown = null; private known = new Map<number, { ready: boolean; path: Pt[] }>(); private glide: { x: number; y: number; t: number } | null = null; private spinA = 0; private drift = 0;
  ready = false; private litBy = new Map<number, boolean>(); private lamp = new Set<number>(); private dim: number | null = null;
  private blades: Img[] = []; private plates: Img[] = []; private flames: Img[] = []; private sky: Img[] = []; private discs: Img[] = []; private icons: Img[] = []; private netdots: Img[] = [];
  private sparks!: PhaserNS.GameObjects.Graphics; private gnet!: PhaserNS.GameObjects.Graphics; private netbg!: PhaserNS.GameObjects.Rectangle; private netA = 0;
  private snow!: PhaserNS.GameObjects.Rectangle; private tintR!: PhaserNS.GameObjects.Rectangle; private flash!: PhaserNS.GameObjects.Rectangle; private dry!: Img; private wet!: Img;
  private fxA = { snow: 0, warm: 0, cold: 0, dark: 0, dry: 0, wet: 0 }; private flashT = 3; private shakeT = 0; private calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  onLightning: () => void = () => {};
  /** Prévient l'interface d'un moment fort sur la carte : son et texte flottant. */
  onMoment: (kind: 'born' | 'opened' | 'evolved' | 'gone' | 'strung' | 'lit' | 'moved' | 'first', x: number, y: number, n?: GNode) => void = () => {};
  wiresOf(cut: boolean) { return this.lines.filter(v => { const l = this.app.sim.line(v.id); return !!l && l.broken === cut && this.app.sim.ready(l); }).map(v => v.path); }
  treeIn(ok: (p: Pt) => boolean): Pt | null { const T = this.treeImgs; for (let k = 0; k < 24; k++) { const t = T[Math.random() * T.length | 0]; if (t && !t.off && ok(t)) return { x: t.x, y: t.y }; } return T.find(t => !t.off && ok(t)) ?? null; }
  shake() { vu('tremble'); if (!this.calm) this.shakeT = .6; }
  onFrame: (ms: number) => void = () => {};
  onTap: (x: number, y: number) => void = () => {};

  constructor(readonly app: App, private el: HTMLElement) {
    const self = this; this.measure();
    this.game = new Phaser.Game({
      type: Phaser.AUTO, parent: el, width: this.vw * this.dpr, height: this.vh * this.dpr, backgroundColor: '#93ad57', banner: false, disableContextMenu: true,
      scale: { mode: Phaser.Scale.NONE }, input: { mouse: false, touch: false, keyboard: false, gamepad: false }, audio: { noAudio: true }, render: { antialias: true, powerPreference: 'low-power' },
      scene: { create(this: PhaserNS.Scene) { self.create(this); }, update(_t: number, ms: number) { self.update(ms); } },
    });
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(el);
    this.pointers();
  }
  private ro!: ResizeObserver;
  destroy() { this.ro.disconnect(); this.ready = false; this.onFrame = () => {}; this.game.destroy(true); }
  get fps() { return this.game.loop.actualFps; }
  private measure() { this.vw = Math.max(1, this.el.clientWidth); this.vh = Math.max(1, this.el.clientHeight); this.dpr = Math.min(2, window.devicePixelRatio || 1); this.minZ = Math.max(.21, this.vw / W, this.vh / H); }
  private resize() {
    this.measure(); if (!this.ready) return;
    this.game.scale.resize(this.vw * this.dpr, this.vh * this.dpr); this.clamp();
  }
  /** Place prise par l'interface sur chaque bord, en pixels d'écran. */
  private get pad() {
    const wide = this.vw > this.vh * .9 && this.vw >= 620; if (this.vh < 500) return { l: wide ? 320 : 60, r: wide ? 420 : 60, t: 130, b: 170 };
    return wide ? { l: 300, r: 420, t: 170, b: 230 } : { l: 70, r: 70, t: 220, b: Math.min(440, this.vh * .5) };
  }
  clamp() {
    const c = this.cam; c.z = Math.min(1.25, Math.max(this.minZ, c.z));
    const hx = this.vw / 2 / c.z, hy = this.vh / 2 / c.z;
    // on peut dépasser les bords : tout ouvrage doit pouvoir sortir de dessous l'interface
    const P = this.pad, fit = (v: number, lo: number, hi: number) => lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));
    c.x = fit(c.x, hx - P.l / c.z, W - hx + P.r / c.z); c.y = fit(c.y, hy - P.t / c.z, H - hy + P.b / c.z);
  }
  toScreen(x: number, y: number): Pt { return { x: (x - this.cam.x) * this.cam.z + this.vw / 2, y: (y - this.cam.y) * this.cam.z + this.vh / 2 }; }
  toWorld(x: number, y: number): Pt { return { x: (x - this.vw / 2) / this.cam.z + this.cam.x, y: (y - this.vh / 2) / this.cam.z + this.cam.y }; }
  focusAt(x: number, y: number) { this.glide = null; this.cam.x = x; this.cam.y = y; this.clamp(); }
  focus(n: GNode, sheet = false) { const p = center(n); this.glide = { x: p.x + (sheet && this.vh < 500 && this.vw > this.vh ? 170 / this.cam.z : 0), y: p.y + this.vh * (this.vw > this.vh ? .12 : .2) / this.cam.z, t: 0 }; }

  // ---------- entrées tactiles : glisser, pincer, toucher ----------
  private pointers() {
    const pts = new Map<number, Pt>(), el = this.el; let moved = 0, start: Pt = { x: 0, y: 0 }, dragGhost = false, multi = false;
    const at = (e: PointerEvent | WheelEvent) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const zoomAt = (p: Pt, f: number) => { const w = this.toWorld(p.x, p.y); this.cam.z = Math.min(1.25, Math.max(this.minZ, this.cam.z * f)); this.cam.x = w.x - (p.x - this.vw / 2) / this.cam.z; this.cam.y = w.y - (p.y - this.vh / 2) / this.cam.z; this.clamp(); };
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId); this.glide = null; const p = at(e); pts.set(e.pointerId, p);
      if (pts.size === 1) { moved = 0; start = p; multi = false; const m = this.app.mode; if (m.t === 'place') { const c = center(m), w = this.toWorld(p.x, p.y); dragGhost = Math.abs(w.x - c.x) / 150 + Math.abs(w.y - c.y + 20) / 110 < 1; } else dragGhost = false; } else { multi = true; dragGhost = false; }
    });
    el.addEventListener('pointermove', e => {
      const o = pts.get(e.pointerId); if (!o) return; const p = at(e);
      if (pts.size === 1) {
        moved = Math.max(moved, Math.hypot(p.x - start.x, p.y - start.y));
        const m = this.app.mode;
        if (dragGhost && m.t === 'place') { const w = this.toWorld(p.x, p.y), a = anchorAt(w.x, w.y); m.i = a.i; m.j = a.j; }
        else if (moved > 8) { this.cam.x -= (p.x - o.x) / this.cam.z; this.cam.y -= (p.y - o.y) / this.cam.z; this.clamp(); }
      } else {
        const other = [...pts].find(([id]) => id !== e.pointerId)![1], d0 = Math.hypot(o.x - other.x, o.y - other.y), d1 = Math.hypot(p.x - other.x, p.y - other.y);
        zoomAt({ x: (p.x + other.x) / 2, y: (p.y + other.y) / 2 }, d1 / Math.max(20, d0));
        this.cam.x -= (p.x - o.x) / 2 / this.cam.z; this.cam.y -= (p.y - o.y) / 2 / this.cam.z; this.clamp();
      }
      pts.set(e.pointerId, p);
    });
    const up = (e: PointerEvent, tap: boolean) => { if (!pts.delete(e.pointerId)) return; if (tap && !pts.size && !multi && moved <= 8) { const w = this.toWorld(start.x, start.y); this.onTap(w.x, w.y); } };
    el.addEventListener('pointerup', e => up(e, true)); el.addEventListener('pointercancel', e => up(e, false));
    el.addEventListener('wheel', e => { e.preventDefault(); zoomAt(at(e), Math.exp(-e.deltaY * .0015)); }, { passive: false });
  }
  /** Bâtiment touché : on tolère le volume au-dessus du sol. */
  pick(x: number, y: number): GNode | null {
    let best: GNode | null = null, bd = 1;
    for (const n of this.app.sim.s.nodes) { const c = center(n), d = Math.min(Math.abs(x - c.x) / 125 + Math.abs(y - c.y) / 65, Math.abs(x - c.x) / 100 + Math.abs(y - c.y + 40) / 65); if (d < bd) { bd = d; best = n; } }
    return best;
  }

  // ---------- création ----------
  private create(scene: PhaserNS.Scene) {
    this.scene = scene;
    // Résolution des textures adaptée à l'écran : nette sur mobile, légère en mémoire.
    this.ts = Math.min(1.35, Math.max(.8, this.dpr * .66));
    const tex = (key: string, w: number, h: number, ox: number, oy: number, draw: (c: CanvasRenderingContext2D) => void) => {
      const cv = document.createElement('canvas'); cv.width = Math.ceil(w * this.ts); cv.height = Math.ceil(h * this.ts);
      const c = cv.getContext('2d')!; c.scale(this.ts, this.ts); c.translate(ox, oy); draw(c); scene.textures.addCanvas(key, cv);
    };
    const small = (key: string, dryBank: boolean) => { const cv = document.createElement('canvas'); cv.width = W * .3; cv.height = H * .3; const c = cv.getContext('2d')!; c.scale(.3, .3); riverOverlay(c, dryBank); scene.textures.addCanvas(key, cv); };
    small('dry', true); small('wet', false); this.ground(scene); for (const s of SPRITES) tex(s.key, s.w, s.h, s.ox, s.oy, s.draw);
    this.dry = scene.add.image(0, 0, 'dry').setOrigin(0).setScale(1 / .3).setDepth(.4).setAlpha(0); this.wet = scene.add.image(0, 0, 'wet').setOrigin(0).setScale(1 / .3).setDepth(.4).setAlpha(0);
    const veil = (col: number, depth: number) => scene.add.rectangle(W / 2, H / 2, W * 2.2, H * 2.2, col).setDepth(depth).setAlpha(0);
    this.snow = veil(0xf2f6fa, .6); this.tintR = veil(0xe08a2e, D.sky - 40); this.flash = veil(0xf4f7ff, D.sky + 5); this.netbg = veil(0x142a36, D.net);
    this.sparks = scene.add.graphics().setDepth(D.smoke + 10); this.gnet = scene.add.graphics().setDepth(D.netline);
    for (let k = 0; k < 130; k++) this.glints.push({ img: this.sprite('glint', 0, 0, .5).setAlpha(.5), r: k % 4 === 2 ? 1 : k % 4 === 3 ? 2 : 0, p: k / 130, o: ((k * 37) % 60) - 30, v: .005 + (k % 5) * .001 });
    for (const t of trees()) { const img = this.sprite('tree' + t.k, t.x, t.y, D.objects + t.y); img.setScale(t.s / this.ts); this.treeImgs.push({ x: t.x, y: t.y, img, off: false }); }
    this.grid = scene.add.graphics().setDepth(D.mark).setVisible(false);
    this.wires = scene.add.graphics().setDepth(D.wires);
    this.night = scene.add.rectangle(W / 2, H / 2, W * 2.2, H * 2.2, 0x0b0f17).setDepth(D.night).setAlpha(0);
    this.ghostCell = this.sprite('cell_ok', 0, 0, D.ghost).setVisible(false); this.ghost = this.sprite('coal', 0, 0, D.ghost + 1).setVisible(false).setAlpha(.85);
    this.life = new Life(this); this.cam.z = Math.max(this.minZ, MAP.start.zoom); this.ready = true; this.resize();
  }
  /** Le décor est dessiné une fois, puis découpé en tuiles : aucune texture ne dépasse la limite des téléphones. */
  private ground(scene: PhaserNS.Scene) {
    const k = matchMedia('(pointer:coarse)').matches ? .72 : 1, QX = 2, QY = 2, qw = W / QX, qh = H / QY, nx = 3, ny = 2, tw = qw / nx, th = qh / ny, m = this.mini = document.createElement('canvas'); m.width = 480; m.height = 360; const mc = m.getContext('2d')!; mc.imageSmoothingQuality = 'high';
    // un quart du décor à la fois : le téléphone n'a jamais une image géante en mémoire
    for (let X = 0; X < QX; X++) for (let Y = 0; Y < QY; Y++) {
      const big = document.createElement('canvas'); big.width = Math.ceil(qw * k) + 2; big.height = Math.ceil(qh * k) + 2; const b = big.getContext('2d')!; b.scale(k, k); b.translate(-X * qw, -Y * qh); terrainArt(b);
      for (let x = 0; x < nx; x++) for (let y = 0; y < ny; y++) { const cv = document.createElement('canvas'), px = Math.round(x * tw * k), py = Math.round(y * th * k); cv.width = Math.ceil(tw * k) + 2; cv.height = Math.ceil(th * k) + 2; cv.getContext('2d')!.drawImage(big, -px, -py); const key = 'g' + X + Y + x + y; scene.textures.addCanvas(key, cv); const gx = X * qw + px / k, gy = Y * qh + py / k; scene.add.image(gx, gy, key).setOrigin(0).setScale(1 / k).setDepth(D.ground); this.mirror(scene, key, gx, gy, k, X * nx + x, Y * ny + y, nx * QX, ny * QY); }
      mc.drawImage(big, X * 240, Y * 180, 240, 180); big.width = big.height = 1;
    }
  }
  /** Le paysage continue en miroir autour de la carte, assombri : on n'y construit pas. Les images sont réutilisées, sans mémoire en plus. */
  private mirror(scene: PhaserNS.Scene, key: string, x: number, y: number, k: number, c: number, r: number, nc: number, nr: number) {
    const X: [number, boolean][] = [[x, false]], Y: [number, boolean][] = [[y, false]];
    if (c < 2) X.push([-x, true]); if (c >= nc - 2) X.push([2 * W - x, true]); if (r < 2) Y.push([-y, true]); if (r >= nr - 2) Y.push([2 * H - y, true]);
    for (const [a, fx] of X) for (const [b, fy] of Y) if (fx || fy) scene.add.image(a, b, key).setOrigin(0).setScale(fx ? -1 / k : 1 / k, fy ? -1 / k : 1 / k).setDepth(D.ground).setTint(0x8fa39a);
  }
  sprite(key: string, x: number, y: number, depth: number): Img {
    const s = SPRITES.find(q => q.key === key)!; return this.scene.add.image(x, y, key).setOrigin(s.ox / s.w, s.oy / s.h).setScale(1 / this.ts).setDepth(depth);
  }
  setKey(img: Img, key: string) { const s = SPRITES.find(q => q.key === key)!; img.setTexture(key).setOrigin(s.ox / s.w, s.oy / s.h); }
  private levelOf(n: GNode) { const L = this.app.balance.districts.visualLevels; let l = 0; for (let k = 0; k < Math.min(5, L.length); k++) if (n.pop >= L[k]) l = k; return l; }
  private keyOf(n: GNode) { if (!this.app.sim.ready(n)) return 'site'; if (n.kind === 'plant') return this.plantKey(n); if (n.kind === 'substation') return 'poste' + (Math.max(0, this.app.balance.substationTypes.findIndex(t => t.id === n.type)) % 3 + 1); return 'd' + this.levelOf(n); }

  /** Image et miroir d'un ouvrage selon son sens. Sur un fleuve : de face ou de dos ; ailleurs, le miroir suffit. */
  private view(key: string, n: { type: string; i: number; j: number; rot?: number }) { const r = this.app.sim.facing(n), b = key + '_b'; return { key: (r === 1 || r === 2) && this.app.sim.wetSite(n.type) && SPRITES.some(q => q.key === b) ? b : key, flip: key !== 'site' && r % 2 === 1 }; }
  private plantKey(n: { type: string; size?: number }) { const k = this.app.sim.defOf(n).sprite ?? 'coal'; return SPRITES.some(q => q.key === k) ? k : 'coal'; }

  // ---------- synchronisation ----------
  private sync() {
    const sim = this.app.sim, live = new Set<number>(), quiet = this.simRef !== sim, fx = !quiet && this.app.started;
    if (quiet) { this.simRef = sim; for (const v of this.nodes.values()) { v.img.destroy(); v.lit?.destroy(); } this.nodes.clear(); this.known.clear(); this.litBy.clear(); this.lamp.clear(); this.life.troupe.clear(); this.sig = ''; }
    let topo = '';
    for (const n of sim.s.nodes) {
      live.add(n.id); const { key, flip } = n.kind === 'district' ? { key: this.keyOf(n), flip: false } : this.view(this.keyOf(n), n); let v = this.nodes.get(n.id);
      if (!v) { const c = center(n); v = { img: this.sprite(key, c.x, c.y, D.objects + c.y + 20), lit: null, key, flip, size: n.size, x: c.x, y: c.y }; v.img.setFlipX(flip); this.nodes.set(n.id, v); if (fx) { this.life.born(v.img, c); this.onMoment('born', c.x, c.y, n); } }
      else if (v.key !== key) { const was = v.key; this.setKey(v.img, key); v.key = key; if (fx && was.replace('_b', '') !== key.replace('_b', '')) { if (was === 'site') { this.life.opened(v.img, v); this.onMoment('opened', v.x, v.y, n); } else if (n.kind !== 'district' || +key[1] > +was[1]) { this.life.evolved(v.img, v); this.onMoment('evolved', v.x, v.y, n); } } v.lit?.destroy(); v.lit = null; }
      if (v.size !== n.size) { v.size = n.size; if (fx) { this.life.evolved(v.img, v); this.onMoment('evolved', v.x, v.y, n); } }
      if (v.flip !== flip) { v.flip = flip; v.img.setFlipX(flip); }
      { const c = center(n); if (v.x !== c.x || v.y !== c.y) { const from = { x: v.x, y: v.y }; v.x = c.x; v.y = c.y; v.img.setDepth(D.objects + c.y + 20); if (fx) { this.life.moved(v.img, from, c); this.onMoment('moved', c.x, c.y, n); } else v.img.setPosition(c.x, c.y); } }
      if (n.kind === 'district' && key !== 'site') {
        v.lit ??= this.sprite(key + 'lit', v.x, v.y, D.lit); v.lit.setAlpha(n.served > 0 ? Math.min(1, this.nightA * 2.2) : 0);
        const off = sim.netOf(n.id)!.capacity > 0 && n.served <= 0, on = n.served > 0, was = this.litBy.get(n.id); if (was !== on) { this.litBy.set(n.id, on); if (fx && was !== undefined && (on || off || was)) { const first = on && !this.lamp.has(n.id); this.life.lights(v, on, first); if (first) this.onMoment('first', v.x, v.y, n); } } if (on) this.lamp.add(n.id); if (on && this.nightA > .1) vu('fenetres'); v.img.setTint(off ? 0x6f7685 : 0xffffff);
      } else v.img.setTint(n.broken ? 0x7a6a66 : 0xffffff);
      topo += n.id + ':' + n.i + ':' + n.j + (flip ? 'm' : '') + ',';
    }
    for (const [id, v] of this.nodes) if (!live.has(id)) { if (fx) { this.life.gone(v.key, v, v.flip); this.onMoment('gone', v.x, v.y); } this.scene.tweens.killTweensOf(v.img); v.img.destroy(); v.lit?.destroy(); this.nodes.delete(id); topo += 'x' + id; }
    const sig = sim.version + '|' + sim.s.techs.length + '|' + topo + sim.s.nets.map(n => n.id + n.status).join() + sim.s.lines.length + sim.s.lines.map(l => l.load > 1 ? 'x' : l.load > .85 ? 'y' : '').join(',');
    if (sig !== this.sig) { this.sig = sig; this.rebuildLines(fx); this.hideTrees(); }
  }
  private hideTrees() { const cs = this.app.sim.s.nodes.map(center); for (const t of this.treeImgs) t.off = cs.some(c => { const dy = t.y - c.y; return Math.abs(t.x - c.x) / 150 + Math.abs(dy) / (dy > 0 ? 105 : 72) < 1; }); }
  hook(n: GNode): Pt { const c = center(n), h = HOOK[n.kind]; return { x: c.x + h.x * this.life.side(n), y: c.y + h.y }; }
  private rebuildLines(fx: boolean) {
    const had = new Set(this.known.keys());
    const sim = this.app.sim, g = this.wires; g.clear();
    for (const l of this.lines) l.poles.forEach(p => { this.scene.tweens.killTweensOf(p); p.destroy(); }); this.lines = [];
    for (const l of sim.s.lines) {
      const a = sim.node(l.a)!, b = sim.node(l.b)!, A = center(a), B = center(b), d = Math.hypot(A.x - B.x, A.y - B.y), steel = sim.circuitMW >= 100, top = steel ? 56 : 58, n = Math.max(2, Math.round(d / (steel ? 165 : 125))), ready = sim.ready(l), poles: Img[] = [];
      const pts: Pt[] = [this.hook(a)];
      for (let k = 1; k < n; k++) {
        const x = A.x + (B.x - A.x) * k / n, y = A.y + (B.y - A.y) * k / n;
        if (RIVERS.some(v => distToPath(x, y, v.path) < v.width / 2 + 6) || sim.s.nodes.some(q => { const c = center(q); return Math.abs(x - c.x) / 122 + Math.abs(y - c.y) / 62 < 1; })) continue;
        { const im = this.sprite(steel ? 'pylon' : 'pole', x, y, D.objects + y).setAlpha(ready ? 1 : .5); if (l.n > 2) im.setScale(1.15 / this.ts); poles.push(im); } pts.push({ x, y: y - top * (l.n > 2 ? 1.15 : 1) });
      }
      pts.push(this.hook(b));
      const path: Pt[] = [];
      for (let k = 1; k < pts.length; k++) { const p = pts[k - 1], q = pts[k], sag = Math.min(26, Math.hypot(p.x - q.x, p.y - q.y) * .1); for (let u = k === 1 ? 0 : 1; u <= 8; u++) { const t = u / 8; path.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t + sag * 4 * t * (1 - t) }); } }
      const cum = [0]; for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y));
      const st = ready ? sim.netOf(l.a)!.status : 'unpowered', hot = l.load > 1, warm = l.load > .85;
      const stroke = (o: number, from = 0, to = 1) => { const q = path.slice(Math.floor(from * (path.length - 1)), Math.ceil(to * (path.length - 1)) + 1); g.strokePoints(q.map(p => ({ x: p.x + o, y: p.y })) as any, false); };
      if (l.broken) { g.lineStyle(9, 0xef4444, .25); stroke(0); g.lineStyle(2, 0x3a2422, .95); for (const o of [-11, 11]) { stroke(o, 0, .36); stroke(o, .64, 1); } }
      else {
        const glow = hot ? 0xef4444 : warm ? 0xe9c46a : COLORS[st]; if (ready && st !== 'unpowered' && st !== 'idle') { g.lineStyle(hot ? 12 : st === 'ok' ? 7 : 10, glow, hot ? .5 : st === 'ok' && !warm ? (sim.s.lines.length > 26 ? .1 : .22) : .4); stroke(0); }
        const bad = hot || st === 'deficit' || st === 'blackout'; if (sim.s.lines.length > 26) { g.lineStyle(1.2 + l.n * .7, bad ? 0xb3261e : 0x35322e, ready ? .62 : .3); stroke(0); } else { g.lineStyle(2, bad ? 0xb3261e : 0x35322e, ready ? .95 : .4); for (const o of l.n === 1 ? [-11, 11] : l.n === 2 ? [-11, 0, 11] : [-13, -5, 5, 13]) stroke(o); } if (bad) { g.lineStyle(2, 0xff7a5c, .9); stroke(0); }
      }
      this.lines.push({ id: l.id, path, cum, len: cum[cum.length - 1], poles });
      const k = this.known.get(l.id), m = path[path.length >> 1]; had.delete(l.id); this.known.set(l.id, { ready, path });
      if (fx && !k) { this.life.strung(poles, path); this.onMoment('strung', m.x, m.y); } else if (fx && k && !k.ready && ready) { this.life.run(l.flow < 0 ? [...path].reverse() : path); this.onMoment('lit', m.x, m.y); }
    }
    for (const id of had) { if (fx) this.life.cut(this.known.get(id)!.path); this.known.delete(id); }
  }
  private along(l: LineView, d: number): Pt { let k = 1; while (k < l.cum.length - 1 && l.cum[k] < d) k++; const t = (d - l.cum[k - 1]) / (l.cum[k] - l.cum[k - 1] || 1), a = l.path[k - 1], b = l.path[k]; return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }; }
  /** Ligne touchée : la plus proche du doigt, à moins de 26 px d'écran. */
  pickLine(x: number, y: number): GLine | null {
    let best: GLine | null = null, bd = 26 / this.cam.z; const sim = this.app.sim;
    for (const v of this.lines) { const l = sim.line(v.id); if (!l) continue; const path = this.app.network ? [center(sim.node(l.a)!), center(sim.node(l.b)!)] : v.path, d = distToPath(x, y, path); if (d < bd) { bd = d; best = l; } } return best;
  }
  mid(id: number) { const l = this.lines.find(q => q.id === id), m = this.app.sim.line(id); if (this.app.network && m) { const a = center(this.app.sim.node(m.a)!), b = center(this.app.sim.node(m.b)!); return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; } return l ? this.along(l, l.len / 2) : null; }
  private pool(list: Img[], k: number, key: string, depth: number) { return (list[k] ??= this.sprite(key, 0, 0, depth)).setVisible(true); }
  private trim(list: Img[], k: number) { for (; k < list.length; k++) list[k].setVisible(false); }

  private update(ms: number) {
    this.onFrame(ms); if (!this.ready) return;
    const sim = this.app.sim, sp = this.app.speed, dt = Math.min(ms, 100) / 1000; this.time += dt * (sp ? .8 + sp * .35 : 0);
    const crisis = sim.s.nets.some(n => n.status === 'blackout'); const amp = sp === 3 ? .3 : this.calm ? .5 : 1, dark = (1 - sim.light(sim.s.tick + (sp ? Math.min(1, this.app.acc) : 0))) * .5 * amp;
    this.nightA += (Math.max(crisis ? .56 : 0, dark) - this.nightA) * Math.min(1, dt * (sp === 3 ? 1.5 : 4)); this.night.setFillStyle(crisis ? 0x0b0f17 : 0x0a1638); this.cull(); this.night.setAlpha(this.nightA).setVisible(this.nightA > .01);
    this.sync();
    // flux
    // Chaque ligne visible garde au moins un point : dans un grand réseau on les espace, on n'en prive aucune.
    let k = 0;
    if (!this.app.network) { const on: { v: LineView; l: GLine; n: number }[] = [], by = new Map(sim.s.lines.map(l => [l.id, l])); let all = 0;
      for (const v of this.lines) { const l = by.get(v.id); if (!l || Math.abs(l.flow) < 1e-3) continue; const c = this.along(v, v.len / 2); if (!this.life.seen(c.x, c.y, v.len / 2 + 20)) continue; const n = Math.min(8, Math.max(2, Math.round(v.len / 95))); all += n; on.push({ v, l, n }); }
      const less = Math.min(1, DOTS / Math.max(1, all));
      for (const { v, l, n: full } of on) { const st = sim.netOf(l.a)!.status, n = Math.max(1, Math.round(full * less));
      vu('flux'); for (let q = 0; q < n; q++) { let f = (this.time * 85 / v.len + q / n) % 1; if (l.flow < 0) f = 1 - f; const p = this.along(v, f * v.len); this.pool(this.dots, k++, 'dot', D.flow).setPosition(p.x, p.y).setTint(l.load > 1 ? 0xff8a5c : st === 'ok' ? (q % 2 ? 0x7dffd0 : 0x9be2ff) : COLORS[st]).setAlpha(.95); }
    } }
    this.trim(this.dots, k);
    // fumées
    k = 0;
    for (const n of sim.s.nodes) if (n.kind === 'plant' && n.prod > 0) {
      const v = this.nodes.get(n.id)!, st = STACKS[v.key]; if (!st) continue; vu(v.key === 'nuclear' ? 'nucleaire' : 'fumees'); const load = Math.min(1, n.prod / sim.defOf(n).mw), big = v.key === 'nuclear' ? 1.9 : v.key === 'geo' ? .7 : 1;
      const sd = v.flip ? -1 : 1; for (const [sx0, sy] of st) for (let q = 0, sx = sx0 * sd; q < 4 && k < 260; q++) { const t = (this.time * .28 + q / 4 + sx * .013) % 1; this.pool(this.smokes, k++, 'smoke', D.smoke).setPosition(v.x + sx + t * this.life.wx * (14 + this.life.wind * 95) + Math.sin(t * 5 + sx) * 4, v.y + sy - 6 - t * (62 - this.life.wy * this.life.wind * 60)).setScale((.35 + t * 1.25) * big / this.ts).setAlpha((1 - t) * Math.min(1, t * 6) * (.3 + load * .5)); }
    }
    this.trim(this.smokes, k);
    for (const g of this.glints) { const R = RIVERS[g.r], P = R.path, q = R.width / 108; g.p = (g.p + g.v * dt) % 1; const f = g.p * (P.length - 2), a = P[f | 0], b = P[(f | 0) + 1], t = f % 1, an = Math.atan2(b.y - a.y, b.x - a.x); g.img.setPosition(a.x + (b.x - a.x) * t - Math.sin(an) * g.o * q, a.y + (b.y - a.y) * t + Math.cos(an) * g.o * q + 7 * q).setRotation(an).setAlpha(.5 * (1 - this.fxA.dry)); }
    this.life.update(dt, sp); this.sway(); this.fx(dt); this.netView(dt);
    this.modes();
    if (this.glide) { const g = this.glide; g.t += dt; const e = Math.min(1, dt * 9); this.cam.x += (g.x - this.cam.x) * e; this.cam.y += (g.y - this.cam.y) * e; this.clamp(); if (g.t > .8) this.glide = null; }
    const cam = this.scene.cameras.main; cam.setZoom(this.cam.z * this.dpr); this.shakeT = Math.max(0, this.shakeT - dt); const sh = this.shakeT * 16; cam.centerOn(this.cam.x + (Math.random() - .5) * sh, this.cam.y + (Math.random() - .5) * sh);
  }
  /** Les arbres penchent et ondulent avec le vent. */
  private sway() { if (!this.app.prefs.lively || this.app.network) return; vu('arbres'); const T = performance.now() / 1000, L = this.life, k = .012 + L.wind * .05, lean = L.wx * L.wind * .06; for (const t of this.treeImgs) if (t.img.visible) t.img.rotation = lean + Math.sin(T * (1.2 + L.wind * 1.6) + t.x * .011 + t.y * .017) * k; }
  /** Éoliennes, incendies, étincelles, météo. */
  private fx(dt: number) {
    const sim = this.app.sim, s = sim.s, T = performance.now() / 1000; let k = 0; this.spinA += this.app.speed ? dt * (.5 + this.life.wind * 3.4) : 0;
    for (const n of s.nodes) if (n.kind === 'plant' && this.nodes.get(n.id)?.key === 'wind') { vu('eoliennes'); const v = this.nodes.get(n.id)!; BLADES.forEach(([x, y], q) => this.pool(this.blades, k++, 'blade', 0).setPosition(v.x + (v.flip ? -x : x), v.y + y).setDepth(v.img.depth + 1).setRotation((n.broken ? 0 : this.spinA) + q)); }
    this.trim(this.blades, k); k = 0;
    for (const n of s.nodes) if (n.size && n.kind === 'plant') { const v = this.nodes.get(n.id)!, key = 'size' + Math.min(3, n.size), im = this.pool(this.plates, k++, key, 0); if (im.texture.key !== key) this.setKey(im, key); im.setPosition(v.x, v.y + 58).setDepth(v.img.depth + 2); }
    this.trim(this.plates, k); k = 0;
    const burn = (x: number, y: number, z: number) => { vu('incendie'); for (let q = 0; q < 3; q++) { const f = 1 + Math.sin(T * (9 + q * 3) + x + q) * .18; this.pool(this.flames, k++, 'flame', D.smoke + 20).setPosition(x + (q - 1) * 13 * z, y + (q % 2) * 5).setScale(z * (q === 1 ? .95 : .62) / this.ts, z * f * (q === 1 ? .95 : .62) / this.ts); } };
    for (const n of s.nodes) if (n.broken && n.fire) { const v = this.nodes.get(n.id)!; burn(v.x + 6, v.y - 14, 1); }
    for (const l of s.lines) if (l.broken && l.fire) { const p = this.mid(l.id); if (p && !this.app.network) burn(p.x, p.y + 30, .6); }
    this.trim(this.flames, k);
    this.sparks.clear(); if (!this.app.network) for (const v of this.lines) { const l = sim.line(v.id); if (!l || (!l.broken && l.load <= 1) || Math.random() > .55) continue; vu('etincelles'); const c = this.along(v, l.broken ? v.len * (Math.random() < .5 ? .36 : .64) : Math.random() * v.len); this.sparks.lineStyle(2.2, Math.random() > .5 ? 0xffe28a : 0xff9a5c, 1); let { x, y } = c; for (let q = 0; q < 4; q++) { const a = x + (Math.random() - .5) * 26, b = y + (Math.random() - .35) * 22; this.sparks.lineBetween(x, y, a, b); x = a; y = b; } }
    // météo
    const w = sim.weatherDef()?.fx ?? '', e = Math.min(1, dt * 1.6), A = this.fxA, q = s.rivers[0].q / RIVERS[0].flow, to = (key: keyof typeof A, v: number) => { A[key] += (v - A[key]) * e; };
    to('snow', w === 'snow' ? .62 : w === 'frost' ? .34 : 0); to('warm', w === 'heat' ? .16 : w === 'oil' ? .07 : w === 'drought' ? .2 : 0); to('cold', w === 'frost' || w === 'snow' ? .1 : 0); to('dark', w === 'storm' ? .34 : w === 'rain' ? .2 : w === 'war' ? .15 : w === 'gloom' ? .08 : 0); to('dry', Math.min(1, Math.max(0, (.72 - q) * 3))); to('wet', Math.min(1, Math.max(0, (q - 1.55) * 2)));
    this.snow.setAlpha(A.snow); this.dry.setAlpha(A.dry); this.wet.setAlpha(A.wet); const warm = A.warm > Math.max(A.cold, A.dark); this.tintR.setFillStyle(warm ? 0xe08a2e : A.dark > A.cold ? 0x16202e : 0x9cc4e6).setAlpha(warm ? A.warm : Math.max(A.dark, A.cold));
    const n = w === 'snow' ? 110 : w === 'frost' ? 24 : w === 'rain' ? 90 : w === 'storm' ? 120 : 0, streak = w === 'rain' || w === 'storm', key = streak ? 'drop' : 'flake', z = this.cam.z, L = this.life, push = L.wx * L.wind * (streak ? .5 : .16); this.drift = (this.drift + push * dt) % 1;
    for (let i = 0; i < n; i++) { const h = (i * 61.7 % 10) / 10, sp = streak ? 1.5 + h * .5 : .09 + h * .06, im = this.pool(this.sky, i, key, D.sky); if (im.texture.key !== key) this.setKey(im, key); const u = (((i * .618) % 1 + this.drift * (1 + h) + (streak ? 0 : Math.sin(T * .5 + i) * .02)) % 1 + 1) % 1, v = (h + (i * 97.13) % 1 + T * sp) % 1; im.setPosition(this.cam.x + (u - .5) * this.vw * 1.1 / z, this.cam.y + (v - .5) * this.vh * 1.1 / z).setRotation(streak ? -L.wx * L.wind * (w === 'storm' ? .75 : .4) : 0).setScale((streak ? .8 : .5 + h * .7) / z * .8 / this.ts).setAlpha(.55 + h * .4); }
    this.trim(this.sky, n); if (n) vu(streak ? 'pluie' : 'neige'); if (A.dry > .3) vu('basses'); if (A.wet > .3) vu('crue'); if (this.nightA > .2) vu('jour'); if (this.app.started) vu('courant');
    if (w === 'storm' && this.app.speed && (this.flashT -= dt) < 0) { this.flashT = 3 + Math.random() * 6; if (!this.calm) { this.flash.setAlpha(.5); vu('flash'); } this.onLightning(); } this.flash.setAlpha(this.flash.alpha * Math.max(0, 1 - dt * 6));
  }
  /** Vue réseau (écran 5) : fond sombre, nœuds lumineux, lignes colorées selon leur charge. */
  private netView(dt: number) {
    const on = this.app.network, sim = this.app.sim, g = this.gnet; this.netA += ((on ? .8 : 0) - this.netA) * Math.min(1, dt * 7); this.netbg.setAlpha(this.netA).setVisible(this.netA > .01); g.clear(); let k = 0, d = 0;
    if (on) { vu('reseau'); const want = (L: number) => Math.max(1, Math.min(5, Math.round(L / 130))); let all = 0; for (const l of sim.s.lines) if (Math.abs(l.flow) > 1e-3) all += want(l.len * 90); const less = Math.min(1, DOTS / Math.max(1, all));
      const T = this.time; for (const l of sim.s.lines) {
        const a = center(sim.node(l.a)!), b = center(sim.node(l.b)!), col = l.broken || !sim.ready(l) ? 0x7b8794 : l.load > 1 ? 0xef4444 : l.load > .85 ? 0xe9c46a : l.load > .5 ? 0x10b981 : 0x38bdf8, w = 4 + l.n * 3;
        g.lineStyle(w * 2.6, col, .2); g.lineBetween(a.x, a.y, b.x, b.y); g.lineStyle(w, col, l.broken ? .35 : .85); g.lineBetween(a.x, a.y, b.x, b.y); g.lineStyle(2, 0xffffff, l.broken ? 0 : .5); g.lineBetween(a.x, a.y, b.x, b.y);
        if (l.load > 1 && Math.random() > .4) { g.lineStyle(3, 0xffd0b0, .95); const t = Math.random() * .8; let x = a.x + (b.x - a.x) * t, y = a.y + (b.y - a.y) * t; for (let q = 0; q < 5; q++) { const X = x + (b.x - a.x) * .04 + (Math.random() - .5) * 34, Y = y + (b.y - a.y) * .04 + (Math.random() - .5) * 34; g.lineBetween(x, y, X, Y); x = X; y = Y; } }
        if (Math.abs(l.flow) > 1e-3) { const L = Math.hypot(a.x - b.x, a.y - b.y), n = Math.max(1, Math.round(want(L) * less)); for (let q = 0; q < n; q++) { let f = (T * 90 / L + q / n) % 1; if (l.flow < 0) f = 1 - f; this.pool(this.netdots, d++, 'dot', D.netflow).setPosition(a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f).setScale(1.5 / this.ts); } }
      }
      for (const n of sim.s.nodes) {
        const c = center(n), st = sim.netOf(n.id).status, col = n.broken ? 0xef4444 : n.load > 1 && n.kind === 'substation' ? 0xef4444 : st === 'blackout' || st === 'deficit' ? 0xef4444 : st === 'warn' ? 0xe9c46a : n.kind === 'district' ? 0x10b981 : st === 'unpowered' || st === 'idle' ? 0x9aa4ae : 0x38bdf8;
        this.pool(this.discs, k, 'disc', D.netnode).setPosition(c.x, c.y).setTint(col); const key = this.nodes.get(n.id)?.key ?? 'site', im = this.pool(this.icons, k, key, D.netnode + 1); if (im.texture.key !== key) this.setKey(im, key); im.setFlipX(!!this.nodes.get(n.id)?.flip).setPosition(c.x, c.y + 4).setScale(.42 / this.ts).setDepth(D.netnode + 1 + c.y / 10000); k++;
      }
    }
    this.trim(this.netdots, d); this.trim(this.discs, k); this.trim(this.icons, k);
  }
  private modes() {
    const sim = this.app.sim, m = this.app.mode; let k = 0;
    const mark = (n: GNode, key: string) => { const c = center(n), im = this.pool(this.marks, k++, key, this.app.network ? D.netnode + .5 : D.mark + 1); if (im.texture.key !== key) this.setKey(im, key); im.setPosition(c.x, c.y).setScale(1.16 / this.ts); };
    this.grid.setVisible(m.t === 'place');
    const mv = m.t === 'place' ? m.move ?? null : null; if (mv !== this.dim) { if (this.dim !== null) this.nodes.get(this.dim)?.img.setAlpha(1); this.dim = mv; } if (mv !== null) this.nodes.get(mv)?.img.setAlpha(.35);
    const pl = m.t === 'place'; this.ghost.setVisible(pl); this.ghostCell.setVisible(pl);
    if (m.t === 'place') {
      const c = center(m), { key, flip } = this.view(m.kind === 'plant' ? this.plantKey(m.move !== undefined ? sim.node(m.move) ?? m : m) : 'poste1', m), ok = m.move === undefined ? !sim.canPlace(m.i, m.j, m.type) : !sim.canMove(m.move, m.i, m.j);
      if (this.ghost.texture.key !== key) this.setKey(this.ghost, key);
      this.drawGrid(m.i, m.j, m.kind === 'substation' ? this.app.balance.network.reachCells.poste : this.app.balance.network.reachCells.direct, m.move);
      this.ghost.setFlipX(flip).setPosition(c.x, c.y).setTint(ok ? 0xffffff : 0xff8a80); this.setKey(this.ghostCell, ok ? 'cell_ok' : 'cell_bad'); this.ghostCell.setPosition(c.x, c.y).setScale(1.1 / this.ts);
    } else if (m.t === 'line') { for (const n of sim.s.nodes) if (m.a === null) mark(n, 'cell_ok'); else if (n.id === m.a || n.id === m.b) mark(n, 'cell_ring'); else if (sim.checkLine(m.a, n.id).ok) mark(n, 'cell_ok'); }
    else if (this.app.selected !== null) { const n = sim.node(this.app.selected); if (n) mark(n, 'cell_ring'); }
    this.trim(this.marks, k);
  }
  /** Cases constructibles autour de l'aperçu, et portée des lignes. */
  private drawGrid(I: number, J: number, reach: number, move?: number) {
    const key = I + ',' + J + ',' + reach + ',' + (move ?? '') + this.app.sim.version; if (key === this.gridAt) return; this.gridAt = key; const g = this.grid, o = center({ i: I, j: J }); g.clear();
    for (let i = I - 10; i <= I + 11; i++) for (let j = J - 10; j <= J + 11; j++) { const d = Math.hypot(i - I - .5, j - J - .5); if (d > 10.5 || !terrain.buildable(i, j)) continue; g.lineStyle(2, 0xffffff, .34 * (1 - d / 13)); g.strokePoints([iso(i, j), iso(i + 1, j), iso(i + 1, j + 1), iso(i, j + 1)], true); }
    const rx = reach * Math.SQRT2 * 60; g.lineStyle(5, 0xe9c46a, .75); g.strokeEllipse(o.x, o.y, rx * 2, rx, 72);
    const sim = this.app.sim, me = move === undefined ? undefined : sim.node(move); if (me) for (const l of sim.linesOf(me.id)) { const q = sim.node(l.a === me.id ? l.b : l.a)!, p = center(q), far = Math.hypot(q.i - I, q.j - J) > sim.reach(me, q); g.lineStyle(7, far ? 0xef4444 : 0x10b981, .9); g.lineBetween(o.x, o.y, p.x, p.y); }
  }
  /** Les arbres hors de l'écran ne sont pas dessinés. */
  private cull() { const c = this.cam, hx = this.vw / 2 / c.z + 60, hy = this.vh / 2 / c.z + 110; for (const t of this.treeImgs) { const v = !t.off && Math.abs(t.x - c.x) < hx && Math.abs(t.y - c.y) < hy; if (t.img.visible !== v) t.img.setVisible(v); } }
  /** Emplacement libre le plus proche du centre de l'écran, pour présenter l'aperçu. */
  freeSpot(type: string): { i: number; j: number } {
    const c = this.toWorld(this.vw / 2, this.vh * .46), a = anchorAt(c.x, c.y); let best = a, bd = 1e9;
    for (let i = a.i - 22; i <= a.i + 22; i++) for (let j = a.j - 22; j <= a.j + 22; j++) if (!this.app.sim.canPlace(i, j, type)) { const p = center({ i, j }), d = Math.hypot(p.x - c.x, p.y - c.y); if (d < bd) { bd = d; best = { i, j }; } }
    return best;
  }
}
