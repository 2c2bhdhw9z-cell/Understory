// The writing surface: textarea, [[link]] autocomplete, formatting commands and live preview.
import { html, useState, useEffect, useRef, useMemo, useLayoutEffect, Icon, IconButton, cls } from '@os/ui';
import { applyEdit, wrap, setLines, codeBlock, link, enter, tab } from './edit.js';
import { inFence, tagsOf } from './md.js';
import { renderPreview, slug } from './render.js';

const MIRRORED = ['boxSizing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'letterSpacing', 'lineHeight', 'tabSize', 'textIndent', 'wordSpacing', 'wordBreak', 'overflowWrap'];

/** Where the character at `pos` sits inside the textarea's content. */
function caretPosition(ta, pos) {
  const style = getComputedStyle(ta);
  const mirror = document.createElement('div');
  for (const p of MIRRORED) mirror.style[p] = style[p];
  Object.assign(mirror.style, { position: 'absolute', visibility: 'hidden', left: '-9999px', top: '0', width: ta.clientWidth + 'px', whiteSpace: 'pre-wrap' });
  mirror.textContent = ta.value.slice(0, pos);
  const at = document.createElement('span');
  at.textContent = ta.value.slice(pos, pos + 1) || '.';
  mirror.append(at);
  document.body.append(mirror);
  const out = { top: at.offsetTop, left: at.offsetLeft, height: parseFloat(style.lineHeight) || 20 };
  mirror.remove();
  return out;
}

function linkOptions(titles, query, own) {
  const q = query.trim().toLowerCase();
  const found = titles.filter((t) => !/[[\]|]/.test(t) && t.toLowerCase() !== own.trim().toLowerCase() && t.toLowerCase().includes(q))
    .sort((a, b) => b.toLowerCase().startsWith(q) - a.toLowerCase().startsWith(q) || a.localeCompare(b))
    .slice(0, 7).map((title) => ({ title }));
  if (q && !titles.some((t) => t.toLowerCase() === q)) found.push({ title: query.trim(), create: true });
  return found;
}

/** Tags already in use that continue what has been typed; none once it is a tag of its own. */
function tagOptions(known, query) {
  const q = query.toLowerCase();
  if (known.includes(q)) return [];
  return known.filter((t) => t.startsWith(q)).sort().slice(0, 7).map((title) => ({ title, tag: true }));
}

const FORMATS = [
  ['bold', 'bold', 'Bold (Ctrl+B)'],
  ['italic', 'italic', 'Italic (Ctrl+I)'],
  ['heading', 'heading-2', 'Heading (Ctrl+Alt+1, 2 or 3)'],
  null,
  ['bullet', 'list', 'Bulleted list (Ctrl+Shift+8)'],
  ['number', 'list-ordered', 'Numbered list (Ctrl+Shift+7)'],
  ['check', 'list-checks', 'Checklist (Ctrl+Shift+9)'],
  null,
  ['quote', 'quote', 'Quote (Ctrl+Shift+.)'],
  ['code', 'code', 'Code (Ctrl+E)'],
  ['link', 'link', 'Web link (Ctrl+K on selected text)'],
  ['wiki', 'sticky-note', 'Link to a note [[ ]]'],
];

export function FormatBar({ ctx, onFormat }) {
  const headingMenu = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    ctx.contextMenu({ x: r.left, y: r.bottom + 4 }, [
      { label: 'Heading 1', icon: 'heading-1', hint: 'Ctrl+Alt+1', onClick: () => onFormat('h1') },
      { label: 'Heading 2', icon: 'heading-2', hint: 'Ctrl+Alt+2', onClick: () => onFormat('h2') },
      { label: 'Heading 3', icon: 'heading-3', hint: 'Ctrl+Alt+3', onClick: () => onFormat('h3') },
      { label: 'Normal text', icon: 'type', hint: 'Ctrl+Alt+0', onClick: () => onFormat('h0') },
    ]);
  };
  return html`<div class="notes-format" role="toolbar" aria-label="Formatting">
    ${FORMATS.map((f) => (f ? html`<${IconButton} icon=${f[1]} title=${f[2]} size=${16}
      onMouseDown=${(e) => e.preventDefault()} onClick=${(e) => (f[0] === 'heading' ? headingMenu(e) : onFormat(f[0]))} />`
      : html`<span class="notes-sep"></span>`))}
  </div>`;
}

