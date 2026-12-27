import { createHash } from 'node:crypto';
import { type Document, NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, flatten, join as joinMeshes, prune, textureCompress, weld } from '@gltf-transform/functions';
// @ts-expect-error -- this package has no type definitions
import draco3d from 'draco3dgltf';
import { MeshoptDecoder } from 'meshoptimizer';
import { parseBuffer } from 'music-metadata';
import sharp from 'sharp';
import { type Asset, assetSchema } from '@promptxr/schema';
import { db } from './db.ts';
import { store } from './store.ts';

export class AssetError extends Error {
  readonly fix: string;
  constructor(message: string, fix: string) { super(message); this.fix = fix; }
}

const MB = 1048576;
export const LIMITS = {
  model: { extensions: ['.glb', '.gltf'], maxBytes: 60 * MB, maxTriangles: 1_000_000, label: '3D model (.glb, or .gltf with everything embedded), up to 60 MB' },
  image: { extensions: ['.png', '.jpg', '.jpeg', '.webp'], maxBytes: 25 * MB, maxSize: 2048, label: 'Image (.png, .jpg or .webp), up to 25 MB' },
  audio: { extensions: ['.mp3', '.ogg', '.wav'], maxBytes: 40 * MB, maxSeconds: 900, label: 'Audio (.mp3, .ogg or .wav), up to 40 MB and 15 minutes' },
} as const;
export const MAX_UPLOAD = Math.max(...Object.values(LIMITS).map((l) => l.maxBytes));

const extensionOf = (name: string) => name.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';
const mb = (n: number) => `${(n / MB).toFixed(1)} MB`;

let io: Promise<NodeIO> | null = null;
const modelIO = () => (io ??= (async () => {
  await MeshoptDecoder.ready;
  return new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'meshopt.decoder': MeshoptDecoder });
})());

interface Processed { data: Buffer; ext: string; mime: string; stats: Asset['stats']; notes: string[] }

async function model(input: Buffer, ext: string): Promise<Processed> {
  const reader = await modelIO();
  let doc: Document;
  try {
    if (ext === '.gltf') {
      const json = JSON.parse(input.toString('utf8'));
      const external = [...(json.buffers ?? []), ...(json.images ?? [])].some((r: { uri?: string }) => r.uri && !r.uri.startsWith('data:'));
      if (external) throw new AssetError('This .gltf file depends on other files.', 'Export the model as a single .glb file and upload that.');
      doc = await reader.readJSON({ json, resources: {} });
    } else doc = await reader.readBinary(new Uint8Array(input));
  } catch (e) {
    if (e instanceof AssetError) throw e;
    throw new AssetError('This 3D model could not be read.', 'Check that it opens in a glTF viewer, then export it again as .glb.');
  }
  const notes: string[] = [];
  const root = doc.getRoot();
  if (root.listExtensionsUsed().some((x) => x.extensionName === 'KHR_texture_basisu')) throw new AssetError('This model uses KTX2 textures, which the editor cannot show.', 'Export it with PNG or JPEG textures.');
  if (!root.listMeshes().length) throw new AssetError('This file contains no 3D shapes.', 'Export a model that contains at least one mesh.');
  // Decoded data is written without the compression extensions.
  for (const x of root.listExtensionsUsed()) if (['KHR_draco_mesh_compression', 'EXT_meshopt_compression'].includes(x.extensionName)) x.dispose();
  for (const c of root.listCameras()) c.dispose();
  const still = !root.listAnimations().length && !root.listSkins().length;
  await doc.transform(dedup(), ...(still ? [flatten(), joinMeshes()] : []), weld(), prune());
  let shrunk = 0;
  for (const t of root.listTextures()) { const s = t.getSize(); if (s && Math.max(...s) > LIMITS.image.maxSize) shrunk++; }
  await doc.transform(textureCompress({ encoder: sharp, resize: [LIMITS.image.maxSize, LIMITS.image.maxSize] }));
  if (shrunk) notes.push(`${shrunk} large texture${shrunk > 1 ? 's were' : ' was'} resized to ${LIMITS.image.maxSize} pixels.`);

  const scene = root.getDefaultScene() ?? root.listScenes()[0];
  if (!scene) throw new AssetError('This file contains no scene.', 'Export the model again with its scene included.');
  root.setDefaultScene(scene);
  let triangles = 0, drawCalls = 0;
  scene.traverse((node) => {
    for (const p of node.getMesh()?.listPrimitives() ?? []) {
      triangles += Math.floor((p.getIndices()?.getCount() ?? p.getAttribute('POSITION')?.getCount() ?? 0) / 3);
      drawCalls++;
    }
  });
  if (!triangles) throw new AssetError('This model has no visible surfaces.', 'Export a model made of triangles, not only points or lines.');
  if (triangles > LIMITS.model.maxTriangles) throw new AssetError(`This model has ${triangles.toLocaleString('en')} triangles. The limit is ${LIMITS.model.maxTriangles.toLocaleString('en')}.`, 'Simplify it in your 3D software (for example, the Decimate modifier in Blender).');
  const { min, max } = getBounds(scene);
  const size = max.map((v, i) => v - min[i]);
  if (!size.every(Number.isFinite)) throw new AssetError('The size of this model could not be measured.', 'Export the model again.');
  const largest = Math.max(...size);
  if (largest > 30 || largest < 0.02) notes.push(`This model is ${largest > 30 ? 'very large' : 'very small'} (${largest.toPrecision(2)} m). Set its size in the editor after adding it.`);
  if (triangles > 100_000) notes.push(`This is a detailed model (${triangles.toLocaleString('en')} triangles). Check the performance panel after adding it.`);
  const textures = root.listTextures().map((t) => t.getSize() ?? [0, 0]);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  const data = Buffer.from(await reader.writeBinary(doc));
  return {
    data, ext: 'glb', mime: 'model/gltf-binary', notes,
    stats: { triangles, drawCalls, boundsSize: size.map(round) as [number, number, number], boundsCenter: max.map((v, i) => round((v + min[i]) / 2)) as [number, number, number], ...(textures.length ? { textureMaxSize: Math.max(...textures.flat()), texturePixels: textures.reduce((n, [w, h]) => n + w * h, 0) } : {}) },
  };
}

