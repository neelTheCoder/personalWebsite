// Planes over the bay, from adsb.lol: volunteers' receivers, open data under the ODbL. The page and the server share this file.
const API = 'https://api.adsb.lol', AT = [37.68, -122.3], REACH = 32;                    // the middle of the bay, and how far around it in nautical miles: SFO, Oakland and San Jose are inside
export const FEED = `${API}/v2/point/${AT[0]}/${AT[1]}/${REACH}`;

/** Only what the map needs, for planes in the air or rolling fast on a runway: [id, callsign, type, lat, lon, feet, knots, heading, feet per minute, position's time, registration, category]. */
export function trim(d, now = Date.now()) {
  const at = d.now > 1e12 ? d.now : d.now > 1e9 ? d.now * 1000 : now, L = [];
  for (const a of d.ac || []) {
    const age = a.seen_pos ?? a.seen ?? 0, low = a.alt_baro === 'ground'; if (!(Number.isFinite(a.lat) && Number.isFinite(a.lon)) || age > 60 || /^C/.test(a.category || '') || low && !(a.gs > 45)) continue;
    // Below 18,000 feet a plane's pressure height is off by the day's weather, so its satellite height is used, with 105 feet for the difference between the two sea levels here.
    const ft = low ? 0 : Number.isFinite(a.alt_geom) && !(a.alt_baro > 18000) ? Math.max(0, a.alt_geom + 105) : a.alt_baro; if (!Number.isFinite(ft)) continue;
    L.push([String(a.hex), (a.flight || '').trim(), a.t || '', +a.lat.toFixed(5), +a.lon.toFixed(5), Math.round(ft), Math.round(a.gs || 0), Math.round(a.track ?? a.true_heading ?? 0), Math.round(a.baro_rate ?? a.geom_rate ?? 0), Math.round(at - age * 1000), a.r || '', a.category || '']);
  }
  return { at, planes: L };
}

const rad = Math.PI / 180, miles = (a, b, c, d) => { const s = Math.sin((c - a) * rad / 2) ** 2 + Math.cos(a * rad) * Math.cos(c * rad) * Math.sin((d - b) * rad / 2) ** 2; return 7918 * Math.asin(Math.min(1, Math.sqrt(s))); };
const bearing = (a, b, c, d) => Math.atan2(Math.sin((d - b) * rad) * Math.cos(c * rad), Math.cos(a * rad) * Math.sin(c * rad) - Math.sin(a * rad) * Math.cos(c * rad) * Math.cos((d - b) * rad)) / rad;
/** The leg of a route a plane is on: [from code, from city, to code, to city], or null when the route on file can't be right for where it is. */
export function leg(r, lat, lon, heading) {
  const A = r?._airports || [], city = q => (q.location || q.name || '').replace(/ \/.*$/, ''); let best = null, bs = 400;
  for (let i = 1; i < A.length; i++) {
    const a = A[i - 1], b = A[i], L = miles(a.lat, a.lon, b.lat, b.lon), da = miles(a.lat, a.lon, lat, lon), db = miles(lat, lon, b.lat, b.lon), off = da + db - L; if (off > 60 + L * .12) continue;
    const mid = Math.min(da, db) > 25 ? Math.abs((bearing(lat, lon, b.lat, b.lon) - heading + 540) % 360 - 180) : 0, s = off + mid; if (s < bs) { bs = s; best = [a.iata || a.icao, city(a), b.iata || b.icao, city(b)]; }
  }
  return best;
}
const FLIGHT = /^[A-Z]{3}\d/;                                                                 // an airline's callsign, and not a plane's own registration
/** Where the planes are going. `book` is the server's own list of flights (data from tools/build_routes.py); a flight that isn't in it is asked for once, and `known` keeps the answers by callsign. */
export async function addRoutes(d, known, get = fetch, now = Date.now(), book = null) {
  for (const [k, v] of known) if (now - v.at > 6 * 36e5) known.delete(k);
  if (book) for (const p of d.planes) if (!known.has(p[1]) && book.r[p[1]]) { const r = leg({ _airports: book.r[p[1]].split('-').map(k => { const [iata, location, lat, lon] = book.a[k]; return { iata, location, lat, lon }; }) }, p[3], p[4], p[7]); if (r) known.set(p[1], { at: now, r }); }
  const ask = d.planes.filter(p => FLIGHT.test(p[1]) && !known.has(p[1])).slice(0, 100);
  if (ask.length) try {
    const r = await get(`${API}/api/0/routeset`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ planes: ask.map(p => ({ callsign: p[1], lat: p[3], lng: p[4] })) }), signal: AbortSignal.timeout(6000) });
    if (r.ok) { const by = new Map((await r.json()).map(q => [q.callsign, q])); for (const p of ask) known.set(p[1], { at: now, r: leg(by.get(p[1]), p[3], p[4], p[7]) }); } else d.note = `routes: ${r.status}`;
  } catch (e) { d.note = `routes: ${e.message}`; /* the planes still show, without where they're going */ }
  d.routes = Object.fromEntries(d.planes.map(p => [p[1], known.get(p[1])?.r]).filter(q => q[1])); return d;
}
/** One fresh answer from the source. A refusal says how long to wait, in seconds. */
export async function planes(known, get = fetch, book = null) {
  const r = await get(FEED, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) }); if (!r.ok) throw Object.assign(new Error(`adsb.lol answered ${r.status}`), { wait: Math.min(600, +r.headers.get('retry-after') || 60) });
  return addRoutes(trim(await r.json()), known, get, Date.now(), book);
}

