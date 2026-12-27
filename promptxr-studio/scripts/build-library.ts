/**
 * Generates the bundled asset library: models, textures and sounds.
 * Everything is original to this project and released under CC0-1.0.
 * Needs ffmpeg (only to regenerate; the results are committed).
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import * as T from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const OUT = join(import.meta.dirname, '..', 'library');
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const catalog: object[] = [];
const licence = { name: 'CC0-1.0', author: 'PromptXR Studio', url: 'https://creativecommons.org/publicdomain/zero/1.0/' };

type Mat = { color: string; metal?: number; rough?: number; emissive?: string; flat?: boolean };
type Part = { geo: T.BufferGeometry; mat: Mat; at?: [number, number, number]; rot?: [number, number, number]; scale?: [number, number, number] };
const deg = Math.PI / 180;
const io = new NodeIO();

async function model(id: string, name: string, category: string, parts: Part[]) {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const mesh = doc.createMesh(name);
  const byMat = new Map<string, { mat: Mat; geos: T.BufferGeometry[] }>();
  for (const p of parts) {
    let g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    g.applyMatrix4(new T.Matrix4().compose(new T.Vector3(...(p.at ?? [0, 0, 0])), new T.Quaternion().setFromEuler(new T.Euler(...((p.rot ?? [0, 0, 0]).map((d) => d * deg) as [number, number, number]))), new T.Vector3(...(p.scale ?? [1, 1, 1]))));
    g.deleteAttribute('uv');
    if (p.mat.flat) { g.deleteAttribute('normal'); g.computeVertexNormals(); }
    const key = JSON.stringify(p.mat);
    if (!byMat.has(key)) byMat.set(key, { mat: p.mat, geos: [] });
    byMat.get(key)!.geos.push(g);
  }
  let triangles = 0;
  const box = new T.Box3();
  for (const { mat, geos } of byMat.values()) {
    const g = mergeVertices(mergeGeometries(geos)!, 1e-5);
    g.computeBoundingBox();
    box.union(g.boundingBox!);
    triangles += g.index!.count / 3;
    const lin = (hex: string) => { const c = new T.Color(hex); return [c.r, c.g, c.b] as [number, number, number]; };
    const m = doc.createMaterial().setBaseColorFactor([...lin(mat.color), 1]).setMetallicFactor(mat.metal ?? 0).setRoughnessFactor(mat.rough ?? 0.8);
    if (mat.emissive) m.setEmissiveFactor(lin(mat.emissive));
    const count = g.attributes.position.count;
    mesh.addPrimitive(doc.createPrimitive().setMaterial(m)
      .setIndices(doc.createAccessor().setType('SCALAR').setArray(count < 65536 ? new Uint16Array(g.index!.array) : new Uint32Array(g.index!.array)).setBuffer(buffer))
      .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.attributes.position.array)).setBuffer(buffer))
      .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(g.attributes.normal.array)).setBuffer(buffer)));
  }
  doc.getRoot().setDefaultScene(doc.createScene(name).addChild(doc.createNode(name).setMesh(mesh)));
  doc.getRoot().getAsset().copyright = 'CC0-1.0 PromptXR Studio';
  const file = `${id}.glb`;
  writeFileSync(join(OUT, file), await io.writeBinary(doc));
  const r = (n: number) => Math.round(n * 1000) / 1000;
  const s = box.getSize(new T.Vector3()), c = box.getCenter(new T.Vector3());
  catalog.push({ id, name, category, kind: 'model', source: 'library', uri: `library/${file}`, mime: 'model/gltf-binary', sizeBytes: statSync(join(OUT, file)).size, licence, placeholder: id === 'lib_placeholder', stats: { triangles, drawCalls: byMat.size, boundsSize: [r(s.x), r(s.y), r(s.z)], boundsCenter: [r(c.x), r(c.y), r(c.z)] } });
}

const cyl = (rt: number, rb: number, h: number, seg = 24) => new T.CylinderGeometry(rt, rb, h, seg);
const box = (x: number, y: number, z: number) => new T.BoxGeometry(x, y, z);
const ball = (r: number, a = 24, b = 16) => new T.SphereGeometry(r, a, b);
const lathe = (pts: [number, number][], seg = 32) => new T.LatheGeometry(pts.map(([x, y]) => new T.Vector2(x, y)), seg);
const torus = (r: number, t: number, a = 10, b = 40) => new T.TorusGeometry(r, t, a, b);
const wood: Mat = { color: '#8a5a35', rough: 0.75 }, darkWood: Mat = { color: '#5e3b22', rough: 0.8 }, gold: Mat = { color: '#d4a93a', metal: 0.8, rough: 0.35 }, steel: Mat = { color: '#aeb4bb', metal: 0.7, rough: 0.35 }, black: Mat = { color: '#22252a', rough: 0.55 }, white: Mat = { color: '#f2f1ec', rough: 0.7 }, leaf: Mat = { color: '#4d8a3f', rough: 0.95, flat: true }, stone: Mat = { color: '#cfc7b8', rough: 0.9 };

await model('lib_pedestal', 'Pedestal', 'Display', [{ geo: box(0.5, 0.06, 0.5), mat: white, at: [0, 0.03, 0] }, { geo: box(0.42, 0.83, 0.42), mat: white, at: [0, 0.475, 0] }, { geo: box(0.52, 0.06, 0.52), mat: white, at: [0, 0.92, 0] }]);
await model('lib_bench', 'Bench', 'Furniture', [{ geo: box(1.6, 0.07, 0.42), mat: wood, at: [0, 0.43, 0] }, { geo: box(0.08, 0.4, 0.38), mat: black, at: [-0.65, 0.2, 0] }, { geo: box(0.08, 0.4, 0.38), mat: black, at: [0.65, 0.2, 0] }]);
await model('lib_table', 'Table', 'Furniture', [{ geo: box(1.4, 0.05, 0.75), mat: wood, at: [0, 0.735, 0] }, ...[[-0.62, -0.3], [0.62, -0.3], [-0.62, 0.3], [0.62, 0.3]].map(([x, z]) => ({ geo: cyl(0.03, 0.025, 0.71, 10), mat: darkWood, at: [x, 0.355, z] as [number, number, number] }))]);
{
  // Globe: land is drawn as raised patches so no texture is needed.
  const land: Part[] = ([[40, -100, 0.075, 1.25], [55, -110, 0.07, 1.2], [25, -102, 0.035, 1], [5, -65, 0.05, 1], [-15, -58, 0.07, 1], [-38, -68, 0.03, 1], [72, -40, 0.045, 1], [50, 15, 0.055, 1.2], [62, 25, 0.045, 1], [15, 15, 0.08, 1.1], [-5, 23, 0.065, 1], [-24, 25, 0.045, 1], [58, 60, 0.08, 1.3], [60, 100, 0.09, 1.4], [35, 100, 0.08, 1.2], [28, 45, 0.04, 1], [21, 78, 0.045, 1], [12, 102, 0.035, 1], [-3, 115, 0.03, 1.4], [-25, 134, 0.065, 1.2], [-85, 0, 0.09, 1]] as const).map(([lat, lon, r, stretch]) => {
    const p = new T.Vector3().setFromSphericalCoords(0.195, (90 - lat) * deg, lon * deg);
    const g = new T.SphereGeometry(r, 12, 8); g.scale(stretch, 1, 0.13); g.lookAt(p.clone()); g.translate(p.x, p.y, p.z);
    return { geo: g, mat: { color: '#5f9950', rough: 0.9 }, at: [0, 0.36, 0], rot: [0, 0, -23] };
  });
  await model('lib_globe', 'Globe', 'Exhibits', [{ geo: ball(0.2, 40, 24), mat: { color: '#2d6da8', rough: 0.45 }, at: [0, 0.36, 0] }, ...land, { geo: new T.TorusGeometry(0.235, 0.009, 8, 40, Math.PI), mat: gold, at: [0, 0.36, 0], rot: [0, 0, -113] }, { geo: cyl(0.008, 0.008, 0.49, 8), mat: gold, at: [0, 0.36, 0], rot: [0, 0, -23] }, { geo: cyl(0.014, 0.02, 0.1, 12), mat: gold, at: [0, 0.075, 0] }, { geo: cyl(0.11, 0.13, 0.035, 32), mat: darkWood, at: [0, 0.0175, 0] }]);
}
await model('lib_vase', 'Painted vase', 'Exhibits', [
  { geo: lathe([[0, 0], [0.085, 0], [0.09, 0.02], [0.075, 0.05], [0.13, 0.14], [0.17, 0.26], [0.16, 0.36], [0.09, 0.44], [0.065, 0.49], [0.075, 0.54], [0.1, 0.565], [0.09, 0.57], [0.055, 0.52], [0.05, 0.47], [0, 0.46]], 40), mat: { color: '#b5562c', rough: 0.55 } },
  ...[[0.151, 0.19], [0.172, 0.27], [0.166, 0.34]].map(([r, y]) => ({ geo: torus(r, 0.007, 6, 48), mat: { color: '#1e1a18', rough: 0.6 }, at: [0, y, 0] as [number, number, number], rot: [90, 0, 0] as [number, number, number] })),
  ...Array.from({ length: 12 }, (_, i) => ({ geo: ball(0.016, 8, 6), mat: { color: '#1e1a18', rough: 0.6 }, at: [Math.sin(i * 30 * deg) * 0.166, 0.305, Math.cos(i * 30 * deg) * 0.166] as [number, number, number] })),
  { geo: torus(0.07, 0.011, 8, 20), mat: { color: '#1e1a18', rough: 0.6 }, at: [0.13, 0.44, 0], scale: [0.8, 1.1, 1] }, { geo: torus(0.07, 0.011, 8, 20), mat: { color: '#1e1a18', rough: 0.6 }, at: [-0.13, 0.44, 0], scale: [0.8, 1.1, 1] }]);
{
  const parts: Part[] = [];
  const turns = 3.1, steps = 92;
  for (let i = 0; i < steps; i++) {
    const t = i / steps, a = t * turns * Math.PI * 2, r = 0.022 * Math.exp(t * 2.25);
    parts.push({ geo: new T.TorusGeometry(r * 0.3, r * 0.17, 6, 12), mat: { color: i % 2 ? '#a5835b' : '#7f6040', rough: 0.7 }, at: [Math.cos(a) * r, 0.29 + Math.sin(a) * r, 0], rot: [0, (-a * 180) / Math.PI + 90, 0].map((v, k) => (k === 0 ? 0 : v)) as [number, number, number] });
    const g = ball(r * 0.36, 10, 8); parts[parts.length - 1] = { geo: g, mat: { color: i % 2 ? '#b08d63' : '#8a6a47', rough: 0.7 }, at: [Math.cos(a) * r, 0.29 + Math.sin(a) * r, 0], scale: [1, 1, 0.8] };
  }
  await model('lib_ammonite', 'Ammonite fossil', 'Exhibits', [...parts, { geo: box(0.24, 0.05, 0.14), mat: black, at: [0, 0.025, 0] }, { geo: cyl(0.01, 0.01, 0.1, 8), mat: steel, at: [0, 0.08, -0.03] }]);
}
await model('lib_sculpture', 'Knot sculpture', 'Exhibits', [{ geo: new T.TorusKnotGeometry(0.16, 0.042, 128, 14), mat: { color: '#b87333', metal: 0.75, rough: 0.3 }, at: [0, 0.32, 0] }, { geo: cyl(0.12, 0.13, 0.05, 32), mat: black, at: [0, 0.025, 0] }]);
await model('lib_rocket', 'Rocket', 'Exhibits', [{ geo: lathe([[0, 0.08], [0.06, 0.08], [0.085, 0.16], [0.09, 0.3], [0.075, 0.42], [0.06, 0.48]], 32), mat: white }, { geo: lathe([[0.06, 0.48], [0.035, 0.55], [0, 0.6]], 32), mat: { color: '#d64533', rough: 0.5 } }, { geo: lathe([[0, 0.08], [0.03, 0.08], [0.05, 0.03], [0.045, 0.03], [0, 0.07]], 24), mat: steel }, ...[0, 90, 180, 270].map((r) => ({ geo: new T.CylinderGeometry(0.11, 0.11, 0.012, 3), mat: { color: '#d64533', rough: 0.5 }, at: [Math.sin((r + 90) * deg) * 0.085, 0.1, Math.cos((r + 90) * deg) * 0.085] as [number, number, number], rot: [90, 0, r] as [number, number, number], scale: [0.6, 1, 1] as [number, number, number] })).map((p, i) => ({ ...p, rot: [0, i * 90, 0] as [number, number, number], geo: (() => { const g = new T.CylinderGeometry(0.1, 0.1, 0.012, 3); g.rotateX(Math.PI / 2); return g; })() })), { geo: torus(0.028, 0.008, 8, 24), mat: steel, at: [0, 0.36, 0.084] }, { geo: ball(0.026, 16, 10), mat: { color: '#3c7fb8', rough: 0.2 }, at: [0, 0.36, 0.078], scale: [1, 1, 0.5] }]);
{
  const rings = [[0.25, 0.3, '#cdb68a'], [0.305, 0.34, '#a8916a'], [0.35, 0.375, '#ddcba6']] as const;
  await model('lib_saturn', 'Saturn', 'Exhibits', [{ geo: ball(0.19, 40, 24), mat: { color: '#e0c07d', rough: 0.8 }, at: [0, 0.32, 0], scale: [1, 0.92, 1], rot: [0, 0, 20] }, ...[-0.06, 0.03, 0.09].map((y) => ({ geo: torus(Math.sqrt(0.19 ** 2 - y ** 2) - 0.002, 0.006, 6, 48), mat: { color: '#b98f4e', rough: 0.8 }, at: [-Math.sin(20 * deg) * y, 0.32 + y * 0.9, 0] as [number, number, number], rot: [90, 20, 0] as [number, number, number] })), ...rings.map(([a, b, color]) => ({ geo: lathe([[a, -0.002], [b, -0.002], [b, 0.002], [a, 0.002], [a, -0.002]], 56), mat: { color, rough: 0.9 }, at: [0, 0.32, 0] as [number, number, number], rot: [0, 0, 20] as [number, number, number] })), { geo: cyl(0.006, 0.006, 0.16, 8), mat: steel, at: [0, 0.08, 0] }, { geo: cyl(0.08, 0.09, 0.02, 24), mat: black, at: [0, 0.01, 0] }]);
}
await model('lib_telescope', 'Telescope', 'Exhibits', [{ geo: cyl(0.045, 0.04, 0.38, 24), mat: gold, at: [0, 0.42, 0], rot: [60, 0, 0] }, { geo: cyl(0.052, 0.052, 0.03, 24), mat: darkWood, at: [0, 0.515, 0.165], rot: [60, 0, 0] }, { geo: cyl(0.028, 0.025, 0.12, 20), mat: darkWood, at: [0, 0.305, -0.2], rot: [60, 0, 0] }, { geo: ball(0.03, 12, 8), mat: gold, at: [0, 0.38, 0] }, ...[0, 120, 240].map((a) => ({ geo: cyl(0.01, 0.014, 0.4, 8), mat: wood, at: [Math.sin(a * deg) * 0.075, 0.19, Math.cos(a * deg) * 0.075] as [number, number, number], rot: [-21 * Math.cos(a * deg), 0, 21 * Math.sin(a * deg)] as [number, number, number] }))]);
await model('lib_crystal', 'Crystal', 'Exhibits', ([[0, 0, 0, 0, 0.07, 0.42], [0.09, 0.02, 14, -20, 0.05, 0.28], [-0.09, 0.03, 10, 22, 0.045, 0.25], [0.02, 0.1, 25, 0, 0.045, 0.22], [-0.03, -0.09, -24, 5, 0.05, 0.26]] as const).flatMap(([x, z, rx, rz, r, h]) => { const g = lathe([[0, 0], [r, 0.02], [r, h * 0.75], [0, h]], 6); return [{ geo: g, mat: { color: '#b9a4f0', rough: 0.15, metal: 0.1, emissive: '#1c1233', flat: true }, at: [x, 0, z] as [number, number, number], rot: [rx, 0, rz] as [number, number, number] }]; }));
await model('lib_column', 'Ancient column', 'Exhibits', [{ geo: box(0.62, 0.12, 0.62), mat: stone, at: [0, 0.06, 0] }, { geo: torus(0.24, 0.05, 10, 32), mat: stone, at: [0, 0.17, 0], rot: [90, 0, 0] }, { geo: cyl(0.2, 0.235, 1.9, 24), mat: { ...stone, flat: true }, at: [0, 1.13, 0] }, { geo: cyl(0.29, 0.2, 0.12, 24), mat: stone, at: [0, 2.14, 0] }, { geo: box(0.62, 0.1, 0.62), mat: stone, at: [0, 2.25, 0] }]);
await model('lib_headphones', 'Headphones', 'Products', [{ geo: new T.TorusGeometry(0.15, 0.014, 10, 40, Math.PI), mat: black, at: [0, 0.28, 0] }, ...[-1, 1].flatMap((s) => [{ geo: cyl(0.062, 0.062, 0.035, 32), mat: black, at: [s * 0.15, 0.25, 0] as [number, number, number], rot: [0, 0, 90] as [number, number, number] }, { geo: torus(0.045, 0.018, 10, 28), mat: { color: '#4b4f57', rough: 0.95 }, at: [s * 0.125, 0.25, 0] as [number, number, number], rot: [0, 90, 0] as [number, number, number] }, { geo: cyl(0.04, 0.04, 0.004, 28), mat: { color: '#e07a1f', rough: 0.4 }, at: [s * 0.169, 0.25, 0] as [number, number, number], rot: [0, 0, 90] as [number, number, number] }]), { geo: cyl(0.012, 0.012, 0.42, 12), mat: steel, at: [0, 0.22, -0.01] }, { geo: cyl(0.09, 0.09, 0.015, 32), mat: steel, at: [0, 0.0075, 0] }]);
await model('lib_speaker', 'Speaker', 'Products', [{ geo: box(0.24, 0.38, 0.22), mat: { color: '#e9e5dc', rough: 0.6 }, at: [0, 0.21, 0] }, { geo: cyl(0.085, 0.085, 0.012, 36), mat: black, at: [0, 0.15, 0.112], rot: [90, 0, 0] }, { geo: cyl(0.03, 0.045, 0.012, 24), mat: steel, at: [0, 0.15, 0.12], rot: [90, 0, 0] }, { geo: cyl(0.04, 0.04, 0.012, 28), mat: black, at: [0, 0.31, 0.112], rot: [90, 0, 0] }, { geo: torus(0.088, 0.005, 6, 36), mat: { color: '#e07a1f', rough: 0.4 }, at: [0, 0.15, 0.114] }, { geo: box(0.2, 0.02, 0.18), mat: wood, at: [0, 0.01, 0] }]);
await model('lib_lamp', 'Floor lamp', 'Products', [{ geo: cyl(0.15, 0.16, 0.025, 32), mat: black, at: [0, 0.0125, 0] }, { geo: cyl(0.012, 0.012, 1.4, 10), mat: gold, at: [0, 0.72, 0] }, { geo: new T.CylinderGeometry(0.13, 0.2, 0.26, 32, 1, false), mat: { color: '#fff0d0', rough: 0.9, emissive: '#7a5a28' }, at: [0, 1.5, 0] }]);
await model('lib_chest', 'Chest', 'Props', [{ geo: box(0.8, 0.36, 0.5), mat: wood, at: [0, 0.18, 0] }, { geo: new T.CylinderGeometry(0.25, 0.25, 0.8, 20, 1, false, 0, Math.PI), mat: wood, at: [0, 0.37, 0], rot: [0, 0, 90], scale: [0.8, 1, 1] }, ...[-0.3, 0.3].flatMap((x) => [{ geo: box(0.06, 0.37, 0.52), mat: gold, at: [x, 0.185, 0] as [number, number, number] }, { geo: new T.CylinderGeometry(0.262, 0.262, 0.06, 20, 1, false, 0, Math.PI), mat: gold, at: [x, 0.37, 0] as [number, number, number], rot: [0, 0, 90] as [number, number, number], scale: [0.8, 1, 1] as [number, number, number] }]), { geo: box(0.1, 0.12, 0.03), mat: gold, at: [0, 0.35, 0.26] }]);
await model('lib_key', 'Golden key', 'Props', [{ geo: torus(0.06, 0.016, 10, 28), mat: gold, at: [0, 0.24, 0] }, { geo: cyl(0.014, 0.014, 0.18, 12), mat: gold, at: [0, 0.09, 0] }, { geo: box(0.05, 0.02, 0.016), mat: gold, at: [0.03, 0.02, 0] }, { geo: box(0.038, 0.02, 0.016), mat: gold, at: [0.024, 0.055, 0] }]);
await model('lib_lantern', 'Lantern', 'Props', [{ geo: cyl(0.09, 0.1, 0.03, 8), mat: black, at: [0, 0.015, 0] }, { geo: cyl(0.075, 0.075, 0.18, 8), mat: { color: '#ffd58a', rough: 0.6, emissive: '#a86a1c' }, at: [0, 0.12, 0] }, { geo: cyl(0.02, 0.105, 0.07, 8), mat: black, at: [0, 0.245, 0] }, { geo: torus(0.03, 0.006, 6, 20), mat: black, at: [0, 0.3, 0] }]);
const blob = (r: number, seed: number, d = 1) => { const g = new T.IcosahedronGeometry(r, d); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const v = new T.Vector3().fromBufferAttribute(p, i); const n = 1 + 0.12 * Math.sin(v.x * 9 / r + seed) * Math.cos(v.y * 7 / r + seed * 2) + 0.06 * Math.sin(v.z * 11 / r); v.multiplyScalar(n); p.setXYZ(i, v.x, v.y, v.z); } return g; };
await model('lib_plant', 'Potted plant', 'Nature', [{ geo: lathe([[0, 0], [0.14, 0], [0.19, 0.34], [0.17, 0.34], [0.16, 0.3], [0, 0.3]], 24), mat: { color: '#c9704a', rough: 0.85 } }, ...Array.from({ length: 11 }, (_, i) => { const g = ball(0.07, 8, 6); g.scale(0.7, 4.4, 0.16); g.translate(0, 0.3, 0); return { geo: g, mat: { color: i % 2 ? '#4d8a3f' : '#3c7434', rough: 0.9 }, at: [0, 0.3, 0] as [number, number, number], rot: [18 + (i % 4) * 9, 0, 0] as [number, number, number], yaw: i * 33 }; }).map(({ yaw, ...p }) => { p.geo.rotateX(p.rot[0] * deg); p.geo.rotateY(yaw * deg); return { ...p, rot: [0, 0, 0] as [number, number, number] }; })]);
await model('lib_tree', 'Tree', 'Nature', [{ geo: cyl(0.1, 0.17, 1.9, 8), mat: darkWood, at: [0, 0.95, 0] }, { geo: blob(1.05, 1), mat: leaf, at: [0, 2.6, 0], scale: [1, 0.9, 1] }, { geo: blob(0.7, 3), mat: leaf, at: [0.65, 2.2, 0.25] }, { geo: blob(0.65, 5), mat: leaf, at: [-0.6, 2.3, -0.2] }]);
await model('lib_pine', 'Pine tree', 'Nature', [{ geo: cyl(0.07, 0.13, 1, 8), mat: darkWood, at: [0, 0.5, 0] }, ...[[1.05, 1.5, 1.4], [0.82, 1.3, 2.2], [0.55, 1.1, 2.95]].map(([r, h, y]) => ({ geo: new T.ConeGeometry(r, h, 9), mat: { color: '#2f6a43', rough: 0.95, flat: true }, at: [0, y, 0] as [number, number, number] }))]);
await model('lib_rock', 'Rock', 'Nature', [{ geo: blob(0.5, 2), mat: { color: '#8b8d8a', rough: 0.95, flat: true }, at: [0, 0.26, 0], scale: [1.1, 0.65, 0.9] }]);
await model('lib_mushroom', 'Mushroom', 'Nature', [{ geo: lathe([[0, 0], [0.06, 0], [0.045, 0.12], [0.04, 0.26], [0, 0.26]], 20), mat: white }, { geo: new T.SphereGeometry(0.17, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2), mat: { color: '#cc3a2b', rough: 0.45 }, at: [0, 0.24, 0], scale: [1, 0.8, 1] }, { geo: cyl(0.168, 0.05, 0.03, 28), mat: { color: '#eadfca', rough: 0.9 }, at: [0, 0.228, 0] }, ...([[0, 90], [40, 55], [110, 50], [180, 58], [250, 48], [310, 56], [75, 20], [150, 22], [220, 18], [290, 24], [10, 22]] as const).map(([a, e]) => ({ geo: ball(0.02, 8, 6), mat: white, at: [Math.sin(a * deg) * Math.cos(e * deg) * 0.168, 0.24 + Math.sin(e * deg) * 0.134, Math.cos(a * deg) * Math.cos(e * deg) * 0.168] as [number, number, number] }))]);
await model('lib_flower', 'Wild flower', 'Nature', [{ geo: cyl(0.008, 0.012, 0.42, 8), mat: leaf, at: [0, 0.21, 0] }, ...Array.from({ length: 10 }, (_, i) => { const g = ball(0.05, 10, 6); g.scale(0.5, 0.14, 1.2); g.translate(0, 0, 0.075); g.rotateX(-0.25); g.rotateY(i * 36 * deg); g.rotateX(0.7); return { geo: g, mat: { color: '#e8669b', rough: 0.7 }, at: [0, 0.43, 0.01] as [number, number, number] }; }), { geo: ball(0.036, 14, 10), mat: { color: '#f2c230', rough: 0.9 }, at: [0, 0.437, 0.02], scale: [1, 0.7, 1] }, ...[0, 160].map((r) => { const g = ball(0.05, 8, 6); g.scale(0.45, 0.1, 1.5); g.translate(0, 0, 0.08); g.rotateX(-0.6); g.rotateY(r * deg); return { geo: g, mat: leaf, at: [0, 0.12, 0] as [number, number, number] }; })]);
{
  const m: Mat = { color: '#d9447a', rough: 0.8 }, e = 0.2;
  const edges: Part[] = [];
  for (const a of [-e, e]) for (const b of [-e, e]) edges.push({ geo: box(e * 2, 0.02, 0.02), mat: m, at: [0, e + 0.01 + a, b] }, { geo: box(0.02, e * 2, 0.02), mat: m, at: [a, e + 0.01, b] }, { geo: box(0.02, 0.02, e * 2), mat: m, at: [a, e + 0.01 + b, 0] });
  await model('lib_placeholder', 'Placeholder model', 'Display', [...edges, { geo: new T.OctahedronGeometry(0.1), mat: { color: '#f3bcd0', rough: 0.8, flat: true }, at: [0, e + 0.01, 0] }]);
}

async function image(id: string, name: string, category: string, svg: string, format: 'png' | 'jpg') {
  const file = `${id}.${format}`;
  const img = sharp(Buffer.from(svg));
  const info = await (format === 'png' ? img.png({ compressionLevel: 9, palette: true }) : img.flatten({ background: '#fff' }).jpeg({ quality: 86 })).toFile(join(OUT, file));
  catalog.push({ id, name, category, kind: 'image', source: 'library', uri: `library/${file}`, mime: format === 'png' ? 'image/png' : 'image/jpeg', sizeBytes: info.size, licence, placeholder: false, stats: { width: info.width, height: info.height } });
}
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const svg = (w: number, h: number, body: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${body}</svg>`;
const wave = (y: number, a: number, f: number, p: number, w: number, h: number, fill: string) => `<path d="M0 ${h} L0 ${y} ${Array.from({ length: 65 }, (_, i) => `L${(i / 64) * w} ${y + Math.sin((i / 64) * f + p) * a}`).join(' ')} L${w} ${h}Z" fill="${fill}"/>`;
await image('lib_art_dunes', 'Dunes painting', 'Pictures', svg(768, 512, `<defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="#33406b"/><stop offset=".6" stop-color="#f0a56b"/></linearGradient></defs><rect width="768" height="512" fill="url(#g)"/><circle cx="540" cy="190" r="48" fill="#ffe9c2"/>${wave(300, 30, 6, 0, 768, 512, '#c9714a')}${wave(350, 34, 5, 2, 768, 512, '#a9533a')}${wave(420, 28, 7, 4, 768, 512, '#7a3730')}`), 'jpg');
await image('lib_art_waves', 'Waves painting', 'Pictures', svg(768, 512, `<rect width="768" height="512" fill="#dce9e6"/><circle cx="200" cy="130" r="56" fill="#e88c64"/>${['#9cc7c9', '#6aa7b3', '#3f8296', '#275f78', '#173f57'].map((c, i) => wave(210 + i * 58, 20 + i * 3, 9 + i, i * 1.7, 768, 512, c)).join('')}`), 'jpg');
await image('lib_art_geometry', 'Shapes painting', 'Pictures', svg(640, 640, `<rect width="640" height="640" fill="#f3ead7"/>${Array.from({ length: 16 }, (_, i) => { const x = (i % 4) * 160, y = Math.floor(i / 4) * 160, c = ['#d64933', '#1d3557', '#e9b44c', '#2a9d8f'][(i * 7 + (i >> 2)) % 4]; return i % 3 === 0 ? `<circle cx="${x + 80}" cy="${y + 80}" r="66" fill="${c}"/>` : i % 3 === 1 ? `<path d="M${x} ${y}h160v160z" fill="${c}"/>` : `<path d="M${x} ${y + 160}a160 160 0 0 1 160-160v160z" fill="${c}"/>`; }).join('')}`), 'jpg');
await image('lib_tex_wood', 'Wood floor', 'Textures', svg(512, 512, Array.from({ length: 8 }, (_, r) => Array.from({ length: 3 }, (_, c) => { const x = c * 256 - (r % 2) * 128, y = r * 64, v = Math.floor((((r * 5 + (c % 2) * 3) % 7) / 7) * 40); return `<rect x="${x}" y="${y}" width="256" height="64" fill="rgb(${205 + v},${190 + v},${175 + v})"/><path d="M${x} ${y}h256M${x} ${y}v64" stroke="#8d7f70" stroke-width="2"/>`; }).join('')).join('') + Array.from({ length: 50 }, () => { const y = rnd() * 512, x = rnd() * 400; return `<path d="M${x} ${y}h${40 + rnd() * 70}" stroke="#a89a8a" stroke-width="1" opacity=".5"/>`; }).join('')), 'png');
await image('lib_tex_stone', 'Stone tiles', 'Textures', svg(512, 512, `<rect width="512" height="512" fill="#e4e4e4"/>${Array.from({ length: 500 }, () => `<circle cx="${rnd() * 512}" cy="${rnd() * 512}" r="${1 + rnd() * 3}" fill="${rnd() > 0.5 ? '#d2d2d2' : '#f2f2f2'}"/>`).join('')}<path d="M0 0H512M0 256H512M0 0V512M256 0V512" stroke="#a9a9a9" stroke-width="5"/>`), 'png');
await image('lib_tex_grass', 'Grass', 'Textures', svg(512, 512, `<rect width="512" height="512" fill="#5c8f45"/>${Array.from({ length: 1500 }, () => { const x = rnd() * 512, y = rnd() * 512; return `<path d="M${x} ${y}q${rnd() * 6 - 3} -8 ${rnd() * 10 - 5} -14" stroke="${['#4a7a37', '#6da352', '#7fb35e', '#3f6b30'][Math.floor(rnd() * 4)]}" stroke-width="2" fill="none"/>`; }).join('')}`), 'jpg');

const SR = 44100;
function audio(id: string, name: string, category: string, seconds: number, fn: (t: number, i: number) => number, loop = false) {
  const n = Math.floor(SR * seconds), fade = loop ? Math.floor(SR * 1) : 0;
  const raw = Float64Array.from({ length: n + fade }, (_, i) => fn(i / SR, i));
  // Crossfade the tail into the head, so loops have no click.
  for (let i = 0; i < fade; i++) raw[i] = raw[i] * (i / fade) + raw[n + i] * (1 - i / fade);
  const peak = Math.max(...Array.from({ length: Math.ceil(n / 512) }, (_, k) => { let m = 0; for (let i = k * 512; i < Math.min(n, (k + 1) * 512); i++) m = Math.max(m, Math.abs(raw[i])); return m; }));
  const wav = Buffer.alloc(44 + n * 2);
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + n * 2, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(SR, 24); wav.writeUInt32LE(SR * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) wav.writeInt16LE(Math.round((raw[i] / peak) * 0.7 * 32767), 44 + i * 2);
  const file = `${id}.ogg`;
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'wav', '-i', '-', '-map_metadata', '-1', '-fflags', '+bitexact', '-c:a', 'libvorbis', '-q:a', '3', join(OUT, file)], { input: wav });
  catalog.push({ id, name, category, kind: 'audio', source: 'library', uri: `library/${file}`, mime: 'audio/ogg', sizeBytes: statSync(join(OUT, file)).size, licence, placeholder: false, stats: { durationSeconds: seconds } });
}
const tone = (f: number, t: number) => Math.sin(2 * Math.PI * f * t);
const bell = (f: number, t: number, at: number, d: number) => (t < at ? 0 : Math.exp(-(t - at) / d) * (tone(f, t - at) + 0.4 * tone(f * 2.01, t - at) + 0.15 * tone(f * 3.9, t - at)));
let lp = 0; const noise = (k: number) => (lp += (rnd() * 2 - 1 - lp) * k);
audio('lib_sfx_click', 'Soft click', 'Sound effects', 0.15, (t) => Math.exp(-t / 0.02) * (tone(900, t) + 0.5 * tone(1500, t)));
audio('lib_sfx_chime', 'Chime', 'Sound effects', 1.2, (t) => bell(1046.5, t, 0, 0.3) + bell(1568, t, 0.09, 0.35));
audio('lib_sfx_success', 'Success', 'Sound effects', 2, (t) => bell(523.25, t, 0, 0.35) + bell(659.25, t, 0.14, 0.35) + bell(783.99, t, 0.28, 0.4) + bell(1046.5, t, 0.42, 0.5));
audio('lib_sfx_whoosh', 'Whoosh', 'Sound effects', 0.8, (t) => noise(0.02 + 0.3 * Math.sin((Math.PI * t) / 0.8) ** 2) * Math.sin((Math.PI * t) / 0.8) ** 2);
lp = 0; audio('lib_amb_room', 'Quiet room', 'Ambience', 12, (t) => noise(0.012) * (1 + 0.2 * Math.sin(t * 0.52)), true);
{
  let wind = 0;
  const birds = Array.from({ length: 11 }, () => ({ at: rnd() * 14, f: 2300 + rnd() * 1900, n: 2 + Math.floor(rnd() * 4), v: 0.12 + rnd() * 0.22 }));
  audio('lib_amb_forest', 'Forest birds', 'Ambience', 16, (t) => { wind += (rnd() * 2 - 1 - wind) * 0.05; let s = wind * (0.9 + 0.4 * Math.sin((t * 2 * Math.PI) / 8)); for (const b of birds) for (let k = 0; k < b.n; k++) { const u = t - b.at - k * 0.17; if (u > 0 && u < 0.11) s += b.v * Math.sin((Math.PI * u) / 0.11) * Math.sin(2 * Math.PI * (b.f * u + 5200 * u * u)); } return s; }, true);
}
audio('lib_amb_space', 'Deep space hum', 'Ambience', 16, (t) => [55, 82.5, 110, 165.2].reduce((s, f, i) => s + (tone(f, t) * (0.6 + 0.4 * Math.sin((t * 2 * Math.PI * (i + 1)) / 16))) / (i + 1.5), 0), true);

writeFileSync(join(OUT, 'catalog.json'), JSON.stringify(catalog, null, 1) + '\n');
writeFileSync(join(OUT, 'LICENSE.md'), '# Asset library licence\n\nEvery file in this folder was generated by `scripts/build-library.ts` for PromptXR Studio and is released under\n[CC0-1.0](https://creativecommons.org/publicdomain/zero/1.0/). You may use, change and share it, including commercially, without credit.\n');
console.log(`${catalog.length} assets`);
