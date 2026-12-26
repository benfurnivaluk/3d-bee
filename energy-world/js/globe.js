// Earth, the real power plants on it, borders, fuel routes and the energy-mix ring.
import * as THREE from './three/three.module.min.js';
import { V, rnd, tex, Flow, curve, clamp } from './kit.js';
import { SOURCES, ROUTES, route } from './content.js';
export const R = 10;
export const ll = (lat, lon, r = R) => { const p = (lon + 180) * Math.PI / 180, t = (90 - lat) * Math.PI / 180; return V(-Math.cos(p) * Math.sin(t) * r, Math.cos(t) * r, Math.sin(p) * Math.sin(t) * r); };
const byFuel = Object.fromEntries(SOURCES.map(s => [s.fuel, s]));

export function decodeBorders(t) {
  const [sx, sy] = t.transform.scale, [tx, ty] = t.transform.translate;
  const arcs = t.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => [(x += dx) * sx + tx, (y += dy) * sy + ty]); });
  const ring = ids => { const o = []; ids.forEach((i, k) => { const a = i < 0 ? arcs[~i].slice().reverse() : arcs[i]; o.push(...(k ? a.slice(1) : a)); }); return o; };
  const countries = t.objects.countries.geometries.map(g => {
    const polys = (g.type === 'Polygon' ? [g.arcs] : g.arcs).map(p => p.map(ring));
    let best = null, area = -1; const boxes = polys.map(p => { let a = 180, b = 90, c = -180, d = -90; for (const [x, y] of p[0]) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } const s = (c - a) * (d - b) * Math.cos((b + d) / 2 * Math.PI / 180); if (s > area) { area = s; best = [(b + d) / 2, (a + c) / 2]; } return [a, b, c, d]; });
    return { name: g.n, polys, boxes, center: best, area };
  });
  return { arcs, countries };
}
export function countryAt(cs, lat, lon) {
  const hit = r => { let k = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [x, y] = r[i], [u, v] = r[j]; if ((y > lat) !== (v > lat) && lon < (u - x) * (lat - y) / (v - y) + x) k = !k; } return k; };
  return cs.find(c => c.polys.some((p, i) => { const b = c.boxes[i]; return lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3] && hit(p[0]) && !p.slice(1).some(hit); }));
}
const lines = (rings, r) => { const v = []; for (const g of rings) for (let i = 0; i < g.length - 1; i++) { if (Math.abs(g[i][0] - g[i + 1][0]) > 90) continue; const a = ll(g[i][1], g[i][0], r), b = ll(g[i + 1][1], g[i + 1][0], r); v.push(a.x, a.y, a.z, b.x, b.y, b.z); } return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); };

