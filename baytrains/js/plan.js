// Door-to-door planner: a connection scan over the day's trips, with walking between nearby stops.
export const WALK = 1.25, DETOUR = 1.28;
export const walkTime = d => d * DETOUR / WALK;
const FERRY = 'SF Bay Ferry';
const REACH = 520;                       // metres you'd walk between two stops

/** Nodes are stations: rail first, then bus stops when they are loaded. */
export class Graph {
  constructor(nets, streets = null) {
    this.streets = streets; this.flat = false; this.paved = new Set();
    this.nodes = []; this.base = new Map(); this.grid = new Map();
    for (const n of nets) { this.base.set(n, this.nodes.length); n.stations.forEach((s, i) => this.nodes.push({ ...s, i, net: n, id: this.nodes.length })); }
    for (const n of this.nodes) { const k = this.cell(n.x, n.z); (this.grid.get(k) || this.grid.set(k, []).get(k)).push(n); }
    this.foot = this.nodes.map(n => this.near(n.x, n.z, n.net === nets[0] ? REACH : 260).filter(q => q.n !== n).map(q => [q.n.id, walkTime(q.d) + (n.a !== q.n.a ? 45 : 20)]));
    for (const n of this.nodes) if (n.a === FERRY) for (const { n: q, d } of this.near(n.x, n.z, 900)) { if (q === n) continue; const w = walkTime(d) + 45; for (const [a, b] of [[n, q], [q, n]]) if (!this.foot[a.id].some(e => e[0] === b.id)) this.foot[a.id].push([b.id, w]); }      // people walk further to a boat
  }
  cell(x, z) { return Math.floor(x / 600) * 4096 + Math.floor(z / 600); }
  near(x, z, r) {
    const o = [], k = Math.ceil(r / 600), cx = Math.floor(x / 600), cz = Math.floor(z / 600);
    for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) for (const n of this.grid.get((cx + i) * 4096 + cz + j) || []) { const d = Math.hypot(n.x - x, n.z - z); if (d <= r) o.push({ n, d }); }
    return o.sort((a, b) => a.d - b.d);
  }
  /** Seconds on foot between a place and a stop: along the streets when they're loaded, and an estimate until then. */
  onFoot(p, n, d) { return this.streets?.known(p, this.flat)?.seconds(n) ?? walkTime(d); }
  /** Changes between stops start as estimates. This looks up the ones a plan uses, and says whether any was far enough off to plan again. */
  async pave(options, flat) {
    if (this.flat !== flat) { this.flat = flat; this.paved.clear(); } let off = false; if (!this.streets) return off;
    for (const j of options) for (const l of j.legs) {
      if (l.trip || l.a < 0 || l.b < 0) continue; const A = this.nodes[l.a], B = this.nodes[l.b], f = await this.streets.from(A, 900, flat); l.path = f?.path(B); const k = l.a + '>' + l.b; if (this.paved.has(k)) continue; this.paved.add(k); this.paved.add(l.b + '>' + l.a);
      const s = f?.seconds(B); if (s == null) continue; const w = s + (A.a !== B.a ? 45 : 20); if (Math.abs(w - l.walk) > 20) off = true; for (const [a, b] of [[l.a, l.b], [l.b, l.a]]) { const e = this.foot[a].find(q => q[0] === b); if (e) e[1] = w; }
    }
    return off;
  }
  /** Stops you could walk to, always including the few closest rail stations. `skip` leaves out one agency. */
  access(p, skip) {
    if (p.node != null && this.nodes[p.node].a !== skip) { const n = this.nodes[p.node]; const f = this.streets?.known(p, this.flat); return [[n.id, 0], ...this.foot[n.id].map(([m, w]) => { const q = this.nodes[m], s = f?.seconds(q); return [m, s == null ? w : s + (n.a !== q.a ? 45 : 20)]; })]; }
    let r = this.near(p.x, p.z, 1100).filter(q => q.n.a !== skip); const hub = n => n.a !== skip && (n.net === this.nodes[0].net || skip && n.a === FERRY);
    if (r.filter(q => hub(q.n)).length < 2) r = r.concat(this.nodes.filter(hub).map(n => ({ n, d: Math.hypot(n.x - p.x, n.z - p.z) })).filter(q => q.d < 6000 && !r.some(e => e.n === q.n)).sort((a, b) => a.d - b.d).slice(0, 3));
    return r.map(q => [q.n.id, this.onFoot(p, q.n, q.d)]);
  }
  /** How far out the streets are needed around a place: as far as the furthest stop `access` would offer. */
  spread(p, skip) { return Math.max(...this.access(p, skip).map(([m]) => Math.hypot(this.nodes[m].x - p.x, this.nodes[m].z - p.z))); }
}

