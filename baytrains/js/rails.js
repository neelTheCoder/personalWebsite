// The railway up close: one bed for every stretch of line, with a track for each direction, sleepers, rails,
// platforms and overhead wire. Lines that share a stretch share its tracks, and show as coloured edges beside it.
import * as THREE from '../vendor/three.js?v=78db702c08';
import { along } from './sim.js?v=78db702c08';
import { EX } from './tiles.js?v=78db702c08';

// How close two timetable shapes must run to be the same track, and the car width, train length and look of each kind.
const KIND = {
  BART: { tol: 6, W: 3.2, T: 170, bed: 0, third: 1, plat: [200, 1.05, 5.4, 1] }, OAK: { tol: 15, W: 2.6, T: 27, bed: 1, third: 0, plat: [40, .9, 4, 0] },
  Caltrain: { tol: 80, W: 3, T: 157, bed: 0, third: 0, plat: [190, .6, 5.6, 1], wire: [48, 6.05, 7.3] }, tram: { tol: 6, W: 2.65, T: 23, bed: 1, third: 0, plat: [46, .4, 3.5, 0], wire: [40, 4.8, 6] },
  F: { tol: 6, W: 2.65, T: 14, bed: 1, third: 0, wire: [40, 4.8, 6] }, cable: { tol: 5, W: 2.4, T: 8, bed: 2, third: 0 },
};
export const kindOf = r => r.k ||= r.m === 'bus' ? null : r.id === 'BOAK' ? 'OAK' : r.a === 'BART' ? 'BART' : r.a === 'Caltrain' ? 'Caltrain' : r.id === 'MF' ? 'F' : r.m === 'cable' ? 'cable' : 'tram';

const turn = (A, B, C) => { const a = B[0] - A[0], b = B[1] - A[1], c = C[0] - B[0], d = C[1] - B[1]; return Math.abs(Math.atan2(a * d - b * c, a * c + b * d)); };
/** Take the kinks out of surveyed points and round the curves. Says where each original point ended up. */
function smooth(V, heavy, pre, post) {
  const n = V.length, rev = V.map((v, i) => i > 0 && i < n - 1 && turn(V[i - 1], v, V[i + 1]) > 2.3), back = i => rev[i - 1] || rev[i] || rev[i + 1];   // trains reverse at SFO
  if (heavy) for (let t = 0; t < 6; t++) for (let i = 1; i < n - 1; i++) { const b = turn(V[i - 1], V[i], V[i + 1]); if (b > .4 && b < 2.3 && !back(i)) for (const q of [0, 1]) V[i][q] = (V[i - 1][q] + V[i + 1][q]) / 2; }
  const Q = [V[0]], at = [0], W = i => i < 0 ? pre : i >= n ? post : V[i], bend = i => W(i - 1) && W(i + 1) ? turn(W(i - 1), V[i], W(i + 1)) : 0;
  for (let i = 1; i < n; i++) {
    const A = V[i - 1], B = V[i], b = Math.max(bend(i - 1), bend(i)), L = Math.hypot(B[0] - A[0], B[1] - A[1]);
    if (b > .03 && b < 1.2 && L > 12) { const m = b > .15 ? 5 : 3, A0 = W(i - 2), B1 = W(i + 1), tan = (p, c, q) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l * L, (q[1] - p[1]) / l * L]; }, ta = tan(A0 || A, A, B), tb = tan(A, B, B1 || B); for (let k = 1; k < m; k++) { const u = k / m, u2 = u * u, u3 = u2 * u, h = [2 * u3 - 3 * u2 + 1, u3 - 2 * u2 + u, 3 * u2 - 2 * u3, u3 - u2], f = q => h[0] * A[q] + h[1] * ta[q] + h[2] * B[q] + h[3] * tb[q]; Q.push([f(0), f(1), A[2] + (B[2] - A[2]) * u, u < .5 ? A[3] : B[3]]); } }
    Q.push(B); at.push(Q.length - 1);
  }
  const N = Q.length, P = { n: N, X: Float32Array.from(Q, q => q[0]), Z: Float32Array.from(Q, q => q[1]), H: Float32Array.from(Q, q => q[2]), D: new Float64Array(N), u: Q.map(q => q[3]).join(''), R: Q.map(() => new Set()), dir: new Uint8Array(N) };
  for (let i = 1; i < N; i++) P.D[i] = P.D[i - 1] + Math.hypot(P.X[i] - P.X[i - 1], P.Z[i] - P.Z[i - 1]); P.len = P.D[N - 1]; return { P, at };
}

