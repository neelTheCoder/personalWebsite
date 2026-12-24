import * as THREE from '../vendor/three.js?v=a15345efa7';
import { pacific, addDays, weekday, decode, buildDay, along, snap } from './sim.js?v=a15345efa7';
import { Graph, plan, lastTrip, fare, scan, connections, walkTime, WALK, DETOUR } from './plan.js?v=a15345efa7';
import { World, EX, cap } from './world.js?v=a15345efa7';
import { place, queue } from './rails.js?v=a15345efa7';
import { heading, kindOfAlert, alertText, behind, gaps, gapWords, summary } from './status.js?v=a15345efa7';
import { PLACES, CITIES, HOODS } from './places.js?v=a15345efa7';

const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('fogline.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('fogline.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const phone = () => innerWidth <= 820, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const world = new World($('map'), innerWidth <= 820 || /Mobi/.test(navigator.userAgent)); world.calm = calm;
const { get, file, work, net: netFile, region } = window.fogline, json = f => get(f).then(r => r.json());        // from start.js, which began the downloads
const yaw0 = world.view.yaw;
const S = { live: true, rate: 1, epoch: Date.now(), base: 0, day: [], bday: [], sys: 'BART', all: false, on: { bus: store.get('bus', false) }, only: null, view: { k: 'home' }, hist: [], follow: null, saved: store.get('saved', []), home: store.get('home', null), feed: null, trail: null };
let net, buses, graph, graphB, idx, idxB, corners;

// ---------- time
const hm = s => { s = Math.floor(((s % 86400) + 86400) % 86400 / 60); const h = Math.floor(s / 60); return `${h % 12 || 12}:${String(s % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };
const short = s => hm(s).replace(' ', '').toLowerCase().replace('m', '');
const mins = s => Math.max(0, Math.floor(s / 60)), dur = s => { const m = Math.round(s / 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr ${m % 60 ? m % 60 + ' min' : ''}`.trim(); };
const dayName = ymd => new Date(Date.UTC((ymd / 1e4) | 0, ((ymd / 100) | 0) % 100 - 1, ymd % 100)).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const epochOf = (ymd, sec) => { let e = Date.UTC((ymd / 1e4) | 0, ((ymd / 100) | 0) % 100 - 1, ymd % 100) + 8 * 36e5 + sec * 1000; for (let i = 0; i < 2; i++) { const p = pacific(e), d = (Date.UTC((p.ymd / 1e4) | 0, ((p.ymd / 100) | 0) % 100 - 1, p.ymd % 100) - Date.UTC((ymd / 1e4) | 0, ((ymd / 100) | 0) % 100 - 1, ymd % 100)) / 1000 + p.sec - sec; e -= d * 1000; } return e; };
/** S.base is the service day (it starts at 3 AM); S.t is seconds after its midnight, 3h to 27h. */
function setClock(e) {
  S.epoch = e; const p = pacific(e); let ymd = p.ymd, t = p.sec; if (t < 10800) { ymd = addDays(ymd, -1); t += 86400; }
  S.t = t; S.ymd = p.ymd; if (ymd !== S.base) { S.base = ymd; loadDay(); }
}
function loadDay() {
  if (!net) return; const old = new Map(S.day.map(t => [t.key, t]));
  S.day = buildDay(net, S.base); S.bday = buses ? buildDay(buses, S.base, 'b') : []; S.byKey = new Map([...S.day, ...S.bday].map(t => [t.key, t]));
  idx = index(net, S.day); idxB = buses ? index(buses, S.bday) : null; if (S.feed) applyLive(); histogram();
  if (S.follow && !S.byKey.get(S.follow.key)) S.follow = null; else if (S.follow) S.follow = S.byKey.get(S.follow.key);
}
function index(n, trips) { const o = n.stations.map(() => []); for (const t of trips) for (let j = 0; j < t.n; j++) o[t.station(j)].push([t, j]); return o; }
const all = () => S.on.bus || S.view.k === 'plan' ? S.day.concat(S.bday) : S.day;

// ---------- which system is on the map
const HOME = { BART: 'Embarcadero', Caltrain: 'San Francisco', Muni: 'Powell' };
const wide = () => S.all || S.view.k === 'plan' || S.view.k === 'reach' || !!S.view.trip, shows = a => a === S.sys || wide();
const VIEW = { BART: () => phone() ? { x: 500, z: -1500, dist: 4300, pitch: .74, yaw: yaw0 } : { x: 100, z: -1300, dist: 4700, pitch: .74, yaw: yaw0 }, Muni: () => ({ x: -1500, z: 500, dist: phone() ? 8600 : 7600, pitch: .82, yaw: yaw0 }), Caltrain: () => phone() ? { x: 8200, z: 15600, dist: 50000, pitch: .9, yaw: .7 } : { x: 21000, z: 21500, dist: 62000, pitch: .95, yaw: .1 } };
function setSys(a, move) { const was = S.sys; S.sys = a; if (was !== a) S.only = null; cars(was !== a); if (move) { Object.assign(world.goal, VIEW[a]()); restYaw = world.goal.yaw; } }
let restYaw = yaw0;
function cars(roll) { for (const b of $('cars').children) { const on = b.dataset.do === 'sys:' + S.sys; b.setAttribute('aria-pressed', on); b.classList.toggle('roll', on && !!roll); } }

// ---------- small pieces of markup
const CODE = { BRed: 'R', BYellow: 'Y', BGreen: 'G', BBlue: 'B', BOrange: 'O', BOAK: 'OAK', CLocal: 'Local', CLimited: 'Limited', CExpress: 'Express', 'CSouth County': 'South Co.' };
const code = r => CODE[r.id] || r.s;
const bul = (r, s = '') => `<span class="b ${r.a === 'BART' ? 'sq' : r.a === 'Caltrain' ? 'ct' : ''} ${s}" style="--c:${r.c};--t:${r.t}">${esc(code(r))}</span>`;
const headsign = t => t.route.a === 'BART' ? S.names(t) : (t.pat.h || '').replace(/`/g, '’').replace(/\s*\+\s*/g, ' & ').replace(/ Station$/, '');
S.names = t => t.net.stations[t.station(t.n - 1)].n.replace(/ \/ .*$/, '').replace('San Francisco International Airport', 'SFO Airport').replace('Oakland International Airport', 'OAK Airport');
const nice = s => s.a === 'Caltrain' && s.n === 'San Francisco' ? 'San Francisco 4th & King' : s.n;
const agencyOf = s => s.a === 'Muni' ? 'Muni' : s.a;
const toast = m => { const e = $('toast'); e.textContent = m; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 3800); };
const routesAt = (n, i) => { n._ra ||= (() => { const m = n.stations.map(() => new Set()); for (const p of n.patterns) for (const s of p.s) m[n.stops[s]].add(p.route); return m.map(s => [...s]); })(); return n._ra[i]; };

// ---------- panel
function go(v, push = true) { if (!$('hits').hidden) { $('hits').hidden = $('qx').hidden = true; $('q').value = ''; $('q').blur(); } if (push) S.hist.push(S.view); if (S.hist.length > 20) S.hist.shift(); S.view = v; S.pick = null; paint(true); }
function back() {
  const was = S.view; if (S.pick && was.k !== 'home') { S.pick = null; $('q').value = ''; hide(); if (was.k !== 'plan' || was.from || was.to) return paint(true); }
  S.pick = null; S.view = S.hist.pop() || { k: 'home' }; if (S.view.k !== 'train') S.follow = null; if (was.k === 'menu' || S.view.k === 'home') { S.only = null; }
  paint(true); if (was.k === 'time' && S.view.k === 'plan') { S.view.at = S.live ? null : S.t; solve(); }
}
function home() { if (S.view.k === 'home' && !S.pick) { S.only = null; return paint(true); } S.hist = []; S.follow = null; S.only = null; S.pick = null; S.view = { k: 'home' }; paint(true); }
let last = '', lastH = '';
function paint(fresh) {
  const v = S.view, h = VIEWS[v.k](v), hd = v.k === 'home' && !S.pick ? '' : head(S.pick ? { k: 'pick' } : v);
  if (hd !== lastH || fresh) lastH = $('head1').innerHTML = hd;
  if (h !== last || fresh) { const p = $('body'), sc = $('scroll'), y = sc.scrollTop, f = document.activeElement?.closest?.('#body') && document.activeElement.dataset.do; last = p.innerHTML = h; sc.scrollTop = fresh ? 0 : y; if (f) p.querySelector(`[data-do="${CSS.escape(f)}"]`)?.focus({ preventScroll: true }); }
  if (!fresh) return; const searching = !$('hits').hidden;
  $('cars').hidden = searching || v.k !== 'home' || !!S.pick; $('find').hidden = !(v.k === 'home' || S.pick); $('body').hidden = searching; $('time').hidden = searching || !(v.k === 'time' || v.k === 'reach'); $('speed').hidden = v.k !== 'time' || !!v.trip; $('dates').hidden = v.k !== 'time'; marks(); rest();
}
const ICON = { back: '<path d="m14.5 5-7 7 7 7"/>', star: '<path d="m12 4 2.4 5.1 5.6.7-4.1 3.8 1.1 5.5L12 16.4l-5 2.7 1.1-5.5L4 9.8l5.6-.7z"/>', swap: '<path d="M8 5v13m-3.5-3.5L8 18l3.5-3.5M16 19V6m-3.5 3.5L16 6l3.5 3.5"/>' }, svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
function head(v) {
  const t = v.k === 'train' && S.byKey.get(v.key), st = v.k === 'station' && v.n.stations[v.i];
  const title = { pick: () => S.pick === 'from' ? 'Where from?' : S.pick === 'reach' ? 'Starting from?' : S.pick === 'home' ? 'Where’s home?' : 'Where to?', station: () => esc(nice(st)), train: () => t ? bul(t.route) + `<span>${esc(headsign(t))}</span>` : 'Finished', place: () => esc(v.p.n), plan: () => 'Directions', reach: () => 'How far can I get?', night: () => 'Last train home', alerts: () => 'Service status', about: () => 'About', menu: () => 'Map', time: () => v.trip ? 'When?' : 'Another time' }[v.k]();
  return `<div class="hd"><button data-do="back" aria-label="Back">${svg('back')}</button><h1>${title}</h1>${st && v.n === net ? `<button class="star" data-do="save:${v.i}" aria-pressed="${isSaved(st)}" aria-label="${isSaved(st) ? 'Remove from home' : 'Keep on home'}">${svg('star')}</button>` : ''}</div>`;
}
function departures(n, i, max = 3) {
  const list = (n === net ? idx : idxB)[i], G = new Map();
  for (const [t, j] of list) { if (t.gone || j === t.n - 1) continue; const d = t.dep(j); const k = t.route.id + '|' + (t.route.a === 'Caltrain' ? t.pat.d : t.route.a === 'BART' ? S.names(t) : t.pat.d); let g = G.get(k); if (!g) G.set(k, g = { r: t.route, dir: t.pat.d, next: [], last: null }); if (d >= S.t - 20) g.next.push([d, t, j]); if (d < 27.5 * 3600 && (!g.last || d > g.last[0])) g.last = [d, t, j]; }
  let out = [...G.values()].filter(g => g.next.length && Math.min(...g.next.map(q => q[0])) < S.t + 9000); for (const g of out) { g.next.sort((a, b) => a[0] - b[0]); }
  if (n.stations[i].a === 'Caltrain') { const m = new Map(); for (const g of out) { let e = m.get(g.dir); if (!e) m.set(g.dir, e = { r: g.r, dir: g.dir, next: [], last: g.last, cal: 1 }); e.next.push(...g.next); if (g.last && g.last[0] > e.last[0]) e.last = g.last; } out = [...m.values()]; for (const g of out) g.next.sort((a, b) => a[0] - b[0]); }
  return out.sort((a, b) => a.dir - b.dir || a.next[0][0] - b.next[0][0]).map(g => ({ ...g, next: g.next.slice(0, max) }));
}
/** Departures split by direction, the soonest direction first. */
const ways = (n, i, max) => { const m = new Map(); for (const g of departures(n, i, max).sort((a, b) => a.next[0][0] - b.next[0][0])) { const w = heading(g.next[0][1], g.next[0][2]); (m.get(w) || m.set(w, []).get(w)).push(g); } return [...m].sort((a, b) => a[0] < b[0] ? -1 : 1); };
const lateTag = (t, j) => !t.dl ? '' : behind(t, j) > 90 ? `<span class="late">${Math.round(behind(t, j) / 60)} min late</span>` : t.live && t.dl[j] <= 90 ? 'on time' : '';
const when = d => d - S.t < 45 ? '<b>Now</b>' : d - S.t > 5400 ? `<b>${short(d)}</b>` : `<b>${Math.max(1, mins(d - S.t))}</b> min`;
const depRow = (g, full) => { const [d, t, j] = g.next[0], late = behind(t, j) > 90, sub = full ? [late && lateTag(t, j), d === g.last[0] ? 'last one tonight' : g.last[0] - S.t < 7200 && `last ${hm(g.last[0])}`].filter(Boolean).join(', ') : ''; return `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span>${sub ? `<small>${sub}</small>` : ''}</span><span class="m">${when(d)}${t.route.a === 'Caltrain' ? '' : `<i>${g.next[1] ? mins(g.next[1][0] - S.t) : ''}</i>`}</span></button>`; };
const calRows = g => g.next.map(([d, t, j]) => `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>Train ${esc(t.no)}${behind(t, j) > 90 ? ', ' + lateTag(t, j) : ''}${d === g.last[0] ? ', last one tonight' : ''}</small></span><span class="m">${d - S.t < 3600 ? when(d) : `<b>${short(d)}</b>`}</span></button>`).join('');
const isLive = a => S.live && S.feed?.feeds?.[a]?.ok, srcLine = A => { const on = A.filter(isLive); return `<p class="src ${on.length ? 'on' : ''}">${on.length === A.length ? 'Live' : on.length ? `Live for ${on.join(' and ')}, timetable for the rest` : S.live ? 'Timetable, not live' : 'Timetable'}</p>`; };
const here = () => {
  if (S.here) return graph.near(S.here.x, S.here.z, 90000).filter(q => q.n.a === S.sys).filter((q, i, L) => L.findIndex(p => p.n.n === q.n.n) === i).slice(0, 2).map(q => ({ i: q.n.i, d: q.d }));
  const mine = S.saved.map(k => k.split('|')).filter(([a]) => a === S.sys); return (mine.length ? mine : [[S.sys, HOME[S.sys]]]).map(([a, m]) => ({ i: net.stations.findIndex(s => s.a === a && s.n === m) })).filter(q => q.i >= 0);
};
const isSaved = s => S.saved.includes(s.a + '|' + s.n);
function sourceNote() {
  const F = S.day.notes || {}; if (S.feed && S.live) { const off = Object.entries(S.feed.feeds || {}).filter(([, v]) => !v.ok).map(([k]) => k); return off.length ? `Live, except ${off.join(' and ')}, which ${off.length > 1 ? 'run' : 'runs'} on the timetable right now.` : 'Live from BART and 511.org.'; }
  const old = Object.entries(F).filter(([, v]) => v.lapsed).map(([k, v]) => `${k} from ${dayName(v.use)}, ${String(v.use).slice(0, 4)}`);
  return 'Trains here are placed by timetable, not live positions.' + (old.length ? ` The newest timetables here have expired, so it repeats ${old.join('; ')}.` : '');
}
const railId = new Set(), notices = () => { if (!railId.size) for (const r of net.routes) railId.add(r.id); return (S.feed?.alerts || []).filter(a => a.agency === S.sys && (a.agency !== 'Muni' || S.on.bus || !a.r?.length && !/^\W*\d/.test(a.title) || a.r?.some(r => railId.has(r)))).map(a => ({ ...a, k: kindOfAlert(a), w: alertText(a) })).filter(a => a.k !== 'info' && a.w[0]); };
/** BART and Caltrain trains out on the line that are at least 8 minutes behind, worst first. Muni's lines are judged by their gaps. */
const lateNow = () => S.sys === 'Muni' ? [] : [...S.byKey.values()].filter(t => t.dl && t.live && !t.gone && t.route.a === S.sys).map(t => { const p = t.at(S.t, {}), j = p ? p.next ?? p.stop : 0; return [t, p ? t.dl[j] : 0, j]; }).filter(q => q[1] >= 480 && q[1] < 7200).sort((a, b) => b[1] - a[1]);
const gapsNow = () => S.sys === 'Muni' ? gaps(S.day, idx, S.t) : [];
/** One line on the home screen, only when something is stopped or late right now. */
function banner() {
  if (!S.live || !S.feed) return ''; const A = notices(), a = A.find(q => q.k === 'stopped') || A.find(q => q.k === 'delay'), n = A.filter(q => q.k === 'stopped' || q.k === 'delay').length, L = a ? [] : lateNow(), G = a ? [] : gapsNow().filter(g => g.gap >= 1500); if (!a && L.length < 3 && !G.length) return '';
  return `<button class="note ${a ? a.k : 'delay'} line" data-do="alerts"><b>${a ? esc(a.w[0]) : G.length ? gapWords(G, code) : `${L.length} trains running late`}</b>${n > 1 ? `<i>+${n - 1}</i>` : ''}<span aria-hidden="true">›</span></button>`;
}
// ---------- the last train home
const homeOf = () => { const h = S.home; if (!h) return null; if (h.st) { const [a, m] = h.st.split('|'), i = net.stations.findIndex(s => s.a === a && s.n === m); if (i >= 0) return { ...nodeOf('r' + i), n: h.n }; } return h; };
const startOf = () => { if (S.here) return S.here; const q = here()[0]; return q ? nodeOf('r' + q.i) : null; };
/** Tonight's last trip home by train, worked out again every half minute: null without a home, `near` when you're there,
    `none` when there's no train tonight or it has gone. */
function lastHome() {
  const to = homeOf(), from = to && startOf(); if (!from) return null; const k = [from.x | 0, from.z | 0, to.x | 0, to.z | 0, S.base, S.t / 30 | 0, S.feed?.ts].join(); if (S.lastK === k) return S.last;
  S.lastK = k; if (Math.hypot(from.x - to.x, from.z - to.z) < 1000) return S.last = { from, to, near: true };
  const j = lastTrip(graph, S.day, from, to, Math.max(S.t, 18 * 3600)) || (S.t < 18 * 3600 ? lastTrip(graph, S.day, from, to, S.t) : null); return S.last = j ? { from, to, j } : { from, to, none: true };
}
/** Muni's Owl buses are the only night buses in the timetables here, so they help only within San Francisco. */
const inSF = p => p.x > -9000 && p.x < 5700 && p.z > -7800 && p.z < 6900, owls = (L, t, go) => inSF(L.from) && inSF(L.to) ? `<button class="btn ${go} wide" data-do="owl">${t}</button>` : '<p class="mute" style="margin-top:10px">Night buses outside San Francisco aren’t in Fogline. <a href="https://511.org" target="_blank" rel="noopener">Try 511.org</a></p>';
const boardAt = j => { const l = j.legs.find(q => q.trip); return [l.trip.dep(l.from), nice(l.trip.net.stations[l.trip.station(l.from)]), j.legs[0].trip ? 0 : j.legs[0].walk]; };
/** The home screen's line for it, from three hours before. Without a home it offers to set one, until that's turned down. */
function lastLine() {
  if (S.t < 19 * 3600) return ''; if (!S.home) return S.t > 20 * 3600 && !store.get('nohome', false) ? '<button class="note line" data-do="night"><b>Know when your last train home leaves</b><span aria-hidden="true">›</span></button>' : '';
  const L = lastHome(); if (!L || L.near) return ''; if (L.none) return S.t > 22 * 3600 ? '<button class="note stopped" data-do="night"><b>No more trains home tonight</b><small>See what else runs ›</small></button>' : '';
  const left = L.j.depart - S.t, [d, n, w] = boardAt(L.j); if (left > 10800) return '';
  return `<button class="note ${left < 900 ? 'stopped' : left < 2700 ? 'delay' : 'night'}" data-do="night"><b>Last train home: ${hm(d)}</b><small>${w > 90 ? `${dur(w)} walk to ${esc(n)}. ` : `From ${esc(n)}. `}${left < 90 ? 'Leave now.' : `Leave in ${dur(left - 30)}.`}</small></button>`;
}
const VIEWS = {
  home() {
    const L = here(), A = [...new Set(L.map(q => net.stations[q.i].a))];
    return banner() + lastLine() + L.map(({ i, d }, k) => { const s = net.stations[i], W = ways(net, i, 6), each = k ? 1 : W.length > 1 ? 2 : 4; return `<section class="stop"><button data-do="station:r${i}"><b>${esc(nice(s))}</b>${d != null && d < 6000 ? `<small>${dur(Math.max(60, walkTime(d)))} walk</small>` : ''}</button>${W.length ? W.map(([w, g]) => `<h3>${w}</h3>` + (s.a === 'Caltrain' ? g.flatMap(q => q.next).sort((a, b) => a[0] - b[0]).map(q => [q]) : g.map(q => q.next)).slice(0, each).map(next => depRow({ next })).join('')).join('') : '<p class="mute">No more trains tonight</p>'}</section>`; }).join('') + `<div class="foot">${srcLine(A.length ? A : [S.sys])}${S.live && S.feed ? '<button data-do="alerts">Service status</button>' : ''}</div>`;
  },
  station({ n, i }) {
    const s = n.stations[i], G = ways(n, i, 3), id = (n === net ? 'r' : 'b') + i, near = (graphB || graph).near(s.x, s.z, 320).filter(q => !(q.n.net === n && q.n.i === i) && (q.n.net === net || S.on.bus)).slice(0, 3);
    return `${G.map(([w, L]) => `<h2>${w}</h2>` + L.map(g => s.a === 'Caltrain' ? calRows(g) : depRow(g, 1)).join('')).join('')}${G.length ? srcLine([s.a]) : '<p class="mute">Nothing more leaves here today.</p>'}
    <button class="btn go wide" data-do="to:${id}">Directions</button>
    ${near.length ? `<h2>Other stops nearby</h2>` + near.map(q => `<button class="dep" data-do="station:${q.n.net === net ? 'r' : 'b'}${q.n.i}"><span class="bs">${routesAt(q.n.net, q.n.i).slice(0, 3).map(r => bul(r, 's')).join('')}</span><span class="n">${esc(nice(q.n))}</span><span class="m sub">${q.n.a}</span></button>`).join('') : ''}`;
  },
  train({ key }) {
    const t = S.byKey.get(key); if (!t) return '<p>That train has finished its run.</p>';
    const p = t.at(S.t, {}), n = t.net, st = j => n.stations[t.station(j)]; let status, cur = -1;
    if (!p) status = S.t < t.start ? `Leaves ${esc(nice(st(0)))} at ${hm(t.start)}` : `Finished at ${hm(t.end)}`; else { cur = p.stop; status = p.held ? `At ${esc(nice(st(p.stop)))}` : `${esc(nice(st(p.next)))} in ${dur(Math.max(60, t.arr(p.next) - S.t))}`; }
    const how = t.live && S.live ? 'Live' : 'Timetable', late = lateTag(t, Math.max(0, cur)); let shown = 0; const rows = [];
    for (let j = Math.max(0, cur); j < t.n; j++) { const s = st(j), a = j ? t.arr(j) : t.dep(j), ch = (p || S.t < t.start) && shown < 3 ? changes(t, j).slice(0, 2) : []; if (ch.length) shown++; rows.push(`<li class="${j === cur ? 'here' : ''}"><time>${short(a)}</time><div><button class="st" data-do="station:${n === net ? 'r' : 'b'}${t.station(j)}">${esc(nice(s))}</button>${ch.map(c => `<button class="chg" data-do="train:${c.t.key}">${bul(c.t.route, 's')}<span><b>${esc(headsign(c.t))}</b> ${mins(c.d - a)} min later</span></button>`).join('')}</div></li>`); }
    return `<p style="font-weight:700;font-size:18px">${status}</p><p class="src ${how === 'Live' ? 'on' : ''}" style="margin-top:2px">${heading(t, Math.max(0, cur))}. ${how}${late ? ', ' + late : ''}${t.no ? `, train ${esc(t.no)}` : ''}</p>
    <button class="btn wide ${S.follow === t ? '' : 'go'}" data-do="follow">${S.follow === t ? 'Stop riding along' : 'Ride along'}</button><ol class="stops" style="--c:${t.route.c}">${rows.join('')}</ol>`;
  },
  place({ p }) { return `<p class="sub">${esc(p.area || 'San Francisco')}</p><button class="btn go wide" data-do="toP">Directions</button><h2>Closest stops</h2>` + graph.near(p.x, p.z, 2500).slice(0, 4).map(q => `<button class="dep" data-do="station:r${q.n.i}"><span class="bs">${routesAt(net, q.n.i).slice(0, 3).map(r => bul(r, 's')).join('')}</span><span class="n">${esc(nice(q.n))}</span><span class="m sub">${Math.max(1, Math.round(walkTime(q.d) / 60))} min walk</span></button>`).join(''); },
  plan(v) {
    const f = (k, l) => `<button class="field ${S.pick === k ? 'on' : ''}" data-do="pick:${k}"><span>${l}</span><b class="${v[k] ? '' : 'ask'}">${v[k] ? esc(v[k].n) : 'Choose a place'}</b></button>`;
    let h = `<div class="ends">${f('from', 'From')}${f('to', 'To')}<button class="sw2" data-do="swap" aria-label="Swap start and end">${svg('swap')}</button></div><div class="seg"><button data-do="when">${v.at == null && !v.by ? 'Leave now' : `${v.by ? 'Arrive by' : 'Leave at'} ${hm(v.at ?? S.t)}`}</button><button data-do="bus">${v.bus !== false ? 'Trains and buses' : 'Trains only'}</button></div>`;
    if (v.from && v.to && v.res) { const R = v.res;
      if (R.walk) h += `<p class="mute" style="margin-top:12px">Or walk the whole way in ${dur(R.walk)}.</p>`;
      if (!R.options.length) h += `<p style="margin-top:14px">No trip found ${v.by ? 'before' : 'in the four hours after'} ${hm(v.at ?? S.t)}. Try another time.</p>`;
      R.options.forEach((j, i) => { const F = fare(net, j), T = j.arrive - j.depart; h += `<button class="opt" data-do="opt:${i}" aria-expanded="${i === v.sel}"><div class="r"><b>${hm(j.depart).replace(/ [AP]M/, '')} to ${hm(j.arrive)}</b><span>${dur(T)}</span></div><div class="legs">${j.legs.filter(l => l.trip || l.walk > 45).map(l => l.trip ? `<i style="--c:${l.trip.route.c};--t:${l.trip.route.t};flex:${Math.max(4, (l.trip.arr(l.to) - l.trip.dep(l.from)) / T * 100)}">${esc(code(l.trip.route))}</i>` : `<i class="w" style="flex:${Math.max(3, l.walk / T * 100)}"></i>`).join('')}</div><small class="mute">${F.total ? '$' + (F.total / 100).toFixed(2) + ', ' : ''}${j.changes ? j.changes + (j.changes > 1 ? ' changes' : ' change') : 'no changes'}${j.slack < 180 ? ', <span class="warn">tight change</span>' : ''}</small></button>`; if (i === v.sel) h += steps(j, v, F); });
    }
    return h;
  },
  reach(v) { return `<p><b>${v.res.n} stations</b> within ${v.mins} minutes of <b>${esc(v.p.n)}</b>, walking included.</p><div class="seg" style="margin-bottom:14px">${[15, 30, 45, 60].map(m => `<button data-do="mins:${m}" aria-pressed="${m === v.mins}" style="flex:1">${m}</button>`).join('')}</div>`; },
  time(v) { return v.trip ? `<div class="seg"><button data-do="mode:leave" aria-pressed="${!v.trip.by}" style="flex:1">Leave at</button><button data-do="mode:by" aria-pressed="${!!v.trip.by}" style="flex:1">Arrive by</button></div>` : ''; },
  menu() {
    const sw = (k, l) => `<button class="row" data-do="layer:${k}" aria-pressed="${k === 'all' ? S.all : !!S.on.bus}"><span>${l}</span><span class="sw"></span></button>`, row = (d, l, v = '') => `<button class="row" data-do="${d}"><span>${l}</span><span>${v} ›</span></button>`, n = S.live && S.feed;
    const L = lineList(); return sw('all', 'Show all three systems') + sw('bus', 'Muni buses') + (L.length ? `<h2>Show one ${S.sys} line</h2><div class="pick" data-one="${!!S.only}">${L.map(r => `<button data-do="line:${r.id}" aria-pressed="${S.only === r.id}" aria-label="${esc(r.n)}">${bul(r)}</button>`).join('')}</div>` : '') + `<h2>More</h2>` + row('time', 'Another time', S.live ? '' : hm(S.t)) + row('night', 'Last train home') + row('reachfrom', 'How far can I get?') + (n ? row('alerts', 'Service status') : '') + row('flat', world.goal.pitch > 1.3 ? 'Tilt the map' : 'Flat map') + row('about', 'About');
  },
  alerts() {
    if (!S.live || !S.feed) return '<p>Service status needs live data, which isn’t available right now.</p>'; const A = notices(), of = k => A.filter(a => a.k === k), now = [...of('stopped'), ...of('delay')], late = lateNow(), G = gapsNow(), gone = (S.feed.cancelled || []).map(k => S.byKey.get(k)).filter(t => t && t.route.a === S.sys && (t.route.m !== 'bus' || S.on.bus) && t.end > S.t && t.start < S.t + 7200).sort((a, b) => a.start - b.start);
    const card = a => `<div class="note ${a.k}"><b>${esc(a.w[0])}</b>${a.w[1] ? `<small>${esc(a.w[1])}</small>` : ''}</div>`, sec = (h, L) => L.length ? `<h2>${h}</h2>${L.join('')}` : '';
    return `<div class="seg">${['BART', 'Caltrain', 'Muni'].map(q => `<button data-do="status:${q}" aria-pressed="${q === S.sys}">${q}</button>`).join('')}</div>` + sec('Right now', now.map(card)) + (([a, b]) => a ? `<p class="ok">${a}</p>${b ? `<p class="mute">${b}</p>` : ''}` : '')(summary(S.sys, { late: late.length, gap: G.length ? gapWords(G, code) : '', gone: gone.length, posted: now.length }))
      + sec('Long gaps', G.slice(0, 8).map(({ t, j, gap }) => `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>${heading(t, j)}, next at ${esc(nice(net.stations[t.station(j)]))}</small></span><span class="m late"><b>${Math.round(gap / 60)}</b> min gap</span></button>`))
      + sec('Running late', late.slice(0, 12).map(([t, d, j]) => `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>${heading(t, j)}</small></span><span class="m late"><b>${Math.round(d / 60)}</b> min late</span></button>`))
      + sec('Cancelled', gone.slice(0, 12).map(t => `<div class="dep">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>${heading(t)} from ${esc(nice(t.net.stations[t.station(0)]))}</small></span><span class="m"><b>${hm(t.start)}</b></span></div>`))
      + sec('Planned', of('planned').map(card)) + sec('Elevators', of('lift').map(card)) + sec('Stops moved or closed', of('stop').slice(0, 40).map(card)) + `<p class="mute" style="margin-top:14px">From ${S.sys === 'BART' ? 'BART' : '511.org'}. ${S.sys === 'Muni' ? 'A gap is the time since the last train on that line, worked out from live positions.' : 'Late trains are worked out from live predictions.'}</p>`;
  },
  night() {
    const L = lastHome(), h = S.home, mine = h ? `<h2>Home</h2><div class="mine"><b>${esc(h.n)}</b><button data-do="sethome">Change</button><button data-do="nohome">Remove</button></div><p class="mute">Saved only on this device.</p>` : '';
    if (!h) return `<p>Set your home, and from three hours before, the home screen will show when the last train that gets you there leaves.</p><button class="btn go wide" data-do="sethome">Set my home</button>${S.t > 20 * 3600 && !store.get('nohome', false) ? '<button class="btn wide" data-do="nohome">Don’t show this at night</button>' : ''}<p class="mute" style="margin-top:12px">Your home is saved only on this device.</p>`;
    if (!L || L.near) return `<p class="ok">You’re already close to home.</p>` + mine;
    if (L.none) return `<p class="ok">${S.t > 19 * 3600 ? 'No more trains get you home tonight.' : 'No trains get you there tonight.'}</p><p class="mute">From ${esc(L.from.n)}, with up to a 30-minute walk at each end.</p>${owls(L, 'See night buses', 'go')}` + mine;
    const { j } = L; return `<p class="ok big">Leave ${esc(L.from.n === 'My location' ? 'here' : L.from.n)} by ${hm(j.depart)}</p><p class="mute">Home at ${hm(j.arrive)}. ${j.slack < 180 ? '<span class="warn">Tight change, so the one before is safer.</span>' : S.live && j.rides.some(l => l.trip.live) ? 'Includes live delays.' : 'By tonight’s timetable.'}</p>${steps(j, L, fare(net, j))}${owls(L, 'If you miss it: night buses', '')}` + mine;
  },
  about() { const f = net.feeds; return `<p><b>Fogline</b> shows every BART, Muni and Caltrain train on the hills they run through. ${sourceNote()}</p>
    <p class="mute" style="margin-top:10px">BART doesn’t publish train positions, so its trains are placed from arrival predictions. Between updates, all trains move by the timetable plus their delay.</p>
    <p class="mute" style="margin-top:10px">Fares are adult Clipper estimates. Timetables run to ${f.bart.end} for BART, ${f.caltrain.end} for Caltrain and ${f.muni.end} for Muni. Buildings, streets and parks: Overture Maps, © OpenStreetMap contributors. Hills: AWS Terrain Tiles, drawn 1.5 times taller. Not affiliated with any agency.</p>`; },
};
function changes(t, j) {
  const me = t.station(j), a = j ? t.arr(j) : t.dep(j), out = []; if (t.net !== net) return out;
  for (const [m, w] of [[me, 40], ...graph.foot[me]]) { const s = net.stations[m]; if (s.a === t.route.a) continue; const seen = new Set(); for (const [q, k] of idx[m]) { const d = q.dep(k); if (k === q.n - 1 || d < a + w || d > a + 1800 || q.route.m === 'cable') continue; const key = q.route.a === 'Caltrain' ? 'C' + q.pat.d : q.route.id + q.pat.d; const e = out.find(x => x.key === key); if (e) { if (d < e.d) { e.d = d; e.t = q; } } else if (!seen.has(key)) { seen.add(key); out.push({ key, d, t: q }); } } }
  const big = out.filter(o => o.t.route.a !== 'Muni' || t.route.a === 'Caltrain'); return (big.length ? big : t.route.a === 'BART' ? [] : out).sort((x, y) => x.d - y.d).slice(0, 3);
}
function steps(j, v, F) {
  const nm = l => nice(l.trip.net.stations[l.trip.station(l.from)]), li = []; let clock = j.depart + 30;
  j.legs.forEach((l, i) => { if (l.trip) { const e = l.trip, N = e.net.stations; clock = e.arr(l.to); li.push(`<li><time>${short(e.dep(l.from))}</time><div><b>${esc(nm(l))}</b><button class="chg" data-do="train:${e.key}">${bul(e.route, 's')}<span><b>${esc(headsign(e))}</b> ${heading(e, l.from)}, ${l.to - l.from} stop${l.to - l.from > 1 ? 's' : ''}</span></button>${l.slack < 180 ? `<span class="warn">${dur(Math.max(60, l.slack))} to change</span>` : ''}</div></li><li><time>${short(e.arr(l.to))}</time><div>Get off at <b>${esc(nice(N[e.station(l.to)]))}</b></div></li>`); } else if (l.walk > 45) { li.push(`<li><time>${short(clock)}</time><div>Walk ${dur(l.walk)}${i === j.legs.length - 1 ? ' to ' + esc(v.to.n) : ''}</div></li>`); clock += l.walk; } });
  return `<ol class="steps">${li.join('')}</ol><small class="mute">Fare: ${F.parts.map(p => `${p[0]} ${p[1] ? '$' + (p[1] / 100).toFixed(2) : 'unknown'}`).join(', ')}${F.off ? `, less $${(F.off / 100).toFixed(2)} transfer discount` : ''}</small>`;
}

// ---------- planning and reach
async function needBuses() { if (buses) return; toast('Loading bus timetables'); buses = decode(await json('data/buses.json')); graphB = new Graph([net, buses]); S.bday = buildDay(buses, S.base, 'b'); for (const t of S.bday) S.byKey.set(t.key, t); idxB = index(buses, S.bday); if (S.feed) applyLive(); }
async function solve() {
  const v = S.view; if (v.k !== 'plan') return; if (!v.from || !v.to) { ask(v.from ? 'to' : 'from'); return; } S.pick = null; const at = v.at ?? S.t;
  if (v.bus !== false) await needBuses(); const g = v.bus !== false ? graphB : graph, tr = v.bus !== false ? S.day.concat(S.bday) : S.day; if (S.view !== v || S.pick) return;
  v.res = plan(g, tr, v.from, v.to, at, { buses: v.bus !== false, arriveBy: !!v.by }); v.sel = 0; paint(true); frameTrip();
}
function frameTrip() { const j = S.view.res?.options[S.view.sel]; if (!j) return; const P = []; for (const l of j.legs) if (l.trip) { const o = {}; for (let u = 0; u <= 8; u++) { const M = l.trip.pat.m; along(l.trip.pat.shape, M[l.from] + (M[l.to] - M[l.from]) * u / 8, o); P.push({ x: o.x, z: o.z }); } } fit(P.concat(S.view.from, S.view.to)); }
function reach(p, m = 30) { const v = { k: 'reach', p, mins: m, at: S.t }; solveReach(v); return v; }
function solveReach(v) {
  v.at = S.t; const B = S.on.bus && graphB, g = B ? graphB : graph, C = connections(g, B ? S.day.concat(S.bday) : S.day, v.at, v.at + v.mins * 60, () => true), r = scan(g, C, g.access(v.p), v.at), L = [], far = []; let n = 0; v.at0 = v.at;
  const lim = v.mins * 60; g.nodes.forEach((q, i) => { const t = r.arr[i] - v.at; if (t > lim) return; if (q.net === net) { n++; far.push({ i: q.i, t }); } L.push({ x: q.x, z: q.z, t: t / lim, r: Math.min(1100, (lim - t) * WALK / DETOUR) }); }); L.push({ x: v.p.x, z: v.p.z, t: 0, r: Math.min(1600, lim * WALK / DETOUR) });
  far.sort((a, b) => Math.hypot(net.stations[b.i].x - v.p.x, net.stations[b.i].z - v.p.z) - Math.hypot(net.stations[a.i].x - v.p.x, net.stations[a.i].z - v.p.z)); v.res = { n, far: far.slice(0, 8), L };
}
function marks() {
  const v = S.view, J = v.k === 'plan' && !S.pick && v.res?.options[v.sel]; S.trip = J ? new Set(J.legs.filter(l => l.trip).map(l => l.trip.key)) : v.k === 'reach' ? new Set() : null; world.reach(v.k === 'reach' ? v.res.L : null); const hl = [];
  if (v.k === 'plan' && v.res?.options[v.sel]) { const j = v.res.options[v.sel], pt = n => n < 0 ? null : (graphB || graph).nodes[n]; for (const l of j.legs) { if (l.trip) { const M = l.trip.pat.m, sh = l.trip.pat.shape, la = laneOf(l.trip); hl.push({ shape: sh, from: M[l.from], to: M[l.to], color: S.night > .5 ? '#ffffff' : '#13242c', wide: 1, lane: la, cap: cap(l.trip.route), r: l.trip.route, under: 1 }, { shape: sh, from: M[l.from], to: M[l.to], color: l.trip.route.a === 'Caltrain' ? '#d8334a' : l.trip.route.c, lane: la, cap: cap(l.trip.route), r: l.trip.route }); } else { const a = l.a === -1 ? v.from : pt(l.a), b = l.b === -2 ? v.to : pt(l.b); if (a && b) hl.push({ a, b, color: S.night > .5 ? '#ffffff' : '#13242c' }); } } }
  if (v.k === 'train') { const t = S.byKey.get(v.key); if (t) hl.push({ shape: t.pat.shape, from: t.pat.m[0], to: t.pat.m[t.n - 1], color: t.route.a === 'Caltrain' ? '#d8334a' : t.route.c, lane: laneOf(t), cap: cap(t.route), r: t.route }); }
  world.route(hl); const focus = S.only || (v.k === 'train' && S.byKey.get(v.key)?.route.id); world.dim(r => { if (!shows(r.a)) return false; if (v.k === 'reach') return false; if (v.k === 'plan' && v.res?.options[v.sel]) return false; return !focus || r.id === focus || (r.a === 'Caltrain' && S.lineAgency === 'Caltrain'); }); for (const m of world.tracks) { const r = m.userData.route; m.visible = shows(r.a) && (v.k !== 'train' || !focus || r.id === focus); }
  world.rails?.mark(shows, focus, v.k !== 'reach' && !J);
}
const laneOf = t => t.pat.d ? -t.route.l : t.route.l;

// ---------- camera moves
function fly(p, dist, extra = {}) { Object.assign(world.goal, { x: p.x, z: p.z }, dist ? { dist } : {}, extra); }
function fit(P) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const p of P) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); d = Math.max(d, p.z); } const s = Math.max(b - a, (d - c) * 1.2, 900), w = phone() ? 1.5 * innerHeight / Math.max(230, innerHeight - Math.min(sh, innerHeight * .6) - 60) : 1.75; fly({ x: (a + b) / 2, z: (c + d) / 2 }, s * w, { yaw: 0, pitch: 1.05 }); }
function openStation(id, move = true) { const n = id[0] === 'r' ? net : buses, i = +id.slice(1); setSys(n.stations[i].a); S.follow = null; go({ k: 'station', n, i }); if (move) fly(n.stations[i], Math.min(world.goal.dist, 1900)); }
function openTrain(key, ride) { const t = S.byKey.get(key); if (!t) return; setSys(t.route.a); S.only = null; S.follow = ride ? t : null; go({ k: 'train', key }); const p = t.at(S.t, {}); if (p) { const o = along(t.pat.shape, p.d, {}); if (ride) rideCam(t); else fly(o, Math.min(world.goal.dist, 2600)); } else if (S.t < t.start) toast(`This one leaves at ${hm(t.start)}`); }
function rideCam(t) { const p = t.at(S.t, {}); if (!p) return; const o = place(t.pat.shape, p.d, {}); Object.assign(world.goal, { dist: t.route.a === 'Muni' ? 80 : 150, pitch: .5, yaw: Math.atan2(o.dx, o.dz) + .62 }); S.head = Math.atan2(o.dx, o.dz); }
const nodeOf = id => { const n = id[0] === 'r' ? net : buses, i = +id.slice(1), s = n.stations[i], g = n === net ? graph : graphB; return { node: g.base.get(n) + i, x: s.x, z: s.z, n: nice(s) }; };
function setEnd(k, p) { let v = S.view; if (v.k !== 'plan') { go({ k: 'plan', from: null, to: null, bus: true }); v = S.view; if (k === 'to' && S.here) v.from = S.here; } v[k] = p; v.res = null; S.pick = null; hide(); paint(true); solve(); }
function setHome(p, st) { S.home = p && { n: p.n === 'My location' ? 'Home' : p.n, x: p.x, z: p.z, ...(st ? { st } : {}) }; store.set('home', S.home); S.lastK = null; S.pick = null; hide(); paint(true); }
function ask(k) { S.pick = k; $('q').value = ''; paint(true); $('q').focus({ preventScroll: true }); search(''); }

// ---------- actions
const ACT = {
  back, home, night: () => go({ k: 'night' }), sethome: () => ask('home'), nohome: () => { if (S.home) setHome(null); else { store.set('nohome', true); home(); } },
  owl: async () => { const L = lastHome(); if (!L) return; const at = L.j ? L.j.depart + 60 : S.t; go({ k: 'plan', from: L.from, to: L.to, at, bus: true, res: null }); await solve(); },
  about: () => go({ k: 'about' }), alerts: () => go({ k: 'alerts' }), status: a => { setSys(a); paint(true); },
  station: id => openStation(id), train: k => openTrain(k), menu: () => S.view.k === 'menu' ? home() : go({ k: 'menu' }), time: () => go({ k: 'time' }), when: () => { if (S.view.k === 'plan') go({ k: 'time', trip: S.view }); }, flat: () => { world.goal.pitch = world.goal.pitch > 1.3 ? .8 : 1.55; paint(); },
  layer: async k => { if (k === 'all') S.all = !S.all; else { S.on.bus = !S.on.bus; store.set('bus', S.on.bus); if (S.on.bus) await needBuses(); } marks(); paint(); },
  sys: a => { setSys(a, true); if (S.all) S.all = false; paint(true); },
  save: i => { const s = net.stations[+i], k = s.a + '|' + s.n; S.saved = isSaved(s) ? S.saved.filter(q => q !== k) : [k, ...S.saved].slice(0, 6); store.set('saved', S.saved); paint(); },
  follow: () => { const t = S.byKey.get(S.view.key); S.follow = S.follow === t ? null : t; if (S.follow) { if (!t.at(S.t)) { S.live = false; S.rate = 1; setClock(epochOf(S.base, t.start)); chrome(); } rideCam(t); } else fly(world.goal, 1500, { pitch: .8 }); paint(true); },
  line: id => { const q = net.routes.find(q => q.id === id); if (q) setSys(q.a); S.only = S.only === id ? null : id; S.follow = null; S.lineAgency = null; const r = net.routes.find(q => q.id === id); if (S.only && r) { S.lineAgency = r.a; const sh = net.patterns.filter(p => p.route === r).map(p => p.shape), P = []; for (const s of sh) for (let i = 0; i < s.n; i += 12) P.push({ x: s.X[i], z: s.Z[i] }); fit(P); } marks(); paint(); },
  to: id => setEnd('to', nodeOf(id)), from: id => setEnd('from', nodeOf(id)), reach: id => { go(reach(nodeOf(id))); fitReach(); },
  toP: () => setEnd('to', S.view.p), fromP: () => setEnd('from', S.view.p), reachP: () => { go(reach(S.view.p)); fitReach(); },
  reachfrom: () => { if (S.here) { go(reach(S.here)); fitReach(); } else ask('reach'); },
  pick: k => ask(k), swap: () => { const v = S.view;[v.from, v.to] = [v.to, v.from]; v.res = null; solve(); },
  mode: m => { S.view.trip.by = m === 'by'; paint(); }, bus: () => { S.view.bus = S.view.bus === false; solve(); },
  opt: i => { S.view.sel = +i; paint(); marks(); frameTrip(); }, mins: m => { S.view.mins = +m; solveReach(S.view); paint(true); fitReach(); },
};
function fitReach() { fit(S.view.res.L.filter(q => q.t < 1)); }
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (!b) return; const [a, ...r] = b.dataset.do.split(':'); if (net) ACT[a]?.(r.join(':')); else if (a === 'sys') setSys(r[0], true); });

// ---------- search
let hits = [], sel = 0; const norm = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9& ]/g, ' ').replace(/\b(street)\b/g, 'st').replace(/\b(avenue)\b/g, 'ave').replace(/\s+/g, ' ').trim();
async function search(q) { if (!net) return;
  const n = norm(q), out = []; if (!n) { hits = [...(S.pick && (S.here || canLocate) ? [{ me: 1 }] : []), ...store.get('recent', []).map(p => p.st ? { s: 1, st: p.st, n: p.n, sub: p.a, r: routesAt(net, +p.st.slice(1)) } : { s: 1, p }), ...(store.get('recent', []).length ? [] : PLACES.filter(p => /Ferry B|SFO|Chase|Dolores/.test(p.n)).map(p => ({ s: 1, p })))].slice(0, 6); return show(); }
  const score = t => { const m = norm(t); return m === n ? 100 : m.startsWith(n) ? 80 - m.length / 9 : m.split(' ').some(w => w.startsWith(n)) ? 60 - m.length / 9 : m.includes(n) ? 40 - m.length / 9 : n.split(' ').every(w => m.includes(w)) ? 34 - m.length / 9 : 0; };
  net.stations.forEach((s, i) => { const v = score(nice(s)); if (v) out.push({ s: v + (s.a === 'BART' ? 9 : s.a === 'Caltrain' ? 8 : routesAt(net, i).some(r => r.m === 'tram' && r.id !== 'MF') ? 3 : -4), st: 'r' + i, n: nice(s), sub: s.a, r: routesAt(net, i) }); });
  for (const p of PLACES) { const v = score(p.n); if (v) out.push({ s: v + 6, p }); }
  for (const r of net.routes) { const v = Math.max(score(r.n), norm(code(r)) === n ? 95 : 0); if (v) out.push({ s: v, line: r }); }
  if (/^\d{3}$/.test(n)) for (const t of S.day) if (t.no === n && !t.day) out.push({ s: 99, tr: t });
  corners ||= json('data/corners.json').then(c => (c.k = c.names.map(norm), c)).catch(() => null); const c = await corners; if ($('q').value !== q) return;
  if (c) { const parts = n.split(/\s*&\s*|\s+and\s+|\s+at\s+/).filter(Boolean), f = w => { const m = new Map(); c.k.forEach((k, i) => { if (k === w) m.set(i, 3); else if (k.startsWith(w)) m.set(i, 2); }); return m; };
    let P = parts; if (P.length === 1) { const w = n.split(' '); P = w.length > 1 ? [w.slice(0, Math.ceil(w.length / 2)).join(' '), w.slice(Math.ceil(w.length / 2)).join(' ')] : null; }
    if (P?.length === 2) { const A = f(P[0]), B = f(P[1]), X = c.x; let k = 0; for (let i = 0; i < X.length && k < 60; i += 4) { const v = Math.max(A.has(X[i]) && B.has(X[i + 1]) ? A.get(X[i]) + B.get(X[i + 1]) : 0, A.has(X[i + 1]) && B.has(X[i]) ? A.get(X[i + 1]) + B.get(X[i]) : 0); if (v) { k++; out.push({ s: 50 + v * 5, p: { n: `${c.names[X[i]]} & ${c.names[X[i + 1]]}`, area: 'Corner', x: X[i + 2], z: X[i + 3] } }); } } } }
  hits = out.sort((a, b) => b.s - a.s).slice(0, 9); show(!hits.length);
}
function show(none) {
  sel = 0; $('hits').innerHTML = none ? '<li class="no">No match. Try a cross street, like 16th & Valencia.</li>' : hits.map((h, i) => `<li role="option" data-i="${i}" aria-selected="false">${h.me ? '<b>My location</b>' : h.line ? bul(h.line) + esc(h.line.n) + '<small>Line</small>' : h.tr ? bul(h.tr.route) + `Train ${esc(h.tr.no)} to ${esc(headsign(h.tr))}<small>${hm(h.tr.start)}</small>` : h.p ? esc(h.p.n) + `<small>${esc(h.p.area)}</small>` : `<span class="bs">${h.r.slice(0, 3).map(r => bul(r, 's')).join('')}</span>${esc(h.n)}<small>${h.sub}</small>`}</li>`).join('') + (S.pick && !$('q').value ? '<li class="no">Or tap a spot on the map</li>' : '');
  if ($('hits').hidden) { $('hits').hidden = false; $('qx').hidden = false; $('body').hidden = $('time').hidden = $('cars').hidden = true; $('find').setAttribute('aria-expanded', 'true'); if (phone()) sheet(S.pick ? innerHeight * .55 : innerHeight); }
}
function hide() { if ($('hits').hidden) return; $('hits').hidden = $('qx').hidden = true; $('find').setAttribute('aria-expanded', 'false'); $('q').value = ''; $('q').blur(); paint(true); }
function choose(h) {
  if (!h) return; const k = S.pick; if (h.me) { hide(); return locate(p => k === 'home' ? setHome(p) : k === 'reach' ? (go(reach(p)), fitReach()) : setEnd(k, p)); }
  const p = h.p || (h.st && nodeOf(h.st)); if (p) store.set('recent', [h.st ? { st: h.st, n: h.n, a: h.sub } : { n: p.n, area: p.area, x: p.x, z: p.z }, ...store.get('recent', []).filter(q => q.n !== p.n)].slice(0, 5));
  if (k && p) { if (k === 'home') { const s = h.st && net.stations[+h.st.slice(1)]; setHome(p, s && s.a + '|' + s.n); } else if (k === 'reach') { hide(); go(reach(p)); fitReach(); } else setEnd(k, p); return; } hide();
  if (h.line) return ACT.line(h.line.id); if (h.tr) return openTrain(h.tr.key); if (h.st) return openStation(h.st); go({ k: 'place', p: h.p }); fly(h.p, 1700);
}
$('qx').onclick = () => { const k = S.pick; hide(); if (k) back(); };
$('q').addEventListener('input', e => search(e.target.value)); $('q').addEventListener('focus', e => search(e.target.value)); 
$('hits').addEventListener('click', e => { const l = e.target.closest('[data-i]'); if (l) choose(hits[+l.dataset.i]); });
$('q').addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1);[...$('hits').children].forEach((l, i) => l.setAttribute('aria-selected', i === sel)); $('hits').children[sel]?.scrollIntoView({ block: 'nearest' }); } else if (e.key === 'Enter') choose(hits[sel]); else if (e.key === 'Escape') $('qx').click(); });

// ---------- lines
function lineList() {
  const o = ['BRed', 'BOrange', 'BYellow', 'BGreen', 'BBlue']; return net.routes.filter(r => r.a === S.sys && (r.a === 'BART' ? r.id !== 'BOAK' : r.m === 'tram')).sort((a, b) => o.indexOf(a.id) - o.indexOf(b.id) || (a.s < b.s ? -1 : 1));
}

// ---------- time
const SP = [[0, 'Pause'], [1, 'Play'], [30, '30×'], [180, '180×']];
function chrome() { $('when').hidden = S.live; $('speed').innerHTML = SP.map(([r, l]) => `<button data-r="${r}" aria-pressed="${r === S.rate}">${l}</button>`).join(''); }
$('speed').addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (!b) return; S.rate = +b.dataset.r; if (S.rate !== 1) S.live = false; chrome(); });
function toNow() { S.live = true; S.rate = 1; setClock(Date.now()); chrome(); cars(); if (S.view.k === 'plan') { S.view.at = null; S.view.by = false; solve(); } else retime(); }
$('when').onclick = toNow;
$('scrub').addEventListener('input', e => { S.live = false; if (S.rate === 1) S.rate = 0; setClock(epochOf(S.base, 10800 + e.target.value * 60)); chrome(); retime(); });
$('scrub').addEventListener('change', () => { if (!S.rate) { S.rate = 1; chrome(); } });
const jump = d => { S.live = false; setClock(epochOf(addDays(S.base, d), S.t)); chrome(); retime(); }; $('prev').onclick = () => jump(-1); $('next').onclick = () => jump(1);
let rt = 0; function retime() { if (S.view.k === 'reach') { cancelAnimationFrame(rt); rt = requestAnimationFrame(() => { solveReach(S.view); world.reach(S.view.res.L); paint(); }); } else paint(); }
function histogram() {      // how many trains run through the day
  const N = 144, H = new Float32Array(N + 1); for (const t of S.day) { const a = Math.max(0, Math.ceil((t.start - 10800) / 600)), b = Math.min(N, Math.floor((t.end - 10800) / 600)); for (let i = a; i <= b; i++) H[i]++; }
  const m = Math.max(1, ...H); $('hist').setAttribute('viewBox', `0 0 ${N} 40`); $('hist').innerHTML = `<path d="M0,40L${[...H].map((v, i) => `${i},${(40 - v / m * 38).toFixed(2)}`).join('L')}L${N},40Z"/>`;
  $('hours').innerHTML = [6, 9, 12, 15, 18, 21, 24].map(q => `<span style="left:${(q - 3) / 24 * 100}%">${q % 12 || 12}${q % 24 < 12 ? 'a' : 'p'}</span>`).join('');
}
let lastTick = ''; function tick() { const s = hm(S.t); if (s + S.base === lastTick) return; lastTick = s + S.base; $('hm').textContent = s; $('dt').textContent = dayName(S.ymd); $('when').firstElementChild.textContent = `${s}${S.ymd === pacific(Date.now()).ymd ? '' : ', ' + dayName(S.ymd)}`; const u = (S.t - 10800) / 86400 * 100; $('knob').style.left = u + '%'; $('scrub').value = Math.round((S.t - 10800) / 60); $('scrub').setAttribute('aria-valuetext', s); const p = pacific(Date.now() - 108e5); $('nowmark').hidden = p.ymd !== S.base; $('nowmark').style.left = p.sec / 864 + '%'; }

// ---------- overlay: labels, stations, train badges
const ink = $('ink'), cx = ink.getContext('2d'), P = {}; let shownT = [], shownS = [];
const COL = new Map(), colOf = r => { let c = COL.get(r.id); if (!c) COL.set(r.id, c = new THREE.Color(r.c)); return c; };
const visible = r => (r.m === 'bus' ? S.on.bus : shows(r.a) || S.follow?.route === r) && (!S.only || r.id === S.only);
function overlay() {
  const v = world.view, w = world.w, h = world.h, dark = S.night > .45, D = v.dist, box = []; cx.setTransform(S.pr, 0, 0, S.pr, 0, 0); cx.clearRect(0, 0, w, h); cx.textBaseline = 'middle'; cx.lineJoin = 'round';
  const fg = dark ? '#f2f7f6' : '#13242c', halo = dark ? 'rgba(12,22,30,.85)' : 'rgba(255,255,255,.9)', hit = (a, b, c, d) => box.some(q => a < q[2] && c > q[0] && b < q[3] && d > q[1]), text = (s, x, y, f, al = 1, fill = fg) => { cx.font = f; cx.globalAlpha = al; cx.lineWidth = 3.5; cx.strokeStyle = halo; cx.strokeText(s, x, y); cx.fillStyle = fill; cx.fillText(s, x, y); cx.globalAlpha = 1; };
  shownT = []; shownS = []; const view = S.view, focus = S.only || (view.k === 'train' && S.byKey.get(view.key)?.route.id), quiet = view.k === 'plan' && view.res?.options.length || view.k === 'reach';
  // trains are models in the scene; this adds a letter for Muni lines and a ring for the one you picked
  const small = D > 9500;
  for (const q of S.cars) { if (!world.project(q.x, q.y, q.z, P) || P.x < -20 || P.y < -20 || P.x > w + 20 || P.y > h + 20) continue; const r = q.t.route, bus = r.m === 'bus'; if (bus && D > 5200) { cx.fillStyle = r.c; cx.globalAlpha = .8; cx.fillRect(P.x - 1.5, P.y - 1.5, 3, 3); cx.globalAlpha = 1; shownT.push([P.x, P.y, q.t, 6]); continue; }
    const mine = S.follow === q.t || (view.k === 'train' && view.key === q.t.key); shownT.push([P.x, P.y, q.t, phone() ? 17 : 12]); box.push([P.x - 9, P.y - 9, P.x + 9, P.y + 9]); if (focus && r.id !== focus && !mine || quiet && !mine && !S.trip?.has(q.t.key)) continue;
    if (mine && D > 700) { const c = code(r), wd = Math.max(13, c.length * 4.6 + 6), y = P.y - 26; cx.beginPath(); cx.roundRect(P.x - wd, y - 13, wd * 2, 26, r.a === 'Muni' ? 13 : 6); cx.moveTo(P.x - 5, y + 13); cx.lineTo(P.x, y + 19); cx.lineTo(P.x + 5, y + 13); cx.lineWidth = 2.5; cx.strokeStyle = fg; cx.stroke(); cx.fillStyle = r.c; cx.fill(); cx.fillStyle = r.t; cx.font = '700 16px "Barlow Condensed",Barlow,sans-serif'; cx.textAlign = 'center'; cx.fillText(c, P.x, y + .5); box.push([P.x - wd, y - 13, P.x + wd, y + 19]); }
    else if (!small && D > 700 && r.a === 'Muni' && r.m === 'tram' || bus && D < 2600) { cx.font = `700 ${bus ? 11 : 13}px "Barlow Condensed",Barlow,sans-serif`; cx.textAlign = 'center'; cx.lineWidth = 3; cx.strokeStyle = r.c; cx.strokeText(code(r), P.x, P.y + .5); cx.fillStyle = r.t; cx.fillText(code(r), P.x, P.y + .5); } }
  cx.textAlign = 'left';
  for (const [k, p] of [['from', view.from], ['to', view.to], ['p', view.p]]) if (p && (view.k === 'plan' || view.k === 'reach' || view.k === 'place') && world.project(p.x, world.height(p.x, p.z), p.z, P)) { cx.fillStyle = dark ? '#ff6a45' : '#d63f1f'; cx.strokeStyle = '#fff'; cx.lineWidth = 2.5; cx.beginPath(); cx.arc(P.x, P.y - 17, 9, 0, 7); cx.moveTo(P.x - 7, P.y - 11); cx.lineTo(P.x, P.y); cx.lineTo(P.x + 7, P.y - 11); cx.fill(); cx.beginPath(); cx.arc(P.x, P.y - 17, 3.2, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.font = '700 15px Barlow,sans-serif'; const tw = cx.measureText(p.n).width; box.push([P.x - 10, P.y - 28, P.x + 18 + tw, P.y]); text(p.n, P.x + 14, P.y - 17, '700 15px Barlow,sans-serif'); }
  for (const s of S.rank) { if (!shows(s.a) || D > s.max || (s.dup && D > 2500)) continue; if (!world.project(s.x, s.y * EX, s.z, P) || P.x < 0 || P.y < 0 || P.x > w || P.y > h || P.w > D * 2.6) continue; const act = view.k === 'station' && view.n === net && view.i === s.i, big = s.pr < 2, r = act ? 7 : big ? Math.max(3, Math.min(5.5, 26000 / D + 1.8)) : 3; cx.beginPath(); cx.arc(P.x, P.y, r, 0, 7); cx.fillStyle = act ? '#ff6a45' : '#fff'; cx.fill(); cx.lineWidth = 1.8; cx.strokeStyle = dark ? '#0c161e' : '#13242c'; cx.stroke(); shownS.push([P.x, P.y, s.i]);
    if (!act && D > s.lab) continue; const f = `600 ${act ? 16 : big ? 14 : 13}px Barlow,sans-serif`; cx.font = f; if (view.k === 'plan' && [view.from, view.to].some(p => p && Math.hypot(p.x - s.x, p.z - s.z) < 60)) continue; const n = s.lbl, tw = cx.measureText(n).width; for (const [dx, dy] of [[r + 5, 0], [-r - 5 - tw, 0], [-tw / 2, r + 11], [-tw / 2, -r - 11]]) { const a = P.x + dx, b = P.y + dy; if (hit(a - 3, b - 9, a + tw + 3, b + 9)) continue; box.push([a - 3, b - 9, a + tw + 3, b + 9]); text(n, a, b, f); break; } }
  for (const c of D > 17000 ? CITIES : HOODS) { if (D <= 17000 && (D > 11000 || D < 2200)) continue; const y = world.height(c.x, c.z); if (!world.project(c.x, y, c.z, P)) continue; const f = D > 17000 ? '700 17px Barlow,sans-serif' : '600 15px Barlow,sans-serif'; cx.font = f; const tw = cx.measureText(c.n).width, a = P.x - tw / 2; if (P.y < 0 || P.y > h || hit(a - 4, P.y - 10, a + tw + 4, P.y + 10)) continue; box.push([a, P.y - 10, a + tw, P.y + 10]); text(c.n, a, P.y, f, D > 17000 ? .95 : .5); }
}

// ---------- each frame
let prev = performance.now(), slow = 0, fpsAvg = 16, resize = false;
function frame(now) {
  if (resize) { resize = false; size(); }
  const dt = Math.min(.1, (now - prev) / 1000); prev = now; fpsAvg += (dt * 1000 - fpsAvg) * .04; if (S.live) setClock(Date.now()); else if (S.rate) setClock(S.epoch + dt * 1000 * S.rate); if (S.t > 97000) setClock(S.epoch);
  keys(dt); world.light(S.ymd, S.t % 86400); S.night = world.night; const m = S.night > .5 ? 'night' : 'day'; if (document.documentElement.dataset.mode !== m) { document.documentElement.dataset.mode = m; marks(); }
  if (S.follow) { const p = S.follow.at(S.t, {}); if (p) { const o = place(S.follow.pat.shape, p.d + S.follow.off - (S.follow.push || 0) + (S.follow.route.a === 'Muni' ? 1 : 46), {}); world.goal.x = o.x; world.goal.z = o.z; const a = Math.atan2(o.dx, o.dz); if (S.head != null) world.goal.yaw += Math.atan2(Math.sin(a - S.head), Math.cos(a - S.head)); S.head = a; if (S.rate <= 1) world.view.x += (o.x - world.view.x) * .25, world.view.z += (o.z - world.view.z) * .25;} }
  const ox = phone() ? 0 : -190, oy = phone() ? Math.min(sh, innerHeight * .6) / 2 : 0, kk = 1 - Math.exp(-dt * 6); world.cut = !!S.follow; world.bold = S.sys === 'Caltrain' && !wide(); world.ox = (world.ox ?? ox) + (ox - (world.ox ?? ox)) * kk; world.oy = (world.oy ?? oy) + (oy - (world.oy ?? oy)) * kk; world.frame(dt, now / 1000); world.begin(); const o = {}; if (net) S.cars = [];
  const run = L => { for (const t of L) { if (t.start > S.t + 45) { if (t.t0 > S.t + 1800) break; continue; } if (S.trip ? !S.trip.has(t.key) : !visible(t.route)) continue; const p = t.at(S.t, o); if (!p) continue; if (t.off) { t.off *= Math.exp(-dt * 1.2); if (Math.abs(t.off) < 1) t.off = 0; } (t.route.m === 'bus' ? road : rail).push({ t, r: t.route, s: t.pat.shape, d: p.d + t.off, l: laneOf(t) }); } }, road = [], rail = [];
  if (net) { if (S.on.bus || S.trip) run(S.bday); run(S.day); } if (net && S.live && S.feed?.loose) for (const f of S.feed.loose) if (visible(f.r)) (f.r.m === 'bus' ? road : rail).push(Object.assign(f, { l: 0, d: f.d0 ??= f.d }));
  queue(rail, S.rate > 1 ? 1 : dt); for (const L of [road, rail]) for (const q of L) { const p = world.train(q.s, q.d, q.l, q.r, colOf(q.r), S.follow && S.follow === q.t); if (q.t) S.cars.push({ t: q.t, x: p.px, y: p.py, z: p.pz }); }
  world.end(); world.render(); if (net) { overlay(); tick(); } $('north').hidden = Math.abs(Math.atan2(Math.sin(world.goal.yaw - restYaw), Math.cos(world.goal.yaw - restYaw))) < .12 || Math.abs(Math.sin(world.goal.yaw / 2)) < .03; if (now - slow > 700) { slow = now; if (net && ['home', 'station', 'train', 'alerts', 'night'].includes(S.view.k) && $('hits').hidden) paint(); world.stream(tile); if (!S.sharp && (world.settled || world.view.dist > 12000)) sharpen(); if (fpsAvg > 40 && world.maxPR > 1 && now > 9000) { world.maxPR = Math.max(1, world.maxPR - .25); resize = true; fpsAvg = 20; } }
  requestAnimationFrame(frame);
}
function size() { const w = innerWidth, h = innerHeight; world.r.setPixelRatio(Math.min(devicePixelRatio, world.maxPR)); world.size(w, h); S.pr = Math.min(2, devicePixelRatio); ink.width = w * S.pr; ink.height = h * S.pr; } addEventListener('resize', () => { resize = true; if (!phone()) document.body.style.removeProperty('--sheet'); else if ($('hits').hidden) rest(); });

// ---------- pointer, touch and keys
const pts = new Map(); let moved = 0, pinch = null; const el = $('map');
const pan = (dx, dy) => { const g = world.goal, k = g.dist * 2 * Math.tan(world.cam.fov * Math.PI / 360) / world.h, c = Math.cos(g.yaw), s = Math.sin(g.yaw), y = dy / Math.max(.45, Math.sin(g.pitch)); g.x -= (dx * c + y * s) * k; g.z -= (-dx * s + y * c) * k; g.x = Math.max(-26000, Math.min(77000, g.x)); g.z = Math.max(-33000, Math.min(87000, g.z)); if (S.follow) { S.follow = null; paint(); } };
const zoom = (f, x, y) => { const g = world.goal, d = Math.max(160, Math.min(110000, g.dist * f)), r = d / g.dist; if (!S.follow && x != null) { const p = world.pick(x, y); if (p) { g.x = p.x + (g.x - p.x) * r; g.z = p.z + (g.z - p.z) * r; } } g.dist = d; };
const turn = (a, b) => { const g = world.goal; g.yaw += a; g.pitch = Math.max(.16, Math.min(1.55, g.pitch + b)); };
el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) moved = 0; pinch = null; if (!S.pick) hide(); else $('q').blur(); });
el.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId); if (!p) { hover(e); return; } const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved += Math.abs(dx) + Math.abs(dy); p[0] = e.clientX; p[1] = e.clientY;
  if (pts.size === 1) { if (e.buttons & 2 || e.ctrlKey || e.shiftKey) turn(-dx * .006, dy * .005); else if (moved > 4) pan(dx, dy); }
  else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pinch) { zoom(pinch.d / d, mx, my); let t = an - pinch.an; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; const flat = Math.abs(d - pinch.d) < 2.5 && Math.abs(t) < .02; turn(t, flat ? (my - pinch.my) * .006 : 0); if (!flat) pan(mx - pinch.mx, my - pinch.my); } pinch = { d, an, mx, my }; }
});
const up = e => { const had = pts.delete(e.pointerId); pinch = null; if (had && !pts.size && moved < 7 && e.type === 'pointerup' && e.button === 0) tap(e.clientX, e.clientY); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', e => e.preventDefault());
el.addEventListener('wheel', e => { e.preventDefault(); if (e.ctrlKey || !e.shiftKey) zoom(Math.exp(Math.max(-90, Math.min(90, e.deltaY)) * (e.ctrlKey ? .012 : .0022)), e.clientX, e.clientY); else turn(e.deltaY * .003, 0); }, { passive: false });
const nearest = (x, y) => { let b = null, d = 1e9; for (const [a, c, t, r] of shownT) { const q = Math.hypot(a - x, c - y); if (q < r + 7 && q < d) { d = q; b = { t }; } } if (b) return b; for (const [a, c, i] of shownS) { const q = Math.hypot(a - x, c - y); if (q < 17 && q < d) { d = q; b = { i }; } } return b; };
function hover(e) { const h = nearest(e.clientX, e.clientY); el.style.cursor = h ? 'pointer' : 'grab'; el.title = h?.t ? `${h.t.route.n}, ${heading(h.t, h.t.at(S.t, {})?.stop || 0).toLowerCase()} to ${headsign(h.t)}` : ''; }
function tap(x, y) { if (!net) return;
  const h = nearest(x, y); if (h?.t && !S.pick) return openTrain(h.t.key); let p = h?.i != null ? nodeOf('r' + h.i) : null; if (p && !S.pick) return openStation('r' + h.i); const g = p || world.pick(x, y); if (!g) return;
  const make = async () => { if (p) return p; let n = 'Dropped pin', d = 220; corners ||= json('data/corners.json').then(c => (c.k = c.names.map(norm), c)).catch(() => null); const c = await corners; if (c) for (let i = 0; i < c.x.length; i += 4) { const q = Math.hypot(c.x[i + 2] - g.x, c.x[i + 3] - g.z); if (q < d) { d = q; n = `Near ${c.names[c.x[i]]} & ${c.names[c.x[i + 1]]}`; } } const near = graph.near(g.x, g.z, 6000)[0]; return { n, area: near ? `${Math.max(1, Math.round(walkTime(near.d) / 60))} min walk to ${nice(near.n)}` : 'Bay Area', x: g.x, z: g.z }; };
  if (S.pick) { const k = S.pick; make().then(q => { if (k === 'home') setHome(q); else if (k === 'reach') { hide(); go(reach(q)); fitReach(); } else setEnd(k, q); }); } else if (S.view.k !== 'home') home(); else if (world.view.dist < 2600) make().then(q => go({ k: 'place', p: q }));
}
const down = new Set(); addEventListener('keydown', e => { if (/INPUT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase(); if (k === '/') { e.preventDefault(); $('q').focus(); } else if (k === 'escape') S.view.k === 'home' ? (S.only = null, marks()) : back(); else if (k === 'n') toNow(); else if (k === 'f' && S.view.k === 'train') ACT.follow(); else if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); S.rate = S.rate ? 0 : 1; if (!S.rate) S.live = false; chrome(); } else down.add(k); }); addEventListener('keyup', e => down.delete(e.key.toLowerCase())); addEventListener('blur', () => down.clear());
function keys(dt) { if (!down.size) return; const k = dt * 620, h = (a, b) => down.has(a) || down.has(b); if (h('arrowleft', 'a')) pan(k, 0); if (h('arrowright', 'd')) pan(-k, 0); if (h('arrowup', 'w')) pan(0, k); if (h('arrowdown', 's')) pan(0, -k); if (down.has('q')) turn(-dt * 1.3, 0); if (down.has('e')) turn(dt * 1.3, 0); if (h('+', '=')) zoom(Math.exp(-dt * 1.6)); if (h('-', '_')) zoom(Math.exp(dt * 1.6)); }
$('north').onclick = () => { world.goal.yaw = 0; world.goal.pitch = Math.min(world.goal.pitch, 1.05); };
let canLocate = window === window.top && !!navigator.geolocation; $('near').hidden = !canLocate;     // embedded pages can't ask for location
function locate(then, quiet) {
  navigator.geolocation.getCurrentPosition(p => { const q = { n: 'My location', area: '', x: (p.coords.longitude + 122.42) * Math.cos(37.77 * Math.PI / 180) * 111320, z: -(p.coords.latitude - 37.77) * 110990 }; if (Math.hypot(q.x - 20000, q.z - 25000) > 90000) { if (!quiet) toast('You look to be outside the Bay Area.'); return; } S.here = q; if (then) then(q); else if (!quiet || S.view.k === 'home') { home(); const near = here()[0], st = near && net.stations[near.i]; fly(st && near.d > 1500 ? st : q, 2600, { pitch: .74 }); } }, () => { if (!quiet) toast('Location is off for this page.'); }, { enableHighAccuracy: true, timeout: 9000, maximumAge: 60000 });
}
$('near').onclick = () => { if (!net) return; if (!$('hits').hidden) hide(); locate(); };

// ---------- phone sheet: rests at a height that suits the view, opens to full, and can be pushed down
let sh = 318, restH = 318, fullH = 600; const panel = $('panel');
function sheet(h) { sh = Math.round(Math.max(84, Math.min(innerHeight - 56, h))); document.body.style.setProperty('--sheet', sh + 'px'); }
function rest() {
  if (!phone() || !$('hits').hidden) return; const k = S.view.k, sc = $('scroll'), chrome0 = 14 + $('head1').offsetHeight + ($('find').hidden ? 0 : $('find').offsetHeight + 10) + ($('cars').hidden ? 0 : $('cars').offsetHeight); let inner = 18; for (const c of sc.children) if (!c.hidden) inner += c.offsetHeight + 8;
  const natural = chrome0 + inner + parseFloat(getComputedStyle(sc).paddingBottom) - 18, H = innerHeight, capAt = { home: Math.max(318, Math.min(410, H * .47)), train: S.follow ? 236 : 300, station: H * .5, place: H * .46, plan: H * .52, menu: H * .7, about: H * .6, alerts: H * .6 }[k] || H * .6;
  restH = Math.min(natural, capAt); fullH = Math.min(natural, H - 56); sheet(restH);
}
{ let g = null; const Y = e => e.touches ? e.touches[0].clientY : e.clientY, start = (e, always) => { if (!phone() || e.target.closest('#scrub,input') || (e.touches && e.touches.length > 1)) return; g = { y: Y(e), x: e.touches ? e.touches[0].clientX : e.clientX, h: sh, on: always, t: e.timeStamp, v: 0, ly: Y(e) }; };
  const move = e => { if (!g) return; const y = Y(e), dy = y - g.y; if (!g.on) { if (Math.abs(dy) < 7) return; const x = (e.touches ? e.touches[0].clientX : e.clientX) - g.x; if (Math.abs(x) > Math.abs(dy)) { g = null; return; } const top = $('scroll').scrollTop <= 0, full = sh >= Math.max(fullH, restH) - 4; if (dy < 0 ? full : !top) { g = null; return; } g.on = true; } if (e.cancelable) e.preventDefault(); panel.classList.add('drag'); g.v = (y - g.ly) / Math.max(1, e.timeStamp - g.t); g.ly = y; g.t = e.timeStamp; sheet(g.h - dy); };
  const end = () => { if (!g) return; panel.classList.remove('drag'); if (g.on) { const P = [84, restH, Math.max(fullH, restH)].filter((q, i, a) => !i || q - a[i - 1] > 24), to = sh - g.v * 160; sheet(P.reduce((a, b) => Math.abs(b - to) < Math.abs(a - to) ? b : a)); } g = null; };
  panel.addEventListener('touchstart', e => start(e, !!e.target.closest('#grab')), { passive: true }); panel.addEventListener('touchmove', move, { passive: false }); panel.addEventListener('touchend', end); panel.addEventListener('touchcancel', end);
  $('grab').addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; $('grab').setPointerCapture(e.pointerId); start(e, true); }); $('grab').addEventListener('pointermove', e => e.pointerType !== 'touch' && move(e)); $('grab').addEventListener('pointerup', e => e.pointerType !== 'touch' && end()); }

// ---------- live data (only when served by the Fogline server)
function applyLive() {
  const F = S.feed; for (const t of S.byKey.values()) if (t.live) { t._was = 1; } const on = new Set();
  const at = t => { const p = t.at(S.t, {}); return p ? p.d + t.off : null; };
  for (const [key, dl, how] of F.trips) { const t = S.byKey.get(key); if (!t) continue; on.add(t); const a = at(t); t.setDelays(dl); t.live = how; t.gone = false; const b = at(t); t.off = a != null && b != null && Math.abs(a - b) < 2500 ? a - b + 0 : 0; } for (const k of F.cancelled) { const t = S.byKey.get(k); if (t) { t.gone = true; on.add(t); } }
  for (const t of S.byKey.values()) if (t._was && !on.has(t)) { t.setDelays(null); t.live = 0; t.gone = false; t._was = 0; }
  F.loose = (F.vehicles || []).map(v => { const n = v.bus ? buses : net; if (!n) return null; const r = n.routes.find(q => q.id === v.r); if (!r) return null; let b = null; for (const p of n.patterns) if (p.route === r && p.d === v.d) { const s = snap(p.shape, v.x, v.z); if (s.off < 120 && (!b || s.off < b.off)) b = { ...s, s: p.shape, r }; } return b; }).filter(Boolean);
}
async function poll() { if (document.hidden) { setTimeout(poll, 3000); return; } try { const r = await fetch('api/live', { cache: 'no-store' }); if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw 0; S.feed = await r.json(); if (S.feed.ready) applyLive(); else S.feed = null; chrome(); setTimeout(poll, 15000); } catch { if (S.feed) { S.feed = null; for (const t of S.byKey.values()) { t.setDelays(null); t.live = 0; t.gone = false; } chrome(); setTimeout(poll, 30000); } } }

// ---------- start
const tile = (kind, k, m) => file(`data/tiles/${k}${kind === 'blocks' ? '.b' : ''}.json`).then(buf => work({ kind, buf, ...m }));
/** The fine version of the whole region, once the nearby city is in or as soon as someone zooms out. */
function sharpen() { S.sharp = true; const { x0, z0, nx, nz, cell } = world.G; file('data/region1.json').then(buf => work({ kind: 'region', buf, x0, z0, nx, nz, size: cell })).then(r => world.ground(r)).catch(() => setTimeout(() => { S.sharp = false; }, 20000)); }
(async () => {
  try {
    size(); setClock(Date.now()); const up = region.then(r => { world.ground(r); $('map').classList.add('on'); prev = performance.now(); requestAnimationFrame(frame); });   // the land shows first, trains join when their timetable is in
    net = decode(await netFile); graph = new Graph([net]); world.addTracks(net); world.addFleet(1600);
    const IMP = { Embarcadero: 0, 'Downtown Berkeley': 0, Millbrae: 0, MacArthur: 0, 'San Jose Diridon': 0, 'San Francisco': 0, 'Daly City': 0, Richmond: 0, Antioch: 0 };
    S.rank = net.stations.map((s, i) => { const R = routesAt(net, i), metro = s.a !== 'Muni' || (s.n.length < 16 && !/&|\//.test(s.n)) || (/Chinatown|Union Sq|Yerba|UCSF/.test(s.n) && R.some(r => r.m === 'tram')), pr = s.a !== 'Muni' ? (s.n in IMP ? 0 : 1) : metro ? 2 : 3; return { ...s, i, pr, lbl: nice(s).replace(' International Airport', ' Airport'), max: [2e5, 60000, 7500, R.every(r => r.m === 'cable' || r.id === 'MF') ? 1800 : 3200][pr], lab: [2e5, 26000, 4600, R.every(r => r.m === 'cable' || r.id === 'MF') ? 1100 : 1900][pr] }; }).sort((a, b) => a.pr - b.pr);
    for (const s of S.rank) s.dup = s.a !== 'BART' && S.rank.some(q => q.a === 'BART' && Math.hypot(q.x - s.x, q.z - s.z) < 260 && q.n.split(' ')[0] === s.n.split(' ')[0]);
    loadDay(); chrome(); marks(); paint(true); if (S.on.bus) needBuses(); if (canLocate) navigator.permissions?.query({ name: 'geolocation' }).then(q => q.state === 'granted' && locate(null, true)).catch(() => {});
    if (document.activeElement === $('q')) search($('q').value); poll(); await up; $('load').classList.add('off'); setTimeout(() => $('load').remove(), 700); world.warm(); setTimeout(() => { world.addRails(net); marks(); }, 400);
  } catch (e) { console.error(e); $('load').classList.add('bad'); $('loadmsg').textContent = 'The map data did not load. Check your connection and reload.'; }
})();
if (location.hash === '#debug') window.F = { S, world, ACT, setClock, epochOf, openStation, openTrain, choose, search, go, get net() { return net; }, reach, fly };
