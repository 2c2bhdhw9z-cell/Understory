// `js` runs in a worker inside a sandboxed iframe. That gives it an opaque origin: it cannot reach the
// signed-in session, the page or the user's data, and a runaway loop can simply be stopped.

const WORKER = `
const logs = [];
const show = (v, depth, seen) => {
  if (typeof v === 'string') return depth ? JSON.stringify(v) : v;
  if (typeof v === 'bigint') return v + 'n';
  if (typeof v === 'function') return '[function ' + (v.name || 'anonymous') + ']';
  if (v === null || typeof v !== 'object') return String(v);
  if (v instanceof Error) return v.name + ': ' + v.message;
  if (v instanceof Date) return isNaN(v) ? 'Invalid Date' : v.toString();
  if (v instanceof RegExp) return String(v);
  if (seen.has(v)) return '[circular]';
  if (depth > 3) return '…';
  seen.add(v);
  const more = (n) => (n > 100 ? ', … ' + (n - 100) + ' more' : '');
  const list = (items, total) => items.slice(0, 100).join(', ') + more(total);
  let out;
  if (Array.isArray(v) || ArrayBuffer.isView(v)) out = '[' + list(Array.from(v).slice(0, 101).map((x) => show(x, depth + 1, seen)), v.length) + ']';
  else if (v instanceof Map) out = 'Map {' + list([...v].map(([k, x]) => show(k, depth + 1, seen) + ' => ' + show(x, depth + 1, seen)), v.size) + '}';
  else if (v instanceof Set) out = 'Set {' + list([...v].map((x) => show(x, depth + 1, seen)), v.size) + '}';
  else {
    const keys = Object.keys(v);
    out = keys.length ? '{ ' + list(keys.map((k) => (/^[A-Za-z_$][\\w$]*$/.test(k) ? k : JSON.stringify(k)) + ': ' + show(v[k], depth + 1, seen)), keys.length) + ' }' : '{}';
  }
  seen.delete(v);
  return out;
};
for (const level of ['log', 'info', 'warn', 'error', 'debug']) {
  console[level] = (...a) => { if (logs.length < 1000) logs.push(a.map((x) => show(x, 0, new Set())).join(' ')); };
}
const compile = (code) => {
  // Top-level const and let become var, so names last from one js line to the next.
  const src = code.replace(/^\\s*(const|let)\\s+(?=[A-Za-z_$\\[{])/, 'var ');
  if (/^\\s*\\{[\\s\\S]*\\}\\s*;?\\s*$/.test(src)) {
    try { new Function('return (' + src.replace(/;\\s*$/, '') + ')'); return '(' + src.replace(/;\\s*$/, '') + ')'; } catch {}
  }
  try { new Function(src); return src; } catch (e) {
    if (!/\\bawait\\b/.test(src)) return src;
    try { new Function('return async () => (' + src + ')'); return '(async () => (' + src + '))()'; } catch {}
    return '(async () => {' + src + '})()';
  }
};
onmessage = async ({ data }) => {
  let result, error;
  try {
    let value = (0, eval)(compile(data.code));
    if (value && typeof value.then === 'function') value = await value;
    if (value !== undefined) result = show(value, 0, new Set());
  } catch (e) {
    error = e && e.name ? e.name + ': ' + e.message : 'Uncaught ' + String(e);
  }
  postMessage({ id: data.id, logs: logs.splice(0), result, error });
};
`;

const FRAME = `<!doctype html><script>
let worker = null, url = null;
addEventListener('message', ({ data, source }) => {
  if (source !== parent) return;
  if (data.kill) { worker?.terminate(); worker = null; return; }
  if (data.workerSource) url = URL.createObjectURL(new Blob([data.workerSource], { type: 'text/javascript' }));
  if (!data.run) return;
  if (!worker) {
    worker = new Worker(url);
    worker.onmessage = (m) => parent.postMessage(m.data, '*');
    worker.onerror = (m) => { parent.postMessage({ id: data.run.id, logs: [], error: m.message || 'the script crashed' }, '*'); m.preventDefault(); };
  }
  worker.postMessage(data.run);
});
parent.postMessage('ready', '*');
<\/script>`;

export function createJsSandbox() {
  let frame = null;
  let ready = null;
  let seq = 0;
  const waiting = new Map();

  const onMessage = (e) => {
    if (!frame || e.source !== frame.contentWindow) return;
    if (e.data === 'ready') {
      frame.contentWindow.postMessage({ workerSource: WORKER }, '*');
      frame.dataset.ready = '1';
      frame.onready?.();
    } else waiting.get(e.data.id)?.(e.data);
  };

  function start() {
    addEventListener('message', onMessage);
    frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.hidden = true;
    frame.srcdoc = FRAME;
    ready = new Promise((resolve) => { frame.onready = resolve; });
    document.body.append(frame);
  }

  return {
    /** Resolves with { logs, result, error }. A script that runs too long is stopped. */
    async run(code, { signal, timeout = 4000 } = {}) {
      if (!frame) start();
      await ready;
      const id = ++seq;
      return new Promise((resolve) => {
        const finish = (value) => {
          clearTimeout(timer);
          waiting.delete(id);
          signal?.removeEventListener('abort', stop);
          resolve(value);
        };
        const kill = (error) => {
          frame?.contentWindow.postMessage({ kill: true }, '*');
          finish({ logs: [], error });
        };
        const stop = () => kill('stopped');
        const timer = setTimeout(() => kill(`stopped after ${timeout / 1000} seconds`), timeout);
        signal?.addEventListener('abort', stop);
        waiting.set(id, finish);
        frame.contentWindow.postMessage({ run: { id, code } }, '*');
      });
    },
    dispose() {
      removeEventListener('message', onMessage);
      frame?.remove();
      frame = null;
    },
  };
}
