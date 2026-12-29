// Slides: a shelf of .deck files and an editor where you type straight onto the slide.
import { html, render, useState, useEffect, useRef, useLayoutEffect, useAutosave, SaveState, Button, IconButton, Icon, EmptyState, cls, fmt, downloadBlob } from '@os/ui';
import { Roots } from '/core/roots.js';
import { isPhone } from '/core/device.js';
import { THEMES, LAYOUTS, TRANSITIONS, TEMPLATES, blankSlide, parseDeck, serialize, uid, clampSize, slidesFromNote } from './model.js';
import { slideHTML, readList, readText, ensureSlideCss, imageUrls, fitStyle, themeStyle } from './view.js';
import { present } from './present.js';
import { deckHTML, printDeck } from './export.js';

// Text a template wrote, not the person.
const WORDING = new Set(TEMPLATES.flatMap((t) => t.slides().flatMap((s) => [s.subtitle, s.author, s.head1, s.head2, s.body, s.body2, s.title])).filter(Boolean));
const DIR = '/Documents';
const PICTURES = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'];
const deckName = (path) => path.split('/').pop().replace(/\.deck$/i, '');
const safeName = (s) => String(s).replace(/[\/\\\x00-\x1f]/g, '-').replace(/\.deck$/i, '').replace(/^\.+/, '').trim().slice(0, 80);

async function freePath(ctx, folder, name, ext, current) {
  for (let i = 1; ; i++) {
    const path = ctx.paths.join(folder, `${name}${i > 1 ? ` ${i}` : ''}${ext}`);
    if (path === current || !(await ctx.fs.exists(path))) return path;
  }
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-slides')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-slides', rel: 'stylesheet', href: '/apps/slides/style.css' }));
  ensureSlideCss();
  render(html`<${App} ctx=${ctx} />`, el);
  return () => render(null, el);
}

function App({ ctx }) {
  const [open, setOpen] = useState(() => (ctx.args.path ? { path: ctx.args.path, key: 1 } : null));
  const openDeck = (path) => { ctx.remember({ path }); setOpen((o) => (o?.path === path ? o : { path, key: (o?.key || 0) + 1 })); };
  useEffect(() => ctx.onArgs((a) => { if (a.path) openDeck(a.path); }), []);
  const close = () => { ctx.remember({}); ctx.setTitle(''); setOpen(null); };
  return open
    ? html`<${Editor} key=${open.key} ctx=${ctx} initialPath=${open.path} onClose=${close} />`
    : html`<${Shelf} ctx=${ctx} onOpen=${openDeck} />`;
}

const Mini = ({ ctx, slide, theme, number = null }) => html`<div class="slides-mini" aria-hidden="true" dangerouslySetInnerHTML=${{ __html: slideHTML(slide, { theme, number, image: imageUrls(ctx) }) }}></div>`;

// ---------------------------------------------------------------- shelf