// ---------- names. Airlines by the three letters of their callsigns: [name, the two letters on a ticket, the colour of the tail]
const A = (n, c, k) => [n, c, k], AIR = {
  UAL: A('United', 'UA', '#1b3f94'), SWA: A('Southwest', 'WN', '#f2a900'), ASA: A('Alaska', 'AS', '#0b4a6f'), DAL: A('Delta', 'DL', '#c01933'), AAL: A('American', 'AA', '#36669c'), JBU: A('JetBlue', 'B6', '#0a5fb4'), FFT: A('Frontier', 'F9', '#157a4a'), NKS: A('Spirit', 'NK', '#f5d800'), HAL: A('Hawaiian', 'HA', '#7b3fa0'), SKW: A('SkyWest', 'OO', '#2f5f9e'), QXE: A('Horizon', 'QX', '#0b4a6f'),
  AAY: A('Allegiant', 'G4', '#f28c28'), SCX: A('Sun Country', 'SY', '#1e4f91'), MXY: A('Breeze', 'MX', '#2a8fd6'), JSX: A('JSX', 'XE', '#c8102e'), ASH: A('Mesa', 'YV', '#1b3f94'), RPA: A('Republic', 'YX', '#1b3f94'), ENY: A('Envoy', 'MQ', '#36669c'), EDV: A('Endeavor', '9E', '#c01933'), GJS: A('GoJet', 'G7', '#1b3f94'),
  ACA: A('Air Canada', 'AC', '#d22630'), WJA: A('WestJet', 'WS', '#0f8f8a'), JZA: A('Air Canada Jazz', 'QK', '#d22630'), POE: A('Porter', 'PD', '#16345c'), FLE: A('Flair', 'F8', '#7bbf2e'), VOI: A('Volaris', 'Y4', '#8a2a8c'), AMX: A('Aeromexico', 'AM', '#15386f'), VIV: A('Viva', 'VB', '#2ca04a'), AVA: A('Avianca', 'AV', '#d3202e'), TAI: A('Avianca El Salvador', 'TA', '#d3202e'), CMP: A('Copa', 'CM', '#1c4f9c'),
  BAW: A('British Airways', 'BA', '#24408e'), VIR: A('Virgin Atlantic', 'VS', '#c8102e'), AFR: A('Air France', 'AF', '#1d3a7a'), KLM: A('KLM', 'KL', '#1c9ddb'), DLH: A('Lufthansa', 'LH', '#14285f'), SWR: A('Swiss', 'LX', '#d8232a'), EIN: A('Aer Lingus', 'EI', '#0f7a55'), IBE: A('Iberia', 'IB', '#c8202f'), TAP: A('TAP Portugal', 'TP', '#2b9a47'), SAS: A('SAS', 'SK', '#1f3278'), FIN: A('Finnair', 'AY', '#1c2f6b'), ICE: A('Icelandair', 'FI', '#17336d'), THY: A('Turkish', 'TK', '#c8102e'), CFG: A('Condor', 'DE', '#e0a21b'), ITY: A('ITA', 'AZ', '#1b5fa8'), FBU: A('French Bee', 'BF', '#1a78b8'), LVL: A('Level', 'LL', '#1fa9b8'), NBT: A('Norse', 'N0', '#23407c'),
  ANA: A('ANA', 'NH', '#1c3f94'), JAL: A('Japan Airlines', 'JL', '#c8102e'), TZP: A('Zipair', 'ZG', '#5e6a71'), KAL: A('Korean Air', 'KE', '#2b8ac4'), AAR: A('Asiana', 'OZ', '#9a8468'), APZ: A('Air Premia', 'YP', '#1d3557'), CPA: A('Cathay Pacific', 'CX', '#0f6b63'), SIA: A('Singapore', 'SQ', '#1d2f6f'), EVA: A('EVA Air', 'BR', '#0f7a4d'), CAL: A('China Airlines', 'CI', '#a4539a'), SJX: A('Starlux', 'JX', '#8a6a45'), CCA: A('Air China', 'CA', '#c8202f'), CES: A('China Eastern', 'MU', '#1f3f8f'), CSN: A('China Southern', 'CZ', '#1b8ac0'), CHH: A('Hainan', 'HU', '#c8202f'), CSC: A('Sichuan', '3U', '#c8202f'), HVN: A('Vietnam Airlines', 'VN', '#14606f'), PAL: A('Philippine Airlines', 'PR', '#24408e'),
  QFA: A('Qantas', 'QF', '#d8232a'), ANZ: A('Air New Zealand', 'NZ', '#23282b'), FJI: A('Fiji Airways', 'FJ', '#7a5a3a'), UAE: A('Emirates', 'EK', '#c8202f'), QTR: A('Qatar', 'QR', '#5c0f34'), ETD: A('Etihad', 'EY', '#a8854a'), ELY: A('El Al', 'LY', '#1f4fa0'), AIC: A('Air India', 'AI', '#a5202f'),
  FDX: A('FedEx', 'FX', '#4d148c'), UPS: A('UPS', '5X', '#5a3a1c'), GTI: A('Atlas Air', '5Y', '#1d4f8f'), CKS: A('Kalitta', 'K4', '#b3202a'), ABX: A('ABX Air', 'GB', '#3a5a8a'), ATN: A('Air Transport', '8C', '#3a5a8a'), AMF: A('Ameriflight', 'A8', '#5a6a78'),
  EJA: A('NetJets', '', '#5a6a78'), LXJ: A('Flexjet', '', '#7a2f3a'), XOJ: A('XO', '', '#3a4a5a'), VJA: A('VistaJet', '', '#b3202a'), JRE: A('flyExclusive', '', '#3a5a7a'), VTE: A('Contour', 'LF', '#2a6a9a'), RCH: A('US Air Force', '', '#4f5a62'), CNV: A('US Navy', '', '#2f3f58') };
