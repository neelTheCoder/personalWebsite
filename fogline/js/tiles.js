// Reads the map files and builds arrays that are ready to draw. It normally runs in a worker, so the map keeps moving
// while the city loads, and falls back to the page where workers aren't allowed. tools/pack.py writes these files.
import earcut from '../vendor/earcut.js?v=c3abf8df17';

export const EX = 1.5;                                  // hills are drawn 1.5x taller than life

/** Text back to whole numbers: small ones take one character, larger ones an escape and up to three more. */
export function ints(s) {
  const o = new Int32Array(s.length); let n = 0, i = 0; const c = () => { const k = s.charCodeAt(i++) - 35; return k > 57 ? k - 1 : k; };
  while (i < s.length) { let v = c(); if (v === 88) v = 88 + c(); else if (v === 89) v = 179 + c() * 91 + c(); else if (v === 90) v = 8460 + c() * 8281 + c() * 91 + c(); o[n++] = v & 1 ? -(v + 1) / 2 : v / 2; }
  return o.subarray(0, n);
}
/** Heights in metres. A file with skip 2 holds every second point, and the ones between are filled in. */
export function heights(d, nx, nz) {
  const k = d.skip || 1, w = (nx - 1) / k + 1, m = (nz - 1) / k + 1, a = ints(d.h), q = new Float32Array(w * m);
  for (let j = 0, i = 0; j < m; j++) for (let x = 0; x < w; x++, i++) a[i] += (x ? a[i - 1] : 0) + (j ? a[i - w] : 0) - (x && j ? a[i - w - 1] : 0);
  for (let i = 0; i < q.length; i++) q[i] = a[i] * d.q; if (k === 1) return q;
  const o = new Float32Array(nx * nz); for (let j = 0, i = 0; j < nz; j++) for (let x = 0; x < nx; x++, i++) { const u = x / k, v = j / k, a0 = Math.min(w - 2, u | 0), b0 = Math.min(m - 2, v | 0), fu = u - a0, fv = v - b0, p = b0 * w + a0; o[i] = (q[p] * (1 - fu) + q[p + 1] * fu) * (1 - fv) + (q[p + w] * (1 - fu) + q[p + w + 1] * fu) * fv; }
  return o;
}
export const lerp = (h, n, m, u, v) => { u = Math.max(0, Math.min(n - 1.001, u)); v = Math.max(0, Math.min(m - 1.001, v)); const i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * n + i; return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + n] * (1 - a) + h[k + n + 1] * a) * b; };

