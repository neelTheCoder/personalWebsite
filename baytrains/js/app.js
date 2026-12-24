import * as THREE from '../vendor/three.js?v=f3c5ca02af';
import { lineId, linesOf, nextAt, every, everyWords } from './lines.js?v=f3c5ca02af';
import { pacific, addDays, weekday, decode, buildDay, along, snap } from './sim.js?v=f3c5ca02af';
import { Graph, plan, lastTrip, fare, scan, connections, walkTime, WALK, DETOUR } from './plan.js?v=f3c5ca02af';
import { World, EX, cap } from './world.js?v=f3c5ca02af';
import { place, queue } from './rails.js?v=f3c5ca02af';
import { heading, kindOfAlert, alertText, behind, gaps, gapWords, summary } from './status.js?v=f3c5ca02af';
import { KINDS } from './reports.js?v=f3c5ca02af';
import { stepFree, outages, liftWords, rules } from './access.js?v=f3c5ca02af';
import { nav } from './nav.js?v=f3c5ca02af';
import { choose as aim } from './hit.js?v=f3c5ca02af';
import { Streets } from './walk.js?v=f3c5ca02af';
import { changesOf, leaveAt, stage, due, calendar } from './trip.js?v=f3c5ca02af';
import { PLACES, CITIES, HOODS } from './places.js?v=f3c5ca02af';

