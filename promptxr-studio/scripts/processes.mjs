import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '..');
if (existsSync(`${ROOT}/.env`)) process.loadEnvFile(`${ROOT}/.env`);

const running = [];
export function run(name, args, extra = {}) {
  const child = spawn(process.execPath, args, { cwd: ROOT, env: { ...process.env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  for (const stream of [child.stdout, child.stderr]) { let rest = ''; stream.on('data', (d) => { const lines = (rest + d).split('\n'); rest = lines.pop(); for (const l of lines) console.log(`[${name}] ${l}`); }); }
  running.push(child);
  return child;
}
export function stopAll(code = 0) { for (const c of running) if (c.exitCode === null) c.kill('SIGTERM'); setTimeout(() => process.exit(code), 300); }
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => stopAll());
// Whatever ends this process, for example a closed terminal, nothing is left running.
process.on('exit', () => { for (const c of running) if (c.exitCode === null) c.kill('SIGTERM'); });

/** The server and the worker on this computer share a token that is made for this run. */
export function studio({ worker = true } = {}) {
  const port = process.env.PORT ?? '4000', PXR_WORKER_TOKEN = process.env.PXR_WORKER_TOKEN || randomBytes(24).toString('hex');
  const scheme = process.env.STUDIO_TLS_CERT && process.env.STUDIO_TLS_KEY ? 'https' : 'http';
  run('server', ['--import', 'tsx', 'apps/server/src/main.ts'], { PORT: port, PXR_WORKER_TOKEN }).on('exit', (c) => { console.log('The server stopped.'); stopAll(c ?? 1); });
  if (worker) run('worker', ['--import', 'tsx', 'apps/worker/src/main.ts'], { PXR_WORKER_TOKEN, PXR_SERVER_URL: process.env.PXR_SERVER_URL ?? `${scheme}://127.0.0.1:${port}` }).on('exit', () => console.log('The build worker stopped. The studio still works, but it cannot build apps.'));
  return port;
}
