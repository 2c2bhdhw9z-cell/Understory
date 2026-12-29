// Plain Markdown text helpers: no DOM and no app state.

export const WIKI = /\[\[([^\[\]\n|]+?)(?:\|([^\[\]\n]*?))?\]\]/g;
export const LIST_ITEM = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(\[[ xX]\](?:\s+|$))?/;
export const TASK_LINE = /^(\s*(?:>\s*)*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX])\](?=\s|$)/;
const FENCE = /^ {0,3}(?:> ?)*(`{3,}|~{3,})/;

/** The note's lines with fenced code blanked, so scanners ignore code. */
export function maskFences(body) {
  let fence = null;
  return String(body || '').split('\n').map((line) => {
    const m = FENCE.exec(line);
    if (!fence) {
      if (!m) return line;
      fence = m[1];
      return '';
    }
    if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !line.slice(m[0].length).trim()) fence = null;
    return '';
  });
}

/** Is the text that ends here inside an unclosed code fence? */
export function inFence(textBefore) {
  let fence = null;
  for (const line of textBefore.split('\n')) {
    const m = FENCE.exec(line);
    if (!fence) fence = m ? m[1] : null;
    else if (m && m[1][0] === fence[0] && m[1].length >= fence.length && !line.slice(m[0].length).trim()) fence = null;
  }
  return !!fence;
}

const prose = (body) => maskFences(body).join('\n').replace(/`+[^`\n]*`+/g, ' ');

/** Lower-cased #tags used in a note (code and link addresses do not count). */
export function tagsOf(body) {
  const text = prose(body).replace(/\]\([^)\n]*\)/g, '] ').replace(/[a-z]+:\/\/\S+/gi, ' ');
  const found = new Set();
  for (const m of text.matchAll(/(?<![\p{L}\p{N}_/&#\\])#([\p{L}\p{N}_/-]*\p{L}[\p{L}\p{N}_/-]*)/gu)) found.add(m[1].toLowerCase());
  return [...found];
}

const norm = (s) => String(s || '').trim().toLowerCase();

/** Does the body contain a [[link]] to this title? Returns the linking line, or null. */
export function lineLinkingTo(body, title) {
  const want = norm(title);
  if (!want) return null;
  const masked = maskFences(body);
  for (const line of masked) {
    for (const m of line.matchAll(WIKI)) if (norm(m[1]) === want) return line.trim();
  }
  return null;
}

/** Points every [[oldTitle]] (with or without |alias) at newTitle. */
export function renameLinks(body, oldTitle, newTitle) {
  const want = norm(oldTitle);
  const masked = maskFences(body);
  return String(body).split('\n').map((line, i) => (masked[i] === '' ? line
    : line.replace(WIKI, (all, target, alias) => (norm(target) === want ? `[[${newTitle}${alias === undefined ? '' : '|' + alias}]]` : all)))).join('\n');
}

/** A line with its Markdown punctuation removed. */
export const plain = (s) => String(s)
  .replace(/^\s*(?:>\s*)*/, '')
  .replace(/^(?:#{1,6}\s+|[-*+]\s+|\d{1,9}[.)]\s+)/, '')
  .replace(/^\[[ xX]\](\s+|$)/, '')
  .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\[\[([^\]|]+)\|([^\]]*)\]\]/g, '$2')
  .replace(/\[\[([^\]]+)\]\]/g, '$1')
  .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/\*\*|__|~~|`/g, '')
  .replace(/(^|[^\p{L}\p{N}])[*_]([^*_]+)[*_](?![\p{L}\p{N}])/gu, '$1$2')
  .trim();

/** The first meaningful line of a note, for the list. */
export function excerpt(body, max = 100) {
  const lines = String(body || '').split('\n');
  const text = lines.find((l) => plain(l) && !/^\s*(#{1,6}\s|```|~~~|-{3,}\s*$)/.test(l)) ?? lines.find((l) => plain(l)) ?? '';
  return plain(text).slice(0, max);
}

