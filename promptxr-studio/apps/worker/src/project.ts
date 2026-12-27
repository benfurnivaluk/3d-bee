import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { type Asset, type Experience, DEVICE_PROFILES, budgetFor, usedAssetIds } from '@promptxr/schema';
import { type Channel, ROOT, VERSIONS, listDir } from './toolchain.ts';

export interface AppInfo { packageName: string; versionCode: number; versionName: string; channel: Channel }
export interface StageOptions { dir: string; experience: Experience; app: AppInfo; readAsset: (a: Asset) => Buffer; vendors?: string; tests?: boolean }

const RUNTIME = join(ROOT, 'runtime');
const RUNTIME_ITEMS = ['project.godot', 'main.tscn', 'i18n.json', 'icon.svg', 'openxr_action_map.tres', 'audio_bus_layout.tres', 'scripts', 'LICENSES.md'];

/** Quote text for .cfg and .godot files, which accept JSON string syntax. */
const q = (s: string) => JSON.stringify(s.replace(/[\u0000-\u001f]/g, ' '));

function importPreset(a: Asset, sizeLimit: number): string | null {
  // Godot reads these settings on first import and fills in the rest.
  if (a.kind === 'image') return `[remap]\n\nimporter="texture"\ntype="CompressedTexture2D"\n\n[params]\n\ncompress/mode=2\ncompress/high_quality=false\nmipmaps/generate=true\nprocess/size_limit=${sizeLimit}\ndetect_3d/compress_to=0\n`;
  if (a.kind === 'model') return `[remap]\n\nimporter="scene"\nimporter_version=1\ntype="PackedScene"\n\n[params]\n\nmeshes/generate_lods=true\nmeshes/create_shadow_meshes=true\nmeshes/light_baking=0\ngltf/embedded_image_handling=2\n`;
  return null;
}

export function exportPresets(e: Experience, app: AppInfo): string {
  const quest3 = Object.hasOwn(DEVICE_PROFILES, e.settings.targetDevice);
  return `[preset.0]

name="MetaQuest"
platform="Android"
runnable=true
export_filter="all_resources"
include_filter="experience/experience.json,experience/build.json,i18n.json"
exclude_filter="tests/*,*.md,build-*.sh"
export_path=""

[preset.0.options]

gradle_build/use_gradle_build=true
gradle_build/min_sdk="${VERSIONS.QUEST_MIN_SDK}"
gradle_build/target_sdk="${VERSIONS.QUEST_TARGET_SDK}"
gradle_build/export_format=0
architectures/armeabi-v7a=false
architectures/arm64-v8a=true
architectures/x86=false
architectures/x86_64=false
version/code=${app.versionCode}
version/name=${q(app.versionName)}
package/unique_name=${q(app.packageName)}
package/name=${q(e.title)}
package/signed=true
package/show_in_app_library=true
launcher_icons/main_192x192=""
user_data_backup/allow=false
xr_features/xr_mode=1
xr_features/enable_meta_plugin=true
meta_xr_features/quest_1_support=false
meta_xr_features/quest_2_support=false
meta_xr_features/quest_3_support=${quest3}
meta_xr_features/quest_pro_support=false
meta_xr_features/hand_tracking=0
permissions/internet=false
`;
}

/** Write a complete Godot project for one experience. Keeps an existing android/ folder. */
export function stageProject(o: StageOptions): void {
  mkdirSync(o.dir, { recursive: true });
  for (const f of listDir(o.dir)) if (f !== 'android') rmSync(join(o.dir, f), { recursive: true, force: true });
  for (const item of [...RUNTIME_ITEMS, ...(o.tests ? ['tests'] : [])]) if (existsSync(join(RUNTIME, item))) cpSync(join(RUNTIME, item), join(o.dir, item), { recursive: true });
  if (o.vendors) {
    cpSync(o.vendors, join(o.dir, 'addons/godotopenxrvendors'), { recursive: true });
    // Godot 4.8 aborts on exit if it finds the plugin during the first import, so list it beforehand.
    mkdirSync(join(o.dir, '.godot'), { recursive: true });
    writeFileSync(join(o.dir, '.godot/extension_list.cfg'), 'res://addons/godotopenxrvendors/plugin.gdextension\n');
  }

  const project = readFileSync(join(RUNTIME, 'project.godot'), 'utf8')
    .replace(/^config\/name=.*$/m, () => `config/name=${q(o.experience.title)}`)
    .replace(/^config\/version=.*$/m, () => `config/version=${q(o.app.versionName)}`)
    .replace(/^anti_aliasing\/quality\/msaa_3d=.*$/m, `anti_aliasing/quality/msaa_3d=${o.experience.settings.quality === 'performance' ? 1 : 2}`)
    .replace(/^openxr\/foveation_level=.*$/m, `openxr/foveation_level=${{ performance: 3, balanced: 2, quality: 1 }[o.experience.settings.quality]}`);
  writeFileSync(join(o.dir, 'project.godot'), project);
  writeFileSync(join(o.dir, 'export_presets.cfg'), exportPresets(o.experience, o.app));

  const used = usedAssetIds(o.experience);
  const experience: Experience = { ...o.experience, assets: o.experience.assets.filter((a) => used.has(a.id)) };
  const folder = join(o.dir, 'experience/assets');
  mkdirSync(folder, { recursive: true });
  const limit = budgetFor(experience).textureSize;
  for (const a of experience.assets) {
    const file = join(folder, basename(a.uri));
    writeFileSync(file, o.readAsset(a));
    const preset = importPreset(a, limit);
    if (preset) writeFileSync(`${file}.import`, preset);
  }
  writeFileSync(join(o.dir, 'experience/experience.json'), JSON.stringify(experience));
  writeFileSync(join(o.dir, 'experience/build.json'), JSON.stringify({ ...o.app, schemaVersion: experience.schemaVersion, godot: VERSIONS.GODOT_VERSION, vendorsPlugin: VERSIONS.VENDORS_VERSION }));
}
