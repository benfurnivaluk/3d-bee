import { readFileSync } from 'node:fs';
import { createServer as createHttps } from 'node:https';
import { app } from './app.ts';
import { failStale } from './builds.ts';
import { config } from './config.ts';
import { seedSample } from './db.ts';

seedSample();
setInterval(failStale, 30_000).unref();
if (config.host !== '127.0.0.1' && config.host !== 'localhost' && !config.password) console.warn('Warning: other computers can open this studio, and STUDIO_PASSWORD is not set.');
const ready = () => {
  console.log(`PromptXR Studio: ${config.tls ? 'https' : 'http'}://${config.host === '0.0.0.0' ? 'localhost' : config.host}:${config.port}`);
  console.log(config.aiConfigured ? `AI generation is on (${config.model}).` : 'No AI key is set, so the built-in generator is used. Set ANTHROPIC_API_KEY to turn AI generation on.');
  if (!config.workerToken) console.log('PXR_WORKER_TOKEN is not set, so no build worker can connect.');
};
if (config.tls) createHttps({ cert: readFileSync(config.tls.cert), key: readFileSync(config.tls.key) }, app).listen(config.port, config.host, ready);
else app.listen(config.port, config.host, (e?: Error) => { if (e) { console.error(e.message); process.exit(1); } ready(); });
