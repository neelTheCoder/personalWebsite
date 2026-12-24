// The 3D scene: terrain, buildings, tracks and trains.
import * as THREE from '../vendor/three.js?v=f3c5ca02af';
import { Fleet, stock } from './fleet.js?v=f3c5ca02af';
import { Rails, place, half } from './rails.js?v=f3c5ca02af';
import { EX, lerp } from './tiles.js?v=f3c5ca02af';
export { EX };

const V3 = THREE.Vector3, C = h => new THREE.Color(h);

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

const U = { uLand: { value: C(0) }, uPark: { value: C(0) }, uRoad: { value: C(0) }, uWater: { value: C(0) }, uDeep: { value: C(0) }, uWall: { value: C(0) }, uRoof: { value: C(0) }, uSky: { value: C(0) }, uSunC: { value: C(0) }, uSun: { value: new V3(.4, .8, .3) }, uAmb: { value: .6 }, uDir: { value: .5 }, uNight: { value: 0 }, uFog: { value: 1e-5 }, uTime: { value: 0 }, uW: { value: 20 }, uLW: { value: 20 }, uCam: { value: new V3() }, uDim: { value: 0 }, uCut: { value: 0 }, uAt: { value: new V3() }, uG: { value: 1 }, uUp: { value: 1 }, uNear: { value: 0 }, uPx: { value: 1 }, uSide: { value: 0 }, uBank: { value: 0 } };
// uBank is a bank of fog lying low over the bay, so only towers and hilltops stand clear of it. It's there while the site opens.
const FOG = `uniform vec3 uSky,uCam;uniform float uFog,uBank;vec3 fogged(vec3 c,vec3 p){float d=distance(p,uCam)*uFog,b=uBank*exp(-max(p.y,0.)*.03)*(1.+.3*sin(p.x*.0031+p.z*.0017)*sin(p.z*.0043));return mix(c,uSky,1.-exp(-d*d-b));}`;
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
const buildingMat = (grow, x, z) => new THREE.ShaderMaterial({
  uniforms: { ...U, uGrow: grow, uO: { value: new THREE.Vector2(x, z) } },
  vertexShader: `attribute vec4 aB;varying vec3 vP;varying vec2 vH;uniform float uGrow;uniform vec2 uO;void main(){float t=abs(aB.w)*.2,b=aB.z*.1;vec3 p=vec3(uO.x+aB.x*.5,b+(aB.w>0.?t:-6.)*uGrow,uO.y+aB.y*.5);vP=p;vH=vec2(t,b);gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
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

// Lines as ribbons, for the city view. Up close they fade out and rails.js draws the track itself.
const trackMat = (col, fade = 0) => new THREE.ShaderMaterial({ blending: 5, blendSrcAlpha: 200, blendDstAlpha: 201,
  uniforms: { ...U, uC: { value: C(col) }, uOn: { value: 1 }, uLane: { value: 0 }, uCap: { value: 260 }, uFade: { value: fade }, uOwn: { value: 0 }, uFrom: { value: 0 }, uRun: { value: 1e9 } }, depthTest: false, depthWrite: false, side: THREE.DoubleSide,
  vertexShader: `attribute vec2 aN;attribute vec3 aS;uniform float uW,uLane,uLW,uCap,uOwn,uSide;varying float vS,vD,vT;varying vec3 vP;void main(){vec3 p=position;p.xz+=aN*(uLane*min(uLW,uCap)+uOwn*uSide+uW*aS.x*.5);p.y+=2.;vS=aS.x;vD=aS.y;vT=aS.z;vP=p;gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);}`,
  fragmentShader: `uniform vec3 uC,uLand,uWall;uniform float uW,uOn,uNight,uNear,uFade,uFrom,uRun;varying float vS,vD,vT;varying vec3 vP;${FOG}
  void main(){float tip=uRun-abs(vD-uFrom);if(tip<0.)discard;if(vT>.5&&fract(vD/(uW*4.2))  >.7)discard;vec3 c=mix(uC,uC*.72,uNight*.55);c=mix(c,c*.55,smoothstep(.62,.8,abs(vS)));
    c=mix(mix(uLand,uWall,.5),c,mix(.13,vT>.5?.72:1.,uOn));if(uRun<1e8)c=mix(vec3(1.),c,smoothstep(0.,uW*14.,tip));float a=1.-uFade*uNear;if(a<.01)discard;gl_FragColor=vec4(fogged(c,vP),a);${OUT}}`,
});

const lerp1 = (a, b, t) => a + (b - a) * t, ease = (a, b, t) => { const q = Math.max(0, Math.min(1, (t - a) / (b - a))); return q * q * (3 - 2 * q); };
/** A smooth path from a to b, leaving at speed m and arriving at speed n. */
const glideTo = (a, m, b, n, t) => { const u = t * t, w = u * t; return a * (2 * w - 3 * u + 1) + m * (w - 2 * u + t) + b * (3 * u - 2 * w) + n * (w - u); };
// The Golden Gate Bridge's south tower, the way south along the deck, how far back the opening starts and how fast it passes. Then the seconds it takes to cross and to climb.
const GATE = { x: -4975, z: -4850, dx: .15, dz: .989, run: 2250, v: 2300 }, CROSS = 1.65, CLIMB = 2.25, PACE = 1.5;   // PACE: how many times faster than those times it plays, so 2.6 seconds in all
/** Up, down, and a smaller second bounce, over three quarters of a second. */
const bounce = t => t <= 0 || t >= .78 ? 0 : t < .46 ? Math.sin(Math.PI * t / .46) : .34 * Math.sin(Math.PI * (t - .46) / .32);
function drop() { this.array = null; }                 // the graphics card has its own copy by then
// Parallel lines sit side by side; the gap stops growing when the whole city is in view.
export const cap = r => r.a === 'Muni' ? 55 : 260;

export class World {
  bn = 0; body = new Float32Array(3000);
  constructor(canvas, small) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.maxPR = small ? 1.6 : 2; this.small = small; this.r.setPixelRatio(Math.min(devicePixelRatio, this.maxPR)); this.r.setClearColor(0);
    this.scene = new THREE.Scene(); this.cam = new THREE.PerspectiveCamera(38, 1, 10, 3e5);
    this.view = small ? { x: 820, z: -1400, y: 0, dist: 4300, yaw: -.42, pitch: .74 } : { x: 100, z: -1300, y: 0, dist: 4700, yaw: -.42, pitch: .74 }; this.goal = { ...this.view }; this.tiles = new Map(); this.queue = []; this.run = { value: 1e9 }; this.tracks = [];
    this.tmp = {}; this.m = new THREE.Matrix4(); this.lut = document.createElement('canvas');
  }
  size(w, h) { this.w = w; this.h = h; w ||= 1; h ||= 1; this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.fov = w < h ? 50 : 38; this.cam.updateProjectionMatrix(); }

  /** The whole region. The first call takes a light version; a second one sharpens it in place. */
  ground({ G, h, g, mask }) {
    this.H = h; if (this.base) { const a = this.base.geometry.attributes; for (const [k, v] of [['position', g.P], ['normal', g.N]]) { a[k].array.set(v); a[k].needsUpdate = true; } this.dip(this.tiles.values(), true); const m = this.base.material.uniforms.uMask; m.value.dispose(); m.value = this.mask(mask); return; }
    this.G = G; this.base = new THREE.Mesh(this.geo(g), groundMat(this.mask(mask))); this.base.frustumCulled = false; this.scene.add(this.base); this.has = new Set(G.tiles);
    // Far sea, so the horizon never shows an edge.
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(9e5, 9e5).rotateX(-Math.PI / 2).translate(0, -60, 0), new THREE.ShaderMaterial({ uniforms: U, vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: `uniform vec3 uDeep,uWater;varying vec3 vP;${FOG}void main(){gl_FragColor=vec4(fogged(mix(uDeep,uWater,.55),vP),1.);${OUT}}` })); sea.renderOrder = -1; this.scene.add(sea); this.icons();
  }
  mask(bmp) { const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; t.onUpdate = () => bmp.close?.(); t.needsUpdate = true; return t; }
  geo({ P, N, T, A, I }) { const g = new THREE.BufferGeometry(); for (const [k, a, n] of [['position', P, 3], ['normal', N, 3], ['uv', T, 2], ['aH', A, 2]]) if (a) g.setAttribute(k, new THREE.BufferAttribute(a, n)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g; }
  height(x, z) {
    if (!this.G) return 0; const G = this.G, T = G.tile, t = this.tiles.get(Math.floor(x / T) + '_' + Math.floor(z / T));
    return EX * (t && t.h ? lerp(t.h, t.n, t.n, (x - t.i * T) * (t.n - 1) / T, (z - t.j * T) * (t.n - 1) / T) : lerp(this.H, G.nx, G.nz, (x - G.x0) / G.cell, (z - G.z0) / G.cell));
  }

  // --- detail tiles, loaded near the camera and dropped when far
  /** Is any of a tile inside the picture? */
  seen(i, j) {
    const T = this.G.tile, e = this.vp.elements, y = this.view.y, n = [0, 0, 0, 0, 0]; let k = 0;
    for (const a of [0, 1]) for (const b of [0, 1]) for (const h of [-60, 500]) { const x = (i + a) * T, z = (j + b) * T, Y = y + h, p = r => e[r] * x + e[r + 4] * Y + e[r + 8] * z + e[r + 12], w = p(3), X = p(0), V = p(1); k++; if (X < -w) n[0]++; if (X > w) n[1]++; if (V < -w) n[2]++; if (V > w) n[3]++; if (w <= 0) n[4]++; }
    return !n.includes(k);
  }
  /** Fetch what the view needs: ground first, then buildings, nearest first, and what's in the picture before what isn't.
   *  It looks at where the map is going, not where it is, so the next streets are there when you arrive. ahead(k) fetches files early. */
  stream(load, ahead) {
    if (!this.vp || !this.G) return; this.load = load; this.ahead = ahead; const v = this.view, g = this.goal, T = this.G.tile, want = [], now = performance.now();
    const L = this.last ||= { x: g.x, z: g.z, t: now, vx: 0, vz: 0 }, dt = (now - L.t) / 1000; if (dt > .15) { const k = Math.min(1, dt * 1.6); L.vx += ((g.x - L.x) / dt - L.vx) * k; L.vz += ((g.z - L.z) / dt - L.vz) * k; L.x = g.x; L.z = g.z; L.t = now; }
    const dist = Math.max(g.dist, Math.min(v.dist, g.dist * 2)); if (dist > 26000) { this.trim(new Set(), 14); return; }
    const lead = Math.min(1, dist * .9 / (Math.hypot(L.vx, L.vz) * 1.5 + 1)) * 1.5, reach = Math.min(16000, 2600 + dist * 1.15), R = Math.ceil(reach / T) + 1, fx = g.x - Math.sin(g.yaw) * dist * .25 + L.vx * lead, fz = g.z - Math.cos(g.yaw) * dist * .25 + L.vz * lead;
    const ci = Math.floor(fx / T), cj = Math.floor(fz / T), next = [];
    for (let i = ci - R; i <= ci + R; i++) for (let j = cj - R; j <= cj + R; j++) { const k = i + '_' + j; if (!this.has.has(k)) continue; const d = Math.hypot(Math.max(0, Math.abs((i + .5) * T - fx) - T / 2), Math.max(0, Math.abs((j + .5) * T - fz) - T / 2)); if (d < reach) want.push([d + (this.seen(i, j) ? 0 : reach), k, i, j]); else if (d < reach + T * .8) next.push([d, k]); }
    want.sort((a, b) => a[0] - b[0]); const cap = this.small ? 10 : 28, keep = want.slice(0, cap), c = this.cam.position; this.trim(new Set(keep.map(q => q[1])), cap + (this.small ? 3 : 8));
    const jobs = []; for (const [n, [d, k, i, j]] of keep.entries()) { const t = this.tiles.get(k); if (!t) jobs.push([n + (d >= reach ? 40 : 0), 'tile', k, i, j]); else if (t.h && !t.asked) jobs.push([n + 3 + (d >= reach ? 40 : 0), 'blocks', k, i, j]); }
    jobs.sort((a, b) => a[0] - b[0]); for (const [, kind, k, i, j] of jobs) { if ((this.busy || 0) >= 8) break; this.fetch(kind, k, i, j); }
    for (const t of this.tiles.values()) if (t.b) for (const m of t.b) { const s = m.geometry.boundingSphere, far = Math.hypot(s.center.x - c.x, s.center.y - c.y, s.center.z - c.z) - s.radius > 9000; m.geometry.setDrawRange(far ? m.low : 0, Infinity); }   // houses this far off are smaller than a pixel
    this.settled = !jobs.length && !this.busy; if (this.settled && ahead) { next.sort((a, b) => a[0] - b[0]); for (const q of next.slice(0, this.small ? 4 : 12)) ahead(q[1]); }
  }
  async fetch(kind, k, i, j) {
    const T = this.G.tile, t = this.tiles.get(k) || { i, j }; this.tiles.set(k, t); this.busy = (this.busy || 0) + 1; if (kind === 'blocks') t.asked = true;
    try {
      const r = await this.load(kind, k, { x0: i * T, z0: j * T, size: T, h: t.h, n: t.n }), here = () => this.tiles.get(k) === t; if (!here()) return;
      if (kind === 'tile') { t.h = r.h; t.n = r.n; this.queue.push(() => { if (!here()) return; const m = groundMat(this.mask(r.mask)); m.uniforms.uFine.value = 1; t.mesh = new THREE.Mesh(this.geo(r.g), m); t.mesh.geometry.boundingSphere = new THREE.Sphere(new V3((i + .5) * T, 700, (j + .5) * T), T * .73 + 900); this.scene.add(t.mesh); for (const a of [t.mesh.geometry.index, ...Object.values(t.mesh.geometry.attributes)]) a.onUpload(drop); this.dip([t]); }); }
      else if (r.b) { const u = { value: this.calm ? 1 : 0 }, m = buildingMat(u, i * T, j * T); t.b = []; t.u = u; t.m = m; for (const o of r.b) this.queue.push(() => here() && this.block(t, o, m, i * T, j * T)); }
    } catch { if (kind === 'blocks') setTimeout(() => { t.asked = false; }, 4000); else if (this.tiles.get(k) === t) setTimeout(() => { if (!t.mesh) this.tiles.delete(k); }, 4000); } finally { this.busy--; this.stream(this.load, this.ahead); }
  }
  block(t, o, m, x, z) {
    const g = new THREE.BufferGeometry(); g.setAttribute('aB', new THREE.BufferAttribute(o.V, 4).onUpload(drop)); g.setIndex(new THREE.BufferAttribute(o.I, 1).onUpload(drop)); const b = o.box; g.boundingSphere = new THREE.Sphere(new V3(x + (b[0] + b[3]) / 2, (b[1] + b[4]) / 2, z + (b[2] + b[5]) / 2), Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2);
    const q = new THREE.Mesh(g, m); q.renderOrder = 3; q.low = o.low; t.b.push(q); this.scene.add(q); if (!t.u.value) (this.rising ||= new Set()).add(t.u);
  }
  trim(keep, cap) {
    if (this.tiles.size <= cap) return;
    for (const [k, t] of this.tiles) if (t.mesh && !keep.has(k)) { for (const o of [t.mesh, ...t.b || []]) { this.scene.remove(o); o.geometry.dispose(); } t.m?.dispose(); const m = t.mesh.material; m.uniforms.uMask.value.dispose(); m.dispose(); this.tiles.delete(k); this.dip([t]); if (this.tiles.size <= cap) break; }
  }
  /** The region's own ground drops out of the way under detail tiles. It keeps the rim of an area that isn't loaded yet, so no gap ever shows. */
  dip(tiles, all) {
    const G = this.G, r = G.tile / G.cell, A = this.base.geometry.attributes.position, on = (i, j) => this.tiles.get(i + '_' + j)?.mesh;
    for (const { i, j } of tiles) {
      const a0 = (i * G.tile - G.x0) / G.cell, b0 = (j * G.tile - G.z0) / G.cell;
      for (let b = Math.max(0, b0); b <= Math.min(G.nz - 1, b0 + r); b++) for (let a = Math.max(0, a0); a <= Math.min(G.nx - 1, a0 + r); a++) {
        const I = a === a0 ? [i - 1, i] : a === a0 + r ? [i, i + 1] : [i], J = b === b0 ? [j - 1, j] : b === b0 + r ? [j, j + 1] : [j], q = b * G.nx + a;
        A.array[q * 3 + 1] = this.H[q] * EX - (I.every(x => J.every(z => on(x, z))) ? 150 : 0);
      }
      const q0 = Math.max(0, b0) * G.nx; if (!all) A.addUpdateRange(q0 * 3, (Math.min(G.nz, b0 + r + 1) * G.nx - q0) * 3);
    }
    if (all) A.clearUpdateRanges(); A.needsUpdate = true;
  }
  /** A few silhouettes that tell you where you are. */
  icons() {
    const P = [], I = [], A = []; const box = (x, z, w, d, y0, y1, a = 0, taper = 1) => { const k = P.length / 3, c = Math.cos(a), s = Math.sin(a); for (const [y, f] of [[y0, 1], [y1, taper]]) for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const p = u * w / 2 * f, q = v * d / 2 * f; P.push(x + p * c - q * s, y, z + p * s + q * c); A.push(1, y0); } for (let e = 0; e < 4; e++) { const f = (e + 1) % 4; I.push(k + e, k + f, k + 4 + e, k + f, k + 4 + f, k + 4 + e); } I.push(k + 4, k + 5, k + 6, k + 4, k + 6, k + 7); };
    const KX = Math.cos(37.77 * Math.PI / 180) * 111320, xz = (la, lo) => [(lo + 122.42) * KX, -(la - 37.77) * 110990];
    const mk = (col) => { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P.splice(0), 3)); g.setAttribute('aH', new THREE.Float32BufferAttribute(A.splice(0), 2)); g.setIndex(I.splice(0)); const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uC: { value: C(col) } }, side: THREE.DoubleSide, vertexShader: 'varying vec3 vP;void main(){vP=position;gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);}', fragmentShader: `uniform vec3 uC,uSun;uniform float uAmb,uDir,uNight;varying vec3 vP;${FOG}void main(){vec3 n=normalize(cross(dFdx(vP),dFdy(vP)));if(dot(n,uCam-vP)<0.)n=-n;gl_FragColor=vec4(fogged(uC*(uAmb+.1+uDir*max(dot(n,uSun),0.)),vP),1.);${OUT}}` })); m.frustumCulled = false; m.renderOrder = 3; this.scene.add(m); return m; };
    const span = (a, b, tw, deck, top, w, hang) => { const [ax, az] = a, [bx, bz] = b, L = Math.hypot(bx - ax, bz - az), an = Math.atan2(bz - az, bx - ax), px = -Math.sin(an) * w / 2, pz = Math.cos(an) * w / 2, at = u => [ax + (bx - ax) * u, az + (bz - az) * u]; const m = at(.5); if (!hang) box(m[0], m[1], L, w, deck - 5, deck, an);
      for (const u of tw) { const [x, z] = at(u); for (const s of [-1, 1]) box(x + px * s, z + pz * s, 11, 7, 0, top, an, .75); for (const y of [.55, .78, .97]) box(x, z, 7, w, top * y - 7, top * y, an); }
      const ends = [0, ...tw, 1]; for (let q = 0; q < ends.length - 1; q++) { const N = 14, y = u => { const s = q === 0 ? u ** 1.8 : q === ends.length - 2 ? (1 - u) ** 1.8 : (2 * u - 1) ** 2; return deck + 4 + (top - deck - 4) * s; }; for (let i = 0; i < N; i++) for (const s of [-1, 1]) { const u0 = i / N, u1 = (i + 1) / N, p = at(ends[q] + (ends[q + 1] - ends[q]) * (u0 + u1) / 2); const [k0, k1] = [y(u0), y(u1)], l = L * (ends[q + 1] - ends[q]) / N; const k = P.length / 3, c = Math.cos(an) * l / 2, si = Math.sin(an) * l / 2; P.push(p[0] - c + px * s, k0, p[1] - si + pz * s, p[0] + c + px * s, k1, p[1] + si + pz * s, p[0] + c + px * s, k1 + 4.5, p[1] + si + pz * s, p[0] - c + px * s, k0 + 4.5, p[1] - si + pz * s); A.push(1, 0, 1, 0, 1, 0, 1, 0); I.push(k, k + 1, k + 2, k, k + 2, k + 3); } }
      if (hang) for (let q = 0; q < ends.length - 1; q++) { const n = Math.round(L * (ends[q + 1] - ends[q]) / 34); for (let i = 1; i < n; i++) { const u = i / n, f = q === 0 ? u ** 1.8 : q === ends.length - 2 ? (1 - u) ** 1.8 : (2 * u - 1) ** 2, p = at(ends[q] + (ends[q + 1] - ends[q]) * u); for (const s of [-1, 1]) box(p[0] + px * s, p[1] + pz * s, .9, .9, deck, deck + 4 + (top - deck - 4) * f, an); } } };
    span(xz(37.8083, -122.4755), xz(37.8323, -122.4801), [.225, .705], 75, 227, 28, true); mk('#d8472b'); { const a = xz(37.8083, -122.4755), b = xz(37.8323, -122.4801), L = Math.hypot(b[0] - a[0], b[1] - a[1]), an = Math.atan2(b[1] - a[1], b[0] - a[0]), at = (u, o) => [a[0] + (b[0] - a[0]) * u - Math.sin(an) * o, a[1] + (b[1] - a[1]) * u + Math.cos(an) * o];
      box(...at(.5, 0), L, 27, 70, 75, an); mk('#7d868b'); for (let d = 12; d < L; d += 26) for (const o of [-6, 0, 6]) box(...at(d / L, o), 11, .5, 75, 75.25, an); this.lanes = mk('#f3efe2'); }   // the lane lines are only for the opening: from afar they would flicker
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
      const m = new THREE.Mesh(g, trackMat(r.a === 'Caltrain' ? '#d8334a' : r.c, r.m === 'bus' ? 0 : 1)); m.material.uniforms.uLane.value = r.l; m.material.uniforms.uCap.value = cap(r); m.renderOrder = r.m === 'bus' ? 1 : 2; m.frustumCulled = false; m.userData = { route: r, net }; this.scene.add(m); this.tracks.push(m);
    }
  }
  /** The track itself, built a few milliseconds at a time once the map is up. */
  async addRails(net) { const R = new Rails(this.scene, net), job = R.make(U, FOG, OUT); let t = performance.now(); while (!job.next().done) if (performance.now() - t > 5) { await new Promise(r => setTimeout(r)); t = performance.now(); } this.rails = R; }
  /** Highlight ribbon for a planned trip or a followed train: list of [shape, from, to, colour], or walks as points along the streets. */
  route(parts) {
    if (this.hi) for (const m of this.hi) { m.parent.remove(m); m.geometry.dispose(); m.material.dispose(); } this.hi = [];
    for (const p of parts || []) {
      const pts = []; if (p.shape) { const n = Math.max(2, Math.ceil((p.to - p.from) / 45)), o = {}; for (let i = 0; i <= n; i++) { place(p.shape, p.from + (p.to - p.from) * i / n, o); pts.push([o.x, o.h * EX, o.z, o.dx, o.dz]); } }
      else if (p.path?.length > 1) { const L = p.path, Q = [L[0]]; for (let i = 1; i < L.length; i++) { const [x0, z0] = L[i - 1], [x1, z1] = L[i], n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 20)); for (let k = 1; k <= n; k++) Q.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]); }
        Q.forEach(([x, z], i) => { const a = Q[Math.max(0, i - 1)], b = Q[Math.min(Q.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; pts.push([x, this.height(x, z), z, (b[0] - a[0]) / l, (b[1] - a[1]) / l]); }); }
      else { const n = Math.max(2, Math.ceil(Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z) / 25)), L = Math.hypot(p.b.x - p.a.x, p.b.z - p.a.z) || 1; for (let i = 0; i <= n; i++) { const x = p.a.x + (p.b.x - p.a.x) * i / n, z = p.a.z + (p.b.z - p.a.z) * i / n; pts.push([x, this.height(x, z), z, (p.b.x - p.a.x) / L, (p.b.z - p.a.z) / L]); } }
      const P = [], N = [], S = [], I = []; let d = 0; pts.forEach((q, i) => { if (i) d += Math.hypot(q[0] - pts[i - 1][0], q[2] - pts[i - 1][2]); for (const e of [-1, 1]) { P.push(q[0], q[1] + 1, q[2]); N.push(-q[4], q[3]); S.push(e, d, p.shape ? 0 : 1); } if (i) { const k = i * 2; I.push(k - 2, k - 1, k, k, k - 1, k + 1); } });
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('aN', new THREE.Float32BufferAttribute(N, 2)); g.setAttribute('aS', new THREE.Float32BufferAttribute(S, 3)); g.setIndex(I);
      const m = new THREE.Mesh(g, trackMat(p.color, p.shape ? p.wide ? .6 : .78 : 0)); m.material.uniforms.uLane.value = p.lane || 0; m.material.uniforms.uCap.value = p.cap || 260; m.material.uniforms.uOwn.value = p.r && p.r.m !== 'bus' ? stock(p.r)[2] : 0; m.material.uniforms.uFrom.value = (p.at ?? 0) - (p.from ?? 0); m.material.uniforms.uRun = this.run; m.material.uniforms.uW = p.wide ? this.wideW ||= { value: 1 } : this.hiW ||= { value: 1 }; m.renderOrder = !p.shape ? -1 : p.under ? 1.5 : 2.5; m.frustumCulled = false; (p.shape ? this.scene : this.rail || this.scene).add(m); this.hi.push(m);      // walks are drawn over the city, so tall buildings can't hide the way
    }
  }

  // --- vehicles
  addFleet(max) {
    this.near = new Fleet(this.scene, U, FOG, OUT, max, { ghosts: true });         // hidden by hills and buildings, showing through as a dither
    this.rail = new THREE.Scene(); this.over = new Fleet(this.rail, U, FOG, OUT, max, { over: true });   // drawn last, on top of the city
  }
  /** Vehicle scale: true size close up. Further out, trains keep a readable width on screen. */
  get grow() { const v = this.view, px = this.w < 700 ? 12.5 : 13, m = v.dist * 2 * Math.tan(this.cam.fov * Math.PI / 360) / this.h; return Math.max(1, m * px * (v.dist > 9000 ? Math.max(this.bold ? .85 : this.slim ? .34 : .5, 1 - (v.dist - 9000) / 26000) : 1) / 3.2); }
  begin() { this.bn = 0; this.far = this.gw > 2.4; this.near.begin(); this.over.begin(); this.near.night = this.over.night = U.uNight.value > .05; const s = U.uSun.value; this.over.shade.material.uniforms.uSoft.value = Math.min(1, Math.max(.25, 14000 / this.view.dist)); this.cast = [-s.x / Math.max(.5, s.y), -s.z / Math.max(.5, s.y)]; }
  /** The moment someone picks a train: rings spread from it, its line lights up outward over `len` metres, and the camera glides in. */
  cheer(x, z, col, len) {
    this.sweep = { t: 0, len }; this.run.value = 0; this.glide = 1.7; if (!this.wave) { const g = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2), m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...U, uC: { value: C(0) }, uT: { value: 0 }, uAtP: { value: new V3() }, uR: { value: 1 } }, transparent: true, depthTest: false, depthWrite: false,
      vertexShader: 'uniform vec3 uAtP;uniform float uR;varying vec2 vU;void main(){vU=position.xz;gl_Position=projectionMatrix*viewMatrix*vec4(uAtP+vec3(position.x*uR,3.,position.z*uR),1.);}',
      fragmentShader: `uniform vec3 uC;uniform float uT;varying vec2 vU;float ring(float r,float t){if(t<=0.||t>=1.)return 0.;float e=1.-pow(1.-t,3.),w=.035+.05*e;return smoothstep(w,0.,abs(r-e*.94))*(1.-t);}void main(){float r=length(vU),a=ring(r,uT*1.35)+.7*ring(r,uT*1.35-.18)+.45*ring(r,uT*1.35-.35);if(a<.01)discard;gl_FragColor=vec4(uC,min(1.,a));${OUT}}` })); m.renderOrder = 3.3; m.frustumCulled = false; this.wave = m; this.scene.add(m); }
    const u = this.wave.material.uniforms; u.uC.value.copy(col); u.uT.value = 0; u.uAtP.value.set(x, this.height(x, z), z); this.wave.visible = true;
  }
  /** Draw a trip's cars along its shape from the nose at distance d. hop is the time since it was picked, for a bounce that runs down the train. */
  train(shape, d, lane, r, col, front, hop) {
    const [n, L, W, H, end, middle, few] = r._st ||= stock(r), g = r.m === 'bus' ? Math.max(1, this.gw * .6) : this.gw, k1 = Math.min(1, Math.max(0, (g - 1) / 3)), gl = 1 + (g - 1) * (n > 2 ? .5 : n > 1 ? .62 : .78);
    const cars = this.view.dist > 16000 ? this.slim ? 1 : Math.min(2, few) : Math.max(few, Math.round(n + (few - n) * k1)), len = L * gl, w = W * g, h = H * g * (1 - .12 * k1), o = this.tmp, E = this.m.elements, off = lane * Math.min(U.uLW.value, cap(r)) + (r.m === 'bus' ? 0 : W * g * this.apart), T = cars * len, p = this.tmp2 ||= {}, bend = g < 6;
    d = Math.max(Math.min(T, shape.len), Math.min(shape.len, d + T / 2));                                    // the train is centred on its spot
    for (let k = 0; k < cars; k++) {
      const mid = Math.max(len * .5, Math.min(shape.len - len * .5, d - (k + .5) * len)); place(shape, mid, o);
      if (bend) { const tun = o.tunnel; place(shape, mid - len * .34, p); const x0 = p.x - p.dz * off, z0 = p.z + p.dx * off, h0 = p.h; place(shape, mid + len * .34, o); const x1 = o.x - o.dz * off, z1 = o.z + o.dx * off, l = Math.hypot(x1 - x0, z1 - z0); if (l > len * .3) { o.dx = (x1 - x0) / l; o.dz = (z1 - z0) / l; o.dh = (o.h - h0) / l; o.x = (x0 + x1) / 2 + o.dz * off; o.z = (z0 + z1) / 2 - o.dx * off; o.h = (o.h + h0) / 2; } else place(shape, mid, o); o.tunnel = tun; }   // each car sits on its two bogies, so it follows curves
      const jump = hop >= 0 ? bounce(hop - k * .06) : 0, x = o.x - o.dz * off, z = o.z + o.dx * off, y = o.h * EX + 2.2 + jump * Math.max(h * 1.5, 13), dy = o.dh * EX, q = 1 / Math.hypot(1, dy), last = k === cars - 1 && cars > 1, f = last ? -1 : 1, ln = len * .985 * f;
      E[0] = o.dz * w * f; E[1] = 0; E[2] = -o.dx * w * f; E[4] = -o.dx * dy * q * h; E[5] = q * h; E[6] = -o.dz * dy * q * h; E[8] = o.dx * q * ln; E[9] = dy * q * ln; E[10] = o.dz * q * ln; E[12] = x; E[13] = y; E[14] = z; E[3] = E[7] = E[11] = 0; E[15] = 1; if (jump) for (let q = 0; q < 3; q++) { E[q] *= 1 + jump * .16; E[4 + q] *= 1 + jump * .16; }
      const top = this.far || o.tunnel || front; (top ? this.over : this.near).add(!k || last ? end : middle, E, col, o.tunnel ? null : this.cast, !k ? 1 : last ? -1 : 0);
      if (!k) { o.px = x; o.pz = z; o.py = y + h; o.sx = o.dx; o.sz = o.dz; o.b = this.bn; o.r = w / 2; this.spot(x + o.dx * len / 2, y + (h + dy * len) / 2, z + o.dz * len / 2); } this.spot(x - o.dx * len / 2, y + (h - dy * len) / 2, z - o.dz * len / 2);
    }
    o.n = this.bn - o.b; return o;
  }
  /** Remember where the ends of each car were drawn, so a click anywhere on a train finds it. */
  spot(x, y, z) { if (this.bn * 3 + 3 > this.body.length) { const b = new Float32Array(this.body.length * 2); b.set(this.body); this.body = b; } this.body.set([x, y, z], this.bn++ * 3); }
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
    U.uAmb.value = A.amb + (B.amb - A.amb) * u; U.uDir.value = A.dir + (B.dir - A.dir) * u; U.uNight.value = this.night = A.night + (B.night - A.night) * u; this.r.setClearColor(U.uSky.value);
    const el = Math.max(.32, Math.min(1.1, Math.abs(alt) * Math.PI / 180)), az = alt > -6 ? ha : .7; U.uSun.value.set(-Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).normalize(); this.alt = alt;
  }
  /** Opening the site. The camera waits above the fog on the Golden Gate Bridge until dive(), then flies between its towers and climbs round the city while the fog lifts. */
  open() { this.flight = { t: 0, near: 0, clear: 0 }; }
  dive() { if (this.flight) this.flight.go = true; }
  /** Someone touched the map: get there quickly. */
  skip() { if (this.flight) this.flight.go = this.flight.fast = true; }
  /** Moves the camera along that flight. It ends exactly where the map would have put it, even if that has moved on the way. */
  soar(dt) {
    const F = this.flight, cam = this.cam, to = cam.position.clone(), g = GATE, v = this.view; if (F.go) F.t += dt * (F.fast ? 5 : PACE); else F.near = Math.min(250, F.near + dt * 40); const t = F.t; if (t >= CROSS + CLIMB) { this.flight = null; U.uBank.value = 0; return; }
    if (t < CROSS) { const d = glideTo(F.near - g.run, 500 * CROSS, 0, g.v * CROSS, t / CROSS); cam.position.set(g.x + g.dx * d, 98, g.z + g.dz * d); }
    else { const u = (t - CROSS) / CLIMB, k = g.v * CLIMB; cam.position.set(glideTo(g.x, g.dx * k, to.x, 0, u), glideTo(98, 0, to.y, 0, u), glideTo(g.z, g.dz * k, to.z, 0, u)); }
    const e = ease(CROSS * .8, CROSS + CLIMB, t), y = lerp1(cam.position.y, v.y, e); cam.lookAt(lerp1(g.x + g.dx * 4000, v.x, e), Math.min(y, 98), lerp1(g.z + g.dz * 4000, v.z, e)); cam.rotateZ(.24 * Math.sin(Math.PI * ease(CROSS * .8, CROSS + CLIMB, t)));
    cam.near = lerp1(3, cam.near, ease(CROSS + 1, CROSS + CLIMB, t)); F.clear = ease(CROSS, CROSS + 1.5, t); U.uBank.value = 3.6 * (1 - ease(CROSS + .3, CROSS + CLIMB - .2, t));
  }
  frame(dt, t) {
    this.queue.shift()?.(); this.queue.shift()?.();       // two new pieces of the map a frame, so nothing stutters
    if (this.rising) for (const u of this.rising) { u.t = Math.min(1, (u.t || 0) + dt / 1.1); u.value = 1 - (1 - u.t) ** 3; if (u.t === 1) this.rising.delete(u); }   // new buildings come up out of the ground
    this.glide = Math.max(0, (this.glide || 0) - dt); const v = this.view, g = this.goal, k = this.snapCam ? 1 : 1 - Math.exp(-dt * (7 - 4.6 * Math.min(1, this.glide / 1.2))); this.snapCam = false;
    if (this.sweep) { const s = this.sweep; s.t += dt; const q = Math.min(1, s.t / 1.5); this.run.value = q < 1 ? s.len * q * q * (3 - 2 * q) : 1e9; if (q === 1) this.sweep = null; }
    if (this.wave?.visible) { const u = this.wave.material.uniforms; u.uT.value += dt / 1.5; u.uR.value = Math.max(60, v.dist * .3); if (u.uT.value >= 1.1) this.wave.visible = false; }
    let dy = g.yaw - v.yaw; if (Math.abs(dy) > Math.PI) v.yaw += Math.round(dy / (2 * Math.PI)) * 2 * Math.PI; 
    for (const q of ['yaw', 'pitch']) v[q] += (g[q] - v[q]) * k; const was = v.dist; v.dist *= (g.dist / v.dist) ** k;
    const pull = (1 - k) * (this.glide ? Math.min(1, v.dist / was) : 1); v.x = g.x + (v.x - g.x) * pull; v.z = g.z + (v.z - g.z) * pull;   // on a glide the place you're heading for never slides off screen while zooming in
    const y = this.height(v.x, v.z); v.y += (y - v.y) * (Math.abs(y - v.y) > 400 ? 1 : k);
    const c = Math.cos(v.pitch), cam = this.cam; cam.position.set(v.x + Math.sin(v.yaw) * c * v.dist, v.y + Math.sin(v.pitch) * v.dist, v.z + Math.cos(v.yaw) * c * v.dist);
    const low = this.height(cam.position.x, cam.position.z) + 12; if (cam.position.y < low) cam.position.y = low; cam.lookAt(v.x, v.y, v.z);
    cam.near = Math.max(2, v.dist * .12); cam.far = v.dist * 14 + 30000; U.uCut.value = this.cut ? v.dist * .3 : 0; U.uAt.value.set(v.x, v.y + 3, v.z); if (this.flight) this.soar(dt); if (this.lanes) this.lanes.visible = !!this.flight; cam.setViewOffset(this.w, this.h, this.ox || 0, this.oy || 0, this.w, this.h); cam.updateMatrixWorld(); this.vp = new THREE.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    U.uCam.value.copy(cam.position); U.uFog.value = 1 / (v.dist * 3.4 + 9000); if (this.flight) U.uFog.value = (1 / 5200) ** (1 - this.flight.clear) * U.uFog.value ** this.flight.clear; U.uTime.value = t % 1000;
    U.uW.value = Math.max(3, v.dist * (this.w < 700 ? .0036 : .0026)); const G = this.gw = this.grow, q = Math.max(0, Math.min(1, (G - 2.6) / 5)), near = this.close = this.rails ? 1 - q * q * (3 - 2 * q) : 0;
    U.uG.value = G; U.uUp.value = G * (1 - .12 * Math.min(1, (G - 1) / 3)); U.uNear.value = near; U.uPx.value = v.dist * 2 * Math.tan(cam.fov * Math.PI / 360) / this.h; this.apart = .57 + .33 * near;
    U.uLW.value = Math.max(4, U.uW.value * 1.12) * (1 - near); if (this.rails) this.rails.frame(v.x, v.z, near, G, this.apart); U.uSide.value = near * G * this.apart; if (this.wideW) this.wideW.value = lerp1(U.uW.value * 2.5, G * 4.9, near); if (this.hiW) this.hiW.value = lerp1(U.uW.value * 1.5, G * 3.7, near);
  }
  /** Prepare the building shader ahead of time, so the first tile doesn't make the map stutter. */
  warm() { const s = new THREE.Scene(), g = new THREE.BufferGeometry(); g.setAttribute('aB', new THREE.BufferAttribute(new Int16Array(12), 4)); g.setIndex([0, 1, 2]); g.boundingSphere = new THREE.Sphere(new V3(), 1); s.add(new THREE.Mesh(g, buildingMat({ value: 1 }, 0, 0))); this.r.compileAsync(s, this.cam).catch(() => {}); }
  render() { const r = this.r; r.autoClear = true; r.render(this.scene, this.cam); if (!this.rail) return; r.autoClear = false; r.clearDepth(); r.render(this.rail, this.cam); }
  /** World point to CSS pixels; null when behind the camera. */
  project(x, y, z, o) { const e = this.vp.elements, w = e[3] * x + e[7] * y + e[11] * z + e[15]; if (w <= 0) return null; o.x = ((e[0] * x + e[4] * y + e[8] * z + e[12]) / w * .5 + .5) * this.w; o.y = (.5 - (e[1] * x + e[5] * y + e[9] * z + e[13]) / w * .5) * this.h; o.w = w; return o; }
  /** Ground point under a pixel. */
  pick(px, py) {
    const a = new V3(px / this.w * 2 - 1, 1 - py / this.h * 2, .5).unproject(this.cam).sub(this.cam.position).normalize(), p = this.cam.position; if (a.y > -.01) return null; let t = 0, y = this.view.y;
    for (let i = 0; i < 6; i++) { t = (y - p.y) / a.y; y = this.height(p.x + a.x * t, p.z + a.z * t); } return { x: p.x + a.x * t, z: p.z + a.z * t };
  }
  dim(fn) { for (const m of this.tracks) m.material.uniforms.uOn.value = fn(m.userData.route) ? 1 : 0; }
}
