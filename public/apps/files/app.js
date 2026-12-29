/** Files: browse, preview and organise the user's virtual file system. */
import { html, render, useState, useEffect, useRef, useMemo, usePref, Button, IconButton, Icon, EmptyState, SearchBox, Segmented, Toolbar, Spacer, Sep, fmt, cls } from '@os/ui';
import { FileView } from './ui/views.js';
import { Places, Crumbs, UploadPanel, PLACES, VIEWS } from './ui/sidebar.js';
import { PreviewPane } from './ui/preview.js';
import { showProperties, showQuickView, showVersions, askConflict } from './ui/dialogs.js';
import * as ops from './lib/ops.js';
import { createUploader, readDrop } from './lib/upload.js';
import { clipboard, setClipboard, onClipboard, dragging, DRAG_TYPE } from './lib/shared.js';
import { isTouch } from '/core/device.js';
import { describe, folderName, kindOf, nameProblem, parentOf, plainSnippet, plural, sortItems, uniqueName } from './lib/util.js';

const NONE = { ids: new Set(), anchor: null, cursor: null };
/** Dragging with Ctrl, or Option on a Mac, copies instead of moving. */
const copying = (e) => e.ctrlKey || e.altKey;
const HOME = { kind: 'folder', path: '/' };

const keyOf = (loc) => `${loc.kind}:${loc.path ?? loc.q ?? ''}`;
const nameOf = (loc) => (loc.kind === 'folder' ? folderName(loc.path) : VIEWS[loc.kind].label);
const rememberArgs = (loc) => (loc.kind === 'folder' ? { path: loc.path } : loc.kind === 'search' ? { view: 'search', q: loc.q } : { view: loc.kind });

function locationFrom(args) {
  if (args.view === 'search' && args.q) return { kind: 'search', q: String(args.q) };
  if (['starred', 'recent', 'trash'].includes(args.view)) return { kind: args.view };
  if (typeof args.path === 'string') return { kind: 'folder', path: '/' + args.path.split('/').filter(Boolean).join('/') };
  return HOME;
}

/** The child of `parent` on the way down to `child`, to select it after going up. */
function childToward(parent, child) {
  if (parent.kind !== 'folder' || child.kind !== 'folder') return null;
  const base = parent.path === '/' ? '/' : `${parent.path}/`;
  if (!child.path.startsWith(base) || child.path === parent.path) return null;
  return base + child.path.slice(base.length).split('/')[0];
}

async function searchAll(ctx, q) {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  // All names come from the file list; content matches (with snippets) come from the search index.
  const [all, hits] = await Promise.all([ctx.fs.all(), ctx.api.get(`/api/search?q=${encodeURIComponent(needle)}`)]);
  const snippets = new Map(hits.filter((h) => h.type === 'file' && h.snippet && h.snippet !== h.path).map((h) => [h.id, plainSnippet(h.snippet)]));
  const score = (f) => {
    const name = f.name.toLowerCase();
    return name.startsWith(needle) ? 4 : name.includes(needle) ? 3 : snippets.has(f.id) ? 1 : 0;
  };
  return all.map((f) => ({ ...f, snippet: snippets.get(f.id), score: score(f) }))
    .filter((f) => f.score)
    .sort((a, b) => b.score - a.score || b.modified - a.modified);
}

async function fetchItems(ctx, loc) {
  if (loc.kind === 'folder') return ctx.fs.list(loc.path);
  if (loc.kind === 'starred') return (await ctx.fs.all()).filter((f) => f.starred);
  if (loc.kind === 'recent') return (await ctx.fs.all()).filter((f) => f.type === 'file').sort((a, b) => b.modified - a.modified).slice(0, 60);
  if (loc.kind === 'trash') return ctx.fs.listTrash();
  return searchAll(ctx, loc.q);
}

