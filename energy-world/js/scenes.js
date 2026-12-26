// The nine power stations. Each builder returns { steps, update } on a stage with its own sky and light.
import * as THREE from './three/three.module.min.js';
import { V, M, glass, tex, rep, rnd, lerp, mesh, box, cyl, curve, pipe, instances, struts, Flow, plume, rotor, generator, steamTrain, coolingTower, grid, city, sky, ground, ocean, trees } from './kit.js';

function stage(o) {
  const g = new THREE.Group(), ups = [], sun = (o.sun || V(-.6, .3, -.7)).normalize();
  const s = sky(g, { ...o, sun }); ups.push(s);
  const fogColor = new THREE.Color(o.horizon);
  const key = new THREE.DirectionalLight(o.keyColor || o.sunColor || '#ffe2b8', o.key ?? 3.2);
  key.position.copy(o.keyDir || V(-50, 70, 60)); key.castShadow = true; key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -85, right: 85, top: 85, bottom: -85, near: 1, far: 260 }); key.shadow.bias = -.0006; key.shadow.normalBias = .12;
  const rim = new THREE.DirectionalLight(o.sunColor || '#ffd9a0', o.rim ?? 2.4); rim.position.copy(sun).multiplyScalar(100);
  g.add(key, rim, new THREE.HemisphereLight(o.horizon, '#20180f', o.hemi ?? .6));
  const add = (...x) => { ups.push(...x); return x[0]; };
  return { g, ups, add, sky: s, fog: new THREE.FogExp2(fogColor, o.fog ?? .0021), steps: [], under: !!o.under,
    lamp(x, y, z, c, i = 300, d = 60) { const l = new THREE.PointLight(c, i, d, 1.8); l.position.set(x, y, z); g.add(l); return l; },
    update(t, dt) { for (const u of ups) u.update(t, dt); } };
}
const step = (title, text, at, cam, look) => ({ title, text, at: V(...at), cam: V(...cam), look: V(...look) });
const ELEC = '#8fe9ff', X = V(1, 0, 0);

/* ================= SOLAR ================= */
function solar() {
  const S = stage({ top: '#0b2a5c', horizon: '#e8a06a', sun: V(-.93, .2, .27), sunColor: '#ffd08a', sunSize: 2.2, stars: .3, key: 2.6, fog: .0017 }), { g } = S;
  ground(g, '#b98a5e', { hills: 34, flat: 170 });
  const pm = new THREE.MeshPhysicalMaterial({ map: rep(tex.panel, 5, 1), metalness: .35, roughness: .16, clearcoat: 1, clearcoatRoughness: .05 }), pos = [];
  for (let r = 0; r < 26; r++) for (let c = -7; c <= 7; c++) { const x = c * 24 + (r % 2) * 2, z = -12 - r * 11; if (Math.abs(c) > 0 || r > 0) pos.push([x, z]); }
  for (let c = -5; c <= 5; c++) if (Math.abs(c) > 1) pos.push([c * 24, 3], [c * 24, 15]); for (let c = -7; c <= -3; c++) pos.push([c * 24 + 6, 27], [c * 24 + 6, 39], [c * 24, 51]);
  const pg = new THREE.BoxGeometry(22, .22, 6.4), tilt = -.36;
  instances(g, pg, [M.steel, M.steel, pm, M.dark, M.steel, M.steel], pos.length, (o, i) => { o.position.set(pos[i][0], 4, pos[i][1]); o.rotation.x = -tilt; }).castShadow = true;
  instances(g, new THREE.CylinderGeometry(.22, .22, 4, 10), M.steel, pos.length * 2, (o, i) => o.position.set(pos[i >> 1][0] + (i % 2 ? 7 : -7), 2, pos[i >> 1][1]));
  // One cell, taken apart
  const cell = new THREE.Group(); cell.position.set(0, 8, 14); cell.rotation.set(.18, -.42, 0); g.add(cell);
  const lay = (y, h, mat) => box(cell, mat, 15, h, 10, 0, y, 0);
  lay(5.4, .3, new THREE.MeshPhysicalMaterial({ color: '#cfe9ff', transparent: true, opacity: .2, roughness: .02, metalness: 0, clearcoat: 1 }));
  lay(1.2, .9, new THREE.MeshPhysicalMaterial({ color: '#16409c', metalness: .4, roughness: .2, clearcoat: 1 }));
  lay(-1.2, 2.6, new THREE.MeshPhysicalMaterial({ color: '#0f2350', metalness: .4, roughness: .3, clearcoat: .6 }));
  lay(-3.6, .3, M.copper);
  const fingers = instances(cell, new THREE.BoxGeometry(.12, .12, 10), M.steel, 14, (o, i) => o.position.set(-6.8 + i * 1.05, 1.75, 0)); fingers.castShadow = false;
  for (const z of [-2.5, 2.5]) box(cell, M.steel, 15, .16, .4, 0, 1.85, z);
  const junction = new THREE.MeshBasicMaterial({ color: '#8fe9ff' }); lay(.42, .1, junction);
  for (let i = 0; i < 9; i++) { const x = rnd(-6, 6), z = rnd(-4, 4); S.add(new Flow(cell, curve([x - 15, 17, z + 5], [x, .5, z]), { n: 16, size: .5, speed: .5, c0: '#ffe08a', c1: '#fff3c4', spread: .05, k: 2.4 })); S.add(new Flow(cell, curve([x, .2, z], [x * .9, 1.1, z], [x + 1, 1.8, z > 0 ? 2.5 : -2.5], [7.6, 1.9, z > 0 ? 2.5 : -2.5]), { n: 10, size: .5, speed: .22, c0: ELEC, spread: .08, k: 2.2 })); }
  // inverter + cable
  const inv = new THREE.Group(); inv.position.set(27, 0, 20); g.add(inv);
  box(inv, M.white, 11, 5.4, 5, 0, 3.2, 0); box(inv, M.concrete, 13, .8, 7, 0, .2, 0); box(inv, M.dark, 3.4, 4, 4, 9, 2.4, 0);
  for (let i = 0; i < 9; i++) box(inv, M.black, .5, 3.4, .1, -3.8 + i * .95, 3.2, 2.55);
  const led = M.glow('#5dffb0', 3); box(inv, led, .3, .3, .1, 4.8, 5, 2.56);
  const c = curve([7.2, 9.6, 17], [12, 5, 19], [16, 1, 20], [21.5, 2.6, 20]); pipe(g, M.black, c, .16); S.add(new Flow(g, c, { n: 24, size: 1, speed: .3, c0: ELEC, spread: .15 }));
  // AC wave above the inverter
  const wv = new THREE.Line(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(300), 3)), new THREE.LineBasicMaterial({ color: new THREE.Color(ELEC).multiplyScalar(2) })); wv.frustumCulled = false; g.add(wv);
  S.add({ update(t) { junction.color.set('#8fe9ff').multiplyScalar(1.4 + Math.sin(t * 5) * .4); const p = wv.geometry.attributes.position; for (let i = 0; i < 100; i++) p.setXYZ(i, 21 + i * .13, 8.6 + (i < 30 ? 1.1 : Math.sin(i * .32 - t * 5) * 1.3), 22.6); p.needsUpdate = true; } });
  S.add(grid(g, V(36, 4, 18), V(.62, 0, -1), ELEC));
  S.steps = [
    step('Sunlight lands', 'Light leaves the Sun and reaches the panels about 8 minutes later. Rows are tilted to catch it, and on many farms motors turn them to follow it.', [-66, 5, 15], [-28, 20, 34], [-90, 3, 24]),
    step('Light frees electrons', 'Inside each cell, photons hit silicon and knock electrons loose. An electric field where two silicon layers meet pushes them all one way: a current.', [0, 9.2, 15], [-11, 17, 36], [0, 8.5, 14]),
    step('Inverter flips it to AC', 'Panels make steady direct current. The inverter switches it back and forth 50 or 60 times a second to match the grid.', [27, 6, 22], [21, 9, 41], [26, 5, 18]),
    step('Out to the grid', 'Output peaks at midday, so batteries increasingly soak up the surplus and release it after sunset.', [50, 20, -4], [6, 20, 58], [62, 12, -40]),
  ];
  S.home = [V(-24, 21, 56), V(6, 7, 0)]; return S;
}