export function buildGlobe({ day, night, relief, plants, borders }) {
  const g = new THREE.Group(), sun = { value: V(1, 0, 0) }, time = { value: 0 };
  /* Earth */
  const em = new THREE.ShaderMaterial({
    uniforms: { d: { value: day }, n: { value: night }, h: { value: relief }, s: sun, dim: { value: 1 } },
  });
  em.vertexShader = `varying vec2 u;varying vec3 w,nn;void main(){u=uv;nn=normalize(position);vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}`;
  em.fragmentShader = `uniform sampler2D d,n,h;uniform vec3 s;uniform float dim;varying vec2 u;varying vec3 w,nn;
    void main(){vec3 N=normalize(nn),E=normalize(cross(vec3(0.,1.,0.),N)+vec3(1e-5,0.,0.)),T=cross(N,E);vec2 e=vec2(1./2048.,1./1024.);
    float a=texture2D(h,u).r,b=texture2D(h,u+vec2(e.x,0.)).r,c=texture2D(h,u+vec2(0.,e.y)).r;vec3 M=normalize(N-(E*(b-a)+T*(c-a))*5.);
    vec3 v=normalize(cameraPosition-w);float l=dot(N,s),L=max(dot(M,s),0.)*smoothstep(-.12,.2,l);
    vec3 dc=texture2D(d,u).rgb;float sea=smoothstep(1.25,1.9,(dc.b+.002)/(dc.r+.002));
    vec3 col=dc*L*1.7+vec3(1.,.85,.65)*pow(max(dot(reflect(-s,M),v),0.),38.)*sea*1.1*smoothstep(0.,.2,l);
    vec3 nt=texture2D(n,u).rgb;float lum=max(nt.r-.03,0.);vec3 base=mix(vec3(.0025,.007,.017),vec3(.012,.023,.036)*(1.+a*3.),1.-sea)*(.75+.8*max(dot(M,normalize(v+vec3(0.,.6,0.))),0.));
    float nk=(1.-smoothstep(-.12,.22,l));col+=nk*(base+pow(lum,1.35)*vec3(5.,3.1,1.5)*dim);
    float f=pow(clamp(1.-dot(N,v),0.,1.),3.2);col+=f*mix(vec3(.05,.14,.3),vec3(.35,.7,1.3),smoothstep(-.3,.6,l));gl_FragColor=vec4(col,1.);}`;
  const earth = new THREE.Mesh(new THREE.SphereGeometry(R, 128, 96), em); g.add(earth);
  const air = new THREE.Mesh(new THREE.SphereGeometry(R * 1.16, 96, 64), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { s: sun },
    vertexShader: `varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 s;varying vec3 w;void main(){vec3 d=normalize(w-cameraPosition);float b=length(cross(cameraPosition,d));float h=clamp((b-9.95)/1.6,0.,1.);vec3 p=cameraPosition+d*dot(-cameraPosition,d);float l=dot(normalize(p),s);
      gl_FragColor=vec4(mix(vec3(.05,.16,.38),vec3(.4,.8,1.5),smoothstep(-.2,.8,l))*pow(max(1.-h,0.),5.)*(.45+smoothstep(-.35,.9,l)*1.3),1.);}`,
  })); g.add(air);
  /* stars */
  { const n = 5200, p = new Float32Array(n * 3), c = new Float32Array(n * 3), a = new Float32Array(n).fill(1); for (let i = 0; i < n; i++) { const v = V(rnd(-1, 1), rnd(-1, 1) * (i % 3 ? .25 : 1), rnd(-1, 1)).normalize().applyAxisAngle(V(1, 0, .3).normalize(), .9).multiplyScalar(900); p.set([v.x, v.y, v.z], i * 3); const k = rnd() ** 4 * 1.5 + .12, t = rnd(); c.set([k * (.8 + t * .3), k * .9, k * (1.2 - t * .3)], i * 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(p, 3)); geo.setAttribute('color', new THREE.BufferAttribute(c, 3)); g.add(new THREE.Points(geo, new THREE.PointsMaterial({ size: 2.1, sizeAttenuation: false, vertexColors: true, map: tex.soft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))); }
  /* borders */
  const bl = new THREE.LineSegments(lines(borders.arcs, R * 1.0015), new THREE.LineBasicMaterial({ color: '#6fa8cf', transparent: true, opacity: .2, depthWrite: false })); g.add(bl);
  const pick = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: new THREE.Color('#fff').multiplyScalar(1.8) })), hov = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: '#cfe9ff', transparent: true, opacity: .75 })); pick.frustumCulled = hov.frustumCulled = false; g.add(pick, hov);
  const outline = (o, c, r) => { o.geometry.dispose(); o.geometry = c ? lines(c.polys.flat(), r) : new THREE.BufferGeometry(); };
  /* plants: a beam of light for each, height by capacity */
  const n = plants.length, bg = new THREE.CylinderGeometry(.35, 1, 1, 5, 1, true).translate(0, .5, 0), D = new THREE.Object3D();
  const on = Object.fromEntries(SOURCES.map(s => [s.fuel, 1])), onv = { value: new Float32Array(9).fill(1) }, grow = { value: 0 };
  const bm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { on: onv, grow, time },
    vertexShader: `attribute vec3 c;attribute vec2 k;uniform float on[9];uniform float grow,time;varying vec3 vc;varying float y;void main(){int q=int(k.x+.5);float o=0.;for(int i=0;i<9;i++)if(i==q)o=on[i];y=position.y;float s=clamp(grow*2.2-k.y,0.,1.);vc=c*(.7+.3*sin(time*1.7+k.y*40.))*o;
      vec3 p=position*vec3(1.,s*o,1.);if(o<.01)p*=0.;gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(p,1.);}`,
    fragmentShader: `varying vec3 vc;varying float y;void main(){gl_FragColor=vec4(vc*(pow(clamp(1.-y,0.,1.),1.8)*.62+.03),1.);}`,
  });
  const beams = new THREE.InstancedMesh(bg, bm, n), c = new Float32Array(n * 3), k = new Float32Array(n * 2), C = new THREE.Color(), pos = new Float32Array(n * 3);
  plants.forEach((p, i) => { const v = ll(p.lat, p.lon); pos.set([v.x, v.y, v.z], i * 3); D.position.copy(v); D.quaternion.setFromUnitVectors(V(0, 1, 0), v.clone().normalize()); const s = Math.sqrt(p.mw / 22500), w = .009 + s * .045; D.scale.set(w, .05 + s * 2.3, w); D.updateMatrix(); beams.setMatrixAt(i, D.matrix); C.set(byFuel[p.f].color); c.set([C.r, C.g, C.b], i * 3); k.set([p.f, (p.lon + 180) / 360], i * 2); });
  bg.setAttribute('c', new THREE.InstancedBufferAttribute(c, 3)); bg.setAttribute('k', new THREE.InstancedBufferAttribute(k, 2)); beams.frustumCulled = false; g.add(beams);
  /* routes */
  const rg = new THREE.Group(); g.add(rg); let flows = [];
  const setRoutes = s => {
    rg.traverse(o => o.geometry?.dispose()); rg.clear(); flows = [];
    for (const q of ROUTES[s?.id] || []) {
      const [a, b] = route(q).map(p => ll(...p)), an = a.angleTo(b), pts = []; for (let i = 0; i <= 24; i++) { const t = i / 24, sn = Math.sin(an); pts.push(a.clone().multiplyScalar(Math.sin((1 - t) * an) / sn).addScaledVector(b, Math.sin(t * an) / sn).setLength(R * (1.004 + Math.sin(t * Math.PI) * Math.min(.34, an * .22)))); }
      const cv = curve(...pts); rg.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(cv.getPoints(90)), new THREE.LineBasicMaterial({ color: s.color, transparent: true, opacity: .5, depthWrite: false })));
      flows.push(new Flow(rg, cv, { n: Math.round(14 + an * 14), size: .17, speed: .09 / Math.max(.4, an), c0: '#fff', c1: s.color, spread: .015, k: 1.6 }));
    }
  };
  /* ring */
  const ring = new THREE.Group(); ring.rotation.set(.3, 0, -.16); g.add(ring); let segs = [];
  for (const [r, o] of [[13.1, .22], [15.45, .32]]) ring.add(new THREE.Mesh(new THREE.RingGeometry(r, r + .025, 240).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#9fd0f0', transparent: true, opacity: o, side: THREE.DoubleSide, depthWrite: false })));
  { const v = []; for (let i = 0; i < 200; i++) { const a = i / 200 * 6.2832, r = i % 10 ? 13.28 : 13.5; v.push(Math.cos(a) * 13.13, 0, Math.sin(a) * 13.13, Math.cos(a) * r, 0, Math.sin(a) * r); } ring.add(new THREE.LineSegments(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(v, 3)), new THREE.LineBasicMaterial({ color: '#7fb4d6', transparent: true, opacity: .5 }))); }
  const setRing = items => { // [{id, color, share}]
    segs.forEach(s => { ring.remove(s.mesh); s.mesh.geometry.dispose(); }); let a = -2.2; const G = .016;
    segs = items.map(it => {
      const w = it.share * Math.PI * 2, a0 = a + Math.min(G, w * .2), a1 = a + w - Math.min(G, w * .2), sh = new THREE.Shape(); sh.absarc(0, 0, 15.1, a0, a1, false); sh.absarc(0, 0, 13.85, a1, a0, true);
      const geo = new THREE.ExtrudeGeometry(sh, { depth: .26, bevelEnabled: false, curveSegments: Math.max(3, Math.ceil(w * 40)) }); geo.rotateX(Math.PI / 2);
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ transparent: true, side: THREE.DoubleSide, uniforms: { c: { value: new THREE.Color(it.color) }, o: { value: 1 }, time }, vertexShader: `varying vec3 p,n;void main(){p=position;n=normal;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: `uniform vec3 c;uniform float o,time;varying vec3 p,n;void main(){float r=length(p.xz),a=atan(p.z,p.x);float e=(1.-smoothstep(.0,.1,min(15.1-r,r-13.85)));float q=smoothstep(.75,1.,sin(a*14.-time*1.6));float t=step(.5,abs(n.y));float k=mix(.95,.42+e*1.1+q*.16+.05*step(.5,fract(r*9.)),t);gl_FragColor=vec4(c*k*o,mix(.95,.86,t)*max(o,.35));}` }));
      ring.add(m); const am = a + w / 2; a += w; return { ...it, mesh: m, mid: V(Math.cos(am) * 16.4, 0, Math.sin(am) * 16.4) };
    });
  };
  return {
    group: g, earth, pos, beams, ring, sun, get segs() { return segs; }, setRing, setRoutes,
    select: c => outline(pick, c, R * 1.004), hover: c => outline(hov, c, R * 1.003),
    filter: s => { SOURCES.forEach(q => { on[q.fuel] = !s || s === q ? 1 : 0; }); segs.forEach(q => { q.to = !s || q.ids.includes(s.id) ? 1 : .22; }); }, visible: f => on[f] > 0,
    show() { grow.value = 0; },
    update(t, dt, cam) {
      time.value = t; grow.value = Math.min(1.5, grow.value + dt * .55);
      sun.value.set(-.82, .42, -.42).normalize().applyQuaternion(cam.quaternion);
      for (let i = 0; i < 9; i++) onv.value[i] += (on[i] - onv.value[i]) * Math.min(1, dt * 6);
      const an = Object.values(on).every(Boolean); em.uniforms.dim.value += ((an ? 1 : .3) - em.uniforms.dim.value) * Math.min(1, dt * 4);
      segs.forEach(s => { const u = s.mesh.material.uniforms.o; u.value += ((s.to ?? 1) - u.value) * Math.min(1, dt * 7); });
      flows.forEach(f => f.update(t, dt));
    },
  };
}