function Files({ ctx }) {
  const [loc, setLoc] = useState(() => locationFrom(ctx.args));
  const [history, setHistory] = useState({ back: [], forward: [] });
  const [data, setData] = useState({ key: null, items: null, folder: null, error: null });
  const [sel, setSel] = useState(NONE);
  const [query, setQuery] = useState(() => (loc.kind === 'search' ? loc.q : ''));
  const [view, setView] = usePref(ctx, 'view', 'grid');
  const [sort, setSort] = usePref(ctx, 'sort', { key: 'name', dir: 1 });
  const [sortOverride, setSortOverride] = useState(null);
  const [previewOn, setPreviewOn] = usePref(ctx, 'preview', true);
  const [overlay, setOverlay] = useState(false);
  const [renaming, setRenaming] = useState(null); // { id, order }
  const [picking, setPicking] = useState(false); // touch screens: a tap selects instead of opening
  const [trashCount, setTrashCount] = useState(0);
  const [usage, setUsage] = useState(null);
  const [width, setWidth] = useState(1000);
  const [dropKey, setDropKey] = useState(null);
  const [external, setExternal] = useState(false);
  const [jobs, setJobs] = useState([]);
  const [busy, setBusy] = useState(null);
  const [band, setBand] = useState(null); // selection box being dragged
  const [, setClipTick] = useState(0);

  const appRef = useRef();
  const viewRef = useRef();
  const searchRef = useRef();
  const fileInput = useRef();
  const folderInput = useRef();
  const uploader = useMemo(() => createUploader(setJobs), []);
  const S = useRef({}).current; // latest values for handlers registered once
  S.loc = loc;
  S.data = data;
  S.history = history;

  // ------------------------------------------------------------ what is shown
  const key = keyOf(loc);
  // While a search is being typed, the previous results stay until the new ones arrive.
  const fresh = data.key === key || (loc.kind === 'search' && !!data.key?.startsWith('search:') && data.items.length > 0);
  const items = fresh ? data.items : null;
  const filtering = loc.kind !== 'search' && query.trim() !== '';
  const filtered = items && (filtering ? items.filter((f) => f.name.toLowerCase().includes(query.trim().toLowerCase())) : items);
  const activeSort = sortOverride
    || (loc.kind === 'folder' || loc.kind === 'starred' ? sort : loc.kind === 'recent' ? { key: 'modified', dir: -1 } : loc.kind === 'trash' ? { key: 'trashed', dir: -1 } : null);
  let shown = filtered && sortItems(filtered, activeSort, loc.kind === 'folder' || loc.kind === 'starred');
  if (shown && renaming) {
    // Keep the order still while a name is being typed.
    const byId = new Map(shown.map((f) => [f.id, f]));
    shown = [...renaming.order.map((id) => byId.get(id)).filter(Boolean), ...shown.filter((f) => !renaming.order.includes(f.id))];
  }
  const selected = shown ? shown.filter((f) => sel.ids.has(f.id)) : [];
  S.shown = shown || [];
  S.items = items || [];
  S.sel = sel;
  S.selected = selected;
  S.renaming = renaming;
  S.picking = picking;
  const touch = isTouch();

  const narrow = width < 640;
  const medium = width < 860;
  const inTrash = loc.kind === 'trash';
  const inFolder = loc.kind === 'folder';
  const showPreview = medium ? overlay : previewOn;

  // ------------------------------------------------------------ loading
  const dialogOpen = () => !!document.querySelector('.modal-back');
  /** Takes focus back to the listing without ever pulling it out of a field or another window. */
  const focusView = ({ fromRename = false } = {}) => {
    const active = document.activeElement;
    if (dialogOpen() || (active && active !== document.body && !ctx.window.el.contains(active))) return;
    if (active?.matches('input:not([type="checkbox"]), textarea') && !(fromRename && active.classList.contains('files-rename'))) return;
    viewRef.current?.focus({ preventScroll: true });
  };

  async function load() {
    const target = S.loc;
    const seq = (S.seq = (S.seq || 0) + 1);
    try {
      const [list, folder] = await Promise.all([fetchItems(ctx, target), target.kind === 'folder' ? ctx.fs.stat(target.path) : null]);
      if (seq !== S.seq) return;
      setData({ key: keyOf(target), items: list, folder, error: null });
    } catch (e) {
      if (seq !== S.seq) return;
      if (target.kind === 'folder' && e.status === 400 && target.path !== '/') {
        // The path names a file: show it in its folder.
        go({ kind: 'folder', path: parentOf(target.path) }, { replace: true, select: target.path });
        return;
      }
      if (target.kind === 'folder' && e.status === 404) {
        const known = S.data.key === keyOf(target) ? S.data.folder : null;
        if (known) {
          // It was here a moment ago: follow it if it moved, otherwise step up.
          let next = { kind: 'folder', path: parentOf(target.path) };
          try {
            const moved = await ctx.fs.statId(known.id);
            if (moved.type === 'dir') next = { kind: 'folder', path: moved.path };
          } catch { /* in the trash or gone */ }
          if (seq === S.seq) go(next, { replace: true });
          return;
        }
        setData({ key: keyOf(target), items: [], folder: null, error: 'missing' });
        return;
      }
      setData({ key: keyOf(target), items: [], folder: null, error: e.message });
    }
  }

  function refreshSide() {
    ctx.fs.listTrash().then((list) => setTrashCount(list.length)).catch(() => {});
    ctx.fs.usage().then(setUsage).catch(() => {});
  }

  useEffect(() => { load(); }, [key]);
  useEffect(() => {
    refreshSide();
    ctx.remember(rememberArgs(S.loc));
    ctx.setTitle(nameOf(S.loc));
    let timer = null;
    const soon = () => { timer ||= setTimeout(() => { timer = null; load(); refreshSide(); }, 80); };
    const offs = [ctx.fs.subscribe(soon), ctx.on('unlocked', soon), onClipboard(() => setClipTick((n) => n + 1))];
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(appRef.current);
    return () => { clearTimeout(timer); clearTimeout(S.searchTimer); offs.forEach((off) => off()); observer.disconnect(); };
  }, []);

  // After a load: select what was asked for, start a pending rename, drop vanished ids.
  useEffect(() => {
    if (!items) return;
    if (S.want) {
      const wanted = [].concat(S.want);
      const hits = items.filter((f) => wanted.includes(f.id) || wanted.includes(f.path) || wanted.includes(f.name));
      if (hits.length) {
        S.want = null;
        setSel({ ids: new Set(hits.map((f) => f.id)), anchor: hits[0].id, cursor: hits[0].id });
        if (S.renameNext === hits[0].id) { S.renameNext = null; startRename(hits[0]); }
        S.reveal = true;
        return;
      }
    }
    setSel((s) => {
      const present = new Set(items.map((f) => f.id));
      if ([...s.ids].every((id) => present.has(id))) return s;
      return { ids: new Set([...s.ids].filter((id) => present.has(id))), anchor: s.anchor, cursor: present.has(s.cursor) ? s.cursor : null };
    });
  }, [data]);

  useEffect(() => {
    if (!sel.cursor || (!S.reveal && !S.keyboard)) return;
    S.reveal = false;
    S.keyboard = false;
    viewRef.current?.querySelector(`[data-id="${CSS.escape(sel.cursor)}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [sel, data]);

  // ------------------------------------------------------------ navigation
  function arrive(next) {
    S.loc = next;
    setLoc(next);
    setSel(NONE);
    setRenaming(null);
    setPicking(false);
    setSortOverride(null);
    setOverlay(false);
    setDropKey(null);
    setQuery(next.kind === 'search' ? next.q : '');
    ctx.remember(rememberArgs(next));
    ctx.setTitle(nameOf(next));
    viewRef.current?.scrollTo(0, 0);
  }

  function go(next, { replace = false, select = null } = {}) {
    S.want = select;
    if (keyOf(next) === keyOf(S.loc)) { setQuery(next.kind === 'search' ? next.q : ''); load(); return; }
    const from = S.loc;
    if (!replace) setHistory((h) => ({ back: [...h.back, from].slice(-50), forward: [] }));
    arrive(next);
  }

  function back() {
    const prev = S.history.back.at(-1);
    if (!prev) return;
    S.want = childToward(prev, S.loc);
    setHistory({ back: S.history.back.slice(0, -1), forward: [S.loc, ...S.history.forward] });
    arrive(prev);
  }

  function forward() {
    const next = S.history.forward[0];
    if (!next) return;
    setHistory({ back: [...S.history.back, S.loc], forward: S.history.forward.slice(1) });
    arrive(next);
  }

  function up() {
    if (S.loc.kind !== 'folder') go(HOME);
    else if (S.loc.path !== '/') go({ kind: 'folder', path: parentOf(S.loc.path) }, { select: S.loc.path });
  }

  const reveal = (item) => go({ kind: 'folder', path: parentOf(item.path) }, { select: item.path });

  useEffect(() => {
    const apply = async (args) => {
      if (args.id) {
        try {
          const info = await ctx.fs.statId(args.id);
          if (info.type === 'dir') go({ kind: 'folder', path: info.path }, { replace: true });
          else go({ kind: 'folder', path: parentOf(info.path) }, { replace: true, select: info.id });
        } catch (e) { ctx.toast(e.message); }
        return;
      }
      if (args.path || args.view) go(locationFrom(args), { select: args.select });
    };
    S.want = ctx.args.select || null;
    if (ctx.args.id) apply(ctx.args);
    return ctx.onArgs(apply);
  }, []);

  // ------------------------------------------------------------ search and filter
  function onQuery(q) {
    setQuery(q);
    if (S.loc.kind !== 'search') return;
    clearTimeout(S.searchTimer);
    if (!q.trim()) { leaveSearch(); return; }
    S.searchTimer = setTimeout(() => {
      const next = { ...S.loc, q };
      S.loc = next;
      setLoc(next);
      setSel(NONE);
      ctx.remember(rememberArgs(next));
    }, 180);
  }

  function searchEverywhere() {
    const q = query.trim();
    if (!q) return;
    if (S.loc.kind === 'search') { onQuery(query); return; }
    go({ kind: 'search', q, from: S.loc });
  }

  function leaveSearch() {
    const from = S.loc.from || HOME;
    const previous = S.history.back.at(-1);
    if (previous && keyOf(previous) === keyOf(from)) back();
    else go(from, { replace: true });
  }

  // ------------------------------------------------------------ selection
  const selectOnly = (item) => setSel({ ids: new Set([item.id]), anchor: item.id, cursor: item.id });
  const toggle = (item) => setSel((s) => {
    const ids = new Set(s.ids);
    if (ids.has(item.id)) ids.delete(item.id);
    else ids.add(item.id);
    return { ids, anchor: item.id, cursor: item.id };
  });
  function selectRange(item, additive) {
    setSel((s) => {
      const list = S.shown;
      const a = list.findIndex((f) => f.id === (s.anchor ?? s.cursor));
      const b = list.findIndex((f) => f.id === item.id);
      if (a < 0) return { ids: new Set([item.id]), anchor: item.id, cursor: item.id };
      const ids = new Set(additive ? s.ids : []);
      for (let i = Math.min(a, b); i <= Math.max(a, b); i++) ids.add(list[i].id);
      return { ids, anchor: list[a].id, cursor: item.id };
    });
  }
  const selectAll = () => {
    if (isTouch()) setPicking(true);
    setSel((s) => ({ ids: new Set(S.shown.map((f) => f.id)), anchor: S.shown[0]?.id ?? null, cursor: s.cursor ?? S.shown[0]?.id ?? null }));
  };

  /** On a touch screen one tap opens; while selecting, it adds to or takes from the selection. */
  function tapped(item) {
    if (S.renaming) return;
    if (S.picking) { toggle(item); return; }
    if (Date.now() - (S.openedAt || 0) < 350) return; // the second half of a double tap
    S.openedAt = Date.now();
    setSel(NONE);
    open(item);
  }
  const pick = (list = []) => {
    setPicking(true);
    setSel({ ids: new Set(list.map((f) => f.id)), anchor: list[0]?.id ?? null, cursor: list.at(-1)?.id ?? null });
  };
  const donePicking = () => { setPicking(false); setSel(NONE); };

  // ------------------------------------------------------------ actions
  const currentFolder = () => (S.loc.kind === 'folder' ? S.loc.path : null);
  const after = async (promise) => {
    const result = await promise;
    await load();
    refreshSide();
    focusView();
    return result;
  };

  function open(item) {
    if (S.loc.kind === 'trash') return properties([item]);
    if (item.type === 'dir') return go({ kind: 'folder', path: item.path });
    if (ctx.openersFor(item.path).length) return ctx.openPath(item.path);
    return quickView(item);
  }

  function openMany(list) {
    if (list.length <= 1) return list[0] && open(list[0]);
    if (S.loc.kind === 'trash') return properties(list);
    const files = list.filter((f) => f.type === 'file' && ctx.openersFor(f.path).length);
    if (!files.length) return open(list[0]);
    if (files.length > 6) ctx.toast('Opening the first 6 files.');
    for (const f of files.slice(0, 6)) ctx.openPath(f.path);
    return undefined;
  }

  async function quickView(item) {
    await showQuickView(ctx, item, {
      siblings: S.shown.filter((f) => f.type === 'file'),
      onBrowse: (f) => { S.reveal = true; selectOnly(f); },
      onDownload: (f) => ops.download(ctx, [f], setBusy),
      onExtract: (f) => extract(f),
    });
    focusView();
  }

  async function properties(list = S.selected) {
    let targets = list;
    if (!targets.length) targets = S.data.folder ? [S.data.folder] : [];
    if (!targets.length) return;
    targets = targets.map((f) => (f.id === 'root' ? { ...f, name: 'Home' } : f));
    await showProperties(ctx, targets, { inTrash: S.loc.kind === 'trash', onVersions: versions });
    focusView();
  }

  async function versions(file) {
    await showVersions(ctx, file);
    after();
  }

  function startRename(item) {
    setSel({ ids: new Set([item.id]), anchor: item.id, cursor: item.id });
    setRenaming({ id: item.id, order: S.shown.map((f) => f.id) });
  }

  async function renameDone(item, name, viaBlur) {
    const stop = () => { setRenaming((r) => (r?.id === item.id ? null : r)); if (!viaBlur) focusView({ fromRename: true }); return true; };
    const clean = name?.trim();
    if (name === null || clean === item.name) return stop();
    const problem = nameProblem(clean);
    try {
      if (problem) throw new Error(problem);
      await ops.rename(ctx, item, clean);
    } catch (e) {
      ctx.toast(e.message);
      return viaBlur ? stop() : false;
    }
    await load();
    S.reveal = true;
    return stop();
  }

  async function newItem(create) {
    const folder = currentFolder();
    if (!folder) return;
    setQuery('');
    try {
      const info = await create(ctx, folder);
      S.want = info.id;
      S.renameNext = info.id;
      await load();
    } catch (e) { ctx.toast(e.message); }
  }
  const newFolder = () => newItem(ops.createFolder);
  const newFile = () => newItem(ops.createTextFile);

  // After Cut or Copy a tap must open folders again, to reach the place to paste into.
  const cut = (list) => { if (list.length) { setClipboard('cut', list); if (S.picking) donePicking(); } };
  const copy = (list) => { if (list.length) { setClipboard('copy', list); if (S.picking) donePicking(); } };

  async function paste(folder = currentFolder()) {
    if (!clipboard.items.length) return;
    if (!folder) { ctx.toast('Open a folder to paste into it.'); return; }
    const mode = clipboard.mode;
    const sources = [];
    for (const item of clipboard.items) {
      try { sources.push(await ctx.fs.statId(item.id)); } catch { ctx.toast(`“${item.name}” is no longer there.`); }
    }
    if (!sources.length) return;
    // Cutting and pasting in the same place just ends the cut.
    if (mode === 'cut' && sources.every((f) => parentOf(f.path) === folder)) { setClipboard(null, []); return; }
    const done = await ops.transfer(ctx, sources, folder, mode === 'cut' ? 'move' : 'copy');
    if (mode === 'cut' && done.length) setClipboard(null, []);
    if (folder === currentFolder()) S.want = done.map((d) => d.info.id);
    after();
  }

  async function duplicate(list) {
    const made = [];
    for (const item of list) made.push(...(await ops.transfer(ctx, [item], parentOf(item.path), 'copy', { quiet: true })));
    if (!made.length) return;
    ctx.toast(`Duplicated ${describe(list)}.`);
    S.want = made.map((d) => d.info.id);
    after();
  }

  async function moveOrCopyTo(list, mode) {
    const folder = await ctx.pickFolder({ folder: currentFolder() || '/', title: `${mode === 'move' ? 'Move' : 'Copy'} ${describe(list)} to…` });
    if (folder === null) return focusView();
    return after(ops.transfer(ctx, list, folder, mode));
  }

  const settle = (done) => { if (S.picking && done?.length) donePicking(); };
  const trash = (list) => list.length && after(ops.moveToTrash(ctx, list)).then(settle);
  const restore = (list) => list.length && after(ops.restore(ctx, list)).then(settle);
  const purge = (list) => list.length && after(ops.deleteForever(ctx, list)).then(settle);
  const emptyTrash = () => after(ops.emptyTrash(ctx, trashCount));
  const star = (list, starred) => after(ops.setStar(ctx, list, starred));
  const download = (list) => list.length && ops.download(ctx, list, setBusy);

  async function compress(list) {
    const folder = currentFolder() || parentOf(list[0].path);
    const info = await ops.compress(ctx, list, folder, setBusy);
    if (info && folder === currentFolder()) S.want = info.id;
    after();
  }

  async function extract(file, folder = parentOf(file.path)) {
    const root = await ops.extract(ctx, file, folder, setBusy);
    if (root && folder === currentFolder()) S.want = root.id;
    after();
  }

  async function extractTo(file) {
    const folder = await ctx.pickFolder({ folder: parentOf(file.path), title: `Extract “${file.name}” to…` });
    if (folder !== null) extract(file, folder);
  }

  // ------------------------------------------------------------ uploads
  async function upload(folder, incoming) {
    const { files, dirs } = incoming;
    if (!files.length && !dirs.length) return;
    let existing;
    try { existing = new Map((await ctx.fs.list(folder)).map((f) => [f.name, f])); } catch (e) { ctx.toast(e.message); return; }
    const topOf = (rel) => rel.split('/')[0];
    const tops = [...new Set([...dirs, ...files.map((f) => f.rel)].map(topOf))];
    const renamed = new Map();
    const overwrite = new Set();
    const skip = new Set();
    const taken = new Set([...existing.keys(), ...tops]);
    let policy = null;
    let remaining = tops.filter((t) => existing.has(t)).length;
    for (const top of tops.filter((t) => existing.has(t))) {
      const isDir = dirs.includes(top) || files.some((f) => f.rel.startsWith(`${top}/`));
      const sameType = (existing.get(top).type === 'dir') === isDir;
      // An upload saves over the old files (nothing moves to the Trash), so say what really happens.
      const replaced = isDir ? 'Replace adds to that folder; files saved over stay in Version history.' : 'The old content stays in Version history.';
      const choice = policy || (await askConflict(ctx, { name: top, folder, remaining, canReplace: sameType, replaced }));
      remaining--;
      if (choice.all) policy = choice;
      if (choice.action === 'cancel') return;
      if (choice.action === 'skip') skip.add(top);
      else if (choice.action === 'replace' && sameType) overwrite.add(top); // the old content stays in version history
      else {
        const name = uniqueName(top, taken);
        taken.add(name);
        renamed.set(top, name);
      }
    }
    const target = (rel) => {
      const [top, ...rest] = rel.split('/');
      return ctx.paths.join(folder, renamed.get(top) || top, ...rest);
    };
    for (const dir of dirs) if (!skip.has(topOf(dir))) await ctx.fs.mkdir(target(dir)).catch((e) => ctx.toast(e.message));
    const wanted = files.filter((f) => !skip.has(topOf(f.rel)));
    if (!wanted.length) { after(); return; }
    const done = await uploader.add(wanted.map((f) => ({ path: target(f.rel), file: f.file, overwrite: overwrite.has(topOf(f.rel)) })));
    const good = done.filter((j) => j.status === 'done');
    if (good.length) ctx.toast(`Uploaded ${good.length === 1 ? `“${good[0].result.name}”` : plural(good.length, 'file')} to ${folderName(folder)}.`);
    if (folder === currentFolder() && !S.renaming) S.want = good.map((j) => j.result.id);
    after();
    if (done.every((j) => j.status === 'done' || j.status === 'cancelled')) {
      clearTimeout(S.uploadTimer);
      S.uploadTimer = setTimeout(() => uploader.clear(), 4000);
    }
  }

  function pickedFiles(e) {
    const input = e.target;
    const files = [...input.files].map((file) => ({ rel: file.webkitRelativePath || file.name, file }));
    input.value = '';
    const dirs = [...new Set(files.flatMap((f) => {
      const parts = f.rel.split('/').slice(0, -1);
      return parts.map((_, i) => parts.slice(0, i + 1).join('/'));
    }))];
    if (currentFolder()) upload(currentFolder(), { files, dirs });
  }

  // ------------------------------------------------------------ drag and drop
  function accepts(e, target) {
    const types = e.dataTransfer.types;
    if (types.includes('Files') && !types.includes(DRAG_TYPE)) return !!target.folder;
    if (!types.includes(DRAG_TYPE)) return false;
    const list = dragging.items;
    if (!list || !target.folder) return true;
    if (list.some((f) => target.folder === f.path || target.folder.startsWith(f.path + '/'))) return false;
    return copying(e) || list.some((f) => parentOf(f.path) !== target.folder);
  }

  /** Handlers that make an element a drop target: {folder} moves or uploads there, {trash}, {star}. */
  function drop(target, id) {
    return {
      onDragOver: (e) => {
        if (!accepts(e, target)) return;
        e.preventDefault();
        e.stopPropagation();
        const fromDesktop = !e.dataTransfer.types.includes(DRAG_TYPE);
        e.dataTransfer.dropEffect = fromDesktop || (copying(e) && target.folder) ? 'copy' : 'move';
        setExternal(false);
        setDropKey(id);
      },
      onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDropKey((k) => (k === id ? null : k)); },
      onDrop: (e) => {
        if (!accepts(e, target)) return;
        e.preventDefault();
        e.stopPropagation();
        dropped(e, target);
      },
    };
  }

  function dropped(e, target) {
    setDropKey(null);
    setExternal(false);
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) {
      readDrop(e.dataTransfer).then((incoming) => upload(target.folder, incoming)).catch((err) => ctx.toast(err.message));
      return;
    }
    let list = dragging.items;
    if (!list) { try { list = JSON.parse(e.dataTransfer.getData(DRAG_TYPE)); } catch { return; } }
    if (target.trash) trash(list);
    else if (target.star) star(list, true);
    else {
      const mode = copying(e) ? 'copy' : 'move';
      after(ops.transfer(ctx, list, target.folder, mode));
    }
  }

  // Files from the computer can be dropped anywhere in the window; dragged items only on the listing.
  const fromComputer = (e) => e.dataTransfer.types.includes('Files') && !e.dataTransfer.types.includes(DRAG_TYPE);
  const windowDrop = {
    onDragOver: (e) => {
      const folder = currentFolder();
      if (fromComputer(e)) {
        if (e.target.closest('.files-places .side-item')) return; // Starred, Recent and Trash take no files
        e.preventDefault();
        e.dataTransfer.dropEffect = folder ? 'copy' : 'none';
        setExternal(true);
        setDropKey(null);
      } else if (folder && e.target.closest('.files-main') && accepts(e, { folder })) {
        e.preventDefault();
        e.dataTransfer.dropEffect = copying(e) ? 'copy' : 'move';
      }
    },
    onDragLeave: (e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setExternal(false); setDropKey(null); } },
    onDrop: (e) => {
      const folder = currentFolder();
      if (fromComputer(e)) {
        e.preventDefault();
        setExternal(false);
        if (e.target.closest('.files-places .side-item')) return;
        if (!folder) { ctx.toast('Open a folder first, then drop files into it.'); return; }
        dropped(e, { folder });
      } else if (folder && e.target.closest('.files-main') && accepts(e, { folder })) {
        e.preventDefault();
        dropped(e, { folder });
      }
    },
  };

  function dragStart(e, item) {
    const list = S.sel.ids.has(item.id) ? S.selected : [item];
    dragging.items = list.map(({ id, name, type, path }) => ({ id, name, type, path }));
    e.dataTransfer.setData(DRAG_TYPE, JSON.stringify(dragging.items));
    e.dataTransfer.setData('text/plain', list.map((f) => f.path).join('\n'));
    e.dataTransfer.effectAllowed = 'copyMove';
    if (list.length > 1) {
      const ghost = Object.assign(document.createElement('div'), { className: 'files-ghost', textContent: plural(list.length, 'item') });
      document.body.append(ghost);
      e.dataTransfer.setDragImage(ghost, -10, -6);
      setTimeout(() => ghost.remove());
    }
    // Selecting during dragstart would disturb the drag, so wait a tick.
    if (!S.sel.ids.has(item.id)) setTimeout(() => selectOnly(item));
  }
  const dragEnd = () => { dragging.items = null; setDropKey(null); setExternal(false); };

  // ------------------------------------------------------------ box selection
  function bandStart(e) {
    const view = viewRef.current;
    if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest('[role="option"], button, input')) return;
    const frame = view.getBoundingClientRect();
    if (e.clientX - frame.left > view.clientWidth) return; // the scrollbar
    const origin = { x: e.clientX - frame.left + view.scrollLeft, y: e.clientY - frame.top + view.scrollTop };
    const kept = e.ctrlKey || e.metaKey || e.shiftKey ? new Set(S.sel.ids) : new Set();
    let dragged = false;
    const move = (ev) => {
      const r = view.getBoundingClientRect();
      if (ev.clientY > r.bottom - 24) view.scrollTop += 14;
      else if (ev.clientY < r.top + 24) view.scrollTop -= 14;
      const x = Math.max(0, Math.min(view.clientWidth, ev.clientX - r.left + view.scrollLeft));
      const y = Math.max(0, Math.min(view.scrollHeight, ev.clientY - r.top + view.scrollTop));
      const box = { x: Math.min(x, origin.x), y: Math.min(y, origin.y), w: Math.abs(x - origin.x), h: Math.abs(y - origin.y) };
      if (!dragged && box.w < 5 && box.h < 5) return;
      dragged = true;
      setBand(box);
      const ids = new Set(kept);
      for (const el of view.querySelectorAll('[role="option"]')) {
        const b = el.getBoundingClientRect();
        const left = b.left - r.left + view.scrollLeft;
        const top = b.top - r.top + view.scrollTop;
        if (left < box.x + box.w && left + b.width > box.x && top < box.y + box.h && top + b.height > box.y) ids.add(el.dataset.id);
      }
      const first = [...ids][0] ?? null;
      setSel({ ids, anchor: first, cursor: [...ids].at(-1) ?? null });
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      removeEventListener('pointercancel', up);
      setBand(null);
      if (dragged) {
        S.justBanded = true; // the click that follows must not clear the selection
        setTimeout(() => { S.justBanded = false; });
      }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
  }

  // ------------------------------------------------------------ menus
  function menu(at, list) {
    const wrapped = list.filter(Boolean).map((it) => (it === 'separator' ? it : { ...it, onClick: () => { focusView(); it.onClick?.(); } }));
    ctx.contextMenu(at, wrapped);
  }

  function itemMenu(at, item) {
    const inSelection = S.sel.ids.has(item.id);
    if (!inSelection) (S.picking ? toggle : selectOnly)(item);
    const list = inSelection ? S.selected : S.picking ? [...S.selected, item] : [item];
    const one = list.length === 1 ? list[0] : null;
    const select = isTouch() && !S.picking && { label: 'Select', icon: 'check-circle', onClick: () => pick(list) };
    if (S.loc.kind === 'trash') {
      menu(at, [
        select,
        { label: 'Restore', icon: 'undo-2', onClick: () => restore(list) },
        { label: 'Delete forever', icon: 'x-circle', danger: true, hint: 'Del', onClick: () => purge(list) },
        'separator',
        { label: 'Properties', icon: 'info', onClick: () => properties(list) },
      ]);
      return;
    }
    const allStarred = list.every((f) => f.starred);
    const archive = one && one.type === 'file' && kindOf(one) === 'archive';
    menu(at, [
      { label: one ? 'Open' : `Open ${list.length} items`, icon: one?.type === 'dir' ? 'folder-open' : 'external-link', hint: 'Enter', onClick: () => openMany(list) },
      select,
      ...(one?.type === 'file' ? ctx.openersFor(one.path).map((app) => ({ label: `Open with ${app.name}`, icon: 'grid-2x2', onClick: () => ctx.openApp(app.id, { path: one.path }) })) : []),
      one?.type === 'file' && { label: 'Preview', icon: 'eye', hint: 'Space', onClick: () => quickView(one) },
      one?.type === 'dir' && { label: 'Open in new window', icon: 'maximize-2', onClick: () => ctx.openApp('files', { path: one.path }) },
      one && S.loc.kind !== 'folder' && { label: 'Show in folder', icon: 'folder-open', onClick: () => reveal(one) },
      'separator',
      { label: 'Cut', icon: 'scissors', hint: 'Ctrl+X', onClick: () => cut(list) },
      { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', onClick: () => copy(list) },
      one?.type === 'dir' && { label: 'Paste into folder', icon: 'clipboard', disabled: !clipboard.items.length, onClick: () => paste(one.path) },
      { label: 'Duplicate', icon: 'plus', hint: 'Ctrl+D', onClick: () => duplicate(list) },
      { label: 'Move to…', icon: 'move', onClick: () => moveOrCopyTo(list, 'move') },
      { label: 'Copy to…', icon: 'share-2', onClick: () => moveOrCopyTo(list, 'copy') },
      'separator',
      one && { label: 'Rename', icon: 'pencil', hint: 'F2', onClick: () => startRename(one) },
      { label: allStarred ? 'Remove star' : 'Star', icon: 'star', onClick: () => star(list, !allStarred) },
      { label: 'Download', icon: 'download', onClick: () => download(list) },
      { label: 'Compress to ZIP', icon: 'archive', onClick: () => compress(list) },
      archive && { label: 'Extract here', icon: 'folder-open', onClick: () => extract(one) },
      archive && { label: 'Extract to…', icon: 'folder', onClick: () => extractTo(one) },
      one?.type === 'file' && { label: 'Version history', icon: 'history', onClick: () => versions(one) },
      { label: 'Properties', icon: 'info', hint: 'Alt+Enter', onClick: () => properties(list) },
      'separator',
      { label: 'Move to Trash', icon: 'trash-2', hint: 'Del', danger: true, onClick: () => trash(list) },
    ]);
  }

  const SORTS = [['name', 'Name'], ['modified', 'Date modified'], ['size', 'Size'], ['type', 'Type']];
  function sortBy(sortKey) {
    const dir = activeSort?.key === sortKey ? -activeSort.dir : ['modified', 'size', 'trashed'].includes(sortKey) ? -1 : 1;
    const next = { key: sortKey, dir };
    if ((S.loc.kind === 'folder' || S.loc.kind === 'starred') && SORTS.some(([k]) => k === sortKey)) { setSort(next); setSortOverride(null); }
    else setSortOverride(next);
  }
  const sortEntries = () => SORTS.map(([k, label]) => ({
    label: `Sort by ${label.toLowerCase()}`, checked: activeSort?.key === k, hint: activeSort?.key === k ? (activeSort.dir > 0 ? 'ascending' : 'descending') : undefined, onClick: () => sortBy(k),
  }));

  function backgroundMenu(at) {
    if (S.loc.kind === 'trash') {
      menu(at, [
        { label: 'Empty Trash', icon: 'trash-2', danger: true, disabled: !S.items.length, onClick: emptyTrash },
        isTouch() && { label: 'Select', icon: 'check-circle', disabled: !S.items.length, onClick: () => pick() },
        { label: 'Select all', icon: 'layers', hint: 'Ctrl+A', onClick: selectAll },
        'separator',
        { label: 'Refresh', icon: 'refresh-cw', onClick: load },
      ]);
      return;
    }
    const folder = !!currentFolder();
    menu(at, [
      folder && { label: 'New folder', icon: 'folder-plus', onClick: newFolder },
      folder && { label: 'New text file', icon: 'file-plus', onClick: newFile },
      folder && { label: 'Upload files', icon: 'upload', onClick: () => fileInput.current.click() },
      folder && { label: 'Upload a folder', icon: 'folder', onClick: () => folderInput.current.click() },
      folder && 'separator',
      folder && { label: 'Paste', icon: 'clipboard', hint: 'Ctrl+V', disabled: !clipboard.items.length, onClick: () => paste() },
      isTouch() && { label: 'Select', icon: 'check-circle', disabled: !S.items.length, onClick: () => pick() },
      { label: 'Select all', icon: 'layers', hint: 'Ctrl+A', onClick: selectAll },
      'separator',
      { label: 'Grid view', checked: view === 'grid', onClick: () => setView('grid') },
      { label: 'List view', checked: view === 'list', onClick: () => setView('list') },
      'separator',
      ...sortEntries(),
      'separator',
      { label: 'Refresh', icon: 'refresh-cw', onClick: load },
      folder && { label: 'Folder properties', icon: 'info', onClick: () => properties([]) },
    ]);
  }

  function placeMenu(e, place, hidden) {
    if (hidden) {
      menu(e, hidden.map((c) => ({ label: c.label, icon: 'folder', onClick: () => go({ kind: 'folder', path: c.path }) })));
      return;
    }
    menu(e, [
      { label: 'Open', icon: 'folder-open', onClick: () => go(place) },
      { label: 'Open in new window', icon: 'maximize-2', onClick: () => ctx.openApp('files', rememberArgs(place)) },
      place.kind === 'trash' && { label: 'Empty Trash', icon: 'trash-2', danger: true, disabled: !trashCount, onClick: emptyTrash },
      place.kind === 'folder' && { label: 'Paste here', icon: 'clipboard', disabled: !clipboard.items.length, onClick: () => paste(place.path) },
    ]);
  }

  // ------------------------------------------------------------ keyboard
  function columns() {
    const cells = [...(viewRef.current?.querySelectorAll('[role="option"]') || [])];
    return cells.filter((c) => c.offsetTop === cells[0]?.offsetTop).length || 1;
  }

  function moveCursor(keyName, shift, mod) {
    const list = S.shown;
    const at = list.findIndex((f) => f.id === S.sel.cursor);
    const perRow = view === 'grid' ? columns() : 1;
    const cell = viewRef.current?.querySelector('[role="option"]');
    const page = perRow * Math.max(1, Math.floor((viewRef.current?.clientHeight || 300) / (cell?.offsetHeight || 40)) - 1);
    const step = { ArrowLeft: view === 'grid' ? -1 : 0, ArrowRight: view === 'grid' ? 1 : 0, ArrowUp: -perRow, ArrowDown: perRow, PageUp: -page, PageDown: page }[keyName];
    let next;
    if (keyName === 'Home') next = 0;
    else if (keyName === 'End') next = list.length - 1;
    else if (at < 0) next = 0;
    else if (!step) return;
    else {
      next = at + step;
      if (next < 0) next = Math.abs(step) === perRow && perRow > 1 ? at : 0;
      if (next > list.length - 1) {
        // Down from the row above a short last row lands on the last item.
        next = keyName === 'ArrowDown' && Math.floor(at / perRow) === Math.floor((list.length - 1) / perRow) ? at : list.length - 1;
      }
    }
    const item = list[next];
    S.keyboard = true;
    if (shift) selectRange(item, false);
    else if (mod) setSel((s) => ({ ...s, cursor: item.id }));
    else selectOnly(item);
  }

  function typeAhead(char) {
    const now = Date.now();
    S.typed = now - (S.typedAt || 0) > 900 ? char : S.typed + char;
    S.typedAt = now;
    const list = S.shown;
    const needle = S.typed.toLowerCase();
    const at = list.findIndex((f) => f.id === S.sel.cursor);
    const from = S.typed.length === 1 ? at + 1 : Math.max(0, at);
    for (let i = 0; i < list.length; i++) {
      const item = list[(from + i) % list.length];
      if (item.name.toLowerCase().startsWith(needle)) { S.keyboard = true; selectOnly(item); return; }
    }
  }

  S.onKey = (e) => {
    if (dialogOpen()) return; // keys belong to the dialog, not the listing behind it
    const t = e.target;
    if (t.closest('input, textarea, select, [contenteditable="true"], audio, video')) return;
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key;
    const lower = k.length === 1 ? k.toLowerCase() : k;
    const onControl = !!t.closest('button, a');
    const list = S.selected;
    const trashed = S.loc.kind === 'trash';
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(k) && !e.altKey) {
      if (!S.shown.length) return;
      moveCursor(k, e.shiftKey, mod);
      if (onControl) focusView();
    } else if (k === 'Enter' && !mod) {
      if (onControl) return;
      if (e.altKey) properties();
      else openMany(list);
    } else if (k === ' ') {
      if (onControl) return;
      const item = S.shown.find((f) => f.id === S.sel.cursor);
      if (!item) return;
      if (mod) toggle(item);
      else if (trashed) properties([item]);
      else if (item.type === 'file') quickView(item);
      else selectOnly(item);
    } else if (k === 'Delete' || (mod && k === 'Backspace')) {
      if (trashed) purge(list);
      else trash(list);
    } else if (k === 'Backspace' && !mod) {
      if (S.history.back.length) back();
      else up();
    } else if (k === 'F2') {
      const item = list.length === 1 ? list[0] : S.shown.find((f) => f.id === S.sel.cursor);
      if (item && !trashed) startRename(item);
    } else if (k === 'Escape') {
      if (medium && overlay) setOverlay(false);
      else if (clipboard.mode === 'cut') setClipboard(null, []);
      else if (S.sel.ids.size) setSel(NONE);
      else if (query) onQuery('');
      else return;
    } else if (mod && lower === 'a') selectAll();
    else if (mod && lower === 'c') {
      if (String(getSelection())) return; // copying text from the preview
      if (!trashed) copy(list);
    } else if (mod && lower === 'x') { if (!trashed) cut(list); }
    else if (mod && lower === 'v') paste();
    else if (mod && lower === 'd') { if (!trashed && list.length) duplicate(list); }
    else if (mod && lower === 'f') searchRef.current?.focus();
    else if ((k === 'F10' && e.shiftKey) || k === 'ContextMenu') {
      const el = viewRef.current.querySelector(`[data-id="${CSS.escape(S.sel.cursor || '')}"]`) || viewRef.current;
      const rect = el.getBoundingClientRect();
      const item = S.shown.find((f) => f.id === S.sel.cursor);
      const at = { x: rect.left + 24, y: rect.top + 24 };
      if (item) itemMenu(at, item);
      else backgroundMenu(at);
    } else if (!mod && !e.altKey && k.length === 1) typeAhead(k);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  useEffect(() => {
    const onKey = (e) => S.onKey(e);
    const win = ctx.window.el;
    win.addEventListener('keydown', onKey);
    return () => win.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { if (ctx.window.isFocused()) focusView(); }, []);

  // ------------------------------------------------------------ rendering
  const handlers = {
    click: (e, item) => {
      if (e.shiftKey) selectRange(item, e.ctrlKey || e.metaKey);
      else if (e.ctrlKey || e.metaKey) toggle(item);
      else if (isTouch()) { tapped(item); return; }
      else selectOnly(item);
      if (!renaming) focusView();
    },
    // A finger's single tap has already opened the item, so its double tap adds nothing.
    open: (e, item) => { if (!isTouch() && !e.ctrlKey && !e.shiftKey && !e.metaKey) open(item); },
    menu: (e, item) => { e.preventDefault(); e.stopPropagation(); focusView(); itemMenu(e, item); },
    dragStart,
    dragEnd,
    drop,
    renameDone,
  };

  const cutIds = new Set(clipboard.mode === 'cut' ? clipboard.items.map((i) => i.id) : []);
  const error = fresh ? data.error : null;
  const here = {
    name: inFolder ? folderName(loc.path) : nameOf(loc),
    icon: inFolder ? (loc.path === '/' ? 'home' : 'folder-open') : VIEWS[loc.kind].icon,
    folder: inFolder ? data.folder : null,
    summary: items ? [plural(items.length, 'item'), items.some((f) => f.size) && `${fmt.bytes(items.reduce((n, f) => n + (f.size || 0), 0))} in files`].filter(Boolean).join(' · ') : '',
  };
  const previewActions = {
    one: (f) => (inTrash ? [
      { label: 'Restore', icon: 'undo-2', onClick: () => restore([f]) },
      { label: 'Delete forever', icon: 'x-circle', variant: 'danger', onClick: () => purge([f]) },
    ] : [
      { label: 'Open', icon: f.type === 'dir' ? 'folder-open' : 'external-link', onClick: () => open(f) },
      f.type === 'file' && ctx.openersFor(f.path).length > 0 && { label: 'Enlarge', icon: 'maximize-2', onClick: () => quickView(f) },
      { label: f.starred ? 'Unstar' : 'Star', icon: 'star', onClick: () => star([f], !f.starred) },
      { label: 'Download', icon: 'download', onClick: () => download([f]) },
      f.type === 'file' && kindOf(f) === 'archive' && { label: 'Extract', icon: 'folder-open', onClick: () => extract(f) },
      f.type === 'file' && { label: 'History', icon: 'history', onClick: () => versions(f) },
    ].filter(Boolean)),
    many: inTrash ? [
      { label: 'Restore', icon: 'undo-2', onClick: () => restore(selected) },
      { label: 'Delete forever', icon: 'x-circle', onClick: () => purge(selected) },
    ] : [
      { label: 'Compress', icon: 'archive', onClick: () => compress(selected) },
      { label: 'Download', icon: 'download', onClick: () => download(selected) },
      { label: 'Move to Trash', icon: 'trash-2', onClick: () => trash(selected) },
    ],
  };

  const emptyState = () => {
    if (error === 'missing') {
      const place = PLACES.find((p) => p.path === loc.path);
      return html`<${EmptyState} icon="folder" title=${`“${folderName(loc.path)}” is not there`} hint="It may have been moved, renamed or deleted.">
        <div class="row">${place && html`<${Button} variant="primary" icon="folder-plus" onClick=${() => ctx.fs.mkdir(loc.path).then(load)}>Create it again<//>`}
        <${Button} icon="home" onClick=${() => go(HOME)}>Go to Home<//></div><//>`;
    }
    if (error) return html`<${EmptyState} icon="alert-triangle" title="Could not show this folder" hint=${error}><${Button} onClick=${load}>Try again<//><//>`;
    if (filtering) {
      return html`<${EmptyState} icon="search" title=${`Nothing here matches “${query.trim()}”`} hint="The filter only looks at names in this view.">
        <${Button} variant="primary" icon="search" onClick=${searchEverywhere}>Search everywhere<//><//>`;
    }
    const messages = {
      folder: ['folder-open', 'This folder is empty', touch ? 'Use Upload, New folder or New text file above.' : 'Drop files here from your computer, or use Upload, New folder and New file above.'],
      starred: ['star', 'Nothing starred yet', `Star a file or folder to keep it close. ${touch ? 'Touch and hold' : 'Right-click'} it and choose Star.`],
      recent: ['clock', 'No files yet', 'Files you create, change or upload show up here.'],
      trash: ['trash-2', 'The Trash is empty', 'Things you delete wait here until you empty it.'],
      search: ['search', `No files match “${loc.q}”`, 'Names and the text inside documents were searched.'],
    };
    const [icon, title, hint] = messages[loc.kind];
    return html`<${EmptyState} icon=${icon} title=${title} hint=${hint} />`;
  };

  const selectionSize = selected.reduce((n, f) => n + (f.size || 0), 0);
  const tool = (icon, label, onClick, disabled, title = label) => html`<button type="button" class="btn btn-ghost btn-small files-tool" title=${title} aria-label=${label} disabled=${disabled} onClick=${onClick}>
    <${Icon} name=${icon} size=${15} /><span class="files-tool-label">${label}</span></button>`;

  return html`<div ref=${appRef} class=${cls('app files-app', medium && 'medium', narrow && 'narrow', touch && picking && 'picking', loc.kind === 'search' && 'searching')} ...${windowDrop}
    onPointerDown=${(e) => { if (!e.target.closest('input, textarea, button, a, select, audio, video, [role="option"], .files-preview')) setTimeout(focusView); }}>
    <${Toolbar} class="files-nav">
      <${IconButton} icon="arrow-left" title="Back" disabled=${!history.back.length} onClick=${back} />
      <${IconButton} icon="arrow-right" title="Forward" disabled=${!history.forward.length} onClick=${forward} />
      <${IconButton} icon="arrow-up" title="Up one folder" disabled=${inFolder && loc.path === '/'} onClick=${up} />
      <${Crumbs} loc=${loc} onGo=${(next) => go(next)} onMenu=${placeMenu} drop=${drop} dropKey=${dropKey} max=${narrow ? 2 : 4} />
      <div class="files-search" onKeyDown=${(e) => {
        if (e.key === 'Enter') { e.preventDefault(); searchEverywhere(); }
        else if (e.key === 'ArrowDown' && S.shown.length) { e.preventDefault(); e.stopPropagation(); selectOnly(S.shown[0]); viewRef.current.focus(); }
      }}>
        <${SearchBox} inputRef=${searchRef} value=${query} onInput=${onQuery} placeholder=${loc.kind === 'search' ? 'Search all files' : 'Filter or search'} />
      </div>
    <//>
    <${Toolbar} class="files-actions">
      ${touch && picking ? html`
        <${Button} small variant="primary" icon="check" onClick=${donePicking}>Done<//>
        ${inTrash ? html`
          ${tool('undo-2', 'Restore', () => restore(selected), !selected.length)}
          ${tool('x-circle', 'Delete forever', () => purge(selected), !selected.length)}
        ` : html`
          <${IconButton} icon="scissors" title="Cut" disabled=${!selected.length} onClick=${() => cut(selected)} />
          <${IconButton} icon="copy" title="Copy" disabled=${!selected.length} onClick=${() => copy(selected)} />
          <${IconButton} icon="trash-2" title="Move to Trash" disabled=${!selected.length} onClick=${() => trash(selected)} />
          <${IconButton} icon="star" title=${selected.length && selected.every((f) => f.starred) ? 'Remove star' : 'Star'} active=${selected.length > 0 && selected.every((f) => f.starred)} disabled=${!selected.length} onClick=${() => star(selected, !selected.every((f) => f.starred))} />
        `}
        <${IconButton} icon="more-horizontal" title="More actions" disabled=${!selected.length} onClick=${(e) => { const r = e.currentTarget.getBoundingClientRect(); itemMenu({ x: r.left, y: r.bottom + 4 }, selected[0]); }} />
      ` : touch ? html`
        ${inTrash && tool('trash-2', 'Empty Trash', emptyTrash, !items?.length)}
        ${inFolder && html`
          ${tool('folder-plus', 'New folder', newFolder)}
          ${tool('file-plus', 'New text file', newFile)}
          ${tool('upload', 'Upload', () => fileInput.current.click(), false, 'Upload files from this device')}
          ${clipboard.items.length > 0 && html`<${Button} small icon="clipboard" onClick=${() => paste()}>Paste<//>`}`}
        <${Button} small icon="check-circle" class="btn-ghost" disabled=${!shown?.length} onClick=${() => pick()}>Select<//>
      ` : inTrash ? html`
        ${tool('undo-2', 'Restore', () => restore(selected), !selected.length)}
        ${tool('x-circle', 'Delete forever', () => purge(selected), !selected.length)}
        ${tool('trash-2', 'Empty Trash', emptyTrash, !items?.length)}
      ` : html`
        ${inFolder && html`
          ${tool('folder-plus', 'New folder', newFolder)}
          ${tool('file-plus', 'New text file', newFile)}
          ${tool('upload', 'Upload', () => fileInput.current.click(), false, 'Upload files from your computer')}
          <${Sep} />`}
        <${IconButton} icon="scissors" title="Cut (Ctrl+X)" disabled=${!selected.length} onClick=${() => cut(selected)} />
        <${IconButton} icon="copy" title="Copy (Ctrl+C)" disabled=${!selected.length} onClick=${() => copy(selected)} />
        ${inFolder && html`<${IconButton} icon="clipboard" title="Paste (Ctrl+V)" disabled=${!clipboard.items.length} onClick=${() => paste()} />`}
        <${Sep} />
        <${IconButton} icon="pencil" title="Rename (F2)" disabled=${selected.length !== 1} onClick=${() => startRename(selected[0])} />
        <${IconButton} icon="star" title=${selected.length && selected.every((f) => f.starred) ? 'Remove star' : 'Star'} active=${selected.length > 0 && selected.every((f) => f.starred)} disabled=${!selected.length} onClick=${() => star(selected, !selected.every((f) => f.starred))} />
        <${IconButton} icon="download" title="Download" disabled=${!selected.length} onClick=${() => download(selected)} />
        <${IconButton} icon="trash-2" title="Move to Trash (Delete)" disabled=${!selected.length} onClick=${() => trash(selected)} />
      `}
      <${Spacer} />
      <button type="button" class="btn btn-ghost btn-small files-sort" title="Sort" onClick=${(e) => { const r = e.currentTarget.getBoundingClientRect(); menu({ x: r.left, y: r.bottom + 4 }, sortEntries()); }}>
        <${Icon} name="arrow-up-down" size=${14} /><span class="files-tool-label">${SORTS.find(([k]) => k === activeSort?.key)?.[1] || (activeSort?.key === 'trashed' ? 'Date deleted' : activeSort?.key === 'location' || activeSort?.key === 'from' ? 'Location' : 'Best match')}</span></button>
      <${Segmented} value=${view} onChange=${setView} options=${[{ value: 'grid', icon: 'layout-grid', title: 'Grid view' }, { value: 'list', icon: 'list', title: 'List view' }]} />
      ${(!touch || !medium || picking) && html`<${IconButton} icon="panel-right" title="Preview pane" active=${showPreview} onClick=${() => (medium ? setOverlay((v) => !v) : setPreviewOn((v) => !v))} />`}
    <//>
    <div class="app-row">
      <${Places} loc=${loc} trashCount=${trashCount} usage=${usage} onGo=${(next) => go(next)} onMenu=${placeMenu} drop=${drop} dropKey=${dropKey} />
      <div class="app-main files-main">
        ${filtering && items && html`<div class="files-filterbar small"><span class="grow ellipsis">${shown.length === 1 ? '1 match' : `${shown.length} matches`} for “${query.trim()}” in ${here.name}</span>
          <button type="button" class="btn btn-small" onClick=${searchEverywhere}>Search everywhere</button></div>`}
        <div ref=${viewRef} class="files-view" tabindex="0" role="listbox" aria-multiselectable="true" aria-label=${`${here.name} contents`}
          onPointerDown=${bandStart}
          onClick=${(e) => { if (!S.justBanded && !picking && !e.target.closest('[role="option"], button, input')) setSel(NONE); }}
          onContextMenu=${(e) => { if (!e.target.closest('[role="option"], input')) { e.preventDefault(); setSel(NONE); focusView(); backgroundMenu(e); } }}>
          ${!shown && html`<p class="muted pad">Loading…</p>`}
          ${shown && shown.length > 0 && html`<${FileView} ctx=${ctx} items=${shown} mode=${view} kind=${loc.kind} sel=${sel} cutIds=${cutIds} renaming=${renaming?.id} sort=${activeSort} onSort=${sortBy} handlers=${handlers} dropKey=${dropKey} />`}
          ${shown && !shown.length && emptyState()}
          ${band && html`<div class="files-band" style=${`left:${band.x}px;top:${band.y}px;width:${band.w}px;height:${band.h}px`}></div>`}
        </div>
        ${external && html`<div class="files-dropzone"><${Icon} name="upload" size=${34} /><strong>${inFolder ? `Drop to upload into ${here.name}` : 'Open a folder to upload into it'}</strong></div>`}
        ${jobs.length > 0 && html`<${UploadPanel} jobs=${jobs} onCancel=${(id) => uploader.cancel(id)} onClose=${() => uploader.clear()} />`}
      </div>
      ${showPreview && html`<${PreviewPane} ctx=${ctx} selected=${selected} here=${here} inTrash=${inTrash} actions=${previewActions} onClose=${() => (medium ? setOverlay(false) : setPreviewOn(false))} />`}
    </div>
    <div class="statusbar">
      <span>${shown ? plural(shown.length, 'item') : 'Loading…'}${filtering && items ? ` of ${items.length}` : ''}</span>
      ${selected.length > 0 && html`<span>${selected.length} selected${selectionSize ? ` · ${fmt.bytes(selectionSize)}` : ''}</span>`}
      <span class="grow"></span>
      ${busy && html`<span class="files-busy"><${Icon} name="loader" size=${13} /> ${busy}</span>`}
      ${clipboard.items.length > 0 && html`<span class="ellipsis">${plural(clipboard.items.length, 'item')} ${clipboard.mode === 'cut' ? 'cut' : 'copied'} · ${touch ? 'open a folder and tap Paste' : 'Ctrl+V to paste'}</span>`}
    </div>
    <input ref=${fileInput} type="file" multiple class="hidden" aria-label="Choose files to upload" onChange=${pickedFiles} />
    <input ref=${folderInput} type="file" multiple webkitdirectory class="hidden" aria-label="Choose a folder to upload" onChange=${pickedFiles} />
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-files')) {
    document.head.append(Object.assign(document.createElement('link'), { id: 'css-files', rel: 'stylesheet', href: '/apps/files/style.css' }));
  }
  render(html`<${Files} ctx=${ctx} />`, el);
  return () => render(null, el);
}