const TYPE = { A318: 'Airbus A318', A319: 'Airbus A319', A320: 'Airbus A320', A321: 'Airbus A321', A19N: 'Airbus A319neo', A20N: 'Airbus A320neo', A21N: 'Airbus A321neo', A332: 'Airbus A330-200', A333: 'Airbus A330-300', A338: 'Airbus A330-800', A339: 'Airbus A330-900', A343: 'Airbus A340-300', A346: 'Airbus A340-600', A359: 'Airbus A350-900', A35K: 'Airbus A350-1000', A388: 'Airbus A380', A306: 'Airbus A300', BCS1: 'Airbus A220-100', BCS3: 'Airbus A220-300',
  B712: 'Boeing 717', B732: 'Boeing 737-200', B733: 'Boeing 737-300', B734: 'Boeing 737-400', B737: 'Boeing 737-700', B738: 'Boeing 737-800', B739: 'Boeing 737-900', B37M: 'Boeing 737 MAX 7', B38M: 'Boeing 737 MAX 8', B39M: 'Boeing 737 MAX 9', B3XM: 'Boeing 737 MAX 10', B744: 'Boeing 747-400', B748: 'Boeing 747-8', B752: 'Boeing 757-200', B753: 'Boeing 757-300', B762: 'Boeing 767-200', B763: 'Boeing 767-300', B764: 'Boeing 767-400', B772: 'Boeing 777-200', B77L: 'Boeing 777-200LR', B773: 'Boeing 777-300', B77W: 'Boeing 777-300ER', B788: 'Boeing 787-8', B789: 'Boeing 787-9', B78X: 'Boeing 787-10', MD11: 'McDonnell Douglas MD-11',
  E135: 'Embraer 135', E145: 'Embraer 145', E170: 'Embraer 170', E75L: 'Embraer 175', E75S: 'Embraer 175', E190: 'Embraer 190', E195: 'Embraer 195', E290: 'Embraer 190-E2', E295: 'Embraer 195-E2', CRJ2: 'CRJ-200', CRJ7: 'CRJ-700', CRJ9: 'CRJ-900', DH8D: 'Dash 8-400', AT72: 'ATR 72', AT76: 'ATR 72', C208: 'Cessna Caravan', B190: 'Beechcraft 1900', PC12: 'Pilatus PC-12', PC24: 'Pilatus PC-24', C150: 'Cessna 150', C152: 'Cessna 152', C162: 'Cessna 162', C172: 'Cessna 172', C177: 'Cessna 177', C182: 'Cessna 182', C206: 'Cessna 206', C210: 'Cessna 210', C310: 'Cessna 310', C414: 'Cessna 414', P28A: 'Piper Cherokee', PA28: 'Piper Cherokee', PA32: 'Piper Saratoga', PA34: 'Piper Seneca', PA46: 'Piper Malibu', SR20: 'Cirrus SR20', SR22: 'Cirrus SR22', S22T: 'Cirrus SR22T', SF50: 'Cirrus Vision Jet', BE36: 'Beechcraft Bonanza', BE35: 'Beechcraft Bonanza', BE58: 'Beechcraft Baron', BE9L: 'Beechcraft King Air', BE20: 'Beechcraft King Air', B350: 'Beechcraft King Air', DA40: 'Diamond DA40', DA42: 'Diamond DA42', M20P: 'Mooney M20', DV20: 'Diamond Katana', RV7: 'Van’s RV-7', TBM7: 'TBM 700', TBM8: 'TBM 850', TBM9: 'TBM 900',
  C25A: 'Citation CJ2', C25B: 'Citation CJ3', C25C: 'Citation CJ4', C510: 'Citation Mustang', C525: 'Citation CJ1', C550: 'Citation II', C560: 'Citation V', C56X: 'Citation Excel', C680: 'Citation Sovereign', C68A: 'Citation Latitude', C700: 'Citation Longitude', C750: 'Citation X', CL30: 'Challenger 300', CL35: 'Challenger 350', CL60: 'Challenger 600', GL5T: 'Global 5000', GLEX: 'Global Express', GL7T: 'Global 7500', GLF4: 'Gulfstream IV', GLF5: 'Gulfstream V', GLF6: 'Gulfstream G650', GA5C: 'Gulfstream G500', GA6C: 'Gulfstream G600', GALX: 'Gulfstream G200', G280: 'Gulfstream G280', E50P: 'Phenom 100', E55P: 'Phenom 300', E545: 'Praetor 500', E550: 'Praetor 600', F2TH: 'Falcon 2000', F900: 'Falcon 900', FA7X: 'Falcon 7X', FA8X: 'Falcon 8X', H25B: 'Hawker 800', HDJT: 'HondaJet', LJ35: 'Learjet 35', LJ45: 'Learjet 45', LJ60: 'Learjet 60', LJ75: 'Learjet 75', PRM1: 'Premier I',
  A109: 'Leonardo A109', A139: 'Leonardo AW139', AS50: 'Airbus H125', AS65: 'Dolphin', B06: 'Bell 206', B407: 'Bell 407', B412: 'Bell 412', B429: 'Bell 429', EC20: 'Airbus H120', EC30: 'Airbus H130', EC35: 'Airbus H135', EC45: 'Airbus H145', H60: 'Black Hawk', S70: 'Black Hawk', MD52: 'MD 520N', H500: 'MD 500', R22: 'Robinson R22', R44: 'Robinson R44', R66: 'Robinson R66', S76: 'Sikorsky S-76', C130: 'C-130 Hercules', C30J: 'C-130 Hercules', C17: 'C-17 Globemaster', C5M: 'C-5 Galaxy', K35R: 'KC-135 Stratotanker', P8: 'P-8 Poseidon', GLID: 'Glider', BALL: 'Balloon', SHIP: 'Airship' };
