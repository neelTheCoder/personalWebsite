// Where rider reports live on Vercel: its Runtime Cache, which every copy of the function in the region shares. It needs no setup or key,
// and forgets an entry when its time is up. If it's missing, each copy keeps its own list.
import { createHash } from 'node:crypto'; import { memory } from './reports.mjs';
const own = memory(), name = k => createHash('sha256').update(k).digest('hex');
export function store() { const c = globalThis[Symbol.for('@vercel/request-context')]?.get?.()?.cache; return c ? { shared: true, get: k => c.get(name(k)), set: (k, v, ttl) => c.set(name(k), v, { ttl, name: k.split(':').slice(0, 2).join(':') }) } : own; }
/** An unreadable tag for the sender that changes every day. The address itself is never stored. */
export const tag = (req, salt) => createHash('sha256').update([salt, new Date().toISOString().slice(0, 10), String(req.headers['x-real-ip'] || req.headers['x-forwarded-for'] || '').split(',')[0].trim()].join('|')).digest('hex').slice(0, 20);
