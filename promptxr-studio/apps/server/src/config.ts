import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Asset, assetSchema } from '@promptxr/schema';

export const ROOT = resolve(import.meta.dirname, '../../..');
const env = process.env;
export const config = {
  port: Number(env.PORT ?? 4000),
  /** Only this computer can connect unless you change it. */
  host: env.HOST ?? '127.0.0.1',
  data: resolve(env.STUDIO_DATA ?? join(ROOT, 'data/studio')),
  password: env.STUDIO_PASSWORD ?? '',
  publicUrl: (env.STUDIO_PUBLIC_URL ?? '').replace(/\/$/, ''),
  workerToken: env.PXR_WORKER_TOKEN ?? '',
  tls: env.STUDIO_TLS_CERT && env.STUDIO_TLS_KEY ? { cert: env.STUDIO_TLS_CERT, key: env.STUDIO_TLS_KEY } : null,
  model: env.PROMPTXR_MODEL ?? 'claude-opus-5-6',
  effort: (env.PROMPTXR_EFFORT ?? 'medium') as 'low' | 'medium' | 'high',
  get aiConfigured() { return !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN); },
  appIdPrefix: env.PXR_APP_ID_PREFIX ?? 'com.promptxr.app',
};
mkdirSync(config.data, { recursive: true });

export type LibraryEntry = Asset & { category: string };
export const library = JSON.parse(readFileSync(join(ROOT, 'library/catalog.json'), 'utf8')) as LibraryEntry[];
export const libraryAssets: Asset[] = library.map((a) => assetSchema.parse(a));
