// The unfinished drawing lives on the server, so it survives closing the window and reloading.
// Layer pixels are stored as PNG text in pieces; the small "meta" document is written last.
import { makeCanvas, newKey } from './engine.js';

const PIECE = 2_000_000;

/** PNG text of a canvas, encoded without freezing the brush. */
const encode = (canvas) => new Promise((resolve, reject) => canvas.toBlob((blob) => {
  if (!blob) return reject(new Error('A layer could not be encoded.'));
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
}, 'image/png'));

const load = (url) => new Promise((resolve, reject) => {
  const img = new Image();
  img.onload = () => resolve(img);
  img.onerror = () => reject(new Error('A layer of the draft could not be read.'));
  img.src = url;
});

export function draftStore(ctx) {
  const metaCol = ctx.db('sketch_draft');
  const pxCol = ctx.db('sketch_pixels');
  const saved = new Map(); // layer key -> { rev, n }
  const stored = new Set(); // ids of the pieces on the server

  return {
    async load() {
      // list(), not get(): a get() of a draft that does not exist yet logs a 404 in the console.
      const meta = (await metaCol.list()).find((d) => d.id === 'meta');
      if (!meta) return null;
      const pieces = new Map((await pxCol.list()).map((d) => [d.id, d.data]));
      for (const id of pieces.keys()) stored.add(id);
      const layers = [];
      for (const l of meta.layers) {
        let url = '';
        for (let i = 0; i < l.n; i++) url += pieces.get(`${l.key}.${l.rev}.${i}`) || '';
        const canvas = makeCanvas(meta.w, meta.h);
        if (url) canvas.getContext('2d').drawImage(await load(url), 0, 0);
        layers.push({ key: l.key, rev: l.rev, name: l.name, visible: l.visible, opacity: l.opacity, canvas });
        saved.set(l.key, { rev: l.rev, n: l.n });
      }
      return { doc: { w: meta.w, h: meta.h, active: meta.active, layers }, path: meta.path || null, dirty: !!meta.dirty, text: meta.text || null };
    },

    /** state: { doc, path, dirty, floating: {key, canvas} | null, text: unplaced text | null } */
    async save({ doc, path, dirty, floating, text = null }) {
      const layers = [];
      for (const l of doc.layers) {
        const lifted = floating && floating.key === l.key;
        const rev = lifted ? newKey() : l.rev;
        let entry = saved.get(l.key);
        if (!entry || entry.rev !== rev) {
          const url = await encode(lifted ? floating.canvas : l.canvas);
          const n = Math.ceil(url.length / PIECE);
          for (let i = 0; i < n; i++) {
            const id = `${l.key}.${rev}.${i}`;
            await pxCol.put(id, { data: url.slice(i * PIECE, (i + 1) * PIECE) });
            stored.add(id);
          }
          entry = { rev, n };
          saved.set(l.key, entry);
        }
        layers.push({ key: l.key, rev: entry.rev, n: entry.n, name: l.name, visible: l.visible, opacity: l.opacity });
      }
      await metaCol.put('meta', { w: doc.w, h: doc.h, active: doc.active, path, dirty, text, layers });
      // Drop pieces nothing points to any more.
      const keep = new Set(layers.flatMap((l) => Array.from({ length: l.n }, (_, i) => `${l.key}.${l.rev}.${i}`)));
      for (const id of [...stored]) {
        if (keep.has(id)) continue;
        await pxCol.remove(id).catch(() => {});
        stored.delete(id);
      }
    },
  };
}
