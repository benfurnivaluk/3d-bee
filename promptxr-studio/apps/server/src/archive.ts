import { chmodSync, cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import type { Writable } from 'node:stream';
import * as archiver from 'archiver';
import { type Experience, usedAssetIds } from '@promptxr/schema';
import { stageProject } from '@promptxr/worker/project';
import { ROOT } from './config.ts';
import type { ProjectRow } from './db.ts';
import { readAsset } from './store.ts';

interface Zip { pipe(o: Writable): void; directory(dir: string, name: string): void; finalize(): Promise<void>; on(e: 'error', f: (e: Error) => void): void }
const ZipArchive = (archiver as unknown as { ZipArchive: new (o: object) => Zip }).ZipArchive;

export const fileName = (title: string) => title.normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'experience';

function licences(doc: Experience): string {
  const used = usedAssetIds(doc);
  const cell = (s: string) => s.replace(/[|\r\n]/g, ' ');
  const rows = doc.assets.filter((a) => used.has(a.id)).map((a) => `| ${cell(a.name)}${a.placeholder ? ' (placeholder)' : ''} | experience/assets/${basename(a.uri)} | ${a.source} | ${cell(a.licence.name)} | ${cell(a.licence.author)} | ${cell(a.licence.url)} | ${(a.sizeBytes / 1024).toFixed(0)} KB |`);
  return `# Assets in this project\n\n| Name | File | Source | Licence | Author | Link | Size |\n| --- | --- | --- | --- | --- | --- | --- |\n${rows.join('\n')}\n\nLicences for uploaded files are what the person who uploaded them entered. Check them before you publish.\n`;
}

/** The editable project: open it in Godot, or build it with build-apk.sh. */
export async function sendSource(project: ProjectRow, versionCode: number, out: Writable): Promise<void> {
  const doc = JSON.parse(project.doc) as Experience;
  const dir = mkdtempSync(join(tmpdir(), 'pxr-source-'));
  try {
    stageProject({ dir, experience: doc, app: { packageName: `${project.app_id}.dev`, versionCode, versionName: `1.0.${versionCode}`, channel: 'development' }, readAsset });
    for (const [from, to] of [['toolchain.env', 'toolchain.env'], ['scripts/setup-toolchain.sh', 'setup-toolchain.sh'], ['runtime/export/build-apk.sh', 'build-apk.sh']]) cpSync(join(ROOT, from), join(dir, to));
    for (const f of ['setup-toolchain.sh', 'build-apk.sh']) chmodSync(join(dir, f), 0o755);
    writeFileSync(join(dir, 'ASSETS.md'), licences(doc));
    writeFileSync(join(dir, 'README.md'), readFileSync(join(ROOT, 'runtime/export/README.md'), 'utf8').replaceAll('{{TITLE}}', doc.title.replace(/[\r\n]/g, ' ')).replaceAll('{{APP_ID}}', `${project.app_id}.dev`));
    const zip = new ZipArchive({ zlib: { level: 6 } });
    const done = new Promise<void>((resolve, reject) => { zip.on('error', reject); out.on('finish', resolve); out.on('close', resolve); out.on('error', reject); });
    zip.pipe(out);
    zip.directory(dir, fileName(doc.title));
    await zip.finalize();
    await done;
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