const $ = id => document.getElementById(id), esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('baytrains.' + k) ?? localStorage.getItem('fogline.' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('baytrains.' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const onApple = () => /iPhone|iPad/.test(navigator.userAgent) || /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;      // iPhones and iPads; an iPad calls itself a Mac
const phone = () => innerWidth <= 820, calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const world = new World($('map'), innerWidth <= 820 || /Mobi/.test(navigator.userAgent)); world.calm = calm;
const { get, file, work, net: netFile, region } = window.baytrains, json = f => get(f).then(r => r.json());        // from start.js, which began the downloads
const yaw0 = world.view.yaw;
const S = { live: true, rate: 1, epoch: Date.now(), base: 0, day: [], bday: [], sys: 'BART', all: false, on: { bus: store.get('bus', false) }, only: null, view: { k: 'home' }, hist: [], follow: null, saved: store.get('saved', []), home: store.get('home', null), feed: null, leave: null, voted: {}, sent: null, step: store.get('step', false), go: null };
let net, buses, ferry, ac, graph, graphB, graphA, idx, idxB, idxF, idxA, corners;
const kindOf = n => n === net ? 'r' : n === buses ? 'b' : n === ferry ? 'f' : 'a', idxOf = n => n === net ? idx : n === buses ? idxB : n === ferry ? idxF : idxA;      // the first letter of every trip and stop id says which timetable it's in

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
  S.day = buildDay(net, S.base); S.bday = buses ? buildDay(buses, S.base, 'b') : []; S.fday = ferry ? buildDay(ferry, S.base, 'f') : []; S.aday = ac ? buildDay(ac, S.base, 'a') : []; S.byKey = new Map([...S.day, ...S.bday, ...S.fday, ...S.aday].map(t => [t.key, t]));
  idx = index(net, S.day); idxB = buses ? index(buses, S.bday) : null; idxF = ferry ? index(ferry, S.fday) : null; idxA = ac ? index(ac, S.aday) : null; if (S.feed) applyLive(); histogram();
  if (S.follow && !S.byKey.get(S.follow.key)) S.follow = null; else if (S.follow) S.follow = S.byKey.get(S.follow.key);
}
function index(n, trips) { const o = n.stations.map(() => []); for (const t of trips) for (let j = 0; j < t.n; j++) o[t.station(j)].push([t, j]); return o; }

// ---------- which system is on the map
const wide = () => S.all || S.view.k === 'plan' && !!(S.view.from && S.view.to) || S.view.k === 'reach' || !!S.view.trip, shows = a => a === S.sys || wide();
const VIEW = { BART: () => phone() ? { x: 820, z: -1400, dist: 4300, pitch: .74, yaw: yaw0 } : { x: 100, z: -1300, dist: 4700, pitch: .74, yaw: yaw0 }, Muni: () => ({ x: -1500, z: 500, dist: phone() ? 8600 : 7600, pitch: .82, yaw: yaw0 }), Caltrain: () => phone() ? { x: 8200, z: 15600, dist: 50000, pitch: .9, yaw: .7 } : { x: 21000, z: 21500, dist: 62000, pitch: .95, yaw: .1 } };
function setSys(a, move) { const was = S.sys; S.sys = a; if (was !== a) S.only = null; cars(was !== a); if (move) { Object.assign(world.goal, VIEW[a]()); restYaw = world.goal.yaw; } }
let restYaw = yaw0;
function cars(roll) { for (const b of $('cars').children) { const on = b.dataset.do === 'sys:' + S.sys; b.setAttribute('aria-pressed', on); b.classList.toggle('roll', on && !!roll); } }

// ---------- small pieces of markup
const CODE = { BRed: 'R', BYellow: 'Y', BGreen: 'G', BBlue: 'B', BOrange: 'O', BOAK: 'OAK', CLocal: 'Local', CLimited: 'Limited', CExpress: 'Express', 'CSouth County': 'South Co.' };
const code = r => CODE[r.id] || r.s;
const bul = (r, s = '') => `<span class="b ${r.a === 'BART' ? 'sq' : r.a === 'Caltrain' ? 'ct' : ''} ${s}" style="--c:${r.c};--t:${r.t}">${esc(code(r))}</span>`;
const headsign = t => t.route.a === 'BART' || !t.pat.h ? S.names(t) : (t.pat.h || '').replace(/`/g, '’').replace(/\s*\+\s*/g, ' & ').replace(/ Station$/, '');
S.names = t => t.net.stations[t.station(t.n - 1)].n.replace(/ \/ .*$/, '').replace('San Francisco International Airport', 'SFO Airport').replace('Oakland International Airport', 'OAK Airport').replace('San Francisco Ferry Building', 'SF Ferry Building');
const nice = s => s.a === 'Caltrain' && s.n === 'San Francisco' ? 'San Francisco 4th & King' : s.n;
/** A stop's name, short enough to sit beside a train. */
const brief = s => { const n = nice(s).replace(' International Airport', ' Airport'); return s.a === 'Muni' ? n.split('/')[0].replace(/ (St|Ave|Blvd)\b/g, '').trim() : n.length > 20 ? n.split(' / ')[0] : n; };
const agencyOf = s => s.a === 'Muni' ? 'Muni' : s.a;
const toast = m => { const e = $('toast'); e.textContent = m; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 3800); };
const routesAt = (n, i) => { n._ra ||= (() => { const m = n.stations.map(() => new Set()); for (const p of n.patterns) for (const s of p.s) m[n.stops[s]].add(p.route); return m.map(s => [...s]); })(); return n._ra[i]; };

// ---------- panel
function go(v, push = true) { if (!$('hits').hidden) { $('hits').hidden = $('qx').hidden = true; $('q').value = ''; $('q').blur(); } if (push) S.hist.push(S.view); if (S.hist.length > 80) S.hist.shift(); S.view = v; S.pick = null; if (push) steps_.push(hashOf(v)); paint(true); }
/** Undo one screen. The browser's back button ends up here too; see nav.js. */
function back() {
  const was = S.view; if (S.pick && was.k !== 'home') { S.pick = null; $('q').value = ''; hide(); return paint(true); }
  S.pick = null; S.view = S.hist.pop() || { k: 'home' }; if (S.view.k !== 'train') S.follow = null; S.only = S.view.k === 'line' ? onlyOf(S.view.id) : S.view.k === 'home' || was.k === 'menu' ? null : S.only;
  if (was.k === 'line' && was.cam && S.view.k === 'home') { Object.assign(world.goal, was.cam); world.glide = .7; }      // the whole line was on screen, so go back to where you were looking
  paint(true); if (was.k === 'time' && S.view.k === 'plan') { S.view.at = S.live ? null : S.t; solve(); }
}
function home() { if (S.view.k === 'home' && !S.pick) { S.only = null; return paint(true); } steps_.home(); S.hist = []; S.follow = null; S.only = null; S.pick = null; S.view = { k: 'home' }; paint(true); }
const cancel = () => { S.pick = null; hide(); paint(true); }, steps_ = nav({ back, cancel, open: h => openLink(h) });
let last = '', lastH = '', lastC = '';
function paint(fresh) {
  const v = S.view, h = VIEWS[v.k](v), hd = v.k === 'home' && !S.pick ? '' : head(S.pick ? { k: 'pick' } : v);
  if (hd !== lastH || fresh) lastH = $('head1').innerHTML = hd;
  if (h !== last || fresh) { const p = $('body'), sc = $('scroll'), y = sc.scrollTop, f = document.activeElement?.closest?.('#body') && document.activeElement.dataset.do; const row = p.querySelector('.slide')?.scrollLeft || 0; last = p.innerHTML = h; sc.scrollTop = fresh ? 0 : y; if (row && v.k === 'plan') p.querySelector('.slide')?.scrollTo(row, 0); if (f) p.querySelector(`[data-do="${CSS.escape(f)}"]`)?.focus({ preventScroll: true }); if (!fresh && v.k === 'home' && !S.open && !panel.classList.contains('drag')) rest(); }
  { const c = v.k === 'home' && !S.pick && $('hits').hidden ? chips() : ''; if (c !== lastC) { $('favs').innerHTML = lastC = c; $('favs').hidden = !c; if (!fresh) rest(); } }
  if (!fresh) return; const searching = !$('hits').hidden;
  $('cars').hidden = v.k !== 'home' || !!S.pick; $('find').hidden = !(v.k === 'home' || S.pick); $('body').hidden = searching; $('dir').hidden = searching || !!S.pick; $('time').hidden = searching || !(v.k === 'time' || v.k === 'reach'); $('speed').hidden = v.k !== 'time' || !!v.trip; $('dates').hidden = v.k !== 'time'; marks(); rest();
}
const ICON = { share: '<path d="M12 15V4m-4 3.5L12 4l4 3.5M7 11H5.5v9h13v-9H17"/>', bell: '<path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 1.5h-15zM10 20.5a2.2 2.2 0 0 0 4 0"/>', cal: '<rect x="4" y="5.5" width="16" height="14.5" rx="2"/><path d="M4 10h16M8.5 3v4m7-4v4"/>', harass: '<path d="M4 5h16v11H11l-4.5 4v-4H4z"/><path d="M12 8v4m0 2v.1"/>', fight: '<path d="M12 3.5 22 20H2z"/><path d="M12 10v4.5m0 2.4v.1"/>', smoke: '<path d="M3 15h13v4H3zm16 0v4m2.5-4v4M19 12c0-2.5-3-2-3-4.5C16 5.800 17.500 5.500 17.500 4m4 8c0-3-2-3-2-5"/>', back: '<path d="m14.5 5-7 7 7 7"/>', star: '<path d="m12 4 2.4 5.1 5.6.7-4.1 3.8 1.1 5.5L12 16.4l-5 2.7 1.1-5.5L4 9.8l5.6-.7z"/>', swap: '<path d="M8 5v13m-3.5-3.5L8 18l3.5-3.5M16 19V6m-3.5 3.5L16 6l3.5 3.5"/>', flag: '<path d="M6 21V4m0 1h11l-2.5 4 2.5 4H6"/>',
  packed: '<circle cx="8" cy="7" r="2.5"/><circle cx="16" cy="7" r="2.5"/><path d="M3.5 19v-3a4.5 4.5 0 0 1 9 0v3m-1-6.5a4.5 4.5 0 0 1 9 3.5v3"/>', stuck: '<circle cx="12" cy="12" r="8.5"/><path d="M10 9v6m4-6v6"/>', hot: '<path d="M10 14V5.5a2 2 0 0 1 4 0V14a4 4 0 1 1-4 0zM12 9v8"/>', cold: '<path d="M12 3v18M4.2 7.5l15.6 9m0-9-15.6 9M9.5 4.5 12 7l2.5-2.5m-5 15L12 17l2.5 2.5"/>', dirty: '<path d="M14 3 9 12m-3 0h9l1 8H5z"/><path d="M9 16v4m3.5-4v4"/>', bikes: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="m6 16 3.5-7H15l3 7M9.5 9l3.5 7H6m6-7V6h3"/>', lift: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="m9 10 3-3 3 3m-6 4 3 3 3-3"/>', escalator: '<path d="M3 19h5L17 7h4M8 15l7-9"/>', gates: '<path d="M5 21V5h5v16M14 21V5h5v16M10 11h4"/>', closed: '<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>', help: '<path d="M12 3 5 6v5.5c0 4.5 3 7.5 7 9.5 4-2 7-5 7-9.5V6zM12 8v7m-3.5-3.5h7"/>' }, svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;
function head(v) {
  const t = v.k === 'train' && S.byKey.get(v.key), st = v.k === 'station' && v.n.stations[v.i];
  const title = { pick: () => S.pick === 'from' ? 'Where from?' : S.pick === 'reach' ? 'Starting from?' : S.pick === 'home' ? 'Where’s home?' : S.pick === 'leave' ? 'Leaving from?' : 'Where to?', line: () => { const L = lineOf(v.id); return L ? badge(L) + `<span>${esc(L.title)}</span>` : 'Not running today'; }, station: () => esc(nice(st)), train: () => t ? bul(t.route) + `<span>${esc(headsign(t))}</span>` : 'Finished', place: () => esc(v.p.n), plan: () => 'Directions', reach: () => 'How far can I get?', night: () => 'Last train home', alerts: () => 'Service status', about: () => 'About', install: () => 'Add to home screen', where: () => 'Turn on location', report: () => 'Report', reports: () => 'Rider reports', menu: () => 'Map', time: () => v.trip ? 'When?' : 'Another time' }[v.k]();
  const f = favKey(v), on = f && S.saved.includes(f); return `<div class="hd"><button data-do="back" aria-label="Back">${svg('back')}</button><h1>${title}</h1>${f ? `<button class="star" data-do="save" aria-pressed="${on}" aria-label="${on ? 'Remove from favorites' : 'Add to favorites'}">${svg('star')}</button>` : ''}</div>`;
}
// ---------- links to one screen, for the address bar, the back button and sharing
const enc = encodeURIComponent, spot = p => [Math.round(p.x), Math.round(p.z), p.n].map(enc).join(',');
const trainHash = t => `#/train/${enc(t.route.id)}/${addDays(S.base, Math.round(t.day / 86400))}/${t.t0 - t.day}/${t.pat.s[0]}`;
function hashOf(v) {
  if (v.k === 'station' && v.n === net) { const s = net.stations[v.i]; return `#/${enc(s.a)}/${enc(s.n)}`; } if (v.k === 'line') return '#/line/' + enc(v.id); if (v.k === 'train') { const t = S.byKey.get(v.key); return t && t.net !== ferry ? trainHash(t) : ''; }
  if (v.k === 'plan' && v.from && v.to && v.from.n !== 'My location' && v.to.n !== 'My location') return `#/go/${spot(v.from)}/${spot(v.to)}`; return { alerts: '#/status/' + S.sys, reports: '#/reports', about: '#/about' }[v.k] || '';
}
/** Show the screen a link names. A link to a train works on the day it runs. */
async function openLink(h) {
  const [k, ...a] = h.replace(/^#\//, '').split('/').map(q => { try { return decodeURIComponent(q); } catch { return ''; } }), show = v => { S.view = v; S.follow = null; S.pick = null; paint(true); }, at = q => { const [x, z, ...n] = q.split(','); return Number.isFinite(+x) && Number.isFinite(+z) && n.length ? { x: +x, z: +z, n: n.join(',').slice(0, 80) } : null; };
  if (k === 'line' && net.routes.some(r => r.id === a[0]) && lineOf(lineId(net.routes.find(r => r.id === a[0])))) return ACT.line(a[0], true);
  if (k === 'train') { const [id, ymd, t0, s0] = a; if (id?.[0] === 'M' && !net.routes.some(r => r.id === id)) await needBuses(); const t = [...S.byKey.values()].find(t => t.route.id === id && String(addDays(S.base, Math.round(t.day / 86400))) === ymd && t.t0 - t.day === +t0 && String(t.pat.s[0]) === s0); if (t) return openTrain(t.key, false, true); show({ k: 'home' }); return toast(+ymd === S.base ? 'That train isn’t in today’s timetable.' : 'That train ran on another day.'); }
  if (k === 'go') { const from = at(a[0] || ''), to = at(a[1] || ''); if (from && to) { show({ k: 'plan', from, to, bus: true, res: null }); return solve(); } }
  if (k === 'status') { if (VIEW[a[0]]) setSys(a[0]); return show({ k: 'alerts' }); } if (k === 'reports' || k === 'about') return show({ k });
  const i = net.stations.findIndex(s => s.a === k && s.n === a[0]); if (i >= 0) return openStation('r' + i, true, true); show({ k: 'home' });
}
async function share(title, text, hash) {
  const url = location.origin + location.pathname + hash; try { if (navigator.share && phone()) return await navigator.share({ title, text, url }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Link copied'); } catch { toast('Your browser wouldn’t copy the link. Copy it from the address bar.'); }
}
// ---------- favorites: stations, lines and places, kept on this device and shown on the home screen as short buttons
const favKey = v => S.pick ? '' : v.k === 'station' && v.n === net ? v.n.stations[v.i].a + '|' + v.n.stations[v.i].n : v.k === 'line' && lineOf(v.id) ? 'line|' + v.id : v.k === 'place' && v.p.n !== 'My location' ? ['place', v.p.n, Math.round(v.p.x), Math.round(v.p.z), v.p.area || ''].join('|') : '';
function favs() {
  return S.saved.map(k => { const [a, b, x, z, area] = k.split('|'); if (a === 'line') { const r = net.routes.find(q => q.id === b); return r && { k, line: b, n: lineOf(b)?.title || r.n, mark: bul(r, 's') }; } if (a === 'place') return { k, n: b, p: { n: b, x: +x, z: +z, area } }; const i = net.stations.findIndex(s => s.a === a && s.n === b); return i >= 0 && { k, st: 'r' + i, n: nice(net.stations[i]), p: null }; }).filter(Boolean);
}
const chips = () => favs().map((f, i) => `<button data-do="fav:${i}">${f.mark || svg('star')}<span>${esc(f.n)}</span></button>`).join('');
// ---------- how full a Muni train or bus is, how long a BART train is, and which elevators are out
const CROWD = ['', 'Plenty of seats', 'Some seats left', 'Standing room only', 'Very full'], crowd = t => t.full == null || !t.live || !S.live || t.route.m === 'cable' || t.route.id === 'MF' ? 0 : [1, 1, 2, 3, 4, 4][t.full] || 0;
const PEOPLE = [2, 11, 20].map(x => `<path d="M${x + 3} 1.2a2.1 2.1 0 1 1 0 4.2 2.1 2.1 0 0 1 0-4.2zM${x - .6} 13V9.8a3.6 3.6 0 0 1 7.2 0V13z"/>`);
const seats = (t, k = crowd(t)) => k ? `<svg class="occ o${k}" viewBox="0 0 28 14" role="img" aria-label="${CROWD[k]}"><title>${CROWD[k]}</title>${PEOPLE.join('')}</svg>` : '', carsOf = t => S.live && t.live && t.cars ? `${t.cars} cars` : '';
const out = () => S.live && S.feed ? (S.outs?.ts === S.feed.ts ? S.outs : S.outs = Object.assign(outages(S.feed), { ts: S.feed.ts })) : [];
const outAt = s => out().filter(l => l.a === s.a && l.n === s.n);
// ---------- rider reports
const canReport = () => S.live && Array.isArray(S.feed?.reports), RIDER = on => (S.feed?.reports || []).filter(r => r.on === on && KINDS[r.kind]?.[on[0]]), ago = t => { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} hr ago`; };
/** What a report is about: a train that's still running or a station, or null when this page doesn't know it. */
function about(on) { const id = on.slice(2); if (on[0] === 't') { const t = S.byKey.get(id); return t && !t.gone && S.t > t.start - 900 && S.t < t.end + 300 ? { a: t.route.a, mark: bul(t.route, 's'), n: headsign(t), go: 'train:' + id, at: () => { const p = t.at(S.t, {}); return p && along(t.pat.shape, p.d, {}); } } : null; } const i = net.stations.findIndex(s => s.a + '|' + s.n === id), s = net.stations[i]; return s ? { a: s.a, mark: '', n: nice(s), go: 'station:r' + i, at: () => ({ x: s.x, z: s.z }) } : null; }
const reportsNow = a => (S.feed?.reports || []).map(r => ({ r, q: KINDS[r.kind]?.[r.on[0]] && about(r.on) })).filter(e => e.q && (!a || e.q.a === a));
const riders = n => `${n} rider${n > 1 ? 's' : ''}`;
/** Reports about the train or station on screen, each with a way to back it up or say it's over. */
const reportCards = on => RIDER(on).map(r => { const me = S.voted[on + r.kind]; return `<div class="note rider"><b>${KINDS[r.kind][on[0]]}</b><small>${riders(r.n)}, ${ago(r.last)}</small>${me ? '' : `<span class="yn"><button data-do="vote:${r.kind}|${on}">Still true</button><button data-do="over:${r.kind}|${on}">Not anymore</button></span>`}</div>`; }).join('');
const reportBtn = on => canReport() ? `<button class="btn" data-do="report:${on}">${svg('flag')}Report</button>` : '';

function departures(n, i, max = 3) {
  const list = idxOf(n)[i], G = new Map();
  for (const [t, j] of list) { if (t.gone || j === t.n - 1) continue; const d = t.dep(j); const k = t.route.id + '|' + (t.route.a === 'Caltrain' ? t.pat.d : t.route.a === 'BART' ? S.names(t) : t.pat.d); let g = G.get(k); if (!g) G.set(k, g = { r: t.route, dir: t.pat.d, next: [], last: null }); if (d >= S.t - 20) g.next.push([d, t, j]); if (d < 27.5 * 3600 && (!g.last || d > g.last[0])) g.last = [d, t, j]; }
  let out = [...G.values()].filter(g => g.next.length && Math.min(...g.next.map(q => q[0])) < S.t + 9000); for (const g of out) { g.next.sort((a, b) => a[0] - b[0]); }
  if (n.stations[i].a === 'Caltrain') { const m = new Map(); for (const g of out) { let e = m.get(g.dir); if (!e) m.set(g.dir, e = { r: g.r, dir: g.dir, next: [], last: g.last, cal: 1 }); e.next.push(...g.next); if (g.last && g.last[0] > e.last[0]) e.last = g.last; } out = [...m.values()]; for (const g of out) g.next.sort((a, b) => a[0] - b[0]); }
  return out.sort((a, b) => a.dir - b.dir || a.next[0][0] - b.next[0][0]).map(g => ({ ...g, next: g.next.slice(0, max) }));
}
/** Departures split by direction, the soonest direction first. */
const ways = (n, i, max) => { const m = new Map(); for (const g of departures(n, i, max).sort((a, b) => a.next[0][0] - b.next[0][0])) { const w = heading(g.next[0][1], g.next[0][2]); (m.get(w) || m.set(w, []).get(w)).push(g); } return [...m].sort((a, b) => a[0] < b[0] ? -1 : 1); };
const lateTag = (t, j) => !t.dl ? '' : behind(t, j) > 90 ? `<span class="late">${Math.round(behind(t, j) / 60)} min late</span>` : t.live && t.dl[j] <= 90 ? 'on time' : '';
const when = d => d - S.t < 45 ? '<b>Now</b>' : d - S.t > 5400 ? `<b>${short(d)}</b>` : `<b>${Math.max(1, mins(d - S.t))}</b> min`;
/** The next train and the one after it, written as one thing: "12, 24 min". */
const pair = (d, e) => d - S.t > 5400 || !(e - S.t < 5400) ? when(d) : `<b>${d - S.t < 45 ? 'Now' : Math.max(1, mins(d - S.t))}</b>, ${Math.max(1, mins(e - S.t))} min`;
const depRow = (g, full) => { const [d, t, j] = g.next[0], late = behind(t, j) > 90, sub = full ? [late && lateTag(t, j), carsOf(t), d === g.last[0] ? 'last one tonight' : g.last[0] - S.t < 7200 && `last ${hm(g.last[0])}`].filter(Boolean).join(', ') : ''; return `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span>${sub ? `<small>${sub}</small>` : ''}</span><span class="m">${seats(t)}${t.route.a === 'Caltrain' ? when(d) : pair(d, g.next[1]?.[0])}</span></button>`; };
const calRows = g => g.next.map(([d, t, j]) => `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>Train ${esc(t.no)}${behind(t, j) > 90 ? ', ' + lateTag(t, j) : ''}${d === g.last[0] ? ', last one tonight' : ''}</small></span><span class="m">${d - S.t < 3600 ? when(d) : `<b>${short(d)}</b>`}</span></button>`).join('');
const isLive = a => S.live && S.feed?.feeds?.[a]?.ok, srcLine = A => { const on = A.filter(isLive); return `<p class="src ${on.length ? 'on' : ''}">${on.length === A.length ? 'Live' : on.length ? `Live for ${on.join(' and ')}, timetable for the rest` : S.live ? 'Timetable, not live' : 'Timetable'}</p>`; };
const here = () => {
  if (S.here) return graph.near(S.here.x, S.here.z, 90000).filter(q => q.n.a === S.sys).filter((q, i, L) => L.findIndex(p => p.n.n === q.n.n) === i).slice(0, 2).map(q => ({ i: q.n.i, d: q.d }));
  return [];
};
function sourceNote() {
  const F = S.day.notes || {}; if (S.feed && S.live) { const off = Object.entries(S.feed.feeds || {}).filter(([, v]) => !v.ok).map(([k]) => k); return off.length ? `Live, except ${off.join(' and ')}, which ${off.length > 1 ? 'run' : 'runs'} on the timetable right now.` : 'Live from BART and 511.org.'; }
  const old = Object.entries(F).filter(([, v]) => v.lapsed).map(([k, v]) => `${k} from ${dayName(v.use)}, ${String(v.use).slice(0, 4)}`);
  return 'Trains here are placed by timetable, not live positions.' + (old.length ? ` The newest timetables here have expired, so it repeats ${old.join('; ')}.` : '');
}
const railId = new Set(), notices = () => { if (!railId.size) for (const r of net.routes) railId.add(r.id); return (S.feed?.alerts || []).filter(a => a.agency === S.sys && (a.agency !== 'Muni' || S.on.bus || !a.r?.length && !/^\W*\d/.test(a.title) || a.r?.some(r => railId.has(r)))).map(a => ({ ...a, k: kindOfAlert(a), w: alertText(a) })).filter(a => a.k !== 'info' && a.w[0]); };
/** BART and Caltrain trains out on the line that are at least 5 minutes behind, worst first. Muni's lines are judged by their gaps. */
const lateNow = () => S.sys === 'Muni' ? [] : [...S.byKey.values()].filter(t => t.dl && t.live && !t.gone && t.route.a === S.sys).map(t => { const p = t.at(S.t, {}), j = p ? p.next ?? p.stop : 0; return [t, p ? t.dl[j] : 0, j]; }).filter(q => q[1] >= 300 && q[1] < 7200).sort((a, b) => b[1] - a[1]);
const gapsNow = () => S.sys === 'Muni' ? gaps(S.day, idx, S.t) : [];
/** One line on the home screen, only when something is stopped or late right now. */
function banner() {
  if (!S.live || !S.feed) return ''; const A = notices(), a = A.find(q => q.k === 'stopped') || A.find(q => q.k === 'delay'), n = A.filter(q => q.k === 'stopped' || q.k === 'delay').length, L = a ? [] : lateNow(), G = a ? [] : gapsNow().filter(g => g.gap >= 1500); if (!a && !L.length && !G.length) return '';
  return `<button class="note ${a ? a.k : 'delay'} line" data-do="alerts"><b>${a ? esc(a.w[0]) : G.length ? gapWords(G, code) : `${L.length === 1 ? '1 train' : L.length + ' trains'} running late`}</b>${n > 1 ? `<i>+${n - 1}</i>` : ''}<span aria-hidden="true">›</span></button>`;
}
// ---------- the last train home
const homeOf = () => { const h = S.home; if (!h) return null; if (h.st) { const [a, m] = h.st.split('|'), i = net.stations.findIndex(s => s.a === a && s.n === m); if (i >= 0) return { ...nodeOf('r' + i), n: h.n }; } return h; };
const startOf = () => { if (S.leave) return S.leave; if (S.here) return S.here; const i = S.saved.map(k => k.split('|')).map(([a, m]) => net.stations.findIndex(s => s.a === a && s.n === m)).find(i => i >= 0); return i == null ? null : nodeOf('r' + i); };
/** Tonight's last trip home by train, worked out again every half minute: null without a home, `ask` until it knows where you are, `near` when you're there,
    `none` when there's no train tonight or it has gone. */
function lastHome() {
  const to = homeOf(), from = to && startOf(); if (!to) return null; onStreets(to); if (!from) return { to, ask: true }; onStreets(from); const k = [from.x | 0, from.z | 0, to.x | 0, to.z | 0, S.base, S.t / 30 | 0, S.feed?.ts].join(); if (S.lastK === k) return S.last;
  S.lastK = k; if (Math.hypot(from.x - to.x, from.z - to.z) < 1000) return S.last = { from, to, near: true };
  const j = lastTrip(graph, S.day, from, to, Math.max(S.t, 18 * 3600)) || (S.t < 18 * 3600 ? lastTrip(graph, S.day, from, to, S.t) : null); return S.last = j ? { from, to, j } : { from, to, none: true };
}
/** Muni's Owl buses are the only night buses in the timetables here, so they help only within San Francisco. */
const inSF = p => p.x > -9000 && p.x < 5700 && p.z > -7800 && p.z < 6900, owls = (L, t, go) => inSF(L.from) && inSF(L.to) ? `<button class="btn ${go} wide" data-do="owl">${t}</button>` : '<p class="mute" style="margin-top:10px">Night buses outside San Francisco aren’t in BayTrains. <a href="https://511.org" target="_blank" rel="noopener">Try 511.org</a></p>';
const boardAt = j => { const l = j.legs.find(q => q.trip); return [l.trip.dep(l.from), nice(l.trip.net.stations[l.trip.station(l.from)]), j.legs[0].trip ? 0 : j.legs[0].walk]; };
/** The home screen's line for it, from three hours before. Without a home it offers to set one, until that's turned down. */
function lastLine() {
  if (S.t < 19 * 3600) return ''; if (!S.home) return S.t > 20 * 3600 && !store.get('nohome', false) ? '<button class="note line" data-do="night"><b>Know when your last train home leaves</b><span aria-hidden="true">›</span></button>' : '';
  const L = lastHome(); if (!L || L.near) return ''; if (L.ask) return S.t > 20 * 3600 ? '<button class="note line" data-do="night"><b>See when your last train home leaves</b><span aria-hidden="true">›</span></button>' : ''; if (L.none) return S.t > 22 * 3600 ? '<button class="note stopped" data-do="night"><b>No more trains home tonight</b><small>See what else runs ›</small></button>' : '';
  const left = L.j.depart - S.t, [d, n, w] = boardAt(L.j); if (left > 10800) return '';
  return `<button class="note ${left < 900 ? 'stopped' : left < 2700 ? 'delay' : 'night'}" data-do="night"><b>Last train home: ${hm(d)}</b><small>${w > 90 ? `${dur(w)} walk to ${esc(n)}. ` : `From ${esc(n)}. `}${left < 90 ? 'Leave now.' : `Leave in ${dur(left - 30)}.`}</small></button>`;
}
const VIEWS = {
  home() {
    const L = here(), A = [...new Set(L.map(q => net.stations[q.i].a))];
    const a = banner(), b = goLine() + lastLine(), N = canReport() ? reportsNow(S.sys) : [], c = N.length ? `<button class="note rider line" data-do="reports"><b>${N.length === 1 ? `${KINDS[N[0].r.kind][N[0].r.on[0]]}: ${esc(N[0].q.n)}` : `${N.length} rider reports`}</b><span aria-hidden="true">›</span></button>` : ''; return (/note stopped/.test(a) ? a + b : b + a) + c + L.map(({ i, d }, k) => { const s = net.stations[i], W = ways(net, i, 6), each = k ? 1 : W.length > 1 ? 2 : 4; return `<section class="stop"><button data-do="station:r${i}"><b>${esc(nice(s))}</b>${d != null && d < 6000 ? `<small>${dur(Math.max(60, graph.onFoot(S.here, s, d)))} walk</small>` : ''}</button>${W.length ? W.map(([w, g]) => `<h3>${w}</h3>` + (s.a === 'Caltrain' ? g.flatMap(q => q.next).sort((a, b) => a[0] - b[0]).map(q => [q]) : g.map(q => q.next)).slice(0, each).map(next => depRow({ next })).join('')).join('') : '<p class="mute">No more trains tonight</p>'}</section>`; }).join('') + `<div class="lines">${lines().map(lineRow).join('') || '<p class="mute">No trains today</p>'}</div>` + (canLocate && !S.here ? '<button class="row" data-do="nearme"><span>Trains near me</span><span>›</span></button>' : '') + `<div class="foot">${srcLine(A.length ? A : [S.sys])}${S.live && S.feed ? '<button data-do="alerts">Service status</button>' : ''}</div>`;
  },
  line({ id, d }) {
    const L = lineOf(id); if (!L) return '<p class="mute">This line has no trains today.</p>'; const w = L.ways.find(q => q.d === d) || L.ways[0], q = lineState(L), turns = v => { const h = heading(v.t, 0); return h === heading(v.t, v.t.n - 2) ? h : ''; }, H = L.ways.map(turns), both = H.every(Boolean);
    return `<p class="mute">${q.freq}${q.say ? `. <span class="st ${q.k}">${q.say}</span>` : ''}</p><div class="seg two">${L.ways.map((v, i) => `<button data-do="way:${v.d}" aria-pressed="${v === w}">${both ? `<small>${H[i]}</small>` : ''}To ${esc(v.to)}</button>`).join('')}</div>
    <ol class="stops run" style="--c:${L.r.c}">${w.stops.map(i => { const N = nextAt(id, w.d, idx[i], S.t); return `<li><button data-do="station:r${i}"><span class="n">${esc(nice(net.stations[i]))}</span><span class="m">${N.length ? pair(N[0][0], N[1]?.[0]) : ''}</span></button></li>`; }).join('')}</ol>${srcLine([L.r.a])}`;
  },
  station({ n, i }) {
    const s = n.stations[i], G = ways(n, i, 3), id = kindOf(n) + i, near = (graphB || graph).near(s.x, s.z, 320).filter(q => !(q.n.net === n && q.n.i === i) && (q.n.net === net || S.on.bus && q.n.net === buses)).slice(0, 3);
    const on = n === net && `s:${s.a}|${s.n}`; return `<div class="acts"><button class="btn go" data-do="to:${id}">Get Directions</button>${on ? reportBtn(on) : ''}</div>${outAt(s).map(l => `<div class="note delay"><b>${esc(liftWords(l))}</b><small>From ${s.a === 'BART' ? 'BART' : 'Muni'}. Turn on Step-free in Directions to go around it.</small></div>`).join('')}${on ? reportCards(on) : ''}${G.map(([w, L]) => `<h2>${w}</h2>` + L.map(g => s.a === 'Caltrain' ? calRows(g) : depRow(g, 1)).join('')).join('')}${G.length ? srcLine([s.a]) : '<p class="mute">Nothing more leaves here today.</p>'}
    ${near.length ? `<h2>Other stops nearby</h2>` + near.map(q => `<button class="dep" data-do="station:${kindOf(q.n.net)}${q.n.i}"><span class="bs">${routesAt(q.n.net, q.n.i).slice(0, 3).map(r => bul(r, 's')).join('')}</span><span class="n">${esc(nice(q.n))}</span><span class="m sub">${q.n.a}</span></button>`).join('') : ''}`;
  },
  train({ key }) {
    const t = S.byKey.get(key); if (!t) return '<p>That train has finished its run.</p>';
    const p = t.at(S.t, {}), n = t.net, st = j => n.stations[t.station(j)]; let status, cur = -1;
    if (!p) status = S.t < t.start ? `Leaves ${esc(nice(st(0)))} at ${hm(t.start)}` : `Finished at ${hm(t.end)}`; else { cur = p.stop; status = p.held ? `At ${esc(nice(st(p.stop)))}` : `${esc(nice(st(p.next)))} in ${dur(Math.max(60, t.arr(p.next) - S.t))}`; }
    const how = t.live && S.live ? 'Live' : 'Timetable', late = lateTag(t, Math.max(0, cur)); let shown = 0; const rows = [];
    for (let j = Math.max(0, cur); j < t.n; j++) { const s = st(j), a = j ? t.arr(j) : t.dep(j), ch = (p || S.t < t.start) && shown < 3 && t.net === net ? changes(t, j).slice(0, 2) : []; if (ch.length) shown++; rows.push(`<li class="${j === cur ? 'here' : ''}"><time>${short(a)}</time><div><button class="st" data-do="station:${kindOf(n)}${t.station(j)}">${esc(nice(s))}</button>${ch.map(c => `<button class="chg" data-do="train:${c.t.key}">${bul(c.t.route, 's')}<span><b>${esc(headsign(c.t))}</b> ${mins(c.d - a)} min later${c.miss ? `<br><span class="warn">You’ll likely miss the ${short(c.miss)}m</span>` : c.d - a - c.w < 60 ? ', <span class="warn">tight</span>' : ''}</span></button>`).join('')}</div></li>`); }
    return `<p class="big">${status}</p><p class="src ${how === 'Live' ? 'on' : ''}" style="margin-top:2px">${heading(t, Math.max(0, cur))}. ${how}${late ? ', ' + late : ''}${t.no ? `, train ${esc(t.no)}` : ''}${carsOf(t) ? ', ' + carsOf(t) : ''}</p>${crowd(t) ? `<p class="crowd">${seats(t)}${CROWD[crowd(t)]}</p>` : ''}
    <div class="acts"><button class="btn ${S.follow === t ? '' : 'go'}" data-do="follow">${S.follow === t ? 'Stop riding' : 'Ride along'}</button><button class="btn" data-do="share:${key}">${svg('share')}Share</button>${p && t.net === net ? reportBtn('t:' + t.key) : ''}</div>${reportCards('t:' + t.key)}<ol class="stops" style="--c:${t.route.c}">${rows.join('')}</ol>`;
  },
  place({ p }) { onStreets(p); return `<p class="sub">${esc(p.area || 'San Francisco')}</p><button class="btn go wide" data-do="toP">Get Directions</button><h2>Closest stops</h2>` + graph.near(p.x, p.z, 2500).slice(0, 9).map(q => ({ ...q, w: graph.onFoot(p, q.n, q.d) })).sort((a, b) => a.w - b.w).slice(0, 4).map(q => `<button class="dep" data-do="station:r${q.n.i}"><span class="bs">${routesAt(net, q.n.i).slice(0, 3).map(r => bul(r, 's')).join('')}</span><span class="n">${esc(nice(q.n))}</span><span class="m sub">${Math.max(1, Math.round(q.w / 60))} min walk</span></button>`).join(''); },
  plan(v) {
    const f = (k, l) => `<button class="field ${S.pick === k ? 'on' : ''}" data-do="pick:${k}"><span>${l}</span><b class="${v[k] ? '' : 'ask'}">${v[k] ? esc(v[k].n) : k === 'from' && v.wait ? 'Finding you…' : 'Choose a place'}</b></button>`;
    let h = `<div class="ends">${f('from', 'From')}${f('to', 'To')}<button class="sw2" data-do="swap" aria-label="Swap start and end">${svg('swap')}</button></div><div class="seg slide"><button data-do="when">${v.at == null && !v.by ? 'Leave now' : `${v.by ? 'Arrive by' : 'Leave at'} ${hm(v.at ?? S.t)}`}</button><button data-do="bus">${v.bus !== false ? 'All transit' : 'Trains only'}</button><button data-do="step" aria-pressed="${!!S.step}">Step-free</button><button data-do="skip" aria-pressed="${!!v.skip}">Without BART</button></div>`;
    if (!v.to || !v.from && !v.wait) { const k = v.to ? 'from' : 'to', L = quick(v); h += `<h2>${k === 'from' ? 'Start from' : 'Go to'}</h2>` + (canLocate && (v.from || v.to)?.n !== 'My location' && !v.wait ? `<button class="row" data-do="endme:${k}"><span>My location</span><small></small></button>` : '') + L.map((q, i) => `<button class="row" data-do="endq:${k}|${i}"><span>${esc(q.n)}</span><small class="mute">${esc(q.sub || '')}</small></button>`).join('') + `<button class="row" data-do="pick:${k}"><span>Search or tap the map</span><span>›</span></button>`; }
    if (v.from && v.to && v.res) { const R = v.res;
      if (S.step) { const L = out(), names = [...new Set(L.map(l => l.n.replace(/ \/ .*/, '')))]; h += `<p class="mute" style="margin-top:12px">${names.length ? `Avoids broken elevators at ${names.length > 1 ? names.slice(0, -1).map(esc).join(', ') + ' and ' : ''}${esc(names[names.length - 1])}, and stops with steps.` : `Avoids stops with steps.${S.live && S.feed?.lifts ? ' No elevators are reported out.' : ' Elevator outages aren’t available right now.'}`}</p>`; }
      if (!v.skip && !v.mine && bartDown() && R.options.some(j => j.rides.some(l => l.trip.route.a === 'BART'))) h += '<button class="note stopped" data-do="skip"><b>BART has a stoppage</b><small>See ways to go without it ›</small></button>';
      if (R.walk) h += R.options.length ? `<p class="mute" style="margin-top:12px">Or walk the whole way in ${dur(R.walk)}.</p>` : `<p class="ok big" style="margin-top:12px">Walk there in ${dur(R.walk)}</p>`;
      if (!R.options.length && !(R.walk && R.walk < 1500)) h += `<p style="margin-top:14px">No trip found ${v.skip ? 'without BART ' : ''}${S.step ? 'without steps ' : ''}${v.by ? 'before' : 'in the four hours after'} ${hm(v.at ?? S.t)}. Try another time.</p>`;
      R.options.forEach((j, i) => { const F = fare(net, j), T = j.arrive - j.depart; h += `<button class="opt" data-do="opt:${i}" aria-expanded="${i === v.sel}"><div class="r"><b>${hm(j.depart).replace(/ [AP]M/, '')} to ${hm(j.arrive)}</b><span>${dur(T)}</span></div><div class="legs">${j.legs.filter(l => l.trip || l.walk > 45).map(l => l.trip ? `<i style="--c:${l.trip.route.c};--t:${l.trip.route.t};flex:${Math.max(4, (l.trip.arr(l.to) - l.trip.dep(l.from)) / T * 100)}">${esc(code(l.trip.route))}</i>` : `<i class="w" style="flex:${Math.max(3, l.walk / T * 100)}"></i>`).join('')}</div><small class="mute">${F.total ? '$' + (F.total / 100).toFixed(2) + ', ' : ''}${j.changes ? j.changes + (j.changes > 1 ? ' changes' : ' change') : 'no changes'}${changesOf(j).some(c => c.k === 'miss') ? ', <span class="warn">a change won’t work</span>' : changesOf(j).some(c => c.k === 'tight') ? ', <span class="warn">tight change</span>' : ''}</small></button>`; if (i === v.sel) h += steps(j, v, F) + remind(j, v); });
      if (v.skip && v.bus !== false) h += `<p class="mute" style="margin-top:12px">${ac ? 'AC Transit buses and ferries follow the timetable here, not live times.' : 'AC Transit’s buses didn’t load, so their trips are missing.'} When BART stops, they fill up fast. <a href="https://www.actransit.org/rider-alerts" target="_blank" rel="noopener">AC Transit alerts</a></p>`;
    }
    return h;
  },
  reach(v) { return `<p><b>${v.res.n} stations</b> within ${v.mins} minutes of <b>${esc(v.p.n)}</b>, walking included.</p><div class="seg" style="margin-bottom:14px">${[15, 30, 45, 60].map(m => `<button data-do="mins:${m}" aria-pressed="${m === v.mins}" style="flex:1">${m}</button>`).join('')}</div>`; },
  time(v) { return v.trip ? `<div class="seg"><button data-do="mode:leave" aria-pressed="${!v.trip.by}" style="flex:1">Leave at</button><button data-do="mode:by" aria-pressed="${!!v.trip.by}" style="flex:1">Arrive by</button></div>` : ''; },
  menu() {
    const sw = (k, l) => `<button class="row" data-do="layer:${k}" aria-pressed="${k === 'all' ? S.all : !!S.on.bus}"><span>${l}</span><span class="sw"></span></button>`, row = (d, l, v = '') => `<button class="row" data-do="${d}"><span>${l}</span><span>${v} ›</span></button>`, n = S.live && S.feed;
    return sw('all', 'Show all three systems') + sw('bus', 'Muni buses') + `<h2>More</h2>` + row('time', 'Another time', S.live ? '' : hm(S.t)) + row('night', 'Last train home') + row('reachfrom', 'How far can I get?') + (n ? row('alerts', 'Service status') : '') + (canReport() ? row('reports', 'Rider reports', reportsNow().length || '') : '') + row('flat', world.goal.pitch > 1.3 ? 'Tilt the map' : 'Flat map') + (matchMedia('(display-mode:standalone)').matches || navigator.standalone ? '' : row('install', 'Add to home screen')) + row('about', 'About');
  },
  alerts() {
    if (!S.live || !S.feed) return '<p>Service status needs live data, which isn’t available right now.</p>'; const A = notices(), of = k => A.filter(a => a.k === k), now = [...of('stopped'), ...of('delay')], late = lateNow(), G = gapsNow(), gone = (S.feed.cancelled || []).map(k => S.byKey.get(k)).filter(t => t && t.route.a === S.sys && (t.route.m !== 'bus' || S.on.bus) && t.end > S.t && t.start < S.t + 7200).sort((a, b) => a.start - b.start);
    const card = a => `<div class="note ${a.k}"><b>${esc(a.w[0])}</b>${a.w[1] ? `<small>${esc(a.w[1])}</small>` : ''}</div>`, sec = (h, L) => L.length ? `<h2>${h}</h2>${L.join('')}` : '';
    return `<div class="seg">${['BART', 'Caltrain', 'Muni'].map(q => `<button data-do="status:${q}" aria-pressed="${q === S.sys}">${q}</button>`).join('')}</div>` + sec('Right now', now.map(card)) + (([a, b]) => a ? `<p class="ok">${a}</p>${b ? `<p class="mute">${b}</p>` : ''}` : '')(summary(S.sys, { late: late.length, gap: G.length ? gapWords(G, code) : '', gone: gone.length, posted: now.length }))
      + sec('Long gaps', G.slice(0, 8).map(({ t, j, gap }) => `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>${heading(t, j)}, next at ${esc(nice(net.stations[t.station(j)]))}</small></span><span class="m late"><b>${Math.round(gap / 60)}</b> min gap</span></button>`))
      + sec('Running late', late.slice(0, 12).map(([t, d, j]) => `<button class="dep" data-do="train:${t.key}">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>${heading(t, j)}</small></span><span class="m late"><b>${Math.round(d / 60)}</b> min late</span></button>`))
      + sec('Cancelled', gone.slice(0, 12).map(t => `<div class="dep">${bul(t.route)}<span><span class="n">${esc(headsign(t))}</span><small>${heading(t)} from ${esc(nice(t.net.stations[t.station(0)]))}</small></span><span class="m"><b>${hm(t.start)}</b></span></div>`))
      + (S.sys === 'BART' && of('stopped').length ? '<button class="btn go wide" data-do="planb">Find a way without BART</button>' : '') + sec('Planned', of('planned').map(card)) + sec('Elevators out', S.sys === 'BART' && S.feed.lifts ? S.feed.lifts.map(l => { const i = net.stations.findIndex(s => s.a === l.a && s.n === l.n); return `<button class="dep" data-do="station:r${i}"><span class="ic">${svg('lift')}</span><span><span class="n">${esc(l.n)}</span><small>${esc(liftWords(l))}</small></span><span class="m">›</span></button>`; }) : of('lift').map(card)) + sec('Stops moved or closed', of('stop').slice(0, 40).map(card)) + `<p class="mute" style="margin-top:14px">From ${S.sys === 'BART' ? 'BART' : '511.org'}. ${S.sys === 'Muni' ? 'A gap is the time since the last train on that line, worked out from live positions.' : 'Late trains are worked out from live predictions.'}</p>`;
  },
  night() {
    const L = lastHome(), h = S.home, mine = h ? (L.from ? `<h2>Leaving from</h2><div class="mine"><b>${esc(L.from.n)}</b><button data-do="setleave">Change</button></div>` : '') + `<h2>Home</h2><div class="mine"><b>${esc(h.n)}</b><button data-do="sethome">Change</button><button data-do="nohome">Remove</button></div><p class="mute">Saved only on this device.</p>` : '';
    if (!h) return `<p>Set your home, and from three hours before, the home screen will show when the last train that gets you there leaves.</p><button class="btn go wide" data-do="sethome">Set my home</button>${S.t > 20 * 3600 && !store.get('nohome', false) ? '<button class="btn wide" data-do="nohome">Don’t show this at night</button>' : ''}<p class="mute" style="margin-top:12px">Your home is saved only on this device.</p>`;
    if (L.ask) return `<p>Where will you leave from?</p>${canLocate ? '<button class="btn go wide" data-do="nearme">Use my location</button>' : ''}<button class="btn wide" data-do="setleave">Choose a place</button>` + mine;
    if (L.near) return `<p class="ok">You’re already close to home.</p>` + mine;
    if (L.none) return `<p class="ok">${S.t > 19 * 3600 ? 'No more trains get you home tonight.' : 'No trains get you there tonight.'}</p><p class="mute">From ${esc(L.from.n)}, with up to a 30-minute walk at each end.</p>${owls(L, 'See night buses', 'go')}` + mine;
    const { j } = L; return `<p class="ok big">Leave ${esc(L.from.n === 'My location' ? 'here' : L.from.n)} by ${hm(j.depart)}</p><p class="mute">Home at ${hm(j.arrive)}. ${j.slack < 180 ? '<span class="warn">Tight change, so the one before is safer.</span>' : S.live && j.rides.some(l => l.trip.live) ? 'Includes live delays.' : 'By tonight’s timetable.'}</p>${steps(j, L, fare(net, j))}${owls(L, 'If you miss it: night buses', '')}` + mine;
  },
  report({ on }) {
    const q = about(on); if (!q) return '<p>That train has finished its run.</p>'; const L = Object.entries(KINDS).filter(([k, d]) => d[on[0]] && (k !== 'bikes' || q.a === 'Caltrain'));
    return `<p class="what">${q.mark}<span>${esc(q.n)}</span></p>${[['', L.filter(e => !e[1].safe)], ['Safety', L.filter(e => e[1].safe)]].map(([h, l]) => (h ? `<h2>${h}</h2>` : '') + `<div class="kinds">${l.map(([k, d]) => `<button data-do="vote:${k}|${on}">${svg(k)}<span>${d[on[0]]}</span></button>`).join('')}</div>`).join('')}<p class="mute">In danger? <a href="tel:911">Call 911</a>.${q.a === 'BART' ? ' BART Police: <a href="tel:+15104647000">510-464-7000</a>, or text <a href="sms:+15102000992">510-200-0992</a> if it’s not urgent.' : ''}</p>`;
  },
  reports() {
    const L = reportsNow(); return `<p class="mute">From riders on trains and at stations. Not checked by anyone.</p>${L.length ? L.slice(0, 40).map(({ r, q }) => `<button class="dep" data-do="${q.go}"><span class="ic">${svg(r.kind)}</span><span><span class="n">${KINDS[r.kind][r.on[0]]}</span><small>${q.mark}${esc(q.n)}</small></span><span class="m"><small>${riders(r.n)}<br>${ago(r.last)}</small></span></button>`).join('') : '<p class="ok">Nothing reported right now.</p>'}<p class="mute" style="margin-top:14px">To report something, tap your train or station, then Report.</p>`;
  },
  where(v) {
    const u = navigator.userAgent, ios = onApple(), app = /CriOS/.test(u) ? 'Chrome' : /FxiOS/.test(u) ? 'Firefox' : /EdgiOS/.test(u) ? 'Edge' : /GSA/.test(u) ? 'Google' : '', mac = /Macintosh/.test(u), chrome_ = /Chrome\//.test(u);
    const how = ios ? app ? ['Open your phone’s Settings, then Apps.', `Tap ${app}, then Location.`, 'Choose While Using the App.', 'Come back here and tap Ask again, then Allow.'] : ['Open your phone’s Settings, then Apps, then Safari.', 'Under Settings for Websites, tap Location and choose Ask or Allow.', 'Come back here and tap Ask again, then Allow.']
      : [chrome_ ? 'Tap or click the icon at the left of the web address.' : 'Open this site’s settings from the address bar.', 'Turn on Location for this site.', ...(mac ? ['If it’s already on, open System Settings, Privacy & Security, Location Services, and turn on your browser.'] : /Android/.test(u) ? ['If it’s already on, turn on Location in your phone’s quick settings.'] : []), 'Come back here and choose Ask again.'];
    return `<p>${v.still ? 'Your browser is still blocking it.' : 'Your browser is blocking your location for this site, so it won’t show the question.'} To turn it on:</p><ol class="how">${how.map(q => `<li>${q}</li>`).join('')}</ol><button class="btn go wide" data-do="askagain">Ask again</button><p class="mute" style="margin-top:12px">Your location stays on this device.</p>`;
  },
  install() { const ios = /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1; return `<p>BayTrains can open from your home screen like an app, with nothing to install from a store.</p><ol class="how">${(ios ? ['In Safari, tap the Share button.', 'Tap Add to Home Screen, then Add.'] : phone() ? ['Open your browser’s menu.', 'Tap Add to home screen or Install app.'] : ['In Chrome or Edge, click the install button at the end of the address bar.', 'In Safari, choose File, then Add to Dock.']).map(q => `<li>${q}</li>`).join('')}</ol>${ios ? '<p class="mute">On an iPhone, alerts work only from the home screen version.</p>' : ''}`; },
  about() { const f = net.feeds; return `<p><b>BayTrains</b> shows every BART, Muni and Caltrain train on the hills they run through. ${sourceNote()}</p>
    <p class="mute" style="margin-top:10px">BART doesn’t publish train positions, so its trains are placed from arrival predictions. Between updates, all trains move by the timetable plus their delay.</p>
    <p class="mute" style="margin-top:10px">Fares are adult Clipper estimates. Timetables run to ${f.bart.end} for BART, ${f.caltrain.end} for Caltrain and ${f.muni.end} for Muni${f.ferry ? `, ${f.ferry.end} for SF Bay Ferry` : ''}${f.ac ? `, ${f.ac.end} for AC Transit` : ''}. Buildings, streets and parks: Overture Maps, © OpenStreetMap contributors. Hills: AWS Terrain Tiles, drawn 1.5 times taller. Not affiliated with any agency.</p><p class="mute" style="margin-top:10px">Crowding comes from Muni’s own counters. Step-free stops come from each agency’s list, so check with the agency if you depend on it.</p>`; },
};
/** Trains of the other systems someone on `t` could change to at stop `j`. `miss` is the departure they'd have caught if everything were on time. */
function changes(t, j) {
  const me = t.station(j), a = j ? t.arr(j) : t.dep(j), was = a - (t.dl ? t.dl[j] : 0), out = [], lost = new Map(); if (t.net !== net) return out;
  for (const [m, w] of [[me, 40], ...graph.foot[me]]) { const s = net.stations[m]; if (s.a === t.route.a) continue; for (const [q, k] of idx[m]) { const d = q.dep(k); if (k === q.n - 1 || q.gone || d < a - 1500 || d > a + 1800 || q.route.m === 'cable') continue; const key = q.route.a === 'Caltrain' ? 'C' + q.pat.d : q.route.id + q.pat.d; if (d < a + w) { if (S.live && t.live && d > S.t && d - (q.dl ? q.dl[k] : 0) >= was + w && !(lost.get(key) < d)) lost.set(key, d); continue; } const e = out.find(x => x.key === key); if (!e) out.push({ key, d, t: q, w }); else if (d < e.d) { e.d = d; e.t = q; e.w = w; } } }
  for (const o of out) if (o.d - lost.get(o.key) > 240 && o.t.route.a !== 'Muni') o.miss = lost.get(o.key);
  const big = out.filter(o => o.t.route.a !== 'Muni' || t.route.a === 'Caltrain'); return (big.length ? big : t.route.a === 'BART' ? [] : out).sort((x, y) => x.d - y.d).slice(0, 3);
}
/** The next run after a planned one that also goes where it was going. */
function after(l) { const n = l.trip.net, to = l.trip.station(l.to), d0 = l.trip.dep(l.from); let b = null; for (const [t, j] of idxOf(n)[l.trip.station(l.from)]) { if (t.gone || t === l.trip || t.route.m !== l.trip.route.m) continue; const d = t.dep(j); if (d <= d0 + 30 || b && d >= b) continue; for (let k = j + 1; k < t.n; k++) if (t.station(k) === to) { b = d; break; } } return b; }
const stopName = (l, e) => nice(l.trip.net.stations[l.trip.station(l[e])]);
function steps(j, v, F) {
  const li = [], C = changesOf(j); let clock = j.depart + 30;
  j.legs.forEach((l, i) => { if (l.trip) { const e = l.trip, c = C.find(q => q.l === l), way = e.net === ferry || e.route.a === 'AC Transit' ? '' : heading(e, l.from) + ', ', next = c && c.k !== 'ok' && after(l), row = `${bul(e.route, 's')}<span><b>${esc(headsign(e))}</b> ${[way + `${l.to - l.from} stop${l.to - l.from > 1 ? 's' : ''}`, carsOf(e), crowd(e) ? CROWD[crowd(e)].toLowerCase() : ''].filter(Boolean).join(', ')}</span>`; clock = e.arr(l.to);
    li.push(`<li><time>${short(e.dep(l.from))}</time><div><b>${esc(stopName(l, 'from'))}</b>${way ? `<button class="chg" data-do="train:${e.key}">${row}</button>` : `<div class="chg">${row}</div>`}${c ? `<span class="${c.k === 'ok' ? 'mute' : 'warn'}">${c.say}${next && !/\.$/.test(c.say) ? '.' : ''}${next ? ` Next one at ${hm(next)}.` : ''}</span>` : ''}</div></li><li><time>${short(e.arr(l.to))}</time><div>Get off at <b>${esc(stopName(l, 'to'))}</b></div></li>`); } else if (l.walk > 45) { li.push(`<li><time>${short(clock)}</time><div>Walk ${dur(l.walk)}${i === j.legs.length - 1 ? ' to ' + esc(v.to.n) : ''}</div></li>`); clock += l.walk; } });
  return `<ol class="steps">${li.join('')}</ol><small class="mute">Fare: ${F.parts.map(p => `${p[0]} ${p[1] ? '$' + (p[1] / 100).toFixed(2) : p[0] === 'Ferry' ? 'free' : 'unknown'}`).join(', ')}${F.off ? `, less $${(F.off / 100).toFixed(2)} transfer discount` : ''}</small>`;
}

// ---------- a trip someone is taking: a reminder to leave, then what to do next, on the home screen
const mine = j => S.go?.j.key === j.key, onDay = () => S.live && S.ymd === pacific(Date.now()).ymd;
const remind = (j, v) => !onDay() || leaveAt(j) < S.t - 600 ? '' : `<div class="acts trip"><button class="btn ${mine(j) ? '' : 'go'}" data-do="${mine(j) ? 'stopgo' : 'startgo'}">${svg('bell')}${mine(j) ? 'Stop reminders' : leaveAt(j) - S.t < 150 ? 'Guide me' : 'Tell me when to leave'}</button><button class="btn" data-do="ics" aria-label="Add to calendar">${svg('cal')}</button><button class="btn" data-do="sharego" aria-label="Share this trip">${svg('share')}</button></div>`;
/** The home screen's line for it. */
function goLine() {
  const G = S.go; if (!G || !onDay()) return ''; const q = stage(G.j, S.t), left = q.at - S.t, l = q.l, C = changesOf(G.j), c = C.find(e => e.p === l), bad = C.find(e => (e.k === 'miss' || e.k === 'tight') && e.l.trip.dep(e.l.from) > S.t), at = hm(l.trip.dep(l.from));
  if (l.trip.gone && q.k !== 'done') return `<button class="note stopped" data-do="mytrip"><b>Your ${at} is cancelled</b><small>Open your trip to find another ›</small></button>`;
  const [h, t] = q.k === 'before' ? [left < 90 ? 'Leave now' : `Leave in ${dur(left)}`, `${at} from ${stopName(l, 'from')}, to ${G.to.n}`] : q.k === 'wait' ? [`Your ${at} leaves in ${dur(Math.max(60, left))}`, `From ${stopName(l, 'from')}, ${headsign(l.trip)}`] : q.k === 'ride' ? [`Get off at ${stopName(l, 'to')} in ${dur(Math.max(60, left))}`, c ? c.say : `You’ll be at ${G.to.n} by ${hm(G.j.legs.at(-1).trip ? l.trip.arr(l.to) : l.trip.arr(l.to) + G.j.legs.at(-1).walk)}`] : q.k === 'walk' ? [`Walk to ${G.to.n}`, `About ${dur(Math.max(60, left))}`] : ['', '']; if (!h) return '';
  return `<button class="note ${bad ? 'delay' : 'night'} trip" data-do="mytrip"><b>${esc(h)}</b><small>${esc(t)}${bad && bad !== c ? `. ${bad.k === 'miss' ? 'A change later won’t work' : 'Tight change later'}` : ''} ›</small></button>`;
}
const legsOut = j => j.legs.map(l => l.trip ? { t: l.trip.key, f: l.from, o: l.to } : { walk: l.walk, a: l.a, b: l.b });
function saveGo() { const G = S.go; store.set('trip', G && { day: S.base, built: net.built, from: G.from, to: G.to, legs: legsOut(G.j), said: [...G.said], arrive: G.j.arrive, depart: G.j.depart, key: G.j.key }); }
/** Pick a trip back up after the page was closed, if it's still going on. */
async function resumeGo() {
  const q = store.get('trip', null); if (!q || q.day !== S.base || q.built !== net.built || S.t > q.arrive + 1800) { if (q) store.set('trip', null); return; } if (q.legs.some(l => l.t && l.t[0] !== 'r')) await needBuses(true); if (q.legs.some(l => l.t?.[0] === 'a')) await needAc();
  const legs = q.legs.map(l => l.t ? { trip: S.byKey.get(l.t), from: l.f, to: l.o } : l); if (legs.some(l => 'trip' in l && !l.trip)) return; const rides = legs.filter(l => l.trip); S.go = { from: q.from, to: q.to, said: new Set(q.said), j: { legs, rides, depart: q.depart, arrive: q.arrive, walk: legs.reduce((s, l) => s + (l.walk || 0), 0), slack: Infinity, changes: rides.length - 1, key: q.key } }; watch(); paint();
}
/** Every few seconds, also while the page is in the background: say what's due. */
function watch() {
  const G = S.go; if (!G) return; if (S.live) setClock(Date.now()); if (!onDay()) return; if (stage(G.j, S.t).k === 'done' && S.t > stage(G.j, S.t).at + 60) { S.go = null; saveGo(); return paint(); }
  for (const q of due(G.j, S.t, G.said, (l, e) => stopName(l, e).replace(/ \/ .*/, ''), hm)) { G.said.add(q.id); saveGo(); tell(q); }
}
setInterval(watch, 4000);
async function tell({ id, title, text }) {
  toast(`${title}. ${text}`); if (!('Notification' in window) || Notification.permission !== 'granted') return; const o = { body: text, icon: 'icon-192.png', badge: 'icon-192.png', tag: id };
  try { const r = await navigator.serviceWorker?.getRegistration(); if (r) await r.showNotification(title, o); else new Notification(title, o); } catch { /* the toast still shows */ }
}
async function startGo() {
  const v = S.view, j = v.res?.options[v.sel]; if (!j) return; S.go = { j, from: v.from, to: v.to, said: new Set(leaveAt(j) < S.t ? ['leave'] : []) }; saveGo(); paint(); let ok = false;
  try { if ('Notification' in window && window === window.top) { ok = await Notification.requestPermission() === 'granted'; if (ok && 'serviceWorker' in navigator) await navigator.serviceWorker.register('sw.js'); } } catch { ok = false; }
  toast(ok ? 'You’ll get an alert while BayTrains is open. For one that works when it’s closed, add it to your calendar.' : 'It’s on your home screen here. For an alert when BayTrains is closed, add it to your calendar.');
}
function toCalendar() {
  const v = S.view, j = v.res?.options[v.sel]; if (!j) return; const l = j.legs.find(q => q.trip), a = document.createElement('a'), at = s => epochOf(S.base, s);
  a.href = URL.createObjectURL(new Blob([calendar({ title: `Leave for ${v.to.n}`, text: `${hm(l.trip.dep(l.from))} ${headsign(l.trip)} from ${stopName(l, 'from')}. By the timetable when you saved it, so check BayTrains for delays.`, start: at(leaveAt(j)), end: at(j.arrive) })], { type: 'text/calendar' })); a.download = 'baytrains-trip.ics'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 20000);
}
const bartDown = () => S.live && (S.feed?.alerts || []).some(a => a.agency === 'BART' && kindOfAlert(a) === 'stopped');

// ---------- planning and reach
let busesIn = null; function needBuses(quiet) {
  if (!busesIn && !quiet) toast('Loading buses and ferries'); return busesIn ||= Promise.all([json('data/buses.json'), json('data/ferry.json')]).then(([b, f]) => { buses = decode(b); ferry = decode(f); graphB = new Graph([net, buses, ferry], streets); S.bday = buildDay(buses, S.base, 'b'); S.fday = buildDay(ferry, S.base, 'f'); for (const t of [...S.bday, ...S.fday]) S.byKey.set(t.key, t); idxB = index(buses, S.bday); idxF = index(ferry, S.fday); if (S.feed) applyLive(); }, e => { busesIn = null; throw e; });
}
/** AC Transit's buses, only for trips without BART: they're the other way across the bay, and a big download. */
let acIn = null; const needAc = () => acIn ||= json('data/acbus.json').then(a => { ac = decode(a); graphA = new Graph([net, buses, ferry, ac], streets); S.aday = buildDay(ac, S.base, 'a'); for (const t of S.aday) S.byKey.set(t.key, t); idxA = index(ac, S.aday); }, () => { acIn = null; });
async function solve(quiet) {
  const v = S.view; if (v.k !== 'plan') return; S.pick = null; if (!v.from || !v.to) return paint(true); const at = v.at ?? S.t;
  if (v.bus !== false) { await needBuses(); if (v.skip) await needAc(); } const wide = v.bus !== false && v.skip && ac, g = wide ? graphA : v.bus !== false ? graphB : graph, tr = v.bus !== false ? S.day.concat(S.bday, S.fday, wide ? S.aday : []) : S.day; if (S.view !== v || S.pick) return; v.mine = false; v.solved = S.t;
  const skip = v.skip ? 'BART' : '', flat = !!S.step, go_ = () => plan(g, tr, v.from, v.to, at, { buses: v.bus !== false, arriveBy: !!v.by, skip, rules: flat ? rules(g.nodes, net, out()) : null });
  const ready = await Promise.race([walks(g, v, skip, flat), new Promise(r => setTimeout(r, 4000, false))]); if (S.view !== v || S.pick) return; let res = go_();
  for (let k = 0; ready && k < 3 && await g.pave(res.options, flat); k++) res = go_(); if (S.view !== v || S.pick) return; paths(res, v, flat); v.res = res; v.sel = 0; paint(!quiet); if (quiet) return marks(); frameTrip(); setTimeout(() => { if (S.view === v && $('hits').hidden) steps_.set(hashOf(v)); }, 200);
}
/** Load the streets around both ends of a trip, so its walks follow them. False if they can't be had, and then walks are estimates. */
const streets = new Streets(f => get('data/walk/' + f).then(r => { if (!r.ok) throw Error(f); return f.endsWith('.json') ? r.json() : r.arrayBuffer(); }));
async function walks(g, v, skip, flat) {
  if (g.flat !== flat) { g.flat = flat; g.paved.clear(); } const d = Math.hypot(v.from.x - v.to.x, v.from.z - v.to.z);
  try { await Promise.all([v.from, v.to].map((p, i) => streets.from(p, Math.min(6500, Math.max(g.spread(p, skip), !i && d < 3200 ? d : 0) * 1.1 + 250), flat))); return true; } catch { return false; }
}
const asked_ = new Set(), onStreets = p => { const k = `${Math.round(p.x)},${Math.round(p.z)}`; if (asked_.has(k)) return; asked_.add(k); streets.from(p, 1600, graph.flat).then(() => { S.lastK = null; paint(); }, () => asked_.delete(k)); };      // walking times on screen turn exact once the streets around are in
function paths(res, v, flat) {
  const A = streets.known(v.from, flat), B = streets.known(v.to, flat), g = v.bus !== false ? v.skip && graphA || graphB : graph; if (res.walk) { res.walk = A?.seconds(v.to) ?? res.walk; res.path = A?.path(v.to); }
  for (const j of res.options) for (const l of j.legs) if (!l.trip) { if (l.a === -1) l.path = A?.path(g.nodes[l.b]); else if (l.b === -2) l.path = B?.path(g.nodes[l.a])?.reverse(); }
}
function frameTrip() { const j = S.view.res?.options[S.view.sel]; if (!j) { if (S.view.res?.path) fit(S.view.res.path.map(([x, z]) => ({ x, z }))); return; } const P = []; for (const l of j.legs) if (l.trip) { const o = {}; for (let u = 0; u <= 8; u++) { const M = l.trip.pat.m; along(l.trip.pat.shape, M[l.from] + (M[l.to] - M[l.from]) * u / 8, o); P.push({ x: o.x, z: o.z }); } } fit(P.concat(S.view.from, S.view.to)); }
function reach(p, m = 30) { const v = { k: 'reach', p, mins: m, at: S.t }; solveReach(v); return v; }
function solveReach(v) {
  v.at = S.t; const B = S.on.bus && graphB, g = B ? graphB : graph, C = connections(g, B ? S.day.concat(S.bday) : S.day, v.at, v.at + v.mins * 60, () => true), r = scan(g, C, g.access(v.p), v.at), L = [], far = []; let n = 0; v.at0 = v.at;
  const lim = v.mins * 60; g.nodes.forEach((q, i) => { const t = r.arr[i] - v.at; if (t > lim) return; if (q.net === net) { n++; far.push({ i: q.i, t }); } L.push({ x: q.x, z: q.z, t: t / lim, r: Math.min(1100, (lim - t) * WALK / DETOUR) }); }); L.push({ x: v.p.x, z: v.p.z, t: 0, r: Math.min(1600, lim * WALK / DETOUR) });
  far.sort((a, b) => Math.hypot(net.stations[b.i].x - v.p.x, net.stations[b.i].z - v.p.z) - Math.hypot(net.stations[a.i].x - v.p.x, net.stations[a.i].z - v.p.z)); v.res = { n, far: far.slice(0, 8), L };
}
function marks() {
  const v = S.view, J = v.k === 'plan' && !S.pick && v.res?.options[v.sel]; S.trip = J ? new Set(J.legs.filter(l => l.trip).map(l => l.trip.key)) : v.k === 'reach' ? new Set() : null; world.reach(v.k === 'reach' ? v.res.L : null); const hl = [];
  if (v.k === 'plan' && v.res?.options[v.sel]) { const j = v.res.options[v.sel], pt = n => n < 0 ? null : (graphB || graph).nodes[n]; for (const l of j.legs) { if (l.trip) { const M = l.trip.pat.m, sh = l.trip.pat.shape, la = laneOf(l.trip); hl.push({ shape: sh, from: M[l.from], to: M[l.to], color: S.night > .5 ? '#ffffff' : '#13242c', wide: 1, lane: la, cap: cap(l.trip.route), r: l.trip.route, under: 1 }, { shape: sh, from: M[l.from], to: M[l.to], color: l.trip.route.a === 'Caltrain' ? '#d8334a' : l.trip.route.c, lane: la, cap: cap(l.trip.route), r: l.trip.route }); } else { const a = l.a === -1 ? v.from : pt(l.a), b = l.b === -2 ? v.to : pt(l.b); if (a && b) hl.push({ a, b, path: l.path, color: S.night > .5 ? '#ffffff' : '#13242c' }); } } }
  else if (v.k === 'plan' && !S.pick && v.res?.path) hl.push({ path: v.res.path, color: S.night > .5 ? '#ffffff' : '#13242c' });
  if (v.k === 'train') { const t = S.byKey.get(v.key); if (t) hl.push({ shape: t.pat.shape, at: t.at(S.t, {})?.d ?? t.pat.m[0], from: t.pat.m[0], to: t.pat.m[t.n - 1], color: t.route.a === 'Caltrain' ? '#d8334a' : t.route.c, lane: laneOf(t), cap: cap(t.route), r: t.route }); }
  world.route(hl); const ft = v.k === 'train' && S.byKey.get(v.key), focus = S.only || (ft && lineId(ft.route)); world.dim(r => { if (!shows(r.a)) return false; if (v.k === 'reach') return false; if (v.k === 'plan' && v.res?.options[v.sel]) return false; return !focus || lineId(r) === focus; }); for (const m of world.tracks) { const r = m.userData.route; m.visible = shows(r.a) && (v.k !== 'train' || !focus || lineId(r) === focus); }
  world.rails?.mark(shows, focus, v.k !== 'reach' && !J);
}
const laneOf = t => t.pat.d ? -t.route.l : t.route.l;

// ---------- camera moves
function fly(p, dist, extra = {}) { Object.assign(world.goal, { x: p.x, z: p.z }, dist ? { dist } : {}, extra); world.glide = .7; }
function fit(P) { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; for (const p of P) { a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.z); d = Math.max(d, p.z); } const s = Math.max(b - a, (d - c) * 1.2, 900), w = phone() ? 1.5 * innerHeight / Math.max(230, innerHeight - Math.min(sh, innerHeight * .6) - 60) : 1.75; fly({ x: (a + b) / 2, z: (c + d) / 2 }, s * w, { yaw: 0, pitch: 1.05 }); }
const land = (v, link) => { if (link) { S.view = v; S.pick = null; paint(true); } else go(v); };          // a link's step is in the browser's history already
function openStation(id, move = true, link) { const n = id[0] === 'r' ? net : buses, i = +id.slice(1); setSys(n.stations[i].a); S.follow = null; land({ k: 'station', n, i }, link); if (move) fly(n.stations[i], Math.min(world.goal.dist, 1900)); }
function openTrain(key, ride, link) { const t = S.byKey.get(key); if (!t || t.net === ferry) return; setSys(t.route.a); S.only = null; S.follow = ride ? t : null; S.track = null; land({ k: 'train', key }, link); const p = t.at(S.t, {}); if (p) { if (ride) rideCam(t); else swoop(t, p); } else if (S.t < t.start) toast(`This one leaves at ${hm(t.start)}`); }
/** Glide down to a train and round to its front corner, whichever side makes the better sweep, while it bounces and its line lights up. */
function swoop(t, p) {
  const o = place(t.pat.shape, p.d, {}), a = Math.atan2(o.dx, o.dz), G = world.goal, big = t.route.a !== 'Muni', near = d => Math.atan2(Math.sin(d - G.yaw), Math.cos(d - G.yaw)), turn = [.62, -.62, 2.5, -2.5].map(q => near(a + q)).sort((x, y) => Math.abs(Math.abs(x) - 1) - Math.abs(Math.abs(y) - 1))[0];
  fly(o, (big ? 560 : t.route.m === 'bus' ? 190 : 300) * (phone() ? 1.25 : 1), { pitch: .56, yaw: G.yaw + (calm ? 0 : turn) }); S.track = t; if (calm) return;
  S.hop = { key: t.key, at: performance.now() + 250 }; world.cheer(o.x, o.z, colOf(t.route), Math.max(p.d, t.pat.shape.len - p.d));
}
function rideCam(t) { const p = t.at(S.t, {}); if (!p) return; const o = place(t.pat.shape, p.d, {}); Object.assign(world.goal, { dist: t.route.a === 'Muni' ? 80 : 150, pitch: .5, yaw: Math.atan2(o.dx, o.dz) + .62 }); S.head = Math.atan2(o.dx, o.dz); }
const nodeOf = id => { const n = id[0] === 'r' ? net : buses, i = +id.slice(1), s = n.stations[i], g = n === net ? graph : graphB; return { node: g.base.get(n) + i, x: s.x, z: s.z, n: nice(s) }; };
/** Opens straight on From and To, with the swap button. It starts from where you are when it can. */
function directions(to) {
  const v = { k: 'plan', from: S.here || null, to, bus: true, res: null }; go(v); if (v.from) return solve(); if (!canLocate) return;
  v.wait = true; paint(true); const stop = () => { if (v.wait) { v.wait = false; if (S.view === v) paint(true); } }; setTimeout(stop, 9500); locate(q => { v.wait = false; if (v.from) return; v.from = q; if (S.view === v && !S.pick) solve(); }, true, stop);
}
/** Quick answers for the empty end of a trip: home, favorites, then recent searches. */
function quick(v) {
  const L = [...(S.home ? [{ n: S.home.n, sub: S.home.n === 'Home' ? '' : 'Home', p: () => homeOf() }] : []), ...favs().filter(f => !f.line).map(f => ({ n: f.n, sub: 'Favorite', p: () => f.st ? nodeOf(f.st) : f.p })), ...store.get('recent', []).map(p => ({ n: p.n, sub: p.a || p.area || '', p: () => p.st ? nodeOf(p.st) : p }))], other = (v.from || v.to)?.n;
  return L.filter((q, i) => q.n !== other && L.findIndex(w => w.n === q.n) === i).slice(0, 5);
}
function setEnd(k, p) { let v = S.view; if (v.k !== 'plan') { go({ k: 'plan', from: null, to: null, bus: true }); v = S.view; if (k === 'to' && S.here) v.from = S.here; } v[k] = p; v.res = null; S.pick = null; hide(); paint(true); solve(); }
function setLeave(p) { S.leave = p; S.lastK = null; S.pick = null; hide(); paint(true); }
function setHome(p, st) { S.home = p && { n: p.n === 'My location' ? 'Home' : p.n, x: p.x, z: p.z, ...(st ? { st } : {}) }; store.set('home', S.home); S.lastK = null; S.pick = null; hide(); paint(true); }
function ask(k) { S.pick = k; $('q').value = ''; paint(true); $('q').focus({ preventScroll: true }); search(''); }

// ---------- actions
const ACT = {
  back: () => steps_.back(), home, night: () => go({ k: 'night' }), sethome: () => ask('home'), setleave: () => ask('leave'), nearme: () => locate(S.view.k === 'night' ? () => { S.leave = null; paint(true); } : null), way: d => { S.view.d = +d; paint(); }, nohome: () => { if (S.home) setHome(null); else { store.set('nohome', true); home(); } },
  owl: async () => { const L = lastHome(); if (!L) return; const at = L.j ? L.j.depart + 60 : S.t; go({ k: 'plan', from: L.from, to: L.to, at, bus: true, res: null }); await solve(); },
  about: () => go({ k: 'about' }), alerts: () => go({ k: 'alerts' }), status: a => { setSys(a); paint(true); },
  station: id => openStation(id), train: k => openTrain(k), menu: () => S.view.k === 'menu' ? home() : go({ k: 'menu' }), time: () => go({ k: 'time' }), when: () => { if (S.view.k === 'plan') go({ k: 'time', trip: S.view }); }, flat: () => { world.goal.pitch = world.goal.pitch > 1.3 ? .8 : 1.55; paint(); },
  layer: async k => { if (k === 'all') S.all = !S.all; else { S.on.bus = !S.on.bus; store.set('bus', S.on.bus); if (S.on.bus) await needBuses(); } marks(); paint(); },
  sys: a => { setSys(a, true); if (!calm) S.hop = { sys: a, at: performance.now() + 350 }; if (S.all) S.all = false; paint(true); if (!$('hits').hidden) search($('q').value); },
  save: () => { const k = favKey(S.view); if (!k) return; const on = S.saved.includes(k); S.saved = on ? S.saved.filter(q => q !== k) : [...S.saved, k].slice(-8); store.set('saved', S.saved); if (!on) toast('Added to your home screen'); paint(); },
  follow: () => { const t = S.byKey.get(S.view.key); S.follow = S.follow === t ? null : t; if (S.follow) { if (!t.at(S.t)) { S.live = false; S.rate = 1; setClock(epochOf(S.base, t.start)); chrome(); } rideCam(t); } else { S.track = t; fly(world.goal, 1500, { pitch: .8 }); } paint(true); },
  line: (id, link) => { id = lineId(net.routes.find(q => q.id === id)); const r = net.routes.find(q => q.id === id); setSys(r.a); S.follow = null; S.only = onlyOf(id); const cam = S.view.k === 'home' ? { ...world.goal } : null; land({ k: 'line', id, d: 0, cam }, link); const P = []; for (const p of net.patterns) if (lineId(p.route) === id) for (let i = 0; i < p.shape.n; i += 12) P.push({ x: p.shape.X[i], z: p.shape.Z[i] }); fit(P); },
  fav: i => { const f = favs()[+i]; if (!f) return; if (f.line) ACT.line(f.line); else if (f.st) openStation(f.st); else { go({ k: 'place', p: f.p }); fly(f.p, 1700); } },
  report: on => go({ k: 'report', on }), reports: () => go({ k: 'reports' }), vote: a => send(a), over: a => send(a, true),
  endq: a => { const [k, i] = a.split('|'), q = quick(S.view)[+i]; if (q) setEnd(k, q.p()); }, endme: k => S.here ? setEnd(k, S.here) : locate(q => setEnd(k, q)), plan: () => directions(null),
  to: id => directions(nodeOf(id)), from: id => setEnd('from', nodeOf(id)), reach: id => { go(reach(nodeOf(id))); fitReach(); },
  toP: () => directions(S.view.p), fromP: () => setEnd('from', S.view.p), reachP: () => { go(reach(S.view.p)); fitReach(); },
  reachfrom: () => { if (S.here) { go(reach(S.here)); fitReach(); } else ask('reach'); },
  pick: k => ask(k), swap: () => { const v = S.view;[v.from, v.to] = [v.to, v.from]; v.res = null; solve(); },
  step: () => { S.step = !S.step; store.set('step', S.step); solve(); }, skip: () => { S.view.skip = !S.view.skip; if (S.view.skip) S.view.bus = true; solve(); }, planb: () => { directions(null); S.view.skip = true; paint(true); },
  startgo: startGo, stopgo: () => { S.go = null; saveGo(); paint(); }, ics: toCalendar, mytrip: () => { const G = S.go; if (G) { go({ k: 'plan', from: G.from, to: G.to, bus: true, mine: true, res: { options: [G.j], walk: 0 }, sel: 0 }); marks(); frameTrip(); } },
  share: k => { const t = S.byKey.get(k); if (!t) return; const l = S.go?.j.legs.find(q => q.trip === t), at = l ? ` I should be at ${stopName(l, 'to')} at ${hm(t.arr(l.to))}.` : ''; share('BayTrains', `I’m on ${t.route.a === 'BART' ? `the ${t.route.s} line` : t.route.a === 'Caltrain' ? `Caltrain${t.no ? ' ' + t.no : ''}` : `the ${code(t.route)}`} to ${headsign(t)}.${at} Follow it here:`, trainHash(t)); },
  sharego: () => { const v = S.view, j = v.res?.options[v.sel]; if (!j) return; const h = v.from.n === 'My location' ? `#/go/${spot({ ...v.from, n: 'Start' })}/${spot(v.to)}` : `#/go/${spot(v.from)}/${spot(v.to)}`; share('BayTrains', `Leaving at ${hm(leaveAt(j))}, at ${v.to.n} by ${hm(j.arrive)}.`, h); },
  askagain: () => askAgain(), install: async () => { if (S.install) { S.install.prompt(); S.install = null; paint(); } else go({ k: 'install' }); },
  mode: m => { S.view.trip.by = m === 'by'; paint(); }, bus: () => { S.view.bus = S.view.bus === false; solve(); },
  opt: i => { S.view.sel = +i; paint(); marks(); frameTrip(); }, mins: m => { S.view.mins = +m; solveReach(S.view); paint(true); fitReach(); },
};
/** Send a report, back one up, or say it's over. */
async function send(a, gone) {
  const [kind, ...r] = a.split('|'), on = r.join('|'), from = S.view; if (S.sending) return; S.sending = true; S.voted[on + kind] = true;
  try {
    const q = await fetch('api/report', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ on, kind, gone }), signal: AbortSignal.timeout(9000) }), d = await q.json(); if (!q.ok) throw new Error(d.error || ''); if (S.feed) S.feed.reports = d.reports; S.sent = { at: Date.now(), reports: d.reports };
    if (from.k === 'report' && S.view === from) steps_.back(); else paint(); toast(gone ? 'Thanks for the update' : 'Thanks. Other riders can see it now.');
  } catch (e) { delete S.voted[on + kind]; paint(); toast(e.message && !/fetch|abort|time|JSON/i.test(e.message) ? e.message : 'Couldn’t send that. Check your connection and try again.'); } finally { S.sending = false; }
}
function fitReach() { fit(S.view.res.L.filter(q => q.t < 1)); }
document.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (!b) return; const [a, ...r] = b.dataset.do.split(':'); if (net) ACT[a]?.(r.join(':')); else if (a === 'sys') setSys(r[0], true); });

