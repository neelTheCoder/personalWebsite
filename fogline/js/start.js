// Runs before everything else. It starts the first downloads and the worker straight away, while the browser is still
// reading the main script, and picks day or night colours so the page never flashes.
(() => {
  const v = (document.currentScript.src.match(/\?.*/) || [''])[0], jobs = new Map(); let n = 0, worker = null;
  const get = async f => { const r = await fetch(f + v); if (!r.ok) throw new Error(`${f} ${r.status}`); return r; }, file = f => get(f).then(r => r.arrayBuffer());
  const here = () => { worker = null; for (const j of jobs.values()) j(); jobs.clear(); };                       // no worker: do the waiting jobs on the page
  try { worker = new Worker('js/tiles.js' + v, { type: 'module' }); worker.onerror = here; worker.onmessage = ({ data }) => jobs.get(data.id)?.(data); } catch { /* handled below */ }
  const work = m => new Promise((ok, no) => {
    const id = ++n, late = setTimeout(() => jobs.get(id)?.(), 9000), self = d => { clearTimeout(late); jobs.delete(id); if (d?.r) ok(d.r); else import('./tiles.js' + v).then(t => t.build(m)).then(ok, no); };
    if (!worker) return self(); jobs.set(id, self); worker.postMessage({ ...m, id });
  });
  const net = get('data/network.json').then(r => r.json()), region = file('data/region0.json').then(buf => work({ kind: 'region', buf })); net.catch(() => {}); region.catch(() => {});
  window.fogline = { get, file, work, net, region };
  addEventListener('error', e => { if (/WebGL/i.test(e.message)) document.getElementById('loadmsg').textContent = 'This map needs WebGL, which is turned off or missing in this browser.'; });
  // Night runs from about sunset to sunrise in San Francisco; the map takes over with the exact light once it is up.
  const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date())) p[x.type] = +x.value;
  const day = (p.month - 1) * 30.4 + p.day, h = p.hour + p.minute / 60, noon = p.month > 3 && p.month < 11 ? 13.2 : 12.2, half = 6.05 - 1.3 * Math.cos((day + 10) / 365 * 2 * Math.PI);
  document.documentElement.dataset.mode = Math.abs(h - noon) < half ? 'day' : 'night';
})();