/* ================= WIND ================= */
function wind() {
  const S = stage({ top: '#061330', horizon: '#6f8fb0', sun: V(-.8, .13, -.6), sunColor: '#ffb98a', sunSize: 1.6, stars: .8, key: 2.2, keyColor: '#cfe4ff', keyDir: V(50, 70, 70), fog: .0013 }), { g } = S;
  S.add(ocean(g, '#6f8fb0', { z0: null, size: 2200, deep: '#042636', sun: V(-.8, .13, -.6), sunColor: '#ffb98a' }));
  const L = 36, bg = new THREE.CylinderGeometry(1, 1, L, 14, 26); bg.translate(0, L / 2, 0);
  const p = bg.attributes.position;
  for (let i = 0; i < p.count; i++) { const u = p.getY(i) / L, ch = u < .08 ? 1 : lerp(2.5, .35, (u - .08) / .92), th = u < .08 ? 1 : lerp(.6, .06, Math.min(1, u * 1.1)), a = u < .05 ? 0 : lerp(.7, .05, u), x = p.getX(i) * ch + (u > .08 ? ch * .35 : 0), z = p.getZ(i) * th; p.setX(i, x * Math.cos(a) - z * Math.sin(a)); p.setZ(i, x * Math.sin(a) + z * Math.cos(a) + u * u * 1.8); }
  bg.computeVertexNormals();
  const H = 52, rotors = [];
  const far = []; for (let r = 0; r < 6; r++) for (let c = -5; c <= 5; c++) if (r || c) far.push([c * 95 + (r % 2) * 40, -r * 120 - Math.abs(c) * 12]);
  instances(g, new THREE.CylinderGeometry(1.3, 2.3, H, 20).translate(0, H / 2, 0), M.white, far.length, (o, i) => o.position.set(far[i][0], 0, far[i][1]));
  instances(g, new THREE.CylinderGeometry(2.9, 2.9, 6, 20), M.paint('#e8b63a', .1, .6), far.length, (o, i) => o.position.set(far[i][0], 1.5, far[i][1]));
  instances(g, new THREE.BoxGeometry(4, 4, 11), M.white, far.length, (o, i) => o.position.set(far[i][0], H + 1.2, far[i][1] - 1.5));
  const bl = instances(g, bg, M.white, far.length * 3, () => {}), O = new THREE.Object3D(); bl.castShadow = false;
  // hero
  cyl(g, M.white, 1.5, 2.5, H, 0, H / 2, 0); cyl(g, M.paint('#e8b63a', .1, .6), 3.1, 3.1, 7, 0, 1.6, 0); cyl(g, M.dark, 4.4, 4.4, .5, 0, 5.2, 0);
  const N = new THREE.Group(); N.position.set(0, H + 2.2, 0); g.add(N);
  mesh(N, new THREE.CapsuleGeometry(2.9, 9, 10, 40), glass('#bfe6ff', .9, .03), 0, .2, -3.2, Math.PI / 2); box(N, M.dark, 3.6, .5, 13, 0, -1.9, -3.2);
  const hub = new THREE.Group(); hub.position.z = 6; N.add(hub);
  mesh(hub, new THREE.SphereGeometry(2, 40, 24), M.white).scale.z = 1.4;
  for (let i = 0; i < 3; i++) mesh(hub, bg, M.white, 0, 0, 0, 0, 0, i * Math.PI * 2 / 3);
  mesh(hub, new THREE.CylinderGeometry(.5, .5, 8, 24), M.steel, 0, 0, -4, Math.PI / 2);
  // gearbox: one large wheel driving planets and a small fast shaft
  const gear = (r, n, par, x, y, z, mat = M.steel) => { const o = new THREE.Group(); o.position.set(x, y, z); par.add(o); mesh(o, new THREE.CylinderGeometry(r, r, .8, 48), mat, 0, 0, 0, Math.PI / 2); instances(o, new THREE.BoxGeometry(.24, .3, .8), mat, n, (d, i) => { const a = i / n * 6.2832; d.position.set(Math.cos(a) * (r + .1), Math.sin(a) * (r + .1), 0); d.rotation.z = a + Math.PI / 2; }); return o; };
  const g1 = gear(1.45, 32, N, 0, 0, -1), g2 = gear(.45, 10, N, 0, 2.05, -1, M.copper), g3 = gear(.85, 19, N, 0, 2.05, -2.4, M.copper), g4 = gear(.4, 9, N, 0, .66, -2.4);
  mesh(N, new THREE.CylinderGeometry(.14, .14, 2.4, 12), M.steel, 0, 2.05, -1.7, Math.PI / 2);
  const gen = S.add(generator(N, 0, .3, -7.2, 4.4, 1.8, 'z'));
  S.lamp(3, H + 6, 6, '#bfe6ff', 260, 40);
  S.add({ update(t, dt) {
    hub.rotation.z -= dt * .95; g1.rotation.z -= dt * .95; g2.rotation.z += dt * 3; g3.rotation.z += dt * 3; g4.rotation.z -= dt * 6.4;
    for (let i = 0; i < far.length; i++) for (let k = 0; k < 3; k++) { O.position.set(far[i][0], H + 1.8, far[i][1] + 5); O.rotation.z = -t * (.8 + (i % 5) * .05) + i + k * 2.0944; O.updateMatrix(); bl.setMatrixAt(i * 3 + k, O.matrix); } bl.instanceMatrix.needsUpdate = true;
  } });
  for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283, r = 12 + (i % 4) * 8, x = Math.cos(a) * r, y = H + 2 + Math.sin(a) * r; S.add(new Flow(g, curve([x * .86, H + (y - H) * .86, 95], [x * .94, H + (y - H) * .94, 40], [x, y, 6], [x * 1.2, H + (y - H) * 1.2, -40], [x * 1.25, H + (y - H) * 1.25, -110]), { n: 260, size: .36, speed: .16, c0: '#d8f6ff', c1: '#4f8fb8', spread: u => u > .5 ? 1.2 + (u - .5) * 8 : .22, k: .9 })); }
  const down = curve([0, H, -7], [0, H - 3, -1], [0, 24, 0], [0, 3, 0], [8, -1, 3], [90, -1.5, -60], [330, -1, -420]);
  S.add(new Flow(g, down, { n: 130, size: 1.6, speed: .05, c0: ELEC, spread: .3, k: 2.2 }));
  city(g, 330, -560, 260, 110);
  S.steps = [
    step('Wind meets the blades', 'A blade works like an aircraft wing: air moving past it creates lift, and lift turns the rotor. Double the wind speed carries eight times the power.', [0, H + 24, 7], [-46, 48, 78], [0, H + 2, 0]),
    step('Gears speed it up', 'The rotor makes only about 10 turns a minute. A gearbox steps that up to a speed a generator can use. Some designs skip the gears for a larger generator.', [0, H + 4.6, -1], [-13, H + 8, -5], [0, H + 2.6, -1.6]),
    step('Generator', 'Magnets spin past copper coils and push electrons along the wire. Almost every power station ends in this same machine.', [0, H + 3.4, -8], [-12, H + 6, -13], [0, H + 2.4, -6]),
    step('Cable to shore', 'Power runs down the tower and under the seabed to land. When the wind drops, other sources or stored energy fill in.', [2, 5, 2], [-34, 16, 48], [44, 14, -50]),
  ];
  S.home = [V(-52, 34, 92), V(2, 38, 0)]; return S;
}

