// GET /api/live on Vercel: live delays and positions for every train, one shared answer for all visitors.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import { createHash } from 'node:crypto';
import { decodeFeed } from './_lib/gtfsrt.mjs'; import { Matcher } from './_lib/match.mjs'; import { assemble, unpack } from './_lib/assemble.mjs';
import { BART, lengths, lifts } from './_lib/bart.mjs'; import { standing } from './_lib/reports.mjs'; import { store } from './_lib/store.mjs';
const here = path.dirname(fileURLToPath(import.meta.url)), read = f => JSON.parse(fs.readFileSync(path.join(here, f), 'utf8'));
const KEY = (process.env.FIVE11_KEY || '').trim(), pass = createHash('sha256').update('baytrains' + KEY).digest('hex').slice(0, 24);
let match; const kept = {};
const bart = async p => { const r = await fetch(`https://api.bart.gov/gtfsrt/${p}.aspx`, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return { at: Date.now(), data: decodeFeed(Buffer.from(await r.arrayBuffer())) }; };
const old = (url, take) => async () => { const r = await fetch(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return { at: Date.now(), data: take(await r.json()) }; };
const five11 = (host, id) => async () => { const r = await fetch(`https://${host}/api/feed?id=${id}`, { headers: { 'x-baytrains': pass }, signal: AbortSignal.timeout(45e3) }), d = r.ok && await r.json(); if (!d?.data) throw new Error(d?.error || `HTTP ${r.status}`); return { at: d.at, data: unpack(d.data) }; };
// The predictions feed can take 511 ten seconds or more, so a slow feed finishes in the background and joins the next answer.
const background = p => globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.waitUntil?.(p);
async function get(id, every, keep, load) {
  const k = kept[id] ||= {};
  if (!k.busy && (!k.tried || Date.now() - k.tried > every)) { k.tried = Date.now(); k.busy = load().then(v => { k.v = v; k.err = null; }, e => { k.err = e.name === 'TimeoutError' ? 'timed out' : e.message; }).finally(() => { k.busy = null; }); background(k.busy); }
  const good = () => k.v && Date.now() - k.v.at < keep; if (k.busy) await Promise.race([k.busy, new Promise(r => setTimeout(r, good() ? 1200 : 4000))]); return good() ? k.v : null;
}
export default async function handler(req, res) {
  match ||= new Matcher(read('../data/network.json'), read('../data/buses.json'), read('_lib/ids.json'));
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL || req.headers.host, L = [['bart-trips', 15e3, 12e4, () => bart('tripupdate')], ['bart-alerts', 12e4, 9e5, () => bart('alerts')], ['bart-lengths', 6e4, 3e5, old(BART.lengths, lengths)], ['bart-lifts', 3e5, 36e5, old(BART.lifts, lifts)]];
  if (KEY) L.push(['511-vehicles', 3e4, 6e5, five11(host, 'vehicles')], ['511-trips', 6e4, 9e5, five11(host, 'trips')], ['511-alerts', 3e5, 36e5, five11(host, 'alerts')]);
  const G = Object.fromEntries(await Promise.all(L.map(async ([id, ...a]) => [id, await get(id, ...a)]))), { stat, ...out } = assemble(match, id => G[id] || null), S = store(); out.reports = await standing(S).catch(() => []);
  if (/[?&]health/.test(req.url)) { res.setHeader('cache-control', 'no-store'); res.setHeader('content-type', 'application/json'); return res.end(JSON.stringify({ key: !!KEY, matched: stat, found: { cars: Object.keys(out.cars).length, full: Object.values(out.full).reduce((o, v) => { o[v] = (o[v] || 0) + 1; return o; }, {}), lifts: out.lifts?.length ?? null }, reports: { count: out.reports.length, shared: !!S.shared }, feeds: L.map(([id]) => ({ id, who: G[id]?.data?.who, boats: G[id]?.data?.boats, sample: G[id]?.data?.sample, ok: !!G[id], at: G[id]?.at || null, waiting: !!kept[id].busy || undefined, error: kept[id].err || undefined })) }, null, 1)); }
  res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'public, max-age=0, must-revalidate'); res.setHeader('vercel-cdn-cache-control', 'max-age=15, stale-while-revalidate=30'); res.end(JSON.stringify(out));
}
