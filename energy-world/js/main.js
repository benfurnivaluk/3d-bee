import * as THREE from './three/three.module.min.js';
import { OrbitControls } from './three/OrbitControls.js';
import { EffectComposer } from './three/EffectComposer.js';
import { UnrealBloomPass } from './three/UnrealBloomPass.js';
import { OutputPass } from './three/OutputPass.js';
import { ShaderPass } from './three/ShaderPass.js';
import { SOURCES, SOURCING } from './content.js';
import { V, PX, clamp, lerp } from './kit.js';
import { buildGlobe, decodeBorders, countryAt, ll, R } from './globe.js';
import { BUILD } from './scenes.js';
import { sound } from './sound.js';

const $ = s => document.querySelector(s), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const fmt = (n, d = 0) => n.toLocaleString('en', { maximumFractionDigits: d, minimumFractionDigits: d }), pct = v => v >= .0995 ? fmt(v * 100) + '%' : fmt(v * 100, 1) + '%';
const src = id => SOURCES.find(s => s.id === id);

/* ---------- load, with real progress ---------- */
const FILES = { night: 472965, borders: 735470, plants: 667533, day: 285921, relief: 83113, mix: 16849 }, got = {};
async function grab(name, ext) {
  const r = await fetch(`data/${name}.${ext}`); if (!r.ok) throw new Error(`data/${name}.${ext}: ${r.status}`);
  if (!r.body?.getReader) return r.blob(); const rd = r.body.getReader(), parts = []; for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got[name] = (got[name] || 0) + value.length; const a = Object.values(got).reduce((x, y) => x + y, 0), b = Object.values(FILES).reduce((x, y) => x + y, 0); $('#bar').style.transform = `scaleX(${Math.min(1, a / b)})`; }
  return new Blob(parts, { type: { jpg: 'image/jpeg', json: 'application/json', csv: 'text/csv' }[ext] });
}
async function image(name, srgb) { const b = await grab(name, 'jpg'), i = new Image(); i.src = URL.createObjectURL(b); await new Promise((ok, no) => { i.onload = ok; i.onerror = () => no(new Error(`data/${name}.jpg could not be decoded`)); }); const t = new THREE.Texture(i); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; t.needsUpdate = true; return t; }
function csv(s) { const out = []; for (const l of s.trim().split(/\r?\n/).slice(1)) { const c = []; let q = false, w = ''; for (const h of l) { if (h === '"') q = !q; else if (h === ',' && !q) { c.push(w); w = ''; } else w += h; } c.push(w); out.push({ lat: +c[0], lon: +c[1], mw: +c[2], f: +c[3], name: c[4], country: c[5] }); } return out; }

let renderer; try { renderer = new THREE.WebGLRenderer({ canvas: $('#view'), antialias: false, powerPreference: 'high-performance' }); } catch { fail('This experience draws in 3D with WebGL, which is switched off or missing in this browser. Try a current version of Chrome, Edge, Safari or Firefox.'); }
function fail(m) { self.bootFail(m); throw new Error(m); }
const [night, day, relief, mix, topo, plants] = await Promise.all([image('night', true), image('day', true), image('relief'), grab('mix', 'json').then(b => b.text()).then(JSON.parse), grab('borders', 'json').then(b => b.text()).then(JSON.parse), grab('plants', 'csv').then(b => b.text()).then(csv)]).catch(e => fail('The map data did not load. Check your connection and reload the page. (' + e.message + ')'));

/* ---------- renderer ---------- */
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const cam = new THREE.PerspectiveCamera(42, 1, .1, 4000), ctl = new OrbitControls(cam, $('#ui-catch')); ctl.enableDamping = true; ctl.dampingFactor = .06; ctl.enablePan = false; ctl.rotateSpeed = .55; ctl.zoomSpeed = .6;
const orbitScene = new THREE.Scene(); orbitScene.background = new THREE.Color('#01030a');
const comp = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 0 })), rp = { scene: orbitScene }, bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .6, .6, .85);
const lens = new ShaderPass({ uniforms: { tDiffuse: { value: null }, b: { value: 0 }, w: { value: 0 }, t: { value: 0 } }, vertexShader: `varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}`,
  fragmentShader: `uniform sampler2D tDiffuse;uniform float b,w,t;varying vec2 u;float h(vec2 p){return fract(sin(dot(p,vec2(12.98,78.23))+t)*43758.5);}
    void main(){vec2 d=u-.5;float r=dot(d,d);vec3 c=vec3(0.);if(b>.002){float j=h(u*900.);for(int i=0;i<16;i++){float k=1.-b*(float(i)+j)/16.;c+=texture2D(tDiffuse,.5+d*k).rgb;}c/=16.;}
    else{float a=r*.005;c=vec3(texture2D(tDiffuse,u-d*a).r,texture2D(tDiffuse,u).g,texture2D(tDiffuse,u+d*a).b);}
    c*=1.-r*.75;c+=(h(u*1000.)-.5)*.022;c=mix(c,vec3(.8,.93,1.),w);gl_FragColor=vec4(c,1.);}` });
