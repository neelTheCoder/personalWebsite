// Vehicle models, built in code from real dimensions. Each car is a small mesh in a 1 x 1 x 1 box:
// x across, y up, z along with the front at +z. World sets the size, place and line colour of every car.
import * as THREE from '../vendor/three.js?v=f291df4d5d';

const rgb = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
// What a surface is made of. Windows glow at night, screens (windshields) stay dark.
const PAINT = 0, WINDOW = 1, SCREEN = 2, HEAD = 3, MATTE = 5, SIGN = 6;
const DARK = '#262c31', GLASS = '#1c262d', MASK = '#11161a', GREY = '#a9b1b5';

/** Collects triangles in metres, then fits them to the unit box. */
class Shell {
  constructor(L, W, H) { Object.assign(this, { L, W, H, P: [], N: [], C: [], K: [], I: [] }); }
  v(p, n, col, tint, mat) { const l = Math.hypot(...n) || 1; this.P.push(p[0] / this.W, p[1] / this.H, p[2] / this.L); this.N.push(n[0] / l * this.W, n[1] / l * this.H, n[2] / l * this.L); this.C.push(...rgb(col)); this.K.push(tint, mat); return this.P.length / 3 - 1; }
  /** Four corners, counter-clockwise seen from outside. */
  quad(a, b, c, d, col, tint = 0, mat = PAINT) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
    const k = [a, b, c, d].map(p => this.v(p, n, col, tint, mat)); this.I.push(k[0], k[1], k[2], k[0], k[2], k[3]);
  }
  box(x, y0, y1, z, w, d, col, tint = 0, mat = PAINT) {
    const a = x - w / 2, b = x + w / 2, f = z + d / 2, r = z - d / 2, q = (...p) => this.quad(...p, col, tint, mat);
    q([a, y0, f], [b, y0, f], [b, y1, f], [a, y1, f]); q([b, y0, r], [a, y0, r], [a, y1, r], [b, y1, r]); q([b, y0, f], [b, y0, r], [b, y1, r], [b, y1, f]); q([a, y0, r], [a, y0, f], [a, y1, f], [a, y1, r]); q([a, y1, f], [b, y1, f], [b, y1, r], [a, y1, r]);
  }
  /** A panel set on both sides of the body, just proud of the skin. */
  side(z0, z1, y0, y1, half, col, tint = 0, mat = PAINT, out = .03) { const x = half + out; this.quad([x, y0, z1], [x, y0, z0], [x, y1, z0], [x, y1, z1], col, tint, mat); this.quad([-x, y0, z0], [-x, y0, z1], [-x, y1, z1], [-x, y1, z0], col, tint, mat); }
  /** The painted body: straight sides in colour bands, then a rounded shoulder into a slightly crowned roof.
      `at(z)` gives {w, top} there, so a nose can narrow and slope down. */
  body(zs, at, y0, bands, roof, nose) {
    const ring = (z, sgn) => {
      const { w, top } = at(z), h = w / 2, r = Math.min(.55, h * .38), sh = top - r, o = [], s0 = bands.length ? bands[0][0] : y0, full = bands[bands.length - 1][1], k = (sh - s0) / (full - s0);
      for (const [a, b, col, tint] of bands) o.push([h, s0 + (a - s0) * k, 1, 0, col, tint], [h, s0 + (b - s0) * k, 1, 0, col, tint]);
      for (let i = 0; i <= 4; i++) { const t = i / 4 * Math.PI / 2 * .92; o.push([h - r + r * Math.cos(t), sh + r * .92 * Math.sin(t), Math.cos(t), Math.sin(t), roof[0], roof[1]]); } o.push([0, top, 0, 1, roof[0], roof[1]]);
      return o.map(q => [q[0] * sgn, q[1], q[2] * sgn, ...q.slice(3)]);
    };
    for (const sgn of [1, -1]) for (let i = 1; i < zs.length; i++) {
      const A = ring(zs[i - 1], sgn), B = ring(zs[i], sgn), a = at(zs[i - 1]), b = at(zs[i]), dz = zs[i] - zs[i - 1], sw = -(b.w - a.w) / 2 / dz, st = -(b.top - a.top) / dz, slope = Math.abs(st) > .15;
      for (let j = 1; j < A.length; j++) {
        if (j % 2 === 0 && j < bands.length * 2) continue;              // the seam between two bands
        const glass = slope && nose && j >= bands.length * 2 - (nose.low || 0), mk = (q, z) => this.v([q[0], q[1], z], [q[2], q[3], Math.abs(q[2]) * sw + q[3] * st], glass ? nose.col : q[4], glass ? 0 : q[5], glass ? SCREEN : PAINT);
        const p = mk(A[j - 1], zs[i - 1]), q = mk(A[j], zs[i - 1]), r = mk(B[j], zs[i]), s = mk(B[j - 1], zs[i]); if (sgn > 0) this.I.push(p, q, r, p, r, s); else this.I.push(p, r, q, p, s, r);
      }
    }
    for (const [z, f] of [[zs[zs.length - 1], 1], [zs[0], -1]]) {       // end walls
      const R = ring(z, 1), pts = [...R.map(q => [q[0], q[1]]), ...R.slice(0, -1).reverse().map(q => [-q[0], q[1]])], col = nose && (f > 0 || nose.both) ? nose.cap : roof, c = this.v([0, pts[0][1] + .8, z], [0, 0, f], col[0], col[1], PAINT), k = pts.map(p => this.v([p[0], p[1], z], [0, 0, f], col[0], col[1], PAINT));
      for (let i = 0; i < k.length; i++) { const a = k[i], b = k[(i + 1) % k.length]; f > 0 ? this.I.push(c, a, b) : this.I.push(c, b, a); }
    }
  }
  wheels(zs, half, r = .42) {
    for (const z of zs) { this.box(0, .22, .72, z, half * 1.7, 2.5, DARK, 0, MATTE); for (const dz of [-.85, .85]) for (const s of [1, -1]) { const x = s * (half - .12), c = this.v([x, r, z + dz], [s, 0, 0], GREY, 0, MATTE), k = []; for (let i = 0; i < 10; i++) { const a = i / 10 * 2 * Math.PI; k.push(this.v([x, r + Math.cos(a) * r, z + dz + Math.sin(a) * r], [s, 0, 0], DARK, 0, MATTE)); } for (let i = 0; i < 10; i++) { const a = k[i], b = k[(i + 1) % 10]; s > 0 ? this.I.push(c, b, a) : this.I.push(c, a, b); } } }
  }
  windows(z0, z1, n, y0, y1, half, gap = .28) { const w = (z1 - z0) / n; for (let i = 0; i < n; i++) this.side(z0 + i * w + gap / 2, z0 + (i + 1) * w - gap / 2, y0, y1, half, GLASS, 0, WINDOW, .06); }
  doors(zs, w, y0, y1, half, col, tint = 0) { for (const z of zs) { this.side(z - w / 2, z + w / 2, y0, y1, half, col, tint, PAINT, .06); for (const s of [-1, 1]) this.side(z + s * w / 4 - w * .19, z + s * w / 4 + w * .19, y0 + (y1 - y0) * .42, y1 - .16, half, GLASS, 0, WINDOW, .1); } }
  /** A folding arm that reaches for the overhead wire. */
  pantograph(z, y) { const bar = (a, b, t) => { for (const s of [-.5, .5]) { this.quad([s - t, a[1], a[0]], [s + t, a[1], a[0]], [s + t, b[1], b[0]], [s - t, b[1], b[0]], DARK, 0, MATTE); this.quad([s + t, a[1], a[0]], [s - t, a[1], a[0]], [s - t, b[1], b[0]], [s + t, b[1], b[0]], DARK, 0, MATTE); } }; this.box(0, y, y + .16, z, 1.5, 1.7, DARK, 0, MATTE); bar([z + .7, y + .1], [z - .9, y + .75], .06); bar([z - .9, y + .75], [z + .45, y + 1.35], .06); this.box(0, y + 1.33, y + 1.42, z + .45, 1.7, .3, DARK, 0, MATTE); }
  /** White on the leading car, red on the last one: the shader knows which way a car faces. */
  lights(z, y, x, w = .34, h = .2) { for (const s of [-1, 1]) { const c = s * x, zz = z + .04; this.quad([c - w / 2, y, zz], [c + w / 2, y, zz], [c + w / 2, y + h, zz], [c - w / 2, y + h, zz], '#fff6da', 0, HEAD); } }
  /** Destination board above the lights. */
  sign(z, y, w, h = .24) { this.quad([-w / 2, y, z + .05], [w / 2, y, z + .05], [w / 2, y + h, z + .05], [-w / 2, y + h, z + .05], '#ffb52e', 0, SIGN); }
  /** A round fan set in the top of a roof unit. */
  fan(x, y, z, r) { const c = this.v([x, y + .012, z], [0, 1, 0], '#59636a', 0, MATTE), k = [], m = 12; for (let i = 0; i < m; i++) { const a = i / m * 2 * Math.PI; k.push(this.v([x + Math.sin(a) * r, y + .012, z + Math.cos(a) * r], [0, 1, 0], i % 2 ? '#1f262b' : '#343e45', 0, MATTE)); } for (let i = 0; i < m; i++) this.I.push(c, k[i], k[(i + 1) % m]); }
  /** Air conditioner with two fans and a slatted side. */
  cooler(z, y, w = 1.9, d = 3.4, col = '#cdd3d6') { this.box(0, y, y + .3, z, w, d, col); this.box(0, y + .3, y + .325, z, w * .94, d * .96, '#b4bcc0'); for (const s of [-1, 1]) this.fan(0, y + .325, z + s * d * .24, Math.min(w * .36, d * .2)); for (let i = 0; i < 6; i++) this.side(z - d / 2 + .3 + i * (d - .6) / 6, z - d / 2 + .3 + (i + .6) * (d - .6) / 6, y + .08, y + .22, w / 2, DARK, 0, MATTE, .015); }
  /** Electrical box with cooling slats across the top. */
  crate(z, y, w = 1.6, d = 2.2, n = 6) { this.box(0, y, y + .24, z, w, d, '#a7b0b5'); for (let i = 0; i < n; i++) { const c = z - d / 2 + (i + .5) * d / n, t = d / n * .28; this.quad([-w * .4, y + .252, c + t], [w * .4, y + .252, c + t], [w * .4, y + .252, c - t], [-w * .4, y + .252, c - t], '#4a555c', 0, MATTE); } }
  /** Cable runs along the roof, and the dark gutter where roof meets side. */
  trim(z0, z1, y, x, half, gy) { for (const s of [-1, 1]) this.box(s * x, y, y + .07, (z0 + z1) / 2, .1, z1 - z0, '#8d979c'); this.side(z0, z1, gy, gy + .07, half, DARK, 0, MATTE, .012); }
  done() { const g = new THREE.BufferGeometry(), f = (n, a, k) => g.setAttribute(n, new THREE.Float32BufferAttribute(a, k)); f('position', this.P, 3); f('normal', this.N, 3); f('aC', this.C, 3); f('aK', this.K, 2); g.setIndex(this.I); g.userData.size = [this.W, this.H, this.L]; return g; }
}
const ease = t => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
const noseAt = (L, W, H, len, tip, pinch) => z => { const u = Math.max(0, (z - (L / 2 - len)) / len); return { w: W * (1 - pinch * u * u), top: H - (H - tip) * (.35 * u + .65 * ease(u)) }; };
const steps = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);

