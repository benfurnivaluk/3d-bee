/** Build one template straight to an APK, without the web app. Usage: tsx scripts/build-example.ts [template] */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Asset, TEMPLATES } from '../packages/schema/src/index.ts';
import { buildApk } from '../apps/worker/src/build.ts';
import { ROOT } from '../apps/worker/src/toolchain.ts';

const library = JSON.parse(readFileSync(join(ROOT, 'library/catalog.json'), 'utf8')) as Asset[];
const template = TEMPLATES.find((t) => t.id === (process.argv[2] ?? 'museum'))!;
const result = await buildApk({
  experience: template.build(library), app: { packageName: `com.promptxr.example.${template.id}.dev`, versionCode: 1, versionName: '1.0.1', channel: 'development' },
  readAsset: (a) => readFileSync(join(ROOT, a.uri)), log: (l) => console.log(l), stage: (s) => console.log(`== ${s}`),
});
console.log(result);
