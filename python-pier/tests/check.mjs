// Runs every task in a real browser: model answers must pass, starting code must not.
// Usage: node tests/check.mjs   (needs Playwright)
import { createRequire } from 'node:module';
import http from 'node:http';
import { readFile } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)('playwright');
const root = new URL('..', import.meta.url), type = { html: 'text/html', js: 'text/javascript', css: 'text/css', woff2: 'font/woff2' };
let csp = '';
// Served as a page script, so it still works when the page forbids eval.
const suite = async () => {
  const out = [];
  for (const s of STALLS) for (const [i, t] of s.tasks.entries()) {
    const n = `${s.id}-${i + 1}`;
    if (t.type === 'predict') {
      const r = await Runner.test(t.code), got = r.lines.join(' ');
      out.push([got === t.options[t.right], `${n} predicts ${t.options[t.right]}, printed ${got}`]);
    } else {
      const a = await mark(t, t.answer || t.lines.join('\n')); out.push([a.ok, `${n} answer: ${JSON.stringify(a)}`]);
      const b = await mark(t, t.start ?? [t.lines[0], ...t.decoys].join('\n')); out.push([!b.ok, `${n} starting code already passes`]);
      if (t.type === 'arrange') { const c = await mark(t, [...t.lines.slice(0, -1), ...t.decoys, ...t.lines.slice(-1)].join('\n')); out.push([!c.ok, `${n} passes with the decoy in`]); }
    }
  }
  const errs = [['Print("a")', /mean print/, 1], ['x = 1\nif x = 1:\n    print(x)', /==/, 2], ['if 1 == 1\n    print(1)', /colon/, 1], ['print("a)', /speech mark/, 1], ['for i in range(2):\nprint(i)', /indented/, 2],
    ['print((1)\nprint(2)', /bracket/, 1], ['print("a" + 1)', /mixing/, 1], ['int("a")', /whole number/, 1], ['x=[1]\nx[4]', /counts from 0/, 2], ['1/0', /zero/, 1], ['prnt(1)', /mean print/, 1], ['print hello', /brackets/, 1], ['g = [[1, 2],\n     [3, 4]]\nif g\n    print(1)', /colon/, 3], ['g = [1,\n2\nprint(g)', /bracket/, 1], ['open("x.txt")', /no file/, 1], ['try\n    print(1)\nexcept:\n    print(2)', /colon/, 1], ["print(\"it's\")\nfoo", /know "foo"/, 2], ['import pandas', /module/, 1]];
  for (const [src, re, line] of errs) { const r = await Runner.test(src); out.push([re.test(r.err?.help) && r.err.line === line, `error for ${JSON.stringify(src)}: ${JSON.stringify(r.err)}`]); }
  const loop = await Runner.test('while True:\n    pass'); out.push([loop.err?.kind === 'loop', 'silent infinite loop not stopped']);
  return out;
};
const inject = `(${suite})().then(r => { const p = document.createElement('p'); p.id = 'results'; p.textContent = JSON.stringify(r); document.body.append(p); })`;
const srv = http.createServer(async (q, r) => {
  try { const p = q.url === '/' ? 'index.html' : q.url.slice(1).split('?')[0], b = p === 'suite.js' ? inject : p === 'index.html' ? (await readFile(new URL(p, root), 'utf8')).replace('</body>', '<script src="suite.js"></script></body>') : await readFile(new URL(p, root)); r.writeHead(200, { 'content-type': type[p.split('.').pop()] || 'text/plain', ...(csp && { 'content-security-policy': csp }) }); r.end(b); } catch { r.writeHead(404); r.end(); }
}).listen(0);
const url = `http://localhost:${srv.address().port}/`, browser = await chromium.launch();
let bad = 0;
const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
for (const policy of ['', "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'"]) {
  csp = policy;
  const page = await browser.newPage(); page.on('pageerror', e => ok(false, 'page error ' + e));
  await page.goto(url);
  const res = JSON.parse(await page.locator('#results').textContent({ timeout: 120000 }));
  res.forEach(([c, m]) => ok(c, m));
  console.log(`${res.length} checks ${policy ? 'with eval blocked' : 'normally'}`);
  await page.close();
}
await browser.close(); srv.close();
console.log(bad ? `${bad} failed` : 'All passed'); process.exit(bad ? 1 : 0);