// BART's Fleet of the Future: aluminium body, black sloping mask, three doors a side.
function bart(front) {
  const L = 21.3, W = 3.2, H = 3.35, h = W / 2, s = new Shell(L, W, H), n = front ? 2.3 : 0, at = front ? noseAt(L, W, H - .15, n, 1.75, .12) : () => ({ w: W, top: H - .15 });
  s.body(front ? [-L / 2 + .3, ...steps(L / 2 - n, L / 2, 6)] : [-L / 2 + .3, L / 2 - .3], at, .55, [[.55, 1.2, '#fff', 1], [1.2, 2.6, '#e9edef', 0]], ['#fff', .92], { col: MASK, cap: ['#1a2025', 0], low: 1 });
  const e = L / 2 - (front ? 3 : 1); s.side(-L / 2 + .9, e, 1.42, 2.42, h, GLASS, 0, MATTE, .02); s.windows(-L / 2 + 1, e, front ? 10 : 11, 1.5, 2.36, h, .3); s.doors(front ? [-6.6, 0, 5.6] : [-6.6, 0, 6.6], 1.5, .75, 2.5, h, '#cfd6da');
  const y = H - .17; s.cooler(-5.4, y, 1.9, 3.8); s.cooler(3.4, y, 1.9, 3.8); s.crate(-1, y, 1.5, 2.2); if (!front) s.crate(7.6, y, 1.3, 1.6, 4); s.trim(-L / 2 + .7, L / 2 - (front ? 3.2 : .7), y - .03, 1.12, h, H - .74); s.wheels([-7.2, 7], h); s.box(0, .3, .62, -.1, 2.3, 7, DARK, 0, MATTE); s.box(0, .7, 2.7, -L / 2 + .1, 1.7, .9, DARK, 0, MATTE);
  if (front) { s.lights(L / 2, .82, .98, .42, .16); s.sign(L / 2, 1.2, 1.3); s.box(0, .35, .62, L / 2 - .5, 2.4, 1, DARK, 0, MATTE); s.box(0, .42, .72, L / 2 + .12, .5, .5, DARK, 0, MATTE); } return s.done();
}
// Caltrain's Stadler KISS: two decks of windows, long sloping nose.
function kiss(front) {
  const L = 22.4, W = 3, H = 4.9, h = W / 2, s = new Shell(L, W, H), n = front ? 4.4 : 0, at = front ? noseAt(L, W, H - .3, n, 2.05, .16) : () => ({ w: W, top: H - .3 });
  s.body(front ? [-L / 2 + .3, ...steps(L / 2 - n, L / 2, 8)] : [-L / 2 + .3, L / 2 - .3], at, .5, [[.5, 1.05, '#c8102e', .35], [1.05, 2.35, '#f3f5f6', 0], [2.35, 2.62, '#c8102e', .5], [2.62, 4.05, '#f3f5f6', 0]], ['#fff', .9], { col: MASK, cap: ['#c8102e', .4], low: 1 });
  const e = L / 2 - (front ? 5 : 1.2); s.windows(-L / 2 + 1.2, e, front ? 9 : 11, 1.25, 2.12, h, .34); s.windows(-L / 2 + 1.2, e, front ? 9 : 11, 2.85, 3.72, h, .34); s.doors(front ? [-6, 4.2] : [-6, 6], 1.7, .62, 2.5, h, '#c8102e', .3);
  const y = H - .32; s.cooler(-5.6, y, 1.8, 4.2); s.crate(-1.6, y, 1.6, 2.4); s.cooler(2.6, y, 1.8, 3.2); if (!front) { s.crate(9.6, y, 1.2, 1.3, 4); s.box(0, y, y + .06, 7, 2, 3, '#59646a', 0, MATTE); s.pantograph(7, y + .04); for (const x of [-.7, .7]) for (const z of [6.1, 7.9]) s.box(x, y, y + .2, z, .16, .16, '#7a4a3a', 0, MATTE); } s.trim(-L / 2 + .7, L / 2 - (front ? 5 : .7), y - .03, 1.05, h, H - .92); s.box(0, .28, .5, -.4, 2.2, 9, DARK, 0, MATTE); s.wheels([-7.6, front ? 6.6 : 7.6], h, .46); s.box(0, .7, 3.4, -L / 2 + .1, 1.5, .9, DARK, 0, MATTE);
  if (front) { s.lights(L / 2, 1.02, .86, .46, .17); s.sign(L / 2, 1.42, 1.2); s.box(0, .3, .6, L / 2 - .7, 2.3, 1.4, DARK, 0, MATTE); s.box(0, .45, .78, L / 2 + .14, .5, .6, DARK, 0, MATTE); } return s.done();
}
// Half of a Muni LRV4: two of these, back to back, meet at the bellows.
function lrv() {
  const L = 11.45, W = 2.65, H = 3.7, h = W / 2, s = new Shell(L, W, H), n = 1.7;
  s.body([-L / 2 + .35, ...steps(L / 2 - n, L / 2, 6)], noseAt(L, W, H - .35, n, 1.55, .2), .4, [[.4, 1.15, '#fff', 1], [1.15, 2.75, '#e3e7e9', 0]], ['#fff', .92], { col: MASK, cap: ['#fff', 1], low: 1 });
  s.side(-L / 2 + .6, L / 2 - 2.1, 1.38, 2.52, h, GLASS, 0, MATTE, .02); s.windows(-L / 2 + .7, L / 2 - 2.1, 6, 1.46, 2.46, h, .22); s.doors([-1.9, 2], 1.35, .55, 2.6, h, '#c9cfd3');
  const y = H - .37; s.cooler(1.1, y, 1.6, 2.9); s.crate(-1.2, y, 1.4, 1.2, 4); s.box(0, y, y + .05, -3.1, 1.7, 2.2, '#59646a', 0, MATTE); s.pantograph(-3.1, y + .02); s.trim(-L / 2 + .5, L / 2 - 2.1, y - .03, .95, h, H - .88); s.wheels([2.9, -4.7], h, .36); s.box(0, .5, 2.9, -L / 2 + .05, 2, .9, DARK, 0, MATTE); s.lights(L / 2, .74, .72, .36, .2); s.sign(L / 2, 1.16, 1.15, .26); return s.done();
}
// A PCC streetcar on the F: rounded at both ends, cream over green.
function pcc() {
  const L = 14.2, W = 2.65, H = 3.3, h = W / 2, s = new Shell(L, W, H), at = z => { const u = Math.max(0, (Math.abs(z) - (L / 2 - 1.8)) / 1.8); return { w: W * Math.sqrt(1 - .62 * u * u), top: H - .3 - .75 * u * u }; };
  s.body([...steps(-L / 2, -L / 2 + 1.8, 5), ...steps(L / 2 - 1.8, L / 2, 5)], at, .4, [[.4, 1.35, '#1f6a4d', 0], [1.35, 1.5, '#fff', 1], [1.5, 2.55, '#f4ead2', 0]], ['#fff', .95], { col: GLASS, cap: ['#1f6a4d', 0], low: 0, both: 1 });
  s.windows(-L / 2 + 1.9, L / 2 - 1.9, 9, 1.62, 2.4, h, .26); s.doors([4.4], 1.3, .6, 2.45, h, '#2b7a5a'); s.quad([-.85, 1.6, L / 2 + .05], [.85, 1.6, L / 2 + .05], [.85, 2.2, L / 2 - .1], [-.85, 2.2, L / 2 - .1], GLASS, 0, SCREEN);
  s.box(0, H - .34, H - .1, 0, 1.1, 6, '#d9cfb6'); s.box(0, H - .1, H - .02, -3.4, .12, 5, DARK, 0, MATTE); s.wheels([-4.2, 4.2], h, .34); s.lights(L / 2 + .03, 1, .0, .34, .3); return s.done();
}
// A cable car: closed cabin behind, open benches in front, a clerestory roof on posts.
function cable() {
  const L = 8.4, W = 2.4, H = 3.2, h = W / 2, s = new Shell(L, W, H), RED = '#8a2b22', CREAM = '#f3e6c8', WOOD = '#a8733f';
  s.box(0, .45, .72, 0, W, L - .3, RED); s.box(0, .72, 1.45, -1.9, W - .1, 3.9, RED); s.side(-3.8, 0, 1.38, 1.5, h - .05, CREAM); for (const z of [-3.8, -2.55, -1.3, -.02]) s.box(0, 1.45, 2.6, z, W - .14, .12, CREAM); s.windows(-3.8, 0, 4, 1.5, 2.45, h - .16, .1);
  s.box(-.45, .72, 1.2, 1.9, .5, 3.2, WOOD); s.box(.45, .72, 1.2, 1.9, .5, 3.2, WOOD); s.box(0, 1.2, 1.75, 1.9, .14, 3.2, WOOD); for (const x of [-h + .1, h - .1]) for (const z of [.9, 2.3, 3.8]) s.box(x, .72, 2.6, z, .09, .09, CREAM); s.box(0, .72, 1.5, 3.95, W - .5, .12, RED); s.lights(4.01, 1.05, 0, .36, .34);
  s.box(0, 2.58, 2.74, 0, W + .1, L, '#fff', 1); s.box(0, 2.74, 3.02, 0, 1.25, L - 1.4, CREAM); s.side(-3.3, 3.3, 2.8, 2.97, .625, GLASS, 0, WINDOW); s.box(0, 3.02, 3.12, 0, 1.45, L - 1.1, '#fff', 1); s.wheels([-2.4, 2.4], h - .25, .34); return s.done();
}
function bus() {
  const L = 14, W = 2.6, H = 3.2, h = W / 2, s = new Shell(L, W, H);
  s.body([-L / 2, L / 2 - .5, L / 2], z => ({ w: W, top: z > L / 2 - .1 ? H - .4 : H - .2 }), .35, [[.35, 1.2, '#b5243c', .2], [1.2, 2.55, '#e8ebec', 0]], ['#f2f4f4', .25], { col: '#e8ebec', cap: ['#b5243c', .2], low: 0 });
  s.windows(-L / 2 + .8, L / 2 - 1, 9, 1.35, 2.4, h, .2); s.quad([-1.1, 1.25, L / 2 + .04], [1.1, 1.25, L / 2 + .04], [1.1, 2.55, L / 2 + .04], [-1.1, 2.55, L / 2 + .04], MASK, 0, SCREEN); s.box(0, H - .24, H, -3, 1.7, 4, '#cfd4d6'); s.wheels([-4.2, 4.6], h, .46); s.lights(L / 2 + .02, .7, .9); return s.done();
}
function mover() {
  const L = 9, W = 2.6, H = 3.1, h = W / 2, s = new Shell(L, W, H); s.body([-L / 2 + .15, L / 2 - .15], () => ({ w: W, top: H }), .35, [[.35, 1.1, '#fff', 1], [1.1, 2.55, '#eef1f2', 0]], ['#fff', .8]);
  s.windows(-L / 2 + .4, L / 2 - .4, 4, 1.25, 2.4, h, .3); s.doors([0], 1.8, .5, 2.5, h, '#ccd3d6'); for (const f of [1, -1]) s.quad([-1 * f, 1.2, f * (L / 2 - .11)], [1 * f, 1.2, f * (L / 2 - .11)], [1 * f, 2.4, f * (L / 2 - .11)], [-1 * f, 2.4, f * (L / 2 - .11)], MASK, 0, SCREEN); s.wheels([-2.8, 2.8], h, .36); return s.done();
}
const MODELS = { bartA: () => bart(true), bartB: () => bart(false), kissA: () => kiss(true), kissB: () => kiss(false), lrv, pcc, cable, bus, mover };

