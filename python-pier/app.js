{
const $ = (q, el = document) => el.querySelector(q);
const main = $('#main'), KEY = 'python-pier';
let S = { done: {}, code: {}, sketch: {}, spent: 0, owned: [], worn: [] };
try { S = { ...S, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch {}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };
const tid = (s, i) => `${s.id}-${i + 1}`;
const doneIn = s => s.tasks.filter((_, i) => S.done[tid(s, i)]).length;
const JOBS = STALLS.reduce((a, s) => a + s.tasks.length, 0);
const purse = () => Object.values(S.done).reduce((a, b) => a + b, 0) - S.spent;
const nextUp = () => { for (const s of STALLS) for (let i = 0; i < s.tasks.length; i++) if (!S.done[tid(s, i)]) return { s, i }; return null; };
const showPurse = () => { $('#purse').textContent = purse(); };
const motion = () => !matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- Editor: a textarea over coloured text ---------- */
const TOK = /(#.*)|([fr]?"(?:[^"\\\n]|\\.)*"?|[fr]?'(?:[^'\\\n]|\\.)*'?)|\b(def|return|if|elif|else|for|while|in|and|or|not|import|from|as|True|False|None|break|continue|pass|class|try|except|with|lambda|global)\b|\b(\d+(?:\.\d+)?)\b|\b([a-zA-Z_]\w*)(?=\s*\()/g;
function paint(src) {
  let out = '', at = 0;
  for (const m of src.matchAll(TOK)) {
    out += esc(src.slice(at, m.index)) + `<span class="${'csknf'[[1, 2, 3, 4, 5].findIndex(i => m[i] !== undefined)]}">${esc(m[0])}</span>`;
    at = m.index + m[0].length;
  }
  return out + esc(src.slice(at));
}
const editorHTML = `<div class="ed"><div class="nums" aria-hidden="true"></div><div class="pad"><pre aria-hidden="true"></pre><textarea id="code" aria-label="Python code. Press Escape then Tab to leave the editor." spellcheck="false" autocapitalize="off" autocomplete="off" autocorrect="off" wrap="off"></textarea></div></div>
<div class="syms" aria-label="Symbols">${['Tab', '"', '(', ')', ':', '=', '{', '}', '[', ']', '#', '*', '%', '<', '>'].map(c => `<button type="button" data-sym="${esc(c)}">${esc(c)}</button>`).join('')}</div>`;
function editor(value, changed) {
  const ta = $('#code'), pre = $('.pad pre'), nums = $('.nums');
  let leave = false, badLine = 0;
  const draw = () => {
    pre.innerHTML = paint(ta.value) + '\n';
    nums.innerHTML = ta.value.split('\n').map((_, i) => i + 1 === badLine ? `<b>${i + 1}</b>` : i + 1).join('\n');
  };
  const put = t => {
    ta.focus();
    if (!document.execCommand('insertText', false, t)) { ta.setRangeText(t, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input')); }
  };
  ta.value = value; draw();
  ta.addEventListener('input', () => { badLine = 0; draw(); changed(ta.value); });
  ta.addEventListener('keydown', e => {
    if (e.key === 'Escape') { leave = true; return; }
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); $('#run')?.click(); return; }
    const a = ta.selectionStart, b = ta.selectionEnd, from = ta.value.lastIndexOf('\n', a - 1) + 1, row = ta.value.slice(from, a);
    if (e.key === 'Tab' && !leave) {
      e.preventDefault();
      if (e.shiftKey || ta.value.slice(a, b).includes('\n')) {
        const end = b > a && ta.value[b - 1] === '\n' ? b - 1 : b, to = (ta.value + '\n').indexOf('\n', end), old = ta.value.slice(from, to);
        const now = old.split('\n').map(l => e.shiftKey ? l.replace(/^ {1,4}/, '') : l && '    ' + l).join('\n');
        if (now !== old) { ta.setSelectionRange(from, to); put(now); if (a === b) { const c = Math.max(from, a - (old.length - now.length)); ta.setSelectionRange(c, c); } else ta.setSelectionRange(from, from + now.length); }
      } else put(' '.repeat(4 - row.length % 4));
    } else if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      put('\n' + row.match(/^ */)[0] + (/:\s*(#.*)?$/.test(row) ? '    ' : ''));
    } else if (e.key === 'Backspace' && a === b && row && /^ +$/.test(row) && row.length % 4 === 0) {
      e.preventDefault(); ta.setSelectionRange(a - 4, a); if (!document.execCommand('delete')) { ta.setRangeText(''); ta.dispatchEvent(new Event('input')); }
    }
    if (e.key !== 'Shift') leave = false;
  });
  $('.syms').addEventListener('pointerdown', e => e.preventDefault());
  $('.syms').addEventListener('click', e => { const s = e.target.dataset?.sym; if (s) put(s === 'Tab' ? '    ' : s); });
  return { get value() { return ta.value; }, set(v) { ta.value = v; badLine = 0; draw(); changed(v); }, flag(n) { badLine = n || 0; draw(); } };
}

/* ---------- Console ---------- */
function terminal(el, onLines) {
  let buf = '';
  const add = (t, tag) => { const n = tag ? document.createElement(tag) : document.createTextNode(t); if (tag) n.textContent = t; el.append(n); while (el.childNodes.length > 600) el.firstChild.remove(); el.scrollTop = el.scrollHeight; };
  return {
    clear() { buf = ''; el.replaceChildren(); onLines?.([]); },
    print(t) { buf += t; add(t); if (t.includes('\n')) onLines?.(buf.split('\n').slice(-31, -1), buf); },
    ask: q => new Promise(res => {
      const f = document.createElement('form'), l = document.createElement('label'), i = document.createElement('input'), b = document.createElement('button');
      l.textContent = q || 'Type your answer'; l.htmlFor = i.id = 'answer'; i.autocomplete = 'off'; i.autocapitalize = 'off'; b.textContent = 'Enter';
      f.append(l, i, b); el.append(f); el.scrollTop = el.scrollHeight; i.focus({ preventScroll: true });
      f.onsubmit = e => { e.preventDefault(); f.remove(); add(q); add(i.value + '\n', 'em'); res(i.value); };
    }),
    done() { $('form', el)?.remove(); },
    saved(now, was = {}) { for (const f in now) if (now[f] !== was[f]) add(`[${f} now contains]\n${now[f] || '(nothing)'}\n`, 'em'); },
  };
}
function errorHTML(e) {
  if (e.kind === 'stop') return '<p>Stopped.</p>';
  if (e.kind === 'loop') return '<p><b>That looks like an infinite loop</b>, so we stopped it. Check what makes your loop end.</p>';
  return `<p><b>${e.line ? `Line ${e.line}. ` : ''}</b>${esc(e.help)}</p><small>Python said: ${esc(e.raw)}</small>`;
}
/* Wires the Run button. During a run it becomes Stop. */
let busy = false;
function runButton(getSrc, term, say, flag, extra = {}) {
  const btn = $('#run');
  btn.onclick = async () => {
    if (busy) { Runner.halt?.('stop'); return; }
    busy = true; btn.textContent = 'Stop'; $('#check')?.setAttribute('disabled', '');
    say.className = 'say'; say.innerHTML = ''; flag?.(0); term.clear(); extra.before?.();
    const r = await Runner.run(getSrc(), { print: term.print, ask: term.ask, ...extra.opts?.() });
    if (!btn.isConnected) return; // left the page; route() has already reset busy
    busy = false;
    term.done(); term.saved(r.disk, extra.opts?.().files); btn.textContent = 'Run'; $('#check')?.removeAttribute('disabled');
    if (r.err) { say.innerHTML = errorHTML(r.err); flag?.(r.err.line); say.scrollIntoView({ block: 'nearest' }); }
  };
}

/* ---------- Home ---------- */
function home() {
  const n = nextUp(), any = Object.keys(S.done).length, near = STALLS.filter(s => !s.far), far = STALLS.filter(s => s.far), here = (n?.s || STALLS.at(-1)).id;
  const list = l => `<ul class="stops">${l.map(s => `<li><a href="#${s.id}"><svg viewBox="0 0 120 84" aria-hidden="true" style="background:${s.hue}">${PROPS[s.id]}</svg><div><b>${s.name}</b><span>${s.topic}</span><i>${doneIn(s)} of ${s.tasks.length} done</i></div></a></li>`).join('')}</ul>`;
  main.innerHTML = `<section class="hero"><div class="top"><div><h1>${n ? 'Learn Python on the pier' : 'You run the whole pier!'}</h1>
    <p>${n ? `${STALLS.length} seaside stalls and ${JOBS} jobs, all run with real code. Earn tickets. Dress up a snake.` : `All ${JOBS} jobs done. Head for the beach and build something of your own.`}</p></div>
    <div>${n ? `<a class="btn go" href="#${tid(n.s, n.i)}">${any ? `Carry on at ${n.s.name}` : 'Start at the Rock shop'}</a>` : ''}<a class="btn sunny" href="#beach">Code on the beach</a></div></div>
    <div class="wide">${pier(near, doneIn, here, S.worn)}</div></section>
  <section class="band sea"><h2>Pick a stall</h2>${list(near)}</section>
  <section class="hero"><div class="top"><div><h2>The far end</h2><p>Trickier stuff, all the way up to GCSE searching and sorting. Best once you're happy with the first eight stalls.</p></div></div>
    <div class="wide">${pier(far, doneIn, here, S.worn, true)}</div></section>
  <section class="band sea"><h2>Stalls at the far end</h2>${list(far)}</section>
  <section class="band" id="prizes"><h2>Prize counter</h2><div class="shop"></div></section>
  <section class="band teach"><h2>For teachers</h2><div class="cols">
    <div><h3>What it covers</h3><p>The first eight stalls cover the Python basics taught in KS3 computing. The far end goes on to the harder parts of GCSE computer science: string handling, Boolean logic, validation, dictionaries, 2D lists, searching, sorting and files.</p></div>
    <div><h3>How each stall works</h3><p>Pupils change a working program, predict what another will print, fix or rebuild one, then write their own. The fifth job is worded like an exam question. These are our own questions, not past papers. Hints come one at a time. Stalls can be done in any order.</p></div>
    <div><h3>Privacy and shared computers</h3><p>There are no accounts and nothing pupils type is sent anywhere. Progress is kept in this browser only, so clear it between pupils who share a machine.</p><button id="reset">Clear all progress</button></div></div></section>`;
  shop();
  const r = $('#reset');
  r.onclick = () => {
    if (r.dataset.sure) { S = { done: {}, code: {}, sketch: {}, spent: 0, owned: [], worn: [] }; save(); showPurse(); home(); scrollTo(0, 0); }
    else { r.dataset.sure = 1; r.textContent = 'Really clear it? Press again'; setTimeout(() => { delete r.dataset.sure; r.textContent = 'Clear all progress'; }, 5000); }
  };
  document.querySelectorAll('.wide').forEach((w, k) => {
    const at = [near, far][k].findIndex(s => s.id === here);
    if (at >= 0) w.scrollLeft = (26 + at * 175 + 81) / 1440 * w.scrollWidth - w.clientWidth / 2;
  });
}
function shop() {
  $('.shop').innerHTML = `<svg viewBox="0 -20 200 220" role="img" aria-label="Pip the python${S.worn.length ? ' wearing ' + S.worn.map(id => PRIZES.find(p => p.id === id).name.toLowerCase()).join(' and ') : ''}">${pip(S.worn, S.worn.length > 0)}</svg>
  <div><p>This is Pip. Every job on the pier earns tickets, and Pip would like to spend them. You have <b>${purse()}</b>.</p><ul>${PRIZES.map(p => {
    const own = S.owned.includes(p.id), on = S.worn.includes(p.id);
    return `<li><span>${p.name}</span><button data-prize="${p.id}" ${own ? `aria-pressed="${on}"` : ''} class="${own ? '' : 'sunny'}" ${!own && purse() < p.cost ? 'disabled' : ''} aria-label="${own ? (on ? 'Take off ' : 'Wear ') + p.name : `Buy ${p.name} for ${p.cost} tickets`}">${own ? on ? 'Take off' : 'Wear' : `${p.cost} tickets`}</button></li>`;
  }).join('')}</ul></div>`;
  $('.shop').onclick = e => {
    const p = PRIZES.find(x => x.id === e.target.dataset?.prize); if (!p) return;
    if (!S.owned.includes(p.id)) { if (purse() < p.cost) return; S.owned.push(p.id); S.spent += p.cost; }
    const on = S.worn.includes(p.id);
    S.worn = S.worn.filter(id => PRIZES.find(x => x.id === id).slot !== p.slot);
    if (!on) S.worn.push(p.id);
    save(); showPurse(); shop(); $(`[data-prize=${p.id}]`).focus();
  };
}

/* ---------- A stall ---------- */
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
function stall(s, i) {
  const t = s.tasks[i], id = tid(s, i), code = t.type === 'code';
  main.innerHTML = `<div class="stage" style="--hue:${s.hue}${s.scene ? `;--scene:${s.scene}` : ''}"><section class="brief">
    <ol class="steps">${s.tasks.map((x, k) => `<li><a href="#${tid(s, k)}" class="${S.done[tid(s, k)] ? 'done' : ''}" ${k === i ? 'aria-current="step"' : ''} aria-label="Job ${k + 1}: ${esc(x.title)}${S.done[tid(s, k)] ? ', done' : ''}">${k + 1}</a></li>`).join('')}</ol>
    <p class="where">${s.name}: ${s.topic[0].toLowerCase() + s.topic.slice(1)}${i === 4 ? '. Exam style' : ''}</p><h1>${t.title}</h1>${t.learn}
    <div class="task">${t.type === 'predict' ? '<p>Read the program. What will it print? Decide before you run it.</p>' : t.task.includes('<pre') || t.task.includes('<ul') ? t.task : `<p>${t.task}</p>`}${Object.entries(t.files || {}).map(([f, x]) => `<p class="file">${esc(f)}</p><pre>${esc(x)}</pre>`).join('')}</div>
    ${t.hints ? '<div class="help"><div id="hints" aria-live="polite"></div><button id="hint">Give me a hint</button></div>' : ''}</section>
    <section class="bench"><div class="view"></div>
    ${code ? editorHTML : t.type === 'predict' ? `<pre class="show">${paint(t.code)}</pre><div class="pick">${t.options.map((o, k) => `<button data-pick="${k}">${esc(o)}</button>`).join('')}</div>${t.note ? `<p style="padding:0 16px">${t.note}</p>` : ''}`
      : '<div class="sort"><div><h2>Your program. Tap a line to take it out.</h2><div class="prog"></div></div><div><h2>Spare lines. Tap one to add it.</h2><div class="bank"></div></div></div>'}
    <div class="tools"><button id="run" class="${t.type === 'predict' ? '' : 'sunny'}" ${t.type === 'predict' ? 'hidden' : ''}>Run</button>${t.type === 'predict' ? '' : '<button id="check" class="go">Check it</button>'}${code ? '<button id="undo" class="end">Start again</button>' : ''}</div>
    <div class="out" role="log" aria-label="Output" ${t.type === 'predict' ? 'hidden' : ''}></div><div class="say" role="status"></div></section></div>`;
  const view = $('.view'), say = $('.say');
  const look = (lines, win) => { view.innerHTML = scene(s, lines, S.worn, win); };
  const term = terminal($('.out'), l => look(l));
  let ed = null, get, used = 0;
  look([]);

  const win = (note, lines) => {
    const first = !S.done[id], pay = used > (t.hints?.length ?? 9) ? 5 : 10;
    if (first) { S.done[id] = pay; save(); showPurse(); $(`.steps a[aria-current]`).classList.add('done'); }
    look(lines, true);
    if (motion()) for (let k = 0; k < 26; k++) { const b = document.createElement('i'); b.className = 'bit'; b.style.cssText = `left:${Math.random() * 100}%;background:${['#ffd23f', '#fff', '#43bd70', '#e8316b'][k % 4]};animation-delay:${Math.random() * .5}s`; view.append(b); }
    const later = s.tasks.findIndex((_, k) => k > i && !S.done[tid(s, k)]), n = later >= 0 ? { s, i: later } : nextUp();
    say.className = 'say ok';
    say.innerHTML = `<h2>${doneIn(s) === s.tasks.length && first ? `${s.name} is yours!` : 'Spot on!'}</h2><p>${note || ''}${first ? ` You earned ${pay} tickets.` : ''}</p>${n ? `<a class="btn go" href="#${tid(n.s, n.i)}">${n.s === s ? 'Next job' : `On to ${n.s.name}`}</a>` : '<a class="btn go" href="#pier">Back to the pier</a>'}`;
    say.scrollIntoView({ block: 'nearest', behavior: motion() ? 'smooth' : 'auto' });
  };

  if (t.type === 'predict') {
    get = () => t.code;
    $('.pick').onclick = e => {
      const k = e.target.dataset?.pick; if (k === undefined) return;
      if (+k !== t.right) { e.target.className = 'wrong'; e.target.disabled = true; say.className = 'say'; say.innerHTML = '<p>Not that one. Go through it a line at a time, keeping track of each value, then pick again.</p>'; return; }
      e.target.className = 'right'; document.querySelectorAll('.pick button').forEach(b => b.disabled = true);
      $('#run').hidden = $('.out').hidden = false;
      Runner.test(t.code).then(r => { if (!view.isConnected) return; term.clear(); term.print(r.text); win(t.why, r.lines); });
    };
  } else {
    if (code) {
      ed = editor(S.code[id] ?? t.start, v => { S.code[id] = v; save(); });
      get = () => ed.value;
      const u = $('#undo');
      u.onclick = () => { if (busy) return; ed.set(t.start); term.clear(); say.innerHTML = ''; };
    } else {
      const all = shuffle([...t.lines, ...t.decoys]), prog = [];
      const draw = () => {
        $('.prog').innerHTML = prog.map(k => `<button data-k="${k}">${paint(all[k])}</button>`).join('');
        $('.bank').innerHTML = all.map((l, k) => prog.includes(k) ? '' : `<button data-k="${k}">${paint(l)}</button>`).join('');
      };
      $('.sort').onclick = e => { const b = e.target.closest('[data-k]'); if (!b || busy) return; const k = +b.dataset.k, at = prog.indexOf(k); at < 0 ? prog.push(k) : prog.splice(at, 1); draw(); $(`[data-k="${k}"]`).focus(); };
      get = () => prog.map(k => all[k]).join('\n');
      draw();
    }
    $('#check').onclick = async () => {
      if (busy) return;
      const src = get();
      if (!src.trim()) { say.className = 'say'; say.innerHTML = '<p>There is no code to check yet.</p>'; return; }
      busy = true; $('#check').disabled = $('#run').disabled = true; ed?.flag(0);
      const r = await mark(t, src), shown = r.ok ? await Runner.test(src, t.tests?.[0].in, t.files) : null;
      if (!view.isConnected) return;
      busy = false;
      $('#check').disabled = $('#run').disabled = false;
      if (r.ok) { term.clear(); term.print(shown.text); term.saved(shown.disk, t.files); win('', shown.lines); }
      else { say.className = 'say'; say.innerHTML = r.err ? errorHTML(r.err) : `<pre>${esc(r.msg)}</pre>`; ed?.flag(r.err?.line); say.scrollIntoView({ block: 'nearest' }); }
    };
  }
  runButton(get, term, say, n => ed?.flag(n), { opts: () => ({ files: t.files }) });
  const h = $('#hint');
  if (h) h.onclick = () => {
    const box = $('#hints'), p = document.createElement(used < t.hints.length ? 'p' : 'pre');
    p.textContent = used < t.hints.length ? t.hints[used] : t.answer || t.lines.join('\n');
    box.append(p); used++;
    if (used > t.hints.length) h.hidden = true;
    else h.textContent = used === t.hints.length ? `Show me an answer${S.done[id] ? '' : ' (earns 5 tickets, not 10)'}` : 'Another hint';
  };
}

/* ---------- The beach: free play ---------- */
let pickNow = 0;
function beach() {
  main.innerHTML = `<div class="beach"><section class="bench"><div class="head"><h1>The beach</h1><p>No jobs here, just code. Try a program, then change it and see what happens.</p><label for="sketch">Program </label><select id="sketch">${SKETCHES.map((s, i) => `<option value="${i}" ${i === pickNow ? 'selected' : ''}>${s.name}</option>`).join('')}</select></div>
    ${editorHTML}<div class="tools"><button id="run" class="sunny">Run</button><button id="undo" class="end">Start again</button></div></section>
    <section class="sand"><div id="easel" role="img" aria-label="Turtle drawing"></div><div class="out" style="width:100%;margin:0" role="log" aria-label="Output"></div><div class="say" role="status" style="margin:0;width:100%"></div></section></div>`;
  const name = () => SKETCHES[pickNow].name, now = () => S.sketch[name()] ?? SKETCHES[pickNow].code, easel = $('#easel');
  const ed = editor(now(), v => { S.sketch[name()] = v; save(); }), term = terminal($('.out')), say = $('.say');
  const wipe = () => { Runner.halt?.('stop'); easel.replaceChildren(); term.clear(); say.innerHTML = ''; };
  const fit = () => { easel.hidden = !/turtle/.test(ed.value); };
  $('#sketch').onchange = e => { wipe(); pickNow = +e.target.value; ed.set(now()); fit(); };
  $('#undo').onclick = () => { wipe(); ed.set(SKETCHES[pickNow].code); };
  runButton(() => ed.value, term, say, ed.flag, { before() { fit(); easel.replaceChildren(); $('.sand').scrollIntoView({ block: 'nearest' }); }, opts: () => ({ turtle: 'easel', size: 400 }) });
  fit();
  if (!easel.hidden) $('#run').click();
}

/* ---------- Cheat sheet ---------- */
function cheats() {
  main.innerHTML = `<section class="band"><h1>Python cheat sheet</h1><p>Every bit of Python on the pier, on one page. It's fine to look things up. Programmers do it all day.</p>
    <p><label for="find">Find </label><input id="find" type="search" autocomplete="off" placeholder="loop, len, input"></p><p id="none" role="status"></p>
    <div class="cheats">${CHEATS.map(([h, c, n]) => `<article><h2>${h}</h2><pre>${paint(c)}</pre>${n ? `<p>${esc(n)}</p>` : ''}</article>`).join('')}</div></section>`;
  $('#find').oninput = e => {
    const q = e.target.value.trim().toLowerCase(); let n = 0;
    document.querySelectorAll('.cheats article').forEach((a, i) => { a.hidden = q && !CHEATS[i].join(' ').toLowerCase().includes(q); n += !a.hidden; });
    $('#none').textContent = n ? '' : 'Nothing matches that. Try a shorter word.';
  };
}

/* ---------- Routes: #pier, #prizes, #cheats, #beach, #rock, #rock-2 ---------- */
let homeUp = false;
function route() {
  const h = location.hash.slice(1), [a, b] = h.split('-'), s = STALLS.find(x => x.id === a);
  if (!(homeUp && h === 'prizes')) {
    Runner.halt?.('stop'); busy = false;
    if (s) { const i = b ? Math.min(s.tasks.length, Math.max(1, +b || 1)) - 1 : Math.max(0, s.tasks.findIndex((_, k) => !S.done[tid(s, k)])); stall(s, i); }
    else if (h === 'beach') beach(); else if (h === 'cheats') cheats(); else home();
    homeUp = !s && h !== 'beach' && h !== 'cheats';
    scrollTo(0, 0);
  }
  if (h === 'prizes') $('#prizes').scrollIntoView();
}
addEventListener('hashchange', () => { route(); main.focus({ preventScroll: true }); });
showPurse(); route();
}
