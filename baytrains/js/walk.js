// Walking along real streets, paths, crossings and steps. Tiles of the street map load around each walk; everything else runs on the page.
export const CELL = 1500, PACE = 1.25, STAIRS = 1.6;      // metres a tile, metres a second, and how much slower steps are
const NEAR = 25, FAR = 450;                               // how much further than the closest street still counts as beside a place, and how far a place can be from any street

/** Reads one tile into ways: `[steps?, x0, z0, x1, z1, …]`, in half metres. */
export function decode(buf, cx, cz) {
  const B = new Uint8Array(buf), out = []; let i = 0, x = cx * CELL * 2, z = cz * CELL * 2;
  const next = () => { let u = 0, m = 1, b; do { b = B[i++]; u += (b & 127) * m; m *= 128; } while (b > 127); return u % 2 ? -(u + 1) / 2 : u / 2; };
  while (i < B.length) { const h = next(), w = [h & 1]; for (let n = h >> 1; n > 0; n--) { x += next(); z += next(); w.push(x, z); } out.push(w); }
  return out;
}

/** A street map that grows as tiles arrive. */
export class Streets {
  constructor(load) { this.load = load; this.tiles = new Map(); this.id = new Map(); this.links = []; this.ways = []; this.cells = new Map(); this.fields = new Map(); }
  async have(x, z, r) {
    const jobs = [], a = v => Math.floor(v / CELL); this.index ||= this.load('index.json').then(l => new Set(l)); const all = await this.index;
    for (let i = a(x - r); i <= a(x + r); i++) for (let j = a(z - r); j <= a(z + r); j++) { const k = i + '_' + j; if (!all.has(k)) continue; if (!this.tiles.has(k)) { const q = this.load(k + '.bin').then(b => this.add(decode(b, i, j), k)); q.catch(() => this.tiles.delete(k)); this.tiles.set(k, q); } jobs.push(this.tiles.get(k)); }
    await Promise.all(jobs); return jobs.length;
  }
  node(x, z) { const k = (x + 4e6) * 1e7 + z + 4e6; let n = this.id.get(k); if (n == null) { this.id.set(k, n = this.links.length); this.links.push([]); } return n; }
  add(ways, key) {
    const mine = []; for (const w of ways) {
      let l = 0; for (let i = 3; i < w.length; i += 2) l += Math.hypot(w[i] - w[i - 2], w[i + 1] - w[i - 1]) / 2; const n = w.length, X = w.filter((_, i) => i % 2 && i), Z = w.filter((_, i) => i && i % 2 === 0), e = { x0: Math.min(...X) / 2, x1: Math.max(...X) / 2, z0: Math.min(...Z) / 2, z1: Math.max(...Z) / 2, a: this.node(w[1], w[2]), b: this.node(w[n - 2], w[n - 1]), l, cost: w[0] ? l * STAIRS : l, w };
      this.links[e.a].push(e); this.links[e.b].push(e); mine.push(e);
    }
    this.cells.set(key, mine);
  }
  /** The streets right beside a place: where you'd step onto each, and how far that is. */
  beside(x, z, flat) {
    const L = []; let best = FAR; const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const e of this.cells.get(cx + i + '_' + (cz + j)) || []) {
      if (flat && e.w[0]) continue; const gx = Math.max(e.x0 - x, 0, x - e.x1), gz = Math.max(e.z0 - z, 0, z - e.z1); if (gx > best + NEAR || gz > best + NEAR) continue; const w = e.w; let s = 0, d = Infinity, at = 0, px = 0, pz = 0, seg = 0;
      for (let k = 3; k < w.length; k += 2) { const ax = w[k - 2] / 2, az = w[k - 1] / 2, dx = w[k] / 2 - ax, dz = w[k + 1] / 2 - az, l2 = dx * dx + dz * dz, u = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0, q = Math.hypot(x - ax - dx * u, z - az - dz * u), l = Math.sqrt(l2); if (q < d) { d = q; at = s + l * u; px = ax + dx * u; pz = az + dz * u; seg = k; } s += l; }
      if (d < best + NEAR) { L.push({ e, d, at, x: px, z: pz, seg }); best = Math.min(best, d); }
    }
    return L.filter(q => q.d < best + NEAR).sort((a, b) => a.d - b.d).slice(0, 24);
  }
  /** Distances and ways from one place to everywhere within `reach` metres on foot. `flat` avoids steps. */
  field(p, reach, flat = false) {
    const D = new Float64Array(this.links.length).fill(Infinity), via = new Array(this.links.length), done = new Uint8Array(this.links.length), H = [], from = this.beside(p.x, p.z, flat); if (!from.length) return null;
    const push = (d, n) => { let i = H.length; H.push([d, n]); while (i) { const q = (i - 1) >> 1; if (H[q][0] <= d) break; H[i] = H[q]; i = q; } H[i] = [d, n]; };
    const pop = () => { const top = H[0], last = H.pop(); if (H.length) { let i = 0; for (;;) { let c = i * 2 + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[c][0] >= last[0]) break; H[i] = H[c]; i = c; } H[i] = last; } return top; };
    const to = (n, d, v) => { if (d < D[n]) { D[n] = d; via[n] = v; push(d, n); } };
    for (const s of from) { const k = s.e.cost / (s.e.l || 1); to(s.e.a, s.d + s.at * k, { s, end: 'a' }); to(s.e.b, s.d + (s.e.l - s.at) * k, { s, end: 'b' }); }
    while (H.length) { const [d, n] = pop(); if (done[n]) continue; if (d > reach) break; done[n] = 1; for (const e of this.links[n]) { if (flat && e.w[0]) continue; const m = e.a === n ? e.b : e.a; if (!done[m]) to(m, d + e.cost, { e, n }); } }
    const best = q => {
      let b = null; for (const s of this.beside(q.x, q.z, flat)) {
        const k = s.e.cost / (s.e.l || 1), same = from.find(f => f.e === s.e); if (same) { const d = same.d + Math.abs(same.at - s.at) * k + s.d; if (!b || d < b.d) b = { d, s, same }; }
        for (const [n, r] of [[s.e.a, s.at], [s.e.b, s.e.l - s.at]]) { const d = D[n] + r * k + s.d; if (D[n] <= reach && (!b || d < b.d)) b = { d, s, n }; }
      }
      return b;
    };
    return {
      p, flat, reach, metres: q => best(q)?.d ?? null, seconds: q => { const b = best(q); return b ? b.d / PACE : null; },
      /** Points along the way, from the start to `q`. */
      path: q => {
        const b = best(q); if (!b) return null; const out = [[q.x, q.z], [b.s.x, b.s.z]], some = (w, i, j) => { for (let k = i; i <= j ? k <= j : k >= j; k += i <= j ? 2 : -2) out.push([w[k] / 2, w[k + 1] / 2]); };
        const part = (s, end) => { const w = s.e.w; if (end === 'a') some(w, s.seg - 2, 1); else some(w, s.seg, w.length - 2); };          // from beside the place to that end of its street
        if (b.same) { const lo = b.same, w = b.s.e.w; if (b.s.seg > lo.seg) some(w, b.s.seg - 2, lo.seg); else if (b.s.seg < lo.seg) some(w, b.s.seg, lo.seg - 2); out.push([lo.x, lo.z]); }
        else { part(b.s, b.n === b.s.e.a && b.s.e.a !== b.s.e.b ? 'a' : b.n === b.s.e.b ? 'b' : 'a'); let n = b.n, v; for (let g = 0; g < 1e5 && (v = via[n]).e; g++) { const w = v.e.w; if (v.e.b === n) some(w, w.length - 2, 1); else some(w, 1, w.length - 2); n = v.n; }
          const s = v.s, k = out.length; part(s, v.end); out.push(...out.splice(k).reverse(), [s.x, s.z]); }
        out.push([p.x, p.z]); return out.reverse().filter((c, i, A) => !i || Math.hypot(c[0] - A[i - 1][0], c[1] - A[i - 1][1]) > .4);
      },
    };
  }
  /** The same, loading what it needs first and remembering the last few places. */
  async from(p, r, flat = false) {
    const k = [Math.round(p.x), Math.round(p.z), flat].join(), old = this.fields.get(k); if (old && old.r >= r) return old.f; await this.have(p.x, p.z, r); const f = this.field(p, r * 1.7, flat);
    this.fields.delete(k); this.fields.set(k, { r, f }); if (this.fields.size > 40) this.fields.delete(this.fields.keys().next().value); return f;
  }
  known(p, flat = false) { return this.fields.get([Math.round(p.x), Math.round(p.z), flat].join())?.f || null; }
}