/** Cars in a full train, car length, width and height in metres, end and middle models, cars drawn when far away. */
export const STOCK = {
  BART: [8, 21.3, 3.2, 3.35, 'bartA', 'bartB', 3], OAK: [3, 9, 2.6, 3.1, 'mover', 'mover', 2], Caltrain: [7, 22.4, 3, 4.9, 'kissA', 'kissB', 3],
  tram: [2, 11.45, 2.65, 3.7, 'lrv', 'lrv', 2], F: [1, 14.2, 2.65, 3.3, 'pcc', 'pcc', 1], cable: [1, 8.4, 2.4, 3.2, 'cable', 'cable', 1], bus: [1, 14, 2.6, 3.2, 'bus', 'bus', 1],
};
export const stock = r => r.id === 'BOAK' ? STOCK.OAK : r.a === 'BART' ? STOCK.BART : r.a === 'Caltrain' ? STOCK.Caltrain : r.id === 'MF' ? STOCK.F : STOCK[r.m] || STOCK.bus;

const VS = `attribute vec3 aC,iC;attribute vec2 aK;varying vec3 vC,vN,vP;varying vec2 vK;varying float vY;uniform vec3 uSize;varying vec3 vL,vI;varying float vTail;
void main(){vTail=step(5.,iC.x);vC=mix(aC,iC-vec3(vTail*10.,0.,0.),aK.x);vK=aK;vY=position.y;vL=position*uSize;vI=normal/uSize;vec3 a=instanceMatrix[0].xyz,b=instanceMatrix[1].xyz,c=instanceMatrix[2].xyz;vN=a*normal.x/dot(a,a)+b*normal.y/dot(b,b)+c*normal.z/dot(c,c);vec4 p=instanceMatrix*vec4(position,1.);vP=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;
const FS = (fog, out, ghost) => `uniform vec3 uSun,uSunC,uSize;uniform float uAmb,uDir,uNight;varying vec3 vC,vN,vP;varying vec2 vK;varying float vY;varying vec3 vL,vI;varying float vTail;${fog}
float seam(float x,float gap,float w){float k=x/gap,e=fwidth(x);return (1.-smoothstep(w,w+e*1.4+.001,abs(fract(k+.5)-.5)*gap))*(1.-smoothstep(gap*.12,gap*.35,e));}
void main(){${ghost ? 'if(mod(gl_FragCoord.x+gl_FragCoord.y,4.)<2.)discard;' : ''}vec3 n=normalize(vN),v=normalize(uCam-vP),h=normalize(uSun+v);float m=vK.y,l=max(dot(n,uSun),0.),up=n.y*.5+.5,f=pow(1.-max(dot(n,v),0.),3.);
  bool glass=m>.5&&m<2.5;float day=1.-uNight;
  vec3 c=vC*(mix(.52,.95,up)*mix(.92,.78,uNight)+l*mix(.42,.5,day)*mix(vec3(1.),uSunC,.35));
  c*=mix(.62,1.,smoothstep(0.,.34,vY));
  if(m<.5){vec3 b=normalize(vI);float roof=smoothstep(.75,.95,b.y),wall=smoothstep(.8,.97,abs(b.x));c*=1.-.2*roof*seam(vL.z,1.15,.018)-.16*wall*seam(vL.z,2.4,.014);c*=1.-.1*roof*(1.-smoothstep(.5,.62,abs(vL.x)/uSize.x*1.35));c+=uSunC*(1.-roof)*(1.-wall)*.09*step(abs(b.z),.4)*day;}
  if(m<.5)c+=uSunC*pow(max(dot(n,h),0.),28.)*.28+uSky*f*.18;
  if(glass){c=vC*.8+uSky*(m<1.5?.16+f*.5:.03+f*.16)*mix(.5,1.,day)+uSunC*pow(max(dot(n,h),0.),70.)*.7;if(m<1.5)c=mix(c,vec3(1.,.86,.6),uNight*.9);}
  if(m>2.5&&m<4.5)c=vTail>.5?vec3(1.,.13,.08)*mix(.75,1.1,uNight):vC*mix(.95,1.2,uNight);if(m>5.5)c=vC*mix(.8,1.1,uNight)*(.55+.45*step(.35,fract(vL.x*4.5)));
  gl_FragColor=vec4(${ghost ? 'mix(c,uSky,.3)' : 'fogged(c,vP)'},1.);${out}}`;

/** One layer of vehicles: an instanced mesh for each model, plus the soft shadow under every car. */
export class Fleet {
  constructor(scene, U, fog, out, max, { ghosts = false, over = false } = {}) {
    this.kinds = {}; this.max = max;
    for (const [k, make] of Object.entries(Fleet.shapes ||= Object.fromEntries(Object.entries(MODELS).map(([k, f]) => [k, f()])))) {
      const g = make.clone(), n = k === 'bus' ? max : Math.min(max, 900), iC = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); g.setAttribute('iC', iC);
      const mk = (ghost, o) => { const m = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uSize: { value: new THREE.Vector3(...make.userData.size) } }, vertexShader: VS, fragmentShader: FS(fog, out, ghost), depthFunc: ghost ? THREE.GreaterDepth : THREE.LessEqualDepth, depthWrite: !ghost }), n); m.frustumCulled = false; m.renderOrder = o; m.visible = false; scene.add(m); return m; };
      const solid = mk(false, 5), ghost = ghosts ? mk(true, 4) : null; if (ghost) ghost.instanceMatrix = solid.instanceMatrix; this.kinds[k] = { solid, ghost, iC, n, c: 0 };
    }
    const q = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.shade = new THREE.InstancedMesh(q, new THREE.ShaderMaterial({ uniforms: { ...U, uSoft: { value: 1 } }, transparent: true, depthWrite: false, depthTest: !over, vertexShader: 'varying vec2 vU;void main(){vU=uv*2.-1.;gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uNight,uSoft;varying vec2 vU;void main(){vec2 d=max(abs(vU)-vec2(.45,.8),0.)/vec2(.55,.2);float a=1.-smoothstep(0.,1.,length(d));gl_FragColor=vec4(0.,.02,.04,a*a*uSoft*mix(.36,.5,uNight));}' }), max);
    this.shade.frustumCulled = false; this.shade.renderOrder = 3.5; scene.add(this.shade); this.s = 0;
    // Headlights on the track ahead, after dark.
    this.glow = new THREE.InstancedMesh(q, new THREE.ShaderMaterial({ uniforms: U, transparent: true, depthWrite: false, depthTest: !over, blending: 2, vertexShader: 'varying vec2 vU;void main(){vU=vec2(uv.x*2.-1.,1.-uv.y);gl_Position=projectionMatrix*viewMatrix*instanceMatrix*vec4(position,1.);}', fragmentShader: 'uniform float uNight;varying vec2 vU;void main(){float w=mix(.32,1.,vU.y),a=(1.-smoothstep(.2,1.,abs(vU.x)/w))*pow(1.-vU.y,1.5)*smoothstep(0.,.06,vU.y);gl_FragColor=vec4(1.,.87,.6,a*uNight*.75);}' }), 300); this.glow.frustumCulled = false; this.glow.renderOrder = 3.6; scene.add(this.glow); this.l = 0;
  }
  begin() { for (const k in this.kinds) this.kinds[k].c = 0; this.s = this.l = 0; }
  /** `end`: 1 for the leading car, -1 for the last. */
  add(kind, M, col, shade, end = 0) {
    const k = this.kinds[kind]; if (k.c >= k.n) return; const i = k.c++; k.solid.instanceMatrix.array.set(M, i * 16); k.iC.array[i * 3] = col.r + (end < 0 ? 10 : 0);
    if (end > 0 && this.night && this.l < 300) { const A = this.glow.instanceMatrix.array, o = this.l++ * 16; A.set(M, o); for (let q = 0; q < 3; q++) { A[o + q] *= 2.6; A[o + 8 + q] = M[8 + q] * 1.5; A[o + 12 + q] += M[8 + q] * 1.24 + M[4 + q] * .06; } }
    k.iC.array[i * 3 + 1] = col.g; k.iC.array[i * 3 + 2] = col.b;
    if (shade && this.s < this.max) { const A = this.shade.instanceMatrix.array, o = this.s++ * 16; A.set(M, o); for (let q = 0; q < 3; q++) { A[o + q] *= 1.75; A[o + 8 + q] *= 1.14; A[o + 12 + q] += M[4 + q] * .04; } A[o + 12] += shade[0] * M[5] * .3; A[o + 14] += shade[1] * M[5] * .3; }
  }
  end() {
    for (const q in this.kinds) { const k = this.kinds[q], on = k.c > 0; k.solid.visible = on; if (k.ghost) k.ghost.visible = on; if (!on) continue; k.solid.count = k.c; if (k.ghost) k.ghost.count = k.c; k.solid.instanceMatrix.needsUpdate = k.iC.needsUpdate = true; }
    this.glow.visible = this.l > 0; this.glow.count = this.l; this.glow.instanceMatrix.needsUpdate = true; this.shade.visible = this.s > 0; this.shade.count = this.s; this.shade.instanceMatrix.needsUpdate = true;
  }
}
