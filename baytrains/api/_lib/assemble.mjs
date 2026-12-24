// Combine whichever feeds are fresh into the one answer the map polls. Used by server.js and by the Vercel function.
/** `get(id)` returns { data, at } for a fresh feed, or null. */
export function assemble(match, get, now = Date.now()) {
  const pick = L => L.map(([id, ag]) => [ag, get(id)?.data]).filter(q => q[1]);
  const trips = pick([['bart-trips', 'bart'], ['511-trips', '']]).map(([ag, d]) => [ag, ag ? d : { ...d, trips: d.trips.filter(t => !t.trip.id.startsWith('BA:')) }]);   // BART's own feed is fresher
  const out = match.build({ trips, vehicles: pick([['511-vehicles', '']]), alerts: pick([['bart-alerts', 'bart'], ['511-alerts', '']]), lengths: get('bart-lengths')?.data.trains }, now);
  const ok = id => { const f = get(id); return { ok: !!f, at: f?.at || null }; }, rail = get('511-vehicles') ? '511-vehicles' : '511-trips';
  return { ready: !!(get('bart-trips') || get('511-vehicles') || get('511-trips')), ts: now, feeds: { BART: ok('bart-trips'), Muni: ok(rail), Caltrain: ok(rail) }, lifts: get('bart-lifts')?.data.out || null, ...out };
}

/** Only the parts of a 511 feed the map needs, small enough to pass between functions: our two agencies, the next two hours. */
export function pack(d, now = Date.now()) {
  const ours = s => /^(SF|CT):/.test(s || ''), end = now / 1000 + 7200, e = q => q ? q.time || (q.delay === undefined ? 0 : [q.delay]) : 0, trips = [];
  for (const t of d.trips) { if (!ours(t.trip.id)) continue; const S = t.stops.filter(q => q.rel !== 1 && ((q.arr || q.dep)?.time || 0) < end).map(q => [q.stop, e(q.arr), e(q.dep)]); if (S.length || t.trip.rel === 3) trips.push([t.trip.id, t.trip.rel, S]); }
  const who = {}; for (const q of [...d.trips.map(t => t.trip.id), ...d.vehicles.map(v => v.trip.id || v.trip.route || v.id), ...d.alerts.flatMap(a => a.about.map(q => q.agency || q.route))]) { const m = /^([A-Z0-9]{2})(:|$)/.exec(q || ''); const k = m ? m[1] : '?'; who[k] = (who[k] || 0) + 1; }
  const boats = d.vehicles.filter(v => /^(SB|GF|AF|GG|TF)\b/.test(v.trip.id || v.trip.route || v.id)).slice(0, 12).map(v => ({ id: v.id, trip: v.trip.id, route: v.trip.route, lat: v.lat, lon: v.lon, ts: v.ts })), sample = d.trips.filter(t => /^(SB|GF|AF|TF):/.test(t.trip.id)).slice(0, 8).map(t => ({ id: t.trip.id, route: t.trip.route, stops: t.stops.slice(0, 3) }));
  return { ts: d.ts, who, boats, sample, trips, vehicles: d.vehicles.filter(v => ours(v.trip.id || v.trip.route || v.id)), alerts: d.alerts.filter(a => a.about.some(q => /^(SF|CT)$/.test(q.agency) || ours(q.route))) };
}
export function unpack(p) { const e = v => v ? Array.isArray(v) ? { delay: v[0] } : { time: v } : null; return { ...p, trips: p.trips.map(([id, rel, S]) => ({ trip: { id, rel }, stops: S.map(([stop, a, d]) => ({ stop, arr: e(a), dep: e(d), rel: 0 })) })) }; }
