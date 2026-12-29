// Notes: Markdown notes that link to each other. State, saving and layout live here.
import {
  html, render, useState, useEffect, useRef, useMemo, useLayoutEffect, useCollection, useAutosave, usePref,
  SaveState, Button, IconButton, Icon, EmptyState, Segmented, Sep, Spacer, cls, fmt, downloadBlob,
} from '@os/ui';
import { docRef as noteRef, fileRef } from '/core/roots.js';
import { isPhone } from '/core/device.js';
import { Editor, FormatBar } from './editor.js';
import { NoteList, sortNotes, editedAt } from './sidebar.js';
import { SidePanel, History } from './panels.js';
import { tagsOf, lineLinkingTo, renameLinks, mentionLine, linkMention, headings, counts, toggleTask, taskProgress, searchTerms, matches, safeFileName, freeTitle } from './md.js';
import { exportHtml } from './render.js';
import { TEMPLATES, DAILY, fillTemplate } from './templates.js';

const HISTORY_GAP = 2 * 60_000;
const VIEWS = [
  { value: 'edit', label: 'Edit', icon: 'pencil' },
  { value: 'split', label: 'Split', icon: 'columns-2' },
  { value: 'preview', label: 'Preview', icon: 'eye' },
];
const SMALL_VIEWS = VIEWS.map((v) => ({ ...v, label: '', title: v.label }));
const PHONE_VIEWS = VIEWS.filter((v) => v.value !== 'split'); // a phone has room for one pane

const tagCache = new WeakMap();
const tagsFor = (note) => { let t = tagCache.get(note); if (!t) tagCache.set(note, (t = tagsOf(note.body))); return t; };
const sameText = (a, b) => (a?.title || '') === (b?.title || '') && (a?.body || '') === (b?.body || '');
const cleanText = (s) => s.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');

/** At most 60 versions and about 600,000 characters per note. */
function trimHistory(list) {
  const out = list.slice(-60);
  let size = out.reduce((n, h) => n + h.body.length, 0);
  while (out.length > 1 && size > 600_000) size -= out.shift().body.length;
  return out;
}