const shortcutFor = (e) => {
  if (e.getModifierState('AltGraph')) return null; // AltGr types characters such as { } on many keyboards
  if (e.altKey) return e.shiftKey ? null : { Digit1: 'h1', Digit2: 'h2', Digit3: 'h3', Digit0: 'h0' }[e.code];
  if (e.shiftKey) return { Digit7: 'number', Digit8: 'bullet', Digit9: 'check', Period: 'quote' }[e.code];
  return { b: 'bold', i: 'italic', e: 'code', k: 'link' }[e.key.toLowerCase()];
};

export function Editor({ doc, view, readOnly, titles, tags, terms, fileUrl, handle, onChange, onToggle, onWiki, onTag, onOpenPath }) {
  const ta = useRef();
  const preview = useRef();
  const [ac, setAc] = useState(null); // open [[ suggestions
  const dismissed = useRef(-1);
  const shown = useRef(null);
  const syncPaused = useRef(0);
  const leaving = useRef(false); // Escape was pressed: the next Tab moves focus instead of indenting

  // The textarea owns its text while typing; it is only written when the text is replaced from outside.
  useLayoutEffect(() => {
    const el = ta.current;
    if (el.value !== doc.body) {
      syncPaused.current = Date.now(); // rewriting the text must not drag the preview along
      const { selectionStart, selectionEnd, scrollTop } = el;
      el.value = doc.body;
      if (shown.current === doc.key) { el.setSelectionRange(selectionStart, selectionEnd); el.scrollTop = scrollTop; }
      else el.setSelectionRange(0, 0);
    }
    shown.current = doc.key;
    setAc(null);
  }, [doc.key, doc.seq]);

  // Long notes take a while to render, so their preview waits for a pause in typing.
  const [settled, setSettled] = useState({});
  const waits = doc.body.length > 12_000;
  useEffect(() => {
    if (!waits) return;
    const t = setTimeout(() => setSettled({ key: doc.key, seq: doc.seq, body: doc.body }), 300);
    return () => clearTimeout(t);
  }, [doc.body]);
  const source = waits && settled.key === doc.key && settled.seq === doc.seq ? settled.body : doc.body;

  const lower = useMemo(() => new Set(titles.map((t) => t.toLowerCase())), [titles]);
  const rendered = useMemo(() => {
    if (view === 'edit') return '';
    if (!source.trim()) return '<p class="notes-nothing">Nothing to preview yet.</p>';
    return renderPreview(source, { titles: lower, terms, fileUrl, readOnly });
  }, [source, view === 'edit', lower, terms, readOnly]);

  // A note opened from a search starts at the first hit.
  useLayoutEffect(() => {
    const words = terms.filter((t) => t[0] !== '#');
    const low = doc.body.toLowerCase();
    const hits = words.map((t) => low.indexOf(t)).filter((i) => i >= 0);
    if (!hits.length) return;
    syncPaused.current = Date.now();
    ta.current.scrollTop = Math.max(0, caretPosition(ta.current, Math.min(...hits)).top - 60);
    const mark = preview.current.querySelector('mark');
    if (mark) preview.current.scrollTop = Math.max(0, mark.offsetTop - 60);
  }, [doc.key]);

  const syncScroll = () => {
    const a = ta.current;
    const b = preview.current;
    if (view !== 'split' || !a || !b || Date.now() - syncPaused.current < 500) return;
    const max = a.scrollHeight - a.clientHeight;
    if (max > 0) b.scrollTop = (a.scrollTop / max) * (b.scrollHeight - b.clientHeight);
  };
  useLayoutEffect(() => { if (document.activeElement === ta.current) syncScroll(); }, [rendered]);

  const refresh = () => {
    const el = ta.current;
    if (!el || readOnly || el.selectionStart !== el.selectionEnd || document.activeElement !== el) return setAc(null);
    const caret = el.selectionStart;
    const before = el.value.slice(Math.max(0, caret - 90), caret);
    const wiki = /\[\[([^\[\]\n|]{0,80})$/.exec(before);
    const hash = !wiki && !/^[\p{L}\p{N}_/-]/u.test(el.value.slice(caret, caret + 2)) && /(?:^|[\s(,;])#([\p{L}\p{N}_/-]{1,40})$/u.exec(before);
    const m = wiki || hash;
    if (!m || inFence(el.value.slice(0, caret))) { dismissed.current = -1; return setAc(null); }
    const from = caret - m[1].length;
    if (dismissed.current === from) return setAc(null);
    const p = caretPosition(el, from - (wiki ? 2 : 1));
    const y = p.top - el.scrollTop;
    const above = y + p.height + 230 > el.clientHeight && y > 230;
    setAc((old) => ({ from, tag: !wiki, query: m[1], index: old?.query === m[1] ? old.index : 0, left: p.left, ...(above ? { bottom: el.clientHeight - y + 2 } : { top: y + p.height + 2 }) }));
  };

  let options = [];
  if (ac?.tag) {
    // Tags elsewhere, plus the others in this note (not the half-typed one itself).
    const here = tagsOf(doc.body.slice(0, Math.max(0, ac.from - 1)) + doc.body.slice(ac.from + ac.query.length));
    options = tagOptions([...new Set([...tags, ...here])], ac.query);
  } else if (ac) options = linkOptions(titles, ac.query, doc.title || '');
  const index = ac ? Math.min(ac.index, options.length - 1) : 0;

  const accept = (option) => {
    const el = ta.current;
    const after = el.value.slice(el.selectionStart);
    const close = option.tag || after.startsWith(']]') ? '' : ']]';
    const value = el.value.slice(0, ac.from) + option.title + close + after;
    const pos = ac.from + option.title.length + (option.tag ? 0 : 2);
    setAc(null);
    applyEdit(el, { value, start: pos, end: pos });
  };

  const format = (kind) => {
    const el = ta.current;
    if (!el || readOnly) return;
    const { value: v, selectionStart: s, selectionEnd: e } = el;
    let op;
    if (kind === 'bold') op = wrap(v, s, e, '**', 'bold text');
    else if (kind === 'italic') op = wrap(v, s, e, '*', 'italic text');
    else if (kind === 'code') op = codeBlock(v, s, e);
    else if (kind === 'link') op = link(v, s, e);
    else if (kind === 'wiki') {
      const inner = v.slice(s, e).trim();
      const text = inner ? `[[${inner}]]` : '[[';
      op = { value: v.slice(0, s) + text + v.slice(e), start: s + text.length, end: s + text.length };
    } else op = setLines(v, s, e, kind);
    applyEdit(el, op);
    if (kind === 'wiki') { dismissed.current = -1; refresh(); }
  };

  const jumpTo = (line) => {
    const el = ta.current;
    const lines = el.value.split('\n');
    const start = lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0);
    syncPaused.current = Date.now();
    if (view !== 'preview') {
      const end = start + (lines[line]?.length || 0);
      el.focus({ preventScroll: true });
      el.setSelectionRange(end, end);
      el.scrollTop = Math.max(0, caretPosition(el, start).top - 10);
    }
    const target = view !== 'edit' && preview.current?.querySelector(`[data-line="${line}"]`);
    if (target) preview.current.scrollTop = target.offsetTop - 10;
  };

  if (handle) {
    handle.current = {
      format,
      jumpTo,
      focus(pos) {
        const el = ta.current;
        el.focus({ preventScroll: true });
        if (pos !== undefined) {
          const at = pos === 'end' ? el.value.length : pos;
          el.setSelectionRange(at, at);
          el.scrollTop = Math.max(0, caretPosition(el, at).top - el.clientHeight / 2);
        }
      },
    };
  }

  const onKeyDown = (e) => {
    if (e.isComposing) return;
    const freeTab = leaving.current;
    if (e.key !== 'Shift') leaving.current = e.key === 'Escape';
    if (ac && options.length) {
      const move = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      if (move) { e.preventDefault(); setAc({ ...ac, index: (index + move + options.length) % options.length }); return; }
      if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey) { e.preventDefault(); accept(options[index]); return; }
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismissed.current = ac.from; setAc(null); return; }
    }
    if (readOnly) return;
    const el = e.currentTarget;
    const { value, selectionStart: s, selectionEnd: end } = el;
    const mod = e.ctrlKey || e.metaKey;
    const run = (op) => { e.preventDefault(); e.stopPropagation(); applyEdit(el, op); };
    if (e.key === 'Enter' && !mod && !e.shiftKey && !e.altKey) {
      const op = enter(value, s, end);
      if (op) run(op);
    } else if (e.key === 'Tab' && !mod && !e.altKey && !freeTab) {
      run(tab(value, s, end, e.shiftKey));
    } else if (mod) {
      const command = shortcutFor(e);
      // Ctrl+K without a selection stays the system-wide search.
      if (command && (command !== 'link' || s !== end)) { e.preventDefault(); e.stopPropagation(); format(command); }
    }
  };

  const onPaste = (e) => {
    const el = e.currentTarget;
    const text = e.clipboardData.getData('text/plain').trim();
    if (readOnly || el.selectionStart === el.selectionEnd || !/^https?:\/\/\S+$/.test(text)) return;
    const selected = el.value.slice(el.selectionStart, el.selectionEnd);
    if (/^https?:|\n/.test(selected)) return;
    e.preventDefault();
    const value = el.value.slice(0, el.selectionStart) + `[${selected}](${text})` + el.value.slice(el.selectionEnd);
    const pos = el.selectionStart + selected.length + text.length + 4;
    applyEdit(el, { value, start: pos, end: pos });
  };

  const onPreviewClick = (e) => {
    const box = e.target.closest('input[data-line]');
    if (box) { e.preventDefault(); if (!readOnly) onToggle(Number(box.dataset.line)); return; }
    const a = e.target.closest('a');
    if (!a) return;
    if (a.dataset.wiki !== undefined) { e.preventDefault(); onWiki(a.dataset.wiki); return; }
    if (a.dataset.tag !== undefined) { e.preventDefault(); onTag(a.dataset.tag); return; }
    const href = a.getAttribute('href') || '';
    if (href.startsWith('#')) {
      e.preventDefault();
      const head = [...preview.current.querySelectorAll('h1,h2,h3,h4,h5,h6')].find((h) => slug(h.textContent) === slug(decodeURIComponent(href.slice(1))));
      if (head) preview.current.scrollTop = head.offsetTop - 10;
    } else if (href.startsWith('/') && !href.startsWith('//')) {
      e.preventDefault();
      onOpenPath(decodeURIComponent(href));
    }
  };

  return html`<div class=${cls('notes-panes', 'view-' + view)}>
    <div class="notes-pane-edit">
      <textarea key=${doc.key} ref=${ta} class="notes-text" aria-label="Note text" spellcheck=${true} readOnly=${readOnly}
        placeholder=${readOnly ? '' : 'Start writing… Type [[ to link a note, #word to tag it.'}
        onInput=${(e) => { leaving.current = false; onChange(e.target.value); refresh(); }}
        onKeyDown=${onKeyDown}
        onKeyUp=${(e) => { if (/^(Arrow|Home|End|Page)/.test(e.key) && !(ac && /^Arrow(Up|Down)$/.test(e.key))) refresh(); }}
        onClick=${refresh} onPaste=${onPaste}
        onScroll=${() => { syncScroll(); if (ac) refresh(); }}
        onBlur=${() => setTimeout(() => { if (document.activeElement !== ta.current) setAc(null); }, 150)}></textarea>
      ${ac && options.length > 0 && html`<div class="notes-ac" role="listbox" aria-label=${ac.tag ? 'Tags' : 'Notes to link'}
        style=${`left:max(6px, min(${ac.left}px, calc(100% - 266px)));${ac.top !== undefined ? `top:${ac.top}px` : `bottom:${ac.bottom}px`}`}>
        ${options.map((o, i) => html`<button type="button" role="option" aria-selected=${i === index} class=${i === index ? 'active' : ''}
          onPointerDown=${(e) => e.preventDefault()} onClick=${() => accept(o)}>
          <${Icon} name=${o.create ? 'plus' : o.tag ? 'hash' : 'sticky-note'} size=${14} /><span class="ellipsis">${o.create ? `Create “${o.title}”` : o.title}</span></button>`)}
      </div>`}
    </div>
    <div class="notes-preview" ref=${preview} aria-label="Preview" onClick=${onPreviewClick} dangerouslySetInnerHTML=${{ __html: rendered }}></div>
  </div>`;
}
