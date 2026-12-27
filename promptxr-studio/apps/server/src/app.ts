import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { DEVICES, type Experience, LANGUAGES, type Language, PRESETS, SCHEMA_VERSION, TEMPLATES, experienceSchema, usedAssetIds, validateExperience } from '@promptxr/schema';
import { fileName, sendSource } from './archive.ts';
import { AssetError, LIMITS, MAX_UPLOAD, importUpload } from './assets.ts';
import { cancelBuild, claim, complete, getBuild, listBuilds, ownedBuild, progress, publicBuild, queueBuild, seen, workerStatus } from './builds.ts';
import { ROOT, config, library, libraryAssets } from './config.ts';
import { type ProjectRow, addVersion, createProject, db, getProject, saveProject, uid } from './db.ts';
import { UserError } from './errors.ts';
import { getJob, pickEngine, startGenerate, startRefine } from './jobs.ts';
import { assetPath, store } from './store.ts';

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 'loopback');

const equal = (a: string, b: string) => timingSafeEqual(createHash('sha256').update(a).digest(), createHash('sha256').update(b).digest());
const param = (req: Request, name: string) => String(req.params[name]);
const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;
const publicHost = () => (config.publicUrl ? new URL(config.publicUrl).host : null);

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'",
  });
  const host = req.headers.host ?? '';
  // Stops other websites from reaching a studio that runs on your own computer.
  if (LOOPBACK.test(config.host) && !LOOPBACK.test(host) && host !== publicHost()) throw new UserError(403, 'This address is not allowed.', 'Open the studio at localhost, or set STUDIO_PUBLIC_URL.');
  const origin = req.headers.origin;
  if (origin && !['GET', 'HEAD'].includes(req.method)) {
    let from = '';
    try { from = new URL(origin).host; } catch { /* "null" origins are refused below */ }
    if (from !== host && from !== publicHost()) throw new UserError(403, 'Requests from other websites are not allowed.');
  }
  next();
});

// ---------------------------------------------------------------- build worker
const workerApi = express.Router();
workerApi.use((req, _res, next) => {
  if (!config.workerToken) throw new UserError(503, 'PXR_WORKER_TOKEN is not set on the server.');
  if (!equal(String(req.headers['x-worker-token'] ?? ''), config.workerToken)) throw new UserError(401, 'The worker token is wrong.');
  next();
});
workerApi.use(express.json({ limit: '2mb' }));
const workerId = (req: Request) => String(req.headers['x-worker-id'] ?? '').slice(0, 100);
const checkSchema = z.object({ checks: z.array(z.object({ name: z.string(), ok: z.boolean(), detail: z.string(), fix: z.string().optional() })).max(20), releaseSigning: z.boolean() });
workerApi.post('/claim', (req, res) => {
  const body = checkSchema.parse(req.body);
  seen(workerId(req), body.checks, body.releaseSigning);
  res.json({ build: claim(workerId(req)) });
});
workerApi.post('/builds/:id/progress', (req, res) => {
  const b = ownedBuild(param(req, 'id'), workerId(req));
  seen(workerId(req));
  res.json(progress(b, z.object({ status: z.enum(['validating', 'building', 'failed']).optional(), log: z.string().max(1_000_000).optional(), error: z.string().max(2000).optional(), fix: z.string().max(2000).optional() }).parse(req.body)));
});
workerApi.get('/builds/:id/assets/:assetId', (req, res) => {
  const b = ownedBuild(param(req, 'id'), workerId(req));
  const asset = (JSON.parse(b.doc) as Experience).assets.find((a) => a.id === req.params.assetId);
  if (!asset || !existsSync(assetPath(asset.uri))) throw new UserError(404, 'That asset is missing.');
  createReadStream(assetPath(asset.uri)).pipe(res);
});
workerApi.put('/builds/:id/artifact', async (req, res) => {
  const b = ownedBuild(param(req, 'id'), workerId(req));
  const meta = z.object({ sizeBytes: z.number(), sha256: z.string().regex(/^[0-9a-f]{64}$/), certificate: z.string().regex(/^[0-9a-f]{64}$/), report: z.record(z.string(), z.unknown()) }).parse(JSON.parse(Buffer.from(String(req.headers['x-artifact-meta'] ?? ''), 'base64').toString('utf8') || '{}'));
  const key = `builds/${b.id}.apk`, path = store.path(key), part = `${path}.part`;
  mkdirSync(join(path, '..'), { recursive: true });
  const hash = createHash('sha256');
  let size = 0;
  await pipeline(req, new Transform({ transform(chunk: Buffer, _e, cb) { hash.update(chunk); size += chunk.length; cb(size > 2 ** 31 ? new Error('too large') : null, chunk); } }), createWriteStream(part));
  if (hash.digest('hex') !== meta.sha256) { rmSync(part, { force: true }); throw new UserError(400, 'The app was damaged while it was being sent.'); }
  renameSync(part, path);
  try { complete(b, key, meta); } catch (e) { store.remove(key); throw e; }
  res.json({ ok: true });
});
app.use('/api/worker', workerApi);

