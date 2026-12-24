// GET /fogline/api/feed/:id on Vercel, called only by live.mjs. Vercel's cache holds each answer, so however many
// people have the map open, 511.org sees about 53 requests an hour, under its default limit of 60.
import { createHash } from 'node:crypto'; import { decodeFeed } from './_fogline/gtfsrt.mjs'; import { pack } from './_fogline/assemble.mjs';
const KEY = (process.env.FIVE11_KEY || '').trim(), pass = createHash('sha256').update('fogline' + KEY).digest('hex').slice(0, 24);
const FEEDS = { vehicles: ['vehiclepositions', 130], trips: ['tripupdates', 170], alerts: ['servicealerts', 900] };
export default async function handler(req, res) {
  const id = req.query?.id, f = Object.hasOwn(FEEDS, id) && FEEDS[id]; res.setHeader('content-type', 'application/json');
  if (!KEY || !f || req.headers['x-fogline'] !== pass) { res.statusCode = 404; res.setHeader('cache-control', 'no-store'); return res.end('{"error":"not found"}'); }
  let out, hold = f[1];
  try {
    const r = await fetch(`https://api.511.org/transit/${f[0]}?api_key=${encodeURIComponent(KEY)}&agency=RG`, { signal: AbortSignal.timeout(40e3) }); if (!r.ok) throw new Error(`511.org answered ${r.status}`);
    const d = pack(decodeFeed(Buffer.from(await r.arrayBuffer())));
    out = { at: Date.now(), data: d };
  } catch (e) { out = { error: e.name === 'TimeoutError' ? '511.org timed out' : e.message }; hold = 120; }      // never includes the address, so the key can't leak
  res.setHeader('cache-control', 'public, max-age=0, must-revalidate'); res.setHeader('vercel-cdn-cache-control', `max-age=${hold}, stale-while-revalidate=300`); res.end(JSON.stringify(out));
}
