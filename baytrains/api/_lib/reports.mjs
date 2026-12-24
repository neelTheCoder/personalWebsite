// What riders report from a train or a station. The page and the server share this file.
// A report is one of a fixed list of choices, never free text, so nobody can name or describe a person. Reports clear on their own.

/** For each kind: what riders read on a train and at a station (a missing one isn't offered there), and how many minutes it lasts.
    The ones marked `safe` are about safety: they say what is happening, never who. */
export const KINDS = {
  packed: { t: 'Packed', s: 'Crowded platform', mins: 30 },
  stuck: { t: 'Not moving', mins: 20 },
  hot: { t: 'Too hot', mins: 60 },
  cold: { t: 'Too cold', mins: 60 },
  dirty: { t: 'Dirty car', mins: 90 },
  bikes: { t: 'No room for bikes', mins: 30 },
  lift: { s: 'Elevator out', mins: 240 },
  escalator: { s: 'Escalator out', mins: 240 },
  gates: { s: 'Gates or ticket machines out', mins: 120 },
  closed: { s: 'Entrance closed', mins: 240 },
  harass: { t: 'Harassment', s: 'Harassment', mins: 30, safe: 1 },
  fight: { t: 'Fight or threats', s: 'Fight or threats', mins: 30, safe: 1 },
  smoke: { t: 'Smoking', s: 'Smoking', mins: 30, safe: 1 },
  help: { t: 'Police or medical', s: 'Police or medical', mins: 40, safe: 1 },
};
const KEY = 'baytrains:reports', MAX = 300, PER = 6, WINDOW = 15 * 6e4;                    // one rider can send six in fifteen minutes
const fresh = (r, now) => KINDS[r.kind] && now - r.last < KINDS[r.kind].mins * 6e4;

/** Reports still standing, the latest first: [{ on, kind, n, first, last }]. `on` is "t:<trip>" or "s:<agency>|<station>". */
export async function standing(store, now = Date.now()) { return ((await store.get(KEY)) || []).filter(r => fresh(r, now)).sort((a, b) => b.last - a.last); }

/** Add a report, back one up, or say it's over (`gone`). `who` is an unreadable tag for the sender, used only to stop one person voting twice. */
export async function report(store, who, b, now = Date.now()) {
  const kind = Object.hasOwn(KINDS, b?.kind) && KINDS[b.kind], on = b?.on; if (!kind || typeof on !== 'string' || !/^[ts]:[\w |&/.,()'’–-]{1,80}$/.test(on) || !kind[on[0]]) return { status: 400, error: 'That can’t be reported.' };
  const mine = ((await store.get('baytrains:by:' + who)) || []).filter(q => now - q.at < 4 * 36e5), id = `${on} ${b.kind}`, before = mine.find(q => q.id === id && now - q.at < kind.mins * 6e4); let L = await standing(store, now); const r = L.find(q => q.on === on && q.kind === b.kind);
  if (mine.filter(q => now - q.at < WINDOW).length >= PER) return { status: 429, error: 'That’s a lot of reports. Try again in a few minutes.' };
  if (b.gone) { if (!r || before?.gone) return { status: 200, reports: L }; r.n -= before ? 1 : r.n > 2 ? 2 : 1; if (r.n < 1) L = L.filter(q => q !== r); }                      // someone there now outweighs an older report
  else if (before && !before.gone && r) return { status: 200, reports: L };
  else if (r) { r.n++; r.last = now; } else L = [{ on, kind: b.kind, n: 1, first: now, last: now }, ...L].slice(0, MAX);
  await Promise.all([store.set(KEY, L, 4 * 3600), store.set('baytrains:by:' + who, [...mine.filter(q => q.id !== id), { id, at: now, gone: !!b.gone }], 4 * 3600)]); return { status: 200, reports: L };
}

/** A store in this process's memory, for a server that runs one copy, and for tests. */
export function memory() { const m = new Map(); return { get: async k => { const v = m.get(k); if (!v || v.until < Date.now()) { m.delete(k); return null; } return structuredClone(v.value); }, set: async (k, value, ttl) => { if (m.size > 5000) for (const [q, v] of m) if (v.until < Date.now()) m.delete(q); m.set(k, { value: structuredClone(value), until: Date.now() + ttl * 1000 }); } }; }
