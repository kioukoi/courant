// Géométrie de la carte : projection isométrique et zones constructibles.
import base from '../data/map.json';
import modes from '../data/modes.json';
/** Carte choisie : une des cartes de modes.json, ou une carte tirée au sort à partir d'une graine. */
export interface MapSpec { id: string; seed?: number }
export type MapDef = typeof modes.maps[number];
const map = base;
export let MAP = base;
export const W = map.world.w, H = map.world.h, HW = map.tile.w / 2, HH = map.tile.h / 2;
const OX = map.origin;
export type Pt = { x: number; y: number };

/** Sommet haut de la case (i, j). */
export const iso = (i: number, j: number): Pt => ({ x: (i - j) * HW + OX, y: (i + j) * HH });
/** Centre au sol d'un bâtiment 2 x 2 posé en (i, j). */
export const center = (n: { i: number; j: number }): Pt => iso(n.i + 1, n.j + 1);
/** Case d'ancrage du bâtiment 2 x 2 dont le centre est le plus proche de (x, y). */
export function anchorAt(x: number, y: number) {
  const a = (x - OX) / HW, b = y / HH;
  return { i: Math.round((a + b) / 2) - 1, j: Math.round((b - a) / 2) - 1 };
}

export function spline(pts: number[][], step = 12): Pt[] {
  const out: Pt[] = [], g = (k: number) => pts[Math.max(0, Math.min(pts.length - 1, k))];
  for (let k = 0; k < pts.length - 1; k++) {
    const [p0, p1, p2, p3] = [g(k - 1), g(k), g(k + 1), g(k + 2)], n = step;
    for (let q = 0; q < n; q++) {
      const t = q / n, f = (a: number, b: number, c: number, d: number) => .5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
      out.push({ x: f(p0[0], p1[0], p2[0], p3[0]), y: f(p0[1], p1[1], p2[1], p3[1]) });
    }
  }
  const l = pts[pts.length - 1]; out.push({ x: l[0], y: l[1] });
  return out;
}
/** Voie ferrée, au nord. */
export const RAIL = spline(map.rail);
const rivers = (m: typeof base) => m.rivers.map(r => { const path = spline(r.points); return { ...r, path }; });
export let RIVERS = rivers(base);
/** Point du fleuve le plus proche : distance, et avancement t (0 en amont, 1 en aval). */
export function nearestRiver(x: number, y: number) {
  let best = { r: 0, t: 0, dist: 1e9, x: 0, y: 0 };
  RIVERS.forEach((R, r) => { for (let k = 1; k < R.path.length; k++) { const a = R.path[k - 1], b = R.path[k], dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1))), px = a.x + dx * t, py = a.y + dy * t, d = Math.hypot(x - px, y - py); if (d < best.dist) best = { r, t: (k - 1 + t) / (R.path.length - 1), dist: d, x: px, y: py }; } });
  return best;
}

export function distToPath(x: number, y: number, path: Pt[]) {
  let m = 1e9;
  for (let k = 1; k < path.length; k++) {
    const a = path[k - 1], b = path[k], dx = b.x - a.x, dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    m = Math.min(m, Math.hypot(x - a.x - t * dx, y - a.y - t * dy));
  }
  return m;
}
export function inPoly(x: number, y: number, p: number[][]) {
  let c = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > y) !== (p[j][1] > y) && x < (p[j][0] - p[i][0]) * (y - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
  return c;
}
export const nearHill = (x: number, y: number, m: number) => MAP.hills.some(h => inPoly(x, y, h.pts) || distToPath(x, y, [...h.pts, h.pts[0]].map(p => ({ x: p[0], y: p[1] }))) < m);

const cache = new Map<string, boolean>(), rc = new Map<string, ReturnType<typeof nearestRiver>>();
const memo = <T>(m: Map<string, T>, i: number, j: number, f: () => T) => { const k = i + ',' + j; let v = m.get(k); if (v === undefined) m.set(k, v = f()); return v; };
export const terrain = {
  legacy: map.legacy,
  get rivers() { return MAP.rivers.map(r => ({ name: r.name, flow: r.flow })); },
  buildable: (i: number, j: number) => memo(cache, i, j, () => {
    const c = iso(i, j), x = c.x, y = c.y + HH, a = MAP.buildArea;
    return x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1 && distToPath(x, y, RAIL) > 44 && RIVERS.every(r => distToPath(x, y, r.path) > r.width / 2 + 40) && !nearHill(x, y, 34);
  }),
  river: (i: number, j: number) => memo(rc, i, j, () => { const c = center({ i, j }); return nearestRiver(c.x, c.y); }),
  /** Sens du courant à cet endroit : 0 vers le bas à gauche, 1 vers le haut à gauche, 2 vers le haut à droite, 3 vers le bas à droite. */
  facing(i: number, j: number) {
    const c = center({ i, j }), P = RIVERS[this.river(i, j).r].path; let k = 0, best = 1e9; P.forEach((p, q) => { const d = Math.hypot(p.x - c.x, p.y - c.y); if (d < best) { best = d; k = q; } });
    let a = k, b = k; const far = (q: number) => Math.hypot(P[q].x - P[k].x, P[q].y - P[k].y) > 70; while (a > 0 && !far(a)) a--; while (b < P.length - 1 && !far(b)) b++;
    const dx = P[b].x - P[a].x, dy = P[b].y - P[a].y; return dx < 0 ? (dy >= 0 ? 0 : 1) : (dy < 0 ? 2 : 3);
  },
  onRiver(i: number, j: number) { const c = center({ i, j }), r = this.river(i, j); return r.dist < 32 && c.x > 90 && c.x < W - 90 && c.y > 420; },
};