function Shelf({ ctx, onOpen }) {
  const [decks, setDecks] = useState(null);
  const load = async () => {
    try {
      const files = (await ctx.fs.all()).filter((f) => f.type === 'file' && /\.deck$/i.test(f.name)).sort((a, b) => b.modified - a.modified);
      setDecks(await Promise.all(files.map(async (f) => {
        try { return { ...f, deck: parseDeck(await ctx.fs.readText(f.path)) }; } catch { return { ...f, deck: null }; }
      })));
    } catch (e) { ctx.toast(e.message); }
  };
  useEffect(() => {
    let t;
    load();
    const off = ctx.fs.subscribe(() => { clearTimeout(t); t = setTimeout(load, 200); });
    return () => { clearTimeout(t); off(); };
  }, []);

  const create = async (template) => {
    const typed = await ctx.prompt('Name your deck', { title: `New deck · ${template.name}`, value: template.id === 'blank' ? 'Untitled deck' : template.name, ok: 'Create' });
    const name = typed && safeName(typed);
    if (!name) return;
    const path = await freePath(ctx, DIR, name, '.deck');
    const slides = template.slides();
    if (template.id !== 'blank' && slides[0].layout === 'title') slides[0].title = name;
    await ctx.fs.write(path, serialize({ theme: template.theme, transition: 'fade', slides }));
    onOpen(path);
  };
  const fromNote = async () => {
    const notes = (await ctx.db('notes').list()).filter((n) => !n.trashed).sort((a, b) => b.updatedAt - a.updatedAt);
    const note = await ctx.modal(({ close }) => html`<h3>Make a deck from a note</h3>
      <p class="muted small">Headings become slides, list items become bullets, and “> quotes” get a slide of their own.</p>
      <div class="file-picker">
        ${!notes.length && html`<p class="muted pad">You have no notes yet. Write one in the Notes app first.</p>`}
        ${notes.map((n) => html`<button type="button" class="list-item" key=${n.id} onClick=${() => close(n)}><${Icon} name="file-text" size=${15} /><span class="grow ellipsis">${n.title || 'Untitled note'}</span></button>`)}
      </div>
      <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button></div>`);
    if (!note) return;
    const name = safeName(note.title || '') || 'Deck from a note';
    const path = await freePath(ctx, DIR, name, '.deck');
    await ctx.fs.write(path, serialize({ theme: 'fern', transition: 'fade', slides: slidesFromNote(note.title || 'Untitled', note.body) }));
    onOpen(path);
  };
  const openOther = async () => {
    const path = await ctx.pickFile({ extensions: ['.deck'], folder: DIR });
    if (path) onOpen(path);
  };
  const rename = async (f) => {
    const typed = await ctx.prompt('New name', { title: 'Rename deck', value: deckName(f.path), ok: 'Rename' });
    const name = typed && safeName(typed);
    if (!name || name === deckName(f.path)) return;
    await ctx.fs.move(f.path, await freePath(ctx, ctx.paths.dirname(f.path), name, '.deck', f.path)).catch((e) => ctx.toast(e.message));
  };
  const duplicate = async (f) => { await ctx.fs.copy(f.path, await freePath(ctx, ctx.paths.dirname(f.path), `${deckName(f.path)} copy`, '.deck')).catch((e) => ctx.toast(e.message)); };
  const trash = async (f) => {
    await ctx.fs.trash(f.path);
    ctx.toast(`“${deckName(f.path)}” moved to the trash`, { action: 'Undo', onAction: () => ctx.fs.restore(f.id).catch((e) => ctx.toast(e.message)) });
  };
  const menu = (e, f) => ctx.contextMenu(e, [
    { label: 'Open', icon: 'folder-open', onClick: () => onOpen(f.path) },
    { label: 'Rename…', icon: 'pencil', onClick: () => rename(f) },
    { label: 'Duplicate', icon: 'copy', onClick: () => duplicate(f) },
    'separator',
    { label: 'Move to trash', icon: 'trash-2', danger: true, onClick: () => trash(f) },
  ]);

  return html`<div class="app slides-app slides-shelf">
    <div class="toolbar"><strong>Slides</strong><span class="spacer"></span><${Button} icon="notebook-pen" onClick=${fromNote}>From a note<//><${Button} icon="folder-open" onClick=${openOther}>Open from Files<//></div>
    <div class="slides-scroll">
      <h3>Start a new deck</h3>
      <div class="slides-cards">
        ${TEMPLATES.map((t) => html`<button type="button" class="slides-card" key=${t.id} onClick=${() => create(t)} aria-label=${`New deck: ${t.name}`}>
          <${Mini} ctx=${ctx} theme=${t.theme} slide=${t.id === 'blank' ? blankSlide('title', { title: '+', subtitle: 'Empty deck' }) : { ...t.slides()[0], title: t.name, subtitle: t.hint }} />
          <strong>${t.name}</strong><span class="muted small">${t.hint}</span></button>`)}
      </div>
      <h3>Your decks</h3>
      ${decks && !decks.length && html`<p class="muted">No decks yet. Pick a starting point above; it is saved in Documents.</p>`}
      <div class="slides-cards">
        ${decks?.map((f) => html`<div class="slides-card-wrap" key=${f.id} onContextMenu=${(e) => menu(e, f)}>
          <button type="button" class="slides-card" onClick=${() => onOpen(f.path)} aria-label=${`Open ${deckName(f.path)}`}>
            ${f.deck ? html`<${Mini} ctx=${ctx} theme=${f.deck.theme} slide=${f.deck.slides[0]} />` : html`<div class="slides-mini broken">Cannot read this file</div>`}
            <strong class="ellipsis">${deckName(f.path)}</strong>
            <span class="muted small">${f.deck ? `${f.deck.slides.length} slide${f.deck.slides.length === 1 ? '' : 's'} · ` : ''}${fmt.ago(f.modified)}</span></button>
          <${IconButton} class="slides-more" icon="more-horizontal" title=${`Options for ${deckName(f.path)}`} onClick=${(e) => menu(e, f)} />
        </div>`)}
      </div>
    </div>
  </div>`;
}

// ---------------------------------------------------------------- choosers

const SAMPLES = {
  title: { title: 'Title', subtitle: 'Subtitle' },
  bullets: { title: 'Heading', body: 'First point\nSecond point\nThird point' },
  columns: { title: 'Compare', head1: 'One side', body: 'A point\nAnother', head2: 'Other side', body2: 'A point\nAnother' },
  image: { title: 'Picture', caption: 'With a caption' },
  quote: { quote: 'A line worth remembering.', author: 'Someone' },
  number: { number: '42', title: 'What it counts', subtitle: 'A detail' },
  section: { kicker: 'Part two', title: 'New section', subtitle: 'What follows' },
};

/** A slide of the given layout showing the current words where the layout has room for them. */
function sampleOf(layout, from) {
  const s = blankSlide(layout, SAMPLES[layout]);
  if (from) for (const k of Object.keys(SAMPLES[layout])) if (from[k]?.trim()) s[k] = from[k];
  if (from?.image) s.image = from.image;
  return s;
}

function chooser(ctx, title, options, current) {
  return ctx.modal(({ close }) => html`<h3>${title}</h3>
    <div class="slides-chooser">
      ${options.map((o) => html`<button type="button" key=${o.id} class=${cls('slides-choice', o.id === current && 'active')} aria-pressed=${o.id === current} aria-label=${o.name} onClick=${() => close(o.id)}>
        <${Mini} ctx=${ctx} slide=${o.slide} theme=${o.theme} /><span>${o.name}</span></button>`)}
    </div>
    <div class="actions"><button type="button" class="btn" onClick=${() => close(null)}>Cancel</button></div>`, { wide: true });
}

// ---------------------------------------------------------------- editor

