import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { type Asset, TEMPLATES, usedAssetIds } from '@promptxr/schema';
import { stageProject } from '../src/project.ts';
import { ROOT, toolEnv } from '../src/toolchain.ts';

const dir = mkdtempSync(join(tmpdir(), 'pxr-stage-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const library = JSON.parse(readFileSync(join(ROOT, 'library/catalog.json'), 'utf8')) as Asset[];
const museum = TEMPLATES[0].build(library);

describe('native project', () => {
  it('contains exactly the used files and the build settings', () => {
    const experience = { ...museum, title: 'Tom "Q" \\ Museum\n[preset.1]', assets: [...museum.assets, ...library.filter((a) => a.id === 'lib_rocket')] };
    stageProject({ dir, experience, app: { packageName: 'com.example.museum', versionCode: 7, versionName: '1.0.7', channel: 'release' }, readAsset: (a) => readFileSync(join(ROOT, a.uri)) });
    const packed = JSON.parse(readFileSync(join(dir, 'experience/experience.json'), 'utf8'));
    expect(packed.assets.map((a: Asset) => a.id).sort()).toEqual([...usedAssetIds(museum)].sort());
    expect(readdirSync(join(dir, 'experience/assets')).filter((f) => !f.endsWith('.import'))).toHaveLength(packed.assets.length);
    const presets = readFileSync(join(dir, 'export_presets.cfg'), 'utf8');
    expect(presets).toContain('package/unique_name="com.example.museum"');
    expect(presets).toContain('version/code=7');
    expect(presets).toContain('permissions/internet=false');
    // A title cannot add lines to the build settings.
    expect(presets).toContain('package/name="Tom \\"Q\\" \\\\ Museum [preset.1]"');
    expect(presets.match(/^\[preset\.1\]/m)).toBeNull();
  });
  it('removes files of the previous build', () => {
    stageProject({ dir, experience: { ...museum, scenes: museum.scenes.map((s) => ({ ...s, objects: [], environment: { ...s.environment, ambienceAssetId: null } })), interactions: [] }, app: { packageName: 'a.b', versionCode: 1, versionName: '1', channel: 'development' }, readAsset: () => Buffer.alloc(0) });
    expect(readdirSync(join(dir, 'experience/assets'))).toEqual([]);
    expect(existsSync(join(dir, 'main.tscn'))).toBe(true);
  });
  it('keeps secrets away from the engine and Gradle', () => {
    Object.assign(process.env, { PXR_RELEASE_KEY_PASSWORD: 'x', ANTHROPIC_API_KEY: 'x', STUDIO_PASSWORD: 'x' });
    expect(Object.keys(toolEnv()).filter((k) => /^(PXR_|ANTHROPIC_|STUDIO_)/.test(k))).toEqual([]);
  });
});
