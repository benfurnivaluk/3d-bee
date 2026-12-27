/** Stage a runnable native project for tests. Usage: tsx scripts/stage-native.ts <template> <folder> */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Asset, TEMPLATES } from '../packages/schema/src/index.ts';
import { stageProject } from '../apps/worker/src/project.ts';
import { ROOT } from '../apps/worker/src/toolchain.ts';

const [, , id, dir] = process.argv;
const library = JSON.parse(readFileSync(join(ROOT, 'library/catalog.json'), 'utf8')) as Asset[];
stageProject({ dir, experience: TEMPLATES.find((t) => t.id === id)!.build(library), app: { packageName: 'com.promptxr.test', versionCode: 1, versionName: '1', channel: 'development' }, readAsset: (a) => readFileSync(join(ROOT, a.uri)), tests: true });