// ---------------------------------------------------------------- shared previews (no sign-in)
const shareOf = (token: string) => {
  const row = db.prepare('SELECT p.* FROM shares s JOIN projects p ON p.id = s.project_id WHERE s.token = ?').get(token) as ProjectRow | undefined;
  if (!row) throw new UserError(404, 'This preview link is no longer active.');
  return JSON.parse(row.doc) as Experience;
};
const sendFile = (res: Response, uri: string) => {
  let path;
  try { path = assetPath(uri); } catch { throw new UserError(404, 'File not found.'); }
  if (!existsSync(path)) throw new UserError(404, 'File not found.');
  res.set('Cache-Control', uri.startsWith('uploads/') ? 'private, max-age=31536000, immutable' : 'public, max-age=3600');
  res.sendFile(path);
};
app.get('/api/share/:token', (req, res) => { const doc = shareOf(param(req, 'token')), used = usedAssetIds(doc); res.json({ doc: { ...doc, assets: doc.assets.filter((a) => used.has(a.id)) } }); });
app.get('/api/share/:token/files/:folder/:file', (req, res) => {
  const doc = shareOf(param(req, 'token')), uri = `${req.params.folder}/${req.params.file}`, used = usedAssetIds(doc);
  if (!doc.assets.some((a) => a.uri === uri && used.has(a.id))) throw new UserError(404, 'File not found.');
  sendFile(res, uri);
});

// ---------------------------------------------------------------- optional sign-in
const dist = join(ROOT, 'apps/web/dist');
app.use('/assets', express.static(join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }));
app.get('/share/:token', (_req, res) => { res.sendFile(join(dist, 'index.html')); });
app.get('/icon.svg', (_req, res) => { res.sendFile(join(dist, 'icon.svg')); });
/** For container health checks: needs no password and tells nothing. */
app.get('/api/health', (_req, res) => { res.json({ ok: true }); });
app.use((req, res, next) => {
  if (!config.password) return next();
  const [scheme, value] = (req.headers.authorization ?? '').split(' ');
  const given = scheme === 'Basic' ? Buffer.from(value ?? '', 'base64').toString('utf8').replace(/^[^:]*:/, '') : '';
  if (equal(given, config.password)) return next();
  res.set('WWW-Authenticate', 'Basic realm="PromptXR Studio", charset="UTF-8"').status(401).json({ error: 'Enter the studio password.' });
});

// ---------------------------------------------------------------- studio
const json = express.json({ limit: '12mb' });
const projectOf = (req: Request) => {
  const p = getProject(param(req, 'id'));
  if (!p) throw new UserError(404, 'This project does not exist.', 'It may have been deleted.');
  return p;
};
const parseDoc = (v: unknown): Experience => {
  const r = experienceSchema.safeParse(v);
  if (!r.success) throw new UserError(422, 'This project contains a value the headset cannot use.', r.error.issues.slice(0, 3).map((i) => `${i.path.join('.')}: ${i.message}`).join('; '));
  return r.data;
};
const summary = (p: ProjectRow) => {
  const doc = JSON.parse(p.doc) as Experience;
  const b = db.prepare('SELECT status, version_name FROM builds WHERE project_id = ? ORDER BY created_at DESC LIMIT 1').get(p.id) as { status: string; version_name: string } | undefined;
  return { id: p.id, title: p.title, description: doc.description, type: doc.settings.experienceType, sample: !!p.sample, scenes: doc.scenes.length, revision: p.revision, updatedAt: p.updated_at, createdAt: p.created_at, thumbnailUrl: p.thumbnail ? `/api/projects/${p.id}/thumbnail?v=${p.thumbnail.replace(/\W/g, '')}` : null, lastBuild: b ? { status: b.status, versionName: b.version_name } : null };
};

