/**
 * Figures for the Monitor app. About the server and other people it gives only totals (how many accounts,
 * how many are online); storage and item counts are the caller's own.
 */
export default function ({ route, auth, events, db, vfs, store }) {
  const startedAt = Date.now() - Math.round(process.uptime() * 1000);
  const sizeOf = (value) => Buffer.byteLength(JSON.stringify(value));

  route('GET', '/api/monitor/stats', (c) => {
    const uid = c.user.id;
    const items = {};
    let appData = 0;
    for (const name of db.names(uid)) {
      const docs = db.list(uid, name);
      items[name] = docs.filter((d) => !d.trashed).length;
      if (docs.length) appData += sizeOf(docs);
    }

    const usage = vfs.usage(uid);
    let trash = 0;
    let versions = 0;
    for (const node of Object.values(vfs.tree(uid).nodes)) {
      if (node.type !== 'file') continue;
      if (vfs.isTrashed(uid, node)) trash += node.size || 0;
      for (const v of store.read(`u/${uid}/versions/${node.id}/index.json`, [])) versions += v.size || 0;
    }

    return {
      now: Date.now(),
      startedAt,
      accounts: Object.keys(auth.users()).length,
      online: events.online().size,
      server: { node: process.version, memory: process.memoryUsage().rss },
      storage: { ...usage.byKind, 'App data': appData, 'Old versions': versions, Trash: trash },
      files: usage.files,
      folders: usage.folders,
      items,
    };
  });
}
