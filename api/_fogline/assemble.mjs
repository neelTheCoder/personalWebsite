// Combine whichever feeds are fresh into the one answer the map polls. Used by server.js and by the Vercel function.
/** `get(id)` returns { data, at } for a fresh feed, or null. */
export function assemble(match, get, now = Date.now()) {
  const pick = L => L.map(([id, ag]) => [ag, get(id)?.data]).filter(q => q[1]);
  const trips = pick([['bart-trips', 'bart'], ['511-trips', '']]).map(([ag, d]) => [ag, ag ? d : { ...d, trips: d.trips.filter(t => !t.trip.id.startsWith('BA:')) }]);   // BART's own feed is fresher
  const out = match.build({ trips, vehicles: pick([['511-vehicles', '']]), alerts: pick([['bart-alerts', 'bart'], ['511-alerts', '']]) }, now);
  const ok = id => { const f = get(id); return { ok: !!f, at: f?.at || null }; }, rail = get('511-vehicles') ? '511-vehicles' : '511-trips';
  return { ready: !!(get('bart-trips') || get('511-vehicles') || get('511-trips')), ts: now, feeds: { BART: ok('bart-trips'), Muni: ok(rail), Caltrain: ok(rail) }, ...out };
}
