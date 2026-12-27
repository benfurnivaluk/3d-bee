/**
 * The product test, in a real browser against a real server and build worker.
 * demo:     prompt to scene, edit, follow-up, reopen, preview, build and download a real APK.
 * controls: the other editor controls, uploads, history, sharing, source download.
 * Needs Playwright with Chromium, and the native toolchain for the APK step (add --no-build to skip it).
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = resolve(import.meta.dirname, '..'), build = !process.argv.includes('--no-build'), work = mkdtempSync(join(tmpdir(), 'pxr-e2e-')), shots = process.env.E2E_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });
const children = [];
/** Each part gets its own studio, so they cannot see each other's projects. */
async function startStudio(name, worker) {
  const port = await new Promise((r) => { const s = createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => r(p)); }); });
  const base = `http://127.0.0.1:${port}`, env = { ...process.env, PORT: String(port), HOST: '127.0.0.1', STUDIO_DATA: join(work, name), PXR_WORKER_TOKEN: 'e2e-token', PXR_SERVER_URL: base, STUDIO_PASSWORD: '', STUDIO_PUBLIC_URL: '', ANTHROPIC_API_KEY: '', ANTHROPIC_AUTH_TOKEN: '' };
  for (const app of worker ? ['server', 'worker'] : ['server']) children.push(spawn(process.execPath, ['--import', 'tsx', `apps/${app}/src/main.ts`], { cwd: ROOT, env, stdio: ['ignore', 'ignore', 'inherit'] }));
  const api = async (path) => { const r = await fetch(`${base}/api${path}`); if (!r.ok) throw new Error(`${path}: ${r.status}`); return r.json(); };
  await until(`the studio for "${name}" starts`, () => api('/status'), 30_000);
  return { base, api, doc: async (id) => (await api(`/projects/${id}`)).doc };
}

let passed = 0;
const check = (ok, what) => { if (!ok) throw new Error(`Failed: ${what}`); passed++; console.log(`  ok  ${what}`); };
const until = async (what, f, ms = 15_000) => { const end = Date.now() + ms; for (;;) { const v = await f().catch(() => null); if (v) { check(true, what); return v; } if (Date.now() > end) throw new Error(`Timed out: ${what}`); await new Promise((r) => setTimeout(r, 200)); } };
const saved = (p) => p.locator('.savestate.saved').waitFor();

