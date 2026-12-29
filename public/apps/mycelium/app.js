// Mycelium: everything you have linked with Roots, drawn as one living web.
import { html, render, useState, useEffect, useRef, usePref, Button, IconButton, Icon, SearchBox, Switch, cls, fmt } from '@os/ui';
import { openLinked } from '/core/roots.js';
import { isPhone, isTouch } from '/core/device.js';
import { plain } from '/apps/notes/md.js';
import { createWeb, colorFor } from './web.js';

const RECENT = 40;
const TEXTUAL = ['.md', '.txt', '.csv', '.json', '.js', '.css', '.html', '.log'];

/** Every linkable item: documents of every declared collection, plus files and folders. */
async function loadItems(ctx) {
  const seen = new Set();
  const jobs = [];
  for (const app of ctx.apps()) {
    for (const c of app.collections || []) {
      if (seen.has(c.name)) continue;
      seen.add(c.name);
      jobs.push(ctx.db(c.name).list().then((docs) => docs.filter((d) => !d.trashed).map((d) => ({
        ref: `doc:${c.name}:${d.id}`, type: 'doc', app: app.id, collection: c.name, id: d.id, label: c.label || app.name,
        title: String(d[c.title || 'title'] || '(untitled)').slice(0, 80), updatedAt: d.updatedAt, doc: d, fields: c.text || [],
      }))).catch(() => []));
    }
  }
  jobs.push(ctx.fs.all().then((files) => files.map((f) => ({
    ref: `file:${f.id}`, type: 'file', app: 'files', label: f.type === 'dir' ? 'Folder' : 'File', title: f.name,
    path: f.path, isDir: f.type === 'dir', updatedAt: f.modified, size: f.size,
  }))).catch(() => []));
  return (await Promise.all(jobs)).flat().sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Shortest chain of links between two items, or null. */
export function shortestPath(links, from, to) {
  const next = new Map();
  for (const { a, b } of links) {
    if (!next.has(a)) next.set(a, []);
    if (!next.has(b)) next.set(b, []);
    next.get(a).push(b); next.get(b).push(a);
  }
  const came = new Map([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const at = queue.shift();
    if (at === to) {
      const out = [];
      for (let r = to; r !== null; r = came.get(r)) out.unshift(r);
      return out;
    }
    for (const n of next.get(at) || []) if (!came.has(n)) { came.set(n, at); queue.push(n); }
  }
  return null;
}

/** How many separate clusters the links form. */
export function colonies(links) {
  const root = new Map();
  const find = (x) => { let r = x; while (root.get(r) !== r) r = root.get(r); root.set(x, r); return r; };
  for (const { a, b } of links) {
    if (!root.has(a)) root.set(a, a);
    if (!root.has(b)) root.set(b, b);
    root.set(find(a), find(b));
  }
  return new Set([...root.keys()].map(find)).size;
}

const Dot = ({ label }) => html`<span class="mycelium-dot" style=${{ background: colorFor(label) }}></span>`;

/** A search field that turns into the chosen item. */
function ItemField({ label, items, value, exclude, onChange, focus }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(() => !!focus && isTouch());
  const ref = useRef();
  useEffect(() => { if (focus && !isTouch()) ref.current?.focus(); }, []);
  const chosen = items.find((i) => i.ref === value);
  if (chosen) {
    return html`<div class="mycelium-field"><span class="small muted">${label}</span>
      <div class="mycelium-chosen"><${Dot} label=${chosen.label} /><span class="grow ellipsis">${chosen.title}</span><span class="chip">${chosen.label}</span>
      <${IconButton} icon="x" size=${13} title=${`Change ${label.toLowerCase()}`} onClick=${() => { onChange(null); setQ(''); }} /></div></div>`;
  }
  const needle = q.trim().toLowerCase();
  const found = items.filter((i) => i.ref !== exclude && (!needle || `${i.title} ${i.label}`.toLowerCase().includes(needle))).slice(0, 40);
  return html`<div class="mycelium-field"><label class="small muted col">${label}
      <input ref=${ref} class="input" value=${q} placeholder="Type to find an item…" onFocus=${() => setOpen(true)} onClick=${() => setOpen(true)}
        onInput=${(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown=${(e) => { if (e.key === 'Enter' && found[0]) { e.preventDefault(); onChange(found[0].ref); } }} /></label>
    ${open && html`<div class="mycelium-options" role="listbox" aria-label=${`${label} choices`}>
      ${found.map((i) => html`<button type="button" role="option" class="list-item" key=${i.ref} onClick=${() => { onChange(i.ref); setOpen(false); }}>
        <${Dot} label=${i.label} /><span class="grow ellipsis">${i.title}</span><span class="chip">${i.label}</span></button>`)}
      ${!found.length && html`<div class="muted small pad">No item matches.</div>`}
    </div>`}
  </div>`;
}

function TwoItems({ items, title, hint, ok, from, close }) {
  const [a, setA] = useState(from || null);
  const [b, setB] = useState(null);
  return html`<div class="mycelium-two">
    ${title && html`<h3>${title}</h3>`}
    ${hint && html`<p class="muted small">${hint}</p>`}
    <${ItemField} label="First item" items=${items} value=${a} exclude=${b} onChange=${setA} focus=${!from && !!title} />
    <${ItemField} label="Second item" items=${items} value=${b} exclude=${a} onChange=${setB} focus=${!!from} />
    <div class="actions">
      ${title && html`<button type="button" class="btn" onClick=${() => close(null)}>Cancel</button>`}
      <button type="button" class="btn btn-primary" disabled=${!a || !b} onClick=${() => close([a, b])}>${ok}</button>
    </div>
  </div>`;
}

function OneItem({ items, from, close }) {
  const [b, setB] = useState(null);
  return html`<div class="mycelium-two"><h3>Link to…</h3>
    <${ItemField} label="Item to link" items=${items} value=${b} exclude=${from} onChange=${setB} focus />
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button>
    <button type="button" class="btn btn-primary" disabled=${!b} onClick=${() => close(b)}>Link</button></div></div>`;
}

/** Markdown as plain reading text: previews never show the punctuation. */
const clean = (s) => String(s).split('\n').filter((l) => !/^\s*(```|~~~|[-*_]{3,}\s*$)/.test(l)).map(plain).filter(Boolean).join('\n');

function Preview({ ctx, item }) {
  const [text, setText] = useState('');
  const ext = item.type === 'file' ? ctx.paths.extname(item.title) : '';
  useEffect(() => {
    let alive = true;
    setText('');
    if (item.type === 'file' && !item.isDir && TEXTUAL.includes(ext) && item.size < 200_000) {
      ctx.fs.readText(item.path).then((t) => alive && setText((ext === '.md' ? clean(t) : t).slice(0, 600))).catch(() => {});
    }
    return () => { alive = false; };
  }, [item.ref, item.updatedAt]);
  if (item.type === 'file') {
    if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'].includes(ext)) return html`<img class="mycelium-thumb" src=${ctx.fs.url(item.path)} alt=${item.title} />`;
    return html`<div class="mycelium-preview"><div class="muted small">${item.path}${item.isDir ? '' : ` · ${fmt.bytes(item.size || 0)}`}</div>${text && html`<pre>${text}</pre>`}</div>`;
  }
  const d = item.doc;
  if (!d) return null;
  const day = (v) => (/^\d{4}-\d\d-\d\d$/.test(v) ? fmt.date(v + 'T12:00') : v);
  const facts = [d.date && `${day(d.date)}${d.start ? ', ' + d.start : ''}`, d.due && `Due ${day(d.due)}`, d.done === true && 'Done', d.email, d.phone].filter(Boolean);
  const body = clean((item.fields || []).map((f) => (typeof d[f] === 'string' ? d[f] : '')).filter(Boolean).join('\n')).slice(0, 500);
  return html`<div class="mycelium-preview">
    ${facts.length > 0 && html`<div class="small">${facts.join(' · ')}</div>`}
    ${body && html`<p>${body}</p>`}
    <div class="muted small">Changed ${fmt.ago(item.updatedAt)}</div>
  </div>`;
}

function Mycelium({ ctx }) {
  const [graph, setGraph] = useState(null);
  const [items, setItems] = useState([]);
  const [unlinked, setUnlinked] = usePref(ctx, 'unlinked', false);
  const [hidden, setHidden] = usePref(ctx, 'hidden', []);
  const [pins, setPins] = usePref(ctx, 'pins', {});
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [path, setPath] = useState(null); // {from, to, refs | null}
  const [picking, setPicking] = useState(null); // ref a path starts from, waiting for a click on the other end
  const [narrow, setNarrow] = useState(false);
  const [replay, setReplay] = useState(null); // how many threads have grown back, or null
  const web = useRef();
  const canvas = useRef();
  const host = useRef();
  const root = useRef();
  const actions = useRef({});

  const reload = async () => {
    try {
      const [g, all] = await Promise.all([ctx.api.get('/api/links'), loadItems(ctx)]);
      setItems(all); setGraph(g);
    } catch (e) { ctx.toast(e.message); }
  };

  // every item we know about, linked ones first resolved by the server
  const known = new Map(items.map((i) => [i.ref, i]));
  for (const n of graph?.nodes || []) known.set(n.ref, { ...known.get(n.ref), ...n });
  const links = graph?.links || [];
  const linked = new Set((graph?.nodes || []).map((n) => n.ref));
  const ghosts = unlinked ? items.filter((i) => !linked.has(i.ref) && !(i.isDir)).slice(0, RECENT) : [];
  // A search result or a card stays on screen even while unlinked items are switched off.
  if (selected && !linked.has(selected) && !ghosts.some((g) => g.ref === selected) && known.has(selected)) ghosts.push(known.get(selected));
  const onPath = new Set(path?.refs || []);
  const shown = [...(graph?.nodes || []).map((n) => ({ ...n, ghost: false })), ...ghosts.map((n) => ({ ...n, ghost: true }))]
    .filter((n) => !hidden.includes(n.label) || onPath.has(n.ref));
  const history = [...links].sort((a, b) => a.createdAt - b.createdAt);
  const grown = replay === null ? links : history.slice(0, replay);
  const sprouted = replay === null ? null : new Set(grown.flatMap((l) => [l.a, l.b]));
  const drawn = sprouted ? shown.filter((n) => sprouted.has(n.ref)) : shown;
  const types = [...[...(graph?.nodes || []), ...ghosts].reduce((m, n) => m.set(n.label, (m.get(n.label) || 0) + 1), new Map())].sort((a, b) => b[1] - a[1]);
  const needle = query.trim().toLowerCase();
  const results = needle ? [...shown, ...items.filter((i) => !shown.some((s) => s.ref === i.ref))].filter((n) => n.title.toLowerCase().includes(needle)).slice(0, 8) : [];
  const name = (ref) => known.get(ref)?.title || 'item';
  const sel = selected && known.get(selected);

  const select = (ref, center) => {
    if (picking && ref && ref !== picking) { grow(picking, ref); setPicking(null); return; }
    setSelected(ref);
    const wide = root.current.clientWidth >= 720;
    if (!ref) return;
    // In a narrow window the card covers the lower part. A clicked node moves only after a double-click would have landed.
    const below = wide ? 0 : host.current.clientHeight * 0.62;
    setTimeout(() => (center ? web.current.center(ref, 0, below) : web.current.reveal(ref, below)), center ? 80 : 450);
  };
  const link = async (a, b) => {
    try {
      const had = links.some((l) => (l.a === a && l.b === b) || (l.a === b && l.b === a));
      await ctx.api.post('/api/links', { a, b });
      ctx.toast(had ? 'Those two are already linked.' : `Linked “${name(a)}” and “${name(b)}”`);
      await reload();
    } catch (e) { ctx.toast(e.message); }
  };
  const unlink = async (l) => {
    await ctx.api.del(`/api/links/${l.id}`);
    setPath(null);
    ctx.toast(`Unlinked “${name(l.a)}” and “${name(l.b)}”`, { action: 'Undo', onAction: () => link(l.a, l.b) });
    reload();
  };
  const grow = (from, to) => {
    const refs = shortestPath(links, from, to);
    setPath({ from, to, refs });
    setSelected(null);
    setQuery('');
  };
  const goTo = (r) => {
    setQuery('');
    if (hidden.includes(r.label)) setHidden(hidden.filter((x) => x !== r.label));
    select(r.ref, true);
  };
  const linkTwo = async () => {
    const pair = await ctx.modal(({ close }) => html`<${TwoItems} items=${[...known.values()]} title="Link two items" ok="Link them" from=${selected} close=${close} />`);
    if (pair) link(...pair);
  };
  const growDialog = async () => {
    const pair = await ctx.modal(({ close }) => html`<${TwoItems} items=${[...known.values()]} title="Grow a path" hint="Find the shortest chain of links between two items." ok="Grow path" from=${selected} close=${close} />`);
    if (pair) grow(...pair);
  };
  const linkFrom = async (from) => {
    const other = await ctx.modal(({ close }) => html`<${OneItem} items=${[...known.values()]} from=${from} close=${close} />`);
    if (other) link(from, other);
  };
  const open = (ref) => { const t = known.get(ref); if (t) openLinked(ctx, t); };
  const unpin = (ref) => { const next = { ...pins }; delete next[ref]; setPins(next); web.current.unpin(ref); };

  actions.current = {
    select: (ref) => select(ref),
    open,
    link,
    moved: (ref, x, y) => setPins((p) => ({ ...p, [ref]: [x, y] })),
    menu: (e, ref) => ctx.contextMenu(e, [
      { label: 'Open', icon: 'external-link', onClick: () => open(ref) },
      { label: 'Link to…', icon: 'link', onClick: () => linkFrom(ref) },
      { label: 'Grow a path from here', icon: 'sprout', onClick: () => { setPicking(ref); setPath(null); setSelected(null); } },
      pins[ref] && { label: 'Let it float again', icon: 'pin-off', onClick: () => unpin(ref) },
    ]),
  };

  useEffect(() => {
    web.current = createWeb(canvas.current, host.current, new Proxy({}, { get: (_, key) => (...args) => actions.current[key]?.(...args) }));
    canvas.current.web = web.current;
    let timer;
    const later = () => { clearTimeout(timer); timer = setTimeout(reload, 120); };
    reload().then(() => { if (ctx.args?.ref) select(ctx.args.ref, true); });
    const offs = [ctx.on('links', later), ctx.on('fs', later)];
    for (const app of ctx.apps()) for (const c of app.collections || []) offs.push(ctx.on('db:' + c.name, later));
    const size = new ResizeObserver(([entry]) => setNarrow(entry.contentRect.width < 720));
    size.observe(root.current);
    const offArgs = ctx.onArgs((a) => a?.ref && select(a.ref, true));
    return () => { clearTimeout(timer); offs.forEach((f) => f?.()); offArgs(); size.disconnect(); web.current.destroy(); };
  }, []);

  useEffect(() => { web.current.setData(drawn, grown, pins); }, [graph, items, unlinked, hidden.join(), path?.refs?.join(), pins, selected, replay]);
  useEffect(() => {
    if (replay === null) return undefined;
    const t = setTimeout(() => { web.current.fit(); setReplay(replay >= history.length ? null : replay + 1); }, replay >= history.length ? 1200 : Math.max(180, Math.min(650, 9000 / history.length)));
    return () => clearTimeout(t);
  }, [replay]);
  const savePicture = async () => {
    try {
      const blob = await web.current.snapshot();
      let path = `/Pictures/Mycelium ${fmt.iso()}.png`;
      for (let i = 2; await ctx.fs.exists(path); i++) path = `/Pictures/Mycelium ${fmt.iso()} (${i}).png`;
      await ctx.fs.write(path, blob);
      ctx.toast(`Saved ${path}`, { action: 'Open', onAction: () => ctx.openPath(path) });
    } catch (e) { ctx.toast('Could not save the picture: ' + e.message); }
  };
  useEffect(() => {
    web.current.setState({ selected, path: path?.refs || null, matches: needle && results.length ? new Set(results.map((r) => r.ref)) : null });
  });
  const onKey = useRef();
  onKey.current = (e) => {
    if (e.key === 'Enter' && selected && e.target === canvas.current) { e.preventDefault(); return open(selected); }
    if (e.key !== 'Escape' || e.target.closest?.('input, textarea')) return;
    if (replay !== null) setReplay(null); else if (picking) setPicking(null); else if (path) setPath(null); else if (selected) setSelected(null); else return;
    e.preventDefault(); e.stopPropagation();
  };
  useEffect(() => {
    const el = ctx.window.el;
    const key = (e) => onKey.current(e);
    el.addEventListener('keydown', key);
    return () => el.removeEventListener('keydown', key);
  }, []);

  const connections = sel ? links.filter((l) => l.a === selected || l.b === selected).map((l) => ({ link: l, other: known.get(l.a === selected ? l.b : l.a) })).filter((c) => c.other) : [];
  const empty = graph && !links.length && !ghosts.length;
  const loose = items.some((i) => !i.isDir && !linked.has(i.ref));

  return html`<div ref=${root} class=${cls('mycelium', narrow && 'mycelium-narrow')}>
    <div class="mycelium-head">
      <div class="mycelium-find" onKeyDown=${(e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT' && results[0]) { e.preventDefault(); goTo(results[0]); } }}>
        <${SearchBox} value=${query} onInput=${setQuery} placeholder="Find in the web" />
        ${needle && html`<div class="mycelium-results" role="listbox" aria-label="Search results">
          ${results.map((r) => html`<button type="button" role="option" class="list-item" key=${r.ref} onClick=${() => goTo(r)}><${Dot} label=${r.label} /><span class="grow ellipsis">${r.title}</span><span class="chip">${r.label}</span></button>`)}
          ${!results.length && html`<div class="muted small pad">Nothing is called that.</div>`}
        </div>`}
      </div>
      <${Button} icon="link" small onClick=${linkTwo}>${narrow || isPhone() ? 'Link' : 'Link two items'}<//>
      <${Button} icon="sprout" small onClick=${growDialog}>${narrow || isPhone() ? 'Path' : 'Grow a path'}<//>
      <${Button} icon=${replay === null ? 'play' : 'square'} small disabled=${!links.length} title="Watch the web grow in the order you linked things" onClick=${() => { setSelected(null); setPath(null); setReplay(replay === null ? 0 : null); }}>${replay !== null ? 'Stop' : narrow || isPhone() ? 'Replay' : 'Replay growth'}<//>
      <${Switch} checked=${unlinked} onChange=${setUnlinked} label=${narrow || isPhone() ? 'Unlinked' : 'Unlinked recent items'} />
    </div>
    ${types.length > 0 && html`<div class="mycelium-types" role="group" aria-label="Filter by type">
      ${types.map(([label, count]) => html`<button type="button" key=${label} class=${cls('mycelium-type', hidden.includes(label) && 'off')} aria-pressed=${!hidden.includes(label)}
        title=${hidden.includes(label) ? `Show ${label} items` : `Hide ${label} items`}
        onClick=${() => setHidden(hidden.includes(label) ? hidden.filter((x) => x !== label) : [...hidden, label])}><${Dot} label=${label} />${label} <span class="muted">${count}</span></button>`)}
    </div>`}
    <div class="mycelium-body">
      <div ref=${host} class="mycelium-soil">
        <canvas ref=${canvas} tabindex="0" role="img" aria-label=${`A web of ${shown.length} items and ${links.length} threads`}></canvas>
        <ul class="mycelium-sr">${shown.map((n) => html`<li key=${n.ref}><button type="button" onClick=${() => select(n.ref, true)}>${n.label}: ${n.title}</button></li>`)}</ul>

        ${empty && html`<div class="mycelium-empty">
          <div class="card">
            <h2>Nothing has taken root yet</h2>
            <p>A <strong>root</strong> is a thread between any two things: a note and a task, an event and a file. Add one with “+ Link” under any item, or tie two together right here.</p>
            ${known.size >= 2
              ? html`<${TwoItems} items=${[...known.values()]} ok="Link them" close=${(pair) => pair && link(...pair)} />
                ${loose && html`<button type="button" class="btn btn-ghost btn-small" onClick=${() => setUnlinked(true)}>Show my recent items as spores</button>`}`
              : html`<p class="muted">You need two items to link. Make a note or a task first.</p>
                <div class="row wrap"><${Button} icon="sticky-note" onClick=${() => ctx.openApp('notes')}>Open Notes<//><${Button} icon="list-checks" onClick=${() => ctx.openApp('tasks')}>Open Tasks<//></div>`}
          </div>
        </div>`}

        <div class="mycelium-foot">
          <div class="mycelium-pill small muted">${linked.size} linked ${linked.size === 1 ? 'item' : 'items'} · ${links.length} ${links.length === 1 ? 'thread' : 'threads'}${links.length ? ` · ${colonies(links)} ${colonies(links) === 1 ? 'colony' : 'colonies'}` : ''}${ghosts.length ? ` · ${ghosts.length} unlinked` : ''}</div>
          <div class="mycelium-pill">
            <${IconButton} icon="minus" title="Zoom out" onClick=${() => web.current.zoomBy(1 / 1.25)} />
            <${IconButton} icon="plus" title="Zoom in" onClick=${() => web.current.zoomBy(1.25)} />
            <${IconButton} icon="maximize-2" title="Fit the whole web" onClick=${() => web.current.fit()} />
            <${IconButton} icon="camera" title="Save a picture of the web to Pictures" onClick=${savePicture} />
          </div>
        </div>

        ${(shown.length > 0 || unlinked) && !path && !picking && !sel && html`<div class="mycelium-tip small muted">${unlinked && !ghosts.length
          ? 'Nothing is waiting for a link: a new note, task or file appears here as a dashed spore'
          : isTouch() ? 'Tap a dot for details · double-tap to open · pinch to zoom'
          : 'Drag from a node’s + to another to link them · click for details · double-click to open'}</div>`}
        ${replay !== null && html`<div class="mycelium-banner" role="status" aria-label="Growth replay"><span>Thread <strong>${Math.min(replay, history.length)}</strong> of ${history.length}${replay > 0 ? ` · tied ${fmt.dateTime(history[Math.min(replay, history.length) - 1].createdAt)}` : ''}</span></div>`}
        ${picking && html`<div class="mycelium-banner" role="status"><span>${isTouch() ? 'Tap' : 'Click'} the item to grow a path to from <strong>${name(picking)}</strong></span>
          <button type="button" class="btn btn-small" onClick=${() => setPicking(null)}>Cancel</button></div>`}
        ${path && html`<div class="mycelium-banner" role="status" aria-label="Path">
          ${path.refs ? html`<strong>${path.refs.length - 1} ${path.refs.length === 2 ? 'step' : 'steps'}:</strong>
              ${path.refs.map((r, i) => html`${i > 0 && html`<${Icon} name="chevron-right" size=${13} />`}<button type="button" class="chip mycelium-step" key=${r} onClick=${() => select(r, true)}><${Dot} label=${known.get(r)?.label || ''} />${name(r)}</button>`)}`
            : html`<span>No thread connects <strong>${name(path.from)}</strong> and <strong>${name(path.to)}</strong> yet.</span>
              <button type="button" class="btn btn-small btn-primary" onClick=${() => { link(path.from, path.to); setPath(null); }}>Link them</button>`}
          <${IconButton} icon="x" size=${14} title="Clear path" onClick=${() => setPath(null)} />
        </div>`}
      </div>

      ${sel && html`<aside class="mycelium-card" aria-label="Item details">
        <div class="row"><span class="chip"><${Dot} label=${sel.label} />${sel.label}</span><span class="grow"></span>
          <${IconButton} icon="x" title="Close details" onClick=${() => setSelected(null)} /></div>
        <h3>${sel.title}</h3>
        <${Preview} ctx=${ctx} item=${sel} />
        <div class="row wrap">
          <${Button} icon="external-link" variant="primary" small onClick=${() => open(selected)}>Open<//>
          <${Button} icon="link" small onClick=${() => linkFrom(selected)}>Link to…<//>
          <${Button} icon="sprout" small onClick=${() => { setPicking(selected); setPath(null); setSelected(null); }}>Path from here<//>
          ${pins[selected] && html`<${Button} icon="pin-off" small onClick=${() => unpin(selected)}>Unpin<//>`}
        </div>
        <div class="side-title">${connections.length ? `Linked to ${connections.length}` : 'Not linked yet'}</div>
        ${connections.map((c) => html`<div class="mycelium-conn" key=${c.link.id}>
          <button type="button" class="list-item grow" onClick=${() => select(c.other.ref, true)}><${Dot} label=${c.other.label} /><span class="grow ellipsis">${c.other.title}</span></button>
          <${IconButton} icon="unlink" size=${14} title=${`Unlink ${c.other.title}`} onClick=${() => unlink(c.link)} />
        </div>`)}
      </aside>`}
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-mycelium')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-mycelium', rel: 'stylesheet', href: '/apps/mycelium/style.css' }));
  render(html`<${Mycelium} ctx=${ctx} />`, el);
  return () => render(null, el);
}