// ---------- search
let hits = [], sel = 0; const norm = s => s.toLowerCase().normalize('NFD').replace(/[^a-z0-9& ]/g, ' ').replace(/\b(street)\b/g, 'st').replace(/\b(avenue)\b/g, 'ave').replace(/\s+/g, ' ').trim();
async function search(q) { if (!net) return;
  const n = norm(q), out = []; if (!n) { hits = [...(S.pick && (S.here || canLocate) ? [{ me: 1 }] : []), ...store.get('recent', []).map(p => p.st ? { s: 1, st: p.st, n: p.n, sub: p.a, r: routesAt(net, +p.st.slice(1)) } : { s: 1, p }), ...(store.get('recent', []).length ? [] : PLACES.filter(p => /Ferry B|SFO|Chase|Dolores/.test(p.n)).map(p => ({ s: 1, p })))].slice(0, 6); return show(); }
  const score = t => { const m = norm(t); return m === n ? 100 : m.startsWith(n) ? 80 - m.length / 9 : m.split(' ').some(w => w.startsWith(n)) ? 60 - m.length / 9 : m.includes(n) ? 40 - m.length / 9 : n.split(' ').every(w => m.includes(w)) ? 34 - m.length / 9 : 0; };
  net.stations.forEach((s, i) => { const v = score(nice(s)); if (v) out.push({ s: v + (s.a === S.sys ? 7 : 0) + (s.a === 'BART' ? 9 : s.a === 'Caltrain' ? 8 : routesAt(net, i).some(r => r.m === 'tram' && r.id !== 'MF') ? 3 : -4), st: 'r' + i, n: nice(s), sub: s.a, r: routesAt(net, i) }); });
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
  if ($('hits').hidden) { steps_.over(); $('hits').hidden = false; $('qx').hidden = false; $('dir').hidden = $('favs').hidden = true; lastC = ''; $('body').hidden = $('time').hidden = true; $('find').setAttribute('aria-expanded', 'true'); if (phone()) type(true); }
}
function hide() { if ($('hits').hidden) return; steps_.done(); $('hits').hidden = $('qx').hidden = true; $('find').setAttribute('aria-expanded', 'false'); $('q').value = ''; $('q').blur(); type(false); scrollTo(0, 0); paint(true); }
function choose(h) {
  if (!h) return; const k = S.pick; if (h.me) { S.pick = null; hide(); return locate(p => k === 'home' ? setHome(p) : k === 'leave' ? setLeave(null) : k === 'reach' ? (go(reach(p)), fitReach()) : setEnd(k, p)); }
  const p = h.p || (h.st && nodeOf(h.st)); if (p) store.set('recent', [h.st ? { st: h.st, n: h.n, a: h.sub } : { n: p.n, area: p.area, x: p.x, z: p.z }, ...store.get('recent', []).filter(q => q.n !== p.n)].slice(0, 5));
  if (k && p) { if (k === 'home') { const s = h.st && net.stations[+h.st.slice(1)]; setHome(p, s && s.a + '|' + s.n); } else if (k === 'leave') setLeave(p); else if (k === 'reach') { hide(); go(reach(p)); fitReach(); } else setEnd(k, p); return; } hide();
  if (h.line) return ACT.line(h.line.id); if (h.tr) return openTrain(h.tr.key); if (h.st) return openStation(h.st); go({ k: 'place', p: h.p }); fly(h.p, 1700);
}
$('qx').onclick = cancel;
$('q').addEventListener('input', e => search(e.target.value)); $('q').addEventListener('focus', e => search(e.target.value)); 
$('cars').addEventListener('mousedown', e => { if (!$('hits').hidden) e.preventDefault(); });      // picking a system while you search keeps the keyboard up
$('hits').addEventListener('click', e => { const l = e.target.closest('[data-i]'); if (l) choose(hits[+l.dataset.i]); });
$('q').addEventListener('keydown', e => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); sel = (sel + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % (hits.length || 1);[...$('hits').children].forEach((l, i) => l.setAttribute('aria-selected', i === sel)); $('hits').children[sel]?.scrollIntoView({ block: 'nearest' }); } else if (e.key === 'Enter') choose(hits[sel]); else if (e.key === 'Escape') $('qx').click(); });

