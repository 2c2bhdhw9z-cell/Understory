// Code that runs INSIDE the sandboxes. These functions are turned into text, so they must not use anything
// from outside their own body.

function workerMain(job) {
  const send = (m) => self.postMessage(m);
  let lines = 0;
  let depth = 0;
  const show = (v, level, seen) => {
    if (typeof v === 'string') return level ? JSON.stringify(v) : v;
    if (typeof v === 'bigint') return `${v}n`;
    if (typeof v === 'symbol' || v === null || typeof v !== 'object' && typeof v !== 'function') return String(v);
    if (typeof v === 'function') return `[Function ${v.name || 'anonymous'}]`;
    if (v instanceof Error) return `${v.name}: ${v.message}`;
    if (v instanceof Date) return Number.isNaN(v.getTime()) ? 'Invalid Date' : v.toISOString();
    if (v instanceof RegExp || v instanceof Promise) return v instanceof RegExp ? String(v) : 'Promise';
    if (seen.has(v)) return '[Circular]';
    if (level > 3) return Array.isArray(v) ? '[…]' : '{…}';
    seen.add(v);
    const next = (x) => show(x, level + 1, seen);
    const more = (n) => (n > 100 ? `, … ${n - 100} more` : '');
    let out;
    if (Array.isArray(v) || ArrayBuffer.isView(v)) out = `[${Array.from(v).slice(0, 100).map(next).join(', ')}${more(v.length)}]`;
    else if (v instanceof Map) out = `Map(${v.size}) {${[...v].slice(0, 100).map(([k, x]) => `${next(k)} => ${next(x)}`).join(', ')}${more(v.size)}}`;
    else if (v instanceof Set) out = `Set(${v.size}) {${[...v].slice(0, 100).map(next).join(', ')}${more(v.size)}}`;
    else {
      const keys = Object.keys(v);
      const kind = v.constructor && v.constructor !== Object ? `${v.constructor.name} ` : '';
      out = `${kind}{${keys.slice(0, 100).map((k) => `${/^[A-Za-z_$][\w$]*$/.test(k) ? k : JSON.stringify(k)}: ${next(v[k])}`).join(', ')}${more(keys.length)}}`;
    }
    seen.delete(v);
    return out;
  };
  // console.log('%s is %d', name, age) works as in the browser's own console; %c styles are dropped.
  const fill = (args) => {
    if (typeof args[0] !== 'string' || !args[0].includes('%')) return args;
    const rest = args.slice(1);
    const first = args[0].replace(/%([sdifoOc%])/g, (m, kind) => {
      if (kind === '%') return '%';
      if (!rest.length) return m;
      const v = rest.shift();
      if (kind === 'c') return '';
      if (kind === 'd' || kind === 'i') return String(Math.trunc(Number(v)));
      if (kind === 'f') return String(Number(v));
      return show(v, kind === 's' ? 0 : 1, new Set());
    });
    return [first, ...rest];
  };
  const log = (level, args, failed) => {
    if (lines > 1000) return;
    if (lines++ === 1000) { send({ type: 'log', level: 'warn', text: 'More output is hidden after 1000 lines.' }); return; }
    send({ type: 'log', level, failed, text: '  '.repeat(depth) + fill(args).map((a) => show(a, 0, new Set())).join(' ') });
  };
  const table = (data) => {
    if (!data || typeof data !== 'object') return show(data, 0, new Set());
    const rows = Object.entries(data);
    const cols = [...new Set(rows.flatMap(([, r]) => (r && typeof r === 'object' ? Object.keys(r) : ['value'])))];
    const cells = [['(index)', ...cols], ...rows.map(([i, r]) => [i, ...cols.map((c) => {
      const v = r && typeof r === 'object' ? r[c] : c === 'value' ? r : undefined;
      return v === undefined ? '' : show(v, 1, new Set());
    })])];
    const widths = cells[0].map((_, i) => Math.max(...cells.map((r) => String(r[i]).length)));
    return cells.map((r) => r.map((c, i) => String(c).padEnd(widths[i])).join(' | ')).join('\n');
  };
  const counts = {};
  const times = {};
  Object.assign(console, {
    log: (...a) => log('log', a), info: (...a) => log('info', a), warn: (...a) => log('warn', a), error: (...a) => log('error', a),
    debug: (...a) => log('log', a), trace: (...a) => log('log', a), dir: (...a) => log('log', a),
    table: (d) => log('log', [table(d)]), clear: () => send({ type: 'clear' }),
    assert: (ok, ...a) => { if (!ok) log('error', ['Assertion failed:', ...a]); },
    count: (k = 'default') => { counts[k] = (counts[k] || 0) + 1; log('log', [`${k}: ${counts[k]}`]); },
    time: (k = 'default') => { times[k] = performance.now(); },
    timeEnd: (k = 'default') => log('log', [`${k}: ${(performance.now() - (times[k] ?? performance.now())).toFixed(1)} ms`]),
    group: (...a) => { if (a.length) log('log', a); depth++; }, groupEnd: () => { depth = Math.max(0, depth - 1); },
  });
  self.alert = (m) => log('info', [m]);
  // A worker has no dialogs; say so instead of failing with "prompt is not defined".
  self.prompt = (q = '') => { log('warn', [`prompt(${JSON.stringify(q)}) is not available in Run; it returned null.`]); return null; };
  self.confirm = (q = '') => { log('warn', [`confirm(${JSON.stringify(q)}) is not available in Run; it returned false.`]); return false; };

  const fail = (e, how) => {
    let text = e instanceof Error ? `${e.name}: ${e.message}` : `Uncaught ${show(e, 1, new Set())}`;
    const where = String((e && e.stack) || '').split('\n').map((l) => l.trim())
      .filter((l) => l.startsWith('at ') && job.files.some((f) => l.includes(`${f}:`))).slice(0, 5);
    if (where.length) text += `\n    ${where.join('\n    ')}`;
    if (/\b(document|window) is not defined/.test(text)) text += '\n    Run has no page. Put the script in an HTML file and press Preview.';
    lines = Math.min(lines, 999);
    log('error', [how ? `${how} ${text}` : text], true);
  };

  // Count pending timers, so the console can say when the program has finished.
  const pending = new Set();
  let ended = false;
  const later = self.setTimeout.bind(self);
  const every = self.setInterval.bind(self);
  const cancel = self.clearTimeout.bind(self);
  const check = () => later(() => { if (ended && !pending.size) send({ type: 'done' }); }, 30);
  self.setTimeout = (fn, ms, ...args) => {
    const id = later(() => { pending.delete(id); try { if (typeof fn === 'function') fn(...args); } catch (e) { fail(e); } check(); }, ms);
    pending.add(id);
    return id;
  };
  self.setInterval = (fn, ms, ...args) => {
    const id = every(() => { try { fn(...args); } catch (e) { fail(e); } }, ms);
    pending.add(id);
    return id;
  };
  self.clearTimeout = self.clearInterval = (id) => { cancel(id); if (pending.delete(id)) check(); };
  self.addEventListener('error', (e) => { e.preventDefault(); fail(e.error || e.message); });
  self.addEventListener('unhandledrejection', (e) => { e.preventDefault(); fail(e.reason, '(in a promise)'); });

  (async () => {
    try {
      if (job.module) await import(job.url);
      else {
        try { (0, eval)(`${job.code}\n//# sourceURL=${job.name}`); } catch (e) {
          // Top-level await only works in a module.
          if (e instanceof SyntaxError && /\bawait\b/.test(job.code)) await import(job.url);
          else throw e;
        }
      }
    } catch (e) { fail(e); }
    ended = true;
    check();
  })();
}

