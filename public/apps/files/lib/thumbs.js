/**
 * Small image thumbnails, made once per file version and kept while the page is open.
 * Stored files are served with no-store, so without this every view switch would download them again.
 */
const cache = new Map(); // "id:modified" -> { url, promise }
const LIMIT = 500;
const SIDE = 192;

let active = 0;
const waiting = [];
const slot = () => new Promise((resolve) => {
  const run = () => { active++; resolve(); };
  if (active < 3) run();
  else waiting.push(run);
});
const release = () => { active--; waiting.shift()?.(); };

const keyOf = (file) => `${file.id}:${file.modified}`;
export const cachedThumb = (file) => cache.get(keyOf(file))?.url || null;

async function make(ctx, file) {
  await slot();
  try {
    const blob = await ctx.fs.readBlob(file.path);
    // A blob: address belongs to the OS origin, so an SVG's scripts would run if it were opened in a tab. A data: address cannot be opened.
    if (file.mime === 'image/svg+xml') return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(await blob.text())}`;
    const bitmap = await createImageBitmap(blob);
    const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = Object.assign(document.createElement('canvas'), {
      width: Math.max(1, Math.round(bitmap.width * scale)),
      height: Math.max(1, Math.round(bitmap.height * scale)),
    });
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const small = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
    return URL.createObjectURL(small);
  } finally { release(); }
}

export function loadThumb(ctx, file) {
  const key = keyOf(file);
  let entry = cache.get(key);
  if (!entry) {
    entry = { url: null };
    entry.promise = make(ctx, file).then((url) => (entry.url = url));
    entry.promise.catch(() => cache.delete(key));
    cache.set(key, entry);
    while (cache.size > LIMIT) {
      const [oldest, old] = cache.entries().next().value;
      if (old.url) URL.revokeObjectURL(old.url);
      cache.delete(oldest);
    }
  }
  return entry.promise;
}
