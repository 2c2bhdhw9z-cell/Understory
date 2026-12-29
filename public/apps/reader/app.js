// Reader: a calm room for .md, .txt and .html files with themes, contents, bookmarks, highlights, search and read aloud.
import {
  html, render, useState, useEffect, useLayoutEffect, useRef, useCollection, usePref, useAutosave,
  Button, IconButton, Icon, Segmented, EmptyState, cls, fmt,
} from '@os/ui';
import SAMPLE from './sample.js';
import { isPhone, isTouch } from '/core/device.js';
import { toHtml, blocksOf, topOf, topBlock, offsetIn, wrap, locate, matches, MAX_BYTES, TYPES } from './book.js';

const COLORS = [{ v: 'gold', name: 'Gold' }, { v: 'leaf', name: 'Leaf' }, { v: 'rose', name: 'Rose' }];
const newId = () => Math.random().toString(36).slice(2, 10);
const synth = window.speechSynthesis;

function resolvePath(folder, src) {
  const out = src.startsWith('/') ? [] : folder.split('/').filter(Boolean);
  for (const part of src.split(/[?#]/)[0].split('/')) {
    if (part === '..') out.pop(); else if (part && part !== '.') out.push(part);
  }
  try { return '/' + out.map(decodeURIComponent).join('/'); } catch { return '/' + out.join('/'); }
}

/** Short pieces, because some speech voices stop in the middle of a long one. */
const sentences = (text) => (text.replace(/\s+/g, ' ').match(/[^.!?]+[.!?]*["”’)]*\s*/g) || [text]).reduce((out, s) => {
  if (out.length && out.at(-1).length + s.length < 220) out[out.length - 1] += s; else out.push(s);
  return out;
}, []);

function MarkForm({ close, mark, draft, typing }) {
  const [note, setNoteState] = useState(draft.note);
  const [color, setColorState] = useState(draft.color);
  const setNote = (v) => { draft.note = v; setNoteState(v); };
  const setColor = (v) => { draft.color = v; setColorState(v); };
  const area = useRef();
  // A phone raises the keyboard only when asked for a note, not to recolour or remove a highlight.
  useEffect(() => { if (typing || !isPhone()) area.current.focus(); }, []);
  return html`<form class="reader-markform" onSubmit=${(e) => { e.preventDefault(); close({ note: note.trim(), color }); }}>
    <h3>Highlight</h3>
    <blockquote>${mark.text.length > 300 ? mark.text.slice(0, 300) + '…' : mark.text}</blockquote>
    <label>Note<textarea ref=${area} class="input" rows="4" value=${note} onInput=${(e) => setNote(e.target.value)}
      onKeyDown=${(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) close({ note: note.trim(), color }); }}></textarea></label>
    <div class="row" role="radiogroup" aria-label="Highlight colour">${COLORS.map((c) => html`<button type="button" key=${c.v} role="radio" aria-checked=${color === c.v} title=${c.name} aria-label=${c.name} class=${cls('reader-swatch', 'reader-hl-' + c.v, color === c.v && 'on')} onClick=${() => setColor(c.v)}></button>`)}</div>
    <div class="actions"><button type="button" class="btn btn-danger" onClick=${() => close('remove')}>Remove highlight</button>
      <button type="button" class="btn" onClick=${() => close('cancel')}>Cancel</button><button class="btn btn-primary">Save</button></div>
  </form>`;
}

function Book({ ctx, book, col, back, openPath }) {
  const [rec, setRec] = useState(book.rec);
  const live = useRef(rec);
  live.current = rec;
  const [theme, setTheme] = usePref(ctx, 'theme', 'paper');
  const [size, setSize] = usePref(ctx, 'size', 18);
  const [width, setWidth] = usePref(ctx, 'width', 'medium');
  const [spacing, setSpacing] = usePref(ctx, 'spacing', 'normal');
  const [face, setFace] = usePref(ctx, 'face', 'serif');
  const [rate, setRate] = usePref(ctx, 'rate', 1);
  const [panel, setPanel] = useState(null);
  const [looks, setLooks] = useState(false);
  const [find, setFind] = useState(null); // {q, i, n} while the search bar is open
  const [pop, setPop] = useState(null); // toolbar over a selection
  const [toc, setToc] = useState([]);
  const [left, setLeft] = useState([]);
  const [lost, setLost] = useState([]);
  const [top, setTop] = useState(rec.block || 0);
  const [voices, setVoices] = useState(() => synth?.getVoices() || []);
  const [speech, setSpeech] = useState(null); // {block, paused}
  const scroller = useRef();
  const content = useRef();
  const blocks = useRef([]);
  const topRef = useRef(rec.block || 0);
  const within = useRef(rec.within); // how far into that block the page is scrolled, as a share of its height
  const shell = useRef();
  const findInput = useRef();
  const placed = useRef(false);
  const generation = useRef(0);
  const speaking = useRef(null);
  const saver = useAutosave(ctx, (r) => col.put(r.id, r), 500);

  const patch = (p) => {
    const next = { ...live.current, ...p };
    if (p.highlights) next.notesText = p.highlights.map((h) => `${h.text} ${h.note}`).join(' · ').slice(0, 20000);
    live.current = next;
    setRec(next);
    saver.queue(next);
  };
  // The same book changed in another tab.
  useEffect(() => col.subscribe((ev) => { if (ev.id === book.rec.id && ev.doc && ev.origin !== ctx.window.id && !saver.dirty) setRec(ev.doc); }), []);

  // ------------------------------------------------------------ the page
  useLayoutEffect(() => {
    const el = content.current;
    const keep = scroller.current.scrollTop;
    el.innerHTML = book.html;
    const folder = book.rec.path ? ctx.paths.dirname(book.rec.path) : '/';
    for (const img of el.querySelectorAll('img')) {
      const src = img.getAttribute('src') || '';
      // Pictures on other sites would tell them what you are reading.
      if (/^(https?:)?\/\//i.test(src)) img.replaceWith(`[picture: ${img.getAttribute('alt') || 'on another site'}]`);
      else if (src && !/^data:/i.test(src)) img.src = ctx.fs.url(resolvePath(folder, src));
    }
    blocks.current = blocksOf(el);
    // Words from each block to the end, for the time left.
    const counts = blocks.current.map((b) => b.textContent.trim().split(/\s+/).length);
    for (let i = counts.length - 2; i >= 0; i--) counts[i] += counts[i + 1];
    setLeft(counts);
    const full = el.textContent;
    const gone = [];
    for (const h of rec.highlights || []) {
      const at = locate(full, h);
      if (at < 0) gone.push(h.id);
      else wrap(el, at, at + h.text.length, () => Object.assign(document.createElement('mark'), { className: `reader-hl reader-hl-${h.color}${h.note ? ' noted' : ''}`, title: h.note || 'Highlight: click to edit' })).forEach((m) => { m.dataset.h = h.id; });
    }
    setLost(gone);
    if (find?.q) {
      const hits = matches(full, find.q);
      hits.forEach((at, i) => wrap(el, at, at + find.q.length, () => Object.assign(document.createElement('mark'), { className: 'reader-hit' })).forEach((m) => { m.dataset.hit = i; }));
    }
    if (speaking.current !== null) blocks.current[speaking.current]?.classList.add('reader-speaking');
    setToc(blocks.current.map((b, i) => ({ i, level: Number(b.tagName[1]), text: b.textContent })).filter((t) => /^H[1-3]$/.test(blocks.current[t.i].tagName)));
    scroller.current.scrollTop = keep;
  }, [book.html, rec.highlights, find?.q]);

  const goBlock = (i) => {
    const b = blocks.current[i];
    if (!b) return;
    scroller.current.scrollTop = i === 0 ? 0 : topOf(b, scroller.current) - 8;
    setPanel((p) => (ctx.window.el.offsetWidth < 700 ? null : p));
  };
  // Put the reader back where they were, and keep that line in place when the page reflows.
  useLayoutEffect(() => {
    let lastSize = '';
    const ro = new ResizeObserver(() => {
      const s = scroller.current;
      const key = `${s.clientWidth}x${content.current.offsetHeight}`;
      if (!s.clientHeight || key === lastSize) return;
      lastSize = key;
      const i = placed.current ? topRef.current : live.current.block || 0;
      const b = blocks.current[i];
      if (b) s.scrollTop = within.current === undefined ? (i === 0 ? 0 : topOf(b, s) - 8) : topOf(b, s) + within.current * b.offsetHeight;
      placed.current = true;
      // A text that fits on the screen has been seen whole.
      if (s.scrollHeight - s.clientHeight <= 4 && live.current.progress !== 1) patch({ progress: 1 });
    });
    ro.observe(scroller.current);
    ro.observe(content.current);
    scroller.current.focus({ preventScroll: true });
    return () => ro.disconnect();
  }, []);

  const onScroll = () => {
    const s = scroller.current;
    setPop(null);
    if (!placed.current) return;
    const i = topBlock(blocks.current, s);
    topRef.current = i;
    setTop(i);
    const b = blocks.current[i];
    within.current = b ? Math.round(((s.scrollTop - topOf(b, s)) / Math.max(1, b.offsetHeight)) * 1000) / 1000 : 0;
    const max = s.scrollHeight - s.clientHeight;
    const progress = max > 4 ? Math.round(Math.min(1, s.scrollTop / max) * 1000) / 1000 : 1;
    if (i !== live.current.block || progress !== live.current.progress || within.current !== live.current.within) patch({ block: i, progress, within: within.current });
  };

  // ------------------------------------------------------------ highlights and bookmarks
  const onSelect = () => setTimeout(() => {
    const sel = getSelection();
    const el = content.current;
    if (!el || !sel.rangeCount || sel.isCollapsed || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) return setPop(null);
    const r = sel.getRangeAt(0);
    let start = offsetIn(el, r.startContainer, r.startOffset);
    let end = offsetIn(el, r.endContainer, r.endOffset);
    let text = el.textContent.slice(start, end);
    start += text.length - text.trimStart().length;
    text = text.trim();
    end = start + text.length;
    if (!text) return setPop(null);
    const box = r.getBoundingClientRect();
    const frame = shell.current.getBoundingClientRect();
    setPop({ start, end, text: text.slice(0, 2000), x: Math.max(8, Math.min(frame.width - 250, box.left - frame.left)), y: box.top - frame.top > 46 ? box.top - frame.top - 42 : box.bottom - frame.top + 6 });
  }, 0);
  // A finger adjusts a selection with the system's handles, which send no touch events to the page.
  useEffect(() => {
    if (!isTouch()) return;
    let timer;
    const changed = () => { clearTimeout(timer); timer = setTimeout(onSelect, 350); };
    document.addEventListener('selectionchange', changed);
    return () => { clearTimeout(timer); document.removeEventListener('selectionchange', changed); };
  }, []);
  const editMark = async (id, typing) => {
    const mark = (live.current.highlights || []).find((h) => h.id === id);
    if (!mark) return;
    const draft = { note: mark.note || '', color: mark.color };
    let out = await ctx.modal(({ close }) => html`<${MarkForm} close=${close} mark=${mark} draft=${draft} typing=${typing} />`);
    if (out === 'cancel') return;
    const list = live.current.highlights || [];
    // Escape or a click outside never throws a typed note away.
    if (!out) {
      if (draft.note.trim() === (mark.note || '') && draft.color === mark.color) return;
      out = { note: draft.note.trim(), color: draft.color };
      ctx.toast('Note saved.', { action: 'Undo', onAction: () => patch({ highlights: (live.current.highlights || []).map((h) => (h.id === id ? mark : h)) }) });
    }
    if (out === 'remove') {
      patch({ highlights: list.filter((h) => h.id !== id) });
      ctx.toast('Highlight removed.', { action: 'Undo', onAction: () => patch({ highlights: [...(live.current.highlights || []), mark] }) });
    } else patch({ highlights: list.map((h) => (h.id === id ? { ...h, ...out } : h)) });
  };
  const highlight = async (color, withNote) => {
    if (!pop) return;
    const h = { id: newId(), start: pop.start, end: pop.start + pop.text.length, text: pop.text, color, note: '', at: Date.now() };
    patch({ highlights: [...(live.current.highlights || []), h] });
    getSelection().removeAllRanges();
    setPop(null);
    if (withNote) editMark(h.id, true);
  };
  const bookmarks = [...(rec.bookmarks || [])].sort((a, b) => a.block - b.block);
  const marked = bookmarks.find((b) => b.block === top);
  const toggleBookmark = () => {
    const i = topRef.current;
    const list = live.current.bookmarks || [];
    const old = list.find((b) => b.block === i);
    if (old) { patch({ bookmarks: list.filter((b) => b !== old) }); return ctx.toast('Bookmark removed.'); }
    patch({ bookmarks: [...list, { id: newId(), block: i, snippet: (blocks.current[i]?.textContent || '').trim().slice(0, 90), at: Date.now() }] });
    ctx.toast('Bookmarked this place.');
  };
  const jumpMark = (id) => {
    const m = content.current.querySelector(`mark[data-h="${id}"]`);
    if (m) { scroller.current.scrollTop = topOf(m, scroller.current) - scroller.current.clientHeight / 3; setPanel((p) => (ctx.window.el.offsetWidth < 700 ? null : p)); }
  };
  const highlights = [...(rec.highlights || [])].sort((a, b) => a.start - b.start);
  const saveNotes = async () => {
    const md = `# Notes on ${rec.title}\n\n` + highlights.map((h) => `> ${h.text.replace(/\n+/g, ' ')}\n${h.note ? `\n${h.note}\n` : ''}`).join('\n');
    const path = await ctx.saveFile({ defaultName: `Notes on ${rec.title.replace(/[\\/:*?"<>|]/g, '-')}.md`, extensions: ['.md'] });
    if (path) { await ctx.fs.write(path, md); ctx.toast(`Saved to ${path}`); }
  };

  // ------------------------------------------------------------ search in the text
  const showFind = () => { if (find) findInput.current?.select(); else setFind({ q: '', i: 0 }); };
  useEffect(() => { if (find && document.activeElement !== findInput.current) findInput.current?.focus(); }, [!!find]);
  const hitCount = find?.q ? matches(content.current?.textContent || '', find.q).length : 0;
  useEffect(() => {
    if (!find?.q) return;
    const all = content.current.querySelectorAll('mark.reader-hit');
    all.forEach((m) => m.classList.toggle('now', Number(m.dataset.hit) === find.i));
    const now = content.current.querySelector('mark.reader-hit.now');
    if (now) scroller.current.scrollTop = topOf(now, scroller.current) - scroller.current.clientHeight / 3;
  }, [find?.q, find?.i, rec.highlights]);
  const step = (d) => hitCount && setFind((f) => ({ ...f, i: (f.i + d + hitCount) % hitCount }));
  const typeQuery = (q) => {
    // Start from the first match at or below what is on screen.
    const hits = matches(content.current.textContent, q);
    const b = blocks.current[topRef.current];
    const from = b ? offsetIn(content.current, b, 0) : 0;
    setFind({ q, i: Math.max(0, hits.findIndex((at) => at >= from)) });
  };
  const closeFind = () => { setFind(null); scroller.current.focus({ preventScroll: true }); };

  // ------------------------------------------------------------ read aloud
  useEffect(() => {
    if (!synth) return;
    const on = () => setVoices(synth.getVoices());
    synth.addEventListener?.('voiceschanged', on);
    on();
    return () => synth.removeEventListener?.('voiceschanged', on);
  }, []);
  const unmark = () => content.current?.querySelector('.reader-speaking')?.classList.remove('reader-speaking');
  const stop = () => { generation.current++; synth?.cancel(); unmark(); speaking.current = null; setSpeech(null); };
  const speak = (i) => {
    const gen = ++generation.current;
    synth.cancel();
    unmark();
    const b = blocks.current[i];
    if (!b) return stop();
    speaking.current = i;
    b.classList.add('reader-speaking');
    const s = scroller.current;
    const y = topOf(b, s);
    if (y < s.scrollTop || y + b.offsetHeight > s.scrollTop + s.clientHeight) s.scrollTop = y - 40;
    const parts = sentences(b.textContent);
    parts.forEach((part, k) => {
      const u = new SpeechSynthesisUtterance(part);
      u.rate = rate;
      if (k === parts.length - 1) u.onend = () => { if (gen === generation.current) speak(i + 1); };
      u.onerror = (e) => { if (gen === generation.current && e.error !== 'interrupted' && e.error !== 'canceled') stop(); };
      synth.speak(u);
    });
    setSpeech({ block: i, paused: false });
  };
  const pause = () => { if (speech.paused) synth.resume(); else synth.pause(); setSpeech({ ...speech, paused: !speech.paused }); };
  useEffect(() => () => { generation.current++; synth?.cancel(); }, []);
  useEffect(() => ctx.on('shell:conceal', stop), []); // reading aloud must not carry on over the lock screen

  useEffect(() => {
    const offs = [
      ctx.shortcut('ctrl+f', () => { showFind(); }),
      ctx.shortcut('ctrl+d', () => { toggleBookmark(); }),
    ];
    return () => offs.forEach((f) => f());
  }, [!!find]);

  const onClick = (e) => {
    const link = e.target.closest('a[href]');
    if (link) {
      e.preventDefault();
      const href = link.getAttribute('href');
      if (href.startsWith('#')) {
        let name = href.slice(1);
        try { name = decodeURIComponent(name); } catch {}
        const slug = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');
        const target = [...content.current.querySelectorAll('[id], [name]')].find((x) => x.id === name || x.getAttribute('name') === name)
          || [...content.current.querySelectorAll('h1,h2,h3,h4,h5,h6')].find((x) => slug(x.textContent) === slug(name));
        if (target) scroller.current.scrollTop = topOf(target, scroller.current) - 8;
      } else if (/^https?:/i.test(href)) window.open(href, '_blank', 'noopener,noreferrer');
      else if (book.rec.path && TYPES.includes(ctx.paths.extname(href.split(/[?#]/)[0]))) openPath(resolvePath(ctx.paths.dirname(book.rec.path), href));
      return;
    }
    const mark = e.target.closest('mark[data-h]');
    if (mark && getSelection().isCollapsed) editMark(mark.dataset.h);
  };

  const percent = Math.round((rec.progress || 0) * 100);
  const current = [...toc].reverse().find((t) => t.i <= top);
  return html`<div class="app reader" ref=${shell} onKeyDown=${(e) => { if (e.key === 'Escape' && (find || pop || looks || panel)) { e.stopPropagation(); if (pop) setPop(null); else if (find) closeFind(); else { setLooks(false); setPanel(null); } } }}>
    <div class="toolbar">
      <${Button} small icon="arrow-left" onClick=${back}>Library</${Button}>
      <strong class="grow ellipsis reader-title">${rec.title}</strong>
      <${IconButton} icon="list" title="Contents, bookmarks and highlights" active=${!!panel} onClick=${() => setPanel(panel ? null : toc.length ? 'contents' : 'marks')} />
      <${IconButton} icon="bookmark" title=${marked ? 'Remove bookmark here' : 'Bookmark this place (Ctrl+D)'} active=${!!marked} onClick=${toggleBookmark} />
      <${IconButton} icon="search" title="Search in text (Ctrl+F)" active=${!!find} onClick=${() => (find ? closeFind() : showFind())} />
      ${voices.length > 0 && !speech && html`<${IconButton} icon="volume-2" title="Read aloud from here" onClick=${() => speak(topRef.current)} />`}
      <${IconButton} icon="type" title="Text and page settings" active=${looks} onClick=${() => setLooks(!looks)} />
    </div>
    ${looks && html`<div class="reader-looks">
      <${Segmented} options=${[{ value: 'paper', label: 'Paper' }, { value: 'sepia', label: 'Sepia' }, { value: 'dusk', label: 'Dusk' }]} value=${theme} onChange=${setTheme} />
      <span class="reader-sizes"><${Button} small title="Smaller text" aria-label="Smaller text" disabled=${size <= 13} onClick=${() => setSize(size - 1)}>A−</${Button}><span aria-label="Font size">${size}</span><${Button} small title="Larger text" aria-label="Larger text" disabled=${size >= 30} onClick=${() => setSize(size + 1)}>A+</${Button}></span>
      <${Segmented} options=${[{ value: 'serif', label: 'Serif' }, { value: 'sans', label: 'Sans' }]} value=${face} onChange=${setFace} />
      <${Segmented} options=${[{ value: 'narrow', label: 'Narrow' }, { value: 'medium', label: 'Medium' }, { value: 'wide', label: 'Wide' }]} value=${width} onChange=${setWidth} />
      <${Segmented} options=${[{ value: 'tight', label: 'Tight' }, { value: 'normal', label: 'Normal' }, { value: 'airy', label: 'Airy' }]} value=${spacing} onChange=${setSpacing} />
    </div>`}
    ${find && html`<div class="reader-find">
      <input ref=${findInput} class="input" aria-label="Search in text" placeholder="Search in text" value=${find.q} onInput=${(e) => typeQuery(e.target.value)}
        onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } }} />
      <span class="muted small" aria-live="polite">${find.q ? (hitCount ? `${find.i + 1} of ${hitCount}` : 'No matches') : ''}</span>
      <${IconButton} icon="chevron-up" title="Previous match" disabled=${!hitCount} onClick=${() => step(-1)} />
      <${IconButton} icon="chevron-down" title="Next match" disabled=${!hitCount} onClick=${() => step(1)} />
      <${IconButton} icon="x" title="Close search" onClick=${closeFind} />
    </div>`}
    ${speech && html`<div class="reader-find" role="group" aria-label="Read aloud">
      <${Icon} name="volume-2" size=${16} /><span class="grow muted small">${speech.paused ? 'Paused' : 'Reading aloud…'}</span>
      <${Segmented} options=${[{ value: 0.8, label: 'Slow' }, { value: 1, label: 'Normal' }, { value: 1.4, label: 'Fast' }]} value=${rate} onChange=${(v) => setRate(v)} />
      <${IconButton} icon=${speech.paused ? 'play' : 'pause'} title=${speech.paused ? 'Resume reading' : 'Pause reading'} onClick=${pause} />
      <${IconButton} icon="square" title="Stop reading" onClick=${stop} />
    </div>`}
    <div class="app-row">
      ${panel && html`<aside class="reader-panel">
        <${Segmented} options=${[{ value: 'contents', label: 'Contents' }, { value: 'marks', label: `Marks (${bookmarks.length + highlights.length})` }]} value=${panel} onChange=${setPanel} />
        ${panel === 'contents' ? html`<nav aria-label="Contents">
          ${toc.map((t) => html`<button type="button" key=${t.i} class=${cls('reader-toc', current?.i === t.i && 'active')} style=${`padding-left:${8 + (t.level - 1) * 12}px`} onClick=${() => goBlock(t.i)}>${t.text}</button>`)}
          ${!toc.length && html`<p class="muted small pad">This text has no headings.</p>`}</nav>` : html`<div>
          <h4>Bookmarks</h4>
          ${bookmarks.map((b) => html`<div class="reader-mark" key=${b.id}><button type="button" class="reader-go" onClick=${() => goBlock(b.block)}><${Icon} name="bookmark" size=${13} /> <span>${b.snippet}</span></button>
            <${IconButton} icon="x" size=${13} title="Delete bookmark" onClick=${() => patch({ bookmarks: live.current.bookmarks.filter((x) => x.id !== b.id) })} /></div>`)}
          ${!bookmarks.length && html`<p class="muted small">Press the bookmark button to keep a place.</p>`}
          <h4>Highlights</h4>
          ${highlights.map((h) => html`<div class="reader-mark" key=${h.id}><button type="button" class=${cls('reader-go', 'reader-edge-' + h.color)} onClick=${() => jumpMark(h.id)}>
              <span>${h.text.slice(0, 140)}</span>${h.note && html`<em>${h.note}</em>`}${lost.includes(h.id) && html`<em class="muted">No longer found in the text.</em>`}</button>
            <${IconButton} icon="pencil" size=${13} title="Edit highlight" onClick=${() => editMark(h.id)} /></div>`)}
          ${!highlights.length && html`<p class="muted small">Select some text, then choose a colour.</p>`}
          ${highlights.length > 0 && html`<${Button} small icon="save" onClick=${saveNotes}>Save notes to Files…</${Button}>`}</div>`}
      </aside>`}
      <div class=${cls('reader-scroll', `reader-${theme}`)} ref=${scroller} tabindex="0" onScroll=${onScroll} onMouseUp=${onSelect} onKeyUp=${(e) => { if (e.shiftKey || e.key === 'Shift') onSelect(); }} onTouchEnd=${onSelect} onClick=${onClick}>
        <article class=${cls('reader-page', `reader-w-${width}`, `reader-s-${spacing}`, `reader-f-${face}`)} style=${`font-size:${size}px`} ref=${content}></article>
      </div>
    </div>
    ${pop && html`<div class="reader-pop" style=${`left:${pop.x}px;top:${pop.y}px`} onMouseDown=${(e) => e.preventDefault()}>
      ${COLORS.map((c) => html`<button type="button" key=${c.v} class=${cls('reader-swatch', 'reader-hl-' + c.v)} title=${`Highlight ${c.name.toLowerCase()}`} aria-label=${`Highlight ${c.name.toLowerCase()}`} onClick=${() => highlight(c.v)}></button>`)}
      <${Button} small icon="sticky-note" onClick=${() => highlight('gold', true)}>Add note</${Button}></div>`}
    <div class="statusbar reader-status"><span>${percent}% read</span><span title="At 220 words a minute">${percent >= 100 ? 'Finished' : `${Math.max(1, Math.round((left[top] || 0) / 220))} min left`}</span><span class="grow ellipsis">${current?.text || ''}</span><span>${highlights.length} ${highlights.length === 1 ? 'highlight' : 'highlights'}</span></div>
  </div>`;
}

function Library({ ctx, books, openPath, openSample, openRecord, pick, remove }) {
  const recent = [...books].sort((a, b) => (b.openedAt || 0) - (a.openedAt || 0));
  return html`<div class="app reader">
    <div class="reader-library">
      <div class="row wrap"><div class="grow"><h2>Reading room</h2><span class="muted">Text, Markdown and HTML files, read without clutter.</span></div>
        <${Button} variant="primary" icon="folder-open" onClick=${pick}>Open a file</${Button}>
        <${Button} icon="leaf" onClick=${openSample}>Read "Field notes"</${Button}></div>
      ${!recent.length && html`<${EmptyState} icon="book-open" title="Nothing on the shelf yet" hint="Open one of your files, or try the short sample. Books you open are listed here with your place in them." />`}
      <div class="reader-shelf">${recent.map((b) => html`<article class="reader-book" key=${b.id}>
        <button type="button" class="reader-open" onClick=${() => openRecord(b)}><${Icon} name="book-open" size=${22} /><strong>${b.title}</strong>
          <span class="muted small">${b.id === 'sample' ? 'Sample text' : b.path}</span></button>
        <div class="reader-progress" role="progressbar" aria-valuenow=${Math.round((b.progress || 0) * 100)} aria-label="Read so far"><i style=${`width:${(b.progress || 0) * 100}%`}></i></div>
        <div class="row"><span class="muted small grow">${Math.round((b.progress || 0) * 100)}% · ${(b.highlights || []).length} ${(b.highlights || []).length === 1 ? 'highlight' : 'highlights'} · ${fmt.ago(b.openedAt || b.createdAt)}</span>
          <${IconButton} icon="x" size=${13} title=${`Remove ${b.title} from the shelf`} onClick=${() => remove(b)} /></div>
      </article>`)}</div>
    </div>
  </div>`;
}

function Reader({ ctx }) {
  const [books, col] = useCollection(ctx, 'readerbooks');
  const [open, setOpen] = useState(null);
  const opening = useRef(0);
  const ready = books !== null;

  const show = async (base, markup) => {
    // Listed rather than fetched by id: a book opened for the first time is not an error.
    const old = (await col.list().catch(() => [])).find((b) => b.id === base.id);
    const rec = { block: 0, progress: 0, bookmarks: [], highlights: [], notesText: '', ...old, ...base, openedAt: Date.now() };
    const saved = await col.put(rec.id, rec);
    setOpen({ rec: saved, html: markup, key: rec.id + ':' + saved.openedAt });
    ctx.setTitle(rec.title);
    ctx.remember(rec.id === 'sample' ? { id: 'sample', collection: 'readerbooks' } : { path: rec.path });
  };
  const openSample = () => show({ id: 'sample', title: 'Field notes' }, toHtml(SAMPLE, '.md')).catch((e) => ctx.toast(e.message));
  const openPath = async (path) => {
    const turn = ++opening.current;
    try {
      const info = await ctx.fs.stat(path);
      if (info.type === 'dir') return;
      if (info.size > MAX_BYTES) return ctx.alert('Reader opens files up to 2 MB.', { title: 'Too large' });
      const text = await ctx.fs.readText(info.path);
      if (text.includes('\u0000')) return ctx.alert(`${info.name} is not a text file.`, { title: 'Cannot read this' });
      if (turn !== opening.current) return;
      const ext = ctx.paths.extname(info.path);
      await show({ id: info.id, path: info.path, title: info.name.replace(/\.[^.]+$/, '') }, toHtml(text, ext));
    } catch (e) { ctx.toast(e.status === 404 ? 'That file is not there any more.' : e.message); }
  };
  const openRecord = async (b) => {
    if (b.id === 'sample') return openSample();
    // By id first, so a renamed or moved file keeps its marks.
    const info = await ctx.fs.statId(b.id).catch(() => null);
    openPath(info?.path || b.path);
  };
  const go = (args) => {
    if (args?.path) openPath(args.path);
    else if (args?.id === 'sample') openSample();
    else if (args?.id) col.get(args.id).then(openRecord).catch(() => {});
  };
  useEffect(() => { go(ctx.args); return ctx.onArgs(go); }, []);
  // Start in Documents; when it holds no file, start at Home, where Files puts an upload.
  const pick = async () => {
    const docs = await ctx.fs.list('/Documents').catch(() => []);
    const p = await ctx.pickFile({ folder: docs.some((f) => f.type !== 'dir') ? '/Documents' : '/' });
    if (p) openPath(p);
  };
  const remove = async (b) => {
    const marks = (b.highlights || []).length + (b.bookmarks || []).length;
    if (marks && !(await ctx.confirm(`Its ${marks === 1 ? 'bookmark or highlight' : `${marks} bookmarks and highlights`} will be deleted too. The file itself stays.`, { title: 'Remove from shelf?', ok: 'Remove', danger: true }))) return;
    await col.remove(b.id);
    ctx.toast('Removed from the shelf.', { action: 'Undo', onAction: () => { const { createdAt, updatedAt, ...d } = b; col.create(d).catch((e) => ctx.toast(e.message)); } });
  };
  const back = () => { setOpen(null); ctx.setTitle(''); ctx.remember({}); };

  if (open) return html`<${Book} key=${open.key} ctx=${ctx} book=${open} col=${col} back=${back} openPath=${openPath} />`;
  if (!ready) return html`<div class="app reader"><div class="app-loading muted pad">Dusting the shelves…</div></div>`;
  return html`<${Library} ctx=${ctx} books=${books} openPath=${openPath} openSample=${openSample} openRecord=${openRecord} pick=${pick} remove=${remove} />`;
}

export default function mount(el, ctx) {
  if (!document.getElementById('css-reader')) document.head.append(Object.assign(document.createElement('link'), { id: 'css-reader', rel: 'stylesheet', href: '/apps/reader/style.css' }));
  render(html`<${Reader} ctx=${ctx} />`, el);
  return () => render(null, el);
}
