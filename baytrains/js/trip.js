// A trip someone is taking: whether each change will work, when to leave, and what to do next.

const m = s => Math.max(1, Math.round(s / 60));
/** The time to spare at each change of a planned trip, from live times: [{ i, spare, k, say }]. `k` is miss, tight, quick or ok. */
export function changesOf(j) {
  const R = j.legs.filter(l => l.trip), out = [];
  for (let i = 1; i < R.length; i++) {
    const p = R[i - 1], l = R[i], walk = j.legs.slice(j.legs.indexOf(p) + 1, j.legs.indexOf(l)).reduce((s, q) => s + (q.walk || 0), 0), spare = l.trip.dep(l.from) - p.trip.arr(p.to) - walk, same = !walk && p.trip.route.a === 'BART' && l.trip.route.a === 'BART';
    const k = l.trip.gone || p.trip.gone || spare < 0 ? 'miss' : spare < (same ? 40 : 60) ? 'tight' : spare < (same ? 60 : 180) ? 'quick' : 'ok';
    out.push({ i, l, p, spare, k, say: l.trip.gone ? 'This one is cancelled' : k === 'miss' ? `You’d likely miss this one by ${m(-spare)} min` : k === 'tight' ? 'Tight: about a minute to change' : k === 'quick' ? `${m(spare)} min to change, so walk fast` : `${m(spare)} min to change. You should make it.` });
  }
  return out;
}
/** When to leave the start, with live delays. */
export const leaveAt = j => { const i = j.legs.findIndex(l => l.trip), l = j.legs[i]; return l.trip.dep(l.from) - j.legs.slice(0, i).reduce((s, q) => s + (q.walk || 0), 0) - 30; };
/** Where someone on this trip is up to at `now`: { k: 'before' | 'wait' | 'ride' | 'walk' | 'done', l, at }. */
export function stage(j, now) {
  const R = j.legs.filter(l => l.trip), go = leaveAt(j), last = R[R.length - 1], tail = j.legs.slice(j.legs.indexOf(last) + 1).reduce((s, q) => s + (q.walk || 0), 0); if (now < go) return { k: 'before', l: R[0], at: go };
  for (const l of R) { if (now < l.trip.dep(l.from)) return { k: 'wait', l, at: l.trip.dep(l.from) }; if (now < l.trip.arr(l.to)) return { k: 'ride', l, at: l.trip.arr(l.to) }; }
  const end = last.trip.arr(last.to) + tail; return now < end ? { k: 'walk', l: last, at: end } : { k: 'done', l: last, at: end };
}
/** What to say out loud now, once each: [{ id, title, text }]. `said` holds the ids already used; `name(leg, end)` gives a station's name. */
export function due(j, now, said, name, clock) {
  const o = [], add = (id, title, text) => { if (!said.has(id)) o.push({ id, title, text }); }, s = stage(j, now), C = changesOf(j);
  if (s.k === 'before' && s.at - now <= 120 || s.k === 'wait' && s.l === j.legs.find(l => l.trip)) add('leave', 'Time to leave', `Your ${clock(s.l.trip.dep(s.l.from))} leaves from ${name(s.l, 'from')}.`);
  for (const l of j.legs) if (l.trip?.gone && now < l.trip.dep(l.from)) add('gone' + l.trip.key, `The ${clock(l.trip.dep(l.from))} is cancelled`, `From ${name(l, 'from')}. Open your trip to find another.`);
  for (const c of C) if (c.k === 'miss' && !c.l.trip.gone && now < c.p.trip.arr(c.p.to) && now > c.p.trip.dep(c.p.from) - 1800) add('miss' + c.i, `You may miss your change at ${name(c.p, 'to')}`, c.say + '.');
  if (s.k === 'ride' && s.at - now <= 120) add('off' + s.l.trip.key, `Get off at ${name(s.l, 'to')}`, `In ${m(s.at - now)} min.`);
  return o;
}
/** A calendar entry with an alert, for a reminder that works with BayTrains closed. `start` and `end` are epoch milliseconds. */
export function calendar({ title, text, start, end, now = Date.now() }) {
  const t = e => new Date(e).toISOString().replace(/[-:]|\.\d+/g, ''), x = s => s.replace(/[\\;,]/g, '\\$&').replace(/\n/g, '\\n'), fold = s => s.match(/.{1,60}/gsu).join('\r\n ');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BayTrains//EN', 'BEGIN:VEVENT', `UID:${start}-${now}@baytrains.com`, `DTSTAMP:${t(now)}`, `DTSTART:${t(start)}`, `DTEND:${t(end)}`, fold('SUMMARY:' + x(title)), fold('DESCRIPTION:' + x(text)), 'BEGIN:VALARM', 'ACTION:DISPLAY', fold('DESCRIPTION:' + x(title)), 'TRIGGER:-PT5M', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