/** Description complète d'une carte, tirée au sort si besoin. */
export function mapDef(spec: MapSpec, M: typeof modes = modes): MapDef {
  if (spec.id !== 'hasard') return M.maps.find(m => m.id === spec.id) ?? M.maps[0];
  let a = (spec.seed ?? 1) >>> 0; const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  const R = M.random, between = (p: number[]) => Math.round((p[0] + rnd() * (p[1] - p[0])) * 100) / 100, mirror = rnd() < .5, shift = [0, 1, 2].map(() => Math.round((rnd() * 2 - 1) * R.shift));
  const flow = [0, 1, 2].map(() => between(R.flow)), sx = 2200 + rnd() * 1500, sy = 1500 + rnd() * 1500;
  return { id: 'hasard', name: 'Carte au sort', text: 'Une carte que personne n\'a encore vue.', mirror, shift, flow, hills: [], start: [[sx, sy], [sx + 420, sy + 120]], wind: between(R.wind), sun: 1, growth: between(R.growth), popCap: between(R.popCap), lines: 1 } as MapDef;
}
const transform = (d: MapDef): typeof base => {
  const fx = (x: number) => d.mirror ? base.world.w - x : x, pts = (L: number[][], dy = 0) => L.map(([x, y]) => [fx(x), y + dy]);
  const rv = base.rivers.map((r, k) => ({ ...r, flow: Math.round(r.flow * d.flow[k]), width: Math.round(r.width * Math.max(.7, Math.min(1.25, Math.sqrt(d.flow[k])))), points: pts(r.points, d.shift[k]) }));
  const extra = d.hills.map(([x, y, r]) => ({ h: 56, pts: [[x - r, y], [x - r * .6, y - r * .45], [x + r * .3, y - r * .55], [x + r, y - r * .1], [x + r * .6, y + r * .45], [x - r * .4, y + r * .5]] }));
  const hills = [...base.hills.map(h => ({ ...h, pts: pts(h.pts) })), ...extra], paths = rv.map(r => ({ w: r.width, p: spline(r.points) }));
  const dry = (x: number, y: number) => paths.every(r => distToPath(x, y, r.p) > r.w / 2 + 70);
  // les deux premiers quartiers glissent vers le sud tant qu'ils trempent dans l'eau
  const start = base.start.districts.map((q, k) => { let [x, y] = d.start[k]; for (let n = 0; n < 40 && !(dry(x, y) && extra.every(h => !inPoly(x, y, h.pts))); n++) y += n % 2 ? -(n + 1) * 40 : (n + 1) * 40; return { ...q, x, y }; });
  return { ...base, seed: base.seed + d.id.length + Math.round(d.shift[0]), rivers: rv, hills, fields: pts(base.fields).filter(([x, y]) => dry(x, y)), tracks: base.tracks.map(t => pts(t)), rail: pts(base.rail).sort((a, b) => a[0] - b[0]), start: { ...base.start, districts: start, focus: [(start[0].x + start[1].x) / 2, (start[0].y + start[1].y) / 2] } };
};
let current = 'vallee';
/** Change de carte. Vrai si elle n'est plus la même. */
export function setMap(spec: MapSpec, M: typeof modes = modes) {
  const key = spec.id === 'hasard' ? `hasard:${spec.seed}` : spec.id; if (key === current) return false; current = key;
  MAP = key === 'vallee' ? base : transform(mapDef(spec, M)); RIVERS = rivers(MAP); (RAIL as Pt[]).splice(0, RAIL.length, ...spline(MAP.rail)); cache.clear(); rc.clear(); return true;
}
export const startDistricts = (count = 2) => {
  const two = MAP.start.districts.map(d => ({ name: d.name, population: d.population, ...anchorAt(d.x, d.y) })), out = [...two];
  // quartiers de plus (scénarios) : en anneaux autour des deux premiers, sur un terrain libre
  const names = ['Bellerive', 'Le Coteau', 'Saint-Elme', 'La Forge', 'Les Tilleuls', 'Port-Neuf', 'Haute-Combe', 'Les Ormes'];
  for (let r = 7; out.length < count && r < 40; r += 2) for (let q = 0; q < 8 && out.length < count; q++) {
    const an = q * Math.PI / 4 + r, i = Math.round(two[0].i + Math.cos(an) * r), j = Math.round(two[0].j + Math.sin(an) * r);
    if ([0, 1].every(a => [0, 1].every(c => terrain.buildable(i + a, j + c))) && out.every(o => Math.hypot(o.i - i, o.j - j) >= 6)) out.push({ name: names[(out.length - 2) % names.length], population: 3000, i, j });
  }
  return out;
};