// The scene is drawn once with smoothed edges; the guard then drops any invalid pixel before the glow can spread it.
const touch = matchMedia('(pointer: coarse)').matches, msaa = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: touch ? 2 : 4 });
const guard = new ShaderPass({ uniforms: { s: { value: null } }, vertexShader: `varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}`, fragmentShader: `uniform sampler2D s;varying vec2 u;void main(){vec3 c=texture2D(s,u).rgb;gl_FragColor=vec4(c.r>=0.&&c.r<=1e4?min(c.r,60.):0.,c.g>=0.&&c.g<=1e4?min(c.g,60.):0.,c.b>=0.&&c.b<=1e4?min(c.b,60.):0.,1.);}` }); guard.uniforms.s.value = msaa.texture;
comp.addPass(guard); comp.addPass(bloom); comp.addPass(new OutputPass()); comp.addPass(lens);
let dpr = Math.min(devicePixelRatio || 1, touch ? 1.6 : 2), W = 1, H = 1; const off = { x: 0, y: 0, tx: 0, ty: 0 };
function size() { W = Math.max(1, innerWidth); H = Math.max(1, innerHeight); renderer.setPixelRatio(dpr); renderer.setSize(W, H, false); comp.setPixelRatio(dpr); comp.setSize(W, H); msaa.setSize(Math.round(W * dpr), Math.round(H * dpr)); cam.aspect = W / H; PX.value = H * dpr / (2 * Math.tan(cam.fov * Math.PI / 360)); frameUI(); }
const wide = () => W > 860, fit = () => cam.aspect < 1.25 ? Math.min(2.3, (1.25 / cam.aspect) ** .82) : 1;
function frameUI() { const d = S.view === 'dive', card = !$('#card').hidden; off.tx = wide() ? (d ? -190 : card ? -W * .02 : -W * .07) : 0; off.ty = wide() ? (d ? 0 : 14) : d ? H * .2 : card ? H * .2 : 0; }

/* ---------- tweens ---------- */
const tw = new Set(), ease = t => t < .5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
function tween(ms, fn, e = ease) { return new Promise(res => { if (calm) ms = Math.min(ms, 1); const o = { t: 0, ms, fn, e, res }; tw.add(o); o.stop = () => { tw.delete(o); res(); }; tween.last = o; }); }
let flight; function fly(pos, look, ms = 1800) { flight?.stop(); const p0 = cam.position.clone(), t0 = ctl.target.clone(), p1 = look.clone().add(pos.clone().sub(look).multiplyScalar(fit())); ctl.enabled = false; const r = tween(ms, k => { cam.position.lerpVectors(p0, p1, k); ctl.target.lerpVectors(t0, look, k); }); flight = tween.last; const mine = flight; return r.then(() => { if (flight === mine) ctl.enabled = true; }); }
function orbitTo(dir, dist, ms = 1700) { flight?.stop(); const a = cam.position.clone().normalize(), d0 = cam.position.length(), b = dir.clone().normalize(), q = new THREE.Quaternion().setFromUnitVectors(a, b), I = new THREE.Quaternion(), t = new THREE.Quaternion(); ctl.enabled = false; const r = tween(ms, k => { cam.position.copy(a).applyQuaternion(t.slerpQuaternions(I, q, k)).setLength(lerp(d0, dist, k) + Math.sin(k * Math.PI) * 2); }); flight = tween.last; const m = flight; return r.then(() => { if (flight === m) ctl.enabled = true; }); }

/* ---------- state ---------- */
const S = { view: 'orbit', source: null, country: null, year: 2025, mode: 'power', step: -1, busy: false };
const world = Object.fromEntries(mix.world.map(r => [r[0], r.slice(1)])), sum = a => a.reduce((x, y) => x + y, 0), borders = decodeBorders(topo);
const globe = buildGlobe({ day, night, relief, plants, borders }); orbitScene.add(globe.group);
const PRIMARY = [['oil', 33.5], ['coal', 27.6], ['gas', 25.1], ['solar,wind,bioenergy,geothermal', 5.9, 'Other renewables', '#ffd54a'], ['nuclear', 5.2], ['hydro', 2.7]];
let stage = null;