async function image(input: Buffer): Promise<Processed> {
  try {
    const img = sharp(input, { limitInputPixels: 120_000_000 });
    const meta = await img.metadata();
    if (!['png', 'jpeg', 'webp'].includes(meta.format)) throw new Error('format');
    const out = img.rotate().resize({ width: LIMITS.image.maxSize, height: LIMITS.image.maxSize, fit: 'inside', withoutEnlargement: true });
    const { data, info } = await (meta.hasAlpha ? out.png({ compressionLevel: 9 }) : out.jpeg({ quality: 88 })).toBuffer({ resolveWithObject: true });
    const notes = Math.max(meta.width, meta.height) > LIMITS.image.maxSize ? [`Resized from ${meta.width} × ${meta.height} to ${info.width} × ${info.height}.`] : [];
    return { data, ext: meta.hasAlpha ? 'png' : 'jpg', mime: meta.hasAlpha ? 'image/png' : 'image/jpeg', stats: { width: info.width, height: info.height }, notes };
  } catch {
    throw new AssetError('This image could not be read.', 'Open it in an image editor and save it again as PNG or JPEG.');
  }
}

async function audio(input: Buffer): Promise<Processed> {
  let format;
  try { format = (await parseBuffer(input, undefined, { duration: true, skipCovers: true })).format; } catch { throw new AssetError('This audio file could not be read.', 'Convert it to MP3, OGG Vorbis or WAV.'); }
  const container = `${format.container} ${format.codec}`.toLowerCase();
  const type = /mpeg/.test(container) && /layer 3|mp3/.test(container) ? ['mp3', 'audio/mpeg'] : /ogg/.test(container) && /vorbis/.test(container) ? ['ogg', 'audio/ogg'] : /wav/.test(container) && /pcm/.test(container) ? ['wav', 'audio/wav'] : null;
  if (!type) throw new AssetError(`This kind of audio (${format.codec ?? 'unknown'}) does not work on the headset.`, 'Convert it to MP3, OGG Vorbis or uncompressed WAV.');
  const durationSeconds = Math.round((format.duration ?? 0) * 100) / 100;
  if (!durationSeconds) throw new AssetError('This audio file is empty.', 'Choose a file that contains sound.');
  if (durationSeconds > LIMITS.audio.maxSeconds) throw new AssetError('This recording is longer than 15 minutes.', 'Use a shorter recording, or a loop.');
  return { data: input, ext: type[0], mime: type[1], stats: { durationSeconds }, notes: type[0] === 'wav' && input.length > 5 * MB ? ['WAV files are large. MP3 or OGG would make a smaller app.'] : [] };
}

export async function importUpload(name: string, input: Buffer, licence: string): Promise<{ asset: Asset; notes: string[] }> {
  const ext = extensionOf(name);
  const kind = (Object.keys(LIMITS) as (keyof typeof LIMITS)[]).find((k) => (LIMITS[k].extensions as readonly string[]).includes(ext));
  if (!kind) throw new AssetError(`"${ext || name}" files are not supported.`, `Use one of these: ${Object.values(LIMITS).map((l) => l.label).join('; ')}.`);
  if (!input.length) throw new AssetError('This file is empty.', 'Choose another file.');
  if (input.length > LIMITS[kind].maxBytes) throw new AssetError(`This file is ${mb(input.length)}. The limit is ${mb(LIMITS[kind].maxBytes)}.`, 'Make the file smaller and try again.');
  const done = kind === 'model' ? await model(input, ext) : kind === 'image' ? await image(input) : await audio(input);
  const hash = createHash('sha256').update(done.data).digest('hex');
  const uri = `uploads/${hash.slice(0, 40)}.${done.ext}`;
  if (!store.has(uri)) store.put(uri, done.data);
  const title = name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim().slice(0, 120) || 'Upload';
  const asset = assetSchema.parse({ id: `up_${hash.slice(0, 20)}`, name: title, kind, source: 'upload', uri, mime: done.mime, sizeBytes: done.data.length, stats: done.stats, licence: { name: licence.trim().slice(0, 200) || 'Not stated (uploaded by you)' } });
  db.prepare('INSERT INTO uploads (id, asset, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET asset = excluded.asset').run(asset.id, JSON.stringify(asset), Date.now());
  return { asset, notes: done.notes };
}
