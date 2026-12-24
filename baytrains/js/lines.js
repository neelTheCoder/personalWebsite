// The lines riders pick from: which ones run today, where they go, how often, and how they're doing.

const ORDER = ['BYellow', 'BBlue', 'BOrange', 'BGreen', 'BRed', 'BOAK', 'CLocal', 'CSouth County', 'MJ', 'MK', 'ML', 'MM', 'MN', 'MT', 'MF', 'MPH', 'MPM', 'MCA'];
const TITLE = { CLocal: 'San Francisco – San Jose', 'CSouth County': 'San Jose – Gilroy', MF: 'Market & Wharves', MPH: 'Powell–Hyde cable car', MPM: 'Powell–Mason cable car', MCA: 'California cable car' };
/** Caltrain's locals, limiteds and expresses share one line. Its trains past San Jose are another. */
export const lineId = r => r.a === 'Caltrain' && r.id !== 'CSouth County' ? 'CLocal' : r.id;
const pace = t => t.dl ? j => t.dep(j) - t.dl[j] : j => t.dep(j);                    // the time in the timetable, without the delay

/** Today's lines of one agency. Each has two ways, with the stops of the longest pattern that runs often. `name(trip)` says where a trip ends. */
export function linesOf(net, trips, agency, name) {
  const L = new Map();
  for (const t of trips) {
    if (t.route.a !== agency || t.route.m === 'bus') continue; const id = lineId(t.route); let l = L.get(id); if (!l) L.set(id, l = { id, r: t.route, n: [new Map(), new Map()] });
    const m = l.n[t.pat.d ? 1 : 0], e = m.get(t.pat); if (e) e.k++; else m.set(t.pat, { k: 1, t });
  }
  return [...L.values()].map(({ id, r, n }) => {
    const ways = n.map((m, d) => { const all = [...m.values()], top = Math.max(0, ...all.map(q => q.k)), best = all.filter(q => q.k >= top * .4).sort((a, b) => b.t.n - a.t.n || b.k - a.k)[0]; return best && { d, t: best.t, to: name(best.t), stops: Array.from({ length: best.t.n }, (_, j) => best.t.station(j)) }; }).filter(Boolean);
    return { id, r: net.routes.find(q => q.id === id) || r, ways, title: TITLE[id] || (agency === 'Muni' ? r.n.replace(/^\S+ /, '') : ways.map(w => w.to).reverse().join(' – ')) };
  }).sort((a, b) => ORDER.indexOf(a.id) - ORDER.indexOf(b.id));
}
/** The next `n` trains of a line at a stop, one way: [seconds, trip, stop]. At the last stop it gives arrivals. */
export function nextAt(id, d, at, now, n = 2) {
  const o = []; for (const [t, j] of at) { if (t.gone || lineId(t.route) !== id || (t.pat.d ? 1 : 0) !== d) continue; const s = j === t.n - 1 ? t.arr(j) : t.dep(j); if (s >= now - 20) o.push([s, t, j]); }
  return o.sort((a, b) => a[0] - b[0]).slice(0, n);
}
/** Minutes between trains around now, from the timetable, or null when fewer than two are due. */
export function every(line, idx, now) {
  const G = []; for (const w of line.ways) { const T = []; for (const [t, j] of idx[w.stops[w.stops.length >> 1]]) if (lineId(t.route) === line.id && (t.pat.d ? 1 : 0) === w.d) { const s = pace(t)(j); if (s > now - 900 && s < now + 5400) T.push(s); } T.sort((a, b) => a - b); for (let i = 1; i < T.length; i++) if (T[i] - T[i - 1] > 45) G.push(T[i] - T[i - 1]); }
  if (!G.length) return null; G.sort((a, b) => a - b); return G[G.length >> 1] / 60;
}
/** "Every 20 min", with a rounded figure when the gaps aren't even. */
export function everyWords(m) { if (m > 54 && m < 66) return 'Every hour'; const r = Math.round(m), f = Math.round(m / 5) * 5; return f && Math.abs(m - f) < .6 ? `Every ${f} min` : r >= 10 && Math.abs(m - f) <= 1.5 ? `About every ${f} min` : `Every ${r} min`; }
