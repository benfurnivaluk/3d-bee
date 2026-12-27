/** Build worker: asks the studio for work, builds it, and sends the app back. */
import { randomBytes } from 'node:crypto';
import { createReadStream, rmSync } from 'node:fs';
import { Readable } from 'node:stream';
import { hostname } from 'node:os';
import type { Asset, Experience } from '@promptxr/schema';
import { BuildError, buildApk } from './build.ts';
import type { AppInfo } from './project.ts';
import { doctor, paths, signingFor } from './toolchain.ts';

const checks = doctor();
for (const c of checks) console.log(`${c.ok ? 'OK     ' : 'MISSING'} ${c.name}: ${c.detail}${c.fix && !c.ok ? `\n        ${c.fix}` : ''}`);
console.log(`${signingFor('release') ? 'OK     ' : 'NOT SET'} Release signing key${signingFor('release') ? '' : ' (only needed for release builds)'}`);
if (process.argv.includes('--doctor')) process.exit(checks.every((c) => c.ok) ? 0 : 1);

const server = (process.env.PXR_SERVER_URL ?? 'http://127.0.0.1:4000').replace(/\/$/, '');
const token = process.env.PXR_WORKER_TOKEN;
if (!token) { console.error('Set PXR_WORKER_TOKEN to the same value as on the server.'); process.exit(1); }
const id = `${hostname()}-${randomBytes(4).toString('hex')}`;
const headers = { 'x-worker-token': token, 'x-worker-id': id };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call(method: string, path: string, body?: unknown): Promise<Response> {
  const r = await fetch(`${server}/api/worker${path}`, { method, headers: { ...headers, 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 300)}`);
  return r;
}

interface Claimed { id: string; experience: Experience; assetIds: string[]; app: AppInfo; expectedCertificate: string | null }

async function work(b: Claimed): Promise<void> {
  const abort = new AbortController();
  let pending = '', status: string | undefined;
  const push = async () => {
    const log = pending, state = status;
    pending = ''; status = undefined;
    try {
      const { stop } = await (await call('POST', `/builds/${b.id}/progress`, { log, status: state })).json() as { stop: boolean };
      if (stop) abort.abort();
    } catch (e) { pending = log + pending; status ??= state; console.error('Could not report progress:', (e as Error).message); }
  };
  let reporting: Promise<void> = Promise.resolve();
  const timer = setInterval(() => { reporting = reporting.then(push); }, 1500);
  const flush = async () => { clearInterval(timer); await reporting; await push(); };
  const log = (line: string) => { pending += `${line}\n`; };
  try {
    const files = new Map<string, Buffer>();
    for (const assetId of b.assetIds) files.set(assetId, Buffer.from(await (await call('GET', `/builds/${b.id}/assets/${assetId}`)).arrayBuffer()));
    const readAsset = (a: Asset) => files.get(a.id) ?? (() => { throw new BuildError(`"${a.name}" is missing.`, 'Upload the file again and replace it in the editor.'); })();
    const result = await buildApk({ experience: b.experience, app: b.app, readAsset, log, stage: (s) => { status = s; }, signal: abort.signal, expectedCertificate: b.expectedCertificate });
    await flush();
    if (abort.signal.aborted) return;
    const { sizeBytes, sha256, certificate, report } = result;
    const r = await fetch(`${server}/api/worker/builds/${b.id}/artifact`, {
      method: 'PUT', duplex: 'half', signal: AbortSignal.timeout(20 * 60_000), body: Readable.toWeb(createReadStream(result.apk)) as ReadableStream,
      headers: { ...headers, 'content-type': 'application/octet-stream', 'content-length': String(sizeBytes), 'x-artifact-meta': Buffer.from(JSON.stringify({ sizeBytes, sha256, certificate, report })).toString('base64') },
    } as RequestInit);
    if (!r.ok) throw new Error(`Sending the app failed: ${r.status} ${(await r.text()).slice(0, 300)}`);
    rmSync(result.apk, { force: true });
    rmSync(`${result.apk}.idsig`, { force: true });
    console.log(`Finished ${b.id}`);
  } catch (e) {
    await flush();
    if (abort.signal.aborted) return void console.log(`Cancelled ${b.id}`);
    console.error(`Failed ${b.id}:`, e);
    const known = e instanceof BuildError;
    await call('POST', `/builds/${b.id}/progress`, { status: 'failed', log: known ? `${e.message}\n` : `${(e as Error).message}\n`, error: known ? e.message : 'The build worker had a problem.', fix: known ? e.fix : 'Try again. If it keeps happening, send the build log to your administrator.' }).catch(() => {});
  } finally { clearInterval(timer); }
}

console.log(`Worker ${id} is connecting to ${server} (files in ${paths.state})`);
let online: boolean | null = null, checkedAt = Date.now(), current = checks;
for (;;) {
  try {
    // Look again now and then, so installing a missing tool does not need a restart.
    if (Date.now() - checkedAt > 60_000 && current.some((c) => !c.ok)) { current = doctor(); checkedAt = Date.now(); }
    const { build } = await (await call('POST', '/claim', { checks: current, releaseSigning: !!signingFor('release') })).json() as { build: Claimed | null };
    if (!online) { online = true; console.log('Connected. Waiting for builds.'); }
    if (build) { console.log(`Building ${build.id}: ${build.app.packageName} ${build.app.versionName}`); await work(build); continue; }
  } catch (e) {
    if (online !== false) console.error(`Cannot reach the studio: ${(e as Error).message}. Trying again.`);
    online = false;
  }
  await sleep(2500);
}
