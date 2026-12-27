/* Runs Python with Skulpt, and turns errors into plain English. */
// Some hosts forbid eval but allow inline scripts. Skulpt evals a block ending in "\n$name;".
try { (0, eval)('1'); } catch {
  window.eval = src => {
    const s = document.createElement('script');
    s.textContent = src; document.head.append(s); s.remove();
    return window[src.trimEnd().split('\n').pop().replace(/;/g, '').trim()];
  };
}

const Runner = {
  halt: null, // call to stop the program that is running

  /* opts: print(text), ask(prompt) => Promise<string>, limit (ms), turtle (element id), size */
  async run(src, opts) {
    this.halt?.();
    let stopped = null, rejectAsk = null, text = '', count = 0;
    const start = Date.now(), disk = { ...opts.files };
    const halt = why => { stopped = stopped || why || 'stop'; rejectAsk?.(new Error('halt')); };
    this.halt = halt;
    const check = () => {
      if (!stopped && opts.limit && Date.now() - start > opts.limit) stopped = 'loop';
      if (stopped) throw new Error('halt');
    };
    Sk.configure({
      __future__: Sk.python3, yieldLimit: 80, killableWhile: true, killableFor: true,
      output: t => {
        if (stopped) return;
        text += t; count += t.split('\n').length - 1; opts.print?.(t);
        if (count > 1000) stopped = 'loop';
      },
      nonreadopen: true,
      // A pretend disk. Files are plain text in `disk`, and Skulpt asks for them by name.
      fileopen: f => {
        const m = f.mode.v[0], gone = !Object.hasOwn(disk, f.name);
        if (gone && m === 'r') throw new Sk.builtin.IOError(`No such file: '${f.name}'`);
        if (gone || m === 'w') disk[f.name] = '';
        f.data$ = m === 'r' ? disk[f.name] : '';
        f.lineList = f.data$.match(/[^\n]*\n|[^\n]+$/g) || [];
      },
      filewrite: (f, t) => { disk[f.name] += Sk.ffi.remapToJs(t); },
      read: f => { if (!/^(src|\.)/.test(f)) return ''; if (Sk.builtinFiles?.files[f] === undefined) throw `File not found: '${f}'`; return Sk.builtinFiles.files[f]; },
      inputfunTakesPrompt: true,
      inputfun: p => new Promise((res, rej) => { rejectAsk = rej; opts.ask(p).then(res, rej); }),
    });
    if (opts.turtle) Sk.TurtleGraphics = { target: opts.turtle, width: opts.size, height: opts.size, worldWidth: 400, worldHeight: 400 };
    let err = null;
    Sk.inBrowser = false; // otherwise open() looks for page elements
    try {
      await Sk.misceval.asyncToPromise(() => Sk.importMainWithBody('main', false, src, true), { '*': check });
      if (stopped) err = { kind: stopped };
    } catch (e) {
      err = stopped ? { kind: stopped } : e?.kind ? e : explain(e, src);
    }
    if (this.halt === halt) this.halt = null;
    return { text, err, disk, lines: text.replace(/\s+$/, '').split('\n').map(l => l.trimEnd()) };
  },

  /* Runs with ready-made answers instead of asking. */
  test(src, answers = [], files) {
    const left = [...answers];
    return this.run(src, { limit: 4000, files, ask: () => left.length ? Promise.resolve(left.shift()) : Promise.reject({ kind: 'input' }) });
  },
};

const bare = l => l.replace(/"[^"]*"|'[^']*'/g, '""').replace(/#.*/, '');

