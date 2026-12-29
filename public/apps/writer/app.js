// Writer: rich-text documents kept as sanitised HTML in .page files.
import { html, render, useState, useEffect, useRef, useLayoutEffect, useAutosave, usePref, Button, IconButton, Icon, cls, fmt, downloadBlob } from '@os/ui';
import { createEditor } from './editor.js';
import { loadDocument, wrapDocument, plainText, stats, toMarkdown, toHtmlFile, importHtml, safeUrl, DEFAULT_META, PRINT_CSS } from './doc.js';
import { TEMPLATES } from './templates.js';
import { FormatBar, AlignButton, FONTS } from './toolbar.js';
import { FindBar } from './find.js';
import { StartScreen, Outline, History, LinkForm, TableForm, stem } from './panels.js';
import { isPhone } from '/core/device.js';

const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml' };
const IMPORTS = ['.md', '.markdown', '.txt', '.html', '.htm'];
const fontStack = (name) => FONTS[name] || FONTS.Figtree;

/** Pictures are embedded in the document, so large photos are scaled down first. */
async function toDataUrl(blob) {
  const read = (b) => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(r.result); r.onerror = () => reject(r.error); r.readAsDataURL(b); });
  if (/svg|gif/.test(blob.type)) return read(blob);
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  if (scale === 1 && blob.size < 700_000) return read(blob);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL(blob.type === 'image/png' ? 'image/png' : 'image/jpeg', 0.85);
}

function pickLocal(accept, onFile) {
  const input = Object.assign(document.createElement('input'), { type: 'file', accept, className: 'writer-upload', hidden: true });
  input.onchange = () => { const f = input.files[0]; input.remove(); if (f) onFile(f); };
  input.oncancel = () => input.remove();
  document.querySelectorAll('.writer-upload').forEach((n) => n.remove());
  document.body.append(input);
  input.click();
}