/* ---------- interface ---------- */
const dock = $('#dock'); for (const s of SOURCES) { const b = el('button'); b.id = 'src-' + s.id; b.style.setProperty('--c', s.color); b.append(el('i'), el('span', '', s.name), el('b')); b.onclick = () => S.view === 'dive' ? dive(s) : pickSource(S.source === s ? null : s); dock.append(b); s.btn = b; }
const sel = $('#country'); Object.entries(mix.countries).sort((a, b) => a[1][0].localeCompare(b[1][0])).forEach(([k, v]) => { const o = el('option', '', v[0]); o.value = k; sel.append(o); });
const labels = $('#labels'); let ringLabels = [], stepLabels = [];

function refreshMix() {
  const v = world[S.year], tot = sum(v), power = S.mode === 'power';
  const items = power ? [...SOURCES].sort((a, b) => 0).map(s => ({ ids: [s.id], name: s.name, color: s.color, share: v[s.mix] / tot })) : PRIMARY.map(([i, p, n, c]) => ({ ids: i.split(','), name: n || src(i).name, color: c || src(i).color, share: p / 100 }));
  globe.setRing(items); globe.filter(S.source);
  if (ringLabels.length !== items.length) { ringLabels.forEach(l => l.remove()); ringLabels = items.map(() => { const b = el('button', 'rl'); b.append(el('b'), el('span')); labels.append(b); return b; }); }
  items.forEach((it, i) => { const b = ringLabels[i]; b.style.setProperty('--c', it.color); b.firstChild.textContent = pct(it.share); b.lastChild.textContent = it.name; b.onclick = () => pickSource(src(it.ids[0])); });
  for (const s of SOURCES) { const x = power ? v[s.mix] / tot : s.primary === null ? null : s.primary / 100; s.btn.querySelector('b').textContent = x === null ? 'in 5.9%' : pct(x); s.btn.style.setProperty('--h', x === null ? .02 : x / .4); }
  const f = (v[0] + v[1] + v[2]) / tot;
  $('#big').textContent = power ? fmt(tot) + ' TWh' : '600 EJ';
  $('#sub').textContent = power ? `of electricity made in ${S.year}. Coal, gas and oil supplied ${pct(f)} of it.` : 'of energy supplied in 2025 for everything: power, transport, heat and industry. Oil, coal and gas were about 86% of it.';
  $('#time').hidden = !power; $('#yr').textContent = S.year; $('#year').value = S.year;
  for (const b of document.querySelectorAll('#mode button')) b.setAttribute('aria-pressed', b.dataset.m === S.mode);
}
const bars = rows => { const m = Math.max(...rows.map(r => r[1])), d = el('div', 'bars'); for (const [n, v, c, t] of rows) { const r = el('div'); r.style.setProperty('--c', c); r.style.setProperty('--w', v / m * 100 + '%'); r.append(el('span', '', n), el('b', '', t), el('i')); d.append(r); } return d; };
const topMakers = s => Object.values(mix.countries).map(c => [c[0], c[2 + s.mix]]).sort((a, b) => b[1] - a[1]);
function card() {
  const c = $('#card'), body = $('#card-body'); body.replaceChildren(); const s = S.source, k = S.country; c.hidden = !(s || k);
  if (k) {
    const d = mix.countries[k.name]; body.append(el('h2', '', d ? d[0] : k.name));
    if (d) { const v = d.slice(2), t = sum(v); body.append(el('p', 'num', `${fmt(t, t < 10 ? 1 : 0)} TWh`), el('p', 'dimmer', `of electricity made in ${d[1]}`), bars(SOURCES.map(q => [q.name, v[q.mix], q.color, pct(v[q.mix] / t)]).filter(r => r[1] > 0).sort((a, b) => b[1] - a[1]))); const n = plants.filter(p => p.country === d[0] || p.country === k.name).length; if (n) body.append(el('p', 'dimmer', `${fmt(n)} of its plants are lit on the globe.`)); }
    else body.append(el('p', '', 'No recent electricity figures are published for this place in the data used here.'));
  } else if (s) {
    c.style.setProperty('--c', s.color); body.append(el('h2', '', s.name), el('p', '', SOURCING[s.id]));
    const go = el('button', 'go', { solar: 'Enter the solar farm', wind: 'Enter the wind farm', hydro: 'Enter the dam', nuclear: 'Enter the reactor', coal: 'Enter the coal plant', gas: 'Enter the gas plant', oil: 'Enter the oil field', geothermal: 'Go underground', bioenergy: 'Enter the biogas plant' }[s.id]); go.id = 'go'; go.onclick = () => dive(s); body.append(go);
    const w = world[2025][s.mix]; body.append(el('h3', '', 'Who makes the most electricity from it'), bars(topMakers(s).slice(0, 5).map(([n, v]) => [n, v, s.color, `${fmt(v)} TWh`])), el('p', 'dimmer', `World total in 2025: ${fmt(w)} TWh.${s.mixNote ? ' ' + s.mixNote : ''} Each country shows its latest available year.`));
  }
  frameUI();
}
const best = s => plants.find(p => p.f === s.fuel) || plants[0];
const VIEW = { solar: [28, 100], wind: [42, 20], hydro: [22, 95], nuclear: [44, 20], coal: [24, 105], gas: [36, 20], oil: [22, 62], geothermal: [8, 118], bioenergy: [44, -30] };
function pickSource(s) { S.source = s; S.country = null; globe.select(null); sel.value = ''; if (s) { orbitTo(ll(...VIEW[s.id]), 35 * fit()); sound.tone(s); } globe.setRoutes(s); globe.filter(s); for (const q of SOURCES) q.btn.setAttribute('aria-pressed', q === s); card(); route(); }
function pickCountry(c) { S.country = c; if (S.source) { S.source = null; globe.setRoutes(null); globe.filter(null); for (const q of SOURCES) q.btn.setAttribute('aria-pressed', false); } globe.select(c); if (c) { sel.value = mix.countries[c.name] ? c.name : ''; orbitTo(ll(clamp(c.center[0], -55, 60), c.center[1]), clamp(17 + Math.sqrt(c.area) * .17, 18, 27) * fit()); } else sel.value = ''; card(); route(); }

