// Running JavaScript and previewing pages. User code only ever executes inside sandboxed iframes
// (no same-origin), and Run puts it in a worker there so that Stop can end an endless loop.
import { html, useState, useEffect, useRef, useLayoutEffect, Button, IconButton, cls, markdown } from '@os/ui';
import { nameOf, extOf, ROOT } from './tree.js';
import { buildJob, buildPage, resolveRef, isLocal, inProject } from './build.js';
import { RUNNER } from './sandbox.js';

export const isScript = (p) => ['.js', '.mjs'].includes(extOf(p));
const isMarkdown = (p) => ['.md', '.markdown'].includes(extOf(p));
const MAX_LINES = 1000;

export function useOutput(ctx, { textOf, openFile }) {
  const [mode, setMode] = useState(null); // null | 'run' | 'preview'
  const [target, setTarget] = useState(null);
  const [job, setJob] = useState(null);
  const [page, setPage] = useState(null);
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const [entries, setEntries] = useState([]);
  const runFrame = useRef();
  const pageFrame = useRef();
  const s = useRef({ buffer: [], flush: 0, deps: new Set(), timer: 0, seq: 0, failed: false, line: 0, name: '' }).current;
  Object.assign(s, { mode, target });

  const read = async (path) => textOf(path) ?? ctx.fs.readText(path);
  const push = (level, text) => {
    s.buffer.push({ level, text: String(text).slice(0, 4000), key: ++s.seq });
    if (!s.flush) {
      s.flush = setTimeout(() => {
        const more = s.buffer.splice(0);
        s.flush = 0;
        setEntries((old) => [...old, ...more].slice(-MAX_LINES));
      }, 40);
    }
  };
  const clear = () => { s.buffer.length = 0; setEntries([]); };

  const run = async (path, errorLine = 0) => {
    const id = ++s.seq;
    Object.assign(s, { runId: id, failed: false, line: errorLine, name: nameOf(path) });
    setMode('run');
    setTarget(path);
    setPage(null);
    setJob(null);
    clear();
    setStatus('Running…');
    setRunning(true);
    try {
      const built = await buildJob(path, read);
      if (s.runId === id) setJob({ id, built });
    } catch (e) {
      push('error', e.message);
      setRunning(false);
      setStatus('Could not run');
    }
  };
  const stop = () => {
    s.runId = 0;
    setJob(null); // removing the sandbox ends its worker
    setRunning(false);
    setStatus('Stopped');
    push('note', 'Stopped.');
  };

  const rebuild = async (path = s.target) => {
    if (!path) return;
    const id = ++s.seq;
    s.pageId = id;
    try {
      const text = await read(path);
      const built = isMarkdown(path) ? { md: text, deps: new Set() } : await buildPage(path, text, read, ctx.fs.readBytes);
      if (s.pageId !== id) return;
      s.deps = built.deps;
      clear();
      setPage({ id, path, ...built });
      for (const missing of built.missing || []) push('warn', `Missing file: ${missing}`);
    } catch (e) {
      if (s.pageId === id) push('error', `Could not preview: ${e.message}`);
    }
  };
  const preview = (path) => {
    s.runId = 0;
    setJob(null);
    setRunning(false);
    setStatus('');
    setMode('preview');
    setTarget(path);
    setPage(null);
    rebuild(path);
  };
  const close = () => { s.runId = 0; s.pageId = 0; setMode(null); setJob(null); setPage(null); setRunning(false); clear(); };
  const changed = (path) => {
    if (s.mode !== 'preview' || (path !== s.target && !s.deps.has(path))) return;
    clearTimeout(s.timer);
    s.timer = setTimeout(() => rebuild(), 450);
  };
  const moved = (from, to) => { if (s.target === from) { s.target = to; setTarget(to); } };

  const follow = async (href) => {
    const path = resolveRef(href, s.target);
    if (!inProject(path, s.target) || !(await ctx.fs.exists(path).catch(() => false))) { push('warn', `No such file in this project: ${href}`); return; }
    if (['.html', '.htm', '.md'].includes(extOf(path))) preview(path);
    openFile(path);
  };

  useEffect(() => {
    const onMessage = (e) => {
      const fromRun = !!runFrame.current && e.source === runFrame.current.contentWindow;
      const fromPage = !!pageFrame.current && e.source === pageFrame.current.contentWindow;
      if (!fromRun && !fromPage) return;
      const m = e.data || {};
      if (m.type === 'log') {
        const syntax = fromRun && s.line && /^SyntaxError/.test(m.text);
        push(m.level, syntax ? `${m.text}\n    near line ${s.line} of ${s.name}` : m.text);
        if (fromRun && m.failed) s.failed = true;
      } else if (m.type === 'clear') clear();
      else if (m.type === 'done' && fromRun) { setRunning(false); setStatus(s.failed ? 'Ended with an error' : 'Finished'); }
      else if (m.type === 'navigate' && fromPage) follow(String(m.href));
    };
    addEventListener('message', onMessage);
    return () => { removeEventListener('message', onMessage); clearTimeout(s.timer); clearTimeout(s.flush); };
  }, []);

  return { mode, target, job, page, running, status, entries, run, stop, preview, close, clear, changed, moved, rebuild, follow, runFrame, pageFrame, readUrl: ctx.fs.url };
}

