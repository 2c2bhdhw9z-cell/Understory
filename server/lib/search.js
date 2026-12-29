/**
 * One search over files and every app collection declared in a manifest:
 *   "collections": [{ "name": "notes", "label": "Note", "title": "title", "text": ["body"] }]
 */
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
          snippet: at >= 0 ? body.slice(Math.max(0, at - 30), at + 70).replace(/\s+/g, ' ') : '',
          score: inTitle ? (title.toLowerCase().startsWith(needle) ? 5 : 4) : 1,
          updatedAt: doc.updatedAt,
        });
      }
    }
  }
  for (const f of vfs.search(uid, needle)) {
    results.push({
      type: 'file', path: f.path, id: f.id, label: f.type === 'dir' ? 'Folder' : 'File', isDir: f.type === 'dir',
      title: f.name, snippet: f.snippet || f.path, score: f.score, updatedAt: f.modified,
    });
  }
  return results.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt).slice(0, 50);
}
