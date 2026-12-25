// GET /api/planes on Vercel: planes over the bay from adsb.lol, one answer for everyone. Vercel's cache holds each one for 20 seconds, and nothing is
// asked for unless someone has planes on the map.
import { planes } from './_lib/flights.mjs'; import { store } from './_lib/store.mjs'; import fs from 'node:fs';
const book = JSON.parse(fs.readFileSync(new URL('./_lib/routes.json', import.meta.url)));
const known = new Map(); let last = null, rest = 0;
export default async function handler(req, res) {
  const S = store(), say = (code, d, hold) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'public, max-age=0, must-revalidate'); res.setHeader('vercel-cdn-cache-control', `max-age=${hold}, stale-while-revalidate=${code === 200 ? 40 : 0}`); res.end(JSON.stringify(d)); };
  if (!known.size) for (const [k, v] of await S.get('baytrains:routes').catch(() => null) || []) known.set(k, v);
  let error = 'waiting for adsb.lol';
  if (Date.now() > rest) try { const n = known.size; last = await planes(known, fetch, book); if (known.size !== n) await S.set('baytrains:routes', [...known], 6 * 3600).catch(() => {}); return say(200, last, 20); } catch (e) { error = e.name === 'TimeoutError' ? 'adsb.lol timed out' : e.message; rest = Date.now() + (e.wait || 30) * 1000; }
  if (last && Date.now() - last.at < 12e4) return say(200, last, 15); say(503, { error }, 15);
}
