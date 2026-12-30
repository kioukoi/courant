// Géométrie de la carte : projection isométrique et zones constructibles.
import map from '../data/map.json';
export const MAP = map;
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
export const RIVERS = map.rivers.map(r => { const path = spline(r.points); return { ...r, path }; });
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
  rivers: map.rivers.map(r => ({ name: r.name, flow: r.flow })),
  buildable: (i: number, j: number) => memo(cache, i, j, () => {
    const c = iso(i, j), x = c.x, y = c.y + HH, a = MAP.buildArea;
    return x >= a.x0 && x <= a.x1 && y >= a.y0 && y <= a.y1 && distToPath(x, y, RAIL) > 44 && RIVERS.every(r => distToPath(x, y, r.path) > r.width / 2 + 40) && !nearHill(x, y, 34);
  }),
  river: (i: number, j: number) => memo(rc, i, j, () => { const c = center({ i, j }); return nearestRiver(c.x, c.y); }),
  onRiver(i: number, j: number) { const c = center({ i, j }), r = this.river(i, j); return r.dist < 32 && c.x > 90 && c.x < W - 90 && c.y > 420; },
};
export const startDistricts = () => MAP.start.districts.map(d => ({ name: d.name, population: d.population, ...anchorAt(d.x, d.y) }));
