// Code: a small editor for /Projects with tabs, autosave, a JavaScript runner, live preview, search and history.
import { html, render, useState, useEffect, useRef, useLayoutEffect, usePref, Button, IconButton, Icon, EmptyState, Segmented, cls, downloadBlob } from '@os/ui';
import * as C from '/vendor/codemirror.js';
import { createState, languageName, syntaxErrorLine, wrapSlot, wrapExtension } from './cm.js';
import { Tree, ROOT, parentOf, nameOf, extOf, childrenByFolder, visibleRows, iconFor } from './tree.js';
import { OutputPanel, useOutput, isScript } from './run.js';
import { SearchPanel } from './search.js';
import { showHistory } from './versions.js';
import { chooseTemplate } from './templates.js';
import { quickOpen } from './quickopen.js';
import { projectOf } from './build.js';
import { prettyJson } from './json.js';
import { isTouch } from '/core/device.js';

const MAX_OPEN = 1_500_000;
const RELOAD = 'reload';
const NO_FILES = [];
const isPage = (p) => ['.html', '.htm', '.svg'].includes(extOf(p));
const isMarkdown = (p) => ['.md', '.markdown'].includes(extOf(p));

function cursorOf(state) {
  const { main, ranges } = state.selection;
  const line = state.doc.lineAt(main.head);
  return { line: line.number, col: main.head - line.from + 1, cursors: ranges.length, selected: ranges.reduce((n, r) => n + (r.to - r.from), 0) };
}

