// The two things BART only says in its older API: how long each train is, and which elevators are out.
// BART publishes this key for everyone to use (https://www.bart.gov/schedules/developers/api).
const KEY = 'MW9S-E7SL-26DU-VV8V';
export const BART = { lengths: `https://api.bart.gov/api/etd.aspx?cmd=etd&orig=ALL&key=${KEY}&json=y`, lifts: `https://api.bart.gov/api/bsa.aspx?cmd=elev&key=${KEY}&json=y` };

/** BART's station codes, by the names in the timetable here. */
export const CODES = {
  '12TH': '12th Street / Oakland City Center', '16TH': '16th Street / Mission', '19TH': '19th Street Oakland', '24TH': '24th Street / Mission', ANTC: 'Antioch', ASHB: 'Ashby', BALB: 'Balboa Park', BAYF: 'Bay Fair', BERY: 'Berryessa / North San Jose', CAST: 'Castro Valley',
  CIVC: 'Civic Center / UN Plaza', COLM: 'Colma', COLS: 'Coliseum', CONC: 'Concord', DALY: 'Daly City', DBRK: 'Downtown Berkeley', DELN: 'El Cerrito Del Norte', DUBL: 'Dublin / Pleasanton', EMBR: 'Embarcadero', FRMT: 'Fremont', FTVL: 'Fruitvale', GLEN: 'Glen Park', HAYW: 'Hayward',
  LAFY: 'Lafayette', LAKE: 'Lake Merritt', MCAR: 'MacArthur', MLBR: 'Millbrae', MLPT: 'Milpitas', MONT: 'Montgomery Street', NBRK: 'North Berkeley', NCON: 'North Concord / Martinez', OAKL: 'Oakland International Airport', ORIN: 'Orinda', PCTR: 'Pittsburg Center', PHIL: 'Pleasant Hill / Contra Costa Centre',
  PITT: 'Pittsburg / Bay Point', PLZA: 'El Cerrito Plaza', POWL: 'Powell Street', RICH: 'Richmond', ROCK: 'Rockridge', SANL: 'San Leandro', SBRN: 'San Bruno', SFIA: 'San Francisco International Airport', SHAY: 'South Hayward', SSAN: 'South San Francisco', UCTY: 'Union City', WARM: 'Warm Springs / South Fremont',
  WCRK: 'Walnut Creek', WDUB: 'West Dublin / Pleasanton', WOAK: 'West Oakland',
};
const list = v => v == null ? [] : Array.isArray(v) ? v : [v], text = v => v?.['#cdata-section'] ?? (typeof v === 'string' ? v : '');

/** Every departure BART is announcing: { at: station, to: station, line, mins, cars }. Past Pittsburg / Bay Point a different, much shorter train runs, so
    what's announced there says nothing about the train on the rest of the Yellow line. */
export function lengths(d) {
  const o = []; for (const s of list(d?.root?.station)) { const at = CODES[s.abbr]; if (!at || /^(PITT|PCTR|ANTC|OAKL)$/.test(s.abbr)) continue; for (const e of list(s.etd)) for (const q of list(e.estimate)) { const cars = +q.length, line = /^(RED|YELLOW|GREEN|BLUE|ORANGE)$/.test(q.color) && q.color[0] + q.color.slice(1).toLowerCase(); if (!line || !(cars > 2 && cars < 11) || q.cancelflag === '1') continue; o.push({ at, to: CODES[e.abbreviation] || '', line, mins: +q.minutes || 0, cars }); } }
  return { trains: o };
}

/** "There are 2 elevators out of service at this time: LAKE: Station; MCAR: Station - Richmond/Bay Point" as [{ a, n, what, dir }]. Garage elevators are left out. */
export function lifts(d) {
  const o = []; for (const b of list(d?.root?.bsa)) { const s = text(b.description).replace(/\s+/g, ' ');
    for (const m of s.matchAll(/\b([A-Z0-9]{4}):\s*([^;]+?)\s*(?=;|$|,?\s+[A-Z0-9]{4}:)/g)) { const n = CODES[m[1]]; if (!n) continue; const [what, ...dir] = m[2].replace(/[.,]+$/, '').split(/\s+-\s+/); if (/parking|garage/i.test(what)) continue; o.push({ a: 'BART', n, what: /street/i.test(what) ? 'street' : 'platform', dir: dir.join(' - ') }); } }
  return { out: o };
}
