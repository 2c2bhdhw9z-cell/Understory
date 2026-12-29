// Editing commands. Each takes (value, selStart, selEnd) and returns {value, start, end} (or null
// to let the browser do its normal thing). applyEdit() writes the result through execCommand so
// that Ctrl+Z still works.
import { LIST_ITEM, inFence } from './md.js';

const lineStart = (v, i) => (i <= 0 ? 0 : v.lastIndexOf('\n', i - 1) + 1);
const lineEnd = (v, i) => { const n = v.indexOf('\n', i); return n < 0 ? v.length : n; };
const splice = (v, from, to, text) => v.slice(0, from) + text + v.slice(to);
const indentOf = (line) => /^[ \t]*/.exec(line)[0].length;

export function applyEdit(ta, op) {
  if (!op) return;
  const old = ta.value;
  if (old !== op.value) {
    // Replace only the part that changed.
    let a = 0;
    while (a < old.length && a < op.value.length && old[a] === op.value[a]) a++;
    let b = 0;
    while (b < old.length - a && b < op.value.length - a && old[old.length - 1 - b] === op.value[op.value.length - 1 - b]) b++;
    const text = op.value.slice(a, op.value.length - b);
    ta.focus();
    ta.setSelectionRange(a, old.length - b);
    const ok = text ? document.execCommand('insertText', false, text) : document.execCommand('delete');
    if (!ok || ta.value !== op.value) {
      ta.value = op.value;
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }
  ta.focus();
  ta.setSelectionRange(op.start, op.end);
}

const stars = (s, fromEnd) => (fromEnd ? /\**$/ : /^\**/).exec(s)[0].length;

/** Bold, italic, inline code: wrap the selection, or unwrap it when already wrapped. */
export function wrap(v, s, e, mark, placeholder) {
  if (s === e && /[\p{L}\p{N}]/u.test(v[s - 1] || '') && /[\p{L}\p{N}]/u.test(v[s] || '')) {
    while (s > 0 && /[\p{L}\p{N}'’]/u.test(v[s - 1])) s--;
    while (e < v.length && /[\p{L}\p{N}'’]/u.test(v[e])) e++;
  }
  while (e > s && /\s/.test(v[e - 1])) e--;
  while (s < e && /\s/.test(v[s])) s++;
  const m = mark.length;
  const sel = v.slice(s, e);
  const single = mark === '*';

  if (sel.includes('\n')) {
    // Several lines: mark each line on its own, after any list or heading prefix.
    const parts = sel.split('\n').map((l) => /^(\s*(?:(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|#{1,6}\s+|>\s*)?)(.*?)(\s*)$/.exec(l));
    const wrapped = (t) => t.length >= 2 * m && t.startsWith(mark) && t.endsWith(mark) && (!single || stars(t) % 2 === 1);
    const all = parts.every((p) => !p[2] || wrapped(p[2]));
    const out = parts.map(([, lead, text, tail]) => lead + (!text ? '' : all ? text.slice(m, -m) : wrapped(text) ? text : mark + text + mark) + tail).join('\n');
    return { value: splice(v, s, e, out), start: s, end: s + out.length };
  }
  if (sel.length >= 2 * m && sel.startsWith(mark) && sel.endsWith(mark) && (!single || stars(sel) % 2 === 1)) {
    return { value: splice(v, s, e, sel.slice(m, -m)), start: s, end: e - 2 * m };
  }
  if (v.slice(Math.max(0, s - m), s) === mark && v.slice(e, e + m) === mark && (!single || Math.min(stars(v.slice(0, s), true), stars(v.slice(e))) % 2 === 1)) {
    return { value: splice(v, s - m, e + m, sel), start: s - m, end: e - m };
  }
  const inner = sel || placeholder;
  return { value: splice(v, s, e, mark + inner + mark), start: s + m, end: s + m + inner.length };
}

/** Headings, lists, checklist and quote: change the start of every selected line. */
export function setLines(v, s, e, kind) {
  const from = lineStart(v, s);
  const to = lineEnd(v, e > s && v[e - 1] === '\n' ? e - 1 : e);
  const lines = v.slice(from, to).split('\n');
  const many = lines.length > 1;
  let out;
  if (kind === 'quote') {
    const all = lines.every((l) => /^\s*>/.test(l) || !l.trim()) && lines.some((l) => l.trim());
    out = lines.map((l) => (all ? l.replace(/^(\s*)> ?/, '$1') : `> ${l}`));
  } else if (kind[0] === 'h') {
    const level = Number(kind[1]);
    const marks = '#'.repeat(level);
    const all = level > 0 && lines.every((l) => !l.trim() || l.startsWith(marks + ' '));
    out = lines.map((l) => {
      const text = l.replace(/^#{1,6}(\s+|$)/, '');
      if (!level || all) return text;
      return text.trim() || !many ? `${marks} ${text}` : l;
    });
  } else {
    const is = (l) => {
      const m = LIST_ITEM.exec(l);
      if (!m) return false;
      const numbered = /\d/.test(m[2]);
      return kind === 'check' ? !!m[4] : kind === 'number' ? numbered && !m[4] : !numbered && !m[4];
    };
    const content = lines.filter((l) => l.trim());
    const all = content.length > 0 && content.every(is);
    let n = 0;
    out = lines.map((l) => {
      if (!l.trim() && many) return l;
      const m = LIST_ITEM.exec(l);
      const indent = m ? m[1] : /^\s*/.exec(l)[0];
      const text = m ? l.slice(m[0].length) : l.slice(indent.length);
      if (all) return indent + text;
      n++;
      if (kind === 'check') return `${indent}- ${m?.[4] ? m[4].trim() : '[ ]'} ${text}`;
      return `${indent}${kind === 'number' ? `${n}.` : '-'} ${text}`;
    });
  }
  const text = out.join('\n');
  const value = splice(v, from, to, text);
  if (s === e) {
    // Keep the caret at the same distance from the end of its line.
    const pos = from + Math.max(0, out[0].length - (lines[0].length - (s - from)));
    return { value, start: pos, end: pos };
  }
  return { value, start: from, end: from + text.length };
}

export function codeBlock(v, s, e) {
  const sel = v.slice(s, e);
  if (!sel.includes('\n') && !(s === e && lineStart(v, s) === s && lineEnd(v, s) === s)) return wrap(v, s, e, '`', 'code');
  const from = lineStart(v, s);
  const to = lineEnd(v, e > s && v[e - 1] === '\n' ? e - 1 : e);
  const body = v.slice(from, to) || 'code';
  const out = '```\n' + body + '\n```';
  return { value: splice(v, from, to, out), start: from + 4, end: from + 4 + body.length };
}

export function link(v, s, e) {
  const sel = v.slice(s, e).trim();
  if (/^(https?:\/\/|mailto:)\S+$/.test(sel)) {
    return { value: splice(v, s, e, `[link text](${sel})`), start: s + 1, end: s + 10 };
  }
  const label = v.slice(s, e) || 'link text';
  const url = 'https://';
  const value = splice(v, s, e, `[${label}](${url})`);
  return s === e ? { value, start: s + 1, end: s + 1 + label.length } : { value, start: s + label.length + 3, end: s + label.length + 3 + url.length };
}

export function insertBlock(v, s, e, block) {
  const before = v.slice(0, s);
  const lead = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const value = splice(v, s, e, lead + block);
  const pos = s + lead.length + block.length;
  return { value, start: pos, end: pos };
}

/** Renumbers the ordered list items in the list that contains position `at`. */
export function renumber(value, at) {
  const lines = value.split('\n');
  const i = value.slice(0, at).split('\n').length - 1;
  const inList = (l) => l !== undefined && (LIST_ITEM.test(l) || /^\s+\S/.test(l));
  if (!inList(lines[i])) return value;
  let a = i;
  while (inList(lines[a - 1])) a--;
  let b = i;
  while (inList(lines[b + 1])) b++;
  const stack = [];
  for (let k = a; k <= b; k++) {
    const item = LIST_ITEM.exec(lines[k]);
    if (!item) continue;
    const depth = item[1].length;
    while (stack.length && stack.at(-1).depth > depth) stack.pop();
    let level = stack.at(-1)?.depth === depth ? stack.at(-1) : null;
    if (!level) stack.push((level = { depth, next: null }));
    const num = /^(\s*)(\d{1,9})([.)])(.*)$/.exec(lines[k]);
    if (!num) { level.next = null; continue; }
    const n = level.next ?? (stack.length === 1 ? Number(num[2]) : 1);
    lines[k] = `${num[1]}${n}${num[3]}${num[4]}`;
    level.next = n + 1;
  }
  return lines.join('\n');
}

/** Renumbers around the caret and keeps the caret next to the same text. */
function renumbered(value, pos) {
  const next = renumber(value, pos);
  if (next === value) return { value, start: pos, end: pos };
  const row = value.slice(0, pos).split('\n').length - 1;
  const fromLineEnd = lineEnd(value, pos) - pos;
  const lines = next.split('\n');
  const end = lines.slice(0, row + 1).join('\n').length;
  const p = end - fromLineEnd;
  return { value: next, start: p, end: p };
}

/** Enter inside a list or quote continues it; Enter on an empty item ends it. */
export function enter(v, s, e) {
  if (s !== e) return null;
  const from = lineStart(v, s);
  const before = v.slice(from, s);
  const end = lineEnd(v, s);
  const after = v.slice(s, end);
  const indent = /^[ \t]*/.exec(before)[0];
  if (!inFence(v.slice(0, from))) {
    const m = /^((?:\s*>[ \t]?)*)([ \t]*)([-*+]|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]*)?/.exec(before);
    if (m) {
      const [prefix, quote, pad, marker, num, delim, space, box] = m;
      if (!(before.slice(prefix.length) + after).trim()) {
        // Empty item: go out one level, or leave the list.
        if (pad.length) return tab(v, s, e, true);
        return renumbered(splice(v, from, end, quote), from + quote.length);
      }
      const insert = `\n${quote}${pad}${num ? `${Number(num) + 1}${delim}` : marker}${space}${box ? '[ ] ' : ''}`;
      // Splitting an item: the space at the split point would double up after the new marker.
      return renumbered(splice(v, s, s + /^[ \t]*/.exec(after)[0].length, insert), s + insert.length);
    }
    const q = /^((?:\s*>[ \t]?)+)/.exec(before);
    if (q) {
      if (!(before.slice(q[0].length) + after).trim()) return { value: splice(v, from, end, ''), start: from, end: from };
      const insert = `\n${q[0].trimEnd()} `;
      return { value: splice(v, s, s, insert), start: s + insert.length, end: s + insert.length };
    }
  }
  if (!indent) return null;
  return { value: splice(v, s, s, '\n' + indent), start: s + indent.length + 1, end: s + indent.length + 1 };
}

/** Tab indents (nesting list items under the one above); Shift+Tab outdents. */
export function tab(v, s, e, outdent) {
  const from = lineStart(v, s);
  const to = lineEnd(v, e > s && v[e - 1] === '\n' ? e - 1 : e);
  const lines = v.slice(from, to).split('\n');
  const many = lines.length > 1;
  const listed = lines.find((l) => LIST_ITEM.test(l));
  if (!many && !listed) {
    if (!outdent) return { value: splice(v, s, e, '  '), start: s + 2, end: s + 2 };
    const cut = /^( {1,2}|\t)/.exec(lines[0])?.[0].length || 0;
    const pos = Math.max(from, s - cut);
    return { value: splice(v, from, from + cut, ''), start: pos, end: pos };
  }
  const above = v.slice(0, from).split('\n').slice(0, -1).reverse();
  const cur = indentOf(listed || lines[0]);
  let step = 2;
  if (listed) {
    const parent = above.find((l) => LIST_ITEM.test(l) && (outdent ? indentOf(l) < cur : indentOf(l) <= cur));
    if (outdent) step = parent !== undefined ? cur - indentOf(parent) : cur;
    else if (parent !== undefined) step = Math.max(2, indentOf(parent) + LIST_ITEM.exec(parent)[2].length + 1 - cur);
  }
  const out = lines.map((l) => (many && !l.trim() ? l : outdent ? l.slice(Math.min(step, indentOf(l))) : ' '.repeat(step) + l));
  const value = renumber(splice(v, from, to, out.join('\n')), from);
  const newLines = value.slice(from).split('\n').slice(0, out.length);
  const newText = newLines.join('\n');
  if (s === e) {
    const pos = from + Math.max(0, newLines[0].length - (lines[0].length - (s - from)));
    return { value, start: pos, end: pos };
  }
  return { value, start: from, end: from + newText.length };
}
