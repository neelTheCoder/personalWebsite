// What a click or tap on the map means. A train is a long thing on the screen, so all of it counts, from nose to tail, and not only the leading car.

/** Distance in pixels from a point to the line between two others. */
export const toLine = (x, y, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, u = l ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l)) : 0; return Math.hypot(x - ax - dx * u, y - ay - dy * u); };

/** How far a point is from the middle line of a drawn vehicle, and whether it's on the vehicle itself. `body` holds x, y, z for the nose and the back of every car,
    from `b`, `n` of them; `project` turns those into pixels, `focal` is pixels per metre at one metre. */
export function reachOf(x, y, { b, n, r }, body, project, focal) {
  const P = {}; let d = Infinity, hit = false, on = false, ax = 0, ay = 0;
  for (let i = b * 3, k = 0; k < n; k++, i += 3) {
    if (!project(body[i], body[i + 1], body[i + 2], P)) { on = false; continue; } const half = r * focal / P.w;
    const q = on ? toLine(x, y, ax, ay, P.x, P.y) : Math.hypot(P.x - x, P.y - y); d = Math.min(d, q); hit ||= q <= half + 2; ax = P.x; ay = P.y; on = true;
  }
  return { d, hit };
}

/** The train, or the station, meant at (x, y): `{ t }`, `{ i }` or null. On a train is that train. Just beside one, a station's dot wins if it's closer. */
export function choose(x, y, { cars, body, project, focal, stations, touch, far }) {
  let t = null, dt = Infinity, on = false, i = null, di = Infinity;
  for (const q of cars) { const room = far && q.t.route.m === 'bus' ? 13 : touch ? 24 : 19, { d, hit } = reachOf(x, y, q, body, project, focal); if (d < dt && (hit || d < room)) { dt = d; t = q.t; on = hit; } }
  for (const [a, c, s] of stations) { const d = Math.hypot(a - x, c - y); if (d < di && d < 17) { di = d; i = s; } }
  return t && (on || dt <= di) ? { t } : i != null ? { i } : null;
}