app.get('/api/status', (_req, res) => {
  res.json({ schemaVersion: SCHEMA_VERSION, ai: { configured: config.aiConfigured, model: config.aiConfigured ? config.model : null }, worker: workerStatus(), publicUrl: config.publicUrl || null, uploadLimits: Object.fromEntries(Object.entries(LIMITS).map(([k, l]) => [k, { extensions: l.extensions, maxBytes: l.maxBytes, label: l.label }])) });
});
app.get('/api/library', (_req, res) => { res.json(library); });
app.get('/api/templates', (_req, res) => { res.json(TEMPLATES.map((t) => ({ id: t.id, name: t.name, description: t.description, doc: t.build(libraryAssets) }))); });

app.get('/api/projects', (_req, res) => { res.json((db.prepare('SELECT * FROM projects ORDER BY updated_at DESC').all() as ProjectRow[]).map(summary)); });
app.post('/api/projects', json, (req, res) => {
  const { templateId, title } = z.object({ templateId: z.string(), title: z.string().trim().min(1).max(100).optional() }).parse(req.body);
  const t = TEMPLATES.find((x) => x.id === templateId);
  if (!t) throw new UserError(404, 'That template does not exist.');
  const doc = t.build(libraryAssets);
  if (title) doc.title = title;
  res.status(201).json({ id: createProject(doc, `Created from the ${t.name} template`) });
});
const optional = <T extends z.ZodType>(s: T) => s.optional().catch(undefined);
const optionsSchema = z.object({
  experienceType: optional(z.enum(['museum', 'education', 'showroom', 'nature', 'puzzle', 'other'])), style: optional(z.string().max(200)), size: optional(z.enum(['small', 'medium', 'large'])),
  audience: optional(z.string().max(120)), durationMinutes: optional(z.number().min(1).max(120)), interactions: optional(z.string().max(500)), posture: optional(z.enum(['standing', 'seated'])),
  smoothMovement: optional(z.boolean()), targetDevice: optional(z.enum(DEVICES)), language: optional(z.enum(Object.keys(LANGUAGES) as [Language, ...Language[]])), quality: optional(z.enum(PRESETS)),
}).default({} as never);
const promptText = z.string().trim().min(3, 'Write a few words about what you want.').max(6000, 'Shorten this to 6,000 characters or fewer.');
app.post('/api/generate', json, (req, res) => {
  const b = z.object({ prompt: promptText, options: optionsSchema, engine: z.string().optional() }).parse(req.body);
  res.status(202).json(startGenerate(b.prompt, b.options, pickEngine(b.engine)));
});
app.get('/api/jobs/:id', (req, res) => {
  const j = getJob(param(req, 'id'));
  if (!j) throw new UserError(404, 'The server restarted while it was working on this.', 'Send your request again.');
  res.json(j);
});

