// Dessins provisoires générés par code (diorama low-poly). À remplacer par de vrais sprites :
// il suffira de charger des images portant les mêmes clés de texture.
import { LIFE_SPRITES } from './lifeart'; import { TROUPE_SPRITES } from './troupeart';
import { MAP, RAIL, W, H, RIVERS, Pt, spline, distToPath, nearHill, nearestRiver } from './world';

export function rng(seed: number) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
type C = CanvasRenderingContext2D;
const shade = (hex: string, k: number) => { // k<0 fonce, k>0 éclaircit
  const n = parseInt(hex.slice(1), 16), f = (c: number) => Math.round(k < 0 ? c * (1 + k) : c + (255 - c) * k);
  return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`;
};
/** Point du repère local (cases) vers l'écran. */
const P = (i: number, j: number, z = 0): [number, number] => [(i - j) * 60, (i + j) * 30 - z];
function poly(c: C, pts: [number, number][], fill: string | CanvasGradient, stroke?: string) {
  c.beginPath(); pts.forEach((p, k) => k ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath();
  c.fillStyle = fill; c.fill();
  c.strokeStyle = stroke ?? fill; c.lineWidth = stroke ? 1 : .6; c.stroke();
}
function shadow(c: C, i: number, j: number, w: number, d: number, h: number) { // ombre portée vers la droite
  const s = h / 95;
  poly(c, [P(i, j), P(i + w, j), P(i + w + s, j - s * .25), P(i + w + s, j + d - s * .25), P(i + w, j + d), P(i, j + d)], 'rgba(40,45,20,.22)', 'rgba(0,0,0,0)');
}
function box(c: C, i: number, j: number, w: number, d: number, h: number, col: string, top?: string, z = 0) {
  poly(c, [P(i, j + d, z), P(i + w, j + d, z), P(i + w, j + d, z + h), P(i, j + d, z + h)], shade(col, -.04));
  poly(c, [P(i + w, j, z), P(i + w, j + d, z), P(i + w, j + d, z + h), P(i + w, j, z + h)], shade(col, -.26));
  poly(c, [P(i, j, z + h), P(i + w, j, z + h), P(i + w, j + d, z + h), P(i, j + d, z + h)], top ?? shade(col, .18));
}
/** Fenêtres sur la face gauche (j max) et la face droite (i max). */
function windows(c: C, i: number, j: number, w: number, d: number, z: number, nl: number, nr: number, floors: number, fh: number, lit: boolean, r: () => number) {
  for (let f = 0; f < floors; f++) {
    const z0 = z + f * fh + fh * .32, z1 = z0 + fh * .46;
    const draw = (a: [number, number], b: [number, number], left: boolean) => {
      const on = r() > .22;
      if (lit) { if (on) poly(c, [[a[0], a[1] - z0], [b[0], b[1] - z0], [b[0], b[1] - z1], [a[0], a[1] - z1]], '#ffd27a'); }
      else poly(c, [[a[0], a[1] - z0], [b[0], b[1] - z0], [b[0], b[1] - z1], [a[0], a[1] - z1]], left ? '#4b5a5c' : '#38464a');
    };
    for (let k = 0; k < nl; k++) { const u = w / nl; draw(P(i + u * (k + .28), j + d), P(i + u * (k + .72), j + d), true); }
    for (let k = 0; k < nr; k++) { const u = d / nr; draw(P(i + w, j + u * (k + .28)), P(i + w, j + u * (k + .72)), false); }
  }
}
function gable(c: C, i: number, j: number, w: number, d: number, h: number, rh: number, wall: string, roof: string, alongI = true, z = 0) {
  box(c, i, j, w, d, h, wall, undefined, z);
  const t = z + h, o = .035;
  if (alongI) {
    const jm = j + d / 2, a = P(i - o, jm, t + rh), b = P(i + w + o, jm, t + rh);
    poly(c, [P(i - o, j - o, t), P(i + w + o, j - o, t), b, a], shade(roof, -.3));
    poly(c, [P(i + w, j, t), P(i + w, j + d, t), P(i + w, jm, t + rh)], shade(wall, -.26));
    poly(c, [P(i - o, j + d + o, t - 1), P(i + w + o, j + d + o, t - 1), b, a], shade(roof, .06));
  } else {
    const im = i + w / 2, a = P(im, j - o, t + rh), b = P(im, j + d + o, t + rh);
    poly(c, [P(i - o, j - o, t), P(i - o, j + d + o, t), b, a], shade(roof, .1));
    poly(c, [P(i, j + d, t), P(i + w, j + d, t), P(im, j + d, t + rh)], shade(wall, -.04));
    poly(c, [P(i + w + o, j - o, t - 1), P(i + w + o, j + d + o, t - 1), b, a], shade(roof, -.18));
  }
}
function stack(c: C, i: number, j: number, h: number, r0: number, r1: number, col = '#b9b2a4') {
  const [x, y] = P(i, j), g = c.createLinearGradient(x - r0, 0, x + r0, 0);
  g.addColorStop(0, shade(col, .12)); g.addColorStop(.45, col); g.addColorStop(1, shade(col, -.38));
  c.beginPath(); c.moveTo(x - r0, y); c.ellipse(x, y, r0, r0 * .5, 0, Math.PI, 0, true); c.lineTo(x + r1, y - h); c.lineTo(x - r1, y - h); c.closePath(); c.fillStyle = g; c.fill();
  c.save(); c.clip();
  for (const [a, b] of [[.78, .87], [.94, 1.1]]) { c.fillStyle = 'rgba(168,62,44,.88)'; c.fillRect(x - r0, y - h * b, r0 * 2, h * (b - a)); }
  c.fillStyle = 'rgba(0,0,0,.14)'; c.fillRect(x + r0 * .35, y - h - 4, r0, h + 20); c.restore();
  c.beginPath(); c.ellipse(x, y - h, r1, r1 * .5, 0, 0, 7); c.fillStyle = '#7d3529'; c.fill();
  c.beginPath(); c.ellipse(x, y - h, r1 * .66, r1 * .33, 0, 0, 7); c.fillStyle = '#2b2422'; c.fill();
}
function fence(c: C, a: [number, number], b: [number, number]) {
  const n = 9; c.strokeStyle = 'rgba(70,66,58,.75)'; c.lineWidth = 1.1; c.beginPath();
  for (let k = 0; k <= n; k++) { const x = a[0] + (b[0] - a[0]) * k / n, y = a[1] + (b[1] - a[1]) * k / n; c.moveTo(x, y); c.lineTo(x, y - 10); }
  c.moveTo(a[0], a[1] - 9); c.lineTo(b[0], b[1] - 9); c.moveTo(a[0], a[1] - 4); c.lineTo(b[0], b[1] - 4); c.stroke();
}
function transformer(c: C, i: number, j: number) {
  box(c, i, j, .24, .16, 13, '#5f9184');
  for (const k of [.05, .12, .19]) { const [x, y] = P(i + k, j + .08, 13); c.fillStyle = '#7a3b2c'; c.fillRect(x - 1.6, y - 10, 3.2, 10); c.fillStyle = '#c98a5a'; c.fillRect(x - 2.4, y - 7, 4.8, 1.6); }
}
function gantry(c: C, i: number, j: number) {
  const a = P(i, j), b = P(i + .42, j); c.strokeStyle = '#6d6e68'; c.lineWidth = 2;
  c.beginPath(); c.moveTo(...a); c.lineTo(a[0], a[1] - 46); c.moveTo(...b); c.lineTo(b[0], b[1] - 46); c.moveTo(a[0] - 3, a[1] - 45); c.lineTo(b[0] + 3, b[1] - 43); c.moveTo(a[0], a[1] - 37); c.lineTo(b[0], b[1] - 37); c.stroke();
}
function plate(c: C, col: string, m = .04) {
  const a = -1 + m, b = 1 - m;
  poly(c, [P(a, b), P(b, b), P(b, b, -6), P(a, b, -6)], shade(col, -.3)); poly(c, [P(b, a), P(b, b), P(b, b, -6), P(b, a, -6)], shade(col, -.42));
  poly(c, [P(a, a), P(b, a), P(b, b), P(a, b)], col);
}

/** Point d'accroche des câbles, relatif au centre au sol du bâtiment. */
export const HOOK = { plant: { x: P(.5, -.75)[0], y: P(.5, -.75)[1] - 45 }, district: { x: 0, y: -64 }, substation: { x: P(0, -.7)[0], y: P(0, -.7)[1] - 48 } };

function coal(c: C, big: boolean) {
  plate(c, '#b7a98c');
  fence(c, P(-.94, -.94), P(.94, -.94)); fence(c, P(-.94, -.94), P(-.94, .94));
  // parc à charbon
  for (const [i, j, s] of [[-.62, .52, 1], [-.35, .66, .8]] as const) { const [x, y] = P(i, j); poly(c, [[x - 24 * s, y + 4], [x + 2, y - 20 * s], [x + 4 * s, y + 13 * s]], '#46413e'); poly(c, [[x + 2, y - 20 * s], [x + 26 * s, y + 3], [x + 4 * s, y + 13 * s]], '#2c2928'); }
  gantry(c, .28, -.75); transformer(c, .3, -.6); transformer(c, .62, -.42);
  if (big) {
    shadow(c, -.8, -.75, .95, 1.25, 70);
    stack(c, -.72, -.62, 132, 11, 7.5); stack(c, -.42, -.62, 132, 11, 7.5); stack(c, -.12, -.62, 132, 11, 7.5);
    gable(c, -.8, -.45, .9, .45, 50, 16, '#a5614a', '#4f7d7a'); windows(c, -.8, -.45, .9, .45, 0, 6, 2, 2, 23, false, () => 1);
    gable(c, -.8, .02, 1.25, .42, 30, 14, '#b06c52', '#5b8a86'); windows(c, -.8, .02, 1.25, .42, 0, 8, 2, 1, 27, false, () => 1);
    box(c, .55, .12, .3, .3, 20, '#d8cdb4');
  } else {
    shadow(c, -.7, -.5, .95, .7, 40);
    stack(c, -.55, -.62, 104, 10, 7); stack(c, -.2, -.62, 104, 10, 7);
    gable(c, -.75, -.42, 1.0, .5, 32, 16, '#b06c52', '#4f7d7a'); windows(c, -.75, -.42, 1.0, .5, 0, 6, 2, 1, 29, false, () => 1);
    box(c, .4, -.05, .36, .32, 18, '#d8cdb4');
  }
  fence(c, P(.94, -.94), P(.94, .94)); fence(c, P(-.94, .94), P(.94, .94));
}

const WALLS = ['#e3c98f', '#d9d2c0', '#b9694f', '#8fb0ad', '#d7a878', '#c4bda8'], ROOFS = ['#8a5a44', '#6e4a3c', '#5e6a72', '#9a5a3f'];
function tree(c: C, x: number, y: number, s: number, conifer: boolean) {
  c.fillStyle = 'rgba(40,50,20,.22)'; c.beginPath(); c.ellipse(x + 7 * s, y + 1, 14 * s, 5 * s, 0, 0, 7); c.fill();
  c.fillStyle = '#6b4a32'; c.fillRect(x - 2 * s, y - 9 * s, 4 * s, 10 * s);
  if (conifer) for (const [dy, w, h] of [[-6, 15, 20], [-18, 12, 18], [-29, 8.5, 17]]) {
    poly(c, [[x - w * s, y + dy * s], [x, y + (dy - h) * s], [x, y + (dy + 3) * s]], '#4f8a54'); poly(c, [[x + w * s, y + dy * s], [x, y + (dy - h) * s], [x, y + (dy + 3) * s]], '#34683f');
  } else {
    const pt = (a: number, r: number): [number, number] => [x + Math.cos(a) * r * s, y - 21 * s + Math.sin(a) * r * s];
    const N = 8, ring = Array.from({ length: N }, (_, k) => pt(k * 6.283 / N + .3, k % 2 ? 14 : 15.5)), mid = pt(4, 3), cols = ['#558a3f', '#4c7f3a', '#5d9445', '#79ad54', '#8bbd5e', '#83b559', '#6a9d4b', '#548840'];
    ring.forEach((p, k) => poly(c, [p, ring[(k + 1) % N], mid], cols[k]));
  }
}
/** Quartier : 4 niveaux, du hameau à la ville. `lit` ne dessine que les fenêtres éclairées. */
function district(c: C, level: number, lit: boolean) {
  const r = rng(77 + level * 13), rw = rng(5 + level);
  if (!lit) {
    plate(c, '#9fb463'); // pelouse
    const road = level < 1 ? '#b89a6c' : '#85827a';
    const strip = (a: number, b: number, d: number, e: number, col: string) => poly(c, [P(a, b), P(d, b), P(d, e), P(a, e)], col);
    if (level > 0) { strip(-.96, -.17, .96, .17, '#cfc6b2'); strip(-.17, -.96, .17, .96, '#cfc6b2'); }
    strip(-.96, -.11, .96, .11, road); strip(-.11, -.96, .11, .96, road);
    if (level > 0) { c.strokeStyle = 'rgba(255,250,230,.7)'; c.lineWidth = 1.2; c.setLineDash([5, 6]); c.beginPath(); c.moveTo(...P(-.94, 0)); c.lineTo(...P(-.14, 0)); c.moveTo(...P(.14, 0)); c.lineTo(...P(.94, 0)); c.moveTo(...P(0, -.94)); c.lineTo(...P(0, -.14)); c.moveTo(...P(0, .14)); c.lineTo(...P(0, .94)); c.stroke(); c.setLineDash([]); }
  }
  // 4 îlots, 4 parcelles chacun, dessinés d'arrière en avant
  const lots: [number, number][] = [];
  for (const bi of [-.9, .2]) for (const bj of [-.9, .2]) for (const a of [0, .36]) for (const b of [0, .36]) lots.push([bi + a, bj + b]);
  const density = [.4, .72, .92, 1, 1][level], keep = lots.map(() => r());
  const order = lots.map((l, k) => ({ l, k })).sort((a, b) => a.l[0] + a.l[1] - b.l[0] - b.l[1]);
  for (const { l: [i, j], k } of order) {
    const wall = level === 4 && r() > .45 ? ['#7fa6b8', '#8fb3bd', '#a9b7bd', '#6f94a8'][Math.floor(r() * 4)] : WALLS[Math.floor(r() * WALLS.length)], roof = ROOFS[Math.floor(r() * ROOFS.length)], central = Math.hypot(i + .15, j + .15) < (level === 4 ? .8 : .62), along = r() > .5, tall = r();
    if (keep[k] > density && !(level === 0 && k % 5 === 0)) { if (!lit) tree(c, ...P(i + .16, j + .16), .62, r() > .5); continue; }
    const w = .28, d = .28;
    if (level >= 2 && central) { // immeubles
      const fl = level === 4 ? 6 + Math.floor(tall * 6) : level === 3 ? 3 + Math.floor(tall * 3) : 2 + Math.floor(tall * 1.6), h = fl * 13 + 4;
      if (!lit) { shadow(c, i, j, w, d, h); box(c, i, j, w, d, h, wall, shade(wall, .3)); box(c, i + .07, j + .07, .1, .1, 6, '#a59f92', undefined, h); }
      windows(c, i, j, w, d, 0, 3, 3, fl, 13, lit, lit ? rw : () => 1);
    } else {
      const h = level === 0 ? 13 : 16;
      if (!lit) { shadow(c, i, j, w, d, h); gable(c, i, j, w, d, h, 12, wall, roof, along); }
      windows(c, i, j, w, d, 0, 2, 2, 1, h, lit, lit ? rw : () => 1);
    }
  }
  if (!lit) { // poste de raccordement central
    const [x, y] = P(0, 0); c.strokeStyle = '#5b4636'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 68); c.moveTo(x - 13, y - 62); c.lineTo(x + 13, y - 62); c.stroke();
    c.fillStyle = '#5f9184'; c.fillRect(x + 1, y - 50, 9, 13);
  }
}
function site(c: C) { // chantier
  plate(c, '#c2a273');
  for (const [i, j] of [[-.6, -.5], [.1, -.55], [-.55, .2]]) { box(c, i, j, .42, .4, 9, '#a68a63', '#8d7350'); }
  c.strokeStyle = '#8c6a3c'; c.lineWidth = 2.4;
  for (const [i, j] of [[-.4, -.4], [.4, -.4], [-.4, .4], [.4, .4]]) { const [x, y] = P(i, j); c.beginPath(); c.moveTo(x, y); c.lineTo(x, y - 40); c.stroke(); }
  c.lineWidth = 1.6; c.beginPath();
  for (const z of [20, 39]) { const q = [P(-.4, -.4, z), P(.4, -.4, z), P(.4, .4, z), P(-.4, .4, z)]; q.forEach((p, k) => k ? c.lineTo(...p) : c.moveTo(...p)); c.closePath(); } c.stroke();
}
function pole(c: C, steel: boolean) {
  c.fillStyle = 'rgba(40,45,20,.25)'; c.beginPath(); c.ellipse(8, 1, 14, 4, 0, 0, 7); c.fill();
  if (!steel) {
    c.strokeStyle = '#5b4232'; c.lineWidth = 4; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -62); c.stroke();
    c.strokeStyle = '#7a5b45'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(-1, 0); c.lineTo(-1, -62); c.stroke();
    c.strokeStyle = '#5b4232'; c.lineWidth = 3; c.beginPath(); c.moveTo(-15, -54); c.lineTo(15, -54); c.stroke(); c.lineWidth = 1.5; c.beginPath(); c.moveTo(-10, -54); c.lineTo(0, -44); c.lineTo(10, -54); c.stroke();
    c.fillStyle = '#d8d2c2'; for (const x of [-13, 0, 13]) c.fillRect(x - 1.6, -60, 3.2, 6);
  } else {
    c.strokeStyle = '#6d7275'; c.lineWidth = 1.8; c.beginPath(); c.moveTo(-11, 0); c.lineTo(-3, -52); c.lineTo(0, -74); c.lineTo(3, -52); c.lineTo(11, 0);
    for (let k = 0; k < 5; k++) { const a = 11 - k * 1.7, b = 11 - (k + 1) * 1.7; c.moveTo(-a, -k * 11); c.lineTo(b, -(k + 1) * 11); c.moveTo(a, -k * 11); c.lineTo(-b, -(k + 1) * 11); }
    c.moveTo(-16, -54); c.lineTo(16, -54); c.moveTo(-16, -54); c.lineTo(0, -62); c.lineTo(16, -54); c.stroke();
  }
}

// ---------- centrales des époques suivantes ----------
function yard(c: C, col = '#b9b3a4') { plate(c, col); fence(c, P(-.94, -.94), P(.94, -.94)); fence(c, P(-.94, -.94), P(-.94, .94)); }
function yardEnd(c: C) { fence(c, P(.94, -.94), P(.94, .94)); fence(c, P(-.94, .94), P(.94, .94)); }
function tank(c: C, i: number, j: number, r: number, h: number, col: string) {
  const [x, y] = P(i, j), g = c.createLinearGradient(x - r, 0, x + r, 0); g.addColorStop(0, shade(col, .15)); g.addColorStop(.5, col); g.addColorStop(1, shade(col, -.35));
  c.fillStyle = g; c.beginPath(); c.ellipse(x, y, r, r * .5, 0, 0, Math.PI); c.lineTo(x - r, y - h); c.ellipse(x, y - h, r, r * .5, 0, Math.PI, 0, true); c.closePath(); c.fill(); c.fillStyle = shade(col, .3); c.beginPath(); c.ellipse(x, y - h, r, r * .5, 0, 0, 7); c.fill();
}
function cooling(c: C, i: number, j: number, h: number, r: number) { // tour aéroréfrigérante
  const [x, y] = P(i, j), g = c.createLinearGradient(x - r, 0, x + r, 0); g.addColorStop(0, '#ded9cd'); g.addColorStop(.4, '#c4beb0'); g.addColorStop(1, '#837d71');
  c.fillStyle = 'rgba(40,45,20,.22)'; c.beginPath(); c.ellipse(x + r * .7, y, r * 1.3, r * .5, 0, 0, 7); c.fill();
  c.beginPath(); c.moveTo(x - r, y); c.ellipse(x, y, r, r * .5, 0, Math.PI, 0, true); c.quadraticCurveTo(x + r * .52, y - h * .6, x + r * .7, y - h); c.lineTo(x - r * .7, y - h); c.quadraticCurveTo(x - r * .52, y - h * .6, x - r, y); c.fillStyle = g; c.fill();
  c.strokeStyle = 'rgba(90,84,72,.35)'; c.lineWidth = 1; for (let k = -2; k <= 2; k++) { c.beginPath(); c.moveTo(x + k * r * .36, y + r * .4); c.quadraticCurveTo(x + k * r * .2, y - h * .6, x + k * r * .27, y - h); c.stroke(); }
  c.strokeStyle = '#57524a'; c.lineWidth = 2; for (let k = -4; k <= 4; k++) { const a = k / 4.6 * r, b = Math.sqrt(1 - (a / r) ** 2) * r * .5; c.beginPath(); c.moveTo(x + a, y + b); c.lineTo(x + a + 3, y + b - 9); c.stroke(); }
  c.beginPath(); c.ellipse(x, y - h, r * .7, r * .33, 0, 0, 7); c.fillStyle = '#a9a395'; c.fill(); c.beginPath(); c.ellipse(x, y - h + 1.5, r * .6, r * .26, 0, 0, 7); c.fillStyle = '#4c4943'; c.fill();
}
function nuclear(c: C) {
  yard(c); cooling(c, -.5, -.58, 122, 37); cooling(c, .12, -.62, 122, 37);
  const [x, y] = P(-.42, .28); shadow(c, -.6, .1, .5, .4, 40); tank(c, -.42, .28, 27, 34, '#cfc9bb'); const g = c.createLinearGradient(x - 27, 0, x + 27, 0); g.addColorStop(0, '#efeadd'); g.addColorStop(1, '#8f897c'); c.fillStyle = g; c.beginPath(); c.ellipse(x, y - 34, 27, 25, 0, Math.PI, 0); c.ellipse(x, y - 34, 27, 13.5, 0, 0, Math.PI); c.fill();
  box(c, .05, .02, .75, .42, 34, '#d5d0c3', '#b5cdc9'); windows(c, .05, .02, .75, .42, 0, 6, 3, 1, 30, false, () => 1); box(c, .1, .62, .5, .2, 14, '#c9c3b3'); gantry(c, .42, -.75); transformer(c, .5, -.35); yardEnd(c);
}
function oil(c: C) {
  yard(c); shadow(c, -.8, -.7, 1, .7, 40); stack(c, -.6, -.66, 146, 10, 7, '#cfcabd'); box(c, -.8, -.42, 1.05, .5, 42, '#d0c4a8', '#8aa7a5'); windows(c, -.8, -.42, 1.05, .5, 0, 7, 3, 2, 20, false, () => 1);
  gantry(c, .38, -.75); transformer(c, .42, -.55); tank(c, -.55, .5, 25, 22, '#d9d5ca'); tank(c, -.02, .55, 25, 22, '#d9d5ca'); tank(c, .55, .3, 25, 22, '#c9896a'); yardEnd(c);
}
function gas(c: C) {
  yard(c, '#b4b7b0'); box(c, -.8, -.6, .5, .4, 46, '#b8c4c8', '#dfe6e6'); stack(c, -.42, -.7, 116, 9, 8, '#c9ced0'); box(c, -.2, -.6, .5, .4, 46, '#b8c4c8', '#dfe6e6'); stack(c, .2, -.7, 116, 9, 8, '#c9ced0');
  box(c, -.8, .05, 1.15, .4, 26, '#7f9ea6', '#a9c3c6'); windows(c, -.8, .05, 1.15, .4, 0, 7, 2, 1, 24, false, () => 1); gantry(c, .45, -.75); transformer(c, .5, -.4); tank(c, .62, .25, 17, 30, '#e3e6e2'); tank(c, .62, .62, 17, 30, '#e3e6e2'); yardEnd(c);
}
export const WHEEL = P(-.36, .14, 14), WHEEL_BACK = P(-.2, -.24, 16), MAST = P(.55, .5);
export const BLADES: [number, number][] = [[P(-.5, -.45)[0], P(-.5, -.45)[1] - 132], [P(.5, -.2)[0], P(.5, -.2)[1] - 132], [P(-.1, .6)[0], P(-.1, .6)[1] - 132]];
function wind(c: C) {
  plate(c, '#9fb760'); for (const [i, j] of [[-.5, -.45], [.5, -.2], [-.1, .6]]) { const [x, y] = P(i, j); c.fillStyle = 'rgba(40,45,20,.2)'; c.beginPath(); c.ellipse(x + 16, y, 22, 4, 0, 0, 7); c.fill(); tank(c, i, j, 8, 4, '#c9c6bb'); const g = c.createLinearGradient(x - 4, 0, x + 4, 0); g.addColorStop(0, '#fbfbf8'); g.addColorStop(1, '#a9aca8'); poly(c, [[x - 4, y - 3], [x + 4, y - 3], [x + 2, y - 132], [x - 2, y - 132]], g); }
  gantry(c, .3, -.8);
}
function geo(c: C) {
  yard(c, '#c2ab84'); box(c, -.7, -.5, .9, .45, 28, '#d5c7a6', '#7fa39c'); windows(c, -.7, -.5, .9, .45, 0, 6, 2, 1, 26, false, () => 1); tank(c, -.4, .4, 17, 20, '#c98a5a'); tank(c, .1, .5, 17, 20, '#c98a5a');
  c.strokeStyle = '#d9d5ca'; c.lineWidth = 5; c.beginPath(); c.moveTo(...P(-.4, .35, 12)); c.lineTo(...P(-.4, -.02, 12)); c.moveTo(...P(.1, .45, 12)); c.lineTo(...P(.1, 0, 12)); c.moveTo(...P(-.85, .75, 8)); c.lineTo(...P(.7, .75, 8)); c.stroke(); gantry(c, .4, -.75); transformer(c, .45, -.5); yardEnd(c);
}
function solar(c: C) {
  yard(c, '#a9bb68'); for (let j = -.72; j < .85; j += .38) for (let i = -.82; i < .5; i += .46) { const a = P(i, j + .24, 4), b = P(i + .4, j + .24, 4), d = P(i + .4, j, 24), e = P(i, j, 24); poly(c, [a, b, d, e], '#24497c', '#d6dde2'); c.strokeStyle = 'rgba(160,200,235,.6)'; c.lineWidth = .8; c.beginPath(); for (const t of [.33, .66]) { c.moveTo(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t); c.lineTo(e[0] + (d[0] - e[0]) * t, e[1] + (d[1] - e[1]) * t); } c.moveTo((a[0] + e[0]) / 2, (a[1] + e[1]) / 2); c.lineTo((b[0] + d[0]) / 2, (b[1] + d[1]) / 2); c.stroke(); }
  gantry(c, .5, -.82); transformer(c, .66, .1); yardEnd(c);
}
function battery(c: C) { // rangées de conteneurs blancs, voyant vert de charge, postes de conversion
  yard(c, '#b9bcae'); gantry(c, .5, -.82);
  for (const j of [-.62, -.08, .46]) for (const i of [-.84, -.2]) {
    box(c, i, j, .54, .3, 27, '#e9edec', '#f7faf9'); const a = P(i + .03, j + .305, 7), b = P(i + .51, j + .305, 7), up = (p: number[], h: number): [number, number] => [p[0], p[1] - h];
    poly(c, [[a[0], a[1]], [b[0], b[1]], up(b, 5), up(a, 5)], '#2fb98a'); c.strokeStyle = 'rgba(70,90,98,.55)'; c.lineWidth = 1.1; c.beginPath(); for (let t = .14; t < 1; t += .18) { const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; c.moveTo(x, y + 5); c.lineTo(x, y - 17); } c.stroke();
    for (const t of [.25, .7]) { const [x, y] = P(i + .54 * t, j + .15, 28); c.fillStyle = '#8d9a9e'; c.beginPath(); c.ellipse(x, y, 6.5, 3.3, 0, 0, 7); c.fill(); c.fillStyle = '#55636a'; c.beginPath(); c.ellipse(x, y, 3.6, 1.8, 0, 0, 7); c.fill(); }
  }
  transformer(c, .62, -.2); transformer(c, .62, .42); yardEnd(c);
}
function water(c: C, pts: [number, number][]) { poly(c, pts, '#4c9ab4'); }
function hydro(c: C) { // barrage : le fleuve descend vers la gauche, on voit la face aval
  water(c, [P(-.45, -1.1), P(.45, -1.1), P(.95, -.6), P(1.1, 0), P(-1.1, 0), P(-.95, -.6)]); c.strokeStyle = 'rgba(200,235,240,.5)'; c.lineWidth = 1.6; for (let k = 0; k < 9; k++) { const v = -.98 + k * .09, a = P((-.75 + (k * .37) % 1.5) * (1.15 + v * .7), v); c.beginPath(); c.moveTo(a[0] - 9, a[1]); c.lineTo(a[0] + 9, a[1]); c.stroke(); }
  box(c, -1.45, -.14, .35, .3, 62, '#b5aea0'); box(c, -1.2, -.1, 2.4, .22, 50, '#c3bdb0', '#d8d3c7');
  for (let k = 0; k < 4; k++) { const i = -.82 + k * .42; poly(c, [P(i, .12, 44), P(i + .28, .12, 44), P(i + .3, .34, 0), P(i - .02, .34, 0)], '#a9dbe6'); c.strokeStyle = 'rgba(255,255,255,.9)'; c.lineWidth = 1.7; for (const u of [.06, .14, .22]) { c.beginPath(); c.moveTo(...P(i + u, .12, 42)); c.lineTo(...P(i + u, .33, 3)); c.stroke(); } box(c, i - .1, -.12, .08, .26, 60, '#cfc9bc'); }
  box(c, .8, -.12, .08, .26, 60, '#cfc9bc'); c.fillStyle = 'rgba(255,255,255,.75)'; for (let k = 0; k < 16; k++) { const [x, y] = P(-.85 + k * .11, .4 + (k % 3) * .06); c.beginPath(); c.ellipse(x, y, 12, 5, 0, 0, 7); c.fill(); }
  box(c, 1.1, -.2, .42, .5, 40, '#d6cfbf', '#a65a48'); windows(c, 1.1, -.2, .42, .5, 0, 2, 3, 2, 18, false, () => 1);
}
function mill(c: C) {
  water(c, [P(-.45, -.9), P(.45, -.9), P(.45, 0), P(-.45, 0)]); box(c, -.62, -.06, 1.24, .12, 12, '#8a6a4a', '#a98760'); c.fillStyle = 'rgba(255,255,255,.7)'; for (let k = 0; k < 7; k++) { const [x, y] = P(-.4 + k * .13, .16); c.beginPath(); c.ellipse(x, y, 8, 3.4, 0, 0, 7); c.fill(); }
  gable(c, -1.05, -.35, .55, .5, 32, 20, '#c9b38c', '#7a5142'); windows(c, -1.05, -.35, .55, .5, 0, 3, 0, 1, 30, false, () => 1);
  const [x, y] = P(-.36, .14, 14); c.strokeStyle = '#5f4430'; c.lineWidth = 3; c.beginPath(); c.ellipse(x, y, 19, 24, 0, 0, 7); c.stroke();
  gantry(c, .55, -.3);
}
/* Vues de dos : le courant s'éloigne, on voit la face amont. En miroir, elles donnent les quatre sens. */
function hydroBack(c: C) {
  c.fillStyle = 'rgba(255,255,255,.75)'; for (let k = 0; k < 18; k++) { const [x, y] = P(-.95 + k * .1, -.5 - (k % 3) * .07); c.beginPath(); c.ellipse(x, y, 12, 5, 0, 0, 7); c.fill(); }
  box(c, 1.1, -.3, .42, .5, 40, '#d6cfbf', '#a65a48'); windows(c, 1.1, -.3, .42, .5, 0, 2, 3, 2, 18, false, () => 1);
  box(c, -1.2, -.1, 2.4, .22, 50, '#b9b2a4', '#d8d3c7');
  water(c, [P(-1.1, .12), P(1.1, .12), P(.95, .6), P(.45, 1.1), P(-.45, 1.1), P(-.95, .6)]);
  for (let k = 0; k < 4; k++) { const i = -.82 + k * .42; poly(c, [P(i, .125, 34), P(i + .28, .125, 34), P(i + .28, .125, 0), P(i, .125, 0)], '#3f5560'); c.strokeStyle = 'rgba(205,220,222,.55)'; c.lineWidth = 1.3; for (const u of [.06, .12, .18, .24]) { c.beginPath(); c.moveTo(...P(i + u, .125, 33)); c.lineTo(...P(i + u, .125, 1)); c.stroke(); } box(c, i - .1, .1, .08, .16, 60, '#cfc9bc'); }
  box(c, .8, .1, .08, .16, 60, '#cfc9bc'); box(c, -1.45, -.14, .35, .3, 62, '#b5aea0');
  c.strokeStyle = 'rgba(200,235,240,.55)'; c.lineWidth = 1.6; for (let k = 0; k < 9; k++) { const v = .3 + k * .085, a = P((-.75 + (k * .37) % 1.5) * (1.15 - v * .7), v); c.beginPath(); c.moveTo(a[0] - 9, a[1]); c.lineTo(a[0] + 9, a[1]); c.stroke(); }
}
function millBack(c: C) {
  gantry(c, .55, -.3); water(c, [P(-.45, 0), P(.45, 0), P(.45, .9), P(-.45, .9)]);
  c.fillStyle = 'rgba(255,255,255,.7)'; for (let k = 0; k < 7; k++) { const [x, y] = P(-.4 + k * .13, -.2); c.beginPath(); c.ellipse(x, y, 8, 3.4, 0, 0, 7); c.fill(); }
  gable(c, -1.05, -.35, .55, .5, 32, 20, '#c9b38c', '#7a5142'); windows(c, -1.05, -.35, .55, .5, 0, 3, 0, 1, 30, false, () => 1);
  const [x, y] = WHEEL_BACK; c.strokeStyle = '#5f4430'; c.lineWidth = 3; c.beginPath(); c.ellipse(x, y, 19, 24, 0, 0, 7); c.stroke();
  box(c, -.62, -.06, 1.24, .12, 12, '#8a6a4a', '#a98760'); c.strokeStyle = 'rgba(200,235,240,.55)'; c.lineWidth = 1.5; for (let k = 0; k < 5; k++) { const a = P(-.25 + (k * .37) % .55, .24 + k * .13); c.beginPath(); c.moveTo(a[0] - 7, a[1]); c.lineTo(a[0] + 7, a[1]); c.stroke(); }
}
function poste(c: C, l: number) {
  yard(c, '#b7b2a5'); for (const j of l ? [-.7, .55] : [-.7]) { const a = P(-.7, j), b = P(.7, j), h = l === 2 ? 62 : 48; c.strokeStyle = '#6d6e68'; c.lineWidth = 2.4; c.beginPath(); for (const t of [0, .5, 1]) { const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t; c.moveTo(x - 4, y); c.lineTo(x, y - h); c.lineTo(x + 4, y); } c.moveTo(a[0], a[1] - h); c.lineTo(b[0], b[1] - h); c.moveTo(a[0], a[1] - h + 8); c.lineTo(b[0], b[1] - h + 8); c.stroke(); if (j < 0) for (const [i, k] of l ? [[-.62, -.3], [-.08, -.3], [.44, -.3], [-.3, .12]] : [[-.35, -.1], [.2, -.1]]) { c.save(); const [x, y] = P(i, k); c.translate(x, y); c.scale(1.7, 1.7); transformer(c, 0, 0); c.restore(); } }
  box(c, .45, .3, .36, .3, 18, '#ddd3bb', '#a65a48'); yardEnd(c);
}

/** Plaque de puissance posée devant une centrale agrandie : une étoile par palier. */
function stars(c: C, n: number) {
  const w = n * 17 + 10; c.fillStyle = '#22333a'; c.strokeStyle = '#e9c46a'; c.lineWidth = 2; c.beginPath(); c.roundRect(-w / 2, -11, w, 22, 8); c.fill(); c.stroke(); c.fillStyle = '#ffd76a';
  for (let k = 0; k < n; k++) { c.beginPath(); for (let q = 0; q < 10; q++) { const a = -Math.PI / 2 + q * Math.PI / 5, r = q % 2 ? 3.2 : 7.4, x = (k - (n - 1) / 2) * 17 + Math.cos(a) * r, y = Math.sin(a) * r; q ? c.lineTo(x, y) : c.moveTo(x, y); } c.fill(); }
}
export type Tex = { key: string; w: number; h: number; ox: number; oy: number; draw: (c: C) => void };
const b2 = { w: 270, h: 230, ox: 135, oy: 160 }, tall = { w: 270, h: 310, ox: 135, oy: 240 };
export const SPRITES: Tex[] = [
  ...LIFE_SPRITES, ...TROUPE_SPRITES,
  { key: 'coal', ...b2, draw: c => coal(c, false) }, { key: 'coal_big', ...b2, h: 260, oy: 190, draw: c => coal(c, true) }, { key: 'site', ...b2, draw: site },
  { key: 'mill', ...b2, draw: mill }, ...[1, 2, 3].map(k => ({ key: 'size' + k, w: 72, h: 30, ox: 36, oy: 15, draw: (c: C) => stars(c, k) })), { key: 'mill_b', ...b2, draw: millBack }, { key: 'hydro_b', w: 400, h: 280, ox: 200, oy: 170, draw: hydroBack }, { key: 'hydro', w: 400, h: 280, ox: 200, oy: 170, draw: hydro }, { key: 'oil', ...tall, draw: oil }, { key: 'gas', ...tall, draw: gas }, { key: 'nuclear', ...tall, draw: nuclear }, { key: 'wind', ...tall, draw: wind }, { key: 'geo', ...b2, draw: geo }, { key: 'solar', ...b2, draw: solar }, { key: 'battery', ...b2, draw: battery },
  ...[0, 1, 2].map(l => ({ key: 'poste' + (l + 1), ...b2, draw: (c: C) => poste(c, l) })),
  { key: 'blade', w: 90, h: 90, ox: 45, oy: 45, draw: c => { for (let k = 0; k < 3; k++) { c.save(); c.rotate(k * 2.0944); poly(c, [[-2.4, 0], [2.4, 0], [1, -40], [-.4, -40]], '#f4f4f0'); c.restore(); } c.fillStyle = '#c9ccc8'; c.beginPath(); c.arc(0, 0, 3.6, 0, 7); c.fill(); } },
  { key: 'flame', w: 50, h: 70, ox: 25, oy: 60, draw: c => { const f = (s: number, a: string, b: string) => { const g = c.createLinearGradient(0, -50 * s, 0, 0); g.addColorStop(0, a); g.addColorStop(1, b); c.fillStyle = g; c.beginPath(); c.moveTo(0, -52 * s); c.bezierCurveTo(6 * s, -34 * s, 19 * s, -26 * s, 16 * s, -10 * s); c.bezierCurveTo(14 * s, 3 * s, -14 * s, 3 * s, -16 * s, -10 * s); c.bezierCurveTo(-18 * s, -24 * s, -5 * s, -28 * s, 0, -52 * s); c.fill(); }; c.shadowColor = '#ff7a1a'; c.shadowBlur = 14; f(1, '#ff5a1f', '#ff9a2e'); c.shadowBlur = 0; f(.62, '#ffb52e', '#fff2a8'); } },
  { key: 'flake', w: 10, h: 10, ox: 5, oy: 5, draw: c => { c.fillStyle = '#fff'; c.beginPath(); c.arc(0, 0, 3.2, 0, 7); c.fill(); } }, { key: 'drop', w: 4, h: 44, ox: 2, oy: 22, draw: c => { const g = c.createLinearGradient(0, -20, 0, 20); g.addColorStop(0, 'rgba(210,230,245,0)'); g.addColorStop(1, 'rgba(210,230,245,.85)'); c.fillStyle = g; c.fillRect(-1, -20, 2, 40); } },
  { key: 'disc', w: 170, h: 90, ox: 85, oy: 45, draw: c => { c.fillStyle = 'rgba(255,255,255,.16)'; c.beginPath(); c.ellipse(0, 0, 66, 33, 0, 0, 7); c.fill(); c.lineWidth = 9; c.strokeStyle = 'rgba(255,255,255,.25)'; c.stroke(); c.lineWidth = 3.4; c.strokeStyle = '#fff'; c.stroke(); } },
  ...[0, 1, 2, 3, 4].flatMap(l => [{ key: 'd' + l, ...(l === 4 ? tall : b2), draw: (c: C) => district(c, l, false) }, { key: 'd' + l + 'lit', ...(l === 4 ? tall : b2), draw: (c: C) => { c.shadowColor = '#ffb347'; c.shadowBlur = 9; district(c, l, true); } }]),
  { key: 'pole', w: 50, h: 80, ox: 22, oy: 72, draw: c => pole(c, false) }, { key: 'pylon', w: 50, h: 90, ox: 22, oy: 82, draw: c => pole(c, true) },
  { key: 'tree0', w: 50, h: 70, ox: 20, oy: 58, draw: c => tree(c, 0, 0, 1, true) }, { key: 'tree1', w: 50, h: 60, ox: 20, oy: 48, draw: c => tree(c, 0, 0, 1, false) },
  { key: 'smoke', w: 40, h: 40, ox: 20, oy: 20, draw: c => { const g = c.createRadialGradient(0, 0, 1, 0, 0, 19); g.addColorStop(0, 'rgba(235,230,222,.75)'); g.addColorStop(1, 'rgba(235,230,222,0)'); c.fillStyle = g; c.fillRect(-20, -20, 40, 40); } },
  { key: 'dot', w: 22, h: 22, ox: 11, oy: 11, draw: c => { const g = c.createRadialGradient(0, 0, 1, 0, 0, 10); g.addColorStop(0, '#fff'); g.addColorStop(.3, 'rgba(255,255,255,.9)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(-11, -11, 22, 22); } },
  { key: 'glint', w: 34, h: 8, ox: 17, oy: 4, draw: c => { c.fillStyle = 'rgba(255,255,255,.8)'; c.beginPath(); c.ellipse(0, 0, 14, 1.7, 0, 0, 7); c.fill(); } },
  ...(['ok', 'bad', 'ring'] as const).map(k => ({ key: 'cell_' + k, w: 250, h: 130, ox: 125, oy: 65, draw: (c: C) => { const col = { ok: '16,185,129', bad: '239,68,68', ring: '233,196,106' }[k]; poly(c, [P(-1, -1), P(1, -1), P(1, 1), P(-1, 1)], `rgba(${col},${k === 'ring' ? .12 : .35})`, `rgb(${col})`); c.lineWidth = 4; c.stroke(); } })),
];

/** Eau basse (bancs de sable) et crue, superposées au fleuve selon le débit. */
export function riverOverlay(c: C, dry: boolean) {
  const line = (pts: Pt[], w: number, col: string, dy = 0) => { c.beginPath(); pts.forEach((p, k) => k ? c.lineTo(p.x, p.y + dy) : c.moveTo(p.x, p.y + dy)); c.lineWidth = w; c.strokeStyle = col; c.lineJoin = c.lineCap = 'round'; c.stroke(); };
  for (const R of RIVERS) { const w = R.width, k = w / 108; if (dry) { line(R.path, w + 4, '#cdb07c', 5 * k); line(R.path, w * .72, '#b8976a', 7 * k); line(R.path, w * .34, '#5a93a0', 9 * k); line(R.path, w * .14, 'rgba(160,210,215,.6)', 8 * k); } else { line(R.path, w + 74 * k, 'rgba(118,104,72,.75)', 6 * k); line(R.path, w + 58 * k, '#5b8a95', 6 * k); line(R.path, w * .5, 'rgba(170,205,205,.35)', 6 * k); } }
}
/** Vignette d'un bâtiment pour les menus. */
const thumbs = new Map<string, string>();
export function thumb(key: string): string {
  let u = thumbs.get(key); if (u) return u; const s = SPRITES.find(q => q.key === key) ?? SPRITES[0], big = document.createElement('canvas'); big.width = big.height = 640;
  const c = big.getContext('2d', { willReadFrequently: true })!; c.translate(320, 440); s.draw(c); if (key === 'wind') for (const [x, y] of BLADES) { c.save(); c.translate(x, y); SPRITES.find(q => q.key === 'blade')!.draw(c); c.restore(); }
  // cadre serré sur les pixels dessinés
  const d = c.getImageData(0, 0, 640, 640).data; let x0 = 640, y0 = 640, x1 = 0, y1 = 0; for (let y = 0; y < 640; y += 2) for (let x = 0; x < 640; x += 2) if (d[(y * 640 + x) * 4 + 3] > 90) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const cv = document.createElement('canvas'), w = x1 - x0 + 2, h = y1 - y0 + 2, k = Math.min(168 / w, 144 / h); cv.width = 176; cv.height = 150; const o = cv.getContext('2d')!; o.imageSmoothingQuality = 'high'; o.drawImage(big, x0, y0, w, h, (176 - w * k) / 2, (150 - h * k) / 2, w * k, h * k);
  u = cv.toDataURL(); thumbs.set(key, u); return u;
}
/** Illustration d'événement : même décor, ciel et météo différents. */
export function eventArt(fx: string): string {
  const cv = document.createElement('canvas'); cv.width = 720; cv.height = 230; const c = cv.getContext('2d')!, r = rng(9 + fx.length), P0: Record<string, string[]> = { heat: ['#f7a23b', '#fbd27a', '#d9a552', '#b98238'], frost: ['#8fb3cf', '#d8e8f2', '#c3d5e0', '#9db6c6'], snow: ['#7d93a8', '#c9d5de', '#eef3f6', '#d3dee6'], storm: ['#2a3140', '#59637a', '#4d6146', '#3a4c36'], rain: ['#4a5a6b', '#93a4ad', '#6e8a5c', '#56714a'], wind: ['#6fa9cf', '#cfe4ee', '#9db865', '#7f9d50'], war: ['#1b2230', '#6b4a45', '#3b3f38', '#2a2d2a'], gloom: ['#6d7480', '#a9adb0', '#7c8474', '#666d60'], oil: ['#5a3524', '#d9904a', '#6d5a3c', '#54452f'], dawn: ['#f0b27a', '#fbe3b8', '#a9b96a', '#86995a'] }, k = P0[fx] ?? P0.rain;
  const g = c.createLinearGradient(0, 0, 0, 150); g.addColorStop(0, k[0]); g.addColorStop(1, k[1]); c.fillStyle = g; c.fillRect(0, 0, 720, 230);
  if (fx === 'war') { for (const [x, a] of [[120, -.35], [300, .18], [470, -.12]]) { const b = c.createLinearGradient(0, 210, 0, 0); b.addColorStop(0, 'rgba(255,244,205,.5)'); b.addColorStop(1, 'rgba(255,244,205,0)'); c.fillStyle = b; c.beginPath(); c.moveTo(x, 200); c.lineTo(x + Math.tan(a) * 230 - 26, -10); c.lineTo(x + Math.tan(a) * 230 + 26, -10); c.fill(); } }
  if (fx === 'heat' || fx === 'wind' || fx === 'dawn' || fx === 'oil') { c.fillStyle = fx !== 'wind' ? '#fff3c4' : '#fffbe6'; c.beginPath(); c.arc(170, 62, fx === 'heat' ? 34 : 24, 0, 7); c.fill(); }
  for (const [y, col, h] of [[150, k[3], 40], [178, k[2], 26]] as [number, string, number][]) { c.fillStyle = col; c.beginPath(); c.moveTo(0, 230); for (let x = 0; x <= 720; x += 60) c.lineTo(x, y - r() * h); c.lineTo(720, 230); c.fill(); }
  c.save(); c.translate(560, 176); c.scale(.8, .8); coal(c, false); c.restore();
  c.save(); for (const x of [90, 250, 400]) { c.save(); c.translate(x, 196 - (x % 3) * 6); c.scale(1.25, 1.25); if (fx === 'storm' || fx === 'wind') c.rotate(.09); pole(c, true); c.restore(); } c.strokeStyle = '#33383c'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(0, 124); c.quadraticCurveTo(45, 140, 90, 124); c.quadraticCurveTo(170, 150, 250, 118); c.quadraticCurveTo(325, 146, 400, 122); c.quadraticCurveTo(470, 148, 560, 130); c.stroke(); c.restore();
  if (fx === 'rain' || fx === 'storm') { c.fillStyle = '#5d8794'; c.beginPath(); c.moveTo(0, 212); c.quadraticCurveTo(200, 196, 420, 214); c.lineTo(420, 230); c.lineTo(0, 230); c.fill(); c.strokeStyle = 'rgba(220,235,245,.5)'; c.lineWidth = 1.5; for (let q = 0; q < 130; q++) { const x = r() * 740, y = r() * 230; c.beginPath(); c.moveTo(x, y); c.lineTo(x - 7, y + 20); c.stroke(); } }
  if (fx === 'storm') { c.strokeStyle = '#fff6c8'; c.shadowColor = '#ffe27a'; c.shadowBlur = 16; c.lineWidth = 3.5; c.beginPath(); let x = 330, y = 0; c.moveTo(x, y); while (y < 150) { x += (r() - .5) * 44; y += 18 + r() * 12; c.lineTo(x, y); } c.stroke(); c.shadowBlur = 0; }
  if (fx === 'snow' || fx === 'frost') { c.fillStyle = '#fff'; for (let q = 0; q < (fx === 'snow' ? 170 : 50); q++) { c.globalAlpha = .5 + r() * .5; c.beginPath(); c.arc(r() * 720, r() * 230, 1 + r() * 3, 0, 7); c.fill(); } c.globalAlpha = 1; }
  if (fx === 'wind') { c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 3; for (let q = 0; q < 9; q++) { const x = r() * 500, y = 20 + r() * 120; c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x + 60, y - 14, x + 110, y + 14, x + 170, y); c.stroke(); } }
  return cv.toDataURL('image/jpeg', .85);
}
/** Emplacements des arbres (sprites séparés : ils s'effacent quand on bâtit). */
export function trees() {
  const r = rng(MAP.seed + 1), out: { x: number; y: number; s: number; k: number }[] = [], starts = MAP.start.districts;
  const tracks = MAP.tracks.map(t => spline(t));
  const ok = (x: number, y: number) => RIVERS.every(v => distToPath(x, y, v.path) > v.width / 2 + 30) && distToPath(x, y, RAIL) > 40 && tracks.every(t => distToPath(x, y, t) > 26) && MAP.fields.every(f => Math.hypot(x - f[0], (y - f[1]) * 2) > 120) && starts.every(d => Math.abs(x - d.x) + Math.abs(y - d.y) * 2 > 150);
  for (let g = 0; g < 420; g++) { // bosquets
    const gx = r() * W, gy = 60 + r() * (H - 90), k = r() > .42 ? 0 : 1;
    for (let q = 0; q < 4 + r() * 5; q++) { const x = gx + (r() - .5) * 190, y = gy + (r() - .5) * 100; if (ok(x, y) && !(nearHill(x, y, 16) && !(y < 250))) out.push({ x, y: y < 250 ? Math.min(y, 70) : y, s: .8 + r() * .5, k }); }
  }
  for (let q = 0; q < 560; q++) { const x = r() * W, y = H - 270 + r() * 280; if (ok(x, y)) out.push({ x, y, s: .95 + r() * .5, k: r() > .25 ? 0 : 1 }); }
  return out;
}

export function terrainArt(c: C) {
  const r = rng(MAP.seed);
  c.fillStyle = '#a3b85f'; c.fillRect(0, 0, W, H);
  // facettes d'herbe
  const G = 108, nx = Math.ceil(W / G) + 1, ny = Math.ceil(H / (G * .6)) + 1, g: [number, number][][] = [];
  for (let y = 0; y <= ny; y++) { g.push([]); for (let x = 0; x <= nx; x++) g[y].push([(x - .5) * G + (r() - .5) * 60, (y - .5) * G * .6 + (r() - .5) * 36]); }
  const tone = () => { const k = r(); return `rgb(${152 + k * 24 | 0},${176 + k * 18 | 0},${88 + k * 16 | 0})`; };
  for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { poly(c, [g[y][x], g[y][x + 1], g[y + 1][x]], tone()); poly(c, [g[y][x + 1], g[y + 1][x + 1], g[y + 1][x]], tone()); }

  const line = (pts: Pt[], w: number, col: string | CanvasGradient, dy = 0) => { c.beginPath(); pts.forEach((p, k) => k ? c.lineTo(p.x, p.y + dy) : c.moveTo(p.x, p.y + dy)); c.lineWidth = w; c.strokeStyle = col; c.lineJoin = c.lineCap = 'round'; c.stroke(); };
  for (const t of MAP.tracks) { const p = spline(t); line(p, 30, 'rgba(120,105,60,.28)', 2); line(p, 24, '#c7ab7a'); line(p, 13, '#d3ba8b'); }
  // voie ferrée : ballast, traverses, deux rails
  { line(RAIL, 34, 'rgba(110,100,70,.3)', 3); line(RAIL, 26, '#a89a84'); line(RAIL, 18, '#988a75'); for (let k = 1; k < RAIL.length; k++) { const a = RAIL[k - 1], b = RAIL[k], n = Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 13); for (let q = 0; q < n; q++) { const x = a.x + (b.x - a.x) * q / n, y = a.y + (b.y - a.y) * q / n; c.strokeStyle = '#6b513b'; c.lineWidth = 3.4; c.beginPath(); c.moveTo(x + 3, y - 9); c.lineTo(x - 3, y + 9); c.stroke(); } } line(RAIL, 2, '#5b5f63', -5); line(RAIL, 2, '#5b5f63', 5); }
  // champs labourés
  for (const [x, y] of MAP.fields) { c.save(); c.translate(x, y); poly(c, [P(-.8, -.6), P(.8, -.6), P(.8, .6), P(-.8, .6)], '#8f7146'); c.lineWidth = 3.5; for (let k = -.52; k < .6; k += .15) { c.strokeStyle = '#93a94f'; c.beginPath(); c.moveTo(...P(-.75, k)); c.lineTo(...P(.75, k)); c.stroke(); } c.restore(); }

  // fleuves : berge, falaise de terre, eau
  for (const R of [...RIVERS].reverse()) {
    const w = R.width, q0 = w / 108, path = R.path;
    line(path, w + 46 * q0, 'rgba(110,120,55,.35)', 3); line(path, w + 34 * q0, '#d6bd8c'); line(path, w + 18 * q0, '#a47a52'); line(path, w + 6, '#7f5a3d', 2);
    line(path, w - 6, '#4793ad', 9 * q0); line(path, w - 40 * q0, 'rgba(120,200,210,.28)', 7 * q0);
    for (let q = 0; q < 200; q++) { const k = Math.floor(r() * (path.length - 2)), p = path[k], n = path[k + 1], a = Math.atan2(n.y - p.y, n.x - p.x), o = (r() - .5) * (w - 42 * q0); c.save(); c.translate(p.x - Math.sin(a) * o, p.y + Math.cos(a) * o + 8 * q0); c.rotate(a); c.fillStyle = r() > .5 ? 'rgba(255,255,255,.3)' : 'rgba(35,100,130,.28)'; c.beginPath(); c.ellipse(0, 0, 12 + r() * 20, 2 + r() * 2, 0, 0, 7); c.fill(); c.restore(); }
    for (let q = 0; q < 84; q++) { const p = path[Math.floor(r() * path.length)], sd = r() > .5 ? 1 : -1, x = p.x + (r() - .5) * 40, y = p.y + sd * (w / 2 + 20 + r() * 14), s = 4 + r() * 9; poly(c, [[x - s, y], [x - s * .3, y - s], [x + s * .5, y - s * .7], [x, y + s * .3]], '#b0a595'); poly(c, [[x + s * .5, y - s * .7], [x + s, y], [x, y + s * .3]], '#83796c'); }
  }

  // ponts : la route passe au-dessus de l'eau
  for (const t of MAP.tracks) { const p = spline(t, 40); for (const R of RIVERS) { let run: Pt[] = []; const end = () => { if (run.length > 2) { c.lineCap = 'butt'; line(run, 40, 'rgba(30,60,70,.35)', 14); line(run, 34, '#8d8272', 5); line(run, 34, '#cfc4ae'); line(run, 24, '#c7ab7a'); line(run, 13, '#d3ba8b'); } run = []; }; for (const q of p) if (distToPath(q.x, q.y, R.path) < R.width / 2 + 22) run.push(q); else end(); end(); } }
  // reliefs : parois à facettes puis plateau
  for (const h of MAP.hills) {
    c.beginPath(); h.pts.forEach((p, k) => k ? c.lineTo(p[0] + 18, p[1] + 10) : c.moveTo(p[0] + 18, p[1] + 10)); c.closePath(); c.fillStyle = 'rgba(70,80,30,.3)'; c.fill();
    const E: { a: number[]; b: number[] }[] = h.pts.map((p, k) => ({ a: p, b: h.pts[(k + 1) % h.pts.length] })).sort((m, n) => m.a[1] + m.b[1] - n.a[1] - n.b[1]);
    for (const { a, b } of E) {
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 46)), base = (b[0] - a[0]) * -1 > 0 ? 1 : .8;
      for (let k = 0; k < n; k++) {
        const x0 = a[0] + (b[0] - a[0]) * k / n, y0 = a[1] + (b[1] - a[1]) * k / n, x1 = a[0] + (b[0] - a[0]) * (k + 1) / n, y1 = a[1] + (b[1] - a[1]) * (k + 1) / n, m = .35 + r() * .3, t = (base * (.85 + r() * .25));
        const col = (q: number) => `rgb(${166 * t * q | 0},${124 * t * q | 0},${90 * t * q | 0})`;
        poly(c, [[x0, y0], [x1, y1], [x1, y1 - h.h * m], [x0, y0 - h.h]], col(.92)); poly(c, [[x0, y0 - h.h], [x1, y1 - h.h], [x1, y1 - h.h * m]], col(1.12));
      }
    }
    c.beginPath(); h.pts.forEach((p, k) => k ? c.lineTo(p[0], p[1] - h.h) : c.moveTo(p[0], p[1] - h.h)); c.closePath(); c.save(); c.fillStyle = '#93ad57'; c.fill(); c.strokeStyle = '#b8c973'; c.lineWidth = 5; c.stroke(); c.clip();
    for (let q = 0; q < 50; q++) { const bx = Math.min(...h.pts.map(p => p[0])), bw = Math.max(...h.pts.map(p => p[0])) - bx, x = bx + r() * bw, y = h.pts[0][1] + r() * 420 - 80, s = 60 + r() * 60; poly(c, [[x - s, y], [x + s * .4, y - s * .5], [x + s, y + s * .3]], r() > .5 ? 'rgba(175,198,105,.35)' : 'rgba(110,140,60,.25)'); }
    c.restore();
  }
  // touffes
  for (let q = 0; q < 2300; q++) { const x = r() * W, y = r() * H; if (nearestRiver(x, y).dist < 80) continue; c.strokeStyle = 'rgba(96,122,50,.55)'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(x - 4, y - 5); c.lineTo(x, y); c.lineTo(x + 1, y - 7); c.moveTo(x, y); c.lineTo(x + 5, y - 5); c.stroke(); }
}
/** Sommets des cheminées, relatifs au centre au sol : départ des fumées. */
export const STACKS: Record<string, [number, number][]> = {
  coal: [P(-.55, -.62, 104), P(-.2, -.62, 104)], coal_big: [P(-.72, -.62, 132), P(-.42, -.62, 132), P(-.12, -.62, 132)],
  nuclear: [P(-.5, -.58, 124), P(.12, -.62, 124)], oil: [P(-.6, -.66, 146)], gas: [P(-.42, -.7, 116), P(.2, -.7, 116)], geo: [P(-.4, .4, 22), P(.1, .5, 22)],
};
