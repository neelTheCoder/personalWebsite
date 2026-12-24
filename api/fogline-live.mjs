// GET /fogline/api/live on Vercel: live delays and positions for every train, one shared answer for all visitors.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createHash } from 'node:crypto';
import { decodeFeed } from './_fogline/gtfsrt.mjs'; import { Matcher } from './_fogline/match.mjs'; import { assemble } from './_fogline/assemble.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), read = f => JSON.parse(fs.readFileSync(path.join(here, f), 'utf8'));
const KEY = (process.env.FIVE11_KEY || '').trim(), pass = createHash('sha256').update('fogline' + KEY).digest('hex').slice(0, 24);
let match; const kept = {};
const bart = async p => { const r = await fetch(`https://api.bart.gov/gtfsrt/${p}.aspx`, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return { at: Date.now(), data: decodeFeed(Buffer.from(await r.arrayBuffer())) }; };
const five11 = (host, id) => async () => { const r = await fetch(`https://${host}/fogline/api/feed/${id}`, { headers: { 'x-fogline': pass }, signal: AbortSignal.timeout(9000) }), d = r.ok && await r.json(); if (!d?.data) throw new Error(d?.error || `HTTP ${r.status}`); return d; };
async function get(id, every, keep, load) {
  const k = kept[id] ||= {}; if (!k.tried || Date.now() - k.tried > every) { k.tried = Date.now(); try { k.v = await load(); k.err = null; } catch (e) { k.err = e.name === 'TimeoutError' ? 'timed out' : e.message; } }
  return k.v && Date.now() - k.v.at < keep ? k.v : null;
}
export default async function handler(req, res) {
  match ||= new Matcher(read('../fogline/data/network.json'), read('../fogline/data/buses.json'), read('_fogline/ids.json'));
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers.host, L = [['bart-trips', 15e3, 12e4, () => bart('tripupdate')], ['bart-alerts', 12e4, 9e5, () => bart('alerts')]];
  if (KEY) L.push(['511-vehicles', 3e4, 6e5, five11(host, 'vehicles')], ['511-trips', 6e4, 9e5, five11(host, 'trips')], ['511-alerts', 3e5, 36e5, five11(host, 'alerts')]);
  const G = Object.fromEntries(await Promise.all(L.map(async ([id, ...a]) => [id, await get(id, ...a)]))), { stat, ...out } = assemble(match, id => G[id] || null);
  if (/[?&]health/.test(req.url)) { res.setHeader('cache-control', 'no-store'); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ key: !!KEY, matched: stat, feeds: L.map(([id]) => ({ id, ok: !!G[id], at: G[id]?.at || null, error: kept[id].err || undefined })) }, null, 1)); }
  res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'public, max-age=0, must-revalidate'); res.setHeader('vercel-cdn-cache-control', 'max-age=15, stale-while-revalidate=30'); res.end(JSON.stringify(out));
}