// The words of each layout, for the ordinary text fields a phone gets under the slide. true = several lines.
const PHONE_FIELDS = {
  title: [['title', 'Title'], ['subtitle', 'Subtitle', true]],
  bullets: [['title', 'Slide title'], ['body', 'Bullet points, one per line', true]],
  columns: [['title', 'Slide title'], ['head1', 'Left heading'], ['body', 'Left points', true], ['head2', 'Right heading'], ['body2', 'Right points', true]],
  image: [['title', 'Slide title'], ['caption', 'Caption', true]],
  quote: [['quote', 'Quotation', true], ['author', 'Who said it']],
  number: [['number', 'Number'], ['title', 'What it counts'], ['subtitle', 'A detail', true]],
  section: [['kicker', 'Part'], ['title', 'Section name'], ['subtitle', 'Subtitle', true]],
};

/** A slide drawn at phone width has tiny text, so the same words can be typed here at reading size. */
function PhoneText({ slide, onInput }) {
  const box = useRef();
  useLayoutEffect(() => {
    for (const el of box.current.querySelectorAll('[name]')) if (el !== document.activeElement) el.value = slide[el.name] || '';
  }, [slide]);
  return html`<div class="slides-fields" ref=${box} role="group" aria-label="Slide text">
    ${PHONE_FIELDS[slide.layout].map(([field, label, long]) => html`<label key=${slide.id + field}>${label}
      ${long ? html`<textarea class="input" name=${field} rows=${field.startsWith('body') ? 4 : 2} onInput=${(e) => onInput(field, e.target.value)}></textarea>`
        : html`<input class="input" name=${field} autocomplete="off" onInput=${(e) => onInput(field, e.target.value)} />`}</label>`)}
  </div>`;
}

