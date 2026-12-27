import { execFileSync, spawn } from 'node:child_process';
import { createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { type Asset, type Experience, validateExperience } from '@promptxr/schema';
import { type AppInfo, stageProject } from './project.ts';
import { VERSIONS, buildTool, doctor, paths, prepareProfile, quiet, signingFor, toolEnv } from './toolchain.ts';

export class BuildError extends Error {
  readonly fix: string;
  constructor(message: string, fix: string) { super(message); this.fix = fix; }
}
export interface BuildResult { apk: string; sizeBytes: number; sha256: string; certificate: string; report: Record<string, string | number | boolean> }
export interface BuildInput { experience: Experience; app: AppInfo; readAsset: (a: Asset) => Buffer; log: (line: string) => void; stage: (s: 'validating' | 'building') => void; signal?: AbortSignal; expectedCertificate?: string | null }

function run(cmd: string, args: string[], cwd: string, env: NodeJS.ProcessEnv, log: (l: string) => void, signal: AbortSignal | undefined, minutes: number, redact: string[]): Promise<{ code: number; output: string }> {
  return new Promise((resolve, reject) => {
    // A process group lets us stop Gradle's children too.
    const child = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    let output = '', pending = '';
    const stop = () => { try { process.kill(-child.pid!, 'SIGKILL'); } catch { /* already gone */ } };
    const timer = setTimeout(() => { log(`Stopped after ${minutes} minutes.`); stop(); }, minutes * 60_000);
    signal?.addEventListener('abort', stop, { once: true });
    const onData = (d: Buffer) => {
      pending += d.toString();
      const lines = pending.split(/\r?\n/);
      pending = lines.pop()!;
      for (let line of lines) {
        // eslint-disable-next-line no-control-regex
        line = line.replace(/\u001b\[[0-9;]*m/g, '').trimEnd();
        for (const secret of redact) line = line.replaceAll(secret, '******');
        if (!line.trim() || /^Picked up _?JAVA_/.test(line)) continue;
        output += `${line}\n`;
        log(line);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => { clearTimeout(timer); signal?.removeEventListener('abort', stop); resolve({ code: code ?? 1, output }); });
  });
}

/** Turn common toolchain failures into something a person can act on. */
function explain(output: string): BuildError {
  if (/received status code 429|Too Many Requests/i.test(output)) return new BuildError('The Android library server is limiting downloads.', 'Wait a few minutes and build again, or set PXR_MAVEN_MIRROR on the worker (see docs/SETUP.md).');
  if (/Could not (resolve|GET|download)|was not found in any of the following sources|UnknownHostException|Connection (refused|timed out)/i.test(output)) return new BuildError('The worker could not download Android libraries.', 'Check that the worker can reach dl.google.com, Maven Central and services.gradle.org, then build again.');
  if (/No space left on device/i.test(output)) return new BuildError('The worker has run out of disk space.', 'Free some space on the build machine and build again.');
  if (/keystore|Keystore was tampered|signing/i.test(output) && /fail|incorrect|error/i.test(output)) return new BuildError('The app could not be signed.', 'Check the signing key settings on the worker.');
  if (/OutOfMemoryError|Killed/i.test(output)) return new BuildError('The build ran out of memory.', 'Give the worker at least 8 GB of memory and build again.');
  return new BuildError('The Android build did not finish.', 'Open the build log below. The first line containing "ERROR" usually shows the cause.');
}

/** A headset app must declare head tracking as required; the engine marks it optional. */
function patchManifest(): void {
  const file = join(paths.workspace, 'android/build/src/main/AndroidManifest.xml');
  const xml = readFileSync(file, 'utf8');
  if (xml.includes('android.hardware.vr.headtracking')) return;
  writeFileSync(file, xml.replace('<application', '<uses-feature\n        android:name="android.hardware.vr.headtracking"\n        android:version="1"\n        android:required="true" />\n\n    <application'));
}

const hashFile = (file: string) => new Promise<string>((resolve, reject) => { const h = createHash('sha256'); createReadStream(file).on('data', (d) => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject); });

/** Inspect the finished file itself, so "completed" always means a usable APK. */
export function inspectApk(apk: string, app: AppInfo, experienceJson: Buffer): { certificate: string; report: BuildResult['report'] } {
  const tool = (name: string, args: string[]) => quiet(execFileSync(buildTool(name), args, { encoding: 'utf8', env: toolEnv(), maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] }));
  const fail = (what: string): never => { throw new BuildError(`The finished app failed a check: ${what}.`, 'This is a problem with the build worker. Send the build log to your administrator.'); };
  const badging = tool('aapt2', ['dump', 'badging', apk]);
  const get = (re: RegExp) => badging.match(re)?.[1] ?? '';
  if (get(/package: name='([^']+)'/) !== app.packageName) fail('the application identifier is wrong');
  if (get(/versionCode='(\d+)'/) !== String(app.versionCode)) fail('the version number is wrong');
  if (!/native-code: 'arm64-v8a'/.test(badging)) fail('it does not contain the headset code');
  const manifest = tool('aapt2', ['dump', 'xmltree', '--file', 'AndroidManifest.xml', apk]);
  if (!manifest.includes('com.oculus.intent.category.VR')) fail('it is not marked as a VR app');
  const devices = manifest.match(/"(quest3[^"]*)"/)?.[1] ?? fail('it does not list the target headsets');
  const headtracking = /headtracking[^E]*?required\(0x[0-9a-f]+\)=true/s.test(manifest);
  if (!headtracking) fail('head tracking is not marked as required');
  const signature = tool('apksigner', ['verify', '--print-certs', apk]);
  const certificate = signature.match(/certificate SHA-256 digest: ([0-9a-f]{64})/)?.[1] ?? fail('it is not signed');
  const packed = execFileSync('unzip', ['-p', apk, 'assets/experience/experience.json'], { maxBuffer: 64 << 20 });
  if (!packed.equals(experienceJson)) fail('the bundled experience does not match your project');
  return { certificate, report: { packageName: app.packageName, versionCode: app.versionCode, versionName: app.versionName, minSdk: Number(get(/(?:minSdkVersion|sdkVersion):'(\d+)'/)), targetSdk: Number(get(/targetSdkVersion:'(\d+)'/)), devices, internetPermission: badging.includes('android.permission.INTERNET'), debuggable: badging.includes('application-debuggable'), godot: VERSIONS.GODOT_VERSION, vendorsPlugin: VERSIONS.VENDORS_VERSION } };
}

export async function buildApk(input: BuildInput): Promise<BuildResult> {
  const { experience, app, log, stage, signal } = input;
  stage('validating');
  log('Checking the experience...');
  const issues = validateExperience(experience);
  const errors = issues.filter((i) => i.severity === 'error');
  for (const i of issues) log(`${i.severity}: ${i.message}`);
  if (errors.length) throw new BuildError(errors[0].message, errors[0].fix);
  const missing = doctor().filter((c) => !c.ok);
  if (missing.length) throw new BuildError(`The build worker is missing: ${missing.map((m) => m.name).join(', ')}. ${missing[0].detail}`, missing[0].fix!);
  const signing = signingFor(app.channel);
  if (!signing) throw new BuildError('No release signing key is set up.', 'Make a development build, or ask your administrator to set PXR_RELEASE_KEYSTORE on the worker (see docs/SETUP.md).');

  stage('building');
  log('Packing the scene and its assets...');
  prepareProfile();
  stageProject({ dir: paths.workspace, experience, app, readAsset: input.readAsset, vendors: paths.vendors });
  const template = join(paths.workspace, 'android/build');
  const marker = join(paths.workspace, 'android/.build_version');
  const version = `${VERSIONS.GODOT_VERSION}.${VERSIONS.GODOT_CHANNEL}`;
  if (!existsSync(marker) || readFileSync(marker, 'utf8').trim() !== version) {
    log('Preparing the Android project (first build only)...');
    rmSync(join(paths.workspace, 'android'), { recursive: true, force: true });
    mkdirSync(template, { recursive: true });
    execFileSync('unzip', ['-qo', join(paths.templates, 'android_source.zip'), '-d', template]);
    writeFileSync(join(template, '.gdignore'), '');
    writeFileSync(marker, version);
  }
  patchManifest();

  const out = join(paths.state, 'out');
  mkdirSync(out, { recursive: true });
  const apk = join(out, `${app.packageName}-${app.versionCode}.apk`);
  rmSync(apk, { force: true });
  const kind = app.channel === 'release' ? 'RELEASE' : 'DEBUG';
  const env = toolEnv({ [`GODOT_ANDROID_KEYSTORE_${kind}_PATH`]: signing.path, [`GODOT_ANDROID_KEYSTORE_${kind}_USER`]: signing.alias, [`GODOT_ANDROID_KEYSTORE_${kind}_PASSWORD`]: signing.password });
  const secrets = [signing.password];

  log('Converting and compressing assets...');
  const imported = await run(paths.godot, ['--headless', '--path', paths.workspace, '--import'], paths.workspace, env, log, signal, 10, secrets);
  if (signal?.aborted) throw new BuildError('The build was cancelled.', 'Start a new build when you are ready.');
  const bad = imported.output.match(/Error importing '([^']+)'/);
  if (bad || imported.code !== 0) {
    const asset = bad && experience.assets.find((a) => bad[1].endsWith(a.uri.split('/').pop()!));
    throw new BuildError(asset ? `"${asset.name}" could not be converted for the headset.` : 'The assets could not be converted for the headset.', 'Replace the file with a new export of it, then build again.');
  }

  log('Building the Android app...');
  const result = await run(paths.godot, ['--headless', '--path', paths.workspace, app.channel === 'release' ? '--export-release' : '--export-debug', 'MetaQuest', apk], paths.workspace, env, log, signal, 25, secrets);
  if (signal?.aborted) throw new BuildError('The build was cancelled.', 'Start a new build when you are ready.');
  // The engine still exports when a script is broken, so check for that here.
  if (/SCRIPT ERROR|Parse Error/.test(imported.output + result.output)) throw new BuildError('The headset player contains a script error.', 'This is a problem with the build worker. Send the build log to your administrator.');
  if (result.code !== 0 || !existsSync(apk)) throw explain(result.output);

  log('Checking the finished app...');
  const { certificate, report } = inspectApk(apk, app, readFileSync(join(paths.workspace, 'experience/experience.json')));
  if (input.expectedCertificate && input.expectedCertificate !== certificate) throw new BuildError('This build was signed with a different key from your earlier builds, so a headset would refuse the update.', 'Restore the original signing key on the worker. Without it, people must uninstall the old app first.');
  const sizeBytes = statSync(apk).size;
  log(`Done: ${app.packageName} ${app.versionName}, ${(sizeBytes / 1048576).toFixed(1)} MB`);
  return { apk, sizeBytes, sha256: await hashFile(apk), certificate, report };
}