/** Even out how far along the track each point falls, so a kink in one survey doesn't make its trains lurch. */
function ease(at, D) {
  for (let i = 0; i < at.length;) {
    let e = i; const p = at[i].p; while (p >= 0 && e + 1 < at.length && at[e + 1].p === p && (e === i || (at[e + 1].d > at[e].d) === (at[i + 1].d > at[i].d) || Math.abs(at[e + 1].d - at[e].d) < 5) && Math.abs(Math.abs(at[e + 1].d - at[e].d) - D[e + 1] + D[e]) < 45) e++;
    if (e - i > 8) { const up = at[e].d > at[i].d ? 1 : -1, off = []; for (let k = i; k <= e; k++) off.push(at[k].d - up * D[k]); for (let k = i + 1; k < e; k++) { const w = Math.min(5, k - i, e - k); let t = 0; for (let q = -w; q <= w; q++) t += off[k - i + q]; at[k].d = up * D[k] + t / (2 * w + 1); } }
    i = e + 1;
  }
}

/** Merge the shapes of every pattern into pieces of track. Each shape then points into the pieces, so trains stay on the rails.
 *  It works in small steps, so the map keeps moving meanwhile. Trains move onto the shared track when link() is called. */
export function* weaving(net) {
  const out = [], done = [];
  for (const kind in KIND) {
    const { tol } = KIND[kind], heavy = kind === 'BART' || kind === 'Caltrain', uses = new Map(), pieces = [], grid = new Map(), CELL = 160, key = (x, z) => Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
    for (const p of net.patterns) if (kindOf(p.route) === kind) { const u = uses.get(p.shape) || uses.set(p.shape, { d: p.d, R: new Set() }).get(p.shape); u.R.add(kind === 'Caltrain' && p.route.id !== 'CSouth County' ? net.routes.findIndex(r => r.id === 'CLocal') : p.r); }
    const index = (P, i) => { for (let s = 1; s < P.n; s++) { const x0 = Math.min(P.X[s - 1], P.X[s]) - tol, x1 = Math.max(P.X[s - 1], P.X[s]) + tol, z0 = Math.min(P.Z[s - 1], P.Z[s]) - tol, z1 = Math.max(P.Z[s - 1], P.Z[s]) + tol; for (let a = Math.floor(x0 / CELL); a <= Math.floor(x1 / CELL); a++) for (let b = Math.floor(z0 / CELL); b <= Math.floor(z1 / CELL); b++) { const k = a * 4096 + b, c = grid.get(k); if (c) c.push(i, s); else grid.set(k, [i, s]); } } };
    const near = (x, z, hx, hz, last, ld, L, o) => {
      let best = tol; o.p = -1; const c = grid.get(key(x, z)); if (!c) return;
      for (let q = 0; q < c.length; q += 2) { const P = pieces[c[q]], s = c[q + 1], ax = P.X[s - 1], az = P.Z[s - 1], bx = P.X[s] - ax, bz = P.Z[s] - az, l = Math.hypot(bx, bz) || 1; const u = Math.max(0, Math.min(1, ((x - ax) * bx + (z - az) * bz) / l / l)); if (Math.abs(bx * hx + bz * hz) < l * .8 && !(c[q] === last && Math.abs(P.D[s - 1] + l * u - ld) < L * 1.6 + 30)) continue; const e = Math.hypot(x - ax - bx * u, z - az - bz * u) - (c[q] === last ? 1.5 : 0); if (e < best) { best = e; o.p = c[q]; o.d = P.D[s - 1] + l * u; o.x = ax + bx * u; o.z = az + bz * u; } }
    };
    for (const [s, { d, R }] of [...uses].sort((a, b) => a[1].d - b[1].d || b[0].len - a[0].len)) {
      const n = s.n, at = [], fresh = [], t = {}; let last = -1, ld = 0; s.sp = new Int32Array(n).fill(-1); s.sa = new Float64Array(n); s.sb = new Float64Array(n);
      for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), l = Math.hypot(s.X[b] - s.X[a], s.Z[b] - s.Z[a]) || 1, o = {}; near(s.X[i], s.Z[i], (s.X[b] - s.X[a]) / l, (s.Z[b] - s.Z[a]) / l, last, ld, s.D[i] - s.D[a], o); last = o.p; ld = o.d; at.push(o); }
      ease(at, s.D); for (const q of at) if (q.p >= 0) { along(pieces[q.p], q.d, t); q.x = t.x; q.z = t.z; }
      const mark = (P, k, up) => { P.dir[k] |= up ? 1 : 2; for (const r of R) P.R[k].add(r); };
      for (let i = 1; i < n; i++) {
        const a = at[i - 1], b = at[i], L = s.D[i] - s.D[i - 1];
        if (a.p >= 0 && a.p === b.p && Math.abs(Math.abs(a.d - b.d) - L) < Math.max(25, L * .5)) { const P = pieces[a.p], lo = Math.min(a.d, b.d), hi = Math.max(a.d, b.d); s.sp[i] = a.p; s.sa[i] = a.d; s.sb[i] = b.d; for (let k = Math.max(1, seek(P.D, lo)); k < P.n && P.D[k - 1] < hi; k++) { const m = (P.D[k] + P.D[k - 1]) / 2; if (m >= lo && m <= hi) mark(P, k, b.d > a.d); } continue; }
        let e = i; while (e + 1 < n && !(at[e].p >= 0 && at[e].p === at[e + 1].p && Math.abs(Math.abs(at[e].d - at[e + 1].d) - (s.D[e + 1] - s.D[e])) < Math.max(25, (s.D[e + 1] - s.D[e]) * .5))) e++;
        const m = e - i + 2, V = [], id = pieces.length + fresh.length;
        for (let k = 0; k < m; k++) { const v = i - 1 + k, j = (!k || k === m - 1) && at[v].p >= 0; V.push([j ? at[v].x : s.X[v], j ? at[v].z : s.Z[v], s.H[v], s.u ? s.u[v] : '0']); }
        const A = V[0], B = V[m - 1], old = pieces.findIndex(q => Math.abs(q.len - (s.D[e] - s.D[i - 1])) < 12 && (Math.hypot(q.X[0] - A[0], q.Z[0] - A[1]) + Math.hypot(q.X[q.n - 1] - B[0], q.Z[q.n - 1] - B[1]) < 5 || Math.hypot(q.X[0] - B[0], q.Z[0] - B[1]) + Math.hypot(q.X[q.n - 1] - A[0], q.Z[q.n - 1] - A[1]) < 5));
        if (old >= 0 && m < 12) { const P = pieces[old], up = Math.hypot(P.X[0] - A[0], P.Z[0] - A[1]) < 5, f = v => { const u = (s.D[v] - s.D[i - 1]) / (s.D[e] - s.D[i - 1] || 1) * P.len; return up ? u : P.len - u; }; for (let v = i; v <= e; v++) { s.sp[v] = old; s.sa[v] = f(v - 1); s.sb[v] = f(v); } for (let k = 1; k < P.n; k++) mark(P, k, up); i = e; continue; }   // the same short link as an earlier line's
        const own = v => v >= 0 && v < n ? [s.X[v], s.Z[v]] : null, { P, at: ix } = smooth(V, heavy, own(i - 2), own(e + 1)); const go = ix.map(k => ({ p: 0, d: P.D[k] })); ease(go, s.D.subarray(i - 1, e + 1)); for (let k = 1; k < m; k++) { s.sp[i - 1 + k] = id; s.sa[i - 1 + k] = go[k - 1].d; s.sb[i - 1 + k] = go[k].d; } for (let k = 1; k < P.n; k++) mark(P, k, true);
        fresh.push(P); i = e;
      }
      for (const P of fresh) { pieces.push(P); index(P, pieces.length - 1); } done.push([s, pieces]); yield;
    }
    if (!pieces.length) continue;
    // platforms, on the outside of the track each stop is on
    const stops = [], seen = new Set(), o = {}; if (KIND[kind].plat) for (const p of net.patterns) if (kindOf(p.route) === kind) for (const m of p.m) { const s = p.shape, T = Math.min(KIND[kind].T, s.len), q = Math.max(T / 2, Math.min(s.len - T / 2, m)); where(s, q, o); const P = pieces[o.piece], k = o.piece + '|' + o.sgn + '|', b = Math.round(o.at / 70); along(P, o.at, o); if (o.tunnel || seen.has(k + b) || seen.has(k + (b - 1)) || seen.has(k + (b + 1))) continue; seen.add(k + b); stops.push({ P, d: o.at, s: o.sgn }); }
    out.push({ kind, pieces, stops, a: kind === 'BART' || kind === 'OAK' ? 'BART' : kind === 'Caltrain' ? 'Caltrain' : 'Muni' });
  }
  return { groups: out, link() { for (const [s, pieces] of done) s.pieces = pieces; } };
}
export function weave(net) { const w = weaving(net); let r; do r = w.next(); while (!r.done); r.value.link(); return r.value.groups; }
const seek = (D, d) => { let a = 0, b = D.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (D[m] <= d) a = m; else b = m; } return a; };
function where(s, d, o) { const D = s.D, a = seek(D, d), b = a + 1, u = Math.max(0, Math.min(1, (d - D[a]) / (D[b] - D[a] || 1))); o.piece = s.sp[b]; o.at = s.sa[b] + (s.sb[b] - s.sa[b]) * u; o.sgn = s.sb[b] < s.sa[b] ? -1 : 1; }
/** Like along(), but on the shared track. */
export function place(s, d, o) {
  if (!s.pieces) return along(s, d, o); where(s, d, o); const g = o.sgn; along(s.pieces[o.piece], o.at, o); if (g < 0) { o.dx = -o.dx; o.dz = -o.dz; o.dh = -o.dh; } return o;
}