// ---------- lines
const lines = (a = S.sys) => { const k = a + S.base, C = S.lines?.day === S.day ? S.lines : S.lines = { day: S.day }; return C[k] ||= linesOf(net, S.day, a, t => a === 'Caltrain' ? S.names(t).replace(' Diridon', '').replace('Tamien', 'San Jose') : headsign(t).replace(/^Balboa Park via.*/, 'Balboa Park')); };
const lineOf = id => lines(net.routes.find(q => q.id === id).a).find(L => L.id === id), onlyOf = id => id === 'CLocal' ? null : id;
/** How a line is doing: how often it runs, and one word on its trains when there is live data for them. Worked out twice a minute. */
function lineState(L) {
  const k = [S.base, S.t / 30 | 0, S.feed?.ts, S.live].join(), C = S.states?.k === k ? S.states : S.states = { k }; if (C[L.id]) return C[L.id];
  const m = every(L, idx, S.t), mine = t => lineId(t.route) === L.id, T = S.day.filter(mine), up = T.filter(t => t.start > S.t).sort((a, b) => a.start - b.start)[0], on = T.filter(t => t.start <= S.t && t.end > S.t);
  const o = { freq: m ? everyWords(m) : on.length ? 'Last trains running' : up ? `Starts at ${hm(up.start)}` : 'Done for today', say: '', k: '' }; if (!isLive(L.r.a) || !on.length) return C[L.id] = o;
  const put = (k, say) => Object.assign(o, { k, say }), late = lateNow().filter(q => mine(q[0])).length, gap = gapsNow().filter(g => mine(g.t))[0], gone = (S.feed.cancelled || []).map(k => S.byKey.get(k)).filter(t => t && mine(t) && t.end > S.t && t.start < S.t + 3600).length;
  if (notices().some(a => a.k === 'stopped' && a.r?.some(r => r === L.id))) put('bad', 'Disrupted'); else if (gap) put('warn', `${Math.round(gap.gap / 60)} min gap`); else if (late) put('warn', `${late} running late`); else if (gone) put('warn', `${gone} cancelled`); else if (on.some(t => t.live)) put('good', 'Good service');
  return C[L.id] = o;
}
const badge = L => L.r.a === 'Caltrain' ? `<span class="bar" style="--c:${L.r.c}"></span>` : bul(L.r);
const lineRow = L => { const q = lineState(L); return `<button class="ln" data-do="line:${L.id}">${badge(L)}<span><span class="n">${esc(L.title)}</span><small>${q.freq}</small></span><span class="st ${q.k}">${q.say}</span></button>`; };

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
const ink = $('ink'), cx = ink.getContext('2d'), P = {}; let shownS = [];
const COL = new Map(), colOf = r => { let c = COL.get(r.id); if (!c) COL.set(r.id, c = new THREE.Color(r.c)); return c; };
const visible = r => (r.m === 'bus' ? S.on.bus : shows(r.a) || S.follow?.route === r) && (!S.only || lineId(r) === S.only);
function overlay() {
  const v = world.view, w = world.w, h = world.h, dark = S.night > .45, D = v.dist, box = ctl ? [ctl] : []; cx.setTransform(S.pr, 0, 0, S.pr, 0, 0); cx.clearRect(0, 0, w, h); cx.textBaseline = 'middle'; cx.lineJoin = 'round';
  const fg = dark ? '#f2f7f6' : '#13242c', halo = dark ? 'rgba(12,22,30,.85)' : 'rgba(255,255,255,.9)', hit = (a, b, c, d) => box.some(q => a < q[2] && c > q[0] && b < q[3] && d > q[1]), text = (s, x, y, f, al = 1, fill = fg) => { cx.font = f; cx.globalAlpha = al; cx.lineWidth = 3.5; cx.strokeStyle = halo; cx.strokeText(s, x, y); cx.fillStyle = fill; cx.fillText(s, x, y); cx.globalAlpha = 1; };
  shownS = []; const view = S.view, focus = S.only || (view.k === 'train' && S.byKey.get(view.key)?.route.id && lineId(S.byKey.get(view.key).route)), quiet = view.k === 'plan' && view.res?.options.length || view.k === 'reach';
  // trains are models in the scene; this adds a letter for Muni lines, a marker for the one you picked and, close up, the next stop of each
  const small = D > 9500, near = [], tags = [], px = h / (2 * D * Math.tan(world.cam.fov * Math.PI / 360));
  /** Minutes in the line's colour, then the name of the stop. It takes the first free spot beside the train, or none, and is drawn once the stations are. */
  const nextStop = (q, x, y, up) => {
    const p = q.t.at(S.t, {}), r = q.t.route; if (!p) return; const i = p.held ? p.stop : p.next, n = brief(q.t.net.stations[q.t.station(i)]), m = p.held ? 'At' : `${Math.max(1, Math.round((q.t.arr(i) - S.t) / 60))} min`;
    cx.font = '600 13px Barlow,sans-serif'; const a = cx.measureText(m).width + 12; cx.font = '500 14px Barlow,sans-serif'; const wd = a + 6 + cx.measureText(n).width, B = world.body, e = (q.b + q.n - 1) * 3; let ux = 1, uy = 0; if (world.project(B[e], B[e + 1], B[e + 2], P)) { const l = Math.hypot(P.x - x, P.y - y) || 1; ux = Math.abs(P.x - x) / l; uy = Math.abs(P.y - y) / l; } const g = 6 + Math.min(60, (q.r * px * 1.5 + 11 * ux) / Math.max(.3, uy));
    for (const [X, Y] of [[x + g + (up ? 8 : 0), y - up], [x - g - wd - (up ? 8 : 0), y - up], [x - wd / 2, y - 24 - up - q.r * px * 2], [x - wd / 2, y + 24 + q.r * px]]) { if (X < 6 || X + wd > w - 6 || Y < 14 || Y > h - 14 || hit(X - 3, Y - 11, X + wd + 3, Y + 11)) continue;
      box.push([X - 3, Y - 11, X + wd + 3, Y + 11]); tags.push(() => { cx.beginPath(); cx.roundRect(X, Y - 10, a, 20, 5); cx.fillStyle = r.a === 'Caltrain' ? '#c0213a' : r.c; cx.fill(); cx.font = '600 13px Barlow,sans-serif'; cx.fillStyle = r.a === 'Caltrain' ? '#fff' : r.t; cx.fillText(m, X + 6, Y + .5); text(n, X + a + 6, Y, '500 14px Barlow,sans-serif'); }); return; }
  };
  for (const q of S.cars) { if (!world.project(q.x, q.y, q.z, P) || P.x < -20 || P.y < -20 || P.x > w + 20 || P.y > h + 20) continue; const r = q.t.route, bus = r.m === 'bus'; if (bus && D > 5200) { cx.fillStyle = r.c; cx.globalAlpha = .8; cx.fillRect(P.x - 1.5, P.y - 1.5, 3, 3); cx.globalAlpha = 1; continue; }
    const mine = S.follow === q.t || (view.k === 'train' && view.key === q.t.key); box.push([P.x - 9, P.y - 9, P.x + 9, P.y + 9]); if (focus && lineId(r) !== focus && !mine || quiet && !mine && !S.trip?.has(q.t.key)) continue;
    if (mine && D > 700) { const c = code(r), wd = Math.max(13, c.length * 4.6 + 6), y = P.y - 26; cx.beginPath(); cx.roundRect(P.x - wd, y - 13, wd * 2, 26, r.a === 'Muni' ? 13 : 6); cx.moveTo(P.x - 5, y + 13); cx.lineTo(P.x, y + 19); cx.lineTo(P.x + 5, y + 13); cx.lineWidth = 2.5; cx.strokeStyle = fg; cx.stroke(); cx.fillStyle = r.c; cx.fill(); cx.fillStyle = r.t; cx.font = '700 16px "Barlow Condensed",Barlow,sans-serif'; cx.textAlign = 'center'; cx.fillText(c, P.x, y + .5); box.push([P.x - wd, y - 13, P.x + wd, y + 19]); }
    else if (!small && D > 700 && r.a === 'Muni' && r.m === 'tram' || bus && D < 2600) { cx.font = `700 ${bus ? 11 : 13}px "Barlow Condensed",Barlow,sans-serif`; cx.textAlign = 'center'; cx.lineWidth = 3; cx.strokeStyle = r.c; cx.strokeText(code(r), P.x, P.y + .5); cx.fillStyle = r.t; cx.fillText(code(r), P.x, P.y + .5); }
    if (D < (bus ? 700 : r.a === 'Muni' ? 1500 : 2600)) near.push([Math.hypot(P.x - w / 2, P.y - h / 2) - (mine ? 1e4 : 0), q, P.x, P.y, mine && D > 700 ? 26 : 0]); }
  cx.textAlign = 'left'; near.sort((a, b) => a[0] - b[0]); for (const [, q, x, y, up] of near) nextStop(q, x, y, up);
  for (const [k, p] of [['from', view.from], ['to', view.to], ['p', view.p]]) if (p && (view.k === 'plan' || view.k === 'reach' || view.k === 'place') && world.project(p.x, world.height(p.x, p.z), p.z, P)) { cx.fillStyle = dark ? '#ff6a45' : '#d63f1f'; cx.strokeStyle = '#fff'; cx.lineWidth = 2.5; cx.beginPath(); cx.arc(P.x, P.y - 17, 9, 0, 7); cx.moveTo(P.x - 7, P.y - 11); cx.lineTo(P.x, P.y); cx.lineTo(P.x + 7, P.y - 11); cx.fill(); cx.beginPath(); cx.arc(P.x, P.y - 17, 3.2, 0, 7); cx.fillStyle = '#fff'; cx.fill(); cx.font = '600 15px Barlow,sans-serif'; const tw = cx.measureText(p.n).width; box.push([P.x - 10, P.y - 28, P.x + 18 + tw, P.y]); text(p.n, P.x + 14, P.y - 17, '600 15px Barlow,sans-serif'); }
  if (!quiet && D < 30000 && S.live) for (const { r, q } of reportsNow()) { const o = shows(q.a) && q.at(); if (!o || !world.project(o.x, r.on[0] === 't' ? o.h * EX + 8 : world.height(o.x, o.z), o.z, P) || P.x < 0 || P.y < 0 || P.x > w || P.y > h) continue; const x = P.x + 13, y = P.y - 13; if (hit(x - 8, y - 8, x + 8, y + 8) && box.length > 400) continue; cx.beginPath(); cx.arc(x, y, 9, 0, 7); cx.fillStyle = '#e8940f'; cx.fill(); cx.lineWidth = 2; cx.strokeStyle = dark ? '#0c161e' : '#fff'; cx.stroke(); cx.fillStyle = '#13242c'; cx.fillRect(x - 1.2, y - 5, 2.4, 6); cx.fillRect(x - 1.2, y + 2.6, 2.4, 2.4); }
  for (const s of S.rank) { if (!shows(s.a) || D > s.max || (s.dup && D > 2500)) continue; if (!world.project(s.x, s.y * EX, s.z, P) || P.x < 0 || P.y < 0 || P.x > w || P.y > h || P.w > D * 2.6) continue; const act = view.k === 'station' && view.n === net && view.i === s.i, big = s.pr < 2, r = act ? 7 : big ? Math.max(3, Math.min(5.5, 26000 / D + 1.8)) : 3; cx.beginPath(); cx.arc(P.x, P.y, r, 0, 7); cx.fillStyle = act ? '#ff6a45' : '#fff'; cx.fill(); cx.lineWidth = 1.8; cx.strokeStyle = dark ? '#0c161e' : '#13242c'; cx.stroke(); shownS.push([P.x, P.y, s.i]);
    if (!act && D > s.lab) continue; const f = `${act ? 600 : 500} ${act ? 16 : big ? 14 : 13}px Barlow,sans-serif`; cx.font = f; if (view.k === 'plan' && [view.from, view.to].some(p => p && Math.hypot(p.x - s.x, p.z - s.z) < 60)) continue; const n = s.lbl, tw = cx.measureText(n).width; for (const [dx, dy] of [[r + 5, 0], [-r - 5 - tw, 0], [-tw / 2, r + 11], [-tw / 2, -r - 11]]) { const a = P.x + dx, b = P.y + dy; if (a < 4 || a + tw > w - 4 || hit(a - 3, b - 9, a + tw + 3, b + 9)) continue; box.push([a - 3, b - 9, a + tw + 3, b + 9]); text(n, a, b, f); break; } }
  for (const f of tags) f();
  for (const c of D > 17000 ? CITIES : HOODS) { if (D <= 17000 && (D > 11000 || D < 2200)) continue; const y = world.height(c.x, c.z); if (!world.project(c.x, y, c.z, P)) continue; const f = D > 17000 ? '600 17px Barlow,sans-serif' : '500 15px Barlow,sans-serif'; cx.font = f; const tw = cx.measureText(c.n).width, a = P.x - tw / 2; if (P.y < 0 || P.y > h || hit(a - 4, P.y - 10, a + tw + 4, P.y + 10)) continue; box.push([a, P.y - 10, a + tw, P.y + 10]); text(c.n, a, P.y, f, D > 17000 ? .95 : .5); }
}

