/** Development: server, build worker, and the web app with live reload on port 5173. */
import { run, studio } from './processes.mjs';

const port = studio({ worker: !process.argv.includes('--no-worker') });
run('web', ['node_modules/vite/bin/vite.js', 'apps/web'], { STUDIO_API: `http://127.0.0.1:${port}` });
