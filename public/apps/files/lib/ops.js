/** File operations. Every function reports its own failures with a toast. */
import { downloadBlob } from '@os/ui';
import { createZip, readZip } from './zip.js';
import { MAX_FILE } from './upload.js';
import { describe, folderName, parentOf, plural, stemOf, topLevel, uniqueName } from './util.js';
import { askConflict } from '../ui/dialogs.js';

const MAX_ARCHIVE_CONTENT = 256 * 1024 * 1024;

const listing = async (ctx, folder) => new Map((await ctx.fs.list(folder)).map((f) => [f.name, f]));

/** Runs fn for each item, collecting successes and toasting the first failure. */
async function each(ctx, items, fn) {
  const done = [];
  let failure = null;
  for (const item of items) {
    try {
      const result = await fn(item);
      if (result !== undefined) done.push(result);
    } catch (e) { failure ||= e; }
  }
  if (failure) ctx.toast(failure.message);
  return done;
}

export async function createFolder(ctx, folder) {
  const name = uniqueName('New folder', await listing(ctx, folder));
  return ctx.fs.mkdir(ctx.paths.join(folder, name), { exclusive: true });
}

export async function createTextFile(ctx, folder) {
  const name = uniqueName('Untitled.txt', await listing(ctx, folder));
  return ctx.fs.write(ctx.paths.join(folder, name), '', { overwrite: false });
}

/** Renames in place. Returns the new info, or throws with a readable message. */
export async function rename(ctx, item, name) {
  const folder = ctx.paths.dirname(item.path);
  const clash = (await listing(ctx, folder)).get(name);
  // The server would move the item *into* a folder of that name, so refuse clashes here.
  if (clash && clash.id !== item.id) throw new Error(`“${name}” already exists in this folder.`);
  return ctx.fs.move(item.path, ctx.paths.join(folder, name));
}

/**
 * Moves or copies items into a folder, asking what to do about name clashes.
 * Resolves with [{ from, info }] for what was done.
 */
export async function transfer(ctx, items, folder, mode, { quiet = false } = {}) {
  const sources = topLevel(items);
  let existing;
  try { existing = await listing(ctx, folder); } catch (e) { ctx.toast(e.message); return []; }
  const clashes = (item) => {
    const other = existing.get(item.name);
    return other && other.id !== item.id && ctx.paths.dirname(item.path) !== folder;
  };
  let remaining = sources.filter(clashes).length;
  let policy = null;
  let cancelled = false;
  const replaced = [];

  const done = await each(ctx, sources, async (item) => {
    if (cancelled) return undefined;
    const from = item.path;
    const sameFolder = ctx.paths.dirname(from) === folder;
    if (folder === from || folder.startsWith(from + '/')) throw new Error(`“${item.name}” cannot go inside itself.`);
    if (sameFolder && mode === 'move') return undefined;
    let name = item.name;
    if (sameFolder) name = uniqueName(name, existing);
    else if (clashes(item)) {
      const other = existing.get(name);
      // Replacing a folder that contains the source would throw the source away with it.
      const unsafe = from.startsWith(other.path + '/');
      const choice = policy || (await askConflict(ctx, { name, folder, remaining, canReplace: !unsafe }));
      remaining--;
      if (choice.all) policy = choice;
      if (choice.action === 'cancel') { cancelled = true; return undefined; }
      if (choice.action === 'skip') return undefined;
      if (choice.action === 'replace' && !unsafe) replaced.push(await ctx.fs.trash(other.path));
      else name = uniqueName(name, existing);
    }
    const to = ctx.paths.join(folder, name);
    const info = mode === 'move' ? await ctx.fs.move(from, to) : await ctx.fs.copy(from, to);
    existing.set(info.name, info);
    return { from, info };
  });

  if (done.length && !quiet) {
    const what = describe(done.map((d) => d.info));
    const where = folderName(folder);
    if (mode === 'move') {
      ctx.toast(`Moved ${what} to ${where}.`, {
        action: 'Undo',
        onAction: async () => {
          await each(ctx, done, (d) => ctx.fs.move(d.info.path, d.from));
          await each(ctx, replaced, (r) => ctx.fs.restore(r.id));
        },
      });
    } else ctx.toast(`Copied ${what} to ${where}.`);
  }
  return done;
}