/** Seconds into a bounce: the train someone just picked, or, after a tap on BART, Caltrain or Muni, all of its trains in a wave from the middle of the view. */
const hopOf = q => { const h = S.hop; if (!h || !q.t) return -1; const s = (performance.now() - h.at) / 1000; if (s > 3) { S.hop = null; return -1; } if (h.key) return q.t.key === h.key ? s : -1; if (q.t.route.a !== h.sys) return -1; const o = along(q.s, q.d, {}); return s - Math.min(1.4, Math.hypot(o.x - world.goal.x, o.z - world.goal.z) / world.goal.dist * .9); };

// ---------- each frame
let ctl = null, seen = { x: 0, z: 0, dist: 1, yaw: 0 }, prev = performance.now(), slow = 0, fpsAvg = 16, resize = false;
function frame(now) {
  requestAnimationFrame(frame);                                                                  // asked for first, so one bad frame can never stop the map
  if (resize || world.w !== innerWidth || world.h !== innerHeight) { resize = false; size(); }
  const dt = Math.max(0, Math.min(.1, (now - prev) / 1000)); prev = now; fpsAvg += (dt * 1000 - fpsAvg) * .04; if (S.live) setClock(Date.now()); else if (S.rate) setClock(S.epoch + dt * 1000 * S.rate); if (S.t > 97000) setClock(S.epoch);
  keys(dt); world.light(S.ymd, S.t % 86400); S.night = world.night; const m = S.night > .5 ? 'night' : 'day'; if (document.documentElement.dataset.mode !== m) { document.documentElement.dataset.mode = m; marks(); }
  if (S.track) { const p = S.view.k === 'train' && S.view.key === S.track.key && !S.follow && S.track.at(S.t, {}); if (!p) S.track = null; else { const o = place(S.track.pat.shape, p.d + S.track.off, {}); world.goal.x = o.x; world.goal.z = o.z; } }
  if (S.follow) { const p = S.follow.at(S.t, {}); if (p) { const o = place(S.follow.pat.shape, p.d + S.follow.off - (S.follow.push || 0) + (S.follow.route.a === 'Muni' ? 1 : 46), {}); world.goal.x = o.x; world.goal.z = o.z; const a = Math.atan2(o.dx, o.dz); if (S.head != null) world.goal.yaw += Math.atan2(Math.sin(a - S.head), Math.cos(a - S.head)); S.head = a; if (S.rate <= 1) world.view.x += (o.x - world.view.x) * .25, world.view.z += (o.z - world.view.z) * .25;} }
  const ox = phone() ? 0 : -190, oy = phone() ? Math.min(sh, innerHeight * .6) / 2 : 0, kk = 1 - Math.exp(-dt * 6); world.cut = !!S.follow; world.bold = S.sys === 'Caltrain' && !wide(); world.slim = S.view.k === 'line' || world.view.dist > 42000; world.ox = (world.ox ?? ox) + (ox - (world.ox ?? ox)) * kk; world.oy = (world.oy ?? oy) + (oy - (world.oy ?? oy)) * kk; world.frame(dt, now / 1000); if (!net) return void world.render();     // the land and the opening play while the timetable is on its way
  world.begin(); const o = {}; S.cars = [];
  const run = L => { for (const t of L) { if (t.start > S.t + 45) { if (t.t0 > S.t + 1800) break; continue; } if (S.trip ? !S.trip.has(t.key) : !visible(t.route)) continue; const p = t.at(S.t, o); if (!p) continue; if (t.off) { t.off *= Math.exp(-dt * 1.2); if (Math.abs(t.off) < 1) t.off = 0; } (t.route.m === 'bus' ? road : rail).push({ t, r: t.route, s: t.pat.shape, d: p.d + t.off, l: laneOf(t) }); } }, road = [], rail = [];
  if (S.on.bus || S.trip) run(S.bday); run(S.day); if (S.live && S.feed?.loose) for (const f of S.feed.loose) if (visible(f.r)) (f.r.m === 'bus' ? road : rail).push(Object.assign(f, { l: 0, d: f.d0 ??= f.d }));
  queue(rail, S.rate > 1 ? 1 : dt); for (const L of [road, rail]) for (const q of L) { const p = world.train(q.s, q.d, q.l, q.r, colOf(q.r), S.follow && S.follow === q.t, hopOf(q)); if (q.t) S.cars.push({ t: q.t, x: p.px, y: p.py, z: p.pz, b: p.b, n: p.n, r: p.r }); }
  world.end(); world.render(); const G = world.goal; if (Math.abs(G.x - seen.x) + Math.abs(G.z - seen.z) > G.dist * .06 || Math.abs(G.dist / seen.dist - 1) > .1 || Math.abs(G.yaw - seen.yaw) > .15) { seen = { ...G }; world.stream(tile, ahead); } overlay(); tick(); $('north').hidden = Math.abs(Math.atan2(Math.sin(world.goal.yaw - restYaw), Math.cos(world.goal.yaw - restYaw))) < .12 || Math.abs(Math.sin(world.goal.yaw / 2)) < .03; if (now - slow > 700) { slow = now; if (world.r.getContext().isContextLost()) revive(); const c = $('ctl').getBoundingClientRect(); ctl = [c.left - 4, c.top - 4, c.right + 4, c.bottom + 4]; if (['home', 'line', 'station', 'train', 'alerts', 'night', 'plan'].includes(S.view.k) && $('hits').hidden) { const v = S.view; if (v.k === 'plan' && S.live && v.at == null && !v.by && !v.mine && !v.sel && v.res?.options[0] && S.t > v.solved + 5 && !mine(v.res.options[0]) && (S.t > Math.max(v.res.options[0].depart + 30, v.solved + 20) || v.res.options.some(j => changesOf(j).some(c => c.k === 'miss')))) { v.solved = S.t; solve(true); } else paint(); } world.stream(tile, ahead); if (!S.sharp && !world.flight && (world.settled || world.view.dist > 12000)) sharpen(); if (fpsAvg > 40 && world.maxPR > 1 && now > 9000) { world.maxPR = Math.max(1, world.maxPR - .25); resize = true; fpsAvg = 20; } }
}
/** A phone takes the graphics memory back from pages it thinks it can do without, and the map goes blank. Start again where the person was, but not over and over. */
let reviving = false;
function revive() {
  if (reviving) return; if (document.hidden) return void document.addEventListener('visibilitychange', revive, { once: true }); reviving = true;
  try { const last = JSON.parse(sessionStorage.getItem('baytrains.back') || '{}').at || 0; if (Date.now() - last < 20000) return toast('The map stopped. Reload the page to bring it back.'); sessionStorage.setItem('baytrains.back', JSON.stringify({ at: Date.now(), sys: S.sys, goal: world.goal })); location.reload(); } catch { toast('The map stopped. Reload the page to bring it back.'); }
}
$('map').addEventListener('webglcontextlost', revive);
function size() { const w = innerWidth, h = innerHeight; world.r.setPixelRatio(Math.min(devicePixelRatio, world.maxPR)); world.size(w, h); S.pr = Math.min(2, devicePixelRatio); ink.width = w * S.pr; ink.height = h * S.pr; } addEventListener('resize', () => { resize = true; if (!phone()) document.body.style.removeProperty('--sheet'); else if ($('hits').hidden) rest(); });

