import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, symlinkSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../../..');
export const VERSIONS = Object.fromEntries(
  readFileSync(join(ROOT, 'toolchain.env'), 'utf8').split('\n').filter((l) => /^\w+=/.test(l)).map((l) => l.split('=') as [string, string]),
) as Record<'GODOT_VERSION' | 'GODOT_CHANNEL' | 'VENDORS_VERSION' | 'ANDROID_PLATFORM' | 'ANDROID_BUILD_TOOLS' | 'GRADLE_BUILD_TOOLS' | 'QUEST_MIN_SDK' | 'QUEST_TARGET_SDK', string>;

export type Channel = 'development' | 'release';
export interface Check { name: string; ok: boolean; detail: string; fix?: string }
export interface Signing { path: string; alias: string; password: string }

const env = process.env;
export const paths = (() => {
  const toolchain = resolve(env.PXR_TOOLCHAIN || join(homedir(), '.promptxr/toolchain'));
  const state = resolve(env.PXR_WORKER_STATE || join(ROOT, 'data/worker'));
  return {
    toolchain, state,
    godot: env.PXR_GODOT || join(toolchain, 'godot/godot'),
    templates: join(toolchain, 'export_templates'),
    vendors: join(toolchain, 'godotopenxrvendors'),
    sdk: env.PXR_ANDROID_SDK || join(toolchain, 'android-sdk'),
    workspace: join(state, 'workspace'),
    gradle: env.PXR_GRADLE_HOME || join(state, 'gradle'),
    keys: join(state, 'keys'),
  };
})();

/** Drop JVM banner lines, which some environments print on every start. */
export const quiet = (s: string) => s.split('\n').filter((l) => !/^Picked up _?JAVA_/.test(l)).join('\n');

function javaHome(): string | null {
  const candidates = [env.PXR_JAVA_HOME, env.JAVA_HOME];
  try { candidates.push(resolve(realpathSync(execFileSync('which', ['java'], { encoding: 'utf8' }).trim()), '../..')); } catch { /* not installed */ }
  return candidates.find((c): c is string => !!c && existsSync(join(c, 'bin/javac'))) ?? null;
}
export const JAVA_HOME = javaHome();
export const buildTool = (name: string) => join(paths.sdk, 'build-tools', VERSIONS.ANDROID_BUILD_TOOLS, name);

export function doctor(): Check[] {
  const setup = 'Run scripts/setup-toolchain.sh, or use the Docker worker.';
  const checks: Check[] = [];
  const add = (name: string, fn: () => string, fix = setup) => {
    try { checks.push({ name, ok: true, detail: fn() }); } catch (e) { checks.push({ name, ok: false, detail: (e as Error).message.split('\n')[0], fix }); }
  };
  const need = (path: string, what: string) => { if (!existsSync(path)) throw new Error(`${what} was not found at ${path}`); };
  add('Godot engine', () => {
    need(paths.godot, 'Godot');
    const v = execFileSync(paths.godot, ['--headless', '--version'], { encoding: 'utf8', timeout: 20_000 }).trim();
    if (!v.startsWith(`${VERSIONS.GODOT_VERSION}.${VERSIONS.GODOT_CHANNEL}`)) throw new Error(`Found Godot ${v}, but ${VERSIONS.GODOT_VERSION} is required`);
    return v;
  });
  add('Godot Android templates', () => {
    need(join(paths.templates, 'android_source.zip'), 'The Android build template');
    return readFileSync(join(paths.templates, 'version.txt'), 'utf8').trim();
  });
  add('OpenXR vendors plugin', () => { need(join(paths.vendors, 'plugin.gdextension'), 'The plugin'); return VERSIONS.VENDORS_VERSION; });
  add('Java development kit', () => {
    if (!JAVA_HOME) throw new Error('No JDK was found');
    const v = readFileSync(join(JAVA_HOME, 'release'), 'utf8').match(/JAVA_VERSION="(\d+)[^"]*"/);
    if (v && Number(v[1]) < 17) throw new Error(`Found Java ${v[1]}, but 17 or newer is required`);
    return v ? v[0].slice(14, -1) : JAVA_HOME;
  }, 'Install JDK 17, for example: apt-get install openjdk-17-jdk-headless');
  add('Android SDK', () => {
    need(paths.sdk, 'The Android SDK');
    need(buildTool('apksigner'), `Build tools ${VERSIONS.ANDROID_BUILD_TOOLS}`);
    need(join(paths.sdk, 'build-tools', VERSIONS.GRADLE_BUILD_TOOLS), `Build tools ${VERSIONS.GRADLE_BUILD_TOOLS}`);
    need(join(paths.sdk, 'platforms', `android-${VERSIONS.ANDROID_PLATFORM}`), `Android platform ${VERSIONS.ANDROID_PLATFORM}`);
    need(join(paths.sdk, 'platform-tools/adb'), 'Platform tools');
    return `platform ${VERSIONS.ANDROID_PLATFORM}, build tools ${VERSIONS.ANDROID_BUILD_TOOLS}`;
  });
  return checks;
}

