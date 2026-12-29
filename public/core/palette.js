/** Forage (Ctrl+K): one box to find apps, files and everything apps store, to calculate, and to run commands. */
import { html, useState, useEffect, useLayoutEffect, useRef, Icon, Fragment, cls } from '@os/ui';
import { api } from './api.js';
import { apps } from './apps.js';
import { collection } from './data.js';
import { toast } from './dialogs.js';
import { calculate, convert } from './shell-calc.js';
import { commandsFor } from './shell-commands.js';
import { AppIcon } from './shell-common.js';
import { recents } from './shell-recent.js';
import { sound } from './shell-sound.js';

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const box = Object.assign(document.createElement('textarea'), { value: text });
    document.body.append(box);
    box.select();
    const done = document.execCommand('copy');
    box.remove();
    if (!done) return toast('Your browser did not allow copying.');
  }
  sound('copy');
  toast(`Copied ${text}`);
}

function sumItems(q) {
  const sum = calculate(q);
  const unit = !sum && convert(q);
  if (sum?.error) return [{ key: 'calc', label: 'Calculator', title: sum.error, snippet: q.trim(), glyph: 'calculator', inert: true }];
  if (sum) return [{ key: 'calc', label: 'Calculator', title: `= ${sum.display}`, snippet: 'Press Enter to copy', glyph: 'calculator', remember: true, run: () => copy(sum.copy) }];
  if (unit) return [{ key: 'unit', label: 'Convert', title: `${unit.from} = ${unit.display}`, snippet: 'Press Enter to copy', glyph: 'repeat', remember: true, run: () => copy(unit.copy) }];
  return [];
}

const appItem = (a) => ({ key: 'app:' + a.id, label: 'App', title: a.name, snippet: a.description, app: a, remember: true, run: () => apps.open(a.id) });

const resultItem = (r) => ({
  key: r.type + (r.path || `${r.collection}:${r.id}`), label: r.label, title: r.title, snippet: r.snippet, remember: true,
  glyph: r.type === 'file' ? (r.isDir ? 'folder' : 'file-text') : 'file-text',
  app: r.type === 'doc' ? apps.get(r.app) : null,
  run: () => (r.type === 'file' ? apps.openPath(r.path, { isDir: r.isDir }) : apps.open(r.app, { id: r.id, collection: r.collection })),
});

function recentItem(r) {
  if (r.kind === 'app') return { ...appItem(r.appInfo), key: r.key, remember: false };
  if (r.kind === 'file') {
    const isDir = r.file.type === 'dir';
    return { key: r.key, label: isDir ? 'Folder' : 'File', title: r.title, snippet: r.file.path, glyph: isDir ? 'folder' : 'file-text', run: () => apps.openPath(r.file.path, { isDir }) };
  }
  return { key: r.key, label: r.label, title: r.title, app: r.appInfo, run: () => apps.open(r.app, { id: r.id, collection: r.collection }) };
}

