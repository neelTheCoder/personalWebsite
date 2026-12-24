// POST /api/report on Vercel: { on, kind, gone? }. Answers with every report still standing.
import { report } from './_lib/reports.mjs'; import { store, tag } from './_lib/store.mjs';
export default async function handler(req, res) {
  const say = (code, o) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.setHeader('cache-control', 'no-store'); res.end(JSON.stringify(o)); };
  if (req.method !== 'POST') return say(405, { error: 'Send a report with POST.' }); const site = req.headers['sec-fetch-site']; if (site && site !== 'same-origin') return say(403, { error: 'Reports come only from this site.' });
  try { const b = typeof req.body === 'string' ? JSON.parse(req.body) : req.body, { status, ...o } = await report(store(), tag(req, process.env.FIVE11_KEY || 'baytrains'), b); return say(status, o); } catch { return say(400, { error: 'That report couldn’t be read.' }); }
}
