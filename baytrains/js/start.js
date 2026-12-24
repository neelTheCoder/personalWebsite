// Runs before everything else. It starts the first downloads and the worker straight away, while the browser is still
// reading the main script, and picks day or night colours so the page never flashes.
(() => {
  const v = (document.currentScript.src.match(/\?.*/) || [''])[0], jobs = new Map(), crew = []; let n = 0;
  const wait = ms => new Promise(ok => setTimeout(ok, ms)), get = async (f, tries = 3) => { try { const r = await fetch(f + v); if (!r.ok) throw new Error(`${f} ${r.status}`); return r; } catch (e) { if (tries < 2) throw e; await wait(tries > 2 ? 500 : 1500); return get(f, tries - 1); } }, file = f => get(f).then(r => r.arrayBuffer());
  const here = () => { crew.length = 0; for (const j of jobs.values()) j(); jobs.clear(); };                     // no worker: do the waiting jobs on the page
  const hire = () => { try { const w = new Worker('js/tiles.js' + v, { type: 'module' }); w.jobs = 0; w.onerror = here; w.onmessage = ({ data }) => { w.jobs--; jobs.get(data.id)?.(data); }; crew.push(w); } catch { /* handled below */ } };
  hire(); const more = Math.min(3, (navigator.hardwareConcurrency || 4) >> 1) - 1;                              // the first one opens the map; the others join for the city
  const work = m => new Promise((ok, no) => {
    const id = ++n, late = setTimeout(() => jobs.get(id)?.(), 9000), self = d => { clearTimeout(late); jobs.delete(id); if (d?.r) ok(d.r); else import('./tiles.js' + v).then(t => t.build(m)).then(ok, no); };
    if (!crew.length) return self(); if (m.kind !== 'region' && crew.length <= more) hire(); const w = crew.reduce((a, b) => b.jobs < a.jobs ? b : a); jobs.set(id, self); w.jobs++; w.postMessage({ ...m, id });
  });
  const net = get('data/network.json').then(r => r.json()), region = file('data/region0.json').then(buf => work({ kind: 'region', buf })); net.catch(() => {}); region.catch(() => {});
  // The city's first tiles, while the page is still setting itself up. app.js picks them up from here.
  const early = new Map(); Promise.all([net, region]).then(() => { for (const f of ['0_-1', '-1_-1', '0_-1.b', '-1_-1.b']) { const u = `data/tiles/${f}.json`; if (!early.has(u)) { const p = file(u); p.catch(() => early.delete(u)); early.set(u, p); } } }, () => {});
  window.baytrains = { get, file, work, net, region, early };
  addEventListener('error', e => { if (/WebGL/i.test(e.message)) document.getElementById('loadmsg').textContent = 'This map needs WebGL, which is turned off or missing in this browser.'; });
  // Night runs from about sunset to sunrise in San Francisco; the map takes over with the exact light once it is up.
  const p = {}; for (const x of new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' }).formatToParts(new Date())) p[x.type] = +x.value;
  const day = (p.month - 1) * 30.4 + p.day, h = p.hour + p.minute / 60, noon = p.month > 3 && p.month < 11 ? 13.2 : 12.2, half = 6.05 - 1.3 * Math.cos((day + 10) / 365 * 2 * Math.PI);
  document.documentElement.dataset.mode = Math.abs(h - noon) < half ? 'day' : 'night';
})();
