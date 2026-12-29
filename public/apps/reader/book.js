// Turning a file into a page, and finding places in it again (blocks for position, character ranges for marks).
import DOMPurify from 'dompurify';
import { marked } from 'marked';
import { escapeHtml } from '@os/ui';

export const TYPES = ['.book', '.md', '.markdown', '.txt', '.text', '.html', '.htm'];
export const MAX_BYTES = 2_000_000;

/** Plain text becomes paragraphs; short unpunctuated "Chapter 3" or ALL CAPS lines become headings. */
export function textToHtml(text) {
  return text.replace(/\r\n?/g, '\n').split(/\n[ \t]*\n+/).map((block) => {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return '';
    const one = lines.length === 1 && lines[0].length < 70 && !/[.,;:!?"”]$/.test(lines[0]);
    if (one && (/^(chapter|part|book|section|prologue|epilogue)\b/i.test(lines[0]) || /^[IVXLC]+\.?$/.test(lines[0]) || (/\p{Lu}{3}/u.test(lines[0]) && lines[0] === lines[0].toUpperCase()))) {
      return `<h2>${escapeHtml(lines[0])}</h2>`;
    }
    // Hard-wrapped prose is joined; short lines (verse, lists, addresses) keep their breaks.
    const average = lines.slice(0, -1).reduce((n, l) => n + l.length, 0) / Math.max(1, lines.length - 1);
    return `<p>${lines.map(escapeHtml).join(lines.length > 1 && average > 45 ? ' ' : '<br>')}</p>`;
  }).join('\n');
}

const cleanHtml = (source) => DOMPurify.sanitize(source, {
  FORBID_TAGS: ['style', 'form', 'input', 'button', 'textarea', 'select', 'option', 'dialog', 'iframe', 'map', 'area', 'svg', 'math', 'video', 'audio'],
  FORBID_ATTR: ['style', 'action', 'formaction', 'form', 'popover', 'popovertarget', 'autofocus', 'class'],
});

// Unlike notes, a single line break in a book is only wrapping.
const fromMarkdown = (text) => cleanHtml(marked.parse(text, { gfm: true, breaks: false }));

export function toHtml(text, ext) {
  if (['.md', '.markdown'].includes(ext)) return fromMarkdown(text);
  if (['.html', '.htm'].includes(ext) || /^\s*(<!doctype html|<html|<body)/i.test(text)) return cleanHtml(text);
  if (ext === '.book' && /^(#{1,3} |\* |- |> )/m.test(text)) return fromMarkdown(text);
  return textToHtml(text);
}

const BLOCKS = 'h1,h2,h3,h4,h5,h6,p,li,pre,blockquote,dt,dd,tr,div,figcaption';
/** The innermost text blocks in reading order: the unit for position, bookmarks and reading aloud. */
export const blocksOf = (root) => [...root.querySelectorAll(BLOCKS)].filter((el) => !el.querySelector(BLOCKS) && el.textContent.trim());

export function topOf(el, scroller) {
  let y = 0;
  for (let n = el; n && n !== scroller; n = n.offsetParent) y += n.offsetTop;
  return y;
}
/** Index of the first block still showing at the top of the scrolled page. */
export function topBlock(blocks, scroller) {
  const edge = scroller.scrollTop + 12;
  const i = blocks.findIndex((b) => topOf(b, scroller) + b.offsetHeight > edge);
  return i < 0 ? Math.max(0, blocks.length - 1) : i;
}

export function offsetIn(root, node, offset) {
  const r = document.createRange();
  r.selectNodeContents(root);
  r.setEnd(node, offset);
  return r.toString().length;
}

/** Wraps the characters [start, end) of root's text in elements made by `make`. Returns them. */
export function wrap(root, start, end, make) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const found = [];
  let at = 0;
  for (let node = walker.nextNode(); node && at < end; node = walker.nextNode()) {
    const len = node.data.length;
    if (at + len > start) found.push([node, Math.max(0, start - at), Math.min(len, end - at)]);
    at += len;
  }
  return found.filter(([n, a, b]) => b > a && n.data.slice(a, b).trim()).map(([node, a, b]) => {
    const part = a ? node.splitText(a) : node;
    if (b - a < part.data.length) part.splitText(b - a);
    const el = make();
    part.replaceWith(el);
    el.append(part);
    return el;
  });
}

/** Where a saved highlight is now: where it was, or else the nearest copy of its words. -1 if they are gone. */
export function locate(full, h) {
  if (full.slice(h.start, h.end) === h.text) return h.start;
  let best = -1;
  for (let i = full.indexOf(h.text); i >= 0; i = full.indexOf(h.text, i + 1)) {
    if (best < 0 || Math.abs(i - h.start) < Math.abs(best - h.start)) best = i;
  }
  return best;
}

export function matches(full, query) {
  const needle = query.toLowerCase();
  const hay = full.toLowerCase();
  const out = [];
  if (needle.length) for (let i = hay.indexOf(needle); i >= 0 && out.length < 500; i = hay.indexOf(needle, i + needle.length)) out.push(i);
  return out;
}