async function open(browser, name) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 860 }, acceptDownloads: true }), p = await context.newPage(), errors = [];
  p.setDefaultTimeout(20_000);
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  p.on('response', (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`); });
  p.shot = (n) => (shots ? p.screenshot({ path: join(shots, `${name}-${n}.png`) }) : null);
  return { context, p, errors };
}
async function clickIn(p, view, id) { const at = await p.evaluate(([v, i]) => { const s = window[v].screenPosition(i), r = [...document.querySelectorAll('canvas')].at(-1).getBoundingClientRect(); return { x: r.left + s.x * r.width, y: r.top + s.y * r.height }; }, [view, id]); await p.mouse.click(at.x, at.y); }

async function demo(browser) {
  const { base, api, doc } = await startStudio('demo', build);
  const { p, errors, context } = await open(browser, 'demo');
  await p.goto(`${base}/new`);
  await p.getByLabel('Describe the VR experience you want to create.').fill('A calm museum with three exhibits: a globe, a painted vase and an ammonite fossil. Visitors select each one to read about it.');
  await p.getByRole('button', { name: 'Generate', exact: true }).click();
  await p.waitForURL('**/p/*');
  const id = p.url().split('/p/')[1];
  await p.locator('.tree').waitFor();
  let d = await doc(id);
  const scene = () => d.scenes[0], byName = (n) => scene().objects.find((o) => o.name === n);
  check(scene().objects.filter((o) => o.type === 'panel').length === 3, '1. a prompt makes a museum with three exhibits');
  await p.waitForTimeout(1500); await p.shot('1-generated');

  const globe = byName('Globe exhibit');
  await clickIn(p, '__viewport', globe.id);
  check(await p.getByRole('textbox', { name: 'Name' }).inputValue() === 'Globe exhibit', '2. clicking an exhibit in the 3D view selects it');
  const x = p.getByRole('spinbutton', { name: 'Position (metres) X' });
  await x.fill('-1.2');
  await p.locator('.parts button', { hasText: 'information' }).click();
  await p.getByRole('textbox', { name: 'Information' }).fill('This globe was changed by hand.');
  await until('3. position and information text are saved', async () => { d = await doc(id); return byName('Globe exhibit').position[0] === -1.2 && byName('Globe information').body === 'This globe was changed by hand.'; });
  await p.shot('3-edited');

  const before = JSON.stringify(scene().environment);
  await p.getByLabel('Ask for a change').fill('Change the lighting to sunset.');
  await p.getByRole('button', { name: 'Apply' }).click();
  await until('4. a follow-up prompt changes the lighting', async () => { d = await doc(id); return JSON.stringify(scene().environment) !== before; });
  check(byName('Globe exhibit').position[0] === -1.2 && byName('Globe information').body.includes('by hand'), '4. the follow-up keeps the edits made by hand');
  await p.shot('4-sunset');

  await saved(p); await p.getByRole('link', { name: 'Projects' }).click();
  await p.locator(`.card h3 a[href="/p/${id}"]`).click();
  await p.locator('.tree .name', { hasText: 'Globe exhibit' }).click();
  check(await x.inputValue() === '-1.2', '5. the project reopens with the changes');

  await p.getByRole('button', { name: 'Preview', exact: true }).click();
  await p.waitForFunction(() => window.__player); await p.waitForTimeout(2500);
  for (const name of ['Globe', 'Painted vase', 'Ammonite fossil']) {
    await clickIn(p, '__player', byName(name).id);
    await p.locator('.goals .done', { hasText: name }).waitFor();
    if (name === 'Globe') { await p.waitForTimeout(600); await p.shot('6-preview'); }
    await clickIn(p, '__player', byName(name).id); // close the panel again, so it is not in front of the next exhibit
  }
  check(true, '6. selecting each exhibit in the preview works and completes its goal');
  await p.getByRole('button', { name: 'Back to editing' }).click();

  if (build) {
    await p.getByRole('button', { name: /Build for Quest/ }).click();
    await until('7. a build worker is ready', async () => (await api('/status')).worker.ready, 60_000);
    await p.getByTestId('start-build').click();
    const link = p.getByTestId('download-apk');
    await Promise.race([link.waitFor({ timeout: 25 * 60_000 }), p.locator('.pill.failed').waitFor({ timeout: 25 * 60_000 }).then(async () => { throw new Error(`Build failed: ${await p.locator('.build').innerText()}`); })]);
    await p.shot('7-built');
    const [file] = await Promise.all([p.waitForEvent('download'), link.click()]);
    const apk = join(process.env.E2E_APK_DIR ?? work, file.suggestedFilename());
    await file.saveAs(apk);
    const packed = JSON.parse(execFileSync('unzip', ['-p', apk, 'assets/experience/experience.json'], { maxBuffer: 1 << 26 }).toString());
    const objects = packed.scenes[0].objects;
    check(objects.find((o) => o.name === 'Globe information').body.includes('by hand') && objects.find((o) => o.name === 'Globe exhibit').position[0] === -1.2 && JSON.stringify(packed.scenes[0].environment) === JSON.stringify(scene().environment), `7. the downloaded APK (${(statSync(apk).size / 1e6).toFixed(1)} MB) contains the edited museum`);
  } else console.log('  --  7. APK step skipped (--no-build)');
  check(!errors.length, `demo: no browser errors ${errors.join('; ')}`);
  await context.close();
}

async function controls(browser) {
  const { base, doc } = await startStudio('controls', false);
  const { p, errors, context } = await open(browser, 'controls');
  await p.goto(base);
  await p.getByRole('button', { name: 'Use museum gallery' }).click();
  await p.waitForURL('**/p/*');
  const id = p.url().split('/p/')[1], count = async () => (await doc(id)).scenes[0].objects.length, tree = (t) => p.locator('.tree .name', { hasText: t }).first();
  await tree('Bench').click();
  const start = await count();
  await p.keyboard.press('Control+d');
  await until('duplicate with the keyboard', async () => (await count()) === start + 1);
  await p.keyboard.press('Delete');
  await until('delete with the keyboard', async () => (await count()) === start);
  await p.getByRole('button', { name: /^Undo/ }).first().click(); await until('undo', async () => (await count()) === start + 1);
  await p.getByRole('button', { name: /^Redo/ }).click(); await until('redo', async () => (await count()) === start);

  const add = p.getByRole('button', { name: 'Add', exact: true });
  for (const name of ['Ball', 'Text label', 'Information panel', 'Button', 'Light']) { await add.click(); await p.locator('.addmenu').getByRole('button', { name, exact: true }).click(); }
  await until('add shapes, text, panels, buttons and lights', async () => (await count()) === start + 5);
  await add.click(); await p.locator('.addmenu').getByRole('button', { name: '3D model' }).click();
  await p.getByRole('button', { name: 'Use Rocket' }).click();
  await until('add a library model', async () => (await doc(id)).scenes[0].objects.some((o) => o.type === 'model' && /rocket/i.test(o.assetId)));
  await p.shot('added');

  await add.click(); await p.locator('.addmenu').getByRole('button', { name: 'Picture' }).click();
  await p.getByRole('tab', { name: 'Your uploads' }).click();
  await p.getByTestId('upload').setInputFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await p.locator('.uploader .alert', { hasText: 'cannot be used here' }).waitFor(); check(true, 'an unsupported file gets a clear message');
  await p.getByTestId('upload').setInputFiles({ name: 'My picture.jpg', mimeType: 'image/jpeg', buffer: readFileSync(join(ROOT, 'library/lib_art_waves.jpg')) });
  await p.getByRole('button', { name: 'Use My picture' }).click();
  await until('upload a picture and place it', async () => (await doc(id)).scenes[0].objects.some((o) => o.type === 'image' && o.name === 'My picture'));

  await tree('Bench').click();
  await p.getByRole('button', { name: 'Add interaction' }).click();
  await p.locator('.rule').getByLabel('Do this').selectOption('play_animation');
  await until('build an interaction', async () => { const d = await doc(id), bench = d.scenes[0].objects.find((o) => o.name === 'Bench'); return d.interactions.some((r) => r.when.sourceId === bench.id && r.then[0].action === 'play_animation'); });
  await p.getByRole('tab', { name: 'Scene' }).click(); await p.getByRole('button', { name: 'Night', exact: true }).click(); await p.shot('night');
  await p.getByRole('tab', { name: 'Project' }).click(); await p.getByLabel('Visitors are').selectOption('seated');
  await until('scene and project settings', async () => (await doc(id)).settings.comfort.posture === 'seated');
  await p.getByRole('tab', { name: 'Check' }).click(); await p.locator('.stats tr').first().waitFor(); await p.shot('check');

  const chat = p.getByLabel('Ask for a change');
  await p.locator('.tree .name', { hasText: 'Globe exhibit' }).click();
  for (const [text, test] of [['Make the room larger.', (d) => d.scenes[0].objects.find((o) => o.type === 'room').size[0] > 8], ['Move this beside the entrance.', () => true]]) { await chat.fill(text); await p.getByRole('button', { name: 'Apply' }).click(); await p.locator('.chat .studio').last().waitFor(); await until(`prompt: ${text}`, async () => test(await doc(id))); }
  check(!(await p.locator('.chat .error').count()), 'the assistant reported no problems');

  await p.getByRole('button', { name: 'Save', exact: true }).click(); await p.locator('.notice.success').first().waitFor();
  await p.getByRole('button', { name: 'History' }).click(); await p.getByRole('button', { name: 'Restore' }).last().click();
  await until('restore the first version', async () => (await count()) === start);

  await p.getByRole('button', { name: 'Preview', exact: true }).click();
  await p.getByRole('button', { name: 'Share', exact: true }).click(); await p.getByRole('button', { name: 'Create link' }).click();
  const url = await p.getByLabel('Preview link').inputValue();
  const guest = await open(browser, 'guest');
  await guest.p.goto(url); await guest.p.waitForFunction(() => window.__player); await guest.p.waitForTimeout(1500); await guest.p.shot('share');
  check(!guest.errors.length, `a shared preview opens for a guest ${guest.errors.join('; ')}`);
  await guest.context.close();
  await p.keyboard.press('Escape'); await p.getByRole('button', { name: 'Back to editing' }).click();

  await p.getByRole('button', { name: /Build for Quest/ }).click(); await p.shot('build');
  const [zip] = await Promise.all([p.waitForEvent('download'), p.getByRole('button', { name: /Download source project/ }).click()]);
  const file = join(work, 'source.zip'); await zip.saveAs(file);
  const names = execFileSync('unzip', ['-Z1', file]).toString();
  check(names.includes('project.godot') && names.includes('experience/experience.json') && names.includes('build-apk.sh'), 'download the source project');
  await p.keyboard.press('Escape');

  await saved(p); await p.getByRole('link', { name: 'Projects' }).click();
  const cards = p.locator('.page > section').first().locator('.card'); await cards.first().waitFor(); const n = await cards.count();
  await cards.first().getByRole('button', { name: 'Duplicate' }).click(); await until('duplicate a project', async () => (await cards.count()) === n + 1);
  await cards.first().getByRole('button', { name: 'Delete' }).click(); await p.getByRole('button', { name: 'Delete project' }).click(); await until('delete a project', async () => (await cards.count()) === n);
  await p.getByRole('link', { name: 'Install on Meta Quest' }).click(); await p.getByRole('heading', { name: 'Install your app on Meta Quest' }).waitFor(); await p.shot('install');
  check(!errors.length, `controls: no browser errors ${errors.join('; ')}`);
  await context.close();
}

let browser, code = 0;
try {
  browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const only = process.argv.find((a) => ['demo', 'controls'].includes(a));
  for (const r of await Promise.allSettled([demo, controls].filter((f) => !only || f.name === only).map((f) => f(browser)))) if (r.status === 'rejected') { code = 1; console.error(r.reason); }
} catch (e) { code = 1; console.error(e); } finally {
  await browser?.close();
  for (const c of children) c.kill('SIGTERM');
  rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}
console.log(code ? 'FAILED' : `PASSED ${passed} checks`);
process.exit(code);
