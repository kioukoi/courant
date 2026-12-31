// Vie de la carte : circulation, bateaux, oiseaux, vent, chantiers, et effets quand quelque chose naît, grandit ou disparaît.
// Purement visuel : lit la simulation, ne la modifie jamais.
import type PhaserNS from 'phaser';
import type { App } from './app';
import type { GNode } from './sim';
import { BLADES, MAST, STACKS, WHEEL, WHEEL_BACK } from './art'; import { vu } from './anims'; import { Troupe } from './troupe';
import { H, MAP, Pt, RIVERS, W, center, distToPath, spline } from './world';
type Img = PhaserNS.GameObjects.Image;
export interface Host { app: App; ts: number; time: number; nightA: number; vw: number; vh: number; cam: { x: number; y: number; z: number }; sprite(key: string, x: number, y: number, depth: number): Img; setKey(im: Img, key: string): void; scene: PhaserNS.Scene; hook(n: GNode): Pt; /** câbles visibles : en service, ou rompus */ wiresOf(cut: boolean): Pt[][]; treeIn(ok: (p: Pt) => boolean): Pt | null }
export interface Bit { im: Img; t: number; life: number; x: number; y: number; vx: number; vy: number; g: number; s0: number; s1: number; a: number; r: number; vr: number; drag: number }
interface Road { path: Pt[]; cum: number[]; len: number }
const road = (path: Pt[]): Road => { const cum = [0]; for (let k = 1; k < path.length; k++) cum.push(cum[k - 1] + Math.hypot(path[k].x - path[k - 1].x, path[k].y - path[k - 1].y)); return { path, cum, len: cum[cum.length - 1] }; };
const at = (r: Road, d: number) => { let a = 0, b = r.cum.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (r.cum[m] <= d) a = m; else b = m; } const p = r.path[a], q = r.path[b], t = (d - r.cum[a]) / (r.cum[b] - r.cum[a] || 1); return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t, dx: (q.x - p.x) / (r.cum[b] - r.cum[a] || 1), dy: (q.y - p.y) / (r.cum[b] - r.cum[a] || 1) }; };
const D = { obj: 10, smoke: 4205, cloud: 4700, lit: 5105, fx: 5140, sky: 5145 };
const PARTY = [0xffd15c, 0xff8a5c, 0x7dffd0, 0x9be2ff, 0xf7a8d8, 0xffffff];

export class Life {
  /** Vent à l'écran, lissé : direction et force. */
  wx = -1; wy = 0; wind = .5; angle = Math.PI;
  private roads = MAP.tracks.map(t => road(spline(t))); private rivers = RIVERS.map(r => road(r.path));
  private pools = new Map<string, Img[]>(); private used = new Map<string, number>(); private bits: Bit[] = []; private free = new Map<string, Img[]>();
  private cars = Array.from({ length: 26 }, (_, k) => ({ r: [0, 4, 2, 0, 3, 4, 1, 2][k % 8], d: (k * .381) % 1, dir: k % 2 ? 1 : -1, v: 26 + (k * 7) % 14, k }));
  private boats = [{ r: 0, d: .1, v: 15 }, { r: 0, d: .45, v: 13 }, { r: 0, d: .8, v: 17 }, { r: 1, d: .3, v: 11 }, { r: 2, d: .2, v: 12 }, { r: 2, d: .7, v: 14 }];
  private flocks: { x: number; y: number; n: number; ph: number }[] = []; private plane: { x: number; y: number; vx: number; key: string } | null = null; private planeT = 9; private clouds = Array.from({ length: 11 }, (_, k) => ({ x: (k * 1371) % W, y: 300 + (k * 977) % (H - 500), s: 1.5 + (k % 3) * .5 }));
  private gusts = Array.from({ length: 12 }, (_, k) => ({ x: 0, y: 0, t: 1 + k * .2, life: 1, leaf: k % 3 === 2 })); private dustT = 0; private coinT = 0; g!: PhaserNS.GameObjects.Graphics; private spin = 0; private rockets: { t: number; x: number; y: number }[] = [];
  readonly troupe: Troupe; readonly masts = BLADES;
  constructor(private h: Host) { this.g = h.scene.add.graphics().setDepth(D.smoke); this.troupe = new Troupe(this, h, this.roads.map(r => r.path)); }
  /** -1 si l'image de l'ouvrage est en miroir. */
  side(n: GNode) { const s = this.h.app.sim; return n.kind !== 'district' && s.facing(n) % 2 ? -1 : 1; }
  back(n: GNode) { const r = this.h.app.sim.facing(n); return r === 1 || r === 2; }
  stacks(n: GNode): [number, number][] { const d = this.side(n); return (STACKS[this.spriteOf(n)] ?? []).map(([x, y]) => [x * d, y]); }
  spriteOf(n: GNode) { return this.h.app.sim.defOf(n).sprite ?? 'coal'; }
  damNear(x: number, y: number) { const sim = this.h.app.sim; return sim.s.nodes.some(n => { if (n.kind !== 'plant' || sim.plantDef(n.type).site !== 'river') return false; const c = center(n); return Math.hypot(c.x - x, (c.y - y) * 1.4) < 150; }); }
  wet(x: number, y: number) { return RIVERS.some(r => distToPath(x, y, r.path) < r.width / 2 + 12); }
  splash(x: number, y: number) { for (let k = 0; k < 7; k++) this.bit('dot', x, y, { vx: (Math.random() - .5) * 80, vy: -60 - Math.random() * 40, g: 260, life: .55, s0: .6, s1: .2, tint: 0xe2f6ff, depth: D.smoke }); }

