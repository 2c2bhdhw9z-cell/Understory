// Markdown to safe HTML for the preview (wiki links, #tags, clickable checkboxes) and for export.
import { Marked } from 'marked';
import DOMPurify from 'dompurify';
import { escapeHtml } from '@os/ui';
import { maskFences, headings, highlightParts, plain, TASK_LINE } from './md.js';

// An invisible marker carries a source line number through the Markdown parser.
const MARK = '\u2063';
const MARKS = /[ ]?\u2063([th])(\d+)\u2063/g;

const wikiLink = {
  name: 'wiki',
  level: 'inline',
  start(src) { const i = src.indexOf('[['); return i < 0 ? undefined : i; },
  tokenizer(src) {
    const m = /^\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]*?))?\]\]/.exec(src);
    if (m) return { type: 'wiki', raw: m[0], target: m[1].trim(), label: (m[2] || m[1]).trim() };
    return undefined;
  },
  renderer(t) { return `<a class="notes-wiki" href="#" data-wiki="${escapeHtml(t.target)}">${escapeHtml(t.label)}</a>`; },
};

const hashTag = {
  name: 'hashtag',
  level: 'inline',
  start(src) { const m = /(^|[\s(,;:!?"'])#(?=[\p{L}\p{N}_/-]*\p{L})/u.exec(src); return m ? m.index + m[1].length : undefined; },
  tokenizer(src) {
    const m = /^#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/u.exec(src);
    if (m && !this.lexer.state.inLink) return { type: 'hashtag', raw: m[0], tag: m[1] };
    return undefined;
  },
  renderer(t) { return `<a class="notes-tag" href="#" data-tag="${escapeHtml(t.tag.toLowerCase())}">#${escapeHtml(t.tag)}</a>`; },
};

const marked = new Marked({ gfm: true, breaks: true, extensions: [wikiLink, hashTag] });

const CLEAN = { ADD_ATTR: ['target'], FORBID_TAGS: ['style', 'button', 'form', 'textarea', 'select', 'dialog', 'iframe'], FORBID_ATTR: ['style'] };

function parse(source) {
  const tpl = document.createElement('template');
  tpl.innerHTML = DOMPurify.sanitize(marked.parse(source), CLEAN);
  return tpl;
}

const textNodes = (root) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const out = [];
  while (walker.nextNode()) out.push(walker.currentNode);
  return out;
};

function markLines(body) {
  const masked = maskFences(body);
  const titles = new Set(headings(body).map((h) => h.line));
  return body.split('\n').map((line, i) => {
    if (masked[i] === '' && line !== '') return line;
    if (TASK_LINE.test(line)) return line.replace(TASK_LINE, (all) => `${all} ${MARK}t${i}${MARK}`);
    if (titles.has(i)) return line.replace(/([ \t]+#+)?[ \t]*$/, ` ${MARK}h${i}${MARK}$1`);
    return line;
  }).join('\n');
}

export const slug = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');

/** HTML for the preview pane. titles: Set of lower-cased note titles; terms: search words to mark. */
export function renderPreview(body, { titles = new Set(), terms = [], fileUrl, readOnly = false } = {}) {
  const source = String(body || '');
  const lines = source.split('\n');
  const tpl = parse(markLines(source));
  const root = tpl.content;

  for (const node of textNodes(root)) {
    if (!node.data.includes(MARK)) continue;
    node.data = node.data.replace(MARKS, (all, kind, line) => {
      const el = node.parentElement;
      if (kind === 't') {
        const box = el?.closest('li')?.querySelector('input[type="checkbox"]');
        if (box && !box.dataset.line) {
          box.dataset.line = line;
          box.setAttribute('aria-label', plain(lines[Number(line)]) || 'Task');
          if (!readOnly) box.removeAttribute('disabled');
        }
      } else {
        const h = el?.closest('h1,h2,h3,h4,h5,h6');
        if (h) h.dataset.line = line;
      }
      return '';
    }).replaceAll(MARK, '');
  }

  // Strike through the words of a ticked item only, not the items nested under it.
  for (const box of root.querySelectorAll('input[data-line][checked]')) {
    const done = document.createElement('span');
    done.className = 'notes-done';
    while (box.nextSibling && !/^(UL|OL|P|PRE|BLOCKQUOTE)$/.test(box.nextSibling.nodeName)) done.append(box.nextSibling);
    if (done.firstChild?.nodeType === Node.TEXT_NODE) done.firstChild.data = done.firstChild.data.trimStart();
    box.after(' ', done);
  }

  for (const a of root.querySelectorAll('a[href]')) {
    if (a.dataset.wiki !== undefined) {
      const exists = titles.has(a.dataset.wiki.toLowerCase());
      a.classList.toggle('missing', !exists);
      a.title = exists ? `Open “${a.dataset.wiki}”` : `Create “${a.dataset.wiki}”`;
    } else if (a.dataset.tag === undefined && !a.getAttribute('href').startsWith('#')) {
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
    }
  }
  if (fileUrl) {
    // Pictures stored in Files: ![a](/Pictures/a.png)
    for (const img of root.querySelectorAll('img[src^="/"]')) {
      const src = img.getAttribute('src');
      if (src.startsWith('//') || src.startsWith('/api/')) continue;
      try { img.setAttribute('src', fileUrl(decodeURI(src))); } catch { /* leave a bad address as it is */ }
    }
  }
  if (terms.length) {
    for (const node of textNodes(root)) {
      const parts = highlightParts(node.data, terms.filter((t) => t[0] !== '#'));
      if (!parts.some((p) => p.hit)) continue;
      node.replaceWith(...parts.map((p) => (p.hit ? Object.assign(document.createElement('mark'), { textContent: p.text }) : document.createTextNode(p.text))));
    }
  }
  return tpl.innerHTML;
}

/** Clean HTML to paste elsewhere: note links and tags become plain text. */
export function exportHtml(title, body) {
  const tpl = parse(String(body || ''));
  for (const a of tpl.content.querySelectorAll('a[data-wiki], a[data-tag]')) a.replaceWith(a.textContent);
  const html = tpl.innerHTML.trim();
  return title && !/^<h1[\s>]/.test(html) ? `<h1>${escapeHtml(title)}</h1>\n${html}` : html;
}