/** The page of the Run sandbox: it only starts a worker and passes its messages on. */
export const RUNNER = `<!doctype html><script>
addEventListener('message', (e) => {
  if (e.source !== parent || !e.data.job) return;
  const source = '(' + ${JSON.stringify(workerMain.toString())} + ')(' + JSON.stringify(e.data.job) + ')';
  const worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })));
  worker.onmessage = (m) => parent.postMessage(m.data, '*');
  worker.onerror = (m) => {
    m.preventDefault();
    parent.postMessage({ type: 'log', level: 'error', failed: true, text: m.message || 'The program could not start.' }, '*');
    parent.postMessage({ type: 'done' }, '*');
  };
});
</scr` + `ipt>`;

/** Added to previewed pages: console and errors go to the editor, links stay inside the project. */
export function pageBridge() {
  const send = (m) => parent.postMessage(m, '*');
  const show = (v) => {
    try {
      if (typeof v === 'string') return v;
      if (v instanceof Error) return `${v.name}: ${v.message}`;
      if (v instanceof Element) return `<${v.tagName.toLowerCase()}>`;
      return JSON.stringify(v) ?? String(v);
    } catch { return String(v); }
  };
  let lines = 0;
  const log = (level, text) => { if (lines++ < 300) send({ type: 'log', level, text }); };
  for (const level of ['log', 'info', 'warn', 'error', 'debug']) console[level] = (...a) => log(level === 'debug' ? 'log' : level, a.map(show).join(' '));
  addEventListener('error', (e) => {
    e.preventDefault();
    log('error', `${e.message}${e.filename && !e.filename.startsWith('about:') ? ` (${e.filename}:${e.lineno})` : ''}`);
  });
  addEventListener('unhandledrejection', (e) => { e.preventDefault(); log('error', `(in a promise) ${show(e.reason)}`); });
  window.alert = (m) => log('info', `alert: ${show(m)}`);
  // Loops call this (see build.js): after 1.5 s without a pause they are stopped, and sooner the next time.
  let since = 0;
  let tripped = false;
  window.__loopGuard = () => {
    const now = Date.now();
    if (!since) { since = now; setTimeout(() => { since = 0; }); }
    else if (now - since > (tripped ? 100 : 1500)) {
      tripped = true;
      throw new Error('A loop ran too long and was stopped, so that the desktop stays usable.');
    }
  };
  // A sandboxed page has no storage of its own; keep it in memory so that such code still runs.
  try { window.localStorage.getItem('x'); } catch {
    const data = new Map();
    Object.defineProperty(window, 'localStorage', { value: {
      getItem: (k) => (data.has(String(k)) ? data.get(String(k)) : null), setItem: (k, v) => data.set(String(k), String(v)),
      removeItem: (k) => data.delete(String(k)), clear: () => data.clear(), key: (i) => [...data.keys()][i] ?? null, get length() { return data.size; },
    } });
  }
  addEventListener('submit', (e) => { if (!e.defaultPrevented) { e.preventDefault(); log('info', 'Form submitted (a preview has no server).'); } });
  addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href]');
    if (!a || e.defaultPrevented) return;
    const href = a.getAttribute('href');
    e.preventDefault();
    if (href.startsWith('#')) document.getElementById(href.slice(1))?.scrollIntoView();
    else if (!/^([a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) send({ type: 'navigate', href });
    else log('info', `The preview does not leave the project: ${href}`);
  });
}
