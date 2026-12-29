/**
 * One search over files and every app collection declared in a manifest:
 *   "collections": [{ "name": "notes", "label": "Note", "title": "title", "text": ["body"] }]
 */
/** Markdown marks read as noise in a one-line preview. */
const plain = (s) => s
  .replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1')
  .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
  .replace(/(^|\s)(?:#{1,6}|>)(?=\s)/g, '$1')
  .replace(/(^|\s)[-*+]\s+\[[ xX]\](?=\s)/g, '$1')
  .replace(/(^|\s)\|?(?:\s*:?-{3,}:?\s*\|)+/g, '$1')
  .replace(/\*+|~~|`/g, '')
  .replace(/\s*\|[\s|]*/g, ' · ');

/** The words around the match, or '' when the text does not hold it. */
function around(text, needle) {
  const flat = text.replace(/\s+/g, ' ');
  const at = flat.toLowerCase().indexOf(needle);
  return at < 0 ? '' : flat.slice(Math.max(0, at - 30), at + 70).replace(/^[\s·]+|[\s·]+$/g, '');
}

export function search({ uid, q, vfs, db, manifests }) {
  const needle = q.trim().toLowerCase();
  if (!needle) return [];
  const results = [];
  for (const app of manifests) {
    for (const c of app.collections || []) {
      for (const doc of db.list(uid, c.name)) {
        if (doc.trashed) continue;
        const title = String(doc[c.title || 'title'] || '');
        const body = (c.text || []).map((f) => (typeof doc[f] === 'string' ? doc[f] : JSON.stringify(doc[f] ?? ''))).join(' ');
        const inTitle = title.toLowerCase().includes(needle);
        const at = body.toLowerCase().indexOf(needle);
        if (!inTitle && at < 0) continue;
        results.push({
          type: 'doc', app: app.id, collection: c.name, id: doc.id, label: c.label || app.name,
          title: title || body.slice(0, 40) || '(untitled)',
          snippet: at >= 0 ? around(plain(body), needle) || around(body, needle) : '',
          score: inTitle ? (title.toLowerCase().startsWith(needle) ? 5 : 4) : 1,
          updatedAt: doc.updatedAt,
        });
      }
    }
  }
  for (const f of vfs.search(uid, needle)) {
    results.push({
      type: 'file', path: f.path, id: f.id, label: f.type === 'dir' ? 'Folder' : 'File', isDir: f.type === 'dir',
      title: f.name, snippet: (/\.md$/i.test(f.name) ? plain(f.snippet).trim() : f.snippet) || f.path, score: f.score, updatedAt: f.modified,
    });
  }
  return results.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt).slice(0, 50);
}