function spark(s) {
  const N = 'http://www.w3.org/2000/svg', v = document.createElementNS(N, 'svg'), y = mix.world.map(r => r[1 + s.mix]), m = Math.max(...y), p = y.map((q, i) => `${(i / (y.length - 1) * 300).toFixed(1)},${(58 - q / m * 54).toFixed(1)}`).join(' ');
  v.setAttribute('viewBox', '0 0 300 60'); v.setAttribute('preserveAspectRatio', 'none'); v.setAttribute('role', 'img'); v.setAttribute('aria-label', `World electricity from ${s.name.toLowerCase()}, 1985 to 2025, from ${fmt(y[0])} to ${fmt(y.at(-1))} TWh`);
  for (const [t, a] of [['polygon', { points: `0,60 ${p} 300,60`, fill: s.color, opacity: .16 }], ['polyline', { points: p, fill: 'none', stroke: s.color, 'stroke-width': 2, 'vector-effect': 'non-scaling-stroke' }]]) { const e = document.createElementNS(N, t); for (const k in a) e.setAttribute(k, a[k]); v.append(e); }
  return [v, y];
}
function divePanel(s) {
  const P = $('#dive'); P.style.setProperty('--c', s.color); $('#d-name').textContent = s.name; $('#d-line').textContent = s.line; P.scrollTop = 0;
  const ol = $('#steps'); ol.replaceChildren(); stage.steps.forEach((q, i) => { const li = el('li'), b = el('button', '', q.title); b.id = 'step-' + (i + 1); b.onclick = () => { stopTour(); goStep(S.step === i ? -1 : i); }; li.append(b, el('p', '', q.text)); ol.append(li); });
  const f = $('#facts'), v = world[2025][s.mix], t = topMakers(s)[0], [g, y] = spark(s); f.replaceChildren();
  const fact = (a, b) => { const d = el('div'); d.append(el('dt', '', a), el('dd', '', b)); return d; }; const dl = el('dl'); dl.append(fact('Share of world electricity, 2025', pct(v / sum(world[2025]))), fact('Largest producer', `${t[0]}, ${fmt(t[1])} TWh`)); f.append(dl);
  const h = el('div', 'cap'); h.append(el('span', '', `1985: ${fmt(y[0])} TWh`), el('span', '', `2025: ${fmt(y.at(-1))} TWh`)); f.append(g, h, el('h3', '', 'Carbon over the whole life cycle'), bars([[s.name, s.co2, s.color, `${s.co2} g per kWh`], ...(s.id === 'coal' ? [['Wind', 11, '#8b98ab', '11 g']] : [['Coal', 820, '#8b98ab', '820 g']])]));
  stepLabels.forEach(l => l.remove()); stepLabels = stage.steps.map((q, i) => { const b = el('button', 'sl'); b.style.setProperty('--c', s.color); b.append(el('i', '', i + 1), el('span', '', q.title)); b.onclick = () => { stopTour(); goStep(i); }; labels.append(b); return b; });
}
function goStep(i) { S.step = i; [...$('#steps').children].forEach((l, k) => { l.classList.toggle('on', k === i); l.firstChild.setAttribute('aria-expanded', k === i); }); stepLabels.forEach((l, k) => l.classList.toggle('on', k === i)); const q = stage.steps[i]; if (q) { fly(q.cam, q.look, 2000); $('#steps').children[i].scrollIntoView({ block: 'nearest', behavior: calm ? 'auto' : 'smooth' }); } else fly(...stage.home, 1800); }
let tour; function stopTour() { clearTimeout(tour); tour = 0; $('#tour').textContent = 'Play the tour'; }
$('#tour').onclick = () => { if (tour) return stopTour(); const n = i => { if (S.view !== 'dive') return; if (i >= stage.steps.length) { stopTour(); goStep(-1); return; } goStep(i); tour = setTimeout(n, 8500, i + 1); }; n(S.step + 1 < stage.steps.length ? S.step + 1 : 0); $('#tour').textContent = 'Stop the tour'; };