function Writer({ ctx }) {
  const [doc, setDoc] = useState(null); // {path}
  const [meta, setMetaState] = useState(DEFAULT_META);
  const [ui, setUi] = useState({});
  const [tick, setTick] = useState(0);
  const [counts, setCounts] = useState({ words: 0, chars: 0, charsNoSpaces: 0 });
  const [headings, setHeadings] = useState([]);
  const [outlineOn, setOutline] = usePref(ctx, 'outline', false);
  const [historyOn, setHistory] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [find, setFind] = useState(0); // 0 closed, otherwise a counter that refocuses the field
  const [picked, setPicked] = useState(null); // the clicked picture or link
  const [preview, setPreview] = useState(null); // {v, nodes, at}
  const [gone, setGone] = useState(false);
  const [versionTick, setVersionTick] = useState(0);
  const [title, setTitle] = useState('');
  const phone = isPhone(); // a short top bar: the rest of its buttons move into the More menu

  const pageHost = useRef();
  const previewHost = useRef();
  const canvas = useRef();
  const edRef = useRef(null);
  const docRef = useRef(null);
  const metaRef = useRef(meta);
  const lastSaved = useRef('');
  const onDisk = useRef(''); // the file's text as last read or written, to tell outside changes from our own
  const keepNext = useRef(false);
  const handlers = useRef({});
  const opening = useRef(Promise.resolve());
  const ed = edRef.current;

  // ---------------------------------------------------------------- saving

  const save = async () => {
    const d = docRef.current;
    if (!d || d.gone) return;
    const text = wrapDocument(edRef.current.el.innerHTML, metaRef.current);
    if (text === lastSaved.current) return;
    const before = lastSaved.current;
    const snapshot = keepNext.current;
    lastSaved.current = text;
    onDisk.current = text;
    keepNext.current = false;
    try {
      const info = await ctx.fs.write(d.path, text, { snapshot });
      d.id = info.id;
      setVersionTick((t) => t + 1);
    } catch (e) {
      lastSaved.current = before;
      keepNext.current = snapshot;
      setTimeout(() => docRef.current === d && saver.queue(Date.now()), 5000);
      throw e;
    }
  };
  const saver = useAutosave(ctx, save, 700);
  const touched = () => { if (docRef.current) { saver.queue(Date.now()); setTick((t) => t + 1); } };

  function applyMeta(next) {
    metaRef.current = next;
    setMetaState(next);
    const el = edRef.current.el;
    el.style.setProperty('--doc-font', fontStack(next.font));
    el.style.setProperty('--doc-size', next.size + 'pt');
    el.style.fontSize = next.size + 'pt';
  }

  // ---------------------------------------------------------------- documents

  function remember(info) {
    const list = ctx.prefs.get('recent', []).filter((r) => r.id !== info.id && r.path !== info.path);
    ctx.prefs.set('recent', [{ id: info.id, path: info.path, at: Date.now() }, ...list].slice(0, 20));
  }

  function show(info) {
    docRef.current = { path: info.path, id: info.id };
    setDoc({ path: info.path });
    setTitle(stem(info.path));
    setGone(false);
    ctx.setTitle(stem(info.path));
    ctx.remember({ path: info.path });
    remember(info);
  }

  async function load(path) {
    if (docRef.current?.path === path && !docRef.current.gone) return;
    await saver.flush();
    let info;
    let text;
    try {
      info = await ctx.fs.stat(path);
      text = await ctx.fs.readText(path);
    } catch (e) {
      ctx.toast(`Could not open “${stem(path)}”: ${e.message}`);
      return;
    }
    const { meta: m, nodes } = loadDocument(text);
    docRef.current = null;
    edRef.current.load(nodes);
    applyMeta(m);
    lastSaved.current = wrapDocument(edRef.current.el.innerHTML, m);
    onDisk.current = text;
    keepNext.current = true; // the first change of this sitting keeps the text as it was opened
    setPreview(null);
    setPicked(null);
    show(info);
    canvas.current.scrollTop = 0;
    setTick((t) => t + 1);
  }
  // One document change at a time, so two quick clicks cannot mix files up.
  const open = (path) => (opening.current = opening.current.then(() => load(path)).catch((e) => ctx.toast(e.message)));

  async function bringBack() {
    const d = docRef.current;
    try {
      await ctx.fs.restore(d.id);
    } catch {
      // Deleted for good: write what is on screen back to the same place.
      try { d.id = (await ctx.fs.write(d.path, wrapDocument(edRef.current.el.innerHTML, metaRef.current))).id; } catch (e) { ctx.toast('Could not save: ' + e.message); return; }
    }
    d.gone = false;
    setGone(false);
    lastSaved.current = '';
    touched();
    edRef.current.focus();
  }

  async function home() {
    await saver.flush();
    docRef.current = null;
    setDoc(null);
    setPreview(null);
    setFind(0);
    setPicked(null);
    setFocus(false);
    ctx.setTitle('');
    ctx.remember({});
  }

  async function freePath(base) {
    const folder = '/Documents';
    for (let i = 1; ; i++) {
      const path = `${folder}/${base}${i > 1 ? ' ' + i : ''}.page`;
      if (!(await ctx.fs.exists(path))) return path;
    }
  }

  async function createFile(base, body, m) {
    await saver.flush();
    const path = await freePath(base);
    await ctx.fs.write(path, wrapDocument(body, m), { overwrite: false });
    await open(path);
    setTimeout(() => edRef.current.caretStart(), 30);
    return path;
  }
  const create = (t) => createFile(t.file, t.html(ctx.user), { ...DEFAULT_META, font: t.font || DEFAULT_META.font, size: t.size || DEFAULT_META.size }).catch((e) => ctx.toast(e.message));

  const browse = async () => {
    const path = await ctx.pickFile({ extensions: ['.page'], folder: docRef.current ? ctx.paths.dirname(docRef.current.path) : '/Documents' });
    if (path) open(path);
  };

  async function rename() {
    const d = docRef.current;
    if (!d) return;
    const name = title.trim().replace(/[/\\]/g, '-').replace(/\.page$/i, '');
    if (!name || name === stem(d.path)) { setTitle(stem(d.path)); return; }
    const to = ctx.paths.join(ctx.paths.dirname(d.path), name + '.page');
    try {
      await saver.flush();
      if (await ctx.fs.exists(to)) throw new Error(`“${name}” already exists in this folder.`);
      await ctx.fs.move(d.path, to);
      show(await ctx.fs.stat(to));
    } catch (e) {
      ctx.toast(e.message);
      setTitle(stem(d.path));
    }
  }

  async function saveAs() {
    const d = docRef.current;
    const path = await ctx.saveFile({ defaultName: stem(d.path) + ' copy.page', extensions: ['.page'], folder: ctx.paths.dirname(d.path) });
    if (!path) return;
    if (path === d.path) { await saver.flush(); return; }
    try {
      await saver.flush();
      const text = wrapDocument(edRef.current.el.innerHTML, metaRef.current);
      const info = await ctx.fs.write(path, text, { snapshot: true });
      lastSaved.current = onDisk.current = text;
      show(info); // the same words, so the caret and undo history stay where they were
      setPreview(null);
      setTimeout(() => edRef.current.focus());
      ctx.toast(`Now editing “${stem(path)}”`);
    } catch (e) { ctx.toast('Could not save: ' + e.message); }
  }

  // ---------------------------------------------------------------- import, export, print

  async function importText(name, text) {
    try {
      const { meta: m, nodes } = loadDocument(importHtml(name, text));
      const holder = document.createElement('div');
      holder.append(...nodes);
      const path = await createFile(name.replace(/\.[^.]+$/, '') || 'Imported', holder.innerHTML, m);
      ctx.toast(`Imported ${name} as “${stem(path)}”`);
    } catch (e) { ctx.toast(`Could not import ${name}: ${e.message}`); }
  }
  const importLocal = () => pickLocal(IMPORTS.join(','), async (f) => {
    if (!IMPORTS.includes(ctx.paths.extname(f.name))) { ctx.toast('Writer imports .md, .txt and .html files.'); return; }
    importText(f.name, await f.text());
  });
  async function importFromFiles() {
    const path = await ctx.pickFile({ extensions: IMPORTS, folder: '/Documents' });
    if (path) importText(ctx.paths.basename(path), await ctx.fs.readText(path));
  }
  const importMenu = (e) => ctx.contextMenu(e, [
    { label: 'Import from this computer…', icon: 'upload', hint: '.md .txt .html', onClick: importLocal },
    { label: 'Import from Files…', icon: 'folder-open', onClick: importFromFiles },
  ]);

  const exportData = (ext) => {
    const el = edRef.current.el;
    const name = stem(docRef.current.path);
    if (ext === '.html') return [toHtmlFile(name, el, metaRef.current, fontStack(metaRef.current.font)), 'text/html'];
    if (ext === '.md') return [toMarkdown(el), 'text/markdown'];
    return [plainText(el), 'text/plain'];
  };
  const download = (ext) => {
    const [data, type] = exportData(ext);
    downloadBlob(stem(docRef.current.path) + ext, data, type + ';charset=utf-8');
  };
  async function exportToFiles() {
    const path = await ctx.saveFile({ defaultName: stem(docRef.current.path) + '.md', extensions: ['.md', '.html', '.txt'], folder: '/Documents' });
    if (!path) return;
    try {
      await ctx.fs.write(path, exportData(ctx.paths.extname(path))[0], { snapshot: true });
      ctx.toast(`Saved ${ctx.paths.basename(path)}`, { action: 'Show in Files', onAction: () => ctx.openApp('files', { path: ctx.paths.dirname(path), select: path }) });
    } catch (e) { ctx.toast('Could not save: ' + e.message); }
  }

  function print() {
    if (!docRef.current) return;
    document.querySelectorAll('.writer-print-root').forEach((n) => n.remove());
    const root = document.createElement('div');
    root.className = 'writer-print-root';
    root.innerHTML = `<style>${PRINT_CSS}</style><div class="w-print" style="--ff:${fontStack(metaRef.current.font)};--pt:${Number(metaRef.current.size)}pt">${edRef.current.el.innerHTML}</div>`;
    document.body.append(root);
    document.body.classList.add('writer-printing');
    addEventListener('afterprint', () => { root.remove(); document.body.classList.remove('writer-printing'); }, { once: true });
    window.print();
  }

  // ---------------------------------------------------------------- inserting

  async function addImage(blob, name) {
    try {
      const url = await toDataUrl(blob);
      edRef.current.insertImage(url, name.replace(/\.[^.]+$/, ''));
    } catch { ctx.toast(`${name} could not be read as a picture.`); }
  }
  const imageMenu = (e) => ctx.contextMenu(e, [
    { label: 'Picture from Files…', icon: 'folder-open', onClick: async () => {
      const mark = edRef.current.bookmark();
      const path = await ctx.pickFile({ extensions: Object.keys(IMAGE_TYPES), folder: '/Pictures' });
      edRef.current.goTo(mark);
      if (!path) return;
      const bytes = await ctx.fs.readBytes(path);
      addImage(new Blob([bytes], { type: IMAGE_TYPES[ctx.paths.extname(path)] }), ctx.paths.basename(path));
    } },
    { label: 'Upload from this computer…', icon: 'upload', onClick: () => pickLocal('image/*', (f) => addImage(f, f.name)) },
  ]);

  async function linkDialog() {
    const a = edRef.current.currentLink();
    const start = { text: a ? a.textContent : edRef.current.selectionText(), url: a?.getAttribute('href') || '' };
    const mark = edRef.current.bookmark();
    const result = await ctx.modal(({ close }) => html`<${LinkForm} start=${start} close=${close} />`);
    edRef.current.goTo(mark);
    if (!result) return;
    const url = safeUrl(result.url);
    if (!url) { ctx.toast('That address cannot be linked. Use a web or email address.'); return; }
    edRef.current.setLink(url, result.text);
    setPicked(null);
  }
  async function tableDialog() {
    const mark = edRef.current.bookmark();
    const size = await ctx.modal(({ close }) => html`<${TableForm} close=${close} />`);
    edRef.current.goTo(mark);
    if (size) edRef.current.insertTable(size.rows, size.cols);
  }

  async function setGoal() {
    const mark = edRef.current.bookmark();
    const value = await ctx.prompt('Words you are aiming for (0 removes the goal)', { title: 'Word goal', value: String(metaRef.current.goal || 500), ok: 'Set goal' });
    edRef.current.goTo(mark);
    if (value === null) return;
    applyMeta({ ...metaRef.current, goal: Math.max(0, Math.round(Number(value) || 0)) });
    touched();
  }

  function setDocumentStyle(patch) {
    applyMeta({ ...metaRef.current, ...patch });
    touched();
  }

  // ---------------------------------------------------------------- versions

  async function showVersion(v) {
    if (!v) { setPreview(null); return; }
    try {
      const text = await ctx.fs.readVersion(docRef.current.path, v.v);
      setFind(0);
      setPicked(null);
      setPreview({ v: v.v, at: v.modified || v.savedAt, ...loadDocument(text) });
    } catch (e) { ctx.toast(e.message); }
  }
  async function keepVersion() {
    await saver.flush();
    applyMeta({ ...metaRef.current, stamp: Date.now() });
    keepNext.current = true;
    saver.queue(Date.now());
    await saver.flush();
    ctx.toast('Version kept');
  }
  async function restoreVersion() {
    const chosen = preview;
    if (!chosen) return;
    await saver.flush();
    keepNext.current = true; // the text being replaced becomes a version itself
    setPreview(null);
    applyMeta({ ...chosen.meta, stamp: Date.now() });
    edRef.current.replace(chosen.nodes.map((n) => n.cloneNode(true)));
    setTimeout(() => edRef.current.focus()); // the page is showing again; Ctrl+Z works at once
    await saver.flush();
    ctx.toast('Version restored', { action: 'Undo', onAction: () => edRef.current.undo() });
  }

  // ---------------------------------------------------------------- view

  function setFocus(on) {
    if (on) edRef.current.focus(); // before the toolbar hides, so the keyboard stays in the window
    setFocusMode((was) => {
      if (was === on) return was;
      const maximized = ctx.window.el.classList.contains('maximized');
      if (on && !maximized) { ctx.window.maximize(); handlers.current.restoreSize = true; }
      if (!on && handlers.current.restoreSize && maximized) { ctx.window.maximize(); handlers.current.restoreSize = false; }
      return on;
    });
  }

  const go = (node) => {
    setPreview(null);
    // On a phone the outline covers the page: close it and show the heading, without raising the keyboard.
    if (isPhone()) setOutline(false);
    else edRef.current.caretEnd(node);
    canvas.current.scrollTop += node.getBoundingClientRect().top - canvas.current.getBoundingClientRect().top - 24;
  };

  Object.assign(handlers.current, {
    change: touched,
    state: setUi,
    link: linkDialog,
    image: (file) => addImage(file, file.name || 'Pasted picture'),
    click: (e) => {
      const img = e.target.closest('img');
      const a = e.target.closest('a');
      if (a?.getAttribute('href') && (e.ctrlKey || e.metaKey)) { window.open(a.href, '_blank', 'noopener'); return; }
      if (img) { edRef.current.select(img); setPicked(img); } else setPicked(a || null);
    },
  });

  useLayoutEffect(() => {
    const h = handlers.current;
    edRef.current = createEditor(pageHost.current, {
      onChange: () => h.change(),
      onState: (s) => h.state(s),
      onLink: () => h.link(),
      onImageFile: (f) => h.image(f),
      onClick: (e) => h.click(e),
    });
    applyMeta(metaRef.current);
    return () => { edRef.current.destroy(); document.querySelectorAll('.writer-print-root, .writer-upload').forEach((n) => n.remove()); document.body.classList.remove('writer-printing'); };
  }, []);

  useEffect(() => {
    if (ctx.args?.path) open(ctx.args.path);
    return ctx.onArgs((a) => { if (a.path) open(a.path); });
  }, []);

  // Counts and outline follow the text, a moment behind the typing.
  useEffect(() => {
    const t = setTimeout(() => {
      if (!edRef.current) return;
      setCounts(stats(edRef.current.el));
      setHeadings([...edRef.current.el.querySelectorAll('h1,h2,h3,h4')].map((node) => ({ node, level: Number(node.tagName[1]), text: node.textContent.trim() })).filter((h) => h.text));
    }, 200);
    return () => clearTimeout(t);
  }, [tick]);

  // The file may be renamed, trashed or rewritten from somewhere else.
  useEffect(() => {
    let timer = null;
    const check = async () => {
      const d = docRef.current;
      if (!d) return;
      let info = null;
      try { info = await ctx.fs.statId(d.id); } catch (e) { if (e.status !== 404) return; }
      if (docRef.current !== d) return;
      if (!info || info.trashedAt) { d.gone = true; setGone(true); return; }
      if (d.gone) { d.gone = false; setGone(false); }
      if (info.path !== d.path) { d.path = info.path; setDoc({ path: info.path }); setTitle(stem(info.path)); ctx.setTitle(stem(info.path)); ctx.remember({ path: info.path }); remember(info); }
      if (saver.dirty) return;
      const text = await ctx.fs.readText(d.path).catch(() => null);
      if (text === null || text === onDisk.current || docRef.current !== d || saver.dirty) return;
      onDisk.current = text;
      const { meta: m, nodes } = loadDocument(text);
      edRef.current.load(nodes);
      applyMeta(m);
      lastSaved.current = wrapDocument(edRef.current.el.innerHTML, m);
      setTick((t) => t + 1);
    };
    const off = ctx.fs.subscribe((ev) => {
      // Only this file, or a folder that may hold it.
      if (ev.file && ev.file.type !== 'dir' && ev.file.id !== docRef.current?.id) return;
      clearTimeout(timer);
      timer = setTimeout(check, 300);
    });
    return () => { clearTimeout(timer); off(); };
  }, []);

  // A large unsaved document cannot finish saving while the page unloads: ask first.
  useEffect(() => {
    const warn = (e) => { if (saver.dirty && lastSaved.current.length > 55_000) { saver.flush(); e.preventDefault(); e.returnValue = ''; } };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => {
    previewHost.current?.replaceChildren(...(preview ? preview.nodes.map((n) => n.cloneNode(true)) : []));
  }, [preview]);

  useEffect(() => {
    const needDoc = (fn) => () => (docRef.current ? fn() : false);
    ctx.shortcut('ctrl+s', needDoc(() => { keepVersion(); }));
    ctx.shortcut('ctrl+o', () => { browse(); });
    ctx.shortcut('ctrl+alt+n', () => { create(TEMPLATES[0]); });
    ctx.shortcut('ctrl+p', needDoc(() => { print(); }));
    ctx.shortcut('ctrl+f', needDoc(() => { setPreview(null); setFind((n) => n + 1); }));
    ctx.shortcut('ctrl+h', needDoc(() => { setPreview(null); setFind((n) => n + 1); }));
    ctx.shortcut('ctrl+shift+f', needDoc(() => { setFocus(!ctx.window.el.querySelector('.writer-focus')); }));
    ctx.shortcut('escape', () => {
      if (ctx.window.el.querySelector('.writer-find')) { setFind(0); edRef.current.focus(); return true; }
      return ctx.window.el.querySelector('.writer-focus') ? setFocus(false) : false;
    });
    // Undo also works when the keyboard is on the toolbar or a panel.
    const history = (fn) => (e) => (docRef.current && !e.target.closest('input, textarea') ? fn() : false);
    ctx.shortcut('ctrl+z', history(() => { edRef.current.undo(); }));
    ctx.shortcut('ctrl+shift+z', history(() => { edRef.current.redo(); }));
    ctx.shortcut('ctrl+y', history(() => { edRef.current.redo(); }));
  }, []);

  const toggleHistory = () => { setPreview(null); setHistory((on) => !on); };
  const moreMenu = (e) => ctx.contextMenu(e, [
    ...(isPhone() ? [
      { label: 'Open…', icon: 'folder-open', onClick: browse },
      { label: 'Outline', checked: outlineOn, onClick: () => setOutline((on) => !on) },
      { label: 'Version history', checked: historyOn, onClick: toggleHistory },
      { label: 'Focus mode', icon: 'maximize-2', onClick: () => setFocus(true) },
      'separator',
    ] : []),
    { label: 'New blank document', icon: 'file-plus', hint: 'Ctrl+Alt+N', onClick: () => create(TEMPLATES[0]) },
    { label: 'Save as…', icon: 'copy', onClick: saveAs },
    'separator',
    { label: 'Import from this computer…', icon: 'upload', onClick: importLocal },
    { label: 'Import from Files…', icon: 'folder-open', onClick: importFromFiles },
    'separator',
    { label: 'Download as HTML', icon: 'download', onClick: () => download('.html') },
    { label: 'Download as Markdown', icon: 'download', onClick: () => download('.md') },
    { label: 'Download as plain text', icon: 'download', onClick: () => download('.txt') },
    { label: 'Save a copy to Files…', icon: 'hard-drive', onClick: exportToFiles },
    { label: 'Print…', icon: 'printer', hint: 'Ctrl+P', onClick: print },
    'separator',
    { label: 'Serif document font', checked: meta.font === 'Fraunces', onClick: () => setDocumentStyle({ font: meta.font === 'Fraunces' ? 'Figtree' : 'Fraunces' }) },
    { label: 'Larger document text', checked: meta.size >= 13, onClick: () => setDocumentStyle({ size: meta.size >= 13 ? 11 : 13 }) },
  ]);

  const tableTools = [['row-above', 'Row above'], ['row-below', 'Row below'], ['col-left', 'Column left'], ['col-right', 'Column right'], ['del-row', 'Delete row'], ['del-col', 'Delete column'], ['del-table', 'Delete table']];
  const tableMenu = (e) => {
    if (!e.target.closest('td,th') || !docRef.current) return;
    setTimeout(() => edRef.current.focus());
    ctx.contextMenu(e, tableTools.map(([op, label]) => ({ label, danger: op.startsWith('del'), onClick: () => edRef.current.tableOp(op) })));
  };
  const onContextMenu = (e) => {
    const cell = e.target.closest('td,th');
    if (cell) { if (!cell.contains(document.getSelection().anchorNode)) edRef.current.caretEnd(cell); tableMenu(e); }
  };

  const image = picked?.tagName === 'IMG' && picked.isConnected ? picked : null;
  const link = picked?.tagName === 'A' && picked.isConnected ? picked : null;
  const changeImage = (fn) => { edRef.current.record(); fn(); edRef.current.changed(); };
  const contextBar = !doc || preview ? null : image ? html`<div class="writer-context" role="toolbar" aria-label="Picture">
      <span class="muted small">Picture width</span>
      ${[['25%', '25%'], ['50%', '50%'], ['75%', '75%'], ['', 'Full']].map(([width, label]) => html`<${Button} small active=${image.style.width === width} onClick=${() => changeImage(() => { image.style.width = width; })}>${label}<//>`)}
      ${['left', 'center', 'right'].map((a) => html`<${AlignButton} align=${a} title=${'Picture ' + a} onClick=${() => changeImage(() => { image.parentElement.style.textAlign = a === 'left' ? '' : a; })} />`)}
      <${Button} small variant="danger" onClick=${() => { changeImage(() => image.remove()); setPicked(null); edRef.current.focus(); }}>Remove picture<//>
    </div>` : link ? html`<div class="writer-context" role="toolbar" aria-label="Link">
      <span class="muted small ellipsis writer-url">${link.getAttribute('href')}</span>
      <${Button} small icon="external-link" onClick=${() => window.open(link.href, '_blank', 'noopener')}>Open<//>
      <${Button} small icon="pencil" onClick=${() => { edRef.current.caretEnd(link); linkDialog(); }}>Edit<//>
      <${Button} small onClick=${() => { edRef.current.removeLink(link); setPicked(null); edRef.current.focus(); }}>Remove link<//>
    </div>` : ui.cell ? html`<div class="writer-context" role="toolbar" aria-label="Table">
      ${tableTools.map(([op, label]) => html`<${Button} key=${op} small variant=${op.startsWith('del') ? 'danger' : 'default'} onMouseDown=${(e) => e.preventDefault()} onClick=${() => edRef.current.tableOp(op)}>${label}<//>`)}
    </div>` : null;

  const goal = meta.goal;
  const selectedWords = ui.selected?.trim() ? ui.selected.trim().split(/\s+/).length : 0;

  return html`<div class=${cls('app writer', focusMode && 'writer-focus', !doc && 'writer-at-start')}>
    ${doc && html`<div class="toolbar writer-bar">
      <${IconButton} icon="home" title="All documents" onClick=${home} />
      <input class="input writer-title" aria-label="Document name" title="Rename" value=${title} onInput=${(e) => setTitle(e.target.value)} onBlur=${rename}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); edRef.current.focus(); } else if (e.key === 'Escape') { e.stopPropagation(); edRef.current.focus(); } }} />
      <span class="muted small writer-state" role="status">${gone ? 'Not saved' : saver.status === 'saved' ? 'Saved' : saver.status === 'error' ? 'Not saved' : 'Saving…'}</span>
      <div class="spacer"></div>
      ${!phone && html`<${IconButton} icon="file-plus" title="New document" onClick=${(e) => ctx.contextMenu(e, TEMPLATES.map((t) => ({ label: t.name, icon: t.icon, onClick: () => create(t) })))} />
      <${IconButton} icon="folder-open" title="Open (Ctrl+O)" onClick=${browse} />`}
      <${IconButton} icon="search" title="Find and replace (Ctrl+F)" active=${!!find} onClick=${() => { setPreview(null); setFind((n) => (n ? 0 : 1)); }} />
      ${!phone && html`<${IconButton} icon="panel-left" title="Outline" active=${outlineOn} onClick=${() => setOutline((on) => !on)} />
      <${IconButton} icon="history" title="Version history" active=${historyOn} onClick=${toggleHistory} />
      <${IconButton} icon="maximize-2" title="Focus mode (Ctrl+Shift+F)" onClick=${() => setFocus(true)} />
      <${IconButton} icon="printer" title="Print (Ctrl+P)" onClick=${print} />`}
      <${IconButton} icon="more-horizontal" title="More: export, import, save as" onClick=${moreMenu} />
    </div>`}
    ${doc && ed && !preview && html`<${FormatBar} ctx=${ctx} ed=${ed} ui=${ui} meta=${meta} onLink=${linkDialog} onImage=${imageMenu} onTable=${tableDialog} />`}
    ${doc && !preview && find > 0 && html`<${FindBar} key=${doc.path} ctx=${ctx} ed=${ed} tick=${tick} focusKey=${find} onClose=${() => { setFind(0); edRef.current.focus(); }} />`}
    ${doc && gone && html`<div class="writer-banner" role="alert"><${Icon} name="alert-triangle" size=${16} /><span class="grow">This document was moved to the Trash. Changes are not being saved.</span>
      <${Button} small onClick=${bringBack}>Restore it<//></div>`}
    ${preview && html`<div class="writer-banner"><${Icon} name="history" size=${16} /><span class="grow">Version from ${fmt.dateTime(preview.at)} (read only)</span>
      <${Button} small variant="primary" onClick=${restoreVersion}>Restore this version<//><${Button} small onClick=${() => { setPreview(null); setTimeout(() => edRef.current.focus()); }}>Back to current<//></div>`}
    ${!doc && html`<${StartScreen} ctx=${ctx} onNew=${create} onOpen=${open} onBrowse=${browse} onImport=${importMenu} />`}
    <div class="app-row writer-row">
      ${doc && outlineOn && html`<${Outline} headings=${headings} onGo=${go} onClose=${() => setOutline(false)} />`}
      <div class="writer-canvas" ref=${canvas} onContextMenu=${onContextMenu}>
        <div ref=${pageHost} style=${preview ? 'display:none' : ''}></div>
        <div class="writer-page writer-preview" aria-label="Version preview" ref=${previewHost} style=${preview ? `--doc-font:${fontStack(preview.meta.font)};font-size:${preview.meta.size}pt` : 'display:none'}
          onClick=${(e) => { const a = e.target.closest('a'); if (a) { e.preventDefault(); if (a.getAttribute('href')) window.open(a.href, '_blank', 'noopener'); } }}></div>
      </div>
      ${doc && historyOn && html`<${History} ctx=${ctx} path=${doc.path} refresh=${versionTick} current=${preview?.v} onPreview=${(v) => { showVersion(v); if (v && isPhone()) setHistory(false); }} onKeep=${keepVersion} onClose=${() => { setPreview(null); setHistory(false); }} />`}
    </div>
    ${contextBar}
    ${doc && html`<div class="statusbar writer-status">
      <span>${counts.words} ${counts.words === 1 ? 'word' : 'words'}</span>
      <span>${counts.chars} characters</span>
      <span class="writer-wide">${counts.charsNoSpaces} without spaces</span>
      ${selectedWords > 0 && html`<span>${selectedWords} selected</span>`}
      <div class="spacer"></div>
      ${goal > 0 && html`<span class="writer-goal-text">${counts.words >= goal ? 'Goal reached' : `${goal - counts.words} to go`} (${goal})</span>
        <progress class="writer-goal" max=${goal} value=${Math.min(counts.words, goal)} aria-label="Word goal progress"></progress>`}
      <button type="button" class="btn btn-ghost btn-small" onClick=${setGoal}>${goal ? 'Change goal' : 'Set word goal'}</button>
    </div>`}
    ${focusMode && html`<button type="button" class="btn btn-small writer-exit" onClick=${() => setFocus(false)}>${phone ? 'Exit focus' : 'Exit focus (Esc)'}</button>`}
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-writer')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-writer', rel: 'stylesheet', href: '/apps/writer/style.css' }));
  render(html`<${Writer} ctx=${ctx} />`, el);
  return () => render(null, el);
}
