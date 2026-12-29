// Search (and replace) across every text file in /Projects, including unsaved text in open tabs.
import { html, useState, useEffect, useLayoutEffect, useRef, Button, IconButton, Icon, cls } from '@os/ui';
import { ROOT, extOf, nameOf, parentOf, iconFor } from './tree.js';

const TEXT = ['.js', '.mjs', '.cjs', '.jsx', '.ts', '.tsx', '.json', '.html', '.htm', '.css', '.md', '.markdown', '.py', '.xml', '.svg', '.txt', '.csv', '.yml', '.yaml', '.toml', '.sh', ''];
const LIMIT = 500;

export function pattern(query, { caseSensitive, regex }) {
  const source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(source, `g${regex ? 'm' : ''}${caseSensitive ? '' : 'i'}`); // m: ^ and $ mean line ends when replacing too
}

export function matchesIn(text, re, max = LIMIT) {
  const out = [];
  const lines = text.split(/\r\n?|\n/);
  for (let i = 0; i < lines.length && out.length < max; i++) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(lines[i])) && out.length < max) {
      if (!m[0]) { re.lastIndex++; continue; }
      out.push({ line: i + 1, from: m.index, to: m.index + m[0].length, text: lines[i] });
    }
  }
  return out;
}

export function SearchPanel({ ctx, files, textOf, onOpen, onReplace, tick }) {
  const [query, setQuery] = useState(() => ctx.prefs.get('query', ''));
  const [replacement, setReplacement] = useState('');
  const [caseSensitive, setCase] = useState(false);
  const [regex, setRegex] = useState(false);
  const [state, setState] = useState({ results: null, error: '' });
  const [again, setAgain] = useState(0);
  const input = useRef();
  const cache = useRef(new Map()).current;
  const seq = useRef(0);

  // Only when the person asked for Search, not when a window is restored with it open.
  // A layout effect, so that typing right after Ctrl+Shift+F cannot still land in the editor.
  useLayoutEffect(() => { if (tick) { input.current.focus(); input.current.select(); } }, [tick]);

  const candidates = () => files.filter((f) => f.type === 'file' && f.path.startsWith(ROOT + '/') && TEXT.includes(extOf(f.path)) && f.size < 400_000)
    .sort((a, b) => a.path.localeCompare(b.path));
  const read = async (f) => {
    const open = textOf(f.path);
    if (open !== undefined) return open;
    const hit = cache.get(f.id);
    if (hit && hit.modified === f.modified) return hit.text;
    const text = await ctx.fs.readText(f.path);
    cache.set(f.id, { modified: f.modified, text });
    return text;
  };

  useEffect(() => {
    const id = ++seq.current;
    if (!query) { setState({ results: null, error: '' }); return undefined; }
    const timer = setTimeout(async () => {
      let re;
      try { re = pattern(query, { caseSensitive, regex }); } catch (e) { setState({ results: null, error: e.message }); return; }
      const results = [];
      let count = 0;
      for (const f of candidates()) {
        const text = await read(f).catch(() => '');
        const hits = matchesIn(text, re, LIMIT - count);
        if (hits.length) { results.push({ path: f.path, hits }); count += hits.length; }
        if (count >= LIMIT || seq.current !== id) break;
      }
      if (seq.current === id) { ctx.prefs.set('query', query); setState({ results, count, error: '' }); }
    }, 200);
    return () => clearTimeout(timer);
  }, [query, caseSensitive, regex, files, again]);

  const replaceAll = async () => {
    const { results, count } = state;
    if (!results?.length) return;
    const where = `${results.length} ${results.length === 1 ? 'file' : 'files'}`;
    if (!(await ctx.confirm(`Replace ${count}${count >= LIMIT ? '+' : ''} matches in ${where} with “${replacement}”? Each file keeps its old text in History.`, { title: 'Replace in all files', ok: 'Replace all' }))) return;
    const re = pattern(query, { caseSensitive, regex });
    if (new RegExp(re.source, re.flags.replace('g', '')).test('')) { ctx.toast('That expression also matches nothing, so it cannot be replaced safely.'); return; }
    let done = 0;
    for (const r of results) {
      const f = files.find((x) => x.path === r.path);
      if (!f) continue;
      try {
        const text = await read(f);
        const next = regex ? text.replace(re, replacement) : text.replace(re, () => replacement);
        if (next !== text) { await onReplace(f.path, next); cache.delete(f.id); done++; }
      } catch (e) { ctx.toast(`${f.name}: ${e.message}`); }
    }
    ctx.toast(`Replaced in ${done} ${done === 1 ? 'file' : 'files'}`);
    setAgain((n) => n + 1);
  };

  const show = (hit) => {
    const start = Math.max(0, hit.from - 24);
    return html`<span class="code-hittext">${start > 0 ? '…' : ''}${hit.text.slice(start, hit.from).trimStart()}<mark>${hit.text.slice(hit.from, hit.to)}</mark>${hit.text.slice(hit.to, hit.to + 60)}</span>`;
  };

  return html`<div class="code-search">
    <div class="code-searchrow">
      <input ref=${input} class="input grow" type="text" aria-label="Search in files" placeholder="Search in files" value=${query}
        onInput=${(e) => setQuery(e.target.value)} onKeyDown=${(e) => e.key === 'Enter' && state.results?.[0] && onOpen(state.results[0].path, state.results[0].hits[0].line, state.results[0].hits[0].from, state.results[0].hits[0].to)} />
      <button type="button" class=${cls('code-opt', caseSensitive && 'on')} title="Match case" aria-label="Match case" aria-pressed=${caseSensitive} onClick=${() => setCase(!caseSensitive)}>Aa</button>
      <button type="button" class=${cls('code-opt', regex && 'on')} title="Regular expression" aria-label="Regular expression" aria-pressed=${regex} onClick=${() => setRegex(!regex)}>.*</button>
    </div>
    <div class="code-searchrow">
      <input class="input grow" type="text" aria-label="Replace with" placeholder="Replace with" value=${replacement} onInput=${(e) => setReplacement(e.target.value)} />
      <${Button} small title="Replace every match in every file" disabled=${!state.results?.length} onClick=${replaceAll}>All<//>
    </div>
    <div class="code-results">
      ${state.error && html`<div class="code-hint">Not a valid expression: ${state.error}</div>`}
      ${state.results && !state.results.length && html`<div class="code-hint">No matches for “${query}” in Projects.</div>`}
      ${state.results?.length > 0 && html`<div class="code-hint">${state.count}${state.count >= LIMIT ? '+' : ''} matches in ${state.results.length} ${state.results.length === 1 ? 'file' : 'files'}</div>`}
      ${!query && html`<div class="code-hint">Type to search every file in Projects.</div>`}
      ${state.results?.map((r) => html`<div key=${r.path} class="code-result">
        <div class="code-resultfile" title=${r.path}><${Icon} name=${iconFor(r.path)} size=${13} /><strong class="ellipsis">${nameOf(r.path)}</strong><span class="muted ellipsis grow">${parentOf(r.path).slice(ROOT.length + 1)}</span></div>
        ${r.hits.slice(0, 50).map((hit) => html`<button type="button" class="code-hit" onClick=${() => onOpen(r.path, hit.line, hit.from, hit.to)}>
          <span class="code-hitline">${hit.line}</span>${show(hit)}</button>`)}
        ${r.hits.length > 50 && html`<div class="code-hint">${r.hits.length - 50} more in this file</div>`}
      </div>`)}
    </div>
  </div>`;
}
