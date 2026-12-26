// Shared building blocks: materials, skies, flows of particles, turbines, pylons.
import * as THREE from './three/three.module.min.js';
export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
let seed = 7;
export const rnd = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + (b - a) * r; };

/* ---------- canvas textures ---------- */
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace; return t;
}
const noiseDraw = (base, amp, oct = 5) => (g, w, h) => {
  // tiled value noise, summed octaves
  const im = g.createImageData(w, h), f = new Float32Array(w * h); let a = 1, sum = 0;
  for (let o = 0; o < oct; o++) {
    const n = 4 << o, gr = Float32Array.from({ length: n * n }, () => rnd());
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = x / w * n, v = y / h * n, i = u | 0, j = v | 0, s = (u - i) ** 2 * (3 - 2 * (u - i)), t = (v - j) ** 2 * (3 - 2 * (v - j));
      const p = (q, r) => gr[(r % n) * n + (q % n)];
      f[y * w + x] += a * lerp(lerp(p(i, j), p(i + 1, j), s), lerp(p(i, j + 1), p(i + 1, j + 1), s), t);
    }
    sum += a; a *= .6;
  }
  for (let i = 0; i < f.length; i++) { const k = base + (f[i] / sum - .5) * 2 * amp; im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = clamp(k, 0, 255); im.data[i * 4 + 3] = 255; }
  g.putImageData(im, 0, 0);
};
export const tex = {
  noise: canvasTex(256, 256, noiseDraw(175, 130)),
  strata: canvasTex(512, 512, (g, w, h) => {
    let y = 0; const c = ['#8a7a68', '#6f6257', '#9a8a74', '#5d5550', '#7d6c5c', '#4d4845', '#87786a', '#665a50'];
    let k = 0; g.fillStyle = c[0]; g.fillRect(0, 0, w, h);
    while (y < h) {
      const t = rnd(12, 60); g.fillStyle = c[k++ % 8]; g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x / w * Math.PI * 2) * 7 + Math.sin(x / w * Math.PI * 6 + k) * 3);
      g.lineTo(w, h); g.lineTo(0, h); g.fill(); y += t;
    }
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd() > .5 ? '255,240,220' : '0,0,0'},${rnd(.12)})`; g.fillRect(rnd(w), rnd(h), rnd(1, 7), rnd(1, 2)); }
  }),
  panel: canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#c4ccd6'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 12; i++) for (let j = 0; j < 6; j++) {
      const x = i * w / 12, y = j * h / 6, l = g.createLinearGradient(x, y, x + 42, y + 42);
      l.addColorStop(0, '#0c1f4e'); l.addColorStop(1, '#071230'); g.fillStyle = l; g.fillRect(x + 1.5, y + 1.5, w / 12 - 3, h / 6 - 3);
      g.fillStyle = 'rgba(190,210,235,.5)'; for (const q of [.25, .5, .75]) g.fillRect(x + q * w / 12, y + 1, 1, h / 6 - 2);
    }
  }),
  floor: canvasTex(512, 512, (g, w) => { g.fillStyle = '#50545a'; g.fillRect(0, 0, w, w); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const k = 74 + rnd(16) | 0; g.fillStyle = `rgb(${k},${k + 3},${k + 8})`; g.fillRect(i * 128 + 2, j * 128 + 2, 124, 124); } for (let i = 0; i < 1600; i++) { g.fillStyle = `rgba(0,0,0,${rnd(.12)})`; g.fillRect(rnd(w), rnd(w), rnd(1, 40), 1); } }),
  soft: canvasTex(64, 64, (g) => { const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, 64, 64); }),
};
export const rep = (t, x, y) => { const c = t.clone(); c.repeat.set(x, y); c.needsUpdate = true; return c; };

/* ---------- materials ---------- */
const std = o => new THREE.MeshStandardMaterial(o);
export const M = {
  steel: std({ color: '#b9c0c8', metalness: 1, roughness: .28 }),
  dark: std({ color: '#474d57', metalness: .9, roughness: .42 }),
  black: std({ color: '#17191d', metalness: .6, roughness: .5 }),
  copper: std({ color: '#d9824a', metalness: 1, roughness: .3 }),
  white: std({ color: '#e6e9ec', metalness: .1, roughness: .45 }),
  floor: std({ roughness: .5, metalness: .35, map: rep(tex.floor, 5, 3) }),
  concrete: std({ color: '#a7a39c', roughness: .92, map: rep(tex.noise, 3, 3), side: THREE.DoubleSide }),
  glow: (c, k = 2.5) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k) }),
  paint: (c, m = .3, r = .4) => std({ color: c, metalness: m, roughness: r }),
};
// See-through casing: bright at grazing angles, almost clear face on.
export const glass = (color = '#9fd8ff', k = 1, base = .035) => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  uniforms: { c: { value: new THREE.Color(color) }, k: { value: k }, b: { value: base } },
  vertexShader: `varying vec3 n,v;void main(){vec4 p=modelViewMatrix*vec4(position,1.);n=normalMatrix*normal;v=-p.xyz;gl_Position=projectionMatrix*p;}`,
  fragmentShader: `uniform vec3 c;uniform float k,b;varying vec3 n,v;void main(){float f=clamp(1.-abs(dot(normalize(n),normalize(v))),0.,1.);gl_FragColor=vec4(c*(b+pow(f,3.)*.75)*k,1.);}`,
});

/* ---------- geometry helpers ---------- */
export function mesh(g, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = !!mat.isMeshStandardMaterial; g.add(m); return m;
}
export const box = (g, mat, w, h, d, x, y, z) => mesh(g, new THREE.BoxGeometry(w, h, d), mat, x, y, z);
export const cyl = (g, mat, r1, r2, h, x, y, z, seg = 40, open = false) => mesh(g, new THREE.CylinderGeometry(r1, r2, h, seg, 1, open), mat, x, y, z);
export const curve = (...p) => new THREE.CatmullRomCurve3(p.map(q => q.isVector3 ? q : V(...q)), false, 'centripetal');
export const pipe = (g, mat, c, r, seg = 120) => mesh(g, new THREE.TubeGeometry(c, seg, r, 20), mat);
const D = new THREE.Object3D();
export function instances(g, geo, mat, n, place) {
  const m = new THREE.InstancedMesh(geo, mat, n);
  for (let i = 0; i < n; i++) { D.position.set(0, 0, 0); D.rotation.set(0, 0, 0, 'XYZ'); D.scale.set(1, 1, 1); place(D, i); D.updateMatrix(); m.setMatrixAt(i, D.matrix); }
  m.castShadow = m.receiveShadow = !!mat.isMeshStandardMaterial; m.frustumCulled = false; g.add(m); return m;
}
// Steel lattice: list of [from, to, thickness]
export function struts(g, list, mat = M.dark) {
  return instances(g, new THREE.BoxGeometry(1, 1, 1), mat, list.length, (o, i) => {
    const [a, b, t] = list[i]; o.position.copy(a).add(b).multiplyScalar(.5); o.scale.set(t, t, a.distanceTo(b)); o.lookAt(b);
  });
}

/* ---------- moving particles ---------- */
const flowMat = () => new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { s: { value: 1 }, px: PX },
  vertexShader: `attribute vec3 color;attribute float a;uniform float s,px;varying vec3 c;varying float o;void main(){c=color;o=a;vec4 p=modelViewMatrix*vec4(position,1.);gl_PointSize=min(s*px/-p.z,90.);gl_Position=projectionMatrix*p;}`,
  fragmentShader: `varying vec3 c;varying float o;void main(){float d=length(gl_PointCoord-.5)*2.;if(d>1.)discard;gl_FragColor=vec4(c*((1.-d)*(1.-d)*1.6+(1.-smoothstep(.0,.45,d))),1.)*o;}`,
});
export const PX = { value: 900 }; // pixels per world unit at distance 1, set on resize
export class Flow {
  // c0→c1 is the colour along the path; spread is the radius of the stream; swirl turns it round the axis.
  constructor(g, path, { n = 160, size = .5, speed = .1, c0 = '#fff', c1 = c0, spread = .4, swirl = 0, k = 1.5 } = {}) {
    Object.assign(this, { n, speed, swirl }); this.on = 1;
    const S = 200, pts = path.getSpacedPoints(S), fr = path.computeFrenetFrames(S, false);
    this.S = S; this.p = pts; this.N = fr.normals; this.B = fr.binormals;
    this.c0 = new THREE.Color(c0).multiplyScalar(k); this.c1 = new THREE.Color(c1).multiplyScalar(k);
    this.sp = typeof spread === 'function' ? spread : () => spread;
    this.q = Array.from({ length: n }, (_, i) => [(i + rnd()) / n, rnd(Math.PI * 2), Math.sqrt(rnd()), rnd(.8, 1.2)]);
    const geo = new THREE.BufferGeometry();
    for (const [k2, d] of [['position', 3], ['color', 3], ['a', 1]]) geo.setAttribute(k2, new THREE.BufferAttribute(new Float32Array(n * d), d));
    this.m = new THREE.Points(geo, flowMat()); this.m.material.uniforms.s.value = size; this.m.frustumCulled = false; g.add(this.m);
  }
  update(t, dt) {
    const { position: P, color: C, a: A } = this.m.geometry.attributes;
    for (let i = 0; i < this.n; i++) {
      const q = this.q[i]; q[0] = (q[0] + dt * this.speed * q[3]) % 1;
      const u = q[0] * this.S, j = Math.min(u | 0, this.S - 1), f = u - j, a = this.p[j], b = this.p[j + 1], N = this.N[j], B = this.B[j];
      const r = this.sp(q[0]) * q[2], an = q[1] + this.swirl * q[0], c = Math.cos(an) * r, s = Math.sin(an) * r;
      P.setXYZ(i, a.x + (b.x - a.x) * f + N.x * c + B.x * s, a.y + (b.y - a.y) * f + N.y * c + B.y * s, a.z + (b.z - a.z) * f + N.z * c + B.z * s);
      C.setXYZ(i, lerp(this.c0.r, this.c1.r, q[0]), lerp(this.c0.g, this.c1.g, q[0]), lerp(this.c0.b, this.c1.b, q[0]));
      A.setX(i, Math.min(1, q[0] * 18, (1 - q[0]) * 18) * this.on);
    }
    P.needsUpdate = C.needsUpdate = A.needsUpdate = true;
  }
}
// Smoke, steam (soft) or fire (additive); runs on the GPU.
export function plume(g, [x, y, z], { n = 90, h = 30, r0 = 3, r1 = 12, drift = 14, speed = .06, size = 14, color = '#dfe6ee', color2 = color, alpha = .16, fire = false } = {}) {
  const geo = new THREE.BufferGeometry(), a = new Float32Array(n * 4); for (let i = 0; i < a.length; i++) a[i] = rnd();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3)); geo.setAttribute('s', new THREE.BufferAttribute(a, 4));
  const m = new THREE.Points(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { t: { value: 0 }, px: PX, h: { value: h }, r: { value: new THREE.Vector2(r0, r1) }, d: { value: drift }, sp: { value: speed }, z: { value: size }, c: { value: new THREE.Color(color).multiplyScalar(fire ? 1.6 : 1) }, c2: { value: new THREE.Color(color2) }, al: { value: alpha }, nz: { value: tex.noise } },
    vertexShader: `attribute vec4 s;uniform float t,px,h,d,sp,z;uniform vec2 r;varying float l;varying vec4 q;
      void main(){l=fract(s.x+t*sp*(.7+.6*s.w));float a=s.y*6.283+l*2.,R=mix(r.x,r.y,l)*sqrt(s.z);q=s;
      vec4 p=modelViewMatrix*vec4(cos(a)*R+d*l*l,h*l,sin(a)*R,1.);gl_PointSize=min(z*(.35+l)*px/-p.z,700.);gl_Position=projectionMatrix*p;}`,
    fragmentShader: `uniform vec3 c,c2;uniform float al,t;uniform sampler2D nz;varying float l;varying vec4 q;
      void main(){vec2 p=gl_PointCoord-.5;float d=length(p)*2.;float n=texture2D(nz,p*.45+q.xy+t*.012).r;
      float a=(1.-smoothstep(.0,1.,d+(.62-n)*1.1))*al*smoothstep(0.,.08,l)*(1.-l);gl_FragColor=vec4(mix(c,c2,l)*(.55+n*.6),a);}`,
  })); m.position.set(x, y, z); m.frustumCulled = false; m.renderOrder = 3; g.add(m);
  return { update: t => { m.material.uniforms.t.value = t; } };
}

/* ---------- rotating machines ---------- */
// Bladed rotor along x. rows: [x, inner radius, blade length, blade count]
export function rotor(g, rows, mat = M.steel, shaftR = .5, chord = .8) {
  const r = new THREE.Group(); g.add(r);
  const x0 = rows[0][0], x1 = rows.at(-1)[0], len = Math.abs(x1 - x0) + 3;
  mesh(r, new THREE.CylinderGeometry(shaftR, shaftR, len, 24), M.steel, (x0 + x1) / 2, 0, 0, 0, 0, Math.PI / 2);
  const list = [];
  rows.forEach(([x, ri, l, n], k) => {
    mesh(r, new THREE.CylinderGeometry(ri, ri, chord * .8, 48), M.dark, x, 0, 0, 0, 0, Math.PI / 2);
    for (let i = 0; i < n; i++) list.push([x, ri, l, (i + k * .37) / n * Math.PI * 2, Math.PI * 2 * ri / n]);
  });
  const geo = new THREE.BoxGeometry(1, 1, .09, 1, 5, 1); geo.translate(0, .5, 0);
  const p = geo.attributes.position; // twist from root to tip
  for (let i = 0; i < p.count; i++) { const a = .25 + p.getY(i) * .75, x = p.getX(i), z = p.getZ(i); p.setX(i, x * Math.cos(a) - z * Math.sin(a)); p.setZ(i, x * Math.sin(a) + z * Math.cos(a)); }
  geo.computeVertexNormals();
  instances(r, geo, mat, list.length, (o, i) => { const [x, ri, l, a, w] = list[i]; o.position.set(x, Math.cos(a) * ri, Math.sin(a) * ri); o.rotation.set(a, 0, 0); o.scale.set(chord, l, Math.max(.7, w)); });
  return r;
}
export function generator(g, x, y, z, len = 8, R = 2.8, axis = 'x') {
  const o = new THREE.Group(); o.position.set(x, y, z); if (axis === 'y') o.rotation.z = Math.PI / 2; if (axis === 'z') o.rotation.y = -Math.PI / 2; g.add(o);
  const coil = new THREE.MeshStandardMaterial({ color: '#d9824a', metalness: 1, roughness: .3, emissive: '#ff7a2a', emissiveIntensity: .25 }), N = 30;
  instances(o, new THREE.BoxGeometry(len, .34, .3), coil, N, (d, i) => { const a = i / N * Math.PI * 2; d.position.set(0, Math.cos(a) * R * .78, Math.sin(a) * R * .78); d.rotation.x = a; });
  for (const s of [-1, 1]) mesh(o, new THREE.TorusGeometry(R * .78, .34, 12, 60), coil, s * len / 2, 0, 0, 0, Math.PI / 2);
  // housing: lower half solid, upper half open
  mesh(o, new THREE.CylinderGeometry(R, R, len + 1, 48, 1, true, Math.PI * .5, Math.PI), new THREE.MeshStandardMaterial({ color: '#566070', metalness: .85, roughness: .4, side: THREE.DoubleSide }), 0, 0, 0, -.7, 0, Math.PI / 2);
  for (const q of [-.5, 0, .5]) mesh(o, new THREE.TorusGeometry(R + .06, .12, 8, 60), M.steel, q * (len + 1), 0, 0, 0, Math.PI / 2);
  const rot = new THREE.Group(); o.add(rot);
  mesh(rot, new THREE.CylinderGeometry(R * .5, R * .5, len * .92, 32), M.dark, 0, 0, 0, 0, 0, Math.PI / 2);
  const hot = [M.glow('#4fc8ff', 2.2), M.glow('#ff5a4f', 2.2)];
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; mesh(rot, new THREE.BoxGeometry(len * .85, .16, .7), hot[i % 2], 0, Math.cos(a) * R * .53, Math.sin(a) * R * .53, a); }
  mesh(rot, new THREE.CylinderGeometry(.42, .42, len + 5, 20), M.steel, 0, 0, 0, 0, 0, Math.PI / 2);
  return { rot, update: (t, dt, w = 4) => { rot.rotation.x += dt * w; coil.emissiveIntensity = .35 + .25 * Math.sin(t * 9); } };
}
// Steam turbine + generator on a plinth, centred on (x, y, z), running along +x. Steam enters at the left.
export function steamTrain(g, x, y, z, s = 1) {
  const o = new THREE.Group(); o.position.set(x, y, z); o.scale.setScalar(s); g.add(o);
  const rows = [];
  for (let i = 0; i < 7; i++) rows.push([-15 + i * 1.05, .95, .55 + i * .12, 34]);
  for (let i = 0; i < 5; i++) { rows.push([-2.2 + i * 1.25, 1, .9 + i * .42, 34]); rows.push([-3.9 - i * .0 - i * .75, 1, .9 + i * .28, 34]); }
  rows.sort((a, b) => a[0] - b[0]);
  const r = rotor(o, rows, M.steel, .5, .62), shell = new THREE.MeshStandardMaterial({ color: '#5d6877', metalness: .85, roughness: .38, side: THREE.DoubleSide });
  const casing = [[-11.7, 8, 2, 2.6], [-.9, 9.4, 3, 4]];
  for (const [cx, l, a, b] of casing) {
    mesh(o, new THREE.CylinderGeometry(b, a, l, 56, 1, true, Math.PI, Math.PI), shell, cx, 0, 0, Math.PI + .75, 0, -Math.PI / 2);
    mesh(o, new THREE.CylinderGeometry(b + .05, a + .05, l, 56, 6, true), glass('#a9dcff', .8), cx, 0, 0, 0, 0, -Math.PI / 2);
    for (const e of [-1, 1]) mesh(o, new THREE.TorusGeometry((e < 0 ? a : b) + .1, .16, 10, 64), M.steel, cx + e * l / 2, 0, 0, 0, Math.PI / 2);
  }
  const gen = generator(o, 11.5, 0, 0, 8, 2.9);
  box(o, M.concrete, 40, 1, 11, -.5, -4.6, 0); for (const px of [-15, -7, 5, 16]) box(o, M.dark, 1.4, 3, 6, px, -3.2, 0);
  const steam = new Flow(o, curve([-16.5, 0, 0], [-8, 0, 0], [-3, 0, 0], [3.6, 0, 0]), { n: 420, size: .34, speed: .32, c0: '#fff0dc', c1: '#6fb6ff', spread: u => 1.3 + u * 2.3, swirl: 26, k: .8 });
  const out = new Flow(o, curve([0, -3.6, 0], [1, -5, 2], [4, -5.2, 7]), { n: 50, size: .4, speed: .4, c0: '#7fc0ff', spread: .5 });
  return { group: o, at: (a, b, c) => V(a, b, c).multiplyScalar(s).add(o.position), update: (t, dt) => { r.rotation.x += dt * 4; gen.update(t, dt); steam.update(t, dt); out.update(t, dt); } };
}
export function coolingTower(g, x, z, h = 44, r = 17) {
  const pts = Array.from({ length: 30 }, (_, i) => { const u = i / 29; return new THREE.Vector2(r * Math.sqrt(.34 + ((u - .72) * 1.13) ** 2), 2.4 + u * (h - 2.4)); });
  mesh(g, new THREE.LatheGeometry(pts, 72), M.concrete, x, 0, z);
  struts(g, Array.from({ length: 48 }, (_, i) => { const a = i / 48 * 6.283, b = a + (i % 2 ? .13 : -.13), R = pts[0].x; return [V(x + Math.cos(a) * R * 1.04, 0, z + Math.sin(a) * R * 1.04), V(x + Math.cos(b) * R, 2.6, z + Math.sin(b) * R), .5]; }), M.concrete);
  mesh(g, new THREE.CylinderGeometry(r * .95, r * .95, .3, 60), M.paint('#24506b', .2, .1), x, .2, z);
  return plume(g, [x, h - 3, z], { n: 70, h: h * 1.5, r0: r * .5, r1: r * 1.3, drift: h * .9, size: 30, alpha: .2, speed: .035, color: '#e8edf2', color2: '#aab4c4' });
}

/* ---------- the grid: pylons, wires, city ---------- */
export function grid(g, start, dir, color, { n = 7, gap = 46, h = 26 } = {}) {
  const list = [], d = dir.clone().normalize(), s = V(-d.z, 0, d.x), arms = [[.62, 6], [.76, 7.5], [.9, 5]], tops = [];
  const at = (i, u, y) => start.clone().addScaledVector(d, (i + .6) * gap).addScaledVector(s, u).setY(y);
  for (let i = 0; i < n; i++) {
    const legs = [[-3, -3], [3, -3], [3, 3], [-3, 3]], L = (k, f) => { const w = lerp(1, .13, Math.min(1, f * 1.5)); return at(i, legs[k][0] * w, f * h).addScaledVector(d, legs[k][1] * w); };
    for (let k = 0; k < 4; k++) for (let j = 0; j < 7; j++) { const a = j / 7, b = (j + 1) / 7; list.push([L(k, a), L(k, b), .26], [L(k, a), L((k + 1) % 4, b), .13], [L((k + 1) % 4, a), L(k, b), .13]); }
    for (const [f, w] of arms) for (const q of [-1, 1]) list.push([at(i, 0, f * h), at(i, q * w, f * h), .3], [at(i, 0, f * h + 1.6), at(i, q * w, f * h), .16]);
  }
  struts(g, list, M.dark);
  const flows = [];
  for (const [f, w] of arms) for (const q of [-1, 1]) {
    const p = [start.clone().setY(start.y)]; 
    for (let i = 0; i < n; i++) { p.push(at(i, q * w, f * h - 1)); if (i < n - 1) p.push(at(i + .5, q * w, f * h - 4.5)); }
    const c = curve(...p); g.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(c.getPoints(160)), new THREE.LineBasicMaterial({ color: '#8b98ab' })));
    flows.push(new Flow(g, c, { n: 26, size: 1.5, speed: .1, c0: color, spread: 0, k: 2.4 }));
  }
  const end = at(n - .2, 0, 0); city(g, end.x + d.x * 40, end.z + d.z * 40);
  return { near: at(0, 0, h * .8), update: (t, dt) => flows.forEach(f => f.update(t, dt)) };
}
export function city(g, x, z, n = 340, R = 90) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { fogc: { value: new THREE.Color() } },
    vertexShader: `varying vec3 w,n;varying float d;void main(){vec4 p=modelMatrix*instanceMatrix*vec4(position,1.);w=p.xyz;n=mat3(instanceMatrix)*normal;vec4 v=viewMatrix*p;d=-v.z;gl_Position=projectionMatrix*v;}`,
    fragmentShader: `uniform vec3 fogc;varying vec3 w,n;varying float d;float h(vec3 p){return fract(sin(dot(p,vec3(12.99,78.23,37.7)))*43758.5);}
      void main(){vec3 q=vec3(floor((abs(n.x)>.5?w.z:w.x)*.9),floor(w.y*.7),floor(n.x+n.z*2.));vec2 f=fract(vec2((abs(n.x)>.5?w.z:w.x)*.9,w.y*.7));
      float l=step(.45,h(q))*step(.2,f.x)*step(f.x,.8)*step(.25,f.y)*step(f.y,.75)*step(abs(n.y),.5);
      vec3 c=vec3(.012,.016,.026)+l*mix(vec3(1.5,.95,.5),vec3(.6,.9,1.5),step(.75,h(q+3.)));gl_FragColor=vec4(mix(c,fogc,1.-exp(-d*.0016)),1.);}`,
  });
  const m = instances(g, new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0), mat, n, o => { const a = rnd(6.283), r = R * Math.sqrt(rnd()), k = 1 - r / R; o.position.set(x + Math.cos(a) * r, -1, z + Math.sin(a) * r); o.scale.set(rnd(4, 9), 5 + rnd(1) ** 3 * 62 * k + 12 * k, rnd(4, 9)); });
  m.userData.fog = mat.uniforms.fogc; return m;
}

/* ---------- places ---------- */
export function sky(g, { top, horizon, sun = V(-.6, .16, -.8), sunColor = '#ffd9a0', sunSize = 1, stars = 1, aurora = 0 }) {
  const u = { a: { value: new THREE.Color(top) }, b: { value: new THREE.Color(horizon) }, s: { value: sun.clone().normalize() }, sc: { value: new THREE.Color(sunColor) }, z: { value: sunSize }, st: { value: stars }, au: { value: aurora }, t: { value: 0 }, nz: { value: tex.noise } };
  const m = new THREE.Mesh(new THREE.SphereGeometry(1400, 48, 32), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, uniforms: u,
    vertexShader: `varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 a,b,s,sc;uniform float z,st,au,t;uniform sampler2D nz;varying vec3 d;
      float h(vec3 p){return fract(sin(dot(p,vec3(12.99,78.23,37.7)))*43758.5);}
      void main(){vec3 v=normalize(d);float y=max(v.y,0.);vec3 c=mix(b,a,pow(max(y,1e-5),.42));float m=max(dot(v,s),0.);
      c+=sc*(pow(max(m,1e-4),900./z)*7.+pow(m,40.)*.42+pow(m,6.)*.16);
      vec2 cu=v.xz/(y+.16);float cl=texture2D(nz,cu*.045+t*.0006).r*.6+texture2D(nz,cu*.13-t*.0009).r*.4;c+=mix(b,sc,.35)*smoothstep(.72,1.,cl)*smoothstep(.0,.2,y)*.35;
      vec3 q=floor(v*260.);float r=h(q);vec3 f=fract(v*260.)-.5;c+=st*step(.9965,r)*(1.-smoothstep(.0,.5,length(f)))*smoothstep(.03,.4,y)*(.6+.4*sin(t*2.+r*900.));
      if(au>0.){float w=texture2D(nz,vec2(v.x*.5+t*.004,v.z*.2)).r*.5;float e=y-.18-w*.42;float k=exp(-abs(e)*(e>0.?5.:26.))*(.5+.8*texture2D(nz,vec2(atan(v.x,v.z)*3.,t*.01)).r)*smoothstep(.02,.2,y);c+=au*k*mix(vec3(.1,1.,.55),vec3(.45,.2,1.),clamp(e*3.,0.,1.));}
      gl_FragColor=vec4(c,1.);}`,
  })); m.renderOrder = -5; g.add(m);
  return { mesh: m, update: t => { u.t.value = t; } };
}
export function ground(g, color, { hills = 26, cut = null, flat = 130, x = 0, size = 1500 } = {}) {
  // cut: land stops at z = 0, so the camera can look into the rock face.
  const n = 150, geo = new THREE.PlaneGeometry(size, cut ? size / 2 : size, n, cut ? n / 2 : n); geo.rotateX(-Math.PI / 2); if (cut) geo.translate(0, 0, -size / 4);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const X = p.getX(i), Z = p.getZ(i), r = Math.max(0, Math.hypot(X * (cut ? .6 : 1), Z) - flat); const w = Math.sin(X * .011 + 1) + Math.sin(Z * .013 + X * .006) + .5 * Math.sin(X * .037 + Z * .031) + .25 * Math.sin(X * .09 - Z * .07); p.setY(i, Math.min(1, r / 260) * hills * (w + 1.1)); }
  geo.computeVertexNormals();
  mesh(g, geo, new THREE.MeshStandardMaterial({ color, roughness: .96, map: rep(tex.noise, 60, cut ? 30 : 60) }), x, 0, 0).castShadow = false;
  if (cut) {
    const f = mesh(g, new THREE.PlaneGeometry(size, cut), new THREE.MeshStandardMaterial({ map: rep(tex.strata, size / 130, cut / 90), roughness: 1, color: '#8d8780' }), 0, -cut / 2, 0); f.castShadow = false;
  }
}
export function ocean(g, skyc, { y = 0, z0 = 0, size = 1600, deep = '#03222f', sun, sunColor = '#ffd9a0', x0 = 0, w = size } = {}) {
  const u = { t: { value: 0 }, a: { value: new THREE.Color(deep) }, b: { value: new THREE.Color(skyc) }, s: { value: sun.clone().normalize() }, sc: { value: new THREE.Color(sunColor) } };
  const geo = new THREE.PlaneGeometry(w, size, 220, 220); geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    uniforms: u, side: THREE.DoubleSide,
    vertexShader: `uniform float t;varying vec3 w;float H(vec2 p){return sin(p.x*.08+t*.9)*.5+sin(p.y*.11+p.x*.05+t*1.1)*.4+sin(p.x*.21-p.y*.17+t*1.6)*.18;}
      void main(){vec4 p=modelMatrix*vec4(position,1.);p.y+=H(p.xz);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader: `uniform float t;uniform vec3 a,b,s,sc;varying vec3 w;
      vec2 G(vec2 p){vec2 g=vec2(0.);float f=.08,m=.09;for(int i=0;i<7;i++){float k=float(i)*2.4+.3;vec2 d=vec2(cos(k),sin(k));float c=cos(dot(p,d)*f+t*(.7+float(i)*.35));g+=d*c*m;f*=1.75;m*=.86;p+=c*.6;}return g;}
      void main(){vec3 v=cameraPosition-w;float d=length(v);v/=d;vec2 g=G(w.xz)*exp(-d*.0028);vec3 n=normalize(vec3(-g.x,1.,-g.y));if(v.y<0.)n=-n;
      float f=.03+.97*pow(clamp(1.-dot(n,v),0.,1.),5.);vec3 r=reflect(-v,n);float sp=pow(max(dot(r,s),0.),260.)*9.+pow(max(dot(r,s),0.),24.)*.35;
      vec3 c=mix(a*(1.+g.x*1.6),b*(.75+.5*max(r.y,0.)),f)+sc*sp;gl_FragColor=vec4(mix(c,b,1.-exp(-d*d*.0000016)),1.);}`,
  })); m.position.set(x0, y, z0 - size / 2 * (z0 === null ? 0 : 1)); m.frustumCulled = false; g.add(m);
  return { mesh: m, update: t => { u.t.value = t; } };
}
export const trees = (g, n, place, c = '#2f6b34') => {
  const P = Array.from({ length: n }, () => [...place(), rnd(.7, 1.4)]), leaf = new THREE.MeshStandardMaterial({ color: c, roughness: .9 });
  instances(g, new THREE.CylinderGeometry(.16, .28, 2.4, 6), M.paint('#4a3728', 0, 1), n, (o, i) => { o.position.set(P[i][0], 1.1 * P[i][2], P[i][1]); o.scale.setScalar(P[i][2]); });
  for (const [y, r, h] of [[3, 2, 3.6], [5, 1.5, 3.2], [6.8, 1, 2.8]]) instances(g, new THREE.ConeGeometry(r, h, 9), leaf, n, (o, i) => { o.position.set(P[i][0], y * P[i][2], P[i][1]); o.rotation.y = i; o.scale.setScalar(P[i][2]); });
};
