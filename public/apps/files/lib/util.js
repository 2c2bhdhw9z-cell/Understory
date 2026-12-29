/** File kinds, labels, sorting and name rules used across the Files app. */
import { fmt } from '@os/ui';

const EXTENSIONS = {
  image: ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.bmp', '.ico'],
  audio: ['.wav', '.mp3', '.ogg', '.m4a', '.flac'],
  video: ['.mp4', '.webm', '.mov'],
  markdown: ['.md', '.markdown'],
  text: ['.txt', '.log', '.ini', '.cfg', '.conf', '.yml', '.yaml', '.toml'],
  code: ['.js', '.mjs', '.cjs', '.ts', '.jsx', '.tsx', '.json', '.html', '.htm', '.css', '.py', '.sh', '.c', '.h', '.cpp', '.java', '.rs', '.go', '.rb', '.php', '.sql', '.xml'],
  sheet: ['.csv', '.tsv', '.sheet'],
  archive: ['.zip'],
  pdf: ['.pdf'],
  calendar: ['.ics'],
  contact: ['.vcf'],
};

export const extOf = (name) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i).toLowerCase() : ''; };
export const stemOf = (name) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(0, i) : name; };

export function kindOf(f) {
  if (f.type === 'dir') return 'folder';
  const ext = extOf(f.name);
  for (const [kind, list] of Object.entries(EXTENSIONS)) if (list.includes(ext)) return kind;
  return /^text\//.test(f.mime || '') ? 'text' : 'other';
}

/** Kinds whose content is readable text. */
export const isTextual = (f) => ['text', 'markdown', 'code', 'sheet', 'calendar', 'contact'].includes(kindOf(f));

const ICONS = { folder: 'folder', image: 'image', audio: 'music', video: 'video', markdown: 'file-text', text: 'file-text', code: 'code', sheet: 'table', archive: 'archive', pdf: 'book', calendar: 'calendar', contact: 'user', other: 'file' };
export const iconFor = (f) => ICONS[kindOf(f)];

export function kindLabel(f) {
  const ext = extOf(f.name).slice(1).toUpperCase();
  switch (kindOf(f)) {
    case 'folder': return 'Folder';
    case 'image': return `${ext === 'JPG' ? 'JPEG' : ext} image`;
    case 'audio': return `${ext} audio`;
    case 'video': return `${ext} video`;
    case 'markdown': return 'Markdown';
    case 'text': return 'Text document';
    case 'code': return `${ext} code`;
    case 'sheet': return ext === 'CSV' ? 'CSV table' : 'Spreadsheet';
    case 'archive': return 'ZIP archive';
    case 'pdf': return 'PDF document';
    case 'calendar': return 'Calendar file';
    case 'contact': return 'Contact card';
    default: return ext ? `${ext} file` : 'File';
  }
}

export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** A content snippet without Markdown punctuation. */
export const plainSnippet = (text) => String(text).replace(/(^|\s)#{1,6}\s|[*`|]+|(^|\s)>\s/g, ' ').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim();
export const sizeLabel = (f) => (f.type === 'dir' ? plural(f.items ?? 0, 'item') : fmt.bytes(f.size));
export const describe = (items) => (items.length === 1 ? `“${items[0].name}”` : plural(items.length, 'item'));

export function whenLabel(t) {
  if (!t) return '';
  const day = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const date = new Date(t);
  const now = new Date();
  const diff = Math.round((day(now) - day(date)) / 86400000);
  if (diff === 0) return `Today, ${fmt.time(t)}`;
  if (diff === 1) return `Yesterday, ${fmt.time(t)}`;
  if (date.getFullYear() === now.getFullYear()) return `${fmt.shortDate(t)}, ${fmt.time(t)}`;
  return fmt.date(t);
}

/** "/Documents/Trips" reads as "Home › Documents › Trips". */
export const placeLabel = (path) => ['Home', ...String(path || '/').split('/').filter(Boolean)].join(' › ');
export const folderName = (path) => String(path).split('/').filter(Boolean).pop() || 'Home';
export const parentOf = (path) => '/' + String(path).split('/').filter(Boolean).slice(0, -1).join('/');

const byName = (a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) || a.name.localeCompare(b.name);
const SORTERS = {
  name: byName,
  modified: (a, b) => a.modified - b.modified,
  size: (a, b) => (a.type === 'dir' ? (a.items || 0) - (b.items || 0) : a.size - b.size),
  type: (a, b) => kindLabel(a).localeCompare(kindLabel(b)),
  location: (a, b) => parentOf(a.path).localeCompare(parentOf(b.path)),
  from: (a, b) => String(a.trashedFrom).localeCompare(String(b.trashedFrom)),
  trashed: (a, b) => (a.trashedAt || 0) - (b.trashedAt || 0),
};

/** sort = {key, dir: 1|-1}; key null keeps the given order. Folders come first. */
export function sortItems(items, sort) {
  if (!sort?.key) return items;
  const compare = SORTERS[sort.key] || byName;
  return items.slice().sort((a, b) => {
    if ((a.type === 'dir') !== (b.type === 'dir')) return a.type === 'dir' ? -1 : 1;
    return compare(a, b) * sort.dir || byName(a, b);
  });
}

/** First name not in `taken` (a Set or Map): "a.txt", "a (2).txt", ... */
export function uniqueName(name, taken) {
  if (!taken.has(name)) return name;
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : '';
  for (let i = 2; ; i++) {
    const candidate = `${base} (${i})${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Why a name cannot be used, or null. */
export function nameProblem(name) {
  if (!name.trim()) return 'Type a name.';
  if (name === '.' || name === '..') return '“.” and “..” are not names.';
  if (name.includes('/')) return 'Names cannot contain “/”.';
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f]/.test(name)) return 'Names cannot contain control characters.';
  if (name.length > 180) return 'That name is too long.';
  return null;
}

/** Drops items that live inside another item of the same list. */
export const topLevel = (items) => items.filter((a) => !items.some((b) => b !== a && b.type === 'dir' && a.path.startsWith(b.path + '/')));