app.get('/api/projects/:id', (req, res) => {
  const p = projectOf(req);
  const share = db.prepare('SELECT token FROM shares WHERE project_id = ?').get(p.id) as { token: string } | undefined;
  res.json({ ...summary(p), appId: p.app_id, shareToken: share?.token ?? null, doc: JSON.parse(p.doc) });
});
app.put('/api/projects/:id', json, (req, res) => {
  projectOf(req);
  const b = z.object({ doc: z.unknown(), baseRevision: z.number().int(), kind: z.enum(['autosave', 'save', 'ai']), label: z.string().max(200).default('') }).parse(req.body);
  const r = saveProject(param(req, 'id'), parseDoc(b.doc), b.baseRevision, b.kind, b.label || (b.kind === 'save' ? 'Saved' : 'Autosave'))!;
  if (!r.ok) throw new UserError(409, 'This project was changed in another window.', 'Reload the page to see the newer version. You can keep a copy of your changes first.', { revision: r.revision });
  res.json(r);
});
app.delete('/api/projects/:id', (req, res) => {
  const p = projectOf(req);
  const files = (db.prepare('SELECT artifact FROM builds WHERE project_id = ? AND artifact IS NOT NULL').all(p.id) as { artifact: string }[]).map((r) => r.artifact);
  db.prepare('DELETE FROM projects WHERE id = ?').run(p.id);
  for (const f of [...files, ...(p.thumbnail ? [p.thumbnail] : [])]) store.remove(f);
  res.json({ ok: true });
});
app.post('/api/projects/:id/duplicate', json, (req, res) => {
  const p = projectOf(req);
  const doc = req.body?.doc ? parseDoc(req.body.doc) : JSON.parse(p.doc) as Experience;
  doc.title = `${doc.title.slice(0, 92)} (copy)`;
  res.status(201).json({ id: createProject(doc, `Copied from ${p.title}`) });
});
app.get('/api/projects/:id/thumbnail', (req, res) => {
  const p = projectOf(req);
  if (!p.thumbnail || !store.has(p.thumbnail)) throw new UserError(404, 'No picture yet.');
  res.set('Cache-Control', 'private, max-age=86400').type('image/jpeg');
  store.stream(p.thumbnail).pipe(res);
});
app.put('/api/projects/:id/thumbnail', express.raw({ type: 'image/jpeg', limit: '1mb' }), (req, res) => {
  const p = projectOf(req);
  if (!Buffer.isBuffer(req.body) || req.body.length < 100 || req.body.readUInt16BE(0) !== 0xffd8) throw new UserError(400, 'That is not a JPEG image.');
  const key = `thumbnails/${uid('thumb')}.jpg`;
  store.put(key, req.body);
  db.prepare('UPDATE projects SET thumbnail = ? WHERE id = ?').run(key, p.id);
  if (p.thumbnail) store.remove(p.thumbnail);
  res.json({ ok: true });
});
app.get('/api/projects/:id/versions', (req, res) => {
  const p = projectOf(req);
  res.json((db.prepare('SELECT id, revision, kind, label, created_at FROM versions WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 200').all(p.id) as { id: string; revision: number; kind: string; label: string; created_at: number }[]).map((v) => ({ id: v.id, revision: v.revision, kind: v.kind, label: v.label, createdAt: v.created_at })));
});
app.post('/api/projects/:id/versions/:versionId/restore', json, (req, res) => {
  const p = projectOf(req);
  const v = db.prepare('SELECT doc, revision, created_at FROM versions WHERE id = ? AND project_id = ?').get(param(req, 'versionId'), p.id) as { doc: string; created_at: number } | undefined;
  if (!v) throw new UserError(404, 'That version no longer exists.');
  // Keep what is there now, so restoring can itself be undone.
  addVersion(p.id, p.revision, 'save', 'Before restoring an earlier version', p.doc);
  const r = saveProject(p.id, parseDoc(JSON.parse(v.doc)), p.revision, 'restore', `Restored the version from ${new Date(v.created_at).toISOString().slice(0, 16).replace('T', ' ')} UTC`)!;
  res.json({ ...r, doc: JSON.parse(getProject(p.id)!.doc) });
});
app.post('/api/projects/:id/refine', json, (req, res) => {
  projectOf(req);
  const b = z.object({ prompt: promptText, doc: z.unknown(), sceneId: z.string(), selectedId: z.string().nullable(), engine: z.string().optional() }).parse(req.body);
  res.status(202).json(startRefine(b.prompt, parseDoc(b.doc), b.sceneId, b.selectedId, pickEngine(b.engine)));
});
app.post('/api/projects/:id/share', (req, res) => {
  const p = projectOf(req);
  db.prepare('INSERT INTO shares (token, project_id, created_at) VALUES (?, ?, ?) ON CONFLICT(project_id) DO NOTHING').run(randomBytes(18).toString('base64url'), p.id, Date.now());
  res.json(db.prepare('SELECT token FROM shares WHERE project_id = ?').get(p.id));
});
app.delete('/api/projects/:id/share', (req, res) => { db.prepare('DELETE FROM shares WHERE project_id = ?').run(projectOf(req).id); res.json({ ok: true }); });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_UPLOAD, files: 1 }, defParamCharset: 'utf8' });
app.get('/api/uploads', (_req, res) => { res.json((db.prepare('SELECT asset FROM uploads ORDER BY created_at DESC LIMIT 500').all() as { asset: string }[]).map((r) => JSON.parse(r.asset))); });
app.post('/api/uploads', upload.single('file'), async (req, res) => {
  if (!req.file) throw new UserError(400, 'No file was received.', 'Choose a file and try again.');
  res.status(201).json(await importUpload(req.file.originalname, req.file.buffer, String(req.body?.licence ?? '')));
});
app.get('/files/:folder/:file', (req, res) => { sendFile(res, `${req.params.folder}/${req.params.file}`); });