function Console({ entries, empty }) {
  const box = useRef();
  const stick = useRef(true);
  useLayoutEffect(() => { if (stick.current) box.current.scrollTop = box.current.scrollHeight; }, [entries]);
  return html`<div class="code-console" role="log" aria-label="Console output" ref=${box}
    onScroll=${() => { const b = box.current; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 30; }}>
    ${!entries.length && empty && html`<div class="code-line code-note">${empty}</div>`}
    ${entries.map((x) => html`<div key=${x.key} class=${cls('code-line', 'code-' + x.level)}>${x.text}</div>`)}
  </div>`;
}

function Markdown({ output }) {
  const page = output.page;
  const doc = new DOMParser().parseFromString(markdown(page.md), 'text/html');
  for (const img of doc.querySelectorAll('img[src]')) {
    const src = img.getAttribute('src');
    if (isLocal(src)) img.setAttribute('src', output.readUrl(resolveRef(src, page.path)));
  }
  const onClick = (e) => {
    const a = e.target.closest('a[href]');
    if (!a) return;
    e.preventDefault();
    const href = a.getAttribute('href');
    if (isLocal(href)) output.follow(href);
    else if (/^https?:/i.test(href)) window.open(href, '_blank', 'noopener');
  };
  return html`<div class="code-md" aria-label="Markdown preview" onClick=${onClick} dangerouslySetInnerHTML=${{ __html: doc.body.innerHTML }}></div>`;
}

export function OutputPanel({ output }) {
  const { mode, target, job, page, running, status, entries } = output;
  const isMd = mode === 'preview' && target && isMarkdown(target);
  // With the folder: two projects usually both have an index.html.
  const label = !target ? '' : target.startsWith(ROOT + '/') ? target.slice(ROOT.length + 1) : nameOf(target);
  return html`<section class="code-panel" aria-label=${mode === 'run' ? 'Run output' : 'Preview'}>
    <div class="code-outhead">
      <strong class="ellipsis" title=${target}>${mode === 'run' ? 'Console' : 'Preview'} · ${label}</strong>
      <span class="muted small" aria-live="polite">${status}</span>
      <span class="spacer"></span>
      ${running && html`<${Button} small variant="danger" icon="square" title="Stop the program" onClick=${output.stop}>Stop<//>`}
      ${mode === 'run' ? html`<${IconButton} icon="rotate-ccw" title="Run again" size=${14} onClick=${() => output.run(target)} />`
    : html`<${IconButton} icon="refresh-cw" title="Reload the preview" size=${14} onClick=${() => output.rebuild()} />`}
      <${IconButton} icon="trash-2" title="Clear the console" size=${14} onClick=${output.clear} />
      <${IconButton} icon="x" title="Close the output" size=${14} onClick=${output.close} />
    </div>
    ${mode === 'run' && html`<${Console} entries=${entries} empty=${running ? 'Waiting for output…' : 'The program printed nothing.'} />
      ${job && html`<iframe key=${job.id} ref=${output.runFrame} class="code-runframe" title="JavaScript sandbox" sandbox="allow-scripts" srcdoc=${RUNNER}
        onLoad=${() => output.runFrame.current.contentWindow.postMessage({ job: job.built }, '*')}></iframe>`}`}
    ${mode === 'preview' && (isMd ? page && html`<${Markdown} output=${output} />`
    : page && html`<iframe key=${page.id} ref=${output.pageFrame} class="code-page" title="Page preview" sandbox="allow-scripts allow-forms" srcdoc=${page.doc}></iframe>`)}
    ${mode === 'preview' && entries.length > 0 && html`<div class="code-pageconsole"><${Console} entries=${entries} /></div>`}
  </section>`;
}