function explain(e, src) {
  const raw = String(e), rows = src.split('\n');
  let line = e?.traceback?.[0]?.lineno || +(raw.match(/on line (\d+)/)?.[1]) || null;
  if (line > rows.length) line = rows.length;
  const type = raw.match(/^\w+/)?.[0] || 'Error', msg = raw.replace(/ on line \d+$/, '');
  const say = (help, at = line) => ({ kind: 'error', line: at, raw: msg, help });

  if (/Syntax|Indentation|Token|Parse/.test(type) || /bad input|EOF/.test(raw)) {
    // Skulpt often reports the line after the real mistake, so look at the lines up to it.
    const last = line || rows.length;
    let depth = 0, openAt = 0; // brackets can span lines, so judge them over the whole program
    const net = b => (b.match(/[([{]/g) || []).length - (b.match(/[)\]}]/g) || []).length;
    for (let i = 0; i < Math.min(last, rows.length); i++) {
      const b = bare(rows[i]), n = i + 1;
      if (/["']/.test(b.replace(/""/g, '')) && !/"""|'''/.test(rows[i])) return say('A string is missing one of its speech marks. You need one at each end.', n);
      if (/^\s*(if|elif|while)\b.*[^=!<>]=[^=]/.test(b)) return say('To compare two things you need ==. A single = stores a value.', n);
      if (/^\s*(if|elif|else|for|while|def|try|except|with)\b/.test(b) && !/:\s*(\S.*)?$/.test(b)) return say(`This line needs a colon : at the end.`, n);
      if (/^\s*(if|elif|else|for|while|def|try|except|with)\b.*:\s*$/.test(b)) {
        const next = rows.slice(i + 1).find(r => r.trim() && !/^\s*#/.test(r));
        if (next === undefined || next.match(/^\s*/)[0].length <= rows[i].match(/^\s*/)[0].length) return say('The line after a colon needs to be indented by four spaces.', n + 1);
      }
      if (!depth && net(b) > 0) openAt = i;
      depth += net(b);
      if (depth < 0) return say('There is a closing bracket with no opening bracket to match.', n);
      if (/^\s*print\s+\S/.test(b) && !/^\s*print\s*[(=]/.test(b)) return say('print needs brackets, like print("hello").', n);
    }
    if (depth > 0 && rows.slice(last).reduce((d, r) => d + net(bare(r)), depth) > 0) return say('A bracket has been opened but not closed.', openAt + 1);
    if (/indent/i.test(raw)) return say('Check the spaces at the start of this line. Lines in the same block must line up exactly.');
    return say("Python can't read this line. Look for a missing bracket, comma, colon or speech mark.");
  }
  if (type === 'NameError') {
    const name = raw.match(/name '([^']+)'/)?.[1] || '';
    const known = ['print', 'input', 'int', 'float', 'str', 'range', 'len', 'round', 'True', 'False', ...[...src.matchAll(/^\s*(?:def\s+)?(\w+)\s*(?:=[^=]|\()/gm)].map(m => m[1])].filter(k => k !== name);
    const near = known.find(k => k.toLowerCase() === name.toLowerCase()) || known.find(k => close(k, name));
    return say(near ? `Python doesn't know "${name}". Did you mean ${near}? Spelling and capitals have to match.` : `Python doesn't know "${name}". If it's meant to be text, put it in speech marks. If it's a variable, give it a value on an earlier line.`);
  }
  if (type === 'TypeError') {
    if (/concatenate|unsupported operand|not supported between|must be str/.test(raw)) return say("You're mixing a string and a number. Use int() to turn a string into a number, or an f-string to put a number into text.");
    if (/argument/.test(raw)) return say('That function was given the wrong number of values in its brackets.');
    return say("That kind of value can't be used this way. Check what is stored in each variable on this line.");
  }
  if (type === 'ValueError' && /int|float|literal/.test(raw)) return say('int() can only convert text that looks like a whole number, such as "12".');
  if (type === 'IOError') return { ...say("There's no file with that name. Check the spelling, and the .txt on the end."), raw: msg.replace('IOError', 'FileNotFoundError') };
  if (type === 'IndexError') return say("There's nothing at that position. Remember that Python counts from 0.");
  if (type === 'KeyError') return say("That key isn't in the dictionary. Check the spelling.");
  if (type === 'ZeroDivisionError') return say("You can't divide by zero. Check the number on the bottom.");
  if (type === 'UnboundLocalError') return say('Inside a function, this variable is used before it has been given a value.');
  if (type === 'AttributeError') return say(/colour/i.test(raw) ? 'Python uses the American spelling here: color, not colour.' : "That value doesn't have an instruction with that name. Check the word after the dot.");
  if (type === 'ImportError' || type === 'ModuleNotFoundError') return say("That module isn't available here. random, math, time and turtle all work.");
  return say('Something went wrong on this line. Read it aloud, one symbol at a time.');
}
function close(a, b) { // one letter added, missing, changed, or two swapped
  if (Math.abs(a.length - b.length) > 1 || b.length < 3) return false;
  let i = 0; while (a[i] === b[i] && i < a.length) i++;
  return a.slice(i + 1) === b.slice(i + 1) || a.slice(i) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

/* Marks a task. Returns {ok, msg, err}. */
async function mark(task, src) {
  const code = src.split('\n').map(l => l.replace(/^\s*#.*/, '')).join('\n');
  const quote = l => l.length ? l.map(x => x || '(blank line)').join('\n') : '(nothing)';
  const tests = task.tests || [{}];
  for (const t of tests) {
    const fed = t.in?.length ? `When someone types ${t.in.map(x => `"${x}"`).join(' then ')}:\n` : '';
    const r = await Runner.test(t.after ? `${src}\nprint("@@test")\n${t.after}` : src, t.in, t.files || task.files);
    if (r.err?.kind === 'stop') return { ok: false, msg: 'Stopped.' };
    if (r.err?.kind === 'loop') return { ok: false, msg: 'Your program never finishes. Check what makes the loop stop.' };
    if (r.err?.kind === 'input') return { ok: false, msg: `${fed}Your program asked for more answers than expected. Count your input() lines, and check any loop knows when to stop.` };
    if (r.err) return { ok: false, err: r.err };
    let got = r.lines.join('\n') === '' ? [] : r.lines;
    if (t.after) got = got.slice(got.lastIndexOf('@@test') + 1);
    if (t.want !== undefined) {
      const want = t.want.split('\n');
      if (got.join('\n') !== t.want) {
        const flat = a => a.join('').toLowerCase().replace(/[^a-z0-9£]/g, '');
        const nudge = flat(got) === flat(want) ? 'So close! Check spaces, capitals and punctuation.\n' : '';
        const short = a => a.length > 6 ? [...a.slice(0, 6), '…'] : a;
        return { ok: false, msg: `${nudge}${t.after ? `We ran ${t.after}\n` : fed}Expected:\n${quote(short(want))}\n\nYour program printed:\n${quote(short(got))}` };
      }
    }
    for (const [name, want] of Object.entries(t.wantFile || {})) if (r.disk[name] !== want) return { ok: false, msg: `${name} should contain:\n${want}\nYours contains:\n${r.disk[name] || '(nothing)'}` };
    if (task.check) { const c = task.check(got, code); if (c !== true) return { ok: false, msg: c }; }
  }
  if (task.decoys?.some(d => src.split('\n').includes(d))) return { ok: false, msg: 'That prints the right thing, but one line is a decoy that does nothing useful. Tap it to take it out.' };
  for (const [re, msg] of task.need || []) if (!re.test(code)) return { ok: false, msg };
  return { ok: true };
}
