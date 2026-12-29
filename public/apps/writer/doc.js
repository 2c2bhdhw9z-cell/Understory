// The .page format: sanitised HTML inside <article class="w-doc" data-font data-size data-goal>.
// Everything that enters the editor (files, imports, paste, versions) goes through sanitize().
import DOMPurify from 'dompurify';
import { marked } from 'marked';

const TAGS = ['article', 'p', 'br', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'b', 'strong', 'i', 'em', 'u', 's', 'strike', 'del', 'span', 'font', 'a',
  'ul', 'ol', 'li', 'blockquote', 'pre', 'code', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'hr', 'img', 'div', 'sup', 'sub', 'mark'];
const ATTRS = ['href', 'src', 'alt', 'title', 'style', 'class', 'colspan', 'rowspan', 'start', 'color', 'face', 'data-checked', 'data-font', 'data-size', 'data-goal', 'data-stamp'];
// Only styles the editor itself sets: nothing that could position text over the rest of the desktop or load a URL.
const STYLES = ['color', 'background-color', 'font-family', 'font-size', 'font-weight', 'font-style', 'text-decoration-line', 'text-align', 'width', 'margin-left'];

export const BLOCKS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TD', 'TH', 'HR', 'DIV', 'ARTICLE']);
const CONTAINERS = new Set(['UL', 'OL', 'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'BLOCKQUOTE', 'DIV', 'ARTICLE']);

export function safeUrl(url) {
  const u = String(url || '').trim();
  if (!u) return '';
  if (/^(https?:|mailto:|tel:)/i.test(u) || u.startsWith('#')) return u;
  if (/^[a-z][a-z0-9+.-]*:/i.test(u)) return ''; // javascript:, data:, file: ...
  if (/^[^\s/@]+@[^\s/@]+\.[^\s/@]+$/.test(u)) return 'mailto:' + u;
  return 'https://' + u.replace(/^\/+/, '');
}
const safeSrc = (src) => /^(data:image\/|https?:\/\/|\/api\/fs\/raw\?)/i.test(src || '');

export function sanitize(html) {
  const frag = DOMPurify.sanitize(String(html || ''), { ALLOWED_TAGS: TAGS, ALLOWED_ATTR: ATTRS, ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false, RETURN_DOM_FRAGMENT: true });
  for (const el of [...frag.querySelectorAll('*')]) {
    if (el.hasAttribute('style')) {
      const keep = [];
      for (const prop of STYLES) {
        const v = el.style.getPropertyValue(prop);
        if (v && !/url\(|var\(|expression/i.test(v)) keep.push(`${prop}: ${v}`);
      }
      if (keep.length) el.setAttribute('style', keep.join('; '));
      else el.removeAttribute('style');
    }
    if (el.hasAttribute('class')) {
      const keep = [...el.classList].filter((c) => c === 'checklist' || c === 'w-doc');
      if (keep.length) el.setAttribute('class', keep.join(' '));
      else el.removeAttribute('class');
    }
    if (el.tagName === 'A') {
      const href = safeUrl(el.getAttribute('href'));
      if (href) el.setAttribute('href', href);
      else el.replaceWith(...el.childNodes);
    }
    if (el.tagName === 'IMG' && !safeSrc(el.getAttribute('src'))) el.replaceWith(el.getAttribute('alt') || '');
  }
  return frag;
}

const unwrap = (el) => el.replaceWith(...el.childNodes);
export const emptyP = () => { const p = document.createElement('p'); p.append(document.createElement('br')); return p; };

/** Puts content into the shape the editor expects: only blocks at the top, no layout whitespace. */
export function tidy(root) {
  root.querySelectorAll('article').forEach(unwrap);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const junk = [];
  while (walker.nextNode()) {
    const n = walker.currentNode;
    if (/\S/.test(n.data) || !n.data.includes('\n') || n.parentElement?.closest('pre')) continue;
    const between = [n.previousSibling, n.nextSibling].some((s) => s && BLOCKS.has(s.nodeName));
    if (n.parentNode === root || CONTAINERS.has(n.parentNode.nodeName) || between) junk.push(n);
  }
  junk.forEach((n) => n.remove());
  for (const div of [...root.querySelectorAll('div')]) {
    if ([...div.children].some((c) => BLOCKS.has(c.tagName))) unwrap(div);
    else { const p = document.createElement('p'); if (div.getAttribute('style')) p.setAttribute('style', div.getAttribute('style')); p.append(...div.childNodes); div.replaceWith(p); }
  }
  // Lists, tables and the like must not sit inside a paragraph or heading.
  for (const p of [...root.querySelectorAll('p,h1,h2,h3,h4,h5,h6')]) {
    const inner = [...p.children].filter((c) => /^(UL|OL|TABLE|PRE|BLOCKQUOTE|HR|P|H\d)$/.test(c.tagName));
    if (!inner.length) continue;
    unwrap(p);
  }
  let para = null;
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 8) { n.remove(); continue; }
    if (n.nodeType === 3 ? !n.data.length : BLOCKS.has(n.nodeName)) { para = null; continue; }
    if (!para) { para = document.createElement('p'); n.before(para); }
    para.append(n);
  }
  for (const el of root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote')) if (!el.firstChild) el.append(document.createElement('br'));
  if (!root.firstElementChild) root.append(emptyP());
  if (/^(TABLE|PRE|HR)$/.test(root.lastElementChild.tagName)) root.append(emptyP());
  return root;
}

export const DEFAULT_META = { font: 'Figtree', size: 11, goal: 0, stamp: 0 };

export function loadDocument(text) {
  const frag = sanitize(text);
  const article = frag.querySelector('article.w-doc');
  const meta = { ...DEFAULT_META };
  if (article) {
    meta.font = article.getAttribute('data-font') || meta.font;
    meta.size = Number(article.getAttribute('data-size')) || meta.size;
    meta.goal = Number(article.getAttribute('data-goal')) || 0;
    meta.stamp = Number(article.getAttribute('data-stamp')) || 0;
  }
  const holder = document.createElement('div');
  holder.append(frag);
  tidy(holder);
  return { meta, nodes: [...holder.childNodes] };
}

const attr = (s) => String(s).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c]));
export const wrapDocument = (inner, meta) =>
  `<article class="w-doc" data-font="${attr(meta.font)}" data-size="${Number(meta.size) || 11}" data-goal="${Number(meta.goal) || 0}"${meta.stamp ? ` data-stamp="${Number(meta.stamp)}"` : ''}>${inner}</article>`;