const HELI = /^(A109|A139|A169|AS\d\d|B06|B407|B412|B429|B47G|B505|EC\d\d|H60|S70|S76|S92|H500|H47|H53|H64|MD\d\d|R22|R44|R66|UH1|V22|EH10)$/, PROP = /^(C1[0-8]\d|C20[5-8]|C21\d|C3[13]\d|C4\d\d|P28|PA\d|P2\d|P32|P46|SR2|S22|BE\d|B350|B36|DA[24]|DV20|M20|RV|TBM|PC12|DH8|AT[47]|B190|SW[34]|AC\d|C130|C30J|GLID|BALL|SHIP|DHC|C2\d\d|EVOT|LNC|COL|AA\d|CH\d|BL\d|CUB|J3|GA8|DR40|T\d)/;
const HEAVY = /^(A3[03]|A34|A35|A38|A306|B7[4678]|B77|MD11|C17|C5M|K35)/, LIGHT = /^(CRJ|E1[347]|E7|E4|E5|C[2567]\d|C25|CL|GL|GA|G2|F2|F9|FA|H25|HDJT|LJ|PRM|SF50|PC24)/;
/** What to call a plane, and how to draw it: its model, its length in metres and its tail's colour. */
export function about(p) {
  const [hex, call, type, , , , , , , , reg, cat] = p, k = FLIGHT.test(call) ? call.slice(0, 3) : '', a = AIR[k], no = call.slice(3).replace(/^0+(?=\d)/, ''), heli = cat === 'A7' || HELI.test(type), prop = !heli && (PROP.test(type) || cat === 'A1' && !LIGHT.test(type));
  const kind = heli ? 'heli' : prop ? 'prop' : 'jet', long = heli ? 13 : prop ? (/^(AT|DH8|C130|C30J)/.test(type) ? 28 : 9.5) : HEAVY.test(type) || cat === 'A5' ? 66 : /^(CRJ[79]|E1[79]|E7|E29|BCS)/.test(type) ? 33 : LIGHT.test(type) || cat === 'A2' ? 21 : 40;
  return { id: hex, kind, long, tail: a?.[2] || (k ? '#5a6a78' : '#c4572e'), name: a ? `${a[0]} ${no}` : call || reg || 'Unnamed plane', tag: a ? (a[1] ? `${a[1]} ${no}` : call) : call || reg || hex, type: TYPE[type] || type || (heli ? 'Helicopter' : ''), line: !!a, reg };
}
/** How a plane is moving, in a word. */
export const doing = (p, line) => p[5] <= 0 ? 'On the runway' : p[8] > 350 ? line && p[5] < 1800 ? 'Taking off' : 'Climbing' : p[8] < -350 ? line && p[5] < 1800 ? 'Landing' : 'Descending' : 'Level';
/** The route list goes by callsign and is sometimes out of date. A plane that is landing here isn't leaving here, so that route must be wrong. */
export const wrongWay = (p, r) => { const here = c => c === 'SFO' || c === 'OAK' || c === 'SJC'; return !!r && p[5] > 0 && p[5] < 6000 && here(r[0]) !== here(r[2]) && (here(r[0]) ? p[8] < -350 : p[8] > 350); };