/* ================= HYDRO ================= */
function hydro() {
  const S = stage({ top: '#0c2c58', horizon: '#9dbcd2', sun: V(.6, .3, -.75), sunColor: '#fff0d0', stars: .1, key: 3, keyDir: V(-30, 70, 80), fog: .0024, under: true }), { g } = S;
  // valley walls
  const hill = (x, z, r, h, c) => { const geo = new THREE.ConeGeometry(r, h, 40, 14, true), p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const k = 1 + .16 * Math.sin(p.getX(i) * .11 + p.getY(i) * .13) + .1 * Math.sin(p.getZ(i) * .23 + x); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); } geo.computeVertexNormals(); mesh(g, geo, new THREE.MeshStandardMaterial({ color: c, roughness: 1, map: rep(tex.noise, 7, 3) }), x, h / 2 - 8, z); };
  [[-110, -130, 85, 110, '#5d6b58'], [-10, -165, 90, 135, '#66705f'], [90, -140, 80, 100, '#5a6a56'], [190, -170, 100, 140, '#66705f'], [-220, -190, 120, 150, '#5f6b62'], [30, -270, 130, 210, '#7b828a']].forEach(a => hill(...a));
  ground(g, '#59684a', { cut: 60, hills: 10, flat: 200 });
  // dam section, extruded along the valley
  const sh = new THREE.Shape([[-9, 0], [-7, 36], [-1, 36], [1, 29], [24, 0]].map(a => new THREE.Vector2(...a)));
  const hole = new THREE.Path([[-8.35, 13.6], [-8.15, 17.6], [2, 16.4], [18.5, 4.6], [19.4, 2.2], [16, 2.2], [1, 12.6]].map(a => new THREE.Vector2(...a))); sh.holes.push(hole);
  mesh(g, new THREE.ExtrudeGeometry(sh, { depth: 9, bevelEnabled: false }), M.concrete, 0, 0, -9);
  const sh2 = new THREE.Shape(sh.getPoints()); mesh(g, new THREE.ExtrudeGeometry(sh2, { depth: 70, bevelEnabled: false }), M.concrete, 0, 0, -79.05);
  box(g, M.dark, 7, .5, 79, -4, 36.2, -39.5); instances(g, new THREE.CylinderGeometry(.09, .09, 1.5, 6), M.steel, 40, (o, i) => o.position.set(-7 + (i % 2) * 6, 37, -1 - (i >> 1) * 4));
  // reservoir: surface and a glassy cut face
  S.add(ocean(g, '#9dbcd2', { y: 32, z0: 0, size: 130, w: 150, x0: -83, deep: '#0a4d70', sun: V(.6, .3, -.75), sunColor: '#fff0d0' }));
  const wm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { t: { value: 0 }, nz: { value: tex.noise } }, vertexShader: `varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: `uniform float t;uniform sampler2D nz;varying vec3 w;void main(){float y=w.y/32.;float n=texture2D(nz,vec2(w.x*.012+t*.01,w.y*.02)).r,c=texture2D(nz,vec2(w.x*.03-t*.02,w.y*.004+t*.01)).r;vec3 k=mix(vec3(.004,.05,.13),vec3(.04,.36,.55),y*y)*(.65+.6*n)+pow(c,5.)*y*vec3(.25,.6,.7);gl_FragColor=vec4(k+smoothstep(.975,1.,y)*.5,.97);}` });
  const face = mesh(g, new THREE.PlaneGeometry(150, 32), wm, -83.2, 16, .05); S.add({ update: t => { wm.uniforms.t.value = t; } });
  const river = S.add(ocean(g, '#9dbcd2', { y: 1.4, z0: 0, size: 60, w: 260, x0: 164, deep: '#0a4d70', sun: V(.6, .3, -.75) }));
  // penstock
  const pen = curve([-22, 18, 1], [-9, 15.6, 1], [0, 14.4, 1], [9, 8.6, 1], [18, 3.2, 1], [25, 2.2, 1]);
  pipe(g, glass('#8fd0ff', .9, .05), pen, 2);
  S.add(new Flow(g, pen, { n: 700, size: .55, speed: .22, c0: '#1f7dff', c1: '#9fe6ff', spread: u => u < .14 ? 7 - u * 36 : 1.75, swirl: 5, k: 1.1 }));
  for (let i = 0; i < 8; i++) box(g, M.steel, .2, 6, .3, -9.4, 15.6, -2.4 + i * .8);
  // power house
  const P = V(31, 0, 0); box(g, M.concrete, 20, 1, 24, P.x, 6.6, -12.5); box(g, M.white, 20, .6, 24, P.x, 24, -12.5); box(g, M.paint('#8c99a6', .3, .6), 20, 17, .6, P.x, 15.5, -24.4);
  for (const x of [21.4, 40.6]) box(g, M.steel, .8, 17, 1, x, 15.5, -1); mesh(g, new THREE.PlaneGeometry(19, 16.6), glass('#bfe6ff', .6), P.x, 15.4, -.5);
  box(g, M.paint('#f0b030', .2, .5), 19, 1.2, 1.6, P.x, 21.6, -9);
  // spiral casing + Francis runner + generator
  const spiral = curve(...Array.from({ length: 22 }, (_, i) => { const a = -i / 21 * 5.9 + 1.57, r = 5.4 - i * .06; return [P.x + Math.cos(a) * r - (i ? 0 : 1), 2.2, 1 + (Math.sin(a) - 1) * r + r * .0]; }));
  const cz = 1 - 5.2; pipe(g, glass('#8fd0ff', .9, .05), spiral, 1.5); S.add(new Flow(g, spiral, { n: 360, size: .5, speed: .5, c0: '#9fe6ff', c1: '#5fb4ff', spread: 1.2, k: 1.1 }));
  const run = new THREE.Group(); run.position.set(P.x, 2, cz); g.add(run);
  mesh(run, new THREE.CylinderGeometry(3.3, 3.3, .4, 48), M.copper, 0, 1.1, 0); mesh(run, new THREE.TorusGeometry(2.8, .25, 12, 48), M.copper, 0, -1.3, 0, Math.PI / 2);
  instances(run, new THREE.BoxGeometry(2, 2.4, .14), M.copper, 15, (o, i) => { const a = i / 15 * 6.283; o.position.set(Math.cos(a) * 2.4, 0, Math.sin(a) * 2.4); o.rotation.y = -a + .85; });
  mesh(run, new THREE.CylinderGeometry(.6, .6, 14, 24), M.steel, 0, 6, 0);
  const gen = S.add(generator(g, P.x, 11.6, cz, 4.4, 4.2, 'y')); S.add({ update: (t, dt) => { run.rotation.y += dt * 4; } });
  const draft = curve([P.x, 1, cz], [P.x, -4, cz], [P.x + 5, -5.6, cz + 2], [P.x + 16, 0, cz + 2], [P.x + 60, 1.6, cz - 6]); pipe(g, glass('#8fd0ff', .5, .02), curve([P.x, 0, cz], [P.x, -4, cz], [P.x + 5, -5.6, cz + 2], [P.x + 15, -.6, cz + 2]), 2.4);
  S.add(new Flow(g, draft, { n: 340, size: .6, speed: .16, c0: '#5fb4ff', c1: '#cfeeff', spread: u => 1.6 + u * 5, k: .9 }));
  // spillway behind
  S.add(plume(g, [32, 0, -62], { n: 90, h: 16, r0: 8, r1: 16, drift: 14, size: 15, alpha: .28, speed: .14, color: '#f2f8ff' }));
  for (let i = 0; i < 5; i++) S.add(new Flow(g, curve([-6, 33, -46 - i * 6], [1, 30, -46 - i * 6], [12, 15.6, -46 - i * 6], [25, 1, -46 - i * 6], [40, 1.4, -46 - i * 6]), { n: 260, size: 1.6, speed: .34, c0: '#cfe8ff', c1: '#fff', spread: 2.6, k: .42 }));
  S.lamp(P.x, 18, 4, '#ffe2b0', 420, 50); S.lamp(P.x, 5, 8, '#8fd0ff', 220, 30);
  S.add(grid(g, V(40, 22, -14), V(1, 0, -.55), ELEC));
  trees(g, 260, () => { const x = rnd(50, 260); return [x, rnd(-120, -64)]; }, '#3d5a3a');
  S.steps = [
    step('Water stored high', 'Rain and snowmelt fill the reservoir. The higher the water sits above the turbine, the more energy each litre carries.', [-36, 26, .5], [-46, 40, 64], [-26, 18, -6]),
    step('Down the penstock', 'Gates open and water rushes down a steel tunnel through the dam, gaining speed and pressure all the way.', [4, 12.4, 2], [-2, 18, 34], [4, 11, 0]),
    step('Through the turbine', 'A spiral casing wraps water around the runner. Its curved blades take up to about 90% of the energy, better than almost any other machine.', [31, 3.4, 0], [20, 10, 24], [31, 4, -3]),
    step('Generator', 'The shaft carries the spin up to the generator. Output can change within minutes, which makes dams good at balancing wind and solar.', [31, 13.6, 0], [44, 18, 24], [31, 11, -4]),
    step('Back to the river', 'The same water flows on downstream. Damming a river still changes it, flooding land and blocking fish and silt.', [62, 2.4, -4], [84, 16, 46], [44, 6, -16]),
  ];
  S.home = [V(4, 34, 88), V(4, 13, -4)]; return S;
}

/* ================= NUCLEAR ================= */
function nuclear() {
  const S = stage({ top: '#04101f', horizon: '#3d6f74', sun: V(.7, .1, -.7), sunColor: '#a8ffe0', sunSize: .6, stars: 1.2, key: 2, keyColor: '#d6f0ff', fog: .0022, rim: 1.6 }), { g } = S;
  ground(g, '#4b5a58', { flat: 190 }); box(g, M.floor, 110, .5, 60, 0, .1, 0);
  const cx = -30, shell = new THREE.MeshStandardMaterial({ color: '#cfd4d6', roughness: .7, side: THREE.DoubleSide });
  // containment: back half concrete, front half see-through
  mesh(g, new THREE.CylinderGeometry(15, 15, 20, 64, 1, true, Math.PI / 2, Math.PI), shell, cx, 10, 0); mesh(g, new THREE.SphereGeometry(15, 64, 24, Math.PI, Math.PI, 0, Math.PI / 2), shell, cx, 20, 0);
  mesh(g, new THREE.CylinderGeometry(15.1, 15.1, 20, 64, 1, true), glass('#a8ffe0', .55, .012), cx, 10, 0); mesh(g, new THREE.SphereGeometry(15.1, 64, 32, 0, 6.3, 0, Math.PI / 2), glass('#a8ffe0', .55, .012), cx, 20, 0);
  cyl(g, M.dark, 14.6, 14.6, .6, cx, .5, 0, 64);
  // reactor vessel
  const rx = cx - 5; mesh(g, new THREE.CapsuleGeometry(3.6, 8, 16, 48), glass('#d9fff0', .9, .03), rx, 8.6, 1); 
  mesh(g, new THREE.CylinderGeometry(3.7, 3.7, 9, 48, 1, true, Math.PI / 2, Math.PI), M.steel, rx, 8.6, 1).material = Object.assign(M.steel.clone(), { side: THREE.DoubleSide });
  mesh(g, new THREE.TorusGeometry(3.75, .35, 12, 60), M.steel, rx, 13, 1, Math.PI / 2);
  const rod = new THREE.MeshStandardMaterial({ color: '#0a2a3a', emissive: '#27b8ff', emissiveIntensity: 1.2, roughness: .3 }), rods = []; for (let x = -6; x <= 6; x++) for (let z = -6; z <= 6; z++) if (Math.hypot(x, z) < 6.3) rods.push([x * .42, z * .42]);
  instances(g, new THREE.CylinderGeometry(.12, .12, 6, 8), rod, rods.length, (o, i) => o.position.set(rx + rods[i][0], 7.4, 1 + rods[i][1]));
  const ctl = new THREE.Group(); g.add(ctl); instances(ctl, new THREE.CylinderGeometry(.09, .09, 8, 8), M.steel, 21, (o, i) => o.position.set(rx + (i % 5 - 2) * 1.05, 14.6, 1 + ((i / 5 | 0) - 2) * 1.05));
  const core = S.lamp(rx, 7.4, 4, '#3cc4ff', 200, 40);
  S.add({ update(t) { rod.emissiveIntensity = 1.2 + Math.sin(t * 2) * .25; core.intensity = 190 + Math.sin(t * 2) * 40; ctl.position.y = Math.sin(t * .4) * .8; } });
  // steam generator + primary loop
  const sx = cx + 7; mesh(g, new THREE.CapsuleGeometry(2.8, 11, 16, 40), glass('#ffe2c4', .7, .025), sx, 11.6, 1); instances(g, new THREE.CylinderGeometry(.1, .1, 8, 6), M.copper, 60, (o, i) => { const a = i * 2.4, r = .28 * Math.sqrt(i); o.position.set(sx + Math.cos(a) * r, 9.6, 1 + Math.sin(a) * r); });
  const hot = curve([rx + 2.6, 11.4, 1.6], [rx + 5, 11.4, 2.2], [sx - 4, 5, 2.2], [sx, 4.6, 1.6], [sx, 13.6, 1]), cold = curve([sx + .6, 13, .6], [sx + 1, 5, 0], [sx - 1, 2.6, -1.4], [rx + 4, 2.8, -1.4], [rx + 2.4, 5, 0], [rx, 4.2, 1], [rx, 11, 1]);
  pipe(g, glass('#ff9a6a', .9), curve([rx + 3.4, 11.4, 1.7], [rx + 5, 11.4, 2.2], [sx - 4, 5, 2.2], [sx, 4.6, 1.6]), .8); pipe(g, glass('#6ab8ff', .9), curve([sx + .6, 5, .4], [sx - 1, 2.6, -1.4], [rx + 4, 2.8, -1.4], [rx + 2.4, 4.6, 0]), .8);
  S.add(new Flow(g, hot, { n: 260, size: .5, speed: .2, c0: '#ff6a3a', c1: '#ffb27a', spread: .65 }), new Flow(g, cold, { n: 260, size: .5, speed: .18, c0: '#4a9cff', c1: '#7fd8ff', spread: .7 }));
  // neutrons
  for (let i = 0; i < 10; i++) S.add(new Flow(g, curve([rx, 7.4, 1], [rx + rnd(-2, 2), rnd(5, 10), 1 + rnd(-2, 2)], [rx + rnd(-3, 3), rnd(4, 11), 1 + rnd(-3, 3)]), { n: 8, size: .5, speed: .5, c0: '#fff', c1: '#8fe9ff', spread: .3, k: 2.4 }));
  const T = S.add(steamTrain(g, 20, 8, 4, .95));
  const st = curve([sx, 18.6, 1], [sx + 1, 20.6, 1], [sx + 8, 20.6, 2], [sx + 16, 15, 4], [2.4, 10, 4], [4.8, 8, 4]); pipe(g, glass('#ffe9d0', .8), st, 1); S.add(new Flow(g, st, { n: 260, size: .55, speed: .2, c0: '#fff0dc', spread: .8, k: .9 }));
  const ret = curve([24, 3.4, 9], [16, 2, 15], [-6, 2, 14], [sx + 3, 4, 6], [sx, 6.4, 1]); pipe(g, glass('#6ab8ff', .8), ret, .7); S.add(new Flow(g, ret, { n: 200, size: .5, speed: .12, c0: '#4a9cff', spread: .5 }));
  S.add(coolingTower(g, 22, -58), coolingTower(g, 72, -78)); S.add(grid(g, V(38, 8, 4), V(1, 0, -.35), ELEC));
  S.lamp(14, 18, 14, '#fff0dc', 380, 60);
  S.steps = [
    step('Atoms split in the core', 'A neutron hits a uranium-235 atom, which splits and releases heat plus more neutrons to split the next. Control rods absorb neutrons to slow the reaction or stop it.', [rx, 8, 4], [rx - 6, 14, 27], [rx + 2, 8.4, 0]),
    step('Hot water, held under pressure', 'In the most common design, water leaves the core at about 325 °C. Pressure of around 155 atmospheres keeps it from boiling.', [cx + 1, 9, 2.6], [cx + 2, 12, 30], [cx + 1, 8.6, 0]),
    step('Steam generator', 'That water heats a separate loop through thousands of thin tubes. The second loop boils, so the steam that leaves the building never touched the fuel.', [sx, 14, 3], [sx + 13, 17, 26], [sx + 1, 12, 0]),
    step('Turbine and generator', 'Steam expands through rows of blades and spins the shaft at 1,500 to 3,600 turns a minute.', [20, 12, 4], [8, 19, 36], [20, 7.4, 3]),
    step('Cooling tower', 'The white cloud is water vapour, not smoke. The tower sheds leftover heat so steam can turn back to water and go round again.', [22, 40, -44], [-26, 22, 66], [26, 26, -50]),
  ];
  S.home = [V(-24, 24, 66), V(0, 13, -4)]; return S;
}

/* ================= COAL ================= */
function coal() {
  const S = stage({ top: '#170f16', horizon: '#8a5138', sun: V(-.75, .09, -.6), sunColor: '#ff9a55', sunSize: 3, stars: .3, key: 2, keyColor: '#ffe0c4', fog: .0032 }), { g } = S;
  ground(g, '#4a4039', { flat: 170 }); box(g, M.floor, 104, .5, 60, 2, .1, 0);
  // coal yard
  const cm = new THREE.MeshStandardMaterial({ color: '#15151a', roughness: .5, metalness: .3, flatShading: true });
  for (const [x, z, r, h] of [[-64, 8, 15, 11], [-84, 0, 17, 13], [-70, -20, 14, 10]]) { const c = new THREE.ConeGeometry(r, h, 40, 16), p = c.attributes.position; for (let i = 0; i < p.count; i++) if (p.getY(i) > -h / 2 + .1) { p.setX(i, p.getX(i) + rnd(-.8, .8)); p.setY(i, p.getY(i) + rnd(-.5, .5)); p.setZ(i, p.getZ(i) + rnd(-.8, .8)); } mesh(g, c, cm, x, h / 2, z); }
  // conveyor
  const a = V(-60, 5, 8), b = V(-31, 24, 4), bm = M.black, list = []; list.push([a, b, 2.4]); struts(g, list, bm).scale.set(1, 1, 1);
  const fr = []; for (let i = 0; i < 9; i++) { const q = a.clone().lerp(b, i / 9), r = a.clone().lerp(b, (i + 1) / 9), u = V(0, 2.4, 0); for (const z of [-1.5, 1.5]) { const k = V(0, 0, z); fr.push([q.clone().add(k), r.clone().add(k), .25], [q.clone().add(k).add(u), r.clone().add(k).add(u), .25], [q.clone().add(k), r.clone().add(k).add(u), .16]); } if (i % 3 === 1) fr.push([V(q.x, 0, q.z - 2), V(q.x, q.y, q.z - 1.4), .5], [V(q.x, 0, q.z + 2), V(q.x, q.y, q.z + 1.4), .5]); } struts(g, fr);
  const lumps = instances(g, new THREE.DodecahedronGeometry(.62), cm, 60, () => {}), O = new THREE.Object3D(); S.add({ update(t) { for (let i = 0; i < 60; i++) { O.position.lerpVectors(a, b, (i / 60 + t * .06) % 1); O.position.y += 1.6; O.position.z += (i % 3 - 1) * .6; O.rotation.set(i, i * 2, 0); O.updateMatrix(); lumps.setMatrixAt(i, O.matrix); } lumps.instanceMatrix.needsUpdate = true; } });
  // pulveriser + burners
  cyl(g, M.dark, 2.4, 2.8, 5, -35, 3, 9); cyl(g, M.steel, .8, 2.4, 3, -35, 7, 9); pipe(g, M.steel, curve([-31, 23, 4], [-33, 18, 6], [-35, 13, 9], [-35, 8, 9]), .6);
  const feed = curve([-35, 6, 9], [-31, 8, 11], [-26, 8, 8], [-22, 8, 2]); pipe(g, glass('#ffb27a', .7), feed, .8); S.add(new Flow(g, feed, { n: 160, size: .45, speed: .3, c0: '#8a7a70', c1: '#ffb060', spread: .6, k: .9 }));
  // boiler
  const bx = -20, W = 14, H = 32; box(g, glass('#ffc79a', .6, .02), W, H, 13, bx, H / 2 + 1, 0); box(g, M.dark, W, H, .5, bx, H / 2 + 1, -6.8);
  const ed = []; for (const x of [-1, 1]) for (const z of [-1, 1]) ed.push([V(bx + x * W / 2, 0, z * 6.7), V(bx + x * W / 2, H + 4, z * 6.7), .8]); for (let k = 0; k < 5; k++) { const y = 1 + k * 8.4; for (const z of [-1, 1]) ed.push([V(bx - W / 2, y, z * 6.7), V(bx + W / 2, y, z * 6.7), .4]); for (const x of [-1, 1]) ed.push([V(bx + x * W / 2, y, -6.7), V(bx + x * W / 2, y, 6.7), .4]); } struts(g, ed);
  const tube = new THREE.MeshStandardMaterial({ color: '#8a5a44', metalness: .8, roughness: .4, emissive: '#ff4a10', emissiveIntensity: .35 }); instances(g, new THREE.CylinderGeometry(.22, .22, H - 2, 8), tube, 30, (o, i) => o.position.set(bx - 6.6 + i * .455, H / 2 + 1, -6)); 
  for (let k = 0; k < 5; k++) { const p = []; for (let i = 0; i < 9; i++) p.push([bx + (i % 2 ? 5.6 : -5.6), 23 + i * .85, -4 + k * 2]); pipe(g, tube, curve(...p), .24, 200); }
  S.add(plume(g, [bx, 5, 0], { n: 170, h: 23, r0: 4.6, r1: 3, drift: 0, speed: .5, size: 9, color: '#ffb040', color2: '#ff2a05', alpha: .32, fire: true }), plume(g, [bx, 4, 0], { n: 60, h: 13, r0: 3, r1: 1.5, drift: 0, speed: .7, size: 7, color: '#fff0b0', color2: '#ff8020', alpha: .3, fire: true }));
  const fire = S.lamp(bx, 11, 3, '#ff7a2a', 1100, 70); S.add({ update(t) { fire.intensity = 1050 + Math.sin(t * 13) * 110 + Math.sin(t * 29) * 90; } });
  const T = S.add(steamTrain(g, 21, 8, 4, .95));
  const st = curve([bx + 3, 31, 0], [bx + 9, 34, 0], [-6, 30, 2], [-1, 18, 4], [2, 10, 4], [5.8, 8, 4]); pipe(g, glass('#ffe9d0', .8), st, .9); S.add(new Flow(g, st, { n: 280, size: .55, speed: .2, c0: '#ffd9b0', c1: '#fff', spread: .7, k: .9 }));
  const ret = curve([25, 3.4, 9], [14, 2, 14], [-6, 2, 13], [bx + 8, 3, 6], [bx + 5, 6, -5]); pipe(g, glass('#6ab8ff', .8), ret, .6); S.add(new Flow(g, ret, { n: 180, size: .5, speed: .13, c0: '#4a9cff', spread: .4 }));
  // filter + stack
  const px = -24; box(g, M.paint('#77706a', .4, .7), 12, 12, 12, px, 8, -24); pipe(g, M.dark, curve([bx, 30, -7], [px, 28, -14], [px, 16, -20], [px, 13, -24]), 1.8); cyl(g, M.concrete, 2.4, 4, 66, px - 4, 33, -46); for (const y of [50, 57, 64]) cyl(g, M.paint('#b03a24', 0, .8), 2.75 - (y - 50) * .02, 2.85 - (y - 50) * .02, 3, px - 4, y, -46);
  S.add(plume(g, [px - 4, 64, -46], { n: 130, h: 46, r0: 1.6, r1: 17, drift: 95, size: 28, alpha: .3, speed: .045, color: '#8f8680', color2: '#4c4442' })); S.add(coolingTower(g, 40, -66), coolingTower(g, 88, -74)); S.add(grid(g, V(39, 8, 4), V(1, 0, -.3), ELEC));
  S.lamp(16, 18, 16, '#ffe0c0', 380, 60);
  S.steps = [
    step('Coal arrives', 'A large plant can burn over 10,000 tonnes a day. Conveyors run day and night to keep it fed.', [-62, 13, 8], [-66, 19, 48], [-54, 8, 2]),
    step('Ground to dust, then burned', 'Mills crush coal as fine as face powder and blow it into the furnace, where it burns in mid-air at around 1,400 °C.', [bx, 14, 6], [bx - 6, 15, 36], [bx, 13, 0]),
    step('Water boils in the walls', 'Kilometres of tube line the furnace. Water inside turns to steam at 540 to 600 °C, under enormous pressure.', [bx, 28, 5], [bx + 14, 34, 30], [bx, 25, 0]),
    step('Turbine and generator', 'Steam spins the turbine. Only about 35 to 45% of the coal’s energy becomes electricity, and most of the rest leaves as heat.', [21, 12, 4], [8, 19, 36], [20, 7.4, 3]),
    step('What leaves the stack', 'Filters catch most ash and sulphur. Carbon dioxide passes straight through, making coal the most carbon-heavy way to make power.', [px - 4, 66, -46], [-64, 42, 52], [-14, 42, -44]),
  ];
  S.home = [V(-26, 26, 70), V(-2, 16, -4)]; return S;
}

/* ================= GAS ================= */
function gas() {
  const S = stage({ top: '#0a0820', horizon: '#6a5590', sun: V(.75, .1, -.65), sunColor: '#ffb4d0', sunSize: 1.2, stars: 1.1, key: 2.3, keyColor: '#e6e0ff', fog: .0024 }), { g } = S;
  ground(g, '#48445a', { flat: 180 }); box(g, M.floor, 120, .5, 62, 4, .1, -4);
  const y = 9, T = new THREE.Group(); T.position.set(-8, y, 6); g.add(T);
  const rows = []; for (let i = 0; i < 13; i++) { const u = i / 12; rows.push([-14 + i * 1.08, lerp(1.5, 2.9, u), lerp(3.1, .75, u), 30]); }
  const cold = rotor(T, rows, M.steel, .7, .7);
  const hotM = new THREE.MeshStandardMaterial({ color: '#c98a62', metalness: .9, roughness: .35, emissive: '#ff5a18', emissiveIntensity: .7 });
  const hotR = rotor(T, [0, 1, 2, 3].map(i => [8 + i * 2, 2.7 - i * .1, 1.2 + i * .8, 40]), hotM, .7, 1);
  const half = (r1, r2, l, x, m = new THREE.MeshStandardMaterial({ color: '#6b6f80', metalness: .85, roughness: .35, side: THREE.DoubleSide })) => { mesh(T, new THREE.CylinderGeometry(r2, r1, l, 64, 1, true, Math.PI, Math.PI), m, x, 0, 0, Math.PI + .75, 0, -Math.PI / 2); mesh(T, new THREE.CylinderGeometry(r2 + .04, r1 + .04, l, 64, 8, true), glass('#d9ccff', .65, .015), x, 0, 0, 0, 0, -Math.PI / 2); for (const e of [-1, 1]) mesh(T, new THREE.TorusGeometry((e < 0 ? r1 : r2) + .15, .2, 10, 72), M.steel, x + e * l / 2, 0, 0, 0, Math.PI / 2); };
  half(5.8, 4.8, 3, -16.8); half(4.8, 4, 14, -8.2); half(5.2, 5.2, 7, 2.9); half(4.2, 6, 9, 11.2);
  mesh(T, new THREE.SphereGeometry(1.5, 32, 20), M.steel, -15.2, 0, 0).scale.x = 1.5;
  // combustor cans
  const canM = new THREE.MeshStandardMaterial({ color: '#7a7480', metalness: .8, roughness: .4 }), flame = M.glow('#ff9a3c', 3.2), n = 12;
  instances(T, new THREE.CylinderGeometry(.85, .85, 3.4, 20), canM, n, (o, i) => { const a = i / n * 6.283; o.position.set(1.3, Math.cos(a) * 5.4, Math.sin(a) * 5.4); o.rotation.set(a, 0, Math.PI / 2 - .32, 'XYZ'); });
  instances(T, new THREE.CapsuleGeometry(.42, 2.2, 6, 12), flame, n, (o, i) => { const a = i / n * 6.283; o.position.set(4.2, Math.cos(a) * 3.9, Math.sin(a) * 3.9); o.rotation.set(a, 0, Math.PI / 2 - .3, 'XYZ'); });
  mesh(T, new THREE.TorusGeometry(6.8, .28, 12, 80), M.paint('#e3b23c', .4, .4), .4, 0, 0, 0, Math.PI / 2);
  const cl = S.lamp(-4, y + 2, 11, '#ff8a3a', 380, 40); S.add({ update(t, dt) { cold.rotation.x += dt * 7; hotR.rotation.x += dt * 7; flame.color.set('#ff9a3c').multiplyScalar(2.8 + Math.sin(t * 31) * .5); cl.intensity = 360 + Math.sin(t * 23) * 60; } });
  S.add(new Flow(T, curve([-34, 0, 0], [-22, 0, 0], [-15, 0, 0], [-7, 0, 0], [0, 0, 0]), { n: 620, size: .45, speed: .26, c0: '#7fb0ff', c1: '#ffd0a0', spread: u => u < .3 ? 9 - u * 15 : lerp(4.5, 3.4, (u - .3) / .7), swirl: 7, k: .9 }), new Flow(T, curve([3, 0, 0], [8, 0, 0], [15, 0, 0], [24, 0, 0], [30, 1, 0]), { n: 620, size: .55, speed: .4, c0: '#ffb040', c1: '#ff4a28', spread: u => 3.4 + u * 1.6, swirl: 5, k: 1 }));
  for (const x of [-12, 0, 12]) box(g, M.dark, 1.6, 4.6, 8, x - 8, 2.4, 6);
  // gas supply
  const gp = curve([-90, 2.4, 26], [-40, 2.4, 26], [-16, 2.4, 24], [-9, 3, 17], [-7.6, 6, 13.4], [-7.6, 9, 12.8]); pipe(g, M.paint('#e3b23c', .4, .4), curve([-90, 2.4, 26], [-40, 2.4, 26], [-33, 2.4, 26]), 1.1); pipe(g, glass('#d6baff', .9, .05), gp, 1.05); S.add(new Flow(g, gp, { n: 320, size: .6, speed: .12, c0: '#b48cff', spread: .8, k: 1.6 })); instances(g, new THREE.BoxGeometry(1, 2, 2.6), M.concrete, 9, (o, i) => o.position.set(-86 + i * 8, 1, 26));
  const gen = S.add(generator(g, -36, y, 6, 9, 3.4)); 
  // heat-recovery boiler
  const hx = 34; mesh(g, new THREE.CylinderGeometry(9.6, 8.4, 10, 4, 1, true), glass('#ffb89a', .5), 21, y + 2, 6, 0, 0, -Math.PI / 2); box(g, glass('#ffc4a8', .55, .02), 18, 20, 13, hx, 11, 6); box(g, M.dark, 18, 20, .5, hx, 11, -.8); const ht = new THREE.MeshStandardMaterial({ color: '#a8765c', metalness: .8, roughness: .4, emissive: '#ff5a20', emissiveIntensity: .3 });
  instances(g, new THREE.CylinderGeometry(.2, .2, 18, 8), ht, 84, (o, i) => o.position.set(hx - 7 + (i / 7 | 0) * 1.2, 11, 1 + (i % 7) * 1.65)); cyl(g, M.paint('#8c8a98', .5, .5), 2.6, 2.8, 34, hx + 12.4, 17, 4); box(g, M.dark, 4, 7, 6, hx + 10, 12, 4);
  S.add(new Flow(g, curve([24, 11, 6], [34, 11, 6], [43, 12, 5], [46.4, 17, 4], [46.4, 34, 4]), { n: 420, size: .7, speed: .16, c0: '#ff5a30', c1: '#8a7a90', spread: u => u < .45 ? 6 : 2, k: .7 }), plume(g, [hx + 12.4, 33, 4], { n: 60, h: 26, r0: 1.6, r1: 9, drift: 22, size: 15, alpha: .1, speed: .06 }));
  const ST = S.add(steamTrain(g, 4, 7.4, -20, .8)); const sp = curve([hx - 2, 20.6, 0], [hx - 2, 24, -6], [14, 23, -20], [-9, 20, -20], [-13, 11, -20], [-9.4, 7.4, -20]); pipe(g, glass('#ffe9d0', .8), sp, .8); S.add(new Flow(g, sp, { n: 260, size: .55, speed: .16, c0: '#ffe0c0', spread: .6, k: .9 }));
  S.add(grid(g, V(-41, 9, 6), V(-.72, 0, -1), ELEC)); S.lamp(-18, 20, 20, '#e6e0ff', 420, 60);
  S.steps = [
    step('Gas arrives by pipe', 'Mostly methane, drawn from wells and pushed through pipelines, or shipped as a super-cold liquid and warmed back into gas.', [-32, 4, 26], [-40, 12, 54], [-26, 5, 16]),
    step('Air is squeezed', 'Rows of spinning blades pack air to about 20 times normal pressure, so the fuel burns hard and hot.', [-17, 14, 8], [-34, 15, 27], [-15, 9, 6]),
    step('Fire drives the turbine', 'Gas burns at around 1,500 °C. The blast races through the hot blades, spinning the compressor in front and the generator behind it.', [-3, 15, 8], [-2, 16, 32], [-1, 9, 6]),
    step('Exhaust boils water', 'The exhaust is still over 500 °C. Running it past banks of water tubes makes steam for free.', [hx, 21, 8], [hx - 6, 21, 40], [hx - 2, 11, 4]),
    step('A second turbine', 'That steam drives another generator. Together the pair turns about 60% of the fuel into electricity, against roughly 40% for one alone.', [4, 11, -20], [-7, 19, 1], [3, 7, -19]),
  ];
  S.home = [V(-22, 24, 58), V(0, 9, 0)]; return S;
}

/* ================= OIL ================= */
function oil() {
  const S = stage({ top: '#0c0a1c', horizon: '#a0506a', sun: V(-.7, .08, -.7), sunColor: '#ff9f70', sunSize: 3.4, stars: .7, key: 2.2, keyColor: '#ffe0d8', fog: .0016, under: true }), { g } = S, sunv = V(-.7, .08, -.7);
  S.add(ocean(g, '#a0506a', { z0: 0, size: 1500, w: 1500, deep: '#0a1c30', sun: sunv, sunColor: '#ff9f70' }));
  // cut through the sea, then rock
  const wm = new THREE.ShaderMaterial({ uniforms: { t: { value: 0 }, nz: { value: tex.noise } }, vertexShader: `varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`, fragmentShader: `uniform float t;uniform sampler2D nz;varying vec3 w;void main(){float y=clamp(1.+w.y/30.,0.,1.);float c=texture2D(nz,vec2(w.x*.02+w.y*.008-t*.01,t*.012)).r;vec3 k=mix(vec3(.004,.02,.05),vec3(.05,.17,.27),y*y)+pow(c,4.)*y*y*vec3(.3,.5,.6);gl_FragColor=vec4(k,1.);}` });
  mesh(g, new THREE.PlaneGeometry(1500, 31), wm, 0, -14.8, -.05); S.add({ update: t => { wm.uniforms.t.value = t; } });
  const rock = mesh(g, new THREE.PlaneGeometry(1500, 90), new THREE.MeshStandardMaterial({ map: rep(tex.strata, 14, 1), color: '#7c706a', roughness: 1 }), 0, -75, -.05);
  // reservoir trapped under a dome of hard rock
  const dome = (r, h, y0) => { const s = new THREE.Shape(); s.moveTo(-r, y0); s.bezierCurveTo(-r * .5, y0, -r * .4, y0 + h, 0, y0 + h); s.bezierCurveTo(r * .4, y0 + h, r * .5, y0, r, y0); s.lineTo(-r, y0); return s; };
  mesh(g, new THREE.ShapeGeometry(dome(62, 25, -86), 40), M.paint('#3d3a40', .1, .9), 0, 0, .02);
  const om = new THREE.ShaderMaterial({ uniforms: { t: { value: 0 }, nz: { value: tex.noise } }, vertexShader: wm.vertexShader, fragmentShader: `uniform float t;uniform sampler2D nz;varying vec3 w;void main(){float n=texture2D(nz,w.xy*.02+vec2(t*.008,0.)).r,m=texture2D(nz,w.xy*.07-vec2(0.,t*.01)).r;gl_FragColor=vec4(mix(vec3(.05,.008,.02),vec3(1.1,.28,.42),pow(n*m*1.6,2.)*1.4),1.);}` });
  mesh(g, new THREE.ShapeGeometry(dome(46, 17, -84), 40), om, 0, 0, .06); S.add({ update: t => { om.uniforms.t.value = t; } }); S.lamp(0, -74, 12, '#ff5f88', 900, 60);
  const wells = [curve([0, -74, 1], [0, -40, 1], [0, -10, 1], [0, 18, 1]), curve([-26, -76, 1], [-20, -70, 1], [-5, -52, 1], [-2, -34, 1], [-1.6, 18, 1]), curve([26, -76, 1], [20, -70, 1], [5, -52, 1], [2, -34, 1], [1.6, 18, 1])];
  for (const w of wells) { pipe(g, glass('#ffc0d4', .9, .05), w, .6); S.add(new Flow(g, w, { n: 230, size: .9, speed: .11, c0: '#ff3f7a', c1: '#ffb060', spread: .45, k: 1.4 })); }
  // platform
  const L = [], q = (x, z, y) => V(x * lerp(17, 10, (y + 31) / 47), y, -14 + z * lerp(12, 8, (y + 31) / 47)), ys = [-31, -20, -9, 3, 16], cr = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let k = 0; k < 4; k++) for (let i = 0; i < 4; i++) { const [a, b] = cr[k], [c, d] = cr[(k + 1) % 4]; L.push([q(a, b, ys[i]), q(a, b, ys[i + 1]), 1.3], [q(a, b, ys[i]), q(c, d, ys[i + 1]), .55], [q(c, d, ys[i]), q(a, b, ys[i + 1]), .55], [q(a, b, ys[i + 1]), q(c, d, ys[i + 1]), .55]); } 
  struts(g, L, M.paint('#d8a53a', .4, .5));
  // sea and rock planes hide the back half, so the front legs are drawn again just ahead of the cut
  struts(g, L.filter(l => l[0].y < 0).map(([a, b, t]) => [V(a.x, a.y, .5), V(b.x, b.y, .5), t * .8]), M.paint('#a88238', .4, .5));
  box(g, M.dark, 38, 1.4, 27, 0, 17, -12); box(g, M.dark, 34, 1, 24, 0, 24, -12); box(g, M.dark, 30, .8, 22, 2, 31, -12);
  const mods = [[-12, 20.6, -4, 8, 5, 8, '#c94f3a'], [-11, 20.6, -18, 10, 5, 8, '#d7dade'], [12, 20.6, -18, 10, 5, 8, '#d7dade'], [13, 20.6, -5, 7, 5, 6, '#8a93a0'], [-11, 27.4, -14, 9, 5.4, 12, '#e6e9ec'], [-9, 34.6, -14, 11, 6, 12, '#e6e9ec'], [11, 27.4, -16, 9, 5, 9, '#c94f3a']]; for (const [x, y, z, w, h, d, c] of mods) box(g, M.paint(c, .2, .6), w, h, d, x, y, z);
  instances(g, new THREE.BoxGeometry(.7, .5, .1), M.glow('#ffd9a0', 2.6), 54, (o, i) => o.position.set(-13.4 + (i % 9) * 1.1, 33 + (i / 9 % 3 | 0) * 1.6, i < 27 ? -7.95 : -20.05)); for (let i = 0; i < 4; i++) cyl(g, M.steel, 1.1, 1.1, 5, 8 + i * 2.6, 27.4, -5);
  const dk = []; for (let k = 0; k < 4; k++) { const [a, b] = cr[k], [c, d] = cr[(k + 1) % 4], p = (x, z, i) => { const w = lerp(4, 1, i / 8); return V(x * w, 24.5 + i * 3.6, -3 + z * w); }; for (let i = 0; i < 8; i++) dk.push([p(a, b, i), p(a, b, i + 1), .4], [p(a, b, i), p(c, d, i + 1), .18], [p(c, d, i), p(a, b, i + 1), .18], [p(a, b, i), p(c, d, i), .2]); } struts(g, dk, M.steel);
  cyl(g, M.paint('#3a8a5a', .2, .6), 6, 6, .5, -18, 38.4, -14); struts(g, [[V(17, 31, -10), V(38, 46, -10), .5], [V(17, 26, -10), V(38, 46, -10), .4], [V(24, 36, -10), V(24, 32.4, -10), .3], [V(31, 41, -10), V(31, 39, -10), .3]], M.steel);
  S.add(plume(g, [38, 46, -10], { n: 70, h: 13, r0: .6, r1: 2, drift: 7, speed: .75, size: 5.5, color: '#ffd070', color2: '#ff3a10', alpha: .5, fire: true })); S.lamp(38, 50, -8, '#ff8a3a', 1800, 80); S.lamp(0, 28, 10, '#ffd9b0', 800, 50);
  // refinery on the right shore
  const R = V(110, 0, -26); box(g, M.concrete, 84, 7, 60, R.x + 8, -.6, R.z - 6); const top = 3; 
  for (const [x, z, r, h] of [[0, 14, 3.6, 40], [14, 10, 2.4, 30], [24, 14, 1.9, 34], [-14, 4, 2.6, 24], [34, 4, 2.2, 26]]) { cyl(g, x ? M.steel : glass('#ffd9e6', .8, .03), r, r, h, R.x + x, top + h / 2, R.z + z); for (let y = 5; y < h; y += 7) mesh(g, new THREE.TorusGeometry(r + .5, .16, 8, 40), M.paint('#d8a53a', .4, .5), R.x + x, top + y, R.z + z, Math.PI / 2); }
  for (let i = 0; i < 6; i++) { cyl(g, M.white, 7, 7, 8, R.x - 22 + (i % 4) * 17, top + 4, R.z - 14 - (i >> 2) * 17, 48); }
  const fr = [['#7a3fff', 4], ['#4fb0ff', 11], ['#5dffb0', 18], ['#ffd54a', 25], ['#ffffff', 33]]; fr.forEach(([c, y], i) => { cyl(g, M.glow(c, .9), 3.2, 3.2, .25, R.x, top + y, R.z + 14, 40); const p = curve([R.x, top + y, R.z + 14], [R.x - 6, top + y, R.z + 17], [R.x - 9 - i, top + y * .55, R.z + 19], [R.x - 10 - i * 2, top + 1.2, R.z + 20], [R.x - 40, top + 1, R.z + 20]); S.add(new Flow(g, p, { n: 90, size: .9, speed: .14, c0: c, spread: .35, k: 1.4 })); });
  S.add(new Flow(g, curve([R.x, top + 1, R.z + 14], [R.x, top + 39, R.z + 14]), { n: 200, size: .8, speed: .13, c0: '#ff3f7a', c1: '#fff0c0', spread: 2.8, k: .9 })); S.lamp(R.x - 8, 30, R.z + 30, '#ffd9c0', 1600, 80);
  // tanker
  const tk = new THREE.Group(); tk.position.set(-92, 0, -46); tk.rotation.y = .35; g.add(tk); const hs = new THREE.Shape([[-38, -5], [36, -5], [44, 0], [36, 5], [-38, 5]].map(a => new THREE.Vector2(...a))); mesh(tk, new THREE.ExtrudeGeometry(hs, { depth: 8, bevelEnabled: false }), M.paint('#7a2430', .3, .6), 0, 5.5, 0, Math.PI / 2); box(tk, M.white, 8, 11, 9, -32, 11, 0); box(tk, M.dark, 9, .9, 13, -31, 15.6, 0); cyl(tk, M.dark, 1.3, 1.6, 6, -37, 14, 0); box(tk, M.steel, 58, .7, 1, 4, 6.4, 0); S.add({ update: t => { tk.position.y = Math.sin(t * .7) * .4; tk.rotation.z = Math.sin(t * .5) * .008; } });
  const sub = curve([4, 18, -4], [12, 10, 0], [16, -20, .6], [22, -29.4, .8], [70, -29.6, .8], [84, -20, .8], [R.x - 24, 0, .6], [R.x - 10, 3.8, -4], [R.x, 4, R.z + 14]); pipe(g, glass('#ffc0d4', .8, .05), sub, .7); S.add(new Flow(g, sub, { n: 260, size: 1, speed: .07, c0: '#ff7a5a', c1: '#ff3f7a', spread: .45, k: 1.4 }));
  S.steps = [
    step('Trapped underground', 'Ancient sea life, buried and heated for millions of years, became oil. It soaked upward through porous rock until a hard layer stopped it.', [0, -72, 1], [-22, -52, 62], [0, -66, 0]),
    step('Drilled from the platform', 'Wells drop through sea and rock, then bend sideways to reach more of the field. The gas flared at the top is wasted fuel.', [0, 30, 0], [-40, 34, 66], [0, 14, -6]),
    step('Shipped or piped ashore', 'Tankers carry a large share of the world’s crude, up to two million barrels in one ship.', [-92, 12, -46], [-86, 24, 46], [-110, 7, -40]),
    step('Split by boiling point', 'A refinery heats crude and lets it rise up a tall column. Heavy fuel settles low, diesel and jet fuel in the middle, petrol and gases near the top.', [R.x, 38, R.z + 14], [R.x - 34, 30, 44], [R.x, 18, R.z + 10]),
    step('Burned, mostly in engines', 'Most oil ends up in cars, trucks, ships and planes, or as raw material for plastics. Only 2.6% of the world’s electricity comes from it.', [R.x + 16, 13, R.z - 14], [R.x - 50, 24, 62], [R.x + 4, 12, -20]),
  ];
  S.home = [V(-34, 26, 128), V(22, -6, -6)]; return S;
}

/* ================= GEOTHERMAL ================= */
function geothermal() {
  const S = stage({ top: '#030814', horizon: '#1f4a52', sun: V(.5, .05, -.85), sunColor: '#3f8a80', sunSize: .1, stars: 1.6, aurora: .85, key: 2.2, keyColor: '#cfe6ff', fog: .0022, rim: .8, hemi: 1.1, under: true }), { g } = S, D = 78;
  ground(g, '#4a5350', { hills: 36, flat: 120, cut: D });
  // magma body and heat glow on the cut face
  const hm = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, nz: { value: tex.noise } }, vertexShader: `varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}`,
    fragmentShader: `uniform float t;uniform sampler2D nz;varying vec3 w;void main(){float n=texture2D(nz,w.xy*.013+vec2(t*.006,0.)).r*.6+texture2D(nz,w.xy*.035-vec2(t*.008,t*.004)).r*.4;float d=(-w.y-46.-6.*cos(w.x*.022)*exp(-w.x*w.x*.0002)*2.)/32.;float k=clamp(d+(n-.5)*.9,0.,1.);
      vec3 c=vec3(1.5,.16,.03)*pow(k,1.6)+vec3(1.8,.95,.25)*pow(k,5.)*(.5+n);float v=(1.-smoothstep(.0,.035,abs(texture2D(nz,w.xy*.018+3.).r-.5)))*(1.-smoothstep(-60.,-20.,w.y));c+=v*vec3(1.6,.35,.06);gl_FragColor=vec4(c*exp(-w.x*w.x*.00004),1.);}` });
  mesh(g, new THREE.PlaneGeometry(700, D), hm, 0, -D / 2, .1); S.add({ update: t => { hm.uniforms.t.value = t; } }); S.lamp(0, -62, 16, '#ff5a20', 2400, 80);
  const up = curve([-10, -56, 1.6], [-14, -50, 1.4], [-22, -40, 1.2], [-24, -20, 1], [-24, 3, 1]), dn = curve([26, 3, 1], [26, -20, 1], [24, -40, 1.2], [18, -50, 1.4], [14, -56, 1.6]);
  pipe(g, glass('#ffb09a', 1, .06), up, 1); pipe(g, glass('#8fc8ff', 1, .06), dn, 1);
  for (const [x, c] of [[-24, 1], [26, 1]]) for (const [r, d] of [[1.7, 14], [1.35, 28]]) mesh(g, new THREE.CylinderGeometry(r, r, d, 32, 1, true, Math.PI / 2, Math.PI), Object.assign(M.steel.clone(), { side: THREE.DoubleSide }), x, -d / 2, 1);
  S.add(new Flow(g, up, { n: 460, size: .8, speed: .15, c0: '#ff5a20', c1: '#ffe0c0', spread: .8, swirl: 9, k: 1.4 }), new Flow(g, dn, { n: 380, size: .75, speed: .11, c0: '#5fb4ff', c1: '#3f7cff', spread: .75, k: 1.4 }));
  for (let i = 0; i < 9; i++) S.add(new Flow(g, curve([14, -56, 1.6], [8 + rnd(-3, 3), -58 + rnd(-6, 5), 1.8], [-1 + rnd(-3, 3), -59 + rnd(-7, 6), 1.8], [-10, -56, 1.6]), { n: 60, size: .75, speed: .08, c0: '#3f7cff', c1: '#ff5a20', spread: 1.3, k: 1.4 }));
  // wellheads, separator, plant
  for (const x of [-24, 26]) { cyl(g, M.paint('#b8322a', .3, .5), .9, 1.2, 3, x, 1.6, 1); mesh(g, new THREE.TorusGeometry(1.1, .16, 8, 24), M.steel, x, 3.4, 1, Math.PI / 2); }
  cyl(g, glass('#ffe0c8', .8, .04), 2.2, 2.2, 9, -17, 6.4, -5); for (const y of [2, 10.9]) mesh(g, new THREE.SphereGeometry(2.2, 32, 16), M.steel, -17, y, -5).scale.y = .4;
  const p1 = curve([-24, 3.4, 1], [-23, 5, -1], [-19.6, 6, -4], [-17, 6.4, -5]), p2 = curve([-17, 9, -5], [-17, 13, -5], [-13, 13.4, -7], [-9, 9, -10], [-6, 8, -10]), p3 = curve([12, 3, -4], [18, 2.4, -2], [24, 3.4, 0], [26, 3.2, 1]);
  for (const [p, c] of [[p1, '#ffb09a'], [p2, '#ffe9d0'], [p3, '#8fc8ff']]) pipe(g, glass(c, .9, .04), p, .75); S.add(new Flow(g, p1, { n: 80, size: .5, speed: .4, c0: '#ffb080', spread: .6 }), new Flow(g, p2, { n: 150, size: .5, speed: .3, c0: '#fff0dc', spread: .6 }), new Flow(g, p3, { n: 100, size: .5, speed: .25, c0: '#5fb4ff', spread: .6 }));
  S.add(steamTrain(g, 8, 8, -10, .9)); S.lamp(4, 18, 4, '#ffe6cc', 800, 50);
  for (let i = 0; i < 4; i++) { box(g, M.paint('#7d8a92', .3, .6), 9, 9, 9, -28 + i * 10.4, 5, -38); cyl(g, M.dark, 3.4, 3, 2.4, -28 + i * 10.4, 10.4, -38); S.add(plume(g, [-28 + i * 10.4, 11, -38], { n: 50, h: 44, r0: 2.6, r1: 13, drift: 24, size: 24, alpha: .2, speed: .05, color: '#dfeef0', color2: '#8fb0b4' })); }
  for (const [x, z] of [[-90, -50], [80, -70], [-60, -100]]) S.add(plume(g, [x, 0, z], { n: 40, h: 24, r0: 1.5, r1: 9, drift: 14, size: 15, alpha: .17, speed: .07 }));
  // geothermal pool
  mesh(g, new THREE.CircleGeometry(15, 60), new THREE.MeshStandardMaterial({ color: '#2fa8bb', emissive: '#0d5f70', emissiveIntensity: .9, roughness: .06, metalness: .1 }), -62, .35, -22, -Math.PI / 2);
  S.add(grid(g, V(25, 8, -10), V(1, 0, -.5), ELEC));
  S.steps = [
    step('Heat from below', 'Earth is still hot inside, partly from its formation and partly from slow radioactive decay. Near volcanoes and plate edges that heat sits close to the surface.', [2, -62, 1.5], [-22, -34, 54], [2, -52, 0]),
    step('A well taps hot water', 'Wells one to three kilometres deep reach water at 150 to 350 °C trapped in cracked rock. It rises under its own pressure.', [-24, -24, 2], [-46, -10, 48], [-18, -18, 0]),
    step('Steam is split off', 'As pressure drops, some water flashes into steam. A separator sends steam on to the turbine and keeps the brine back.', [-17, 9, -4], [-31, 14, 20], [-14, 6, -6]),
    step('Turbine and generator', 'Steam spins the turbine day and night, whatever the weather. The clouds above the towers are mostly water vapour.', [8, 12, -9], [-2, 18, 22], [8, 7, -10]),
    step('Water goes back down', 'Cooled water returns through a second well to be heated again, which keeps the reservoir going for decades.', [26, -22, 2], [50, -8, 48], [18, -20, 0]),
  ];
  S.home = [V(-22, 8, 112), V(2, -26, -4)]; return S;
}

/* ================= BIOENERGY ================= */
function bioenergy() {
  const S = stage({ top: '#0d3a56', horizon: '#c9cf8a', sun: V(-.65, .2, -.72), sunColor: '#fff0a0', sunSize: 1.8, stars: .1, key: 2.8, fog: .0021 }), { g } = S;
  ground(g, '#5f7a3a', { hills: 28, flat: 170 }); box(g, M.floor, 78, .4, 50, 16, .1, 0);
  // crop rows
  const leaf = new THREE.MeshStandardMaterial({ color: '#86b83c', roughness: .7, side: THREE.DoubleSide }), blade = new THREE.PlaneGeometry(.5, 3.6, 1, 5).translate(0, 1.8, 0), bp = blade.attributes.position; for (let i = 0; i < bp.count; i++) { const u = bp.getY(i) / 3.6; bp.setX(i, bp.getX(i) * (1.1 - u)); bp.setZ(i, u * u * 1.7); } blade.computeVertexNormals();
  instances(g, blade, leaf, 6400, (o, i) => { const k = i >> 2, c = k % 40, r = k / 40 | 0; o.position.set(-88 + c * 1.5 + rnd(-.2, .2), 0, 30 - r * 2.6); o.rotation.y = rnd(6.28); o.scale.setScalar(rnd(.8, 1.2)); });
  trees(g, 420, () => { const x = rnd(-200, 200); return [x, rnd(-130, -62)]; });
  for (let i = 0; i < 14; i++) { const x = rnd(-86, -34), z = rnd(-20, 26); S.add(new Flow(g, curve([x - 10, 20, z - 7], [x - 4, 10, z - 2], [x, 2.6, z]), { n: 14, size: .7, speed: .12, c0: '#d8d8d8', c1: '#a4e04a', spread: .5, k: 1.3 })); }
  // hopper + auger
  const hp = V(-20, 0, 8); mesh(g, new THREE.CylinderGeometry(5, 1.8, 6, 4, 1, true), Object.assign(M.steel.clone(), { side: THREE.DoubleSide }), hp.x, 6, hp.z, 0, Math.PI / 4); struts(g, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [V(hp.x + a * 3.4, 0, hp.z + b * 3.4), V(hp.x + a * 3, 8, hp.z + b * 3), .4]));
  const fc = curve([hp.x, 3, hp.z], [hp.x + 5, 4, hp.z], [-5, 6, 4], [2, 5, 1]); pipe(g, glass('#d8ff9a', .9, .05), fc, .8); S.add(new Flow(g, fc, { n: 130, size: .7, speed: .15, c0: '#a4e04a', c1: '#8a6a2a', spread: .6 })); S.add(new Flow(g, curve([-36, 3, 10], [-28, 13, 9], [hp.x, 9, hp.z], [hp.x, 4, hp.z]), { n: 130, size: .75, speed: .25, c0: '#a4e04a', spread: u => 1.6 - u, k: .9 }));
  // digesters: tank with slurry under a gas dome
  const dig = (x, z, r, open) => { const wall = Object.assign(M.concrete.clone(), { side: THREE.DoubleSide }); open ? mesh(g, new THREE.CylinderGeometry(r, r, 7, 64, 1, true, Math.PI / 2, Math.PI), wall, x, 3.6, z) : cyl(g, wall, r, r, 7, x, 3.6, z, 64, true); if (open) mesh(g, new THREE.CylinderGeometry(r, r, 7, 64, 1, true), glass('#d8ff9a', .6, .02), x, 3.6, z); mesh(g, new THREE.TorusGeometry(r, .25, 10, 80), M.steel, x, 7.2, z, Math.PI / 2);
    mesh(g, new THREE.SphereGeometry(r, 64, 24, 0, 6.3, 0, Math.PI / 2), open ? glass('#c8f07a', .9, .05) : new THREE.MeshStandardMaterial({ color: '#4f7a46', roughness: .5 }), x, 7.1, z).scale.y = .55; };
  dig(8, 0, 10, true); dig(4, -26, 9); dig(28, -28, 9); cyl(g, new THREE.MeshStandardMaterial({ color: '#4a4a1e', roughness: .25, emissive: '#2a3408' }), 9.8, 9.8, 5, 8, 2.8, 0, 64);
  const st = new THREE.Group(); st.position.set(8, 3, 0); g.add(st); cyl(st, M.steel, .3, .3, 8, 0, 2.4, 0); for (let i = 0; i < 3; i++) box(st, M.steel, 14, .4, .8, 0, 2.6 + i * .5, 0).rotation.y = i * 1.05; S.add({ update: (t, dt) => { st.rotation.y += dt * .6; } });
  for (let i = 0; i < 26; i++) { const a = rnd(6.28), r = Math.sqrt(rnd()) * 8.6, x = 8 + Math.cos(a) * r, z = Math.sin(a) * r; S.add(new Flow(g, curve([x, 1, z], [x + .3, 5.4, z], [x * .6 + 3.2, 10.6, z * .6]), { n: 12, size: .75, speed: .22, c0: '#c8f07a', c1: '#eaffb0', spread: .2, k: 1.5 })); } S.lamp(8, 9, 5, '#c8f07a', 360, 30);
  const gp = curve([8, 12.2, 0], [11, 14.6, 0], [18, 13, 2], [23, 9, 4], [25.4, 6, 4]); pipe(g, glass('#d8ff9a', .9, .05), gp, .6); S.add(new Flow(g, gp, { n: 120, size: .6, speed: .22, c0: '#d8ff7a', spread: .4 }));
  // gas engine: pistons and flywheel
  const E = new THREE.Group(); E.position.set(31, 4.6, 4); g.add(E); box(E, M.dark, 13, 3, 5, 0, -1.8, 0); box(E, glass('#e8ffd0', .6, .03), 12, 5, 4.4, 0, 2.2, 0); const pis = [], fl = M.glow('#ff9a3c', 1);
  for (let i = 0; i < 6; i++) { const x = -5 + i * 2; mesh(E, new THREE.CylinderGeometry(.85, .85, 4, 28, 1, true, Math.PI / 2, Math.PI), Object.assign(M.steel.clone(), { side: THREE.DoubleSide }), x, 2.4, 0); const m = mesh(E, new THREE.CylinderGeometry(.78, .78, .9, 28), M.steel, x, 2, 0), rod = box(E, M.copper, .3, 2.6, .3, x, .6, 0), f = mesh(E, new THREE.SphereGeometry(.6, 16, 12), M.glow('#ffa040', 1), x, 4, 0); pis.push([m, rod, f, i * 2.094]); }
  const sh = new THREE.Group(); sh.position.y = -.4; E.add(sh); mesh(sh, new THREE.CylinderGeometry(.35, .35, 17, 20), M.steel, 1, 0, 0, 0, 0, Math.PI / 2); const wheel = mesh(sh, new THREE.CylinderGeometry(2.6, 2.6, .8, 48), M.dark, 7.4, 0, 0, 0, 0, Math.PI / 2); for (let i = 0; i < 6; i++) mesh(sh, new THREE.CylinderGeometry(.4, .4, 1, 16), M.copper, 7.4, Math.cos(i * 1.047) * 1.7, Math.sin(i * 1.047) * 1.7, 0, 0, Math.PI / 2);
  S.add({ update(t, dt) { sh.rotation.x += dt * 6; for (const [m, r, f, o] of pis) { const p = t * 6 + o; m.position.y = 2.2 + Math.cos(p) * .95; r.position.y = m.position.y - 1.5; const k = Math.max(0, Math.cos(p * .5)) ** 8; f.scale.setScalar(.15 + k * 1.1); f.material.color.set('#ffa040').multiplyScalar(.2 + k * 4); } } });
  S.add(generator(g, 45, 4.2, 4, 6, 2.6)); S.lamp(33, 13, 14, '#fff0d0', 600, 40); cyl(g, M.steel, .7, .7, 20, 26, 10, -5); S.add(plume(g, [26, 20, -5], { n: 40, h: 18, r0: .6, r1: 6, drift: 12, size: 9, alpha: .12, speed: .08 }));
  S.add(new Flow(g, curve([26, 20, -5], [10, 36, -8], [-30, 36, -2], [-56, 24, 2], [-60, 4, 4]), { n: 170, size: .9, speed: .05, c0: '#d8d8d8', c1: '#a4e04a', spread: 2.6, k: .9 }));
  S.add(grid(g, V(50, 5, 4), V(1, 0, -.5), ELEC));
  S.steps = [
    step('Plants catch the Sun', 'Leaves use sunlight to turn carbon dioxide and water into sugars and fibre. Crops, wood, manure and food waste all store that energy.', [-54, 6, 6], [-60, 11, 46], [-50, 3, 0]),
    step('Microbes make gas', 'In a sealed, warm tank, microbes digest the waste and give off biogas, which is 50 to 70% methane. Dry fuels such as wood are burned directly instead.', [8, 9, 4], [-6, 17, 32], [8, 5, 0]),
    step('Gas fires an engine', 'Biogas explodes in cylinders, pistons push, and the crankshaft turns. Larger plants use a boiler and steam turbine.', [31, 9, 5], [24, 12, 25], [32, 5, 4]),
    step('Generator to grid', 'It runs whenever fuel is on hand, so it can cover calm nights.', [45, 7.6, 4], [38, 13, 30], [48, 5, 0]),
    step('The carbon loop', 'Burning releases carbon that the next crop takes up again. The loop only closes if fields and forests really are regrown.', [-24, 36, -3], [-10, 30, 74], [-8, 15, 0]),
  ];
  S.home = [V(-22, 24, 66), V(6, 9, -2)]; return S;
}
export const BUILD = { solar, wind, hydro, nuclear, coal, gas, oil, geothermal, bioenergy };
