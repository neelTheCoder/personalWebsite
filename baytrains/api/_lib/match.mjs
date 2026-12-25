// Turn raw feeds into per-trip delays the browser can apply to its timetable.
import { pacific, addDays, buildDay, decode, snap, timeAt } from './sim.mjs';
const KX = Math.cos(37.77 * Math.PI / 180) * 111320, KZ = 110990;
const AG = { bart: 'BART', caltrain: 'Caltrain', muni: 'Muni', ferry: 'Ferries', gg: 'Ferries' }, PREFIX = { BA: 'bart', CT: 'caltrain', SF: 'muni', SB: 'ferry', GF: 'gg', GG: 'gg' };
const RUNS = { ...AG, ferry: 'San Francisco Bay Ferry', gg: 'Golden Gate Ferry' }, sails = a => a === 'ferry' || a === 'gg';                    // whose timetable each feed belongs to
/** Golden Gate's numbers cover its buses too; only its boats are on the map. */
export const boat = s => /^(GG:)?(LS|SS|TB|AI)SF|^(GG:)?TRIA/.test(s || '');

// The same trip can be numbered a little differently in the live feed and the timetable: Muni adds an ending that changes
// with each new timetable (_M21, _M31), and Caltrain's special-day trains have a letter in front (M106 is train 106).
const bare = id => id.startsWith('muni:') ? id.replace(/_[A-Z]\d+$/, '') : id.startsWith('caltrain:') ? id.replace(/:[A-Z]+(?=\d)/, ':') : id;

