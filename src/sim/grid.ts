import { GLine, GNode } from './types';
/** Flux en approximation « courant continu » : L.θ = P, puis flux = (θa - θb).y / longueur. */
export function solveFlows(nodes: GNode[], lines: GLine[], y: (l: GLine) => number) {
  const idx = new Map(nodes.map((n, k) => [n.id, k])), N = nodes.length; if (N < 2 || !lines.length) return;
  const M = nodes.map(n => { const r = new Float64Array(N + 1); r[N] = n.prod - n.served; return r; }), g = lines.map(l => y(l) / Math.max(1, l.len));
  lines.forEach((l, k) => { const a = idx.get(l.a)!, c = idx.get(l.b)!; M[a][a] += g[k]; M[c][c] += g[k]; M[a][c] -= g[k]; M[c][a] -= g[k]; });
  M[0].fill(0); M[0][0] = 1; // nœud de référence
  for (let c = 0; c < N; c++) { // élimination puis remontée
    let p = c; for (let r = c + 1; r < N; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    const t = M[c]; M[c] = M[p]; M[p] = t; const pv = M[c][c]; if (Math.abs(pv) < 1e-12) continue;
    for (let r = c + 1; r < N; r++) if (M[r][c]) { const f = M[r][c] / pv; for (let k = c; k <= N; k++) M[r][k] -= f * M[c][k]; }
  }
  const th = new Float64Array(N); for (let r = N - 1; r >= 0; r--) { let v = M[r][N]; for (let k = r + 1; k < N; k++) v -= M[r][k] * th[k]; th[r] = Math.abs(M[r][r]) < 1e-12 ? 0 : v / M[r][r]; }
  lines.forEach((l, k) => { l.flow = (th[idx.get(l.a)!] - th[idx.get(l.b)!]) * g[k]; });
}
