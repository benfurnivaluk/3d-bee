import { createReadStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import type { Asset } from '@promptxr/schema';
import { ROOT, config } from './config.ts';

/**
 * Object storage on the local disk. Keys look like "uploads/<hash>.glb".
 * To use a cloud bucket, implement the same five functions.
 */
const base = join(config.data, 'objects');
const locate = (key: string) => {
  if (!/^(uploads|builds|thumbnails)\/[A-Za-z0-9_.-]+$/.test(key) || basename(key).startsWith('.')) throw new Error('Invalid storage key');
  return join(base, key);
};
export const store = {
  path: locate,
  has: (key: string) => existsSync(locate(key)),
  size: (key: string) => statSync(locate(key)).size,
  stream: (key: string) => createReadStream(locate(key)),
  put(key: string, data: Buffer) { const p = locate(key); mkdirSync(dirname(p), { recursive: true }); writeFileSync(`${p}.part`, data); renameSync(`${p}.part`, p); },
  remove: (key: string) => rmSync(locate(key), { force: true }),
};

/** Absolute path of an asset file, whether it is bundled or uploaded. */
export function assetPath(uri: string): string {
  if (!/^(library|uploads)\/[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(uri)) throw new Error('Invalid asset address');
  return uri.startsWith('library/') ? join(ROOT, uri) : locate(uri);
}
export const readAsset = (a: Asset) => readFileSync(assetPath(a.uri));
