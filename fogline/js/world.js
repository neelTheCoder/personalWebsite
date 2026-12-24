// The 3D scene: terrain, buildings, tracks and trains.
import * as THREE from '../vendor/three.module.min.js';
import { along } from './sim.js';
import { Fleet, stock } from './fleet.js';

export const EX = 1.5;                                  // hills are drawn 1.5x taller than life
const V3 = THREE.Vector3, C = h => new THREE.Color(h);
const bytes = b => Uint8Array.from(atob(b), c => c.charCodeAt(0));
const image = b => createImageBitmap(new Blob([bytes(b)], { type: 'image/webp' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });

// Light through the day, keyed by the sun's height above the horizon in degrees.
const SKY = [
  [-14, { land: '#1b2730', park: '#1b3331', road: '#34444e', water: '#0c161e', deep: '#091118', wall: '#33444f', roof: '#40535f', sky: '#0b141b', sun: '#8fb0c8', amb: .74, dir: .34, night: 1 }],
  [-3, { land: '#3d4654', park: '#36504d', road: '#5a6270', water: '#26394a', deep: '#1d2c3b', wall: '#5c6473', roof: '#747a87', sky: '#5b5f78', sun: '#e8a58c', amb: .72, dir: .4, night: .75 }],
  [4, { land: '#bdb6b3', park: '#8c9f86', road: '#eaddd2', water: '#6f97a3', deep: '#5a8593', wall: '#c6bcb9', roof: '#ece1da', sky: '#f0c3a0', sun: '#ffd2a0', amb: .62, dir: .52, night: .12 }],
  [18, { land: '#d5dbd6', park: '#a4bf98', road: '#f4f6f3', water: '#6fa9b3', deep: '#5796a3', wall: '#d3d8d6', roof: '#f7f8f5', sky: '#d3e4e6', sun: '#fff6e6', amb: .6, dir: .5, night: 0 }],
];
export function sunHeight(ymd, sec) {                    // good to about a degree, plenty for light
  const y = (ymd / 10000) | 0, n = (Date.UTC(y, ((ymd / 100) | 0) % 100 - 1, ymd % 100) - Date.UTC(y, 0, 0)) / 864e5;
  const dec = -23.44 * Math.cos(2 * Math.PI * (n + 10) / 365), dst = ymd % 10000 > 308 && ymd % 10000 < 1105 ? 1 : 0;
  const ha = ((sec / 3600 - dst - 12.16) * 15) * Math.PI / 180, L = 37.77 * Math.PI / 180, d = dec * Math.PI / 180;
  const s = Math.sin(L) * Math.sin(d) + Math.cos(L) * Math.cos(d) * Math.cos(ha);
  return { alt: Math.asin(s) * 180 / Math.PI, ha };
}

const U = { uLand: { value: C(0) }, uPark: { value: C(0) }, uRoad: { value: C(0) }, uWater: { value: C(0) }, uDeep: { value: C(0) }, uWall: { value: C(0) }, uRoof: { value: C(0) }, uSky: { value: C(0) }, uSunC: { value: C(0) }, uSun: { value: new V3(.4, .8, .3) }, uAmb: { value: .6 }, uDir: { value: .5 }, uNight: { value: 0 }, uFog: { value: 1e-5 }, uTime: { value: 0 }, uW: { value: 20 }, uLW: { value: 20 }, uCam: { value: new V3() }, uDim: { value: 0 }, uGrow: { value: 1 }, uCut: { value: 0 }, uAt: { value: new V3() } };
const FOG = `uniform vec3 uSky,uCam;uniform float uFog;vec3 fogged(vec3 c,vec3 p){float d=distance(p,uCam)*uFog;return mix(c,uSky,1.-exp(-d*d));}`;
const OUT = `
#include <colorspace_fragment>
`;

const groundMat = tex => new THREE.ShaderMaterial({
  uniforms: { ...U, uMask: { value: tex }, uFine: { value: 0 } },
  vertexShader: `varying vec2 vUv;varying vec3 vP,vN;void main(){vUv=uv;vP=position;vN=normal;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}`,
  fragmentShader: `uniform sampler2D uMask;uniform vec3 uLand,uPark,uRoad,uWater,uDeep,uSunC,uSun;uniform float uAmb,uDir,uNight,uTime,uFine;varying vec2 vUv;varying vec3 vP,vN;${FOG}
  void main(){vec3 m=texture2D(uMask,vUv).rgb;vec3 n=normalize(vN);float l=max(dot(n,uSun),0.);
    float w=smoothstep(.35,.65,m.r),r=smoothstep(.22,.6,m.b);
    vec3 c=mix(uLand,uPark,smoothstep(.3,.7,m.g));c=mix(c,uRoad,smoothstep(.1,.5,m.b)*mix(.6,.95,uFine));
    c*=uAmb+uDir*l*1.05+.12*(n.y-.8);
    c+=vec3(1.,.62,.3)*uNight*r*.055;
    float s=sin(vP.x*.011+uTime*.35+sin(vP.z*.007))*sin(vP.z*.013-uTime*.27);
    vec3 wc=mix(uDeep,uWater,.55+.22*s);wc=mix(wc,uRoad*.9,smoothstep(.35,.7,m.b));
    c=mix(c,wc,w);gl_FragColor=vec4(fogged(c,vP),1.);${OUT}}`,
});
const buildingMat = new THREE.ShaderMaterial({
  uniforms: U, side: THREE.DoubleSide,
  vertexShader: `attribute vec2 aH;varying vec3 vP;varying vec2 vH;uniform float uGrow;void main(){vec3 p=position;p.y=aH.y+(p.y-aH.y)*uGrow;vP=p;vH=aH;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
  fragmentShader: `uniform vec3 uWall,uRoof,uSun,uSunC,uAt;uniform float uAmb,uDir,uNight,uCut;varying vec3 vP;varying vec2 vH;${FOG}
  float h(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  void main(){if(uCut>0.){vec3 b=uAt-uCam;float k=dot(vP-uCam,b)/dot(b,b),q=distance(vP,uCam+b*clamp(k,0.,1.))/uCut;if(k<.99&&(q<.7||(q<1.&&mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5)))discard;}
    vec3 n=normalize(cross(dFdx(vP),dFdy(vP)));if(dot(n,uCam-vP)<0.)n=-n;float top=smoothstep(.6,.8,n.y),y=vP.y-vH.y;
    vec3 c=mix(uWall,uRoof,top)*(uAmb+uDir*max(dot(n,uSun),0.)*1.1);c*=mix(.8+.2*smoothstep(0.,14.,y),1.,top);
    if(uNight>.05&&top<.5){vec2 m=floor(n.xz/max(.01,length(n.xz))*50.+.5)/50.;vec2 g=vec2(dot(vP.xz-floor(vP.xz/160.)*160.,vec2(-m.y,m.x))/4.6,y/3.8);vec2 f=fract(g);float near=1.-smoothstep(700.,3200.,distance(vP,uCam));
      float on=step(.74,h(floor(g)+floor(vH.x*7.)))*step(.22,f.x)*step(f.x,.8)*step(.3,f.y)*step(f.y,.8);
      c+=vec3(1.,.74,.42)*uNight*mix(.045,on*.62,near)*step(3.,y);}
    gl_FragColor=vec4(fogged(c,vP),1.);${OUT}}`,
});

const trackMat = col => new THREE.ShaderMaterial({
  uniforms: { ...U, uC: { value: C(col) }, uOn: { value: 1 }, uLane: { value: 0 }, uCap: { value: 260 } }, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `attribute vec2 aN;attribute vec3 aS;uniform float uW,uLane,uLW,uCap;varying float vS,vD,vT;varying vec3 vP;void main(){vec3 p=position;p.xz+=aN*(uLane*min(uLW,uCap)+uW*aS.x*.5);p.y+=2.;vS=aS.x;vD=aS.y;vT=aS.z;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
  fragmentShader: `uniform vec3 uC,uLand,uWall;uniform float uW,uOn,uNight;varying float vS,vD,vT;varying vec3 vP;${FOG}
  void main(){if(vT>.5&&fract(vD/(uW*4.2))  >.7)discard;vec3 c=mix(uC,uC*.72,uNight*.55);c=mix(c,c*.55,smoothstep(.62,.8,abs(vS)));float near=1.-smoothstep(3.4,6.,uW),rail=smoothstep(.36,.42,abs(vS))-smoothstep(.54,.6,abs(vS));c=mix(c,mix(mix(uLand*.78,c,.22),c*1.05,rail),near);
    c=mix(mix(uLand,uWall,.5),c,mix(.13,vT>.5?.72:1.,uOn));gl_FragColor=vec4(fogged(c,vP),1.);${OUT}}`,
});

// Parallel lines sit side by side; the gap stops growing when the whole city is in view.
export const cap = r => r.a === 'Muni' ? 55 : 260;

export class World {
  constructor(canvas, small) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxPR = small ? 1.6 : 2; this.small = small; this.r.setPixelRatio(Math.min(devicePixelRatio, this.maxPR)); this.r.setClearColor(0);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(38, 1, 10, 3e5);
    this.view = small ? { x: 500, z: -1500, y: 0, dist: 4300, yaw: -.42, pitch: .74 } : { x: 100, z: -1300, y: 0, dist: 4700, yaw: -.42, pitch: .74 }; this.goal = { ...this.view }; this.tiles = new Map(); this.tracks = [];
    this.tmp = {}; this.m = new THREE.Matrix4(); this.lut = document.createElement('canvas');
  }
  size(w, h) { this.w = w; this.h = h; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.fov = w < h ? 50 : 38; this.cam.updateProjectionMatrix(); }

  async ground(url, onBytes) {
    const G = this.G = await url; const h = new Uint16Array(bytes(G.h).buffer); this.H = h;
    const tex = new THREE.Texture(await image(G.mask)); tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8; tex.needsUpdate = true;
    const g = this.grid(G.nx, G.nz, G.cell, G.x0, G.z0, h, 0); this.base = new THREE.Mesh(g, groundMat(tex)); this.base.frustumCulled = false; this.scene.add(this.base);
    this.idx0 = g.index.array.slice(); this.has = new Set(G.tiles);
    // Far sea, so the horizon never shows an edge.
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(9e5, 9e5).rotateX(-Math.PI / 2).translate(0, -60, 0), new THREE.ShaderMaterial({ uniforms: U, vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: `uniform vec3 uDeep,uWater;varying vec3 vP;${FOG}void main(){gl_FragColor=vec4(fogged(mix(uDeep,uWater,.55),vP),1.);${OUT}}` })); sea.renderOrder = -1; this.scene.add(sea); this.icons();
  }
  grid(nx, nz, c, x0, z0, h, skirt) {
    const S = skirt ? 1 : 0, W = nx + 2 * S, D = nz + 2 * S, P = new Float32Array(W * D * 3), N = new Float32Array(W * D * 3), T = new Float32Array(W * D * 2), I = new Uint32Array((W - 1) * (D - 1) * 6);
    const at = (i, j) => h[Math.max(0, Math.min(nz - 1, j)) * nx + Math.max(0, Math.min(nx - 1, i))] * .1 * EX;
    for (let j = 0, k = 0; j < D; j++) for (let i = 0; i < W; i++, k++) {
      const a = Math.max(0, Math.min(nx - 1, i - S)), b = Math.max(0, Math.min(nz - 1, j - S)), out = S && (i === 0 || j === 0 || i === W - 1 || j === D - 1);
      P[k * 3] = x0 + a * c; P[k * 3 + 1] = at(a, b) - (out ? 120 : 0); P[k * 3 + 2] = z0 + b * c;
      const dx = at(a - 1, b) - at(a + 1, b), dz = at(a, b - 1) - at(a, b + 1), l = Math.hypot(dx, 2 * c, dz); N[k * 3] = dx / l; N[k * 3 + 1] = 2 * c / l; N[k * 3 + 2] = dz / l;
      T[k * 2] = a / (nx - 1); T[k * 2 + 1] = b / (nz - 1);
    }
    for (let j = 0, k = 0; j < D - 1; j++) for (let i = 0; i < W - 1; i++) { const a = j * W + i; I.set([a, a + W, a + 1, a + 1, a + W, a + W + 1], k); k += 6; }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.BufferAttribute(T, 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
  }
  height(x, z) {
    const T = this.G.tile, t = this.tiles.get(Math.floor(x / T) + '_' + Math.floor(z / T)); let h, n, m, c, x0, z0;
    if (t && t.h) { h = t.h; n = m = t.n; c = T / (n - 1); x0 = t.i * T; z0 = t.j * T; } else { h = this.H; n = this.G.nx; m = this.G.nz; c = this.G.cell; x0 = this.G.x0; z0 = this.G.z0; }
    const u = Math.max(0, Math.min(n - 1.001, (x - x0) / c)), v = Math.max(0, Math.min(m - 1.001, (z - z0) / c)), i = u | 0, j = v | 0, a = u - i, b = v - j, k = j * n + i;
    return ((h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + n] * (1 - a) + h[k + n + 1] * a) * b) * .1 * EX;
  }

  // --- detail tiles, loaded near the camera and dropped when far
  stream(load) {
    const v = this.view, T = this.G.tile, want = []; if (v.dist > 26000) { this.trim(new Set(), 14); return; }
    const reach = Math.min(16000, 2600 + v.dist * 1.15), R = Math.ceil(reach / T), fx = v.x - Math.sin(v.yaw) * v.dist * .25, fz = v.z - Math.cos(v.yaw) * v.dist * .25;
    const ci = Math.floor(fx / T), cj = Math.floor(fz / T);
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) { const k = i + '_' + j; if (!this.has.has(k)) continue; const d = Math.hypot(Math.max(0, Math.abs((i + .5) * T - fx) - T / 2), Math.max(0, Math.abs((j + .5) * T - fz) - T / 2)); if (d < reach) want.push([d, k, i, j]); }
    want.sort((a, b) => a[0] - b[0]); const cap = this.small ? 7 : 16, keep = want.slice(0, cap); this.trim(new Set(keep.map(q => q[1])), cap + 4);
    if ((this.busy || 0) < 2) for (const [, k, i, j] of keep) if (!this.tiles.has(k)) { this.tiles.set(k, { i, j }); this.busy = (this.busy || 0) + 1; load(k).then(d => this.tile(k, i, j, d)).catch(() => this.tiles.delete(k)).finally(() => this.busy--); if (this.busy >= 2) break; }
  }
  trim(keep, cap) {
    if (this.tiles.size <= cap) return;
    for (const [k, t] of this.tiles) if (t.mesh && !keep.has(k)) { for (const o of [t.mesh, t.b]) if (o) { this.scene.remove(o); o.geometry.dispose(); } t.mesh.material.uniforms.uMask.value.dispose(); t.mesh.material.dispose(); this.tiles.delete(k); this.hole(t.i, t.j, false); if (this.tiles.size <= cap) break; }
  }
  hole(i, j, on) {
    const G = this.G, r = G.tile / G.cell, a0 = (i * G.tile - G.x0) / G.cell, b0 = (j * G.tile - G.z0) / G.cell, I = this.base.geometry.index;
    for (let b = b0; b < b0 + r; b++) { if (b < 0 || b >= G.nz - 1) continue; const s = (b * (G.nx - 1) + Math.max(0, a0)) * 6, e = (b * (G.nx - 1) + Math.min(G.nx - 1, a0 + r)) * 6; if (on) I.array.fill(0, s, e); else I.array.set(this.idx0.subarray(s, e), s); }
    I.needsUpdate = true;
  }
  async tile(k, i, j, d) {
    const T = this.G.tile, t = this.tiles.get(k); if (!t) return; const h = new Uint16Array(bytes(d.h).buffer), bmp = await image(d.mask);
    const tex = new THREE.Texture(bmp); tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.anisotropy = 8; tex.needsUpdate = true;
    const mat = groundMat(tex); mat.uniforms.uFine.value = 1; t.mesh = new THREE.Mesh(this.grid(d.n, d.n, T / (d.n - 1), i * T, j * T, h, 1), mat); t.h = h; t.n = d.n; this.scene.add(t.mesh); this.hole(i, j, true);
    if (d.pts) { t.b = new THREE.Mesh(this.blocks(d, i * T, j * T), buildingMat); t.b.renderOrder = 3; this.scene.add(t.b); }
    this.dirty = true;
  }
  blocks(d, x0, z0) {
    const pt = new Int16Array(bytes(d.pts).buffer), M = new Uint16Array(bytes(d.meta).buffer), n = pt.length / 2, P = new Float32Array(n * 6), A = new Float32Array(n * 4), I = [];
    for (let q = 0, o = 0; q < M.length; q += 3) {
      const c = M[q], ht = M[q + 1] * .1, b = M[q + 2] * .1 * EX, ring = [];
      for (let k = 0; k < c; k++) { const x = x0 + pt[(o + k) * 2] / 4, z = z0 + pt[(o + k) * 2 + 1] / 4, v = (o + k) * 2; ring.push(new THREE.Vector2(x, z)); P.set([x, b - 6, z, x, b + ht, z], v * 3); A.set([ht, b, ht, b], v * 2); const w = (o + (k + 1) % c) * 2; I.push(v, v + 1, w, w, v + 1, w + 1); }
      const T = c === 4 ? [[0, 1, 2], [0, 2, 3]] : THREE.ShapeUtils.triangulateShape(ring, []); for (const [a, e, f] of T) I.push((o + a) * 2 + 1, (o + e) * 2 + 1, (o + f) * 2 + 1); o += c;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aH', new THREE.BufferAttribute(A, 2)); g.setIndex(I); g.computeBoundingSphere(); return g;
  }
  /** A few silhouettes that tell you where you are. */
  icons() {
    const P = [], I = [], A = []; const box = (x, z, w, d, y0, y1, a = 0, taper = 1) => { const k = P.length / 3, c = Math.cos(a), s = Math.sin(a); for (const [y, f] of [[y0, 1], [y1, taper]]) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = u * w / 2 * f, q = v * d / 2 * f; P.push(x + p * c - q * s, y, z + p * s + q * c); A.push(1, y0); } for (let e = 0; e < 4; e++) { const f = (e + 1) % 4; I.push(k + e, k + f, k + 4 + e, k + f, k + 4 + f, k + 4 + e); } I.push(k + 4, k + 5, k + 6, k + 4, k + 6, k + 7); };
    const KX = Math.cos(37.77 * Math.PI / 180) * 111320, xz = (la, lo) => [(lo + 122.42) * KX, -(la - 37.77) * 110990];
    const mk = (col) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P.splice(0), 3)); g.setAttribute('aH', new THREE.Float32BufferAttribute(A.splice(0), 2)); g.setIndex(I.splice(0)); const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uC: { value: C(col) } }, side: THREE.DoubleSide, vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: `uniform vec3 uC,uSun;uniform float uAmb,uDir,uNight;varying vec3 vP;${FOG}void main(){vec3 n=normalize(cross(dFdx(vP),dFdy(vP)));if(dot(n,uCam-vP)<0.)n=-n;gl_FragColor=vec4(fogged(uC*(uAmb+.1+uDir*max(dot(n,uSun),0.)),vP),1.);${OUT}}` })); m.frustumCulled = false; m.renderOrder = 3; this.scene.add(m); };
    const span = (a, b, tw, deck, top, w) => { const [ax, az] = a, [bx, bz] = b, L = Math.hypot(bx - ax, bz - az), an = Math.atan2(bz - az, bx - ax), px = -Math.sin(an) * w / 2, pz = Math.cos(an) * w / 2, at = u => [ax + (bx - ax) * u, az + (bz - az) * u]; const m = at(.5); box(m[0], m[1], L, w, deck - 5, deck, an);
      for (const u of tw) { const [x, z] = at(u); for (const s of [-1, 1]) box(x + px * s, z + pz * s, 11, 7, 0, top, an, .75); for (const y of [.55, .78, .97]) box(x, z, 7, w, top * y - 7, top * y, an); }
      const ends = [0, ...tw, 1]; for (let q = 0; q < ends.length - 1; q++) { const N = 14, y = u => { const s = q === 0 ? u ** 1.8 : q === ends.length - 2 ? (1 - u) ** 1.8 : (2 * u - 1) ** 2; return deck + 4 + (top - deck - 4) * s; }; for (let i = 0; i < N; i++) for (const s of [-1, 1]) { const u0 = i / N, u1 = (i + 1) / N, p = at(ends[q] + (ends[q + 1] - ends[q]) * (u0 + u1) / 2); const [k0, k1] = [y(u0), y(u1)], l = L * (ends[q + 1] - ends[q]) / N; const k = P.length / 3, c = Math.cos(an) * l / 2, si = Math.sin(an) * l / 2; P.push(p[0] - c + px * s, k0, p[1] - si + pz * s, p[0] + c + px * s, k1, p[1] + si + pz * s, p[0] + c + px * s, k1 + 4.5, p[1] + si + pz * s, p[0] - c + px * s, k0 + 4.5, p[1] - si + pz * s); A.push(1, 0, 1, 0, 1, 0, 1, 0); I.push(k, k + 1, k + 2, k, k + 2, k + 3); } } };
    span(xz(37.8083, -122.4755), xz(37.8323, -122.4801), [.225, .705], 75, 227, 28); mk('#d8472b');
    span(xz(37.7868, -122.3890), xz(37.7974, -122.3765), [.18, .5, .82], 60, 158, 22); span(xz(37.7974, -122.3765), xz(37.8072, -122.3665), [.2, .5, .8], 60, 158, 22);
    const s = xz(37.7552, -122.4528), g = 254 * EX; for (const a of [0, 2.094, 4.189]) box(s[0] + Math.cos(a) * 17, s[1] + Math.sin(a) * 17, 7, 7, g - 20, g + 298, a, .5); for (const y of [90, 175, 230]) box(s[0], s[1], 36 - y * .06, 36 - y * .06, g + y, g + y + 7, .5); mk('#c9cdd0');
  }

  // --- tracks
  addTracks(net, hide) {
    for (const [ri, r] of net.routes.entries()) {
      if (r.m === 'bus' && hide) continue;
      const both = r.m === 'cable' || r.id === 'MF' || r.id === 'MT' || r.m === 'bus', own = r.a !== 'Caltrain' || r.id === 'CLocal' || r.id === 'CSouth County'; if (!own) continue;
      const sh = new Set(net.patterns.filter(p => p.r === ri && (both || p.d === 0)).map(p => p.shape)); if (!sh.size) for (const p of net.patterns) if (p.r === ri) sh.add(p.shape);
      const P = [], N = [], S = [], I = [];
      for (const s of sh) {
        const k0 = P.length / 3; let run = 0;
        for (let i = 0; i < s.n; i++) {
          const a = Math.max(0, i - 1), b = Math.min(s.n - 1, i + 1); let x1 = s.X[i] - s.X[a], z1 = s.Z[i] - s.Z[a], x2 = s.X[b] - s.X[i], z2 = s.Z[b] - s.Z[i]; const l1 = Math.hypot(x1, z1) || 1, l2 = Math.hypot(x2, z2) || 1; x1 /= l1; z1 /= l1; x2 /= l2; z2 /= l2; if (!i) { x1 = x2; z1 = z2; } if (i === s.n - 1) { x2 = x1; z2 = z1; }
          let tx = x1 + x2, tz = z1 + z2, l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l; const mit = 1 / Math.max(.55, tx * x1 + tz * z1);
          for (const q of [-1, 1]) { P.push(s.X[i], s.H[i] * EX, s.Z[i]); N.push(-tz * mit, tx * mit); S.push(q, s.D[i], s.u && s.u[i] === '1' ? 1 : 0); }
          if (i) { const k = k0 + i * 2; I.push(k - 2, k - 1, k, k, k - 1, k + 1); }
        }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 2)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, trackMat(r.a === 'Caltrain' ? '#d8334a' : r.c)); m.material.uniforms.uLane.value = r.l; m.material.uniforms.uCap.value = cap(r); m.renderOrder = r.m === 'bus' ? 1 : 2; m.frustumCulled = false; m.userData = { route: r, net }; this.scene.add(m); this.tracks.push(m);
    }
  }
  /** Highlight ribbon for a planned trip or a followed train: list of [shape, from, to, colour] or straight walks. */
  route(parts) {
    if (this.hi) for (const m of this.hi) { this.scene.remove(m); m.geometry.dispose(); m.material.dispose(); } this.hi = [];
    for (const p of parts || []) {
      const pts = []; if (p.shape) { const n = Math.max(2, Math.ceil((p.to - p.from) / 45)), o = {}; for (let i = 0; i <= n; i++) { along(p.shape, p.from + (p.to - p.from) * i / n, o); pts.push([o.x, o.h * EX, o.z, o.dx, o.dz]); } }
      else { const n = Math.max(2, Math.ceil(Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z) / 25)), L = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z) || 1; for (let i = 0; i <= n; i++) { const x = p.a.x + (p.b.x - p.a.x) * i / n, z = p.a.z + (p.b.z - p.a.z) * i / n; pts.push([x, this.height(x, z), z, (p.b.x - p.a.x) / L, (p.b.z - p.a.z) / L]); } }
      const P = [], N = [], S = [], I = []; let d = 0; pts.forEach((q, i) => { if (i) d += Math.hypot(q[0] - pts[i - 1][0], q[2] - pts[i - 1][2]); for (const e of [-1, 1]) { P.push(q[0], q[1] + 1, q[2]); N.push(-q[4], q[3]); S.push(e, d, p.shape ? 0 : 1); } if (i) { const k = i * 2; I.push(k - 2, k - 1, k, k, k - 1, k + 1); } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 2)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, trackMat(p.color)); m.material.uniforms.uLane.value = p.lane || 0; m.material.uniforms.uCap.value = p.cap || 260; m.material.uniforms.uW = p.wide ? this.wideW ||= { value: 1 } : this.hiW ||= { value: 1 }; m.renderOrder = p.under ? 1.5 : 2.5; m.frustumCulled = false; this.scene.add(m); this.hi.push(m);
    }
  }

  // --- vehicles
  addFleet(max) {
    this.near = new Fleet(this.scene, U, FOG, OUT, max, { ghosts: true });         // hidden by hills and buildings, showing through as a dither
    this.rail = new THREE.Scene(); this.over = new Fleet(this.rail, U, FOG, OUT, max, { over: true });   // drawn last, on top of the city
  }
  /** Vehicle scale: true size close up. Further out, trains keep a readable width on screen. */
  get grow() { const v = this.view, px = this.w < 700 ? 12.5 : 13, m = v.dist * 2 * Math.tan(this.cam.fov * Math.PI / 360) / this.h; return Math.max(1, m * px * (v.dist > 9000 ? Math.max(.5, 1 - (v.dist - 9000) / 26000) : 1) / 3.2); }
  begin() { this.gw = this.grow; this.far = this.gw > 2.4; this.near.begin(); this.over.begin(); const s = U.uSun.value; this.over.shade.material.uniforms.uSoft.value = Math.min(1, Math.max(.25, 14000 / this.view.dist)); this.cast = [-s.x / Math.max(.5, s.y), -s.z / Math.max(.5, s.y)]; }
  /** Draw a trip's cars along its shape from the nose at distance d. */
  train(shape, d, lane, r, col, front) {
    const [n, L, W, H, end, mid, few] = r._st ||= stock(r), g = r.m === 'bus' ? Math.max(1, this.gw * .6) : this.gw, k1 = Math.min(1, Math.max(0, (g - 1) / 3)), gl = 1 + (g - 1) * (n > 2 ? .5 : n > 1 ? .62 : .78);
    const cars = this.view.dist > 16000 ? Math.min(2, few) : Math.max(few, Math.round(n + (few - n) * k1)), len = L * gl, w = W * g, h = H * g * (1 - .12 * k1), o = this.tmp, E = this.m.elements, off = lane * Math.min(U.uLW.value, cap(r));
    for (let k = 0; k < cars; k++) {
      along(shape, Math.max(len * .5, Math.min(shape.len - len * .5, d - (k + .5) * len)), o); const x = o.x - o.dz * off, z = o.z + o.dx * off, y = o.h * EX + 2.2, dy = o.dh * EX, q = 1 / Math.hypot(1, dy), last = k === cars - 1 && cars > 1, f = last ? -1 : 1, ln = len * .985 * f;
      E[0] = o.dz * w * f; E[1] = 0; E[2] = -o.dx * w * f; E[4] = -o.dx * dy * q * h; E[5] = q * h; E[6] = -o.dz * dy * q * h; E[8] = o.dx * q * ln; E[9] = dy * q * ln; E[10] = o.dz * q * ln; E[12] = x; E[13] = y; E[14] = z; E[3] = E[7] = E[11] = 0; E[15] = 1;
      const top = this.far || o.tunnel || front; (top ? this.over : this.near).add(!k || last ? end : mid, E, col, o.tunnel ? null : this.cast);
      if (!k) { o.px = x; o.pz = z; o.py = y + h; o.sx = o.dx; o.sz = o.dz; }
    }
    return o;
  }
  end() { this.near.end(); this.over.end(); }

  /** Discs that show how far you can walk from each stop you can reach. */
  reach(list) {
    if (this.discs) { this.scene.remove(this.discs); this.discs.geometry.dispose(); this.discs = null; } if (!list) return;
    const P = [], K = [], I = [], K0 = 40; const col = [C('#ff5a36'), C('#ffb14a'), C('#7fd0c8'), C('#5b8fd8')];
    list.sort((a, b) => b.t - a.t); for (const q of list) { const c = col[Math.min(3, Math.floor(q.t * 4))], k = P.length / 3; P.push(q.x, this.height(q.x, q.z) + 6, q.z); K.push(c.r, c.g, c.b); for (let i = 0; i < K0; i++) { const a = i / K0 * 6.2832, x = q.x + Math.cos(a) * q.r, z = q.z + Math.sin(a) * q.r; P.push(x, this.height(x, z) + 6, z); K.push(c.r, c.g, c.b); I.push(k, k + 1 + i, k + 1 + (i + 1) % K0); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aC', new THREE.Float32BufferAttribute(K, 3)); g.setIndex(I);
    this.discs = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: U, depthTest: false, depthWrite: false, side: THREE.DoubleSide, vertexShader: 'attribute vec3 aC;varying vec3 vC,vP;void main(){vC=aC;vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: `uniform float uNight;varying vec3 vC,vP;${FOG}void main(){if(mod(floor(gl_FragCoord.x)+floor(gl_FragCoord.y),2.)<.5)discard;gl_FragColor=vec4(fogged(vC*mix(1.,.8,uNight),vP),1.);${OUT}}` }));
    this.discs.renderOrder = 1.2; this.discs.frustumCulled = false; this.scene.add(this.discs);
  }

  light(ymd, sec) {
    const { alt, ha } = sunHeight(ymd, sec); let i = 0; while (i < SKY.length - 2 && alt > SKY[i + 1][0]) i++;
    const [a0, A] = SKY[i], [a1, B] = SKY[i + 1], u = Math.max(0, Math.min(1, (alt - a0) / (a1 - a0)));
    for (const [n, k] of [['uLand', 'land'], ['uPark', 'park'], ['uRoad', 'road'], ['uWater', 'water'], ['uDeep', 'deep'], ['uWall', 'wall'], ['uRoof', 'roof'], ['uSky', 'sky'], ['uSunC', 'sun']]) U[n].value.set(A[k]).lerp(this.c2 ||= C(0), 0).lerp(C(B[k]), u);
    U.uAmb.value = A.amb + (B.amb - A.amb) * u; U.uDir.value = A.dir + (B.dir - A.dir) * u; U.uNight.value = this.night = A.night + (B.night - A.night) * u;
    const el = Math.max(.32, Math.min(1.1, Math.abs(alt) * Math.PI / 180)), az = alt > -6 ? ha : .7; U.uSun.value.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize(); this.alt = alt;
  }
  frame(dt, t) {
    const v = this.view, g = this.goal, k = this.snapCam ? 1 : 1 - Math.exp(-dt * 7); this.snapCam = false;
    let dy = g.yaw - v.yaw; if (Math.abs(dy) > Math.PI) v.yaw += Math.round(dy / (2 * Math.PI)) * 2 * Math.PI; 
    for (const q of ['x', 'z', 'yaw', 'pitch']) v[q] += (g[q] - v[q]) * k; v.dist *= (g.dist / v.dist) ** k; const y = this.height(v.x, v.z); v.y += (y - v.y) * (Math.abs(y - v.y) > 400 ? 1 : k);
    const c = Math.cos(v.pitch), cam = this.cam; cam.position.set(v.x + Math.sin(v.yaw) * c * v.dist, v.y + Math.sin(v.pitch) * v.dist, v.z + Math.cos(v.yaw) * c * v.dist);
    const low = this.height(cam.position.x, cam.position.z) + 12; if (cam.position.y < low) cam.position.y = low; cam.lookAt(v.x, v.y, v.z);
    cam.near = Math.max(2, v.dist * .12); cam.far = v.dist * 14 + 30000; U.uCut.value = this.cut ? v.dist * .3 : 0; U.uAt.value.set(v.x, v.y + 3, v.z); cam.setViewOffset(this.w, this.h, this.ox || 0, this.oy || 0, this.w, this.h); cam.updateMatrixWorld(); this.vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    U.uCam.value.copy(cam.position); U.uFog.value = 1 / (v.dist * 3.4 + 9000); U.uTime.value = t % 1000;
    U.uW.value = Math.max(3, v.dist * (this.w < 700 ? .0036 : .0026)); U.uLW.value = Math.max(4, U.uW.value * 1.12); if (this.wideW) this.wideW.value = U.uW.value * 2.5; if (this.hiW) this.hiW.value = U.uW.value * 1.5;
  }
  render() { const r = this.r; r.autoClear = true; r.render(this.scene, this.cam); r.autoClear = false; r.clearDepth(); r.render(this.rail, this.cam); }
  /** World point to CSS pixels; null when behind the camera. */
  project(x, y, z, o) { const e = this.vp.elements, w = e[3] * x + e[7] * y + e[11] * z + e[15]; if (w <= 0) return null; o.x = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w * .5 + .5) * this.w; o.y = (.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w * .5) * this.h; o.w = w; return o; }
  /** Ground point under a pixel. */
  pick(px, py) {
    const a = new V3(px / this.w * 2 - 1, 1 - py / this.h * 2, .5).unproject(this.cam).sub(this.cam.position).normalize(), p = this.cam.position; if (a.y > -.01) return null; let t = 0, y = this.view.y;
    for (let i = 0; i < 6; i++) { t = (y - p.y) / a.y; y = this.height(p.x + a.x * t, p.z + a.z * t); } return { x: p.x + a.x * t, z: p.z + a.z * t };
  }
  dim(fn) { for (const m of this.tracks) m.material.uniforms.uOn.value = fn(m.userData.route) ? 1 : 0; }
}