  // ---------- réserve d'images ----------
  private begin() { this.used.clear(); }
  put(key: string, x: number, y: number, depth: number): Img { const L = this.pools.get(key) ?? []; if (!L.length) this.pools.set(key, L); const k = this.used.get(key) ?? 0; this.used.set(key, k + 1); return (L[k] ??= this.h.sprite(key, 0, 0, depth)).setVisible(true).setPosition(x, y).setDepth(depth).setTint(0xffffff).setRotation(0).setFlipX(false).setAlpha(1); }
  private end() { for (const [key, L] of this.pools) for (let k = this.used.get(key) ?? 0; k < L.length; k++) if (L[k].visible) L[k].setVisible(false); }
  seen(x: number, y: number, m = 80) { const c = this.h.cam; return Math.abs(x - c.x) < this.h.vw / 2 / c.z + m && Math.abs(y - c.y) < this.h.vh / 2 / c.z + m; }

  // ---------- particules ----------
  bit(key: string, x: number, y: number, o: Partial<Bit> & { tint?: number; depth?: number }) {
    if (this.bits.length > (this.h.app.prefs.lively ? 320 : 40)) return; const im = this.free.get(key)?.pop() ?? this.h.sprite(key, x, y, D.fx);
    im.setVisible(true).setPosition(x, y).setDepth(o.depth ?? D.fx).setTint(o.tint ?? 0xffffff); this.bits.push({ im, t: 0, life: 1, x, y, vx: 0, vy: 0, g: 0, s0: 1, s1: 1, a: 1, r: 0, vr: 0, drag: 0, ...o });
  }
  private flow(dt: number) {
    let k = 0; for (const b of this.bits) { b.t += dt; const u = b.t / b.life; if (u >= 1) { b.im.setVisible(false); const key = b.im.texture.key, L = this.free.get(key) ?? []; if (!L.length) this.free.set(key, L); L.push(b.im); continue; } if (b.t >= 0) { const f = Math.exp(-b.drag * dt); b.vx *= f; b.vy = b.vy * f + b.g * dt; b.x += b.vx * dt; b.y += b.vy * dt; b.r += b.vr * dt; } b.im.setPosition(b.x, b.y).setRotation(b.r).setScale((b.s0 + (b.s1 - b.s0) * Math.max(0, u)) / this.h.ts).setAlpha(b.t < 0 ? 0 : b.a * Math.min(1, (1 - u) * 2.2)); this.bits[k++] = b; } this.bits.length = k;
  }
  dust(x: number, y: number, n = 12, r = 90, tint = 0xd9c49a) { for (let k = 0; k < n; k++) { const a = k / n * 6.283 + Math.random() * .5; this.bit('smoke', x + Math.cos(a) * r * .55, y + Math.sin(a) * r * .28, { vx: Math.cos(a) * r * 1.1, vy: Math.sin(a) * r * .5 - 18, drag: 2.4, life: .7 + Math.random() * .5, s0: .7, s1: 2.3, a: .8, tint, depth: D.smoke }); } }
  stars(x: number, y: number, n = 12, tints = PARTY) { for (let k = 0; k < n; k++) { const a = Math.random() * 6.283, v = 70 + Math.random() * 130; this.bit('star', x, y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v * .7 - 70, g: 150, drag: 1.1, life: .7 + Math.random() * .6, s0: .5 + Math.random() * .5, s1: .1, vr: 3, tint: tints[k % tints.length] }); } }
  ring(x: number, y: number, tint = 0xffd98a, s1 = 1.7) { this.bit('ring', x, y, { life: .75, s0: .35, s1, a: .95, tint, depth: D.smoke }); }
  confetti(x: number, y: number, n = 26) { for (let k = 0; k < n; k++) this.bit('bit', x + (Math.random() - .5) * 60, y, { vx: (Math.random() - .5) * 220, vy: -150 - Math.random() * 130, g: 260, drag: .9, life: 1.3 + Math.random() * .8, s0: 1, s1: .8, r: Math.random() * 6, vr: (Math.random() - .5) * 16, tint: PARTY[k % PARTY.length] }); }
  /** Feu d'artifice au-dessus des quartiers les plus peuplés. */
  fireworks(n = 7) { vu('artifice'); const top = [...this.h.app.sim.districts].sort((a, b) => b.pop - a.pop).slice(0, 4).map(center); if (!top.length) return; for (let k = 0; k < n; k++) { const p = top[k % top.length]; this.rockets.push({ t: k * .38, x: p.x + (Math.random() - .5) * 240, y: p.y - 190 - Math.random() * 110 }); } }

  // ---------- moments forts ----------
  private pop(im: Img, from: number, ms = 520) { const s = 1 / this.h.ts; this.h.scene.tweens.killTweensOf(im); im.setScale(s * (2 - from), s * from); this.h.scene.tweens.add({ targets: im, scaleX: s, scaleY: s, duration: ms, ease: 'Back.easeOut', easeParams: [2.4] }); }
  /** Un chantier s'installe : le bâtiment tombe, rebondit, soulève la poussière. */
  born(im: Img, p: Pt) { vu('pose'); const y = p.y; this.h.scene.tweens.killTweensOf(im); im.setPosition(p.x, y - 170).setAlpha(.2); this.h.scene.tweens.add({ targets: im, y, alpha: 1, duration: 330, ease: 'Quad.easeIn', onComplete: () => { if (!im.active) return; this.pop(im, .72); this.dust(p.x, y, 14); this.ring(p.x, y, 0xffffff, 1.3); } }); }
  opened(im: Img, p: Pt) { vu('service'); this.pop(im, .55, 700); this.dust(p.x, p.y, 10); this.ring(p.x, p.y); this.ring(p.x, p.y, 0x9be2ff, 2.4); this.stars(p.x, p.y - 60, 14, [0xffe9a8, 0x9be2ff, 0xffffff]); }
  evolved(im: Img, p: Pt) { vu('evolution'); im.setTintFill(0xfff3c4); this.h.scene.time.delayedCall(110, () => im.active && im.clearTint()); this.pop(im, .5, 760); this.dust(p.x, p.y, 10); this.ring(p.x, p.y, 0x7dffd0, 2.1); this.confetti(p.x, p.y - 70); }
  gone(key: string, p: Pt, flip = false) { vu('demolition'); const im = this.h.sprite(key, p.x, p.y, D.obj + p.y + 21).setFlipX(flip), s = 1 / this.h.ts; this.h.scene.tweens.add({ targets: im, scaleY: s * .06, scaleX: s * 1.12, alpha: .25, angle: 3, duration: 620, ease: 'Quad.easeIn', onComplete: () => im.destroy() }); this.dust(p.x, p.y, 22, 110, 0xb9a88a); for (let k = 0; k < 12; k++) this.bit('bit', p.x + (Math.random() - .5) * 90, p.y - 30 - Math.random() * 40, { t: -k * .03, vx: (Math.random() - .5) * 170, vy: -120 - Math.random() * 90, g: 420, life: 1, s0: 1.4, s1: 1, r: Math.random() * 6, vr: 8, tint: [0x8d7350, 0xa5614a, 0x6c665b][k % 3], depth: D.smoke }); }
  /** Les poteaux se dressent l'un après l'autre, puis une étincelle court le long du câble. */
  strung(poles: Img[], path: Pt[]) { vu('poteaux'); const s = 1 / this.h.ts; poles.forEach((im, k) => { const f = im.scaleY; im.setScale(f, 0); this.h.scene.tweens.add({ targets: im, scaleY: f, duration: 330, delay: 60 + k * 70, ease: 'Back.easeOut' }); void s; }); this.run(path, 0xffe28a, .25 + poles.length * .07); }
  run(path: Pt[], tint = 0x9be2ff, delay = 0) { vu('cable'); const n = Math.min(46, path.length); for (let k = 0; k < n; k++) { const p = path[Math.floor(k * (path.length - 1) / Math.max(1, n - 1))]; this.bit('dot', p.x, p.y, { t: -delay - k * .018, life: .45, s0: 1.4, s1: .3, tint, depth: D.fx }); } const e = path[path.length - 1]; for (let k = 0; k < 8; k++) this.bit('star', e.x, e.y, { t: -delay - n * .018, life: .6, vx: Math.cos(k) * 90, vy: Math.sin(k * 1.3) * 70, s0: .6, s1: .1, tint }); }
  cut(path: Pt[]) { vu('coupure'); for (let k = 0; k < path.length; k += Math.max(1, Math.floor(path.length / 26))) { const p = path[k]; this.bit('dot', p.x, p.y, { life: .7 + Math.random() * .3, vy: -10, g: 260, vx: (Math.random() - .5) * 60, s0: 1.2, s1: .4, tint: 0xffa25c }); } }
  coin(x: number, y: number, n = 1) { vu('recettes'); for (let k = 0; k < n; k++) this.bit('coin', x + (Math.random() - .5) * 26 * (n > 1 ? 2 : 1), y, { t: -k * .07, vy: -62 - Math.random() * 20, drag: .7, life: 1.5, s0: .5, s1: .85, vr: 0 }); }

  /** Un ouvrage déplacé : il se soulève, vole vers sa place et se repose. */
  moved(im: Img, from: Pt, to: Pt) { vu('deplacement'); this.dust(from.x, from.y, 16); const sc = this.h.scene; sc.tweens.killTweensOf(im); im.setScale(1 / this.h.ts); sc.tweens.addCounter({ from: 0, to: 1, duration: 850, ease: 'Sine.easeInOut', onUpdate: t => { if (!im.active) return; const u = t.getValue() ?? 1; im.setPosition(from.x + (to.x - from.x) * u, from.y + (to.y - from.y) * u - Math.sin(u * Math.PI) * 150).setRotation(Math.sin(u * Math.PI * 2) * .06); }, onComplete: () => { if (!im.active) return; im.setPosition(to.x, to.y).setRotation(0); this.pop(im, .7); this.dust(to.x, to.y, 16); this.ring(to.x, to.y, 0xffe28a, 1.6); } }); }
  /** Remise à neuf : un éclat balaie l'ouvrage. */
  renewed(p: Pt, delay = 0) { vu('modernise'); this.bit('sheen', p.x - 70, p.y - 26, { t: -delay, vx: 200, life: .7, s0: 1.5, s1: 1.5, a: .95 }); this.bit('ring', p.x, p.y, { t: -delay - .2, life: .7, s0: .3, s1: 1.4, a: .9, tint: 0x7dffd0, depth: D.smoke }); for (let k = 0; k < 7; k++) this.bit('star', p.x + (Math.random() - .5) * 90, p.y - 10 - Math.random() * 60, { t: -delay - .15 - k * .05, life: .7, vy: -24, s0: .8, s1: .1, vr: 2, tint: k % 2 ? 0xffffff : 0x7dffd0 }); }
  /** Réparation terminée : une clé apparaît et tourne. */
  repaired(p: Pt) { vu('repare'); this.bit('wrench', p.x, p.y - 50, { life: 1.3, vy: -26, s0: 1.7, s1: 1.2, r: -.6, vr: 1.5 }); this.ring(p.x, p.y, 0x7dffd0, 1.5); this.stars(p.x, p.y - 40, 8, [0x7dffd0, 0xffffff]); }
  /** Un quartier perd ou retrouve le courant. */
  lights(p: Pt, on: boolean, first: boolean) {
    if (first) { vu('ampoule'); this.bit('bulb', p.x, p.y - 70, { life: 2, vy: -20, s0: 1.2, s1: 2, drag: .5 }); this.ring(p.x, p.y, 0xffe28a, 2.6); this.stars(p.x, p.y - 60, 14, [0xffe9a8, 0xffffff]); return; }
    vu(on ? 'rallumage' : 'delestage'); for (let k = 0; k < 14; k++) { const a = k / 14 * 6.283; this.bit(on ? 'dot' : 'smoke', p.x + Math.cos(a) * (on ? 20 : 110), p.y - 16 + Math.sin(a) * (on ? 10 : 52), { t: -k * .02, vx: Math.cos(a) * (on ? 150 : -120), vy: Math.sin(a) * (on ? 74 : -58), life: .75, s0: on ? 1.8 : 1.6, s1: on ? .5 : .5, a: on ? 1 : .8, tint: on ? 0xffe28a : 0x20242e, depth: D.fx }); }
  }
  /** Le voleur détale, la police derrière. */
  chase(p: Pt) { vu('police'); for (const [k, key, tint] of [[0, 'walk1', 0x222831], [1, 'police', 0xffffff]] as [number, string, number][]) this.bit(key, p.x - 90 - k * 62, p.y + 74, { vx: 118, life: 3, s0: k ? 1.1 : 1.5, s1: k ? 1.1 : 1.5, tint, depth: D.smoke }); for (let k = 0; k < 22; k++) this.bit('dot', p.x - 152 + k * 16, p.y + 57, { t: -k * .135, life: .16, s0: 2.4, s1: 1.6, tint: k % 2 ? 0x4aa8ff : 0xff4a3a }); }
  /** Trois avions, trois fumées. */
  parade() { vu('patrouille'); this.jets = { t: 0, y: this.h.cam.y - this.h.vh * .16 / this.h.cam.z, x: this.h.cam.x - this.h.vw / 2 / this.h.cam.z - 160 }; } private jets: { t: number; x: number; y: number } | null = null; private jetT = 0;

  // ---------- chaque image ----------
  update(dt: number, sp: number) {
    const { h } = this, app = h.app, sim = app.sim, s = sim.s, full = app.prefs.lively, T = performance.now() / 1000, go = sp ? dt * (.75 + sp * .25) : 0, z = h.cam.z, night = h.nightA;
    const an = sim.windAngle(s.tick + (sp ? Math.min(1, app.acc) : 0)); this.angle = an; this.wx = Math.cos(an); this.wy = Math.sin(an) * .6; this.wind += (s.wind - this.wind) * Math.min(1, dt);
    this.begin(); this.flow(dt); const g = this.g; g.clear(); if (app.network) { this.end(); return; }
    if (this.jets) { const j = this.jets; j.x += dt * 330; j.t += dt; const puff = (this.jetT -= dt) < 0; if (puff) this.jetT = .035; for (let k = 0; k < 3; k++) { const x = j.x - (k === 1 ? 0 : 54), y = j.y + (k - 1) * 38; this.put('airliner', x, y, D.sky).setScale(.62 / h.ts).setAlpha(1); if (puff) this.bit('smoke', x - 42, y, { life: 2.4, s0: .5, s1: 1.5, a: .95, tint: [0x3b7fe0, 0xffffff, 0xe0483a][k], depth: D.sky - 1 }); } if (j.x > h.cam.x + h.vw / 2 / z + 260) this.jets = null; }
    for (let k = 0; k < this.rockets.length; k++) { const r = this.rockets[k]; if ((r.t -= dt) > 0) continue; const col = [PARTY[k % 6], 0xffffff]; for (let q = 0; q < (full ? 26 : 8); q++) { const a = q / 26 * 6.283, v = 150 + (q % 3) * 45; this.bit('dot', r.x, r.y, { vx: Math.cos(a) * v, vy: Math.sin(a) * v, g: 70, drag: 1.5, life: 1.2, s0: 1.5, s1: .3, tint: col[q % 2] }); } this.rockets.splice(k--, 1); }
    // chantiers : grue qui tourne, poussière ; moulins : roue
    this.spin += go * 1.7; const works = s.nodes.filter(n => !sim.ready(n) || n.growTick); for (const n of works) { const c = center(n); if (!this.seen(c.x, c.y, 160)) continue; vu('grue'); vu('poussiere'); const x = c.x + MAST[0], y = c.y + MAST[1]; this.put('mast', x, y, D.obj + c.y + 21).setScale(.62 / h.ts); this.put('jib', x, y - 104, D.obj + c.y + 22).setScale(.62 / h.ts * Math.cos(this.spin * .33 + n.id), .62 / h.ts); }
    if (go && (this.dustT -= dt) < 0) { this.dustT = .32; for (const n of works.slice(0, 6)) { const c = center(n); this.bit('smoke', c.x + (Math.random() - .5) * 90, c.y + (Math.random() - .5) * 40, { vx: this.wx * 30, vy: -24, life: 1, s0: .4, s1: 1.4, a: .6, tint: 0xd9c49a, depth: D.smoke }); if (Math.random() < .5) this.bit('star', c.x + (Math.random() - .5) * 70, c.y - 12 - Math.random() * 30, { vy: -30, g: 160, vx: (Math.random() - .5) * 80, life: .4, s0: .35, s1: .1, tint: 0xffd15c }); } }
    for (const n of s.nodes) if (n.type === 'mill' && sim.ready(n)) { const c = center(n); if (!this.seen(c.x, c.y)) continue; vu('roue'); const Q = this.back(n) ? WHEEL_BACK : WHEEL, x = c.x + Q[0] * this.side(n), y = c.y + Q[1], a = n.broken ? 0 : this.spin * (.5 + n.eff); g.lineStyle(2.4, 0x5f4430, 1); for (let k = 0; k < 8; k++) { const q = a + k * .7854; g.lineBetween(x, y, x + Math.cos(q) * 19, y + Math.sin(q) * 24); g.lineBetween(x + Math.cos(q - .12) * 22, y + Math.sin(q - .12) * 27, x + Math.cos(q + .12) * 22, y + Math.sin(q + .12) * 27); } }
    if (!full) { this.end(); return; } this.troupe.update(sp ? dt : 0, sim);
    // ombres de nuages, poussées par le vent
    const storm = ['storm', 'rain', 'gloom', 'snow'].includes(sim.weatherDef()?.fx ?? ''); for (const c of this.clouds) { const v = 14 + this.wind * 46; c.x += this.wx * v * go; c.y += this.wy * v * go; const m = 420; if (c.x < -m) c.x = W + m; if (c.x > W + m) c.x = -m; if (c.y < -m) c.y = H + m; if (c.y > H + m) c.y = -m; if (this.seen(c.x, c.y, 420)) vu('nuages'), this.put('cloud', c.x, c.y, D.cloud).setScale(c.s / h.ts).setAlpha((storm ? .55 : .34) * (1 - night)); }
    // circulation : charrettes, puis autos et camions, phares la nuit
    const y0 = sim.yearFloat, busy = Math.min(this.cars.length, 4 + Math.floor(sim.population / 7000)); for (let k = 0; k < busy; k++) {
      const c = this.cars[k], R = this.roads[c.r], motor = y0 > 1908 + (k * 5) % 22, v = motor ? c.v * (y0 > 1950 ? 1.9 : 1.4) : c.v * .55; c.d = (c.d + c.dir * v * go / R.len + 1) % 1; const p = at(R, c.d * R.len); if (!this.seen(p.x, p.y)) continue;
      const key = motor ? (k % 5 === 4 ? 'truck' : 'car' + k % 4) : 'cart', dx = p.dx * c.dir, dy = p.dy * c.dir, x = p.x - p.dy * 7 * c.dir, y = p.y + Math.abs(p.dx) * 6 * c.dir, tilt = Math.max(-.42, Math.min(.42, Math.atan2(dy, Math.abs(dx)))) * .7, edge = Math.min(1, Math.min(c.d, 1 - c.d) * 30), dark = this.nodeNear(x, y);
      if (dark) continue; vu(!motor ? 'charrette' : key === 'truck' ? 'camion' : 'auto'); if (motor && night > .12) vu('phares'); const im = this.put(key, x, y + Math.sin(T * 11 + k) * (motor ? .25 : .8), D.obj + y); im.setScale(.95 / h.ts).setFlipX(dx < 0).setRotation(dx < 0 ? -tilt : tilt).setAlpha(edge); if (motor && night > .12) this.put('dot', x + (dx < 0 ? -20 : 20), y - 5 + tilt * 16, D.lit).setTint(0xffe9a8).setScale(1.05 / h.ts).setAlpha(Math.min(1, night * 2) * edge);
    }
    // péniches : elles suivent le courant et s'effacent près des barrages
    const dams = s.nodes.filter(n => n.kind === 'plant' && sim.plantDef(n.type).site === 'river').map(center); for (const b of this.boats) { const R = this.rivers[b.r]; b.d = (b.d + b.v * go / R.len) % 1; const p = at(R, b.d * R.len); if (!this.seen(p.x, p.y)) continue; const near = Math.min(1, ...dams.map(d => (Math.hypot(d.x - p.x, d.y - p.y) - 130) / 90)); if (near <= 0) continue; vu('peniche'); if (night > .12) vu('fanal'); const tl = Math.atan2(p.dy, Math.abs(p.dx)) * .7; this.put('boat', p.x, p.y + 6 + Math.sin(T * 1.3 + b.d * 40) * 1.4, D.obj + p.y).setScale(.95 / h.ts).setFlipX(p.dx < 0).setRotation(p.dx < 0 ? -tl : tl).setAlpha(near); if (night > .12) this.put('dot', p.x + (p.dx < 0 ? 38 : -38), p.y - 14, D.lit).setTint(0xffd27a).setScale(1.1 / h.ts).setAlpha(Math.min(1, night * 2) * near); }
    // passants autour des quartiers éclairés
    if (z > .42) { let w = 0; for (const n of s.nodes) { if (n.kind !== 'district' || !sim.ready(n) || w > 54) continue; const c = center(n); if (!this.seen(c.x, c.y)) continue; vu('passants'); const m = Math.round(Math.min(7, 2 + n.pop / 2500) * (night > .25 ? .45 : 1)); for (let k = 0; k < m; k++, w++) { const u = ((T * (sp ? .011 : 0) * (1 + k % 3 * .3) * (k % 2 ? 1 : -1) + k * .271 + n.id * .13) % 1 + 1) % 1 * 4, q = Math.floor(u), f = u - q, C = [[0, -66], [132, 0], [0, 66], [-132, 0]], a = C[q], b = C[(q + 1) % 4], x = c.x + a[0] + (b[0] - a[0]) * f, y = c.y + a[1] + (b[1] - a[1]) * f; this.put('walk' + k % 2, x, y + Math.abs(Math.sin(T * 7 + k)) * -1.6, D.obj + y).setScale(1 / h.ts).setFlipX(k % 2 > 0); } } }
    // recettes : une pièce s'envole parfois d'un quartier alimenté
    if (go && (this.coinT -= dt * sp) < 0) { this.coinT = 2.2; const lit = s.nodes.filter(n => n.kind === 'district' && n.served > 0); const n = lit[Math.random() * lit.length | 0]; if (n) { const c = center(n); this.coin(c.x, c.y - 74); } }
    // oiseaux, ballon ou avion
    const view = { x: h.vw / 2 / z, y: h.vh / 2 / z }; if (this.flocks.length < 2 && night < .15 && !storm && Math.random() < dt * .25) this.flocks.push({ x: h.cam.x - Math.sign(this.wx || 1) * (view.x + 90), y: h.cam.y + (Math.random() - .5) * view.y * 1.3, n: 4 + Math.random() * 4 | 0, ph: Math.random() * 9 });
    this.flocks = this.flocks.filter(f => { const d = this.wx < 0 ? -1 : 1; f.x += d * (62 + this.wind * 60) * dt; f.y += this.wy * 22 * dt; if (Math.abs(f.x - h.cam.x) > view.x + 400) return false; vu('oiseaux'); for (let k = 0; k < f.n; k++) { const r = Math.ceil(k / 2), side = k % 2 ? 1 : -1; this.put('bird', f.x - d * r * 24, f.y + side * r * 13 + Math.sin(T * 2 + k) * 3, D.sky).setScale(1.05 / h.ts, Math.max(.25, .7 + Math.sin(T * 9 + k * .8 + f.ph) * .5) / h.ts).setAlpha(.85); } return true; });
    if (this.plane) { const p = this.plane; p.x += p.vx * dt; const y = p.y + Math.sin(T * .9) * 7, e = 170; if (Math.abs(p.x - h.cam.x) > view.x + 700) { this.plane = null; this.planeT = 26 + Math.random() * 24; } else { vu(p.key === 'balloon' ? 'montgolfiere' : p.key === 'biplane' ? 'biplan' : 'avion'); this.put(p.key, p.x, y, D.sky).setScale((p.key === 'balloon' ? 1.15 : 1) / h.ts).setFlipX(p.vx < 0).setAlpha(night > .3 ? .6 : 1); if (p.key === 'airliner' && this.seen(p.x, y, e)) this.bit('smoke', p.x - Math.sign(p.vx) * 62, y, { life: 1.6, s0: .5, s1: 1, a: .5, depth: D.sky - 1 }); } }
    else if (go && (this.planeT -= dt) < 0 && !storm) { const d = this.wx < 0 ? -1 : 1, key = y0 < 1916 ? 'balloon' : y0 < 1955 ? 'biplane' : 'airliner'; this.plane = { x: h.cam.x - d * (view.x + 100), y: h.cam.y + (Math.random() - .7) * view.y * .9, vx: d * (key === 'balloon' ? 26 : key === 'biplane' ? 92 : 170), key }; }
    // rafales et feuilles, dans le sens du vent
    const n = this.wind < .25 ? 1 : Math.min(this.gusts.length, 3 + Math.round((this.wind - .25) * 14)); for (let k = 0; k < n; k++) { const q = this.gusts[k]; q.t += dt; if (q.t > q.life) { q.t = 0; q.life = 1.3 + Math.random() * 1.5; q.x = h.cam.x + (Math.random() - .5) * view.x * 2 - this.wx * 160; q.y = h.cam.y + (Math.random() - .5) * view.y * 2; } const v = (130 + this.wind * 330) * (q.leaf ? .7 : 1), u = q.t / q.life, al = Math.sin(Math.PI * u); q.x += this.wx * v * dt; q.y += this.wy * v * dt; vu(q.leaf ? 'feuilles' : 'rafales'); if (q.leaf) this.put('leaf', q.x, q.y + Math.sin(q.t * 7 + k) * 12, D.sky).setRotation(q.t * 6 + k).setScale(1.1 / h.ts).setAlpha(al * .95); else this.put('gust', q.x, q.y, D.sky).setRotation(Math.atan2(this.wy, this.wx)).setScale((.9 + this.wind * .7) / h.ts).setAlpha(al * (.2 + this.wind * .5)); }
    this.end();
  }
  /** Un véhicule passe derrière un bâtiment posé sur la route : on le masque. */
  nodeNear(x: number, y: number, m = 1) { return this.h.app.sim.s.nodes.some(n => { const c = center(n); return Math.abs(x - c.x) / 112 + Math.abs(y - c.y) / 58 < m; }); }
}