// ---------------------------------------------------------------- text, counts

/** Readable plain text. With markers, lists keep their bullets, numbers and tick boxes. */
export function plainText(root, { markers = true } = {}) {
  let out = '';
  const nl = () => { if (out && !out.endsWith('\n')) out += '\n'; };
  const walk = (n, depth) => {
    if (n.nodeType === 3) { out += n.data; return; }
    if (n.nodeType !== 1) return;
    const t = n.tagName;
    if (t === 'BR') { if (n.nextSibling) out += '\n'; return; }
    if (t === 'HR') { nl(); if (markers) out += '* * *\n\n'; return; }
    if (t === 'TD' || t === 'TH') {
      if (n.cellIndex > 0) out += '\t';
      out += n.textContent.trim();
      return;
    }
    if (t === 'UL' || t === 'OL') {
      nl();
      let i = Number(n.getAttribute('start')) || 1;
      for (const c of n.children) {
        if (c.tagName !== 'LI') { walk(c, depth + 1); continue; }
        nl();
        if (markers) out += '  '.repeat(depth) + (n.classList.contains('checklist') ? (c.dataset.checked === 'true' ? '[x] ' : '[ ] ') : t === 'OL' ? `${i++}. ` : '- ');
        for (const k of c.childNodes) walk(k, depth + 1);
      }
      nl();
    } else {
      if (BLOCKS.has(t)) nl();
      for (const c of n.childNodes) walk(c, depth);
      if (BLOCKS.has(t)) nl();
    }
    if (n.parentNode === root && /^(H\d|P|TABLE|UL|OL|BLOCKQUOTE|PRE)$/.test(t)) out += '\n';
  };
  for (const c of root.childNodes) walk(c, 0);
  return out.replace(/\n{3,}/g, '\n\n').replace(/\n+$/, '') + '\n';
}