/** A sheet of ground. With a skirt, the edge drops down so no gap shows beside a neighbour. */
export function sheet(nx, nz, c, x0, z0, h, skirt) {
  const S = skirt ? 1 : 0, W = nx + 2 * S, D = nz + 2 * S, P = new Float32Array(W * D * 3), N = new Float32Array(W * D * 3), T = new Float32Array(W * D * 2), I = new Uint32Array((W - 1) * (D - 1) * 6);
  for (let j = 0, k = 0; j < D; j++) for (let i = 0; i < W; i++, k++) {
    const a = Math.max(0, Math.min(nx - 1, i - S)), b = Math.max(0, Math.min(nz - 1, j - S)), q = b * nx + a, out = S && (i === 0 || j === 0 || i === W - 1 || j === D - 1);
    P[k * 3] = x0 + a * c; P[k * 3 + 1] = h[q] * EX - (out ? 120 : 0); P[k * 3 + 2] = z0 + b * c;
    const dx = (h[a ? q - 1 : q] - h[a < nx - 1 ? q + 1 : q]) * EX, dz = (h[b ? q - nx : q] - h[b < nz - 1 ? q + nx : q]) * EX, l = Math.sqrt(dx * dx + 4 * c * c + dz * dz); N[k * 3] = dx / l; N[k * 3 + 1] = 2 * c / l; N[k * 3 + 2] = dz / l;
    T[k * 2] = a / (nx - 1); T[k * 2 + 1] = b / (nz - 1);
  }
  for (let j = 0, k = 0; j < D - 1; j++) for (let i = 0; i < W - 1; i++, k += 6) { const a = j * W + i; I[k] = a; I[k + 1] = I[k + 4] = a + W; I[k + 2] = I[k + 3] = a + 1; I[k + 5] = a + W + 1; }
  return { P, N, T, I };
}
/** Buildings of one tile: walls and roofs standing on that tile's ground. */
export function blocks(d, x0, z0, size, h, n) {
  if (!d.c) return null; const C = ints(d.c), H = ints(d.t), F = ints(d.f), R = ints(d.p), nv = R.length / 2 + C.length, P = new Float32Array(nv * 6), A = new Float32Array(nv * 4), I = [], k = (n - 1) / size;
  for (let q = 0, o = 0, r = 0, fx = 0, fz = 0, ht = 0; q < C.length; q++) {
    const c = C[q], ring = new Array(c * 2); let x = fx += F[q * 2], z = fz += F[q * 2 + 1], base = 1e9; ht += H[q];
    for (let i = 0; i < c; i++) { if (i) { x += R[r++]; z += R[r++]; } ring[i * 2] = x / 2; ring[i * 2 + 1] = z / 2; base = Math.min(base, lerp(h, n, n, x / 2 * k, z / 2 * k)); }
    base *= EX; const top = ht / 5;
    for (let i = 0; i < c; i++) { const v = (o + i) * 2, w = (o + (i + 1) % c) * 2, px = x0 + ring[i * 2], pz = z0 + ring[i * 2 + 1]; P[v * 3] = P[v * 3 + 3] = px; P[v * 3 + 1] = base - 6; P[v * 3 + 4] = base + top; P[v * 3 + 2] = P[v * 3 + 5] = pz; A[v * 2] = A[v * 2 + 2] = top; A[v * 2 + 1] = A[v * 2 + 3] = base; I.push(v, v + 1, w, w, v + 1, w + 1); }
    if (c === 4) I.push(o * 2 + 1, o * 2 + 3, o * 2 + 5, o * 2 + 1, o * 2 + 5, o * 2 + 7); else for (const e of earcut(ring)) I.push((o + e) * 2 + 1); o += c;
  }
  return { P, A, I: new Uint32Array(I) };
}
const image = b => createImageBitmap(new Blob([Uint8Array.from(atob(b), c => c.charCodeAt(0))], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

/** One job: a file's bytes in, arrays out. kind is region, tile or blocks. */
export async function build({ kind, buf, x0, z0, nx, nz, size, h, n }) {
  const d = JSON.parse(new TextDecoder().decode(buf));
  if (kind === 'blocks') return { b: blocks(d, x0, z0, size, h, n) };
  if (kind === 'tile') { const hh = heights(d, d.n, d.n); return { h: hh, n: d.n, g: sheet(d.n, d.n, size / (d.n - 1), x0, z0, hh, 1), mask: await image(d.mask) }; }
  const G = { x0: d.x0 ?? x0, z0: d.z0 ?? z0, nx: d.nx || nx, nz: d.nz || nz, cell: d.cell || size, tile: d.tile, tiles: d.tiles }, hh = heights(d, G.nx, G.nz);
  return { G, h: hh, g: sheet(G.nx, G.nz, G.cell, G.x0, G.z0, hh, 0), mask: await image(d.mask) };
}
if (typeof WorkerGlobalScope !== 'undefined') onmessage = async ({ data: m }) => {
  try { const r = await build(m), t = [r.mask, r.h?.buffer, ...Object.values(r.g || r.b || {}).map(a => a.buffer)].filter(Boolean); postMessage({ id: m.id, r }, t); } catch (e) { postMessage({ id: m.id, err: String(e?.message || e) }); }
};