export function connections(graph, trips, from, to, allow) {
  const C = [];
  for (const t of trips) {
    if (t.gone || t.end < from || t.start > to || !allow(t)) continue;
    const b = graph.base.get(t.net);
    for (let j = 0; j < t.n - 1; j++) { const d = t.dep(j); if (d >= from && d <= to) C.push({ t, j, d, a: t.arr(j + 1), f: b + t.station(j), g: b + t.station(j + 1) }); }
  }
  return C.sort((p, q) => p.d - q.d || p.a - q.a);
}

/** Earliest arrival everywhere from the access list, starting at t0. `change` is the time to change trains at one station.
    `rules` says where someone who can't use steps can get on and off; see access.js. */
export function scan(graph, C, access, t0, goal, change = 50, rules = null) {
  const N = graph.nodes.length, arr = new Float64Array(N).fill(Infinity), via = new Array(N), on = new Map(); let best = Infinity, end = -1;
  const G = goal && new Map(goal);
  const reach = (n, t, v) => { if (t < arr[n]) { arr[n] = t; via[n] = v; if (G && G.has(n) && t + G.get(n) < best) { best = t + G.get(n); end = n; } return true; } return false; };
  for (const [n, w] of access) reach(n, t0 + w, { walk: w, from: -1 });
  let lo = 0, hi = C.length; while (lo < hi) { const m = (lo + hi) >> 1; if (C[m].d < t0) lo = m + 1; else hi = m; }
  for (let i = lo; i < C.length; i++) {
    const c = C[i]; if (c.d > best) break;
    let e = on.get(c.t);
    if (!e) {
      const v = via[c.f]; if (!v) continue;
      const slack = v.ride ? change : v.from >= 0 ? change - 50 : 0;     // walks between stations already allow a little
      if (arr[c.f] + slack > c.d || rules && !rules.on(c.f, v.ride, c.t, c.j)) continue;
      on.set(c.t, e = { j: c.j, at: c.f });
    }
    const out = !rules || rules.off(c.g, c.t, c.j + 1); if (!out && G?.has(c.g)) continue;
    if (reach(c.g, c.a, { ride: c.t, b: e.j, o: c.j + 1, from: e.at }) && out) for (const [m, w] of graph.foot[c.g]) reach(m, c.a + w, { walk: w, from: c.g });
  }
  return { arr, via, best, end };
}

function unwind(graph, r, goal) {
  const legs = []; let n = r.end, guard = 0; if (n < 0) return null;
  const last = new Map(goal).get(n); if (last > 1) legs.push({ walk: last, a: n, b: -2 });
  while (n >= 0 && guard++ < 24) {
    const v = r.via[n]; if (!v) return null;
    if (v.ride) legs.push({ trip: v.ride, from: v.b, to: v.o, a: v.from, b: n }); else if (v.walk > 1 || v.from >= 0) legs.push({ walk: v.walk, a: v.from, b: n });
    n = v.from;
  }
  return legs.reverse();
}

/** The scan gets on a train at the first chance, even if that means riding the wrong way to meet it. When a train in the plan later comes past
    the start, or a place the plan has already been, wait for it there instead. */