function Code({ ctx }) {
  const [, setTick] = useState(0);
  const redraw = () => setTick((n) => n + 1);
  const S = useRef({ tabs: [], active: null, opening: new Map(), alive: true }).current;
  const rootRef = useRef();
  const host = useRef();
  const view = useRef(null);
  const [all, setAll] = useState(null);
  const [open, setOpen] = useState(() => new Set(ctx.prefs.get('open', [])));
  const [selected, setSelected] = useState(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1, cursors: 1, selected: 0 });
  const [wrap, setWrap] = usePref(ctx, 'wrap', false);
  const [size, setSize] = usePref(ctx, 'size', 13);
  const [side, setSide] = usePref(ctx, 'side', 'files');
  const [sideOpen, setSideOpen] = useState(null); // null = automatic: shown when the window is wide enough
  const [width, setWidth] = useState(1000);
  const [split, setSplit] = usePref(ctx, 'split', 0.45);
  const [searchTick, setSearchTick] = useState(0);
  const wrapRef = useRef(wrap);
  wrapRef.current = wrap;
  const live = useRef({});
  const output = useOutput(ctx, {
    textOf: (path) => S.tabs.find((t) => t.path === path)?.state.doc.toString(),
    openFile: (path) => openFile(path),
  });

  const narrow = width < 640;
  const showSide = sideOpen ?? !narrow;
  const active = S.active;

  // ---------------------------------------------------------------- saving

  const save = (tab, { snapshot = false } = {}) => {
    clearTimeout(tab.timer);
    tab.chain = (tab.chain || Promise.resolve()).then(async () => {
      if (tab.gone) return;
      const text = tab.state.doc.toString();
      if (text === tab.savedText) { if (tab.dirty) { tab.dirty = false; redraw(); } return; }
      tab.saving = true;
      try {
        // The first save after opening always keeps what was there before.
        const info = await ctx.fs.write(tab.path, text, { snapshot: snapshot || !tab.snapshotted });
        Object.assign(tab, { id: info.id, modified: info.modified, savedText: text, snapshotted: true, error: false });
        tab.saves = (tab.saves || 0) + 1;
        tab.dirty = tab.state.doc.toString() !== text;
      } catch (e) {
        if (!tab.error) ctx.toast(`Could not save ${nameOf(tab.path)}: ${e.message}`);
        tab.error = true;
        // Keep trying: the server may be restarting, or the screen locked.
        clearTimeout(tab.timer);
        if (S.alive && !tab.gone) tab.timer = setTimeout(() => save(tab), 5000);
      }
      tab.saving = false;
      redraw();
    });
    return tab.chain;
  };
  const saveUnder = (path) => Promise.all(S.tabs.filter((t) => t.path === path || t.path.startsWith(path + '/')).map((t) => save(t)));
  const saveAll = () => Promise.all(S.tabs.map((t) => save(t)));
  const saveNow = async () => {
    const tab = S.active;
    if (!tab) return;
    await save(tab);
    if (!tab.error) ctx.toast(`Saved ${nameOf(tab.path)}`);
  };

  const onUpdate = (tab, u) => {
    tab.state = u.state;
    if (u.docChanged) {
      if (!u.transactions.some((tr) => tr.isUserEvent(RELOAD))) {
        const was = tab.dirty;
        tab.dirty = true;
        clearTimeout(tab.timer);
        tab.timer = setTimeout(() => save(tab), 900);
        if (!was) redraw();
      }
      live.current.output?.changed(tab.path);
    }
    if (S.active === tab && (u.selectionSet || u.docChanged)) setCursor(cursorOf(u.state));
  };

  const makeState = (tab, doc) => createState(doc, extOf(tab.path), {
    wrap: wrapRef.current,
    onUpdate: (u) => live.current.onUpdate(tab, u),
    extraKeys: [{ key: 'Mod-Enter', run: () => live.current.runOrPreview() }],
  });

  // ---------------------------------------------------------------- tabs

  const persist = () => {
    ctx.prefs.set('tabs', S.tabs.map((t) => t.path));
    ctx.prefs.set('active', S.active?.path || null);
    ctx.remember(S.active ? { path: S.active.path } : {});
    ctx.setTitle(S.active ? nameOf(S.active.path) : '');
  };

  const activate = (tab, { focus = true, line, from, to } = {}) => {
    const v = view.current;
    if (!v) return;
    if (S.active !== tab) {
      if (S.active) {
        S.active.state = v.state;
        S.active.scroll = v.scrollSnapshot();
        if (S.active.dirty) save(S.active);
      }
      S.active = tab;
      if (tab) {
        v.setState(tab.state);
        v.dispatch({ effects: [wrapSlot.reconfigure(wrapExtension(wrapRef.current)), ...(tab.scroll ? [tab.scroll] : [])] });
        tab.state = v.state;
        setCursor(cursorOf(v.state));
      }
    }
    if (tab) {
      if (line) {
        const l = v.state.doc.line(Math.max(1, Math.min(line, v.state.doc.lines)));
        const anchor = Math.min(l.from + (from || 0), l.to);
        v.dispatch({ selection: { anchor, head: Math.min(l.from + (to ?? from ?? 0), l.to) }, effects: C.EditorView.scrollIntoView(anchor, { y: 'center' }) });
      }
      // On a touch screen focusing raises the keyboard, so it waits for a tap on the text.
      if (focus && !isTouch()) requestAnimationFrame(() => { if (ctx.window.isFocused()) view.current?.focus(); });
      followPreview(tab);
    }
    persist();
    redraw();
  };

  /** An open preview follows to another page or another project; it stays while that page's assets are edited. */
  const followPreview = (tab) => {
    const out = live.current.output;
    if (out?.mode !== 'preview' || !out.target) return;
    const isDocument = /\.(html?|md|markdown)$/i.test(tab.path);
    const index = `${parentOf(tab.path)}/index.html`;
    const want = isDocument ? tab.path : byPath.has(index) ? index : null;
    if (want && want !== out.target && (isDocument || projectOf(want) !== projectOf(out.target))) out.preview(want);
  };

  const expandTo = (path) => setOpen((old) => {
    const next = new Set(old);
    for (let p = parentOf(path); p.startsWith(ROOT + '/'); p = parentOf(p)) next.add(p);
    ctx.prefs.set('open', [...next]);
    return next;
  });

  const loadTab = (path) => {
    const existing = S.tabs.find((t) => t.path === path);
    if (existing) return Promise.resolve(existing);
    if (S.opening.has(path)) return S.opening.get(path);
    const job = (async () => {
      let info;
      try { info = await ctx.fs.stat(path); } catch (e) { ctx.toast(`${nameOf(path)} is no longer there.`); return null; }
      if (info.type === 'dir') return null;
      if (info.size > MAX_OPEN) { ctx.toast(`${info.name} is too large to edit here (${Math.round(info.size / 1024)} KB).`); return null; }
      const bytes = await ctx.fs.readBytes(path);
      if (bytes.subarray(0, 8000).includes(0)) {
        // Pictures, music and the like open in the app made for them.
        const viewer = ctx.openersFor(path).find((x) => x.id !== 'code');
        if (viewer) ctx.openApp(viewer.id, { path });
        else ctx.toast(`${info.name} is not a text file.`);
        return null;
      }
      if (!S.alive) return null;
      const tab = { id: info.id, path: info.path, modified: info.modified, dirty: false };
      tab.state = makeState(tab, new TextDecoder().decode(bytes));
      tab.savedText = tab.state.doc.toString();
      S.tabs.push(tab);
      return tab;
    })().catch((e) => { ctx.toast(`Could not open ${nameOf(path)}: ${e.message}`); return null; }).finally(() => S.opening.delete(path));
    S.opening.set(path, job);
    return job;
  };

  const openFile = async (path, opts) => {
    const tab = await loadTab(path);
    if (!tab || !S.alive) return null;
    if (tab.path.startsWith(ROOT + '/')) { expandTo(tab.path); setSelected(tab.path); }
    activate(tab, opts);
    if (narrow) setSideOpen(false);
    return tab;
  };

  const dropTab = (tab) => {
    clearTimeout(tab.timer);
    const i = S.tabs.indexOf(tab);
    if (i < 0) return;
    S.tabs.splice(i, 1);
    if (S.active === tab) {
      S.active = null;
      const next = S.tabs[Math.min(i, S.tabs.length - 1)];
      if (next) activate(next, { focus: false });
    }
    persist();
    redraw();
  };
  const closeTab = async (tab) => {
    await save(tab);
    if (tab.error && !(await ctx.confirm(`${nameOf(tab.path)} could not be saved. Close it and lose the latest changes?`, { title: 'Close without saving?', ok: 'Close', danger: true }))) return;
    dropTab(tab);
  };
  const closeOthers = async (keep) => { for (const t of S.tabs.filter((x) => x !== keep)) await closeTab(t); };
  const tabMenu = (e, tab) => ctx.contextMenu(e, [
    { label: 'Close', icon: 'x', onClick: () => closeTab(tab) },
    { label: 'Close others', onClick: () => closeOthers(tab), disabled: S.tabs.length < 2 },
    { label: 'Close all', onClick: () => closeOthers(null) },
    'separator',
    { label: 'Download', icon: 'download', onClick: () => downloadBlob(nameOf(tab.path), tab.state.doc.toString(), 'text/plain') },
    { label: 'Show in Files', icon: 'folder-open', onClick: () => ctx.openApp('files', { path: parentOf(tab.path), select: tab.path }) },
  ]);

  // ---------------------------------------------------------------- the file tree

  const kids = childrenByFolder(all || []);
  const rows = visibleRows(kids, open);
  const byPath = new Map((all || []).map((f) => [f.path, f]));
  const targetFolder = () => {
    const f = byPath.get(selected);
    if (f?.type === 'dir') return f.path;
    if (f && f.path.startsWith(ROOT + '/')) return parentOf(f.path);
    return S.active?.path.startsWith(ROOT + '/') ? parentOf(S.active.path) : ROOT;
  };

  const refresh = async () => {
    const list = await ctx.fs.all();
    if (!S.alive) return;
    setAll(list);
    const byId = new Map(list.map((f) => [f.id, f]));
    for (const tab of [...S.tabs]) {
      const f = byId.get(tab.id);
      if (!f) {
        if (!tab.dirty && !tab.saving) { dropTab(tab); ctx.toast(`${nameOf(tab.path)} was deleted, so its tab is closed.`); }
        continue;
      }
      if (f.path !== tab.path) relocate(tab, f.path);
      if (f.modified !== tab.modified && !tab.saving) {
        const saves = tab.saves;
        const text = (await ctx.fs.readText(f.path).catch(() => null))?.replace(/\r\n?/g, '\n');
        if (text == null || tab.saving || tab.saves !== saves) continue;
        tab.modified = f.modified;
        if (text === tab.savedText) continue;
        tab.savedText = text;
        if (!tab.dirty) replaceDoc(tab, text, RELOAD);
        else { tab.snapshotted = false; ctx.toast(`${f.name} changed elsewhere. Your text will be saved over it; History keeps the other copy.`); }
      }
    }
    redraw();
  };

  const replaceDoc = (tab, text, userEvent) => {
    // A reload from disk is not something to undo back over.
    const spec = { changes: { from: 0, to: tab.state.doc.length, insert: text }, userEvent, annotations: userEvent === RELOAD ? C.Transaction.addToHistory.of(false) : [] };
    if (S.active === tab) {
      const head = Math.min(view.current.state.selection.main.head, text.length);
      view.current.dispatch({ ...spec, selection: { anchor: head } });
    } else {
      const tr = tab.state.update(spec);
      tab.state = tr.state;
      if (userEvent !== RELOAD) { tab.dirty = true; clearTimeout(tab.timer); tab.timer = setTimeout(() => save(tab), 300); redraw(); }
      live.current.output?.changed(tab.path);
    }
  };

  const relocate = (tab, path) => {
    const before = extOf(tab.path);
    live.current.output?.moved(tab.path, path);
    tab.path = path;
    if (extOf(path) !== before) {
      tab.state = makeState(tab, tab.state.doc.toString());
      if (S.active === tab) view.current.setState(tab.state);
    }
    persist();
  };

  const askName = async (title, folder, placeholder) => {
    const raw = await ctx.prompt(`In ${folder}`, { title, ok: 'Create', placeholder });
    const name = raw?.trim().replace(/^\/+|\/+$/g, '');
    if (name?.split('/').some((part) => part === '.' || part === '..' || !part)) { ctx.toast('That is not a valid name.'); return null; }
    return name || null;
  };
  const newFile = async (folder = targetFolder()) => {
    const name = await askName('New file', folder, 'script.js');
    if (!name) return;
    const path = `${folder}/${name}`;
    try {
      await ctx.fs.write(path, '', { overwrite: false });
      await refresh();
      await openFile(path);
    } catch (e) { ctx.toast(e.message); }
  };
  const newFolder = async (folder = targetFolder()) => {
    const name = await askName('New folder', folder, 'my-project');
    if (!name) return;
    const path = `${folder}/${name}`;
    try {
      await ctx.fs.mkdir(path, { exclusive: true });
      expandTo(path + '/x');
      setSelected(path);
      setSide('files');
      setSideOpen(true);
      await refresh();
    } catch (e) { ctx.toast(e.message); }
  };
  /** Moves or renames a file or folder; open tabs and unfolded folders follow. */
  const moveTo = async (from, to) => {
    if (byPath.has(to)) { ctx.toast(`${nameOf(to)} already exists in that folder.`); return; }
    try {
      await saveUnder(from);
      await ctx.fs.move(from, to);
      for (const tab of S.tabs) if (tab.path === from || tab.path.startsWith(from + '/')) relocate(tab, to + tab.path.slice(from.length));
      setOpen((old) => new Set([...old].map((p) => (p === from || p.startsWith(from + '/') ? to + p.slice(from.length) : p))));
      setSelected(to);
      expandTo(to);
      await refresh();
    } catch (e) { ctx.toast(e.message); }
  };
  const dropFolder = (e) => {
    const f = byPath.get(e.target.closest('[data-path]')?.dataset.path);
    return !f ? ROOT : f.type === 'dir' ? f.path : parentOf(f.path);
  };
  const accepts = (e) => e.dataTransfer.types.includes('text/x-code-path') || e.dataTransfer.types.includes('Files');
  const onDragOver = (e) => {
    if (!accepts(e)) return;
    e.preventDefault();
    const folder = dropFolder(e);
    for (const row of e.currentTarget.querySelectorAll('[data-path]')) row.classList.toggle('drop', row.dataset.path === folder);
  };
  const endDrag = (e) => { for (const row of e.currentTarget.querySelectorAll('.drop')) row.classList.remove('drop'); };
  const onDrop = async (e) => {
    if (!accepts(e)) return;
    e.preventDefault();
    e.stopPropagation();
    endDrag(e);
    const folder = dropFolder(e);
    const from = e.dataTransfer.getData('text/x-code-path');
    if (from) {
      if (folder.startsWith(from + '/')) ctx.toast('A folder cannot be moved into itself.');
      else if (parentOf(from) !== folder && folder !== from) await moveTo(from, `${folder}/${nameOf(from)}`);
      return;
    }
    for (const file of [...e.dataTransfer.files]) {
      if (file.size > MAX_OPEN) ctx.toast(`${file.name} is too large for Code; add it with Files.`);
      else await ctx.fs.write(`${folder}/${file.name}`, file, { overwrite: false }).catch((x) => ctx.toast(x.message));
    }
    expandTo(folder + '/x');
    await refresh();
  };
  const goToFile = async () => {
    const paths = [...new Set([...(all || []).filter((f) => f.type === 'file' && f.path.startsWith(ROOT + '/')).map((f) => f.path), ...S.tabs.map((t) => t.path)])];
    const path = await quickOpen(ctx, paths);
    if (path) await openFile(path);
  };

  const rename = async (f) => {
    const name = (await ctx.prompt('New name', { title: `Rename ${f.name}`, value: f.name, ok: 'Rename' }))?.trim();
    if (!name || name === f.name) return;
    if (name.includes('/')) { ctx.toast('A name cannot contain “/”.'); return; }
    await moveTo(f.path, `${parentOf(f.path)}/${name}`);
  };
  const remove = async (f) => {
    const what = f.type === 'dir' ? `the folder “${f.name}” and everything in it` : `“${f.name}”`;
    if (!(await ctx.confirm(`Move ${what} to the Trash?`, { title: 'Delete', ok: 'Delete', danger: true }))) return;
    try {
      await saveUnder(f.path);
      const info = await ctx.fs.trash(f.path);
      for (const tab of S.tabs.filter((t) => t.path === f.path || t.path.startsWith(f.path + '/'))) { tab.gone = true; dropTab(tab); }
      setSelected(parentOf(f.path));
      await refresh();
      ctx.toast(`Moved ${f.name} to the Trash`, { action: 'Undo', onAction: () => ctx.fs.restore(info.id).then(refresh).catch((e) => ctx.toast(e.message)) });
    } catch (e) { ctx.toast(e.message); }
  };
  const duplicate = async (f) => {
    try {
      await saveUnder(f.path);
      const copy = await ctx.fs.copy(f.path, parentOf(f.path));
      setSelected(copy.path);
      await refresh();
    } catch (e) { ctx.toast(e.message); }
  };
  const treeMenu = (e, f) => {
    const folder = !f ? ROOT : f.type === 'dir' ? f.path : parentOf(f.path);
    if (f) setSelected(f.path);
    ctx.contextMenu(e, [
      { label: 'New file', icon: 'file-plus', onClick: () => newFile(folder) },
      { label: 'New folder', icon: 'folder-plus', onClick: () => newFolder(folder) },
      f && 'separator',
      f && { label: 'Rename', icon: 'pencil', hint: 'F2', onClick: () => rename(f) },
      f && { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(f) },
      f?.type === 'file' && { label: 'Download', icon: 'download', onClick: () => ctx.fs.readBlob(f.path).then((b) => downloadBlob(f.name, b)) },
      f && { label: 'Show in Files', icon: 'folder-open', onClick: () => ctx.openApp('files', { path: parentOf(f.path), select: f.path }) },
      f && { label: 'Delete', icon: 'trash-2', hint: 'Del', danger: true, onClick: () => remove(f) },
    ]);
  };
  // As in other editors, a click leaves the keyboard in the tree (arrows, F2, Del), so that Del cannot eat
  // text by surprise. Enter and double-click move on to typing, as does a click that closes a narrow sidebar.
  const treeClick = (f, e) => {
    setSelected(f.path);
    if (f.type === 'dir') toggle(f.path);
    else openFile(f.path, { focus: narrow || e.detail !== 1 });
  };
  const toggle = (path) => setOpen((old) => {
    const next = new Set(old);
    if (!next.delete(path)) next.add(path);
    ctx.prefs.set('open', [...next]);
    return next;
  });

  const fromTemplate = async () => {
    const made = await chooseTemplate(ctx);
    if (!made) return;
    await refresh();
    setOpen((old) => new Set([...old, made.folder]));
    setSide('files');
    await openFile(made.main);
    if (made.show === 'preview') live.current.output.preview(made.main);
    else if (made.show === 'run') live.current.output.run(made.main);
    else live.current.output.close();
  };

  // ---------------------------------------------------------------- commands

  const command = (fn) => () => { const v = view.current; if (!v || !S.active) return; fn(v); if (!isTouch() && !v.dom.contains(document.activeElement)) v.focus(); };
  const format = () => {
    const tab = S.active;
    const v = view.current;
    if (!tab) return;
    const text = v.state.doc.toString();
    if (extOf(tab.path) === '.json') {
      try {
        const pretty = prettyJson(text);
        if (pretty !== text) v.dispatch({ changes: { from: 0, to: text.length, insert: pretty }, userEvent: 'format' });
        ctx.toast('Valid JSON, formatted');
      } catch (e) {
        const line = syntaxErrorLine(v.state);
        if (line) activate(tab, { line });
        ctx.toast(`Not valid JSON${line ? ` (line ${line})` : ''}: ${e.message}`);
      }
    } else {
      const changes = C.indentRange(v.state, 0, v.state.doc.length);
      if (!changes.empty) v.dispatch({ changes, userEvent: 'format' });
      ctx.toast(changes.empty ? 'Indentation already looks right' : 'Re-indented');
      if (!isTouch()) v.focus();
    }
  };

  const run = () => {
    const tab = S.active;
    if (!tab || !isScript(tab.path)) return;
    output.run(tab.path, syntaxErrorLine(tab.state));
  };
  const previewTarget = () => {
    const tab = S.active;
    if (!tab) return null;
    if (isPage(tab.path) || isMarkdown(tab.path)) return tab.path;
    const folder = parentOf(tab.path);
    return byPath.has(`${folder}/index.html`) ? `${folder}/index.html` : null;
  };
  const preview = () => {
    const target = previewTarget();
    if (output.mode === 'preview' && (!target || target === output.target)) { output.close(); return; }
    if (target) output.preview(target);
  };
  const runOrPreview = () => {
    if (S.active && isScript(S.active.path)) run();
    else if (previewTarget()) output.preview(previewTarget());
    else return false; // nothing to run: Ctrl+Enter stays an editor key
    return true;
  };

  const history = async () => {
    const tab = S.active;
    if (!tab) return;
    await save(tab);
    const restored = await showHistory(ctx, { path: tab.path, current: tab.state.doc.toString() });
    if (restored) await refresh();
    if (!isTouch()) view.current?.focus();
  };

  const optionsMenu = (e) => ctx.contextMenu(e, [
    { label: 'Word wrap', checked: wrap, onClick: () => setWrap(!wrap) },
    { label: 'Larger text', icon: 'zoom-in', onClick: () => setSize(Math.min(24, size + 1)) },
    { label: 'Smaller text', icon: 'zoom-out', onClick: () => setSize(Math.max(10, size - 1)) },
    'separator',
    { label: 'Fold all', icon: 'chevron-right', onClick: command(C.foldAll), disabled: !active },
    { label: 'Unfold all', icon: 'chevron-down', onClick: command(C.unfoldAll), disabled: !active },
    { label: 'Add cursor above', hint: 'Ctrl+Alt+↑', onClick: command(C.addCursorAbove), disabled: !active },
    { label: 'Add cursor below', hint: 'Ctrl+Alt+↓', onClick: command(C.addCursorBelow), disabled: !active },
    { label: 'Select next match', hint: 'Ctrl+D', onClick: command(C.selectNextOccurrence), disabled: !active },
    'separator',
    { label: 'Download file', icon: 'download', disabled: !active, onClick: () => downloadBlob(nameOf(active.path), active.state.doc.toString(), 'text/plain') },
  ]);

  const searchFiles = () => { setSide('search'); setSideOpen(true); setSearchTick((n) => n + 1); };

  live.current = { onUpdate, output, runOrPreview, openFile };

  // ---------------------------------------------------------------- life cycle

  useLayoutEffect(() => {
    view.current = new C.EditorView({ parent: host.current });
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(rootRef.current);
    return () => { observer.disconnect(); view.current.destroy(); view.current = null; };
  }, []);

  useEffect(() => {
    let timer = null;
    const soon = () => { clearTimeout(timer); timer = setTimeout(() => live.current.refresh(), 120); };
    const offFs = ctx.fs.subscribe(soon);
    const offArgs = ctx.onArgs((a) => a?.path && live.current.openPath(a.path));
    const offClose = ctx.onClose(async () => { await live.current.saveAll(); return true; });
    const flushNow = () => {
      for (const tab of S.tabs) if (tab.dirty && !tab.gone) ctx.fs.write(tab.path, tab.state.doc.toString()).catch(() => {});
    };
    addEventListener('pagehide', flushNow);
    (async () => {
      await live.current.refresh();
      const saved = ctx.prefs.get('tabs', []);
      const last = ctx.args?.path || ctx.prefs.get('active', null);
      for (const path of saved) {
        if (await ctx.fs.exists(path).catch(() => false)) await loadTab(path);
      }
      if (!S.alive) return;
      redraw();
      if (last) await live.current.openPath(last);
      else if (S.tabs[0]) activate(S.tabs[0], { focus: false });
    })().catch((e) => ctx.toast(e.message));
    return () => {
      S.alive = false;
      clearTimeout(timer);
      offFs(); offArgs(); offClose();
      removeEventListener('pagehide', flushNow);
      flushNow();
      for (const tab of S.tabs) clearTimeout(tab.timer);
    };
  }, []);

  live.current.refresh = refresh;
  live.current.saveAll = saveAll;
  live.current.openPath = async (path) => {
    const info = await ctx.fs.stat(path).catch(() => null);
    if (info?.type === 'dir') { setSelected(path); setOpen((old) => new Set([...old, path])); expandTo(path); return; }
    await openFile(path);
  };

  useEffect(() => {
    ctx.shortcut('ctrl+s', () => { saveNow(); });
    ctx.shortcut('ctrl+shift+f', () => { searchFiles(); });
    ctx.shortcut('ctrl+p', () => { goToFile(); });
  });

  useEffect(() => {
    const v = view.current;
    if (v && S.active) v.dispatch({ effects: wrapSlot.reconfigure(wrapExtension(wrap)) });
  }, [wrap]);
  useEffect(() => { view.current?.requestMeasure(); }, [size]);
  useLayoutEffect(() => { rootRef.current?.querySelector('.code-tab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }, [active?.path]);

  // ---------------------------------------------------------------- screen

  const unsaved = new Set(S.tabs.filter((t) => t.dirty).map((t) => t.path));
  const ext = active ? extOf(active.path) : '';
  const stacked = width - (showSide && !narrow ? 220 : 0) < 620;
  const names = S.tabs.map((t) => nameOf(t.path));
  const status = !active ? '' : active.error ? 'Not saved' : active.saving ? 'Saving…' : active.dirty ? 'Unsaved changes' : 'Saved';

  const startSplit = (e) => {
    e.preventDefault();
    const box = e.currentTarget.parentElement.getBoundingClientRect();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const share = stacked ? (box.bottom - ev.clientY) / box.height : (box.right - ev.clientX) / box.width;
      setSplit(Math.max(0.18, Math.min(0.82, share)));
    };
    const up = () => { handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', up);
  };

  return html`<div class=${cls('app code', narrow && 'narrow')} ref=${rootRef} style=${`--code-size:${size}px`}>
    <div class="toolbar code-toolbar" onMouseDown=${(e) => isTouch() && e.target.closest('button') && e.preventDefault()}>
      <${IconButton} icon="panel-left" title="Show or hide the sidebar" active=${showSide} onClick=${() => setSideOpen(!showSide)} />
      <${IconButton} icon="file-plus" title="New file" onClick=${() => newFile()} />
      <${IconButton} icon="folder-plus" title="New folder" onClick=${() => newFolder()} />
      <${Button} icon="sparkles" variant="ghost" small title="New project from a starter template" onClick=${fromTemplate}>Templates<//>
      <span class="sep"></span>
      <${IconButton} icon="save" title="Save (Ctrl+S)" disabled=${!active} onClick=${saveNow} />
      <${IconButton} icon="undo-2" title="Undo" disabled=${!active} onClick=${command(C.undo)} />
      <${IconButton} icon="redo-2" title="Redo" disabled=${!active} onClick=${command(C.redo)} />
      <span class="sep"></span>
      ${active && isScript(active.path) && html`<${Button} class="code-go" icon="play" variant="primary" small title="Run this JavaScript (Ctrl+Enter)" onClick=${run}>Run<//>`}
      ${output.running && html`<${Button} class="code-go" icon="square" variant="danger" small title="Stop the running program" onClick=${output.stop}>Stop<//>`}
      ${(previewTarget() || output.mode === 'preview') && html`<${Button} class="code-go" icon="eye" small title="Show or hide the live preview" active=${output.mode === 'preview'} onClick=${preview}>Preview<//>`}
      ${active && ext !== '.py' && html`<${Button} icon="wand-2" variant="ghost" small title=${ext === '.json' ? 'Check and format this JSON' : 'Re-indent the whole file'} onClick=${format}>${ext === '.json' ? 'Format JSON' : 'Indent'}<//>`}
      <span class="spacer"></span>
      <${IconButton} icon="compass" title="Go to file (Ctrl+P)" onClick=${goToFile} />
      <${IconButton} icon="search" title="Find and replace (Ctrl+F)" disabled=${!active} onClick=${command(C.openSearchPanel)} />
      <${IconButton} icon="list-ordered" title="Go to line (Ctrl+G)" disabled=${!active} onClick=${() => active && C.gotoLine(view.current)} />
      <${IconButton} icon="hash" title="Comment or uncomment (Ctrl+/)" disabled=${!active || ext === '.json'} onClick=${command(C.toggleComment)} />
      <${IconButton} icon="history" title="File history" disabled=${!active} onClick=${history} />
      <${IconButton} icon="more-horizontal" title="Editor options" onClick=${optionsMenu} />
    </div>
    <div class="app-row">
      ${showSide && html`<aside class="code-side">
        <div class="code-sidetop"><${Segmented} value=${side} onChange=${(v) => (v === 'search' ? searchFiles() : setSide(v))} options=${[{ value: 'files', label: 'Files', icon: 'folder' }, { value: 'search', label: 'Search', icon: 'search', title: 'Search in all files (Ctrl+Shift+F)' }]} /></div>
        ${side === 'files' ? html`<div class="code-files" onDragOver=${onDragOver} onDragLeave=${(e) => !e.currentTarget.contains(e.relatedTarget) && endDrag(e)} onDrop=${onDrop} onDragEnd=${endDrag} onContextMenu=${(e) => !e.target.closest('[data-path]') && treeMenu(e, null)}
            onClick=${(e) => e.target === e.currentTarget && setSelected(null)}>
          <div class="code-rootname"><${Icon} name="folder" size=${13} /> Projects</div>
          ${all && !rows.length && html`<div class="code-hint">No files yet. Start with a template, or make a file.
            <${Button} small icon="sparkles" onClick=${fromTemplate}>Start a project<//></div>`}
          <${Tree} rows=${rows} open=${open} selected=${selected} active=${active?.path} unsaved=${unsaved}
            onClick=${treeClick} onToggle=${toggle} onMenu=${treeMenu} onRename=${rename} onDelete=${remove} />
        </div>` : html`<${SearchPanel} ctx=${ctx} files=${all || NO_FILES} tick=${searchTick}
            textOf=${(path) => S.tabs.find((t) => t.path === path)?.state.doc.toString()}
            onOpen=${(path, line, from, to) => openFile(path, { line, from, to })}
            onReplace=${async (path, text) => {
              const tab = S.tabs.find((t) => t.path === path);
              if (tab) { replaceDoc(tab, text, 'replace.all'); await save(tab, { snapshot: true }); }
              else await ctx.fs.write(path, text, { snapshot: true });
            }} />`}
      </aside>`}
      <div class="code-main">
        ${S.tabs.length > 0 && html`<div class="code-tabs" role="tablist" aria-label="Open files">
          ${S.tabs.map((tab) => {
            const name = nameOf(tab.path);
            const twin = names.filter((n) => n === name).length > 1;
            return html`<div key=${tab.id} class=${cls('code-tab', tab === active && 'active', tab.dirty && 'dirty')} role="tab" tabindex="0" aria-selected=${tab === active} title=${tab.path}
              onClick=${() => activate(tab)} onMouseDown=${(e) => e.button === 1 && e.preventDefault()} onMouseUp=${(e) => e.button === 1 && e.preventDefault()} onAuxClick=${(e) => e.button === 1 && closeTab(tab)}
              onKeyDown=${(e) => (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget && (e.preventDefault(), activate(tab))}
              onContextMenu=${(e) => tabMenu(e, tab)}>
              <${Icon} name=${iconFor(tab.path)} size=${13} /><span class="ellipsis">${name}</span>
              ${twin && html`<span class="code-tabdir">${nameOf(parentOf(tab.path))}</span>`}
              <button type="button" class="code-tabclose" title=${`Close ${name}`} aria-label=${`Close ${name}`} onClick=${(e) => { e.stopPropagation(); closeTab(tab); }}>
                ${tab.dirty && html`<span class="code-dot" title="Unsaved changes"></span>`}<${Icon} name="x" size=${13} /></button>
            </div>`;
          })}
        </div>`}
        <div class=${cls('code-work', stacked && 'stacked')}>
          <div class="code-editorbox">
            <div class=${cls('code-editor', !active && 'hidden')} ref=${host}></div>
            ${!active && html`<${EmptyState} icon="code" title="No file open" hint=${narrow && isTouch() ? 'Open the file list at the top left, or start from a template.' : 'Pick a file on the left, or start from a template.'}>
              <div class="row wrap"><${Button} icon="file-plus" onClick=${() => newFile()}>New file<//>
              <${Button} icon="sparkles" variant="primary" onClick=${fromTemplate}>Start a project<//></div><//>`}
          </div>
          ${output.mode && html`<div class="code-split" role="separator" aria-label="Resize the output" onPointerDown=${startSplit}></div>
            <div class="code-out" style=${`flex-basis:${Math.round(split * 100)}%`}><${OutputPanel} output=${output} /></div>`}
        </div>
      </div>
    </div>
    <div class="statusbar code-status">
      ${active ? html`<span class="ellipsis grow code-path">${active.path}</span>
        <button type="button" class="code-stat" title="Go to line" onClick=${() => C.gotoLine(view.current)}>Ln ${cursor.line}, Col ${cursor.col}</button>
        ${cursor.cursors > 1 ? html`<span>${cursor.cursors} cursors</span>` : cursor.selected > 0 && html`<span>${cursor.selected} selected</span>`}
        <span>${languageName(ext)}</span>` : html`<span class="grow">${S.tabs.length ? '' : 'Files save themselves as you type'}</span>`}
      <button type="button" class="code-stat" title="Turn word wrap on or off" aria-pressed=${wrap} onClick=${() => setWrap(!wrap)}>Wrap ${wrap ? 'on' : 'off'}</button>
      <span class="code-size"><button type="button" class="code-stat" title="Smaller text" aria-label="Smaller text" onClick=${() => setSize(Math.max(10, size - 1))}>A−</button>
        <span>${size}px</span><button type="button" class="code-stat" title="Larger text" aria-label="Larger text" onClick=${() => setSize(Math.min(24, size + 1))}>A+</button></span>
      ${status && html`<span class="code-save" aria-live="polite">${status}</span>`}
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-code')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-code', rel: 'stylesheet', href: '/apps/code/style.css' }));
  render(html`<${Code} ctx=${ctx} />`, el);
  return () => render(null, el);
}