function Editor({ ctx, initialPath, onClose }) {
  const [path, setPath] = useState(initialPath);
  const [deck, setDeck] = useState(null);
  const [error, setError] = useState(null);
  const [cur, setCur] = useState(0);
  const [rev, setRev] = useState(0); // bumps whenever the slide on the canvas must be redrawn
  const [gone, setGone] = useState(false);
  const [drop, setDrop] = useState(null);
  const deckRef = useRef(null);
  const curRef = useRef(0);
  const pathRef = useRef(initialPath);
  const fileId = useRef(null);
  const goneRef = useRef(false);
  const saved = useRef([]); // the last few texts this window wrote or read: never "changes from elsewhere"
  const writing = useRef(0);
  const past = useRef([]);
  const future = useRef([]);
  const lastTag = useRef(null);
  const dragFrom = useRef(null);
  const clip = useRef(null);
  const strip = useRef();
  const stage = useRef();
  const upload = useRef();
  curRef.current = cur;

  const saver = useAutosave(ctx, async (d) => {
    if (goneRef.current) return;
    const text = serialize(d);
    remember(text);
    writing.current++;
    try { await ctx.fs.write(pathRef.current, text); } finally { writing.current--; }
  }, 500);
  const remember = (text) => { saved.current = [...saved.current.slice(-7), text]; };

  // Buttons that disable themselves, menus and toasts drop the keyboard on the page body; shortcuts must keep working.
  const refocus = () => setTimeout(() => {
    const a = document.activeElement;
    if (!a || a === document.body || !a.isConnected || a.disabled || a.closest('.toasts')) strip.current?.focus({ preventScroll: true });
  });

  const show = (d, i) => {
    deckRef.current = d;
    setDeck(d);
    if (i !== undefined) { curRef.current = Math.max(0, Math.min(i, d.slides.length - 1)); setCur(curRef.current); }
    setRev((r) => r + 1);
  };

  const load = async () => {
    try {
      const [info, text] = await Promise.all([ctx.fs.stat(pathRef.current), ctx.fs.readText(pathRef.current)]);
      fileId.current = info.id;
      remember(text);
      show(parseDeck(text), curRef.current);
    } catch (e) {
      setError(e.status === 404 ? 'This deck is no longer there.' : e instanceof SyntaxError ? 'This file is not a slide deck.' : e.message);
    }
  };
  useEffect(() => {
    load();
    return ctx.fs.subscribe(async ({ action, file }) => {
      if (!file || file.id !== fileId.current) return;
      if (action === 'delete' || action === 'purge') { goneRef.current = true; setGone(true); return; }
      goneRef.current = false;
      setGone(false);
      if (file.path && file.path !== pathRef.current) { pathRef.current = file.path; setPath(file.path); ctx.remember({ path: file.path }); }
      // Changed elsewhere (another tab, Terminal…): take the new content unless something here is unsaved.
      const busy = () => saver.dirty || writing.current > 0;
      if ((action === 'update' || action === 'restore') && !busy()) {
        const text = await ctx.fs.readText(pathRef.current).catch(() => null);
        if (text !== null && !saved.current.includes(text) && !busy()) {
          try { const d = parseDeck(text); remember(text); past.current = []; future.current = []; show(d, curRef.current); } catch {}
        }
      }
    });
  }, []);
  useEffect(() => { ctx.setTitle(deckName(path)); }, [path]);

  // ---- changes, history

  const change = (make, { tag = null, redraw = true, select } = {}) => {
    const prev = deckRef.current;
    const next = make(prev);
    if (!next || next === prev) return;
    const now = Date.now();
    if (!(tag && lastTag.current?.tag === tag && now - lastTag.current.at < 1500)) {
      past.current.push({ deck: prev, cur: curRef.current });
      if (past.current.length > 200) past.current.shift();
    }
    lastTag.current = tag ? { tag, at: now } : null;
    future.current = [];
    deckRef.current = next;
    setDeck(next);
    saver.queue(next);
    if (redraw) setRev((r) => r + 1);
    if (select !== undefined) { curRef.current = select; setCur(select); }
    if (!tag) refocus();
  };
  const travel = (from, to) => {
    const step = from.current.pop();
    if (!step) return;
    to.current.push({ deck: deckRef.current, cur: curRef.current });
    lastTag.current = null;
    show(step.deck, step.cur);
    saver.queue(step.deck);
    refocus();
  };
  const undo = () => travel(past, future);
  const redo = () => travel(future, past);

  const patch = (i, values, opts) => change((d) => ({ ...d, slides: d.slides.map((s, j) => (j === i ? { ...s, ...values } : s)) }), opts);
  const select = (i) => {
    const d = deckRef.current;
    if (!d) return;
    lastTag.current = null;
    curRef.current = Math.max(0, Math.min(d.slides.length - 1, i));
    setCur(curRef.current);
    requestAnimationFrame(() => strip.current?.children[curRef.current]?.scrollIntoView({ block: 'nearest' }));
  };
  const focusFirst = () => setTimeout(() => {
    const el = stage.current?.querySelector('[data-field]');
    if (!el) return;
    el.focus();
    const range = document.createRange();
    range.selectNodeContents(el.dataset.list ? el.lastElementChild || el : el);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }, 30);

  const insert = (slide, after = curRef.current) => {
    change((d) => ({ ...d, slides: [...d.slides.slice(0, after + 1), slide, ...d.slides.slice(after + 1)] }), { select: after + 1 });
    requestAnimationFrame(() => strip.current?.children[after + 1]?.scrollIntoView({ block: 'nearest' }));
  };
  const add = (layout = 'bullets') => { insert(blankSlide(layout)); focusFirst(); };
  const duplicate = (i = curRef.current) => insert({ ...deckRef.current.slides[i], id: uid() }, i);
  const remove = (i = curRef.current) => {
    const slide = deckRef.current.slides[i];
    const only = deckRef.current.slides.length === 1;
    change((d) => ({ ...d, slides: only ? [blankSlide('title')] : d.slides.filter((_, j) => j !== i) }), { select: Math.max(0, i >= deckRef.current.slides.length - 1 ? i - 1 : i) });
    ctx.toast(`Slide ${i + 1} deleted`, {
      action: 'Undo',
      onAction: () => change((d) => (d.slides.some((s) => s.id === slide.id) ? d : { ...d, slides: only ? [slide] : [...d.slides.slice(0, i), slide, ...d.slides.slice(i)] }), { select: i }),
    });
  };
  const move = (from, to) => {
    const n = deckRef.current.slides.length;
    if (to < 0 || to >= n || from === to) return;
    change((d) => {
      const slides = d.slides.slice();
      slides.splice(to, 0, ...slides.splice(from, 1));
      return { ...d, slides };
    }, { select: to });
  };

  /** Keeps a slide to paste. Its words go to the system clipboard, so an older picture there cannot win the next Ctrl+V. */
  const copy = (i) => {
    const s = deckRef.current.slides[i];
    clip.current = s;
    navigator.clipboard?.writeText(s.title || s.quote || 'Slide').catch(() => {});
  };

  // ---- pictures

  const setPicture = (file) => {
    const i = curRef.current;
    const s = deckRef.current.slides[i];
    const empty = ['title', 'subtitle', 'body', 'body2', 'quote', 'number', 'caption'].every((k) => !s[k].trim());
    if (s.layout === 'image') patch(i, { image: file });
    else if (empty) patch(i, { layout: 'image', image: file });
    else insert(blankSlide('image', { image: file }), i);
  };
  const pickPicture = async () => {
    const file = await ctx.pickFile({ extensions: PICTURES, folder: '/Pictures' });
    if (file) setPicture(file);
  };
  const uploadPicture = async (blob) => {
    if (!blob || !blob.type.startsWith('image/')) return ctx.toast('That is not a picture.');
    const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg' }[blob.type];
    if (!ext) return ctx.toast('Use a PNG, JPEG, GIF, WebP or SVG picture.');
    const name = safeName((blob.name || 'Pasted picture').replace(/\.[a-z0-9]+$/i, '')) || 'Picture';
    try {
      const file = await freePath(ctx, '/Pictures', name, ext);
      await ctx.fs.write(file, blob);
      setPicture(file);
    } catch (e) { ctx.toast('Could not add the picture: ' + e.message); }
  };

  // ---- files, export, present

  const rename = async (value) => {
    const name = safeName(value);
    if (!name || name === deckName(pathRef.current)) return deckName(pathRef.current);
    try {
      await saver.flush();
      const to = await freePath(ctx, ctx.paths.dirname(pathRef.current), name, '.deck', pathRef.current);
      await ctx.fs.move(pathRef.current, to);
      pathRef.current = to;
      setPath(to);
      ctx.remember({ path: to });
      return deckName(to);
    } catch (e) { ctx.toast(e.message); return deckName(pathRef.current); }
  };
  const start = (from = curRef.current) => {
    if (!deckRef.current || document.querySelector('.sp')) return;
    saver.flush();
    document.activeElement?.blur?.();
    present({ deck: deckRef.current, start: from, image: imageUrls(ctx), onExit: (i) => { select(i); ctx.window.focus(); strip.current?.focus({ preventScroll: true }); } });
  };
  const exportMenu = (e) => {
    const title = deckName(pathRef.current);
    const fail = (err) => ctx.toast('Export failed: ' + err.message);
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: r.left, y: r.bottom + 4 }, [
      { label: 'Download as a web page (.html)', icon: 'download', onClick: () => deckHTML(deckRef.current, ctx, { title }).then((h) => downloadBlob(`${title}.html`, h, 'text/html')).catch(fail) },
      { label: 'Save the web page to Files', icon: 'folder', onClick: () => deckHTML(deckRef.current, ctx, { title }).then(async (h) => {
        const out = await ctx.saveFile({ defaultName: `${title}.html`, extensions: ['.html'], folder: DIR });
        if (!out) return;
        await ctx.fs.write(out, h);
        ctx.toast(`Saved ${out}`, { action: 'Show in Files', onAction: () => ctx.openApp('files', { path: ctx.paths.dirname(out), select: out }) });
      }).catch(fail) },
      'separator',
      { label: 'Print or save as PDF', icon: 'printer', onClick: () => printDeck(deckRef.current, ctx, { title }).catch(fail) },
      { label: 'Print with speaker notes', icon: 'sticky-note', onClick: () => printDeck(deckRef.current, ctx, { title, notes: true }).catch(fail) },
      'separator',
      { label: 'Download the deck file (.deck)', icon: 'file-text', onClick: () => downloadBlob(`${title}.deck`, serialize(deckRef.current), 'application/json') },
    ]);
  };

  // Ctrl+V works wherever the focus is in this window, the thumbnails included.
  useEffect(() => {
    const onPaste = (e) => {
      if (!ctx.window.isFocused() || !(e.target === document.body || ctx.window.el.contains(e.target))) return;
      const picture = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith('image/'));
      if (picture) { e.preventDefault(); uploadPicture(picture); }
      else if (clip.current && strip.current?.contains(document.activeElement)) { e.preventDefault(); insert({ ...clip.current, id: uid() }); }
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
  }, []);

  useEffect(() => {
    const offs = [
      ctx.shortcut('ctrl+z', undo), ctx.shortcut('ctrl+shift+z', redo), ctx.shortcut('ctrl+y', redo),
      ctx.shortcut('ctrl+s', () => { saver.flush(); ctx.toast('Saved. Slides also saves by itself.'); }),
      ctx.shortcut('ctrl+enter', () => start()), ctx.shortcut('f5', () => start(0)),
      ctx.shortcut('ctrl+m', () => add()), ctx.shortcut('ctrl+d', () => duplicate()),
      ctx.shortcut('pageup', () => select(curRef.current - 1)), ctx.shortcut('pagedown', () => select(curRef.current + 1)),
    ];
    return () => offs.forEach((off) => off());
  }, []);

  if (error) return html`<div class="app slides-app"><${EmptyState} icon="alert-triangle" title=${error} hint=${path} /><div class="slides-center"><${Button} onClick=${onClose}>Back to your decks<//></div></div>`;
  if (!deck) return html`<div class="app slides-app"><div class="pad muted">Opening…</div></div>`;

  const index = Math.min(cur, deck.slides.length - 1);
  const slide = deck.slides[index];

  const chooseLayout = async (isNew) => {
    const id = await chooser(ctx, isNew ? 'New slide' : 'Layout of this slide',
      LAYOUTS.map((l) => ({ ...l, theme: deck.theme, slide: sampleOf(l.id, isNew ? null : slide) })), isNew ? null : slide.layout);
    if (!id) return;
    if (isNew) return add(id);
    // Words follow the slide to the fields the new layout shows.
    const s = deckRef.current.slides[curRef.current];
    const values = { layout: id };
    if (id === 'quote' && !s.quote) Object.assign(values, { quote: s.title || s.body });
    if (s.layout === 'quote' && id !== 'quote' && !s.title) values.title = s.quote;
    patch(curRef.current, values);
  };
  const chooseTheme = async () => {
    const id = await chooser(ctx, 'Theme for the whole deck', THEMES.map((t) => ({ id: t.id, name: t.name, theme: t.id, slide })), deck.theme);
    if (id) change((d) => ({ ...d, theme: id }));
  };
  const transitionMenu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: r.left, y: r.bottom + 4 }, [
      ...TRANSITIONS.map((t) => ({ label: `All slides: ${t.name}`, checked: deck.transition === t.id, onClick: () => change((d) => ({ ...d, transition: t.id })) })),
      'separator',
      { label: 'This slide: same as the deck', checked: !slide.transition, onClick: () => patch(index, { transition: '' }) },
      ...TRANSITIONS.map((t) => ({ label: `This slide: ${t.name}`, checked: slide.transition === t.id, onClick: () => patch(index, { transition: t.id }) })),
    ]);
  };
  const slideMenu = (e, i) => {
    select(i);
    const s = deck.slides[i];
    ctx.contextMenu(e, [
      { label: 'New slide after this', icon: 'plus', hint: 'Ctrl+M', onClick: () => add() },
      { label: 'Duplicate', icon: 'layers', hint: 'Ctrl+D', onClick: () => duplicate(i) },
      { label: 'Copy', icon: 'copy', hint: 'Ctrl+C', onClick: () => copy(i) },
      { label: 'Paste after', icon: 'clipboard', hint: 'Ctrl+V', disabled: !clip.current, onClick: () => insert({ ...clip.current, id: uid() }, i) },
      { label: isPhone() ? 'Move earlier' : 'Move up', icon: isPhone() ? 'arrow-left' : 'arrow-up', disabled: i === 0, onClick: () => move(i, i - 1) },
      { label: isPhone() ? 'Move later' : 'Move down', icon: isPhone() ? 'arrow-right' : 'arrow-down', disabled: i === deck.slides.length - 1, onClick: () => move(i, i + 1) },
      { label: 'Skip when presenting', checked: s.skip, onClick: () => patch(i, { skip: !s.skip }) },
      { label: 'Present from here', icon: 'play', onClick: () => start(i) },
      'separator',
      { label: 'Delete', icon: 'trash-2', danger: true, hint: 'Del', onClick: () => remove(i) },
    ]);
  };
  const stripKeys = (e) => {
    const k = e.key;
    const i = curRef.current;
    const mod = e.ctrlKey || e.metaKey;
    if (e.altKey) return;
    if (mod && e.shiftKey && (k === 'ArrowUp' || k === 'ArrowDown')) move(i, i + (k === 'ArrowUp' ? -1 : 1));
    else if (mod && k.toLowerCase() === 'c') copy(i);
    else if (mod && k.toLowerCase() === 'v') return; // the paste event decides: a picture, or the copied slide
    else if (mod) return;
    else if (k === 'ArrowUp' || k === 'ArrowLeft') select(i - 1);
    else if (k === 'ArrowDown' || k === 'ArrowRight') select(i + 1);
    else if (k === 'Home') select(0);
    else if (k === 'End') select(deckRef.current.slides.length - 1);
    else if (k === 'Delete' || k === 'Backspace') remove(i);
    else if (k === 'Enter') { if (e.target.closest('button')) return; focusFirst(); }
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const dnd = (i) => ({
    draggable: true,
    onDragStart: (e) => { dragFrom.current = i; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `slide ${i + 1}`); },
    onDragOver: (e) => {
      if (dragFrom.current === null) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      const after = e.clientY > r.top + r.height / 2;
      if (drop?.i !== i || drop.after !== after) setDrop({ i, after });
    },
    onDrop: (e) => {
      const from = dragFrom.current;
      if (from === null) return;
      e.preventDefault();
      const r = e.currentTarget.getBoundingClientRect();
      let to = i + (e.clientY > r.top + r.height / 2 ? 1 : 0);
      if (from < to) to--;
      dragFrom.current = null;
      setDrop(null);
      move(from, to);
    },
    onDragEnd: () => { dragFrom.current = null; setDrop(null); },
  });

  /** A phone's top bar keeps New slide and Present; the rest of the buttons live here. */
  const phoneMore = (e) => {
    const at = { currentTarget: e.currentTarget };
    ctx.contextMenu(e, [
      { label: 'Layout…', icon: 'layout-grid', onClick: () => chooseLayout(false) },
      { label: 'Theme…', icon: 'brush', onClick: chooseTheme },
      { label: 'Transition…', icon: 'sparkles', onClick: () => transitionMenu(at) },
      { label: 'Picture from Files…', icon: 'image', onClick: pickPicture },
      { label: 'Upload a picture…', icon: 'upload', onClick: () => upload.current.click() },
      'separator',
      { label: 'Redo', icon: 'redo-2', disabled: !future.current.length, onClick: redo },
      { label: 'Export and print…', icon: 'download', onClick: () => exportMenu(at) },
    ]);
  };
  const phone = isPhone();

  return html`<div class="app slides-app">
    <div class="toolbar slides-toolbar">
      <${IconButton} icon="arrow-left" title="Back to your decks" onClick=${async () => { await saver.flush(); onClose(); }} />
      <${NameBox} name=${deckName(path)} onRename=${rename} />
      ${phone ? html`
        <${IconButton} icon="undo-2" title="Undo" disabled=${!past.current.length} onClick=${undo} />
        <${IconButton} icon="plus" title="New slide" onClick=${() => chooseLayout(true)} />
        <${IconButton} icon="more-horizontal" title="More: layout, theme, picture, export" onClick=${phoneMore} />` : html`
      <span class="slides-group">
        <${Button} icon="plus" title="New slide (Ctrl+M)" onClick=${() => chooseLayout(true)}><span class="slides-label">New slide</span><//>
        <${Button} icon="layout-grid" title="Change the layout of this slide" onClick=${() => chooseLayout(false)}><span class="slides-label">Layout</span><//>
        <${Button} icon="brush" title="Colour theme" onClick=${chooseTheme}><span class="slides-label">Theme</span><//>
        <${Button} icon="sparkles" title="Transitions" onClick=${transitionMenu}><span class="slides-label">Transition</span><//>
        <${Button} icon="image" title="Add a picture" onClick=${(e) => { const r = e.currentTarget.getBoundingClientRect(); ctx.contextMenu({ x: r.left, y: r.bottom + 4 }, [
          { label: 'From Files…', icon: 'folder-open', onClick: pickPicture },
          { label: 'Upload from this computer…', icon: 'upload', onClick: () => upload.current.click() },
        ]); }}><span class="slides-label">Picture</span><//>
      </span>
      <${IconButton} icon="undo-2" title="Undo (Ctrl+Z)" disabled=${!past.current.length} onClick=${undo} />
      <${IconButton} icon="redo-2" title="Redo (Ctrl+Shift+Z)" disabled=${!future.current.length} onClick=${redo} />
      <span class="spacer"></span>
      <span class="slides-save"><${SaveState} status=${saver.status} /></span>
      <${Button} icon="download" title="Export and print" onClick=${exportMenu}><span class="slides-label">Export</span><//>`}
      <${Button} icon="play" variant="primary" title="Present full screen from this slide (Ctrl+Enter)" onClick=${() => start()}>Present<//>
    </div>
    ${gone && html`<div class="slides-banner" role="alert">This deck was moved to the trash. Changes are not being saved.
      <${Button} small onClick=${() => ctx.fs.restore(fileId.current).then(() => { goneRef.current = false; setGone(false); saver.queue(deckRef.current); }).catch((e) => ctx.toast(e.message))}>Restore it<//></div>`}
    <div class="slides-body">
      <div class="slides-side">
        <ol class="slides-strip" ref=${strip} tabindex="0" aria-label="Slides" onKeyDown=${stripKeys}>
          ${deck.slides.map((s, i) => html`<li key=${s.id} class=${cls('slides-thumb', i === index && 'active', s.skip && 'skipped', drop?.i === i && (drop.after ? 'drop-after' : 'drop-before'))}
            aria-label=${`Slide ${i + 1}${s.skip ? ' (skipped)' : ''}`} aria-current=${i === index ? 'true' : undefined} ...${dnd(i)}
            onClick=${() => { select(i); strip.current.focus({ preventScroll: true }); }} onContextMenu=${(e) => slideMenu(e, i)}>
            <span class="slides-n">${i + 1}</span><${Mini} ctx=${ctx} slide=${s} theme=${deck.theme} number=${deck.numbers ? i + 1 : null} /></li>`)}
        </ol>
        <div class="slides-side-actions">
          <${IconButton} icon="plus" title="Add slide" onClick=${() => add()} />
          <${IconButton} icon="copy" title="Duplicate slide (Ctrl+D)" onClick=${() => duplicate()} />
          <${IconButton} icon="trash-2" title="Delete slide" onClick=${() => remove()} />
        </div>
      </div>
      <div class="slides-main">
        <${Canvas} ctx=${ctx} slide=${slide} theme=${deck.theme} rev=${rev} stageRef=${stage} number=${deck.numbers ? index + 1 : null}
          onField=${(field, value) => patch(curRef.current, { [field]: value }, { tag: `${slide.id}:${field}`, redraw: false })}
          onPick=${pickPicture} onUpload=${uploadPicture} onLeave=${() => strip.current.focus({ preventScroll: true })} />
        <div class="slides-under">
          <span class="muted small">Slide ${index + 1} of ${deck.slides.length} · ${LAYOUTS.find((l) => l.id === slide.layout).name}</span>
          <span class="spacer"></span>
          <${Button} small title="Smaller text on this slide" aria-label="Smaller text" disabled=${slide.size <= -3} onClick=${() => patch(index, { size: clampSize(slide.size - 1) })}>A−<//>
          <${Button} small title="Larger text on this slide" aria-label="Larger text" disabled=${slide.size >= 3} onClick=${() => patch(index, { size: clampSize(slide.size + 1) })}>A+<//>
          ${slide.layout !== 'number' && slide.layout !== 'image' && html`<${Button} small active=${slide.center} aria-pressed=${slide.center} title="Centre the words on this slide" onClick=${() => patch(index, { center: !slide.center })}>Centre<//>`}
          <${Button} small active=${deck.numbers} aria-pressed=${!!deck.numbers} title="Show slide numbers on every slide" onClick=${() => change((d) => ({ ...d, numbers: !d.numbers }))}>Numbers<//>
          ${(slide.layout === 'bullets' || slide.layout === 'columns') && html`
            <${Button} small active=${slide.reveal} aria-pressed=${slide.reveal} title="While presenting, show one bullet per click" onClick=${() => patch(index, { reveal: !slide.reveal })}>One by one<//>`}
          ${slide.layout === 'image' && slide.image && html`
            <${Button} small onClick=${pickPicture}>Replace picture<//>
            <${Button} small title="Switch between filling the frame and showing the whole picture" onClick=${() => patch(index, { fit: slide.fit === 'cover' ? 'contain' : 'cover' })}>${slide.fit === 'cover' ? 'Show whole picture' : 'Fill the frame'}<//>`}
        </div>
        ${phone && html`<${PhoneText} slide=${slide} onInput=${(field, value) => patch(curRef.current, { [field]: value }, { tag: `${slide.id}:${field}` })} />`}
        <${Notes} slide=${slide} rev=${rev} onInput=${(value) => patch(curRef.current, { notes: value }, { tag: `${slide.id}:notes`, redraw: false })} />
        ${fileId.current && html`<${Roots} ctx=${ctx} item=${`file:${fileId.current}`} class="slides-roots" />`}
      </div>
    </div>
    <input type="file" accept="image/*" hidden ref=${upload} aria-label="Picture file" onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) uploadPicture(f); }} />
  </div>`;
}

function NameBox({ name, onRename }) {
  const ref = useRef();
  useLayoutEffect(() => { if (document.activeElement !== ref.current) ref.current.value = name; }, [name]);
  const commit = async () => { const next = await onRename(ref.current.value); if (ref.current) ref.current.value = next; };
  return html`<input ref=${ref} class="input slides-name" aria-label="Deck name" title="Rename the deck" spellcheck=${false}
    onBlur=${commit} onKeyDown=${(e) => { if (e.key === 'Enter') e.target.blur(); if (e.key === 'Escape') { e.stopPropagation(); e.target.blur(); } }} />`;
}

function Notes({ slide, rev, onInput }) {
  const ref = useRef();
  useLayoutEffect(() => { if (ref.current.value !== slide.notes) ref.current.value = slide.notes; }, [slide.id, rev]);
  return html`<textarea ref=${ref} class="slides-notes input" aria-label="Speaker notes" placeholder=${isPhone() ? 'Speaker notes: only you see these' : 'Speaker notes: only you see these (press N while presenting)'} onInput=${(e) => onInput(e.target.value)}></textarea>`;
}

/** The slide being edited. Its DOM is written only when `rev` or the slide changes, never while you type. */
function Canvas({ ctx, slide, theme, rev, number, stageRef, onField, onPick, onUpload, onLeave }) {
  const area = useRef();
  const [scale, setScale] = useState(0.5);
  const latest = useRef(slide);
  latest.current = slide;

  useLayoutEffect(() => {
    const fit = () => {
      const { clientWidth: w, clientHeight: h } = area.current;
      const edge = isPhone() ? 8 : 28;
      if (w && h) setScale(Math.max(0.1, Math.min((w - edge) / 1280, (h - (isPhone() ? 8 : 24)) / 720)));
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(area.current);
    return () => ro.disconnect();
  }, []);

  useLayoutEffect(() => {
    const holder = stageRef.current.firstElementChild;
    const active = holder.contains(document.activeElement) ? document.activeElement.dataset.field : null;
    holder.innerHTML = slideHTML(slide, { theme, number, editable: true, image: imageUrls(ctx) });
    const img = holder.querySelector('.sl-pic img');
    if (img) img.onerror = () => { img.replaceWith(Object.assign(document.createElement('button'), { type: 'button', className: 'sl-pick', textContent: 'Picture not found. Choose another' })); holder.querySelector('.sl-pick').dataset.action = 'pick'; };
    if (active) {
      const el = holder.querySelector(`[data-field="${active}"]`);
      if (el) {
        el.focus({ preventScroll: true });
        getSelection().selectAllChildren(el.dataset.list ? el.lastElementChild || el : el);
        getSelection().collapseToEnd();
      }
    }
  }, [slide.id, slide.layout, slide.image, slide.fit, theme, number, rev]);

  const commit = (el) => {
    const list = !!el.dataset.list;
    if (list && !el.querySelector('li')) {
      // Everything was deleted: keep one empty bullet to type into.
      const li = document.createElement('li');
      li.append(el.textContent || document.createElement('br'));
      el.replaceChildren(li);
      getSelection().selectAllChildren(li);
      getSelection().collapseToEnd();
    }
    let value = list ? readList(el) : readText(el);
    if (!list && value === '' && el.childNodes.length) el.textContent = '';
    el.classList.toggle('is-empty', !value.trim());
    onField(el.dataset.field, value);
    el.closest('.sl').style.cssText = `${themeStyle(theme)};${fitStyle({ ...latest.current, [el.dataset.field]: value })}`;
  };
  const fieldOf = (e) => e.target.closest?.('[data-field]');

  const keys = (e) => {
    const el = fieldOf(e);
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); e.target.blur(); onLeave(); return; }
    if (!el || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Tab' && el.dataset.list) {
      let node = getSelection().anchorNode;
      while (node && node !== el && node.nodeName !== 'LI') node = node.parentNode;
      if (node?.nodeName !== 'LI') return;
      if (e.shiftKey && !node.classList.contains('lvl2')) return; // let Shift+Tab leave the list
      if (!e.shiftKey && node.classList.contains('lvl2')) return; // a second Tab moves on
      e.preventDefault();
      node.classList.toggle('lvl2', !e.shiftKey);
      commit(el);
    } else if (e.key === 'Enter' && !el.dataset.list && !e.shiftKey) {
      if (el.dataset.multi) {
        if (el.contentEditable !== 'plaintext-only') { e.preventDefault(); document.execCommand('insertLineBreak'); }
        return;
      }
      e.preventDefault();
      const fields = [...stageRef.current.querySelectorAll('[data-field]')];
      const next = fields[fields.indexOf(el) + 1];
      if (next) {
        next.focus();
        getSelection().selectAllChildren(next.dataset.list ? next.lastElementChild || next : next);
        if (!WORDING.has(next.textContent)) getSelection().collapseToEnd(); // template wording stays selected, so typing replaces it
      } else el.blur();
    }
  };
  const paste = (e) => {
    if ([...(e.clipboardData?.files || [])].some((f) => f.type.startsWith('image/'))) return; // the editor takes pictures
    if (!fieldOf(e)) return;
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    document.execCommand('insertText', false, text);
  };

  return html`<div class="slides-canvas" ref=${area}
    onDragOver=${(e) => { if ([...e.dataTransfer.types].includes('Files')) e.preventDefault(); }}
    onDrop=${(e) => { const f = e.dataTransfer.files[0]; if (f) { e.preventDefault(); onUpload(f); } }}>
    <div class="slides-stage" ref=${stageRef} style=${`width:${1280 * scale}px;height:${720 * scale}px`}
      onInput=${(e) => { const el = fieldOf(e); if (el) commit(el); }} onKeyDown=${keys} onPaste=${paste}
      onClick=${(e) => { if (e.target.closest('[data-action="pick"]')) onPick(); }}>
      <div class="slides-scale" style=${`transform:scale(${scale})`}></div>
    </div>
  </div>`;
}
