// Which stations someone can use without steps, and which ones a broken elevator closes to them right now.
import { heading } from './status.js?v=40a96d18af';

// Muni's page of accessible Metro stops and Caltrain's accessibility page (both read December 24, 2026). Every bus, ferry and BART station has step-free access,
// and so does every stop of the T. The F line's stops aren't on Muni's list, so they're left out, and nobody can roll onto a cable car.
const MUNI = new Set(['Embarcadero', 'Montgomery', 'Powell', 'Civic Center', 'Van Ness', 'Church', 'Castro', 'Forest Hill', 'West Portal', 'Church St & Duboce Ave', 'Church St & Market St', 'Church St & 18th St', 'Church St & 24th St', 'Church St & 30th St', 'San Jose Ave & Randall St', 'Balboa Park BART/Mezzanine Level', 'San Jose Ave & Geneva Ave',
  'West Portal/Sloat/St Francis Circle', 'Junipero Serra Blvd & Ocean Ave', 'Ocean Ave & Jules Ave', 'Ocean Ave & Lee St', 'Ocean Ave/CCSF Pedestrian Bridge', 'Taraval St & 17th Ave', 'Taraval St & 19th Ave', 'Taraval St & 22nd Ave', 'Taraval St & 30th Ave', 'Taraval St & 42nd Ave', 'Taraval St & Sunset Blvd', 'Wawona/46th Ave /SF Zoo',
  '19th Ave & Winston/Stonestown', '19th Ave & Winston Dr', '19th Ave & Holloway/SF State', 'Randolph St & Arch St', 'Broad St & Plymouth Ave', 'King St & 4th St', 'King St & 2nd St', 'The Embarcadero & Brannan St', 'The Embarcadero & Folsom St', 'Duboce Ave & Church St', 'Duboce St/Noe St/Duboce Park', 'Carl St & Cole St', 'Irving St & Arguello Blvd',
  'Judah St & 9th Ave', 'Judah St & 19th Ave', 'Judah St & 28th Ave', 'Judah St & Sunset Blvd', 'Judah/La Playa/Ocean Beach']), T = /^(Third Street|UCSF|Bayshore Blvd|Fourth Street|4th (St )?& |Yerba Buena|Union Square|Chinatown)/;
const STEPS = new Set(['22nd Street', 'Broadway', 'College Park']), SUBWAY = ['Embarcadero', 'Montgomery', 'Powell', 'Civic Center', 'Van Ness', 'Church', 'Castro', 'Forest Hill', 'West Portal', 'Yerba Buena', 'Union Square', 'Chinatown'];

/** Can this station be reached without steps when its elevators work? `bus` is true for a stop only buses use. */
export const stepFree = (s, bus) => s.a === 'Caltrain' ? !STEPS.has(s.n) : s.a === 'Muni' && !bus ? MUNI.has(s.n) || T.test(s.n) : true;

/** Elevators that are out: BART's own list, plus any Muni alert that names an elevator at one of its subway stations. */
export function outages(feed) {
  const o = [...(feed?.lifts || [])]; for (const a of feed?.alerts || []) { const x = `${a.title} ${a.text}`; if (a.agency !== 'Muni' || !/elevator/i.test(x) || !/out of (service|order)|closed|unavailable|not (working|available)|outage/i.test(x)) continue; for (const n of SUBWAY) if (new RegExp(`\\b${n}(/\\w+)?( Street| St\\.?)? Station`, 'i').test(x) && !o.some(q => q.a === 'Muni' && q.n === n)) o.push({ a: 'Muni', n, what: 'station', dir: '' }); }
  return o;
}
const NORTH = /richmond|bay point|pittsburg|antioch|concord/i, SOUTH = /daly|millbrae|sfo|airport|francisco|fremont|berryessa|san jose|dublin|pleasanton/i;
/** Which way the trains go that a broken platform elevator cuts off, or '' for all of them. */
export const side = l => { const n = NORTH.test(l.dir), s = SOUTH.test(l.dir); return n === s ? '' : n ? 'Northbound' : 'Southbound'; };
export const liftWords = l => l.what === 'street' ? 'Street elevator out' : l.dir ? `Elevator out for trains toward ${l.dir.replace(/\s*\/\s*/g, ' and ')}` : 'Elevator out';

/** The planner's rules for a step-free trip: where someone can get on and off. Changing between two BART trains headed the same way needs no elevator,
    because they share a platform, so a broken one doesn't rule that out. */
export function rules(nodes, rail, out) {
  const bad = new Map(); nodes.forEach((n, i) => { if (!stepFree(n, n.net !== rail)) bad.set(i, true); else for (const l of out) if (l.a === n.a && (l.n === n.n || l.a === 'Muni' && n.net === rail && n.n.startsWith(l.n))) { const s = side(l); bad.set(i, bad.get(i) === undefined || bad.get(i) === s ? s : ''); } });
  const shut = (i, t, j) => { const b = bad.get(i); return b === undefined ? false : b === true || !b || heading(t, j) === b; };
  return { on: (i, was, t, j) => t.route.m !== 'cable' && (!shut(i, t, j) || bad.get(i) !== true && !!was && was.route.a === 'BART' && t.route.a === 'BART' && heading(was, 0) === heading(t, j)), off: (i, t, j) => !shut(i, t, j) };
}
