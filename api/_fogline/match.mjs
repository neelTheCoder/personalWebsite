// Turn raw feeds into per-trip delays the browser can apply to its timetable.
import { pacific, addDays, buildDay, decode, snap, timeAt } from './sim.mjs';
const KX = Math.cos(37.77 * Math.PI / 180) * 111320, KZ = 110990;
const AG = { bart: 'BART', caltrain: 'Caltrain', muni: 'Muni' }, PREFIX = { BA: 'bart', CT: 'caltrain', SF: 'muni' };

export class Matcher {
  constructor(network, buses, ids) {
    this.nets = [[decode(network), 'r', ids.network, ids.network_stops], [decode(buses), 'b', ids.buses, ids.buses_stops]];
    this.find = new Map(); for (const [n, k, L] of this.nets) L.forEach((id, i) => this.find.set(id, [n, k, i]));
    for (const N of this.nets) N[0].sid = N[3];
  }
  day(now) {
    let { ymd, sec } = pacific(now); if (sec < 10800) { ymd = addDays(ymd, -1); sec += 86400; }
    if (this.base !== ymd) { this.base = ymd; this.at = new Map(); this.byAg = {}; for (const [n, k] of this.nets) for (const t of buildDay(n, ymd, k)) { const q = k + t.i; (this.at.get(q) || this.at.set(q, []).get(q)).push(t); (this.byAg[t.route.a] ||= []).push(t); } }
    this.t = sec; this.zero = now / 1000 - sec;          // epoch of the service day's midnight
  }
  /** The timetabled run a feed's trip id refers to, if it's in today's timetable. */
  trip(id, agency) {
    const m = /^([A-Z0-9]{2}):(.+)$/.exec(id); if (m) { agency = PREFIX[m[1]]; id = m[2]; } if (!agency) return null;
    const hit = this.find.get(`${agency}:${id}`) || this.find.get(`${agency}:${id.replace(/_[A-Z]\d+$/, '')}`); if (!hit) return null;
    const L = this.at.get(hit[1] + hit[2]); if (!L) return null; let b = L[0]; for (const t of L) if (Math.abs((t.start + t.end) / 2 - this.t) < Math.abs((b.start + b.end) / 2 - this.t)) b = t; return b;
  }
  stopAt(t, u, from) {
    const id = u.stop.replace(/^[A-Z0-9]{2}:/, ''), bare = id.replace(/-\d$/, ''), S = t.net.sid, P = t.pat.s;
    for (let j = from; j < P.length; j++) if (S[P[j]] === id) return j; for (let j = from; j < P.length; j++) if (S[P[j]].replace(/-\d$/, '') === bare) return j; return -1;
  }
  delays(t, stops) {
    const o = []; let j = 0; t.setDelays(null);
    for (const u of stops) { if (!(u.arr || u.dep) || u.rel === 1) continue; const k = this.stopAt(t, u, j); if (k < 0) continue; j = k; const dep = !u.arr || (k === 0 && u.dep), e = dep ? u.dep : u.arr, sched = dep ? t.dep(k) : t.arr(k), d = e.time ? e.time - this.zero - sched : e.delay; if (d !== undefined && Math.abs(d) < 7200) o.push([k, Math.round(d)]); }
    return o;
  }
  /** For ids the timetable doesn't have: the unclaimed run that fits the predicted stops best. */
  guess(agency, stops, used) {
    const A = stops.find(s => (s.arr || s.dep)?.time), B = [...stops].reverse().find(s => (s.arr || s.dep)?.time); if (!A) return null; const time = (A.arr || A.dep).time - this.zero; let best = null, bd = 900;
    for (const t of this.byAg[AG[agency]] || []) { if (used.has(t) || t.start > time + 900 || t.end < time - 900) continue; const a = this.stopAt(t, A, 0); if (a < 0) continue; const b = this.stopAt(t, B, a); if (b < 0 || (stops.length > 1 && b === a)) continue; t.setDelays(null); const d = Math.abs(t.dep(a) - time) + (t.n - 1 - b) * 120; if (d < bd) { bd = d; best = t; } }
    return best;
  }
  build(feeds, now = Date.now()) {
    this.day(now); const T = new Map(), used = new Set(), cancelled = [], loose = [], stat = {}; const count = (a, k) => { (stat[a] ||= { matched: 0, guessed: 0, unmatched: 0 })[k]++; };
    const later = [];
    for (const [ag, f] of feeds.trips) for (const u of f.trips) { const m = /^([A-Z0-9]{2}):/.exec(u.trip.id), a = m ? PREFIX[m[1]] : ag; if (!a || (a === 'bart' && /^6\d\d$/.test(u.trip.id))) continue; /* BART numbers its Antioch shuttle legs 6xx; the timetable has them inside Yellow line trips */ const t = this.trip(u.trip.id, a); if (!t) { later.push([a, u]); continue; } if (u.trip.rel === 3) { cancelled.push(t.key); used.add(t); continue; } const d = this.delays(t, u.stops); if (d.length) { T.set(t, { d, how: 1 }); used.add(t); count(a, 'matched'); } }
    for (const [a, u] of later) { if (u.trip.rel === 3) continue; const t = a === 'muni' ? null : this.guess(a, u.stops, used); if (!t) { count(a, 'unmatched'); continue; } used.add(t); T.set(t, { d: this.delays(t, u.stops), how: 1 }); count(a, 'guessed'); }
    for (const [ag, f] of feeds.vehicles) for (const v of f.vehicles) {
      const m = /^([A-Z0-9]{2}):/.exec(v.trip.id || v.trip.route || v.id), a = m ? PREFIX[m[1]] : ag, age = now / 1000 - (v.ts || f.ts); if (!a || v.lat === undefined || age > 420) continue;
      const x = (v.lon + 122.42) * KX, z = -(v.lat - 37.77) * KZ, t = v.trip.id && this.trip(v.trip.id, a);
      if (t) { const s = snap(t.pat.shape, x, z); if (s.off < 260) { const d = Math.round((v.ts || f.ts) - this.zero - t.t0 - timeAt(t.net, t.i, s.d)); if (Math.abs(d) < 5400) { const M = t.pat.m; let j = 0; while (j < M.length - 1 && M[j + 1] < s.d) j++; const old = T.get(t)?.d.filter(q => q[0] > j) || []; T.set(t, { d: [[0, d], ...(old.length ? old : [])], how: 2 }); used.add(t); count(a, 'matched'); continue; } } }
      const rid = (v.trip.route || '').replace(/^[A-Z0-9]{2}:/, ''), bus = a === 'muni' && this.nets[1][0].routes.some(r => r.id === 'M' + rid); if (a === 'muni' && rid) loose.push({ r: 'M' + rid, d: v.trip.dir || 0, x: Math.round(x), z: Math.round(z), bus: bus ? 1 : 0 }); count(a, 'unmatched');
    }
    const alerts = []; for (const [ag, f] of feeds.alerts) for (const al of f.alerts) { if (al.when.length && !al.when.some(([s, e]) => now / 1000 >= s && now / 1000 <= e)) continue; const A = new Set(al.about.map(q => AG[PREFIX[q.agency]] || AG[PREFIX[q.route.split(':')[0]]]).filter(Boolean)); const agency = AG[ag] || [...A][0]; if (agency && al.title + al.text && !alerts.some(q => q.agency === agency && q.title === al.title)) alerts.push({ agency, title: al.title || al.text, text: al.text }); }
    return { trips: [...T].map(([t, q]) => [t.key, q.d, q.how]), cancelled, vehicles: loose, alerts, stat };
  }
}