export function Palette({ close }) {
  const [q, setQ] = useState('');
  const [found, setFound] = useState({ q: '', list: [] });
  const [index, setIndex] = useState(0);
  const [recent, setRecent] = useState([]);
  const [searches, setSearches] = useState(() => recents.searches());
  const [trashed, setTrashed] = useState(() => new Set());
  const ref = useRef();

  useLayoutEffect(() => ref.current.focus(), []);
  useEffect(() => {
    recents.resolve(apps.get).then(setRecent).catch((e) => console.warn('Recent items unavailable:', e.message));
    // Notes in the trash never show up in search.
    collection('notes').list().then((list) => setTrashed(new Set(list.filter((n) => n.trashed).map((n) => n.id)))).catch(() => {});
  }, []);

  useEffect(() => {
    const query = q.trim().toLowerCase();
    if (!query) { setFound({ q: '', list: [] }); return; }
    let alive = true;
    const t = setTimeout(() => api.get(`/api/search?q=${encodeURIComponent(query)}`).then((list) => alive && setFound({ q: query, list })).catch(() => {}), 120);
    return () => { alive = false; clearTimeout(t); };
  }, [q]);

  const setQuery = (text) => {
    setQ(text);
    setIndex(0);
    ref.current.focus();
  };

  const needle = q.trim().toLowerCase();
  let sections;
  if (!needle) {
    sections = [
      { title: 'Recent', items: recent.slice(0, 6).map(recentItem) },
      { title: 'Recent searches', items: searches.map((s) => ({ key: 'search:' + s, label: 'Search', title: s, glyph: 'history', keep: true, run: () => setQuery(s) })) },
      { title: 'Apps', items: apps.list().filter((a) => !a.hidden).slice(0, 8).map(appItem) },
    ].filter((s) => s.items.length);
  } else {
    const { exact, partial } = commandsFor(q, setQuery);
    const commandKeys = new Set([...exact, ...partial].map((c) => c.key));
    const appHits = apps.list()
      .filter((a) => !a.hidden && (a.name + ' ' + (a.description || '')).toLowerCase().includes(needle))
      .sort((a, b) => !a.name.toLowerCase().startsWith(needle) - !b.name.toLowerCase().startsWith(needle))
      .slice(0, 5)
      .filter((a) => !(a.id === 'settings' && commandKeys.has('cmd:settings')))
      .map(appItem);
    const results = found.q && needle.startsWith(found.q)
      ? found.list.filter((r) => !(r.collection === 'notes' && trashed.has(r.id))).map(resultItem)
      : [];
    sections = [{ items: [...sumItems(q), ...exact, ...appHits, ...partial, ...results] }];
  }
  const items = sections.flatMap((s) => s.items);
  const selected = Math.max(0, Math.min(index, items.length - 1));

  const run = (item) => {
    if (item.inert) return;
    if (item.fill) return item.fill();
    if (item.keep) return item.run();
    if (item.remember && needle) recents.addSearch(q);
    close();
    item.run();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    else if (e.key === 'ArrowDown') setIndex((selected + 1) % (items.length || 1));
    else if (e.key === 'ArrowUp') setIndex((selected - 1 + items.length) % (items.length || 1));
    else if (e.key === 'Enter' && items[selected]) run(items[selected]);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  useEffect(() => { document.querySelector('.palette-item.active')?.scrollIntoView({ block: 'nearest' }); }, [selected]);

  const forget = () => {
    recents.clear();
    setRecent([]);
    setSearches([]);
    ref.current.focus();
  };

  let n = -1;
  return html`<div class="palette-back" onPointerDown=${(e) => e.target === e.currentTarget && close()}>
    <div class="palette" role="dialog" aria-label="Search">
      <input ref=${ref} class="palette-input" placeholder="Search, calculate, or type a command…" aria-label="Search everything" autocomplete="off" spellcheck=${false} value=${q}
        onInput=${(e) => { setQ(e.target.value); setIndex(0); }} onKeyDown=${onKey} />
      <div class="palette-list">
        ${sections.map((s, si) => html`<${Fragment} key=${s.title || 'results'}>
          ${s.title && html`<div class="palette-section"><span>${s.title}</span>${si === 0 && (recent.length > 0 || searches.length > 0) && html`<button type="button" class="btn btn-small btn-ghost" onClick=${forget}>Clear recent</button>`}</div>`}
          ${s.items.map((it) => {
            const i = ++n;
            return html`<button type="button" key=${it.key} class=${cls('palette-item', i === selected && 'active', it.inert && 'inert', (it.key === 'calc' || it.key === 'unit') && 'sum')}
              onPointerMove=${() => i !== selected && setIndex(i)} onClick=${() => run(it)}>
              ${it.app ? html`<${AppIcon} app=${it.app} />` : html`<span class="palette-glyph"><${Icon} name=${it.glyph || 'search'} size=${18} /></span>`}
              <span class="grow"><span class="ellipsis">${it.title}</span>${it.snippet && html`<small class="muted ellipsis">${it.snippet}</small>`}</span>
              <span class="chip">${it.label}</span></button>`;
          })}
        <//>`)}
        ${!items.length && html`<p class="muted pad">Nothing matches “${q}”.</p>`}
      </div>
      <div class="palette-foot muted small">
        <span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span>
        <span class="grow"></span><span class="ellipsis">Try “12*7+3”, “10 km” or “new task buy milk”</span>
      </div>
    </div>
  </div>`;
}