function direct(graph, legs, access, rules) {
  const start = new Map(access), most = (legs[0]?.trip ? 0 : legs[0]?.walk || 0) + 60;
  for (let i = legs.length - 1; i > 0; i--) {
    const l = legs[i]; if (!l.trip || !legs.slice(0, i).some(q => q.trip)) continue; let best = null;
    for (let m = l.from + 1; m < l.to; m++) {
      const n = graph.base.get(l.trip.net) + l.trip.station(m); if (rules && !rules.on(n, null, l.trip, m)) continue;
      const w = start.get(n), k = w <= most ? -1 : legs.findIndex((q, x) => x < i && q.b === n); if (k < 0 && !(w <= most)) continue;
      if (!best || k < best.k || k === best.k && w < best.w) best = { m, n, w, k };
    }
    if (!best) continue; const ride = { ...l, from: best.m, a: best.n }, before = best.k < 0 ? best.w > 1 ? [{ walk: best.w, a: -1, b: best.n }] : [] : legs.slice(0, best.k + 1); legs = [...before, ride, ...legs.slice(i + 1)]; i = before.length;
  }
  return legs;
}

function finish(legs, t0) {
  const R = legs.filter(l => l.trip); if (!R.length) return null;
  const first = R[0], lead = legs[0].walk && legs[0] !== first ? legs[0].walk : 0;
  const depart = first.trip.dep(first.from) - lead - 30, last = R[R.length - 1];
  const tail = legs[legs.length - 1].walk && legs[legs.length - 1] !== last ? legs[legs.length - 1].walk : 0;
  const arrive = last.trip.arr(last.to) + tail, walk = legs.reduce((s, l) => s + (l.walk || 0), 0);
  // tightest change, so the app can warn about it
  let slack = Infinity;
  for (let i = 1; i < R.length; i++) { const w = legs.slice(legs.indexOf(R[i - 1]) + 1, legs.indexOf(R[i])).reduce((s, l) => s + l.walk, 0); R[i].slack = R[i].trip.dep(R[i].from) - R[i - 1].trip.arr(R[i - 1].to) - w; slack = Math.min(slack, R[i].slack); }
  return { legs, rides: R, depart, arrive, walk, slack, changes: R.length - 1, key: R.map(l => l.trip.key + ':' + l.from + ':' + l.to).join('|') };
}

/** A handful of sensible options leaving at or after t0 (or arriving by t0). */
export function plan(graph, trips, from, to, t0, { buses = true, arriveBy = false, span = 4 * 3600, rules = null, skip = '' } = {}) {
  const A = graph.access(from, skip), B = graph.access(to, skip), all = [], seen = new Set();
  const lo = arriveBy ? t0 - span : t0, hi = arriveBy ? t0 : t0 + span;
  const sets = [t => t.route.m !== 'bus' && t.route.a !== skip]; if (buses) sets.push(t => t.route.a !== skip);
  for (const allow of sets) {
    const C = connections(graph, trips, lo, hi, allow); let t = lo;
    for (let k = 0; k < (arriveBy ? 90 : 7); k++) {
      const r = scan(graph, C, A, t, B, 50, rules); if (r.end < 0) break;
      const L = unwind(graph, r, B), j = L && finish(direct(graph, L, A, rules), t); if (!j) break;
      if (arriveBy && j.arrive > t0) break;
      if (!seen.has(j.key)) { seen.add(j.key); all.push(j); }
      t = Math.max(t + (arriveBy && j.arrive < t0 - 5400 ? 1500 : 60), j.depart + 45);
    }
  }
  const cost = j => (j.arrive - j.depart) + j.changes * 240 + j.walk * .7;
  const rank = j => j.arrive + j.changes * 240 + j.walk * .4 + (j.slack < 120 ? 240 : 0) - (j.depart - t0) * .25;
  const good = all.filter(j => !all.some(q => q !== j && q.depart >= j.depart && q.arrive <= j.arrive && cost(q) < cost(j)));
  good.sort((a, b) => arriveBy ? b.depart - a.depart || cost(a) - cost(b) : rank(a) - rank(b));
  const d = Math.hypot(from.x - to.x, from.z - to.z);
  return { options: good.slice(0, 6), walk: d < 3200 ? walkTime(d) : 0 };
}