export async function restore(ctx, items) {
  const done = await each(ctx, items, (item) => ctx.fs.restore(item.id));
  const folders = new Set(done.map((f) => parentOf(f.path)));
  if (done.length) ctx.toast(`Restored ${describe(done)}${folders.size === 1 ? ` to ${folderName([...folders][0])}` : ''}.`);
  return done;
}

/** Confirm, move to the Trash, and offer Undo. */
export async function moveToTrash(ctx, items) {
  const list = topLevel(items);
  const ok = await ctx.confirm(`${list.length === 1 ? `“${list[0].name}”` : plural(list.length, 'item')} will move to the Trash. You can restore from there.`, {
    title: 'Move to Trash?', ok: 'Move to Trash', danger: true,
  });
  if (!ok) return [];
  const done = await each(ctx, list, (item) => ctx.fs.trash(item.path));
  if (done.length) {
    ctx.toast(`Moved ${describe(done)} to the Trash.`, {
      action: 'Undo', onAction: () => each(ctx, done, (item) => ctx.fs.restore(item.id)),
    });
  }
  return done;
}

export async function deleteForever(ctx, items) {
  const ok = await ctx.confirm(`${items.length === 1 ? `“${items[0].name}”` : plural(items.length, 'item')} will be deleted for good. This cannot be undone.`, {
    title: 'Delete forever?', ok: 'Delete forever', danger: true,
  });
  if (!ok) return [];
  return each(ctx, items, async (item) => { await ctx.fs.purge(item.id); return item; });
}

export async function emptyTrash(ctx, count) {
  const ok = await ctx.confirm(`${plural(count, 'item')} will be deleted for good. This cannot be undone.`, {
    title: 'Empty the Trash?', ok: 'Empty Trash', danger: true,
  });
  if (!ok) return false;
  try { await ctx.fs.emptyTrash(); } catch (e) { ctx.toast(e.message); return false; }
  ctx.toast('The Trash is empty.');
  return true;
}

export async function setStar(ctx, items, starred) {
  return each(ctx, items, (item) => ctx.fs.star(item.path, starred));
}

// ---------------------------------------------------------------- archives

/** Every file and folder under the items, with names relative to the archive root. */
async function collect(ctx, items) {
  const all = items.some((i) => i.type === 'dir') ? await ctx.fs.all() : [];
  const taken = new Set();
  const entries = [];
  for (const item of topLevel(items)) {
    const root = uniqueName(item.name, taken);
    taken.add(root);
    if (item.type === 'file') {
      entries.push({ name: root, path: item.path, size: item.size, modified: item.modified });
      continue;
    }
    entries.push({ name: `${root}/`, dir: true, size: 0, modified: item.modified });
    const inside = all.filter((f) => f.path.startsWith(item.path + '/')).sort((a, b) => a.path.localeCompare(b.path));
    for (const f of inside) {
      const name = root + f.path.slice(item.path.length);
      entries.push(f.type === 'dir' ? { name: `${name}/`, dir: true, size: 0, modified: f.modified } : { name, path: f.path, size: f.size, modified: f.modified });
    }
  }
  if (entries.reduce((n, e) => n + e.size, 0) > MAX_ARCHIVE_CONTENT) throw new Error('That is more than 256 MB, too much for one archive.');
  return entries;
}

async function buildZip(ctx, items, onStatus) {
  const entries = await collect(ctx, items);
  let i = 0;
  for (const entry of entries) {
    if (!entry.dir) {
      onStatus?.(`Reading ${++i} of ${entries.filter((e) => !e.dir).length}…`);
      entry.data = await ctx.fs.readBytes(entry.path);
    }
  }
  onStatus?.('Compressing…');
  return createZip(entries);
}

const archiveName = (items) => (items.length === 1 ? `${items[0].type === 'dir' ? items[0].name : stemOf(items[0].name)}.zip` : 'Archive.zip');

