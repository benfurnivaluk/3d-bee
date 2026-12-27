import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Experience } from '@promptxr/schema';

const data = mkdtempSync(join(tmpdir(), 'pxr-test-'));
Object.assign(process.env, { STUDIO_DATA: data, PXR_WORKER_TOKEN: 'secret-token', STUDIO_PASSWORD: '', STUDIO_PUBLIC_URL: '' });
delete process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_AUTH_TOKEN;

let server: Server, provider: Server, base = '';
let answers: ((body: any) => { status?: number; json: any })[] = [];
const requests: any[] = [];
const listen = (s: Server) => new Promise<string>((r) => s.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${(s.address() as AddressInfo).port}`)));

/** Stands in for the AI provider: turns a finished message into a stream of events. */
function stream(message: any): string {
  const out: string[] = [];
  const send = (type: string, x: object) => out.push(`event: ${type}\ndata: ${JSON.stringify({ type, ...x })}\n\n`);
  send('message_start', { message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'mock', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } } });
  message.content.forEach((b: any, index: number) => {
    send('content_block_start', { index, content_block: b.type === 'tool_use' ? { ...b, input: {} } : { type: 'text', text: '' } });
    send('content_block_delta', { index, delta: b.type === 'tool_use' ? { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } : { type: 'text_delta', text: b.text } });
    send('content_block_stop', { index });
  });
  send('message_delta', { delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: { output_tokens: 5 } });
  send('message_stop', {});
  return out.join('');
}
const tool = (name: string, input: unknown) => () => ({ json: { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `tu_${Math.random().toString(36).slice(2)}`, name, input }] } });

beforeAll(async () => {
  provider = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; }).on('end', () => {
      const parsed = JSON.parse(body);
      requests.push({ headers: req.headers, body: parsed });
      const { status = 200, json } = answers.shift()!(parsed);
      if (status !== 200) { res.writeHead(status, { 'content-type': 'application/json', 'x-should-retry': 'false' }); return res.end(JSON.stringify(json)); }
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.end(stream(json));
    });
  });
  process.env.ANTHROPIC_BASE_URL = await listen(provider);
  const { app } = await import('../src/app.ts');
  const { seedSample } = await import('../src/db.ts');
  seedSample();
  server = createServer(app);
  base = await listen(server);
});
afterAll(() => { server.close(); provider.close(); rmSync(data, { recursive: true, force: true }); });

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null;
  try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, json, headers: r.headers };
}
async function finish(job: any): Promise<any> {
  for (let i = 0; i < 200; i++) { const { json } = await call('GET', `/api/jobs/${job.id}`); if (json.status !== 'running') return json; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error('The job did not finish');
}
const newProject = async (templateId = 'museum') => (await call('POST', '/api/projects', { templateId })).json.id as string;
const load = async (id: string) => (await call('GET', `/api/projects/${id}`)).json as { doc: Experience; revision: number; appId: string; shareToken: string | null };

describe('projects', () => {
  it('starts with one labelled sample', async () => {
    const { json } = await call('GET', '/api/projects');
    expect(json).toHaveLength(1);
    expect(json[0].sample).toBe(true);
  });
  it('generates, saves, detects conflicts, and restores versions', async () => {
    const job = await finish((await call('POST', '/api/generate', { prompt: 'A small museum about space with three exhibits' })).json);
    expect(job).toMatchObject({ status: 'completed', engine: 'basic' });
    const id = job.result.projectId, p = await load(id);
    const edited = structuredClone(p.doc);
    edited.title = 'Renamed';
    expect((await call('PUT', `/api/projects/${id}`, { doc: edited, baseRevision: 1, kind: 'save', label: 'My save' })).json).toEqual({ ok: true, revision: 2 });
    expect((await call('PUT', `/api/projects/${id}`, { doc: edited, baseRevision: 1, kind: 'autosave' })).status).toBe(409);
    const versions = (await call('GET', `/api/projects/${id}/versions`)).json;
    expect(versions.map((v: any) => v.kind)).toEqual(['save', 'created']);
    const restored = await call('POST', `/api/projects/${id}/versions/${versions[1].id}/restore`, {});
    expect(restored.json.doc.title).toBe(p.doc.title);
    expect((await call('GET', `/api/projects/${id}/versions`)).json).toHaveLength(4);
  });
  it('refuses an invalid project and leaves the saved one alone', async () => {
    const id = await newProject(), p = await load(id);
    const bad: any = structuredClone(p.doc);
    bad.scenes[0].objects[0].position = ['x', 0, 0];
    expect((await call('PUT', `/api/projects/${id}`, { doc: bad, baseRevision: 1, kind: 'save' })).status).toBe(422);
    expect((await load(id)).revision).toBe(1);
  });
  it('gives a copy its own app identifier', async () => {
    const id = await newProject(), copy = (await call('POST', `/api/projects/${id}/duplicate`, {})).json.id;
    expect((await load(copy)).appId).not.toBe((await load(id)).appId);
    expect((await load(copy)).doc.scenes).toEqual((await load(id)).doc.scenes);
  });
  it('returns operations for a follow-up request without saving', async () => {
    const id = await newProject(), { doc } = await load(id);
    const job = await finish((await call('POST', `/api/projects/${id}/refine`, { prompt: 'Change the lighting to sunset', doc, sceneId: doc.scenes[0].id, selectedId: null })).json);
    expect(job.status).toBe('completed');
    expect(job.result.ops[0].op).toBe('set_environment');
    expect((await load(id)).revision).toBe(1);
  });
  it('shares a read-only preview until the link is turned off', async () => {
    const id = await newProject(), { token } = (await call('POST', `/api/projects/${id}/share`)).json;
    const shared = await call('GET', `/api/share/${token}`);
    expect(shared.json.doc.title).toBeTruthy();
    expect((await call('GET', `/api/share/${token}/files/${shared.json.doc.assets[0].uri}`)).status).toBe(200);
    expect((await call('GET', `/api/share/${token}/files/library/catalog.json`)).status).toBe(404);
    await call('DELETE', `/api/projects/${id}/share`);
    expect((await call('GET', `/api/share/${token}`)).status).toBe(404);
  });
  it('refuses other websites, other host names and odd paths', async () => {
    expect((await call('POST', '/api/projects', { templateId: 'museum' }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await fetch(`${base}/files/library/..%2f..%2fpackage.json`)).status).toBe(404);
    expect((await fetch(`${base}/files/uploads/..`)).status).not.toBe(500);
  });
});

describe('AI generation', () => {
  it('says so when no provider is connected', async () => expect((await call('POST', '/api/generate', { prompt: 'A museum', engine: 'ai' })).status).toBe(409));
  it('returns problems to the model and uses the corrected result', async () => {
    process.env.ANTHROPIC_API_KEY = 'test-key';
    const { doc } = await load(await newProject());
    const { schemaVersion: _a, id: _b, assets: _c, ...draft } = doc;
    const wrong: any = structuredClone(draft);
    wrong.scenes[0].objects.find((o: any) => o.type === 'model').assetId = 'lib_dragon';
    answers = [tool('submit_experience', wrong), tool('submit_experience', { ...draft, title: 'From the model' })];
    requests.length = 0;
    const job = await finish((await call('POST', '/api/generate', { prompt: 'A museum with a dragon' })).json);
    expect(job).toMatchObject({ status: 'completed', engine: 'ai' });
    expect((await load(job.result.projectId)).doc.title).toBe('From the model');
    expect((await load(job.result.projectId)).doc.assets.length).toBeGreaterThan(3);
    expect(requests).toHaveLength(2);
    expect(requests[0].body).toMatchObject({ stream: true, fallbacks: 'default', thinking: { type: 'adaptive' } });
    expect(requests[0].body.tool_choice).toBeUndefined();
    const reply = requests[1].body.messages.at(-1).content[0];
    expect(reply).toMatchObject({ type: 'tool_result', is_error: true });
    expect(reply.content).toContain('lib_dragon');
  });
  it('returns edits as operations', async () => {
    const id = await newProject(), { doc } = await load(id), panel = doc.scenes[0].objects.find((o) => o.type === 'panel')!;
    answers = [tool('edit_experience', { summary: 'Changed the text.', operations: [{ op: 'update_object', objectId: panel.id, changes: { body: 'New text' } }] })];
    const job = await finish((await call('POST', `/api/projects/${id}/refine`, { prompt: 'Change this text', doc, sceneId: doc.scenes[0].id, selectedId: panel.id })).json);
    expect(job.result).toEqual({ summary: 'Changed the text.', ops: [{ op: 'update_object', objectId: panel.id, changes: { body: 'New text' } }] });
  });
  it.each([
    ['a refusal', () => ({ json: { stop_reason: 'refusal', content: [] } }), /declined/],
    ['a result that is too long', () => ({ json: { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'x' }] } }), /too large/],
    ['a wrong key', () => ({ status: 401, json: { type: 'error', error: { type: 'authentication_error', message: 'bad key' } } }), /rejected the server's key/],
  ])('explains %s', async (_name, answer, message) => {
    answers = [answer as any];
    const job = await finish((await call('POST', '/api/generate', { prompt: 'A museum' })).json);
    expect(job.status).toBe('failed');
    expect(job.error).toMatch(message);
    expect(job.error).not.toContain('test-key');
  });
  it('gives up after three unusable results', async () => {
    answers = Array(3).fill(tool('submit_experience', { title: 'x' }));
    const job = await finish((await call('POST', '/api/generate', { prompt: 'A museum' })).json);
    expect(job.status).toBe('failed');
    expect(answers).toHaveLength(0);
    delete process.env.ANTHROPIC_API_KEY;
  });
});

async function upload(name: string, bytes: Uint8Array, licence = '') {
  const form = new FormData();
  form.append('file', new Blob([bytes as BlobPart]), name);
  form.append('licence', licence);
  const r = await fetch(`${base}/api/uploads`, { method: 'POST', body: form });
  return { status: r.status, json: await r.json() as any };
}
async function glb(texture = 0): Promise<Uint8Array> {
  const doc = new Document(), buffer = doc.createBuffer();
  const position = doc.createAccessor().setType('VEC3').setArray(new Float32Array([0, 0, 0, 2, 0, 0, 0, 1, 0])).setBuffer(buffer);
  const uv = doc.createAccessor().setType('VEC2').setArray(new Float32Array([0, 0, 1, 0, 0, 1])).setBuffer(buffer);
  const material = doc.createMaterial();
  if (texture) material.setBaseColorTexture(doc.createTexture().setMimeType('image/png').setImage(new Uint8Array(await sharp({ create: { width: texture, height: texture, channels: 3, background: '#a03020', noise: { type: 'gaussian', mean: 128, sigma: 30 } } }).png().toBuffer())));
  doc.createScene().addChild(doc.createNode().setMesh(doc.createMesh().addPrimitive(doc.createPrimitive().setAttribute('POSITION', position).setAttribute('TEXCOORD_0', uv).setMaterial(material))));
  return new NodeIO().writeBinary(doc);
}
/** Short WAV file with a tone. */
function wav(): Uint8Array {
  const n = 8000, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.sin(i / 4) * 9000), 44 + i * 2);
  return b;
}

describe('uploads', () => {
  it('measures and shrinks a model', async () => {
    const { status, json } = await upload('My Chair.glb', await glb(3000), 'Made by me');
    expect(status).toBe(201);
    expect(json.asset).toMatchObject({ name: 'My Chair', kind: 'model', source: 'upload', licence: { name: 'Made by me' }, stats: { triangles: 1, textureMaxSize: 2048, boundsSize: [2, 1, 0] } });
    expect(json.notes.join()).toContain('resized');
    expect((await fetch(`${base}/files/${json.asset.uri}`)).status).toBe(200);
  });
  it('accepts pictures and sounds', async () => {
    const png = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#123456' } }).png().toBuffer();
    expect((await upload('wide.png', png)).json.asset.stats).toEqual({ width: 2048, height: 683 });
    expect((await upload('tone.wav', wav())).json.asset).toMatchObject({ kind: 'audio', mime: 'audio/wav', stats: { durationSeconds: 1 } });
  });
  it.each([['notes.txt', 'hello', /not supported/], ['broken.glb', 'glTF but not really', /could not be read/], ['fake.png', '<svg/>', /could not be read/], ['fake.mp3', 'nothing', /audio/i], ['empty.png', '', /empty/]])('explains why %s cannot be used', async (name, text, message) => {
    const r = await upload(name, new TextEncoder().encode(text));
    expect(r.status).toBe(422);
    expect(r.json.error).toMatch(message);
    expect(r.json.fix).toBeTruthy();
  });
  it('refuses a glTF that needs other files', async () => expect((await upload('a.gltf', new TextEncoder().encode(JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'a.bin', byteLength: 4 }] })))).json.error).toMatch(/other files/));
});

describe('builds', () => {
  const worker = { 'x-worker-token': 'secret-token', 'x-worker-id': 'w1' };
  const ready = { checks: [{ name: 'Tools', ok: true, detail: '' }], releaseSigning: false };
  const send = (id: string, apk: Buffer, certificate: string, sha = createHash('sha256').update(apk).digest('hex')) => fetch(`${base}/api/worker/builds/${id}/artifact`, { method: 'PUT', body: apk as unknown as BodyInit, headers: { ...worker, 'x-artifact-meta': Buffer.from(JSON.stringify({ sizeBytes: apk.length, sha256: sha, certificate, report: { devices: 'quest3' } })).toString('base64') } });

  it('needs the worker token', async () => expect((await call('POST', '/api/worker/claim', ready, { 'x-worker-token': 'nope' })).status).toBe(401));
  it('goes from queued to a download, and keeps identity between versions', async () => {
    const id = await newProject(), { appId } = await load(id);
    const first = (await call('POST', `/api/projects/${id}/builds`, {})).json;
    expect(first).toMatchObject({ status: 'queued', appId: `${appId}.dev`, versionCode: 1, downloadUrl: null });
    expect((await call('POST', `/api/projects/${id}/builds`, {})).status).toBe(409);
    expect((await call('POST', '/api/worker/claim', { ...ready, checks: [{ name: 'JDK', ok: false, detail: 'missing', fix: 'Install it' }] }, worker)).json.build).toBeNull();
    expect((await call('GET', '/api/status')).json.worker).toMatchObject({ connected: true, ready: false, missing: [{ name: 'JDK' }] });
    const claimed = (await call('POST', '/api/worker/claim', ready, worker)).json.build;
    expect(claimed).toMatchObject({ id: first.id, expectedCertificate: null, app: { packageName: `${appId}.dev`, versionCode: 1 } });
    expect((await call('GET', `/api/worker/builds/${first.id}/assets/${claimed.assetIds[0]}`, undefined, worker)).status).toBe(200);
    expect((await call('GET', `/api/worker/builds/${first.id}/assets/${claimed.assetIds[0]}`, undefined, { ...worker, 'x-worker-id': 'other' })).status).toBe(404);
    expect((await call('POST', `/api/worker/builds/${first.id}/progress`, { status: 'building', log: 'one\n' }, worker)).json.stop).toBe(false);
    const apk = Buffer.from('pretend app'), cert = 'a'.repeat(64);
    expect((await send(first.id, apk, cert, 'b'.repeat(64))).status).toBe(400);
    expect((await call('GET', `/api/builds/${first.id}/apk`)).status).toBe(404);
    expect((await send(first.id, apk, cert)).status).toBe(200);
    const done = (await call('GET', `/api/builds/${first.id}`)).json;
    expect(done).toMatchObject({ status: 'completed', log: 'one\n', certificate: cert });
    const file = await fetch(base + done.downloadUrl);
    expect(file.headers.get('content-disposition')).toContain('-1.0.1-dev.apk');
    expect(await file.text()).toBe('pretend app');
    const second = (await call('POST', `/api/projects/${id}/builds`, {})).json;
    expect(second).toMatchObject({ appId: first.appId, versionCode: 2 });
    expect((await call('POST', '/api/worker/claim', ready, worker)).json.build.expectedCertificate).toBe(cert);
    await call('POST', `/api/builds/${second.id}/cancel`);
    expect((await call('POST', `/api/worker/builds/${second.id}/progress`, { log: 'x' }, worker)).json.stop).toBe(true);
  });
  it('explains why a release build is not possible yet', async () => expect((await call('POST', `/api/projects/${await newProject()}/builds`, { channel: 'release' })).json.error).toMatch(/release signing key/));
  it('will not build a project that has errors', async () => {
    const id = await newProject(), { doc } = await load(id);
    doc.interactions[0].then = [{ action: 'show_panel', targetId: 'missing' }];
    await call('PUT', `/api/projects/${id}`, { doc, baseRevision: 1, kind: 'save' });
    const r = await call('POST', `/api/projects/${id}/builds`, {});
    expect(r.status).toBe(422);
    expect(r.json.issues.length).toBeGreaterThan(0);
  });
  it('packs a source project with licences and build scripts', async () => {
    const r = await fetch(`${base}/api/projects/${await newProject()}/source`), zip = join(data, 'source.zip');
    writeFileSync(zip, Buffer.from(await r.arrayBuffer()));
    const names = spawnSync('unzip', ['-Z1', zip], { encoding: 'utf8' }).stdout;
    for (const f of ['README.md', 'ASSETS.md', 'build-apk.sh', 'setup-toolchain.sh', 'toolchain.env', 'project.godot', 'experience/experience.json', 'experience/assets/lib_globe.glb', 'export_presets.cfg']) expect(names).toContain(`/${f}\n`);
  });
});

describe('sign-in', () => {
  it('protects everything except health checks and shared previews', async () => {
    const { config } = await import('../src/config.ts');
    config.password = 'open sesame';
    try {
      const status = async (path: string, password?: string) => (await fetch(`${base}${path}`, { headers: password ? { authorization: `Basic ${Buffer.from(`me:${password}`).toString('base64')}` } : {} })).status;
      expect(await status('/api/health')).toBe(200);
      for (const path of ['/', '/api/projects', '/api/status', '/files/uploads/x.png']) expect(await status(path)).toBe(401);
      expect(await status('/api/projects', 'wrong')).toBe(401);
      expect(await status('/api/projects', 'open sesame')).toBe(200);
      expect(await status('/api/share/not-a-token')).toBe(404);
    } finally { config.password = ''; }
  });
});
