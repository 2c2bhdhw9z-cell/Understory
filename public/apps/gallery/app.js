// Gallery: every picture in your files, by folder, with a viewer and simple editing.
import { html, render, useState, useEffect, useRef, usePref, Button, IconButton, Icon, EmptyState, SearchBox, Segmented, Sidebar, SideTitle, SideItem, cls, fmt } from '@os/ui';
import { Viewer, srcOf } from './viewer.js';
import { SAMPLE_NAMES, paintSample } from './samples.js';

const IMAGES = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg'];
const SORTS = {
  new: ['Newest first', (a, b) => b.modified - a.modified || a.name.localeCompare(b.name)],
  old: ['Oldest first', (a, b) => a.modified - b.modified || a.name.localeCompare(b.name)],
  name: ['By name', (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })],
};

function Gallery({ ctx }) {
  const isImage = (f) => f.type === 'file' && IMAGES.includes(ctx.paths.extname(f.name));
  const [files, setFiles] = useState(null);
  const [trash, setTrash] = useState([]);
  const [view, setView] = usePref(ctx, 'view', 'all');
  const [thumbSize, setThumbSize] = usePref(ctx, 'thumbs', 'm');
  const [sort, setSort] = usePref(ctx, 'sort', 'new');
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(null);
  const [dropping, setDropping] = useState(false);
  const [painting, setPainting] = useState(false);
  const [narrow, setNarrow] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const root = useRef();
  const input = useRef();
  const lastOrder = useRef([]);
  const wanted = useRef(ctx.args?.path || null);

  const load = async () => {
    try {
      const [all, gone] = await Promise.all([ctx.fs.all(), ctx.fs.listTrash()]);
      const list = all.filter((f) => isImage(f) && !f.path.split('/').some((s) => s.startsWith('.')));
      setFiles(list);
      setTrash(gone.filter(isImage));
      return list;
    } catch (e) {
      ctx.toast('Could not read your files: ' + e.message);
      return [];
    }
  };
  const openPath = async (path, list) => {
    const found = list.find((f) => f.path === path);
    if (found) setOpenId(found.id);
    else ctx.toast(`${path} is not a picture Gallery can show.`);
  };
  useEffect(() => {
    let timer = null;
    load().then((list) => { if (wanted.current) openPath(wanted.current, list); wanted.current = null; });
    ctx.fs.subscribe(() => { clearTimeout(timer); timer = setTimeout(load, 120); });
    const off = ctx.onArgs(async (args) => { if (args?.path) openPath(args.path, await load()); });
    const el = root.current;
    const resize = new ResizeObserver(() => el.isConnected && setNarrow(el.clientWidth < 640));
    resize.observe(el);
    return () => { clearTimeout(timer); off(); resize.disconnect(); };
  }, []);

  const folders = [...new Set((files || []).map((f) => ctx.paths.dirname(f.path)))]
    .sort((a, b) => (b === '/Pictures') - (a === '/Pictures') || a.localeCompare(b));
  const q = query.trim().toLowerCase();
  const matching = (files || []).filter((f) => !q || f.name.toLowerCase().includes(q)).sort(SORTS[sort][1]);
  const inTrash = view === 'trash';
  const sections = inTrash ? []
    : view === 'fav' ? [['Favourites', matching.filter((f) => f.starred)]]
      : (view === 'all' ? folders : [view]).map((dir) => [dir, matching.filter((f) => ctx.paths.dirname(f.path) === dir)]);
  const shown = sections.filter(([, list]) => list.length);
  const order = shown.flatMap(([, list]) => list);

  // The viewer keeps walking the same list even if the open picture leaves it (say, un-favourited).
  const current = files?.find((f) => f.id === openId) || null;
  if (current && order.some((f) => f.id === openId)) lastOrder.current = order;
  const viewed = useRef(null);
  useEffect(() => {
    if (openId) viewed.current = openId;
    else if (viewed.current) {
      root.current?.querySelector(`[data-id="${viewed.current}"]`)?.focus();
      viewed.current = null;
    }
  }, [openId]);
  const viewerList = !current ? [] : order.some((f) => f.id === openId) ? order
    : lastOrder.current.some((f) => f.id === openId) ? lastOrder.current.map((f) => files.find((x) => x.id === f.id)).filter(Boolean)
      : (files || []).filter((f) => ctx.paths.dirname(f.path) === ctx.paths.dirname(current.path)).sort(SORTS[sort][1]);

  useEffect(() => {
    if (files === null) return;
    ctx.remember(current ? { path: current.path } : {});
    ctx.setTitle(current?.name || '');
  }, [current?.path, files === null]);

  // ---------------------------------------------------------------- actions

  const show = async (id, info) => {
    if (info) await load();
    setOpenId(id);
  };
  const favourite = async (f) => {
    try {
      await ctx.fs.star(f.path, !f.starred);
      await load();
    } catch (e) { ctx.toast(e.message); }
  };
  const trashIt = async (f) => {
    const i = viewerList.findIndex((x) => x.id === f.id);
    const next = viewerList[i + 1] || viewerList[i - 1];
    try {
      await ctx.fs.trash(f.path);
      if (openId === f.id) {
        lastOrder.current = viewerList.filter((x) => x.id !== f.id);
        setOpenId(next?.id || null);
      }
      await load();
      ctx.toast(`Moved ${f.name} to Trash`, {
        action: 'Undo',
        onAction: async () => {
          try { await ctx.fs.restore(f.id); await load(); } catch (e) { ctx.toast(e.message); }
        },
      });
    } catch (e) { ctx.toast(e.message); }
  };
  const rename = async (f) => {
    const ext = ctx.paths.extname(f.name);
    let name = (await ctx.prompt('Name', { title: 'Rename picture', value: f.name, ok: 'Rename' }))?.trim();
    if (!name || name === f.name) return;
    if (name.includes('/')) return ctx.toast('A picture name cannot contain “/”.');
    if (!IMAGES.includes(ctx.paths.extname(name))) name += ext;
    try {
      await ctx.fs.move(f.path, ctx.paths.join(ctx.paths.dirname(f.path), name));
      await load();
    } catch (e) { ctx.toast(e.message); }
  };
  const moveTo = async (f) => {
    const folder = await ctx.pickFolder({ title: `Move ${f.name} to`, folder: ctx.paths.dirname(f.path) });
    if (!folder || folder === ctx.paths.dirname(f.path)) return;
    try {
      await ctx.fs.move(f.path, ctx.paths.join(folder, f.name));
      await load();
      ctx.toast(`Moved ${f.name} to ${folder}`);
    } catch (e) { ctx.toast(e.message); }
  };
  const download = (f) => {
    const a = Object.assign(document.createElement('a'), { href: ctx.fs.url(f.path, { download: true }), download: f.name });
    document.body.append(a);
    a.click();
    a.remove();
  };
  const writeNew = async (folder, name, data) => {
    const ext = ctx.paths.extname(name);
    const base = name.slice(0, name.length - ext.length);
    // Skip names already in the folder, so a second copy does not log a 409 in the console.
    const taken = new Set((await ctx.fs.list(folder).catch(() => [])).map((e) => e.name));
    for (let n = 1; ; n++) {
      const free = n > 1 ? `${base} (${n})${ext}` : name;
      if (taken.has(free)) continue;
      try {
        return await ctx.fs.write(ctx.paths.join(folder, free), data, { overwrite: false });
      } catch (e) { if (e.status !== 409 || n > 99) throw e; }
    }
  };
  const uploadTarget = folders.includes(view) ? view : '/Pictures';
  const addFiles = async (list) => {
    const good = [...list].filter((f) => IMAGES.includes(ctx.paths.extname(f.name)));
    const skipped = list.length - good.length;
    let done = 0;
    for (const f of good) {
      try { await writeNew(uploadTarget, f.name, f); done++; } catch (e) { ctx.toast(`${f.name}: ${e.message}`); }
    }
    await load();
    if (done) ctx.toast(`Added ${done} picture${done > 1 ? 's' : ''} to ${uploadTarget}`);
    if (skipped) ctx.toast(`${skipped} file${skipped > 1 ? 's were' : ' was'} skipped: only PNG, JPEG, WebP, GIF and SVG pictures can be added.`);
  };
  const addSamples = async () => {
    setPainting(true);
    try {
      for (const name of SAMPLE_NAMES) {
        const path = `/Pictures/${name}.png`;
        if (!(await ctx.fs.exists(path))) await ctx.fs.write(path, await paintSample(name), { overwrite: false });
      }
      await load();
    } catch (e) { ctx.toast('Could not add the samples: ' + e.message); } finally { setPainting(false); }
  };
  const restore = async (f) => {
    try { await ctx.fs.restore(f.id); await load(); ctx.toast(`Restored ${f.name}`); } catch (e) { ctx.toast(e.message); }
  };
  const purge = async (f) => {
    if (!(await ctx.confirm(`Delete ${f.name} for good? This cannot be undone.`, { title: 'Delete forever', ok: 'Delete', danger: true }))) return;
    try { await ctx.fs.purge(f.id); await load(); } catch (e) { ctx.toast(e.message); }
  };

  const menu = (e, f) => ctx.contextMenu(e, [
    { label: 'Open', icon: 'image', onClick: () => setOpenId(f.id) },
    { label: f.starred ? 'Remove from favourites' : 'Add to favourites', icon: 'star', onClick: () => favourite(f) },
    { label: 'Edit in Sketch', icon: 'brush', onClick: () => ctx.openApp('sketch', { path: f.path }) },
    { label: 'Rename', icon: 'pencil', onClick: () => rename(f) },
    { label: 'Move to folder…', icon: 'folder', onClick: () => moveTo(f) },
    { label: 'Download', icon: 'download', onClick: () => download(f) },
    'separator',
    { label: 'Move to Trash', icon: 'trash-2', danger: true, onClick: () => trashIt(f) },
  ]);

  /** Arrow keys walk the grid, Delete trashes the focused picture. */
  const gridKey = (e, f) => {
    const all = [...root.current.querySelectorAll('.gallery-thumb')];
    const at = all.indexOf(e.currentTarget);
    let to = null;
    if (e.key === 'ArrowRight') to = all[at + 1];
    else if (e.key === 'ArrowLeft') to = all[at - 1];
    else if (e.key === 'ArrowDown') to = all.slice(at + 1).find((b) => b.offsetLeft === e.currentTarget.offsetLeft);
    else if (e.key === 'ArrowUp') to = all.slice(0, at).reverse().find((b) => b.offsetLeft === e.currentTarget.offsetLeft);
    else if (e.key === 'Delete') { e.preventDefault(); return trashIt(f); }
    else return undefined;
    e.preventDefault();
    to?.focus();
    return undefined;
  };

  // ---------------------------------------------------------------- view tree

  const pick = (v) => { setView(v); setOpenId(null); setDrawer(false); };
  const count = (dir) => (files || []).filter((f) => ctx.paths.dirname(f.path) === dir).length;
  const title = view === 'all' ? 'All pictures' : view === 'fav' ? 'Favourites' : view === 'trash' ? 'Trash' : view.split('/').pop() || '/';
  const hasSamples = SAMPLE_NAMES.every((n) => (files || []).some((f) => f.path === `/Pictures/${n}.png`));

  const side = html`<${Sidebar}>
    <${SideItem} icon="image" label="All pictures" count=${files?.length ?? ''} active=${view === 'all'} onClick=${() => pick('all')} />
    <${SideItem} icon="star" label="Favourites" count=${(files || []).filter((f) => f.starred).length} active=${view === 'fav'} onClick=${() => pick('fav')} />
    <${SideItem} icon="trash-2" label="Trash" count=${trash.length} active=${view === 'trash'} onClick=${() => pick('trash')} />
    <${SideTitle}>Folders<//>
    ${folders.map((dir) => html`<${SideItem} key=${dir} icon="folder" label=${dir.slice(1) || 'Home'} title=${dir} count=${count(dir)} active=${view === dir} onClick=${() => pick(dir)} />`)}
    ${files && !folders.length && html`<div class="muted small gallery-hint">Folders with pictures show up here.</div>`}
    <div class="spacer"></div>
    ${files?.length > 0 && !hasSamples && html`<${Button} small variant="ghost" icon="leaf" disabled=${painting} onClick=${addSamples}>Add sample pictures<//>`}
  <//>`;

  const thumb = (f) => html`<button type="button" key=${f.id} data-id=${f.id} class="gallery-thumb" title=${f.name} aria-label=${f.name}
    onClick=${() => setOpenId(f.id)} onContextMenu=${(e) => menu(e, f)} onKeyDown=${(e) => gridKey(e, f)}>
    <img src=${srcOf(ctx, f)} alt="" loading="lazy" draggable="false" />
    ${f.starred && html`<span class="gallery-badge" title="Favourite"><${Icon} name="star" size=${13} /></span>`}
    <span class="ellipsis">${f.name}</span>
  </button>`;

  const body = () => {
    if (files === null) return html`<div class="pad muted">Loading your pictures…</div>`;
    if (inTrash) {
      if (!trash.length) return html`<${EmptyState} icon="trash-2" title="No pictures in the Trash" hint="Pictures you delete wait here until you empty the Trash." />`;
      return html`<div class="list">${trash.map((f) => html`<div class="list-item gallery-gone" key=${f.id} data-name=${f.name}>
        <${Icon} name="image" size=${20} />
        <div class="grow"><div class="ellipsis">${f.name}</div><div class="muted small ellipsis">From ${f.trashedFrom || '/'} · deleted ${fmt.ago(f.trashedAt)} · ${fmt.bytes(f.size)}</div></div>
        <${Button} small icon="undo-2" onClick=${() => restore(f)}>Restore<//>
        <${Button} small variant="danger" onClick=${() => purge(f)}>Delete forever<//>
      </div>`)}</div>`;
    }
    if (!files.length) {
      return html`<${EmptyState} icon="image" title=${painting ? 'Painting the forest…' : 'No pictures yet'} hint="Drop pictures here, upload some, or start with a few forest scenes.">
        <div class="row wrap gallery-emptyrow">
          <${Button} variant="primary" icon="leaf" disabled=${painting} onClick=${addSamples}>Add sample pictures<//>
          <${Button} icon="upload" onClick=${() => input.current.click()}>Upload pictures<//>
        </div>
      <//>`;
    }
    if (!order.length) {
      return html`<${EmptyState} icon=${view === 'fav' && !q ? 'star' : 'search'} title=${q ? 'No picture matches' : view === 'fav' ? 'No favourites yet' : 'No pictures in this folder'}
        hint=${view === 'fav' && !q ? 'Open a picture and press the star, or right-click it.' : ''} />`;
    }
    return shown.map(([dir, list]) => html`<section key=${dir}>
      <h4 class="gallery-head">${view === 'fav' ? 'Favourites' : dir.slice(1) || 'Home'} <span class="muted small">${list.length}</span></h4>
      <div class="gallery-grid">${list.map(thumb)}</div>
    </section>`);
  };

  return html`<div class=${cls('app gallery', 'thumbs-' + thumbSize)} ref=${root}>
    <input ref=${input} type="file" multiple accept=${IMAGES.join(',')} class="hidden" aria-label="Upload files" onChange=${(e) => { const list = [...e.target.files]; e.target.value = ''; addFiles(list); }} />
    <div class="toolbar">
      ${narrow && html`<${IconButton} icon="panel-left" title="Folders" active=${drawer} onClick=${() => setDrawer(!drawer)} />`}
      <span class="title ellipsis">${title}</span>
      <div class="spacer"></div>
      <${SearchBox} value=${query} onInput=${setQuery} placeholder="Search pictures" style="max-width:190px" />
      <${Segmented} value=${thumbSize} onChange=${setThumbSize} options=${[{ value: 's', label: 'S', title: 'Small thumbnails' }, { value: 'm', label: 'M', title: 'Medium thumbnails' }, { value: 'l', label: 'L', title: 'Large thumbnails' }]} />
      <select class="input gallery-sort" aria-label="Sort" value=${sort} onChange=${(e) => setSort(e.target.value)}>${Object.entries(SORTS).map(([k, [label]]) => html`<option value=${k}>${label}</option>`)}</select>
      <${Button} small variant="primary" icon="upload" onClick=${() => input.current.click()}>Upload<//>
    </div>
    <div class="app-row">
      ${narrow && drawer && html`<div class="gallery-scrim" onClick=${() => setDrawer(false)}></div>`}
      ${(!narrow || drawer) && html`<div class=${cls('gallery-side', narrow && 'floating')}>${side}</div>`}
      <div class=${cls('app-main', dropping && 'gallery-dropping')}
        onDragOver=${(e) => { if (![...e.dataTransfer.types].includes('Files')) return; e.preventDefault(); e.stopPropagation(); setDropping(true); }}
        onDragLeave=${(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropping(false); }}
        onDrop=${(e) => { e.preventDefault(); e.stopPropagation(); setDropping(false); if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]); }}>
        ${body()}
      </div>
    </div>
    ${current && html`<${Viewer} ctx=${ctx} item=${current} list=${viewerList} onShow=${show} onClose=${() => setOpenId(null)} onFavourite=${favourite} onTrash=${trashIt} onRename=${rename} onMove=${moveTo} />`}
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-gallery')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-gallery', rel: 'stylesheet', href: '/apps/gallery/style.css' }));
  render(html`<${Gallery} ctx=${ctx} />`, el);
  return () => render(null, el);
}