/** Compresses items into a new .zip in `folder`. Returns its info. */
export async function compress(ctx, items, folder, onStatus) {
  try {
    const zip = await buildZip(ctx, items, onStatus);
    if (zip.length > MAX_FILE) throw new Error('The archive would be larger than the 64 MB file limit.');
    const name = uniqueName(archiveName(topLevel(items)), await listing(ctx, folder));
    const info = await ctx.fs.write(ctx.paths.join(folder, name), zip, { overwrite: false });
    ctx.toast(`Created “${info.name}” in ${folderName(folder)}.`);
    return info;
  } catch (e) {
    ctx.toast(e.message, { title: 'Could not compress' });
    return null;
  } finally { onStatus?.(null); }
}

/** Downloads one file as it is; folders and several items arrive as one .zip. */
export async function download(ctx, items, onStatus) {
  if (items.length === 1 && items[0].type === 'file') {
    const a = Object.assign(document.createElement('a'), { href: ctx.fs.url(items[0].path, { download: true }), download: items[0].name });
    document.body.append(a);
    a.click();
    a.remove();
    return;
  }
  try {
    const zip = await buildZip(ctx, items, onStatus);
    downloadBlob(archiveName(topLevel(items)), zip, 'application/zip');
  } catch (e) {
    ctx.toast(e.message, { title: 'Could not download' });
  } finally { onStatus?.(null); }
}

/** Entry names split into safe segments: no "..", no control characters, no absolute paths. */
function safeParts(name) {
  return name.replace(/\\/g, '/').split('/')
    // eslint-disable-next-line no-control-regex
    .map((s) => s.replace(/[\x00-\x1f]/g, '').slice(0, 180))
    .filter((s) => s && s !== '.' && s !== '..');
}

/** Extracts a .zip into a new folder inside `folder`. Returns the new folder's info. */
export async function extract(ctx, file, folder, onStatus) {
  try {
    onStatus?.('Opening the archive…');
    const entries = readZip(await ctx.fs.readBytes(file.path))
      .map((entry) => ({ entry, parts: safeParts(entry.name) }))
      .filter(({ parts }) => parts.length && parts[0] !== '__MACOSX' && parts.at(-1) !== '.DS_Store');
    if (!entries.length) throw new Error('The archive is empty.');
    if (entries.reduce((n, x) => n + x.entry.size, 0) > MAX_ARCHIVE_CONTENT) throw new Error('The archive holds more than 256 MB.');

    // An archive with a single top folder keeps that folder; otherwise wrap it in one named after the archive.
    const tops = new Set(entries.map((x) => x.parts[0]));
    const wrapped = tops.size === 1 && entries.every((x) => x.parts.length > 1 || x.entry.dir);
    const rootName = uniqueName(wrapped ? [...tops][0] : stemOf(file.name), await listing(ctx, folder));
    const root = await ctx.fs.mkdir(ctx.paths.join(folder, rootName), { exclusive: true });

    const used = new Set();
    const files = entries.filter((x) => !x.entry.dir).length;
    let n = 0;
    let failure = null;
    for (const { entry, parts } of entries) {
      const rel = wrapped ? parts.slice(1) : parts;
      if (!rel.length) continue;
      try {
        if (entry.dir) { await ctx.fs.mkdir(ctx.paths.join(root.path, ...rel)); continue; }
        onStatus?.(`Extracting ${++n} of ${files}…`);
        const parent = ctx.paths.join(root.path, ...rel.slice(0, -1));
        const path = ctx.paths.join(parent, uniqueName(rel.at(-1), { has: (name) => used.has(ctx.paths.join(parent, name)) }));
        used.add(path);
        await ctx.fs.write(path, await entry.read(), { overwrite: false });
      } catch (e) { failure ||= e; }
    }
    if (failure) ctx.toast(failure.message, { title: 'Some items were not extracted' });
    else ctx.toast(`Extracted “${file.name}” to “${root.name}”.`);
    return root;
  } catch (e) {
    ctx.toast(e.message, { title: 'Could not extract' });
    return null;
  } finally { onStatus?.(null); }
}