app.get('/api/projects/:id/builds', (req, res) => { res.json(listBuilds(projectOf(req).id)); });
app.post('/api/projects/:id/builds', json, (req, res) => {
  const { channel } = z.object({ channel: z.enum(['development', 'release']).default('development') }).parse(req.body ?? {});
  res.status(201).json(publicBuild(queueBuild(projectOf(req), channel)));
});
const buildOf = (req: Request) => { const b = getBuild(param(req, 'id')); if (!b) throw new UserError(404, 'This build does not exist.'); return b; };
app.get('/api/builds/:id', (req, res) => { const b = buildOf(req); res.json({ ...publicBuild(b), log: b.log }); });
app.post('/api/builds/:id/cancel', (req, res) => { cancelBuild(buildOf(req).id); res.json(publicBuild(buildOf(req))); });
app.get('/api/builds/:id/apk', (req, res) => {
  const b = buildOf(req);
  if (b.status !== 'completed' || !b.artifact || !store.has(b.artifact)) throw new UserError(404, 'There is no app to download for this build.', 'Build the project again.');
  const title = (JSON.parse(b.doc) as Experience).title;
  res.type('application/vnd.android.package-archive');
  res.download(store.path(b.artifact), `${fileName(title)}-${b.version_name}${b.channel === 'development' ? '-dev' : ''}.apk`);
});
app.get('/api/projects/:id/source', async (req, res) => {
  const p = projectOf(req);
  const errors = validateExperience(JSON.parse(p.doc)).filter((i) => i.severity === 'error');
  if (errors.length) throw new UserError(422, errors[0].message, errors[0].fix);
  const { n } = db.prepare('SELECT COALESCE(MAX(version_code), 0) + 1 AS n FROM builds WHERE project_id = ?').get(p.id) as { n: number };
  res.attachment(`${fileName(p.title)}-source.zip`).type('application/zip');
  await sendSource(p, n, res);
});

app.use('/api', () => { throw new UserError(404, 'Unknown address.'); });
app.use(express.static(dist, { index: false }));
app.use((req, res, next) => {
  if (req.method !== 'GET') return next();
  if (!existsSync(join(dist, 'index.html'))) return void res.status(503).type('text').send('The web app has not been built. Run "npm run build", or use "npm run dev".');
  res.set('Cache-Control', 'no-cache').sendFile(join(dist, 'index.html'));
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (res.headersSent) { console.error(err); return void res.destroy(); }
  const e = err as { status?: number; type?: string; code?: string };
  if (err instanceof UserError) return void res.status(err.status).json({ error: err.message, fix: err.fix, ...err.extra });
  if (err instanceof AssetError) return void res.status(422).json({ error: err.message, fix: err.fix });
  if (err instanceof z.ZodError) return void res.status(400).json({ error: err.issues[0].message, fix: err.issues[0].path.join('.') });
  if (e.code === 'LIMIT_FILE_SIZE') return void res.status(413).json({ error: `This file is larger than ${MAX_UPLOAD / 1048576} MB.`, fix: 'Make the file smaller and try again.' });
  if (e.status && e.status < 500) return void res.status(e.status).json({ error: e.type === 'entity.too.large' ? 'This request is too large.' : 'The request could not be read.', fix: '' });
  console.error(err);
  res.status(500).json({ error: 'Something went wrong on the server.', fix: 'Try again. If it keeps happening, check the server log.' });
});
