/**
 * The Garden's living part: the person's own recent items grow as plants on the desktop.
 * Notes are ferns, tasks mushrooms, files flowers, events berry bushes, everything else moss or pebbles.
 * A plant shows its title on hover or focus and opens its item when clicked.
 */
import { fmt, escapeHtml } from '@os/ui';
import { api } from './api.js';
import { bus } from './bus.js';
import { apps } from './apps.js';
import { fs, paths } from './data.js';
import { contextMenu, toast } from './dialogs.js';
import { loadPrefs, prefsFor } from './state.js';
import { hashText, seeded } from './garden-scene.js';
import { drawPlant } from './garden-flora.js';

const MOST = 24;
const KINDS = { notes: 'note', tasks: 'task', events: 'event', journal: 'moss', contacts: 'pebble' };

/** Collections declared by the installed apps: name → how to read and open them. */
function collectionsByName() {
  const map = new Map();
  for (const app of apps.list()) {
    for (const c of app.collections || []) if (!map.has(c.name)) map.set(c.name, { app: app.id, field: c.title || 'title', label: c.label || app.name, appName: app.name });
  }
  return map;
}

function docItem(collection, meta, doc, at) {
  return {
    key: `doc:${collection}:${doc.id}`,
    kind: KINDS[collection] || (hashText(doc.id) % 2 ? 'moss' : 'pebble'),
    collection, id: doc.id, app: meta.app, appName: meta.appName, label: meta.label, at, doc,
    // A journal entry is filed under its date, so say the date the way people do.
    title: (collection === 'journal' ? fmt.isoDay(String(doc.date ?? '')) : String(doc[meta.field] ?? '').trim().slice(0, 80)) || `Untitled ${meta.label.toLowerCase()}`,
  };
}

const fileItem = (file, at) => ({
  key: `file:${file.id}`, kind: 'file', id: file.id, app: 'files', appName: 'Files', label: 'File', at,
  title: file.name, ext: paths.extname(file.name), path: file.path,
});