/** Development builds share one key, created once and kept with the worker state. */
export function signingFor(channel: Channel): Signing | null {
  if (channel === 'release') {
    const { PXR_RELEASE_KEYSTORE: path, PXR_RELEASE_KEY_ALIAS: alias, PXR_RELEASE_KEY_PASSWORD: password } = env;
    return path && alias && password && existsSync(path) ? { path: resolve(path), alias, password } : null;
  }
  const path = join(paths.keys, 'development.keystore'), secret = join(paths.keys, 'development.password');
  if (!existsSync(path)) {
    if (!JAVA_HOME) return null;
    mkdirSync(paths.keys, { recursive: true, mode: 0o700 });
    const password = randomBytes(18).toString('hex');
    writeFileSync(secret, password, { mode: 0o600 });
    execFileSync(join(JAVA_HOME, 'bin/keytool'), ['-genkeypair', '-keystore', path, '-storetype', 'PKCS12', '-storepass:env', 'KEY_PASSWORD', '-keypass:env', 'KEY_PASSWORD', '-alias', 'development', '-keyalg', 'RSA', '-keysize', '2048', '-validity', '10950', '-dname', 'CN=PromptXR Development'], { env: { ...env, KEY_PASSWORD: password }, stdio: 'pipe' });
  }
  return { path, alias: 'development', password: readFileSync(secret, 'utf8').trim() };
}

/** Environment for engine and Gradle processes: worker secrets are left out. */
export function toolEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !/^(PXR_|ANTHROPIC_|STUDIO_)/.test(k)));
  return { ...clean, ANDROID_HOME: paths.sdk, ANDROID_SDK_ROOT: paths.sdk, ...(JAVA_HOME ? { JAVA_HOME } : {}), GRADLE_USER_HOME: paths.gradle, XDG_CONFIG_HOME: join(paths.state, 'config'), XDG_DATA_HOME: join(paths.state, 'share'), XDG_CACHE_HOME: join(paths.state, 'cache'), ...extra };
}

/** Point an isolated Godot profile at this toolchain. */
export function prepareProfile(): void {
  const config = join(paths.state, 'config/godot'), data = join(paths.state, 'share/godot/export_templates');
  mkdirSync(config, { recursive: true });
  mkdirSync(data, { recursive: true });
  writeFileSync(join(config, `editor_settings-${VERSIONS.GODOT_VERSION}.tres`), `[gd_resource type="EditorSettings" format=3]\n\n[resource]\nexport/android/java_sdk_path = ${JSON.stringify(JAVA_HOME ?? '')}\nexport/android/android_sdk_path = ${JSON.stringify(paths.sdk)}\n`);
  const link = join(data, `${VERSIONS.GODOT_VERSION}.${VERSIONS.GODOT_CHANNEL}`);
  if (!existsSync(link)) { rmSync(link, { force: true }); symlinkSync(paths.templates, link); }
  const init = join(paths.gradle, 'init.d');
  mkdirSync(init, { recursive: true });
  const mirror = env.PXR_MAVEN_MIRROR;
  const file = join(init, 'mirror.gradle');
  if (!mirror) return rmSync(file, { force: true });
  if (!/^https:\/\/[\w./-]+$/.test(mirror)) throw new Error('PXR_MAVEN_MIRROR must be a plain https URL');
  writeFileSync(file, `def swap = { RepositoryHandler repos -> repos.all { r -> if (r instanceof MavenArtifactRepository && (r.url.toString().contains('repo.maven.apache.org') || r.url.toString().contains('repo1.maven.org'))) { r.url = uri('${mirror}') } } }
gradle.beforeSettings { s -> swap(s.pluginManagement.repositories); swap(s.dependencyResolutionManagement.repositories) }
gradle.allprojects { p -> swap(p.repositories); swap(p.buildscript.repositories) }
`);
}

export const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex');
export const listDir = (d: string) => (existsSync(d) ? readdirSync(d) : []);