// ---------- pointer, touch and keys
const pts = new Map(); let moved = 0, from0 = [0, 0], pinch = null; const el = $('map');
const pan = (dx, dy) => { const g = world.goal, k = g.dist * 2 * Math.tan(world.cam.fov * Math.PI / 360) / world.h, c = Math.cos(g.yaw), s = Math.sin(g.yaw), y = dy / Math.max(.45, Math.sin(g.pitch)); g.x -= (dx * c + y * s) * k; g.z -= (-dx * s + y * c) * k; g.x = Math.max(-26000, Math.min(77000, g.x)); g.z = Math.max(-33000, Math.min(87000, g.z)); S.track = null; world.glide = 0; if (S.follow) { S.follow = null; paint(); } };
const zoom = (f, x, y) => { const g = world.goal, d = Math.max(160, Math.min(110000, g.dist * f)), r = d / g.dist; if (!S.follow && x != null) { const p = world.pick(x, y); if (p) { g.x = p.x + (g.x - p.x) * r; g.z = p.z + (g.z - p.z) * r; } } g.dist = d; };
const turn = (a, b) => { const g = world.goal; g.yaw += a; g.pitch = Math.max(.16, Math.min(1.55, g.pitch + b)); };
el.addEventListener('pointerdown', e => { world.skip(); el.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 1) { moved = 0; from0 = [e.clientX, e.clientY]; } else moved = 99; pinch = null; if (!S.pick) hide(); else $('q').blur(); });
el.addEventListener('pointermove', e => {
  const p = pts.get(e.pointerId); if (!p) { hover(e); return; } const dx = e.clientX - p[0], dy = e.clientY - p[1]; moved = Math.max(moved, Math.hypot(e.clientX - from0[0], e.clientY - from0[1])); p[0] = e.clientX; p[1] = e.clientY;
  if (pts.size === 1) { if (e.buttons & 2 || e.ctrlKey || e.shiftKey) turn(-dx * .006, dy * .005); else if (moved > (e.pointerType === 'touch' ? 9 : 4)) pan(dx, dy); }
  else if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]), mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (pinch) { zoom(pinch.d / d, mx, my); let t = an - pinch.an; if (t > Math.PI) t -= 2 * Math.PI; if (t < -Math.PI) t += 2 * Math.PI; const flat = Math.abs(d - pinch.d) < 2.5 && Math.abs(t) < .02; turn(t, flat ? (my - pinch.my) * .006 : 0); if (!flat) pan(mx - pinch.mx, my - pinch.my); } pinch = { d, an, mx, my }; }
});
const up = e => { const had = pts.delete(e.pointerId); pinch = null; if (had && !pts.size && moved < (e.pointerType === 'touch' ? 14 : 7) && e.type === 'pointerup' && e.button === 0) tap(e.clientX, e.clientY, e.pointerType !== 'mouse'); }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('contextmenu', e => e.preventDefault());
el.addEventListener('wheel', e => { e.preventDefault(); world.skip(); if (e.ctrlKey || !e.shiftKey) zoom(Math.exp(Math.max(-90, Math.min(90, e.deltaY)) * (e.ctrlKey ? .012 : .0022)), e.clientX, e.clientY); else turn(e.deltaY * .003, 0); }, { passive: false });
const nearest = (x, y, touch) => aim(x, y, { cars: S.cars || [], body: world.body, project: (a, b, c, o) => world.project(a, b, c, o), focal: world.h / 2 / Math.tan(world.cam.fov * Math.PI / 360), stations: shownS, touch, far: world.view.dist > 5200 });
function hover(e) { const h = nearest(e.clientX, e.clientY, e.pointerType === 'touch'); el.style.cursor = h ? 'pointer' : 'grab'; el.title = h?.t ? `${h.t.route.n}, ${heading(h.t, h.t.at(S.t, {})?.stop || 0).toLowerCase()} to ${headsign(h.t)}` : ''; }
function tap(x, y, touch) { if (!net) return;
  const h = nearest(x, y, touch); if (h?.t && !S.pick) return openTrain(h.t.key); let p = h?.i != null ? nodeOf('r' + h.i) : null; if (p && !S.pick) return openStation('r' + h.i); const g = p || world.pick(x, y); if (!g) return;
  const make = async () => { if (p) return p; let n = 'Dropped pin', d = 220; corners ||= json('data/corners.json').then(c => (c.k = c.names.map(norm), c)).catch(() => null); const c = await corners; if (c) for (let i = 0; i < c.x.length; i += 4) { const q = Math.hypot(c.x[i + 2] - g.x, c.x[i + 3] - g.z); if (q < d) { d = q; n = `Near ${c.names[c.x[i]]} & ${c.names[c.x[i + 1]]}`; } } const near = graph.near(g.x, g.z, 6000)[0]; return { n, area: near ? `${Math.max(1, Math.round(walkTime(near.d) / 60))} min walk to ${nice(near.n)}` : 'Bay Area', x: g.x, z: g.z }; };
  if (S.pick) { const k = S.pick; make().then(q => { if (k === 'home') setHome(q); else if (k === 'leave') setLeave(q); else if (k === 'reach') { hide(); go(reach(q)); fitReach(); } else setEnd(k, q); }); } else if (S.view.k !== 'home') home(); else if (world.view.dist < 2600) make().then(q => go({ k: 'place', p: q }));
}
const down = new Set(); addEventListener('keydown', e => { if (/INPUT|TEXTAREA/.test(e.target.tagName) || e.metaKey || e.ctrlKey || e.altKey) return; const k = e.key.toLowerCase(); if (k === '/') { e.preventDefault(); $('q').focus(); } else if (k === 'escape') S.view.k === 'home' ? (S.only = null, marks()) : steps_.back(); else if (k === 'n') toNow(); else if (k === 'f' && S.view.k === 'train') ACT.follow(); else if (k === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); S.rate = S.rate ? 0 : 1; if (!S.rate) S.live = false; chrome(); } else down.add(k); }); addEventListener('keyup', e => down.delete(e.key.toLowerCase())); addEventListener('blur', () => down.clear());
function keys(dt) { if (!down.size) return; world.skip(); const k = dt * 620, h = (a, b) => down.has(a) || down.has(b); if (h('arrowleft', 'a')) pan(k, 0); if (h('arrowright', 'd')) pan(-k, 0); if (h('arrowup', 'w')) pan(0, k); if (h('arrowdown', 's')) pan(0, -k); if (down.has('q')) turn(-dt * 1.3, 0); if (down.has('e')) turn(dt * 1.3, 0); if (h('+', '=')) zoom(Math.exp(-dt * 1.6)); if (h('-', '_')) zoom(Math.exp(dt * 1.6)); }
$('north').onclick = () => { world.goal.yaw = 0; world.goal.pitch = Math.min(world.goal.pitch, 1.05); };
let canLocate = window === window.top && !!navigator.geolocation; $('near').hidden = !canLocate;     // embedded pages can't ask for location
// Asks for your location. Indoors a phone can take too long over an exact fix, so a rough one is the second try. A browser asks only once: after a no, the page has to
// say how to turn it back on.
function locate(then, quiet, fail) {
  const wait = quiet ? 0 : setTimeout(() => toast('Finding you…'), 900);
  const got = p => {
    clearTimeout(wait); const q = { n: 'My location', area: '', x: (p.coords.longitude + 122.42) * Math.cos(37.77 * Math.PI / 180) * 111320, z: -(p.coords.latitude - 37.77) * 110990 };
    if (Math.hypot(q.x - 20000, q.z - 25000) > 90000) { if (!quiet) toast('You look to be outside the Bay Area.'); fail?.(); return; }
    S.here = q; onStreets(q); if (S.view.k === 'where') { S.view = S.hist.pop() || { k: 'home' }; paint(true); }
    if (then) then(q); else if (!quiet || S.view.k === 'home') { home(); const near = here()[0], st = near && net.stations[near.i]; fly(st && near.d > 1500 ? st : q, 2600, { pitch: .74 }); }
  };
  const no = e => { clearTimeout(wait); fail?.(); if (quiet) return; if (e.code !== 1) return toast('Couldn’t find you. Try again in a moment.'); if (S.view.k === 'where') { S.view.still = true; paint(true); } else go({ k: 'where', then }); };
  const ask = (o, miss) => navigator.geolocation.getCurrentPosition(got, miss, o);
  ask({ enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }, e => e.code === 1 ? no(e) : ask({ enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 }, no));
}
/** iPhones remember a no until the page loads again, so asking again means a reload that comes back to the same screen. */
function askAgain() {
  const v = S.view; if (!onApple()) return locate(v.then); const back_ = S.hist.at(-1);
  sessionStorage.setItem('ask', JSON.stringify(back_?.k === 'plan' ? { k: 'plan', from: back_.from, to: back_.to } : { k: back_?.k === 'night' ? 'night' : 'home' })); location.reload();
}
function asked() {
  let q = null; try { q = JSON.parse(sessionStorage.getItem('ask')); sessionStorage.removeItem('ask'); } catch {} if (!q || !canLocate) return false;
  if (q.k === 'plan') { go({ k: 'plan', from: q.from, to: q.to, bus: true, res: null }); const e = q.from ? 'to' : 'from'; locate(p => setEnd(e, p)); } else if (q.k === 'night') { go({ k: 'night' }); ACT.nearme(); } else locate(); return true;
}
$('near').onclick = () => { if (!net) return; if (!$('hits').hidden) hide(); locate(); };

