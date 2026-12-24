// Words for riders: which way a train is going, and what the agencies' alerts mean.

/** Northbound, Southbound, Inbound or Outbound, in the agency's own terms, for trip `t` as it leaves stop `j`.
    BART calls trains to Berryessa and Dublin "north" on the lines from San Francisco but "south" on the Orange line. South of
    downtown Oakland, where those lines share platforms, everything toward Berryessa and Dublin is southbound here. */
export function heading(t, j = 0) {
  const r = t.route, d = t.pat.d; if (r.a === 'Muni') return r.id === 'MT' ? (d ? 'Southbound' : 'Northbound') : d ? 'Inbound' : 'Outbound';
  if (r.id === 'BBlue' || r.id === 'BGreen') { const S = t.net.stations, s = S[t.station(j)], lake = t.net.lake ??= S.findIndex(q => q.a === 'BART' && q.n === 'Lake Merritt'), L = S[lake]; if (L && s.x > L.x - 300 && s.z > L.z - 300) return d ? 'Northbound' : 'Southbound'; }
  return d ? 'Southbound' : 'Northbound';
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