/* ---------- travelling between orbit and ground ---------- */
const pmrem = new THREE.PMREMGenerator(renderer);
function mount(s) {
  unmount(); stage = BUILD[s.id](); stage.scene = new THREE.Scene(); stage.scene.fog = stage.fog; stage.g.traverse(o => { if (o.userData.fog) o.userData.fog.value.copy(stage.fog.color); });
  const es = new THREE.Scene(); es.add(stage.sky.mesh); for (const [x, y, z, w, h, k] of [[-40, 50, 60, 60, 14, 5], [60, 40, 30, 14, 50, 3], [0, -60, 0, 400, 400, .04]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, z === 0 ? w : 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(k, k, k) })); if (z === 0) b.scale.y = .01; b.position.set(x, y, z); if (z) b.lookAt(0, 0, 0); es.add(b); }
  stage.env = pmrem.fromScene(es, .015, .1, 3000); stage.scene.environment = stage.env.texture; stage.scene.environmentIntensity = .75; stage.g.add(stage.sky.mesh); stage.scene.add(stage.g);
  rp.scene = stage.scene; bloom.strength = .42; bloom.threshold = .95; bloom.radius = .65; ctl.autoRotate = false; ctl.minDistance = 10; ctl.maxDistance = 170; ctl.minPolarAngle = .3; ctl.maxPolarAngle = stage.under ? 1.95 : 1.53; ctl.minAzimuthAngle = stage.under ? -1.25 : -Infinity; ctl.maxAzimuthAngle = stage.under ? 1.25 : Infinity;
  cam.near = .5; const [p, l] = stage.home; ctl.target.copy(l); cam.position.copy(l).add(p.clone().sub(l).multiplyScalar(fit() * 1.9)); cam.lookAt(l);
}
function unmount() { if (!stage) return; stage.scene?.traverse(o => { o.geometry?.dispose(); o.dispose?.(); }); stage.env?.dispose(); stage = null; }
function setView(v) { S.view = v; document.body.dataset.view = v; $('#dive').hidden = v !== 'dive'; $('#head').hidden = v === 'dive'; $('#tip').hidden = true; ringLabels.forEach(l => { l.hidden = true; }); if (v !== 'dive') { stepLabels.forEach(l => l.remove()); stepLabels = []; } card(); if (v === 'dive') $('#card').hidden = true; frameUI(); }
async function dive(s) {
  if (S.busy || (S.view === 'dive' && S.source === s)) return; S.busy = true; stopTour(); flight?.stop(); ctl.enabled = false; sound.whoosh(); sound.tone(s);
  if (S.view === 'orbit') { const b = best(s), a = cam.position.clone(), to = ll(b.lat, b.lon, 10.6), d0 = a.length(), q = new THREE.Quaternion().setFromUnitVectors(a.clone().normalize(), to.clone().normalize()), I = new THREE.Quaternion(), t = new THREE.Quaternion(); await tween(1700, k => { cam.position.copy(a).applyQuaternion(t.slerpQuaternions(I, q, Math.min(1, k * 1.5))).setLength(lerp(d0, 10.7, k ** 1.6)); lens.uniforms.b.value = k ** 3 * .55; lens.uniforms.w.value = Math.max(0, k - .75) * 4; }, t => t * t); }
  else await tween(520, k => { lens.uniforms.b.value = k * .5; lens.uniforms.w.value = k; });
  S.source = s; S.country = null; S.step = -1; mount(s); setView('dive'); divePanel(s); for (const q of SOURCES) q.btn.setAttribute('aria-pressed', q === s); route(); s.btn.scrollIntoView({ block: 'nearest', inline: 'center' }); off.x = off.tx; off.y = off.ty;
  try { await renderer.compileAsync(stage.scene, cam); } catch {}
  clock.last = 0; const [p, l] = stage.home; fly(p, l, 2600); tween(1500, k => { lens.uniforms.b.value = (1 - k) * .5; lens.uniforms.w.value = 1 - k; }, t => 1 - (1 - t) ** 2); S.busy = false;
}
async function ascend() {
  if (S.busy || S.view !== 'dive') return; S.busy = true; stopTour(); flight?.stop(); ctl.enabled = false; sound.whoosh(); const p = cam.position.clone();
  await tween(900, k => { cam.position.copy(p).add(V(0, k * 60, 0)); lens.uniforms.b.value = k * .5; lens.uniforms.w.value = k ** 3; });
  const s = S.source; unmount(); rp.scene = orbitScene; orbitCam(); cam.position.copy(ll(...VIEW[s.id], 12)); setView('orbit'); globe.setRoutes(s); globe.filter(s); globe.show(); route(); orbitTo(cam.position, 35 * fit(), 2200); tween(1300, k => { lens.uniforms.b.value = (1 - k) * .5; lens.uniforms.w.value = 1 - k; }, t => 1 - (1 - t) ** 2); S.busy = false;
}
function orbitCam() { bloom.strength = .38; bloom.threshold = .72; bloom.radius = .6; cam.near = .1; ctl.target.set(0, 0, 0); ctl.minDistance = 13.5; ctl.maxDistance = 75; ctl.minPolarAngle = .15; ctl.maxPolarAngle = 3; ctl.minAzimuthAngle = -Infinity; ctl.maxAzimuthAngle = Infinity; ctl.autoRotate = !calm; ctl.autoRotateSpeed = -.35; }

