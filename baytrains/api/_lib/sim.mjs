// Timetable engine, shared by the browser and the server.
// A "net" is network.json (rail) or buses.json. A trip is [service, pattern, profile, start, number?].

const TZ = 'America/Los_Angeles';
const fmt = new Intl.DateTimeFormat('en-US', { timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });

/** Wall clock in San Francisco: {ymd, sec} for an epoch in ms. */
export function pacific(ms) {
  const p = {};
  for (const x of fmt.formatToParts(ms)) p[x.type] = +x.value;
  return { ymd: p.year * 10000 + p.month * 100 + p.day, sec: p.hour * 3600 + p.minute * 60 + p.second + (ms % 1000) / 1000 };
}
export function addDays(ymd, n) {
  const d = new Date(Date.UTC((ymd / 10000) | 0, ((ymd / 100) | 0) % 100 - 1, (ymd % 100) + n));
  return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate();
}
export const weekday = ymd => new Date(Date.UTC((ymd / 10000) | 0, ((ymd / 100) | 0) % 100 - 1, ymd % 100)).getUTCDay();

/** Turn delta-coded shapes into arrays with a running distance. */
export function decode(net) {
  for (const s of net.shapes) {
    const n = s.p.length / 3, X = new Float32Array(n), Z = new Float32Array(n), H = new Float32Array(n), D = new Float64Array(n);
    let x = 0, z = 0, h = 0;
    for (let i = 0; i < n; i++) {
      x += s.p[i * 3]; z += s.p[i * 3 + 1]; h += s.p[i * 3 + 2];
      X[i] = x; Z[i] = z; H[i] = h;
      if (i) D[i] = D[i - 1] + Math.hypot(X[i] - X[i - 1], Z[i] - Z[i - 1]);
    }
    Object.assign(s, { X, Z, H, D, n, len: D[n - 1] }); delete s.p;
  }
  for (const p of net.patterns) { p.route = net.routes[p.r]; p.shape = net.shapes[p.g]; }
  return net;
}

/** Position on a shape at a distance: writes x, z, h, heading (dx, dz), slope and tunnel flag into o. `deep` goes from 0 to 1 where the line runs into a hill. */
export function along(s, d, o) {
  const D = s.D; let a = 0, b = s.n - 1;
  if (d <= 0) b = 1; else if (d >= s.len) a = s.n - 2;
  else while (b - a > 1) { const m = (a + b) >> 1; if (D[m] <= d) a = m; else b = m; }
  const L = D[b] - D[a] || 1, u = (d - D[a]) / L;
  o.x = s.X[a] + (s.X[b] - s.X[a]) * u; o.z = s.Z[a] + (s.Z[b] - s.Z[a]) * u; o.h = s.H[a] + (s.H[b] - s.H[a]) * u;
  o.dx = (s.X[b] - s.X[a]) / L; o.dz = (s.Z[b] - s.Z[a]) / L; o.dh = (s.H[b] - s.H[a]) / L;
  o.tunnel = s.u ? s.u[u < .5 ? a : b] !== '0' : false; o.deep = s.u ? (s.u[a] === '2' ? 1 - u : 0) + (s.u[b] === '2' ? u : 0) : 0;
  return o;
}

const runs = (s, ymd, wd) => !s.x.includes(ymd) && (s.p.includes(ymd) || (s.d[wd] && ymd >= s.s && ymd <= s.e));

/** Which day of the timetable to use. When a feed has lapsed, repeat its last matching weekday and say so. */
export function serviceDay(net, agency, ymd) {
  const S = net.services.filter(s => s.a === agency), end = Math.max(...S.map(s => s.e));
  const ok = S.some(s => runs(s, ymd, weekday(ymd)));
  if (ok && ymd <= end) return { use: ymd, lapsed: false };
  if (ymd <= end) return { use: ymd, lapsed: false };
  let d = end; while (weekday(d) !== weekday(ymd)) d = addDays(d, -1);
  // step back past one-off exception days
  for (let i = 0; i < 6 && S.some(s => s.x.includes(d) || s.p.includes(d)); i++) d = addDays(d, -7);
  return { use: d, lapsed: true };
}
/** Holiday calendars when a feed has lapsed: these days run like a Sunday on all three agencies. */
const SUNDAYS = new Set([1225, 101]);