function useWidth(ref) {
  const [width, setWidth] = useState(1000);
  useLayoutEffect(() => {
    setWidth(ref.current.clientWidth || 1000);
    const ro = new ResizeObserver(([e]) => { if (e.contentRect.width) setWidth(e.contentRect.width); });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  return width;
}

function Notes({ ctx }) {
  const root = useRef();
  const width = useWidth(root);
  const narrow = width < 720 || isPhone(); // the list becomes a drawer (also a half-screen window, and a phone on its side)
  const medium = width < 900; // the side panel floats over the text
  const stacked = width < 560; // Split puts the preview below the text

  const [notes, col] = useCollection(ctx, 'notes');
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const [doc, setDoc] = useState(null); // the open note or file: {key, type, id, title, body, seq}
  const docRef = useRef(null);
  const phone = isPhone(); // list and note are separate screens, and the note is either text or preview
  const [wideView, setWideView] = usePref(ctx, 'view', 'split');
  const [phoneView, setPhoneView] = usePref(ctx, 'phoneView', 'edit');
  const view = phone ? phoneView : wideView;
  const setView = phone ? setPhoneView : setWideView;
  /** Leaving Preview to type something. */
  const showText = () => setView((v) => (v === 'preview' ? (isPhone() ? 'edit' : 'split') : v));
  const [sort, setSort] = usePref(ctx, 'sort', 'edited');
  const [panel, setPanel] = usePref(ctx, 'panel', true);
  const [list, setList] = useState('notes');
  const [tag, setTag] = useState(null);
  const [query, setQuery] = useState('');
  const [drawer, setDrawer] = useState(false); // note list over the editor (narrow window)
  const [overlay, setOverlay] = useState(false); // side panel over the editor (medium window)
  const [focusMode, setFocusMode] = useState(false);
  const [focusTick, setFocusTick] = useState(0);
  const editor = useRef(null);
  const titleInput = useRef();
  const wantFocus = useRef(null);
  const saver = useAutosave(ctx, () => {}, 500);
  const known = useRef(new Map()).current; // id -> newest document the server has confirmed
  const written = useRef([]); // recent texts written to the open file
  const st = useRef({ ticket: 0, seq: 0, since: 0, failed: false, renaming: null }).current;
  const creating = useRef(new Map()).current;
  /** A second click while a note is still being made must not make a twin. */
  const once = (key, fn) => {
    if (!creating.has(key)) creating.set(key, fn().finally(() => creating.delete(key)));
    return creating.get(key);
  };

  // ---------------------------------------------------------------- the open document

  const present = (next) => {
    const value = next && { ...next, seq: ++st.seq };
    docRef.current = value;
    setDoc(value);
    return value;
  };

  const latest = (id) => {
    const listed = notesRef.current?.find((n) => n.id === id);
    const saved = known.get(id);
    if (!listed || (saved && saved.updatedAt > listed.updatedAt)) return saved;
    return listed;
  };

  /** Keeps `before` in the note's history: at most one version per two minutes unless forced. */
  async function snapshot(before, saved, force = false) {
    if (!before || !saved || !(before.title || before.body)) return;
    const history = saved.history || [];
    const last = history.at(-1);
    if (last && sameText(last, before)) return;
    if (!force) {
      if (sameText(before, saved)) return;
      const now = Date.now();
      if (last ? now - (last.takenAt || last.at) < HISTORY_GAP : now - saved.createdAt < HISTORY_GAP && now - editedAt(before) < 30_000) return;
    }
    const entry = { at: editedAt(before), takenAt: Date.now(), title: before.title || '', body: before.body || '' };
    known.set(saved.id, await col.update(saved.id, { history: trimHistory([...history, entry]) }));
  }

  async function saveNote({ id, title, body }) {
    st.since = 0;
    const before = latest(id);
    try {
      const saved = await col.update(id, { title, body, editedAt: Date.now() });
      known.set(id, saved);
      await snapshot(before, saved);
    } catch (e) {
      if (e.status !== 404) saveFailed(e);
      throw e;
    }
  }

  async function saveFile({ id, path, body }) {
    st.since = 0;
    const open = docRef.current?.key === 'file:' + id ? docRef.current : null;
    if (open?.gone) return;
    written.current = [...written.current.slice(-5), body];
    try {
      await ctx.fs.write(open?.path || path, body);
    } catch (e) {
      saveFailed(e);
      throw e;
    }
  }

  function saveFailed(e) {
    st.failed = true;
    if (e.status !== 423) setTimeout(retry, 5000);
  }
  function retry() {
    if (!st.failed || !docRef.current) return;
    st.failed = false;
    queueSave(docRef.current);
    saver.flush();
  }

  function queueSave(d) {
    const call = d.type === 'note' ? (v) => saveNote(v) : (v) => saveFile(v);
    call.key = d.key;
    saver.queue({ id: d.id, path: d.path, title: d.title, body: d.body }, call);
    // Continuous typing must not put saving off for ever.
    if (!st.since) st.since = Date.now();
    else if (Date.now() - st.since > 2500) saver.flush();
  }

  /** Typing: the inputs already show the new text. */
  function change(patch) {
    if (!docRef.current) return;
    const next = { ...docRef.current, ...patch };
    docRef.current = next;
    setDoc(next);
    queueSave(next);
  }

  /** A change made by the app (checkbox, restore): the inputs must be rewritten. */
  function replaceText(patch) {
    queueSave(present({ ...docRef.current, ...patch }));
    return saver.flush();
  }

  /** After a note is renamed, [[links]] in other notes follow it. */
  async function commitTitle() {
    const from = st.renaming;
    const d = docRef.current;
    if (!from || !d || d.type !== 'note' || d.key !== from.key) return;
    st.renaming = { key: d.key, title: d.title };
    const old = from.title.trim();
    const name = d.title.trim();
    if (!old || !name || old.toLowerCase() === name.toLowerCase()) return;
    const others = (notesRef.current || []).filter((n) => n.id !== d.id && !n.trashed);
    if (others.some((n) => (n.title || '').trim().toLowerCase() === old.toLowerCase())) return;
    const linking = others.filter((n) => lineLinkingTo(n.body, old) !== null);
    if (!linking.length) return;
    await saver.flush();
    const before = linking.map((n) => ({ id: n.id, body: n.body }));
    const failed = (e) => ctx.toast('Could not update links: ' + e.message);
    try {
      for (const n of linking) await rewrite(n.id, (body) => renameLinks(body, old, name));
    } catch (e) {
      return void failed(e);
    }
    ctx.toast(`Updated links in ${linking.length} ${linking.length === 1 ? 'note' : 'notes'}`, {
      action: 'Undo',
      onAction: async () => { for (const b of before) await rewrite(b.id, () => b.body).catch(failed); },
    });
  }

  /** Changes the text of any note, including one that is open (or gets opened meanwhile). */
  async function rewrite(id, edit) {
    if (docRef.current?.id === id) return replaceText({ body: edit(docRef.current.body) });
    known.set(id, await col.update(id, { body: edit(latest(id)?.body || '') }));
    if (docRef.current?.id === id) await replaceText({ body: edit(docRef.current.body) });
  }

  async function openNote(id, opts = {}) {
    const ticket = ++st.ticket;
    if (docRef.current?.id !== id) commitTitle();
    await saver.flush();
    const note = latest(id) || (await col.get(id).catch(() => null));
    if (ticket !== st.ticket) return;
    if (!note) return void ctx.toast('That note no longer exists.');
    known.set(id, note);
    if (docRef.current?.type === 'file') ctx.setTitle('');
    if (docRef.current?.key !== 'note:' + id) present({ key: 'note:' + id, type: 'note', id, title: note.title || '', body: note.body || '' });
    setList(note.trashed ? 'trash' : 'notes');
    setDrawer(false);
    if (opts.focus) {
      wantFocus.current = { key: 'note:' + id, ...opts };
      if (opts.focus === 'body') showText();
      setFocusTick((t) => t + 1);
    }
    ctx.remember({ id });
    ctx.prefs.set('last', id);
  }

  async function openFile(path) {
    const ticket = ++st.ticket;
    commitTitle();
    await saver.flush();
    try {
      const info = await ctx.fs.stat(path);
      if (info.type !== 'file') throw new Error('That is a folder.');
      const body = cleanText(await ctx.fs.readText(info.path));
      if (ticket !== st.ticket) return;
      written.current = [body];
      present({ key: 'file:' + info.id, type: 'file', id: info.id, path: info.path, title: info.name, body, modified: info.modified });
      setList('notes');
      setDrawer(false);
      ctx.remember({ path: info.path });
      ctx.setTitle(info.name);
    } catch (e) {
      ctx.toast(`Could not open ${path}: ${e.message}`);
    }
  }

  function closeDoc() {
    st.ticket++;
    if (docRef.current?.type === 'file') ctx.setTitle('');
    present(null);
    ctx.remember({});
  }

  const openArgs = (a = {}) => { if (a.path) openFile(a.path); else if (a.id) openNote(a.id); };

  /** A phone's way back from a note to the list. */
  async function toList() {
    commitTitle();
    await saver.flush();
    setDrawer(false);
    setOverlay(false);
    closeDoc();
  }

  // ---------------------------------------------------------------- note actions

  const active = useMemo(() => (notes || []).filter((n) => !n.trashed), [notes]);
  const trashCount = (notes || []).length - active.length;
  const titles = useMemo(() => [...new Set(active.map((n) => (n.title || '').trim()).filter(Boolean))], [active]);

  async function create(fields = {}, opts = { focus: 'title' }) {
    commitTitle();
    await saver.flush();
    const note = await col.create({ title: '', body: '', pinned: false, trashed: false, history: [], editedAt: Date.now(), ...fields });
    known.set(note.id, note);
    setQuery('');
    setTag(null);
    showText();
    await openNote(note.id, opts);
    return note;
  }

  function fromTemplate(t) {
    const now = Date.now();
    const { body, caret } = fillTemplate(t.body(now));
    create({ title: freeTitle(t.title(now), titles), body }, { focus: 'body', caret });
  }

  function daily() {
    const now = Date.now();
    const day = fmt.iso(now);
    const kept = (notesRef.current || []).filter((n) => !n.trashed);
    const found = kept.find((n) => n.daily === day) || kept.find((n) => n.title === day);
    if (found) return openNote(found.id, { focus: 'body' });
    const { body, caret } = fillTemplate(DAILY.body(now));
    return once('daily', () => create({ title: DAILY.title(now), daily: day, body }, { focus: 'body', caret }));
  }

  async function duplicate(note) {
    await saver.flush();
    const src = latest(note.id) || note;
    await create({ title: freeTitle(`${src.title || 'Untitled note'} (copy)`, titles), body: src.body || '' });
  }

  async function pin(note) {
    known.set(note.id, await col.update(note.id, { pinned: !note.pinned }));
  }

  async function trash(note) {
    await saver.flush();
    const i = visible.findIndex((n) => n.id === note.id);
    const next = visible[i + 1] || visible[i - 1];
    const gone = await col.update(note.id, { trashed: true, trashedAt: Date.now() });
    known.set(note.id, gone);
    if (docRef.current?.id === note.id) {
      if (next && next.id !== note.id && !isPhone()) await openNote(next.id);
      else closeDoc();
    }
    ctx.toast(`“${gone.title || 'Untitled note'}” moved to Trash`, { action: 'Undo', onAction: () => restore(gone) });
  }

  async function restore(note) {
    known.set(note.id, await col.update(note.id, { trashed: false, trashedAt: null }));
    setList('notes');
    await openNote(note.id);
  }

  async function purge(note) {
    if (!(await ctx.confirm(`“${note.title || 'Untitled note'}” will be deleted for good. This cannot be undone.`, { title: 'Delete forever?', ok: 'Delete forever', danger: true }))) return;
    await col.remove(note.id);
  }

  async function emptyTrash() {
    const doomed = notesRef.current.filter((n) => n.trashed);
    const what = doomed.length === 1 ? '1 note' : `${doomed.length} notes`;
    if (!(await ctx.confirm(`${what} will be deleted for good. This cannot be undone.`, { title: 'Empty the trash?', ok: 'Empty trash', danger: true }))) return;
    for (const n of doomed) await col.remove(n.id);
  }

  async function openWiki(target) {
    const name = target.trim();
    const found = notesRef.current.find((n) => !n.trashed && (n.title || '').trim().toLowerCase() === name.toLowerCase());
    if (found) return openNote(found.id);
    return once('wiki:' + name.toLowerCase(), async () => {
      await create({ title: name }, { focus: 'body' });
      ctx.toast(`Created “${name}”`);
    });
  }

  function pickTag(name) {
    setTag(name);
    setList('notes');
    setFocusMode(false);
    if (isPhone()) toList();
    else if (narrow) setDrawer(true);
  }

  // ---------------------------------------------------------------- files in and out

  const fileName = () => safeFileName(docRef.current.type === 'file' ? docRef.current.title.replace(/\.(md|markdown|txt)$/i, '') : docRef.current.title);

  async function saveToFiles() {
    await saver.flush();
    const { body } = docRef.current;
    const path = await ctx.saveFile({ defaultName: fileName() + '.md', extensions: ['.md'], folder: '/Documents' });
    if (!path) return;
    try {
      await ctx.fs.write(path, body);
    } catch (e) {
      return void ctx.toast('Could not save: ' + e.message);
    }
    const files = ctx.apps().some((a) => a.id === 'files');
    ctx.toast(`Saved ${path}`, {
      action: files ? 'Show in Files' : 'Open',
      onAction: () => (files ? ctx.openApp('files', { path: ctx.paths.dirname(path), select: path }) : openFile(path)),
    });
  }

  function download() {
    downloadBlob(fileName() + '.md', docRef.current.body, 'text/markdown');
  }

  async function copyHtml() {
    const d = docRef.current;
    const out = exportHtml(d.type === 'note' ? d.title : '', d.body);
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([out], { type: 'text/html' }), 'text/plain': new Blob([out], { type: 'text/plain' }) })]);
    } catch {
      try { await navigator.clipboard.writeText(out); }
      catch { return void ctx.toast('The browser would not allow copying.'); }
    }
    ctx.toast('Copied as HTML');
  }

  async function importNote() {
    const path = await ctx.pickFile({ extensions: ['.md', '.txt'] });
    if (!path) return;
    try {
      const body = cleanText(await ctx.fs.readText(path));
      const name = ctx.paths.basename(path);
      await create({ title: freeTitle(name.replace(/\.(md|markdown|txt)$/i, ''), titles), body }, {});
      ctx.toast(`Imported ${name}`);
    } catch (e) {
      ctx.toast('Could not import: ' + e.message);
    }
  }

  async function openFromFiles() {
    const path = await ctx.pickFile({ extensions: ['.md', '.txt'] });
    if (path) openFile(path);
  }

  // ---------------------------------------------------------------- history

  async function showHistory() {
    await saver.flush();
    const d = docRef.current;
    const note = d.type === 'note';
    const load = note
      ? async () => [...(latest(d.id).history || [])].reverse().map((h) => ({ key: `${h.takenAt}-${h.at}`, at: h.at, detail: `${counts(h.body).words} words`, get: async () => h }))
      : async () => (await ctx.fs.versions(d.path)).map((v) => ({ key: v.v, at: v.modified || v.savedAt, detail: fmt.bytes(v.size), get: async () => ({ v: v.v, title: d.title, body: cleanText(await ctx.fs.readVersion(d.path, v.v)) }) }));
    const snapshotNow = note ? async () => { const n = latest(d.id); await snapshot(n, n, true); return load(); } : null;
    const lower = new Set(titles.map((t) => t.toLowerCase()));
    const now = { title: docRef.current.title, body: docRef.current.body };
    const chosen = await ctx.modal(({ close }) => html`<${History} close=${close} load=${load} snapshot=${snapshotNow} titles=${lower} current=${now} gap=${note ? '2 minutes' : 'minute'} />`, { wide: true });
    if (!chosen || docRef.current?.key !== d.key) return;
    if (note) {
      const n = latest(d.id);
      await snapshot(n, n, true); // what is there now stays in the history
      await replaceText({ title: chosen.title, body: chosen.body });
    } else {
      await ctx.fs.restoreVersion(d.path, chosen.v);
      written.current = [chosen.body];
      present({ ...docRef.current, body: chosen.body });
    }
    ctx.toast('Version restored. The text you had is kept in the history.');
  }

  // ---------------------------------------------------------------- effects

  const booted = useRef(false);
  useEffect(() => {
    if (!notes || booted.current) return;
    booted.current = true;
    if (ctx.args?.path || ctx.args?.id) return openArgs(ctx.args);
    if (isPhone()) return; // a phone starts on the list
    const last = notes.find((n) => n.id === ctx.prefs.get('last') && !n.trashed);
    const pick = last || sortNotes(notes.filter((n) => !n.trashed), 'edited')[0];
    if (pick && !docRef.current) openNote(pick.id);
  }, [notes]);

  useEffect(() => ctx.onArgs(openArgs), []);
  useEffect(() => ctx.on('unlocked', retry), []);
  useEffect(() => ctx.onClose(() => { commitTitle(); }), []);

  // Changes made elsewhere (another tab, another app).
  useEffect(() => col.subscribe((ev) => {
    const cur = docRef.current;
    if (ev.action === 'delete') {
      known.delete(ev.id);
      if (cur?.type === 'note' && cur.id === ev.id) closeDoc();
      return;
    }
    if (ev.origin === ctx.window.id) return;
    known.set(ev.id, ev.doc);
    if (cur?.type === 'note' && cur.id === ev.id && !saver.dirty && !sameText(cur, ev.doc)) present({ ...cur, title: ev.doc.title || '', body: ev.doc.body || '' });
  }), []);

  // The open file was renamed, moved, trashed or rewritten.
  useEffect(() => ctx.fs.subscribe(async () => {
    const before = docRef.current;
    if (before?.type !== 'file') return;
    const info = await ctx.fs.statId(before.id).catch((e) => (e.status === 404 ? null : undefined));
    const cur = docRef.current;
    if (info === undefined || cur?.key !== before.key) return;
    if (!info) { if (!cur.gone) present({ ...cur, gone: true }); return; }
    if (info.path !== cur.path || cur.gone) {
      present({ ...cur, path: info.path, title: info.name, gone: false });
      ctx.remember({ path: info.path });
      ctx.setTitle(info.name);
    }
    if (info.modified === cur.modified) return;
    const body = cleanText(await ctx.fs.readText(info.path));
    const now = docRef.current;
    if (now?.key !== before.key) return;
    if (saver.dirty || written.current.includes(body) || body === now.body) { docRef.current.modified = info.modified; return; }
    written.current = [body];
    present({ ...now, body, modified: info.modified });
  }), []);

  // Very long notes are too big to send while the page closes: ask before leaving with unsaved text.
  useEffect(() => {
    const warn = (e) => { if (saver.dirty && new Blob([docRef.current?.body || '']).size > 55_000) { saver.flush(); e.preventDefault(); } };
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => {
    const offs = [
      ctx.shortcut('ctrl+s', () => { saver.flush().then(() => ctx.toast('Saved')); }),
      ctx.shortcut('ctrl+alt+n', () => { create(); }),
      ctx.shortcut('ctrl+shift+f', () => {
        setFocusMode(false);
        setDrawer(true);
        setTimeout(() => root.current?.querySelector('[aria-label="Search notes"]')?.focus());
      }),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  useLayoutEffect(() => {
    const el = titleInput.current;
    if (el && doc && el.value !== doc.title) el.value = doc.title;
  }, [doc?.key, doc?.seq]);

  useLayoutEffect(() => {
    const want = wantFocus.current;
    if (!want || doc?.key !== want.key || !titleInput.current) return;
    wantFocus.current = null;
    if (want.focus === 'title') { titleInput.current.focus(); titleInput.current.select(); }
    else editor.current?.focus(want.caret);
  }, [doc?.key, focusTick]);

  // The focus button disappears with the toolbar; keep the keyboard in the app so Esc works.
  useEffect(() => {
    if (!focusMode) return;
    if (view === 'preview') root.current.focus({ preventScroll: true });
    else editor.current?.focus();
  }, [focusMode]);

  // ---------------------------------------------------------------- what is on screen

  const terms = useMemo(() => searchTerms(query), [query]);
  const trashList = list === 'trash';
  const visible = useMemo(() => {
    const found = (notes || []).filter((n) => !!n.trashed === trashList && (!tag || trashList || tagsFor(n).includes(tag)) && (!terms.length || matches(n, terms, tagsFor(n))));
    const sorted = sortNotes(found, sort);
    return trashList ? sorted : [...sorted.filter((n) => n.pinned), ...sorted.filter((n) => !n.pinned)];
  }, [notes, trashList, tag, terms, sort]);
  const tags = useMemo(() => {
    const count = new Map();
    for (const n of active) for (const t of tagsFor(n)) count.set(t, (count.get(t) || 0) + 1);
    return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [active]);
  useEffect(() => { if (tag && notes && !tags.some(([t]) => t === tag)) setTag(null); }, [tags]);

  const current = doc?.type === 'note' ? latest(doc.id) : null;
  const readOnly = !!current?.trashed || !!doc?.gone;
  const outline = useMemo(() => (doc ? headings(doc.body) : []), [doc?.body]);
  const stats = useMemo(() => (doc ? { ...counts(doc.body), tasks: taskProgress(doc.body) } : null), [doc?.body]);
  const backlinks = useMemo(() => {
    if (doc?.type !== 'note') return null;
    return active.filter((n) => n.id !== doc.id).map((n) => ({ id: n.id, title: n.title, line: lineLinkingTo(n.body, doc.title) })).filter((b) => b.line !== null);
  }, [active, doc?.id, doc?.type, doc?.title]);

  const mentions = useMemo(() => {
    if (doc?.type !== 'note' || !doc.title.trim()) return [];
    return active.filter((n) => n.id !== doc.id && lineLinkingTo(n.body, doc.title) === null)
      .map((n) => ({ id: n.id, title: n.title, line: mentionLine(n.body || '', doc.title) })).filter((m) => m.line !== null).slice(0, 20);
  }, [active, doc?.id, doc?.type, doc?.title]);
  const otherTags = useMemo(() => [...new Set(active.filter((n) => n.id !== doc?.id).flatMap(tagsFor))], [active, doc?.id]);

  const showList = !focusMode && (!narrow || drawer || !doc);
  const shownView = focusMode && view === 'split' ? 'edit' : view; // focus is one column
  const showPanel = !focusMode && !!doc && (medium ? overlay : panel);
  const detail = !!doc && !(phone && showList); // the open note has the screen (or shares it)

  // ---------------------------------------------------------------- menus

  const below = (e, items, right = false) => {
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: right ? r.right - 220 : r.left, y: r.bottom + 4 }, items);
  };
  const templateMenu = (e) => below(e, TEMPLATES.map((t) => ({ label: t.label, icon: t.icon, onClick: () => fromTemplate(t) })));
  const filesMenu = (e) => below(e, [
    { label: 'Import as a note…', icon: 'upload', onClick: importNote },
    { label: 'Edit a file in place…', icon: 'folder-open', onClick: openFromFiles },
  ]);
  const moreMenu = (e) => below(e, doc.type === 'file' ? [
    { label: 'Save a copy in Notes', icon: 'notebook-pen', onClick: () => create({ title: freeTitle(fileName(), titles), body: docRef.current.body }, {}) },
    { label: 'Save as another file…', icon: 'save', onClick: saveToFiles },
    { label: 'Download', icon: 'download', onClick: download },
    { label: 'Copy as HTML', icon: 'code', onClick: copyHtml },
  ] : [
    { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(current) },
    { label: 'Export .md to Files…', icon: 'save', onClick: saveToFiles },
    { label: 'Download .md', icon: 'download', onClick: download },
    { label: 'Copy as HTML', icon: 'code', onClick: copyHtml },
  ], true);
  const itemMenu = (e, note) => ctx.contextMenu(e, note.trashed ? [
    { label: 'Restore', icon: 'undo-2', onClick: () => restore(note) },
    { label: 'Delete forever', icon: 'trash-2', danger: true, onClick: () => purge(note) },
  ] : [
    { label: 'Rename', icon: 'pencil', hint: 'F2', onClick: () => openNote(note.id, { focus: 'title' }) },
    { label: note.pinned ? 'Unpin' : 'Pin to top', icon: note.pinned ? 'pin-off' : 'pin', onClick: () => pin(note) },
    { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(note) },
    { label: 'Download .md', icon: 'download', onClick: () => downloadBlob(safeFileName(note.title) + '.md', note.body || '', 'text/markdown') },
    'separator',
    { label: 'Move to Trash', icon: 'trash-2', hint: 'Del', danger: true, onClick: () => trash(note) },
  ]);

  const onKeyDown = (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented) return;
    if (focusMode) setFocusMode(false);
    else if (drawer) setDrawer(false);
    else if (overlay) setOverlay(false);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return html`<div ref=${root} tabindex="-1" class=${cls('app', 'notes', narrow && 'notes-narrow', medium && 'notes-medium', stacked && 'notes-stacked', focusMode && 'notes-focus')} onKeyDown=${onKeyDown}>
    ${!focusMode && html`<div class="toolbar notes-top">
      ${phone && detail ? html`<${Button} key="back" class="notes-back" icon="chevron-left" title="Back to all notes" onClick=${toList}>Notes<//>` : html`
        ${narrow && !phone && doc && html`<${IconButton} icon="panel-left" title="Show note list" active=${showList} onClick=${() => setDrawer((d) => !d)} />`}
        <${Button} icon="plus" variant="primary" title="New note (Ctrl+Alt+N)" onClick=${() => create()}>New note<//>
        <${IconButton} icon="layout-grid" title="Start from a template" onClick=${templateMenu} />
        ${narrow ? html`<${IconButton} icon="calendar" title="Open today's daily note" onClick=${daily} />`
          : html`<${Button} icon="calendar" title="Open today's daily note" onClick=${daily}>Daily note<//>`}
        <${Sep} />
        ${narrow ? html`<${IconButton} icon="folder-open" title="From Files" onClick=${filesMenu} />` : html`
          <${IconButton} icon="upload" title="Import a .md or .txt from Files" onClick=${importNote} />
          <${IconButton} icon="folder-open" title="Edit a file from Files in place" onClick=${openFromFiles} />`}`}
      <${Spacer} />
      ${detail && html`<${Segmented} options=${phone ? PHONE_VIEWS : narrow ? SMALL_VIEWS : VIEWS} value=${view} onChange=${setView} />`}
      ${detail && html`<${IconButton} icon="maximize-2" title="Focus mode" onClick=${() => setFocusMode(true)} />`}
      ${detail && html`<${IconButton} icon="panel-right" title="Outline and links" active=${showPanel} onClick=${() => (medium ? setOverlay((o) => !o) : setPanel((p) => !p))} />`}
    </div>`}
    <div class="app-row notes-row">
      ${showList && html`<${NoteList} loading=${!notes} items=${visible} total=${trashList ? trashCount : active.length} currentId=${doc?.id}
        list=${list} setList=${setList} tags=${tags} tag=${tag} setTag=${setTag} query=${query} setQuery=${setQuery} terms=${terms}
        sort=${sort} setSort=${setSort} counts=${{ notes: active.length, trash: trashCount }}
        onOpen=${openNote} onMenu=${itemMenu} onDelete=${(n) => (n.trashed ? purge(n) : trash(n))} onEmptyTrash=${emptyTrash} />`}
      <div class="notes-main">
        ${!doc && html`<${EmptyState} icon="notebook-pen" title=${notes ? 'No note open' : 'Loading…'} hint="Create a note or pick one on the left. Type [[ to connect notes and #words to tag them." />`}
        ${doc && current?.trashed && html`<div class="notes-banner"><${Icon} name="trash-2" size=${15} /><span class="grow">This note is in the Trash.</span>
          <${Button} small icon="undo-2" onClick=${() => restore(current)}>Restore<//>
          <${Button} small variant="danger" onClick=${() => purge(current)}>Delete forever<//></div>`}
        ${doc?.gone && html`<div class="notes-banner"><${Icon} name="alert-triangle" size=${15} /><span class="grow">This file is now in the Trash, so it is no longer saved.</span>
          <${Button} small onClick=${() => create({ title: freeTitle(fileName(), titles), body: docRef.current.body }, {})}>Keep the text as a note<//>
          <${Button} small onClick=${closeDoc}>Close<//></div>`}
        ${doc && html`<div class="notes-head">
          <input key=${doc.key} ref=${titleInput} class="notes-title" aria-label="Title" placeholder="Untitled note" maxlength="200" autocomplete="off"
            readOnly=${readOnly || doc.type === 'file'}
            onInput=${(e) => change({ title: e.target.value })}
            onFocus=${() => (st.renaming = { key: docRef.current.key, title: docRef.current.title })}
            onBlur=${commitTitle}
            onKeyDown=${(e) => {
              if (e.isComposing || e.shiftKey || (e.key !== 'Enter' && e.key !== 'Tab') || view === 'preview') return;
              e.preventDefault(); // Enter or Tab goes on to the text
              editor.current.focus();
            }} />
          ${!current?.trashed && !doc.gone && html`<div class="notes-actions">
            ${current && html`<${IconButton} icon="pin" title=${current.pinned ? 'Unpin note' : 'Pin note'} active=${!!current.pinned} onClick=${() => pin(current)} />`}
            <${IconButton} icon="history" title="Version history" onClick=${showHistory} />
            <${IconButton} icon="more-horizontal" title="More actions" onClick=${moreMenu} />
            ${current && html`<${IconButton} icon="trash-2" title="Move to Trash" onClick=${() => trash(current)} />`}
          </div>`}
        </div>`}
        ${doc && !readOnly && view !== 'preview' && html`<${FormatBar} ctx=${ctx} onFormat=${(kind) => editor.current.format(kind)} />`}
        ${doc && html`<${Editor} doc=${doc} view=${shownView} readOnly=${readOnly} titles=${titles} tags=${otherTags} terms=${terms} fileUrl=${ctx.fs.url} handle=${editor}
          onChange=${(body) => change({ body })} onToggle=${(line) => replaceText({ body: toggleTask(docRef.current.body, line) })}
          onWiki=${openWiki} onTag=${pickTag} onOpenPath=${(p) => ctx.openPath(p)} />`}
        ${doc && html`<div class="statusbar notes-status">
          <span>${stats.words} ${stats.words === 1 ? 'word' : 'words'}</span>
          <span>${stats.chars} characters</span>
          <span>${stats.minutes} min read</span>
          ${stats.tasks.total > 0 && html`<span>${stats.tasks.done}/${stats.tasks.total} tasks</span>`}
          <${Spacer} />
          ${doc.type === 'file' ? html`<span class="ellipsis" title=${doc.path}>File: ${doc.path}</span>` : current && html`<span class="notes-edited">Edited ${fmt.ago(editedAt(current))}</span>`}
          ${!readOnly && html`<${SaveState} status=${saver.status} />`}
        </div>`}
        ${focusMode && html`<${Button} class="notes-exit" small icon="minimize-2" title="Exit focus mode (Esc)" onClick=${() => setFocusMode(false)}>Exit focus<//>`}
      </div>
      ${showPanel && html`<${SidePanel} ctx=${ctx} outline=${outline} backlinks=${backlinks} mentions=${mentions}
        onLink=${(id) => { const name = doc.title.trim(); rewrite(id, (body) => linkMention(body, name)).catch((e) => ctx.toast(e.message)); }}
        item=${doc.type === 'note' ? noteRef('notes', doc.id) : fileRef(doc)} noun=${doc.type}
        onJump=${(line) => editor.current.jumpTo(line)} onOpen=${openNote} onClose=${medium ? () => setOverlay(false) : null} />`}
    </div>
  </div>`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-notes')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-notes', rel: 'stylesheet', href: '/apps/notes/style.css' }));
  render(html`<${Notes} ctx=${ctx} />`, el);
  return () => render(null, el);
}
