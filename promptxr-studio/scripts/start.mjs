/** Run the studio: the server with the built web app, and a build worker. Add --no-worker to leave the worker out. */
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { ROOT, studio } from './processes.mjs';

if (!existsSync(`${ROOT}/apps/web/dist/index.html`)) { console.log('Building the web app once.'); execFileSync(process.execPath, ['../../node_modules/vite/bin/vite.js', 'build'], { cwd: `${ROOT}/apps/web`, stdio: 'inherit' }); }
studio({ worker: !process.argv.includes('--no-worker') });