export const NIGHT = 28 * 3600;             // 4 AM: after the night's last train and before the morning's first
/** The last trip by train that still gets you there tonight: the latest you can leave, and which trains to take.
    It allows two minutes for each change, or the usual minimum when that's the only way, and half an hour's walk at each end. */
export function lastTrip(graph, trips, from, to, now) {
  const near = p => graph.access(p).filter(([, w]) => w <= 1800), A = near(from), B = near(to); if (!A.length || !B.length) return null;
  const C = connections(graph, trips, now, NIGHT, t => t.route.m !== 'bus').filter(c => c.a <= NIGHT);
  for (const change of [120, 50]) {
    const go = t => { const r = scan(graph, C, A, t, B, change); return r.end < 0 ? null : r; }; let lo = now, r = go(lo), hi = NIGHT; if (!r) continue;
    while (hi - lo > 20) { const m = (lo + hi) / 2, q = go(m); if (q) { lo = m; r = q; } else hi = m; }
    const L = unwind(graph, r, B), j = L && finish(direct(graph, L, A), lo); if (j) return j;
  }
  return null;
}

const cents = n => n;
/** Adult Clipper estimate. BART and Caltrain by distance, Muni and AC Transit flat for two hours, ferries by route, and the regional transfer discount. */
export function fare(net, j) {
  const F = net.fares, parts = []; let muni = -1e9, ac = -1e9, paid = 0, i = 0;
  const R = j.rides;
  while (i < R.length) {
    const a = R[i].trip.route.a, m = R[i].trip.route.m; let k = i;
    if (a !== 'Muni' && a !== 'AC Transit') while (k + 1 < R.length && R[k + 1].trip.route.a === a) k++;
    const st = (l, e) => l.trip.net.stations[l.trip.station(e)].n;
    if (a === 'BART') { const Z = F.bart.z, x = Z.indexOf(st(R[i], R[i].from)), y = Z.indexOf(st(R[k], R[k].to)); parts.push(['BART', x < 0 || y < 0 ? 0 : F.bart.f[x * Z.length + y], R[i]]); }
    else if (a === 'Caltrain') { const z = F.caltrain.z; parts.push(['Caltrain', F.caltrain.f[z[st(R[i], R[i].from)] + '>' + z[st(R[k], R[k].to)]] || 0, R[i]]); }
    else if (m === 'ferry') parts.push(['Ferry', F.ferry?.[R[i].trip.route.id] ?? 0, R[i]]);
    else if (a === 'AC Transit') { const want = /^([A-Z]+\d?|800)$/.test(R[i].trip.route.s) ? 650 : 275, t = R[i].trip.dep(R[i].from); if (t - ac > 7200) { ac = t; paid = 0; } if (want > paid) { parts.push(['AC Transit', want - paid, R[i]]); paid = want; } }       // a Transbay bus after a local one costs the difference
    else if (m === 'cable') parts.push(['Cable car', 900, R[i]]);
    else { const t = R[i].trip.dep(R[i].from); if (t - muni > 7200) { muni = t; parts.push(['Muni', 285, R[i]]); } }
    i = k + 1;
  }
  let off = 0; const t = p => p[2].trip.dep(p[2].from);
  for (let q = 1; q < parts.length; q++) if (parts[q][0] !== parts[q - 1][0] && parts[q][0] !== 'Cable car' && t(parts[q]) - t(parts[0]) < 7200) off += Math.min(285, parts[q][1], parts[q - 1][1]);        // a credit for the last fare paid, up to $2.85
  const sum = parts.reduce((s, p) => s + p[1], 0);
  return { total: sum - off, off, parts: parts.map(p => [p[0], cents(p[1])]) };
}