/* ---------- address: #solar is a source in orbit, #inside-solar is its plant ---------- */
let own = ''; function route() { const h = S.view === 'dive' ? 'inside-' + S.source.id : S.source ? S.source.id : ''; own = h; if (location.hash.slice(1) !== h) try { history.replaceState(null, '', h ? '#' + h : location.pathname + location.search); } catch { location.hash = h; } }
function follow() { const h = location.hash.slice(1); if (h === own) return; const s = src(h.replace('inside-', '')); if (h.startsWith('inside-') && s) dive(s); else if (S.view === 'dive') ascend(); else pickSource(s || null); }
addEventListener('hashchange', follow);

/* ---------- pointer on the globe ---------- */
const ray = new THREE.Raycaster(), mp = new THREE.Vector2(), tip = $('#tip'), catchEl = $('#ui-catch'); let ptr = null, downAt = null, tmp = V(0, 0, 0), vp = new THREE.Matrix4();
const castAt = (x, y) => { mp.set(x / W * 2 - 1, 1 - y / H * 2); ray.setFromCamera(mp, cam); const seg = ray.intersectObjects(globe.segs.map(s => s.mesh))[0], e = ray.intersectObject(globe.earth)[0]; if (seg && (!e || seg.distance < e.distance)) return { seg: globe.segs.find(s => s.mesh === seg.object) }; if (!e) return {}; const n = e.point.normalize(), lat = 90 - Math.acos(n.y) * 180 / Math.PI; let lon = Math.atan2(n.z, -n.x) * 180 / Math.PI - 180; if (lon < -180) lon += 360; return { country: countryAt(borders.countries, lat, lon), n }; };
function nearPlant(x, y) { vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); const P = globe.pos, c = cam.position; let b = 110, k = -1; for (let i = 0; i < plants.length; i++) { if (!globe.visible(plants[i].f)) continue; const X = P[i * 3], Y = P[i * 3 + 1], Z = P[i * 3 + 2]; if (X * (c.x - X) + Y * (c.y - Y) + Z * (c.z - Z) < 0) continue; tmp.set(X, Y, Z).applyMatrix4(vp); const d = ((tmp.x + 1) * W / 2 - x) ** 2 + ((1 - tmp.y) * H / 2 - y) ** 2; if (d < b) { b = d; k = i; } } return plants[k]; }
let hovC; function hoverNow() { if (!ptr || S.view !== 'orbit' || S.busy || downAt) return; const { x, y } = ptr; ptr = null; const h = castAt(x, y), p = h.n && nearPlant(x, y); if (h.country !== hovC) { hovC = h.country; globe.hover(hovC); }
  catchEl.style.cursor = h.seg || h.country ? 'pointer' : 'grab'; tip.replaceChildren(); if (p) { const s = SOURCES.find(q => q.fuel === p.f); tip.append(el('b', '', p.name), el('span', '', `${s.name}, ${fmt(p.mw)} MW, ${p.country}`)); } else if (h.country) tip.append(el('b', '', mix.countries[h.country.name]?.[0] || h.country.name)); else if (h.seg) tip.append(el('b', '', `${h.seg.name}, ${pct(h.seg.share)}`)); tip.hidden = !tip.childNodes.length; tip.style.transform = `translate(${Math.min(x + 16, W - 250)}px,${Math.min(y + 14, H - 90)}px)`; }