// ---------- phone sheet: opens on just the trains and the search box, rises for departures, and rests at a height that suits every other view
let sh = 170, lowH = 170, restH = 318, fullH = 600, shut = false; const panel = $('panel');
// While you type, the sheet sits on top of the keyboard with the search box and the first results showing. A phone's keyboard covers the page instead of shrinking it,
// and slides the page up if the box would be hidden, so the box goes high enough at once and then follows the part of the page you can still see.
function type(start) {
  document.body.classList.toggle('typing', phone() && !$('hits').hidden); if ($('hits').hidden) { document.body.style.removeProperty('--keys'); return; }
  if (!phone()) return; shut = false; const more = S.pick ? 56 : $('cars').offsetHeight; const v = window.visualViewport, H = document.documentElement.clientHeight, seen = v ? v.height * v.scale : H, open = seen < H - 120;
  if (start === true) { panel.classList.add('snap'); requestAnimationFrame(() => requestAnimationFrame(() => panel.classList.remove('snap'))); }
  document.body.style.setProperty('--keys', (open ? Math.max(0, Math.round(H - v.offsetTop - v.height)) : 0) + 'px'); sheet(open ? Math.min(seen - 24, Math.max(236, seen * .6) + more) : H * .85);
}
if (window.visualViewport) for (const k of ['resize', 'scroll']) visualViewport.addEventListener(k, type);
function sheet(h) { sh = Math.round(Math.max(Math.min(84, lowH), Math.min(innerHeight - 56, h))); panel.classList.toggle('low', shut && sh <= lowH + 6); document.body.style.setProperty('--sheet', sh + 'px'); }
function rest() {
  if (!phone() || !$('hits').hidden) return; const k = S.view.k, sc = $('scroll'), chrome0 = 14 + $('head1').offsetHeight + ($('find').hidden ? 0 : $('find').offsetHeight + 10) + ($('favs').hidden ? 0 : $('favs').offsetHeight) + ($('cars').hidden ? 0 : $('cars').offsetHeight); let inner = 18; for (const c of sc.children) if (!c.hidden) inner += c.offsetHeight + 8;
  const natural = chrome0 + inner + parseFloat(getComputedStyle(sc).paddingBottom) - 18, H = innerHeight, capAt = { home: H * .64, line: H * .52, train: S.follow ? 236 : 300, station: H * .5, place: H * .46, plan: H * .52, menu: H * .7, about: H * .6, alerts: H * .6 }[k] || H * .6;
  restH = Math.min(natural, capAt); fullH = Math.min(natural, H - 56); const home = k === 'home' && !S.pick; shut = !home; lowH = Math.round(sc.getBoundingClientRect().top - panel.getBoundingClientRect().top + 6 + parseFloat(getComputedStyle(sc).paddingBottom) - 18);     // swiped down, only the title shows
  if (home) { lowH = chrome0 + 8 + parseFloat(getComputedStyle(sc).paddingBottom) - 18; for (const c of $('body').children) { if (!c.matches('.note.stopped,.note.delay:not(.line),.note.night')) break; lowH += c.offsetHeight + 10; } }   // a stopped line or the last train home still shows
  sheet(home && !S.open ? lowH : restH); handle();
}
function handle() { const up = sh > lowH + 24; $('grab').setAttribute('aria-expanded', up); $('grab').setAttribute('aria-label', up ? 'Show less' : 'Show more'); }
let slid = 0; $('grab').addEventListener('click', () => { if (!phone() || performance.now() - slid < 300) return; const up = sh > lowH + 24; sheet(up ? lowH : restH); if (S.view.k === 'home') S.open = !up; handle(); });
{ let g = null; const Y = e => e.touches ? e.touches[0].clientY : e.clientY, start = (e, always) => { if (!phone() || e.target.closest('#scrub,input') || (e.touches && e.touches.length > 1)) return; g = { y: Y(e), x: e.touches ? e.touches[0].clientX : e.clientX, h: sh, on: always, t: e.timeStamp, v: 0, ly: Y(e) }; };
  const move = e => { if (!g) return; const y = Y(e), dy = y - g.y; if (!g.on) { if (Math.abs(dy) < 7) return; const x = (e.touches ? e.touches[0].clientX : e.clientX) - g.x; if (Math.abs(x) > Math.abs(dy)) { g = null; return; } const top = $('scroll').scrollTop <= 0, full = sh >= Math.max(fullH, restH) - 4; if (dy < 0 ? full : !top) { g = null; return; } g.on = true; } if (e.cancelable) e.preventDefault(); panel.classList.add('drag'); g.v = (y - g.ly) / Math.max(1, e.timeStamp - g.t); g.ly = y; g.t = e.timeStamp; if (Math.abs(dy) > 7) g.far = true; sheet(g.h - dy); };
  const end = () => { if (!g) return; panel.classList.remove('drag'); if (g.far) slid = performance.now(); if (g.on) { const P = [lowH, restH, Math.max(fullH, restH)].filter((q, i, a) => !i || q - a[i - 1] > 24), to = sh - g.v * 160; sheet(P.reduce((a, b) => Math.abs(b - to) < Math.abs(a - to) ? b : a)); if (S.view.k === 'home') S.open = sh > lowH + 24; handle(); } g = null; };
  panel.addEventListener('touchstart', e => start(e, !!e.target.closest('#grab')), { passive: true }); panel.addEventListener('touchmove', move, { passive: false }); panel.addEventListener('touchend', end); panel.addEventListener('touchcancel', end);
  $('grab').addEventListener('pointerdown', e => { if (e.pointerType === 'touch') return; $('grab').setPointerCapture(e.pointerId); start(e, true); }); $('grab').addEventListener('pointermove', e => e.pointerType !== 'touch' && move(e)); $('grab').addEventListener('pointerup', e => e.pointerType !== 'touch' && end()); }

