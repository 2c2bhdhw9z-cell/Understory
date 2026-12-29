// The editing engine: a contenteditable page with its own undo history, block, list, table and image commands.
// Preact never renders inside the page, so typing is never disturbed by a re-render.
import { BLOCKS, emptyP, sanitize, tidy } from './doc.js';
import { isTouch } from '/core/device.js';

const br = () => document.createElement('br');
const isList = (n) => n?.tagName === 'UL' || n?.tagName === 'OL';
const listType = (l) => (l.classList.contains('checklist') ? 'check' : l.tagName === 'OL' ? 'ol' : 'ul');
function makeList(type) {
  const l = document.createElement(type === 'ol' ? 'ol' : 'ul');
  if (type === 'check') l.className = 'checklist';
  return l;
}
function make(tag, from) {
  const n = document.createElement(tag);
  if (from?.style?.textAlign) n.style.textAlign = from.style.textAlign;
  return n;
}

export function createEditor(host, { onChange, onState, onLink, onImageFile, onClick }) {
  const el = document.createElement('div');
  el.className = 'writer-page';
  el.contentEditable = 'true';
  el.spellcheck = true;
  el.setAttribute('role', 'textbox');
  el.setAttribute('aria-multiline', 'true');
  el.setAttribute('aria-label', 'Document text');
  host.append(el);

  let undoStack = [];
  let redoStack = [];
  let lastKind = '';
  let lastTime = 0;
  let saved = null; // the last selection that was inside the page
  let pendingSize = null;

  const sel = () => document.getSelection();
  const inside = (n) => !!n && n !== el && el.contains(n);
  const within = (n) => !!n && el.contains(n);
  const range = () => {
    const s = sel();
    if (s.rangeCount && within(s.anchorNode) && within(s.focusNode)) return s.getRangeAt(0);
    return saved && within(saved.startContainer) ? saved : null;
  };
  const elementAt = (r = range()) => {
    if (!r) return null;
    let n = r.startContainer;
    if (n === el) n = el.childNodes[r.startOffset] || el.lastChild;
    return n?.nodeType === 3 ? n.parentElement : n;
  };
  const closest = (selector) => { const n = elementAt()?.closest?.(selector); return inside(n) ? n : null; };
  const topBlock = (n) => { while (n && n.parentNode !== el) n = n.parentNode; return n; };

  function setSel(a, ao, b = a, bo = ao) {
    const s = sel();
    const r = document.createRange();
    const max = (n) => (n.nodeType === 3 ? n.data.length : n.childNodes.length);
    r.setStart(a, Math.min(ao, max(a)));
    r.setEnd(b, Math.min(bo, max(b)));
    s.removeAllRanges();
    s.addRange(r);
    saved = r.cloneRange();
  }
  function caretEnd(node) {
    while (node.lastChild && !/^(BR|IMG|HR)$/.test(node.lastChild.nodeName)) node = node.lastChild;
    setSel(node, node.nodeType === 3 ? node.data.length : [...node.childNodes].filter((c) => c.nodeName !== 'BR').length);
  }
  const markSel = () => { const r = range(); return r ? [r.startContainer, r.startOffset, r.endContainer, r.endOffset] : null; };
  function restoreMarks(m, fallback) {
    if (m && within(m[0]) && within(m[2])) setSel(m[0], m[1], m[2], m[3]);
    else if (fallback && within(fallback)) caretEnd(fallback);
  }

  function ensureFocus() {
    const s = sel();
    if (document.activeElement === el && s.rangeCount && within(s.anchorNode)) return;
    const keep = saved && within(saved.startContainer) ? saved.cloneRange() : null;
    el.focus({ preventScroll: true });
    if (keep) { s.removeAllRanges(); s.addRange(keep); saved = keep.cloneRange(); } else caretEnd(el.lastChild || el);
  }

  // Dialogs and pickers move the caret when they hand focus back, so callers note the place first.
  const bookmark = () => range()?.cloneRange() || null;
  function goTo(mark) {
    el.focus({ preventScroll: true });
    if (!mark || !within(mark.startContainer)) return;
    const s = sel();
    s.removeAllRanges();
    s.addRange(mark);
    saved = mark.cloneRange();
  }

  // ---------------------------------------------------------------- history

  const pathOf = (n) => { const p = []; while (n && n !== el) { p.unshift(Array.prototype.indexOf.call(n.parentNode.childNodes, n)); n = n.parentNode; } return p; };
  const nodeAt = (p) => p.reduce((n, i) => n?.childNodes[i], el);
  function snapshot() {
    const r = range();
    return { tree: el.cloneNode(true), sel: r ? [pathOf(r.startContainer), r.startOffset, pathOf(r.endContainer), r.endOffset] : null };
  }
  function record(kind = 'command', boundary = false) {
    const now = Date.now();
    if (kind === 'typing' && lastKind === 'typing' && !boundary && now - lastTime < 1200) { lastTime = now; return; }
    undoStack.push(snapshot());
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
    lastKind = kind;
    lastTime = now;
  }
  function travel(from, to) {
    const s = from.pop();
    if (!s) return;
    to.push(snapshot());
    el.replaceChildren(...s.tree.cloneNode(true).childNodes);
    el.focus({ preventScroll: true });
    const a = s.sel && nodeAt(s.sel[0]);
    const b = s.sel && nodeAt(s.sel[2]);
    if (a && b) setSel(a, s.sel[1], b, s.sel[3]);
    lastKind = '';
    scrollCaret();
    changed();
  }
  const undo = () => travel(undoStack, redoStack);
  const redo = () => travel(redoStack, undoStack);

  function scrollCaret() {
    const n = elementAt();
    if (inside(n)) n.scrollIntoView({ block: 'nearest' });
  }

  // ---------------------------------------------------------------- state for the toolbar

  function state() {
    const r = range();
    const node = elementAt(r);
    if (!node || !within(node)) return {};
    const near = (s) => { const n = node.closest(s); return inside(n) ? n : null; };
    const q = (c) => { try { return document.queryCommandState(c); } catch { return false; } };
    const heading = near('h1,h2,h3,h4,h5,h6');
    const list = near('ul,ol');
    const block = near('li,td,th,p,h1,h2,h3,h4,h5,h6,blockquote,pre');
    const align = block ? getComputedStyle(block).textAlign : 'left';
    const cs = getComputedStyle(node);
    return {
      bold: q('bold'), italic: q('italic'), underline: q('underline'), strike: q('strikeThrough'),
      block: near('pre') ? 'pre' : near('blockquote') ? 'blockquote' : heading ? heading.tagName.toLowerCase() : 'p',
      list: list ? listType(list) : '',
      align: align === 'start' ? 'left' : align,
      cell: near('td,th'),
      link: near('a'),
      font: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
      size: Math.round(parseFloat(cs.fontSize) * 0.75),
      selected: r.toString(),
      canUndo: undoStack.length > 0,
      canRedo: redoStack.length > 0,
    };
  }

  function changed() {
    onChange();
    onState(state());
  }

  // ---------------------------------------------------------------- structure repairs

  function fixRoot() {
    if (!el.firstChild) { el.append(emptyP()); setSel(el.firstChild, 0); return; }
    for (const div of el.querySelectorAll(':scope > div')) {
      const m = markSel();
      const p = make('p', div);
      p.append(...div.childNodes);
      div.replaceWith(p);
      restoreMarks(m, p);
    }
    const loose = (n) => (n.nodeType === 3 ? n.data.length > 0 : n.nodeType === 1 && !BLOCKS.has(n.tagName));
    if (![...el.childNodes].some(loose)) return;
    const m = markSel();
    let p = null;
    for (const n of [...el.childNodes]) {
      if (!loose(n)) { p = null; continue; }
      if (!p) { p = document.createElement('p'); n.before(p); }
      p.append(n);
    }
    restoreMarks(m, p);
  }
  /** There is always a line to click below a table, code block or rule. */
  function ensureTail() {
    if (!el.lastElementChild || /^(TABLE|PRE|HR|BLOCKQUOTE)$/.test(el.lastElementChild.tagName)) el.append(emptyP());
  }
  function fixSizes() {
    if (!pendingSize) return;
    const marked = el.querySelectorAll('font[size="7"], [style*="xxx-large"]');
    if (!marked.length) return;
    const m = markSel();
    for (const n of marked) {
      let span = n;
      if (n.tagName === 'FONT') {
        span = document.createElement('span');
        if (n.getAttribute('style')) span.setAttribute('style', n.getAttribute('style'));
        if (n.getAttribute('color')) span.style.color = n.getAttribute('color');
        if (n.getAttribute('face')) span.style.fontFamily = n.getAttribute('face');
        span.append(...n.childNodes);
        n.replaceWith(span);
      }
      span.style.fontSize = pendingSize + 'pt';
      for (const inner of span.querySelectorAll('[style]')) inner.style.fontSize = '';
    }
    restoreMarks(m);
  }

  /** Chrome writes computed styles onto text it copies or moves between blocks. The toolbar never produces these. */
  function dropArtifacts(root) {
    const page = getComputedStyle(el);
    const flat = (f) => f.replace(/["'\s]/g, '').toLowerCase();
    const marked = [...root.querySelectorAll('[style]')];
    if (!marked.length) return;
    const m = root === el ? markSel() : null;
    for (const n of marked) {
      const st = n.style;
      if (/(px|em)$/.test(st.fontSize) || /^(400|normal)$/.test(st.fontWeight)) { st.fontSize = ''; st.fontWeight = ''; }
      if (st.fontFamily && flat(st.fontFamily) === flat(page.fontFamily)) st.fontFamily = '';
      if (st.color === page.color) st.color = '';
      if (['transparent', 'rgba(0, 0, 0, 0)', page.backgroundColor].includes(st.backgroundColor)) st.backgroundColor = '';
      if (st.fontStyle === 'normal') st.fontStyle = '';
      if (st.textAlign === 'start' || st.textAlign === 'left') st.textAlign = '';
      if (!n.getAttribute('style')) {
        n.removeAttribute('style');
        if (n.tagName === 'SPAN') n.replaceWith(...n.childNodes);
      }
    }
    restoreMarks(m);
  }

  // ---------------------------------------------------------------- blocks and lists

  function selectedBlocks() {
    const r = range();
    if (!r) return [];
    const point = (c, o, end) => (c === el ? el.childNodes[Math.max(0, Math.min(end ? o - 1 : o, el.childNodes.length - 1))] : topBlock(c));
    let a = point(r.startContainer, r.startOffset, false);
    const b = point(r.endContainer, r.endOffset, !r.collapsed);
    if (!a) return [];
    const out = [a];
    while (a !== b && a.nextSibling) { a = a.nextSibling; out.push(a); }
    if (out.length > 1 && r.endOffset === 0 && r.endContainer !== el) out.pop();
    return out.filter((n) => n.nodeType === 1);
  }

  /** Turns the selected items of a list into blocks of `tag`, splitting the list around them. */
  function unlist(list, tag) {
    const r = range();
    const items = [...list.children];
    let hit = items.map((li, i) => (r && r.intersectsNode(li) ? i : -1)).filter((i) => i >= 0);
    if (!hit.length) hit = items.map((_, i) => i);
    const picked = items.slice(hit[0], hit[hit.length - 1] + 1);
    const tail = items.slice(hit[hit.length - 1] + 1);
    const made = [];
    for (const li of picked) {
      if (li.tagName !== 'LI') { made.push(li); continue; }
      const nested = [...li.children].filter(isList);
      const n = make(tag, li);
      n.append(...[...li.childNodes].filter((c) => !nested.includes(c)));
      if (!n.firstChild) n.append(br());
      made.push(n, ...nested);
    }
    list.after(...made);
    if (tail.length) {
      const rest = list.cloneNode(false);
      rest.append(...tail);
      made[made.length - 1].after(rest);
    }
    picked.forEach((li) => li.tagName === 'LI' && li.remove());
    if (!list.children.length) list.remove();
    return made;
  }

  function convert(block, tag) {
    if (block.tagName === 'PRE') {
      const made = block.textContent.replace(/\n$/, '').split('\n').map((line) => { const n = make(tag); if (line) n.textContent = line; else n.append(br()); return n; });
      block.replaceWith(...made);
      return made;
    }
    if (isList(block)) return unlist(block, tag);
    if (block.tagName === 'BLOCKQUOTE' && [...block.children].some((c) => BLOCKS.has(c.tagName))) {
      const kids = [...block.children];
      block.replaceWith(...kids);
      return kids.flatMap((k) => convert(k, tag));
    }
    const n = make(tag, block);
    n.append(...block.childNodes);
    if (!n.firstChild) n.append(br());
    block.replaceWith(n);
    return [n];
  }

  function setBlock(tag) {
    ensureFocus();
    if (closest('td,th')) return;
    record();
    const blocks = selectedBlocks().filter((b) => !/^(TABLE|HR)$/.test(b.tagName));
    if (!blocks.length) return;
    if ((tag === 'blockquote' || tag === 'pre') && blocks.every((b) => b.tagName === tag.toUpperCase())) tag = 'p';
    const m = markSel();
    if (tag === 'pre') {
      const pre = document.createElement('pre');
      const lines = (b) => (isList(b) ? [...b.querySelectorAll('li')].map((li) => li.textContent).join('\n') : [...b.childNodes].map((c) => (c.nodeName === 'BR' ? (c.nextSibling ? '\n' : '') : c.textContent)).join(''));
      pre.textContent = blocks.map(lines).join('\n');
      if (!pre.textContent) pre.append(br());
      blocks[0].before(pre);
      blocks.forEach((b) => b.remove());
      caretEnd(pre);
    } else {
      const made = blocks.flatMap((b) => convert(b, tag));
      restoreMarks(m, made[0]);
    }
    ensureTail();
    changed();
  }

  function retype(list, type) {
    for (const sub of [...list.querySelectorAll('ul,ol')]) {
      const s = makeList(type);
      s.append(...sub.childNodes);
      sub.replaceWith(s);
    }
    for (const li of list.querySelectorAll('li')) {
      if (type === 'check') li.dataset.checked ||= 'false';
      else li.removeAttribute('data-checked');
    }
  }

  function toggleList(type) {
    ensureFocus();
    if (closest('td,th')) return;
    const blocks = selectedBlocks().filter((b) => !/^(TABLE|HR|PRE)$/.test(b.tagName));
    if (!blocks.length) return;
    record();
    const m = markSel();
    let first;
    if (blocks.every((b) => isList(b) && listType(b) === type)) {
      first = blocks.flatMap((b) => unlist(b, 'p'))[0];
    } else {
      let current = null;
      for (const b of blocks) {
        if (isList(b)) {
          const l = makeList(type);
          l.append(...b.childNodes);
          retype(l, type);
          b.replaceWith(l);
          current = l;
        } else {
          const li = make('li', b);
          li.append(...b.childNodes);
          if (!li.firstChild) li.append(br());
          if (type === 'check') li.dataset.checked = 'false';
          if (current && current.nextElementSibling === b) { current.append(li); b.remove(); }
          else { current = makeList(type); current.append(li); b.replaceWith(current); }
        }
        first ||= current;
        // Join lists of the same kind so numbering carries on.
        const prev = current.previousElementSibling;
        if (isList(prev) && listType(prev) === type) { prev.append(...current.childNodes); current.remove(); if (first === current) first = prev; current = prev; }
      }
      const next = current?.nextElementSibling;
      if (isList(next) && listType(next) === type) { current.append(...next.childNodes); next.remove(); }
    }
    restoreMarks(m, first);
    changed();
  }

  function indent(li) {
    const prev = li.previousElementSibling;
    if (prev?.tagName !== 'LI') return;
    let sub = prev.lastElementChild;
    if (!isList(sub)) { sub = li.parentElement.cloneNode(false); prev.append(sub); }
    const m = markSel();
    sub.append(li);
    restoreMarks(m, li);
  }
  function outdent(li) {
    const list = li.parentElement;
    const parent = list.parentElement;
    const m = markSel();
    if (parent.tagName === 'LI') {
      const following = [];
      for (let n = li.nextElementSibling; n; n = n.nextElementSibling) following.push(n);
      if (following.length) { const sub = list.cloneNode(false); sub.append(...following); li.append(sub); }
      parent.after(li);
      if (!list.children.length) list.remove();
      restoreMarks(m, li);
    } else {
      const made = unlist(list, 'p');
      if (li.textContent) restoreMarks(m, made[0]); else setSel(made[0], 0);
    }
  }

  function setAlign(align) {
    ensureFocus();
    const r = range();
    record();
    const targets = [];
    for (const b of selectedBlocks()) {
      if (isList(b) || b.tagName === 'TABLE') targets.push(...[...b.querySelectorAll('li,td,th')].filter((n) => r.intersectsNode(n)));
      else targets.push(b);
    }
    for (const t of targets) {
      t.style.textAlign = align === 'left' ? '' : align;
      if (!t.getAttribute('style')) t.removeAttribute('style');
    }
    changed();
  }

  // ---------------------------------------------------------------- inline formatting

  function exec(command, value, css = false) {
    ensureFocus();
    record();
    document.execCommand('styleWithCSS', false, css);
    document.execCommand(command, false, value);
    fixSizes();
    fixRoot();
    changed();
  }
  const format = (command) => exec(command);
  const setColor = (kind, color) => exec(kind === 'fore' ? 'foreColor' : 'hiliteColor', color, true);
  const setFont = (family) => exec('fontName', family, true);
  function setSize(pt) {
    pendingSize = pt;
    exec('fontSize', '7');
  }
  function clearFormatting() {
    exec('removeFormat');
  }

  // ---------------------------------------------------------------- inserting

  function insertBlock(node, caretIn) {
    ensureFocus();
    record();
    const blocks = selectedBlocks();
    const cur = blocks[blocks.length - 1] || el.lastElementChild;
    const empty = cur?.tagName === 'P' && !cur.textContent.trim() && !cur.querySelector('img');
    if (cur) cur.after(node); else el.append(node);
    if (empty) cur.remove();
    let next = node.nextElementSibling;
    if (next?.tagName !== 'P') { next = emptyP(); node.after(next); }
    if (caretIn) setSel(caretIn, 0); else setSel(next, 0);
    scrollCaret();
    changed();
  }
  const insertHr = () => insertBlock(document.createElement('hr'));

  function insertTable(rows, cols) {
    const table = document.createElement('table');
    const body = table.appendChild(document.createElement('tbody'));
    for (let r = 0; r < rows; r++) {
      const tr = body.appendChild(document.createElement('tr'));
      for (let c = 0; c < cols; c++) tr.appendChild(document.createElement(r === 0 ? 'th' : 'td')).append(br());
    }
    insertBlock(table, table.querySelector('th,td'));
  }

  const blankCell = (tag) => { const c = document.createElement(tag); c.append(br()); return c; };
  function tableOp(op) {
    ensureFocus();
    const cell = closest('td,th');
    if (!cell) return;
    record();
    const row = cell.parentElement;
    const table = cell.closest('table');
    const ci = cell.cellIndex;
    const newRow = () => { const tr = document.createElement('tr'); for (let i = 0; i < row.cells.length; i++) tr.append(blankCell('td')); return tr; };
    let caret = cell;
    let gone = false;
    if (op === 'row-above' || op === 'row-below') {
      const tr = newRow();
      if (op === 'row-above') row.before(tr); else row.after(tr);
      caret = tr.cells[ci];
    } else if (op === 'col-left' || op === 'col-right') {
      for (const tr of table.rows) {
        const ref = tr.cells[Math.min(ci, tr.cells.length - 1)];
        const c = blankCell(ref.tagName.toLowerCase());
        if (op === 'col-left') ref.before(c); else ref.after(c);
      }
      caret = row.cells[op === 'col-left' ? ci : ci + 1];
    } else if (op === 'del-row') {
      const next = table.rows[row.rowIndex + 1] || table.rows[row.rowIndex - 1];
      row.remove();
      gone = !table.rows.length;
      caret = next?.cells[Math.min(ci, next.cells.length - 1)];
    } else if (op === 'del-col') {
      for (const tr of [...table.rows]) tr.cells[ci]?.remove();
      gone = ![...table.rows].some((tr) => tr.cells.length);
      caret = row.cells[Math.min(ci, row.cells.length - 1)];
    } else if (op === 'del-table') gone = true;
    if (gone) {
      const p = emptyP();
      table.replaceWith(p);
      setSel(p, 0);
    } else setSel(caret, 0);
    changed();
  }
  function tabCell(cell, back) {
    const cells = [...cell.closest('table').querySelectorAll('td,th')];
    const i = cells.indexOf(cell) + (back ? -1 : 1);
    if (i < 0) return;
    if (i < cells.length) { caretEnd(cells[i]); return; }
    record();
    const row = cell.parentElement;
    const tr = document.createElement('tr');
    for (let k = 0; k < row.cells.length; k++) tr.append(blankCell('td'));
    row.after(tr);
    setSel(tr.cells[0], 0);
    changed();
  }

  function insertImage(src, alt) {
    ensureFocus();
    const img = document.createElement('img');
    img.src = src;
    img.alt = alt || '';
    if (closest('td,th,li')) {
      record();
      const r = range();
      r.collapse(false);
      r.insertNode(img);
      setSel(img.parentNode, [...img.parentNode.childNodes].indexOf(img) + 1);
      changed();
      return;
    }
    const p = document.createElement('p');
    p.append(img);
    insertBlock(p);
  }

  function setLink(url, text) {
    ensureFocus();
    record();
    const a = closest('a');
    const r = range();
    if (a) {
      a.setAttribute('href', url);
      if (text && text !== a.textContent) a.textContent = text;
    } else if (!r.collapsed && (!text || text === r.toString())) {
      document.execCommand('createLink', false, url);
    } else {
      const link = document.createElement('a');
      link.setAttribute('href', url);
      link.textContent = text || url;
      r.deleteContents();
      r.insertNode(link);
      const space = document.createTextNode('\u00a0');
      link.after(space);
      setSel(space, 1);
    }
    changed();
  }
  function removeLink(a) {
    record();
    a.replaceWith(...a.childNodes);
    changed();
  }

  /** Replaces each range with text (find and replace), as one undo step. */
  function replaceRanges(ranges, text) {
    record();
    for (const r of [...ranges].reverse()) {
      r.deleteContents();
      if (text) r.insertNode(document.createTextNode(text));
    }
    changed();
  }

  // ---------------------------------------------------------------- events

  function enterInPre(pre) {
    const r = range();
    record();
    const head = document.createRange();
    head.selectNodeContents(pre);
    head.setEnd(r.startContainer, r.startOffset);
    const tail = document.createRange();
    tail.selectNodeContents(pre);
    tail.setStart(r.endContainer, r.endOffset);
    if (r.collapsed && head.toString().endsWith('\n') && !tail.toString().replace(/\n/g, '')) {
      // Enter on an empty last line leaves the code block.
      pre.textContent = head.toString().replace(/\n+$/, '');
      const p = emptyP();
      pre.after(p);
      setSel(p, 0);
    } else {
      r.deleteContents();
      const nl = document.createTextNode('\n');
      r.insertNode(nl);
      const rest = document.createRange();
      rest.selectNodeContents(pre);
      rest.setStartAfter(nl);
      if (!rest.toString()) pre.append('\n');
      setSel(nl, 1);
    }
    changed();
  }

  /** "# ", "- ", "1. ", "[] ", "> " at the start of a paragraph. */
  function autoformat() {
    const r = range();
    const p = closest('p');
    if (!r?.collapsed || !p || p.parentElement !== el) return false;
    const before = document.createRange();
    before.selectNodeContents(p);
    before.setEnd(r.startContainer, r.startOffset);
    const action = {
      '#': () => setBlock('h1'), '##': () => setBlock('h2'), '###': () => setBlock('h3'), '>': () => setBlock('blockquote'),
      '-': () => toggleList('ul'), '*': () => toggleList('ul'), '1.': () => toggleList('ol'), '[]': () => toggleList('check'),
    }[before.toString()];
    if (!action) return false;
    record();
    before.deleteContents();
    if (!p.textContent) p.replaceChildren(br());
    setSel(p, 0);
    action();
    return true;
  }

  el.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();
    const run = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
    if (/^(arrow|home|end|page)/.test(k)) lastKind = '';
    if (mod && !e.altKey) {
      if (k === 'z') return run(e.shiftKey ? redo : undo);
      if (k === 'y') return run(redo);
      if (!e.shiftKey && (k === 'b' || k === 'i' || k === 'u')) return run(() => format({ b: 'bold', i: 'italic', u: 'underline' }[k]));
      if (!e.shiftKey && k === 'k') return run(onLink);
      if (k === '\\') return run(clearFormatting);
      if (e.shiftKey && k === 'x') return run(() => format('strikeThrough'));
      const align = { l: 'left', e: 'center', r: 'right', j: 'justify' }[k];
      if (e.shiftKey && align) return run(() => setAlign(align));
      const list = { Digit7: 'ol', Digit8: 'ul', Digit9: 'check' }[e.code];
      if (e.shiftKey && list) return run(() => toggleList(list));
    }
    if (mod && e.altKey && /^Digit[0-3]$/.test(e.code)) return run(() => setBlock(e.code === 'Digit0' ? 'p' : 'h' + e.code.slice(5)));
    if (e.key === 'Tab' && !mod && !e.altKey) {
      const cell = closest('td,th');
      if (cell) return run(() => tabCell(cell, e.shiftKey));
      const li = closest('li');
      if (li) return run(() => { record(); if (e.shiftKey) outdent(li); else indent(li); changed(); });
      if (!e.shiftKey) return run(() => { record(); document.execCommand('insertText', false, '\t'); });
    }
    if (e.key === 'Enter' && !e.shiftKey && !mod) {
      const r = range();
      if (!r) return;
      const pre = closest('pre');
      if (pre) return run(() => enterInPre(pre));
      const li = closest('li');
      if (li && r.collapsed && !li.textContent.trim() && !li.querySelector('img,ul,ol')) return run(() => { record(); outdent(li); changed(); });
      const quote = closest('blockquote');
      if (quote && r.collapsed && !quote.textContent.trim()) return run(() => setBlock('p'));
      const p = closest('p');
      if (p && p.parentElement === el && p.textContent === '---') return run(() => { record(); p.replaceChildren(br()); setSel(p, 0); const hr = document.createElement('hr'); p.before(hr); changed(); });
    }
    if (e.key === 'ArrowDown') {
      const top = topBlock(elementAt());
      if (top && top === el.lastElementChild && /^(TABLE|PRE|BLOCKQUOTE)$/.test(top.tagName)) { record(); ensureTail(); changed(); }
    }
  });

  el.addEventListener('beforeinput', (e) => {
    const t = e.inputType;
    if (t === 'historyUndo' || t === 'historyRedo') { e.preventDefault(); if (t === 'historyUndo') undo(); else redo(); return; }
    const native = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline', formatStrikeThrough: 'strikeThrough' }[t];
    if (native) { e.preventDefault(); format(native); return; }
    if (t === 'insertText' && e.data === ' ' && autoformat()) { e.preventDefault(); return; }
    record(t === 'insertText' || t === 'insertCompositionText' || t.startsWith('delete') ? 'typing' : 'command', e.data === ' ');
  });

  el.addEventListener('input', (e) => {
    if (e.isComposing) return;
    fixRoot();
    if (e.inputType === 'insertParagraph') {
      const li = closest('li');
      if (li?.parentElement.classList.contains('checklist')) {
        for (const item of [li, li.previousElementSibling]) if (item && !item.textContent) item.dataset.checked = 'false';
      }
    }
    if (e.inputType?.startsWith('delete')) dropArtifacts(el);
    fixSizes();
    changed();
  });

  el.addEventListener('mousedown', (e) => {
    lastKind = '';
    const li = e.target.closest?.('ul.checklist > li');
    if (!li || e.button !== 0) return;
    const box = li.getBoundingClientRect();
    const reach = isTouch() ? 34 : 24; // a finger needs more room around the box
    if (e.clientX - box.left > reach || e.clientY - box.top > reach + 4) return;
    e.preventDefault();
    record();
    li.dataset.checked = li.dataset.checked === 'true' ? 'false' : 'true';
    changed();
  });

  el.addEventListener('click', (e) => {
    if (e.target.closest('a')) e.preventDefault();
    onClick(e);
  });

  function insertClean(htmlText) {
    const holder = document.createElement('div');
    holder.append(sanitize(htmlText));
    tidy(holder);
    dropArtifacts(holder);
    // A single paragraph pastes into the current line instead of starting a new one.
    const only = holder.children.length === 1 && holder.firstElementChild.tagName === 'P';
    document.execCommand('insertHTML', false, only ? holder.firstElementChild.innerHTML : holder.innerHTML);
  }
  // insertText takes seconds for thousands of lines; one insertHTML of paragraphs is instant.
  function insertPlain(text) {
    const lines = text.split(/\r?\n/);
    if (lines.length < 40 || closest('pre, li, td, th')) { document.execCommand('insertText', false, text); return; }
    const holder = document.createElement('div');
    for (const line of lines) {
      const p = document.createElement('p');
      if (line) p.textContent = line.replace(/\t/g, '    ').replace(/^ | (?= )/g, '\u00a0');
      else p.append(document.createElement('br'));
      holder.append(p);
    }
    const unstyled = !closest('span, font');
    const had = new Set(el.querySelectorAll('span'));
    document.execCommand('insertHTML', false, holder.innerHTML);
    // Chrome wraps the first line in a font-size span, which would pin it to one size.
    if (unstyled) for (const s of el.querySelectorAll('span')) if (!had.has(s) && s.style.length === 1 && s.style.fontSize) s.replaceWith(...s.childNodes);
  }
  el.addEventListener('paste', (e) => {
    const data = e.clipboardData;
    e.preventDefault();
    const images = [...data.files].filter((f) => f.type.startsWith('image/'));
    if (images.length) { images.forEach(onImageFile); return; }
    record();
    const rich = data.getData('text/html');
    if (rich && !closest('pre')) insertClean(rich);
    else insertPlain(data.getData('text/plain'));
    fixRoot();
    dropArtifacts(el);
    changed();
  });
  let dragging = false;
  el.addEventListener('dragstart', () => { dragging = true; });
  el.addEventListener('dragend', () => { dragging = false; });
  el.addEventListener('drop', (e) => {
    e.stopPropagation();
    if (dragging) return; // moving text inside the page
    e.preventDefault();
    const at = document.caretRangeFromPoint?.(e.clientX, e.clientY);
    if (at && within(at.startContainer)) setSel(at.startContainer, at.startOffset);
    const images = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/'));
    if (images.length) { images.forEach(onImageFile); return; }
    ensureFocus();
    record();
    const rich = e.dataTransfer.getData('text/html');
    if (rich) insertClean(rich); else document.execCommand('insertText', false, e.dataTransfer.getData('text/plain'));
    changed();
  });

  const onSelection = () => {
    const s = sel();
    if (!s.rangeCount || !within(s.anchorNode) || !within(s.focusNode)) return;
    saved = s.getRangeAt(0).cloneRange();
    onState(state());
  };
  document.addEventListener('selectionchange', onSelection);
  el.addEventListener('focus', () => document.execCommand('defaultParagraphSeparator', false, 'p'));

  return {
    el,
    load(nodes) {
      el.replaceChildren(...nodes);
      undoStack = [];
      redoStack = [];
      saved = null;
      lastKind = '';
      pendingSize = null;
      onState({});
    },
    /** Swaps the whole text (restoring a version), undoable. */
    replace(nodes) { record(); el.replaceChildren(...nodes); saved = null; changed(); },
    focus: ensureFocus,
    caretEnd: (node) => { el.focus({ preventScroll: true }); caretEnd(node); },
    caretStart() {
      el.focus({ preventScroll: true });
      const first = el.querySelector('p,h1,h2,h3,li') || el;
      setSel(first, 0);
    },
    select(node) { el.focus({ preventScroll: true }); setSel(node.parentNode, [...node.parentNode.childNodes].indexOf(node), node.parentNode, [...node.parentNode.childNodes].indexOf(node) + 1); },
    record, changed, state, undo, redo, bookmark, goTo, format, setBlock, setAlign, toggleList, setColor, setFont, setSize, clearFormatting,
    insertHr, insertTable, tableOp, insertImage, setLink, removeLink, replaceRanges,
    selectionText: () => range()?.toString() || '',
    currentLink: () => closest('a'),
    destroy() { document.removeEventListener('selectionchange', onSelection); el.remove(); },
  };
}