export class Matcher {
  constructor(network, buses, ids) {
    this.nets = [[decode(network), 'r', ids.network, ids.network_stops], [decode(buses), 'b', ids.buses, ids.buses_stops]];
    this.find = new Map(); for (const [n, k, L] of this.nets) L.forEach((id, i) => { const b = bare(id); (this.find.get(b) || this.find.set(b, []).get(b)).push([n, k, i, id]); });
    for (const N of this.nets) N[0].sid = N[3];
  }
  day(now) {
    let { ymd, sec } = pacific(now); if (sec < 10800) { ymd = addDays(ymd, -1); sec += 86400; }
    if (this.base !== ymd) { this.base = ymd; this.at = new Map(); this.byAg = {}; for (const [n, k] of this.nets) for (const t of buildDay(n, ymd, k)) { const q = k + t.i; (this.at.get(q) || this.at.set(q, []).get(q)).push(t); (this.byAg[t.route.o || t.route.a] ||= []).push(t); } }
    this.t = sec; this.zero = now / 1000 - sec;          // epoch of the service day's midnight
  }
  /** The timetabled run a feed's trip id refers to, if it's in today's timetable. */
  trip(id, agency) {
    const m = /^([A-Z0-9]{2}):(.+)$/.exec(id); if (m) { agency = PREFIX[m[1]]; id = m[2]; } if (!agency) return null;
    const hits = this.find.get(bare(`${agency}:${id}`)) || []; let b = null, far = Infinity;     // of the versions that run today, the one closest to now
    for (const [, k, i, full] of hits) for (const t of this.at.get(k + i) || []) { const d = Math.abs((t.start + t.end) / 2 - this.t) + (full === `${agency}:${id}` ? 0 : 1); if (d < far) { far = d; b = t; } } return b;
  }
  stopAt(t, u, from) {
    const id = u.stop.replace(/^[A-Z0-9]{2}:/, ''), bare = id.replace(/-\d$/, ''), S = t.net.sid, P = t.pat.s;
    for (let j = from; j < P.length; j++) if (S[P[j]] === id) return j; if (t.route.a === 'Muni' && /^1\d{4}$/.test(id)) { const short = id.slice(1); for (let j = from; j < P.length; j++) if (S[P[j]] === short) return j; } /* 511 puts a 1 in front of Muni's stop numbers */ for (let j = from; j < P.length; j++) if (S[P[j]].replace(/-\d$/, '') === bare) return j; return -1;
  }
  delays(t, stops) {
    const o = []; let j = 0; t.setDelays(null);
    for (const u of stops) { if (!(u.arr || u.dep) || u.rel === 1) continue; const k = this.stopAt(t, u, j); if (k < 0) continue; j = k; const dep = !u.arr || (k === 0 && u.dep), e = dep ? u.dep : u.arr, sched = dep ? t.dep(k) : t.arr(k), d = e.time ? e.time - this.zero - sched : e.delay; if (d !== undefined && Math.abs(d) < 7200) o.push([k, Math.round(d)]); }
    return o;
  }
  /** For ids the timetable doesn't have: the unclaimed run that fits the predicted stops best. */
  guess(agency, stops, used) {
    const A = stops.find(s => (s.arr || s.dep)?.time), B = [...stops].reverse().find(s => (s.arr || s.dep)?.time); if (!A) return null; const time = (A.arr || A.dep).time - this.zero; let best = null, bd = 900;
    for (const t of this.byAg[RUNS[agency]] || []) { if (used.has(t) || t.start > time + 900 || t.end < time - 900) continue; const a = this.stopAt(t, A, 0); if (a < 0) continue; const b = this.stopAt(t, B, a); if (b < 0 || (stops.length > 1 && b === a)) continue; t.setDelays(null); const d = Math.abs(t.dep(a) - time) + (t.n - 1 - b) * 120; if (d < bd) { bd = d; best = t; } }
    return best;
  }
  /** How far a reported position is from a run's track, and how late that makes the run. */
  seen(t, V) { const C = V.snaps ||= new Map(); let s = C.get(t.pat.shape); if (!s) C.set(t.pat.shape, s = snap(t.pat.shape, V.x, V.z)); return { off: s.off, d: s.d, delay: Math.round(V.ts - this.zero - t.t0 - timeAt(t.net, t.i, s.d)) }; }
  /** Use the reported delay from here on, keeping any predictions for later stops. */
  place(T, t, p) { const M = t.pat.m; if (p.delay < 0 && p.d < M[0] + 120) p.delay = 0; /* waiting at the start, not early */ let j = 0; while (j < M.length - 1 && M[j + 1] < p.d) j++; T.set(t, { d: [[0, p.delay], ...(T.get(t)?.d.filter(q => q[0] > j) || [])], how: 2 }); }
  /** How many cars each BART train has. BART says it for departures, not for trains, so each departure it's announcing goes to the run that should leave
      then, on that line and toward that place, and a run takes the length most of its stops agree on. */
  cars(L, T) {
    const at = new Map(), votes = new Map(), out = {}, name = (t, j) => t.net.stations[t.station(j)].n;
    for (const t of this.byAg.BART || []) { if (t.start > this.t + 5400 || t.end < this.t - 3600) continue; t.setDelays(T.get(t)?.d); for (let j = 0; j < t.n - 1; j++) { const d = t.dep(j); if (d < this.t - 180 || d > this.t + 5700) continue; const k = t.route.s + '|' + name(t, j); (at.get(k) || at.set(k, []).get(k)).push([t, j, d]); } t.setDelays(null); }
    for (const q of L) { let b = null, off = 200; for (const [t, j, d] of at.get(q.line + '|' + q.at) || []) { const o = Math.abs(d - this.t - q.mins * 60); if (o >= off) continue; let ok = !q.to; for (let k = j + 1; k < t.n && !ok; k++) ok = name(t, k) === q.to; if (ok) { off = o; b = t; } } if (b) { const v = votes.get(b) || votes.set(b, {}).get(b); v[q.cars] = (v[q.cars] || 0) + 1; } }
    for (const [t, v] of votes) out[t.key] = +Object.entries(v).sort((a, b) => b[1] - a[1])[0][0]; return out;
  }
  build(feeds, now = Date.now()) {
    this.day(now); const T = new Map(), used = new Set(), cancelled = [], loose = [], stat = {}, full = {}; const count = (a, k) => { (stat[a] ||= { matched: 0, guessed: 0, unmatched: 0 })[k]++; };
    const later = [];
    for (const [ag, f] of feeds.trips) for (const u of f.trips) { const m = /^([A-Z0-9]{2}):/.exec(u.trip.id), a = m ? PREFIX[m[1]] : ag; if (!a || (a === 'bart' && /^6\d\d$/.test(u.trip.id))) continue; /* BART numbers its Antioch shuttle legs 6xx; the timetable has them inside Yellow line trips */ const t = this.trip(u.trip.id, a); if (!t) { later.push([a, u]); continue; } if (u.trip.rel === 3) { cancelled.push(t.key); used.add(t); continue; } const d = this.delays(t, u.stops); if (d.length) { T.set(t, { d, how: 1 }); used.add(t); count(a, 'matched'); } }
    for (const [a, u] of later) { if (u.trip.rel === 3) continue; const t = a === 'muni' ? null : this.guess(a, u.stops, used); if (!t) { count(a, 'unmatched'); continue; } used.add(t); T.set(t, { d: this.delays(t, u.stops), how: 1 }); count(a, 'guessed'); }
    const lost = [];
    for (const [ag, f] of feeds.vehicles) for (const v of f.vehicles) {
      const m = /^([A-Z0-9]{2}):/.exec(v.trip.id || v.trip.route || v.id), a = m ? PREFIX[m[1]] : ag, ts = v.ts || f.ts; if (!a || v.lat === undefined || now / 1000 - ts > 420) continue;
      const V = { a, ts, x: (v.lon + 122.42) * KX, z: -(v.lat - 37.77) * KZ, dir: v.trip.dir, rid: (v.trip.route || '').replace(/^[A-Z0-9]{2}:/, ''), no: /(\d{3})\D*$/.exec(v.trip.id || '')?.[1], occ: a === 'muni' && v.occ >= 0 && v.occ < 6 ? v.occ : null }, t = v.trip.id && this.trip(v.trip.id, a), p = t && this.seen(t, V);
      if (p && p.off < (sails(a) ? 1500 : 260) && Math.abs(p.delay) < 5400) { this.place(T, t, p); used.add(t); count(a, 'matched'); if (V.occ != null) full[t.key] = V.occ; } else lost.push(V);
    }
    // The live feed can number trips differently from the timetable. Then the train a position belongs to is the one
    // on the same line and direction that should be closest to that spot right now, each used once.
    const pairs = []; for (const V of lost) for (const t of this.byAg[RUNS[V.a]] || []) {
      if (used.has(t) || t.start > this.t + 1200 || t.end < this.t - 2400 || (V.dir !== undefined && t.pat.d !== V.dir) || (V.a === 'muni' ? t.route.id !== 'M' + V.rid : sails(V.a) ? boat(V.rid) && !V.rid.startsWith(t.route.id.slice(1)) : V.no && t.no.replace(/^\D+/, '') !== V.no)) continue;
      const p = this.seen(t, V); if (p.off < (sails(V.a) ? 700 : 160) && p.delay > -600 && p.delay < 2400) pairs.push([Math.abs(p.delay) + p.off, V, t, p]);
    }
    for (const [, V, t, p] of pairs.sort((a, b) => a[0] - b[0])) if (!V.done && !used.has(t)) { V.done = 1; used.add(t); this.place(T, t, p); count(V.a, 'guessed'); if (V.occ != null) full[t.key] = V.occ; }
    for (const V of lost) if (!V.done) { if (V.a === 'muni' && V.rid) loose.push({ r: 'M' + V.rid, d: V.dir || 0, x: Math.round(V.x), z: Math.round(V.z), bus: this.nets[1][0].routes.some(r => r.id === 'M' + V.rid) ? 1 : 0 }); count(V.a, 'unmatched'); }
    const alerts = []; for (const [ag, f] of feeds.alerts) for (const al of f.alerts) { if (al.when.length && !al.when.some(([s, e]) => now / 1000 >= s && now / 1000 <= e)) continue; const A = new Set(al.about.map(q => { const a = PREFIX[q.agency] || PREFIX[q.route.split(':')[0]]; return a !== 'gg' || boat(q.route) || /ferry|ferries/i.test(al.title) ? AG[a] : null; }).filter(Boolean)); const agency = AG[ag] || [...A][0]; if (!agency || !(al.title + al.text)) continue;
      const r = [...new Set(al.about.map(q => q.route).filter(Boolean).map(q => agency[0] + q.replace(/^[A-Z0-9]{2}:/, '')))], same = alerts.find(q => q.agency === agency && q.title === (al.title || al.text) && q.text === al.text);
      if (same) same.r = [...new Set([...same.r, ...r])]; else alerts.push({ agency, title: al.title || al.text, text: al.text, r, e: al.e || 0 }); }
    const thin = d => { let v = null; return d.filter(q => v === null || Math.abs(q[1] - v) >= 20 ? (v = q[1], true) : false); };
    return { trips: [...T].filter(([t]) => t.start < this.t + 5400).map(([t, q]) => [t.key, thin(q.d), q.how]), cancelled, vehicles: loose, alerts, stat, full, cars: feeds.lengths ? this.cars(feeds.lengths, T) : {} };
  }
}