const normals = P => { const N = new Float32Array(P.n * 2); for (let i = 0; i < P.n; i++) { const a = Math.max(0, i - 1), b = Math.min(P.n - 1, i + 1); let x1 = P.X[i] - P.X[a], z1 = P.Z[i] - P.Z[a], x2 = P.X[b] - P.X[i], z2 = P.Z[b] - P.Z[i]; const l1 = Math.hypot(x1, z1), l2 = Math.hypot(x2, z2); if (l1) { x1 /= l1; z1 /= l1; } if (l2) { x2 /= l2; z2 /= l2; } if (!l1) { x1 = x2; z1 = z2; } if (!l2) { x2 = x1; z2 = z1; } let tx = x1 + x2, tz = z1 + z2; const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; const m = 1 / Math.max(.6, tx * x1 + tz * z1); N[i * 2] = -tz * m; N[i * 2 + 1] = tx * m; } return N; };
const geo = (A, I) => { const g = new THREE.BufferGeometry(); for (const [k, [a, n]] of Object.entries(A)) g.setAttribute(k, new THREE.Float32BufferAttribute(a, n)); g.setIndex(I); return g; };
const EDGE = 1.95, STRIPE = .5;

/** Everything drawn for the railway. World owns one and moves its uniforms. */
export class Rails {
  constructor(scene, net) { this.scene = scene; this.net = net; }
  *make(U, fog, out) {
    const { scene, net } = this, { groups, link } = yield* weaving(net), tint = net.routes.map(r => new THREE.Color(r.a === 'Caltrain' ? '#d8334a' : r.c)); this.groups = groups;
    const blend = { depthTest: false, depthWrite: false, side: THREE.DoubleSide, blending: 5, blendSrcAlpha: 200, blendDstAlpha: 201 };      // 5: blend by alpha, yet drawn with the solid things, so buildings still cover the track
    for (const g of this.groups) {
      const K = KIND[g.kind], P = [], N = [], S = [], I = [], p = [], n = [], o = [], c = [], q = [], i = []; g.K = K; g.ds = { value: 3 }; g.on = { value: 1 }; g.only = { value: -1 };
      for (const pc of g.pieces) {
        yield; const M = pc.N = normals(pc), k0 = P.length / 3;
        for (let v = 0; v < pc.n; v++) { const m = pc.dir[v] || pc.dir[v + 1] || 3; for (const e of [-1, 1]) { P.push(pc.X[v], pc.H[v] * EX, pc.Z[v]); N.push(M[v * 2], M[v * 2 + 1]); S.push(e, pc.D[v], pc.u[v] === '1' ? 1 : 0, m); } }
        for (let v = 1; v < pc.n; v++) {
          const k = k0 + v * 2; I.push(k - 2, k - 1, k, k, k - 1, k + 1);
          const L = [...pc.R[v]].sort((a, b) => net.routes[a].l - net.routes[b].l), m = pc.dir[v] || 3, w = Math.min(STRIPE, 1.5 / L.length);
          for (const [j, r] of L.entries()) { const C = tint[r]; for (const e of [1, -1]) { const ks = e > 0 ? (m & 1 ? 1 : -1) : (m & 2 ? -1 : 1), a = EDGE + j * w, b = a + w * .92, z = p.length / 3; for (const [x, y] of [[v - 1, a], [v - 1, b], [v, a], [v, b]]) { p.push(pc.X[x], pc.H[x] * EX, pc.Z[x]); n.push(M[x * 2], M[x * 2 + 1]); o.push(ks, e * y); c.push(C.r, C.g, C.b); q.push(pc.D[x], pc.u[x] === '1' ? 1 : 0, r); } i.push(z, z + 1, z + 2, z + 2, z + 1, z + 3); } }
        }
      }
      const uni = { ...U, uDS: g.ds, uOn: g.on, uOnly: g.only };
      g.bed = new THREE.Mesh(geo({ position: [P, 3], aN: [N, 2], aS: [S, 4] }, I), new THREE.ShaderMaterial({ ...blend, uniforms: uni,
        vertexShader: `attribute vec2 aN;attribute vec4 aS;uniform float uDS,uG;varying float vQ,vD,vT;varying vec2 vM;varying vec3 vP;void main(){float h=uDS+uG*2.4;vec3 p=position;p.xz+=aN*aS.x*h;p.y+=2.;vQ=aS.x*h/uG;vD=aS.y;vT=aS.z;vM=vec2(mod(aS.w,2.),step(1.5,aS.w));vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
        fragmentShader: `uniform vec3 uLand,uRoof,uSun;uniform float uDS,uG,uNear,uOn,uAmb,uDir,uNight;varying float vQ,vD,vT;varying vec2 vM;varying vec3 vP;${fog}
          float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x);}
          float band(float x,float a,float w){return 1.-smoothstep(a-w,a+w,abs(x));}
          void main(){float tc=uDS/uG,w=max(fwidth(vQ)*.6,.001),lod=log2(max(uG,1.)),f=fract(lod),o2=exp2(floor(lod));
            float ur=vQ-tc,ul=-vQ-tc;bool right=vM.x>.5&&(vQ>0.||vM.y<.5);float u=right?ur:ul,au=abs(u);                      // metres from the middle of the nearer track, outward positive
            float bed=band(u,1.8,w+.1);if(vM.x+vM.y>1.5)bed=max(bed,step(abs(vQ),tc));if(bed<.01)discard;
            float sp=${K.bed ? '6.' : '1.5'}*o2,k=vD/sp,i=floor(k+.5),e=fwidth(k)*.7,tie=(1.-smoothstep(${K.bed ? '.015' : '.2'}*uG/o2-e,${K.bed ? '.015' : '.2'}*uG/o2+e,abs(k-i)))*mix(1.,1.-f,mod(i,2.));
            float g1=h(floor(vP.xz/(.28*o2))),g2=h(floor(vP.xz/(.56*o2))),grit=mix(g1,g2,f)-.5,fine=1.-smoothstep(.3,1.2,fwidth(vP.x)/(.28*o2));
            vec3 c;${K.bed === 0 ? `c=uLand*vec3(.63,.6,.57)*(1.+grit*.34*fine);c*=mix(.86,1.,band(u,1.45,.35));vec3 ti=uLand*vec3(1.05,1.03,.99)*(1.-.12*smoothstep(.9,1.25,au));c=mix(c,ti,tie*band(u,1.28,w)*.92);`
              : K.bed === 1 ? `c=mix(uLand,vec3(dot(uLand,vec3(.33))),.4)*(.8+grit*.06*fine);c*=1.-.3*tie*band(u,1.75,w);c*=1.-.16*band(au-1.72,.06,w);c*=1.-.12*band(u,.55,.2);`
              : `c=mix(uLand,vec3(dot(uLand,vec3(.33))),.4)*(.8+grit*.06*fine);c*=1.-.62*band(u,.05,w);c*=1.-.14*band(au-.2,.05,w);`}
            c*=1.-.4*band(au-.8,.12,w+.05);                                                                           // the rail's own shadow
            float lit=uAmb+uDir*max(uSun.y,0.)*1.05;c*=lit;
            vec3 steel=mix(uRoof*1.12,vec3(.75,.85,.95),uNight*.35)*(lit+.12);c=mix(c,steel,band(au-.72,max(.075,w*.8),w*.8));
            ${K.third ? 'float th=band(u-1.42,.11,w);c=mix(c,vec3(.93,.78,.36)*lit*mix(1.,.62,uNight),th*.95);c*=1.-.3*band(u-1.6,.05,w);' : ''}
            float a=bed*uNear*mix(.35,1.,uOn);if(vT>.5){c=mix(c,uLand*.45,.45);a*=.62;}
            gl_FragColor=vec4(fogged(c,vP),a);${out}}` })); g.bed.renderOrder = 2.05;
      g.edge = new THREE.Mesh(geo({ position: [p, 3], aN: [n, 2], aO: [o, 2], aC: [c, 3], aQ: [q, 3] }, i), new THREE.ShaderMaterial({ ...blend, uniforms: uni,
        vertexShader: `attribute vec2 aN,aO;attribute vec3 aC,aQ;uniform float uDS,uG;varying vec3 vC,vQ,vP;void main(){vec3 p=position;p.xz+=aN*(aO.x*uDS+aO.y*uG);p.y+=2.;vC=aC;vQ=aQ;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
        fragmentShader: `uniform vec3 uLand;uniform float uG,uNear,uOn,uOnly,uNight;varying vec3 vC,vQ,vP;${fog}void main(){if(vQ.y>.5&&fract(vQ.x/(9.*exp2(floor(log2(max(uG,1.))))))>.66)discard;float on=uOn*(uOnly<-.5||abs(uOnly-vQ.z)<.5?1.:.12);vec3 c=mix(uLand*.8,mix(vC,vC*.72,uNight*.55),on);gl_FragColor=vec4(fogged(c,vP),uNear);${out}}` })); g.edge.renderOrder = 2.06;
      g.kit = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: uni, side: THREE.DoubleSide,
        vertexShader: `attribute vec2 aN;attribute vec4 aO;attribute vec3 aC,aE;uniform float uDS,uG,uUp,uPx;varying vec3 vC,vE,vP;void main(){vec2 t=vec2(aN.y,-aN.x);vec3 p=position;p.xz+=aN*(aO.x*uDS+aO.y*uG)+t*aO.w*uG;p.y+=2.05+aO.z*uUp;if(aE.y>1.5){p.xz+=aN*(aE.y-3.)*max(.03*uG,uPx*.45);vE=vec3(0.,1.,0.);}else vE=vec3(aN.x*aE.x+t.x*aE.z,aE.y,aN.y*aE.x+t.y*aE.z);vC=aC;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
        fragmentShader: `uniform vec3 uSun,uSunC;uniform float uAmb,uDir,uNight;varying vec3 vC,vE,vP;${fog}void main(){vec3 n=normalize(vE);float l=max(dot(n,uSun),0.);vec3 c=vC;if(c.r>1.){c=vec3(1.,.86,.62)*mix(.95,1.2,uNight);}else c*=(uAmb*mix(.72,1.05,n.y*.5+.5)+uDir*l*1.05)*mix(vec3(1.),uSunC,.2)*mix(1.,.62,uNight);gl_FragColor=vec4(fogged(c,vP),1.);${out}}` })); g.kit.renderOrder = 3.2;
      for (const m of [g.bed, g.edge, g.kit]) { m.frustumCulled = false; m.visible = false; scene.add(m); }
    }
    link();
  }
  /** What to show: `shown(agency)`, and the one line to pick out, if any. `on` false greys the track. */
  mark(shown, only, on) { const r = only ? this.net.routes.findIndex(q => q.id === only) : -1; for (const g of this.groups) { g.shown = shown(g.a); g.on.value = on ? 1 : 0; g.only.value = r < 0 || g.a === 'Caltrain' ? -1 : r; } }
  frame(x, z, near, g, k) {
    for (const q of this.groups) { q.ds.value = q.K.W * g * k; const on = q.shown !== false && near > .01; q.bed.visible = q.edge.visible = on; q.kit.visible = on && g < 5 && !!q.built; }
    if (near < .6 || g > 5) return; if (this.cx == null || Math.hypot(x - this.cx, z - this.cz) > 500) { this.cx = x; this.cz = z; for (const q of this.groups) q.due = true; }
    const q = this.groups.find(q => q.due && q.shown !== false); if (q) { q.due = false; this.build(q, this.cx, this.cz, 1900); }   // one kind a frame, so nothing stutters
  }
  /** Platforms, poles and wire near the camera. */
  build(g, x, z, R) {
    const P = [], N = [], O = [], C = [], E = [], I = [], { plat, wire, W } = g.K, o = {}, rgb = h => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; }, STEEL = rgb('#7c878d'), WIRE = rgb('#3b454b'), SLAB = rgb('#cfcac2'), SIDE = rgb('#a39e97'), YEL = rgb('#f2c230'), ROOF = rgb(g.kind === 'Caltrain' ? '#b8474c' : '#e9ecec'), LAMP = [2, 2, 2];
    const v = (b, a) => { P.push(b.x, b.h * EX, b.z); N.push(b.nx, b.nz); O.push(...a.o); C.push(...a.c); E.push(...a.e); return P.length / 3 - 1; };
    // A quad between two places on the line: lateral [k, m] pairs and heights at each edge.
    const strip = (A, B, e, a, b, col, n) => { const q = [v(A, { o: [...a, 0], c: col, e: n }), v(A, { o: [...b, 0], c: col, e: n }), v(B, { o: [...a, 0], c: col, e: n }), v(B, { o: [...b, 0], c: col, e: n })]; I.push(q[0], q[1], q[2], q[2], q[1], q[3]); };
    const box = (b, k, x0, x1, y0, y1, z0, z1, col) => { const f = (n, L) => { const q = L.map(([a, h, c]) => v(b, { o: [k, a, h, c], c: col, e: n })); I.push(q[0], q[1], q[2], q[0], q[2], q[3]); }; f([0, 1, 0], [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]]); f([1, 0, 0], [[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]]); f([-1, 0, 0], [[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]]); f([0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]); f([0, 0, -1], [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]]); };
    const at = (p, d) => { along(p, Math.max(0, Math.min(p.len, d)), o); return { x: o.x, z: o.z, h: o.h, nx: -o.dz, nz: o.dx, t: o.tunnel, d }; }, inR = b => Math.hypot(b.x - x, b.z - z) < R;
    if (plat) for (const s of g.stops) {
      const c = at(s.P, s.d); if (!inR(c)) continue; const [L, H, D1, roof] = plat, a = Math.max(0, s.d - L / 2), b = Math.min(s.P.len, s.d + L / 2), n = Math.max(2, Math.ceil((b - a) / 10)), e = s.s, Q = Array.from({ length: n + 1 }, (_, i) => at(s.P, a + (b - a) * i / n)), l = (m, h) => [e, e * m, h], x0 = W / 2 + .22;
      for (let i = 1; i <= n; i++) { const A = Q[i - 1], B = Q[i]; strip(A, B, e, l(x0, H), l(x0 + .5, H), YEL, [0, 1, 0]); strip(A, B, e, l(x0 + .5, H), l(D1, H), SLAB, [0, 1, 0]); strip(A, B, e, l(x0, 0), l(x0, H), SIDE, [-e, 0, 0]); strip(A, B, e, l(D1, 0), l(D1, H), SIDE, [e, 0, 0]);
        if (roof && i > n * .28 && i <= n * .72) { strip(A, B, e, l(x0 + 1, 4.6), l(D1 + .2, 4.15), ROOF, [e * .15, 1, 0]); strip(A, B, e, l(x0 + 1, 4.35), l(x0 + 1, 4.6), SIDE, [-e, 0, 0]); strip(A, B, e, l(D1 + .2, 3.95), l(D1 + .2, 4.15), SIDE, [e, 0, 0]); if (i % 2) { const m = (D1 + x0) / 2 + .6; box(B, e, e * m - .1, e * m + .1, H, 4.4, -.1, .1, STEEL); } }
        else if (roof && i % 4 === 1) { const m = D1 - .4; box(B, e, e * m - .07, e * m + .07, H, 4.6, -.07, .07, STEEL); box(B, e, e * (m - .5) - .4, e * (m - .5) + .4, 4.6, 4.72, -.14, .14, LAMP); } }
      for (const [q, f] of [[Q[0], -1], [Q[n], 1]]) box(q, e, Math.min(e * x0, e * D1), Math.max(e * x0, e * D1), 0, H - .01, -.05, .05, SIDE);
    }
    if (wire) for (const p of g.pieces) {
      const [gap, y, top] = wire; let last = null;
      for (let d = gap / 2; d < p.len; d += gap) {
        const b = at(p, d), k = Math.min(p.n - 1, Math.max(1, p.D.findIndex(q => q > d))), ok = inR(b) && !b.t && (g.kind !== 'Caltrain' || [...p.R[k]].some(r => this.net.routes[r].id === 'CLocal')); if (!ok) { last = null; continue; } const m = p.dir[k] || 3;
        for (const e of [1, -1]) {
          if (!(m & (e > 0 ? 1 : 2))) continue; const px = W / 2 + 1.15, s = (a, b2) => [Math.min(e * a, e * b2), Math.max(e * a, e * b2)];
          box(b, e, e * px - .11, e * px + .11, 0, top + .5, -.11, .11, STEEL); box(b, e, ...s(-.25, px), top - .06, top + .06, -.05, .05, STEEL); box(b, e, ...s(-.1, px), y + .25, y + .33, -.04, .04, STEEL);
          if (last && last.m & (e > 0 ? 1 : 2)) { const n = 4; let A = last.b; for (let i = 1; i <= n; i++) { const B = i === n ? b : at(p, d - gap + gap * i / n), sag = q => top - 1 * (top - y) * .75 * 4 * q * (1 - q), h0 = sag((i - 1) / n), h1 = sag(i / n); for (const [ya, yb] of [[y, y], [h0, h1]]) { const q = [v(A, { o: [e, 0, ya, 0], c: WIRE, e: [0, 2, 0] }), v(A, { o: [e, 0, ya, 0], c: WIRE, e: [0, 4, 0] }), v(B, { o: [e, 0, yb, 0], c: WIRE, e: [0, 2, 0] }), v(B, { o: [e, 0, yb, 0], c: WIRE, e: [0, 4, 0] })]; I.push(q[0], q[1], q[2], q[2], q[1], q[3]); } A = B; } }
        }
        last = { b, m };
      }
    }
    g.kit.geometry.dispose(); g.built = I.length; if (I.length) g.kit.geometry = geo({ position: [P, 3], aN: [N, 2], aO: [O, 4], aC: [C, 3], aE: [E, 3] }, I);
  }
}
/** Half a train's length, for keeping one behind another. */
export const half = r => (KIND[kindOf(r)]?.T || 14) / 2;
/** Hold back any train that would be drawn on top of the one ahead of it on the same track. Each item has {s, d, r, t}. */
export function queue(L, dt) {
  const by = new Map(), o = {}; for (const q of L) { if (!q.s.pieces) { q.want = 0; continue; } where(q.s, q.d, o); q.at = o.at * o.sgn; q.want = 0; const k = q.r.k + o.piece * 2 + (o.sgn > 0 ? 1 : 0), g = by.get(k); if (g) g.push(q); else by.set(k, [q]); }
  for (const g of by.values()) { if (g.length < 2) continue; g.sort((a, b) => b.at - a.at || (a.t?.start || 0) - (b.t?.start || 0)); for (let i = 1; i < g.length; i++) { const lead = g[i - 1], q = g[i], gap = half(lead.r) + half(q.r) + 9; q.want = Math.min(500, Math.max(0, q.at - (lead.at - lead.want - gap))); } }
  const k = Math.min(1, dt * 2.5); for (const q of L) { const h = q.t || q; h.push = h.push == null ? q.want : h.push + (q.want - h.push) * k; q.d = Math.max(0, q.d - h.push); }
}