export function createGarden(surface) {
  const layer = document.createElement('div');
  layer.className = 'garden';
  layer.setAttribute('role', 'group');
  layer.setAttribute('aria-label', 'Your garden');
  surface.append(layer);

  const prefs = prefsFor('garden');
  const plants = new Map(); // key → { item, slot, el }
  let collections = collectionsByName();
  let dead = false;
  let ready = false;
  let subscriptions = [];
  let loading = null;
  let again = false;

  // ------------------------------------------------------------- where things grow

  /** Planting spots: three staggered rows on the ground, the nearest first. */
  function spots() {
    const W = surface.clientWidth;
    const H = surface.clientHeight;
    const size = W < 900 || H < 640 ? 0.82 : 1;
    const gap = 106 * size;
    const margin = Math.max(20, W * 0.03);
    const cols = Math.max(1, Math.floor((W - margin * 2) / gap));
    const spare = (W - margin * 2 - cols * gap) / 2;
    const rows = [{ up: 82, scale: 1.04, shift: 0.5 }, { up: 150, scale: 0.9, shift: 0.18 }, { up: 212, scale: 0.76, shift: 0.74 }].slice(0, H < 520 ? 2 : 3);
    const list = [];
    rows.forEach((row, ri) => {
      for (let col = 0; col < cols; col++) {
        const x = margin + spare + (col + row.shift) * gap;
        if (x > W - 34) continue;
        list.push({ x, y: H - row.up, scale: row.scale * size, row: ri });
      }
    });
    return list;
  }

  function freeSlot(key, total) {
    const taken = new Set([...plants.values()].map((p) => p.slot));
    const remembered = prefs.get('slots', {})[key];
    if (remembered !== undefined && remembered < total && !taken.has(remembered)) return remembered;
    const near = Math.max(1, Math.ceil(total * 0.67)); // the two nearest rows fill first
    const start = hashText(key) % near;
    for (let i = 0; i < near; i++) {
      const slot = (start + i * 7) % near;
      if (!taken.has(slot)) return slot;
    }
    for (let slot = 0; slot < total; slot++) if (!taken.has(slot)) return slot;
    return null;
  }

  function place(plant, list) {
    const spot = list[plant.slot];
    if (!spot) return;
    const r = seeded(hashText(plant.item.key));
    const w = 84 * spot.scale;
    const h = 100 * spot.scale;
    const x = spot.x + r.between(-16, 16) * spot.scale;
    const y = spot.y + r.between(-9, 9);
    Object.assign(plant.el.style, { left: `${x - w / 2}px`, top: `${y - h + 6}px`, width: `${w}px`, height: `${h}px`, zIndex: String(Math.round(y)) });
    plant.el.dataset.row = spot.row;
    plant.el.classList.toggle('tag-left', x < 140);
    plant.el.classList.toggle('tag-right', x > surface.clientWidth - 140);
  }

  const remember = () => prefs.set('slots', Object.fromEntries([...plants.values()].map((p) => [p.item.key, p.slot])));

  // ------------------------------------------------------------- drawing

  const looks = (item) => [item.kind, item.ext, item.doc?.done, item.doc?.priority, item.doc?.color].join('|');

  function dress(plant) {
    const { item, el } = plant;
    if (plant.looks !== looks(item)) {
      plant.looks = looks(item);
      el.querySelector('.garden-art').innerHTML = drawPlant(item);
    }
    el.className = `${el.className.replace(/\bkind-\w+/g, '').trim()} kind-${item.kind}`;
    el.setAttribute('aria-label', `${item.label}: ${item.title}`);
    el.querySelector('.garden-tag strong').textContent = item.title;
    tagTime(plant);
  }

  function tagTime({ item, el }) {
    const done = item.kind === 'task' && item.doc?.done ? 'done · ' : '';
    el.querySelector('.garden-tag small').textContent = `${item.label} · ${done}${fmt.ago(item.at)}`;
  }

  function sprout(item, { fresh = false } = {}) {
    const list = spots();
    const slot = freeSlot(item.key, list.length);
    if (slot === null) return;
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'garden-plant';
    el.dataset.key = item.key;
    el.style.setProperty('--sway', `-${(hashText(item.key) % 70) / 10}s`);
    el.innerHTML = `<span class="garden-art" aria-hidden="true"></span><span class="garden-tag"><strong>${escapeHtml(item.title)}</strong><small></small></span>`;
    const plant = { item, slot, el, looks: null };
    plants.set(item.key, plant);
    dress(plant);
    el.addEventListener('click', () => open(plant.item));
    el.addEventListener('pointerenter', () => tagTime(plant));
    el.addEventListener('focus', () => tagTime(plant));
    el.addEventListener('contextmenu', (e) => menu(e, plant.item));
    place(plant, list);
    if (fresh) {
      el.classList.add('sprouting');
      setTimeout(() => el.classList.remove('sprouting'), 1400);
    }
    layer.append(el);
  }

  function uproot(key) {
    const plant = plants.get(key);
    if (!plant) return;
    plants.delete(key);
    plant.el.classList.add('wilting');
    plant.el.disabled = true;
    setTimeout(() => plant.el.remove(), 450);
    hint();
  }

  /** A new or changed item: redraw its plant, or let a new one sprout. */
  function grow(item) {
    if (!ready || dead) return;
    const plant = plants.get(item.key);
    if (plant) {
      plant.item = item;
      dress(plant);
      return;
    }
    const capacity = Math.min(MOST, spots().length);
    if (plants.size >= capacity) {
      const oldest = [...plants.values()].sort((a, b) => a.item.at - b.item.at)[0];
      if (oldest) uproot(oldest.item.key);
    }
    sprout(item, { fresh: true });
    remember();
    hint();
  }

  function hint() {
    const note = layer.querySelector('.garden-hint');
    if (plants.size || !ready) return note?.remove();
    if (note) return;
    const el = document.createElement('p');
    el.className = 'garden-hint';
    el.innerHTML = '<strong>Your garden is waiting</strong><span>Write a note and a fern takes root here. Tasks grow as mushrooms, files as flowers.</span>';
    layer.append(el);
  }

  // ------------------------------------------------------------- acting on a plant

  async function open(item) {
    try {
      if (item.kind === 'file') {
        const info = await fs.statId(item.id);
        await apps.openPath(info.path, { isDir: info.type === 'dir' });
      } else {
        await api.get(`/api/db/${encodeURIComponent(item.collection)}/${encodeURIComponent(item.id)}`);
        await apps.open(item.app, { id: item.id, collection: item.collection });
      }
    } catch (e) {
      if (e.status !== 404) return toast(e.message);
      toast(`“${item.title}” is no longer there.`);
      uproot(item.key);
    }
  }

  function menu(event, item) {
    contextMenu(event, [
      { label: 'Open', icon: 'external-link', onClick: () => open(item) },
      item.kind === 'file'
        ? { label: 'Show in Files', icon: 'folder', onClick: () => fs.statId(item.id).then((f) => apps.open('files', { path: paths.dirname(f.path), select: f.path })).catch((e) => toast(e.message)) }
        : { label: `Open ${item.appName}`, icon: 'grid-2x2', onClick: () => apps.open(item.app) },
    ]);
  }

  // ------------------------------------------------------------- what exists

  async function gather() {
    const [log, files] = await Promise.all([api.get('/api/activity'), fs.all()]);
    const recent = [...new Map(log.slice().reverse().map((e) => [e.ref, e])).values()].sort((a, b) => b.at - a.at).slice(0, 90);
    const byFile = new Map(files.filter((f) => f.type === 'file').map((f) => [f.id, f]));
    const needed = [...new Set(recent.filter((e) => e.ref.startsWith('doc:')).map((e) => e.ref.split(':')[1]))].filter((name) => collections.has(name));
    const docs = new Map(await Promise.all(needed.map(async (name) => [name, new Map((await api.get(`/api/db/${encodeURIComponent(name)}`)).map((d) => [d.id, d]))])));
    return recent.map(({ ref, at }) => {
      const [type, a, b] = ref.split(':');
      if (type === 'file') return byFile.has(a) ? fileItem(byFile.get(a), at) : null;
      const doc = docs.get(a)?.get(b);
      return doc && !doc.trashed ? docItem(a, collections.get(a), doc, at) : null;
    }).filter(Boolean);
  }

  function reload() {
    if (loading) {
      again = true;
      return loading;
    }
    loading = (async () => {
      await loadPrefs('garden');
      const items = await gather();
      if (dead) return;
      const keep = items.slice(0, Math.min(MOST, spots().length));
      const wanted = new Set(keep.map((i) => i.key));
      for (const key of [...plants.keys()]) if (!wanted.has(key)) uproot(key);
      const saved = prefs.get('slots', {});
      // Remembered plants first, so that newcomers never push them out of their spot.
      for (const item of [...keep].sort((a, b) => (a.key in saved ? 0 : 1) - (b.key in saved ? 0 : 1))) {
        const plant = plants.get(item.key);
        if (plant) {
          plant.item = item;
          dress(plant);
        } else sprout(item, { fresh: ready });
      }
      ready = true;
      remember();
      hint();
    })().catch((e) => console.warn('Garden:', e.message)).finally(() => {
      loading = null;
      if (again && !dead) {
        again = false;
        reload();
      }
    });
    return loading;
  }

  function listen() {
    for (const off of subscriptions) off();
    collections = collectionsByName();
    subscriptions = [...collections].map(([name, meta]) => bus.on(`db:${name}`, (ev) => {
      if (loading) again = true;
      if (ev.action === 'delete' || ev.doc?.trashed) uproot(`doc:${name}:${ev.id}`);
      else if (ev.doc) grow(docItem(name, meta, ev.doc, Date.now()));
    }));
  }

  listen();
  const offs = [
    bus.on('apps', () => { listen(); reload(); }),
    bus.on('unlocked', reload),
    bus.on('fs', ({ action, file }) => {
      if (!file) return;
      if (loading) again = true;
      if (action === 'delete' || action === 'purge') uproot(`file:${file.id}`);
      else if (file.type === 'file') grow(fileItem(file, Date.now()));
      // A whole folder left or came back: check which files are still there.
      if (file.type === 'dir' && ['delete', 'restore'].includes(action)) reload();
    }),
  ];

  let resizing = 0;
  const resize = new ResizeObserver(() => {
    clearTimeout(resizing);
    resizing = setTimeout(() => {
      if (!ready || !surface.clientWidth) return;
      const list = spots();
      for (const plant of plants.values()) {
        plant.el.hidden = plant.slot >= list.length;
        place(plant, list);
      }
    }, 120);
  });
  resize.observe(surface);
  reload();

  return {
    destroy() {
      dead = true;
      clearTimeout(resizing);
      resize.disconnect();
      for (const off of [...offs, ...subscriptions]) off();
      layer.remove();
    },
  };
}
