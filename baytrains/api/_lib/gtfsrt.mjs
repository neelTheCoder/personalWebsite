// Just enough protobuf to read (and, for tests, write) GTFS-Realtime feeds. No dependencies.
const utf = new TextDecoder();
function fields(b, s = 0, e = b.length) {
  const o = []; const varint = () => { let r = 0, m = 1, c; do { if (s >= e) throw new Error('truncated feed'); c = b[s++]; r += (c & 127) * m; m *= 128; } while (c & 128); return r; };
  while (s < e) {
    const t = varint(), f = Math.floor(t / 8), w = t % 8;
    if (w === 0) { let r = 0n, k = 0n, c; do { if (s >= e) throw new Error('truncated feed'); c = b[s++]; r |= BigInt(c & 127) << k; k += 7n; } while (c & 128); o.push([f, Number(BigInt.asIntN(64, r))]); }
    else if (w === 2) { const n = varint(); if (s + n > e) throw new Error('truncated feed'); o.push([f, b.subarray(s, s + n)]); s += n; }
    else if (w === 5) { o.push([f, new DataView(b.buffer, b.byteOffset + s, 4).getFloat32(0, true)]); s += 4; }
    else if (w === 1) { o.push([f, new DataView(b.buffer, b.byteOffset + s, 8).getFloat64(0, true)]); s += 8; }
    else throw new Error('not a GTFS-Realtime feed');
  }
  return o;
}
const get = (F, n) => { for (const [f, v] of F) if (f === n) return v; };
const str = (F, n) => { const v = get(F, n); return v === undefined ? '' : utf.decode(v); };
const sub = (F, n) => { const v = get(F, n); return v ? fields(v) : []; };
const text = (F, n) => { const T = sub(F, n).filter(q => q[0] === 1).map(q => fields(q[1])); const t = T.find(q => /^en/.test(str(q, 2))) || T[0]; return t ? str(t, 1) : ''; };
const trip = F => ({ id: str(F, 1), start: str(F, 2), date: str(F, 3), rel: get(F, 4) || 0, route: str(F, 5), dir: get(F, 6) });

export function decodeFeed(buf) {
  const F = fields(new Uint8Array(buf.buffer || buf, buf.byteOffset || 0, buf.byteLength)), out = { ts: get(sub(F, 1), 3) || 0, trips: [], vehicles: [], alerts: [] };
  for (const [f, v] of F) {
    if (f !== 2) continue; const E = fields(v), id = str(E, 1), tu = get(E, 3), vp = get(E, 4), al = get(E, 5);
    if (tu) { const T = fields(tu); out.trips.push({ trip: trip(sub(T, 1)), stops: T.filter(q => q[0] === 2).map(q => { const S = fields(q[1]), a = sub(S, 2), d = sub(S, 3), ev = x => x.length ? { delay: get(x, 1), time: get(x, 2) } : null; return { seq: get(S, 1), stop: str(S, 4), arr: ev(a), dep: ev(d), rel: get(S, 5) || 0 }; }) }); }
    if (vp) { const V = fields(vp), p = sub(V, 2); out.vehicles.push({ id: str(sub(V, 8), 1) || id, trip: trip(sub(V, 1)), lat: get(p, 1), lon: get(p, 2), bearing: get(p, 3), ts: get(V, 5) || 0, occ: get(V, 9) }); }
    if (al) { const A = fields(al); out.alerts.push({ id, e: get(A, 7) || 0, title: text(A, 10), text: text(A, 11), when: A.filter(q => q[0] === 1).map(q => { const P = fields(q[1]); return [get(P, 1) || 0, get(P, 2) || Infinity]; }), about: A.filter(q => q[0] === 5).map(q => { const P = fields(q[1]); return { agency: str(P, 1), route: str(P, 2) }; }) }); }
  }
  return out;
}

/** Tiny encoder used by the tests: enc([[field, value]]) with numbers, strings, {f:float} and nested arrays. */
export function enc(F) {
  const o = []; const vi = n => { let b = BigInt.asUintN(64, BigInt(n)); do { const c = Number(b & 127n); b >>= 7n; o.push(b ? c | 128 : c); } while (b); };
  for (const [f, v] of F) {
    if (v === undefined) continue;
    if (typeof v === 'number') { vi(f * 8); vi(v); } else if (v.f !== undefined) { vi(f * 8 + 5); o.push(...new Uint8Array(new Float32Array([v.f]).buffer)); }
    else { const b = typeof v === 'string' ? new TextEncoder().encode(v) : enc(v); vi(f * 8 + 2); vi(b.length); for (const q of b) o.push(q); }
  }
  return Uint8Array.from(o);
}