catchEl.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') ptr = { x: e.clientX, y: e.clientY }; }); catchEl.addEventListener('pointerleave', () => { ptr = null; tip.hidden = true; globe.hover(hovC = null); });
catchEl.addEventListener('pointerdown', e => { downAt = [e.clientX, e.clientY]; tip.hidden = true; ctl.autoRotate = false; if (flight && !S.busy) { flight.stop(); ctl.enabled = true; } });
addEventListener('pointerup', e => { const d = downAt; downAt = null; if (!d || Math.hypot(e.clientX - d[0], e.clientY - d[1]) > 6 || S.view !== 'orbit' || S.busy) return; const h = castAt(e.clientX, e.clientY); if (h.seg) pickSource(src(h.seg.ids[0])); else if (h.country) pickCountry(h.country); else if (S.source) pickSource(null); else pickCountry(null); });

/* ---------- controls ---------- */
sel.onchange = () => { const c = borders.countries.find(q => q.name === sel.value); pickCountry(c || null); };
$('#year').oninput = e => { stopYears(); S.year = +e.target.value; refreshMix(); };
let yt; const stopYears = () => { clearInterval(yt); yt = 0; $('#play').textContent = 'Play'; $('#play').setAttribute('aria-label', 'Play years'); };
$('#play').onclick = () => { if (yt) return stopYears(); if (S.year >= 2025) S.year = 1984; $('#play').textContent = 'Pause'; $('#play').setAttribute('aria-label', 'Pause years'); yt = setInterval(() => { S.year++; refreshMix(); if (S.year >= 2025) stopYears(); }, 260); };
document.querySelectorAll('#mode button').forEach(b => { b.onclick = () => { S.mode = b.dataset.m; stopYears(); S.year = 2025; refreshMix(); }; });
$('#back').onclick = ascend; $('#close').onclick = () => { S.country ? pickCountry(null) : pickSource(null); orbitTo(cam.position, 36 * fit()); }; $('#about').onclick = () => $('#info').showModal(); $('#info-x').onclick = () => $('#info').close();
$('#snd').onclick = () => { const on = sound.toggle(S.source); $('#snd').setAttribute('aria-pressed', on); $('#snd').textContent = on ? 'Sound on' : 'Sound off'; };
const full = $('#full'); if (!document.documentElement.requestFullscreen) full.hidden = true; full.onclick = () => { (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => { full.hidden = true; }); }; document.addEventListener('fullscreenchange', () => { full.textContent = document.fullscreenElement ? 'Exit full screen' : 'Full screen'; });
addEventListener('keydown', e => { if (/INPUT|SELECT/.test(e.target.tagName) || $('#info').open) return; if (e.key === 'Escape') S.view === 'dive' ? ascend() : (S.source || S.country) && $('#close').click(); if (S.view === 'dive' && !S.busy && /Arrow(Left|Right)/.test(e.key)) { stopTour(); const n = stage.steps.length; goStep(clamp(S.step + (e.key === 'ArrowRight' ? 1 : -1), 0, n - 1)); } });