/** Headings with their line number, for the outline. */
export function headings(body) {
  const lines = maskFences(body);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const atx = /^ {0,3}(?:> ?)*(#{1,6})[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line);
    if (atx) {
      if (plain(atx[2])) out.push({ level: atx[1].length, text: plain(atx[2]), line: i });
      continue;
    }
    // "Title" underlined with === or --- is a heading too.
    const under = lines[i + 1] !== undefined && /^ {0,3}(=+|-{2,})[ \t]*$/.exec(lines[i + 1]);
    if (under && line.trim() && !/^\s*([-*+>|#]|\d+[.)]\s)/.test(line) && !/^ {4}/.test(line)) {
      out.push({ level: under[1][0] === '=' ? 1 : 2, text: plain(line), line: i });
    }
  }
  return out;
}

export function counts(body) {
  const text = String(body || '');
  const clean = text.replace(/!?\[([^\]]*)\]\([^)]*\)/g, ' $1 ').replace(/[a-z]+:\/\/\S+/gi, ' link ').replace(/\[[ xX]\]/g, ' ');
  const words = (clean.match(/[\p{L}\p{N}]+(?:['’.,_-][\p{L}\p{N}]+)*/gu) || []).length;
  return { words, chars: [...text].length, minutes: Math.ceil(words / 220) };
}

export function taskProgress(body) {
  let done = 0;
  let total = 0;
  for (const line of maskFences(body)) {
    const m = TASK_LINE.exec(line);
    if (m) { total++; if (m[2] !== ' ') done++; }
  }
  return { done, total };
}

export function toggleTask(body, line) {
  const lines = String(body).split('\n');
  if (lines[line] === undefined) return body;
  lines[line] = lines[line].replace(TASK_LINE, (all, lead, mark) => `${lead}[${mark === ' ' ? 'x' : ' '}]`);
  return lines.join('\n');
}

/** Search words; "#tag" words match tags. */
export const searchTerms = (q) => String(q || '').toLowerCase().split(/\s+/).filter(Boolean);

export function matches(note, terms, tags) {
  const hay = `${note.title || ''}\n${note.body || ''}`.toLowerCase();
  return terms.every((t) => (t.length > 1 && t[0] === '#' ? tags.some((tag) => tag.startsWith(t.slice(1))) : hay.includes(t)));
}

/** Splits text into [{text, hit}] around the search words. */
export function highlightParts(text, terms) {
  const words = terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).sort((a, b) => b.length - a.length);
  if (!words.length || !text) return [{ text, hit: false }];
  return String(text).split(new RegExp(`(${words.join('|')})`, 'gi')).map((part, i) => ({ text: part, hit: i % 2 === 1 })).filter((p) => p.text);
}

/** A short piece of the note around the first search hit. */
export function snippet(body, terms) {
  const flat = String(body || '').split('\n').map(plain).filter(Boolean).join(' · ');
  const low = flat.toLowerCase();
  const hits = terms.map((t) => low.indexOf(t)).filter((i) => i >= 0);
  if (!hits.length) return excerpt(body);
  const at = Math.min(...hits);
  const from = Math.max(0, at - 28);
  return (from ? '…' : '') + flat.slice(from, at + 80) + (flat.length > at + 80 ? '…' : '');
}

export const safeFileName = (title) => (String(title || '').replace(/[\\/\x00-\x1f:*?"<>|]+/g, '-').replace(/^\.+/, '').trim() || 'Untitled note').slice(0, 120);

/** "Name", "Name 2", "Name 3"… — whichever is not used yet. */
export function freeTitle(base, taken) {
  const used = new Set(taken.map(norm));
  if (!used.has(norm(base))) return base;
  for (let i = 2; ; i++) if (!used.has(norm(`${base} ${i}`))) return `${base} ${i}`;
}