// ---------- live data (only when served by the BayTrains server)
function applyLive() {
  const F = S.feed; for (const t of S.byKey.values()) { t.full = F.full?.[t.key]; t.cars = F.cars?.[t.key]; if (t.live) t._was = 1; } const on = new Set();
  const at = t => { const p = t.at(S.t, {}); return p ? p.d + t.off : null; };
  for (const [key, dl, how] of F.trips) { const t = S.byKey.get(key); if (!t) continue; on.add(t); const a = at(t); t.setDelays(dl); t.live = how; t.gone = false; const b = at(t); t.off = a != null && b != null && Math.abs(a - b) < 2500 ? a - b + 0 : 0; } for (const k of F.cancelled) { const t = S.byKey.get(k); if (t) { t.gone = true; on.add(t); } }
  for (const t of S.byKey.values()) if (t._was && !on.has(t)) { t.setDelays(null); t.live = 0; t.gone = false; t._was = 0; }
  F.loose = (F.vehicles || []).map(v => { const n = v.bus ? buses : net; if (!n) return null; const r = n.routes.find(q => q.id === v.r); if (!r) return null; let b = null; for (const p of n.patterns) if (p.route === r && p.d === v.d) { const s = snap(p.shape, v.x, v.z); if (s.off < 120 && (!b || s.off < b.off)) b = { ...s, s: p.shape, r }; } return b; }).filter(Boolean);
}
async function poll() { if (document.hidden && !S.go) { setTimeout(poll, 3000); return; } try { const r = await fetch('api/live', { cache: 'no-store' }); if (!r.ok || !/json/.test(r.headers.get('content-type') || '')) throw 0; S.feed = await r.json(); if (S.sent?.at > S.feed.ts) S.feed.reports = S.sent.reports; if (S.feed.ready) applyLive(); else S.feed = null; chrome(); setTimeout(poll, 15000); } catch { if (S.feed) { S.feed = null; for (const t of S.byKey.values()) { t.setDelays(null); t.live = 0; t.gone = false; } chrome(); setTimeout(poll, 30000); } } }

// ---------- start
const early = window.baytrains.early, path = (kind, k) => `data/tiles/${k}${kind === 'blocks' ? '.b' : ''}.json`;
const tile = (kind, k, m) => { const f = path(kind, k), p = early.get(f) || file(f); early.delete(f); return p.then(buf => work({ kind, buf, ...m })); };
/** Download the files just beyond the map's reach while nothing else is going on, unless the phone is set to save data. */
function ahead(k) { if (navigator.connection?.saveData) return; for (const kind of ['tile', 'blocks']) { const f = path(kind, k); if (early.has(f)) continue; if (early.size > 40) early.delete(early.keys().next().value); const p = file(f); p.catch(() => early.delete(f)); early.set(f, p); } }
/** The fine version of the whole region, once the nearby city is in or as soon as someone zooms out. */
function sharpen() { S.sharp = true; const { x0, z0, nx, nz, cell } = world.G; file('data/region1.json').then(buf => work({ kind: 'region', buf, x0, z0, nx, nz, size: cell })).then(r => world.ground(r)).catch(() => setTimeout(() => { S.sharp = false; }, 20000)); }
(async () => {
  try {
    let back = null; try { back = JSON.parse(sessionStorage.getItem('baytrains.back')); if (!(Date.now() - back?.at < 15000)) back = null; } catch { /* no memory of an earlier page */ }
    const show = !calm && !back && !location.hash.startsWith('#/'); if (show) world.open(); else $('ink').classList.remove('off');
    size(); setClock(Date.now()); const up = region.then(r => { world.ground(r); $('map').classList.add('on'); prev = performance.now(); requestAnimationFrame(frame); });   // the land shows first, trains join when their timetable is in
    let begun = false; const begin = () => { if (begun) return; begun = true; $('load').classList.add('off'); setTimeout(() => $('load')?.remove(), 700); world.warm(); world.dive(); setTimeout(() => $('ink').classList.remove('off'), 1950); setTimeout(() => $('cars').classList.remove('in'), 1900); };
    up.then(() => setTimeout(begin, 700)).catch(() => {});                                         // on a slow connection the opening doesn't wait for the timetable
    net = decode(await netFile); graph = new Graph([net], streets); world.addTracks(net); world.addFleet(1600);
    const IMP = { Embarcadero: 0, 'Downtown Berkeley': 0, Millbrae: 0, MacArthur: 0, 'San Jose Diridon': 0, 'San Francisco': 0, 'Daly City': 0, Richmond: 0, Antioch: 0 };
    S.rank = net.stations.map((s, i) => { const R = routesAt(net, i), metro = s.a !== 'Muni' || (s.n.length < 16 && !/&|\//.test(s.n)) || (/Chinatown|Union Sq|Yerba|UCSF/.test(s.n) && R.some(r => r.m === 'tram')), pr = s.a !== 'Muni' ? (s.n in IMP ? 0 : 1) : metro ? 2 : 3; return { ...s, i, pr, lbl: nice(s).replace(' International Airport', ' Airport'), max: [2e5, 60000, 7500, R.every(r => r.m === 'cable' || r.id === 'MF') ? 1800 : 3200][pr], lab: [2e5, 26000, 4600, R.every(r => r.m === 'cable' || r.id === 'MF') ? 1100 : 1900][pr] }; }).sort((a, b) => a.pr - b.pr);
    for (const s of S.rank) s.dup = s.a !== 'BART' && S.rank.some(q => q.a === 'BART' && Math.hypot(q.x - s.x, q.z - s.z) < 260 && q.n.split(' ')[0] === s.n.split(' ')[0]);
    if (back) { setSys(back.sys); Object.assign(world.goal, back.goal); Object.assign(world.view, back.goal); }
    loadDay(); chrome(); marks(); paint(true); if (S.on.bus) needBuses(); if (!asked() && canLocate) navigator.permissions?.query({ name: 'geolocation' }).then(q => q.state === 'granted' && locate(null, true)).catch(() => {});
    if (location.hash.startsWith('#/')) openLink(location.hash); steps_.start(); resumeGo().catch(() => {}); if (document.activeElement === $('q')) search($('q').value); poll(); await up; begin(); const rails = () => world.flight ? setTimeout(rails, 250) : world.addRails(net).then(marks); setTimeout(rails, 400);   // the opening plays while the city loads, and the heavier track is built after it
  } catch (e) { console.error(e); const m = 'The map data did not load. Check your connection and reload.'; if ($('load')) { $('load').className = 'bad'; $('loadmsg').textContent = m; } else toast(m); }
})();
addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.install = e; });
if (location.hash === '#debug') window.F = { S, world, ACT, setClock, epochOf, openStation, openTrain, choose, search, go, home, solve, get net() { return net; }, reach, fly };