/* ---------- frame loop ---------- */
const place = (l, p, hide) => { tmp.copy(p).project(cam); const x = (tmp.x + 1) * W / 2, y = (1 - tmp.y) * H / 2; hide = hide || tmp.z > 1 || x < 0 || x > W || y < 0 || y > H; l.hidden = hide; if (!hide) l.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) ${l.className.startsWith('sl') ? 'translate(-20px,-50%)' : 'translate(-50%,-50%)'}`; return [x, y]; };
const clock = { t: 0, last: 0, slow: 0, n: 0 }, keep = V(0, 0, 0), w3 = V(0, 0, 0);
function frame(now) {
  requestAnimationFrame(frame); const raw = clock.last ? (now - clock.last) / 1000 : .016, dt = Math.min(raw, .05); clock.last = now; const mdt = calm ? dt * .25 : dt; clock.t += mdt;
  // lower the resolution when the device can't keep up
  if (document.visibilityState === 'visible' && !S.busy && raw < .5) { clock.slow = clock.slow * .96 + raw * .04; if (++clock.n > 90 && clock.slow > .03 && dpr > .75) { dpr = Math.max(.75, dpr * .8); clock.n = 0; size(); } }
  for (const o of [...tw]) { o.t += Math.min(raw, .1) * 1000; const k = Math.min(1, o.t / o.ms); o.fn(o.e(k)); if (k >= 1) { tw.delete(o); o.res(); } }
  if (Math.abs(off.x - off.tx) + Math.abs(off.y - off.ty) > .2 || cam.view?.fullWidth !== W || cam.view?.fullHeight !== H || cam.userData.n !== cam.near) { const k = Math.min(1, dt * 5); off.x = lerp(off.x, off.tx, k); off.y = lerp(off.y, off.ty, k); cam.userData.n = cam.near; cam.setViewOffset(W, H, off.x, off.y, W, H); }
  const o = S.view === 'orbit'; if (ctl.enabled) ctl.update(dt); else cam.lookAt(ctl.target); keep.copy(cam.position);
  if (!o && !calm) { const d = cam.position.distanceTo(ctl.target) * .022; cam.translateX(Math.sin(clock.t * .23) * d); cam.translateY(Math.sin(clock.t * .17) * d * .5); cam.lookAt(ctl.target); }
  cam.updateMatrixWorld();
  if (o) { hoverNow(); globe.update(clock.t, mdt, cam); const seen = []; globe.segs.forEach((s, i) => { w3.copy(s.mid).applyEuler(globe.ring.rotation); const l = ringLabels[i], c = cam.position, D = c.length(), f = w3.clone().sub(c), n = f.length(); f.divideScalar(n); const b = -c.dot(f), hid = D * D - b * b < R * R && b < n; const q = place(l, w3, hid || S.busy || (s.to ?? 1) < 1 || (s.share < .02 && !S.source) || D < 20); if (!l.hidden) { if ((wide() ? (q[0] < 440 && q[1] < 420) || (!$('#card').hidden && q[0] > W - 390) : q[1] < 230 || q[1] > H - 160) || seen.some(([x, y]) => Math.abs(x - q[0]) < 74 && Math.abs(y - q[1]) < 44)) l.hidden = true; else seen.push(q); } }); }
  else if (stage) { stage.update(clock.t, mdt); stage.steps.forEach((q, i) => stepLabels[i] && (() => { const [x, y] = place(stepLabels[i], q.at, S.busy); if (wide() ? x < 400 || y > H - 112 : y > H * .5) stepLabels[i].hidden = true; })()); }
  lens.uniforms.t.value = now % 1000 / 1000; renderer.setRenderTarget(msaa); renderer.clear(); renderer.render(rp.scene, cam); renderer.setRenderTarget(null); comp.render(dt); cam.position.copy(keep);
}
$('#view').addEventListener('webglcontextlost', e => { e.preventDefault(); self.bootFail('The graphics stopped, usually because the device ran low on memory. Close some tabs and reload the page.'); });
addEventListener('resize', size); orbitCam(); cam.position.copy(ll(24, 62)).setLength(62); size(); off.x = off.tx; off.y = off.ty; refreshMix(); setView('orbit');
requestAnimationFrame(t => { frame(t); document.body.classList.add('ready');  own = '~'; const h = location.hash.slice(1); if (h) follow(); else orbitTo(ll(20, 78), 36 * fit(), 3600); });
self.energyWorld = { S, dive, ascend, goStep, cam, ctl, globe, renderer, get stage() { return stage; } };
