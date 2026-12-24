// Words for riders: which way a train is going, and what the agencies' alerts mean.

/** Northbound, Southbound, Inbound or Outbound, in the agency's own terms, for trip `t` as it leaves stop `j`.
    BART calls trains to Berryessa and Dublin "north" on the lines from San Francisco but "south" on the Orange line. South of
    downtown Oakland, where those lines share platforms, everything toward Berryessa and Dublin is southbound here. */
export function heading(t, j = 0) {
  const r = t.route, d = t.pat.d; if (r.a === 'Muni') return r.id === 'MT' ? (d ? 'Southbound' : 'Northbound') : d ? 'Inbound' : 'Outbound';
  if (r.id === 'BBlue' || r.id === 'BGreen') { const S = t.net.stations, s = S[t.station(j)], lake = t.net.lake ??= S.findIndex(q => q.a === 'BART' && q.n === 'Lake Merritt'), L = S[lake]; if (L && s.x > L.x - 300 && s.z > L.z - 300) return d ? 'Northbound' : 'Southbound'; }
  return d ? 'Southbound' : 'Northbound';
}

/** Seconds behind the timetable, when that means something to a rider. Muni lines run every 10 to 20 minutes, so a train
    further behind than that has been overtaken by the runs after it, and its old time in the timetable says nothing. */
export const behind = (t, j) => { const d = t.dl?.[j] || 0; return t.route.a === 'Muni' && d > 1200 ? 0 : d; };
/** Long gaps on Muni's lines: where the next train comes at least 8 minutes later than it should after the one before.
    `at` lists every [trip, stop] at a station. One gap for each line and direction, the longest first. */
export function gaps(trips, at, now) {
  const out = new Map(), o = {};
  for (const t of trips) {
    if (t.gone || !t.live || !t.dl || t.route.a !== 'Muni' || t.route.m === 'bus') continue; const p = t.at(now, o); if (!p) continue;
    const j = p.next, me = t.arr(j), due = me - t.dl[j]; let was = -Infinity, wasDue = -Infinity;
    for (const [q, k] of at[t.station(j)]) { if (q === t || q.route !== t.route || q.pat.d !== t.pat.d) continue; if (!q.gone && q.arr(k) <= me) was = Math.max(was, q.arr(k)); const d = q.arr(k) - (q.dl ? q.dl[k] : 0); if (d < due) wasDue = Math.max(wasDue, d); }
    const gap = me - was, extra = gap - (due - wasDue); if (!(gap >= 900 && gap < 7200 && extra >= 480)) continue;
    const key = t.route.id + t.pat.d, e = out.get(key); if (!e || gap > e.gap) out.set(key, { t, j, gap, extra });
  }
  return [...out.values()].sort((a, b) => b.gap - a.gap);
}
const list = L => L.length < 2 ? L.join('') : `${L.slice(0, -1).join(', ')} and ${L[L.length - 1]}`;
/** "Long gaps on the J and K", for the lines in `G`, by the names riders use. */
export const gapWords = (G, code) => { const L = [...new Set(G.map(g => code(g.t.route)))]; return L.length > 3 ? `Long gaps on ${L.length} lines` : `Long gap${G.length > 1 ? 's' : ''} on the ${list(L)}`; };
/** The first line of the status page. It has to agree with everything listed under it. */
export function summary(agency, { late = 0, gap = '', gone = 0, posted = 0 }) {
  const n = (k, w) => `${k} ${k === 1 ? 'train is' : 'trains are'} ${w}`, L = [];
  if (late) L.push(n(late, 'running late')); if (gap) L.push(gap); if (gone) L.push(late ? `${gone} ${gone === 1 ? 'is' : 'are'} cancelled` : n(gone, 'cancelled'));
  if (L.length) return [list(L) + '.', posted ? '' : `${agency} hasn’t posted any stoppages.`];
  return posted ? ['', ''] : [`No stoppages, cancellations or long delays on ${agency} right now.`, ''];
}

const PLAN = /\b(starting (at|on)|each night|nightly|planned|scheduled|this weekend|weekends?|will (be|provide|run|operate|begin)|beginning|upcoming|from \w+day|on (mon|tues|wednes|thurs|fri|satur|sun)day|all day (mon|tues|wednes|thurs|fri|satur|sun)day)/i;
/** Sort an alert: 'stopped', 'delay', 'planned', 'lift' (elevators), 'stop' (a stop moved or closed), or 'info'. */
export function kindOfAlert(a) {
  const s = `${a.title} ${a.text}`.replace(/\s+/g, ' ');
  if (a.e === 11 || /elevator|escalator|accessib/i.test(s)) return /visit \S+\.(com|gov|org)/i.test(s) && s.length < 160 ? 'info' : 'lift';
  if (a.e === 9 || /\b(STOPS?|stops?|RRT STOP)\b.{0,24}\b(moved|closed|relocated|discontinued)\b|^board (at|on)/i.test(s)) return 'stop';
  if (/^(for|visit|see)\b.*\bvisit\b|^visit\b/i.test(a.title)) return 'info';
  if (PLAN.test(s)) return 'planned';
  if (a.e === 1 || /\bno (train |rail |bart )?service|suspend|not running|stopped|shut ?down|station (is )?closed|bus (bridge|shuttle)|shuttles|major delay/i.test(s)) return 'stopped';
  if (a.e === 2 || a.e === 3 || /delay|\blate\b|single.?track|disruption|disabled train|police activity|medical emergency|trespasser|cancell?ed|not stopping/i.test(s)) return 'delay';
  return 'info';
}
/** The words worth showing: some feeds put "BART.gov Alert" or a copy of the text in the title. */
export function alertText(a) { const t = (a.title || '').replace(/\s+/g, ' ').trim(), x = (a.text || '').replace(/\s+/g, ' ').trim(); return /^bart\.gov alert$/i.test(t) || !t ? [x, ''] : [t, x && x !== t && !x.startsWith(t.replace(/\.$/, '')) ? x : x.length > t.length + 12 ? x : '']; }