const WORD = /[\p{L}\p{N}]+(?:['’.,\-_][\p{L}\p{N}]+)*/gu;
export const countWords = (s) => (s.match(WORD) || []).length;
export function stats(root) {
  const text = plainText(root, { markers: false });
  const flat = text.replace(/[\n\t]/g, '');
  return { words: countWords(text), chars: [...flat].length, charsNoSpaces: [...flat.replace(/\s/g, '')].length };
}

// ---------------------------------------------------------------- export

const esc = (s) => s.replace(/([\\`*[\]<>])/g, '\\$1').replace(/(^|\s)_|_(\s|$)/g, (m) => m.replace('_', '\\_'));

function mark(inner, open, close = open) {
  const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(inner);
  return m[2] ? `${m[1]}${open}${m[2]}${close}${m[3]}` : inner;
}

function inline(node) {
  if (node.nodeType === 3) return esc(node.data);
  if (node.nodeType !== 1) return '';
  const t = node.tagName;
  if (t === 'BR') return node.nextSibling ? '  \n' : '';
  if (t === 'IMG') return `![${node.getAttribute('alt') || 'image'}](${node.getAttribute('src')})`;
  if (t === 'CODE') return '`' + node.textContent + '`';
  let s = [...node.childNodes].map(inline).join('');
  const st = node.style;
  if (t === 'B' || t === 'STRONG' || /^(bold|[6-9]00)$/.test(st.fontWeight)) s = mark(s, '**');
  if (t === 'I' || t === 'EM' || st.fontStyle === 'italic') s = mark(s, '*');
  if (t === 'S' || t === 'STRIKE' || t === 'DEL' || st.textDecorationLine.includes('line-through')) s = mark(s, '~~');
  if (t === 'U' || st.textDecorationLine.includes('underline')) s = mark(s, '<u>', '</u>');
  if (t === 'SUP' || t === 'SUB') s = mark(s, `<${t.toLowerCase()}>`, `</${t.toLowerCase()}>`);
  if (t === 'MARK' || (st.backgroundColor && st.backgroundColor !== 'transparent')) s = mark(s, '<mark>', '</mark>');
  if (t === 'A' && node.getAttribute('href')) s = `[${s}](${node.getAttribute('href').replace(/\)/g, '%29').replace(/ /g, '%20')})`;
  return s;
}

function listMd(list, depth) {
  let i = Number(list.getAttribute('start')) || 1;
  const lines = [];
  for (const li of list.children) {
    if (li.tagName !== 'LI') { lines.push(listMd(li, depth + 1)); continue; }
    const nested = [...li.children].filter((c) => c.tagName === 'UL' || c.tagName === 'OL');
    const text = [...li.childNodes].filter((c) => !nested.includes(c)).map(inline).join('').replace(/\n/g, ' ').trim();
    const bullet = list.classList.contains('checklist') ? `- [${li.dataset.checked === 'true' ? 'x' : ' '}] ` : list.tagName === 'OL' ? `${i++}. ` : '- ';
    lines.push('   '.repeat(depth) + bullet + text);
    nested.forEach((n) => lines.push(listMd(n, depth + 1)));
  }
  return lines.join('\n');
}

function blockMd(n) {
  if (n.nodeType === 3) return esc(n.data).trim();
  const t = n.tagName;
  if (/^H[1-6]$/.test(t)) return '#'.repeat(Number(t[1])) + ' ' + [...n.childNodes].map(inline).join('').replace(/\n/g, ' ').trim();
  if (t === 'UL' || t === 'OL') return listMd(n, 0);
  if (t === 'HR') return '---';
  if (t === 'PRE') return '```\n' + n.textContent.replace(/\n$/, '') + '\n```';
  if (t === 'BLOCKQUOTE') {
    const blocks = [...n.children].some((c) => BLOCKS.has(c.tagName));
    const body = blocks ? [...n.childNodes].map(blockMd).join('\n\n') : [...n.childNodes].map(inline).join('');
    return body.split('\n').map((l) => '> ' + l).join('\n');
  }
  if (t === 'TABLE') {
    const rows = [...n.rows].map((r) => [...r.cells].map((c) => [...c.childNodes].map(inline).join('').replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|').trim()));
    if (!rows.length) return '';
    const width = Math.max(...rows.map((r) => r.length));
    const line = (r) => '| ' + Array.from({ length: width }, (_, i) => r[i] || '').join(' | ') + ' |';
    return [line(rows[0]), '|' + ' --- |'.repeat(width), ...rows.slice(1).map(line)].join('\n');
  }
  // A leading "#", "-", "1." typed as plain text must not turn into a heading or list.
  return [...n.childNodes].map(inline).join('').replace(/^(\s*)([#+-]|\d+(?=\.\s))/, '$1\\$2');
}

export const toMarkdown = (root) => [...root.childNodes].map(blockMd).filter((s) => s.trim()).join('\n\n') + '\n';

export const PRINT_CSS = `
.w-print { font: var(--pt, 11pt)/1.55 var(--ff, sans-serif); color: #161c18; white-space: pre-wrap; overflow-wrap: anywhere; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.w-print h1, .w-print h2, .w-print h3, .w-print h4 { font-family: inherit }
.w-print h1 { font-size: 2em; margin: .2em 0 .5em; line-height: 1.2 } .w-print h2 { font-size: 1.45em; margin: 1em 0 .4em } .w-print h3 { font-size: 1.18em; margin: .9em 0 .3em }
.w-print p { margin: 0 0 .65em } .w-print ul, .w-print ol { margin: 0 0 .65em; padding-left: 1.6em }
.w-print blockquote { margin: 0 0 .65em; padding: .1em 1em; border-left: 3px solid #8a9a8d; color: #46554a }
.w-print pre { background: #eef0ea; padding: 10px 12px; border-radius: 4px; font: .9em/1.45 ui-monospace, Menlo, Consolas, monospace; white-space: pre-wrap }
.w-print table { border-collapse: collapse; width: 100%; margin: 0 0 .8em } .w-print td, .w-print th { border: 1px solid #9aa89d; padding: 4px 8px; vertical-align: top; text-align: left }
.w-print img { max-width: 100%; height: auto } .w-print hr { border: 0; border-top: 1px solid #9aa89d; margin: 1em 0 }
.w-print ul.checklist { list-style: none; padding-left: .2em } .w-print ul.checklist > li::before { content: ''; display: inline-block; box-sizing: border-box; width: .85em; height: .85em; margin-right: .5em; border: 1px solid #161c18; border-radius: 2px; vertical-align: -.05em; font: 700 .85em/.85em sans-serif; text-align: center }
.w-print ul.checklist > li[data-checked="true"]::before { content: 'x'; width: 1em; height: 1em } .w-print ul.checklist > li[data-checked="true"] { color: #5d6b60 }
h1, h2, h3 { break-after: avoid } tr, img, pre { break-inside: avoid }`;

export function toHtmlFile(title, root, meta, fontStack) {
  return `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${attr(title)}</title>\n<style>body { max-width: 760px; margin: 40px auto; padding: 0 20px; } .w-print { --ff: ${fontStack}; --pt: ${meta.size}pt; }${PRINT_CSS}</style></head>\n<body><div class="w-print">${root.innerHTML}</div></body></html>\n`;
}

// ---------------------------------------------------------------- import

/** Turns the text of a .md, .txt or .html file into editor HTML (still to be sanitised by loadDocument). */
export function importHtml(name, text) {
  const ext = (name.match(/\.[^.]+$/)?.[0] || '').toLowerCase();
  if (ext === '.html' || ext === '.htm' || ext === '.page') {
    const body = new DOMParser().parseFromString(text, 'text/html').body;
    body.querySelectorAll('script,style,title,noscript,template').forEach((n) => n.remove());
    const root = body.querySelector('.w-print') || body;
    // Source files are indented for reading; outside <pre> that whitespace is a single space.
    if (ext !== '.page' && !body.querySelector('article.w-doc, .w-print')) collapse(root);
    return root.innerHTML;
  }
  if (ext === '.md' || ext === '.markdown') {
    const raw = marked.parse(text.replace(/\r\n?/g, '\n'), { gfm: true, breaks: false })
      .replace(/<input[^>]*type="checkbox"[^>]*>\s*/g, (m) => (/\schecked/.test(m) ? '\u2611' : '\u2610'));
    const holder = document.createElement('div');
    holder.append(sanitize(raw));
    for (const li of holder.querySelectorAll('li')) {
      const first = document.createTreeWalker(li, NodeFilter.SHOW_TEXT).nextNode();
      if (!first || !/^[\u2610\u2611]/.test(first.data)) continue;
      li.setAttribute('data-checked', String(first.data[0] === '\u2611'));
      first.data = first.data.slice(1);
      li.parentElement.className = 'checklist';
    }
    collapse(holder);
    return holder.innerHTML;
  }
  const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((p) => p.trim()).map((p) => `<p>${escape(p).replace(/\n/g, '<br>')}</p>`).join('') || '<p><br></p>';
}

function collapse(root) {
  root.normalize();
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const texts = [];
  while (walker.nextNode()) texts.push(walker.currentNode);
  for (const n of texts) {
    if (n.parentElement?.closest('pre')) continue;
    if (!/\S/.test(n.data) && (CONTAINERS.has(n.parentNode.nodeName) || n.parentNode === root || [n.previousSibling, n.nextSibling].some((s) => !s || BLOCKS.has(s.nodeName)))) { n.remove(); continue; }
    n.data = n.data.replace(/[ \t\r\n]+/g, ' ');
    if (!n.previousSibling && BLOCKS.has(n.parentNode.nodeName)) n.data = n.data.replace(/^ /, '');
    if (!n.nextSibling && BLOCKS.has(n.parentNode.nodeName)) n.data = n.data.replace(/ $/, '');
  }
}