export class Trip {
  constructor(net, i, shift, k) {
    const t = net.trips[i];
    this.i = i; this.net = net; this.pat = net.patterns[t[1]]; this.prof = net.profiles[t[2]]; this.no = t[4] || ''; this.t0 = t[3] + shift; this.key = k + i + (shift < 0 ? 'y' : shift ? 't' : '');
    this.day = shift; this.n = this.pat.s.length; this.dl = null; this.off = 0; this.live = 0; this.gone = false;
  }
  get route() { return this.pat.route; }
  arr(j) { return this.t0 + this.prof[j * 2] + (this.dl ? this.dl[j] : 0); }
  dep(j) { return this.t0 + this.prof[j * 2] + this.prof[j * 2 + 1] + (this.dl ? this.dl[j] : 0); }
  get start() { return this.dep(0); }
  get end() { return this.arr(this.n - 1); }
  station(j) { return this.net.stops[this.pat.s[j]]; }
  /** Sparse [[stop, delaySeconds], ...] carried forward to later stops. */
  setDelays(list) {
    if (!list || !list.length) { this.dl = null; return; }
    const o = new Float32Array(this.n); let k = 0, v = list[0][1];
    for (let j = 0; j < this.n; j++) { while (k < list.length && list[k][0] <= j) v = list[k++][1]; o[j] = v; }
    // never let a later stop be reached before an earlier one is left
    this.dl = o;
    for (let j = 1; j < this.n; j++) { const m = this.dep(j - 1) + 10 - this.arr(j); if (m > 0) o[j] += m; }
  }
  /** Where the trip is at time t. Returns null when it is not running. */
  at(t, o = {}) {
    if (this.gone || t < this.start - 45 || t > this.end + 30) return null;
    let a = 0, b = this.n - 1;
    while (a < b) { const m = (a + b + 1) >> 1; if (this.arr(m) <= t) a = m; else b = m - 1; }
    o.stop = a; o.next = Math.min(a + 1, this.n - 1);
    const M = this.pat.m, dep = this.dep(a);
    if (t <= dep || a === this.n - 1) { o.d = M[a]; o.held = true; o.wait = dep - t; return o; }
    const T = this.arr(a + 1) - dep, L = M[a + 1] - M[a], u = Math.min(1, (t - dep) / (T || 1));
    // speed up and slow down over roughly the first and last 20 seconds
    const r = Math.min(.35, 20 / (T || 1)), v = 1 / (1 - r);
    const f = u < r ? v * u * u / (2 * r) : u > 1 - r ? 1 - v * (1 - u) ** 2 / (2 * r) : v * (u - r / 2);
    o.d = M[a] + L * f; o.held = false; o.wait = 0; o.speed = (T ? L / T : 0) * (u < r ? v * u / r : u > 1 - r ? v * (1 - u) / r : v);
    return o;
  }
}

/** Every trip that touches a Pacific calendar day, times in seconds after that midnight. */
export function buildDay(net, ymd, k = 'r') {
  const out = [], notes = {}, agencies = [...new Set(net.services.map(s => s.a))];
  const byS = net._byS ||= (() => { const m = net.services.map(() => []); net.trips.forEach((t, i) => m[t[0]].push(i)); return m; })();
  for (const shift of [-1, 0, 1]) {
    const day = addDays(ymd, shift);
    for (const a of agencies) {
      let { use, lapsed } = serviceDay(net, a, day);
      if (lapsed && SUNDAYS.has(day % 10000)) while (weekday(use) !== 0) use = addDays(use, -1);
      if (!shift) notes[a] = { use, lapsed };
      const wd = weekday(use);
      net.services.forEach((s, si) => {
        if (s.a !== a || !runs(s, use, wd)) return;
        for (const i of byS[si]) {
          const t = net.trips[i], P = net.profiles[t[2]], end = t[3] + P[P.length - 2];
          if (shift < 0 ? end < 86400 : shift > 0 ? t[3] > 5 * 3600 : false) continue;
          out.push(new Trip(net, i, shift * 86400, k));
        }
      });
    }
  }
  out.sort((a, b) => a.t0 - b.t0); out.notes = notes; return out;
}

/** Closest point on a shape to x,z, as a distance along it and how far off it is. */
export function snap(s, x, z) {
  let best = 1e18, bd = 0;
  for (let i = 1; i < s.n; i++) {
    const ax = s.X[i - 1], az = s.Z[i - 1], bx = s.X[i] - ax, bz = s.Z[i] - az, l = bx * bx + bz * bz || 1;
    const u = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / l)), q = (ax + bx * u - x) ** 2 + (az + bz * u - z) ** 2;
    if (q < best) { best = q; bd = s.D[i - 1] + u * Math.sqrt(l); }
  }
  return { d: bd, off: Math.sqrt(best) };
}
/** Scheduled time (seconds after the trip's start) at which it should be d metres along. */
export function timeAt(net, i, d) {
  const t = net.trips[i], M = net.patterns[t[1]].m, P = net.profiles[t[2]];
  if (d <= M[0]) return P[1];
  for (let j = 1; j < M.length; j++) if (d <= M[j]) { const a = P[j * 2 - 2] + P[j * 2 - 1], b = P[j * 2], L = M[j] - M[j - 1]; return a + (b - a) * (L ? (d - M[j - 1]) / L : 0); }
  return P[P.length - 2];
}
